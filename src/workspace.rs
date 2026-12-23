use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Component, Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileEntry {
    pub path: String,
    pub name: String,
    pub is_dir: bool,
    pub size: u64,
}

/// Manages robotics firmware files safely within the active workspace directory.
#[derive(Debug, Clone)]
pub struct WorkspaceManager {
    root: PathBuf,
}

impl WorkspaceManager {
    pub fn new(root: PathBuf) -> Self {
        let _ = fs::create_dir_all(&root);
        let mgr = Self { root };
        mgr.seed_starter_sketches_if_empty();
        mgr
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    /// Safely resolves a relative path inside the workspace, blocking traversal, absolute paths,
    /// control characters, Windows reserved device names, NTFS ADS colons, and symlink escapes.
    pub fn resolve_safe(&self, rel: &str) -> Result<PathBuf, &'static str> {
        let trimmed = rel.trim();
        if trimmed.is_empty() {
            return Err("empty file path");
        }
        if trimmed.chars().any(|c| c == '\0' || (c as u32) < 0x20) {
            return Err("control character in file path");
        }
        if trimmed.starts_with('/') || trimmed.starts_with('\\') || Path::new(trimmed).is_absolute()
        {
            return Err("absolute paths are not allowed");
        }
        if trimmed.ends_with('/') || trimmed.ends_with('\\') {
            return Err("path cannot end with a directory separator");
        }

        let mut normalized = PathBuf::new();
        for raw_seg in trimmed.split(['/', '\\']) {
            if raw_seg.is_empty() {
                return Err("empty path segment");
            }
            if raw_seg == "." || raw_seg == ".." {
                return Err("invalid path component");
            }
            if raw_seg.ends_with('.') || raw_seg.ends_with(' ') {
                return Err("path component cannot end with dot or space");
            }
            if raw_seg
                .chars()
                .any(|c| matches!(c, ':' | '<' | '>' | '"' | '|' | '?' | '*'))
            {
                return Err("invalid character in path component");
            }
            let stem = raw_seg
                .split('.')
                .next()
                .unwrap_or("")
                .to_ascii_uppercase();
            if matches!(
                stem.as_str(),
                "CON"
                    | "PRN"
                    | "AUX"
                    | "NUL"
                    | "COM1"
                    | "COM2"
                    | "COM3"
                    | "COM4"
                    | "COM5"
                    | "COM6"
                    | "COM7"
                    | "COM8"
                    | "COM9"
                    | "LPT1"
                    | "LPT2"
                    | "LPT3"
                    | "LPT4"
                    | "LPT5"
                    | "LPT6"
                    | "LPT7"
                    | "LPT8"
                    | "LPT9"
            ) {
                return Err("reserved device name in path");
            }
            normalized.push(raw_seg);
        }

        for comp in normalized.components() {
            match comp {
                Component::Normal(_) => {}
                _ => return Err("invalid path component"),
            }
        }

        let full = self.root.join(&normalized);
        if let Ok(canon_root) = fs::canonicalize(&self.root) {
            let mut probe = full.as_path();
            while !probe.exists() {
                let Some(parent) = probe.parent() else {
                    break;
                };
                probe = parent;
            }
            if probe.exists() {
                if let Ok(canon_probe) = fs::canonicalize(probe) {
                    if !canon_probe.starts_with(&canon_root) {
                        return Err("path escapes workspace root");
                    }
                }
            }
        }

        Ok(full)
    }

    pub fn list_files(&self) -> Vec<FileEntry> {
        let mut out = Vec::new();
        self.walk(&self.root, "", &mut out);
        out.sort_by(|a, b| a.path.cmp(&b.path));
        out
    }

    fn walk(&self, dir: &Path, prefix: &str, out: &mut Vec<FileEntry>) {
        let Ok(entries) = fs::read_dir(dir) else {
            return;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let name = entry.file_name().to_string_lossy().to_string();
            if name.starts_with('.') || name == "target" || name == "node_modules" {
                continue;
            }
            let rel = if prefix.is_empty() {
                name.clone()
            } else {
                format!("{}/{}", prefix, name)
            };
            let meta = entry.metadata().ok();
            let is_dir = meta.as_ref().map(|m| m.is_dir()).unwrap_or(false);
            let size = meta.as_ref().map(|m| m.len()).unwrap_or(0);

            out.push(FileEntry {
                path: rel.clone(),
                name,
                is_dir,
                size,
            });

            if is_dir {
                self.walk(&path, &rel, out);
            }
        }
    }

