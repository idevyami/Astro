# Release Checklist — ASTRO v1.0.0

**Checklist date:** 2026-12-26
**Repository:** `idevyami/astro` (public)
**Base commit:** `c6846150aa5ce7545d66506ed9cace60817ed3c1` ("Release ASTRO v1.0.0 Gold Master")
**Branch:** `release/astro-hardening-closure`
**Environment:** Windows x86_64 (DESKTOP-14C4O82), Rust 1.100.1, Node 24.11.1, npm 11.6.2, `arduino-cli` not installed, no supported MCU board attached.

## Status Legend

- **PASS** — Executed with captured evidence in this environment.
- **FAIL** — Executed and failed.
- **BLOCKED** — Could not execute because a prerequisite was missing.
- **NOT TESTED** — Not executed yet (for example, hardware, GitHub Actions, or publishing).

## 1. Code Quality and Build

| Check | Command | Status | Evidence |
| :--- | :--- | :--- | :--- |
| Rust formatting | `cargo fmt --all -- --check` | PASS | Clean exit |
| Rust check | `cargo check --locked` | PASS | Finished dev profile |
| Rust lint | `cargo clippy --all-targets --locked -- -D warnings` | PASS | Clean exit |
| Rust tests | `cargo test --all-targets --locked` | PASS | 57 passed (12 unit + 45 integration) |
| Web unit tests | `cd web && npm test` | PASS | 96 passed |
| Web production build | `cd web && npm run build` | PASS | `tsc --noEmit && vite build` succeeded |
| Release build | `cargo build --release --locked` | PASS | `target/release/astro.exe` = 9,975,296 bytes (9.51 MiB / 9.98 MB) |
| Release binary version | `./target/release/astro.exe --version` | PASS | `astro 1.0.0` |
| Workflow YAML syntax | Python `yaml.safe_load` on CI and Release workflows | PASS | Both parsed cleanly |

## 2. Runtime Smoke Tests (Release Binary)

| Check | Status | Evidence |
| :--- | :--- | :--- |
| Wire protocol benchmark | PASS | `--bench`: 1,000,000 packets in 0.672 s; 1,487,437 packets/sec; 73.76 MiB/sec |
| Serial port enumeration | PASS | `--list-ports`: `COM3` (Intel AMT SOL, not an MCU) |
| Loopback startup and `/api/status` | PASS | HTTP 200; simulator 1000 Hz; 8 boards; security headers present |
| Loopback `Host` allowlist | PASS | `Host: evil.example` -> HTTP 403 `invalid_host` |
| Cross-origin mutation rejection | PASS | `Origin: http://evil.example` on `POST /api/approvals` -> HTTP 403 `invalid_origin` |
| Approval grant request | PASS | `POST /api/approvals` -> HTTP 200 with `approval_id`, `token`, `expires_in_ms: 120000` |
| Auth required (no token) | PASS | `GET /api/status` -> HTTP 401 with `WWW-Authenticate: Bearer realm="astro"` |
| Auth via `Authorization: Bearer` | PASS | HTTP 200 |
| Auth via `X-Astro-Token` | PASS | HTTP 200 |
| Auth via `?token=` query | PASS | HTTP 200 |
| Approval enforcement | PASS | `POST /api/file` without grant -> HTTP 403 `approval_required`; with grant -> HTTP 200; reused grant -> HTTP 403 `approval_invalid`; delete with grant -> HTTP 200 |
| Non-loopback bind auto-token | PASS | `--host 0.0.0.0` printed generated 64-char token to stderr; no token -> HTTP 401; generated token -> HTTP 200 |
| Invalid auth token | PASS | `--auth-token short` -> exit 2 with validation message |
| Invalid bind host | PASS | `--host not-an-ip` -> exit 2 with validation message |
| MCP `initialize` | PASS | `protocolVersion: 2024-11-05`, `serverInfo.name: astro-robotics-ide`, version `1.0.0` |
| MCP `tools/list` | PASS | 13 tools: `list_sketches`, `read_sketch`, `write_sketch`, `list_hardware`, `compile_sketch`, `upload_sketch`, `list_robotics_libraries`, `usb_doctor`, `analyze_crash_log`, `lint_sketch`, `detect_missing_libraries`, `pid_autotune_calc`, `i2c_pullup_calc` |
| MCP schema accuracy | PASS | Descriptions match dispatch for boards, source extensions, PID `tu`/aliases, and lint rules |
| MCP default write denial | PASS | `write_sketch` without `--mcp-allow-write` -> `isError: true`, disabled message |
| MCP default upload denial | PASS | `upload_sketch` without `--mcp-allow-upload` -> `isError: true`, disabled message |
| MCP opt-in write | PASS | `--mcp-allow-write` saved `allowed.ino`; traversal `../escape.ino` rejected |
| MCP argument validation | PASS | Non-object arguments, invalid extension, missing file, and missing `serial_log` all rejected with `isError: true` |
| MCP calculator tools | PASS | `pid_autotune_calc` and `i2c_pullup_calc` returned expected JSON results |

