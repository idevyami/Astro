# Hardware Validation Matrix

This document records physical hardware validation for ASTRO. Automated tests
cover protocol framing, workspace safety, MCP policy, approval grants, HTTP
security, and pure frontend engines, but they do **not** prove behavior on real
boards, USB-serial adapters, or `arduino-cli` toolchains.

## Validation Environment

| Item | Value |
| :--- | :--- |
| Validation date | 2026-12-26 |
| Host OS | Windows x86_64 (DESKTOP-14C4O82) |
| Rust | 1.100.1 |
| Node.js / npm | 24.11.1 / 11.6.2 |
| `arduino-cli` | 1.6.1 (commit `36efbd95c`), local isolated install; not on the global `PATH` |
| Installed board core | `arduino:avr` 1.8.8 only |
| AVR compiler | `avr-gcc` 7.3.0 (Atmel 3.6.1 Arduino7); `avrdude` 8.0.0-arduino1 installed |
| Other board cores | Not installed (`esp32:esp32`, `rp2040:rp2040`, `STMicroelectronics:stm32`, `teensy:avr`) |
| Serial ports detected | `COM3` only |
| `COM3` identification | Intel(R) Active Management Technology - SOL (`PCI\VEN_8086&DEV_06E3&SUBSYS_8780103C&REV_00\3&11583659&0&B3`) |
| Supported MCU boards attached | None detected |
| USB-serial adapters attached | None detected |

`COM3` is an Intel AMT Serial-over-LAN management port, **not** a supported
ESP32/Arduino/Teensy/RP2040/STM32 board. Do not flash or send firmware to it.
No physical hardware test was executed in this environment. The isolated
`arduino-cli` installation and its data/download directories live outside the
repository and outside the global Arduino data directory; no global Arduino
packages were installed.

### Device Diagnostics Validation (Host-Side)

- `usb_doctor` classifies ports from OS device metadata rather than a hardcoded
  port name. On this host, `COM3` is reported as `legacy_or_virtual` with
  `flash_verdict: do_not_flash` and a safety note; it is not selected as a flash
  candidate.
- Synthetic tests cover Intel AMT SOL metadata, Bluetooth, PCI/system UART,
  unknown/legacy ports, generic USB serial devices, and recognized USB-UART
  bridges. The same port name (`COM3`) is classified as `candidate` when backed
  by CH340 metadata and `do_not_flash` when backed by Intel AMT SOL or unknown
  metadata.
- This is host-side diagnostics validation only; it does not validate flashing
  or serial behavior on physical hardware.

### Cross-Platform Verification (Host-Side)

- **Windows x86_64 (native):** `cargo fmt --all -- --check`, `cargo clippy --all-targets --locked --offline -- -D warnings`, `cargo test --all-targets --locked --offline` (81/81: 25 unit + 56 integration), `npm test` (98/98), `npm run build`, and `cargo build --release --locked --offline` passed. Release runtime smoke verified `/api/status`, USB doctor (`COM3` -> `do_not_flash`), workspace junction escape rejection, `.astro_build` junction rejection, conflict-safe file operations, live build cancellation, and post-cancel compile recovery.
- **Linux x86_64 (WSL Ubuntu 24.04, Rust 1.101.0, Node 22.24.0):** `cargo fmt --all -- --check`, `cargo clippy --all-targets --locked -- -D warnings`, `cargo test --all-targets --locked` (80/80: 24 unit + 56 integration), `npm test` (98/98), `npm run build`, and `cargo build --release --locked` passed. Linux release smoke verified `/api/status`, `/api/usb/doctor` (no ports), symlink directory/file escape rejection, `.astro_build` symlink rejection, idle cancel, and frontend serving.
- **macOS:** Not runtime-tested. Cross-compilation from Windows was blocked by the missing macOS C compiler/SDK (`ring` build script could not find `cc`). macOS-specific process-group, no-follow, and `renamex_np` code paths were reviewed but not executed.
- These are host-side checks only; they do not validate physical hardware, flashing, or serial behavior.

## Status Legend

- **PASS** — Executed on the listed hardware/toolchain with captured evidence.
- **FAIL** — Executed and failed; include the failing command and error output.
- **BLOCKED** — Could not execute because a prerequisite (toolchain, board,
  driver, or permission) was missing.
- **NOT TESTED** — Not executed yet.
- **SIMULATED ONLY** — Verified only against the built-in simulator, unit tests,
  or host-side tooling; not physical hardware.

