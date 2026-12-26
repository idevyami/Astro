use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, OnceLock};
use std::time::{Duration, Instant};

use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{DefaultBodyLimit, Query, Request, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode, Uri};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use futures_util::{SinkExt, StreamExt};
use rust_embed::RustEmbed;
use serde::{Deserialize, Serialize};
use tokio::sync::{broadcast, Mutex};
use tracing::{info, warn};

use crate::ingest::{list_serial_ports, validate_udp_addr, TransportController, TransportMode};
use crate::protocol::{pack_ws_batch, ControlCommand, TelemetryFrame};
use crate::ring_buffer::TelemetryStore;
use crate::security::{
    constant_time_eq, host_header_allowed, origin_matches_host, ApprovalError, ApprovalManager,
    OperationKind, SecurityConfig,
};
use crate::simulator::SimulatorParams;
use crate::toolchain::{
    compile_sketch_cancellable, detect_arduino_cli, find_sketch_elf,
    install_board_core_cancellable, install_library_cancellable,
    install_library_custom_cancellable, list_board_cores, search_libraries, supported_boards,
    upload_sketch_cancellable, upload_sketch_ota_cancellable, validate_core_id,
    validate_custom_library, validate_fqbn, validate_library_name, validate_ota_host,
    validate_serial_port, BoardDefinition, BuildResult,
};
use crate::workspace::{FileEntry, WorkspaceError, WorkspaceManager, MAX_WORKSPACE_FILE_BYTES};

const MAX_SERIAL_LINE_CHARS: usize = 4096;
const MAX_SERIAL_HEX_CHARS: usize = 4096;
const MAX_DIAGNOSTICS_LOG_BYTES: usize = 2 * 1024 * 1024;

#[derive(RustEmbed)]
#[folder = "web/dist/"]
struct EmbeddedAssets;

#[derive(Clone)]
pub struct AppState {
    pub store: Arc<Mutex<TelemetryStore>>,
    pub tx: broadcast::Sender<TelemetryFrame>,
    pub console_tx: broadcast::Sender<String>,
    pub transport: Arc<Mutex<TransportController>>,
    pub workspace: Arc<WorkspaceManager>,
    pub channel_names: Vec<String>,
    pub sim_params: Arc<Mutex<SimulatorParams>>,
    pub build_lock: Arc<Mutex<()>>,
    pub build_cancel: Arc<AtomicBool>,
    pub approvals: Arc<ApprovalManager>,
}

#[derive(Serialize)]
struct StatusResponse {
    version: &'static str,
    transport: String,
    is_demo: bool,
    workspace_root: String,
    arduino_cli: Option<String>,
    channels: Vec<String>,
    total_frames: u64,
    crc_errors: u64,
    dropped_frames: u64,
    recording: bool,
    recorded_frames: usize,
    ring_frames: usize,
    sim_params: SimulatorParams,
    serial_ports: Vec<String>,
    boards: Vec<BoardDefinition>,
}

#[derive(Deserialize)]
struct FileQuery {
    path: String,
}

#[derive(Deserialize)]
struct SaveFileRequest {
    path: String,
    content: String,
    #[serde(default)]
    create_only: bool,
}

#[derive(Deserialize)]
struct FileTransferRequest {
    from: String,
    to: String,
}

#[derive(Deserialize)]
struct BuildRequest {
    file_path: String,
    fqbn: String,
    port: Option<String>,
}

#[derive(Deserialize)]
struct ConnectRequest {
    mode: String, // "demo" | "serial" | "udp"
    port: Option<String>,
    baud: Option<u32>,
    rate_hz: Option<u32>,
    udp_addr: Option<String>,
}

#[derive(Deserialize)]
struct SerialSendRequest {
    #[serde(default)]
    line: Option<String>,
    #[serde(default)]
    hex: Option<String>,
}

#[derive(Deserialize)]
struct ApprovalRequestBody {
    operation: String,
    target: String,
    #[serde(default)]
    params: serde_json::Value,
}

pub fn build_router(state: AppState) -> Router {
    build_router_with_security(state, SecurityConfig::default())
}

pub fn build_router_with_security(state: AppState, security: SecurityConfig) -> Router {
    Router::new()
        .route("/ws", get(ws_handler))
        .route("/ws/console", get(ws_console_handler))
        .route("/api/status", get(status_handler))
        .route("/api/ports", get(ports_handler))
        .route("/api/files", get(list_files_handler))
        .route(
            "/api/file",
            get(read_file_handler)
                .post(save_file_handler)
                .delete(delete_file_handler),
        )
        .route("/api/file/rename", post(rename_file_handler))
        .route("/api/file/duplicate", post(duplicate_file_handler))
        .route("/api/approvals", post(approvals_handler))
        .route("/api/compile", post(compile_handler))
        .route("/api/build/cancel", post(build_cancel_handler))
        .route("/api/upload", post(upload_handler))
        .route("/api/upload-ota", post(upload_ota_handler))
        .route("/api/toolchain/cores", get(toolchain_cores_handler))
        .route(
            "/api/toolchain/install-core",
            post(toolchain_install_core_handler),
        )
        .route("/api/usb/doctor", get(usb_doctor_handler))
        .route(
            "/api/diagnostics/analyze",
            post(diagnostics_analyze_handler),
        )
        .route("/api/libs/search", get(libs_search_handler))
        .route("/api/libs/install", post(libs_install_handler))
        .route(
            "/api/libs/install-custom",
            post(libs_install_custom_handler),
        )
        .route("/api/ai/skills", get(ai_skills_handler))
        .route("/api/ai/system-prompt", get(ai_system_prompt_handler))
        .route("/api/ai/chat", post(ai_chat_handler))
        .route("/api/connect", post(connect_handler))
        .route("/api/serial/send", post(serial_send_handler))
        .route("/api/export.csv", get(export_csv_handler))
        .fallback(static_handler)
        .layer(DefaultBodyLimit::max(4 * 1024 * 1024))
        .layer(middleware::from_fn_with_state(
            security,
            security_middleware,
        ))
        .with_state(state)
}

