# Release Checklist — ASTRO v1.0.0

**Checklist date:** 2026-12-26
**Repository:** `idevyami/Astro` (public)
**Base commit:** `c6846150aa5ce7545d66506ed9cace60817ed3c1` ("Release ASTRO v1.0.0 Gold Master")
**Branch:** `release/astro-hardening-closure`
**Target commit:** `01df987e78cffd7d03e5cb31b361304b4e00c6b3` (validated code/config/docs commit)
**Validated branch head:** `185061162b6818531d99391e0831cd51658b7ca4` (CI run `51876846788` passed; this checklist update commit is documentation-only)
**Pull request:** https://github.com/idevyami/Astro/pull/1
**Latest CI run:** https://github.com/idevyami/Astro/actions/runs/51876846788 — all jobs passed on `185061162b6818531d99391e0831cd51658b7ca4`; prior runs `51873744597` on `fb351713c970b8e222d7be1d0588cb91444d01e0` and `51871194515` on `01df987e78cffd7d03e5cb31b361304b4e00c6b3` also passed
**Environment:** Windows x86_64 (DESKTOP-14C4O82), Rust 1.100.1, Node 24.11.1, npm 11.6.2, `arduino-cli` 1.6.1 (local isolated install), `arduino:avr` 1.8.8, no supported MCU board attached.

> **Post-merge hardening update (`feat/product-completion`):** The checklist below records the validated PR #1 release-hardening branch. A subsequent hardening pass on `feat/product-completion` (based on `20afc14`; `origin/main` was at `83fa83e` during verification) added process-tree cleanup, workspace containment hardening, conflict-safe directory renames, MCP build-artifact safety, device-aware USB diagnostics, cancellation UX, build start/cancel serialization, and centralized board metadata. Current validation: Windows 179/179 tests (81 Rust: 25 unit + 56 integration; 98 Web) and Linux WSL Ubuntu 24.04 178/178 tests (80 Rust: 24 unit + 56 integration; 98 Web); `cargo fmt --all -- --check`, `cargo clippy --all-targets --locked -- -D warnings`, `npm run build`, and `cargo build --release --locked` pass on both Windows and Linux. Release binaries: Windows `target/release/astro.exe` = 10,165,760 bytes (9.69 MiB / 10.17 MB); Linux `/root/astro-linux-target/release/astro` = 9,208,200 bytes (8.78 MiB / 9.21 MB), both reporting `astro 1.0.0`. Windows runtime smoke passed for `/api/status`, USB doctor (`COM3` -> `do_not_flash`), workspace junction escape rejection, `.astro_build` junction rejection, conflict-safe file operations, live build cancellation, and post-cancel compile recovery. Linux runtime smoke passed for `/api/status`, `/api/usb/doctor` (`no_ports`), symlink directory/file escape rejection, `.astro_build` symlink rejection, idle cancel, and frontend serving. `cargo audit` 0 vulnerabilities, `cargo deny --offline check all` 0 errors (duplicate-version warnings only), and `npm audit --audit-level=high` 0 vulnerabilities. CI now runs `npm audit` in `security-audit`; the release workflow uploads matrix artifacts and publishes from a single least-privilege job (YAML validated, not executed in CI in this pass). macOS was not runtime-tested; cross-compilation was blocked by the missing macOS C toolchain/SDK. Physical hardware validation remains BLOCKED; see `HARDWARE_VALIDATION.md`. The PR #1 evidence below is retained as historical record.

## Status Legend

- **PASS** — Executed with captured evidence in this environment.
- **FAIL** — Executed and failed.
- **BLOCKED** — Could not execute because a prerequisite (toolchain, board, driver, or permission) was missing.
- **NOT TESTED** — Not executed yet (for example, deployment or publishing).
- **NOT APPLICABLE** — Not required for this release or intentionally out of scope.

## 1. Code Quality and Build