## Board Matrix

| Board | FQBN | Required core / compiler | Compilation | Upload | Serial | Telemetry | Reconnection | Physical | Test date | Test environment | Evidence | Final status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| ESP32 DevKit v1 | `esp32:esp32:esp32` | `esp32:esp32` 4.0.0 + `xtensa-esp-elf` (not installed) | BLOCKED | BLOCKED | BLOCKED | BLOCKED | BLOCKED | BLOCKED | 2026-12-26 | Windows x86_64; no board; core not installed | None | BLOCKED |
| ESP32-S3 DevKitC | `esp32:esp32:esp32s3` | `esp32:esp32` 4.0.0 + `xtensa-esp-elf` (not installed) | BLOCKED | BLOCKED | BLOCKED | BLOCKED | BLOCKED | BLOCKED | 2026-12-26 | Windows x86_64; no board; core not installed | None | BLOCKED |
| Teensy 4.1 | `teensy:avr:teensy41` | `teensy:avr` 1.56.2 + `teensy-compile` (not installed) | BLOCKED | BLOCKED | BLOCKED | BLOCKED | BLOCKED | BLOCKED | 2026-12-26 | Windows x86_64; no board; core not installed | None | BLOCKED |
| Raspberry Pi Pico (RP2040) | `rp2040:rp2040:rpipico` | `rp2040:rp2040` 6.5.0 + `pqt-gcc` (not installed) | BLOCKED | BLOCKED | BLOCKED | BLOCKED | BLOCKED | BLOCKED | 2026-12-26 | Windows x86_64; no board; core not installed | None | BLOCKED |
| STM32F103C8 Blue Pill | `STMicroelectronics:stm32:GenF1` | `STMicroelectronics:stm32` 2.0.0 + `xpack-arm-none-eabi-gcc` (not installed) | BLOCKED | BLOCKED | BLOCKED | BLOCKED | BLOCKED | BLOCKED | 2026-12-26 | Windows x86_64; no board; core not installed | None | BLOCKED |
| Arduino Uno R3 | `arduino:avr:uno` | `arduino:avr` 1.8.8 + `avr-gcc` 7.3.0 | PASS | BLOCKED | BLOCKED | BLOCKED | BLOCKED | BLOCKED | 2026-12-26 | Windows x86_64; no board; AVR core installed | Compilation Evidence § Uno | BLOCKED (hardware unavailable) |
| Arduino Nano | `arduino:avr:nano` | `arduino:avr` 1.8.8 + `avr-gcc` 7.3.0 | PASS | BLOCKED | BLOCKED | BLOCKED | BLOCKED | BLOCKED | 2026-12-26 | Windows x86_64; no board; AVR core installed | Compilation Evidence § Nano | BLOCKED (hardware unavailable) |
| Arduino Mega 2560 | `arduino:avr:mega` | `arduino:avr` 1.8.8 + `avr-gcc` 7.3.0 | PASS | BLOCKED | BLOCKED | BLOCKED | BLOCKED | BLOCKED | 2026-12-26 | Windows x86_64; no board; AVR core installed | Compilation Evidence § Mega | BLOCKED (hardware unavailable) |

## Compilation Evidence (Host Toolchain Only)

Compilation proves the selected core/compiler can build the validation sketch.
It does **not** prove firmware upload, serial communication, telemetry, or
physical board behavior.

- **Toolchain:** `arduino-cli` 1.6.1 (commit `36efbd95c`), `arduino:avr` 1.8.8,
  `avr-gcc` 7.3.0 (Atmel 3.6.1 Arduino7), `avrdude` 8.0.0-arduino1.
- **Isolation:** `arduino-cli` and its data/download directories were installed
  under a local validation workspace, not on the global `PATH` and not in the
  global Arduino data directory.
- **Sketch:** `sketches/bldc_pid_controller/bldc_pid_controller.ino` for all
  three AVR boards; `examples/arduino_cobs.ino` (copied into a folder named
  `arduino_cobs` because `arduino-cli` requires the sketch folder name to match
  the `.ino` file) for the Uno telemetry example.

Exact command shape (run from the repository root; `$ARDUINO_CLI` and
`$ARDUINO_CONFIG` point to the isolated local install and its config file):

```bash
"$ARDUINO_CLI" --config-file "$ARDUINO_CONFIG" compile \
  --fqbn arduino:avr:uno \
  --output-dir "$OUT/uno" \
  sketches/bldc_pid_controller/bldc_pid_controller.ino
```

