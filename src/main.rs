use std::net::{IpAddr, SocketAddr};
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Instant;

use clap::Parser;
use tokio::sync::{broadcast, Mutex};
use tracing::info;
use tracing_subscriber::EnvFilter;

use astro::ingest::{list_serial_ports, TransportController, TransportMode};
use astro::protocol::{decode_cobs_packet, encode_cobs_packet, TelemetryFrame};
use astro::ring_buffer::TelemetryStore;
use astro::server::{build_router_with_security, AppState};
use astro::simulator::SimulatorParams;
use astro::workspace::WorkspaceManager;

/// ASTRO — Robotics-First Embedded IDE & High-Frequency Hardware Telemetry Studio.
#[derive(Parser, Debug)]
#[command(name = "astro", version, about)]
struct Cli {
    /// Start with built-in 1kHz virtual BLDC/IMU PID simulator
    #[arg(long, default_value_t = false)]
    demo: bool,

    /// Connect immediately to a USB-Serial port (e.g. COM3 or /dev/ttyUSB0)
    #[arg(short, long)]
    serial: Option<String>,

    /// Serial baud rate
    #[arg(short, long, default_value_t = 921_600)]
    baud: u32,

    /// Listen for COBS or CSV telemetry packets over UDP (e.g. 0.0.0.0:9000)
    #[arg(long)]
    udp: Option<String>,

    /// Sketch / firmware workspace directory
    #[arg(short, long, default_value = "sketches")]
    workspace: PathBuf,

    /// Sample rate (Hz) for built-in simulator
    #[arg(long, default_value_t = 1000)]
    rate: u32,

    /// Local HTTP/WebSocket IDE port
    #[arg(short, long, default_value_t = 7331)]
    port: u16,

    /// Bind host address for ASTRO IDE
    #[arg(long, default_value = "127.0.0.1")]
    host: String,

    /// Comma-separated custom channel names
    #[arg(long)]
    channels: Option<String>,

    /// Automatically open ASTRO IDE in your default browser
    #[arg(long, default_value_t = false)]
    open: bool,

    /// List available serial ports and exit
    #[arg(long, default_value_t = false)]
    list_ports: bool,

    /// Run a 1,000,000-packet COBS+CRC16 wire protocol throughput benchmark and exit
    #[arg(long, default_value_t = false)]
    bench: bool,

    /// Run ASTRO as a Model Context Protocol (MCP) JSON-RPC 2.0 server over stdio
    #[arg(long, default_value_t = false)]
    mcp: bool,

    /// Bearer token for HTTP/WebSocket authentication (mandatory for non-loopback --host)
    #[arg(long)]
    auth_token: Option<String>,

    /// Allow the MCP server's write_sketch tool to modify workspace files (explicit opt-in)
    #[arg(long, default_value_t = false)]
    mcp_allow_write: bool,

    /// Allow the MCP server's upload_sketch tool to flash connected hardware (explicit opt-in)
    #[arg(long, default_value_t = false)]
    mcp_allow_upload: bool,
}

fn run_benchmark() {
    const N: usize = 1_000_000;
    let frame = TelemetryFrame {
        timestamp_us: 123_456_789,
        channels: vec![35.0, 34.91, 12.4, -2.1, 1.35],
        quaternion: Some([1.0, 0.01, -0.02, 0.03]),
    };

    let start = Instant::now();
    let mut total_bytes: u64 = 0;
    for _ in 0..N {
        let mut wire = encode_cobs_packet(&frame);
        total_bytes += wire.len() as u64;
        wire.pop(); // strip 0x00 delimiter
        let decoded = decode_cobs_packet(&wire).expect("benchmark decode failed");
        std::hint::black_box(decoded);
    }
    let elapsed = start.elapsed();
    let secs = elapsed.as_secs_f64();
    let pps = (N as f64) / secs;
    let mbps = (total_bytes as f64) / (1024.0 * 1024.0) / secs;

    println!("ASTRO Wire Protocol Benchmark (COBS + CRC16-CCITT, 5ch + Quat):");
    println!("  Packets   : {:>12}", N);
    println!("  Elapsed   : {:>10.3} s", secs);
    println!("  Throughput: {:>10.0} packets/sec", pps);
    println!("  Bandwidth : {:>10.2} MiB/sec", mbps);
}

