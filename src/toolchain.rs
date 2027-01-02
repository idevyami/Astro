use crate::process_tree::{configure_command, ProcessTree};
use crate::workspace::{is_symlink_or_reparse, is_within_root};
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
use tokio::io::{AsyncRead, AsyncReadExt};
use tokio::process::Command;

const MAX_CLI_OUTPUT_BYTES: usize = 2 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BoardDefinition {
    pub id: String,
    pub name: String,
    pub fqbn: String,
    pub mcu: String,
    pub clock_mhz: u32,
    pub flash_kb: u32,
    pub ram_kb: u32,
    pub default_baud: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ElfSymbolInfo {
    pub name: String,
    pub size_bytes: u64,
    pub section: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BuildMemoryDelta {
    pub flash_delta: i64,
    pub ram_delta: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BuildMemoryUsage {
    pub flash_used: u64,
    pub flash_max: u64,
    pub flash_pct: f32,
    pub ram_used: u64,
    pub ram_max: u64,
    pub ram_pct: f32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub delta: Option<BuildMemoryDelta>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub top_symbols: Vec<ElfSymbolInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CoreStatus {
    pub id: String,
    pub name: String,
    pub boards: String,
    pub installed: bool,
    pub version: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BuildResult {
    pub success: bool,
    pub toolchain_found: bool,
    pub command: String,
    pub stdout: String,
    pub stderr: String,
    pub duration_ms: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error_kind: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub memory: Option<BuildMemoryUsage>,
}

fn invalid_input_result(message: String) -> BuildResult {
    BuildResult {
        success: false,
        toolchain_found: true,
        command: String::new(),
        stdout: String::new(),
        stderr: message,
        duration_ms: 0,
        error_kind: Some("invalid_input".to_string()),
        memory: None,
    }
}

fn cancelled_result(command: String, start: Instant) -> BuildResult {
    BuildResult {
        success: false,
        toolchain_found: true,
        command,
        stdout: String::new(),
        stderr: "Operation cancelled by user.".to_string(),
        duration_ms: start.elapsed().as_millis() as u64,
        error_kind: Some("cancelled".to_string()),
        memory: None,
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LibraryInfo {
    pub name: String,
    pub version: String,
    pub author: String,
    pub category: String,
    pub sentence: String,
    pub installed: bool,
}

const EMBEDDED_BOARD_CATALOG: &str = include_str!("../web/src/boards.json");

pub fn supported_boards() -> Vec<BoardDefinition> {
    serde_json::from_str(EMBEDDED_BOARD_CATALOG)
        .expect("embedded web/src/boards.json board catalog must be valid")
}

pub fn curated_robotics_libraries() -> Vec<LibraryInfo> {
    let entries = [
        ("Simple FOC", "Askuric", "MOTOR", "Field Oriented Control (FOC) for BLDC & Stepper motors on ESP32, STM32, Teensy, Arduino."),
        ("ESP32Servo", "Kevin Harrington", "ACTUATOR", "Hardware LEDC PWM Servo & Brushless ESC control for ESP32 / ESP32-S3."),
        ("AccelStepper", "Mike McCauley", "MOTOR", "Non-blocking multi-stepper motor acceleration, microstepping & position control."),
        ("Adafruit PWM Servo Driver Library", "Adafruit", "ACTUATOR", "PCA9685 16-channel 12-bit I2C PWM driver for robotic arms & hexapods."),
        ("Adafruit MPU6050", "Adafruit", "IMU", "I2C 6-DoF Accelerometer + Gyroscope driver for attitude & balancing robots."),
        ("Adafruit BNO08x", "Adafruit", "IMU", "9-DoF IMU with onboard hardware sensor fusion and direct quaternion output."),
        ("Madgwick", "Arduino", "MATH", "Fast 6/9-DoF quaternion attitude sensor fusion filter for real-time IMUs."),
        ("PID", "Brett Beauregard", "MATH", "Deterministic real-time PID feedback control loop with anti-windup."),
        ("BasicLinearAlgebra", "Tom Stewart", "MATH", "Lightweight matrix math & Kalman filter linear algebra for microcontrollers."),
        ("VL53L0X", "Pololu", "SENSOR", "Laser Time-of-Flight (ToF) millimeter-precision distance sensor over I2C."),
        ("AS5600", "Rob Tillaart", "SENSOR", "12-bit contactless magnetic rotary encoder driver for closed-loop BLDC control."),
        ("NewPing", "Tim Eckel", "SENSOR", "Fast non-blocking ultrasonic rangefinder driver for HC-SR04 & multi-sensor arrays."),
        ("CAN", "Sandeep Mistry", "COMMS", "CAN Bus driver for MCP2515 & ESP32 TWAI robotics actuator networks."),
        ("RF24", "TMRh20", "COMMS", "Low-latency 2.4GHz nRF24L01+ wireless telemetry & RC link library."),
        ("PacketSerial", "Christopher Baker", "COMMS", "COBS & SLIP framed binary serial protocol library (compatible with ASTRO)."),
        ("ArduinoJson", "Benoit Blanchon", "COMMS", "Zero-allocation JSON serialization for embedded config & telemetry."),
        ("Adafruit SSD1306", "Adafruit", "DISPLAY", "Crisp 128x64 I2C/SPI OLED telemetry screen driver for robot status."),
        ("FastLED", "Daniel Garcia", "DISPLAY", "High-speed addressable RGB LED strip driver for robot state indicators."),
    ];

    entries
        .into_iter()
        .map(|(name, author, category, sentence)| LibraryInfo {
            name: name.into(),
            version: "latest".into(),
            author: author.into(),
            category: category.into(),
            sentence: sentence.into(),
            installed: false,
        })
        .collect()
}

pub async fn detect_arduino_cli() -> Option<String> {
    let out = run_command_bounded("arduino-cli", &["version"], 5)
        .await
        .ok()?;
    if out.status.success() {
        Some(out.stdout.trim().to_string())
    } else {
        None
    }
}

pub fn validate_search_query(query: &str) -> Result<&str, String> {
    if query.chars().any(|c| c.is_control()) {
        return Err("Library search query contains invalid control characters.".to_string());
    }
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Ok("");
    }
    if trimmed.len() > 128 {
        return Err("Library search query is too long (max 128 characters).".to_string());
    }
    if trimmed.starts_with('-') {
        return Err("Library search query cannot start with '-'.".to_string());
    }
    Ok(trimmed)
}

pub async fn search_libraries(query: &str) -> Result<Vec<LibraryInfo>, String> {
    let trimmed = validate_search_query(query)?;
    if trimmed.is_empty() {
        return Ok(curated_robotics_libraries());
    }

    let out = run_command_bounded(
        "arduino-cli",
        &["lib", "search", trimmed, "--format", "json"],
        15,
    )
    .await
    .map_err(|err| match err {
        BoundedError::Spawn(e) if e.kind() == std::io::ErrorKind::NotFound => {
            "arduino-cli not detected in PATH — showing matching curated robotics libraries."
                .to_string()
        }
        BoundedError::Spawn(e) => format!("Failed to launch arduino-cli: {}", e),
        BoundedError::Timeout => "arduino-cli library search timed out.".to_string(),
        BoundedError::TimeoutCleanup(err) => format!(
            "arduino-cli library search timed out; process cleanup warning: {}",
            err
        ),
        BoundedError::Cancelled => "arduino-cli library search was cancelled.".to_string(),
        BoundedError::CancelledCleanup(err) => format!(
            "arduino-cli library search was cancelled; process cleanup warning: {}",
            err
        ),
        BoundedError::Wait(e) => format!("Failed while waiting for arduino-cli: {}", e),
    })?;

    if !out.status.success() {
        return Err(out.stderr);
    }

    let val: serde_json::Value =
        serde_json::from_str(&out.stdout).map_err(|e| format!("Invalid JSON: {}", e))?;

    let mut results = Vec::new();
    if let Some(libs) = val.get("libraries").and_then(|v| v.as_array()) {
        for lib in libs.iter().take(30) {
            let name = lib
                .get("name")
                .and_then(|v| v.as_str())
                .unwrap_or_default()
                .to_string();
            let latest = lib.get("latest");
            let version = latest
                .and_then(|l| l.get("version"))
                .and_then(|v| v.as_str())
                .unwrap_or("latest")
                .to_string();
            let author = latest
                .and_then(|l| l.get("author"))
                .and_then(|v| v.as_str())
                .unwrap_or("Community")
                .to_string();
            let category = latest
                .and_then(|l| l.get("category"))
                .and_then(|v| v.as_str())
                .unwrap_or("COMMUNITY")
                .to_uppercase();
            let sentence = latest
                .and_then(|l| l.get("sentence"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            if !name.is_empty() {
                results.push(LibraryInfo {
                    name,
                    version,
                    author,
                    category,
                    sentence,
                    installed: false,
                });
            }
        }
    }
    Ok(results)
}

pub fn validate_library_name(name: &str) -> Result<&str, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("Library name cannot be empty.".to_string());
    }
    if trimmed.len() > 128 {
        return Err("Library name is too long (max 128 characters).".to_string());
    }
    if trimmed.starts_with('-') {
        return Err("Library name cannot start with '-'.".to_string());
    }
    if trimmed.chars().any(|c| c.is_control()) {
        return Err("Library name contains invalid control characters.".to_string());
    }
    if trimmed.contains("..")
        || !trimmed.chars().all(|c| {
            c.is_ascii_alphanumeric()
                || matches!(c, ' ' | '_' | '-' | '.' | '+' | '@' | '(' | ')' | '#')
        })
    {
        return Err(format!(
            "Library name '{}' contains invalid characters.",
            trimmed
        ));
    }
    Ok(trimmed)
}

pub fn validate_custom_library<'a>(
    kind: &'a str,
    source: &'a str,
) -> Result<(&'a str, &'a str), String> {
    let clean_kind = kind.trim();
    if clean_kind != "git" && clean_kind != "zip" {
        return Err(format!(
            "Invalid custom library kind '{}'. Expected 'git' or 'zip'.",
            kind
        ));
    }
    let clean_source = source.trim();
    if clean_source.is_empty() {
        return Err("Library source URL or ZIP path cannot be empty.".to_string());
    }
    if clean_source.len() > 512 {
        return Err("Library source is too long (max 512 characters).".to_string());
    }
    if clean_source.starts_with('-') || clean_source.chars().any(|c| c.is_control()) {
        return Err(
            "Library source contains invalid control characters or a leading '-'.".to_string(),
        );
    }
    if clean_kind == "git" && clean_source.chars().any(|c| c.is_whitespace()) {
        return Err("Git library source cannot contain whitespace.".to_string());
    }
    if clean_kind == "zip" && !clean_source.to_ascii_lowercase().ends_with(".zip") {
        return Err("ZIP library source must point to a .zip file.".to_string());
    }
    if clean_kind == "git"
        && !clean_source.starts_with("https://")
        && !clean_source.starts_with("http://")
        && !clean_source.starts_with("git://")
        && !clean_source.starts_with("ssh://")
    {
        return Err(
            "Git library source must start with https://, http://, git://, or ssh://.".to_string(),
        );
    }
    Ok((clean_kind, clean_source))
}

pub fn validate_core_id(core_id: &str) -> Result<&str, String> {
    let trimmed = core_id.trim();
    if trimmed.is_empty() {
        return Err(
            "Board core ID cannot be empty (e.g. 'esp32:esp32' or 'arduino:avr').".to_string(),
        );
    }
    if trimmed.len() > 128 || trimmed.starts_with('-') {
        return Err(format!("Invalid board core ID '{}'.", trimmed));
    }
    if !trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, ':' | '_' | '-' | '.' | '@'))
    {
        return Err(format!(
            "Board core ID '{}' contains invalid characters.",
            trimmed
        ));
    }
    let base = trimmed.split('@').next().unwrap_or("");
    let mut parts = base.split(':');
    match (parts.next(), parts.next(), parts.next()) {
        (Some(pkg), Some(arch), None) if !pkg.is_empty() && !arch.is_empty() => Ok(trimmed),
        _ => Err(format!(
            "Invalid board core ID '{}'. Expected format 'packager:arch' (e.g. esp32:esp32).",
            trimmed
        )),
    }
}

pub fn validate_fqbn(fqbn: &str) -> Result<&str, String> {
    if fqbn.chars().any(|c| c.is_control()) {
        return Err("Board FQBN contains invalid control characters.".to_string());
    }
    let trimmed = fqbn.trim();
    if trimmed.is_empty() {
        return Err("Board FQBN cannot be empty (e.g. 'esp32:esp32:esp32').".to_string());
    }
    if trimmed.len() > 256 || trimmed.starts_with('-') {
        return Err(format!("Invalid board FQBN '{}'.", trimmed));
    }
    if trimmed.chars().any(|c| c.is_whitespace()) {
        return Err(format!(
            "Board FQBN '{}' contains invalid whitespace.",
            trimmed
        ));
    }
    if !trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, ':' | '_' | '-' | '.' | '=' | ','))
    {
        return Err(format!(
            "Board FQBN '{}' contains invalid characters.",
            trimmed
        ));
    }
    let parts: Vec<&str> = trimmed.split(':').collect();
    if parts.len() < 3 || parts.len() > 4 {
        return Err(format!(
            "Invalid board FQBN '{}'. Expected format 'vendor:arch:board' (e.g. esp32:esp32:esp32).",
            trimmed
        ));
    }
    if parts[0].is_empty()
        || parts[1].is_empty()
        || parts[2].is_empty()
        || parts[0].starts_with('-')
        || parts[1].starts_with('-')
        || parts[2].starts_with('-')
    {
        return Err(format!(
            "Invalid board FQBN '{}'. Vendor, architecture, and board ID must be non-empty.",
            trimmed
        ));
    }
    if let Some(opts) = parts.get(3) {
        if opts.is_empty() {
            return Err(format!(
                "Invalid board FQBN '{}': trailing ':' with empty options.",
                trimmed
            ));
        }
    }
    Ok(trimmed)
}

pub fn validate_serial_port(port: &str) -> Result<&str, String> {
    if port.chars().any(|c| c.is_control()) {
        return Err("Serial port contains invalid control characters.".to_string());
    }
    let trimmed = port.trim();
    if trimmed.is_empty() {
        return Err("No serial port selected. Connect your Arduino / ESP32 via USB and pick its COM port first.".to_string());
    }
    if trimmed.len() > 256 || trimmed.starts_with('-') {
        return Err(format!("Invalid serial port '{}'.", trimmed));
    }
    if trimmed.chars().any(|c| c.is_whitespace()) {
        return Err(format!(
            "Serial port '{}' contains invalid whitespace.",
            trimmed
        ));
    }
    if trimmed.contains("..") {
        return Err(format!("Invalid serial port '{}'.", trimmed));
    }
    Ok(trimmed)
}

pub fn validate_ota_host(host: &str) -> Result<&str, String> {
    let trimmed = host.trim();
    if trimmed.is_empty() {
        return Err(
            "OTA host IP or hostname is required (e.g. 192.168.1.42 or esp32-robot.local)."
                .to_string(),
        );
    }
    if trimmed.len() > 253 || trimmed.starts_with('-') {
        return Err(format!("Invalid OTA host '{}'.", trimmed));
    }
    if trimmed.parse::<std::net::IpAddr>().is_ok() {
        return Ok(trimmed);
    }
    let valid_hostname = !trimmed.starts_with('.')
        && !trimmed.ends_with('.')
        && trimmed.split('.').all(|label| {
            !label.is_empty()
                && label.len() <= 63
                && !label.starts_with('-')
                && !label.ends_with('-')
                && label.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
        });
    if valid_hostname {
        Ok(trimmed)
    } else {
        Err(format!("Invalid OTA host '{}'. Provide a valid IPv4/IPv6 address or hostname without spaces or special characters.", trimmed))
    }
}

pub async fn install_library(name: &str) -> BuildResult {
    install_library_cancellable(name, None).await
}

pub async fn install_library_cancellable(name: &str, cancel: Option<&AtomicBool>) -> BuildResult {
    let start = Instant::now();
    let clean = match validate_library_name(name) {
        Ok(n) => n,
        Err(e) => return invalid_input_result(e),
    };
    let cmd_str = format!("arduino-cli lib install \"{}\"", clean);
    run_cli_cmd_cancellable(&["lib", "install", clean], cmd_str, start, 180, cancel).await
}

pub async fn install_library_custom(kind: &str, source: &str) -> BuildResult {
    install_library_custom_cancellable(kind, source, None).await
}

pub async fn install_library_custom_cancellable(
    kind: &str,
    source: &str,
    cancel: Option<&AtomicBool>,
) -> BuildResult {
    let start = Instant::now();
    let (clean_kind, clean_source) = match validate_custom_library(kind, source) {
        Ok(pair) => pair,
        Err(e) => return invalid_input_result(e),
    };
    let flag = if clean_kind == "zip" {
        "--zip-path"
    } else {
        "--git-url"
    };
    let cmd_str = format!("arduino-cli lib install {} \"{}\"", flag, clean_source);
    run_cli_cmd_with_timeout_env_cancel(
        &["lib", "install", flag, clean_source],
        cmd_str,
        start,
        180,
        &[("ARDUINO_LIBRARY_ENABLE_UNSAFE_INSTALL", "true")],
        cancel,
    )
    .await
}

pub fn parse_memory_usage(stdout: &str) -> Option<BuildMemoryUsage> {
    let mut flash_used = None;
    let mut flash_max = None;
    let mut ram_used = None;
    let mut ram_max = None;

    for line in stdout.lines() {
        let lower = line.to_lowercase();
        if lower.contains("sketch uses") && lower.contains("program storage") {
            let nums = extract_numbers(line);
            if nums.len() >= 3 {
                flash_used = Some(nums[0]);
                flash_max = Some(nums[2]);
            }
        } else if lower.contains("global variables use") && lower.contains("dynamic memory") {
            let nums = extract_numbers(line);
            if nums.len() >= 4 {
                ram_used = Some(nums[0]);
                ram_max = Some(nums[3]);
            } else if nums.len() >= 3 {
                ram_used = Some(nums[0]);
                ram_max = Some(nums[2]);
            }
        }
    }

    match (flash_used, flash_max) {
        (Some(fu), Some(fm)) if fm > 0 => {
            let ru = ram_used.unwrap_or(0);
            let rm = ram_max.unwrap_or(1);
            Some(BuildMemoryUsage {
                flash_used: fu,
                flash_max: fm,
                flash_pct: ((fu as f64 / fm as f64) * 100.0) as f32,
                ram_used: ru,
                ram_max: rm,
                ram_pct: if rm > 0 {
                    ((ru as f64 / rm as f64) * 100.0) as f32
                } else {
                    0.0
                },
                delta: None,
                top_symbols: Vec::new(),
            })
        }
        _ => None,
    }
}

fn extract_numbers(line: &str) -> Vec<u64> {
    let mut nums = Vec::new();
    let mut cur = String::new();
    for ch in line.chars() {
        if ch.is_ascii_digit() {
            cur.push(ch);
        } else if !cur.is_empty() {
            if let Ok(v) = cur.parse::<u64>() {
                nums.push(v);
            }
            cur.clear();
        }
    }
    if !cur.is_empty() {
        if let Ok(v) = cur.parse::<u64>() {
            nums.push(v);
        }
    }
    nums
}

/// Appends actionable recovery hints for common COM port, missing board core, and OTA failures.
pub fn enhance_cli_error(stderr: &str, stdout: &str, fqbn: Option<&str>, is_ota: bool) -> String {
    let combined = format!("{}\n{}", stderr, stdout).to_lowercase();
    let mut out = stderr.to_string();
    let mut hints: Vec<String> = Vec::new();

    let port_busy = combined.contains("access is denied")
        || combined.contains("permissionerror")
        || combined.contains("could not open port")
        || combined.contains("port is busy")
        || combined.contains("resource busy")
        || combined.contains("ser_open(): can't open device")
        || combined.contains("device or resource busy");
    if port_busy {
        hints.push(
            "[ASTRO Hint] Serial COM port is busy or locked by another program. Close Arduino IDE, PlatformIO, PuTTY, or other Serial Monitors using this port, or unplug and reconnect the USB cable.".to_string(),
        );
    }

    let missing_core = (combined.contains("platform '") && combined.contains("not found"))
        || combined.contains("platform not installed")
        || combined.contains("no platform")
        || combined.contains("unknown fqbn")
        || (combined.contains("error getting build properties") && combined.contains("platform"))
        || (combined.contains("core") && combined.contains("not installed"));
    if missing_core {
        let core_id = fqbn
            .and_then(|f| {
                let mut parts = f.split(':');
                match (parts.next(), parts.next()) {
                    (Some(a), Some(b)) if !a.is_empty() && !b.is_empty() => {
                        Some(format!("{}:{}", a, b))
                    }
                    _ => None,
                }
            })
            .unwrap_or_else(|| "esp32:esp32".to_string());
        hints.push(format!(
            "[ASTRO Hint] Required board core ({}) is not installed. Install it in Toolchain Manager or run: arduino-cli core install {}",
            core_id, core_id
        ));
    }

    let ota_failure = is_ota
        || combined.contains("espota")
        || combined.contains("no response from device")
        || combined.contains("authentication failed")
        || (combined.contains("ota")
            && (combined.contains("timed out")
                || combined.contains("refused")
                || combined.contains("failed")));
    if ota_failure {
        hints.push(
            "[ASTRO Hint] OTA upload failed. Verify that: (1) the board is powered and reachable on the same Wi-Fi/LAN subnet, (2) ArduinoOTA is running in the current firmware, (3) Windows Firewall allows UDP/TCP port 3232/8266, and (4) the OTA password matches.".to_string(),
        );
    }

    if !hints.is_empty() {
        if !out.is_empty() && !out.ends_with('\n') {
            out.push('\n');
        }
        out.push('\n');
        out.push_str(&hints.join("\n"));
    }
    out
}

#[derive(Debug)]
struct BoundedOutput {
    status: std::process::ExitStatus,
    stdout: String,
    stderr: String,
    stdout_truncated: bool,
    stderr_truncated: bool,
}

#[derive(Debug)]
enum BoundedError {
    Spawn(std::io::Error),
    Timeout,
    TimeoutCleanup(String),
    Cancelled,
    CancelledCleanup(String),
    Wait(std::io::Error),
}

async fn read_capped<R: AsyncRead + Unpin>(mut reader: R, limit: usize) -> (Vec<u8>, bool) {
    let mut out = Vec::new();
    let mut buf = [0u8; 8192];
    let mut truncated = false;
    loop {
        match reader.read(&mut buf).await {
            Ok(0) => break,
            Ok(n) => {
                if out.len() < limit {
                    let take = (limit - out.len()).min(n);
                    out.extend_from_slice(&buf[..take]);
                    if take < n {
                        truncated = true;
                    }
                } else {
                    truncated = true;
                }
            }
            Err(_) => break,
        }
    }
    (out, truncated)
}

async fn wait_for_cancel(flag: &AtomicBool) {
    while !flag.load(Ordering::Relaxed) {
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
}

/// Runs an external program with a hard timeout, bounded stdout/stderr capture, optional
/// environment overrides, and child-process cleanup on timeout or cancellation.
async fn run_command_bounded_with_options(
    program: &str,
    args: &[&str],
    timeout_secs: u64,
    env: &[(&str, &str)],
    cancel: Option<&AtomicBool>,
) -> Result<BoundedOutput, BoundedError> {
    if cancel.is_some_and(|flag| flag.load(Ordering::Relaxed)) {
        return Err(BoundedError::Cancelled);
    }
    let mut cmd = Command::new(program);
    cmd.args(args)
        .envs(env.iter().copied())
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    configure_command(&mut cmd);
    let mut child = cmd.spawn().map_err(BoundedError::Spawn)?;
    let mut tree = ProcessTree::attach(&child);
    let stdout = match child.stdout.take() {
        Some(stdout) => stdout,
        None => {
            let _ = tree.terminate(&mut child).await;
            return Err(BoundedError::Spawn(std::io::Error::other(
                "missing stdout pipe",
            )));
        }
    };
    let stderr = match child.stderr.take() {
        Some(stderr) => stderr,
        None => {
            let _ = tree.terminate(&mut child).await;
            return Err(BoundedError::Spawn(std::io::Error::other(
                "missing stderr pipe",
            )));
        }
    };

    let work = async {
        let (status, out, err) = tokio::join!(
            child.wait(),
            read_capped(stdout, MAX_CLI_OUTPUT_BYTES),
            read_capped(stderr, MAX_CLI_OUTPUT_BYTES)
        );
        (status, out, err)
    };

    let result = match cancel {
        Some(flag) => {
            tokio::select! {
                biased;
                res = tokio::time::timeout(Duration::from_secs(timeout_secs), work) => res,
                _ = wait_for_cancel(flag) => {
                    return match tree.terminate(&mut child).await {
                        Ok(()) => Err(BoundedError::Cancelled),
                        Err(err) => Err(BoundedError::CancelledCleanup(err)),
                    };
                }
            }
        }
        None => tokio::time::timeout(Duration::from_secs(timeout_secs), work).await,
    };

    match result {
        Ok((Ok(status), (out, out_trunc), (err, err_trunc))) => {
            tree.disarm();
            Ok(BoundedOutput {
                status,
                stdout: String::from_utf8_lossy(&out).to_string(),
                stderr: String::from_utf8_lossy(&err).to_string(),
                stdout_truncated: out_trunc,
                stderr_truncated: err_trunc,
            })
        }
        Ok((Err(e), _, _)) => {
            if let Err(cleanup_err) = tree.terminate(&mut child).await {
                tracing::warn!("process cleanup failed after wait error: {}", cleanup_err);
            }
            Err(BoundedError::Wait(e))
        }
        Err(_) => match tree.terminate(&mut child).await {
            Ok(()) => Err(BoundedError::Timeout),
            Err(err) => Err(BoundedError::TimeoutCleanup(err)),
        },
    }
}

async fn run_command_bounded(
    program: &str,
    args: &[&str],
    timeout_secs: u64,
) -> Result<BoundedOutput, BoundedError> {
    run_command_bounded_with_options(program, args, timeout_secs, &[], None).await
}

fn classify_cli_failure(stderr: &str, stdout: &str, args: &[&str]) -> &'static str {
    let combined = format!("{}\n{}", stderr, stdout).to_lowercase();
    let device_unavailable = combined.contains("access is denied")
        || combined.contains("permissionerror")
        || combined.contains("could not open port")
        || combined.contains("port is busy")
        || combined.contains("resource busy")
        || combined.contains("device or resource busy")
        || combined.contains("ser_open(): can't open device");
    if device_unavailable {
        return "device_unavailable";
    }
    match args.first().copied() {
        Some("compile") if args.contains(&"--upload") => "upload_failed",
        Some("compile") => "compile_failed",
        Some("lib") | Some("core") => "install_failed",
        _ => "command_failed",
    }
}

async fn run_cli_cmd_with_timeout_env_cancel(
    args: &[&str],
    cmd_str: String,
    start: Instant,
    timeout_secs: u64,
    env: &[(&str, &str)],
    cancel: Option<&AtomicBool>,
) -> BuildResult {
    match run_command_bounded_with_options("arduino-cli", args, timeout_secs, env, cancel).await {
        Ok(out) => {
            let mut stdout = out.stdout;
            let mut stderr = out.stderr;
            if out.stdout_truncated {
                stdout.push_str("\n... [stdout truncated at 2 MiB]");
            }
            if out.stderr_truncated {
                stderr.push_str("\n... [stderr truncated at 2 MiB]");
            }
            let success = out.status.success();
            let error_kind = if success {
                None
            } else {
                Some(classify_cli_failure(&stderr, &stdout, args).to_string())
            };
            let memory = if success {
                parse_memory_usage(&stdout)
            } else {
                None
            };
            BuildResult {
                success,
                toolchain_found: true,
                command: cmd_str,
                stdout,
                stderr,
                duration_ms: start.elapsed().as_millis() as u64,
                error_kind,
                memory,
            }
        }
        Err(BoundedError::Spawn(e)) => {
            let (toolchain_found, error_kind, stderr) = match e.kind() {
                std::io::ErrorKind::NotFound => (
                    false,
                    "toolchain_missing",
                    "arduino-cli is not installed in PATH.\n\nInstall it in 10 seconds:\n  winget install ArduinoSA.CLI\n  arduino-cli config set library.enable_unsafe_install true".to_string(),
                ),
                std::io::ErrorKind::PermissionDenied => (
                    true,
                    "permission_denied",
                    format!("Permission denied while launching arduino-cli: {}", e),
                ),
                _ => (
                    true,
                    "spawn_failed",
                    format!("Failed to launch arduino-cli: {}", e),
                ),
            };
            BuildResult {
                success: false,
                toolchain_found,
                command: cmd_str,
                stdout: String::new(),
                stderr,
                duration_ms: start.elapsed().as_millis() as u64,
                error_kind: Some(error_kind.to_string()),
                memory: None,
            }
        }
        Err(BoundedError::Timeout) => BuildResult {
            success: false,
            toolchain_found: true,
            command: cmd_str,
            stdout: String::new(),
            stderr: format!(
                "Command timed out after {} seconds. Check your internet connection, USB cable, or retry.",
                timeout_secs
            ),
            duration_ms: start.elapsed().as_millis() as u64,
            error_kind: Some("timeout".to_string()),
            memory: None,
        },
        Err(BoundedError::TimeoutCleanup(err)) => BuildResult {
            success: false,
            toolchain_found: true,
            command: cmd_str,
            stdout: String::new(),
            stderr: format!(
                "Command timed out after {} seconds. Check your internet connection, USB cable, or retry.\nProcess cleanup warning: {}",
                timeout_secs, err
            ),
            duration_ms: start.elapsed().as_millis() as u64,
            error_kind: Some("timeout".to_string()),
            memory: None,
        },
        Err(BoundedError::Cancelled) => BuildResult {
            success: false,
            toolchain_found: true,
            command: cmd_str,
            stdout: String::new(),
            stderr: "Operation cancelled by user.".to_string(),
            duration_ms: start.elapsed().as_millis() as u64,
            error_kind: Some("cancelled".to_string()),
            memory: None,
        },
        Err(BoundedError::CancelledCleanup(err)) => BuildResult {
            success: false,
            toolchain_found: true,
            command: cmd_str,
            stdout: String::new(),
            stderr: format!(
                "Operation cancelled by user.\nProcess cleanup warning: {}",
                err
            ),
            duration_ms: start.elapsed().as_millis() as u64,
            error_kind: Some("cancelled".to_string()),
            memory: None,
        },
        Err(BoundedError::Wait(e)) => BuildResult {
            success: false,
            toolchain_found: true,
            command: cmd_str,
            stdout: String::new(),
            stderr: format!("Failed while waiting for arduino-cli: {}", e),
            duration_ms: start.elapsed().as_millis() as u64,
            error_kind: Some("spawn_failed".to_string()),
            memory: None,
        },
    }
}

async fn run_cli_cmd_cancellable(
    args: &[&str],
    cmd_str: String,
    start: Instant,
    timeout_secs: u64,
    cancel: Option<&AtomicBool>,
) -> BuildResult {
    run_cli_cmd_with_timeout_env_cancel(args, cmd_str, start, timeout_secs, &[], cancel).await
}

pub fn supported_board_cores() -> Vec<CoreStatus> {
    vec![
        CoreStatus {
            id: "esp32:esp32".into(),
            name: "Espressif ESP32 Core".into(),
            boards: "ESP32 DevKit v1, ESP32-S3, ESP32-C3".into(),
            installed: false,
            version: "—".into(),
        },
        CoreStatus {
            id: "arduino:avr".into(),
            name: "Arduino AVR Boards".into(),
            boards: "Arduino Uno R3, Nano, Mega 2560".into(),
            installed: false,
            version: "—".into(),
        },
        CoreStatus {
            id: "teensy:avr".into(),
            name: "PJRC Teensy Core".into(),
            boards: "Teensy 4.1, Teensy 4.0".into(),
            installed: false,
            version: "—".into(),
        },
        CoreStatus {
            id: "rp2040:rp2040".into(),
            name: "Raspberry Pi Pico / RP2040".into(),
            boards: "Raspberry Pi Pico, Pico W, RP2040 boards".into(),
            installed: false,
            version: "—".into(),
        },
        CoreStatus {
            id: "STMicroelectronics:stm32".into(),
            name: "STM32duino (STMicroelectronics)".into(),
            boards: "STM32F103 Blue Pill, Nucleo, Discovery".into(),
            installed: false,
            version: "—".into(),
        },
    ]
}

pub fn board_core_index_url(core_id: &str) -> Option<&'static str> {
    match core_id {
        "esp32:esp32" => Some("https://espressif.github.io/arduino-esp32/package_esp32_index.json"),
        "teensy:avr" => Some("https://www.pjrc.com/teensy/package_teensy_index.json"),
        "rp2040:rp2040" => Some(
            "https://github.com/earlephilhower/arduino-pico/releases/download/global/package_rp2040_index.json",
        ),
        "STMicroelectronics:stm32" => Some(
            "https://github.com/stm32duino/BoardManagerFiles/raw/main/package_stmicroelectronics_index.json",
        ),
        _ => None,
    }
}