| Target | FQBN | Sketch | Result | Flash / RAM output |
| :--- | :--- | :--- | :--- | :--- |
| Arduino Uno R3 | `arduino:avr:uno` | `bldc_pid_controller.ino` | PASS (exit 0) | 7,590 bytes (23%) flash; 322 bytes (15%) RAM |
| Arduino Nano | `arduino:avr:nano` | `bldc_pid_controller.ino` | PASS (exit 0) | 7,590 bytes (24%) flash; 322 bytes (15%) RAM |
| Arduino Mega 2560 | `arduino:avr:mega` | `bldc_pid_controller.ino` | PASS (exit 0) | 8,068 bytes (3%) flash; 322 bytes (3%) RAM |
| Arduino Uno R3 | `arduino:avr:uno` | `arduino_cobs.ino` | PASS (exit 0) | 7,216 bytes (22%) flash; 284 bytes (13%) RAM |

Raw compile logs and `.hex`/`.elf` outputs were retained in the validator's
local workspace outside the repository. No upload was attempted because no
supported board is attached.

## Simulated and Host-Side Coverage (Not Hardware Validation)

| Check | Status | Evidence |
| :--- | :--- | :--- |
| Rust unit + integration tests (Windows) | SIMULATED ONLY | `cargo test --all-targets --locked`: 81 passed (25 unit + 56 integration) |
| Rust unit + integration tests (Linux WSL) | SIMULATED ONLY | `cargo test --all-targets --locked`: 80 passed (24 unit + 56 integration) |
| Web unit tests | SIMULATED ONLY | `cd web && npm test`: 98 passed |
| Built-in 1 kHz simulator | SIMULATED ONLY | `astro --demo`; `/api/status` reports `SIMULATOR (1000 Hz)` |
| COBS + CRC-16 wire benchmark | SIMULATED ONLY | `astro --bench`: 1,000,000 packets in 0.672 s; 1,487,437 packets/sec; 73.76 MiB/sec |
| Serial port enumeration | SIMULATED ONLY | `astro --list-ports` returned `COM3` (Intel AMT SOL, not an MCU) |

## Required Tools and Connections

### Tools

- Rust stable toolchain and Node.js 20+/22+ for building ASTRO.
- `arduino-cli` on `PATH` with the target board core installed. ASTRO's
  Toolchain Manager adds the official board-manager URL automatically for
  ESP32, Teensy, RP2040, and STM32; manual CLI installs can use:
  - `arduino-cli core install esp32:esp32`
  - `arduino-cli core install arduino:avr`
  - `arduino-cli core install teensy:avr --additional-urls https://www.pjrc.com/teensy/package_teensy_index.json`
  - `arduino-cli core install rp2040:rp2040 --additional-urls https://github.com/earlephilhower/arduino-pico/releases/download/global/package_rp2040_index.json`
  - `arduino-cli core install STMicroelectronics:stm32 --additional-urls https://github.com/stm32duino/BoardManagerFiles/raw/main/package_stmicroelectronics_index.json`
- A data-capable USB cable for the target board.
- Optional USB-UART adapter (CH340, CP2102, FTDI) if the board lacks native USB.
- Optional external sensors/actuators only after the basic blink/telemetry test
  passes.

### Connections

- Connect the board directly to the host USB port; avoid unpowered hubs during
  flashing.
- Confirm the board appears as a new port with `astro --list-ports` and
  `astro --usb-doctor` (or `GET /api/usb/doctor`).
- For external sensors, share GND, verify 3.3 V vs 5 V logic levels, and do not
  connect motors/servos until the basic firmware upload and serial test pass.
- For OTA, connect the board to the same trusted network and confirm its IP
  address/hostname before uploading.

## Exact Test Procedure and Commands

Start ASTRO on loopback (default `127.0.0.1:7331`):

```bash
./target/release/astro --port 7331 --workspace sketches
```

For remote/LAN testing, bind explicitly with authentication and keep the token
out of shared logs:

```bash
./target/release/astro --host 0.0.0.0 --port 7331 --auth-token "$ASTRO_AUTH_TOKEN"
```

### 1. Identify the board and port

```bash
./target/release/astro --list-ports
curl -s http://127.0.0.1:7331/api/status
curl -s http://127.0.0.1:7331/api/usb/doctor
```