fn json_error(status: StatusCode, code: &str, message: impl Into<String>) -> Response {
    (
        status,
        Json(serde_json::json!({ "error": code, "message": message.into() })),
    )
        .into_response()
}

fn extract_request_token(headers: &HeaderMap, query: Option<&str>) -> Option<String> {
    if let Some(value) = headers.get(header::AUTHORIZATION) {
        if let Ok(raw) = value.to_str() {
            let trimmed = raw.trim();
            if trimmed.len() > 7 && trimmed[..7].eq_ignore_ascii_case("bearer ") {
                return Some(trimmed[7..].trim().to_string());
            }
        }
    }
    if let Some(value) = headers.get("x-astro-token") {
        if let Ok(raw) = value.to_str() {
            let trimmed = raw.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
    }
    if let Some(query) = query {
        for pair in query.split('&') {
            if let Some((key, value)) = pair.split_once('=') {
                if key == "token" && !value.is_empty() {
                    return Some(value.to_string());
                }
            }
        }
    }
    None
}

async fn security_middleware(
    State(cfg): State<SecurityConfig>,
    req: Request,
    next: Next,
) -> Response {
    let path = req.uri().path().to_string();
    let method = req.method().clone();
    let host_header = req
        .headers()
        .get(header::HOST)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();

    if cfg.bind_is_loopback
        && (host_header.is_empty() || !host_header_allowed(&host_header, cfg.bind_ip))
    {
        return json_error(
            StatusCode::FORBIDDEN,
            "invalid_host",
            "Request Host header is not allowed for this loopback-bound server.",
        );
    }

    let is_api_or_ws = path.starts_with("/api/") || path == "/ws" || path.starts_with("/ws/");
    if cfg.require_auth && is_api_or_ws {
        let provided = extract_request_token(req.headers(), req.uri().query());
        let authorized = match (provided.as_deref(), cfg.auth_token.as_deref()) {
            (Some(token), Some(expected)) => {
                constant_time_eq(token.as_bytes(), expected.as_bytes())
            }
            _ => false,
        };
        if !authorized {
            let mut resp = json_error(
                StatusCode::UNAUTHORIZED,
                "unauthorized",
                "Authentication required. Provide a valid bearer token.",
            );
            resp.headers_mut().insert(
                header::WWW_AUTHENTICATE,
                HeaderValue::from_static("Bearer realm=\"astro\""),
            );
            return resp;
        }
    }

    let is_mutating = matches!(
        method,
        axum::http::Method::POST
            | axum::http::Method::PUT
            | axum::http::Method::PATCH
            | axum::http::Method::DELETE
    );
    let is_ws = path == "/ws" || path.starts_with("/ws/");
    if is_mutating || is_ws {
        if let Some(origin) = req.headers().get(header::ORIGIN) {
            let origin_str = origin.to_str().unwrap_or("");
            if !origin_matches_host(&host_header, origin_str) {
                return json_error(
                    StatusCode::FORBIDDEN,
                    "invalid_origin",
                    "Cross-origin requests are not allowed.",
                );
            }
        }
        if let Some(site) = req.headers().get("sec-fetch-site") {
            let site_str = site.to_str().unwrap_or("");
            if !matches!(site_str, "same-origin" | "none") {
                return json_error(
                    StatusCode::FORBIDDEN,
                    "invalid_origin",
                    "Cross-site requests are not allowed.",
                );
            }
        }
    }

    let mut response = next.run(req).await;
    let headers = response.headers_mut();
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(header::X_FRAME_OPTIONS, HeaderValue::from_static("DENY"));
    headers.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("no-referrer"),
    );
    if path.starts_with("/api/") {
        headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    }
    response
}

fn approval_header(headers: &HeaderMap) -> &str {
    headers
        .get("x-astro-approval")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
}

fn require_approval(
    state: &AppState,
    headers: &HeaderMap,
    operation: OperationKind,
    target: &str,
    params: &serde_json::Value,
) -> Result<(), Response> {
    state
        .approvals
        .consume(approval_header(headers), operation, target, params)
        .map_err(|err: ApprovalError| {
            (
                StatusCode::FORBIDDEN,
                Json(serde_json::json!({
                    "error": err.code(),
                    "message": err.message(),
                    "operation": operation.as_str(),
                    "target": target,
                })),
            )
                .into_response()
        })
}

fn workspace_error_status(err: &WorkspaceError) -> StatusCode {
    match err {
        WorkspaceError::InvalidPath(_) => StatusCode::BAD_REQUEST,
        WorkspaceError::NotFound(_) => StatusCode::NOT_FOUND,
        WorkspaceError::AlreadyExists(_) => StatusCode::CONFLICT,
        WorkspaceError::IsDirectory(_) => StatusCode::BAD_REQUEST,
        WorkspaceError::TooLarge(_) => StatusCode::PAYLOAD_TOO_LARGE,
        WorkspaceError::Io(_) => StatusCode::INTERNAL_SERVER_ERROR,
    }
}