pub async fn list_board_cores() -> Vec<CoreStatus> {
    let mut cores = supported_board_cores();

    if let Ok(out) =
        run_command_bounded("arduino-cli", &["core", "list", "--format", "json"], 10).await
    {
        if out.status.success() {
            if let Ok(val) = serde_json::from_str::<serde_json::Value>(&out.stdout) {
                let arr = val
                    .as_array()
                    .or_else(|| val.get("platforms").and_then(|p| p.as_array()));
                if let Some(platforms) = arr {
                    for p in platforms {
                        let pid = p.get("id").and_then(|v| v.as_str()).unwrap_or("");
                        let ver = p
                            .get("installed_version")
                            .or_else(|| p.get("installed"))
                            .and_then(|v| v.as_str())
                            .unwrap_or("installed");
                        if let Some(c) = cores.iter_mut().find(|c| c.id == pid) {
                            c.installed = true;
                            c.version = ver.to_string();
                        }
                    }
                }
            }
        }
    }
    cores
}

pub async fn install_board_core(core_id: &str) -> BuildResult {
    install_board_core_cancellable(core_id, None).await
}

pub async fn install_board_core_cancellable(
    core_id: &str,
    cancel: Option<&AtomicBool>,
) -> BuildResult {
    let start = Instant::now();
    let clean_core = match validate_core_id(core_id) {
        Ok(c) => c,
        Err(e) => return invalid_input_result(e),
    };
    let extra_url = board_core_index_url(clean_core);

    if let Some(url) = extra_url {
        if matches!(
            run_command_bounded_with_options(
                "arduino-cli",
                &["core", "update-index", "--additional-urls", url],
                60,
                &[],
                cancel,
            )
            .await,
            Err(BoundedError::Cancelled) | Err(BoundedError::CancelledCleanup(_))
        ) {
            return cancelled_result(
                format!("arduino-cli core update-index --additional-urls {}", url),
                start,
            );
        }
        let cmd_str = format!(
            "arduino-cli core install {} --additional-urls {}",
            clean_core, url
        );
        return run_cli_cmd_cancellable(
            &["core", "install", clean_core, "--additional-urls", url],
            cmd_str,
            start,
            300,
            cancel,
        )
        .await;
    }

    if matches!(
        run_command_bounded_with_options(
            "arduino-cli",
            &["core", "update-index"],
            60,
            &[],
            cancel,
        )
        .await,
        Err(BoundedError::Cancelled) | Err(BoundedError::CancelledCleanup(_))
    ) {
        return cancelled_result("arduino-cli core update-index".to_string(), start);
    }
    let cmd_str = format!("arduino-cli core install {}", clean_core);
    run_cli_cmd_cancellable(
        &["core", "install", clean_core],
        cmd_str,
        start,
        300,
        cancel,
    )
    .await
}