| Check | Command | Status | Evidence |
| :--- | :--- | :--- | :--- |
| Rust formatting | `cargo fmt --all -- --check` | PASS | Clean exit |
| Rust check | `cargo check --locked` | PASS | Finished dev profile |
| Rust lint | `cargo clippy --all-targets --locked -- -D warnings` | PASS | Clean exit |
| Rust tests | `cargo test --all-targets --locked` | PASS | 63 passed (14 unit + 49 integration) |
| Web unit tests | `cd web && npm test` | PASS | 96 passed |
| Web production build | `cd web && npm run build` | PASS | `tsc --noEmit && vite build` succeeded |
| Release build | `cargo build --release --locked` | PASS | `target/release/astro.exe` = 10,054,144 bytes (9.59 MiB / 10.05 MB) |
| Release binary version | `./target/release/astro.exe --version` | PASS | `astro 1.0.0` |
| Version consistency | `Cargo.toml`, `web/package.json`, `web/package-lock.json`, binary, MCP `serverInfo` | PASS | All report `1.0.0` |
| Workflow YAML syntax | Python `yaml.safe_load` on CI and Release workflows | PASS | Both parsed cleanly |
| Rust dependency audit | `cargo audit` (0.23.0) | PASS | 1,691 advisories, 223 dependencies: 0 vulnerabilities, 0 warnings |
| Rust dependency policy | `cargo deny check` (0.22.3, `deny.toml`) | PASS | advisories, bans, licenses, sources OK; 0 errors; duplicate-version warnings only |
| Web dependency audit | `cd web && npm audit` | PASS | 0 vulnerabilities across 92 dependencies |

## 2. Runtime Smoke Tests (Release Binary)

| Check | Status | Evidence |
| :--- | :--- | :--- |
| Wire protocol benchmark | PASS | `--bench`: 1,000,000 packets in 0.660 s; 1,515,331 packets/sec; 75.15 MiB/sec |
| Serial port enumeration | PASS | `--list-ports`: `COM3` (Intel AMT SOL, not an MCU) |
| Loopback startup and `/api/status` | PASS | HTTP 200; simulator 1000 Hz; 8 boards; security headers present |
| Loopback `Host` allowlist | PASS | `Host: evil.example` -> HTTP 403 `invalid_host` |
| Cross-origin mutation rejection | PASS | `Origin: http://evil.example` on `POST /api/approvals` -> HTTP 403 `invalid_origin` |
| Approval grant request | PASS | `POST /api/approvals` -> HTTP 200 with `approval_id`, `token`, `expires_in_ms: 120000` |
| Auth required (no token) | PASS | `GET /api/status` -> HTTP 401 with `WWW-Authenticate: Bearer realm="astro"` |
| Auth via `Authorization: Bearer` | PASS | HTTP 200 |
| Auth via `X-Astro-Token` | PASS | HTTP 200 |
| Auth via `?token=` query | PASS | HTTP 200 |
| Approval enforcement | PASS | `POST /api/file` without grant -> HTTP 403 `approval_required`; with grant -> HTTP 200; reused grant -> HTTP 403 `approval_invalid` |
| Conflict-safe file operations | PASS | Runtime rename/duplicate/create-only conflicts -> HTTP 409 with source and target preserved; integration tests |
| Build cancellation | PASS | Live AVR compile cancelled via `POST /api/build/cancel` (`error_kind: cancelled`); subsequent compile succeeded |
| Unknown API/WS paths | PASS | Runtime `GET /api/does-not-exist` and `/ws/does-not-exist` -> HTTP 404 |
| Toolchain core catalog | PASS | `/api/toolchain/cores` returned ESP32, AVR, Teensy, RP2040, STM32; AVR marked installed |
| Custom library install env override | PASS | Runtime missing ZIP failed with file-not-found, not `disabled by default` |
| AVR compile through server | PASS | `blink.ino` for `arduino:avr:uno` compiled successfully in 4,475 ms |
| Non-loopback bind auto-token | PASS | `--host 0.0.0.0` printed generated 64-char token to stderr; no token -> HTTP 401; generated token -> HTTP 200 |
| Invalid auth token | PASS | `--auth-token short` -> exit 2 with validation message |
| Invalid bind host | PASS | `--host not-an-ip` -> exit 2 with validation message |
| MCP `initialize` | PASS | `protocolVersion: 2024-11-05`, `serverInfo.name: astro-robotics-ide`, version `1.0.0` |
| MCP `tools/list` | PASS | 13 tools: `list_sketches`, `read_sketch`, `write_sketch`, `list_hardware`, `compile_sketch`, `upload_sketch`, `list_robotics_libraries`, `usb_doctor`, `analyze_crash_log`, `lint_sketch`, `detect_missing_libraries`, `pid_autotune_calc`, `i2c_pullup_calc` |
| MCP default write denial | PASS | `write_sketch` without `--mcp-allow-write` -> `isError: true`, disabled message |
| MCP default upload denial | PASS | `upload_sketch` without `--mcp-allow-upload` -> `isError: true`, disabled message |
| MCP opt-in write | PASS | `--mcp-allow-write` saved `mcp.ino` |
| MCP argument validation | PASS | Non-object arguments and missing `serial_log` rejected with `isError: true` |
| Embedded frontend assets | PASS | Served `/` with `btn-build-cancel` and `index-BaDUz4Ah.js`; served asset SHA-256 matches `web/dist` (`index-BaDUz4Ah.js` `ebd928a7…`, `circuit-lab-HMz8KpV-.js` `0057dc3b…`) |
| Windows release packaging | PASS | `astro-windows-x86_64.zip` + SHA-256; extracted binary reports `astro 1.0.0` |
| Unix tar packaging command | PASS | `tar -czf` simulation with `astro.exe`, `README.md`, `LICENSE`; checksum and extraction verified |
| Release workflow execution | NOT TESTED | No tag pushed and no release published |
| Linux/macOS release binaries | NOT TESTED | Release workflow not executed; only Windows binary built locally |

