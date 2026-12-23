use serde::{Deserialize, Serialize};
use std::path::Path;
use std::time::Instant;
use tokio::process::Command;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BoardDefinition {
    pub id: &'static str,
    pub name: &'static str,
    pub fqbn: &'static str,
    pub mcu: &'static str,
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
    #[serde(skip_serializing_if = "Option::is_none")]
    pub memory: Option<BuildMemoryUsage>,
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

pub fn supported_boards() -> Vec<BoardDefinition> {
    vec![
        BoardDefinition {
            id: "esp32",
            name: "ESP32 DevKit v1",
            fqbn: "esp32:esp32:esp32",
            mcu: "Xtensa LX6 Dual-Core",
            clock_mhz: 240,
            flash_kb: 4096,
            ram_kb: 520,
            default_baud: 921_600,
        },
        BoardDefinition {
            id: "esp32s3",
            name: "ESP32-S3 DevKitC",
            fqbn: "esp32:esp32:esp32s3",
            mcu: "Xtensa LX7 Dual-Core + SIMD",
            clock_mhz: 240,
            flash_kb: 8192,
            ram_kb: 512,
            default_baud: 921_600,
        },
        BoardDefinition {
            id: "uno",
            name: "Arduino Uno R3",
            fqbn: "arduino:avr:uno",
            mcu: "ATmega328P",
            clock_mhz: 16,
            flash_kb: 32,
            ram_kb: 2,
            default_baud: 115_200,
        },
        BoardDefinition {
            id: "nano",
            name: "Arduino Nano",
            fqbn: "arduino:avr:nano",
            mcu: "ATmega328P",
            clock_mhz: 16,
            flash_kb: 32,
            ram_kb: 2,
            default_baud: 115_200,
        },
        BoardDefinition {
            id: "mega",
            name: "Arduino Mega 2560",
            fqbn: "arduino:avr:mega",
            mcu: "ATmega2560",
            clock_mhz: 16,
            flash_kb: 256,
            ram_kb: 8,
            default_baud: 115_200,
        },
        BoardDefinition {
            id: "teensy41",
            name: "Teensy 4.1",
            fqbn: "teensy:avr:teensy41",
            mcu: "ARM Cortex-M7",
            clock_mhz: 600,
            flash_kb: 8192,
            ram_kb: 1024,
            default_baud: 921_600,
        },
        BoardDefinition {
            id: "pico",
            name: "Raspberry Pi Pico (RP2040)",
            fqbn: "rp2040:rp2040:rpipico",
            mcu: "Dual ARM Cortex-M0+ + PIO",
            clock_mhz: 133,
            flash_kb: 2048,
            ram_kb: 264,
            default_baud: 115_200,
        },
        BoardDefinition {
            id: "stm32",
            name: "STM32F103C8 (Blue Pill)",
            fqbn: "STMicroelectronics:stm32:GenF1",
            mcu: "ARM Cortex-M3 + Native CAN",
            clock_mhz: 72,
            flash_kb: 64,
            ram_kb: 20,
            default_baud: 115_200,
        },
    ]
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
    let out = Command::new("arduino-cli").arg("version").output().await.ok()?;
    if out.status.success() {
        Some(String::from_utf8_lossy(&out.stdout).trim().to_string())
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

    let out = Command::new("arduino-cli")
        .args(["lib", "search", trimmed, "--format", "json"])
        .output()
        .await
        .map_err(|_| {
            "arduino-cli not detected in PATH — showing matching curated robotics libraries."
                .to_string()
        })?;

    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).to_string());
    }

    let val: serde_json::Value =
        serde_json::from_slice(&out.stdout).map_err(|e| format!("Invalid JSON: {}", e))?;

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
    Ok(trimmed)
}

