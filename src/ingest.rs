use std::io::{Read, Write};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::net::UdpSocket;
use tokio::sync::{broadcast, mpsc, Mutex};
use tracing::{error, info, warn};

use crate::protocol::{
    decode_cobs_packet, encode_param_line, parse_csv_line, ControlCommand, TelemetryFrame,
};
use crate::ring_buffer::TelemetryStore;
use crate::simulator::{SimulatorParams, VirtualFirmwareSim};

#[derive(Debug, Clone)]
pub enum TransportMode {
    Demo {
        rate_hz: u32,
    },
    Serial {
        port: String,
        baud: u32,
    },
    Udp {
        bind_addr: String,
        reply_addr: Option<String>,
    },
}

impl TransportMode {
    pub fn label(&self) -> String {
        match self {
            TransportMode::Demo { rate_hz } => format!("SIMULATOR ({} Hz)", rate_hz),
            TransportMode::Serial { port, baud } => format!("SERIAL {} @ {}", port, baud),
            TransportMode::Udp { bind_addr, .. } => format!("UDP {}", bind_addr),
        }
    }

    pub fn is_demo(&self) -> bool {
        matches!(self, TransportMode::Demo { .. })
    }
}

/// Manages the active telemetry transport and allows hot-switching between
/// Virtual Simulator, USB-Serial hardware, and UDP directly from the IDE toolbar.
pub fn validate_udp_addr(addr: &str) -> Result<std::net::SocketAddr, String> {
    if addr.chars().any(|c| c.is_control()) {
        return Err("UDP bind address contains invalid control characters.".to_string());
    }
    let trimmed = addr.trim();
    if trimmed.is_empty() {
        return Err(
            "UDP bind address cannot be empty (e.g. '0.0.0.0:9000' or '[::1]:9000').".to_string(),
        );
    }
    if trimmed.chars().any(|c| c.is_whitespace()) {
        return Err(format!(
            "UDP bind address '{}' contains invalid whitespace.",
            trimmed
        ));
    }
    trimmed.parse::<std::net::SocketAddr>().map_err(|e| {
        format!(
            "Invalid UDP bind address '{}' ({}). Expected 'IP:PORT' such as '0.0.0.0:9000'.",
            trimmed, e
        )
    })
}

pub struct TransportController {
    active_stop: Option<Arc<AtomicBool>>,
    active_task: Option<tokio::task::JoinHandle<()>>,
    active_cmd_tx: mpsc::Sender<ControlCommand>,
    active_mode: TransportMode,
    active_label: String,
    active_is_demo: bool,
    store: Arc<Mutex<TelemetryStore>>,
    tx: broadcast::Sender<TelemetryFrame>,
    console_tx: broadcast::Sender<String>,
    sim_params: Arc<Mutex<SimulatorParams>>,
}

impl TransportController {
    pub fn new(
        initial_mode: TransportMode,
        store: Arc<Mutex<TelemetryStore>>,
        tx: broadcast::Sender<TelemetryFrame>,
        console_tx: broadcast::Sender<String>,
        sim_params: Arc<Mutex<SimulatorParams>>,
    ) -> Self {
        let (dummy_tx, _) = mpsc::channel(1);
        let mut ctrl = Self {
            active_stop: None,
            active_task: None,
            active_cmd_tx: dummy_tx,
            active_mode: initial_mode.clone(),
            active_label: String::new(),
            active_is_demo: true,
            store,
            tx,
            console_tx,
            sim_params,
        };
        ctrl.switch_mode(initial_mode);
        ctrl
    }

    pub fn label(&self) -> String {
        self.active_label.clone()
    }

    pub fn is_demo(&self) -> bool {
        self.active_is_demo
    }

    pub fn current_mode(&self) -> TransportMode {
        self.active_mode.clone()
    }

    pub fn cmd_sender(&self) -> mpsc::Sender<ControlCommand> {
        self.active_cmd_tx.clone()
    }

    pub fn switch_mode(&mut self, mode: TransportMode) {
        if let Some(flag) = self.active_stop.take() {
            flag.store(true, Ordering::SeqCst);
        }
        if let Some(handle) = self.active_task.take() {
            handle.abort();
        }

        let stop = Arc::new(AtomicBool::new(false));
        let (cmd_tx, cmd_rx) = mpsc::channel::<ControlCommand>(128);
        self.active_mode = mode.clone();
        self.active_label = mode.label();
        self.active_is_demo = mode.is_demo();
        self.active_stop = Some(stop.clone());
        self.active_cmd_tx = cmd_tx;

        let _ = self.console_tx.send(format!(
            "[ASTRO] Connected transport: {}",
            self.active_label
        ));

        self.active_task = spawn_transport(
            mode,
            stop,
            self.store.clone(),
            self.tx.clone(),
            self.console_tx.clone(),
            cmd_rx,
            self.sim_params.clone(),
        );
    }
}

