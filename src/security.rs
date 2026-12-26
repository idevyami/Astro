use std::collections::HashMap;
use std::net::IpAddr;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use rand::rngs::OsRng;
use rand::RngCore;
use serde::{Deserialize, Serialize};

/// Default lifetime of a single-use approval grant.
pub const APPROVAL_TTL_SECS: u64 = 120;
/// Maximum number of pending approval grants kept in memory.
pub const MAX_PENDING_APPROVALS: usize = 256;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OperationCategory {
    Read,
    Write,
    Execute,
    Hardware,
    Destructive,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OperationKind {
    ReadFile,
    ListFiles,
    WriteFile,
    DeleteFile,
    RenameFile,
    DuplicateFile,
    CompileSketch,
    UploadSketch,
    UploadOta,
    InstallLibrary,
    InstallCustomLibrary,
    InstallCore,
    ConnectSerial,
    ConnectUdp,
    SwitchTransport,
    SerialSend,
    SetParam,
    InjectDisturbance,
    ResetSimulator,
    StartRecording,
    StopRecording,
    StartAutoTune,
    StopAutoTune,
    AiChat,
    Diagnostics,
    UsbDoctor,
    LibSearch,
    ToolchainCores,
    ExportCsv,
    Status,
    Ports,
    AiSkills,
    AiPrompt,
    McpWriteSketch,
    McpUploadSketch,
    McpCompileSketch,
}

impl OperationKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::ReadFile => "read_file",
            Self::ListFiles => "list_files",
            Self::WriteFile => "write_file",
            Self::DeleteFile => "delete_file",
            Self::RenameFile => "rename_file",
            Self::DuplicateFile => "duplicate_file",
            Self::CompileSketch => "compile_sketch",
            Self::UploadSketch => "upload_sketch",
            Self::UploadOta => "upload_ota",
            Self::InstallLibrary => "install_library",
            Self::InstallCustomLibrary => "install_custom_library",
            Self::InstallCore => "install_core",
            Self::ConnectSerial => "connect_serial",
            Self::ConnectUdp => "connect_udp",
            Self::SwitchTransport => "switch_transport",
            Self::SerialSend => "serial_send",
            Self::SetParam => "set_param",
            Self::InjectDisturbance => "inject_disturbance",
            Self::ResetSimulator => "reset_simulator",
            Self::StartRecording => "start_recording",
            Self::StopRecording => "stop_recording",
            Self::StartAutoTune => "start_autotune",
            Self::StopAutoTune => "stop_autotune",
            Self::AiChat => "ai_chat",
            Self::Diagnostics => "diagnostics",
            Self::UsbDoctor => "usb_doctor",
            Self::LibSearch => "lib_search",
            Self::ToolchainCores => "toolchain_cores",
            Self::ExportCsv => "export_csv",
            Self::Status => "status",
            Self::Ports => "ports",
            Self::AiSkills => "ai_skills",
            Self::AiPrompt => "ai_prompt",
            Self::McpWriteSketch => "mcp_write_sketch",
            Self::McpUploadSketch => "mcp_upload_sketch",
            Self::McpCompileSketch => "mcp_compile_sketch",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        let normalized = value.trim().to_ascii_lowercase();
        let all = [
            Self::ReadFile,
            Self::ListFiles,
            Self::WriteFile,
            Self::DeleteFile,
            Self::RenameFile,
            Self::DuplicateFile,
            Self::CompileSketch,
            Self::UploadSketch,
            Self::UploadOta,
            Self::InstallLibrary,
            Self::InstallCustomLibrary,
            Self::InstallCore,
            Self::ConnectSerial,
            Self::ConnectUdp,
            Self::SwitchTransport,
            Self::SerialSend,
            Self::SetParam,
            Self::InjectDisturbance,
            Self::ResetSimulator,
            Self::StartRecording,
            Self::StopRecording,
            Self::StartAutoTune,
            Self::StopAutoTune,
            Self::AiChat,
            Self::Diagnostics,
            Self::UsbDoctor,
            Self::LibSearch,
            Self::ToolchainCores,
            Self::ExportCsv,
            Self::Status,
            Self::Ports,
            Self::AiSkills,
            Self::AiPrompt,
            Self::McpWriteSketch,
            Self::McpUploadSketch,
            Self::McpCompileSketch,
        ];
        all.into_iter().find(|op| op.as_str() == normalized)
    }

    pub fn category(self) -> OperationCategory {
        match self {
            Self::ReadFile
            | Self::ListFiles
            | Self::Status
            | Self::Ports
            | Self::UsbDoctor
            | Self::AiSkills
            | Self::AiPrompt
            | Self::ExportCsv => OperationCategory::Read,
            Self::WriteFile
            | Self::DuplicateFile
            | Self::McpWriteSketch
            | Self::SetParam
            | Self::InjectDisturbance
            | Self::ResetSimulator
            | Self::StartRecording
            | Self::StopRecording => OperationCategory::Write,
            Self::CompileSketch
            | Self::McpCompileSketch
            | Self::AiChat
            | Self::Diagnostics
            | Self::LibSearch
            | Self::ToolchainCores
            | Self::StartAutoTune
            | Self::StopAutoTune => OperationCategory::Execute,
            Self::UploadSketch
            | Self::UploadOta
            | Self::McpUploadSketch
            | Self::ConnectSerial
            | Self::ConnectUdp
            | Self::SwitchTransport
            | Self::SerialSend => OperationCategory::Hardware,
            Self::DeleteFile
            | Self::RenameFile
            | Self::InstallLibrary
            | Self::InstallCustomLibrary
            | Self::InstallCore => OperationCategory::Destructive,
        }
    }

    /// Whether this operation requires an explicit, single-use approval grant
    /// bound to the exact operation, target, and parameters.
    pub fn requires_approval(self) -> bool {
        matches!(
            self,
            Self::WriteFile
                | Self::DeleteFile
                | Self::RenameFile
                | Self::DuplicateFile
                | Self::UploadSketch
                | Self::UploadOta
                | Self::InstallLibrary
                | Self::InstallCustomLibrary
                | Self::InstallCore
                | Self::ConnectSerial
                | Self::ConnectUdp
                | Self::SerialSend
        )
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ApprovalError {
    Missing,
    Invalid,
    Expired,
    Mismatch,
    NotRequired,
    InvalidTarget,
}

impl ApprovalError {
    pub fn code(&self) -> &'static str {
        match self {
            Self::Missing => "approval_required",
            Self::Invalid => "approval_invalid",
            Self::Expired => "approval_expired",
            Self::Mismatch => "approval_mismatch",
            Self::NotRequired => "approval_not_required",
            Self::InvalidTarget => "approval_invalid_target",
        }
    }

    pub fn message(&self) -> &'static str {
        match self {
            Self::Missing => "This operation requires an explicit approval grant. Request one via POST /api/approvals and pass it in the X-Astro-Approval header.",
            Self::Invalid => "The approval grant is unknown or has already been used.",
            Self::Expired => "The approval grant has expired. Request a new approval for this operation.",
            Self::Mismatch => "The approval grant does not match this operation, target, or parameters.",
            Self::NotRequired => "This operation does not require an approval grant.",
            Self::InvalidTarget => "Approval target must be a non-empty, control-character-free string (max 1024 chars).",
        }
    }
}

