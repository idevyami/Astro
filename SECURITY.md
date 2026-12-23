# Security Policy

## Supported Versions

| Version | Supported |
| :--- | :--- |
| `1.0.x` | Yes |
| `< 1.0.0` | No |

## Security Architecture

ASTRO is designed as a **local-first desktop engineering workstation**:

- **Localhost Binding:** By default, the Axum HTTP/WebSocket server binds to `127.0.0.1` so the IDE and hardware bridge are not exposed to untrusted LAN/WAN networks.
- **BYOK Privacy:** AI provider API keys are stored only in your local browser storage and forwarded directly to the configured endpoint when you initiate a request. ASTRO includes no telemetry, analytics, or cloud account requirement.
- **Agent Safety Controls:**
  - **Pre-Flight AI Code Safety Gate** scans AI-proposed C++ code for hardware hazards before applying edits to a sketch.
  - **Granular Per-Tool Permission Matrix (`AUTO | ASK | BLOCK`)** enforces human-in-the-loop approval (or outright blocking) for destructive or hardware-mutating tools such as `flash_board`, `replace_sketch`, and `install_library`.
- **Backend Input Hardening:**
  - Workspace file APIs strictly block path traversal (`..`, absolute paths, symlink escapes).
  - HTTP request bodies are capped at 4 MiB, and concurrent builds/flashes are serialized via an exclusive build lock (`409 Conflict` on contention).
  - FQBN, serial port names, library names, and OTA hostnames are validated before invoking `arduino-cli`.

## Reporting a Vulnerability

If you discover a security vulnerability (such as command injection in toolchain invocation, path traversal, XSS in the Web Studio, or unsafe MCP tool execution):

1. **Do not** open a public GitHub issue with exploit details.
2. Use **GitHub Private Vulnerability Reporting** (Security tab -> *Report a vulnerability*) on this repository, or contact the maintainers directly with:
   - Affected component (`src/*.rs` or `web/src/*.ts`) and version.
   - Minimal reproduction steps or proof-of-concept.
   - Potential impact and suggested mitigation (if any).

We aim to acknowledge reports within **72 hours** and publish a coordinated fix as quickly as possible.