async fn approvals_handler(
    State(state): State<AppState>,
    Json(req): Json<ApprovalRequestBody>,
) -> Response {
    let Some(operation) = OperationKind::parse(&req.operation) else {
        return json_error(
            StatusCode::BAD_REQUEST,
            "invalid_operation",
            format!("Unknown operation '{}'.", req.operation),
        );
    };
    if !operation.requires_approval() {
        return json_error(
            StatusCode::BAD_REQUEST,
            "approval_not_required",
            format!(
                "Operation '{}' does not require an approval grant.",
                req.operation
            ),
        );
    }
    let params = if req.params.is_null() {
        serde_json::json!({})
    } else {
        req.params
    };
    if !params.is_object() {
        return json_error(
            StatusCode::BAD_REQUEST,
            "invalid_params",
            "Approval params must be a JSON object.",
        );
    }
    match state.approvals.request(operation, &req.target, &params) {
        Ok(grant) => Json(grant).into_response(),
        Err(err) => json_error(StatusCode::BAD_REQUEST, err.code(), err.message()),
    }
}

type CliCache = std::sync::Mutex<Option<(Instant, Option<String>)>>;
type PortsCache = std::sync::Mutex<Option<(Instant, Vec<String>)>>;
static CLI_CACHE: OnceLock<CliCache> = OnceLock::new();
static PORTS_CACHE: OnceLock<PortsCache> = OnceLock::new();

async fn detect_arduino_cli_cached() -> Option<String> {
    let cache = CLI_CACHE.get_or_init(|| std::sync::Mutex::new(None));
    if let Ok(guard) = cache.lock() {
        if let Some((ts, val)) = guard.as_ref() {
            if ts.elapsed() < Duration::from_secs(3) {
                return val.clone();
            }
        }
    }
    let fresh = detect_arduino_cli().await;
    if let Ok(mut guard) = cache.lock() {
        *guard = Some((Instant::now(), fresh.clone()));
    }
    fresh
}

fn list_serial_ports_cached() -> Vec<String> {
    let cache = PORTS_CACHE.get_or_init(|| std::sync::Mutex::new(None));
    if let Ok(guard) = cache.lock() {
        if let Some((ts, val)) = guard.as_ref() {
            if ts.elapsed() < Duration::from_secs(1) {
                return val.clone();
            }
        }
    }
    let fresh = list_serial_ports();
    if let Ok(mut guard) = cache.lock() {
        *guard = Some((Instant::now(), fresh.clone()));
    }
    fresh
}

async fn status_handler(State(state): State<AppState>) -> Json<StatusResponse> {
    let (total_frames, crc_errors, dropped_frames, recording, recorded_frames, ring_frames) = {
        let store = state.store.lock().await;
        (
            store.total_frames,
            store.crc_errors,
            store.dropped_frames,
            store.is_recording(),
            store.recorded_count(),
            store.ring_len(),
        )
    };
    let sim_params = state.sim_params.lock().await.clone();
    let (transport, is_demo) = {
        let t = state.transport.lock().await;
        (t.label(), t.is_demo())
    };
    let arduino_cli = detect_arduino_cli_cached().await;

    Json(StatusResponse {
        version: env!("CARGO_PKG_VERSION"),
        transport,
        is_demo,
        workspace_root: state.workspace.root().display().to_string(),
        arduino_cli,
        channels: state.channel_names.clone(),
        total_frames,
        crc_errors,
        dropped_frames,
        recording,
        recorded_frames,
        ring_frames,
        sim_params,
        serial_ports: list_serial_ports_cached(),
        boards: supported_boards(),
    })
}

async fn ports_handler() -> Json<Vec<String>> {
    Json(list_serial_ports_cached())
}

async fn list_files_handler(State(state): State<AppState>) -> Json<Vec<FileEntry>> {
    Json(state.workspace.list_files())
}

async fn read_file_handler(State(state): State<AppState>, Query(q): Query<FileQuery>) -> Response {
    match state.workspace.read_file(&q.path) {
        Ok(content) => {
            Json(serde_json::json!({ "path": q.path, "content": content })).into_response()
        }
        Err(e) => (
            workspace_error_status(&e),
            Json(serde_json::json!({ "error": e.to_string() })),
        )
            .into_response(),
    }
}

async fn save_file_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<SaveFileRequest>,
) -> Response {
    if let Err(e) = state.workspace.resolve_safe(&req.path) {
        return (
            workspace_error_status(&e),
            Json(serde_json::json!({ "error": e.to_string() })),
        )
            .into_response();
    }
    if req.content.len() > MAX_WORKSPACE_FILE_BYTES {
        return json_error(
            StatusCode::PAYLOAD_TOO_LARGE,
            "file_too_large",
            format!(
                "Content exceeds the {} byte write limit.",
                MAX_WORKSPACE_FILE_BYTES
            ),
        );
    }
    let params = if req.create_only {
        serde_json::json!({ "content": req.content, "create_only": true })
    } else {
        serde_json::json!({ "content": req.content })
    };
    if let Err(resp) = require_approval(
        &state,
        &headers,
        OperationKind::WriteFile,
        &req.path,
        &params,
    ) {
        return resp;
    }
    let result = if req.create_only {
        state.workspace.write_file_new(&req.path, &req.content)
    } else {
        state.workspace.write_file(&req.path, &req.content)
    };
    match result {
        Ok(()) => Json(serde_json::json!({ "ok": true, "path": req.path })).into_response(),
        Err(e) => (
            workspace_error_status(&e),
            Json(serde_json::json!({ "error": e.to_string() })),
        )
            .into_response(),
    }
}