fn prepare_build_output_dir(sketch_dir: &Path) -> Result<std::path::PathBuf, String> {
    let sketch_meta = std::fs::symlink_metadata(sketch_dir).map_err(|e| {
        format!(
            "Sketch directory '{}' is not accessible: {}",
            sketch_dir.display(),
            e
        )
    })?;
    if is_symlink_or_reparse(&sketch_meta) {
        return Err("Sketch directory cannot be a symlink or reparse point.".to_string());
    }
    if !sketch_meta.is_dir() {
        return Err(format!(
            "Sketch directory '{}' does not exist or is not a directory.",
            sketch_dir.display()
        ));
    }
    let sketch_canon = std::fs::canonicalize(sketch_dir).map_err(|e| {
        format!(
            "Failed to canonicalize sketch directory '{}': {}",
            sketch_dir.display(),
            e
        )
    })?;
    let build_out = sketch_dir.join(".astro_build");
    match std::fs::symlink_metadata(&build_out) {
        Ok(meta) => {
            if is_symlink_or_reparse(&meta) {
                return Err(
                    "Build output directory '.astro_build' cannot be a symlink or reparse point."
                        .to_string(),
                );
            }
            if !meta.is_dir() {
                return Err("Build output path '.astro_build' is not a directory.".to_string());
            }
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            match std::fs::create_dir(&build_out) {
                Ok(()) => {}
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                    let meta = std::fs::symlink_metadata(&build_out)
                        .map_err(|e| format!("Failed to inspect build output directory: {}", e))?;
                    if is_symlink_or_reparse(&meta) || !meta.is_dir() {
                        return Err(
                            "Build output path '.astro_build' is not a safe directory.".to_string()
                        );
                    }
                }
                Err(e) => return Err(format!("Failed to create build output directory: {}", e)),
            }
        }
        Err(e) => return Err(format!("Failed to inspect build output directory: {}", e)),
    }
    let build_canon = std::fs::canonicalize(&build_out)
        .map_err(|e| format!("Failed to canonicalize build output directory: {}", e))?;
    if !is_within_root(&build_canon, &sketch_canon)
        || build_canon.file_name().and_then(|n| n.to_str()) != Some(".astro_build")
    {
        return Err("Build output directory escapes the sketch directory.".to_string());
    }
    Ok(build_out)
}