## 3. Security Review

| Control | Status | Evidence |
| :--- | :--- | :--- |
| Loopback default and Host allowlist | PASS | Middleware + runtime 403 test |
| Bearer auth for non-loopback and optional loopback | PASS | Runtime 401/200 tests; unit/integration tests |
| Constant-time token comparison | PASS | `constant_time_eq` in `src/security.rs` |
| CSRF `Origin` / `Sec-Fetch-Site` checks | PASS | Runtime 403 test; integration tests |
| Security headers and `no-store` API cache | PASS | Runtime headers verified |
| Single-use approval grants bound to operation/target/params | PASS | Runtime write/reuse test; unit/integration tests |
| Approval TTL and pending cap | PASS | Unit tests (`APPROVAL_TTL_SECS = 120`, `MAX_PENDING_APPROVALS = 256`) |
| MCP least privilege and input validation | PASS | Runtime MCP tests; integration tests |
| Workspace path/symlink/size/atomic-write protections | PASS | Integration tests |
| Conflict-safe create/duplicate/rename | PASS | Integration tests; HTTP 409 preserves source and target |
| Build cancellation | PASS | Unit/integration tests; `POST /api/build/cancel` |
| Unknown API/WS paths return 404 | PASS | Integration test |
| Toolchain bounded output, timeout, cancellation, kill cleanup, validators | PASS | Unit/integration tests |
| Toolchain core catalog covers all supported boards | PASS | Integration test; Pico/STM32 URLs included |
| Custom library install env override | PASS | Unit test for child env; code review |
| AI model/key/base-URL validation and approval flags | PASS | Integration tests; expanded metadata endpoint blocking |
| WebSocket 64 KiB caps and command allowlist | PASS | Telemetry and console sockets capped; raw serial writes rejected over WS |
| Build/OTA abort on failed dirty save | PASS | Frontend code review; `npm run build` |
| Web dependency audit (`npm audit`) | PASS | 0 vulnerabilities across 92 dependencies |
| Rust dependency audit (`cargo audit`) | PASS | 0 vulnerabilities, 0 warnings across 223 dependencies |
| Rust dependency policy (`cargo deny`) | PASS | advisories, bans, licenses, sources OK; 0 errors |
| Yanked dependency remediation | PASS | Updated `serde`/`serde_core`/`serde_derive` 1.0.229 and `pin-project-lite` 0.2.17 to non-yanked versions |
| TLS termination / reverse proxy deployment | NOT TESTED | No deployment environment; recommendation documented in `DEPLOYMENT_SECURITY.md` |
| Rate limiting / multi-user access control | NOT TESTED | Not implemented; recommendation documented in `DEPLOYMENT_SECURITY.md` |
| Persistent approvals | NOT APPLICABLE | Intentionally in-memory, single-use, 120 s TTL; no persistence in v1.0.0 |

## 4. Hardware Validation