    pub fn read_file(&self, rel: &str) -> Result<String, String> {
        let full = self.resolve_safe(rel).map_err(|e| e.to_string())?;
        if full.is_dir() {
            return Err(format!("Cannot read directory '{}' as a file", rel));
        }
        fs::read_to_string(&full).map_err(|e| format!("Failed to read {}: {}", rel, e))
    }

    pub fn write_file(&self, rel: &str, content: &str) -> Result<(), String> {
        let full = self.resolve_safe(rel).map_err(|e| e.to_string())?;
        if full.is_dir() {
            return Err(format!("Cannot overwrite directory '{}' with a file", rel));
        }
        if let Some(parent) = full.parent() {
            if parent.is_file() {
                return Err(format!("Parent path for '{}' is a file, not a directory", rel));
            }
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        fs::write(&full, content).map_err(|e| format!("Failed to write {}: {}", rel, e))
    }

    pub fn delete_file(&self, rel: &str) -> Result<(), String> {
        let full = self.resolve_safe(rel).map_err(|e| e.to_string())?;
        if full == self.root {
            return Err("Cannot delete workspace root".to_string());
        }
        if !full.exists() {
            return Err(format!("Path '{}' does not exist", rel));
        }
        if full.is_dir() {
            fs::remove_dir_all(&full).map_err(|e| e.to_string())
        } else {
            fs::remove_file(&full).map_err(|e| e.to_string())
        }
    }

    fn seed_starter_sketches_if_empty(&self) {
        let is_empty = fs::read_dir(&self.root)
            .map(|mut d| d.next().is_none())
            .unwrap_or(true);
        if !is_empty {
            return;
        }

        let _ = self.write_file(
            "bldc_pid_controller/bldc_pid_controller.ino",
            SKETCH_BLDC_PID,
        );
        let _ = self.write_file("esp32_imu_3d/esp32_imu_3d.ino", SKETCH_ESP32_IMU);
        let _ = self.write_file(
            "diff_drive_robot/diff_drive_robot.ino",
            SKETCH_DIFF_DRIVE,
        );
    }
}

const SKETCH_BLDC_PID: &str = r##"/*
 * ASTRO Robotics Template — 1kHz BLDC Motor PID Controller (ESP32 / Arduino)
 *
 * Streams live telemetry directly to ASTRO Oscilloscope & FFT, and accepts
 * live parameter tuning from the PID Tuner sliders without reflashing:
 *   SET kp 4.5
 *   SET ki 1.2
 *   SET kd 0.28
 *   SET setpoint 45.0
 */

#include <Arduino.h>

// Hardware pin mapping (ESP32 DevKit v1)
constexpr int PIN_PWM_A    = 25;
constexpr int PIN_PWM_B    = 26;
constexpr int PIN_ENC_A    = 32;
constexpr int PIN_ENC_B    = 33;

// Live-tunable PID gains
float kp = 4.50f;
float ki = 1.20f;
float kd = 0.28f;
float setpointDeg = 35.0f;

// Controller state
float measuredDeg = 0.0f;
float prevMeasured = 0.0f;
float integral = 0.0f;
float dFiltered = 0.0f;
String rxBuffer;

void parseAstroCommand(const String& line) {
  if (!line.startsWith("SET ")) return;
  int sep = line.indexOf(' ', 4);
  if (sep < 0) return;

  String key = line.substring(4, sep);
  float val = line.substring(sep + 1).toFloat();

  if (key == "kp") kp = val;
  else if (key == "ki") ki = val;
  else if (key == "kd") kd = val;
  else if (key == "setpoint") setpointDeg = val;
}

void setup() {
  Serial.begin(921600);
  pinMode(PIN_PWM_A, OUTPUT);
  pinMode(PIN_PWM_B, OUTPUT);
  pinMode(PIN_ENC_A, INPUT_PULLUP);
  pinMode(PIN_ENC_B, INPUT_PULLUP);
  Serial.println("# ASTRO BLDC PID Controller Ready");
}

void loop() {
  static uint32_t lastUs = micros();
  uint32_t nowUs = micros();

  // Receive live tuning commands from ASTRO IDE
  while (Serial.available()) {
    char c = Serial.read();
    if (c == '\n') {
      parseAstroCommand(rxBuffer);
      rxBuffer = "";
    } else if (c != '\r') {
      rxBuffer += c;
    }
  }

  // 1 kHz deterministic control loop
  if (nowUs - lastUs >= 1000) {
    float dt = (nowUs - lastUs) * 1e-6f;
    lastUs = nowUs;

    float err = setpointDeg - measuredDeg;
    integral = constrain(integral + err * dt, -80.0f, 80.0f);

    // PT1 low-pass filtered derivative-on-measurement (22 Hz cutoff)
    float rawD = -(measuredDeg - prevMeasured) / dt;
    prevMeasured = measuredDeg;
    float alpha = dt / ((1.0f / (2.0f * PI * 22.0f)) + dt);
    dFiltered += alpha * (rawD - dFiltered);

    float control = constrain(kp * err + ki * integral + kd * dFiltered, -100.0f, 100.0f);

    // Replace with your real encoder read & ESC/H-bridge PWM write
    static float vel = 0.0f;
    vel += (control * 28.0f - 4.8f * vel) * dt;
    measuredDeg += vel * dt;

    // Stream CSV telemetry (auto-decoded by ASTRO)
    Serial.print(setpointDeg, 3); Serial.print(',');
    Serial.print(measuredDeg, 3); Serial.print(',');
    Serial.print(control, 3);     Serial.print(',');
    Serial.println(vel * 0.1f, 3);
  }
}
"##;

const SKETCH_ESP32_IMU: &str = r##"/*
 * ASTRO Robotics Template — ESP32 MPU6050 / BNO085 IMU 3D Attitude Streamer
 *
 * I2C Wiring (ESP32 DevKit v1):
 *   SDA -> GPIO 21
 *   SCL -> GPIO 22
 *   VCC -> 3.3V
 *   GND -> GND
 */

#include <Arduino.h>
#include <Wire.h>

constexpr int I2C_SDA = 21;
constexpr int I2C_SCL = 22;

float rollDeg = 0.0f;
float pitchDeg = 0.0f;
float yawDeg = 0.0f;

void setup() {
  Serial.begin(921600);
  Wire.begin(I2C_SDA, I2C_SCL, 400000);
  Serial.println("# ASTRO ESP32 IMU 3D Streamer Initialized");
}

void loop() {
  static uint32_t lastMs = millis();
  if (millis() - lastMs >= 5) { // 200 Hz IMU loop
    float t = millis() * 0.001f;
    lastMs = millis();

    // Replace with real IMU sensor fusion (Madgwick / Mahony filter)
    rollDeg  = 25.0f * sinf(t * 1.4f);
    pitchDeg = 15.0f * cosf(t * 0.9f);
    yawDeg   = fmodf(t * 20.0f, 360.0f);

    Serial.print(rollDeg, 2);  Serial.print(',');
    Serial.print(pitchDeg, 2); Serial.print(',');
    Serial.println(yawDeg, 2);
  }
}
"##;

const SKETCH_DIFF_DRIVE: &str = r##"/*
 * ASTRO Robotics Template — 2-Wheel Differential Drive Kinematics (Arduino / ESP32)
 */

#include <Arduino.h>

constexpr float WHEEL_RADIUS_M = 0.0325f;
constexpr float WHEEL_BASE_M   = 0.180f;

float targetLinearMps  = 0.45f;
float targetAngularRps = 0.0f;

void setup() {
  Serial.begin(115200);
  Serial.println("# ASTRO Differential Drive Controller Ready");
}

void loop() {
  float vLeft  = (targetLinearMps - (targetAngularRps * WHEEL_BASE_M * 0.5f)) / WHEEL_RADIUS_M;
  float vRight = (targetLinearMps + (targetAngularRps * WHEEL_BASE_M * 0.5f)) / WHEEL_RADIUS_M;

  Serial.print(targetLinearMps, 3); Serial.print(',');
  Serial.print(vLeft, 3);           Serial.print(',');
  Serial.println(vRight, 3);
  delay(20);
}
"##;
