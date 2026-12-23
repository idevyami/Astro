use std::path::PathBuf;
use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

use crate::ingest::list_serial_ports;
use crate::toolchain::{
    compile_sketch, curated_robotics_libraries, supported_boards, upload_sketch, validate_fqbn,
    validate_serial_port,
};
use crate::workspace::WorkspaceManager;

/// Runs ASTRO as a standard Model Context Protocol (MCP) JSON-RPC 2.0 server over stdio.
/// Compatible with Antigravity, Cursor, Claude Desktop, and any MCP client.
pub async fn run_mcp_stdio(workspace_path: PathBuf) {
    let ws = WorkspaceManager::new(workspace_path);
    let mut lines = BufReader::new(tokio::io::stdin()).lines();
    let mut stdout = tokio::io::stdout();

    while let Ok(Some(line)) = lines.next_line().await {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let req = match serde_json::from_str::<Value>(trimmed) {
            Ok(v) => v,
            Err(e) => {
                let err_resp = json!({
                    "jsonrpc": "2.0",
                    "id": Value::Null,
                    "error": { "code": -32700, "message": format!("Parse error: {}", e) }
                });
                let _ = stdout.write_all(format!("{}\n", err_resp).as_bytes()).await;
                let _ = stdout.flush().await;
                continue;
            }
        };

        if let Some(resp) = handle_mcp_request(&ws, &req).await {
            let _ = stdout.write_all(format!("{}\n", resp).as_bytes()).await;
            let _ = stdout.flush().await;
        }
    }
}

