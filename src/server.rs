use std::sync::Arc;
use std::time::Duration;

use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{DefaultBodyLimit, Query, State};
use axum::http::{header, StatusCode, Uri};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use futures_util::{SinkExt, StreamExt};
use rust_embed::RustEmbed;
use serde::{Deserialize, Serialize};
use tokio::sync::{broadcast, Mutex};
use tracing::info;

use crate::ingest::{list_serial_ports, validate_udp_addr, TransportController, TransportMode};
use crate::protocol::{pack_ws_batch, ControlCommand, TelemetryFrame};
use crate::ring_buffer::TelemetryStore;
use crate::simulator::SimulatorParams;
use crate::toolchain::{
    compile_sketch, detect_arduino_cli, find_sketch_elf, install_board_core, install_library,
    install_library_custom, list_board_cores, search_libraries, supported_boards, upload_sketch,
    upload_sketch_ota, validate_core_id, validate_custom_library, validate_fqbn,
    validate_library_name, validate_ota_host, validate_serial_port, BoardDefinition, BuildResult,
};
use crate::workspace::{FileEntry, WorkspaceManager};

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
    line: String,
}

pub fn build_router(state: AppState) -> Router {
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
        .route("/api/compile", post(compile_handler))
        .route("/api/upload", post(upload_handler))
        .route("/api/upload-ota", post(upload_ota_handler))
        .route("/api/toolchain/cores", get(toolchain_cores_handler))
        .route("/api/toolchain/install-core", post(toolchain_install_core_handler))
        .route("/api/usb/doctor", get(usb_doctor_handler))
        .route("/api/diagnostics/analyze", post(diagnostics_analyze_handler))
        .route("/api/libs/search", get(libs_search_handler))
        .route("/api/libs/install", post(libs_install_handler))
        .route("/api/libs/install-custom", post(libs_install_custom_handler))
        .route("/api/ai/skills", get(ai_skills_handler))
        .route("/api/ai/system-prompt", get(ai_system_prompt_handler))
        .route("/api/ai/chat", post(ai_chat_handler))
        .route("/api/connect", post(connect_handler))
        .route("/api/serial/send", post(serial_send_handler))
        .route("/api/export.csv", get(export_csv_handler))
        .fallback(static_handler)
        .layer(DefaultBodyLimit::max(4 * 1024 * 1024))
        .with_state(state)
}

async fn status_handler(State(state): State<AppState>) -> Json<StatusResponse> {
    let store = state.store.lock().await;
    let sim_params = state.sim_params.lock().await.clone();
    let (transport, is_demo) = {
        let t = state.transport.lock().await;
        (t.label(), t.is_demo())
    };
    let arduino_cli = detect_arduino_cli().await;

    Json(StatusResponse {
        version: env!("CARGO_PKG_VERSION"),
        transport,
        is_demo,
        workspace_root: state.workspace.root().display().to_string(),
        arduino_cli,
        channels: state.channel_names.clone(),
        total_frames: store.total_frames,
        crc_errors: store.crc_errors,
        dropped_frames: store.dropped_frames,
        recording: store.is_recording(),
        recorded_frames: store.recorded_count(),
        ring_frames: store.ring_len(),
        sim_params,
        serial_ports: list_serial_ports(),
        boards: supported_boards(),
    })
}

async fn ports_handler() -> Json<Vec<String>> {
    Json(list_serial_ports())
}

async fn list_files_handler(State(state): State<AppState>) -> Json<Vec<FileEntry>> {
    Json(state.workspace.list_files())
}

async fn read_file_handler(
    State(state): State<AppState>,
    Query(q): Query<FileQuery>,
) -> Response {
    match state.workspace.read_file(&q.path) {
        Ok(content) => Json(serde_json::json!({ "path": q.path, "content": content })).into_response(),
        Err(e) => (StatusCode::NOT_FOUND, Json(serde_json::json!({ "error": e }))).into_response(),
    }
}

async fn save_file_handler(
    State(state): State<AppState>,
    Json(req): Json<SaveFileRequest>,
) -> Response {
    match state.workspace.write_file(&req.path, &req.content) {
        Ok(()) => Json(serde_json::json!({ "ok": true, "path": req.path })).into_response(),
        Err(e) => (StatusCode::BAD_REQUEST, Json(serde_json::json!({ "error": e }))).into_response(),
    }
}

async fn delete_file_handler(
    State(state): State<AppState>,
    Query(q): Query<FileQuery>,
) -> Response {
    match state.workspace.delete_file(&q.path) {
        Ok(()) => Json(serde_json::json!({ "ok": true })).into_response(),
        Err(e) => (StatusCode::BAD_REQUEST, Json(serde_json::json!({ "error": e }))).into_response(),
    }
}