async fn delete_file_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<FileQuery>,
) -> Response {
    if let Err(e) = state.workspace.resolve_safe(&q.path) {
        return (
            workspace_error_status(&e),
            Json(serde_json::json!({ "error": e.to_string() })),
        )
            .into_response();
    }
    let params = serde_json::json!({});
    if let Err(resp) = require_approval(
        &state,
        &headers,
        OperationKind::DeleteFile,
        &q.path,
        &params,
    ) {
        return resp;
    }
    match state.workspace.delete_file(&q.path) {
        Ok(()) => Json(serde_json::json!({ "ok": true })).into_response(),
        Err(e) => (
            workspace_error_status(&e),
            Json(serde_json::json!({ "error": e.to_string() })),
        )
            .into_response(),
    }
}

async fn rename_file_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<FileTransferRequest>,
) -> Response {
    if let Err(e) = state.workspace.resolve_safe(&req.from) {
        return (
            workspace_error_status(&e),
            Json(serde_json::json!({ "error": e.to_string() })),
        )
            .into_response();
    }
    if let Err(e) = state.workspace.resolve_safe(&req.to) {
        return (
            workspace_error_status(&e),
            Json(serde_json::json!({ "error": e.to_string() })),
        )
            .into_response();
    }
    let params = serde_json::json!({ "to": req.to });
    if let Err(resp) = require_approval(
        &state,
        &headers,
        OperationKind::RenameFile,
        &req.from,
        &params,
    ) {
        return resp;
    }
    match state.workspace.rename_file(&req.from, &req.to) {
        Ok(()) => Json(serde_json::json!({
            "ok": true,
            "from": req.from,
            "to": req.to
        }))
        .into_response(),
        Err(e) => (
            workspace_error_status(&e),
            Json(serde_json::json!({ "error": e.to_string() })),
        )
            .into_response(),
    }
}

async fn duplicate_file_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<FileTransferRequest>,
) -> Response {
    if let Err(e) = state.workspace.resolve_safe(&req.from) {
        return (
            workspace_error_status(&e),
            Json(serde_json::json!({ "error": e.to_string() })),
        )
            .into_response();
    }
    if let Err(e) = state.workspace.resolve_safe(&req.to) {
        return (
            workspace_error_status(&e),
            Json(serde_json::json!({ "error": e.to_string() })),
        )
            .into_response();
    }
    let params = serde_json::json!({ "to": req.to });
    if let Err(resp) = require_approval(
        &state,
        &headers,
        OperationKind::DuplicateFile,
        &req.from,
        &params,
    ) {
        return resp;
    }
    match state.workspace.duplicate_file(&req.from, &req.to) {
        Ok(()) => Json(serde_json::json!({
            "ok": true,
            "from": req.from,
            "to": req.to
        }))
        .into_response(),
        Err(e) => (
            workspace_error_status(&e),
            Json(serde_json::json!({ "error": e.to_string() })),
        )
            .into_response(),
    }
}

fn build_error_response(status: StatusCode, stderr: impl Into<String>) -> Response {
    let error_kind = if status == StatusCode::CONFLICT {
        "conflict"
    } else {
        "invalid_input"
    };
    (
        status,
        Json(BuildResult {
            success: false,
            toolchain_found: true,
            command: String::new(),
            stdout: String::new(),
            stderr: stderr.into(),
            duration_ms: 0,
            error_kind: Some(error_kind.to_string()),
            memory: None,
        }),
    )
        .into_response()
}

fn build_conflict_response() -> Response {
    build_error_response(
        StatusCode::CONFLICT,
        "Another build, flash, or install operation is already in progress. Please wait for it to finish.",
    )
}

async fn build_cancel_handler(State(state): State<AppState>) -> Response {
    let active = match state.build_lock.try_lock() {
        Ok(_guard) => false,
        Err(_) => true,
    };
    if active {
        state.build_cancel.store(true, Ordering::SeqCst);
    }
    Json(serde_json::json!({ "ok": true, "cancelled": active })).into_response()
}

async fn compile_handler(State(state): State<AppState>, Json(req): Json<BuildRequest>) -> Response {
    let fqbn = match validate_fqbn(&req.fqbn) {
        Ok(f) => f,
        Err(e) => return build_error_response(StatusCode::BAD_REQUEST, e),
    };
    let sketch_dir = match state.workspace.resolve_safe(&req.file_path) {
        Ok(full) => full
            .parent()
            .map(|p| p.to_path_buf())
            .unwrap_or_else(|| state.workspace.root().to_path_buf()),
        Err(e) => {
            return build_error_response(
                StatusCode::BAD_REQUEST,
                format!("Invalid sketch path '{}': {}", req.file_path, e),
            );
        }
    };
    let Ok(_build_guard) = state.build_lock.try_lock() else {
        return build_conflict_response();
    };
    state.build_cancel.store(false, Ordering::SeqCst);
    Json(compile_sketch_cancellable(&sketch_dir, fqbn, Some(state.build_cancel.as_ref())).await)
        .into_response()
}