Expected: the target board appears as a new COM/tty/USB port and `/api/status`
lists the expected board FQBN. If only `COM3` (Intel AMT SOL) or no port appears,
stop: the board is not detected.

### 2. Compile a starter sketch

```bash
curl -s -X POST http://127.0.0.1:7331/api/compile \
  -H "Content-Type: application/json" \
  -d '{"file_path":"bldc_pid_controller/bldc_pid_controller.ino","fqbn":"esp32:esp32:esp32"}'
```

Expected: `success: true`, `toolchain_found: true`, compiler output with flash/RAM
usage, and `error_kind` absent. A missing `arduino-cli` returns
`toolchain_found: false`; a compile error returns `success: false` with
`error_kind: "compile_failed"`.

### 3. Upload firmware with an approval grant

```bash
APPROVAL=$(curl -s -X POST http://127.0.0.1:7331/api/approvals \
  -H "Content-Type: application/json" \
  -d '{"operation":"upload_sketch","target":"COM5","params":{"file_path":"bldc_pid_controller/bldc_pid_controller.ino","fqbn":"esp32:esp32:esp32","port":"COM5"}}')
TOKEN=$(node -e 'console.log(JSON.parse(process.argv[1]).token)' "$APPROVAL")
curl -s -X POST http://127.0.0.1:7331/api/upload \
  -H "Content-Type: application/json" \
  -H "X-Astro-Approval: $TOKEN" \
  -d '{"file_path":"bldc_pid_controller/bldc_pid_controller.ino","fqbn":"esp32:esp32:esp32","port":"COM5"}'
```

Replace `COM5` with the detected port. Expected: `success: true` and the board
resets/runs the sketch. A missing/wrong approval returns HTTP 403
`approval_required`/`approval_mismatch`; a busy port returns
`error_kind: "device_unavailable"`.

### 4. Connect serial telemetry

```bash
APPROVAL=$(curl -s -X POST http://127.0.0.1:7331/api/approvals \
  -H "Content-Type: application/json" \
  -d '{"operation":"connect_serial","target":"COM5","params":{"mode":"serial","port":"COM5","baud":921600}}')
TOKEN=$(node -e 'console.log(JSON.parse(process.argv[1]).token)' "$APPROVAL")
curl -s -X POST http://127.0.0.1:7331/api/connect \
  -H "Content-Type: application/json" \
  -H "X-Astro-Approval: $TOKEN" \
  -d '{"mode":"serial","port":"COM5","baud":921600}'
```

Expected: HTTP 200 with `transport: "SERIAL (COM5 @ 921600 baud)"`; `/api/status`
shows increasing `total_frames`, `crc_errors: 0`, and `dropped_frames` stable.
Test COBS + CRC-16 (`examples/arduino_cobs.ino`), key-value text
(`pitch:12.4 roll:-1.2 pwm:180`), and CSV text (`12.4,-1.2,180`).

### 5. Send serial commands

```bash
APPROVAL=$(curl -s -X POST http://127.0.0.1:7331/api/approvals \
  -H "Content-Type: application/json" \
  -d '{"operation":"serial_send","target":"serial","params":{"line":"SET kp 4.5"}}')
TOKEN=$(node -e 'console.log(JSON.parse(process.argv[1]).token)' "$APPROVAL")
curl -s -X POST http://127.0.0.1:7331/api/serial/send \
  -H "Content-Type: application/json" \
  -H "X-Astro-Approval: $TOKEN" \
  -d '{"line":"SET kp 4.5"}'
```

Expected: HTTP 200 `{ "ok": true }` and the board/simulator acknowledges the
command. Raw serial writes over WebSocket are intentionally rejected.

### 6. Reconnection test

1. Keep ASTRO open and streaming serial telemetry.
2. Unplug the USB cable for 5 seconds and reconnect it.
3. Confirm the serial transport reconnects automatically and `/api/status`
   resumes increasing `total_frames` without restarting ASTRO.
4. If the port name changes, refresh ports and reconnect with a new approval
   grant.

### 7. OTA test (only on boards with OTA support)

```bash
APPROVAL=$(curl -s -X POST http://127.0.0.1:7331/api/approvals \
  -H "Content-Type: application/json" \
  -d '{"operation":"upload_ota","target":"192.168.1.42","params":{"file_path":"bldc_pid_controller/bldc_pid_controller.ino","fqbn":"esp32:esp32:esp32","host_ip":"192.168.1.42"}}')
TOKEN=$(node -e 'console.log(JSON.parse(process.argv[1]).token)' "$APPROVAL")
curl -s -X POST http://127.0.0.1:7331/api/upload-ota \
  -H "Content-Type: application/json" \
  -H "X-Astro-Approval: $TOKEN" \
  -d '{"file_path":"bldc_pid_controller/bldc_pid_controller.ino","fqbn":"esp32:esp32:esp32","host_ip":"192.168.1.42"}'
```

