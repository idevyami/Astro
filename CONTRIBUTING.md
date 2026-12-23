# Contributing to ASTRO

Thank you for your interest in contributing to **ASTRO**! Whether you are adding a new microcontroller board, improving a circuit simulator model, writing a new robotics calculator, or hardening the Rust hardware bridge, this guide will help you get started quickly.

## Development Prerequisites

- **Rust:** Stable toolchain (Edition 2021) with `rustfmt` and `clippy`.
- **Node.js:** v20+ or v22+ with `npm`.
- **Optional:** `arduino-cli` on your `PATH` if testing physical compile/flash workflows.

## Local Development Workflow

### 1. Frontend (`web/`)
```bash
cd web
npm ci
npm test          # Runs 93 unit tests via Node test runner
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
cargo clippy --all-targets -- -D warnings
cargo test --all-targets
cargo build --release
```

Note: The Rust binary embeds `web/dist` at compile time via `rust-embed`. Always run `npm run build` in `web/` before building the Rust release binary.

## Architectural Guidelines

1. **Keep Pure Logic Separate from DOM (`*_intel.ts`):**
   - Put parsers, electrical rules, SemVer resolvers, diff engines, calculators, and AI safety gates in zero-DOM modules (`code_intel.ts`, `lib_intel.ts`, `pinout_intel.ts`, `ai_intel.ts`, `parts_calc.ts`, `lab_sim.ts`) so they can be unit-tested directly under Node without a browser.
2. **Obsidian Glass & Zero-Emoji UI Policy:**
   - ASTRO maintains a strict **zero-emoji UI** across `web/index.html`, `web/src/*.ts`, and `web/src/*.css`. Use crisp inline SVG icons and monospace badges (`OK`, `WARN`, `ERR`) instead of Unicode emojis or dingbats.
   - Follow the shared Obsidian Glass tokens and sticky `.pin3d-topbar` / `.pin3d-kpi-ribbon` workstation patterns in `web/src/addons.css`.
3. **Hardware Safety First:**
   - Never auto-execute hardware-mutating actions (`flash_board`, `replace_sketch`, `install_library`) without respecting the Per-Tool Permission Matrix (`AUTO | ASK | BLOCK`).
   - Validate all file paths against directory traversal (`workspace.rs`), sanitize serial/UDP inputs, and bound payload sizes.
4. **Bundle Discipline:**
   - Keep Vite production chunks balanced (zero chunk-size warnings at `chunkSizeWarningLimit: 550`).

## Pull Request Checklist

- [ ] All 93+ frontend tests pass (`npm test`) and TypeScript builds cleanly (`npm run build`).
- [ ] All 42+ Rust tests pass (`cargo test --all-targets`) with zero Clippy warnings (`cargo clippy --all-targets -- -D warnings`).
- [ ] Zero emojis added to UI source files.
- [ ] New features include unit tests in `web/tests/astro_core.test.ts` or `tests/integration_tests.rs`.
- [ ] Relevant documentation (`README.md`, `CHANGELOG.md`) updated if user-facing behavior changed.