async fn upload_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<BuildRequest>,
) -> Response {
    let fqbn = match validate_fqbn(&req.fqbn) {
        Ok(f) => f,
        Err(e) => return build_error_response(StatusCode::BAD_REQUEST, e),
    };
    let port = match validate_serial_port(req.port.as_deref().unwrap_or("")) {
        Ok(p) => p,
        Err(e) => return build_error_response(StatusCode::BAD_REQUEST, e),
    };

    let sketch_dir = match state.workspace.resolve_safe(&req.file_path) {
        Ok(full) => full
            .parent()
            .map(|p| p.to_path_buf())
            .unwrap_or_else(|| state.workspace.root().to_path_buf()),
        Err(e) => {
            return build_error_response(
                StatusCode::BAD_REQUEST,
                format!("Invalid sketch path '{}': {}", req.file_path, e),
            );
        }
    };

    let Ok(_build_guard) = state.build_lock.try_lock() else {
        return build_conflict_response();
    };
    state.build_cancel.store(false, Ordering::SeqCst);

    let approval_params = serde_json::json!({
        "file_path": req.file_path,
        "fqbn": fqbn,
        "port": port,
    });
    if let Err(resp) = require_approval(
        &state,
        &headers,
        OperationKind::UploadSketch,
        port,
        &approval_params,
    ) {
        return resp;
    }

    // Temporarily release COM port if currently streaming over serial so esptool/avrdude can flash cleanly
    let prev_mode = {
        let mut t = state.transport.lock().await;
        if !t.is_demo() {
            let saved = t.current_mode();
            t.switch_mode(TransportMode::Demo { rate_hz: 1000 });
            Some(saved)
        } else {
            None
        }
    };
    if prev_mode.is_some() {
        tokio::time::sleep(Duration::from_millis(250)).await;
    }

    let result =
        upload_sketch_cancellable(&sketch_dir, fqbn, port, Some(state.build_cancel.as_ref())).await;

    // Restore previous serial/UDP transport after flashing completes
    if let Some(mode) = prev_mode {
        tokio::time::sleep(Duration::from_millis(200)).await;
        let mut t = state.transport.lock().await;
        t.switch_mode(mode);
    }

    Json(result).into_response()
}

#[derive(Deserialize)]
struct LibSearchQuery {
    q: Option<String>,
}

#[derive(Deserialize)]
struct LibInstallRequest {
    name: String,
}

async fn libs_search_handler(Query(q): Query<LibSearchQuery>) -> Response {
    match search_libraries(q.q.as_deref().unwrap_or("")).await {
        Ok(libs) => Json(serde_json::json!({ "ok": true, "libraries": libs })).into_response(),
        Err(err) => Json(serde_json::json!({ "ok": false, "error": err, "libraries": crate::toolchain::curated_robotics_libraries() })).into_response(),
    }
}

#[derive(Deserialize)]
struct LibCustomInstallRequest {
    kind: String,
    source: String,
}

async fn libs_install_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<LibInstallRequest>,
) -> Response {
    let clean_name = match validate_library_name(&req.name) {
        Ok(n) => n,
        Err(e) => return build_error_response(StatusCode::BAD_REQUEST, e),
    };
    let Ok(_build_guard) = state.build_lock.try_lock() else {
        return build_conflict_response();
    };
    state.build_cancel.store(false, Ordering::SeqCst);
    let params = serde_json::json!({});
    if let Err(resp) = require_approval(
        &state,
        &headers,
        OperationKind::InstallLibrary,
        clean_name,
        &params,
    ) {
        return resp;
    }
    Json(install_library_cancellable(clean_name, Some(state.build_cancel.as_ref())).await)
        .into_response()
}

async fn libs_install_custom_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<LibCustomInstallRequest>,
) -> Response {
    let (clean_kind, clean_source) = match validate_custom_library(&req.kind, &req.source) {
        Ok(pair) => pair,
        Err(e) => return build_error_response(StatusCode::BAD_REQUEST, e),
    };
    let Ok(_build_guard) = state.build_lock.try_lock() else {
        return build_conflict_response();
    };
    state.build_cancel.store(false, Ordering::SeqCst);
    let params = serde_json::json!({ "kind": clean_kind, "source": clean_source });
    if let Err(resp) = require_approval(
        &state,
        &headers,
        OperationKind::InstallCustomLibrary,
        clean_source,
        &params,
    ) {
        return resp;
    }
    Json(
        install_library_custom_cancellable(
            clean_kind,
            clean_source,
            Some(state.build_cancel.as_ref()),
        )
        .await,
    )
    .into_response()
}

#[derive(Deserialize)]
struct OtaUploadRequest {
    file_path: String,
    fqbn: String,
    host_ip: String,
}

#[derive(Deserialize)]
struct DiagnosticsRequest {
    serial_log: String,
    file_path: Option<String>,
}

