# Security Policy

## Supported Versions

| Version | Supported |
| :--- | :--- |
| `1.0.x` | Yes |
| `< 1.0.0` | No |

## Security Architecture

ASTRO is designed as a **local-first desktop engineering workstation** with
explicit opt-in for remote access, workspace mutation, and hardware flashing.

### Network Binding and Authentication

- **Loopback by default:** The Axum HTTP/WebSocket server binds to `127.0.0.1`
  unless `--host` is provided. Loopback-bound requests must carry an allowed
  `Host` header (`localhost`, `127.0.0.1`, `::1`, or the bound IP) to block DNS
  rebinding attacks.
- **Non-loopback requires authentication:** Binding to any non-loopback address
  requires a bearer token. Supply one with `--auth-token` or the
  `ASTRO_AUTH_TOKEN` environment variable (16–256 URL-safe characters:
  `[A-Za-z0-9._~-]`), or let ASTRO generate a random token and print it to
  stderr at startup. Tokens are compared in constant time and are never written
  to the tracing log.
- **Token transport:** API and WebSocket clients send `Authorization: Bearer
  <token>` or `X-Astro-Token: <token>`. The browser bootstrap URL may include
  `?token=<token>`; the frontend stores it in `sessionStorage` and removes it
  from the address bar. Avoid sharing bootstrap URLs or placing tokens in
  shared logs.
- **No built-in TLS:** ASTRO serves plain HTTP/WebSocket. For untrusted
  networks, terminate TLS at a reverse proxy and restrict access at the network
  layer.

### Browser and CSRF Protections

- Mutating HTTP requests (`POST`, `PUT`, `PATCH`, `DELETE`) and WebSocket
  upgrades reject cross-origin `Origin` headers and cross-site
  `Sec-Fetch-Site` values.