pub async fn compile_sketch(sketch_dir: &Path, fqbn: &str) -> BuildResult {
    compile_sketch_cancellable(sketch_dir, fqbn, None).await
}

pub async fn compile_sketch_cancellable(
    sketch_dir: &Path,
    fqbn: &str,
    cancel: Option<&AtomicBool>,
) -> BuildResult {
    let start = Instant::now();
    let fqbn = match validate_fqbn(fqbn) {
        Ok(f) => f,
        Err(e) => return invalid_input_result(e),
    };
    let build_out = match prepare_build_output_dir(sketch_dir) {
        Ok(path) => path,
        Err(e) => return invalid_input_result(e),
    };
    let dir_str = sketch_dir.display().to_string();
    let build_str = build_out.display().to_string();
    let cmd_str = format!(
        "arduino-cli compile --fqbn {} --output-dir {} {}",
        fqbn, build_str, dir_str
    );
    let mut res = run_cli_cmd_cancellable(
        &[
            "compile",
            "--fqbn",
            fqbn,
            "--output-dir",
            &build_str,
            &dir_str,
        ],
        cmd_str,
        start,
        180,
        cancel,
    )
    .await;
    if !res.success && res.toolchain_found && res.error_kind.as_deref() != Some("cancelled") {
        res.stderr = enhance_cli_error(&res.stderr, &res.stdout, Some(fqbn), false);
    } else if res.success {
        enrich_build_memory(&mut res, sketch_dir, fqbn);
    }
    res
}

