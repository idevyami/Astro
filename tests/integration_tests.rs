use astro::protocol::{
    cobs_decode, cobs_encode, decode_cobs_packet, encode_cobs_packet, pack_ws_batch,
    parse_csv_line, TelemetryFrame,
};
use astro::ring_buffer::TelemetryStore;
use astro::simulator::VirtualFirmwareSim;

#[test]
fn cobs_roundtrip_with_zeros() {
    let raw = vec![0x00, 0x11, 0x00, 0x00, 0x22, 0x33, 0x00];
    let encoded = cobs_encode(&raw);
    assert!(!encoded.contains(&0x00), "COBS output must never contain 0x00");
    let decoded = cobs_decode(&encoded).expect("COBS decode failed");
    assert_eq!(raw, decoded);
}

#[test]
fn telemetry_packet_roundtrip_and_crc_validation() {
    let frame = TelemetryFrame {
        timestamp_us: 1_234_567,
        channels: vec![35.0, 34.82, 12.5, -4.2],
        quaternion: Some([1.0, 0.0, 0.0, 0.0]),
    };

    let mut wire = encode_cobs_packet(&frame);
    assert_eq!(wire.pop(), Some(0x00));

    let decoded = decode_cobs_packet(&wire).expect("valid packet should decode");
    assert_eq!(decoded.timestamp_us, frame.timestamp_us);
    assert_eq!(decoded.channels.len(), 4);
    assert!((decoded.channels[1] - 34.82).abs() < 1e-5);
    assert!(decoded.quaternion.is_some());

    wire[5] ^= 0xFF;
    assert!(decode_cobs_packet(&wire).is_err(), "corrupted packet must fail CRC16");
}

#[test]
fn csv_and_key_value_parsers_handle_arduino_streams() {
    let plain = parse_csv_line("12.5, -3.25, 0.001\r\n", 99_000).expect("CSV should parse");
    assert_eq!(plain.channels.len(), 3);
    assert!((plain.channels[0] - 12.5).abs() < 1e-5);

    let kv = parse_csv_line("target:35.0, measured:34.5, pwm:12.2\n", 100_000)
        .expect("key:value format should parse");
    assert_eq!(kv.channels.len(), 3);
    assert!((kv.channels[1] - 34.5).abs() < 1e-5);
}

#[test]
fn simulator_pid_converges_to_setpoint() {
    let mut sim = VirtualFirmwareSim::new();
    sim.set_param("auto_step", 0.0);
    sim.set_param("noise_level", 0.0);
    sim.set_param("setpoint", 40.0);

    let mut last_measured = 0.0;
    for _ in 0..2500 {
        let f = sim.step(0.001);
        last_measured = f.channels[1];
    }
    assert!(
        (last_measured - 40.0).abs() < 1.5,
        "PID should converge near 40.0 deg, got {}",
        last_measured
    );
}

#[test]
fn ring_buffer_wrap_and_csv_export() {
    let mut store = TelemetryStore::new(5, 100);
    for i in 0..12u64 {
        store.push(TelemetryFrame {
            timestamp_us: i * 1000,
            channels: vec![i as f32, (i * 2) as f32],
            quaternion: None,
        });
    }
    assert_eq!(store.ring_len(), 5);
    assert_eq!(store.total_frames, 12);

    let csv = store.export_csv(&["Set".into(), "Meas".into()]);
    let lines: Vec<&str> = csv.lines().collect();
    assert_eq!(lines[0], "timestamp_us,Set,Meas");
    assert_eq!(lines.len(), 6);
}

#[test]
fn ws_batch_packing_header_matches_layout() {
    let f = TelemetryFrame {
        timestamp_us: 5000,
        channels: vec![1.0, 2.0, 3.0],
        quaternion: Some([1.0, 0.0, 0.0, 0.0]),
    };
    let batch = pack_ws_batch(&[f.clone(), f]);
    assert_eq!(u16::from_le_bytes([batch[0], batch[1]]), 2);
    assert_eq!(batch[2], 3);
    assert_eq!(batch[3], 1);
    assert_eq!(batch.len(), 76);
}

#[test]
fn workspace_blocks_path_traversal_and_seeds_sketches() {
    let tmp = std::env::temp_dir().join("astro_test_ws_v2");
    let _ = std::fs::remove_dir_all(&tmp);
    let ws = astro::workspace::WorkspaceManager::new(tmp.clone());

    assert!(ws.resolve_safe("../secret.txt").is_err());
    assert!(ws.resolve_safe("a/../../b").is_err());
    assert!(ws.list_files().iter().any(|f| f.path.ends_with("bldc_pid_controller.ino")));
    let _ = std::fs::remove_dir_all(&tmp);
}

#[test]
fn boards_and_ai_skills_are_populated() {
    assert!(astro::toolchain::supported_boards().len() >= 6);
    assert!(astro::toolchain::curated_robotics_libraries().len() >= 18);
    assert!(astro::ai::built_in_skills().len() >= 8);
    assert!(astro::ai::unified_system_prompt().contains("ASTRO Agent"));
}

#[test]
fn crash_doctor_detects_esp32_panics_and_backtraces() {
    let sample_log = "\
Brownout detector was triggered
Guru Meditation Error: Core 1 panic'ed (LoadProhibited). Exception was unhandled.
Backtrace: 0x400d1a2c:0x3ffb2210 0x400d1b84:0x3ffb2230
Cache disabled but cached memory region accessed
free_heap: 100000 max_alloc_heap: 40000
";
    let report = astro::diagnostics::analyze_serial_log_sync(sample_log);
    let kinds: Vec<&str> = report.issues.iter().map(|i| i.kind.as_str()).collect();
    assert!(kinds.contains(&"brownout"));
    assert!(kinds.contains(&"guru_meditation"));
    assert!(kinds.contains(&"iram_attr"));
    assert!(kinds.contains(&"heap_oom"));
    let addrs = astro::diagnostics::extract_backtrace_addrs(sample_log);
    assert_eq!(addrs, vec!["0x400d1a2c", "0x400d1b84"]);
}

#[test]
fn agent_action_extractor_parses_fenced_actions() {
    let reply = r#"Updating sketch and compiling:
```astro_action
{"tool": "compile_sketch", "summary": "Verify active sketch", "args": {}}
```
```astro_action
{"tool": "upload_sketch", "summary": "Flash ESP32", "args": {}}
```"#;
    let actions = astro::ai::extract_agent_actions(reply);
    assert_eq!(actions.len(), 2);
    assert_eq!(actions[0].tool, "compile_sketch");
    assert!(!actions[0].requires_approval);
    assert_eq!(actions[1].tool, "upload_sketch");
    assert!(actions[1].requires_approval);
}

#[test]
fn usb_doctor_returns_structured_report() {
    let report = astro::usb_doctor::run_usb_doctor();
    assert!(!report.checklist.is_empty());
    assert!(!report.headline.is_empty());
}

#[test]
fn toolchain_parses_flash_and_ram_usage() {
    let out = "Sketch uses 284120 bytes (21%) of program storage space. Maximum is 1310720 bytes.\nGlobal variables use 21456 bytes (6%) of dynamic memory, leaving 306224 bytes for local variables. Maximum is 327680 bytes.";
    let mem = astro::toolchain::parse_memory_usage(out).expect("should parse memory usage");
    assert_eq!(mem.flash_used, 284120);
    assert_eq!(mem.flash_max, 1310720);
    assert_eq!(mem.ram_used, 21456);
    assert_eq!(mem.ram_max, 327680);
    assert!((mem.flash_pct - 21.67).abs() < 0.2);
}

#[test]
fn crash_doctor_heap_parser_ignores_digits_in_key_name() {
    let log = "freeheap2: 10000\nmax_alloc_heap: 4000\n";
    let heap = astro::diagnostics::parse_heap_health(log);
    assert_eq!(heap.free_heap, Some(10000));
    assert_eq!(heap.max_alloc_heap, Some(4000));
    let frag = heap.fragmentation_pct.expect("fragmentation should compute");
    assert!((frag - 60.0).abs() < 0.1);
}