impl std::fmt::Display for ApprovalError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.message())
    }
}

#[derive(Debug, Clone)]
struct StoredApproval {
    token: String,
    operation: String,
    target: String,
    params_digest: String,
    created_at: Instant,
    expires_at: Instant,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ApprovalGrant {
    pub approval_id: String,
    pub token: String,
    pub operation: String,
    pub target: String,
    pub expires_in_ms: u64,
}

/// In-memory, single-use approval store. Grants are bound to the exact operation,
/// target, and canonical parameter digest, and expire after [`APPROVAL_TTL_SECS`].
pub struct ApprovalManager {
    tickets: Mutex<HashMap<String, StoredApproval>>,
    ttl: Duration,
    max_pending: usize,
}

impl Default for ApprovalManager {
    fn default() -> Self {
        Self::new()
    }
}

impl ApprovalManager {
    pub fn new() -> Self {
        Self {
            tickets: Mutex::new(HashMap::new()),
            ttl: Duration::from_secs(APPROVAL_TTL_SECS),
            max_pending: MAX_PENDING_APPROVALS,
        }
    }

    pub fn request(
        &self,
        operation: OperationKind,
        target: &str,
        params: &serde_json::Value,
    ) -> Result<ApprovalGrant, ApprovalError> {
        if !operation.requires_approval() {
            return Err(ApprovalError::NotRequired);
        }
        let clean_target = target.trim();
        if clean_target.is_empty()
            || clean_target.len() > 1024
            || clean_target.chars().any(|c| c.is_control())
        {
            return Err(ApprovalError::InvalidTarget);
        }

        let token = generate_token();
        let approval_id = generate_token().chars().take(16).collect::<String>();
        let digest = params_digest(params);
        let now = Instant::now();
        let expires_at = now + self.ttl;

        let mut map = self.tickets.lock().unwrap_or_else(|e| e.into_inner());
        map.retain(|_, t| t.expires_at > now);
        if map.len() >= self.max_pending {
            if let Some(oldest) = map
                .iter()
                .min_by_key(|(_, t)| t.created_at)
                .map(|(k, _)| k.clone())
            {
                map.remove(&oldest);
            }
        }
        map.insert(
            token.clone(),
            StoredApproval {
                token: token.clone(),
                operation: operation.as_str().to_string(),
                target: clean_target.to_string(),
                params_digest: digest,
                created_at: now,
                expires_at,
            },
        );

        Ok(ApprovalGrant {
            approval_id,
            token,
            operation: operation.as_str().to_string(),
            target: clean_target.to_string(),
            expires_in_ms: self.ttl.as_millis() as u64,
        })
    }

