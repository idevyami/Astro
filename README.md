# ASTRO — Robotics Embedded IDE & Telemetry Studio

**Version:** `1.0.0` | **License:** MIT | **Tests:** 179/179 Passing (81 Rust + 98 Web) | **Artifact:** Single Rust Binary (~9.7 MiB / 10.16 MB)

ASTRO is an open-source, robotics-first Embedded IDE, 72-part Circuit Lab, 1 kHz Telemetry Oscilloscope, 3D PCB Pinout Explorer, and Autonomous AI Copilot for **ESP32, ESP32-S3, Teensy 4.1, RP2040 Pico, STM32 Blue Pill, and Arduino (Uno/Nano/Mega)** — packaged into a single, zero-dependency Rust executable.

It replaces fragmented embedded workflows (Arduino IDE, external serial plotters, static pinout PDFs, breadboard simulators, crash backtrace scripts, library manifests, and detached AI chat windows) with one fast, keyboard-driven **Obsidian Glass** engineering workspace.

---

## Why ASTRO?

| Capability | ASTRO v1.0.0 | Arduino IDE 2 | PlatformIO | Wokwi |
| :--- | :--- | :--- | :--- | :--- |
| Single Lightweight Binary | Yes (~9.7 MiB Rust) | Electron (~500 MB) | VS Code + Python | Cloud Web App |
| 1 kHz Oscilloscope, FFT & 3D IMU Rigs | Built-in (60 FPS) | Basic Plotter | External Plugin | No |
| Interactive Circuit Lab + FLIR + V-MAP | 72 Parts, Local | No | No | Cloud-only |
| Pre-Compile Embedded Safety Linter | FreeRTOS/WDT/ESP32 v3 | No | Manual Clang-Tidy | No |
| 3D PCB Pinouts & Cross-MCU Migration | 8 Boards + SVG Export | No | No | Static Diagram |
| Library Manifest Export (PIO/CLI/IDF) | All 4 Formats | Limited | PIO only | No |
| Autonomous BYOK AI + 13-Tool MCP Server | Built-in + Offline Triage | No | External Extension | No |

---

## System Architecture

```mermaid
flowchart LR
  MCU["MCU Hardware (USB Serial / UDP / OTA)"] <--> Engine["Rust Core Engine (axum + tokio + serialport)"]
  Sim["1 kHz Physics & PID Simulator"] <--> Engine
  CLI["arduino-cli / addr2line"] <--> Engine
  Engine <--> Web["Embedded Web Studio (rust-embed, Vite 6, Three.js, CodeMirror 6)"]
  Engine <--> MCP["JSON-RPC 2.0 MCP Server (13 Robotics Tools)"]
  MCP <--> ExtAI["External AI Clients (Cursor / Claude Desktop / Antigravity)"]
```

---

## Gold Master Workstations

### 1. Home Mission Control Hub (`HOME`)
- Live transport indicator (Hardware USB/UDP vs 1 kHz Simulator) and `arduino-cli` readiness status.
- 5-card System Capability KPI strip, 7 instant-launch workstation tiles, 8 interactive 3D board selectors, starter robotics sketches, and global keyboard shortcut strip.

