use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;

/// Maximum size of a single workspace file read or written through ASTRO.
pub const MAX_WORKSPACE_FILE_BYTES: usize = 2 * 1024 * 1024;
const MAX_WALK_DEPTH: usize = 32;
const MAX_WALK_ENTRIES: usize = 10_000;

static TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);
static RENAME_LOCK: Mutex<()> = Mutex::new(());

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
        self.verify_path_contained(&full, rel, true)?;
        Ok(full)
    }

    /// Re-checks every existing component for symlink/reparse points and verifies that
    /// the canonical target (or nearest existing ancestor when `allow_missing` is true)
    /// remains inside the canonical workspace root.
    fn verify_path_contained(
        &self,
        full: &Path,
        rel: &str,
        allow_missing: bool,
    ) -> Result<(), WorkspaceError> {
        let canon_root = fs::canonicalize(&self.root).map_err(|e| map_io_error(rel, e))?;
        if !same_path(&canon_root, &self.canonical_root) {
            return Err(WorkspaceError::InvalidPath(
                "workspace root changed or is not accessible",
            ));
        }
        let relative = full
            .strip_prefix(&self.root)
            .map_err(|_| WorkspaceError::InvalidPath("path escapes workspace root"))?;
        let mut probe = self.root.clone();
        let mut missing = false;
        for comp in relative.components() {
            match comp {
                Component::Normal(_) => {}
                _ => return Err(WorkspaceError::InvalidPath("invalid path component")),
            }
            probe.push(comp);
            match fs::symlink_metadata(&probe) {
                Ok(meta) => {
                    if is_symlink_or_reparse(&meta) {
                        return Err(WorkspaceError::InvalidPath(
                            "symlinks are not allowed in workspace paths",
                        ));
                    }
                }
                Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
                    missing = true;
                    break;
                }
                Err(err) => return Err(map_io_error(rel, err)),
            }
        }
        if missing {
            if !allow_missing {
                return Err(WorkspaceError::NotFound(format!(
                    "Path '{}' does not exist",
                    rel
                )));
            }
            let mut ancestor = full;
            while !ancestor.exists() {
                let Some(parent) = ancestor.parent() else {
                    break;
                };
                ancestor = parent;
            }
            if ancestor.exists() {
                let canon_ancestor =
                    fs::canonicalize(ancestor).map_err(|e| map_io_error(rel, e))?;
                if !is_within_root(&canon_ancestor, &canon_root) {
                    return Err(WorkspaceError::InvalidPath("path escapes workspace root"));
                }
            }
        } else {
            let canon_full = fs::canonicalize(full).map_err(|e| map_io_error(rel, e))?;
            if !is_within_root(&canon_full, &canon_root) {
                return Err(WorkspaceError::InvalidPath("path escapes workspace root"));
            }
        }
        Ok(())
    }

    fn verify_open_file_contained(
        &self,
        file: &fs::File,
        full: &Path,
        rel: &str,
    ) -> Result<(), WorkspaceError> {
        #[cfg(windows)]
        {
            let _ = full;
            let final_path = final_path_by_handle(file).map_err(|e| map_io_error(rel, e))?;
            let canon_root = fs::canonicalize(&self.root).map_err(|e| map_io_error(rel, e))?;
            if !same_path(&canon_root, &self.canonical_root)
                || !is_within_root(&final_path, &canon_root)
            {
                return Err(WorkspaceError::InvalidPath("path escapes workspace root"));
            }
            Ok(())
        }
        #[cfg(not(windows))]
        {
            let _ = file;
            self.verify_path_contained(full, rel, false)
        }
    }

    /// Resolves a sketch file and returns its containing directory after verifying that
    /// the file is a regular, non-symlink file and the directory remains contained.
    pub fn resolve_sketch_dir(&self, file_path: &str) -> Result<PathBuf, WorkspaceError> {
        let full = self.resolve_safe(file_path)?;
        self.verify_path_contained(&full, file_path, false)?;
        let meta = fs::symlink_metadata(&full).map_err(|e| map_io_error(file_path, e))?;
        if is_symlink_or_reparse(&meta) {
            return Err(WorkspaceError::InvalidPath(
                "symlinks are not allowed in workspace paths",
            ));
        }
        if !meta.is_file() {
            return Err(WorkspaceError::InvalidPath(
                "sketch path must be a regular file",
            ));
        }
        let dir = full
            .parent()
            .map(Path::to_path_buf)
            .unwrap_or_else(|| self.root.clone());
        self.verify_path_contained(&dir, file_path, false)?;
        Ok(dir)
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
            let Ok(meta) = fs::symlink_metadata(&path) else {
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
        self.verify_path_contained(&full, rel, true)?;
        if let Ok(meta) = fs::symlink_metadata(&full) {
            if is_symlink_or_reparse(&meta) {
                return Err(WorkspaceError::InvalidPath(
                    "symlinks are not allowed in workspace paths",
                ));
            }
            if meta.is_dir() {
                return Err(WorkspaceError::IsDirectory(format!(
                    "Cannot read directory '{}' as a file",
                    rel
                )));
            }
        }
        let mut file = open_read_no_follow(&full).map_err(|e| map_io_error(rel, e))?;
        self.verify_open_file_contained(&file, &full, rel)?;
        let meta = file.metadata().map_err(|e| map_io_error(rel, e))?;
        if is_symlink_or_reparse(&meta) {
            return Err(WorkspaceError::InvalidPath(
                "symlinks are not allowed in workspace paths",
            ));
        }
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
        let mut content = String::new();
        file.read_to_string(&mut content)
            .map_err(|e| map_io_error(rel, e))?;
        self.verify_path_contained(&full, rel, false)?;
        Ok(content)
    }

    fn prepare_parent(&self, full: &Path, rel: &str) -> Result<PathBuf, WorkspaceError> {
        let Some(parent) = full.parent() else {
            return Err(WorkspaceError::InvalidPath("invalid target path"));
        };
        if parent != self.root {
            match fs::symlink_metadata(parent) {
                Ok(meta) => {
                    if is_symlink_or_reparse(&meta) {
                        return Err(WorkspaceError::InvalidPath(
                            "symlinks are not allowed in workspace paths",
                        ));
                    }
                    if !meta.is_dir() {
                        return Err(WorkspaceError::InvalidPath(
                            "parent path is a file, not a directory",
                        ));
                    }
                }
                Err(err) if err.kind() == std::io::ErrorKind::NotFound => {}
                Err(err) => return Err(map_io_error(rel, err)),
            }
        }
        self.verify_path_contained(parent, rel, true)?;
        fs::create_dir_all(parent).map_err(|e| map_io_error(rel, e))?;
        self.verify_path_contained(parent, rel, false)?;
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
        &self,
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
            if let Err(err) = self.verify_open_file_contained(&file, &tmp_path, rel) {
                drop(file);
                let _ = fs::remove_file(&tmp_path);
                return Err(err);
            }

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
        self.verify_path_contained(&full, rel, true)?;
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
        let tmp_path = self.write_temp_file(&parent, file_name, content, rel)?;
        self.verify_path_contained(&parent, rel, false)?;
        self.verify_path_contained(&full, rel, true)?;
        match fs::rename(&tmp_path, &full) {
            Ok(()) => {
                sync_parent_dir(&parent);
                self.verify_path_contained(&full, rel, false)?;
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
        self.verify_path_contained(&full, rel, true)?;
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
        let tmp_path = self.write_temp_file(&parent, file_name, content, rel)?;
        self.verify_path_contained(&parent, rel, false)?;
        self.verify_path_contained(&full, rel, true)?;

        match fs::hard_link(&tmp_path, &full) {
            Ok(()) => {
                let _ = fs::remove_file(&tmp_path);
                sync_parent_dir(&parent);
                self.verify_path_contained(&full, rel, false)?;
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
                if let Err(err) = self.verify_open_file_contained(&file, &full, rel) {
                    drop(file);
                    let _ = fs::remove_file(&full);
                    return Err(err);
                }
                let write_result = file
                    .write_all(content.as_bytes())
                    .and_then(|_| file.sync_all());
                drop(file);
                if let Err(e) = write_result {
                    let _ = fs::remove_file(&full);
                    return Err(map_io_error(rel, e));
                }
                sync_parent_dir(&parent);
                self.verify_path_contained(&full, rel, false)?;
                Ok(())
            }
        }
    }

    /// Copies a workspace file to a new path without overwriting an existing target.
    pub fn duplicate_file(&self, from: &str, to: &str) -> Result<(), WorkspaceError> {
        let content = self.read_file(from)?;
        self.write_file_new(to, &content)
    }

    /// Renames a workspace file or directory without overwriting an existing target.
    pub fn rename_file(&self, from: &str, to: &str) -> Result<(), WorkspaceError> {
        let _rename_guard = RENAME_LOCK
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let from_full = self.resolve_safe(from)?;
        let to_full = self.resolve_safe(to)?;
        self.verify_path_contained(&from_full, from, false)?;
        self.verify_path_contained(&to_full, to, true)?;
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
        self.verify_path_contained(&from_full, from, false)?;
        self.verify_path_contained(&to_parent, to, false)?;
        self.verify_path_contained(&to_full, to, true)?;
        if !meta.is_dir() {
            match fs::hard_link(&from_full, &to_full) {
                Ok(()) => {
                    if let Err(e) = fs::remove_file(&from_full) {
                        if e.kind() != std::io::ErrorKind::NotFound {
                            let _ = fs::remove_file(&to_full);
                            return Err(map_io_error(from, e));
                        }
                    }
                    sync_parent_dir(&to_parent);
                    if let Some(from_parent) = from_full.parent() {
                        sync_parent_dir(from_parent);
                    }
                    self.verify_path_contained(&to_full, to, false)?;
                    self.verify_path_contained(&from_full, from, true)?;
                    return Ok(());
                }
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                    return Err(WorkspaceError::AlreadyExists(format!(
                        "Path '{}' already exists",
                        to
                    )));
                }
                Err(_) => {
                    if fs::symlink_metadata(&to_full).is_ok() {
                        return Err(WorkspaceError::AlreadyExists(format!(
                            "Path '{}' already exists",
                            to
                        )));
                    }
                    if fs::symlink_metadata(&from_full).is_err() {
                        return Err(WorkspaceError::NotFound(format!(
                            "Path '{}' does not exist",
                            from
                        )));
                    }
                }
            }
        }
        match rename_noreplace(&from_full, &to_full) {
            Ok(()) => {
                sync_parent_dir(&to_parent);
                if let Some(from_parent) = from_full.parent() {
                    sync_parent_dir(from_parent);
                }
                self.verify_path_contained(&to_full, to, false)?;
                self.verify_path_contained(&from_full, from, true)?;
                Ok(())
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => Err(
                WorkspaceError::AlreadyExists(format!("Path '{}' already exists", to)),
            ),
            Err(e) => {
                if fs::symlink_metadata(&to_full).is_ok() {
                    Err(WorkspaceError::AlreadyExists(format!(
                        "Path '{}' already exists",
                        to
                    )))
                } else if fs::symlink_metadata(&from_full).is_err() {
                    Err(WorkspaceError::NotFound(format!(
                        "Path '{}' does not exist",
                        from
                    )))
                } else {
                    Err(map_io_error(to, e))
                }
            }
        }
    }

    pub fn delete_file(&self, rel: &str) -> Result<(), WorkspaceError> {
        let full = self.resolve_safe(rel)?;
        self.verify_path_contained(&full, rel, false)?;
        if let Ok(canon_full) = fs::canonicalize(&full) {
            if same_path(&canon_full, &self.canonical_root) {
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
            fs::remove_dir_all(&full).map_err(|e| map_io_error(rel, e))?;
        } else {
            fs::remove_file(&full).map_err(|e| map_io_error(rel, e))?;
        }
        if let Some(parent) = full.parent() {
            self.verify_path_contained(parent, rel, false)?;
        }
        Ok(())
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

pub(crate) fn is_symlink_or_reparse(meta: &fs::Metadata) -> bool {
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

fn open_read_no_follow(path: &Path) -> std::io::Result<fs::File> {
    let mut opts = fs::OpenOptions::new();
    opts.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.custom_flags(libc::O_NOFOLLOW);
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        use windows_sys::Win32::Storage::FileSystem::FILE_FLAG_OPEN_REPARSE_POINT;
        opts.custom_flags(FILE_FLAG_OPEN_REPARSE_POINT);
    }
    opts.open(path)
}

#[cfg(windows)]
fn final_path_by_handle(file: &fs::File) -> std::io::Result<PathBuf> {
    use std::os::windows::io::AsRawHandle;
    use windows_sys::Win32::Storage::FileSystem::{
        GetFinalPathNameByHandleW, FILE_NAME_NORMALIZED, VOLUME_NAME_DOS,
    };

    let handle = file.as_raw_handle();
    let mut buf = vec![0u16; 1024];
    loop {
        // SAFETY:
        // Operation: `GetFinalPathNameByHandleW(handle, buf.as_mut_ptr(), buf.len(), flags)`.
        // Contract: `hFile` must be a valid file handle; `lpszFilePath`
        // must be writable for `cchFilePath` UTF-16 code units when non-null;
        // the function writes at most `cchFilePath` code units and returns the
        // required length (including a terminating NUL when it fits).
        // Evidence: `handle` is obtained from `file.as_raw_handle()`, where
        // `file` is a live `std::fs::File` borrowed for this call, so the
        // handle is valid and not closed. `buf` is a live, properly aligned
        // `Vec<u16>` with `buf.len()` writable elements; `as_mut_ptr()` points
        // to that allocation and no Rust reference aliases it during the FFI
        // call. `FILE_NAME_NORMALIZED | VOLUME_NAME_DOS` are valid flags.
        // Postcondition: on success the returned length is the number of UTF-16
        // code units written (excluding NUL) when it is less than `buf.len()`;
        // otherwise the buffer is grown and the call is retried. On zero, the
        // last OS error is returned.
        let len = unsafe {
            GetFinalPathNameByHandleW(
                handle,
                buf.as_mut_ptr(),
                buf.len() as u32,
                FILE_NAME_NORMALIZED | VOLUME_NAME_DOS,
            )
        };
        if len == 0 {
            return Err(std::io::Error::last_os_error());
        }
        let len = len as usize;
        if len < buf.len() {
            return Ok(PathBuf::from(String::from_utf16_lossy(&buf[..len])));
        }
        buf.resize(len + 1, 0);
    }
}

pub(crate) fn same_path(a: &Path, b: &Path) -> bool {
    #[cfg(windows)]
    {
        normalize_windows_path(a) == normalize_windows_path(b)
    }
    #[cfg(not(windows))]
    {
        a == b
    }
}

pub(crate) fn is_within_root(candidate: &Path, root: &Path) -> bool {
    #[cfg(windows)]
    {
        let candidate = normalize_windows_path(candidate);
        let root = normalize_windows_path(root);
        candidate == root || candidate.starts_with(&format!("{}\\", root))
    }
    #[cfg(not(windows))]
    {
        candidate.starts_with(root)
    }
}

#[cfg(windows)]
fn normalize_windows_path(path: &Path) -> String {
    path.to_string_lossy()
        .replace('/', "\\")
        .trim_end_matches('\\')
        .to_lowercase()
}

fn rename_noreplace(from: &Path, to: &Path) -> std::io::Result<()> {
    #[cfg(target_os = "linux")]
    {
        use std::ffi::CString;
        use std::os::unix::ffi::OsStrExt;
        let from_c = CString::new(from.as_os_str().as_bytes()).map_err(|_| {
            std::io::Error::new(std::io::ErrorKind::InvalidInput, "path contains NUL")
        })?;
        let to_c = CString::new(to.as_os_str().as_bytes()).map_err(|_| {
            std::io::Error::new(std::io::ErrorKind::InvalidInput, "path contains NUL")
        })?;
        // SAFETY:
        // Operation: `libc::renameat2(AT_FDCWD, from_c, AT_FDCWD, to_c, RENAME_NOREPLACE)`.
        // Contract: both path pointers must be valid NUL-terminated C strings;
        // `AT_FDCWD` is a valid directory fd selector and `RENAME_NOREPLACE` is a
        // valid flag for `renameat2`.
        // Evidence: `from_c` and `to_c` are live `CString` values created from the
        // `Path` byte representations and remain alive for the call; their
        // `as_ptr()` values are valid NUL-terminated pointers. No Rust reference
        // aliases them during the FFI call. `AT_FDCWD` and `RENAME_NOREPLACE` are
        // libc constants for Linux.
        // Postcondition: on success the rename is atomic and fails with `EEXIST`
        // instead of replacing an existing target; on failure the OS error is
        // returned and neither path is modified by this call.
        let rc = unsafe {
            libc::renameat2(
                libc::AT_FDCWD,
                from_c.as_ptr(),
                libc::AT_FDCWD,
                to_c.as_ptr(),
                libc::RENAME_NOREPLACE,
            )
        };
        if rc == 0 {
            Ok(())
        } else {
            Err(std::io::Error::last_os_error())
        }
    }
    #[cfg(target_os = "macos")]
    {
        use std::ffi::CString;
        use std::os::unix::ffi::OsStrExt;
        let from_c = CString::new(from.as_os_str().as_bytes()).map_err(|_| {
            std::io::Error::new(std::io::ErrorKind::InvalidInput, "path contains NUL")
        })?;
        let to_c = CString::new(to.as_os_str().as_bytes()).map_err(|_| {
            std::io::Error::new(std::io::ErrorKind::InvalidInput, "path contains NUL")
        })?;
        // SAFETY:
        // Operation: `libc::renamex_np(from_c, to_c, RENAME_EXCL)`.
        // Contract: both path pointers must be valid NUL-terminated C strings;
        // `RENAME_EXCL` is a valid flag for `renamex_np` on macOS.
        // Evidence: `from_c` and `to_c` are live `CString` values created from the
        // `Path` byte representations and remain alive for the call; their
        // `as_ptr()` values are valid NUL-terminated pointers. No Rust reference
        // aliases them during the FFI call. `RENAME_EXCL` is the libc constant for
        // macOS exclusive rename.
        // Postcondition: on success the rename is atomic and fails with `EEXIST`
        // instead of replacing an existing target; on failure the OS error is
        // returned and neither path is modified by this call.
        let rc = unsafe { libc::renamex_np(from_c.as_ptr(), to_c.as_ptr(), libc::RENAME_EXCL) };
        if rc == 0 {
            Ok(())
        } else {
            Err(std::io::Error::last_os_error())
        }
    }
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::Storage::FileSystem::MoveFileExW;
        let from_w: Vec<u16> = from
            .as_os_str()
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();
        let to_w: Vec<u16> = to
            .as_os_str()
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();
        // SAFETY:
        // Operation: `MoveFileExW(from_w, to_w, 0)`.
        // Contract: both path pointers must be valid NUL-terminated UTF-16
        // strings; `dwFlags` must be a valid combination of `MOVEFILE_*` flags.
        // Evidence: `from_w` and `to_w` are live `Vec<u16>` values containing the
        // UTF-16 encoding of the paths followed by a NUL terminator; their
        // `as_ptr()` values are valid NUL-terminated pointers. No Rust reference
        // aliases them during the FFI call. Passing `0` omits
        // `MOVEFILE_REPLACE_EXISTING`, so an existing target is not replaced.
        // Postcondition: on success the file or directory is moved only if the
        // target did not exist; on failure the OS error is returned and neither
        // path is modified by this call.
        let ok = unsafe { MoveFileExW(from_w.as_ptr(), to_w.as_ptr(), 0) };
        if ok != 0 {
            Ok(())
        } else {
            Err(std::io::Error::last_os_error())
        }
    }
    #[cfg(not(any(target_os = "linux", target_os = "macos", windows)))]
    {
        std::fs::rename(from, to)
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