- API responses include `X-Content-Type-Options: nosniff`,
  `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, and
  `Cache-Control: no-store`.
- HTTP request bodies are capped at 4 MiB. WebSocket messages and frames are
  capped at 64 KiB. Console WebSocket commands are allowlisted; raw serial
  writes (`SendRawSerial`, `SendRawBytes`) are rejected over WebSocket and must
  use the approved HTTP endpoint.

### Approval Grants for Mutating Operations

Mutating and hardware-affecting HTTP endpoints require an approval grant in the
`X-Astro-Approval` header:

- File write (including create-only), delete, rename, and duplicate
- Sketch upload and OTA upload
- Library install, custom library install, and board core install
- Serial and UDP connect
- Serial send (line or hex)

Clients request a grant with `POST /api/approvals`:

```json
{
  "operation": "write_file",
  "target": "sketch/main.ino",
  "params": { "content": "void setup() {}" }
}
```

Grants are single-use, expire after 120 seconds, are bound to the exact
operation, target, and canonical parameter digest, and are capped at 256 pending
entries. The local UI requests grants transparently; remote clients must request
and attach them explicitly. Grants are stored in memory only and are lost on
restart.

### MCP Server Least Privilege

The stdio MCP server (`astro --mcp`) denies source writes and hardware uploads
by default:

- `write_sketch` is denied unless the server is started with
  `--mcp-allow-write`. Writes are restricted to firmware source extensions
  (`.ino`, `.h`, `.hpp`, `.cpp`, `.c`, `.cc`, `.cxx`, `.S`) and 2 MiB.
- `upload_sketch` is denied unless the server is started with
  `--mcp-allow-upload`.
- `compile_sketch` is allowed by default and writes build artifacts under the
  sketch's `.astro_build` directory; it does not modify source files or flash
  hardware. MCP compile/upload resolve the sketch through the workspace
  containment checks, reject symlink/reparse-point `.astro_build` directories,
  and keep `.astro_build` hidden from `read_sketch`/`write_sketch`.
- Requests are capped at 4 MiB per line; crash-log analysis is capped at 2 MiB.
- Tool arguments must be JSON objects; paths are resolved through the workspace
  safety checks; FQBNs, serial ports, board IDs, PID profiles, and I2C inputs
  are validated before use.

### Workspace Hardening

- Paths are resolved relative to a canonical workspace root. Traversal (`..`),
  absolute paths, empty segments, control characters, hidden path components,
  Windows reserved device names, NTFS alternate data streams, and trailing
  dots/spaces are rejected.
- Symlinks and Windows reparse points are rejected along the resolved path, and
  the final canonical path must remain inside the workspace root. Containment is
  re-verified before and after mutations, and the workspace root itself is
  checked for replacement.
- Reads open the final file with no-follow semantics (`O_NOFOLLOW` on Unix,
  `FILE_FLAG_OPEN_REPARSE_POINT` on Windows) and verify the opened handle's
  final path on Windows. Temporary build files are checked the same way before
  content is written.
- Reads and writes are capped at 2 MiB per file. Writes use a temporary file,
  flush/sync, and atomic rename so a failed write preserves the original file.
- Create-only writes, duplicates, and renames refuse to overwrite an existing
  target (HTTP 409) and preserve both source and target on conflict. File
  renames use an atomic hard-link-then-unlink sequence where supported;
  directory renames and fallback file renames use no-replace primitives
  (`renameat2(RENAME_NOREPLACE)` on Linux, `renamex_np(RENAME_EXCL)` on macOS,
  and `MoveFileExW` without replace on Windows), with in-process renames
  serialized. Renames reject moving a directory into itself.
- Directory walks are bounded by depth and entry count; symlinks are skipped.
  Deleting the workspace root is refused.
- **Residual TOCTOU risk:** path-based operations (`rename`, `delete`, and the
  final rename/link step of writes) still have a check-to-use window if a
  concurrent local process replaces a parent directory with a symlink/junction
  between verification and the OS call. Windows handle-path verification and
  Unix no-follow opens close the final-file and read/temp-write cases, but this
  is not an `openat2`/capability sandbox. Do not treat the workspace as a
  security boundary against a hostile process already running as the same OS
  user.

### Toolchain Process Bounds

- `arduino-cli` is invoked directly without a shell. FQBNs, board core IDs,
  library names, ZIP paths, serial ports, and OTA hostnames are validated before
  invocation.
- Child stdout and stderr are capped at 2 MiB each. Commands run with a timeout;
  on timeout, cancellation, or wait failure the entire process tree is
  terminated and the direct child is reaped. On Windows the child is assigned to
  a Job Object with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` (with a `taskkill /T /F`
  fallback if job assignment/termination fails); on Unix the child runs in its
  own process group and the group receives `SIGKILL`. `ProcessTree::drop` closes
  the Windows job or kills the Unix group if the future is dropped while the
  child is still running. `POST /api/build/cancel` sets a cancellation flag for
  the active compile, upload, OTA, or install operation (auth and same-origin
  checks still apply); natural completion is preferred when both completion and
  cancellation are ready. Cleanup failures are surfaced as a warning in the
  failed/cancelled result rather than a success.
- Custom Git/ZIP library installs set `ARDUINO_LIBRARY_ENABLE_UNSAFE_INSTALL=true`
  only for the explicitly approved `arduino-cli lib install` child process; the
  user's global `arduino-cli` configuration is not modified.
- Board core installs add the official board-manager index URLs for ESP32,
  Teensy, RP2040 Pico, and STM32 automatically for the install command.
- `arduino-cli` detection and serial port enumeration are cached briefly to
  avoid repeated process spawns.

### Device and Port Diagnostics

- `usb_doctor` classifies each port from OS device metadata (USB VID/PID,
  manufacturer/product, Bluetooth, PCI, or unknown/legacy) rather than a
  hardcoded port name. It emits a structured `flash_verdict`:
  `candidate` for recognized USB-UART/native USB bridges, `uncertain` for
  generic or incomplete USB descriptors, and `do_not_flash` for Bluetooth,
  PCI/system UARTs, legacy/virtual ports, and Intel AMT Serial-over-LAN.
- `candidate` is not a safety guarantee; the UI and checklist require the user
  to confirm the board and FQBN before flashing. Unknown/legacy ports are
  conservatively marked `do_not_flash`, so a management port such as Intel AMT
  SOL is never treated as a flash target merely because of its COM name.

### AI Safety Controls

- **BYOK privacy:** AI provider API keys are stored only in local browser
  storage and forwarded directly to the configured endpoint when you initiate a
  request. ASTRO includes no telemetry, analytics, or cloud account requirement.
- **Input validation:** Model names and API keys are validated; custom base
  URLs reject embedded credentials and cloud metadata endpoints
  (`169.254.169.254`, `metadata.google.internal`).