### 2. Code IDE Pro v2 (`CODE` & `SPLIT`)
- Multi-tab CodeMirror 6 C++/Arduino editor with Symbol Outline, Breadcrumb scope resolver, Robotics Snippets, Find/Replace, Code Folding, Minimap, and Zen Mode.
- **Pre-Compile Embedded Static Linter:** Detects FreeRTOS task return traps, blocking `while`/`delay()` WDT hazards, unsafe `sprintf`/`strcpy`, ESP32 Core v3 LEDC deprecations, strapping-pin risks, `ADC2 + Wi-Fi` conflicts, and missing `IRAM_ATTR` on ISRs — with 1-click **Fix All Safe**.
- **Serial Monitor Pro v2:** ANSI SGR log coloring, Freeze/Scroll lock, dual HEX dump, ms timestamps, HEX TX sender, auto-detecting KV/CSV Plotter, Sketch Baud Mismatch detector, and live **ESP32 Panic Banner** with `addr2line` backtrace decoding.
- **Bitwise & Register Lab** (Hex/Bin/Dec/Bit-Shifts) and **ESP32 Partition Table Fit Analyzer**.
- **Conflict-safe workspace operations:** Rename, duplicate, and create-only file writes reject existing targets with HTTP 409 instead of overwriting them. Builds, flashes, OTA, and installs can be cancelled from the Build dock or `POST /api/build/cancel`.
- **Toolchain Manager:** Covers ESP32, Arduino AVR, Teensy, RP2040 Pico, and STM32 cores with automatic board-manager URLs; custom Git/ZIP library installs are enabled only for the approved install command. Core/library installs and custom library installs expose cancel controls wired to `POST /api/build/cancel`.
- **USB & Flash Doctor:** Classifies ports from device metadata (USB VID/PID, Bluetooth, PCI, legacy/virtual, Intel AMT SOL) and emits `candidate` / `uncertain` / `do_not_flash` verdicts; a candidate still requires board/FQBN confirmation.

### 3. Scope & Split Pro (`SCOPE` & `SPLIT`)
- 60 FPS HiDPI 1 kHz WebSocket Oscilloscope with RMS/Peak-to-Peak channel statistics, Math Channel (`ERR`, `d/dt`, `ABS`), A/B measurement cursors, and Run-to-Run CSV Diff Overlay.
- Windowed Radix-2 FFT Spectrum Analyzer with **Biquad Notch Filter C++ Code Generator**.
- **Real-Time PID & Resonance Diagnostic Advisor** plus bidirectional live PID gain tuning.
- **6 Live 3D Robotics Rigs** (Quadcopter, Rover, Arm, Balancing Bot, Gimbal, Custom `.stl`/`.obj` Chassis Loader).

### 4. Circuit Lab v10 (`LAB`)
- **72 interactive hardware parts** (MCUs, TMC2209, TFmini-S LiDAR, INA226, ADS1115, 30A ESC, LoRa SX1278, OLEDs, MOSFETs, relays, sensors) and **18 ready-to-wire robotics presets**.
- **FLIR Thermal Heatmap**, **Live Pin Voltage Map (`V-MAP`)**, **DMM Differential Probe**, **Virtual I2C Scanner**, **Hardware Fault Injection**, **Auto-Wire All**, **Auto-Fix ERC**, **Net Tracer**, **Wiring Netlist**, IEEE-1364 `.vcd` logic export, and BOM export.

### 5. Hardware Parts Studio Pro v2 (`PARTS`)
- 5-tab workstation synced to the global target MCU.
- **30 hardware modules** with vector PCB SVGs, color-coded wiring tables, and `#define` code generation.
- **22-module Stack Composer** with live USB current budget bar, pin conflict Auto-Fix, BOM Markdown/CSV export, and 4 calibration wizards.
- **28 embedded engineering calculators** (Resistor 4-band & SMD, RC Filter, IPC-2221 Trace Width, MOSFET Tj, Buck Inductor, CAN Bus Load, Diff-Drive Kinematics, LiPo Sag, Deep-Sleep Battery, etc.) and a **128-address (7-bit) I2C Address Registry & Conflict Checker** with 26 curated device entries.

### 6. Library Manager Pro (`LIBS`)
- 5-tab workstation with **37 curated robotics libraries**, multi-layer bus/MCU/status filters, and SemVer version pinning, rollback, and `UPDATE ALL SAFE`.
- Comment-aware `#include` sketch scanner detecting missing libraries, transitive dependencies (`Adafruit_BusIO`, `Adafruit_Sensor`), library conflicts (`Servo.h` vs `ESP32Servo.h`), ESP32 Core v3 issues, and unused libraries.
- **6 one-click robotics bundles** and standard manifest export/import: `platformio.ini`, `sketch.yaml`, `idf_component.yml`, and `astro-libs.lock.json`.
- Custom Git/ZIP library installs work without manually enabling `library.enable_unsafe_install`; ASTRO sets the opt-in only for the explicitly approved `arduino-cli` install command.