pub async fn upload_sketch(sketch_dir: &Path, fqbn: &str, port: &str) -> BuildResult {
    upload_sketch_cancellable(sketch_dir, fqbn, port, None).await
}

pub async fn upload_sketch_cancellable(
    sketch_dir: &Path,
    fqbn: &str,
    port: &str,
    cancel: Option<&AtomicBool>,
) -> BuildResult {
    let start = Instant::now();
    let fqbn = match validate_fqbn(fqbn) {
        Ok(f) => f,
        Err(e) => return invalid_input_result(e),
    };
    let port = match validate_serial_port(port) {
        Ok(p) => p,
        Err(e) => return invalid_input_result(e),
    };
    let build_out = match prepare_build_output_dir(sketch_dir) {
        Ok(path) => path,
        Err(e) => return invalid_input_result(e),
    };
    let dir_str = sketch_dir.display().to_string();
    let build_str = build_out.display().to_string();
    let cmd_str = format!(
        "arduino-cli compile --upload -p {} --fqbn {} --output-dir {} {}",
        port, fqbn, build_str, dir_str
    );
    let mut res = run_cli_cmd_cancellable(
        &[
            "compile",
            "--upload",
            "-p",
            port,
            "--fqbn",
            fqbn,
            "--output-dir",
            &build_str,
            &dir_str,
        ],
        cmd_str,
        start,
        180,
        cancel,
    )
    .await;
    if !res.success && res.toolchain_found && res.error_kind.as_deref() != Some("cancelled") {
        res.stderr = enhance_cli_error(&res.stderr, &res.stdout, Some(fqbn), false);
    } else if res.success {
        enrich_build_memory(&mut res, sketch_dir, fqbn);
    }
    res
}

pub async fn upload_sketch_ota(sketch_dir: &Path, fqbn: &str, host_ip: &str) -> BuildResult {
    upload_sketch_ota_cancellable(sketch_dir, fqbn, host_ip, None).await
}

pub async fn upload_sketch_ota_cancellable(
    sketch_dir: &Path,
    fqbn: &str,
    host_ip: &str,
    cancel: Option<&AtomicBool>,
) -> BuildResult {
    let start = Instant::now();
    let fqbn = match validate_fqbn(fqbn) {
        Ok(f) => f,
        Err(e) => return invalid_input_result(e),
    };
    let host_ip = match validate_ota_host(host_ip) {
        Ok(h) => h,
        Err(e) => return invalid_input_result(e),
    };
    let build_out = match prepare_build_output_dir(sketch_dir) {
        Ok(path) => path,
        Err(e) => return invalid_input_result(e),
    };
    let dir_str = sketch_dir.display().to_string();
    let build_str = build_out.display().to_string();
    let cmd_str = format!(
        "arduino-cli compile --upload --protocol network -p {} --fqbn {} --output-dir {} {}",
        host_ip, fqbn, build_str, dir_str
    );
    let mut res = run_cli_cmd_cancellable(
        &[
            "compile",
            "--upload",
            "--protocol",
            "network",
            "-p",
            host_ip,
            "--fqbn",
            fqbn,
            "--output-dir",
            &build_str,
            &dir_str,
        ],
        cmd_str,
        start,
        180,
        cancel,
    )
    .await;
    if !res.success && res.toolchain_found && res.error_kind.as_deref() != Some("cancelled") {
        res.stderr = enhance_cli_error(&res.stderr, &res.stdout, Some(fqbn), true);
    } else if res.success {
        enrich_build_memory(&mut res, sketch_dir, fqbn);
    }
    res
}