impl Drop for TransportController {
    fn drop(&mut self) {
        if let Some(flag) = self.active_stop.take() {
            flag.store(true, Ordering::SeqCst);
        }
        if let Some(handle) = self.active_task.take() {
            handle.abort();
        }
    }
}

pub fn spawn_transport(
    mode: TransportMode,
    stop: Arc<AtomicBool>,
    store: Arc<Mutex<TelemetryStore>>,
    tx: broadcast::Sender<TelemetryFrame>,
    console_tx: broadcast::Sender<String>,
    mut cmd_rx: mpsc::Receiver<ControlCommand>,
    sim_params_state: Arc<Mutex<SimulatorParams>>,
) -> Option<tokio::task::JoinHandle<()>> {
    match mode {
        TransportMode::Demo { rate_hz } => {
            Some(tokio::spawn(async move {
                let hz = rate_hz.clamp(50, 10_000);
                let dt_s = 1.0 / (hz as f32);
                let step_ns = 1_000_000_000u64 / (hz as u64);
                let mut sim = VirtualFirmwareSim::new();
                let mut interval = tokio::time::interval(Duration::from_millis(4));
                interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
                let mut last_tick = Instant::now();
                let mut acc_ns: u64 = 0;
                let mut log_counter: u64 = 0;

                info!("Virtual Firmware Simulator started at {} Hz", hz);

                loop {
                    if stop.load(Ordering::Relaxed) {
                        break;
                    }
                    tokio::select! {
                        _ = interval.tick() => {
                            if stop.load(Ordering::Relaxed) { break; }
                            let now = Instant::now();
                            acc_ns = acc_ns.saturating_add(now.duration_since(last_tick).as_nanos() as u64);
                            last_tick = now;

                            let steps = ((acc_ns / step_ns) as usize).min(250);
                            acc_ns %= step_ns;

                            if steps > 0 {
                                let mut s = store.lock().await;
                                let mut autotune_done = None;
                                for _ in 0..steps {
                                    let frame = sim.step(dt_s);
                                    if let Some(res) = sim.take_autotune_result() {
                                        autotune_done = Some(res);
                                    }
                                    log_counter += 1;
                                    if log_counter.is_multiple_of((hz as u64 / 2).max(1)) {
                                        let _ = console_tx.send(format!(
                                            "[SIM] target={:.1} deg | meas={:.2} deg | pwm={:.1}% | curr={:.2}A",
                                            frame.channels[0], frame.channels[1], frame.channels[2], frame.channels[4]
                                        ));
                                    }
                                    s.push(frame.clone());
                                    let _ = tx.send(frame);
                                }
                                drop(s);
                                if let Some(res) = autotune_done {
                                    let mut p = sim_params_state.lock().await;
                                    *p = sim.params.clone();
                                    let _ = console_tx.send(format!(
                                        "[AUTOTUNE] Complete ({}) — Ku={:.2}, Tu={:.3}s, Amp={:.2} deg -> Kp={:.2}, Ki={:.2}, Kd={:.3}",
                                        res.profile, res.ku, res.tu, res.amplitude_deg, res.kp, res.ki, res.kd
                                    ));
                                } else if sim.params.autotune_active && log_counter.is_multiple_of((hz as u64 / 4).max(1)) {
                                    let mut p = sim_params_state.lock().await;
                                    *p = sim.params.clone();
                                }
                            }
                        }
                        Some(cmd) = cmd_rx.recv() => {
                            match cmd {
                                ControlCommand::SetParam { name, value } => {
                                    sim.set_param(&name, value);
                                    let mut p = sim_params_state.lock().await;
                                    *p = sim.params.clone();
                                    let _ = console_tx.send(format!(">>> SET {} {:.3}", name, value));
                                }
                                ControlCommand::InjectDisturbance { magnitude } => {
                                    sim.inject_disturbance(magnitude);
                                    let _ = console_tx.send(format!(">>> IMPULSE DISTURBANCE {:+.1}", magnitude));
                                }
                                ControlCommand::SendRawSerial { line } => {
                                    let _ = console_tx.send(format!(">>> {}", line));
                                    // Parse `SET key val` even in simulator mode
                                    let parts: Vec<&str> = line.split_whitespace().collect();
                                    if parts.len() == 3 && parts[0].eq_ignore_ascii_case("SET") {
                                        if let Ok(v) = parts[2].parse::<f32>() {
                                            sim.set_param(parts[1], v);
                                            let mut p = sim_params_state.lock().await;
                                            *p = sim.params.clone();
                                            let _ = console_tx.send(format!("[SIM] Updated {} = {:.3}", parts[1], v));
                                        }
                                    }
                                }
                                ControlCommand::SendRawBytes { bytes } => {
                                    let hex: String = bytes.iter().map(|b| format!("{:02X}", b)).collect::<Vec<_>>().join(" ");
                                    let _ = console_tx.send(format!(">>> [HEX TX] {}", hex));
                                }
                                ControlCommand::ResetSimulator => {
                                    sim.reset();
                                    let mut p = sim_params_state.lock().await;
                                    *p = sim.params.clone();
                                    let _ = console_tx.send("[SIM] Controller state reset".to_string());
                                }
                                ControlCommand::StartAutoTune { profile } => {
                                    let prof = if profile.trim().is_empty() { "tyreus_luyben" } else { profile.as_str() };
                                    sim.start_autotune(prof);
                                    let mut p = sim_params_state.lock().await;
                                    *p = sim.params.clone();
                                    let _ = console_tx.send(format!(
                                        "[AUTOTUNE] Started Astrom-Hagglund relay test (profile: {})",
                                        prof
                                    ));
                                }
                                ControlCommand::StopAutoTune => {
                                    sim.stop_autotune();
                                    let mut p = sim_params_state.lock().await;
                                    *p = sim.params.clone();
                                    let _ = console_tx.send("[AUTOTUNE] Cancelled by user".to_string());
                                }
                                ControlCommand::StartRecording => {
                                    store.lock().await.start_recording();
                                }
                                ControlCommand::StopRecording => {
                                    store.lock().await.stop_recording();
                                }
                            }
                        }
                    }
                }
            }))
        }

        TransportMode::Udp {
            bind_addr,
            reply_addr,
        } => Some(tokio::spawn(async move {
            let parsed_addr = match validate_udp_addr(&bind_addr) {
                Ok(a) => a,
                Err(e) => {
                    error!("{}", e);
                    let _ = console_tx.send(format!("[ERROR] {}", e));
                    return;
                }
            };
            let socket = match UdpSocket::bind(parsed_addr).await {
                Ok(s) => s,
                Err(e) => {
                    error!("Failed to bind UDP socket on {}: {}", parsed_addr, e);
                    let _ = console_tx
                        .send(format!("[ERROR] UDP bind failed on {}: {}", parsed_addr, e));
                    return;
                }
            };
            info!("UDP telemetry listener bound on {}", parsed_addr);
            let start = Instant::now();
            let mut buf = [0u8; 2048];
            let pinned_reply = reply_addr.is_some();
            let mut last_peer = reply_addr;
            let mut poll_stop = tokio::time::interval(Duration::from_millis(100));

            loop {
                if stop.load(Ordering::Relaxed) {
                    break;
                }
                tokio::select! {
                    _ = poll_stop.tick() => {}
                    res = socket.recv_from(&mut buf) => {
                        match res {
                            Ok((len, peer)) => {
                                if !pinned_reply {
                                    last_peer = Some(peer.to_string());
                                }
                                let payload = &buf[..len];
                                let ts_us = start.elapsed().as_micros() as u64;

                                let trimmed = payload.strip_suffix(&[0x00]).unwrap_or(payload);
                                let parsed = decode_cobs_packet(trimmed).ok().or_else(|| {
                                    std::str::from_utf8(payload)
                                        .ok()
                                        .and_then(|s| parse_csv_line(s, ts_us))
                                });

                                match parsed {
                                    Some(frame) => {
                                        store.lock().await.push(frame.clone());
                                        let _ = tx.send(frame);
                                    }
                                    None => {
                                        if let Ok(txt) = std::str::from_utf8(payload) {
                                            let _ = console_tx.send(txt.trim_end().to_string());
                                        } else {
                                            store.lock().await.crc_errors += 1;
                                        }
                                    }
                                }
                            }
                            Err(e) => warn!("UDP recv error: {}", e),
                        }
                    }
                    Some(cmd) = cmd_rx.recv() => {
                        match cmd {
                            ControlCommand::SetParam { name, value } => {
                                if let Some(ref peer) = last_peer {
                                    let line = encode_param_line(&name, value);
                                    if !line.is_empty() {
                                        let _ = socket.send_to(&line, peer.as_str()).await;
                                        let _ = console_tx.send(format!(">>> SET {} {:.3}", name, value));
                                    }
                                }
                            }
                            ControlCommand::SendRawSerial { line } => {
                                if let Some(ref peer) = last_peer {
                                    let msg = format!("{}\n", line);
                                    let _ = socket.send_to(msg.as_bytes(), peer.as_str()).await;
                                    let _ = console_tx.send(format!(">>> {}", line));
                                }
                            }
                            ControlCommand::SendRawBytes { bytes } => {
                                if let Some(ref peer) = last_peer {
                                    let _ = socket.send_to(&bytes, peer.as_str()).await;
                                    let hex: String = bytes.iter().map(|b| format!("{:02X}", b)).collect::<Vec<_>>().join(" ");
                                    let _ = console_tx.send(format!(">>> [HEX TX] {}", hex));
                                }
                            }
                            ControlCommand::StartRecording => {
                                store.lock().await.start_recording();
                            }
                            ControlCommand::StopRecording => {
                                store.lock().await.stop_recording();
                            }
                            _ => {}
                        }
                    }
                }
            }
        })),

        TransportMode::Serial { port, baud } => {
            let rt_handle = tokio::runtime::Handle::current();
            std::thread::spawn(move || {
                let start = Instant::now();
                let mut read_buf = [0u8; 512];
                let mut cobs_acc: Vec<u8> = Vec::with_capacity(256);
                let mut line_acc: Vec<u8> = Vec::with_capacity(256);
                let mut retry_ms: u64 = 500;
                let mut had_connected = false;

                // Auto-reconnect outer loop: survives board resets & USB replugs (ESP32-S3 / Pico / Teensy / STM32)
                while !stop.load(Ordering::Relaxed) {
                    let mut serial = match serialport::new(&port, baud)
                        .timeout(Duration::from_millis(20))
                        .open()
                    {
                        Ok(p) => {
                            retry_ms = 500;
                            let tag = if had_connected {
                                "Reconnected"
                            } else {
                                "Opened"
                            };
                            had_connected = true;
                            info!("Serial telemetry {} on {} @ {} baud", tag, port, baud);
                            let _ = console_tx
                                .send(format!("[SERIAL] {} {} @ {} baud", tag, port, baud));
                            p
                        }
                        Err(e) => {
                            if !had_connected {
                                error!("Failed to open serial port {} @ {}: {}", port, baud, e);
                                let _ = console_tx.send(format!(
                                    "[ERROR] Could not open {} @ {} baud: {} (retrying automatically...)",
                                    port, baud, e
                                ));
                                had_connected = true;
                            }
                            let mut slept = 0u64;
                            while slept < retry_ms && !stop.load(Ordering::Relaxed) {
                                std::thread::sleep(Duration::from_millis(50));
                                slept += 50;
                            }
                            retry_ms = (retry_ms * 2).min(2500);
                            continue;
                        }
                    };

                    cobs_acc.clear();
                    line_acc.clear();
                    let mut consecutive_errors: u32 = 0;

                    while !stop.load(Ordering::Relaxed) {
                        while let Ok(cmd) = cmd_rx.try_recv() {
                            match cmd {
                                ControlCommand::SetParam { name, value } => {
                                    let bytes = encode_param_line(&name, value);
                                    if !bytes.is_empty() {
                                        if let Err(e) =
                                            serial.write_all(&bytes).and_then(|_| serial.flush())
                                        {
                                            warn!("Serial write/flush failed: {}", e);
                                        } else {
                                            let _ = console_tx
                                                .send(format!(">>> SET {} {:.3}", name, value));
                                        }
                                    }
                                }
                                ControlCommand::SendRawSerial { line } => {
                                    let payload = format!("{}\n", line);
                                    if let Err(e) = serial
                                        .write_all(payload.as_bytes())
                                        .and_then(|_| serial.flush())
                                    {
                                        let _ =
                                            console_tx.send(format!("[ERROR] TX failed: {}", e));
                                    } else {
                                        let _ = console_tx.send(format!(">>> {}", line));
                                    }
                                }
                                ControlCommand::SendRawBytes { bytes } => {
                                    if let Err(e) =
                                        serial.write_all(&bytes).and_then(|_| serial.flush())
                                    {
                                        let _ = console_tx
                                            .send(format!("[ERROR] HEX TX failed: {}", e));
                                    } else {
                                        let hex: String = bytes
                                            .iter()
                                            .map(|b| format!("{:02X}", b))
                                            .collect::<Vec<_>>()
                                            .join(" ");
                                        let _ = console_tx.send(format!(">>> [HEX TX] {}", hex));
                                    }
                                }
                                ControlCommand::StartRecording => {
                                    rt_handle
                                        .block_on(async { store.lock().await.start_recording() });
                                }
                                ControlCommand::StopRecording => {
                                    rt_handle.block_on(async {
                                        store.lock().await.stop_recording();
                                    });
                                }
                                _ => {}
                            }
                        }

                        match serial.read(&mut read_buf) {
                            Ok(n) if n > 0 => {
                                consecutive_errors = 0;
                                let ts_us = start.elapsed().as_micros() as u64;
                                let outcome = process_serial_chunk(
                                    &read_buf[..n],
                                    ts_us,
                                    &mut cobs_acc,
                                    &mut line_acc,
                                );
                                for line in outcome.console_lines {
                                    let _ = console_tx.send(line);
                                }
                                if !outcome.frames.is_empty() || outcome.crc_errors > 0 {
                                    rt_handle.block_on(async {
                                        let mut s = store.lock().await;
                                        s.crc_errors += outcome.crc_errors;
                                        for frame in &outcome.frames {
                                            s.push(frame.clone());
                                        }
                                    });
                                    for frame in outcome.frames {
                                        let _ = tx.send(frame);
                                    }
                                }
                            }
                            Ok(_) => {
                                consecutive_errors = 0;
                            }
                            Err(ref e) if e.kind() == std::io::ErrorKind::TimedOut => {
                                consecutive_errors = 0;
                            }
                            Err(e) => {
                                consecutive_errors += 1;
                                warn!("Serial read error ({}/4): {}", consecutive_errors, e);
                                if consecutive_errors >= 4 {
                                    let _ = console_tx.send(format!(
                                        "[SERIAL] {} disconnected ({}) — waiting to auto-reconnect...",
                                        port, e
                                    ));
                                    break;
                                }
                                std::thread::sleep(Duration::from_millis(120));
                            }
                        }
                    }
                }
                let _ = console_tx.send(format!("[SERIAL] Closed {}", port));
            });
            None
        }
    }
}

