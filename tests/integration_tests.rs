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
    assert!(
        !encoded.contains(&0x00),
        "COBS output must never contain 0x00"
    );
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
    assert!(
        decode_cobs_packet(&wire).is_err(),
        "corrupted packet must fail CRC16"
    );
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
    store.record_dropped(3);
    assert_eq!(store.dropped_frames, 3);

    let mut capped = TelemetryStore::new(2, 2);
    capped.start_recording();
    for i in 0..3u64 {
        capped.push(TelemetryFrame {
            timestamp_us: i,
            channels: vec![i as f32],
            quaternion: None,
        });
    }
    assert_eq!(capped.recorded_count(), 2);
    assert_eq!(capped.dropped_frames, 1);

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
    assert!(ws
        .list_files()
        .iter()
        .any(|f| f.path.ends_with("bldc_pid_controller.ino")));
    let _ = std::fs::remove_dir_all(&tmp);
}

#[test]
fn workspace_conflict_safe_create_duplicate_and_rename_preserve_targets() {
    use astro::workspace::WorkspaceError;

    let tmp = std::env::temp_dir().join(format!("astro_test_ws_conflict_{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&tmp);
    let ws = astro::workspace::WorkspaceManager::new(tmp.clone());
    ws.write_file("source.ino", "source").unwrap();
    ws.write_file("existing.ino", "keep").unwrap();

    let err = ws.write_file_new("existing.ino", "new").unwrap_err();
    assert!(matches!(err, WorkspaceError::AlreadyExists(_)));
    assert_eq!(ws.read_file("existing.ino").unwrap(), "keep");

    let err = ws.duplicate_file("source.ino", "existing.ino").unwrap_err();
    assert!(matches!(err, WorkspaceError::AlreadyExists(_)));
    assert_eq!(ws.read_file("existing.ino").unwrap(), "keep");
    assert_eq!(ws.read_file("source.ino").unwrap(), "source");

    let err = ws.rename_file("source.ino", "existing.ino").unwrap_err();
    assert!(matches!(err, WorkspaceError::AlreadyExists(_)));
    assert_eq!(ws.read_file("source.ino").unwrap(), "source");
    assert_eq!(ws.read_file("existing.ino").unwrap(), "keep");

    ws.duplicate_file("source.ino", "copy.ino").unwrap();
    assert_eq!(ws.read_file("copy.ino").unwrap(), "source");
    ws.rename_file("copy.ino", "renamed.ino").unwrap();
    assert!(ws.read_file("copy.ino").is_err());
    assert_eq!(ws.read_file("renamed.ino").unwrap(), "source");

    ws.write_file_new("brand_new.ino", "fresh").unwrap();
    assert_eq!(ws.read_file("brand_new.ino").unwrap(), "fresh");

    ws.write_file("folder/child.ino", "child").unwrap();
    assert!(ws.rename_file("folder", "folder/nested").is_err());
    assert_eq!(ws.read_file("folder/child.ino").unwrap(), "child");

    ws.write_file("folder_a/a.ino", "a").unwrap();
    ws.write_file("folder_b/b.ino", "b").unwrap();
    let err = ws.rename_file("folder_a", "folder_b").unwrap_err();
    assert!(matches!(err, WorkspaceError::AlreadyExists(_)));
    assert_eq!(ws.read_file("folder_a/a.ino").unwrap(), "a");
    assert_eq!(ws.read_file("folder_b/b.ino").unwrap(), "b");
    assert!(matches!(
        ws.rename_file("missing.ino", "missing.ino").unwrap_err(),
        WorkspaceError::NotFound(_)
    ));

    let _ = std::fs::remove_dir_all(&tmp);
}

#[test]
fn board_catalog_is_centralized_and_consistent() {
    use astro::toolchain::{supported_board_cores, supported_boards, validate_fqbn};
    use std::collections::HashSet;

    let boards = supported_boards();
    assert_eq!(boards.len(), 8, "canonical catalog must contain 8 boards");
    let mut ids = HashSet::new();
    let mut fqbns = HashSet::new();
    let cores: HashSet<String> = supported_board_cores().into_iter().map(|c| c.id).collect();
    for board in &boards {
        assert!(
            ids.insert(board.id.clone()),
            "duplicate board id {}",
            board.id
        );
        assert!(
            fqbns.insert(board.fqbn.clone()),
            "duplicate board FQBN {}",
            board.fqbn
        );
        assert!(
            validate_fqbn(&board.fqbn).is_ok(),
            "invalid FQBN {}",
            board.fqbn
        );
        let mut parts = board.fqbn.split(':');
        let core_id = format!(
            "{}:{}",
            parts.next().unwrap_or_default(),
            parts.next().unwrap_or_default()
        );
        assert!(
            cores.contains(&core_id),
            "board {} references core {} missing from supported_board_cores",
            board.id,
            core_id
        );
        assert!(board.clock_mhz > 0 && board.flash_kb > 0 && board.ram_kb > 0);
    }

    let raw: serde_json::Value =
        serde_json::from_str(include_str!("../web/src/boards.json")).expect("boards.json");
    let entries = raw.as_array().expect("boards.json array");
    assert_eq!(entries.len(), boards.len());
    for entry in entries {
        for field in ["arch", "badge", "tagline", "workbench_label", "voltage"] {
            assert!(
                entry
                    .get(field)
                    .and_then(|v| v.as_str())
                    .is_some_and(|s| !s.is_empty()),
                "boards.json entry missing {}",
                field
            );
        }
    }
}

#[test]
fn boards_and_ai_skills_are_populated() {
    assert!(astro::toolchain::supported_boards().len() >= 6);
    assert!(astro::toolchain::curated_robotics_libraries().len() >= 18);
    assert!(astro::ai::built_in_skills().len() >= 8);
    assert!(astro::ai::unified_system_prompt().contains("ASTRO Agent"));
}

#[test]
fn toolchain_core_catalog_covers_all_supported_boards() {
    use astro::toolchain::{board_core_index_url, supported_board_cores, supported_boards};

    let cores = supported_board_cores();
    for board in supported_boards() {
        let mut parts = board.fqbn.split(':');
        let core_id = format!(
            "{}:{}",
            parts.next().unwrap_or_default(),
            parts.next().unwrap_or_default()
        );
        assert!(
            cores.iter().any(|c| c.id == core_id),
            "missing core {} for board {}",
            core_id,
            board.id
        );
    }
    assert!(board_core_index_url("esp32:esp32")
        .unwrap()
        .contains("package_esp32_index.json"));
    assert!(board_core_index_url("teensy:avr")
        .unwrap()
        .contains("package_teensy_index.json"));
    assert!(board_core_index_url("rp2040:rp2040")
        .unwrap()
        .contains("package_rp2040_index.json"));
    assert!(board_core_index_url("STMicroelectronics:stm32")
        .unwrap()
        .contains("package_stmicroelectronics_index.json"));
    assert!(board_core_index_url("unknown:core").is_none());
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
    let frag = heap
        .fragmentation_pct
        .expect("fragmentation should compute");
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
        build_cancel: Arc::new(std::sync::atomic::AtomicBool::new(false)),
        approvals: Arc::new(astro::security::ApprovalManager::new()),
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

    let long_serial = format!(
        "OLD_BOOT_LINE\n{}\nGuru Meditation Error: Core 1",
        "y".repeat(4000)
    );
    let clipped_serial = astro::ai::truncate_tail(&long_serial, 250);
    assert!(clipped_serial.chars().count() <= 250);
    assert!(clipped_serial.ends_with("Guru Meditation Error: Core 1"));
    assert!(!clipped_serial.contains("OLD_BOOT_LINE"));

    assert!(astro::ai::parse_provider_response("gemini", "").is_err());
    assert!(astro::ai::parse_provider_response("gemini", "{not-json").is_err());
    assert!(astro::ai::parse_provider_response("gemini", r#"{"candidates":[]}"#).is_err());
    assert!(
        astro::ai::parse_provider_response("anthropic", r#"{"content":[{"text":"   "}]}"#).is_err()
    );
    assert!(astro::ai::parse_provider_response(
        "openai_compat",
        r#"{"choices":[{"message":{"content":""}}]}"#
    )
    .is_err());

    assert_eq!(
        astro::ai::parse_provider_response(
            "gemini",
            r#"{"candidates":[{"content":{"parts":[{"text":"OK"}]}}]}"#
        )
        .unwrap(),
        "OK"
    );
    assert_eq!(
        astro::ai::parse_provider_response("anthropic", r#"{"content":[{"text":"Hi"}]}"#).unwrap(),
        "Hi"
    );
    assert_eq!(
        astro::ai::parse_provider_response(
            "openai_compat",
            r#"{"choices":[{"message":{"content":"Done"}}]}"#
        )
        .unwrap(),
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

    assert!(
        ws.read_file("bldc_pid_controller").is_err(),
        "reading a directory should fail"
    );
    assert!(
        ws.write_file("bldc_pid_controller", "oops").is_err(),
        "overwriting a directory should fail"
    );
    assert!(
        ws.delete_file("does_not_exist.ino").is_err(),
        "deleting missing file should fail"
    );

    ws.write_file("nested/test_sketch.ino", "void setup() {}")
        .expect("valid write should succeed");
    assert_eq!(
        ws.read_file("nested/test_sketch.ino").unwrap(),
        "void setup() {}"
    );
    ws.delete_file("nested/test_sketch.ino")
        .expect("valid delete should succeed");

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
    assert_eq!(
        store.ring_len(),
        1,
        "zero capacity must clamp to 1 instead of growing unbounded"
    );

    let csv = store.export_csv(&["Motor, \"A\"".into(), "Curr".into()]);
    let lines: Vec<&str> = csv.lines().collect();
    assert_eq!(
        lines[0],
        "timestamp_us,\"Motor, \"\"A\"\"\",Curr,qw,qx,qy,qz"
    );
    assert!(!lines[1].contains("NaN"));
    assert!(lines[1].contains("0.000000,12.500000,1.000000"));
}

#[test]
fn diagnostics_parses_single_line_heap_in_any_order_and_validates_hex_addrs() {
    let log = "max_alloc_heap: 40000, free_heap: 100000\nBacktrace: 0X400D1A2C:0x3ffb2210 0x4zzzzzzz:0x3ffb2220 0x400d1b84:0x3ffb2230\n";
    let heap = astro::diagnostics::parse_heap_health(log);
    assert_eq!(heap.free_heap, Some(100000));
    assert_eq!(heap.max_alloc_heap, Some(40000));
    let frag = heap
        .fragmentation_pct
        .expect("fragmentation should compute");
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
    let outcome =
        astro::ingest::process_serial_chunk(&chunk, 555_000, &mut cobs_acc, &mut line_acc);

    assert_eq!(
        outcome.frames.len(),
        3,
        "expected 2 COBS + 1 CSV frames in one batch"
    );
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
    assert_eq!(
        validate_library_name("  Simple FOC ").unwrap(),
        "Simple FOC"
    );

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
    assert_eq!(
        validate_custom_library("zip", "C:\\Users\\Jane Doe\\Downloads\\Sensor.zip").unwrap(),
        ("zip", "C:\\Users\\Jane Doe\\Downloads\\Sensor.zip")
    );
    assert!(validate_custom_library("zip", "C:\\libs\\bad\nname.zip").is_err());
    assert!(validate_custom_library("git", "https://example.com/a b.git").is_err());

    assert!(validate_core_id("").is_err());
    assert!(validate_core_id("esp32").is_err());
    assert!(validate_core_id("esp32:esp32:extra").is_err());
    assert!(validate_core_id("--config").is_err());
    assert!(validate_core_id("esp32:esp32;rm -rf").is_err());
    assert_eq!(validate_core_id("esp32:esp32").unwrap(), "esp32:esp32");
    assert_eq!(
        validate_core_id("arduino:avr@1.8.6").unwrap(),
        "arduino:avr@1.8.6"
    );

    assert!(validate_ota_host("").is_err());
    assert!(validate_ota_host("192.168.1.1; whoami").is_err());
    assert!(validate_ota_host("-badhost").is_err());
    assert!(validate_ota_host("bad..host").is_err());
    assert!(validate_ota_host(&bad_http_host).is_err());
    assert_eq!(validate_ota_host("192.168.1.42").unwrap(), "192.168.1.42");
    assert_eq!(
        validate_ota_host("esp32-robot.local").unwrap(),
        "esp32-robot.local"
    );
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
        build_cancel: Arc::new(std::sync::atomic::AtomicBool::new(false)),
        approvals: Arc::new(astro::security::ApprovalManager::new()),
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
            role: if i % 2 == 0 {
                "user".into()
            } else {
                "assistant".into()
            },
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

    let make_usb =
        |port: &str, vid: u16, pid: u16, mfr: Option<&str>, prod: Option<&str>| SerialPortInfo {
            port_name: port.to_string(),
            port_type: SerialPortType::UsbPort(UsbPortInfo {
                vid,
                pid,
                serial_number: None,
                manufacturer: mfr.map(|s| s.to_string()),
                product: prod.map(|s| s.to_string()),
            }),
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
fn usb_doctor_device_aware_flash_verdicts_do_not_depend_on_port_name() {
    use astro::usb_doctor::{diagnose_ports, FlashVerdict};
    use serialport::{SerialPortInfo, SerialPortType, UsbPortInfo};

    let make_usb =
        |port: &str, vid: u16, pid: u16, mfr: Option<&str>, prod: Option<&str>| SerialPortInfo {
            port_name: port.to_string(),
            port_type: SerialPortType::UsbPort(UsbPortInfo {
                vid,
                pid,
                serial_number: None,
                manufacturer: mfr.map(|s| s.to_string()),
                product: prod.map(|s| s.to_string()),
            }),
        };

    let report = diagnose_ports(vec![
        SerialPortInfo {
            port_name: "COM3".into(),
            port_type: SerialPortType::Unknown,
        },
        make_usb("COM7", 0x1A86, 0x7523, Some("WCH"), Some("CH340")),
        make_usb("COM8", 0x1234, 0x5678, Some("Acme"), Some("Widget")),
        make_usb(
            "COM9",
            0x8087,
            0x0001,
            Some("Intel"),
            Some("Intel(R) Active Management Technology - SOL"),
        ),
        SerialPortInfo {
            port_name: "COM10".into(),
            port_type: SerialPortType::BluetoothPort,
        },
        SerialPortInfo {
            port_name: "COM11".into(),
            port_type: SerialPortType::PciPort,
        },
    ]);
    assert_eq!(report.status, "ok");
    assert_eq!(report.candidate_ports, vec!["COM7"]);
    assert_eq!(report.uncertain_ports, vec!["COM8"]);
    for port in ["COM3", "COM9", "COM10", "COM11"] {
        assert!(
            report.do_not_flash_ports.iter().any(|p| p == port),
            "{} should be do_not_flash: {:?}",
            port,
            report.do_not_flash_ports
        );
    }
    let amt = report.ports.iter().find(|p| p.port_name == "COM9").unwrap();
    assert_eq!(amt.flash_verdict, FlashVerdict::DoNotFlash);
    assert_eq!(amt.interface_kind, "intel_amt_sol");

    let usb_com3 = diagnose_ports(vec![make_usb(
        "COM3",
        0x1A86,
        0x7523,
        Some("WCH"),
        Some("CH340"),
    )]);
    assert_eq!(usb_com3.status, "ok");
    assert_eq!(usb_com3.candidate_ports, vec!["COM3"]);
    assert_eq!(usb_com3.ports[0].flash_verdict, FlashVerdict::Candidate);

    let legacy_com3 = diagnose_ports(vec![SerialPortInfo {
        port_name: "COM3".into(),
        port_type: SerialPortType::Unknown,
    }]);
    assert_eq!(legacy_com3.status, "warning");
    assert_eq!(legacy_com3.do_not_flash_ports, vec!["COM3"]);
    assert_eq!(legacy_com3.ports[0].flash_verdict, FlashVerdict::DoNotFlash);

    let amt_com3 = diagnose_ports(vec![make_usb(
        "COM3",
        0x8087,
        0x0001,
        Some("Intel"),
        Some("Intel(R) Active Management Technology - SOL"),
    )]);
    assert_eq!(amt_com3.status, "warning");
    assert_eq!(amt_com3.do_not_flash_ports, vec!["COM3"]);
    assert_eq!(amt_com3.ports[0].flash_verdict, FlashVerdict::DoNotFlash);
}

#[test]
fn toolchain_fqbn_port_and_search_validators() {
    use astro::toolchain::{validate_fqbn, validate_search_query, validate_serial_port};

    // FQBN validation
    assert_eq!(
        validate_fqbn("esp32:esp32:esp32").unwrap(),
        "esp32:esp32:esp32"
    );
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
        assert!(
            validate_fqbn(bad).is_err(),
            "Expected FQBN {:?} to be rejected",
            bad
        );
    }

    // Serial port validation
    assert_eq!(validate_serial_port("COM3").unwrap(), "COM3");
    assert_eq!(
        validate_serial_port("\\\\.\\COM12").unwrap(),
        "\\\\.\\COM12"
    );
    assert_eq!(
        validate_serial_port("/dev/ttyUSB0").unwrap(),
        "/dev/ttyUSB0"
    );
    for bad in ["", "   ", "-p", "--port", "COM3\n", "COM3 extra", "COM3\0"] {
        assert!(
            validate_serial_port(bad).is_err(),
            "Expected port {:?} to be rejected",
            bad
        );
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
    use astro::ai::{
        run_ai_chat, truncate_error_text, validate_base_url, AiChatRequest, MAX_AI_ERROR_CHARS,
    };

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
        assert!(
            validate_base_url(bad).is_err(),
            "Expected base_url {:?} to be rejected",
            bad
        );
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
    assert!(resp
        .error
        .unwrap_or_default()
        .contains("http:// or https://"));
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
        build_cancel: Arc::new(std::sync::atomic::AtomicBool::new(false)),
        approvals: Arc::new(astro::security::ApprovalManager::new()),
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
        build_cancel: Arc::new(std::sync::atomic::AtomicBool::new(false)),
        approvals: Arc::new(astro::security::ApprovalManager::new()),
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
    assert!(
        header_str.starts_with("HTTP/1.1 101"),
        "Expected 101 upgrade, got {}",
        header_str
    );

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

    assert!(
        read_result.is_ok(),
        "Timed out waiting for post-lag console frame"
    );
    assert!(
        received
            .iter()
            .any(|m| m.contains("skipped") && m.contains("lines")),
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
    assert!(
        boards.len() >= 8,
        "Expected >= 8 supported boards, got {}",
        boards.len()
    );
    for expected in [
        "esp32", "esp32s3", "uno", "nano", "mega", "teensy41", "pico", "stm32",
    ] {
        assert!(
            boards.iter().any(|b| b.id == expected),
            "Missing board {}",
            expected
        );
    }

    let skills = built_in_skills();
    assert!(
        skills.len() >= 11,
        "Expected >= 11 built-in AI skills, got {}",
        skills.len()
    );
    assert!(
        skills
            .iter()
            .any(|s| s.id == "field_reliability" && s.system_prompt.contains("NVS")),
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
    assert!(
        prompt.contains("4 STACKED"),
        "Expected 3 built-in + 1 custom = 4 stacked skills"
    );
    assert!(prompt.contains("[Firmware Architect]"));
    assert!(prompt.contains("[PID & Control Engineer]"));
    assert!(prompt.contains("[Sensor Fusion & EKF]"));
    assert!(prompt.contains("[Custom: MAVLink Specialist]"));
    assert_eq!(
        prompt.matches("[PID & Control Engineer]").count(),
        1,
        "Duplicate skill IDs must be deduplicated"
    );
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
    assert!(foc_rep
        .issues
        .iter()
        .any(|i| i.kind == "motor_driver_fault"));

    let ledc_log = "error: 'ledcSetup' was not declared in this scope\n";
    let ledc_rep = analyze_serial_log_sync(ledc_log);
    assert!(ledc_rep.issues.iter().any(|i| i.kind == "esp32_core3_ledc"));

    let boot_log =
        "A fatal error occurred: Failed to connect to ESP32: Timed out waiting for packet header\n";
    let boot_rep = analyze_serial_log_sync(boot_log);
    assert!(boot_rep.issues.iter().any(|i| i.kind == "esp32_boot_mode"));

    let avr_log = "avrdude: stk500_getsync() attempt 10 of 10: not in sync: resp=0x00\n";
    let avr_rep = analyze_serial_log_sync(avr_log);
    assert!(avr_rep
        .issues
        .iter()
        .any(|i| i.kind == "avr_old_bootloader"));

    let stm_log = "Error: Unexpected IDCODE 0x2ba01477 on Blue Pill\n";
    let stm_rep = analyze_serial_log_sync(stm_log);
    assert!(stm_rep.issues.iter().any(|i| i.kind == "stm32_clone_swd"));

    let flash_log =
        "Sketch too big; see https://support.arduino.cc/hc/en-us/articles/360013825179\n";
    let flash_rep = analyze_serial_log_sync(flash_log);
    assert!(flash_rep
        .issues
        .iter()
        .any(|i| i.kind == "flash_partition_overflow"));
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
    elf[48..50].copy_from_slice(&5u16.to_le_bytes()); // e_shnum
    elf[50..52].copy_from_slice(&4u16.to_le_bytes()); // e_shstrndx

    let push_shdr = |buf: &mut Vec<u8>,
                     name: u32,
                     sh_type: u32,
                     off: u32,
                     size: u32,
                     link: u32,
                     entsize: u32| {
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

fn create_dir_link(link: &std::path::Path, target: &std::path::Path) -> bool {
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(target, link).is_ok()
    }
    #[cfg(windows)]
    {
        let link = link.to_string_lossy().to_string();
        let target = target.to_string_lossy().to_string();
        std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J", link.as_str(), target.as_str()])
            .status()
            .map(|s| s.success())
            .unwrap_or(false)
    }
    #[cfg(not(any(unix, windows)))]
    {
        let _ = (link, target);
        false
    }
}

fn create_file_link(link: &std::path::Path, target: &std::path::Path) -> bool {
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(target, link).is_ok()
    }
    #[cfg(windows)]
    {
        std::os::windows::fs::symlink_file(target, link).is_ok()
    }
    #[cfg(not(any(unix, windows)))]
    {
        let _ = (link, target);
        false
    }
}

#[test]
fn workspace_rejects_symlink_and_junction_escapes() {
    use astro::workspace::WorkspaceManager;

    let base = std::env::temp_dir().join(format!("astro_test_ws_links_{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&base);
    let tmp = base.join("ws");
    let outside = base.join("outside");
    std::fs::create_dir_all(&outside).unwrap();
    std::fs::write(outside.join("secret.txt"), "outside-secret").unwrap();
    let ws = WorkspaceManager::new(tmp.clone());

    let link = tmp.join("escape");
    assert!(
        create_dir_link(&link, &outside),
        "failed to create directory link"
    );
    assert!(ws.resolve_safe("escape/secret.txt").is_err());
    assert!(ws.read_file("escape/secret.txt").is_err());
    assert!(ws.write_file("escape/new.ino", "x").is_err());
    assert!(ws.write_file_new("escape/new2.ino", "x").is_err());
    assert!(ws.duplicate_file("escape/secret.txt", "copy.ino").is_err());
    assert!(ws.rename_file("escape/secret.txt", "moved.ino").is_err());
    assert!(ws.delete_file("escape/secret.txt").is_err());
    assert_eq!(
        std::fs::read_to_string(outside.join("secret.txt")).unwrap(),
        "outside-secret"
    );
    assert!(!outside.join("new.ino").exists());
    assert!(!outside.join("new2.ino").exists());

    let nested = tmp.join("nested");
    std::fs::create_dir_all(&nested).unwrap();
    assert!(create_dir_link(&nested.join("deep"), &outside));
    assert!(ws.resolve_safe("nested/deep/secret.txt").is_err());
    assert!(ws.read_file("nested/deep/secret.txt").is_err());
    assert!(ws.write_file("nested/deep/new.ino", "x").is_err());

    let file_link = tmp.join("file_link.ino");
    if create_file_link(&file_link, &outside.join("secret.txt")) {
        assert!(ws.resolve_safe("file_link.ino").is_err());
        assert!(ws.read_file("file_link.ino").is_err());
        assert!(ws.write_file("file_link.ino", "x").is_err());
        assert!(ws.write_file_new("file_link.ino", "x").is_err());
        assert!(ws.delete_file("file_link.ino").is_err());
        assert!(ws.rename_file("file_link.ino", "renamed.ino").is_err());
        assert!(ws.duplicate_file("file_link.ino", "copy2.ino").is_err());
        assert_eq!(
            std::fs::read_to_string(outside.join("secret.txt")).unwrap(),
            "outside-secret"
        );
    }

    let _ = std::fs::remove_dir_all(&base);
}

#[test]
fn workspace_rejects_parent_directory_replaced_with_link() {
    use astro::workspace::WorkspaceManager;

    let base = std::env::temp_dir().join(format!("astro_test_ws_parent_{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&base);
    let tmp = base.join("ws");
    let outside = base.join("outside");
    std::fs::create_dir_all(&outside).unwrap();
    std::fs::write(outside.join("secret.txt"), "outside-secret").unwrap();
    let ws = WorkspaceManager::new(tmp.clone());
    ws.write_file("safe/file.ino", "inside").unwrap();

    std::fs::remove_dir_all(tmp.join("safe")).unwrap();
    assert!(create_dir_link(&tmp.join("safe"), &outside));

    assert!(ws.resolve_safe("safe/secret.txt").is_err());
    assert!(ws.read_file("safe/secret.txt").is_err());
    assert!(ws.write_file("safe/new.ino", "x").is_err());
    assert!(ws.write_file_new("safe/new2.ino", "x").is_err());
    assert!(ws.duplicate_file("safe/secret.txt", "copy.ino").is_err());
    assert!(ws.rename_file("safe/secret.txt", "moved.ino").is_err());
    assert!(ws.delete_file("safe/secret.txt").is_err());
    assert_eq!(
        std::fs::read_to_string(outside.join("secret.txt")).unwrap(),
        "outside-secret"
    );
    assert!(!outside.join("new.ino").exists());
    assert!(!outside.join("new2.ino").exists());

    let _ = std::fs::remove_dir_all(&base);
}

#[test]
fn workspace_rejects_workspace_root_replaced_with_link() {
    use astro::workspace::WorkspaceManager;

    let base = std::env::temp_dir().join(format!("astro_test_ws_root_{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&base);
    let tmp = base.join("ws");
    let outside = base.join("outside");
    std::fs::create_dir_all(&outside).unwrap();
    std::fs::write(outside.join("secret.txt"), "outside-secret").unwrap();
    let ws = WorkspaceManager::new(tmp.clone());
    ws.write_file("inside.ino", "inside").unwrap();

    std::fs::remove_dir_all(&tmp).unwrap();
    assert!(create_dir_link(&tmp, &outside));

    assert!(ws.resolve_safe("secret.txt").is_err());
    assert!(ws.read_file("secret.txt").is_err());
    assert!(ws.write_file("new.ino", "x").is_err());
    assert!(ws.write_file_new("new2.ino", "x").is_err());
    assert!(ws.delete_file("secret.txt").is_err());
    assert_eq!(
        std::fs::read_to_string(outside.join("secret.txt")).unwrap(),
        "outside-secret"
    );
    assert!(!outside.join("new.ino").exists());
    assert!(!outside.join("new2.ino").exists());

    let _ = std::fs::remove_dir_all(&base);
}

#[test]
fn workspace_concurrent_create_duplicate_and_rename_are_conflict_safe() {
    use astro::workspace::{WorkspaceError, WorkspaceManager};
    use std::sync::{Arc, Barrier};

    let tmp = std::env::temp_dir().join(format!("astro_test_ws_concurrent_{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&tmp);
    let ws = WorkspaceManager::new(tmp.clone());
    ws.write_file("source.ino", "source").unwrap();

    let barrier = Arc::new(Barrier::new(8));
    let mut handles = Vec::new();
    for i in 0..8 {
        let ws = ws.clone();
        let barrier = barrier.clone();
        handles.push(std::thread::spawn(move || {
            barrier.wait();
            ws.write_file_new("race_new.ino", &format!("new-{}", i))
        }));
    }
    let results: Vec<_> = handles.into_iter().map(|h| h.join().unwrap()).collect();
    assert_eq!(results.iter().filter(|r| r.is_ok()).count(), 1);
    assert!(results
        .iter()
        .filter(|r| r.is_err())
        .all(|r| matches!(r, Err(WorkspaceError::AlreadyExists(_)))));
    assert!(ws.read_file("race_new.ino").unwrap().starts_with("new-"));

    let barrier = Arc::new(Barrier::new(8));
    let mut handles = Vec::new();
    for _ in 0..8 {
        let ws = ws.clone();
        let barrier = barrier.clone();
        handles.push(std::thread::spawn(move || {
            barrier.wait();
            ws.duplicate_file("source.ino", "race_dup.ino")
        }));
    }
    let results: Vec<_> = handles.into_iter().map(|h| h.join().unwrap()).collect();
    assert_eq!(results.iter().filter(|r| r.is_ok()).count(), 1);
    assert!(results
        .iter()
        .filter(|r| r.is_err())
        .all(|r| matches!(r, Err(WorkspaceError::AlreadyExists(_)))));
    assert_eq!(ws.read_file("race_dup.ino").unwrap(), "source");

    ws.write_file("rename_source.ino", "rename").unwrap();
    let barrier = Arc::new(Barrier::new(8));
    let mut handles = Vec::new();
    for _ in 0..8 {
        let ws = ws.clone();
        let barrier = barrier.clone();
        handles.push(std::thread::spawn(move || {
            barrier.wait();
            ws.rename_file("rename_source.ino", "race_rename.ino")
        }));
    }
    let results: Vec<_> = handles.into_iter().map(|h| h.join().unwrap()).collect();
    assert_eq!(results.iter().filter(|r| r.is_ok()).count(), 1);
    assert!(results.iter().filter(|r| r.is_err()).all(|r| matches!(
        r,
        Err(WorkspaceError::AlreadyExists(_)) | Err(WorkspaceError::NotFound(_))
    )));
    assert_eq!(ws.read_file("race_rename.ino").unwrap(), "rename");
    assert!(ws.read_file("rename_source.ino").is_err());

    ws.write_file("dir_a/a.ino", "a").unwrap();
    ws.write_file("dir_b/b.ino", "b").unwrap();
    let barrier = Arc::new(Barrier::new(8));
    let mut handles = Vec::new();
    for i in 0..8 {
        let ws = ws.clone();
        let barrier = barrier.clone();
        handles.push(std::thread::spawn(move || {
            barrier.wait();
            if i % 2 == 0 {
                ws.rename_file("dir_a", "race_dir")
            } else {
                ws.rename_file("dir_b", "race_dir")
            }
        }));
    }
    let results: Vec<_> = handles.into_iter().map(|h| h.join().unwrap()).collect();
    assert_eq!(results.iter().filter(|r| r.is_ok()).count(), 1);
    assert!(results.iter().filter(|r| r.is_err()).all(|r| matches!(
        r,
        Err(WorkspaceError::AlreadyExists(_)) | Err(WorkspaceError::NotFound(_))
    )));
    let target_has_a = ws.read_file("race_dir/a.ino").is_ok();
    let target_has_b = ws.read_file("race_dir/b.ino").is_ok();
    assert!(
        target_has_a ^ target_has_b,
        "race_dir must contain exactly one source directory"
    );
    if target_has_a {
        assert_eq!(ws.read_file("race_dir/a.ino").unwrap(), "a");
        assert_eq!(ws.read_file("dir_b/b.ino").unwrap(), "b");
        assert!(ws.read_file("dir_a/a.ino").is_err());
    } else {
        assert_eq!(ws.read_file("race_dir/b.ino").unwrap(), "b");
        assert_eq!(ws.read_file("dir_a/a.ino").unwrap(), "a");
        assert!(ws.read_file("dir_b/b.ino").is_err());
    }

    let entries: Vec<String> = std::fs::read_dir(&tmp)
        .unwrap()
        .map(|e| e.unwrap().file_name().to_string_lossy().to_string())
        .collect();
    assert!(
        entries.iter().all(|n| !n.contains(".astro-tmp-")),
        "temporary files leaked: {:?}",
        entries
    );

    let _ = std::fs::remove_dir_all(&tmp);
}

#[test]
fn workspace_atomic_write_rejects_symlinks_hidden_paths_and_oversized_content() {
    let tmp = std::env::temp_dir().join(format!("astro_test_ws_atomic_{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&tmp);
    let ws = astro::workspace::WorkspaceManager::new(tmp.clone());

    ws.write_file("a/b.ino", "v1").unwrap();
    assert_eq!(ws.read_file("a/b.ino").unwrap(), "v1");
    ws.write_file("a/b.ino", "v2").unwrap();
    assert_eq!(ws.read_file("a/b.ino").unwrap(), "v2");

    let entries: Vec<String> = std::fs::read_dir(tmp.join("a"))
        .unwrap()
        .map(|e| e.unwrap().file_name().to_string_lossy().to_string())
        .collect();
    assert!(
        entries.iter().all(|n| !n.contains(".astro-tmp-")),
        "temporary files leaked: {:?}",
        entries
    );

    assert!(ws.resolve_safe(".git/config").is_err());
    assert!(ws.resolve_safe("a/.hidden.ino").is_err());

    ws.write_file("parentfile", "keep").unwrap();
    assert!(ws.write_file("parentfile/child.ino", "x").is_err());
    assert_eq!(ws.read_file("parentfile").unwrap(), "keep");

    let big = "x".repeat(astro::workspace::MAX_WORKSPACE_FILE_BYTES + 1);
    assert!(ws.write_file("big.ino", &big).is_err());
    assert!(!tmp.join("big.ino").exists());

    std::fs::write(
        tmp.join("big_disk.ino"),
        "y".repeat(astro::workspace::MAX_WORKSPACE_FILE_BYTES + 1),
    )
    .unwrap();
    assert!(ws.read_file("big_disk.ino").is_err());

    #[cfg(unix)]
    {
        let outside =
            std::env::temp_dir().join(format!("astro_test_outside_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&outside);
        std::fs::create_dir_all(&outside).unwrap();
        std::fs::write(outside.join("secret.txt"), "secret").unwrap();
        std::os::unix::fs::symlink(&outside, tmp.join("escape")).unwrap();
        assert!(ws.resolve_safe("escape/secret.txt").is_err());
        assert!(ws.read_file("escape/secret.txt").is_err());
        assert!(ws.write_file("escape/new.ino", "x").is_err());
        let _ = std::fs::remove_dir_all(&outside);
    }

    let _ = std::fs::remove_dir_all(&tmp);
}

#[test]
fn serial_chunk_mixed_console_ansi_and_cobs_frames_do_not_corrupt_each_other() {
    let f1 = TelemetryFrame {
        timestamp_us: 111,
        channels: vec![1.0, 2.0],
        quaternion: None,
    };
    let f2 = TelemetryFrame {
        timestamp_us: 222,
        channels: vec![3.0, 4.0],
        quaternion: None,
    };
    let mut chunk = Vec::new();
    chunk.extend_from_slice(b"boot line\n");
    chunk.extend_from_slice(b"\x1b[32mI (10) ASTRO: ready\x1b[0m\n");
    chunk.extend_from_slice(&encode_cobs_packet(&f1));
    chunk.extend_from_slice(b"12.5, 13.5\n");
    chunk.extend_from_slice(&encode_cobs_packet(&f2));

    let mut cobs_acc = Vec::new();
    let mut line_acc = Vec::new();
    let outcome = astro::ingest::process_serial_chunk(&chunk, 999, &mut cobs_acc, &mut line_acc);
    assert_eq!(
        outcome.frames.len(),
        3,
        "expected 2 COBS + 1 CSV frame, got {:?}",
        outcome.frames
    );
    assert_eq!(outcome.frames[0].timestamp_us, 111);
    assert_eq!(outcome.frames[1].timestamp_us, 999);
    assert_eq!(outcome.frames[2].timestamp_us, 222);
    assert_eq!(outcome.crc_errors, 0);
    assert!(outcome.console_lines.iter().any(|l| l == "boot line"));
    assert!(outcome
        .console_lines
        .iter()
        .any(|l| l.contains("ASTRO: ready")));

    // Partial COBS frame split across two serial reads must still decode once complete.
    let wire = encode_cobs_packet(&f1);
    let split = wire.len() / 2;
    let mut cobs_acc = Vec::new();
    let mut line_acc = Vec::new();
    let first =
        astro::ingest::process_serial_chunk(&wire[..split], 1, &mut cobs_acc, &mut line_acc);
    assert!(first.frames.is_empty());
    let second =
        astro::ingest::process_serial_chunk(&wire[split..], 2, &mut cobs_acc, &mut line_acc);
    assert_eq!(second.frames.len(), 1);
    assert_eq!(second.frames[0].timestamp_us, 111);
}

#[tokio::test]
async fn mcp_build_artifacts_cannot_escape_workspace_or_be_read_as_source() {
    use astro::mcp::{handle_mcp_request, handle_mcp_request_with_policy, McpPolicy};
    use astro::workspace::WorkspaceManager;

    let base = std::env::temp_dir().join(format!("astro_test_mcp_build_{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&base);
    let tmp = base.join("ws");
    let outside = base.join("outside");
    std::fs::create_dir_all(&outside).unwrap();
    std::fs::write(outside.join("marker.txt"), "outside").unwrap();
    let ws = WorkspaceManager::new(tmp.clone());
    ws.write_file("sketch/sketch.ino", "void setup(){}")
        .unwrap();
    assert!(create_dir_link(
        &tmp.join("sketch").join(".astro_build"),
        &outside
    ));

    let compile = handle_mcp_request(
        &ws,
        &serde_json::json!({
            "jsonrpc": "2.0", "id": 1, "method": "tools/call",
            "params": { "name": "compile_sketch", "arguments": {
                "file_path": "sketch/sketch.ino", "fqbn": "arduino:avr:uno"
            } }
        }),
    )
    .await
    .unwrap();
    assert_eq!(compile["result"]["isError"], true);
    let compile_text = compile["result"]["content"][0]["text"].as_str().unwrap();
    assert!(
        compile_text.contains("symlink") || compile_text.contains("reparse"),
        "unexpected compile error: {}",
        compile_text
    );
    assert!(!outside.join("sketch.ino.elf").exists());

    let upload = handle_mcp_request_with_policy(
        &ws,
        &serde_json::json!({
            "jsonrpc": "2.0", "id": 2, "method": "tools/call",
            "params": { "name": "upload_sketch", "arguments": {
                "file_path": "sketch/sketch.ino", "fqbn": "arduino:avr:uno", "port": "COM9"
            } }
        }),
        McpPolicy {
            allow_write: false,
            allow_upload: true,
        },
    )
    .await
    .unwrap();
    assert_eq!(upload["result"]["isError"], true);
    assert!(!outside.join("sketch.ino.elf").exists());

    let read_hidden = handle_mcp_request(
        &ws,
        &serde_json::json!({
            "jsonrpc": "2.0", "id": 3, "method": "tools/call",
            "params": { "name": "read_sketch", "arguments": {
                "path": "sketch/.astro_build/marker.txt"
            } }
        }),
    )
    .await
    .unwrap();
    assert_eq!(read_hidden["result"]["isError"], true);

    let write_hidden = handle_mcp_request_with_policy(
        &ws,
        &serde_json::json!({
            "jsonrpc": "2.0", "id": 4, "method": "tools/call",
            "params": { "name": "write_sketch", "arguments": {
                "path": "sketch/.astro_build/evil.ino", "content": "void setup(){}"
            } }
        }),
        McpPolicy {
            allow_write: true,
            allow_upload: false,
        },
    )
    .await
    .unwrap();
    assert_eq!(write_hidden["result"]["isError"], true);
    assert!(!outside.join("evil.ino").exists());

    let _ = std::fs::remove_dir_all(&base);
}

#[tokio::test]
async fn mcp_requires_opt_in_for_write_and_upload_and_validates_arguments() {
    use astro::mcp::{handle_mcp_request, handle_mcp_request_with_policy, McpPolicy};

    let tmp = std::env::temp_dir().join(format!("astro_test_mcp_policy_{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&tmp);
    let ws = astro::workspace::WorkspaceManager::new(tmp.clone());
    ws.write_file("mcp_test/mcp_test.ino", "void setup(){}")
        .unwrap();

    let write_req = serde_json::json!({
        "jsonrpc": "2.0", "id": 1, "method": "tools/call",
        "params": { "name": "write_sketch", "arguments": { "path": "mcp_test/mcp_test.ino", "content": "void loop(){}" } }
    });
    let denied = handle_mcp_request(&ws, &write_req).await.unwrap();
    assert_eq!(denied["result"]["isError"], true);
    assert!(denied["result"]["content"][0]["text"]
        .as_str()
        .unwrap()
        .contains("--mcp-allow-write"));
    assert_eq!(
        ws.read_file("mcp_test/mcp_test.ino").unwrap(),
        "void setup(){}"
    );

    let allowed = handle_mcp_request_with_policy(
        &ws,
        &write_req,
        McpPolicy {
            allow_write: true,
            allow_upload: false,
        },
    )
    .await
    .unwrap();
    assert_ne!(allowed["result"]["isError"], true);
    assert_eq!(
        ws.read_file("mcp_test/mcp_test.ino").unwrap(),
        "void loop(){}"
    );

    let bad_ext = handle_mcp_request_with_policy(
        &ws,
        &serde_json::json!({
            "jsonrpc": "2.0", "id": 2, "method": "tools/call",
            "params": { "name": "write_sketch", "arguments": { "path": "mcp_test/evil.exe", "content": "x" } }
        }),
        McpPolicy {
            allow_write: true,
            allow_upload: false,
        },
    )
    .await
    .unwrap();
    assert_eq!(bad_ext["result"]["isError"], true);

    let traversal = handle_mcp_request_with_policy(
        &ws,
        &serde_json::json!({
            "jsonrpc": "2.0", "id": 3, "method": "tools/call",
            "params": { "name": "write_sketch", "arguments": { "path": "../escape.ino", "content": "x" } }
        }),
        McpPolicy {
            allow_write: true,
            allow_upload: false,
        },
    )
    .await
    .unwrap();
    assert_eq!(traversal["result"]["isError"], true);

    let upload_req = serde_json::json!({
        "jsonrpc": "2.0", "id": 4, "method": "tools/call",
        "params": { "name": "upload_sketch", "arguments": {
            "file_path": "mcp_test/mcp_test.ino", "fqbn": "esp32:esp32:esp32", "port": "COM9"
        } }
    });
    let upload_denied = handle_mcp_request(&ws, &upload_req).await.unwrap();
    assert_eq!(upload_denied["result"]["isError"], true);
    assert!(upload_denied["result"]["content"][0]["text"]
        .as_str()
        .unwrap()
        .contains("--mcp-allow-upload"));

    let bad_board = handle_mcp_request(
        &ws,
        &serde_json::json!({
            "jsonrpc": "2.0", "id": 5, "method": "tools/call",
            "params": { "name": "lint_sketch", "arguments": { "path": "mcp_test/mcp_test.ino", "board_id": "evil" } }
        }),
    )
    .await
    .unwrap();
    assert_eq!(bad_board["result"]["isError"], true);

    let bad_profile = handle_mcp_request(
        &ws,
        &serde_json::json!({
            "jsonrpc": "2.0", "id": 6, "method": "tools/call",
            "params": { "name": "pid_autotune_calc", "arguments": { "tu": 0.5, "ku": 2.0, "profile": "evil" } }
        }),
    )
    .await
    .unwrap();
    assert_eq!(bad_profile["result"]["isError"], true);

    let bad_i2c = handle_mcp_request(
        &ws,
        &serde_json::json!({
            "jsonrpc": "2.0", "id": 7, "method": "tools/call",
            "params": { "name": "i2c_pullup_calc", "arguments": {} }
        }),
    )
    .await
    .unwrap();
    assert_eq!(bad_i2c["result"]["isError"], true);

    let bad_log = handle_mcp_request(
        &ws,
        &serde_json::json!({
            "jsonrpc": "2.0", "id": 8, "method": "tools/call",
            "params": { "name": "analyze_crash_log", "arguments": {} }
        }),
    )
    .await
    .unwrap();
    assert_eq!(bad_log["result"]["isError"], true);

    let non_object_args = handle_mcp_request(
        &ws,
        &serde_json::json!({
            "jsonrpc": "2.0", "id": 9, "method": "tools/call",
            "params": { "name": "list_sketches", "arguments": [] }
        }),
    )
    .await
    .unwrap();
    assert_eq!(non_object_args["result"]["isError"], true);

    let _ = std::fs::remove_dir_all(&tmp);
}

#[test]
fn ai_validators_reject_unsafe_model_urls_and_mark_mutating_actions_for_approval() {
    use astro::ai::{
        extract_agent_actions, unified_system_prompt, validate_api_key, validate_base_url,
        validate_model_name,
    };

    assert!(validate_model_name("gemini", "gemini-2.5-flash").is_ok());
    assert!(validate_model_name("gemini", "models/../../secret").is_err());
    assert!(validate_model_name("openai_compat", "deepseek/deepseek-chat").is_ok());
    assert!(validate_model_name("openai_compat", "bad model").is_err());
    assert!(validate_model_name("openai_compat", "bad?x=1").is_err());
    assert!(validate_api_key("sk-123").is_ok());
    assert!(validate_api_key("bad\nkey").is_err());
    assert!(validate_api_key(&"a".repeat(5000)).is_err());

    let creds = format!("{}user:pass@127.0.0.1/v1", "https://");
    assert!(validate_base_url(&creds).is_err());
    let metadata = format!("{}169.254.169.254/latest", "http://");
    assert!(validate_base_url(&metadata).is_err());
    for blocked in [
        format!("{}169.254.169.253/latest", "http://"),
        format!("{}100.100.100.200/latest", "http://"),
        format!("{}[fd00:ec2::254]/latest", "http://"),
        format!("{}metadata.google.internal/computeMetadata/v1", "http://"),
        format!("{}metadata.azure.internal/metadata/instance", "http://"),
    ] {
        assert!(
            validate_base_url(&blocked).is_err(),
            "Expected metadata endpoint {:?} to be rejected",
            blocked
        );
    }

    let reply = r#"```astro_action
{"tool": "replace_sketch", "summary": "patch", "args": {"code": "x"}}
```
```astro_action
{"tool": "install_library", "summary": "lib", "args": {"name": "PID"}}
```
```astro_action
{"tool": "send_serial", "summary": "tx", "args": {"line": "SET kp 1"}}
```
```astro_action
{"tool": "set_pid", "summary": "pid", "args": {"kp": 1}}
```"#;
    let actions = extract_agent_actions(reply);
    assert_eq!(actions.len(), 4);
    assert!(actions.iter().all(|a| a.requires_approval));
    assert!(unified_system_prompt().contains("SECURITY"));
}

fn make_test_state(tmp: &std::path::Path) -> astro::server::AppState {
    use std::sync::Arc;
    use tokio::sync::{broadcast, Mutex};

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
    astro::server::AppState {
        store,
        tx,
        console_tx,
        transport,
        workspace: Arc::new(astro::workspace::WorkspaceManager::new(tmp.to_path_buf())),
        channel_names: vec!["Set".into(), "Meas".into()],
        sim_params,
        build_lock: Arc::new(Mutex::new(())),
        build_cancel: Arc::new(std::sync::atomic::AtomicBool::new(false)),
        approvals: Arc::new(astro::security::ApprovalManager::new()),
    }
}

async fn request_test_approval(
    client: &reqwest::Client,
    base: &str,
    operation: &str,
    target: &str,
    params: serde_json::Value,
) -> String {
    let resp = client
        .post(format!("{}/api/approvals", base))
        .json(&serde_json::json!({
            "operation": operation,
            "target": target,
            "params": params,
        }))
        .send()
        .await
        .expect("approval request");
    assert_eq!(resp.status(), reqwest::StatusCode::OK);
    let body: serde_json::Value = resp.json().await.unwrap();
    body["token"].as_str().expect("approval token").to_string()
}

#[tokio::test]
async fn server_enforces_approval_binding_host_origin_and_headers() {
    let tmp = std::env::temp_dir().join(format!("astro_test_http_security_{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&tmp);
    let app = astro::server::build_router(make_test_state(&tmp));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let server_handle = tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });
    let client = reqwest::Client::new();
    let base = format!("http://{}", addr);

    // DNS-rebinding Host header rejection
    let bad_host = client
        .get(format!("{}/api/status", base))
        .header("host", "evil.example")
        .send()
        .await
        .unwrap();
    assert_eq!(bad_host.status(), reqwest::StatusCode::FORBIDDEN);

    // Static page carries hardening headers and no wildcard CORS
    let index = client.get(format!("{}/", base)).send().await.unwrap();
    assert_eq!(index.status(), reqwest::StatusCode::OK);
    assert_eq!(
        index.headers().get("x-content-type-options").unwrap(),
        "nosniff"
    );
    assert_eq!(index.headers().get("x-frame-options").unwrap(), "DENY");
    assert!(index.headers().get("access-control-allow-origin").is_none());

    // Cross-origin and cross-site mutations are rejected
    let cross_origin = client
        .post(format!("{}/api/approvals", base))
        .header("origin", "http://evil.example")
        .json(&serde_json::json!({
            "operation": "write_file", "target": "x.ino", "params": { "content": "x" }
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(cross_origin.status(), reqwest::StatusCode::FORBIDDEN);

    let cross_site = client
        .post(format!("{}/api/approvals", base))
        .header("sec-fetch-site", "cross-site")
        .json(&serde_json::json!({
            "operation": "write_file", "target": "x.ino", "params": { "content": "x" }
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(cross_site.status(), reqwest::StatusCode::FORBIDDEN);

    // Same-origin approval request succeeds
    let same_origin = client
        .post(format!("{}/api/approvals", base))
        .header("origin", base.clone())
        .json(&serde_json::json!({
            "operation": "write_file", "target": "x.ino", "params": { "content": "x" }
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(same_origin.status(), reqwest::StatusCode::OK);

    // Write without approval is rejected
    let no_approval = client
        .post(format!("{}/api/file", base))
        .json(&serde_json::json!({ "path": "approval_test.ino", "content": "v1" }))
        .send()
        .await
        .unwrap();
    assert_eq!(no_approval.status(), reqwest::StatusCode::FORBIDDEN);
    let body: serde_json::Value = no_approval.json().await.unwrap();
    assert_eq!(body["error"], "approval_required");

    // Exact approval succeeds once
    let token = request_test_approval(
        &client,
        &base,
        "write_file",
        "approval_test.ino",
        serde_json::json!({ "content": "v1" }),
    )
    .await;
    let write_ok = client
        .post(format!("{}/api/file", base))
        .header("x-astro-approval", &token)
        .json(&serde_json::json!({ "path": "approval_test.ino", "content": "v1" }))
        .send()
        .await
        .unwrap();
    assert_eq!(write_ok.status(), reqwest::StatusCode::OK);
    assert_eq!(
        std::fs::read_to_string(tmp.join("approval_test.ino")).unwrap(),
        "v1"
    );

    // Replay is rejected
    let replay = client
        .post(format!("{}/api/file", base))
        .header("x-astro-approval", &token)
        .json(&serde_json::json!({ "path": "approval_test.ino", "content": "v1" }))
        .send()
        .await
        .unwrap();
    assert_eq!(replay.status(), reqwest::StatusCode::FORBIDDEN);

    // Approval for one operation cannot authorize another
    let write_token = request_test_approval(
        &client,
        &base,
        "write_file",
        "approval_test.ino",
        serde_json::json!({ "content": "v1" }),
    )
    .await;
    let mismatch = client
        .delete(format!("{}/api/file?path=approval_test.ino", base))
        .header("x-astro-approval", &write_token)
        .send()
        .await
        .unwrap();
    assert_eq!(mismatch.status(), reqwest::StatusCode::FORBIDDEN);

    // Delete with its own approval succeeds
    let delete_token = request_test_approval(
        &client,
        &base,
        "delete_file",
        "approval_test.ino",
        serde_json::json!({}),
    )
    .await;
    let delete_ok = client
        .delete(format!("{}/api/file?path=approval_test.ino", base))
        .header("x-astro-approval", &delete_token)
        .send()
        .await
        .unwrap();
    assert_eq!(delete_ok.status(), reqwest::StatusCode::OK);
    assert!(!tmp.join("approval_test.ino").exists());

    // Serial send requires approval and rejects control characters
    let bad_line = client
        .post(format!("{}/api/serial/send", base))
        .json(&serde_json::json!({ "line": "bad\nline" }))
        .send()
        .await
        .unwrap();
    assert_eq!(bad_line.status(), reqwest::StatusCode::BAD_REQUEST);

    let serial_no_approval = client
        .post(format!("{}/api/serial/send", base))
        .json(&serde_json::json!({ "line": "SET kp 1.0" }))
        .send()
        .await
        .unwrap();
    assert_eq!(serial_no_approval.status(), reqwest::StatusCode::FORBIDDEN);

    let serial_token = request_test_approval(
        &client,
        &base,
        "serial_send",
        "serial",
        serde_json::json!({ "line": "SET kp 1.0" }),
    )
    .await;
    let serial_ok = client
        .post(format!("{}/api/serial/send", base))
        .header("x-astro-approval", &serial_token)
        .json(&serde_json::json!({ "line": "SET kp 1.0" }))
        .send()
        .await
        .unwrap();
    assert_eq!(serial_ok.status(), reqwest::StatusCode::OK);

    // HEX serial send is validated and approval-bound
    let hex_token = request_test_approval(
        &client,
        &base,
        "serial_send",
        "serial",
        serde_json::json!({ "hex": "aa55" }),
    )
    .await;
    let hex_ok = client
        .post(format!("{}/api/serial/send", base))
        .header("x-astro-approval", &hex_token)
        .json(&serde_json::json!({ "hex": "aa55" }))
        .send()
        .await
        .unwrap();
    assert_eq!(hex_ok.status(), reqwest::StatusCode::OK);

    let bad_hex = client
        .post(format!("{}/api/serial/send", base))
        .json(&serde_json::json!({ "hex": "zz" }))
        .send()
        .await
        .unwrap();
    assert_eq!(bad_hex.status(), reqwest::StatusCode::BAD_REQUEST);

    // Hardware/destructive endpoints reject missing approval before spawning anything
    let upload_no_approval = client
        .post(format!("{}/api/upload", base))
        .json(&serde_json::json!({
            "file_path": "bldc_pid_controller/bldc_pid_controller.ino",
            "fqbn": "esp32:esp32:esp32",
            "port": "COM9"
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(upload_no_approval.status(), reqwest::StatusCode::FORBIDDEN);

    let ota_no_approval = client
        .post(format!("{}/api/upload-ota", base))
        .json(&serde_json::json!({
            "file_path": "bldc_pid_controller/bldc_pid_controller.ino",
            "fqbn": "esp32:esp32:esp32",
            "host_ip": "192.168.1.50"
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(ota_no_approval.status(), reqwest::StatusCode::FORBIDDEN);

    let lib_no_approval = client
        .post(format!("{}/api/libs/install", base))
        .json(&serde_json::json!({ "name": "Simple FOC" }))
        .send()
        .await
        .unwrap();
    assert_eq!(lib_no_approval.status(), reqwest::StatusCode::FORBIDDEN);

    let core_no_approval = client
        .post(format!("{}/api/toolchain/install-core", base))
        .json(&serde_json::json!({ "core_id": "esp32:esp32" }))
        .send()
        .await
        .unwrap();
    assert_eq!(core_no_approval.status(), reqwest::StatusCode::FORBIDDEN);

    let serial_connect_no_approval = client
        .post(format!("{}/api/connect", base))
        .json(&serde_json::json!({ "mode": "serial", "port": "COM9", "baud": 115200 }))
        .send()
        .await
        .unwrap();
    assert_eq!(
        serial_connect_no_approval.status(),
        reqwest::StatusCode::FORBIDDEN
    );

    let bad_mode = client
        .post(format!("{}/api/connect", base))
        .json(&serde_json::json!({ "mode": "bogus" }))
        .send()
        .await
        .unwrap();
    assert_eq!(bad_mode.status(), reqwest::StatusCode::BAD_REQUEST);

    let demo_connect = client
        .post(format!("{}/api/connect", base))
        .json(&serde_json::json!({ "mode": "demo", "rate_hz": 100 }))
        .send()
        .await
        .unwrap();
    assert_eq!(demo_connect.status(), reqwest::StatusCode::OK);

    // Workspace error mapping
    let missing = client
        .get(format!("{}/api/file?path=does_not_exist.ino", base))
        .send()
        .await
        .unwrap();
    assert_eq!(missing.status(), reqwest::StatusCode::NOT_FOUND);

    let invalid = client
        .get(format!("{}/api/file?path=../escape.ino", base))
        .send()
        .await
        .unwrap();
    assert_eq!(invalid.status(), reqwest::StatusCode::BAD_REQUEST);

    let bad_diag = client
        .post(format!("{}/api/diagnostics/analyze", base))
        .json(&serde_json::json!({ "serial_log": "ok", "file_path": "../escape.ino" }))
        .send()
        .await
        .unwrap();
    assert_eq!(bad_diag.status(), reqwest::StatusCode::BAD_REQUEST);

    server_handle.abort();
    let _ = std::fs::remove_dir_all(&tmp);
}

#[tokio::test]
async fn server_file_transfer_endpoints_preserve_targets_and_require_approval() {
    let tmp = std::env::temp_dir().join(format!("astro_test_http_files_{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&tmp);
    std::fs::create_dir_all(&tmp).unwrap();
    std::fs::write(tmp.join("source.ino"), "source").unwrap();
    std::fs::write(tmp.join("existing.ino"), "keep").unwrap();

    let app = astro::server::build_router(make_test_state(&tmp));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let server_handle = tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });
    let client = reqwest::Client::new();
    let base = format!("http://{}", addr);

    let no_approval = client
        .post(format!("{}/api/file/rename", base))
        .json(&serde_json::json!({ "from": "source.ino", "to": "existing.ino" }))
        .send()
        .await
        .unwrap();
    assert_eq!(no_approval.status(), reqwest::StatusCode::FORBIDDEN);

    let token = request_test_approval(
        &client,
        &base,
        "rename_file",
        "source.ino",
        serde_json::json!({ "to": "existing.ino" }),
    )
    .await;
    let rename_conflict = client
        .post(format!("{}/api/file/rename", base))
        .header("x-astro-approval", &token)
        .json(&serde_json::json!({ "from": "source.ino", "to": "existing.ino" }))
        .send()
        .await
        .unwrap();
    assert_eq!(rename_conflict.status(), reqwest::StatusCode::CONFLICT);
    assert_eq!(
        std::fs::read_to_string(tmp.join("source.ino")).unwrap(),
        "source"
    );
    assert_eq!(
        std::fs::read_to_string(tmp.join("existing.ino")).unwrap(),
        "keep"
    );

    let token = request_test_approval(
        &client,
        &base,
        "rename_file",
        "source.ino",
        serde_json::json!({ "to": "renamed.ino" }),
    )
    .await;
    let rename_ok = client
        .post(format!("{}/api/file/rename", base))
        .header("x-astro-approval", &token)
        .json(&serde_json::json!({ "from": "source.ino", "to": "renamed.ino" }))
        .send()
        .await
        .unwrap();
    assert_eq!(rename_ok.status(), reqwest::StatusCode::OK);
    assert!(!tmp.join("source.ino").exists());
    assert_eq!(
        std::fs::read_to_string(tmp.join("renamed.ino")).unwrap(),
        "source"
    );

    let token = request_test_approval(
        &client,
        &base,
        "duplicate_file",
        "renamed.ino",
        serde_json::json!({ "to": "existing.ino" }),
    )
    .await;
    let duplicate_conflict = client
        .post(format!("{}/api/file/duplicate", base))
        .header("x-astro-approval", &token)
        .json(&serde_json::json!({ "from": "renamed.ino", "to": "existing.ino" }))
        .send()
        .await
        .unwrap();
    assert_eq!(duplicate_conflict.status(), reqwest::StatusCode::CONFLICT);
    assert_eq!(
        std::fs::read_to_string(tmp.join("existing.ino")).unwrap(),
        "keep"
    );

    let token = request_test_approval(
        &client,
        &base,
        "duplicate_file",
        "renamed.ino",
        serde_json::json!({ "to": "copy.ino" }),
    )
    .await;
    let duplicate_ok = client
        .post(format!("{}/api/file/duplicate", base))
        .header("x-astro-approval", &token)
        .json(&serde_json::json!({ "from": "renamed.ino", "to": "copy.ino" }))
        .send()
        .await
        .unwrap();
    assert_eq!(duplicate_ok.status(), reqwest::StatusCode::OK);
    assert_eq!(
        std::fs::read_to_string(tmp.join("copy.ino")).unwrap(),
        "source"
    );

    let token = request_test_approval(
        &client,
        &base,
        "write_file",
        "existing.ino",
        serde_json::json!({ "content": "new", "create_only": true }),
    )
    .await;
    let create_conflict = client
        .post(format!("{}/api/file", base))
        .header("x-astro-approval", &token)
        .json(&serde_json::json!({
            "path": "existing.ino",
            "content": "new",
            "create_only": true
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(create_conflict.status(), reqwest::StatusCode::CONFLICT);
    assert_eq!(
        std::fs::read_to_string(tmp.join("existing.ino")).unwrap(),
        "keep"
    );

    let token = request_test_approval(
        &client,
        &base,
        "write_file",
        "new.ino",
        serde_json::json!({ "content": "fresh", "create_only": true }),
    )
    .await;
    let create_ok = client
        .post(format!("{}/api/file", base))
        .header("x-astro-approval", &token)
        .json(&serde_json::json!({
            "path": "new.ino",
            "content": "fresh",
            "create_only": true
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(create_ok.status(), reqwest::StatusCode::OK);
    assert_eq!(
        std::fs::read_to_string(tmp.join("new.ino")).unwrap(),
        "fresh"
    );

    let unknown_api = client
        .get(format!("{}/api/does-not-exist", base))
        .send()
        .await
        .unwrap();
    assert_eq!(unknown_api.status(), reqwest::StatusCode::NOT_FOUND);
    let unknown_ws = client
        .get(format!("{}/ws/does-not-exist", base))
        .send()
        .await
        .unwrap();
    assert_eq!(unknown_ws.status(), reqwest::StatusCode::NOT_FOUND);

    server_handle.abort();
    let _ = std::fs::remove_dir_all(&tmp);
}

#[tokio::test]
async fn server_build_cancel_and_status_dropped_frames() {
    let tmp = std::env::temp_dir().join(format!("astro_test_http_cancel_{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&tmp);
    let state = make_test_state(&tmp);
    let build_lock = state.build_lock.clone();
    let build_cancel = state.build_cancel.clone();
    state.store.lock().await.record_dropped(7);
    let app = astro::server::build_router(state);
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let server_handle = tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });
    let client = reqwest::Client::new();
    let base = format!("http://{}", addr);

    let status: serde_json::Value = client
        .get(format!("{}/api/status", base))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(status["dropped_frames"], 7);
    assert!(status["boards"].as_array().unwrap().len() >= 8);

    let idle = client
        .post(format!("{}/api/build/cancel", base))
        .send()
        .await
        .unwrap();
    assert_eq!(idle.status(), reqwest::StatusCode::OK);
    let idle_body: serde_json::Value = idle.json().await.unwrap();
    assert_eq!(idle_body["cancelled"], false);
    assert!(!build_cancel.load(std::sync::atomic::Ordering::SeqCst));

    let _held = build_lock.lock().await;
    let active = client
        .post(format!("{}/api/build/cancel", base))
        .send()
        .await
        .unwrap();
    assert_eq!(active.status(), reqwest::StatusCode::OK);
    let active_body: serde_json::Value = active.json().await.unwrap();
    assert_eq!(active_body["cancelled"], true);
    assert!(build_cancel.load(std::sync::atomic::Ordering::SeqCst));
    drop(_held);

    server_handle.abort();
    let _ = std::fs::remove_dir_all(&tmp);
}

#[tokio::test]
async fn server_requires_bearer_token_when_remote_auth_is_enabled() {
    let tmp = std::env::temp_dir().join(format!("astro_test_http_auth_{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&tmp);
    let token = "test-token-0123456789abcdef";
    let security = astro::security::SecurityConfig {
        bind_is_loopback: false,
        bind_ip: Some(std::net::IpAddr::V4(std::net::Ipv4Addr::UNSPECIFIED)),
        auth_token: Some(token.to_string()),
        require_auth: true,
    };
    let app = astro::server::build_router_with_security(make_test_state(&tmp), security);
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let server_handle = tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });
    let client = reqwest::Client::new();
    let base = format!("http://{}", addr);

    // Static UI shell is served without a token; API and WS are protected.
    let index = client.get(format!("{}/", base)).send().await.unwrap();
    assert_eq!(index.status(), reqwest::StatusCode::OK);

    let no_token = client
        .get(format!("{}/api/status", base))
        .send()
        .await
        .unwrap();
    assert_eq!(no_token.status(), reqwest::StatusCode::UNAUTHORIZED);
    assert!(no_token.headers().get("www-authenticate").is_some());

    let wrong_token = client
        .get(format!("{}/api/status", base))
        .header("authorization", "Bearer wrong-token-0123456789")
        .send()
        .await
        .unwrap();
    assert_eq!(wrong_token.status(), reqwest::StatusCode::UNAUTHORIZED);

    let bearer = client
        .get(format!("{}/api/status", base))
        .header("authorization", format!("Bearer {}", token))
        .send()
        .await
        .unwrap();
    assert_eq!(bearer.status(), reqwest::StatusCode::OK);

    let query_token = client
        .get(format!("{}/api/status?token={}", base, token))
        .send()
        .await
        .unwrap();
    assert_eq!(query_token.status(), reqwest::StatusCode::OK);

    let ws_no_token = client.get(format!("{}/ws", base)).send().await.unwrap();
    assert_eq!(ws_no_token.status(), reqwest::StatusCode::UNAUTHORIZED);

    // Cross-origin mutation is rejected even with a valid token.
    let cross_origin = client
        .post(format!("{}/api/approvals", base))
        .header("authorization", format!("Bearer {}", token))
        .header("origin", "http://evil.example")
        .json(&serde_json::json!({
            "operation": "write_file", "target": "x.ino", "params": { "content": "x" }
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(cross_origin.status(), reqwest::StatusCode::FORBIDDEN);

    server_handle.abort();
    let _ = std::fs::remove_dir_all(&tmp);
}