/// Processes a single MCP JSON-RPC 2.0 request/notification and returns an optional JSON response.
pub async fn handle_mcp_request(ws: &WorkspaceManager, req: &Value) -> Option<Value> {
    let id = req.get("id").cloned();
    let method = req.get("method").and_then(|m| m.as_str()).unwrap_or("");
    let params = req.get("params").cloned().unwrap_or(Value::Null);

    // JSON-RPC 2.0 notifications carry no `id` and must not receive a response
    if method.starts_with("notifications/") {
        return None;
    }

    match method {
        "initialize" => Some(json!({
            "jsonrpc": "2.0",
            "id": id.unwrap_or(Value::Null),
            "result": {
                "protocolVersion": "2024-11-05",
                "capabilities": { "tools": {} },
                "serverInfo": {
                    "name": "astro-robotics-ide",
                    "version": env!("CARGO_PKG_VERSION")
                }
            }
        })),
        "ping" => Some(json!({
            "jsonrpc": "2.0",
            "id": id.unwrap_or(Value::Null),
            "result": {}
        })),
        "tools/list" => Some(json!({
            "jsonrpc": "2.0",
            "id": id.unwrap_or(Value::Null),
            "result": {
                "tools": [
                    {
                        "name": "list_sketches",
                        "description": "List all Arduino/ESP32 firmware files in the ASTRO workspace.",
                        "inputSchema": { "type": "object", "properties": {} }
                    },
                    {
                        "name": "read_sketch",
                        "description": "Read the full source code of a sketch file in the ASTRO workspace.",
                        "inputSchema": {
                            "type": "object",
                            "properties": { "path": { "type": "string" } },
                            "required": ["path"]
                        }
                    },
                    {
                        "name": "write_sketch",
                        "description": "Create or update a firmware file (.ino/.h/.cpp) in the ASTRO workspace.",
                        "inputSchema": {
                            "type": "object",
                            "properties": {
                                "path": { "type": "string" },
                                "content": { "type": "string" }
                            },
                            "required": ["path", "content"]
                        }
                    },
                    {
                        "name": "list_hardware",
                        "description": "List supported robotics boards (ESP32, ESP32-S3, Uno, Teensy 4.1) and currently connected USB serial ports.",
                        "inputSchema": { "type": "object", "properties": {} }
                    },
                    {
                        "name": "compile_sketch",
                        "description": "Compile a sketch via arduino-cli for a target board FQBN (e.g. esp32:esp32:esp32).",
                        "inputSchema": {
                            "type": "object",
                            "properties": {
                                "file_path": { "type": "string" },
                                "fqbn": { "type": "string" }
                            },
                            "required": ["file_path", "fqbn"]
                        }
                    },
                    {
                        "name": "upload_sketch",
                        "description": "Compile and flash a sketch to a connected USB-Serial board via arduino-cli.",
                        "inputSchema": {
                            "type": "object",
                            "properties": {
                                "file_path": { "type": "string" },
                                "fqbn": { "type": "string" },
                                "port": { "type": "string" }
                            },
                            "required": ["file_path", "fqbn", "port"]
                        }
                    },
                    {
                        "name": "list_robotics_libraries",
                        "description": "Return ASTRO's curated robotics library catalog (SimpleFOC, MPU6050, BNO08x, CAN, AS5600, etc.).",
                        "inputSchema": { "type": "object", "properties": {} }
                    },
                    {
                        "name": "usb_doctor",
                        "description": "Inspect connected USB-Serial ports, identify USB-UART bridge chips (CH340, CP2102, FTDI, ESP32 JTAG), and return boot/flash guidance.",
                        "inputSchema": { "type": "object", "properties": {} }
                    },
                    {
                        "name": "analyze_crash_log",
                        "description": "Analyze an ESP32/ARM/RP2040/Arduino serial crash log for Guru Meditation, HardFault, Brownout, Watchdog, CAN Bus-Off, Stack Canary, and Motor/FOC faults.",
                        "inputSchema": {
                            "type": "object",
                            "properties": {
                                "serial_log": { "type": "string" },
                                "file_path": { "type": "string" }
                            },
                            "required": ["serial_log"]
                        }
                    },
                    {
                        "name": "lint_sketch",
                        "description": "Run ASTRO static embedded safety & real-time linter on a sketch file (detects delay() in loop, String heap fragmentation, ESP32 strapping/input-only/ADC2 pins, AVR UART0 conflicts, missing IRAM_ATTR).",
                        "inputSchema": {
                            "type": "object",
                            "properties": {
                                "path": { "type": "string" },
                                "board_id": { "type": "string", "description": "Optional target board (esp32, esp32s3, uno, nano, mega, teensy41, pico, stm32)" }
                            },
                            "required": ["path"]
                        }
                    },
                    {
                        "name": "detect_missing_libraries",
                        "description": "Scan a sketch's #include <...> headers and identify the exact arduino-cli robotics libraries required to compile it.",
                        "inputSchema": {
                            "type": "object",
                            "properties": {
                                "path": { "type": "string" }
                            },
                            "required": ["path"]
                        }
                    },
                    {
                        "name": "pid_autotune_calc",
                        "description": "Calculate optimal PID gains (Kp, Ki, Kd) using Astrom-Hagglund relay feedback (relay_amplitude, oscillation_amplitude, ultimate_period_s) or direct ultimate gain/period (ku, tu) for tyreus_luyben, ziegler_nichols, or pessen_integral profiles.",
                        "inputSchema": {
                            "type": "object",
                            "properties": {
                                "ku": { "type": "number", "description": "Ultimate gain Ku (optional if relay_amplitude & oscillation_amplitude provided)" },
                                "tu": { "type": "number", "description": "Ultimate oscillation period Tu in seconds" },
                                "relay_amplitude": { "type": "number", "description": "Relay output step amplitude d" },
                                "oscillation_amplitude": { "type": "number", "description": "Measured peak oscillation amplitude a (half peak-to-peak)" },
                                "profile": { "type": "string", "description": "tyreus_luyben (default, low overshoot), ziegler_nichols, or pessen_integral" }
                            },
                            "required": ["tu"]
                        }
                    },
                    {
                        "name": "i2c_pullup_calc",
                        "description": "Calculate NXP/TI I2C pull-up resistor window (Rp_min, Rp_max) and recommended standard resistor for a given bus voltage, clock speed (100/400/1000 kHz), and bus capacitance (pF).",
                        "inputSchema": {
                            "type": "object",
                            "properties": {
                                "vdd_v": { "type": "number", "description": "Bus voltage (e.g. 3.3 or 5.0)" },
                                "clock_khz": { "type": "number", "description": "I2C clock frequency in kHz (100, 400, or 1000)" },
                                "bus_cap_pf": { "type": "number", "description": "Estimated total bus capacitance in pF (default 100)" }
                            },
                            "required": ["vdd_v", "clock_khz"]
                        }
                    }
                ]
            }
        })),
        "tools/call" => {
            let name = params.get("name").and_then(|v| v.as_str()).unwrap_or("");
            let args = params.get("arguments").cloned().unwrap_or(json!({}));
            let (text, is_error) = dispatch_tool(ws, name, &args).await;
            let mut result = json!({
                "content": [{ "type": "text", "text": text }]
            });
            if is_error {
                result["isError"] = json!(true);
            }
            Some(json!({
                "jsonrpc": "2.0",
                "id": id.unwrap_or(Value::Null),
                "result": result
            }))
        }
        _ => id.map(|req_id| {
            json!({
                "jsonrpc": "2.0",
                "id": req_id,
                "error": { "code": -32601, "message": format!("Method not found: {}", method) }
            })
        }),
    }
}