pub fn find_sketch_elf(sketch_dir: &Path) -> Option<std::path::PathBuf> {
    let build_dir = sketch_dir.join(".astro_build");
    let build_meta = std::fs::symlink_metadata(&build_dir).ok()?;
    if is_symlink_or_reparse(&build_meta) || !build_meta.is_dir() {
        return None;
    }
    let sketch_canon = std::fs::canonicalize(sketch_dir).ok()?;
    let build_canon = std::fs::canonicalize(&build_dir).ok()?;
    if !is_within_root(&build_canon, &sketch_canon) {
        return None;
    }
    let entries = std::fs::read_dir(&build_dir).ok()?;
    for entry in entries.flatten() {
        let p = entry.path();
        if p.extension().and_then(|e| e.to_str()) == Some("elf") {
            let meta = std::fs::symlink_metadata(&p).ok()?;
            if is_symlink_or_reparse(&meta) || !meta.is_file() {
                continue;
            }
            return Some(p);
        }
    }
    None
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct SavedMemoryBaseline {
    fqbn: String,
    flash_used: u64,
    ram_used: u64,
}

/// Attaches build-over-build Flash/RAM delta and top ELF symbol bloat breakdown.
pub fn enrich_build_memory(res: &mut BuildResult, sketch_dir: &Path, fqbn: &str) {
    let Some(ref mut mem) = res.memory else {
        return;
    };

    let Ok(build_out) = prepare_build_output_dir(sketch_dir) else {
        return;
    };
    let history_path = build_out.join("last_memory.json");
    let history_is_safe = match std::fs::symlink_metadata(&history_path) {
        Ok(meta) => !is_symlink_or_reparse(&meta) && meta.is_file(),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => true,
        Err(_) => false,
    };
    if history_is_safe {
        if let Ok(raw) = std::fs::read_to_string(&history_path) {
            if let Ok(prev) = serde_json::from_str::<SavedMemoryBaseline>(&raw) {
                if prev.fqbn == fqbn {
                    mem.delta = Some(BuildMemoryDelta {
                        flash_delta: mem.flash_used as i64 - prev.flash_used as i64,
                        ram_delta: mem.ram_used as i64 - prev.ram_used as i64,
                    });
                }
            }
        }
    }

    let baseline = SavedMemoryBaseline {
        fqbn: fqbn.to_string(),
        flash_used: mem.flash_used,
        ram_used: mem.ram_used,
    };
    if history_is_safe {
        if let Ok(json) = serde_json::to_string_pretty(&baseline) {
            let _ = std::fs::write(&history_path, json);
        }
    }

    if let Some(elf_path) = find_sketch_elf(sketch_dir) {
        if let Ok(bytes) = std::fs::read(&elf_path) {
            mem.top_symbols = inspect_elf_top_symbols(&bytes, 12);
        }
    }
}

fn read_u16_le(buf: &[u8], off: usize) -> Option<u16> {
    let end = off.checked_add(2)?;
    let s = buf.get(off..end)?;
    Some(u16::from_le_bytes([s[0], s[1]]))
}

fn read_u32_le(buf: &[u8], off: usize) -> Option<u32> {
    let end = off.checked_add(4)?;
    let s = buf.get(off..end)?;
    Some(u32::from_le_bytes([s[0], s[1], s[2], s[3]]))
}

fn read_u64_le(buf: &[u8], off: usize) -> Option<u64> {
    let end = off.checked_add(8)?;
    let s = buf.get(off..end)?;
    Some(u64::from_le_bytes([
        s[0], s[1], s[2], s[3], s[4], s[5], s[6], s[7],
    ]))
}

fn read_cstr(table: &[u8], off: usize) -> String {
    if off >= table.len() {
        return String::new();
    }
    let slice = &table[off..];
    let end = slice.iter().position(|&b| b == 0).unwrap_or(slice.len());
    String::from_utf8_lossy(&slice[..end]).to_string()
}

/// Pure-Rust ELF32/ELF64 Little-Endian symbol bloat analyzer (works on ESP32 Xtensa,
/// ARM Cortex-M, RP2040, Teensy, AVR, and RISC-V without requiring `nm` in PATH).
pub fn inspect_elf_top_symbols(elf: &[u8], limit: usize) -> Vec<ElfSymbolInfo> {
    if elf.len() < 52 || &elf[0..4] != b"\x7fELF" || elf[5] != 1 {
        return Vec::new();
    }
    let class = elf[4]; // 1 = ELF32, 2 = ELF64
    let (shoff, shentsize, shnum, shstrndx) = if class == 1 {
        let Some(shoff) = read_u32_le(elf, 32).map(|v| v as usize) else {
            return Vec::new();
        };
        let Some(shentsize) = read_u16_le(elf, 46).map(|v| v as usize) else {
            return Vec::new();
        };
        let Some(shnum) = read_u16_le(elf, 48).map(|v| v as usize) else {
            return Vec::new();
        };
        let Some(shstrndx) = read_u16_le(elf, 50).map(|v| v as usize) else {
            return Vec::new();
        };
        (shoff, shentsize, shnum, shstrndx)
    } else if class == 2 && elf.len() >= 64 {
        let Some(shoff) = read_u64_le(elf, 40).map(|v| v as usize) else {
            return Vec::new();
        };
        let Some(shentsize) = read_u16_le(elf, 58).map(|v| v as usize) else {
            return Vec::new();
        };
        let Some(shnum) = read_u16_le(elf, 60).map(|v| v as usize) else {
            return Vec::new();
        };
        let Some(shstrndx) = read_u16_le(elf, 62).map(|v| v as usize) else {
            return Vec::new();
        };
        (shoff, shentsize, shnum, shstrndx)
    } else {
        return Vec::new();
    };

    if shentsize == 0 || shnum == 0 || shnum > 4096 {
        return Vec::new();
    }
    let Some(table_end) = shoff.checked_add(shentsize.saturating_mul(shnum)) else {
        return Vec::new();
    };
    if table_end > elf.len() {
        return Vec::new();
    }

    struct SecHdr {
        name_off: usize,
        sh_type: u32,
        offset: usize,
        size: usize,
        link: usize,
        entsize: usize,
    }

    let mut sections = Vec::with_capacity(shnum);
    for i in 0..shnum {
        let base = shoff + i * shentsize;
        if class == 1 {
            let Some(name_off) = read_u32_le(elf, base).map(|v| v as usize) else {
                return Vec::new();
            };
            let Some(sh_type) = read_u32_le(elf, base + 4) else {
                return Vec::new();
            };
            let Some(offset) = read_u32_le(elf, base + 16).map(|v| v as usize) else {
                return Vec::new();
            };
            let Some(size) = read_u32_le(elf, base + 20).map(|v| v as usize) else {
                return Vec::new();
            };
            let Some(link) = read_u32_le(elf, base + 24).map(|v| v as usize) else {
                return Vec::new();
            };
            let Some(entsize) = read_u32_le(elf, base + 36).map(|v| v as usize) else {
                return Vec::new();
            };
            sections.push(SecHdr {
                name_off,
                sh_type,
                offset,
                size,
                link,
                entsize,
            });
        } else {
            let Some(name_off) = read_u32_le(elf, base).map(|v| v as usize) else {
                return Vec::new();
            };
            let Some(sh_type) = read_u32_le(elf, base + 4) else {
                return Vec::new();
            };
            let Some(offset) = read_u64_le(elf, base + 24).map(|v| v as usize) else {
                return Vec::new();
            };
            let Some(size) = read_u64_le(elf, base + 32).map(|v| v as usize) else {
                return Vec::new();
            };
            let Some(link) = read_u32_le(elf, base + 40).map(|v| v as usize) else {
                return Vec::new();
            };
            let Some(entsize) = read_u64_le(elf, base + 56).map(|v| v as usize) else {
                return Vec::new();
            };
            sections.push(SecHdr {
                name_off,
                sh_type,
                offset,
                size,
                link,
                entsize,
            });
        }
    }

    let shstrtab: &[u8] = sections
        .get(shstrndx)
        .and_then(|s| elf.get(s.offset..s.offset.saturating_add(s.size)))
        .unwrap_or(&[]);

    let sec_names: Vec<String> = sections
        .iter()
        .map(|s| read_cstr(shstrtab, s.name_off))
        .collect();

    let mut symbols: Vec<ElfSymbolInfo> = Vec::new();
    for sec in &sections {
        if sec.sh_type != 2 {
            // SHT_SYMTAB = 2
            continue;
        }
        let entsize = if sec.entsize > 0 {
            sec.entsize
        } else if class == 1 {
            16
        } else {
            24
        };
        let Some(sym_slice) = elf.get(sec.offset..sec.offset.saturating_add(sec.size)) else {
            continue;
        };
        let strtab: &[u8] = sections
            .get(sec.link)
            .and_then(|s| elf.get(s.offset..s.offset.saturating_add(s.size)))
            .unwrap_or(&[]);

        let count = sym_slice.len() / entsize;
        for i in 0..count {
            let off = i * entsize;
            let (st_name, st_size, st_info, st_shndx) = if class == 1 {
                let Some(n) = read_u32_le(sym_slice, off).map(|v| v as usize) else {
                    continue;
                };
                let Some(sz) = read_u32_le(sym_slice, off + 8).map(|v| v as u64) else {
                    continue;
                };
                let info = *sym_slice.get(off + 12).unwrap_or(&0);
                let Some(shndx) = read_u16_le(sym_slice, off + 14).map(|v| v as usize) else {
                    continue;
                };
                (n, sz, info, shndx)
            } else {
                let Some(n) = read_u32_le(sym_slice, off).map(|v| v as usize) else {
                    continue;
                };
                let info = *sym_slice.get(off + 4).unwrap_or(&0);
                let Some(shndx) = read_u16_le(sym_slice, off + 6).map(|v| v as usize) else {
                    continue;
                };
                let Some(sz) = read_u64_le(sym_slice, off + 16) else {
                    continue;
                };
                (n, sz, info, shndx)
            };

            let st_type = st_info & 0x0f; // 1 = OBJECT, 2 = FUNC
            if st_size == 0 || (st_type != 1 && st_type != 2) {
                continue;
            }
            let name = read_cstr(strtab, st_name);
            if name.is_empty() || name.starts_with("$") {
                continue;
            }
            let section = sec_names
                .get(st_shndx)
                .cloned()
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| {
                    if st_type == 2 {
                        ".text".into()
                    } else {
                        ".data".into()
                    }
                });
            symbols.push(ElfSymbolInfo {
                name,
                size_bytes: st_size,
                section,
            });
        }
    }

    symbols.sort_by(|a, b| {
        b.size_bytes
            .cmp(&a.size_bytes)
            .then_with(|| a.name.cmp(&b.name))
    });
    symbols.truncate(limit);
    symbols
}