| Board | FQBN | Compilation | Upload | Serial | Telemetry | Reconnection | Physical | Final status | Evidence |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| ESP32 DevKit v1 | `esp32:esp32:esp32` | BLOCKED | BLOCKED | BLOCKED | BLOCKED | BLOCKED | BLOCKED | BLOCKED | Core/toolchain not installed; no board |
| ESP32-S3 DevKitC | `esp32:esp32:esp32s3` | BLOCKED | BLOCKED | BLOCKED | BLOCKED | BLOCKED | BLOCKED | BLOCKED | Core/toolchain not installed; no board |
| Teensy 4.1 | `teensy:avr:teensy41` | BLOCKED | BLOCKED | BLOCKED | BLOCKED | BLOCKED | BLOCKED | BLOCKED | Core/toolchain not installed; no board |
| Raspberry Pi Pico (RP2040) | `rp2040:rp2040:rpipico` | BLOCKED | BLOCKED | BLOCKED | BLOCKED | BLOCKED | BLOCKED | BLOCKED | Core/toolchain not installed; no board |
| STM32F103C8 Blue Pill | `STMicroelectronics:stm32:GenF1` | BLOCKED | BLOCKED | BLOCKED | BLOCKED | BLOCKED | BLOCKED | BLOCKED | Core/toolchain not installed; no board |
| Arduino Uno R3 | `arduino:avr:uno` | PASS | BLOCKED | BLOCKED | BLOCKED | BLOCKED | BLOCKED | BLOCKED (hardware unavailable) | `HARDWARE_VALIDATION.md` § Compilation Evidence § Uno |
| Arduino Nano | `arduino:avr:nano` | PASS | BLOCKED | BLOCKED | BLOCKED | BLOCKED | BLOCKED | BLOCKED (hardware unavailable) | `HARDWARE_VALIDATION.md` § Compilation Evidence § Nano |
| Arduino Mega 2560 | `arduino:avr:mega` | PASS | BLOCKED | BLOCKED | BLOCKED | BLOCKED | BLOCKED | BLOCKED (hardware unavailable) | `HARDWARE_VALIDATION.md` § Compilation Evidence § Mega |

- **Toolchain:** `arduino-cli` 1.6.1, `arduino:avr` 1.8.8, `avr-gcc` 7.3.0 (Atmel 3.6.1 Arduino7), `avrdude` 8.0.0-arduino1.
- **Compilation results:** Uno 7,590 bytes (23%) flash / 322 bytes (15%) RAM; Nano 7,590 bytes (24%) / 322 bytes (15%); Mega 8,068 bytes (3%) / 322 bytes (3%); Uno COBS example 7,216 bytes (22%) / 284 bytes (13%).
- **Detected serial port:** `COM3` = Intel(R) Active Management Technology - SOL (`PCI\VEN_8086&DEV_06E3&SUBSYS_8780103C&REV_00\3&11583659&0&B3`), not a supported MCU. Do not flash it.
- **Missing for full validation:** supported physical boards and USB-serial adapters, plus the ESP32/ESP32-S3, Teensy 4.1, RP2040, and STM32 cores/toolchains.
- See [HARDWARE_VALIDATION.md](HARDWARE_VALIDATION.md) for the full matrix, exact commands, expected outcomes, safety, and evidence collection. Automated tests and compilation are **not** a substitute for physical validation.

## 5. Documentation and Release Engineering

| Item | Status | Evidence |
| :--- | :--- | :--- |
| README updated (tests, size, MCP tools, auth/approvals, hardware status, limitations) | PASS | `README.md` |
| SECURITY.md updated (auth, approvals, MCP policy, limitations) | PASS | `SECURITY.md` |
| CHANGELOG updated (Unreleased hardening section) | PASS | `CHANGELOG.md` |
| CONTRIBUTING updated (test counts, `--locked`, security guidelines) | PASS | `CONTRIBUTING.md` |
| Hardware validation matrix updated with compilation evidence | PASS | `HARDWARE_VALIDATION.md` |
| Deployment security decisions updated (TLS, forwarded headers, rate limits, approvals) | PASS | `DEPLOYMENT_SECURITY.md` |
| Release checklist updated | PASS | `RELEASE_CHECKLIST.md` |
| `Cargo.lock` present and unignored | PASS | Tracked in branch |
| Minimal `deny.toml` added | PASS | `deny.toml` |
| CI workflow uses `--locked`, least privilege, timeouts | PASS | `.github/workflows/ci.yml` |
| CI `security-audit` runs `cargo audit` and `cargo deny check` | PASS | CI run `51871194515` — `security-audit` succeeded |
| Release workflow uses `--locked`, rustfmt, clippy, checksums | PASS (static review) | `.github/workflows/release.yml` |
| Release packaging simulation | PASS | Windows zip + SHA-256; tar command simulation; extracted binary reports `astro 1.0.0` |
| GitHub Actions CI execution | PASS | CI run `51876846788` on `185061162b6818531d99391e0831cd51658b7ca4`: ubuntu-latest, macos-latest, windows-latest, and security-audit all succeeded; prior runs `51873744597` on `fb351713c970b8e222d7be1d0588cb91444d01e0` and `51871194515` on `01df987e78cffd7d03e5cb31b361304b4e00c6b3` also passed |
| Release artifact publish / tag | NOT TESTED | Intentionally not performed |
| Release workflow execution | NOT TESTED | No tag pushed |

## 6. Deployment Security Decisions

See [DEPLOYMENT_SECURITY.md](DEPLOYMENT_SECURITY.md) for the full rationale.