pub fn validate_custom_library<'a>(kind: &'a str, source: &'a str) -> Result<(&'a str, &'a str), String> {
    let clean_kind = kind.trim();
    if clean_kind != "git" && clean_kind != "zip" {
        return Err(format!("Invalid custom library kind '{}'. Expected 'git' or 'zip'.", kind));
    }
    let clean_source = source.trim();
    if clean_source.is_empty() {
        return Err("Library source URL or ZIP path cannot be empty.".to_string());
    }
    if clean_source.len() > 512 {
        return Err("Library source is too long (max 512 characters).".to_string());
    }
    if clean_source.starts_with('-') || clean_source.chars().any(|c| c.is_control()) {
        return Err("Library source contains invalid characters or leading '-'.".to_string());
    }
    if clean_kind == "git"
        && !clean_source.starts_with("https://")
        && !clean_source.starts_with("http://")
        && !clean_source.starts_with("git://")
        && !clean_source.starts_with("ssh://")
    {
        return Err("Git library source must start with https://, http://, git://, or ssh://.".to_string());
    }
    Ok((clean_kind, clean_source))
}

pub fn validate_core_id(core_id: &str) -> Result<&str, String> {
    let trimmed = core_id.trim();
    if trimmed.is_empty() {
        return Err("Board core ID cannot be empty (e.g. 'esp32:esp32' or 'arduino:avr').".to_string());
    }
    if trimmed.len() > 128 || trimmed.starts_with('-') {
        return Err(format!("Invalid board core ID '{}'.", trimmed));
    }
    if !trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, ':' | '_' | '-' | '.' | '@'))
    {
        return Err(format!("Board core ID '{}' contains invalid characters.", trimmed));
    }
    let base = trimmed.split('@').next().unwrap_or("");
    let mut parts = base.split(':');
    match (parts.next(), parts.next(), parts.next()) {
        (Some(pkg), Some(arch), None) if !pkg.is_empty() && !arch.is_empty() => Ok(trimmed),
        _ => Err(format!("Invalid board core ID '{}'. Expected format 'packager:arch' (e.g. esp32:esp32).", trimmed)),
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
        return Err(format!("Board FQBN '{}' contains invalid whitespace.", trimmed));
    }
    if !trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, ':' | '_' | '-' | '.' | '=' | ','))
    {
        return Err(format!("Board FQBN '{}' contains invalid characters.", trimmed));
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
            return Err(format!("Invalid board FQBN '{}': trailing ':' with empty options.", trimmed));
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
        return Err(format!("Serial port '{}' contains invalid whitespace.", trimmed));
    }
    Ok(trimmed)
}

