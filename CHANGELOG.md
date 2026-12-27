# Changelog

All notable changes to **ASTRO** are documented in this file.
The format follows Keep a Changelog and Semantic Versioning.

## [Unreleased]

Production-hardening pass on top of the 1.0.0 Gold Master tree. No release has
been published from this working tree.

### Security
- **Process-tree lifecycle:** Added `src/process_tree.rs` with Windows Job
  Objects (`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`, `TerminateJobObject`, and a
  `taskkill /T /F` fallback) and Unix process groups (`SIGKILL`). Timeout,
  cancellation, wait failure, and future drop now terminate descendants and
  reap the direct child; cleanup failures are reported in the result instead of
  being treated as success. Added deterministic tests for direct children,
  descendants, timeout cleanup, cancellation races, already-finished children,
  repeated cancellation, failed job termination, and recovery after cancel.
- **Workspace containment hardening:** Re-verifies containment before/after
  mutations, rejects workspace-root replacement, opens final files with
  no-follow semantics, verifies Windows handle final paths, and uses
  hard-link-then-unlink for conflict-safe file renames. Directory renames and
  fallback file renames now use platform no-replace primitives
  (`renameat2(RENAME_NOREPLACE)` on Linux, `renamex_np(RENAME_EXCL)` on macOS,
  `MoveFileExW` without replace on Windows), with in-process renames serialized.
  Added adversarial tests for symlink/junction escapes, nested links,
  parent/root replacement, existing target conflicts, concurrent
  create/duplicate/file-rename/directory-rename races, and temporary-file
  cleanup. Residual path-based TOCTOU risk is documented in `SECURITY.md`.
- **MCP build artifact safety:** MCP compile/upload resolve sketch files through
  `WorkspaceManager::resolve_sketch_dir`; `.astro_build` is rejected if it is a
  symlink/reparse point or escapes the sketch directory, ELF discovery ignores
  symlinks, and build-memory metadata is not written through symlinks. Added
  MCP regression tests for junctioned `.astro_build` and hidden artifact paths.
- **Device-aware USB diagnostics:** `usb_doctor` now emits structured
  `interface_kind`, `flash_verdict` (`candidate`/`uncertain`/`do_not_flash`),
  `safety_notes`, and report-level candidate/uncertain/do_not_flash port lists.
  Classification uses USB VID/PID and device metadata, never a hardcoded COM
  name; Intel AMT SOL, Bluetooth, PCI, legacy/virtual, and unknown ports are
  marked `do_not_flash`, and `candidate` still requires user confirmation.
- **HTTP/WebSocket authentication:** Non-loopback binds require a bearer token
  (`--auth-token` or `ASTRO_AUTH_TOKEN`, 16–256 URL-safe characters); if omitted,
  ASTRO generates a random token and prints it to stderr. Loopback binds can
  also enable auth. Tokens are compared in constant time and are never written
  to the tracing log.