#[test]
fn usb_doctor_status_matches_port_classification() {
    let report = astro::usb_doctor::run_usb_doctor();
    assert!(matches!(
        report.status.as_str(),
        "ok" | "warning" | "no_ports"
    ));
    if report.status == "no_ports" {
        assert!(report.ports.is_empty());
    } else if report.status == "warning" {
        assert!(report
            .ports
            .iter()
            .all(|p| p.chip_family == "Legacy / Virtual COM"));
    }
}

#[tokio::test]
async fn server_rejects_invalid_sketch_paths_and_missing_upload_port() {
    use std::sync::Arc;
    use tokio::sync::{broadcast, Mutex};

    let tmp = std::env::temp_dir().join("astro_test_http_guard");
    let _ = std::fs::remove_dir_all(&tmp);
    let store = Arc::new(Mutex::new(TelemetryStore::new(64, 64)));
    let (tx, _) = broadcast::channel(16);
    let (console_tx, _) = broadcast::channel(16);
    let sim_params = Arc::new(Mutex::new(astro::simulator::SimulatorParams::default()));
    let transport = Arc::new(Mutex::new(astro::ingest::TransportController::new(
        astro::ingest::TransportMode::Demo { rate_hz: 100 },
        store.clone(),
        tx.clone(),
        console_tx.clone(),
        sim_params.clone(),
    )));
    let build_lock = Arc::new(Mutex::new(()));
    let state = astro::server::AppState {
        store,
        tx,
        console_tx,
        transport,
        workspace: Arc::new(astro::workspace::WorkspaceManager::new(tmp.clone())),
        channel_names: vec!["Set".into(), "Meas".into()],
        sim_params,
        build_lock: build_lock.clone(),
    };

    let app = astro::server::build_router(state);
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .expect("bind ephemeral port");
    let addr = listener.local_addr().unwrap();
    let server_handle = tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });

    let client = reqwest::Client::new();
    let base = format!("http://{}", addr);

    // 1. Path traversal on /api/compile must return 400
    let r1 = client
        .post(format!("{}/api/compile", base))
        .json(&serde_json::json!({
            "file_path": "../escape.ino",
            "fqbn": "esp32:esp32:esp32"
        }))
        .send()
        .await
        .expect("compile request");
    assert_eq!(r1.status(), reqwest::StatusCode::BAD_REQUEST);

    // 2. Missing port on /api/upload must return 400
    let r2 = client
        .post(format!("{}/api/upload", base))
        .json(&serde_json::json!({
            "file_path": "bldc_pid_controller/bldc_pid_controller.ino",
            "fqbn": "esp32:esp32:esp32",
            "port": ""
        }))
        .send()
        .await
        .expect("upload request");
    assert_eq!(r2.status(), reqwest::StatusCode::BAD_REQUEST);

    // 3. Path traversal on /api/upload-ota must return 400
    let r3 = client
        .post(format!("{}/api/upload-ota", base))
        .json(&serde_json::json!({
            "file_path": "../../evil.ino",
            "fqbn": "esp32:esp32:esp32",
            "host_ip": "192.168.1.50"
        }))
        .send()
        .await
        .expect("ota request");
    assert_eq!(r3.status(), reqwest::StatusCode::BAD_REQUEST);

    // 4. Concurrent compile/upload/OTA while build_lock is held must return 409 Conflict
    let _held = build_lock.lock().await;
    let c1 = client
        .post(format!("{}/api/compile", base))
        .json(&serde_json::json!({
            "file_path": "bldc_pid_controller/bldc_pid_controller.ino",
            "fqbn": "esp32:esp32:esp32"
        }))
        .send()
        .await
        .expect("concurrent compile");
    assert_eq!(c1.status(), reqwest::StatusCode::CONFLICT);

    let c2 = client
        .post(format!("{}/api/upload", base))
        .json(&serde_json::json!({
            "file_path": "bldc_pid_controller/bldc_pid_controller.ino",
            "fqbn": "esp32:esp32:esp32",
            "port": "COM9"
        }))
        .send()
        .await
        .expect("concurrent upload");
    assert_eq!(c2.status(), reqwest::StatusCode::CONFLICT);

    let c3 = client
        .post(format!("{}/api/upload-ota", base))
        .json(&serde_json::json!({
            "file_path": "bldc_pid_controller/bldc_pid_controller.ino",
            "fqbn": "esp32:esp32:esp32",
            "host_ip": "192.168.1.50"
        }))
        .send()
        .await
        .expect("concurrent ota");
    assert_eq!(c3.status(), reqwest::StatusCode::CONFLICT);
    drop(_held);

    server_handle.abort();
    let _ = std::fs::remove_dir_all(&tmp);
}

#[test]
fn toolchain_actionable_error_hints_cover_com_core_and_ota() {
    let com_err = astro::toolchain::enhance_cli_error(
        "serial.serialutil.SerialException: could not open port 'COM4': PermissionError(13, 'Access is denied.')",
        "",
        Some("esp32:esp32:esp32"),
        false,
    );
    assert!(com_err.contains("[ASTRO Hint]"));
    assert!(com_err.contains("COM port is busy"));

    let core_err = astro::toolchain::enhance_cli_error(
        "Error during build: Platform 'esp32:esp32' not found: platform not installed",
        "",
        Some("esp32:esp32:esp32s3"),
        false,
    );
    assert!(core_err.contains("arduino-cli core install esp32:esp32"));

    let ota_err = astro::toolchain::enhance_cli_error(
        "ERROR: No response from device",
        "",
        Some("esp32:esp32:esp32"),
        true,
    );
    assert!(ota_err.contains("OTA upload failed"));
    assert!(ota_err.contains("ArduinoOTA"));
}