- **TLS:** Keep loopback HTTP for local desktop; use reverse-proxy TLS for remote/LAN deployments; do not add native TLS in v1.0.0. Bind ASTRO to a private interface with `--auth-token` for public hostnames; do not rewrite `Host` to `127.0.0.1`. ASTRO does not trust `X-Forwarded-*` headers for auth or Host checks; the proxy owns certificates, HSTS, and WebSocket upgrade handling.
- **Rate limiting:** No global in-app limits for local desktop; use reverse-proxy limits for remote deployments (approvals 60/min, AI chat 30/min, compile/upload/OTA 10/min, library/core installs 10/min, serial/connect 60/min, 5 concurrent WebSockets per client). MCP is stdio-only and not reachable over HTTP.
- **Persistent approvals:** Keep approvals in memory, single-use, 120-second TTL, 256 pending cap; do not persist across restarts. Multiple clients share the in-memory store; there is no per-client identity isolation or persistent audit history. Revisit only for a multi-user remote mode with server-side identity and audit storage.

## 7. Git State

- Base commit: `c6846150aa5ce7545d66506ed9cace60817ed3c1`.
- Branch: `release/astro-hardening-closure` (pushed to `origin`).
- Commits:
  - `f1147434e2735efef207c51cd7ef00824eca0903` — `chore(release): complete ASTRO hardening validation`
  - `9967514be0f2526dfd2a742fded6c03bca57bcf6` — `fix(ci): install libudev-dev on Linux runners`
  - `4ac23e568a1ea7f059af8c3ea38cf6f2e6d74ab3` — `fix(workspace): satisfy cross-platform clippy check`
  - `c243dc28a02a32cf381dc98e69a9e6dd49546c27` — `docs(release): record passing CI evidence`
  - `49a353e72b10ab6d38b2be098657468e3093f6e8` — `fix: address review findings for auth, rollback, and ZIP paths`
  - `01df987e78cffd7d03e5cb31b361304b4e00c6b3` — `chore(release): add cargo-deny policy and hardware validation evidence`
  - `fb351713c970b8e222d7be1d0588cb91444d01e0` — `docs(release): finalize release checklist with validation evidence`
  - `185061162b6818531d99391e0831cd51658b7ca4` — `docs(release): record final validated head and CI run`
- Pull request: https://github.com/idevyami/Astro/pull/1 — open, mergeable, clean merge state.
- GitHub Actions CI: run `51876846788` on `185061162b6818531d99391e0831cd51658b7ca4` — all jobs passed; prior runs `51873744597` on `fb351713c970b8e222d7be1d0588cb91444d01e0` and `51871194515` on `01df987e78cffd7d03e5cb31b361304b4e00c6b3` also passed.
- Review: Capy review Round 3 found no issues; all four prior findings were resolved in `49a353e72b10ab6d38b2be098657468e3093f6e8`.
- Branch protection: none configured (`GET /branches/main/protection` returned "Branch not protected"); no required status checks configured.
- Required approvals: user approval to merge PR #1 and to publish a release.
- No release tag or public GitHub Release was created; `main` was not modified.

## 8. Release Readiness

**State: READY WITH DOCUMENTED LIMITATIONS**

Rationale:

- All automated checks, release build, runtime smoke tests, auth/approval enforcement, MCP policy/schema checks, dependency audits (`cargo audit`, `npm audit`, `cargo deny`), and GitHub Actions CI pass.
- Physical hardware validation is **BLOCKED** for all eight boards because no supported board or USB-serial adapter is attached (only Intel AMT SOL `COM3`). Compilation is PASS for Arduino Uno R3, Nano, and Mega 2560 with `arduino:avr` 1.8.8; compilation is BLOCKED for ESP32, ESP32-S3, Teensy 4.1, RP2040 Pico, and STM32 Blue Pill because their cores/toolchains are not installed. Upload, serial, telemetry, reconnection, and physical behavior are BLOCKED for every board.
- Release workflow execution and Linux/macOS artifact builds are NOT TESTED; only the Windows artifact was packaged and verified locally.
- PR #1 is not merged; no release tag or public release was created.

Required before publishing a production release:

1. Complete physical hardware validation in `HARDWARE_VALIDATION.md` on each supported board with the matching core/toolchain installed; record evidence. Do not mark a board PASS from compilation alone.
2. Review and merge PR #1 with explicit user approval.
3. Decide whether to adopt reverse-proxy TLS/rate limits for any non-local deployment.
4. Run the release workflow on a tag only after approval; verify Linux/macOS artifacts and checksums.
5. Do not publish from this validation host.