### 7. 3D Pins Pro v2 (`3D PINS`)
- 8 interactive 3D/2D PCB boards (`ESP32`, `ESP32-S3`, `Teensy 4.1`, `RP2040 Pico`, `STM32 Blue Pill`, `Uno`, `Nano`, `Mega`) with 3D Floating Callout Sprites, 3D Bus Arcs, Exploded View, and X-Ray mode.
- Comment-aware sketch pin scanner, electrical hazard detector, 5 auto-adapting robotics stack templates, **Cross-MCU Pin Plan Migration Assistant**, Timer/PWM & Power Headroom audit, and **Printable Vector SVG Pinout Sheet**.

### 8. AI Copilot Pro v5 (`AI`) & Built-in MCP Server (`--mcp`)
- Universal BYOK engine (Gemini, OpenAI, Anthropic Claude, DeepSeek, OpenRouter, Ollama / LM Studio) with Persian & English voice control and `/` slash + `@` context mention autocomplete.
- **Pre-Flight AI Code Safety Gate + 1-Click `AUTO-FIX SAFE`:** Audits AI-proposed C++ before applying to the MCU and deterministically repairs `<Servo.h>` on ESP32, unbounded `while (!Serial);`, and unsafe `sprintf`/`strcpy`.
- **Inline LCS `DIFF VS SKETCH`**, inline **`+ INSTALL <Lib>`** header detector, **1-Click Offline Hardware Triage** (0 API key), **Granular Per-Tool Permission Matrix (`AUTO | ASK | BLOCK`)**, **6 Community Robotics Skill Packs**, **Deterministic Context Compaction**, **Session Fork/Pin/JSON Export**, and live **Agent Execution Audit Trail**.
- **Built-in JSON-RPC 2.0 MCP Server (`astro --mcp`)** exposing 13 robotics tools: `list_sketches`, `read_sketch`, `write_sketch`, `list_hardware`, `compile_sketch`, `upload_sketch`, `list_robotics_libraries`, `usb_doctor`, `analyze_crash_log`, `lint_sketch`, `detect_missing_libraries`, `pid_autotune_calc`, and `i2c_pullup_calc`. `write_sketch` and `upload_sketch` are disabled by default and require explicit `--mcp-allow-write` / `--mcp-allow-upload` opt-in flags.

---

## Quick Start

### Prerequisites
- **Rust** (stable toolchain, edition 2021)
- **Node.js** 20+ / 22+
- **Optional:** `arduino-cli` on `PATH` for compiling and flashing physical boards (the 1 kHz Simulator, Circuit Lab, 3D Pins, Calculators, and Offline Triage work out of the box without `arduino-cli`).

### 1. Test & Build the Embedded Web UI
```bash
cd web
npm ci
npm test
npm run build
cd ..
```

### 2. Run Rust Checks & Compile Single-Binary Release
```bash
cargo fmt --all -- --check
cargo clippy --all-targets --locked -- -D warnings
cargo test --all-targets --locked
cargo build --release --locked
```

`Cargo.lock` is no longer ignored and should be committed so release builds are reproducible. The Rust binary embeds `web/dist` at compile time via `rust-embed`; always run `npm run build` in `web/` before building the Rust binary.

### 3. Launch ASTRO IDE
```bash
# Linux / macOS
./target/release/astro --open

# Windows (PowerShell)
.\target\release\astro.exe --open
```

### 4. CLI Modes
```bash
# Run as an MCP Server for Cursor / Claude Desktop / Antigravity (no source writes or uploads by default)
./target/release/astro --mcp --workspace sketches

# Explicitly opt in to MCP workspace writes and/or firmware flashing
./target/release/astro --mcp --workspace sketches --mcp-allow-write
./target/release/astro --mcp --workspace sketches --mcp-allow-upload

# Run the 1M-packet COBS/CRC wire protocol benchmark
./target/release/astro --bench

# Custom port and workspace directory
./target/release/astro --port 8765 --workspace sketches --open

# Loopback with authentication enabled
./target/release/astro --auth-token "$ASTRO_AUTH_TOKEN"

# Non-loopback bind (authentication is mandatory; a token is generated if omitted)
./target/release/astro --host 0.0.0.0 --port 7331 --auth-token "$ASTRO_AUTH_TOKEN"
```