    pub fn consume(
        &self,
        token: &str,
        operation: OperationKind,
        target: &str,
        params: &serde_json::Value,
    ) -> Result<(), ApprovalError> {
        let clean_token = token.trim();
        if clean_token.is_empty() {
            return Err(ApprovalError::Missing);
        }
        let digest = params_digest(params);
        let now = Instant::now();
        let mut map = self.tickets.lock().unwrap_or_else(|e| e.into_inner());
        let Some(stored) = map.get(clean_token) else {
            return Err(ApprovalError::Invalid);
        };
        if !constant_time_eq(stored.token.as_bytes(), clean_token.as_bytes()) {
            return Err(ApprovalError::Invalid);
        }
        if stored.expires_at <= now {
            map.remove(clean_token);
            return Err(ApprovalError::Expired);
        }
        if stored.operation != operation.as_str()
            || stored.target != target.trim()
            || stored.params_digest != digest
        {
            return Err(ApprovalError::Mismatch);
        }
        map.remove(clean_token);
        Ok(())
    }

    pub fn pending_count(&self) -> usize {
        let now = Instant::now();
        let mut map = self.tickets.lock().unwrap_or_else(|e| e.into_inner());
        map.retain(|_, t| t.expires_at > now);
        map.len()
    }
}

/// Deterministic FNV-1a digest over the canonical JSON encoding of parameters.
/// `serde_json::Map` uses sorted keys by default, so equal objects hash equally.
pub fn params_digest(params: &serde_json::Value) -> String {
    let canonical = serde_json::to_string(params).unwrap_or_default();
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in canonical.as_bytes() {
        hash ^= *byte as u64;
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    format!("{:016x}", hash)
}

pub fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

pub fn generate_token() -> String {
    let mut bytes = [0u8; 32];
    OsRng.fill_bytes(&mut bytes);
    let mut out = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        out.push_str(&format!("{:02x}", b));
    }
    out
}

pub fn validate_auth_token(token: &str) -> Result<(), String> {
    let trimmed = token.trim();
    if trimmed.len() < 16 {
        return Err("Authentication token must be at least 16 characters long.".to_string());
    }
    if trimmed.len() > 256 {
        return Err("Authentication token is too long (max 256 characters).".to_string());
    }
    if !trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | '~'))
    {
        return Err(
            "Authentication token may only contain ASCII letters, digits, '-', '_', '.', and '~'."
                .to_string(),
        );
    }
    Ok(())
}