#[derive(Debug, Default)]
pub struct SerialChunkOutcome {
    pub frames: Vec<TelemetryFrame>,
    pub crc_errors: u64,
    pub console_lines: Vec<String>,
}

/// Decodes all complete COBS and CSV telemetry frames from a single serial read chunk,
/// allowing callers to batch-commit them under one lock acquisition.
pub fn process_serial_chunk(
    chunk: &[u8],
    ts_us: u64,
    cobs_acc: &mut Vec<u8>,
    line_acc: &mut Vec<u8>,
) -> SerialChunkOutcome {
    let mut out = SerialChunkOutcome::default();
    for &b in chunk {
        if b == 0x00 {
            if !cobs_acc.is_empty() {
                if let Ok(frame) = decode_cobs_packet(cobs_acc) {
                    out.frames.push(frame);
                } else {
                    out.crc_errors += 1;
                }
                cobs_acc.clear();
            }
            line_acc.clear();
            continue;
        }

        if b == b'\n' {
            let mut is_ascii_line = false;
            if let Ok(line) = std::str::from_utf8(line_acc) {
                let clean = line.trim_end_matches('\r');
                let printable = clean
                    .chars()
                    .all(|c| c == '\t' || c == '\r' || c == '\x1b' || !c.is_control());
                if printable {
                    is_ascii_line = true;
                    if !clean.is_empty() {
                        out.console_lines.push(clean.to_string());
                    }
                    if let Some(frame) = parse_csv_line(clean, ts_us) {
                        out.frames.push(frame);
                    }
                }
            }
            // A complete printable ASCII line is console/CSV traffic, not part of a COBS frame.
            // Clearing cobs_acc here prevents console output from corrupting the next binary frame.
            if is_ascii_line {
                cobs_acc.clear();
            }
            line_acc.clear();
            continue;
        }

        if cobs_acc.len() < 512 {
            cobs_acc.push(b);
        } else {
            cobs_acc.clear();
        }
        if line_acc.len() < 512 {
            line_acc.push(b);
        } else {
            line_acc.clear();
        }
    }
    out
}

pub fn list_serial_ports() -> Vec<String> {
    serialport::available_ports()
        .map(|ports| ports.into_iter().map(|p| p.port_name).collect())
        .unwrap_or_default()
}