Expected: `success: true` and the board reboots into the new firmware. Confirm
the IP/hostname belongs to the target board before flashing.

### 8. MCP hardware path

```bash
./target/release/astro --mcp --workspace sketches --mcp-allow-upload
```

Send `initialize`, `tools/list`, and `tools/call` for `upload_sketch` with the
detected `file_path`, `fqbn`, and `port`. Without `--mcp-allow-upload`, the tool
must return `isError: true` with the opt-in message.

## Expected Outcomes and Failure Interpretation

- **Compile succeeds, upload fails with `device_unavailable`:** port busy, wrong
  port, driver issue, or board in bootloader mode; close other serial monitors
  and retry.
- **Upload succeeds but no telemetry:** check baud rate, sketch wiring, and
  whether the sketch prints CSV/KV/COBS frames; confirm `/api/status` transport
  label and `total_frames`.
- **CRC errors increase:** check baud rate, cable quality, grounding, and that
  only one telemetry format is active per stream.
- **Reconnect fails:** confirm the OS re-enumerates the port and refresh the
  port list; check USB power and cable.
- **OTA fails:** confirm board and host are on the same network, IP/hostname is
  correct, and OTA is enabled in the sketch.
- **Approval errors:** request a fresh grant with the exact operation, target,
  and parameters; grants are single-use and expire after 120 seconds.

## Evidence Collection

For each board, record:

```text
Board:
FQBN:
arduino-cli version:
Core version:
Host OS / date:
USB VID/PID and port:
Sketch:
Compile result (PASS/FAIL, flash/RAM, log path):
Upload result (PASS/FAIL, port, log path):
Serial COBS result:
Serial KV result:
Serial CSV result:
Mixed log/binary result:
1 kHz sustained result (duration, drops, reconnects):
Reconnect result:
UDP result:
OTA result:
Physical notes:
Evidence files:
```

Attach or link the raw compile/upload output, `/api/status` JSON snapshots, and
serial captures. Do not mark a board PASS from compilation alone.

## Safety Considerations

- Identify the board and port before uploading; never flash an unidentified
  device (for example, `COM3` Intel AMT SOL on this host).
- Preserve existing firmware where practical; keep a known-good sketch and
  record the original state.
- Disconnect motors, heaters, and high-power actuators for the first flash and
  telemetry test.
- Verify 3.3 V vs 5 V logic levels and common ground before connecting sensors.
- Do not connect or disconnect wiring while the board is powered.
- Use only trusted `arduino-cli` cores and library sources; review custom
  library URLs/ZIPs before installation.
- Do not publish hardware evidence containing tokens, Wi-Fi credentials, or
  personal paths.

## Current Blockers

- **Physical hardware:** no supported MCU board or USB-serial adapter is
  attached; only Intel AMT SOL (`COM3`) is present. Do not flash `COM3`.
- **Toolchains:** only `arduino:avr` 1.8.8 is installed. The following required
  cores/toolchains are not installed in the isolated validation toolchain:
  - `esp32:esp32` 4.0.0 + `xtensa-esp-elf` (ESP32 DevKit v1, ESP32-S3 DevKitC)
  - `teensy:avr` 1.56.2 + `teensy-compile` (Teensy 4.1)
  - `rp2040:rp2040` 6.5.0 + `pqt-gcc` (Raspberry Pi Pico)
  - `STMicroelectronics:stm32` 2.0.0 + `xpack-arm-none-eabi-gcc` (STM32F103C8 Blue Pill)
- **Result:** compilation is **PASS** for Arduino Uno R3, Arduino Nano, and
  Arduino Mega 2560 (and the Uno COBS example); compilation is **BLOCKED** for
  the other five boards. Upload, serial communication, telemetry, reconnection,
  and physical behavior are **BLOCKED** for every board because no supported
  hardware is attached.
- **Required to finish:** connect each supported board with a data-capable USB
  cable (or a known USB-UART adapter), install the matching core/toolchain, and
  execute the procedure above. Do not mark a board PASS from compilation alone.