#[tokio::main]
async fn main() {
    let cli = Cli::parse();

    if cli.mcp {
        let policy = astro::mcp::McpPolicy {
            allow_write: cli.mcp_allow_write,
            allow_upload: cli.mcp_allow_upload,
        };
        astro::mcp::run_mcp_stdio(cli.workspace, policy).await;
        return;
    }

    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
        )
        .init();

    if cli.bench {
        run_benchmark();
        return;
    }

    if cli.list_ports {
        let ports = list_serial_ports();
        if ports.is_empty() {
            println!("No serial ports detected.");
        } else {
            println!("Available serial ports:");
            for p in ports {
                println!("  - {}", p);
            }
        }
        return;
    }

    let safe_baud = if cli.baud == 0 { 921_600 } else { cli.baud };
    let safe_rate = if cli.rate == 0 { 1000 } else { cli.rate };
    let initial_mode = if let Some(serial_port) = cli.serial.filter(|s| !s.trim().is_empty()) {
        TransportMode::Serial {
            port: serial_port.trim().to_string(),
            baud: safe_baud,
        }
    } else if let Some(udp_addr) = cli.udp.filter(|s| !s.trim().is_empty()) {
        TransportMode::Udp {
            bind_addr: udp_addr.trim().to_string(),
            reply_addr: None,
        }
    } else {
        TransportMode::Demo { rate_hz: safe_rate }
    };

    let default_channels = || {
        vec![
            "Setpoint (deg)".into(),
            "Measured (deg)".into(),
            "Control (%)".into(),
            "Velocity (x10)".into(),
            "Current (A)".into(),
        ]
    };
    let channel_names: Vec<String> = match cli.channels {
        Some(list) => {
            let parsed: Vec<String> = list
                .split(',')
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .collect();
            if parsed.is_empty() {
                default_channels()
            } else {
                parsed
            }
        }
        None => default_channels(),
    };

    let store = Arc::new(Mutex::new(TelemetryStore::new(20_000, 1_000_000)));
    let sim_params = Arc::new(Mutex::new(SimulatorParams::default()));
    let (tx, _rx) = broadcast::channel::<TelemetryFrame>(4096);
    let (console_tx, _crx) = broadcast::channel::<String>(512);

    let bind_ip: IpAddr = match cli.host.trim().parse() {
        Ok(ip) => ip,
        Err(_) => {
            eprintln!(
                "Invalid --host IP address '{}'. Expected IPv4 or IPv6 (e.g. 127.0.0.1).",
                cli.host
            );
            std::process::exit(2);
        }
    };

    let env_token = std::env::var("ASTRO_AUTH_TOKEN")
        .ok()
        .filter(|s| !s.trim().is_empty());
    let provided_token = cli.auth_token.clone().or(env_token);
    let loopback = astro::security::is_loopback_ip(bind_ip);
    let auth_token = if !loopback {
        match provided_token {
            Some(token) => {
                if let Err(err) = astro::security::validate_auth_token(&token) {
                    eprintln!("Invalid --auth-token / ASTRO_AUTH_TOKEN: {}", err);
                    std::process::exit(2);
                }
                Some(token.trim().to_string())
            }
            None => {
                let generated = astro::security::generate_token();
                eprintln!(
                    "ASTRO is bound to non-loopback address {}. Authentication is REQUIRED.",
                    bind_ip
                );
                eprintln!(
                    "Generated bearer token (set --auth-token or ASTRO_AUTH_TOKEN to choose your own):"
                );
                eprintln!("  {}", generated);
                Some(generated)
            }
        }
    } else if let Some(token) = provided_token {
        if let Err(err) = astro::security::validate_auth_token(&token) {
            eprintln!("Invalid --auth-token / ASTRO_AUTH_TOKEN: {}", err);
            std::process::exit(2);
        }
        Some(token.trim().to_string())
    } else {
        None
    };
    let security = astro::security::SecurityConfig::for_bind(bind_ip, auth_token.clone());
    let require_auth = security.require_auth;

    let workspace = Arc::new(WorkspaceManager::new(cli.workspace));
    let transport = Arc::new(Mutex::new(TransportController::new(
        initial_mode.clone(),
        store.clone(),
        tx.clone(),
        console_tx.clone(),
        sim_params.clone(),
    )));

    let app = build_router_with_security(
        AppState {
            store,
            tx,
            console_tx,
            transport,
            workspace: workspace.clone(),
            channel_names,
            sim_params,
            build_lock: Arc::new(Mutex::new(())),
            build_cancel: Arc::new(std::sync::atomic::AtomicBool::new(false)),
            approvals: Arc::new(astro::security::ApprovalManager::new()),
        },
        security,
    );

    let mut listener = None;
    for offset in 0..=20u16 {
        let candidate = SocketAddr::new(bind_ip, cli.port.saturating_add(offset));
        if let Ok(l) = tokio::net::TcpListener::bind(candidate).await {
            listener = Some(l);
            break;
        }
    }
    let listener = match listener {
        Some(l) => l,
        None => tokio::net::TcpListener::bind(SocketAddr::new(bind_ip, 0))
            .await
            .expect("Failed to bind HTTP server"),
    };

    let bound_addr = listener.local_addr().expect("Failed to read bound address");
    let host_for_url = if bind_ip.is_unspecified() {
        "127.0.0.1".to_string()
    } else if bind_ip.is_ipv6() {
        format!("[{}]", bind_ip)
    } else {
        bind_ip.to_string()
    };
    let base_url = format!("http://{}:{}", host_for_url, bound_addr.port());
    let url = match auth_token.as_ref() {
        Some(token) => format!("{}/?token={}", base_url, token),
        None => base_url.clone(),
    };

    info!(
        "ASTRO Robotics IDE v{} [{}] — workspace: {}",
        env!("CARGO_PKG_VERSION"),
        initial_mode.label(),
        workspace.root().display()
    );
    info!("IDE ready at {}", base_url);
    if require_auth {
        eprintln!("Authentication is REQUIRED. Open this URL in your browser:");
        eprintln!("  {}", url);
    }

    if cli.open {
        let _ = open::that(&url);
    }

    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await
        .expect("Server error");
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };
    #[cfg(unix)]
    let terminate = async {
        if let Ok(mut sig) =
            tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        {
            sig.recv().await;
        }
    };
    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();
    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
    info!("Shutting down ASTRO IDE...");
}