---

## Security & Deployment

ASTRO is local-first by default, with defense-in-depth controls for shared or remote use:

- **Loopback by default:** The HTTP/WebSocket server binds to `127.0.0.1:7331`. Loopback-bound requests are checked against a `Host` allowlist (`localhost`, `127.0.0.1`, `::1`, and the bound IP) to block DNS rebinding.
- **Authentication for remote access:** Binding to a non-loopback address requires a bearer token. Provide one with `--auth-token` or `ASTRO_AUTH_TOKEN` (16–256 URL-safe characters), or let ASTRO generate one and print it to stderr at startup. Clients send `Authorization: Bearer <token>` or `X-Astro-Token`; browser WebSocket bootstrap uses `?token=` and the frontend stores the token in `sessionStorage` and strips it from the URL.
- **CSRF and browser hardening:** Mutating HTTP requests and WebSocket upgrades reject cross-origin `Origin` headers and cross-site `Sec-Fetch-Site` values. API responses include `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, and `Cache-Control: no-store`.
- **Single-use approval grants:** Mutating operations (file writes/create-only writes/deletes/renames/duplicates, uploads, OTA, library/core installs, serial/UDP connects, serial sends) require an approval grant bound to the exact operation, target, and canonical parameters. Grants expire after 120 seconds, are single-use, and are capped at 256 pending entries. The local UI requests grants transparently; remote clients request them via `POST /api/approvals` and send `X-Astro-Approval`.
- **MCP least privilege:** The stdio MCP server denies `write_sketch` and `upload_sketch` unless launched with `--mcp-allow-write` / `--mcp-allow-upload`. Writes are restricted to firmware source extensions and 2 MiB; requests are capped at 4 MiB; tool arguments and paths are validated. MCP compile/upload reject symlink/reparse-point `.astro_build` directories and keep build artifacts hidden from source read/write tools.
- **Workspace and toolchain bounds:** Workspace paths reject traversal, absolute paths, hidden components, Windows reserved names, and symlink/reparse-point escapes; containment is re-verified before/after mutations, final reads use no-follow opens, and Windows handle paths are checked. Reads/writes are capped at 2 MiB and writes are atomic. `arduino-cli` invocations use bounded stdout/stderr capture (2 MiB), timeouts, and process-tree cleanup (Windows Job Objects with `taskkill` fallback; Unix process groups).
- **No built-in TLS:** For untrusted networks, terminate TLS at a reverse proxy and keep the bearer token out of shared logs and browser history.

See [SECURITY.md](SECURITY.md) for the full threat model, limitations, and vulnerability reporting process, and [DEPLOYMENT_SECURITY.md](DEPLOYMENT_SECURITY.md) for TLS, rate-limiting, and persistent-approval recommendations.

---

## Validation Status & Known Limitations

- **Automated tests:** 179/179 passing (81 Rust: 25 unit + 56 integration; 98 Web unit tests), `cargo fmt --check`, `cargo clippy --all-targets --locked -- -D warnings`, `npm run build`, and `cargo build --release --locked` all pass in the validation environment.
- **Cross-platform verification:** Windows x86_64 (native) and Linux x86_64 (WSL Ubuntu 24.04, Rust 1.101.0, Node 22.24.0) passed formatting, clippy, Rust tests (Windows 81/81: 25 unit + 56 integration; Linux 80/80: 24 unit + 56 integration), web tests (98/98), production web build, and release build. Linux release smoke verified `/api/status`, USB doctor, symlink directory/file escape rejection, `.astro_build` symlink rejection, idle cancel, and frontend serving. macOS was not runtime-tested; macOS cross-compilation was blocked by the missing macOS C toolchain/SDK.
- **Hardware validation:** **BLOCKED for physical tests** — no supported physical board or USB-serial adapter was detected (the only serial port, `COM3`, is Intel AMT SOL). A local isolated `arduino-cli` 1.6.1 + `arduino:avr` 1.8.8 toolchain compiled the validation sketch for Arduino Uno R3, Nano, and Mega 2560 (PASS), but upload, serial, telemetry, reconnection, and physical behavior remain BLOCKED; ESP32/ESP32-S3/Teensy/RP2040/STM32 toolchains were not installed. See [HARDWARE_VALIDATION.md](HARDWARE_VALIDATION.md) for the board matrix, exact commands, and required procedure.
- **Dependency audit:** `cargo audit` (0.23.0, 1,691 advisories) reports 0 vulnerabilities and 0 warnings across 223 Rust dependencies; yanked `serde`/`serde_core`/`serde_derive` 1.0.229 and `pin-project-lite` 0.2.17 were updated to non-yanked versions. `npm audit` reports 0 vulnerabilities across 92 web dependencies. `cargo deny` 0.22.3 with `deny.toml` reports advisories, bans, licenses, and sources OK (0 errors; duplicate-version warnings only).
- **Process cleanup:** Timed-out or cancelled `arduino-cli` commands terminate the process tree (Windows Job Objects with `taskkill /T /F` fallback; Unix process groups) and reap the direct child. Windows fallback failures are reported. Linux process-group cleanup was runtime-tested in WSL Ubuntu 24.04; macOS process-group cleanup was not runtime-tested.
- **Workspace TOCTOU:** Symlink/reparse-point rejection, canonical containment, no-follow final opens, and Windows handle-path verification are implemented, but path-based rename/delete/link operations retain a residual check-to-use window against a concurrent local attacker; this is not an `openat2`/capability sandbox.
- **Live build output streaming:** Deferred; builds return bounded 2 MiB stdout/stderr in the final structured result, with cancellation available while running. Streaming would require a new authenticated build-event WebSocket contract and backpressure/cleanup integration; current buffering is bounded and does not lose the final result.
- **Approval state:** Grants are held in memory only and are lost on restart; there is no rate limiting or built-in TLS.
- **Release checklist:** See [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md) for the current PASS/FAIL/BLOCKED/NOT TESTED status.

---

## Telemetry Wire Protocol & Examples

ASTRO ingests live telemetry over **USB Serial** or **UDP** in three formats:
1. **Binary COBS + CRC-16** (1 kHz high-rate IMU quaternion + multi-channel float stream) — see `examples/arduino_cobs.ino` and `examples/python_udp_sender.py`.
2. **Key-Value Text** (`pitch:12.4 roll:-1.2 pwm:180`).
3. **CSV Text** (`12.4,-1.2,180`).

---

## Project Structure

```text
astro/
├── src/                  # Rust backend (axum server, serial/UDP ingest, simulator, MCP, toolchain, diagnostics, security)
├── tests/                # Rust integration test suite (56 tests; plus 25 unit tests in src/)
├── sketches/             # Starter robotics sketches (BLDC PID, ESP32 3D IMU, Diff-Drive)
├── examples/             # COBS Arduino firmware & Python UDP telemetry sender
├── HARDWARE_VALIDATION.md
├── RELEASE_CHECKLIST.md
└── web/
    ├── index.html        # Application shell
    ├── vite.config.ts    # Code-split production build config
    ├── src/
    │   ├── *_intel.ts    # Pure, zero-DOM TypeScript engines (code, lib, pinout, ai)
    │   ├── security_client.ts # Token, approval, and API error helpers
    │   ├── *.ts          # Interactive workstation views & 3D renderers
    │   └── *.css         # Obsidian Glass design system
    └── tests/            # 98 Node unit tests covering all pure engines & parsers
```

---

## Contributing, Security & Changelog

- Read [CONTRIBUTING.md](CONTRIBUTING.md) for development setup, architecture guidelines, and PR checklists.
- Read [SECURITY.md](SECURITY.md) for security architecture details and vulnerability reporting.
- Read [CHANGELOG.md](CHANGELOG.md) for full release notes.
- Read [HARDWARE_VALIDATION.md](HARDWARE_VALIDATION.md) for physical board validation status.
- Read [DEPLOYMENT_SECURITY.md](DEPLOYMENT_SECURITY.md) for TLS, rate-limiting, and approval-storage recommendations.
- Read [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md) for release readiness checks.
- Community interactions follow [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).

## License

MIT — see [LICENSE](LICENSE).
