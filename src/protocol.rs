use serde::{Deserialize, Serialize};

/// Maximum number of scalar telemetry channels per frame.
pub const MAX_CHANNELS: usize = 8;

/// Protocol magic byte identifying an Astro v1 binary telemetry packet.
pub const FRAME_MAGIC: u8 = 0xA5;

/// Frame type identifiers.
pub const MSG_TELEMETRY: u8 = 0x01;
pub const MSG_PARAM_SET: u8 = 0x02;
pub const MSG_COMMAND: u8 = 0x03;

/// A single decoded high-frequency telemetry sample.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TelemetryFrame {
    /// Timestamp in microseconds since device/session boot.
    pub timestamp_us: u64,
    /// Up to 8 scalar channels (e.g., setpoint, measured, error, control_output, current, rpm...).
    pub channels: Vec<f32>,
    /// Optional unit quaternion [w, x, y, z] for 3D pose visualization.
    pub quaternion: Option<[f32; 4]>,
}

/// Bidirectional parameter update sent from UI -> Backend -> Hardware/Simulator.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ControlCommand {
    SetParam {
        name: String,
        value: f32,
    },
    InjectDisturbance {
        magnitude: f32,
    },
    SendRawSerial {
        line: String,
    },
    SendRawBytes {
        bytes: Vec<u8>,
    },
    ResetSimulator,
    StartRecording,
    StopRecording,
    StartAutoTune {
        #[serde(default)]
        profile: String,
    },
    StopAutoTune,
}

/// CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF).
pub fn crc16_ccitt(data: &[u8]) -> u16 {
    let mut crc: u16 = 0xFFFF;
    for &byte in data {
        crc ^= (byte as u16) << 8;
        for _ in 0..8 {
            if (crc & 0x8000) != 0 {
                crc = (crc << 1) ^ 0x1021;
            } else {
                crc <<= 1;
            }
        }
    }
    crc
}

/// Consistent Overhead Byte Stuffing (COBS) encoder.
/// Output contains no `0x00` bytes; caller appends `0x00` delimiter when framing on the wire.
pub fn cobs_encode(input: &[u8]) -> Vec<u8> {
    let mut output = Vec::with_capacity(input.len() + input.len() / 254 + 2);
    let mut code_idx = 0usize;
    output.push(0);
    let mut code: u8 = 1;

    for &byte in input {
        if byte == 0 {
            output[code_idx] = code;
            code_idx = output.len();
            output.push(0);
            code = 1;
        } else {
            output.push(byte);
            code += 1;
            if code == 0xFF {
                output[code_idx] = code;
                code_idx = output.len();
                output.push(0);
                code = 1;
            }
        }
    }
    output[code_idx] = code;
    output
}

/// Consistent Overhead Byte Stuffing (COBS) decoder.
/// Input must NOT include the trailing `0x00` frame delimiter.
pub fn cobs_decode(input: &[u8]) -> Result<Vec<u8>, &'static str> {
    if input.is_empty() {
        return Err("empty COBS frame");
    }
    let mut output = Vec::with_capacity(input.len());
    let mut idx = 0usize;

    while idx < input.len() {
        let code = input[idx];
        if code == 0 {
            return Err("unexpected zero byte in COBS payload");
        }
        idx += 1;
        let copy_len = (code as usize) - 1;
        if idx + copy_len > input.len() {
            return Err("truncated COBS frame");
        }
        output.extend_from_slice(&input[idx..idx + copy_len]);
        idx += copy_len;
        if code < 0xFF && idx < input.len() {
            output.push(0);
        }
    }
    Ok(output)
}

/// Encode a `TelemetryFrame` into raw binary payload (before COBS):
/// `[MAGIC:1][TYPE:1][FLAGS:1][CH_COUNT:1][TS_US:8][CH_0..N:4*N][QUAT?:16][CRC16:2]`
pub fn encode_binary_frame(frame: &TelemetryFrame) -> Vec<u8> {
    let ch_count = frame.channels.len().min(MAX_CHANNELS);
    let has_quat = frame.quaternion.is_some();
    let flags: u8 = if has_quat { 0x01 } else { 0x00 };

    let payload_len = 4 + 8 + ch_count * 4 + if has_quat { 16 } else { 0 };
    let mut buf = Vec::with_capacity(payload_len + 2);

    buf.push(FRAME_MAGIC);
    buf.push(MSG_TELEMETRY);
    buf.push(flags);
    buf.push(ch_count as u8);
    buf.extend_from_slice(&frame.timestamp_us.to_le_bytes());

    for &val in frame.channels.iter().take(ch_count) {
        buf.extend_from_slice(&val.to_le_bytes());
    }
    if let Some(q) = frame.quaternion {
        for &comp in &q {
            buf.extend_from_slice(&comp.to_le_bytes());
        }
    }

    let crc = crc16_ccitt(&buf);
    buf.extend_from_slice(&crc.to_le_bytes());
    buf
}