async fn upload_ota_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<OtaUploadRequest>,
) -> Response {
    let fqbn = match validate_fqbn(&req.fqbn) {
        Ok(f) => f,
        Err(e) => return build_error_response(StatusCode::BAD_REQUEST, e),
    };
    let host_ip = match validate_ota_host(&req.host_ip) {
        Ok(h) => h,
        Err(e) => return build_error_response(StatusCode::BAD_REQUEST, e),
    };
    let sketch_dir = match state.workspace.resolve_safe(&req.file_path) {
        Ok(full) => full
            .parent()
            .map(|p| p.to_path_buf())
            .unwrap_or_else(|| state.workspace.root().to_path_buf()),
        Err(e) => {
            return build_error_response(
                StatusCode::BAD_REQUEST,
                format!("Invalid sketch path '{}': {}", req.file_path, e),
            );
        }
    };
    let Ok(_build_guard) = state.build_lock.try_lock() else {
        return build_conflict_response();
    };
    state.build_cancel.store(false, Ordering::SeqCst);
    let params = serde_json::json!({
        "file_path": req.file_path,
        "fqbn": fqbn,
        "host_ip": host_ip,
    });
    if let Err(resp) =
        require_approval(&state, &headers, OperationKind::UploadOta, host_ip, &params)
    {
        return resp;
    }
    Json(
        upload_sketch_ota_cancellable(
            &sketch_dir,
            fqbn,
            host_ip,
            Some(state.build_cancel.as_ref()),
        )
        .await,
    )
    .into_response()
}

#[derive(Deserialize)]
struct CoreInstallRequest {
    core_id: String,
}

async fn toolchain_cores_handler() -> Json<serde_json::Value> {
    let cli = detect_arduino_cli().await;
    let cores = list_board_cores().await;
    Json(serde_json::json!({ "arduino_cli": cli, "cores": cores }))
}

async fn toolchain_install_core_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<CoreInstallRequest>,
) -> Response {
    let clean_core = match validate_core_id(&req.core_id) {
        Ok(c) => c,
        Err(e) => return build_error_response(StatusCode::BAD_REQUEST, e),
    };
    let Ok(_build_guard) = state.build_lock.try_lock() else {
        return build_conflict_response();
    };
    state.build_cancel.store(false, Ordering::SeqCst);
    let params = serde_json::json!({});
    if let Err(resp) = require_approval(
        &state,
        &headers,
        OperationKind::InstallCore,
        clean_core,
        &params,
    ) {
        return resp;
    }
    Json(install_board_core_cancellable(clean_core, Some(state.build_cancel.as_ref())).await)
        .into_response()
}

async fn usb_doctor_handler() -> Json<crate::usb_doctor::UsbDoctorReport> {
    Json(crate::usb_doctor::run_usb_doctor())
}

async fn diagnostics_analyze_handler(
    State(state): State<AppState>,
    Json(req): Json<DiagnosticsRequest>,
) -> Response {
    if req.serial_log.len() > MAX_DIAGNOSTICS_LOG_BYTES {
        return json_error(
            StatusCode::PAYLOAD_TOO_LARGE,
            "log_too_large",
            format!(
                "serial_log exceeds the {} byte limit.",
                MAX_DIAGNOSTICS_LOG_BYTES
            ),
        );
    }
    let elf = match req.file_path.as_deref() {
        Some(fp) if !fp.trim().is_empty() => match state.workspace.resolve_safe(fp) {
            Ok(full) => full.parent().and_then(find_sketch_elf),
            Err(e) => return json_error(workspace_error_status(&e), "invalid_path", e.to_string()),
        },
        _ => None,
    };
    Json(crate::diagnostics::analyze_serial_log(&req.serial_log, elf.as_deref()).await)
        .into_response()
}

async fn ai_skills_handler() -> Json<Vec<crate::ai::RoboticsSkill>> {
    Json(crate::ai::built_in_skills())
}

async fn ai_system_prompt_handler() -> Json<serde_json::Value> {
    Json(serde_json::json!({ "prompt": crate::ai::unified_system_prompt() }))
}

async fn ai_chat_handler(
    Json(req): Json<crate::ai::AiChatRequest>,
) -> Json<crate::ai::AiChatResponse> {
    Json(crate::ai::run_ai_chat(req).await)
}

async fn connect_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<ConnectRequest>,
) -> Response {
    let mode = match req.mode.trim().to_ascii_lowercase().as_str() {
        "serial" => {
            let port = match validate_serial_port(req.port.as_deref().unwrap_or("")) {
                Ok(p) => p.to_string(),
                Err(e) => return json_error(StatusCode::BAD_REQUEST, "invalid_port", e),
            };
            let baud = req.baud.filter(|&b| b > 0).unwrap_or(921_600);
            if !(300..=4_000_000).contains(&baud) {
                return json_error(
                    StatusCode::BAD_REQUEST,
                    "invalid_baud",
                    "Baud rate must be between 300 and 4,000,000.",
                );
            }
            let params = serde_json::json!({ "mode": "serial", "port": port, "baud": baud });
            if let Err(resp) = require_approval(
                &state,
                &headers,
                OperationKind::ConnectSerial,
                &port,
                &params,
            ) {
                return resp;
            }
            TransportMode::Serial { port, baud }
        }
        "udp" => {
            let raw_addr = req.udp_addr.unwrap_or_else(|| "0.0.0.0:9000".to_string());
            let valid_addr = match validate_udp_addr(&raw_addr) {
                Ok(a) => a.to_string(),
                Err(e) => return json_error(StatusCode::BAD_REQUEST, "invalid_udp_addr", e),
            };
            let params = serde_json::json!({ "mode": "udp", "udp_addr": valid_addr });
            if let Err(resp) = require_approval(
                &state,
                &headers,
                OperationKind::ConnectUdp,
                &valid_addr,
                &params,
            ) {
                return resp;
            }
            TransportMode::Udp {
                bind_addr: valid_addr,
                reply_addr: None,
            }
        }
        "demo" => TransportMode::Demo {
            rate_hz: req
                .rate_hz
                .filter(|&r| r > 0)
                .unwrap_or(1000)
                .clamp(50, 10_000),
        },
        other => {
            return json_error(
                StatusCode::BAD_REQUEST,
                "invalid_mode",
                format!(
                    "Unknown transport mode '{}'. Expected 'demo', 'serial', or 'udp'.",
                    other
                ),
            );
        }
    };

    let (label, is_demo) = {
        let mut t = state.transport.lock().await;
        t.switch_mode(mode);
        (t.label(), t.is_demo())
    };

    Json(serde_json::json!({
        "ok": true,
        "transport": label,
        "is_demo": is_demo
    }))
    .into_response()
}