## 3. Security Review

| Control | Status | Evidence |
| :--- | :--- | :--- |
| Loopback default and Host allowlist | PASS | Middleware + runtime 403 test |
| Bearer auth for non-loopback and optional loopback | PASS | Runtime 401/200 tests; unit/integration tests |
| Constant-time token comparison | PASS | `constant_time_eq` in `src/security.rs` |
| CSRF `Origin` / `Sec-Fetch-Site` checks | PASS | Runtime 403 test; integration tests |
| Security headers and `no-store` API cache | PASS | Runtime headers verified |
| Single-use approval grants bound to operation/target/params | PASS | Runtime write/reuse/delete test; unit/integration tests |
| Approval TTL and pending cap | PASS | Unit tests (`APPROVAL_TTL_SECS = 120`, `MAX_PENDING_APPROVALS = 256`) |
| MCP least privilege and input validation | PASS | Runtime MCP tests; integration tests |
| Workspace path/symlink/size/atomic-write protections | PASS | Integration tests |
| Toolchain bounded output, timeout, kill cleanup, validators | PASS | Unit/integration tests |
| AI model/key/base-URL validation and approval flags | PASS | Integration tests; expanded metadata endpoint blocking |
| WebSocket 64 KiB caps and command allowlist | PASS | Telemetry and console sockets capped; raw serial writes rejected over WS |
| Build/OTA abort on failed dirty save | PASS | Frontend code review; `npm run build` |
| Web dependency audit (`npm audit`) | PASS | 0 vulnerabilities across 92 dependencies (21 prod, 72 dev) |
| Rust dependency audit (`cargo audit`) | PASS | `cargo-audit` 0.23.0, 1,691 advisories, 223 dependencies: 0 vulnerabilities, 0 warnings |
| Yanked dependency remediation | PASS | Updated `serde`/`serde_core`/`serde_derive` 1.0.229 and `pin-project-lite` 0.2.17 to non-yanked versions |
| `cargo deny` | NOT TESTED | Not configured; not run to avoid adding unnecessary policy complexity |
| TLS termination / reverse proxy deployment | NOT TESTED | No deployment environment; recommendation documented |
| Rate limiting / multi-user access control | NOT TESTED | Not implemented; recommendation documented |

## 4. Hardware Validation

| Board | Status | Evidence |
| :--- | :--- | :--- |
| ESP32 DevKit v1 | NOT TESTED | No board; `arduino-cli` absent |
| ESP32-S3 DevKitC | NOT TESTED | No board; `arduino-cli` absent |
| Teensy 4.1 | NOT TESTED | No board; `arduino-cli` absent |
| Raspberry Pi Pico (RP2040) | NOT TESTED | No board; `arduino-cli` absent |
| STM32F103C8 Blue Pill | NOT TESTED | No board; `arduino-cli` absent |
| Arduino Uno R3 | NOT TESTED | No board; `arduino-cli` absent |
| Arduino Nano | NOT TESTED | No board; `arduino-cli` absent |
| Arduino Mega 2560 | NOT TESTED | No board; `arduino-cli` absent |

Detected serial port: `COM3` = Intel(R) Active Management Technology - SOL
(`PCI\VEN_8086&DEV_06E3&SUBSYS_8780103C&REV_00\3&11583659&0&B3`), not a supported
MCU. See [HARDWARE_VALIDATION.md](HARDWARE_VALIDATION.md) for the full matrix,
exact commands, expected outcomes, safety, and evidence collection. Automated
tests are **not** a substitute for physical validation.

