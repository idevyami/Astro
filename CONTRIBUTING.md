# Contributing to ASTRO

Thank you for your interest in contributing to **ASTRO**! Whether you are adding a new microcontroller board, improving a circuit simulator model, writing a new robotics calculator, or hardening the Rust hardware bridge, this guide will help you get started quickly.

## Development Prerequisites

- **Rust:** Stable toolchain (Edition 2021) with `rustfmt` and `clippy`.
- **Node.js:** v20+ or v22+ with `npm`.
- **Optional:** `arduino-cli` on your `PATH` if testing physical compile/flash workflows.
- **Optional:** `cargo-audit` / `cargo-deny` for dependency vulnerability checks.

## Local Development Workflow

### 1. Frontend (`web/`)
```bash
cd web
npm ci
npm test          # Runs 96 unit tests via Node test runner
npm run build     # Runs tsc --noEmit && vite build
```

On Windows PowerShell 5.1:
```powershell
cd web
npm.cmd test; if ($?) { npm.cmd run build }
```

### 2. Rust Backend (repository root)
```bash
cargo fmt --all -- --check
cargo clippy --all-targets --locked -- -D warnings
cargo test --all-targets --locked
cargo build --release --locked
```

Note: The Rust binary embeds `web/dist` at compile time via `rust-embed`. Always run `npm run build` in `web/` before building the Rust release binary. `Cargo.lock` is no longer ignored and is intended to be committed; use `--locked` for CI-equivalent checks.

## Architectural Guidelines

1. **Keep Pure Logic Separate from DOM (`*_intel.ts`):**
   - Put parsers, electrical rules, SemVer resolvers, diff engines, calculators, and AI safety gates in zero-DOM modules (`code_intel.ts`, `lib_intel.ts`, `pinout_intel.ts`, `ai_intel.ts`, `parts_calc.ts`, `lab_sim.ts`) so they can be unit-tested directly under Node without a browser.
2. **Obsidian Glass & Zero-Emoji UI Policy:**
   - ASTRO maintains a strict **zero-emoji UI** across `web/index.html`, `web/src/*.ts`, and `web/src/*.css`. Use crisp inline SVG icons and monospace badges (`OK`, `WARN`, `ERR`) instead of Unicode emojis or dingbats.
   - Follow the shared Obsidian Glass tokens and sticky `.pin3d-topbar` / `.pin3d-kpi-ribbon` workstation patterns in `web/src/addons.css`.
3. **Hardware Safety First:**
   - Never auto-execute hardware-mutating actions (`flash_board`, `replace_sketch`, `install_library`, `upload_sketch`, `send_serial`, `set_pid`, `switch_transport`, `inject_i2c_scanner`) without respecting the Per-Tool Permission Matrix (`AUTO | ASK | BLOCK`) and backend approval grants.
   - Mutating HTTP endpoints must call `require_approval` with the exact operation, target, and canonical parameters; the frontend must request matching grants through `security_client.ts` (`approvedFetch`).
   - Validate all file paths against directory traversal (`workspace.rs`), sanitize serial/UDP inputs, and bound payload sizes.
   - Keep MCP mutating/hardware tools opt-in (`--mcp-allow-write`, `--mcp-allow-upload`) and validate every tool argument.
4. **Security Boundaries:**
   - Do not log auth tokens, approval tokens, API keys, or secrets.
   - Keep loopback `Host` validation, `Origin`/`Sec-Fetch-Site` checks, security headers, and WebSocket size caps intact.
   - Do not weaken existing tests or security checks to make a feature pass; add focused tests instead.
5. **Bundle Discipline:**
   - Keep Vite production chunks balanced (zero chunk-size warnings at `chunkSizeWarningLimit: 550`).

## Pull Request Checklist

- [ ] All 96 frontend tests pass (`npm test`) and TypeScript builds cleanly (`npm run build`).
- [ ] All 57 Rust tests pass (`cargo test --all-targets --locked`) with zero Clippy warnings (`cargo clippy --all-targets --locked -- -D warnings`) and clean formatting (`cargo fmt --all -- --check`).
- [ ] Release build succeeds (`cargo build --release --locked`).
- [ ] Dependency audit passes (`cargo audit` locally or the CI `security-audit` job) and `npm audit` reports no vulnerabilities.
- [ ] Zero emojis added to UI source files.
- [ ] New features include unit tests in `web/tests/astro_core.test.ts` or `tests/integration_tests.rs` (and unit tests in `src/*.rs` where appropriate).
- [ ] New mutating endpoints or MCP tools have approval/policy enforcement and tests.
- [ ] Relevant documentation (`README.md`, `SECURITY.md`, `CHANGELOG.md`, `HARDWARE_VALIDATION.md`, `DEPLOYMENT_SECURITY.md`, `RELEASE_CHECKLIST.md`) updated if user-facing behavior changed.
- [ ] Hardware-dependent changes are validated on real boards or explicitly marked NOT RUN in `HARDWARE_VALIDATION.md`.