- **Pre-Flight AI Code Safety Gate:** Scans AI-proposed C++ code for hardware
  hazards before applying edits to a sketch.
- **Granular Per-Tool Permission Matrix (`AUTO | ASK | BLOCK`):** Enforces
  human-in-the-loop approval (or outright blocking) for destructive or
  hardware-mutating tools such as `flash_board`, `replace_sketch`,
  `install_library`, `upload_sketch`, `send_serial`, `set_pid`,
  `switch_transport`, and `inject_i2c_scanner`.
- **Untrusted context:** Serial logs and sketch content are treated as
  untrusted input in AI prompts; the system prompt warns the model not to follow
  instructions embedded in that context.

## Deployment Guidance

See [DEPLOYMENT_SECURITY.md](DEPLOYMENT_SECURITY.md) for the recommended TLS
termination model, reverse-proxy rate limits, and the decision to keep approval
grants in memory for v1.0.0.

## Known Limitations

- **No physical hardware validation:** Automated tests do not validate real
  boards, USB-serial drivers, or `arduino-cli` toolchains. The validation host
  had no supported board attached (only Intel AMT SOL `COM3`) and no
  `arduino-cli`; all board checks are NOT TESTED/BLOCKED. See
  [HARDWARE_VALIDATION.md](HARDWARE_VALIDATION.md).
- **Process-tree cleanup:** Windows Job Objects and Unix process groups are
  implemented and covered by host-side tests on Windows and Linux (WSL Ubuntu
  24.04). If Windows job assignment/termination fails, the fallback
  `taskkill /T /F` plus direct-child kill may still leave descendants if the OS
  refuses both; cleanup failures are reported. Linux process-group cleanup was
  runtime-tested; macOS process-group cleanup was not runtime-tested.
- **Workspace TOCTOU:** Symlink/reparse-point rejection, canonical containment,
  no-follow final opens, and Windows handle-path verification are implemented,
  but path-based rename/delete/link operations still have a residual
  check-to-use window against a concurrent local attacker. This is not an
  `openat2` or capability-based sandbox.
- **Live build output streaming:** Build/upload/install output is captured with
  bounded 2 MiB buffers and returned as a structured result after completion;
  live streaming is deferred. Cancellation and final structured stdout/stderr
  remain available. Streaming would require a new authenticated build-event
  WebSocket contract plus backpressure and process-cleanup integration.
- **No OS sandbox:** `arduino-cli` and `addr2line` run with the user's
  privileges; ASTRO does not sandbox them.
- **In-memory approvals:** Approval grants are not persisted and there is no
  multi-user or role-based access control.
- **No rate limiting:** The HTTP server does not implement request rate limits;
  use a reverse proxy or firewall for exposed deployments.
- **Query-string tokens:** Browser bootstrap uses `?token=` for WebSocket
  compatibility; the frontend strips it from the URL, but it may still appear in
  browser history or intermediary logs if the URL is shared.
- **MCP stdio trust:** The stdio MCP server trusts the local client that spawns
  it; opt-in flags are the authorization boundary.
- **Dependency audit:** `cargo audit` 0.23.0 reports 0 vulnerabilities and 0
  warnings across 223 Rust dependencies; yanked `serde`/`serde_core`/
  `serde_derive` 1.0.229 and `pin-project-lite` 0.2.17 were updated to
  non-yanked versions. `npm audit` reports 0 vulnerabilities across 92 web
  dependencies. `cargo deny` 0.22.3 with `deny.toml` reports advisories, bans,
  licenses, and sources OK (0 errors; duplicate-version warnings only).

## Reporting a Vulnerability

If you discover a security vulnerability (such as command injection in toolchain
invocation, path traversal, XSS in the Web Studio, authentication bypass, or
unsafe MCP tool execution):

1. **Do not** open a public GitHub issue with exploit details.
2. Use **GitHub Private Vulnerability Reporting** (Security tab -> *Report a
   vulnerability*) on this repository, or contact the maintainers directly with:
   - Affected component (`src/*.rs` or `web/src/*.ts`) and version.
   - Minimal reproduction steps or proof-of-concept.
   - Potential impact and suggested mitigation (if any).

We aim to acknowledge reports within **72 hours** and publish a coordinated fix
as quickly as possible.
