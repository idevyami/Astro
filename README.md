# ASTRO — Robotics Embedded IDE & Telemetry Studio

**Version:** `1.0.0` | **License:** MIT | **Tests:** 135/135 Passing (42 Rust + 93 Web) | **Artifact:** Single Rust Binary (~9.2 MB)

ASTRO is an open-source, robotics-first Embedded IDE, 72-part Circuit Lab, 1 kHz Telemetry Oscilloscope, 3D PCB Pinout Explorer, and Autonomous AI Copilot for **ESP32, ESP32-S3, Teensy 4.1, RP2040 Pico, STM32 Blue Pill, and Arduino (Uno/Nano/Mega)** — packaged into a single, zero-dependency Rust executable.

It replaces fragmented embedded workflows (Arduino IDE, external serial plotters, static pinout PDFs, breadboard simulators, crash backtrace scripts, library manifests, and detached AI chat windows) with one fast, keyboard-driven **Obsidian Glass** engineering workspace.

---

## Why ASTRO?

| Capability | ASTRO v1.0.0 | Arduino IDE 2 | PlatformIO | Wokwi |
| :--- | :--- | :--- | :--- | :--- |
| Single Lightweight Binary | Yes (~9.2 MB Rust) | Electron (~500 MB) | VS Code + Python | Cloud Web App |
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
- **28 embedded engineering calculators** (Resistor 4-band & SMD, RC Filter, IPC-2221 Trace Width, MOSFET Tj, Buck Inductor, CAN Bus Load, Diff-Drive Kinematics, LiPo Sag, Deep-Sleep Battery, etc.) and **128-cell I2C Address Registry & Conflict Checker**.

### 6. Library Manager Pro (`LIBS`)
- 5-tab workstation with **37 curated robotics libraries**, multi-layer bus/MCU/status filters, and SemVer version pinning, rollback, and `UPDATE ALL SAFE`.
- Comment-aware `#include` sketch scanner detecting missing libraries, transitive dependencies (`Adafruit_BusIO`, `Adafruit_Sensor`), library conflicts (`Servo.h` vs `ESP32Servo.h`), ESP32 Core v3 issues, and unused libraries.
- **6 one-click robotics bundles** and standard manifest export/import: `platformio.ini`, `sketch.yaml`, `idf_component.yml`, and `astro-libs.lock.json`.

### 7. 3D Pins Pro v2 (`3D PINS`)
- 8 interactive 3D/2D PCB boards (`ESP32`, `ESP32-S3`, `Teensy 4.1`, `RP2040 Pico`, `STM32 Blue Pill`, `Uno`, `Nano`, `Mega`) with 3D Floating Callout Sprites, 3D Bus Arcs, Exploded View, and X-Ray mode.
- Comment-aware sketch pin scanner, electrical hazard detector, 5 auto-adapting robotics stack templates, **Cross-MCU Pin Plan Migration Assistant**, Timer/PWM & Power Headroom audit, and **Printable Vector SVG Pinout Sheet**.

### 8. AI Copilot Pro v5 (`AI`) & Built-in MCP Server (`--mcp`)
- Universal BYOK engine (Gemini, OpenAI, Anthropic Claude, DeepSeek, OpenRouter, Ollama / LM Studio) with Persian & English voice control and `/` slash + `@` context mention autocomplete.
- **Pre-Flight AI Code Safety Gate + 1-Click `AUTO-FIX SAFE`:** Audits AI-proposed C++ before applying to the MCU and deterministically repairs `<Servo.h>` on ESP32, unbounded `while (!Serial);`, and unsafe `sprintf`/`strcpy`.
- **Inline LCS `DIFF VS SKETCH`**, inline **`+ INSTALL <Lib>`** header detector, **1-Click Offline Hardware Triage** (0 API key), **Granular Per-Tool Permission Matrix (`AUTO | ASK | BLOCK`)**, **6 Community Robotics Skill Packs**, **Deterministic Context Compaction**, **Session Fork/Pin/JSON Export**, and live **Agent Execution Audit Trail**.
- **Built-in JSON-RPC 2.0 MCP Server (`astro --mcp`)** exposing 13 robotics tools (`list_sketches`, `read_sketch`, `write_sketch`, `list_hardware`, `compile_sketch`, `upload_sketch`, `list_robotics_libraries`, `install_library`, `usb_doctor`, `analyze_crash_log`, `lint_sketch`, `pid_autotune_calc`, `get_board_pinout`).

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

### 2. Run Rust Tests & Compile Single-Binary Release
```bash
cargo test
cargo build --release
```

### 3. Launch ASTRO IDE
```bash
# Linux / macOS
./target/release/astro --open

# Windows (PowerShell)
.\target\release\astro.exe --open
```

### 4. CLI Modes
```bash
# Run as an MCP Server for Cursor / Claude Desktop / Antigravity
./target/release/astro --mcp --workspace sketches

# Run the 1M-packet COBS/CRC wire protocol benchmark
./target/release/astro --bench

# Custom port and workspace directory
./target/release/astro --port 8765 --workspace sketches --open
```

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
├── src/                  # Rust backend (axum server, serial/UDP ingest, simulator, MCP, toolchain, diagnostics)
├── tests/                # Rust integration test suite (39 tests + 3 unit tests)
├── sketches/             # Starter robotics sketches (BLDC PID, ESP32 3D IMU, Diff-Drive)
├── examples/             # COBS Arduino firmware & Python UDP telemetry sender
└── web/
    ├── index.html        # Application shell
    ├── vite.config.ts    # Code-split production build config
    ├── src/
    │   ├── *_intel.ts    # Pure, zero-DOM TypeScript engines (code, lib, pinout, ai)
    │   ├── *.ts          # Interactive workstation views & 3D renderers
    │   └── *.css         # Obsidian Glass design system
    └── tests/            # 93 Node unit tests covering all pure engines & parsers
```

---

## Contributing, Security & Changelog

- Read [CONTRIBUTING.md](CONTRIBUTING.md) for development setup, architecture guidelines, and PR checklists.
- Read [SECURITY.md](SECURITY.md) for security architecture details and vulnerability reporting.
- Read [CHANGELOG.md](CHANGELOG.md) for full release notes.
- Community interactions follow [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).

## License

MIT — see [LICENSE](LICENSE).
