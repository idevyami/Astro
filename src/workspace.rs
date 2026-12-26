use serde::{Deserialize, Serialize};
use std::fs;
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

/// Maximum size of a single workspace file read or written through ASTRO.
pub const MAX_WORKSPACE_FILE_BYTES: usize = 2 * 1024 * 1024;
const MAX_WALK_DEPTH: usize = 32;
const MAX_WALK_ENTRIES: usize = 10_000;

static TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileEntry {
    pub path: String,
    pub name: String,
    pub is_dir: bool,
    pub size: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum WorkspaceError {
    InvalidPath(&'static str),
    NotFound(String),
    AlreadyExists(String),
    IsDirectory(String),
    TooLarge(String),
    Io(String),
}

impl WorkspaceError {
    pub fn is_invalid_path(&self) -> bool {
        matches!(self, Self::InvalidPath(_))
    }
}

impl std::fmt::Display for WorkspaceError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::InvalidPath(msg) => f.write_str(msg),
            Self::NotFound(msg)
            | Self::AlreadyExists(msg)
            | Self::IsDirectory(msg)
            | Self::TooLarge(msg)
            | Self::Io(msg) => f.write_str(msg),
        }
    }
}

impl std::error::Error for WorkspaceError {}

/// Manages robotics firmware files safely within the active workspace directory.
#[derive(Debug, Clone)]
pub struct WorkspaceManager {
    root: PathBuf,
    canonical_root: PathBuf,
}

impl WorkspaceManager {
    pub fn new(root: PathBuf) -> Self {
        let _ = fs::create_dir_all(&root);
        let canonical_root = fs::canonicalize(&root).unwrap_or_else(|_| root.clone());
        let mgr = Self {
            root,
            canonical_root,
        };
        mgr.seed_starter_sketches_if_empty();
        mgr
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    /// Safely resolves a relative path inside the workspace, blocking traversal, absolute paths,
    /// control characters, Windows reserved device names, NTFS ADS colons, hidden components,
    /// and symlink/reparse-point escapes.
    pub fn resolve_safe(&self, rel: &str) -> Result<PathBuf, WorkspaceError> {
        let trimmed = rel.trim();
        if trimmed.is_empty() {
            return Err(WorkspaceError::InvalidPath("empty file path"));
        }
        if trimmed.chars().any(|c| c == '\0' || (c as u32) < 0x20) {
            return Err(WorkspaceError::InvalidPath(
                "control character in file path",
            ));
        }
        if trimmed.starts_with('/') || trimmed.starts_with('\\') || Path::new(trimmed).is_absolute()
        {
            return Err(WorkspaceError::InvalidPath(
                "absolute paths are not allowed",
            ));
        }
        if trimmed.ends_with('/') || trimmed.ends_with('\\') {
            return Err(WorkspaceError::InvalidPath(
                "path cannot end with a directory separator",
            ));
        }

        let mut normalized = PathBuf::new();
        for raw_seg in trimmed.split(['/', '\\']) {
            if raw_seg.is_empty() {
                return Err(WorkspaceError::InvalidPath("empty path segment"));
            }
            if raw_seg == "." || raw_seg == ".." {
                return Err(WorkspaceError::InvalidPath("invalid path component"));
            }
            if raw_seg.starts_with('.') {
                return Err(WorkspaceError::InvalidPath(
                    "hidden path components are not allowed",
                ));
            }
            if raw_seg.ends_with('.') || raw_seg.ends_with(' ') {
                return Err(WorkspaceError::InvalidPath(
                    "path component cannot end with dot or space",
                ));
            }
            if raw_seg
                .chars()
                .any(|c| matches!(c, ':' | '<' | '>' | '"' | '|' | '?' | '*'))
            {
                return Err(WorkspaceError::InvalidPath(
                    "invalid character in path component",
                ));
            }
            let stem = raw_seg.split('.').next().unwrap_or("").to_ascii_uppercase();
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
                return Err(WorkspaceError::InvalidPath("reserved device name in path"));
            }
            normalized.push(raw_seg);
        }

        for comp in normalized.components() {
            match comp {
                Component::Normal(_) => {}
                _ => return Err(WorkspaceError::InvalidPath("invalid path component")),
            }
        }

        let full = self.root.join(&normalized);

        // Reject symlinks / reparse points anywhere along the existing prefix of the path.
        let mut probe = self.root.clone();
        for comp in normalized.components() {
            probe.push(comp);
            match fs::symlink_metadata(&probe) {
                Ok(meta) => {
                    if is_symlink_or_reparse(&meta) {
                        return Err(WorkspaceError::InvalidPath(
                            "symlinks are not allowed in workspace paths",
                        ));
                    }
                }
                Err(err) if err.kind() == std::io::ErrorKind::NotFound => break,
                Err(_) => {}
            }
        }

        // Defense in depth: canonicalize the nearest existing ancestor and verify containment.
        if let Ok(canon_root) = fs::canonicalize(&self.root) {
            let mut ancestor = full.as_path();
            while !ancestor.exists() {
                let Some(parent) = ancestor.parent() else {
                    break;
                };
                ancestor = parent;
            }
            if ancestor.exists() {
                if let Ok(canon_ancestor) = fs::canonicalize(ancestor) {
                    if !canon_ancestor.starts_with(&canon_root) {
                        return Err(WorkspaceError::InvalidPath("path escapes workspace root"));
                    }
                }
            }
        }

        Ok(full)
    }