fn build_error_response(status: StatusCode, stderr: impl Into<String>) -> Response {
    (
        status,
        Json(BuildResult {
            success: false,
            toolchain_found: true,
            command: String::new(),
            stdout: String::new(),
            stderr: stderr.into(),
            duration_ms: 0,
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

async fn compile_handler(
    State(state): State<AppState>,
    Json(req): Json<BuildRequest>,
) -> Response {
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
    Json(compile_sketch(&sketch_dir, fqbn).await).into_response()
}

async fn upload_handler(
    State(state): State<AppState>,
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

    let result = upload_sketch(&sketch_dir, fqbn, port).await;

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
    Json(req): Json<LibInstallRequest>,
) -> Response {
    let clean_name = match validate_library_name(&req.name) {
        Ok(n) => n,
        Err(e) => return build_error_response(StatusCode::BAD_REQUEST, e),
    };
    let Ok(_build_guard) = state.build_lock.try_lock() else {
        return build_conflict_response();
    };
    Json(install_library(clean_name).await).into_response()
}

async fn libs_install_custom_handler(
    State(state): State<AppState>,
    Json(req): Json<LibCustomInstallRequest>,
) -> Response {
    let (clean_kind, clean_source) = match validate_custom_library(&req.kind, &req.source) {
        Ok(pair) => pair,
        Err(e) => return build_error_response(StatusCode::BAD_REQUEST, e),
    };
    let Ok(_build_guard) = state.build_lock.try_lock() else {
        return build_conflict_response();
    };
    Json(install_library_custom(clean_kind, clean_source).await).into_response()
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
    Json(upload_sketch_ota(&sketch_dir, fqbn, host_ip).await).into_response()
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
    Json(req): Json<CoreInstallRequest>,
) -> Response {
    let clean_core = match validate_core_id(&req.core_id) {
        Ok(c) => c,
        Err(e) => return build_error_response(StatusCode::BAD_REQUEST, e),
    };
    let Ok(_build_guard) = state.build_lock.try_lock() else {
        return build_conflict_response();
    };
    Json(install_board_core(clean_core).await).into_response()
}

async fn usb_doctor_handler() -> Json<crate::usb_doctor::UsbDoctorReport> {
    Json(crate::usb_doctor::run_usb_doctor())
}

async fn diagnostics_analyze_handler(
    State(state): State<AppState>,
    Json(req): Json<DiagnosticsRequest>,
) -> Json<crate::diagnostics::DiagnosticsReport> {
    let elf = req.file_path.as_deref().and_then(|fp| {
        state
            .workspace
            .resolve_safe(fp)
            .ok()
            .and_then(|full| full.parent().and_then(find_sketch_elf))
    });
    Json(crate::diagnostics::analyze_serial_log(&req.serial_log, elf.as_deref()).await)
}

async fn ai_skills_handler() -> Json<Vec<crate::ai::RoboticsSkill>> {
    Json(crate::ai::built_in_skills())
}

async fn ai_system_prompt_handler() -> Json<serde_json::Value> {
    Json(serde_json::json!({ "prompt": crate::ai::unified_system_prompt() }))
}

async fn ai_chat_handler(Json(req): Json<crate::ai::AiChatRequest>) -> Json<crate::ai::AiChatResponse> {
    Json(crate::ai::run_ai_chat(req).await)
}

async fn connect_handler(
    State(state): State<AppState>,
    Json(req): Json<ConnectRequest>,
) -> Response {
    let mode = match req.mode.as_str() {
        "serial" => {
            let port = match validate_serial_port(req.port.as_deref().unwrap_or("")) {
                Ok(p) => p.to_string(),
                Err(e) => {
                    return (
                        StatusCode::BAD_REQUEST,
                        Json(serde_json::json!({ "error": e })),
                    )
                        .into_response();
                }
            };
            TransportMode::Serial {
                port,
                baud: req.baud.filter(|&b| b > 0).unwrap_or(921_600),
            }
        }
        "udp" => {
            let raw_addr = req.udp_addr.unwrap_or_else(|| "0.0.0.0:9000".to_string());
            let valid_addr = match validate_udp_addr(&raw_addr) {
                Ok(a) => a.to_string(),
                Err(e) => {
                    return (
                        StatusCode::BAD_REQUEST,
                        Json(serde_json::json!({ "error": e })),
                    )
                        .into_response();
                }
            };
            TransportMode::Udp {
                bind_addr: valid_addr,
                reply_addr: None,
            }
        }
        _ => TransportMode::Demo {
            rate_hz: req.rate_hz.filter(|&r| r > 0).unwrap_or(1000),
        },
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
    Json(req): Json<SerialSendRequest>,
) -> Response {
    let cmd_tx = state.transport.lock().await.cmd_sender();
    let _ = cmd_tx
        .send(ControlCommand::SendRawSerial { line: req.line })
        .await;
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
    ws.on_upgrade(move |socket| handle_socket(socket, state))
}

async fn handle_socket(socket: WebSocket, state: AppState) {
    let (mut sender, mut receiver) = socket.split();
    let mut rx = state.tx.subscribe();
    let transport = state.transport.clone();

    info!("Telemetry WebSocket client connected");

    let mut send_task = tokio::spawn(async move {
        let mut batch: Vec<TelemetryFrame> = Vec::with_capacity(256);
        let mut flush_tick = tokio::time::interval(Duration::from_millis(16));
        flush_tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);

        loop {
            tokio::select! {
                res = rx.recv() => {
                    match res {
                        Ok(frame) => {
                            if batch.len() < 2048 {
                                batch.push(frame);
                            }
                        }
                        Err(broadcast::error::RecvError::Lagged(_)) => {}
                        Err(broadcast::error::RecvError::Closed) => break,
                    }
                }
                _ = flush_tick.tick() => {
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
                    let cmd_tx = transport.lock().await.cmd_sender();
                    let _ = cmd_tx.send(cmd).await;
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
    ws.on_upgrade(move |socket| handle_console_socket(socket, state))
}

async fn handle_console_socket(mut socket: WebSocket, state: AppState) {
    let mut rx = state.console_tx.subscribe();
    loop {
        match rx.recv().await {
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

async fn static_handler(uri: Uri) -> Response {
    let path = uri.path().trim_start_matches('/');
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
                ([(header::CONTENT_TYPE, "text/html; charset=utf-8")], index.data).into_response()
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