/// Detects third-party Arduino/ESP32 `#include <...>` headers in C++ source and maps them
/// to their canonical `arduino-cli` library names.
pub fn detect_missing_headers_from_source(source: &str) -> Vec<(String, String)> {
    let mapping: &[(&str, &str)] = &[
        ("SimpleFOC.h", "Simple FOC"),
        ("ESP32Servo.h", "ESP32Servo"),
        ("AccelStepper.h", "AccelStepper"),
        (
            "Adafruit_PWMServoDriver.h",
            "Adafruit PWM Servo Driver Library",
        ),
        ("Adafruit_MPU6050.h", "Adafruit MPU6050"),
        ("Adafruit_BNO08x.h", "Adafruit BNO08x"),
        ("Adafruit_BME280.h", "Adafruit BME280 Library"),
        ("Adafruit_INA219.h", "Adafruit INA219"),
        ("Adafruit_SSD1306.h", "Adafruit SSD1306"),
        ("Adafruit_GFX.h", "Adafruit GFX Library"),
        ("MadgwickAHRS.h", "Madgwick"),
        ("PID_v1.h", "PID"),
        ("BasicLinearAlgebra.h", "BasicLinearAlgebra"),
        ("VL53L0X.h", "VL53L0X"),
        ("AS5600.h", "AS5600"),
        ("NewPing.h", "NewPing"),
        ("CAN.h", "CAN"),
        ("mcp2515.h", "autowp-mcp2515"),
        ("RF24.h", "RF24"),
        ("PacketSerial.h", "PacketSerial"),
        ("ArduinoJson.h", "ArduinoJson"),
        ("FastLED.h", "FastLED"),
        ("DHT.h", "DHT sensor library"),
    ];

    let mut found: Vec<(String, String)> = Vec::new();
    for line in source.lines() {
        let trimmed = line.trim();
        if !trimmed.starts_with("#include") {
            continue;
        }
        let header = trimmed
            .split(['<', '"'])
            .nth(1)
            .and_then(|s| s.split(['>', '"']).next())
            .unwrap_or("")
            .trim();
        if header.is_empty() {
            continue;
        }
        for &(hdr, lib) in mapping {
            if header.eq_ignore_ascii_case(hdr) && !found.iter().any(|(_, l)| l == lib) {
                found.push((hdr.to_string(), lib.to_string()));
            }
        }
    }
    found
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::{Path, PathBuf};
    use std::sync::atomic::AtomicU64;

    static NEXT_TEST_ID: AtomicU64 = AtomicU64::new(1);

    fn temp_pid_path() -> PathBuf {
        let id = NEXT_TEST_ID.fetch_add(1, Ordering::Relaxed);
        std::env::temp_dir().join(format!(
            "astro-toolchain-tree-{}-{}.pid",
            std::process::id(),
            id
        ))
    }

    fn descendant_command() -> (&'static str, Vec<String>) {
        #[cfg(windows)]
        {
            let script = "$psi = New-Object System.Diagnostics.ProcessStartInfo; $psi.FileName = 'ping'; $psi.Arguments = '-n 20 127.0.0.1'; $psi.UseShellExecute = $false; $psi.CreateNoWindow = $true; $p = [System.Diagnostics.Process]::Start($psi); Set-Content -Path $env:ASTRO_PID_FILE -Value $p.Id; Start-Sleep -Seconds 20";
            (
                "powershell",
                vec![
                    "-NoProfile".to_string(),
                    "-Command".to_string(),
                    script.to_string(),
                ],
            )
        }
        #[cfg(not(windows))]
        {
            (
                "sh",
                vec![
                    "-c".to_string(),
                    "sleep 20 & echo $! > \"$ASTRO_PID_FILE\"; wait".to_string(),
                ],
            )
        }
    }

    async fn wait_for_pid_file(path: &Path) -> u32 {
        for _ in 0..600 {
            if let Ok(text) = std::fs::read_to_string(path) {
                if let Ok(pid) = text.trim().parse::<u32>() {
                    return pid;
                }
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        panic!("pid file was not written: {}", path.display());
    }

    fn fast_exit_command() -> (&'static str, Vec<String>) {
        #[cfg(windows)]
        {
            let script = "Set-Content -Path $env:ASTRO_PID_FILE -Value $PID; exit 0";
            (
                "powershell",
                vec![
                    "-NoProfile".to_string(),
                    "-Command".to_string(),
                    script.to_string(),
                ],
            )
        }
        #[cfg(not(windows))]
        {
            (
                "sh",
                vec![
                    "-c".to_string(),
                    "echo $$ > \"$ASTRO_PID_FILE\"; exit 0".to_string(),
                ],
            )
        }
    }

    fn process_exists(pid: u32) -> bool {
        #[cfg(windows)]
        {
            let filter = format!("PID eq {}", pid);
            let output = std::process::Command::new("tasklist")
                .args(["/FI", filter.as_str(), "/NH"])
                .output()
                .expect("tasklist");
            String::from_utf8_lossy(&output.stdout).contains(&pid.to_string())
        }
        #[cfg(unix)]
        {
            // SAFETY:
            // Operation: `libc::kill(pid as i32, 0)`.
            // Contract: `pid` must be a valid process ID argument; signal 0
            // performs only existence/permission checking and has no Rust
            // memory-safety preconditions.
            // Evidence: `pid` is a positive `u32` read from a PID file written
            // by the test's own child; `i32::try_from` guards the conversion.
            // Postcondition: return value 0 or `EPERM` means the process exists;
            // `ESRCH` means it does not.
            let Ok(pid) = i32::try_from(pid) else {
                return false;
            };
            let rc = unsafe { libc::kill(pid, 0) };
            if rc == 0 {
                true
            } else {
                std::io::Error::last_os_error().raw_os_error() == Some(libc::EPERM)
            }
        }
        #[cfg(not(any(windows, unix)))]
        {
            let _ = pid;
            false
        }
    }

    async fn wait_until_gone(pid: u32) {
        for _ in 0..100 {
            if !process_exists(pid) {
                return;
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        panic!("process {} is still alive", pid);
    }

    #[tokio::test]
    async fn read_capped_limits_and_flags_truncation() {
        let data = [b'a'; 100];
        let (out, truncated) = read_capped(&data[..], 10).await;
        assert_eq!(out.len(), 10);
        assert!(truncated);
        let (out2, truncated2) = read_capped(&data[..], 1000).await;
        assert_eq!(out2.len(), 100);
        assert!(!truncated2);
    }

    #[tokio::test]
    async fn run_command_bounded_times_out_and_kills_child() {
        #[cfg(windows)]
        let (program, args) = ("cmd", vec!["/C", "ping -n 6 127.0.0.1 > nul"]);
        #[cfg(not(windows))]
        let (program, args) = ("sh", vec!["-c", "sleep 5"]);
        let start = Instant::now();
        let result = run_command_bounded(program, &args, 1).await;
        assert!(
            matches!(result, Err(BoundedError::Timeout)),
            "expected timeout result"
        );
        assert!(
            start.elapsed() < Duration::from_secs(4),
            "timeout took too long: {:?}",
            start.elapsed()
        );
    }

    #[tokio::test]
    async fn run_command_bounded_cancels_and_kills_child() {
        #[cfg(windows)]
        let (program, args) = ("cmd", vec!["/C", "ping -n 6 127.0.0.1 > nul"]);
        #[cfg(not(windows))]
        let (program, args) = ("sh", vec!["-c", "sleep 5"]);
        let flag = std::sync::Arc::new(AtomicBool::new(false));
        let flag2 = flag.clone();
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(150)).await;
            flag2.store(true, Ordering::SeqCst);
        });
        let start = Instant::now();
        let result =
            run_command_bounded_with_options(program, &args, 10, &[], Some(flag.as_ref())).await;
        assert!(
            matches!(result, Err(BoundedError::Cancelled)),
            "expected cancellation result"
        );
        assert!(
            start.elapsed() < Duration::from_secs(4),
            "cancellation took too long: {:?}",
            start.elapsed()
        );
    }

    #[tokio::test]
    async fn run_command_bounded_timeout_kills_descendants() {
        let pid_file = temp_pid_path();
        let pid_file_text = pid_file.to_string_lossy().to_string();
        let (program, args) = descendant_command();
        let arg_refs: Vec<&str> = args.iter().map(String::as_str).collect();
        let env = [("ASTRO_PID_FILE", pid_file_text.as_str())];
        let (result, descendant_pid) = tokio::join!(
            run_command_bounded_with_options(program, &arg_refs, 10, &env, None),
            wait_for_pid_file(&pid_file)
        );
        assert!(
            matches!(result, Err(BoundedError::Timeout)),
            "expected timeout result, got {:?}",
            result
        );
        wait_until_gone(descendant_pid).await;
        let _ = std::fs::remove_file(&pid_file);
    }

    #[tokio::test]
    async fn run_command_bounded_cancellation_kills_descendants() {
        let pid_file = temp_pid_path();
        let pid_file_text = pid_file.to_string_lossy().to_string();
        let (program, args) = descendant_command();
        let arg_refs: Vec<&str> = args.iter().map(String::as_str).collect();
        let env = [("ASTRO_PID_FILE", pid_file_text.as_str())];
        let flag = std::sync::Arc::new(AtomicBool::new(false));
        let flag2 = flag.clone();
        let pid_file_for_task = pid_file.clone();
        let (result, descendant_pid) = tokio::join!(
            run_command_bounded_with_options(program, &arg_refs, 20, &env, Some(flag.as_ref())),
            async move {
                let pid = wait_for_pid_file(&pid_file_for_task).await;
                flag2.store(true, Ordering::SeqCst);
                pid
            }
        );
        assert!(
            matches!(result, Err(BoundedError::Cancelled)),
            "expected cancellation result, got {:?}",
            result
        );
        wait_until_gone(descendant_pid).await;
        let _ = std::fs::remove_file(&pid_file);
    }

    #[tokio::test]
    async fn run_command_bounded_natural_completion_wins_over_delayed_cancel() {
        let pid_file = temp_pid_path();
        let pid_file_text = pid_file.to_string_lossy().to_string();
        let (program, args) = fast_exit_command();
        let flag = std::sync::Arc::new(AtomicBool::new(false));
        let flag_for_runner = flag.clone();
        let (done_tx, done_rx) = tokio::sync::oneshot::channel();
        let runner = tokio::spawn(async move {
            let arg_refs: Vec<&str> = args.iter().map(String::as_str).collect();
            let env = [("ASTRO_PID_FILE", pid_file_text.as_str())];
            let result = run_command_bounded_with_options(
                program,
                &arg_refs,
                15,
                &env,
                Some(flag_for_runner.as_ref()),
            )
            .await;
            let _ = done_tx.send(());
            result
        });
        let pid = wait_for_pid_file(&pid_file).await;
        wait_until_gone(pid).await;
        let completed = tokio::time::timeout(Duration::from_secs(5), done_rx).await;
        assert!(
            matches!(completed, Ok(Ok(()))),
            "command runner did not complete after child exit"
        );
        flag.store(true, Ordering::SeqCst);
        let result = runner.await.expect("runner task");
        assert!(
            result.is_ok(),
            "fast command should complete before delayed cancellation: {:?}",
            result
        );
        let _ = std::fs::remove_file(&pid_file);
    }

    #[tokio::test]
    async fn run_command_bounded_cancel_before_spawn_returns_cancelled() {
        let flag = AtomicBool::new(true);
        let result = run_command_bounded_with_options(
            "astro-definitely-missing-binary-xyz",
            &[],
            5,
            &[],
            Some(&flag),
        )
        .await;
        assert!(matches!(result, Err(BoundedError::Cancelled)));
    }

    #[tokio::test]
    async fn run_command_bounded_succeeds_after_cancellation() {
        #[cfg(windows)]
        let (long_program, long_args) = ("cmd", vec!["/C", "ping -n 6 127.0.0.1 > nul"]);
        #[cfg(not(windows))]
        let (long_program, long_args) = ("sh", vec!["-c", "sleep 5"]);
        let flag = std::sync::Arc::new(AtomicBool::new(false));
        let flag2 = flag.clone();
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(150)).await;
            flag2.store(true, Ordering::SeqCst);
        });
        let cancelled = run_command_bounded_with_options(
            long_program,
            &long_args,
            10,
            &[],
            Some(flag.as_ref()),
        )
        .await;
        assert!(matches!(cancelled, Err(BoundedError::Cancelled)));

        #[cfg(windows)]
        let (program, args) = ("cmd", vec!["/C", "exit 0"]);
        #[cfg(not(windows))]
        let (program, args) = ("sh", vec!["-c", "exit 0"]);
        let recovered = run_command_bounded_with_options(program, &args, 5, &[], None).await;
        let recovered = recovered.expect("subsequent command should succeed");
        assert!(recovered.status.success());
    }

    #[tokio::test]
    async fn run_command_bounded_passes_env_overrides() {
        #[cfg(windows)]
        let (program, args) = ("cmd", vec!["/C", "echo %ASTRO_TEST_ENV%"]);
        #[cfg(not(windows))]
        let (program, args) = ("sh", vec!["-c", "printf %s \"$ASTRO_TEST_ENV\""]);
        let out = run_command_bounded_with_options(
            program,
            &args,
            5,
            &[("ASTRO_TEST_ENV", "astro-ok")],
            None,
        )
        .await
        .expect("command should succeed");
        assert!(out.status.success());
        assert!(out.stdout.contains("astro-ok"));
    }

    #[tokio::test]
    async fn run_command_bounded_reports_missing_program() {
        let result = run_command_bounded("astro-definitely-missing-binary-xyz", &[], 2).await;
        match result {
            Err(BoundedError::Spawn(e)) => {
                assert_eq!(e.kind(), std::io::ErrorKind::NotFound)
            }
            _ => panic!("expected spawn NotFound error"),
        }
    }

    #[test]
    fn validators_reject_path_separators_and_bad_zip_sources() {
        assert!(validate_library_name("foo/bar").is_err());
        assert!(validate_library_name("foo\\bar").is_err());
        assert!(validate_library_name("foo;bar").is_err());
        assert!(validate_library_name("Simple FOC@2.3.1").is_ok());
        assert!(validate_custom_library("zip", "C:\\libs\\lib.txt").is_err());
        assert!(validate_custom_library("zip", "C:\\Users\\Jane Doe\\Sensor.zip").is_ok());
        assert!(validate_custom_library("zip", "C:\\libs\\bad\nname.zip").is_err());
        assert!(validate_custom_library("git", "https://example.com/a b.git").is_err());
        assert!(validate_serial_port("/dev/../etc/passwd").is_err());
    }
}