pub fn is_loopback_ip(ip: IpAddr) -> bool {
    ip.is_loopback()
}

#[derive(Debug, Clone)]
pub struct SecurityConfig {
    pub bind_is_loopback: bool,
    pub bind_ip: Option<IpAddr>,
    pub auth_token: Option<String>,
    pub require_auth: bool,
}

impl Default for SecurityConfig {
    fn default() -> Self {
        Self {
            bind_is_loopback: true,
            bind_ip: Some(IpAddr::V4(std::net::Ipv4Addr::LOCALHOST)),
            auth_token: None,
            require_auth: false,
        }
    }
}

impl SecurityConfig {
    pub fn for_bind(bind_ip: IpAddr, auth_token: Option<String>) -> Self {
        let loopback = is_loopback_ip(bind_ip);
        let require_auth = !loopback || auth_token.is_some();
        Self {
            bind_is_loopback: loopback,
            bind_ip: Some(bind_ip),
            auth_token,
            require_auth,
        }
    }
}

/// Splits a Host header value into `(host, port)` without DNS resolution.
pub fn split_host_port(host_header: &str) -> (&str, Option<u16>) {
    let h = host_header.trim();
    if let Some(rest) = h.strip_prefix('[') {
        if let Some(end) = rest.find(']') {
            let host_part = &h[..end + 2];
            let after = &rest[end + 1..];
            if let Some(port_str) = after.strip_prefix(':') {
                return (host_part, port_str.parse::<u16>().ok());
            }
            return (host_part, None);
        }
    }
    if let Some((host_part, port_str)) = h.rsplit_once(':') {
        if !host_part.contains(':') {
            if let Ok(port) = port_str.parse::<u16>() {
                return (host_part, Some(port));
            }
        }
    }
    (h, None)
}

/// Validates the Host header for loopback-bound servers to block DNS rebinding.
pub fn host_header_allowed(host_header: &str, bind_ip: Option<IpAddr>) -> bool {
    let (host, _) = split_host_port(host_header);
    let normalized = host
        .trim_matches(['[', ']'])
        .trim_end_matches('.')
        .to_ascii_lowercase();
    if normalized.is_empty() {
        return false;
    }
    if matches!(normalized.as_str(), "localhost" | "127.0.0.1" | "::1") {
        return true;
    }
    if let Some(ip) = bind_ip {
        if normalized == ip.to_string().to_ascii_lowercase() {
            return true;
        }
    }
    false
}

