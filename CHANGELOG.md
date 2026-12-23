# Changelog

All notable changes to **ASTRO** are documented in this file.
The format follows Keep a Changelog and Semantic Versioning.

## [1.0.0] - 2026-12-23

First Gold Master single-binary release of ASTRO — Robotics Embedded IDE & Telemetry Studio.

### Added
- **Home Mission Control Hub (`HOME`):** System Capability KPI strip, 7 workstation launch tiles with inline SVG icons, 8 interactive 3D board selectors, starter robotics sketches, live transport/`arduino-cli` indicators, and keyboard shortcut strip.
- **Code IDE Pro v2 (`CODE` & `SPLIT`):** Symbol Outline, Breadcrumb scope resolver, Snippets, Find/Replace, Folding, Minimap, Zen Mode, FreeRTOS/WDT/`sprintf`/ESP32 Core v3 Static Safety Linter with Fix All Safe, GCC Error Parser with Flash/RAM delta history, Serial Monitor Pro v2 (ANSI SGR, Freeze, HEX RX/TX, Plotter auto-detect, ESP32 Panic Banner), Bitwise & Register Lab, and ESP32 Partition Table Fit Analyzer.
- **Scope & Split Pro (`SCOPE` & `SPLIT`):** 1 kHz WebSocket Oscilloscope, RMS/P2P Channel Stats, Math Channel (`ERR`, `d/dt`, `ABS`), A/B Cursors, CSV Diff Overlay, Windowed FFT + Biquad Notch C++ codegen, Real-Time PID & Resonance Diagnostic Advisor, and 6 live 3D robotics rigs with custom `.stl`/`.obj` chassis loader.
- **Circuit Lab v10 (`LAB`):** 72 interactive hardware parts, 18 robotics presets, FLIR Thermal Heatmap, Live Pin Voltage Map (`V-MAP`), DMM Differential Probe, Virtual I2C Scanner, Hardware Fault Injection, Auto-Wire All, Auto-Fix ERC, Net Tracer, Wiring Netlist, `.vcd` logic export, and BOM export.
- **Hardware Parts Studio Pro v2 (`PARTS`):** 5-tab Obsidian Glass workstation, global target MCU sync, 30 hardware modules with vector PCB SVGs, 22-module Stack Composer with USB power bar and conflict auto-fix, 28 embedded engineering calculators, 128-cell I2C Address Registry & Conflict Checker, and 6-board MCU Pinouts tab.
- **Library Manager Pro (`LIBS`):** 5-tab workstation with 37 curated robotics libraries, multi-layer filters, SemVer pinning/rollback/safe-update, comment-aware `#include` sketch scanner, transitive dependency & conflict auditing, 6 one-click robotics bundles, and `platformio.ini`, `sketch.yaml`, `idf_component.yml`, and `astro-libs.lock.json` export/import.
- **3D Pins Pro v2 (`3D PINS`):** 8 interactive 3D boards, 3D Floating Callout Sprites, 3D Bus Arcs, Exploded View & X-Ray, comment-aware sketch pin scanner, 5 auto-adapting robotics stack templates, Cross-MCU Migration Assistant, Timer/PWM & Power Headroom audit, and Printable Vector SVG Pinout Sheet.
- **AI Copilot Pro v5 (`AI`) & MCP Server (`--mcp`):** Multi-provider BYOK engine (Gemini, OpenAI, Claude, DeepSeek, OpenRouter, Ollama/LM Studio), Persian/English voice commands, `/` slash & `@` mention autocomplete, Offline Hardware Triage, Pre-Flight AI Code Safety Gate + 1-click `AUTO-FIX SAFE`, inline LCS `DIFF VS SKETCH`, inline `+ INSTALL <Lib>` detector, Granular Per-Tool Permission Matrix (`AUTO | ASK | BLOCK`), 6 Community Robotics Skill Packs, deterministic Context Compaction, Session Fork/Pin/JSON Export, live Agent Execution Audit Trail, and 13 MCP JSON-RPC 2.0 tools.

### Quality & Build
- **135/135 automated tests passing** (42 Rust backend tests + 93 TypeScript frontend unit tests).
- **Zero compiler warnings** across `tsc --noEmit`, `vite build` (6 balanced chunks under 550 kB), and `cargo build --release`.
- **Global zero-emoji UI policy** (`GLOBAL_EMOJI_HITS=0`) with unified Obsidian Glass design system.