#[test]
fn ai_log_truncation_and_malformed_json_handling() {
    let long_build = format!("HEAD_MARKER\n{}\nTAIL_FATAL_ERROR", "x".repeat(6000));
    let clipped_build = astro::ai::truncate_head_tail(&long_build, 500);
    assert!(clipped_build.chars().count() <= 500);
    assert!(clipped_build.starts_with("HEAD_MARKER"));
    assert!(clipped_build.ends_with("TAIL_FATAL_ERROR"));
    assert!(clipped_build.contains("truncated"));

    let long_serial = format!("OLD_BOOT_LINE\n{}\nGuru Meditation Error: Core 1", "y".repeat(4000));
    let clipped_serial = astro::ai::truncate_tail(&long_serial, 250);
    assert!(clipped_serial.chars().count() <= 250);
    assert!(clipped_serial.ends_with("Guru Meditation Error: Core 1"));
    assert!(!clipped_serial.contains("OLD_BOOT_LINE"));

    assert!(astro::ai::parse_provider_response("gemini", "").is_err());
    assert!(astro::ai::parse_provider_response("gemini", "{not-json").is_err());
    assert!(astro::ai::parse_provider_response("gemini", r#"{"candidates":[]}"#).is_err());
    assert!(astro::ai::parse_provider_response("anthropic", r#"{"content":[{"text":"   "}]}"#).is_err());
    assert!(astro::ai::parse_provider_response("openai_compat", r#"{"choices":[{"message":{"content":""}}]}"#).is_err());

    assert_eq!(
        astro::ai::parse_provider_response("gemini", r#"{"candidates":[{"content":{"parts":[{"text":"OK"}]}}]}"#).unwrap(),
        "OK"
    );
    assert_eq!(
        astro::ai::parse_provider_response("anthropic", r#"{"content":[{"text":"Hi"}]}"#).unwrap(),
        "Hi"
    );
    assert_eq!(
        astro::ai::parse_provider_response("openai_compat", r#"{"choices":[{"message":{"content":"Done"}}]}"#).unwrap(),
        "Done"
    );
}

#[test]
fn workspace_blocks_edge_case_paths_and_invalid_file_ops() {
    let tmp = std::env::temp_dir().join("astro_test_ws_edges");
    let _ = std::fs::remove_dir_all(&tmp);
    let ws = astro::workspace::WorkspaceManager::new(tmp.clone());

    for bad in [
        "",
        "   ",
        "/etc/passwd",
        "\\Windows\\win.ini",
        "C:\\Windows\\win.ini",
        "C:relative.ino",
        "sketch.ino:ads",
        "foo\0bar.ino",
        "foo\nbar.ino",
        "bldc_pid_controller/",
        "a//b.ino",
        "a/./b.ino",
        "sketch. ",
        "CON",
        "sub/nul.ino",
        "COM1.h",
    ] {
        assert!(
            ws.resolve_safe(bad).is_err(),
            "Expected resolve_safe to reject {:?}",
            bad
        );
    }

    assert!(ws.read_file("bldc_pid_controller").is_err(), "reading a directory should fail");
    assert!(ws.write_file("bldc_pid_controller", "oops").is_err(), "overwriting a directory should fail");
    assert!(ws.delete_file("does_not_exist.ino").is_err(), "deleting missing file should fail");

    ws.write_file("nested/test_sketch.ino", "void setup() {}").expect("valid write should succeed");
    assert_eq!(ws.read_file("nested/test_sketch.ino").unwrap(), "void setup() {}");
    ws.delete_file("nested/test_sketch.ino").expect("valid delete should succeed");

    let _ = std::fs::remove_dir_all(&tmp);
}

#[test]
fn protocol_param_line_sanitizes_injection_and_rejects_non_finite() {
    assert!(astro::protocol::encode_param_line("kp", f32::NAN).is_empty());
    assert!(astro::protocol::encode_param_line("kp", f32::INFINITY).is_empty());
    assert!(astro::protocol::encode_param_line("   \r\n", 1.0).is_empty());

    let line = String::from_utf8(astro::protocol::encode_param_line("kp\nRESET", 4.5)).unwrap();
    assert_eq!(line, "SET kpRESET 4.500000\n");

    let empty_ch = TelemetryFrame {
        timestamp_us: 1000,
        channels: vec![],
        quaternion: None,
    };
    assert!(pack_ws_batch(&[empty_ch]).is_empty());
}

#[test]
fn ring_buffer_guards_zero_capacity_escapes_csv_headers_and_sanitizes_nan() {
    let mut store = TelemetryStore::new(0, 10);
    for i in 0..5u64 {
        store.push(TelemetryFrame {
            timestamp_us: i * 1000,
            channels: vec![f32::NAN, 12.5],
            quaternion: Some([f32::NAN, 0.0, 0.0, 0.0]),
        });
    }
    assert_eq!(store.ring_len(), 1, "zero capacity must clamp to 1 instead of growing unbounded");

    let csv = store.export_csv(&["Motor, \"A\"".into(), "Curr".into()]);
    let lines: Vec<&str> = csv.lines().collect();
    assert_eq!(lines[0], "timestamp_us,\"Motor, \"\"A\"\"\",Curr,qw,qx,qy,qz");
    assert!(!lines[1].contains("NaN"));
    assert!(lines[1].contains("0.000000,12.500000,1.000000"));
}

#[test]
fn diagnostics_parses_single_line_heap_in_any_order_and_validates_hex_addrs() {
    let log = "max_alloc_heap: 40000, free_heap: 100000\nBacktrace: 0X400D1A2C:0x3ffb2210 0x4zzzzzzz:0x3ffb2220 0x400d1b84:0x3ffb2230\n";
    let heap = astro::diagnostics::parse_heap_health(log);
    assert_eq!(heap.free_heap, Some(100000));
    assert_eq!(heap.max_alloc_heap, Some(40000));
    let frag = heap.fragmentation_pct.expect("fragmentation should compute");
    assert!((frag - 60.0).abs() < 0.1);

    let addrs = astro::diagnostics::extract_backtrace_addrs(log);
    assert_eq!(addrs, vec!["0x400d1a2c", "0x400d1b84"]);
}

#[test]
fn simulator_ignores_nan_params_and_guards_non_positive_dt() {
    let mut sim = VirtualFirmwareSim::new();
    sim.set_param("kp", f32::NAN);
    sim.set_param("setpoint", f32::INFINITY);
    sim.inject_disturbance(f32::NAN);

    let f0 = sim.step(0.0);
    let f1 = sim.step(f32::NAN);
    assert!(f0.channels.iter().all(|v| v.is_finite()));
    assert!(f1.channels.iter().all(|v| v.is_finite()));
    assert!(f1.quaternion.unwrap().iter().all(|v| v.is_finite()));
}

#[tokio::test]
async fn mcp_handles_ping_notifications_and_requires_write_sketch_content() {
    let tmp = std::env::temp_dir().join("astro_test_mcp_rpc");
    let _ = std::fs::remove_dir_all(&tmp);
    let ws = astro::workspace::WorkspaceManager::new(tmp.clone());

    let ping = astro::mcp::handle_mcp_request(
        &ws,
        &serde_json::json!({ "jsonrpc": "2.0", "id": 1, "method": "ping" }),
    )
    .await
    .expect("ping must return a response");
    assert_eq!(ping["id"], 1);
    assert!(ping["result"].is_object());

    let notif = astro::mcp::handle_mcp_request(
        &ws,
        &serde_json::json!({ "jsonrpc": "2.0", "method": "notifications/cancelled" }),
    )
    .await;
    assert!(notif.is_none(), "notifications must not produce a response");

    let write_missing_content = astro::mcp::handle_mcp_request(
        &ws,
        &serde_json::json!({
            "jsonrpc": "2.0",
            "id": 2,
            "method": "tools/call",
            "params": {
                "name": "write_sketch",
                "arguments": { "path": "bldc_pid_controller/bldc_pid_controller.ino" }
            }
        }),
    )
    .await
    .expect("tools/call must return a response");
    assert_eq!(write_missing_content["result"]["isError"], true);
    assert!(
        !ws.read_file("bldc_pid_controller/bldc_pid_controller.ino")
            .unwrap()
            .is_empty(),
        "missing content must not truncate existing sketch"
    );

    let _ = std::fs::remove_dir_all(&tmp);
}

#[test]
fn ingest_process_serial_chunk_batches_cobs_csv_and_crc_errors() {
    let f1 = TelemetryFrame {
        timestamp_us: 100,
        channels: vec![1.0, 2.0],
        quaternion: None,
    };
    let f2 = TelemetryFrame {
        timestamp_us: 200,
        channels: vec![3.0, 4.0],
        quaternion: None,
    };
    let mut chunk = Vec::new();
    chunk.extend_from_slice(&encode_cobs_packet(&f1));
    // Corrupted COBS packet (invalid CRC)
    let mut bad = encode_cobs_packet(&f2);
    bad[3] ^= 0xFF;
    chunk.extend_from_slice(&bad);
    // Valid COBS packet
    chunk.extend_from_slice(&encode_cobs_packet(&f2));
    // CSV line + plain console line
    chunk.extend_from_slice(b"hello boot\n10.5, 20.5, 30.5\r\n");

    let mut cobs_acc = Vec::new();
    let mut line_acc = Vec::new();
    let outcome = astro::ingest::process_serial_chunk(&chunk, 555_000, &mut cobs_acc, &mut line_acc);

    assert_eq!(outcome.frames.len(), 3, "expected 2 COBS + 1 CSV frames in one batch");
    assert_eq!(outcome.crc_errors, 1, "expected 1 CRC error counted");
    assert!(outcome.console_lines.iter().any(|l| l == "hello boot"));
    assert_eq!(outcome.frames[0].timestamp_us, 100);
    assert_eq!(outcome.frames[1].timestamp_us, 200);
    assert_eq!(outcome.frames[2].timestamp_us, 555_000);
}

#[test]
fn toolchain_input_validators_reject_invalid_values() {
    use astro::toolchain::{
        validate_core_id, validate_custom_library, validate_library_name, validate_ota_host,
    };

    assert!(validate_library_name("").is_err());
    assert!(validate_library_name("   ").is_err());
    assert!(validate_library_name("--evil-flag").is_err());
    assert!(validate_library_name("bad\nname").is_err());
    assert_eq!(validate_library_name("  Simple FOC ").unwrap(), "Simple FOC");

    let local_git = format!("{}127.0.0.1/user/lib.git", "https://");
    let bad_file_url = format!("{}/etc/passwd", "file://");
    let bad_http_host = format!("{}192.168.1.10", "http://");

    assert!(validate_custom_library("tar", &local_git).is_err());
    assert!(validate_custom_library("git", &bad_file_url).is_err());
    assert!(validate_custom_library("zip", "").is_err());
    assert!(validate_custom_library("zip", "--flag.zip").is_err());
    assert_eq!(
        validate_custom_library("git", &local_git).unwrap(),
        ("git", local_git.as_str())
    );
    assert_eq!(
        validate_custom_library("zip", "C:\\libs\\my_lib.zip").unwrap(),
        ("zip", "C:\\libs\\my_lib.zip")
    );

    assert!(validate_core_id("").is_err());
    assert!(validate_core_id("esp32").is_err());
    assert!(validate_core_id("esp32:esp32:extra").is_err());
    assert!(validate_core_id("--config").is_err());
    assert!(validate_core_id("esp32:esp32;rm -rf").is_err());
    assert_eq!(validate_core_id("esp32:esp32").unwrap(), "esp32:esp32");
    assert_eq!(validate_core_id("arduino:avr@1.8.6").unwrap(), "arduino:avr@1.8.6");

    assert!(validate_ota_host("").is_err());
    assert!(validate_ota_host("192.168.1.1; whoami").is_err());
    assert!(validate_ota_host("-badhost").is_err());
    assert!(validate_ota_host("bad..host").is_err());
    assert!(validate_ota_host(&bad_http_host).is_err());
    assert_eq!(validate_ota_host("192.168.1.42").unwrap(), "192.168.1.42");
    assert_eq!(validate_ota_host("esp32-robot.local").unwrap(), "esp32-robot.local");
    assert_eq!(validate_ota_host("fe80::1").unwrap(), "fe80::1");
}

#[tokio::test]
async fn server_validates_install_and_ota_inputs_and_enforces_build_lock() {
    use std::sync::Arc;
    use tokio::sync::{broadcast, Mutex};

    let tmp = std::env::temp_dir().join("astro_test_install_lock");
    let _ = std::fs::remove_dir_all(&tmp);
    let store = Arc::new(Mutex::new(TelemetryStore::new(32, 32)));
    let (tx, _) = broadcast::channel(16);
    let (console_tx, _) = broadcast::channel(16);
    let sim_params = Arc::new(Mutex::new(astro::simulator::SimulatorParams::default()));
    let transport = Arc::new(Mutex::new(astro::ingest::TransportController::new(
        astro::ingest::TransportMode::Demo { rate_hz: 100 },
        store.clone(),
        tx.clone(),
        console_tx.clone(),
        sim_params.clone(),
    )));
    let build_lock = Arc::new(Mutex::new(()));
    let state = astro::server::AppState {
        store,
        tx,
        console_tx,
        transport,
        workspace: Arc::new(astro::workspace::WorkspaceManager::new(tmp.clone())),
        channel_names: vec!["Set".into()],
        sim_params,
        build_lock: build_lock.clone(),
    };

    let app = astro::server::build_router(state);
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let server_handle = tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });

    let client = reqwest::Client::new();
    let base = format!("http://{}", addr);
    let local_git = format!("{}127.0.0.1/org/repo.git", "https://");

    // 400 Bad Request validations
    let bad_lib = client
        .post(format!("{}/api/libs/install", base))
        .json(&serde_json::json!({ "name": "   " }))
        .send()
        .await
        .unwrap();
    assert_eq!(bad_lib.status(), reqwest::StatusCode::BAD_REQUEST);

    let bad_custom = client
        .post(format!("{}/api/libs/install-custom", base))
        .json(&serde_json::json!({ "kind": "ftp", "source": local_git }))
        .send()
        .await
        .unwrap();
    assert_eq!(bad_custom.status(), reqwest::StatusCode::BAD_REQUEST);

    let bad_core = client
        .post(format!("{}/api/toolchain/install-core", base))
        .json(&serde_json::json!({ "core_id": "invalid_core" }))
        .send()
        .await
        .unwrap();
    assert_eq!(bad_core.status(), reqwest::StatusCode::BAD_REQUEST);

    let bad_ota = client
        .post(format!("{}/api/upload-ota", base))
        .json(&serde_json::json!({
            "file_path": "bldc_pid_controller/bldc_pid_controller.ino",
            "fqbn": "esp32:esp32:esp32",
            "host_ip": "192.168.1.50; rm -rf /"
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(bad_ota.status(), reqwest::StatusCode::BAD_REQUEST);

    // 409 Conflict when build_lock is held
    let _held = build_lock.lock().await;
    let c_core = client
        .post(format!("{}/api/toolchain/install-core", base))
        .json(&serde_json::json!({ "core_id": "esp32:esp32" }))
        .send()
        .await
        .unwrap();
    assert_eq!(c_core.status(), reqwest::StatusCode::CONFLICT);

    let c_lib = client
        .post(format!("{}/api/libs/install", base))
        .json(&serde_json::json!({ "name": "Simple FOC" }))
        .send()
        .await
        .unwrap();
    assert_eq!(c_lib.status(), reqwest::StatusCode::CONFLICT);

    let c_custom = client
        .post(format!("{}/api/libs/install-custom", base))
        .json(&serde_json::json!({ "kind": "git", "source": local_git }))
        .send()
        .await
        .unwrap();
    assert_eq!(c_custom.status(), reqwest::StatusCode::CONFLICT);
    drop(_held);

    server_handle.abort();
    let _ = std::fs::remove_dir_all(&tmp);
}

#[test]
fn ai_sanitize_chat_input_enforces_message_and_history_caps() {
    use astro::ai::{
        sanitize_chat_input, ChatTurn, MAX_AI_HISTORY_TOTAL_CHARS, MAX_AI_HISTORY_TURNS,
        MAX_AI_MESSAGE_CHARS,
    };

    assert!(sanitize_chat_input("   ", &[]).is_err());

    let huge_msg = "a".repeat(MAX_AI_MESSAGE_CHARS + 5_000);
    let history: Vec<ChatTurn> = (0..(MAX_AI_HISTORY_TURNS + 15))
        .map(|i| ChatTurn {
            role: if i % 2 == 0 { "user".into() } else { "assistant".into() },
            content: format!("turn-{}-{}", i, "x".repeat(3000)),
        })
        .collect();

    let (clean_msg, clean_hist) = sanitize_chat_input(&huge_msg, &history).unwrap();
    assert!(clean_msg.chars().count() <= MAX_AI_MESSAGE_CHARS);
    assert!(clean_hist.len() <= MAX_AI_HISTORY_TURNS);
    let total_chars: usize = clean_hist.iter().map(|t| t.content.chars().count()).sum();
    assert!(total_chars <= MAX_AI_HISTORY_TOTAL_CHARS);
    assert!(clean_hist
        .last()
        .unwrap()
        .content
        .contains(&format!("turn-{}", MAX_AI_HISTORY_TURNS + 14)));
}

#[test]
fn usb_doctor_diagnose_ports_handles_vid_pid_sorting_and_edge_cases() {
    use serialport::{SerialPortInfo, SerialPortType, UsbPortInfo};

    let make_usb = |port: &str, vid: u16, pid: u16, mfr: Option<&str>, prod: Option<&str>| {
        SerialPortInfo {
            port_name: port.to_string(),
            port_type: SerialPortType::UsbPort(UsbPortInfo {
                vid,
                pid,
                serial_number: None,
                manufacturer: mfr.map(|s| s.to_string()),
                product: prod.map(|s| s.to_string()),
            }),
        }
    };

    // 1. Empty -> no_ports
    let empty = astro::usb_doctor::diagnose_ports(vec![]);
    assert_eq!(empty.status, "no_ports");

    // 2. Only Bluetooth + 0000:0000 USB -> warning
    let warn_rep = astro::usb_doctor::diagnose_ports(vec![
        SerialPortInfo {
            port_name: "COM5".into(),
            port_type: SerialPortType::BluetoothPort,
        },
        make_usb("COM6", 0x0000, 0x0000, Some("   "), None),
    ]);
    assert_eq!(warn_rep.status, "warning");
    assert_eq!(warn_rep.ports[0].chip_family, "Bluetooth Serial");
    assert_eq!(warn_rep.ports[1].manufacturer, "Unknown");

    // 3. Mixed USB + Legacy: USB ports sorted first, COM3 before COM10
    let ok_rep = astro::usb_doctor::diagnose_ports(vec![
        SerialPortInfo {
            port_name: "COM1".into(),
            port_type: SerialPortType::Unknown,
        },
        make_usb("COM10", 0x1A86, 0x55D3, Some("WCH"), Some("CH343")),
        make_usb("COM3", 0x303A, 0x1001, Some("Espressif"), Some("USB JTAG")),
    ]);
    assert_eq!(ok_rep.status, "ok");
    assert_eq!(ok_rep.ports[0].port_name, "COM3");
    assert_eq!(ok_rep.ports[1].port_name, "COM10");
    assert_eq!(ok_rep.ports[2].port_name, "COM1");
    assert!(ok_rep.ports[0].chip_family.contains("Espressif"));
    assert!(ok_rep.ports[1].chip_family.contains("CH343"));

    // 4. Teensy vs generic 0x16C0 V-USB device
    let (teensy_chip, _, _, _) = astro::usb_doctor::classify_usb_chip(0x16C0, 0x0483);
    assert!(teensy_chip.contains("Teensy"));
    let (other_vusb, _, _, _) = astro::usb_doctor::classify_usb_chip(0x16C0, 0x05DC);
    assert_eq!(other_vusb, "Generic USB-UART Bridge");
}

#[test]
fn toolchain_fqbn_port_and_search_validators() {
    use astro::toolchain::{validate_fqbn, validate_search_query, validate_serial_port};

    // FQBN validation
    assert_eq!(validate_fqbn("esp32:esp32:esp32").unwrap(), "esp32:esp32:esp32");
    assert_eq!(
        validate_fqbn("  esp32:esp32:esp32s3:CDCOnBoot=cdc,FlashSize=8M ").unwrap(),
        "esp32:esp32:esp32s3:CDCOnBoot=cdc,FlashSize=8M"
    );
    for bad in [
        "",
        "   ",
        "--fqbn",
        "esp32:esp32",
        "esp32:esp32:esp32:",
        "esp32:esp32:esp32:a:b",
        "esp32::esp32",
        "esp32:esp32:-board",
        "esp32:esp32:esp32;rm",
        "esp32:esp32:esp32\n",
        "esp32:esp32:esp32 extra",
    ] {
        assert!(validate_fqbn(bad).is_err(), "Expected FQBN {:?} to be rejected", bad);
    }

    // Serial port validation
    assert_eq!(validate_serial_port("COM3").unwrap(), "COM3");
    assert_eq!(validate_serial_port("\\\\.\\COM12").unwrap(), "\\\\.\\COM12");
    assert_eq!(validate_serial_port("/dev/ttyUSB0").unwrap(), "/dev/ttyUSB0");
    for bad in ["", "   ", "-p", "--port", "COM3\n", "COM3 extra", "COM3\0"] {
        assert!(validate_serial_port(bad).is_err(), "Expected port {:?} to be rejected", bad);
    }

    // Search query validation
    assert_eq!(validate_search_query("   ").unwrap(), "");
    assert_eq!(validate_search_query("Simple FOC").unwrap(), "Simple FOC");
    assert!(validate_search_query("--format").is_err());
    assert!(validate_search_query("mpu\n6050").is_err());
    assert!(validate_search_query(&"a".repeat(129)).is_err());
}

#[tokio::test]
async fn ai_base_url_validation_and_error_truncation() {
    use astro::ai::{run_ai_chat, truncate_error_text, validate_base_url, AiChatRequest, MAX_AI_ERROR_CHARS};

    let valid_https = format!("{}127.0.0.1/v1/", "https://");
    let valid_https_trimmed = format!("{}127.0.0.1/v1", "https://");
    let valid_http = format!("{}127.0.0.1:11434/v1", "http://");
    let bad_file = format!("{}/etc/passwd", "file://");
    let bad_ftp = format!("{}127.0.0.1/v1", "ftp://");
    let bad_ctrl = format!("{}127.0.0.1/v1\nX-Inject: 1", "https://");
    let bad_space = format!("{}127.0.0.1/v1 extra", "https://");

    assert_eq!(validate_base_url("").unwrap(), None);
    assert_eq!(validate_base_url("   ").unwrap(), None);
    assert_eq!(
        validate_base_url(&valid_https).unwrap(),
        Some(valid_https_trimmed.as_str())
    );
    assert_eq!(
        validate_base_url(&valid_http).unwrap(),
        Some(valid_http.as_str())
    );
    for bad in [
        bad_file.as_str(),
        bad_ftp.as_str(),
        "javascript:alert(1)",
        "not-a-url",
        bad_ctrl.as_str(),
        bad_space.as_str(),
    ] {
        assert!(validate_base_url(bad).is_err(), "Expected base_url {:?} to be rejected", bad);
    }

    // Truncation preserves short errors and caps long UTF-8 errors safely
    assert_eq!(truncate_error_text("  short error  ", 800), "short error");
    let huge = format!("خطا: {}", "آ".repeat(2000));
    let clipped = truncate_error_text(&huge, MAX_AI_ERROR_CHARS);
    assert!(clipped.chars().count() <= MAX_AI_ERROR_CHARS);
    assert!(clipped.ends_with("... [truncated]"));

    // run_ai_chat rejects invalid base_url before making any network request
    let resp = run_ai_chat(AiChatRequest {
        provider: "openai".into(),
        base_url: bad_file,
        api_key: String::new(),
        model: "gpt-4o-mini".into(),
        skill_id: "firmware_architect".into(),
        skill_ids: vec![],
        custom_skills: vec![],
        temperature: None,
        custom_prompt: None,
        system_prompt_override: None,
        agent_mode: false,
        message: "Hello".into(),
        history: vec![],
        context_code: None,
        context_file: None,
        context_board: None,
        context_build_log: None,
        context_serial_tail: None,
        context_lint_summary: None,
        context_crash_summary: None,
    })
    .await;
    assert!(!resp.ok);
    assert!(resp.error.unwrap_or_default().contains("http:// or https://"));
}

#[tokio::test]
async fn ingest_udp_addr_validation_and_rapid_switch_mode() {
    use std::sync::Arc;
    use tokio::sync::{broadcast, Mutex};

    assert!(astro::ingest::validate_udp_addr("0.0.0.0:9000").is_ok());
    assert!(astro::ingest::validate_udp_addr("[::1]:9000").is_ok());
    assert!(astro::ingest::validate_udp_addr("").is_err());
    assert!(astro::ingest::validate_udp_addr("not_an_addr").is_err());
    assert!(astro::ingest::validate_udp_addr("0.0.0.0:9000\n").is_err());

    let store = Arc::new(Mutex::new(TelemetryStore::new(32, 32)));
    let (tx, _) = broadcast::channel(16);
    let (console_tx, _) = broadcast::channel(32);
    let sim_params = Arc::new(Mutex::new(astro::simulator::SimulatorParams::default()));
    let mut ctrl = astro::ingest::TransportController::new(
        astro::ingest::TransportMode::Demo { rate_hz: 100 },
        store,
        tx,
        console_tx,
        sim_params,
    );
    ctrl.switch_mode(astro::ingest::TransportMode::Udp {
        bind_addr: "127.0.0.1:0".into(),
        reply_addr: None,
    });
    assert!(!ctrl.is_demo());
    ctrl.switch_mode(astro::ingest::TransportMode::Demo { rate_hz: 200 });
    assert!(ctrl.is_demo());
}

#[tokio::test]
async fn server_enforces_fqbn_port_udp_and_4mib_body_limit() {
    use std::sync::Arc;
    use tokio::sync::{broadcast, Mutex};

    let tmp = std::env::temp_dir().join("astro_test_hardening_v3");
    let _ = std::fs::remove_dir_all(&tmp);
    let store = Arc::new(Mutex::new(TelemetryStore::new(32, 32)));
    let (tx, _) = broadcast::channel(16);
    let (console_tx, _) = broadcast::channel(16);
    let sim_params = Arc::new(Mutex::new(astro::simulator::SimulatorParams::default()));
    let transport = Arc::new(Mutex::new(astro::ingest::TransportController::new(
        astro::ingest::TransportMode::Demo { rate_hz: 100 },
        store.clone(),
        tx.clone(),
        console_tx.clone(),
        sim_params.clone(),
    )));
    let state = astro::server::AppState {
        store,
        tx,
        console_tx,
        transport,
        workspace: Arc::new(astro::workspace::WorkspaceManager::new(tmp.clone())),
        channel_names: vec!["Set".into()],
        sim_params,
        build_lock: Arc::new(Mutex::new(())),
    };

    let app = astro::server::build_router(state);
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let server_handle = tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });

    let client = reqwest::Client::new();
    let base = format!("http://{}", addr);

    // Invalid FQBN on compile, upload, upload-ota -> 400
    let bad_compile = client
        .post(format!("{}/api/compile", base))
        .json(&serde_json::json!({
            "file_path": "bldc_pid_controller/bldc_pid_controller.ino",
            "fqbn": "--config-file=/etc/passwd"
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(bad_compile.status(), reqwest::StatusCode::BAD_REQUEST);

    let bad_upload_port = client
        .post(format!("{}/api/upload", base))
        .json(&serde_json::json!({
            "file_path": "bldc_pid_controller/bldc_pid_controller.ino",
            "fqbn": "esp32:esp32:esp32",
            "port": "--evil-port"
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(bad_upload_port.status(), reqwest::StatusCode::BAD_REQUEST);

    let bad_ota_fqbn = client
        .post(format!("{}/api/upload-ota", base))
        .json(&serde_json::json!({
            "file_path": "bldc_pid_controller/bldc_pid_controller.ino",
            "fqbn": "not_an_fqbn",
            "host_ip": "192.168.1.42"
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(bad_ota_fqbn.status(), reqwest::StatusCode::BAD_REQUEST);

    // Invalid UDP addr & serial port on /api/connect -> 400
    let bad_udp = client
        .post(format!("{}/api/connect", base))
        .json(&serde_json::json!({ "mode": "udp", "udp_addr": "invalid-udp-addr" }))
        .send()
        .await
        .unwrap();
    assert_eq!(bad_udp.status(), reqwest::StatusCode::BAD_REQUEST);

    let bad_serial = client
        .post(format!("{}/api/connect", base))
        .json(&serde_json::json!({ "mode": "serial", "port": "--bad-flag" }))
        .send()
        .await
        .unwrap();
    assert_eq!(bad_serial.status(), reqwest::StatusCode::BAD_REQUEST);

    // Flag injection on /api/libs/search -> ok: false without spawning CLI
    let bad_search: serde_json::Value = client
        .get(format!("{}/api/libs/search?q=--help", base))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(bad_search["ok"], false);
    assert!(bad_search["error"].as_str().unwrap_or("").contains("'-'"));

    // Payload exceeding 4 MiB DefaultBodyLimit -> 413 Payload Too Large
    let oversized_body = "x".repeat(4 * 1024 * 1024 + 2048);
    let too_large = client
        .post(format!("{}/api/file", base))
        .header("content-type", "application/json")
        .body(oversized_body)
        .send()
        .await
        .unwrap();
    assert_eq!(too_large.status(), reqwest::StatusCode::PAYLOAD_TOO_LARGE);

    server_handle.abort();
    let _ = std::fs::remove_dir_all(&tmp);
}

#[tokio::test]
async fn ws_console_survives_lagged_burst_without_disconnecting() {
    use std::sync::Arc;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::sync::{broadcast, Mutex};

    let tmp = std::env::temp_dir().join("astro_test_ws_lag");
    let _ = std::fs::remove_dir_all(&tmp);
    let store = Arc::new(Mutex::new(TelemetryStore::new(16, 16)));
    let (tx, _) = broadcast::channel(16);
    // Tiny capacity so a burst triggers broadcast::error::RecvError::Lagged
    let (console_tx, _) = broadcast::channel(4);
    let sim_params = Arc::new(Mutex::new(astro::simulator::SimulatorParams::default()));
    let transport = Arc::new(Mutex::new(astro::ingest::TransportController::new(
        astro::ingest::TransportMode::Demo { rate_hz: 100 },
        store.clone(),
        tx.clone(),
        console_tx.clone(),
        sim_params.clone(),
    )));
    let state = astro::server::AppState {
        store,
        tx,
        console_tx: console_tx.clone(),
        transport,
        workspace: Arc::new(astro::workspace::WorkspaceManager::new(tmp.clone())),
        channel_names: vec!["Set".into()],
        sim_params,
        build_lock: Arc::new(Mutex::new(())),
    };

    let app = astro::server::build_router(state);
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let server_handle = tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });

    let mut stream = tokio::net::TcpStream::connect(addr).await.unwrap();
    let req = format!(
        "GET /ws/console HTTP/1.1\r\nHost: {}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n",
        addr
    );
    stream.write_all(req.as_bytes()).await.unwrap();

    // Read HTTP 101 Switching Protocols header
    let mut header_buf = Vec::new();
    let mut byte = [0u8; 1];
    while !header_buf.ends_with(b"\r\n\r\n") {
        stream.read_exact(&mut byte).await.unwrap();
        header_buf.push(byte[0]);
    }
    let header_str = String::from_utf8_lossy(&header_buf);
    assert!(header_str.starts_with("HTTP/1.1 101"), "Expected 101 upgrade, got {}", header_str);

    // Give server a moment to subscribe to console_tx, then burst > capacity(4) messages
    tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    for i in 0..25 {
        let _ = console_tx.send(format!("burst-line-{}", i));
    }
    let _ = console_tx.send("FINAL_AFTER_LAG".to_string());

    // Read unmasked server-to-client RFC-6455 frames
    let mut received: Vec<String> = Vec::new();
    let read_result = tokio::time::timeout(std::time::Duration::from_secs(3), async {
        loop {
            let mut hdr = [0u8; 2];
            if stream.read_exact(&mut hdr).await.is_err() {
                break;
            }
            let opcode = hdr[0] & 0x0F;
            let mut len = (hdr[1] & 0x7F) as usize;
            if len == 126 {
                let mut ext = [0u8; 2];
                stream.read_exact(&mut ext).await.unwrap();
                len = u16::from_be_bytes(ext) as usize;
            } else if len == 127 {
                let mut ext = [0u8; 8];
                stream.read_exact(&mut ext).await.unwrap();
                len = u64::from_be_bytes(ext) as usize;
            }
            let mut payload = vec![0u8; len];
            stream.read_exact(&mut payload).await.unwrap();
            if opcode == 0x1 {
                let text = String::from_utf8_lossy(&payload).to_string();
                let done = text == "FINAL_AFTER_LAG";
                received.push(text);
                if done {
                    break;
                }
            } else if opcode == 0x8 {
                break;
            }
        }
    })
    .await;

    assert!(read_result.is_ok(), "Timed out waiting for post-lag console frame");
    assert!(
        received.iter().any(|m| m.contains("skipped") && m.contains("lines")),
        "Expected lagged skip notice, got {:?}",
        received
    );
    assert!(
        received.iter().any(|m| m == "FINAL_AFTER_LAG"),
        "Console WS must remain open and deliver frames after Lagged, got {:?}",
        received
    );

    server_handle.abort();
    let _ = std::fs::remove_dir_all(&tmp);
}

#[tokio::test]
async fn mcp_rejects_invalid_fqbn_and_port() {
    let tmp = std::env::temp_dir().join("astro_test_mcp_fqbn");
    let _ = std::fs::remove_dir_all(&tmp);
    let ws = astro::workspace::WorkspaceManager::new(tmp.clone());

    let bad_compile = astro::mcp::handle_mcp_request(
        &ws,
        &serde_json::json!({
            "jsonrpc": "2.0",
            "id": 10,
            "method": "tools/call",
            "params": {
                "name": "compile_sketch",
                "arguments": {
                    "file_path": "bldc_pid_controller/bldc_pid_controller.ino",
                    "fqbn": "--bad-fqbn"
                }
            }
        }),
    )
    .await
    .unwrap();
    assert_eq!(bad_compile["result"]["isError"], true);

    let bad_upload = astro::mcp::handle_mcp_request(
        &ws,
        &serde_json::json!({
            "jsonrpc": "2.0",
            "id": 11,
            "method": "tools/call",
            "params": {
                "name": "upload_sketch",
                "arguments": {
                    "file_path": "bldc_pid_controller/bldc_pid_controller.ino",
                    "fqbn": "esp32:esp32:esp32",
                    "port": "--evil-port"
                }
            }
        }),
    )
    .await
    .unwrap();
    assert_eq!(bad_upload["result"]["isError"], true);

    let _ = std::fs::remove_dir_all(&tmp);
}

#[test]
fn ai_multi_skill_stacking_and_expanded_boards() {
    use astro::ai::{assemble_system_prompt, built_in_skills, AiChatRequest, CustomSkillInput};
    use astro::toolchain::supported_boards;

    let boards = supported_boards();
    assert!(boards.len() >= 8, "Expected >= 8 supported boards, got {}", boards.len());
    for expected in ["esp32", "esp32s3", "uno", "nano", "mega", "teensy41", "pico", "stm32"] {
        assert!(boards.iter().any(|b| b.id == expected), "Missing board {}", expected);
    }

    let skills = built_in_skills();
    assert!(skills.len() >= 11, "Expected >= 11 built-in AI skills, got {}", skills.len());
    assert!(
        skills.iter().any(|s| s.id == "field_reliability" && s.system_prompt.contains("NVS")),
        "Expected field_reliability skill with NVS/RTC guidance"
    );

    let req = AiChatRequest {
        provider: "gemini".into(),
        base_url: String::new(),
        api_key: String::new(),
        model: "gemini-2.5-flash".into(),
        skill_id: "firmware_architect".into(),
        skill_ids: vec![
            "firmware_architect".into(),
            "pid_tuner".into(),
            "sensor_fusion".into(),
            "pid_tuner".into(), // duplicate should be deduplicated
        ],
        custom_skills: vec![CustomSkillInput {
            name: "MAVLink Specialist".into(),
            badge: "MAVLINK".into(),
            prompt: "Always emit MAVLink v2 heartbeat frames at 1 Hz.".into(),
        }],
        temperature: Some(0.25),
        custom_prompt: None,
        system_prompt_override: None,
        agent_mode: true,
        message: "Design FC loop".into(),
        history: vec![],
        context_code: None,
        context_file: None,
        context_board: Some("Raspberry Pi Pico".into()),
        context_build_log: None,
        context_serial_tail: None,
        context_lint_summary: None,
        context_crash_summary: None,
    };

    let prompt = assemble_system_prompt(&req);
    assert!(prompt.contains("4 STACKED"), "Expected 3 built-in + 1 custom = 4 stacked skills");
    assert!(prompt.contains("[Firmware Architect]"));
    assert!(prompt.contains("[PID & Control Engineer]"));
    assert!(prompt.contains("[Sensor Fusion & EKF]"));
    assert!(prompt.contains("[Custom: MAVLink Specialist]"));
    assert_eq!(prompt.matches("[PID & Control Engineer]").count(), 1, "Duplicate skill IDs must be deduplicated");
}

#[test]
fn crash_doctor_detects_arm_hardfault_rp2040_panic_can_and_motor_faults() {
    use astro::diagnostics::analyze_serial_log_sync;

    let arm_log = "HardFault_Handler: CFSR=0x00008200 BFAR=0x00000000\n";
    let arm_rep = analyze_serial_log_sync(arm_log);
    assert!(arm_rep.issues.iter().any(|i| i.kind == "arm_hardfault"));

    let pico_log = "*** PANIC ***\nhard_assertion_failure in pio.c\n";
    let pico_rep = analyze_serial_log_sync(pico_log);
    assert!(pico_rep.issues.iter().any(|i| i.kind == "rp2040_panic"));

    let can_log = "[CAN] MCP2515 init fail — CAN bus-off detected\n";
    let can_rep = analyze_serial_log_sync(can_log);
    assert!(can_rep.issues.iter().any(|i| i.kind == "can_bus_fault"));

    let foc_log = "[DRV] Motor overcurrent trip & FOC align fail\n";
    let foc_rep = analyze_serial_log_sync(foc_log);
    assert!(foc_rep.issues.iter().any(|i| i.kind == "motor_driver_fault"));

    let ledc_log = "error: 'ledcSetup' was not declared in this scope\n";
    let ledc_rep = analyze_serial_log_sync(ledc_log);
    assert!(ledc_rep.issues.iter().any(|i| i.kind == "esp32_core3_ledc"));

    let boot_log = "A fatal error occurred: Failed to connect to ESP32: Timed out waiting for packet header\n";
    let boot_rep = analyze_serial_log_sync(boot_log);
    assert!(boot_rep.issues.iter().any(|i| i.kind == "esp32_boot_mode"));

    let avr_log = "avrdude: stk500_getsync() attempt 10 of 10: not in sync: resp=0x00\n";
    let avr_rep = analyze_serial_log_sync(avr_log);
    assert!(avr_rep.issues.iter().any(|i| i.kind == "avr_old_bootloader"));

    let stm_log = "Error: Unexpected IDCODE 0x2ba01477 on Blue Pill\n";
    let stm_rep = analyze_serial_log_sync(stm_log);
    assert!(stm_rep.issues.iter().any(|i| i.kind == "stm32_clone_swd"));

    let flash_log = "Sketch too big; see https://support.arduino.cc/hc/en-us/articles/360013825179\n";
    let flash_rep = analyze_serial_log_sync(flash_log);
    assert!(flash_rep.issues.iter().any(|i| i.kind == "flash_partition_overflow"));
}

#[test]
fn simulator_relay_autotune_converges_and_applies_pid_gains() {
    use astro::simulator::{compute_pid_from_ultimate, VirtualFirmwareSim};

    // Formula verification: Tyreus-Luyben must be more damped (lower Kp) than Ziegler-Nichols
    let (kp_tl, ki_tl, kd_tl) = compute_pid_from_ultimate(10.0, 0.5, "tyreus_luyben");
    let (kp_zn, ki_zn, kd_zn) = compute_pid_from_ultimate(10.0, 0.5, "ziegler_nichols");
    let (kp_ps, _, _) = compute_pid_from_ultimate(10.0, 0.5, "pessen_integral");
    assert!(kp_tl < kp_zn && kp_zn < kp_ps);
    assert!(ki_tl > 0.0 && ki_zn > ki_tl);
    assert!(kd_tl > 0.0 && kd_zn > 0.0);

    // Closed-loop 1 kHz relay feedback convergence test
    let mut sim = VirtualFirmwareSim::new();
    sim.params.noise_level = 0.05;
    sim.start_autotune("tyreus_luyben");
    assert!(sim.params.autotune_active);

    let mut result = None;
    for _ in 0..8000 {
        let _ = sim.step(0.001);
        if let Some(res) = sim.take_autotune_result() {
            result = Some(res);
            break;
        }
    }
    let res = result.expect("Relay auto-tuner must converge within 8 simulated seconds");
    assert!(!sim.params.autotune_active);
    assert!(res.ku > 0.5 && res.tu > 0.05 && res.amplitude_deg > 0.5);
    assert_eq!(sim.params.kp, res.kp);
    assert_eq!(sim.params.ki, res.ki);
    assert_eq!(sim.params.kd, res.kd);
}

#[test]
fn elf32_symbol_bloat_analyzer_and_include_detector() {
    use astro::toolchain::{detect_missing_headers_from_source, inspect_elf_top_symbols};

    // Build a minimal valid ELF32 Little-Endian binary with 5 sections:
    // 0: NULL, 1: .text, 2: .strtab, 3: .symtab, 4: .shstrtab
    let shstrtab: &[u8] = b"\0.text\0.strtab\0.symtab\0.shstrtab\0";
    let strtab: &[u8] = b"\0run_foc_loop\0parse_imu\0";

    // Two Elf32_Sym entries (16 bytes each) + null symbol 0
    let mut symtab: Vec<u8> = vec![0u8; 16]; // sym 0 = null
    // sym 1: run_foc_loop (name_off=1, size=2048, info=STT_FUNC(2), shndx=1(.text))
    symtab.extend_from_slice(&1u32.to_le_bytes()); // st_name
    symtab.extend_from_slice(&0x1000u32.to_le_bytes()); // st_value
    symtab.extend_from_slice(&2048u32.to_le_bytes()); // st_size
    symtab.push(0x12); // STB_GLOBAL | STT_FUNC
    symtab.push(0); // st_other
    symtab.extend_from_slice(&1u16.to_le_bytes()); // st_shndx (.text)
    // sym 2: parse_imu (name_off=14, size=512, info=STT_FUNC(2), shndx=1(.text))
    symtab.extend_from_slice(&14u32.to_le_bytes());
    symtab.extend_from_slice(&0x1800u32.to_le_bytes());
    symtab.extend_from_slice(&512u32.to_le_bytes());
    symtab.push(0x12);
    symtab.push(0);
    symtab.extend_from_slice(&1u16.to_le_bytes());

    let mut elf = vec![0u8; 52]; // ELF32 header
    elf[0..4].copy_from_slice(b"\x7fELF");
    elf[4] = 1; // ELFCLASS32
    elf[5] = 1; // ELFDATA2LSB
    elf[6] = 1; // EV_CURRENT

    let strtab_off = elf.len() as u32;
    elf.extend_from_slice(strtab);
    let symtab_off = elf.len() as u32;
    elf.extend_from_slice(&symtab);
    let shstrtab_off = elf.len() as u32;
    elf.extend_from_slice(shstrtab);

    let shoff = elf.len() as u32;
    elf[32..36].copy_from_slice(&shoff.to_le_bytes());
    elf[46..48].copy_from_slice(&40u16.to_le_bytes()); // e_shentsize
    elf[48..50].copy_from_slice(&5u16.to_le_bytes());  // e_shnum
    elf[50..52].copy_from_slice(&4u16.to_le_bytes());  // e_shstrndx

    let push_shdr = |buf: &mut Vec<u8>, name: u32, sh_type: u32, off: u32, size: u32, link: u32, entsize: u32| {
        buf.extend_from_slice(&name.to_le_bytes());
        buf.extend_from_slice(&sh_type.to_le_bytes());
        buf.extend_from_slice(&0u32.to_le_bytes()); // flags
        buf.extend_from_slice(&0u32.to_le_bytes()); // addr
        buf.extend_from_slice(&off.to_le_bytes());
        buf.extend_from_slice(&size.to_le_bytes());
        buf.extend_from_slice(&link.to_le_bytes());
        buf.extend_from_slice(&0u32.to_le_bytes()); // info
        buf.extend_from_slice(&1u32.to_le_bytes()); // addralign
        buf.extend_from_slice(&entsize.to_le_bytes());
    };
    push_shdr(&mut elf, 0, 0, 0, 0, 0, 0); // 0: NULL
    push_shdr(&mut elf, 1, 1, 0, 0, 0, 0); // 1: .text
    push_shdr(&mut elf, 7, 3, strtab_off, strtab.len() as u32, 0, 0); // 2: .strtab
    push_shdr(&mut elf, 15, 2, symtab_off, symtab.len() as u32, 2, 16); // 3: .symtab (link=2)
    push_shdr(&mut elf, 23, 3, shstrtab_off, shstrtab.len() as u32, 0, 0); // 4: .shstrtab

    let syms = inspect_elf_top_symbols(&elf, 5);
    assert_eq!(syms.len(), 2);
    assert_eq!(syms[0].name, "run_foc_loop");
    assert_eq!(syms[0].size_bytes, 2048);
    assert_eq!(syms[0].section, ".text");
    assert_eq!(syms[1].name, "parse_imu");
    assert_eq!(syms[1].size_bytes, 512);

    let deps = detect_missing_headers_from_source(
        "#include <SimpleFOC.h>\n#include <Adafruit_INA219.h>\n#include <Wire.h>\n",
    );
    assert_eq!(deps.len(), 2);
    assert_eq!(deps[0].1, "Simple FOC");
    assert_eq!(deps[1].1, "Adafruit INA219");
}

#[tokio::test]
async fn mcp_new_tools_lint_libraries_and_pid_autotune_calc() {
    let tmp = std::env::temp_dir().join("astro_test_mcp_v5");
    let _ = std::fs::remove_dir_all(&tmp);
    let ws = astro::workspace::WorkspaceManager::new(tmp.clone());
    ws.write_file(
        "test_bot/test_bot.ino",
        "#include <SimpleFOC.h>\n#include <Adafruit_MPU6050.h>\nvoid setup(){ pinMode(34, OUTPUT); }\nvoid loop(){ delay(100); }\n",
    )
    .unwrap();

    let list_resp = astro::mcp::handle_mcp_request(
        &ws,
        &serde_json::json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/list" }),
    )
    .await
    .unwrap();
    let tools = list_resp["result"]["tools"].as_array().unwrap();
    assert_eq!(tools.len(), 13, "Expected 13 MCP tools");

    let lint_resp = astro::mcp::handle_mcp_request(
        &ws,
        &serde_json::json!({
            "jsonrpc": "2.0", "id": 2, "method": "tools/call",
            "params": { "name": "lint_sketch", "arguments": { "path": "test_bot/test_bot.ino", "board_id": "esp32" } }
        }),
    )
    .await
    .unwrap();
    let lint_txt = lint_resp["result"]["content"][0]["text"].as_str().unwrap();
    assert!(lint_txt.contains("blocking-delay") && lint_txt.contains("esp32-input-only"));

    let deps_resp = astro::mcp::handle_mcp_request(
        &ws,
        &serde_json::json!({
            "jsonrpc": "2.0", "id": 3, "method": "tools/call",
            "params": { "name": "detect_missing_libraries", "arguments": { "path": "test_bot/test_bot.ino" } }
        }),
    )
    .await
    .unwrap();
    let deps_txt = deps_resp["result"]["content"][0]["text"].as_str().unwrap();
    assert!(deps_txt.contains("Simple FOC") && deps_txt.contains("Adafruit MPU6050"));

    let pid_resp = astro::mcp::handle_mcp_request(
        &ws,
        &serde_json::json!({
            "jsonrpc": "2.0", "id": 4, "method": "tools/call",
            "params": {
                "name": "pid_autotune_calc",
                "arguments": { "relay_amplitude": 32.0, "oscillation_amplitude": 8.0, "tu": 0.45, "profile": "tyreus_luyben" }
            }
        }),
    )
    .await
    .unwrap();
    let pid_txt = pid_resp["result"]["content"][0]["text"].as_str().unwrap();
    assert!(pid_txt.contains("PID_KP") && pid_txt.contains("tyreus_luyben"));

    let i2c_resp = astro::mcp::handle_mcp_request(
        &ws,
        &serde_json::json!({
            "jsonrpc": "2.0", "id": 5, "method": "tools/call",
            "params": { "name": "i2c_pullup_calc", "arguments": { "vdd_v": 3.3, "clock_khz": 400, "bus_cap_pf": 100 } }
        }),
    )
    .await
    .unwrap();
    let i2c_txt = i2c_resp["result"]["content"][0]["text"].as_str().unwrap();
    assert!(i2c_txt.contains("\"valid\": true") && i2c_txt.contains("recommended_ohm"));

    let _ = std::fs::remove_dir_all(&tmp);
}