pub fn validate_ota_host(host: &str) -> Result<&str, String> {
    let trimmed = host.trim();
    if trimmed.is_empty() {
        return Err("OTA host IP or hostname is required (e.g. 192.168.1.42 or esp32-robot.local).".to_string());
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
    let start = Instant::now();
    let clean = match validate_library_name(name) {
        Ok(n) => n,
        Err(e) => {
            return BuildResult {
                success: false,
                toolchain_found: true,
                command: String::new(),
                stdout: String::new(),
                stderr: e,
                duration_ms: 0,
                memory: None,
            };
        }
    };
    let cmd_str = format!("arduino-cli lib install \"{}\"", clean);
    run_cli_cmd(&["lib", "install", clean], cmd_str, start).await
}

pub async fn install_library_custom(kind: &str, source: &str) -> BuildResult {
    let start = Instant::now();
    let (clean_kind, clean_source) = match validate_custom_library(kind, source) {
        Ok(pair) => pair,
        Err(e) => {
            return BuildResult {
                success: false,
                toolchain_found: true,
                command: String::new(),
                stdout: String::new(),
                stderr: e,
                duration_ms: 0,
                memory: None,
            };
        }
    };
    let flag = if clean_kind == "zip" {
        "--zip-path"
    } else {
        "--git-url"
    };
    let cmd_str = format!("arduino-cli lib install {} \"{}\"", flag, clean_source);
    run_cli_cmd(&["lib", "install", flag, clean_source], cmd_str, start).await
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
                ram_pct: if rm > 0 { ((ru as f64 / rm as f64) * 100.0) as f32 } else { 0.0 },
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
                    (Some(a), Some(b)) if !a.is_empty() && !b.is_empty() => Some(format!("{}:{}", a, b)),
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

async fn run_cli_cmd_with_timeout(
    args: &[&str],
    cmd_str: String,
    start: Instant,
    timeout_secs: u64,
) -> BuildResult {
    let mut cmd = Command::new("arduino-cli");
    cmd.args(args).kill_on_drop(true);
    match tokio::time::timeout(std::time::Duration::from_secs(timeout_secs), cmd.output()).await {
        Ok(Ok(out)) => {
            let stdout = String::from_utf8_lossy(&out.stdout).to_string();
            let memory = parse_memory_usage(&stdout);
            BuildResult {
                success: out.status.success(),
                toolchain_found: true,
                command: cmd_str,
                stdout,
                stderr: String::from_utf8_lossy(&out.stderr).to_string(),
                duration_ms: start.elapsed().as_millis() as u64,
                memory,
            }
        }
        Ok(Err(_)) => BuildResult {
            success: false,
            toolchain_found: false,
            command: cmd_str,
            stdout: String::new(),
            stderr: "arduino-cli is not installed in PATH.\n\nInstall it in 10 seconds:\n  winget install ArduinoSA.CLI\n  arduino-cli config set library.enable_unsafe_install true".to_string(),
            duration_ms: start.elapsed().as_millis() as u64,
            memory: None,
        },
        Err(_) => BuildResult {
            success: false,
            toolchain_found: true,
            command: cmd_str,
            stdout: String::new(),
            stderr: format!("Command timed out after {} seconds. Check your internet connection, USB cable, or retry.", timeout_secs),
            duration_ms: start.elapsed().as_millis() as u64,
            memory: None,
        },
    }
}

async fn run_cli_cmd(args: &[&str], cmd_str: String, start: Instant) -> BuildResult {
    run_cli_cmd_with_timeout(args, cmd_str, start, 180).await
}

pub async fn list_board_cores() -> Vec<CoreStatus> {
    let mut cores = vec![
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
    ];

    if let Ok(out) = Command::new("arduino-cli")
        .args(["core", "list", "--format", "json"])
        .output()
        .await
    {
        if out.status.success() {
            if let Ok(val) = serde_json::from_slice::<serde_json::Value>(&out.stdout) {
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
    let start = Instant::now();
    let clean_core = match validate_core_id(core_id) {
        Ok(c) => c,
        Err(e) => {
            return BuildResult {
                success: false,
                toolchain_found: true,
                command: String::new(),
                stdout: String::new(),
                stderr: e,
                duration_ms: 0,
                memory: None,
            };
        }
    };
    let extra_url = match clean_core {
        "esp32:esp32" => Some("https://espressif.github.io/arduino-esp32/package_esp32_index.json"),
        "teensy:avr" => Some("https://www.pjrc.com/teensy/package_teensy_index.json"),
        _ => None,
    };

    if let Some(url) = extra_url {
        let mut idx_cmd = Command::new("arduino-cli");
        idx_cmd
            .args(["core", "update-index", "--additional-urls", url])
            .kill_on_drop(true);
        let _ = tokio::time::timeout(std::time::Duration::from_secs(60), idx_cmd.output()).await;
        let cmd_str = format!("arduino-cli core install {} --additional-urls {}", clean_core, url);
        return run_cli_cmd_with_timeout(
            &["core", "install", clean_core, "--additional-urls", url],
            cmd_str,
            start,
            300,
        )
        .await;
    }

    let mut idx_cmd = Command::new("arduino-cli");
    idx_cmd.args(["core", "update-index"]).kill_on_drop(true);
    let _ = tokio::time::timeout(std::time::Duration::from_secs(60), idx_cmd.output()).await;
    let cmd_str = format!("arduino-cli core install {}", clean_core);
    run_cli_cmd_with_timeout(&["core", "install", clean_core], cmd_str, start, 300).await
}

pub async fn compile_sketch(sketch_dir: &Path, fqbn: &str) -> BuildResult {
    let start = Instant::now();
    let fqbn = match validate_fqbn(fqbn) {
        Ok(f) => f,
        Err(e) => {
            return BuildResult {
                success: false,
                toolchain_found: true,
                command: String::new(),
                stdout: String::new(),
                stderr: e,
                duration_ms: 0,
                memory: None,
            };
        }
    };
    let dir_str = sketch_dir.display().to_string();
    let build_out = sketch_dir.join(".astro_build");
    let build_str = build_out.display().to_string();
    let cmd_str = format!(
        "arduino-cli compile --fqbn {} --output-dir {} {}",
        fqbn, build_str, dir_str
    );
    let mut res = run_cli_cmd(
        &["compile", "--fqbn", fqbn, "--output-dir", &build_str, &dir_str],
        cmd_str,
        start,
    )
    .await;
    if !res.success && res.toolchain_found {
        res.stderr = enhance_cli_error(&res.stderr, &res.stdout, Some(fqbn), false);
    } else if res.success {
        enrich_build_memory(&mut res, sketch_dir, fqbn);
    }
    res
}

pub async fn upload_sketch(sketch_dir: &Path, fqbn: &str, port: &str) -> BuildResult {
    let start = Instant::now();
    let fqbn = match validate_fqbn(fqbn) {
        Ok(f) => f,
        Err(e) => {
            return BuildResult {
                success: false,
                toolchain_found: true,
                command: String::new(),
                stdout: String::new(),
                stderr: e,
                duration_ms: 0,
                memory: None,
            };
        }
    };
    let port = match validate_serial_port(port) {
        Ok(p) => p,
        Err(e) => {
            return BuildResult {
                success: false,
                toolchain_found: true,
                command: String::new(),
                stdout: String::new(),
                stderr: e,
                duration_ms: 0,
                memory: None,
            };
        }
    };
    let dir_str = sketch_dir.display().to_string();
    let build_out = sketch_dir.join(".astro_build");
    let build_str = build_out.display().to_string();
    let cmd_str = format!(
        "arduino-cli compile --upload -p {} --fqbn {} --output-dir {} {}",
        port, fqbn, build_str, dir_str
    );
    let mut res = run_cli_cmd(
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
    )
    .await;
    if !res.success && res.toolchain_found {
        res.stderr = enhance_cli_error(&res.stderr, &res.stdout, Some(fqbn), false);
    } else if res.success {
        enrich_build_memory(&mut res, sketch_dir, fqbn);
    }
    res
}

pub async fn upload_sketch_ota(sketch_dir: &Path, fqbn: &str, host_ip: &str) -> BuildResult {
    let start = Instant::now();
    let fqbn = match validate_fqbn(fqbn) {
        Ok(f) => f,
        Err(e) => {
            return BuildResult {
                success: false,
                toolchain_found: true,
                command: String::new(),
                stdout: String::new(),
                stderr: e,
                duration_ms: 0,
                memory: None,
            };
        }
    };
    let host_ip = match validate_ota_host(host_ip) {
        Ok(h) => h,
        Err(e) => {
            return BuildResult {
                success: false,
                toolchain_found: true,
                command: String::new(),
                stdout: String::new(),
                stderr: e,
                duration_ms: 0,
                memory: None,
            };
        }
    };
    let dir_str = sketch_dir.display().to_string();
    let build_out = sketch_dir.join(".astro_build");
    let build_str = build_out.display().to_string();
    let cmd_str = format!(
        "arduino-cli compile --upload --protocol network -p {} --fqbn {} --output-dir {} {}",
        host_ip, fqbn, build_str, dir_str
    );
    let mut res = run_cli_cmd(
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
    )
    .await;
    if !res.success && res.toolchain_found {
        res.stderr = enhance_cli_error(&res.stderr, &res.stdout, Some(fqbn), true);
    } else if res.success {
        enrich_build_memory(&mut res, sketch_dir, fqbn);
    }
    res
}

pub fn find_sketch_elf(sketch_dir: &Path) -> Option<std::path::PathBuf> {
    let build_dir = sketch_dir.join(".astro_build");
    let entries = std::fs::read_dir(&build_dir).ok()?;
    for entry in entries.flatten() {
        let p = entry.path();
        if p.extension().and_then(|e| e.to_str()) == Some("elf") {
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

    let history_path = sketch_dir.join(".astro_build").join("last_memory.json");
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

    let baseline = SavedMemoryBaseline {
        fqbn: fqbn.to_string(),
        flash_used: mem.flash_used,
        ram_used: mem.ram_used,
    };
    if let Ok(json) = serde_json::to_string_pretty(&baseline) {
        let _ = std::fs::write(&history_path, json);
    }

    if let Some(elf_path) = find_sketch_elf(sketch_dir) {
        if let Ok(bytes) = std::fs::read(&elf_path) {
            mem.top_symbols = inspect_elf_top_symbols(&bytes, 12);
        }
    }
}

fn read_u16_le(buf: &[u8], off: usize) -> Option<u16> {
    let s = buf.get(off..off + 2)?;
    Some(u16::from_le_bytes([s[0], s[1]]))
}

fn read_u32_le(buf: &[u8], off: usize) -> Option<u32> {
    let s = buf.get(off..off + 4)?;
    Some(u32::from_le_bytes([s[0], s[1], s[2], s[3]]))
}

fn read_u64_le(buf: &[u8], off: usize) -> Option<u64> {
    let s = buf.get(off..off + 8)?;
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
        let Some(shoff) = read_u32_le(elf, 32).map(|v| v as usize) else { return Vec::new(); };
        let Some(shentsize) = read_u16_le(elf, 46).map(|v| v as usize) else { return Vec::new(); };
        let Some(shnum) = read_u16_le(elf, 48).map(|v| v as usize) else { return Vec::new(); };
        let Some(shstrndx) = read_u16_le(elf, 50).map(|v| v as usize) else { return Vec::new(); };
        (shoff, shentsize, shnum, shstrndx)
    } else if class == 2 && elf.len() >= 64 {
        let Some(shoff) = read_u64_le(elf, 40).map(|v| v as usize) else { return Vec::new(); };
        let Some(shentsize) = read_u16_le(elf, 58).map(|v| v as usize) else { return Vec::new(); };
        let Some(shnum) = read_u16_le(elf, 60).map(|v| v as usize) else { return Vec::new(); };
        let Some(shstrndx) = read_u16_le(elf, 62).map(|v| v as usize) else { return Vec::new(); };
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
            let Some(name_off) = read_u32_le(elf, base).map(|v| v as usize) else { return Vec::new(); };
            let Some(sh_type) = read_u32_le(elf, base + 4) else { return Vec::new(); };
            let Some(offset) = read_u32_le(elf, base + 16).map(|v| v as usize) else { return Vec::new(); };
            let Some(size) = read_u32_le(elf, base + 20).map(|v| v as usize) else { return Vec::new(); };
            let Some(link) = read_u32_le(elf, base + 24).map(|v| v as usize) else { return Vec::new(); };
            let Some(entsize) = read_u32_le(elf, base + 36).map(|v| v as usize) else { return Vec::new(); };
            sections.push(SecHdr { name_off, sh_type, offset, size, link, entsize });
        } else {
            let Some(name_off) = read_u32_le(elf, base).map(|v| v as usize) else { return Vec::new(); };
            let Some(sh_type) = read_u32_le(elf, base + 4) else { return Vec::new(); };
            let Some(offset) = read_u64_le(elf, base + 24).map(|v| v as usize) else { return Vec::new(); };
            let Some(size) = read_u64_le(elf, base + 32).map(|v| v as usize) else { return Vec::new(); };
            let Some(link) = read_u32_le(elf, base + 40).map(|v| v as usize) else { return Vec::new(); };
            let Some(entsize) = read_u64_le(elf, base + 56).map(|v| v as usize) else { return Vec::new(); };
            sections.push(SecHdr { name_off, sh_type, offset, size, link, entsize });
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
                let Some(n) = read_u32_le(sym_slice, off).map(|v| v as usize) else { continue; };
                let Some(sz) = read_u32_le(sym_slice, off + 8).map(|v| v as u64) else { continue; };
                let info = *sym_slice.get(off + 12).unwrap_or(&0);
                let Some(shndx) = read_u16_le(sym_slice, off + 14).map(|v| v as usize) else { continue; };
                (n, sz, info, shndx)
            } else {
                let Some(n) = read_u32_le(sym_slice, off).map(|v| v as usize) else { continue; };
                let info = *sym_slice.get(off + 4).unwrap_or(&0);
                let Some(shndx) = read_u16_le(sym_slice, off + 6).map(|v| v as usize) else { continue; };
                let Some(sz) = read_u64_le(sym_slice, off + 16) else { continue; };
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
                .unwrap_or_else(|| if st_type == 2 { ".text".into() } else { ".data".into() });
            symbols.push(ElfSymbolInfo {
                name,
                size_bytes: st_size,
                section,
            });
        }
    }

    symbols.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes).then_with(|| a.name.cmp(&b.name)));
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
        ("Adafruit_PWMServoDriver.h", "Adafruit PWM Servo Driver Library"),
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