async fn serial_send_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<SerialSendRequest>,
) -> Response {
    let (command, params) = match (req.line, req.hex) {
        (Some(_), Some(_)) => {
            return json_error(
                StatusCode::BAD_REQUEST,
                "invalid_request",
                "Provide either 'line' or 'hex', not both.",
            )
        }
        (None, None) => {
            return json_error(
                StatusCode::BAD_REQUEST,
                "invalid_request",
                "Provide 'line' or 'hex'.",
            )
        }
        (Some(line), None) => {
            if line.chars().count() > MAX_SERIAL_LINE_CHARS {
                return json_error(
                    StatusCode::BAD_REQUEST,
                    "line_too_long",
                    format!("Serial line exceeds {} characters.", MAX_SERIAL_LINE_CHARS),
                );
            }
            if line
                .chars()
                .any(|c| c == '\0' || c == '\n' || (c.is_control() && c != '\r' && c != '\t'))
            {
                return json_error(
                    StatusCode::BAD_REQUEST,
                    "invalid_line",
                    "Serial line contains disallowed control characters.",
                );
            }
            let params = serde_json::json!({ "line": line });
            (ControlCommand::SendRawSerial { line }, params)
        }
        (None, Some(hex)) => {
            let clean = hex.trim();
            if clean.is_empty()
                || clean.len() > MAX_SERIAL_HEX_CHARS
                || !clean.len().is_multiple_of(2)
                || !clean.chars().all(|c| c.is_ascii_hexdigit())
            {
                return json_error(
                    StatusCode::BAD_REQUEST,
                    "invalid_hex",
                    format!(
                        "HEX payload must be an even-length hex string of at most {} characters.",
                        MAX_SERIAL_HEX_CHARS
                    ),
                );
            }
            let mut bytes = Vec::with_capacity(clean.len() / 2);
            for i in (0..clean.len()).step_by(2) {
                match u8::from_str_radix(&clean[i..i + 2], 16) {
                    Ok(b) => bytes.push(b),
                    Err(_) => {
                        return json_error(
                            StatusCode::BAD_REQUEST,
                            "invalid_hex",
                            "HEX payload contains invalid bytes.",
                        )
                    }
                }
            }
            let params = serde_json::json!({ "hex": clean });
            (ControlCommand::SendRawBytes { bytes }, params)
        }
    };
    if let Err(resp) = require_approval(
        &state,
        &headers,
        OperationKind::SerialSend,
        "serial",
        &params,
    ) {
        return resp;
    }
    let cmd_tx = state.transport.lock().await.cmd_sender();
    if cmd_tx.send(command).await.is_err() {
        return json_error(
            StatusCode::SERVICE_UNAVAILABLE,
            "transport_unavailable",
            "Telemetry transport command channel is unavailable.",
        );
    }
    Json(serde_json::json!({ "ok": true })).into_response()
}

async fn export_csv_handler(State(state): State<AppState>) -> impl IntoResponse {
    let store = state.store.lock().await;
    let csv = store.export_csv(&state.channel_names);
    (
        [
            (header::CONTENT_TYPE, "text/csv; charset=utf-8"),
            (
                header::CONTENT_DISPOSITION,
                "attachment; filename=\"astro_telemetry.csv\"",
            ),
        ],
        csv,
    )
}

async fn ws_handler(ws: WebSocketUpgrade, State(state): State<AppState>) -> impl IntoResponse {
    ws.max_message_size(64 * 1024)
        .max_frame_size(64 * 1024)
        .on_upgrade(move |socket| handle_socket(socket, state))
}

fn validate_ws_command(cmd: ControlCommand) -> Option<ControlCommand> {
    match cmd {
        ControlCommand::SetParam { name, value } => {
            let allowed = [
                "kp",
                "ki",
                "kd",
                "setpoint",
                "noise_level",
                "auto_step",
                "load_torque",
                "encoder_ppr",
            ];
            if allowed.contains(&name.as_str()) && value.is_finite() {
                Some(ControlCommand::SetParam { name, value })
            } else {
                None
            }
        }
        ControlCommand::InjectDisturbance { magnitude } if magnitude.is_finite() => {
            Some(ControlCommand::InjectDisturbance {
                magnitude: magnitude.clamp(-1600.0, 1600.0),
            })
        }
        ControlCommand::InjectDisturbance { .. } => None,
        ControlCommand::ResetSimulator => Some(ControlCommand::ResetSimulator),
        ControlCommand::StartRecording => Some(ControlCommand::StartRecording),
        ControlCommand::StopRecording => Some(ControlCommand::StopRecording),
        ControlCommand::StartAutoTune { profile } => {
            let normalized = profile.trim().to_ascii_lowercase();
            let allowed = [
                "tyreus_luyben",
                "ziegler_nichols",
                "zn",
                "fast",
                "pessen",
                "pessen_integral",
            ];
            if normalized.is_empty() || allowed.contains(&normalized.as_str()) {
                Some(ControlCommand::StartAutoTune {
                    profile: normalized,
                })
            } else {
                None
            }
        }
        ControlCommand::StopAutoTune => Some(ControlCommand::StopAutoTune),
        // Raw serial writes must go through POST /api/serial/send with an approval grant.
        ControlCommand::SendRawSerial { .. } | ControlCommand::SendRawBytes { .. } => None,
    }
}