/// Decode a raw binary payload (after COBS decoding) into a `TelemetryFrame`.
pub fn decode_binary_frame(raw: &[u8]) -> Result<TelemetryFrame, &'static str> {
    if raw.len() < 14 {
        return Err("frame too short");
    }
    if raw[0] != FRAME_MAGIC {
        return Err("invalid magic byte");
    }
    if raw[1] != MSG_TELEMETRY {
        return Err("unsupported message type");
    }

    let flags = raw[2];
    let has_quat = (flags & 0x01) != 0;
    let ch_count = raw[3] as usize;
    if ch_count > MAX_CHANNELS {
        return Err("channel count exceeds MAX_CHANNELS");
    }

    let expected_len = 4 + 8 + ch_count * 4 + if has_quat { 16 } else { 0 } + 2;
    if raw.len() != expected_len {
        return Err("frame length mismatch");
    }

    let body = &raw[..raw.len() - 2];
    let recv_crc = u16::from_le_bytes([raw[raw.len() - 2], raw[raw.len() - 1]]);
    let calc_crc = crc16_ccitt(body);
    if recv_crc != calc_crc {
        return Err("CRC16 mismatch");
    }

    let mut ts_bytes = [0u8; 8];
    ts_bytes.copy_from_slice(&raw[4..12]);
    let timestamp_us = u64::from_le_bytes(ts_bytes);

    let mut offset = 12;
    let mut channels = Vec::with_capacity(ch_count);
    for _ in 0..ch_count {
        let mut fbytes = [0u8; 4];
        fbytes.copy_from_slice(&raw[offset..offset + 4]);
        channels.push(f32::from_le_bytes(fbytes));
        offset += 4;
    }

    let quaternion = if has_quat {
        let mut q = [0.0f32; 4];
        for comp in &mut q {
            let mut fbytes = [0u8; 4];
            fbytes.copy_from_slice(&raw[offset..offset + 4]);
            *comp = f32::from_le_bytes(fbytes);
            offset += 4;
        }
        Some(q)
    } else {
        None
    };

    Ok(TelemetryFrame {
        timestamp_us,
        channels,
        quaternion,
    })
}

/// Encode a `TelemetryFrame` into a COBS-framed wire packet terminated by `0x00`.
pub fn encode_cobs_packet(frame: &TelemetryFrame) -> Vec<u8> {
    let raw = encode_binary_frame(frame);
    let mut encoded = cobs_encode(&raw);
    encoded.push(0x00);
    encoded
}

/// Decode a COBS-framed wire packet (without trailing `0x00`).
pub fn decode_cobs_packet(packet: &[u8]) -> Result<TelemetryFrame, &'static str> {
    let raw = cobs_decode(packet)?;
    decode_binary_frame(&raw)
}

/// Encode a bidirectional parameter update for sending back to firmware (ASCII line format).
/// Rejects non-finite values and sanitizes parameter names to prevent serial command injection.
/// Example: `SET kp 4.250000\n`
pub fn encode_param_line(name: &str, value: f32) -> Vec<u8> {
    if !value.is_finite() {
        return Vec::new();
    }
    let clean_name: String = name
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .collect();
    if clean_name.is_empty() {
        return Vec::new();
    }
    format!("SET {} {:.6}\n", clean_name, value).into_bytes()
}

/// Fallback parser for plain CSV telemetry lines (`timestamp_us,ch0,ch1,...` or `ch0,ch1,...`).
/// Allows instant plug-and-play with standard `Serial.println()` sketches.
pub fn parse_csv_line(line: &str, fallback_ts_us: u64) -> Option<TelemetryFrame> {
    let trimmed = line.trim();
    if trimmed.is_empty() || trimmed.starts_with('#') {
        return None;
    }
    let parts: Vec<&str> = trimmed.split(',').collect();
    if parts.is_empty() {
        return None;
    }

    let mut values: Vec<f32> = Vec::with_capacity(parts.len().min(MAX_CHANNELS));
    for p in parts.iter().take(MAX_CHANNELS) {
        let token = p.trim();
        // Support both plain CSV ("12.5, 34.0") and Serial Studio key:value ("angle:12.5, pwm:34.0")
        let num_str = token
            .rsplit_once(':')
            .map(|(_, v)| v.trim())
            .unwrap_or(token);
        let v = num_str.parse::<f32>().ok()?;
        if !v.is_finite() {
            return None;
        }
        values.push(v);
    }

    if values.is_empty() {
        return None;
    }

    Some(TelemetryFrame {
        timestamp_us: fallback_ts_us,
        channels: values,
        quaternion: None,
    })
}

/// Pack a batch of `TelemetryFrame`s into a compact binary WebSocket message for 60fps UI streaming.
/// Layout:
/// `[COUNT:u16][CH_COUNT:u8][HAS_QUAT:u8]` followed by COUNT records of:
/// `[TS_US:f64 (8B)][CHANNELS:f32*CH_COUNT][QUAT?:f32*4]`
pub fn pack_ws_batch(frames: &[TelemetryFrame]) -> Vec<u8> {
    if frames.is_empty() {
        return Vec::new();
    }
    let count = frames.len().min(u16::MAX as usize);
    let ch_count = frames[0].channels.len().min(MAX_CHANNELS);
    if ch_count == 0 {
        return Vec::new();
    }
    let has_quat = frames[0].quaternion.is_some();

    let record_size = 8 + ch_count * 4 + if has_quat { 16 } else { 0 };
    let mut out = Vec::with_capacity(4 + count * record_size);

    out.extend_from_slice(&(count as u16).to_le_bytes());
    out.push(ch_count as u8);
    out.push(if has_quat { 1 } else { 0 });

    for f in frames.iter().take(count) {
        out.extend_from_slice(&(f.timestamp_us as f64).to_le_bytes());
        for i in 0..ch_count {
            let v = f.channels.get(i).copied().unwrap_or(0.0);
            out.extend_from_slice(&v.to_le_bytes());
        }
        if has_quat {
            let q = f.quaternion.unwrap_or([1.0, 0.0, 0.0, 0.0]);
            for comp in q {
                out.extend_from_slice(&comp.to_le_bytes());
            }
        }
    }
    out
}