## 5. Documentation and Release Engineering

| Item | Status | Evidence |
| :--- | :--- | :--- |
| README updated (tests, size, MCP tools, auth/approvals, limitations) | PASS | `README.md` |
| SECURITY.md updated (auth, approvals, MCP policy, limitations) | PASS | `SECURITY.md` |
| CHANGELOG updated (Unreleased hardening section) | PASS | `CHANGELOG.md` |
| CONTRIBUTING updated (test counts, `--locked`, security guidelines) | PASS | `CONTRIBUTING.md` |
| Hardware validation matrix added | PASS | `HARDWARE_VALIDATION.md` |
| Deployment security decisions documented | PASS | `DEPLOYMENT_SECURITY.md` |
| Release checklist added | PASS | `RELEASE_CHECKLIST.md` |
| `Cargo.lock` present and unignored | PASS | Included in branch commit |
| CI workflow uses `--locked`, least privilege, timeouts | PASS (static review) | `.github/workflows/ci.yml` |
| CI dependency audit job added | PASS (static review) | `security-audit` job installs `cargo-audit` 0.23.0 and runs `cargo audit` |
| Release workflow uses `--locked`, rustfmt, clippy, checksums | PASS (static review) | `.github/workflows/release.yml` |
| Release packaging simulation | PASS | Local zip/tar packaging + SHA-256 verification; extracted binary reports `astro 1.0.0` |
| GitHub Actions CI execution | PASS | CI run `51863673500` on PR #1: ubuntu-latest, macos-latest, windows-latest, and security-audit all succeeded |
| Release artifact publish / tag | NOT TESTED | Intentionally not performed |

## 6. Deployment Security Decisions

See [DEPLOYMENT_SECURITY.md](DEPLOYMENT_SECURITY.md) for the full rationale.

- **TLS:** Keep loopback HTTP for local desktop; use reverse-proxy TLS for
  remote/LAN deployments; do not add native TLS in v1.0.0.
- **Rate limiting:** No global in-app limits for local desktop; use reverse-proxy
  limits for remote deployments (approvals, AI chat, compile/upload/install,
  serial/connect, WebSocket connections).
- **Persistent approvals:** Keep approvals in memory, single-use, 120-second TTL;
  do not persist across restarts. Revisit only for a multi-user remote mode with
  server-side identity and audit storage.

## 7. Git State

- Base commit: `c6846150aa5ce7545d66506ed9cace60817ed3c1`.
- Branch: `release/astro-hardening-closure` (pushed to `origin`).
- Commits:
  - `f1147434e2735efef207c51cd7ef00824eca0903` — `chore(release): complete ASTRO hardening validation`
  - `9967514be0f2526dfd2a742fded6c03bca57bcf6` — `fix(ci): install libudev-dev on Linux runners`
  - `4ac23e568a1ea7f059af8c3ea38cf6f2e6d74ab3` — `fix(workspace): satisfy cross-platform clippy check`
- Pull request: https://github.com/idevyami/Astro/pull/1
- GitHub Actions CI: run `51863673500` — all jobs passed.
- No release tag or public GitHub Release was created.

## 8. Release Readiness

**State: READY WITH LIMITATIONS**

Rationale:

- All automated checks, release build, runtime smoke tests, auth/approval
  enforcement, MCP policy/schema checks, and dependency audits pass.
- Physical hardware validation is **NOT TESTED / BLOCKED** for all eight boards
  because no supported board or `arduino-cli` is available on the validation
  host.
- `cargo deny` is not configured and was not run.
- GitHub Actions CI passed on all three OS runners and the `security-audit` job;
  release publishing was intentionally not performed.

Required before publishing a production release:

1. Execute the hardware validation procedure in `HARDWARE_VALIDATION.md` on each
   supported board and record evidence.
2. Decide whether to adopt reverse-proxy TLS/rate limits for any non-local
   deployment.
3. Review and merge PR #1 after approval; then tag and publish only after the
   above are complete. Do not publish from this validation host.