    pub fn list_files(&self) -> Vec<FileEntry> {
        let mut out = Vec::new();
        self.walk(&self.root, "", 0, &mut out);
        out.sort_by(|a, b| a.path.cmp(&b.path));
        out
    }

    fn walk(&self, dir: &Path, prefix: &str, depth: usize, out: &mut Vec<FileEntry>) {
        if depth > MAX_WALK_DEPTH || out.len() >= MAX_WALK_ENTRIES {
            return;
        }
        let Ok(entries) = fs::read_dir(dir) else {
            return;
        };
        for entry in entries.flatten() {
            if out.len() >= MAX_WALK_ENTRIES {
                return;
            }
            let path = entry.path();
            let name = entry.file_name().to_string_lossy().to_string();
            if name.starts_with('.') || name == "target" || name == "node_modules" {
                continue;
            }
            let Ok(meta) = entry.metadata() else {
                continue;
            };
            if is_symlink_or_reparse(&meta) {
                continue;
            }
            let rel = if prefix.is_empty() {
                name.clone()
            } else {
                format!("{}/{}", prefix, name)
            };
            let is_dir = meta.is_dir();
            let size = meta.len();

            out.push(FileEntry {
                path: rel.clone(),
                name,
                is_dir,
                size,
            });

            if is_dir {
                self.walk(&path, &rel, depth + 1, out);
            }
        }
    }

    pub fn read_file(&self, rel: &str) -> Result<String, WorkspaceError> {
        let full = self.resolve_safe(rel)?;
        let meta = fs::metadata(&full).map_err(|e| map_io_error(rel, e))?;
        if meta.is_dir() {
            return Err(WorkspaceError::IsDirectory(format!(
                "Cannot read directory '{}' as a file",
                rel
            )));
        }
        if meta.len() > MAX_WORKSPACE_FILE_BYTES as u64 {
            return Err(WorkspaceError::TooLarge(format!(
                "File '{}' exceeds the {} byte read limit",
                rel, MAX_WORKSPACE_FILE_BYTES
            )));
        }
        fs::read_to_string(&full).map_err(|e| map_io_error(rel, e))
    }

    fn prepare_parent(&self, full: &Path, rel: &str) -> Result<PathBuf, WorkspaceError> {
        let Some(parent) = full.parent() else {
            return Err(WorkspaceError::InvalidPath("invalid target path"));
        };
        if parent.is_file() {
            return Err(WorkspaceError::InvalidPath(
                "parent path is a file, not a directory",
            ));
        }
        fs::create_dir_all(parent).map_err(|e| map_io_error(rel, e))?;

        // Re-verify the parent directory is still inside the workspace after creation.
        if let Ok(canon_parent) = fs::canonicalize(parent) {
            if !canon_parent.starts_with(&self.canonical_root) {
                return Err(WorkspaceError::InvalidPath("path escapes workspace root"));
            }
        }
        Ok(parent.to_path_buf())
    }

    fn ensure_absent(&self, full: &Path, rel: &str) -> Result<(), WorkspaceError> {
        match fs::symlink_metadata(full) {
            Ok(_) => Err(WorkspaceError::AlreadyExists(format!(
                "Path '{}' already exists",
                rel
            ))),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(e) => Err(map_io_error(rel, e)),
        }
    }

    fn write_temp_file(
        parent: &Path,
        file_name: &str,
        content: &str,
        rel: &str,
    ) -> Result<PathBuf, WorkspaceError> {
        let mut last_err = None;
        for _ in 0..8 {
            let seq = TEMP_COUNTER.fetch_add(1, Ordering::Relaxed);
            let tmp_name = format!(".{}.astro-tmp-{}-{}", file_name, std::process::id(), seq);
            let tmp_path = parent.join(tmp_name);
            let mut file = match fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&tmp_path)
            {
                Ok(f) => f,
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                    last_err = Some(e);
                    continue;
                }
                Err(e) => return Err(map_io_error(rel, e)),
            };