async fn dispatch_tool(ws: &WorkspaceManager, name: &str, args: &Value) -> (String, bool) {
    match name {
        "list_sketches" => (
            serde_json::to_string_pretty(&ws.list_files()).unwrap_or_default(),
            false,
        ),
        "read_sketch" => {
            let path = args["path"].as_str().unwrap_or("");
            match ws.read_file(path) {
                Ok(content) => (content, false),
                Err(e) => (format!("Error: {}", e), true),
            }
        }
        "write_sketch" => {
            let path = args["path"].as_str().unwrap_or("");
            if path.trim().is_empty() {
                return ("Error: 'path' parameter is required.".to_string(), true);
            }
            let Some(content) = args.get("content").and_then(|v| v.as_str()) else {
                return (
                    "Error: 'content' string parameter is required to avoid overwriting with empty content."
                        .to_string(),
                    true,
                );
            };
            match ws.write_file(path, content) {
                Ok(()) => (format!("Saved {}", path), false),
                Err(e) => (format!("Error: {}", e), true),
            }
        }
        "list_hardware" => (
            serde_json::to_string_pretty(&json!({
                "boards": supported_boards(),
                "serial_ports": list_serial_ports()
            }))
            .unwrap_or_default(),
            false,
        ),
        "compile_sketch" => {
            let file_path = args["file_path"].as_str().unwrap_or("");
            let raw_fqbn = args["fqbn"]
                .as_str()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("esp32:esp32:esp32");
            let fqbn = match validate_fqbn(raw_fqbn) {
                Ok(f) => f,
                Err(e) => return (format!("Error: {}", e), true),
            };
            let full = match ws.resolve_safe(file_path) {
                Ok(p) => p,
                Err(e) => return (format!("Error: invalid file_path '{}': {}", file_path, e), true),
            };
            let dir = full
                .parent()
                .map(|d| d.to_path_buf())
                .unwrap_or_else(|| ws.root().to_path_buf());
            let res = compile_sketch(&dir, fqbn).await;
            let is_err = !res.success;
            (serde_json::to_string_pretty(&res).unwrap_or_default(), is_err)
        }
        "upload_sketch" => {
            let file_path = args["file_path"].as_str().unwrap_or("");
            let raw_fqbn = args["fqbn"]
                .as_str()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("esp32:esp32:esp32");
            let fqbn = match validate_fqbn(raw_fqbn) {
                Ok(f) => f,
                Err(e) => return (format!("Error: {}", e), true),
            };
            let port = match validate_serial_port(args["port"].as_str().unwrap_or("")) {
                Ok(p) => p,
                Err(e) => return (format!("Error: {}", e), true),
            };
            let full = match ws.resolve_safe(file_path) {
                Ok(p) => p,
                Err(e) => return (format!("Error: invalid file_path '{}': {}", file_path, e), true),
            };
            let dir = full
                .parent()
                .map(|d| d.to_path_buf())
                .unwrap_or_else(|| ws.root().to_path_buf());
            let res = upload_sketch(&dir, fqbn, port).await;
            let is_err = !res.success;
            (serde_json::to_string_pretty(&res).unwrap_or_default(), is_err)
        }
        "list_robotics_libraries" => (
            serde_json::to_string_pretty(&curated_robotics_libraries()).unwrap_or_default(),
            false,
        ),
        "usb_doctor" => (
            serde_json::to_string_pretty(&crate::usb_doctor::run_usb_doctor()).unwrap_or_default(),
            false,
        ),
        "analyze_crash_log" => {
            let log = args["serial_log"].as_str().unwrap_or("");
            let elf = args["file_path"].as_str().and_then(|fp| {
                ws.resolve_safe(fp)
                    .ok()
                    .and_then(|p| p.parent().and_then(crate::toolchain::find_sketch_elf))
            });
            let report = crate::diagnostics::analyze_serial_log(log, elf.as_deref()).await;
            (serde_json::to_string_pretty(&report).unwrap_or_default(), false)
        }
        "lint_sketch" => {
            let path = args["path"].as_str().unwrap_or("");
            let board_id = args["board_id"].as_str().unwrap_or("esp32").to_ascii_lowercase();
            let code = match ws.read_file(path) {
                Ok(c) => c,
                Err(e) => return (format!("Error: {}", e), true),
            };
            let findings = run_static_sketch_lint(&code, &board_id);
            (
                serde_json::to_string_pretty(&json!({
                    "path": path,
                    "board_id": board_id,
                    "issue_count": findings.len(),
                    "issues": findings
                }))
                .unwrap_or_default(),
                false,
            )
        }
        "detect_missing_libraries" => {
            let path = args["path"].as_str().unwrap_or("");
            let code = match ws.read_file(path) {
                Ok(c) => c,
                Err(e) => return (format!("Error: {}", e), true),
            };
            let detected: Vec<Value> = crate::toolchain::detect_missing_headers_from_source(&code)
                .into_iter()
                .map(|(header, library)| {
                    json!({
                        "header": header,
                        "library": library,
                        "install_cmd": format!("arduino-cli lib install \"{}\"", library)
                    })
                })
                .collect();
            (
                serde_json::to_string_pretty(&json!({
                    "path": path,
                    "detected_count": detected.len(),
                    "libraries": detected
                }))
                .unwrap_or_default(),
                false,
            )
        }
        "pid_autotune_calc" => {
            let tu = args["tu"].as_f64().unwrap_or(0.0) as f32;
            if !tu.is_finite() || tu <= 0.0 {
                return ("Error: 'tu' (ultimate period in seconds) must be a positive number.".to_string(), true);
            }
            let ku = if let Some(k) = args["ku"].as_f64() {
                k as f32
            } else {
                let d = args["relay_amplitude"].as_f64().unwrap_or(0.0) as f32;
                let a = args["oscillation_amplitude"].as_f64().unwrap_or(0.0) as f32;
                if d <= 0.0 || a <= 0.0 {
                    return ("Error: provide either 'ku' or both positive 'relay_amplitude' and 'oscillation_amplitude'.".to_string(), true);
                }
                (4.0 * d) / (std::f32::consts::PI * a)
            };
            let profile = args["profile"].as_str().unwrap_or("tyreus_luyben");
            let (kp, ki, kd) = crate::simulator::compute_pid_from_ultimate(ku, tu, profile);
            (
                serde_json::to_string_pretty(&json!({
                    "profile": profile,
                    "ku": (ku * 1000.0).round() / 1000.0,
                    "tu_s": (tu * 1000.0).round() / 1000.0,
                    "kp": kp,
                    "ki": ki,
                    "kd": kd,
                    "cpp_snippet": format!("constexpr float PID_KP = {:.2}f;\nconstexpr float PID_KI = {:.2}f;\nconstexpr float PID_KD = {:.3}f;", kp, ki, kd)
                }))
                .unwrap_or_default(),
                false,
            )
        }
        "i2c_pullup_calc" => {
            let vdd = (args["vdd_v"].as_f64().unwrap_or(3.3)).clamp(1.8, 5.5);
            let clk = (args["clock_khz"].as_f64().unwrap_or(400.0)).clamp(10.0, 1000.0);
            let cap = (args["bus_cap_pf"].as_f64().unwrap_or(100.0)).clamp(10.0, 2000.0);
            let tr_ns = if clk > 500.0 { 120.0 } else if clk > 150.0 { 300.0 } else { 1000.0 };
            let iol = if clk > 500.0 { 0.020 } else { 0.003 };
            let rp_min = ((vdd - 0.4) / iol).round();
            let rp_max = ((tr_ns * 1e-9) / (0.8473 * cap * 1e-12)).round();
            let valid = cap <= 400.0 && rp_min <= rp_max;
            let std_vals = [1000.0_f64, 1500.0, 2200.0, 3300.0, 4700.0, 6800.0, 10000.0];
            let rec = if valid {
                let target = (rp_min * rp_max).sqrt();
                std_vals
                    .iter()
                    .copied()
                    .filter(|&r| r >= rp_min && r <= rp_max)
                    .min_by(|a, b| (a - target).abs().total_cmp(&(b - target).abs()))
                    .or(Some(target.round()))
            } else {
                None
            };
            (
                serde_json::to_string_pretty(&json!({
                    "valid": valid,
                    "vdd_v": vdd,
                    "clock_khz": clk,
                    "bus_cap_pf": cap,
                    "rp_min_ohm": rp_min,
                    "rp_max_ohm": rp_max,
                    "recommended_ohm": rec
                }))
                .unwrap_or_default(),
                false,
            )
        }
        _ => (format!("Unknown tool: {}", name), true),
    }
}