async fn handle_socket(socket: WebSocket, state: AppState) {
    let (mut sender, mut receiver) = socket.split();
    let mut rx = state.tx.subscribe();
    let store = state.store.clone();
    let transport = state.transport.clone();

    info!("Telemetry WebSocket client connected");

    let mut send_task = tokio::spawn(async move {
        let mut batch: Vec<TelemetryFrame> = Vec::with_capacity(256);
        let mut pending_dropped: u64 = 0;
        let mut flush_tick = tokio::time::interval(Duration::from_millis(16));
        flush_tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);

        loop {
            tokio::select! {
                res = rx.recv() => {
                    match res {
                        Ok(frame) => {
                            if batch.len() < 2048 {
                                batch.push(frame);
                            } else {
                                pending_dropped = pending_dropped.saturating_add(1);
                            }
                        }
                        Err(broadcast::error::RecvError::Lagged(skipped)) => {
                            pending_dropped = pending_dropped.saturating_add(skipped);
                        }
                        Err(broadcast::error::RecvError::Closed) => {
                            if pending_dropped > 0 {
                                store.lock().await.record_dropped(pending_dropped);
                            }
                            break;
                        }
                    }
                }
                _ = flush_tick.tick() => {
                    if pending_dropped > 0 {
                        store.lock().await.record_dropped(pending_dropped);
                        pending_dropped = 0;
                    }
                    if !batch.is_empty() {
                        let payload = pack_ws_batch(&batch);
                        batch.clear();
                        if !payload.is_empty() && sender.send(Message::Binary(payload)).await.is_err() {
                            break;
                        }
                    }
                }
            }
        }
    });

    let mut recv_task = tokio::spawn(async move {
        while let Some(Ok(msg)) = receiver.next().await {
            if let Message::Text(text) = msg {
                if let Ok(cmd) = serde_json::from_str::<ControlCommand>(&text) {
                    if let Some(safe_cmd) = validate_ws_command(cmd) {
                        let cmd_tx = transport.lock().await.cmd_sender();
                        let _ = cmd_tx.send(safe_cmd).await;
                    } else {
                        warn!("Rejected unsupported or invalid WebSocket control command");
                    }
                }
            }
        }
    });

    tokio::select! {
        _ = &mut send_task => { recv_task.abort(); },
        _ = &mut recv_task => { send_task.abort(); },
    }
    info!("Telemetry WebSocket client disconnected");
}

async fn ws_console_handler(
    ws: WebSocketUpgrade,
    State(state): State<AppState>,
) -> impl IntoResponse {
    ws.max_message_size(64 * 1024)
        .max_frame_size(64 * 1024)
        .on_upgrade(move |socket| handle_console_socket(socket, state))
}

async fn handle_console_socket(mut socket: WebSocket, state: AppState) {
    let mut rx = state.console_tx.subscribe();
    loop {
        tokio::select! {
            incoming = socket.recv() => {
                match incoming {
                    Some(Ok(Message::Close(_))) | None => break,
                    Some(Ok(Message::Ping(payload))) => {
                        if socket.send(Message::Pong(payload)).await.is_err() {
                            break;
                        }
                    }
                    Some(Ok(_)) => {}
                    Some(Err(_)) => break,
                }
            }
            res = rx.recv() => {
                match res {
                    Ok(line) => {
                        if socket.send(Message::Text(line)).await.is_err() {
                            break;
                        }
                    }
                    Err(broadcast::error::RecvError::Lagged(skipped)) => {
                        let notice = format!("[ASTRO] Serial console skipped {} lines during high-rate burst", skipped);
                        if socket.send(Message::Text(notice)).await.is_err() {
                            break;
                        }
                    }
                    Err(broadcast::error::RecvError::Closed) => break,
                }
            }
        }
    }
}

async fn static_handler(uri: Uri) -> Response {
    let path = uri.path().trim_start_matches('/');
    if path == "api" || path.starts_with("api/") || path == "ws" || path.starts_with("ws/") {
        return (StatusCode::NOT_FOUND, "Not found").into_response();
    }
    let asset_path = if path.is_empty() { "index.html" } else { path };

    match EmbeddedAssets::get(asset_path) {
        Some(content) => {
            let mime = mime_guess::from_path(asset_path)
                .first_or_octet_stream()
                .to_string();
            ([(header::CONTENT_TYPE, mime)], content.data).into_response()
        }
        None => {
            if let Some(index) = EmbeddedAssets::get("index.html") {
                (
                    [(header::CONTENT_TYPE, "text/html; charset=utf-8")],
                    index.data,
                )
                    .into_response()
            } else {
                (
                    StatusCode::NOT_FOUND,
                    "Astro IDE web assets not found. Run `npm run build` in ./web first.",
                )
                    .into_response()
            }
        }
    }
}