            let write_result = file
                .write_all(content.as_bytes())
                .and_then(|_| file.sync_all());
            drop(file);
            if let Err(e) = write_result {
                let _ = fs::remove_file(&tmp_path);
                return Err(map_io_error(rel, e));
            }
            return Ok(tmp_path);
        }
        Err(map_io_error(
            rel,
            last_err.unwrap_or_else(|| std::io::Error::other("could not allocate temp file")),
        ))
    }

    /// Atomically writes a workspace file: content is written to a temporary file in the
    /// same directory, flushed/synchronized, and renamed over the target. If any step fails,
    /// the original target file is preserved and the temporary file is removed.
    pub fn write_file(&self, rel: &str, content: &str) -> Result<(), WorkspaceError> {
        if content.len() > MAX_WORKSPACE_FILE_BYTES {
            return Err(WorkspaceError::TooLarge(format!(
                "Content for '{}' exceeds the {} byte write limit",
                rel, MAX_WORKSPACE_FILE_BYTES
            )));
        }
        let full = self.resolve_safe(rel)?;
        if full.is_dir() {
            return Err(WorkspaceError::IsDirectory(format!(
                "Cannot overwrite directory '{}' with a file",
                rel
            )));
        }
        let parent = self.prepare_parent(&full, rel)?;
        let file_name = full
            .file_name()
            .and_then(|n| n.to_str())
            .ok_or(WorkspaceError::InvalidPath("invalid target file name"))?;
        let tmp_path = Self::write_temp_file(&parent, file_name, content, rel)?;
        match fs::rename(&tmp_path, &full) {
            Ok(()) => {
                sync_parent_dir(&parent);
                Ok(())
            }
            Err(e) => {
                let _ = fs::remove_file(&tmp_path);
                Err(map_io_error(rel, e))
            }
        }
    }

    /// Creates a new workspace file without ever overwriting an existing path.
    pub fn write_file_new(&self, rel: &str, content: &str) -> Result<(), WorkspaceError> {
        if content.len() > MAX_WORKSPACE_FILE_BYTES {
            return Err(WorkspaceError::TooLarge(format!(
                "Content for '{}' exceeds the {} byte write limit",
                rel, MAX_WORKSPACE_FILE_BYTES
            )));
        }
        let full = self.resolve_safe(rel)?;
        if full.is_dir() {
            return Err(WorkspaceError::IsDirectory(format!(
                "Cannot create file at directory '{}'",
                rel
            )));
        }
        self.ensure_absent(&full, rel)?;
        let parent = self.prepare_parent(&full, rel)?;
        let file_name = full
            .file_name()
            .and_then(|n| n.to_str())
            .ok_or(WorkspaceError::InvalidPath("invalid target file name"))?;
        let tmp_path = Self::write_temp_file(&parent, file_name, content, rel)?;

        match fs::hard_link(&tmp_path, &full) {
            Ok(()) => {
                let _ = fs::remove_file(&tmp_path);
                sync_parent_dir(&parent);
                Ok(())
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                let _ = fs::remove_file(&tmp_path);
                Err(WorkspaceError::AlreadyExists(format!(
                    "Path '{}' already exists",
                    rel
                )))
            }
            Err(_) => {
                let _ = fs::remove_file(&tmp_path);
                let mut file = match fs::OpenOptions::new()
                    .write(true)
                    .create_new(true)
                    .open(&full)
                {
                    Ok(f) => f,
                    Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                        return Err(WorkspaceError::AlreadyExists(format!(
                            "Path '{}' already exists",
                            rel
                        )))
                    }
                    Err(e) => return Err(map_io_error(rel, e)),
                };
                let write_result = file
                    .write_all(content.as_bytes())
                    .and_then(|_| file.sync_all());
                drop(file);
                if let Err(e) = write_result {
                    let _ = fs::remove_file(&full);
                    return Err(map_io_error(rel, e));
                }
                sync_parent_dir(&parent);
                Ok(())
            }
        }
    }

    /// Copies a workspace file to a new path without overwriting an existing target.
    pub fn duplicate_file(&self, from: &str, to: &str) -> Result<(), WorkspaceError> {
        let from_full = self.resolve_safe(from)?;
        let meta = match fs::symlink_metadata(&from_full) {
            Ok(m) => m,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                return Err(WorkspaceError::NotFound(format!(
                    "Path '{}' does not exist",
                    from
                )));
            }
            Err(e) => return Err(map_io_error(from, e)),
        };
        if is_symlink_or_reparse(&meta) {
            return Err(WorkspaceError::InvalidPath(
                "symlinks are not allowed in workspace paths",
            ));
        }
        if meta.is_dir() {
            return Err(WorkspaceError::IsDirectory(format!(
                "Cannot duplicate directory '{}' as a file",
                from
            )));
        }
        if meta.len() > MAX_WORKSPACE_FILE_BYTES as u64 {
            return Err(WorkspaceError::TooLarge(format!(
                "File '{}' exceeds the {} byte read limit",
                from, MAX_WORKSPACE_FILE_BYTES
            )));
        }
        let content = fs::read_to_string(&from_full).map_err(|e| map_io_error(from, e))?;
        self.write_file_new(to, &content)
    }

    /// Renames a workspace file or directory without overwriting an existing target.
    pub fn rename_file(&self, from: &str, to: &str) -> Result<(), WorkspaceError> {
        let from_full = self.resolve_safe(from)?;
        let to_full = self.resolve_safe(to)?;
        let meta = match fs::symlink_metadata(&from_full) {
            Ok(m) => m,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                return Err(WorkspaceError::NotFound(format!(
                    "Path '{}' does not exist",
                    from
                )));
            }
            Err(e) => return Err(map_io_error(from, e)),
        };
        if is_symlink_or_reparse(&meta) {
            return Err(WorkspaceError::InvalidPath(
                "symlinks are not allowed in workspace paths",
            ));
        }
        if from_full == to_full {
            return Ok(());
        }
        if meta.is_dir() && to_full.starts_with(&from_full) {
            return Err(WorkspaceError::InvalidPath(
                "cannot move a directory into itself",
            ));
        }
        self.ensure_absent(&to_full, to)?;
        let to_parent = self.prepare_parent(&to_full, to)?;
        match fs::rename(&from_full, &to_full) {
            Ok(()) => {
                sync_parent_dir(&to_parent);
                if let Some(from_parent) = from_full.parent() {
                    sync_parent_dir(from_parent);
                }
                Ok(())
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => Err(
                WorkspaceError::AlreadyExists(format!("Path '{}' already exists", to)),
            ),
            Err(e) => Err(map_io_error(to, e)),
        }
    }

    pub fn delete_file(&self, rel: &str) -> Result<(), WorkspaceError> {
        let full = self.resolve_safe(rel)?;
        if let Ok(canon_full) = fs::canonicalize(&full) {
            if canon_full == self.canonical_root {
                return Err(WorkspaceError::InvalidPath("Cannot delete workspace root"));
            }
        }
        let meta = match fs::symlink_metadata(&full) {
            Ok(m) => m,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                return Err(WorkspaceError::NotFound(format!(
                    "Path '{}' does not exist",
                    rel
                )));
            }
            Err(e) => return Err(map_io_error(rel, e)),
        };
        if is_symlink_or_reparse(&meta) {
            return Err(WorkspaceError::InvalidPath(
                "symlinks are not allowed in workspace paths",
            ));
        }
        if meta.is_dir() {
            fs::remove_dir_all(&full).map_err(|e| map_io_error(rel, e))
        } else {
            fs::remove_file(&full).map_err(|e| map_io_error(rel, e))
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
        let _ = self.write_file("diff_drive_robot/diff_drive_robot.ino", SKETCH_DIFF_DRIVE);
    }
}

fn map_io_error(rel: &str, err: std::io::Error) -> WorkspaceError {
    match err.kind() {
        std::io::ErrorKind::NotFound => {
            WorkspaceError::NotFound(format!("Path '{}' does not exist", rel))
        }
        std::io::ErrorKind::AlreadyExists => {
            WorkspaceError::AlreadyExists(format!("Path '{}' already exists", rel))
        }
        _ => WorkspaceError::Io(format!("Filesystem error for '{}': {}", rel, err)),
    }
}

fn is_symlink_or_reparse(meta: &fs::Metadata) -> bool {
    let is_symlink = meta.file_type().is_symlink();
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;
        is_symlink || (meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT) != 0
    }
    #[cfg(not(windows))]
    {
        is_symlink
    }
}

fn sync_parent_dir(parent: &Path) {
    #[cfg(unix)]
    {
        if let Ok(dir) = fs::File::open(parent) {
            let _ = dir.sync_all();
        }
    }
    #[cfg(not(unix))]
    {
        let _ = parent;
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