fn run_static_sketch_lint(code: &str, board_id: &str) -> Vec<Value> {
    let mut issues = Vec::new();
    let mut in_loop = false;
    let is_esp32 = board_id.contains("esp32");
    let is_avr = matches!(board_id, "uno" | "nano" | "mega");

    for (idx, raw_line) in code.lines().enumerate() {
        let line_no = idx + 1;
        let line = raw_line.trim();
        if line.starts_with("//") {
            continue;
        }
        if line.contains("void loop(") {
            in_loop = true;
        }
        if in_loop && line.contains("delay(") && !line.contains("vTaskDelay") {
            issues.push(json!({
                "line": line_no,
                "severity": "warn",
                "rule": "blocking-delay",
                "message": "Blocking delay() inside loop() stalls PID/telemetry timing. Use micros()/millis() non-blocking scheduler."
            }));
        }
        if line.contains("String ") && !line.contains("const ") {
            issues.push(json!({
                "line": line_no,
                "severity": "warn",
                "rule": "heap-fragmentation",
                "message": "Arduino String heap allocation can fragment SRAM over long runs. Prefer fixed char[] + snprintf()."
            }));
        }
        if line.contains("attachInterrupt(") && !code.contains("IRAM_ATTR") && is_esp32 {
            issues.push(json!({
                "line": line_no,
                "severity": "error",
                "rule": "esp32-isr-iram",
                "message": "ESP32 ISR attached without IRAM_ATTR will trigger Guru Meditation Cache Disabled Panic during flash writes."
            }));
        }
        if is_esp32 && (line.contains("pinMode(34") || line.contains("pinMode(35") || line.contains("pinMode(36") || line.contains("pinMode(39")) && line.contains("OUTPUT") {
            issues.push(json!({
                "line": line_no,
                "severity": "error",
                "rule": "esp32-input-only",
                "message": "ESP32 GPIO 34–39 are strictly INPUT-ONLY and have no output driver or internal pull-ups."
            }));
        }
        if board_id == "esp32" && ["(6,", "(7,", "(8,", "(9,", "(10,", "(11,"].iter().any(|p| line.contains(p)) && (line.contains("pinMode") || line.contains("digitalWrite")) {
            issues.push(json!({
                "line": line_no,
                "severity": "error",
                "rule": "esp32-flash-pins-fatal",
                "message": "ESP32 GPIO 6–11 are wired to internal SPI Flash and will crash/boot-loop the board if driven as GPIO."
            }));
        }
        if is_esp32 && (line.contains("ledcSetup(") || line.contains("ledcAttachPin(")) {
            issues.push(json!({
                "line": line_no,
                "severity": "error",
                "rule": "esp32-core3-ledc-deprecated",
                "message": "ledcSetup/ledcAttachPin were removed in Arduino-ESP32 Core v3.x. Migrate to ledcAttach(pin, freq, res) and ledcWrite(pin, duty)."
            }));
        }
        if line.contains("while (WiFi.status() != WL_CONNECTED)") || line.contains("while(WiFi.status() != WL_CONNECTED)") {
            issues.push(json!({
                "line": line_no,
                "severity": "error",
                "rule": "esp32-wifi-blocking",
                "message": "Infinite blocking Wi-Fi loop freezes relays/sensors on router outage. Add a bounded timeout and non-blocking reconnect."
            }));
        }
        if is_avr && (line.contains("pinMode(0") || line.contains("pinMode(1") || line.contains("digitalWrite(0") || line.contains("digitalWrite(1")) {
            issues.push(json!({
                "line": line_no,
                "severity": "warn",
                "rule": "avr-uart0-conflict",
                "message": "Pins D0/D1 are shared with USB-Serial UART0 on Arduino AVR boards and conflict with Serial/uploading."
            }));
        }
    }
    issues
}