- **Browser hardening:** Loopback `Host` allowlist blocks DNS rebinding;
  mutating requests and WebSocket upgrades reject cross-origin `Origin` and
  cross-site `Sec-Fetch-Site` headers; API responses add `nosniff`,
  `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, and `no-store`.
- **Single-use approval grants:** Mutating endpoints (file write/create-only/
  delete/rename/duplicate, upload, OTA, library/core install, serial/UDP connect,
  serial send) require an `X-Astro-Approval` grant requested via
  `POST /api/approvals`. Grants are bound
  to operation, target, and canonical parameter digest, expire after 120
  seconds, are single-use, and are capped at 256 pending entries.
- **MCP least privilege:** `write_sketch` and `upload_sketch` are denied by
  default and require `--mcp-allow-write` / `--mcp-allow-upload`. Writes are
  limited to firmware source extensions and 2 MiB; MCP lines are capped at
  4 MiB; crash logs at 2 MiB; arguments, paths, FQBNs, ports, board IDs, PID
  profiles, and I2C inputs are validated.
- **Workspace hardening:** Canonical root containment, rejection of traversal,
  absolute paths, hidden components, Windows reserved names, NTFS ADS, and
  symlink/reparse-point escapes; 2 MiB read/write caps; atomic temp-file writes;
  bounded directory walks; workspace-root delete protection. Create-only writes,
  duplicates, and renames refuse existing targets with HTTP 409 and preserve
  both source and target on conflict.
- **Toolchain hardening:** Bounded `arduino-cli` stdout/stderr capture (2 MiB),
  timeouts and user cancellation with kill-and-wait cleanup, `kill_on_drop`,
  tightened FQBN/core/library/ZIP/serial/OTA validators, and cached CLI/port
  detection. Custom Git/ZIP library installs set
  `ARDUINO_LIBRARY_ENABLE_UNSAFE_INSTALL=true` only for the approved child
  process; board core installs add official board-manager URLs for ESP32,
  Teensy, RP2040 Pico, and STM32.
- **AI hardening:** Model name and API key validation; custom base URLs reject
  embedded credentials and cloud metadata endpoints; mutating agent actions are
  flagged for approval; system prompt warns against instructions embedded in
  untrusted serial/sketch context.
- **WebSocket/API limits:** 64 KiB WebSocket message/frame caps on both
  telemetry and console sockets, allowlisted console commands, raw serial writes
  rejected over WebSocket, serial line/hex validation, and a 2 MiB diagnostics
  log cap.
- **MCP schema accuracy:** corrected MCP tool descriptions for supported boards,
  firmware source extensions, and PID auto-tune parameter names/aliases so
  schemas match dispatch behavior.
- **AI metadata protection:** expanded base-URL blocking to link-local IPv4/IPv6,
  Alibaba Cloud metadata (100.100.100.200), AWS IPv6 metadata (fd00:ec2::254),
  and common cloud metadata hostnames.

### Reliability
- Fixed mixed serial framing so printable/ANSI log lines and COBS binary frames
  can share a port without corrupting each other.
- Added `SendRawBytes` transport command support for demo, UDP, and serial
  transports, and `Drop` cleanup for `TransportController`.
- Added SIGTERM handling on Unix, WebSocket close/ping handling, structured
  `error_kind` in build results, and consistent workspace error status mapping.
- Frontend now bootstraps auth tokens from the URL into `sessionStorage`,
  strips the token from the address bar, attaches auth headers to API and
  WebSocket requests, requests approval grants for mutating actions, and rolls
  back editor state if a save fails. Build and OTA flash now abort if a dirty
  file cannot be saved, avoiding compilation/flashing of stale code.
- Fixed a cross-platform Clippy `needless_bool` warning in the workspace
  symlink/reparse-point check so Linux and macOS CI pass with `-D warnings`.
- Failed `replace_sketch` agent saves now restore the originating tab's content
  and dirty state (not only the visible editor), so rejected code cannot
  reappear after switching tabs.
- Telemetry CSV export now fetches `/api/export.csv` through the authenticated
  fetch wrapper and downloads a blob, so authenticated sessions can export CSV.
- Local ZIP library paths may contain spaces while still rejecting control
  characters and leading `-`; git URLs still reject whitespace.
- Corrected reverse-proxy guidance for the loopback Host allowlist (use a
  private-interface bind with `--auth-token` for public hostnames).
- Workspace rename, duplicate, and new-file creation are now conflict-safe:
  existing targets return HTTP 409 and are never overwritten; rename is a single
  atomic filesystem operation instead of write-then-delete.
- Added cancellation for active compile, upload, OTA, and install operations via
  `POST /api/build/cancel` and a Build dock CANCEL control; cancelled results
  report `error_kind: "cancelled"`. Build start and cancel requests are
  serialized so a cancel arriving immediately after a build starts cannot be
  overwritten by the start path's flag reset.
- Fixed `/api/status` holding the telemetry store lock across `arduino-cli`
  detection, which could stall ingest/simulator frames during status requests.
- `dropped_frames` now counts WebSocket backpressure/recording-cap drops instead
  of always reporting 0.
- Unknown `/api/*` and `/ws/*` paths now return HTTP 404 instead of serving the
  SPA shell with HTTP 200.
- Toolchain Manager now lists and installs RP2040 Pico and STM32 cores with
  automatic board-manager URLs; custom Git/ZIP library installs no longer fail
  with the default `arduino-cli` unsafe-install setting.
- AI code replacement, Circuit Lab code apply, Composer replace, and the I2C
  scanner agent action now synchronize the active tab's content and dirty state,
  preventing silent loss when switching tabs before saving.
- **Cancellation UX:** Toolchain core installs, library installs, batch
  update/install loops, and the custom Git/ZIP library modal now expose cancel
  controls wired to `POST /api/build/cancel`; cancelled results are surfaced as
  info toasts and stop remaining batch work. The Build dock cancel control now
  shares the same helper.
- **Board metadata centralization:** Added `web/src/boards.json` as the canonical
  board catalog. Rust `supported_boards()` deserializes it, and frontend home
  tiles, workbench board options, and library memory budgets derive from it.
  Added Rust and Web consistency tests against pinout metadata and board IDs.
- **Live build output streaming:** Deferred in this pass; builds retain bounded
  stdout/stderr capture, cancellation, and final structured results. A live
  streaming protocol would require threading a broadcast channel through all
  toolchain wrappers and a new WebSocket event contract.

### Testing
- **179/179 automated tests passing** (81 Rust: 25 unit + 56 integration; 98 Web
  unit tests). Added coverage for approval binding/single-use/TTL, auth and
  Host/Origin/security headers, workspace atomic writes/symlink/limits,
  conflict-safe create/duplicate/rename, concurrent workspace races, process-tree
  direct/descendant/timeout/cancellation cleanup, MCP build-artifact
  containment, device-aware USB diagnostics, build cancellation and dropped-frame
  accounting, unknown API/WS 404s, board-core catalog coverage, shared board
  catalog consistency, mixed serial framing, MCP policy/validation, AI
  validators/approval flags, security client helpers, and MCP catalog alignment.
- **Linux host verification (WSL Ubuntu 24.04, Rust 1.101.0, Node 22.24.0):**
  `cargo fmt --all -- --check`, `cargo clippy --all-targets --locked -- -D warnings`,
  `cargo test --all-targets --locked` (80/80: 24 unit + 56 integration),
  `npm test` (98/98), `npm run build`, and `cargo build --release --locked` all
  passed. Linux release smoke verified `/api/status`, USB doctor, symlink
  directory/file escape rejection, `.astro_build` symlink rejection, idle
  cancel, and frontend serving. macOS was not runtime-tested; macOS
  cross-compilation was blocked by the missing macOS C toolchain/SDK.
- **Host-side compilation validation:** `arduino-cli` 1.6.1 with
  `arduino:avr` 1.8.8 compiled `bldc_pid_controller.ino` for Arduino Uno R3,
  Nano, and Mega 2560, plus `examples/arduino_cobs.ino` for Uno (all PASS).
  Physical upload/serial/telemetry tests remain BLOCKED (no board attached).

### Release Engineering
- Unignored `Cargo.lock` (removed from `.gitignore`) so it can be committed,
  and switched CI/release commands to `--locked`.
- Added `esbuild` as an explicit web devDependency.
- Release workflow now installs `rustfmt`/`clippy`, checks formatting on Linux,
  runs clippy/tests/release build with `--locked`, and generates SHA-256
  checksums for packaged artifacts.
- CI now has least-privilege `contents: read` permissions, job timeouts, and a
  dedicated `security-audit` job that installs `cargo-audit` 0.23.0 and audits
  `Cargo.lock`, then installs `cargo-deny` 0.22.3 and runs `cargo deny check`
  against the new minimal `deny.toml` (advisories, license allowlist, crates.io
  source restriction, duplicate-version warnings).
- CI and release workflows install `libudev-dev` and `pkg-config` on Linux so
  `serialport`/`libudev-sys` builds on Ubuntu runners.
- CI `security-audit` now also runs `npm audit --package-lock-only --audit-level=high`.
  The release workflow uploads per-platform artifacts from matrix jobs and
  publishes them from a single least-privilege `publish-release` job, avoiding
  missing-file globs and concurrent release creation.
- Updated yanked `serde`/`serde_core`/`serde_derive` 1.0.229 and
  `pin-project-lite` 0.2.17 to non-yanked versions; `cargo audit` reports 0
  vulnerabilities and 0 warnings across 223 Rust dependencies.

### Documentation
- Updated `README.md`, `SECURITY.md`, `CHANGELOG.md`, `CONTRIBUTING.md`,
  `HARDWARE_VALIDATION.md`, and `RELEASE_CHECKLIST.md` for auth, approvals,
  conflict-safe file operations, build cancellation, toolchain core coverage,
  test counts, binary size, and limitations.
- Added `HARDWARE_VALIDATION.md` (board matrix, exact commands, safety and
  evidence guidance; all physical checks NOT TESTED/BLOCKED), `DEPLOYMENT_SECURITY.md`
  (TLS, rate-limiting, and persistent-approval recommendations), and
  `RELEASE_CHECKLIST.md`.

### Known Limitations / Not Run
- Physical hardware validation was **NOT RUN** (no supported boards or
  USB-serial adapters attached; only Intel AMT SOL `COM3` is present). A local
  isolated `arduino-cli` 1.6.1 + `arduino:avr` 1.8.8 toolchain compiled the
  validation sketch for Arduino Uno R3, Nano, and Mega 2560 (PASS), but upload,
  serial, telemetry, reconnection, and physical behavior remain BLOCKED for all
  boards; ESP32/ESP32-S3/Teensy/RP2040/STM32 toolchains were not installed.
- `cargo audit` 0.23.0 reports 0 vulnerabilities and 0 warnings across 223 Rust dependencies; yanked `serde`/`serde_core`/`serde_derive` 1.0.229 and `pin-project-lite` 0.2.17 were updated to non-yanked versions. `npm audit` reports 0 vulnerabilities across 92 web dependencies. `cargo deny` 0.22.3 with `deny.toml` reports advisories, bans, licenses, and sources OK (0 errors; duplicate-version warnings only).
- Process-tree cleanup terminates descendants and reaps the direct child on
  timeout, cancellation, wait failure, and future drop; Windows fallback
  failures are reported. Linux process-group cleanup was runtime-tested in WSL
  Ubuntu 24.04; macOS process-group cleanup was not runtime-tested.
- Workspace symlink/TOCTOU protection is best-effort, not `openat2`-equivalent;
  path-based rename/delete/link operations retain a residual check-to-use window.
- No built-in TLS, rate limiting, persistent approvals, or OS sandbox.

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