/// Returns true when an `Origin` header is same-origin with the request `Host` header.
pub fn origin_matches_host(host_header: &str, origin: &str) -> bool {
    let Ok(url) = reqwest::Url::parse(origin) else {
        return false;
    };
    if !matches!(url.scheme(), "http" | "https") {
        return false;
    }
    let Some(origin_host) = url.host_str() else {
        return false;
    };
    let (host, port) = split_host_port(host_header);
    let host_norm = host
        .trim_matches(['[', ']'])
        .trim_end_matches('.')
        .to_ascii_lowercase();
    let origin_host_norm = origin_host
        .trim_matches(['[', ']'])
        .trim_end_matches('.')
        .to_ascii_lowercase();
    if host_norm.is_empty() || host_norm != origin_host_norm {
        return false;
    }
    let origin_port = url.port_or_known_default();
    match port {
        Some(p) => origin_port == Some(p),
        None => origin_port == Some(if url.scheme() == "https" { 443 } else { 80 }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn approval_is_single_use_and_bound_to_operation_target_and_params() {
        let mgr = ApprovalManager::new();
        let params = json!({ "content": "void setup(){}" });
        let grant = mgr
            .request(OperationKind::WriteFile, "sketch/main.ino", &params)
            .expect("approval request");

        // Wrong target must not consume the grant.
        assert_eq!(
            mgr.consume(
                &grant.token,
                OperationKind::WriteFile,
                "sketch/other.ino",
                &params
            ),
            Err(ApprovalError::Mismatch)
        );
        // Wrong params must not consume the grant.
        assert_eq!(
            mgr.consume(
                &grant.token,
                OperationKind::WriteFile,
                "sketch/main.ino",
                &json!({ "content": "evil" })
            ),
            Err(ApprovalError::Mismatch)
        );
        // Wrong operation must not consume the grant.
        assert_eq!(
            mgr.consume(
                &grant.token,
                OperationKind::DeleteFile,
                "sketch/main.ino",
                &params
            ),
            Err(ApprovalError::Mismatch)
        );

        // Exact match succeeds once.
        assert_eq!(
            mgr.consume(
                &grant.token,
                OperationKind::WriteFile,
                "sketch/main.ino",
                &params
            ),
            Ok(())
        );
        // Replay must fail.
        assert_eq!(
            mgr.consume(
                &grant.token,
                OperationKind::WriteFile,
                "sketch/main.ino",
                &params
            ),
            Err(ApprovalError::Invalid)
        );
    }

    #[test]
    fn approval_rejects_read_only_operations_and_empty_targets() {
        let mgr = ApprovalManager::new();
        assert_eq!(
            mgr.request(OperationKind::ReadFile, "a.ino", &json!({})),
            Err(ApprovalError::NotRequired)
        );
        assert_eq!(
            mgr.request(OperationKind::WriteFile, "   ", &json!({})),
            Err(ApprovalError::InvalidTarget)
        );
        assert_eq!(
            mgr.request(OperationKind::WriteFile, "bad\npath", &json!({})),
            Err(ApprovalError::InvalidTarget)
        );
    }

    #[test]
    fn approval_expires_and_unknown_tokens_are_rejected() {
        let mgr = ApprovalManager::new();
        let params = json!({});
        let grant = mgr
            .request(OperationKind::DeleteFile, "a.ino", &params)
            .unwrap();
        assert_eq!(
            mgr.consume("deadbeef", OperationKind::DeleteFile, "a.ino", &params),
            Err(ApprovalError::Invalid)
        );
        assert_eq!(
            mgr.consume("", OperationKind::DeleteFile, "a.ino", &params),
            Err(ApprovalError::Missing)
        );
        // Force expiry by mutating the stored ticket clock.
        {
            let mut map = mgr.tickets.lock().unwrap();
            let ticket = map.get_mut(&grant.token).unwrap();
            ticket.expires_at = Instant::now() - Duration::from_secs(1);
        }
        assert_eq!(
            mgr.consume(&grant.token, OperationKind::DeleteFile, "a.ino", &params),
            Err(ApprovalError::Expired)
        );
    }

    #[test]
    fn params_digest_is_stable_and_order_independent() {
        let a = json!({ "b": 2, "a": 1 });
        let b = json!({ "a": 1, "b": 2 });
        assert_eq!(params_digest(&a), params_digest(&b));
        assert_ne!(params_digest(&a), params_digest(&json!({ "a": 1, "b": 3 })));
    }

    #[test]
    fn host_origin_and_token_validation() {
        assert!(host_header_allowed("127.0.0.1:7331", None));
        assert!(host_header_allowed("localhost:7331", None));
        assert!(host_header_allowed("[::1]:7331", None));
        assert!(!host_header_allowed("evil.example:7331", None));
        assert!(!host_header_allowed("", None));

        assert!(origin_matches_host(
            "127.0.0.1:7331",
            "http://127.0.0.1:7331"
        ));
        assert!(origin_matches_host(
            "localhost:7331",
            "http://localhost:7331"
        ));
        assert!(!origin_matches_host(
            "127.0.0.1:7331",
            "http://evil.example:7331"
        ));
        assert!(!origin_matches_host(
            "127.0.0.1:7331",
            "http://127.0.0.1:9999"
        ));
        assert!(!origin_matches_host("127.0.0.1:7331", "null"));

        assert!(validate_auth_token("0123456789abcdef").is_ok());
        assert!(validate_auth_token("short").is_err());
        assert!(validate_auth_token("0123456789abcdef bad").is_err());
        assert!(constant_time_eq(b"abc", b"abc"));
        assert!(!constant_time_eq(b"abc", b"abd"));
        assert!(!constant_time_eq(b"abc", b"ab"));
    }
}
