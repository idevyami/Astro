use serde::{Deserialize, Serialize};
use std::path::Path;
use tokio::process::Command;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DecodedFrame {
    pub addr: String,
    pub function: String,
    pub location: String,
    pub line: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CrashDiagnosis {
    pub kind: String,
    pub severity: String,
    pub title: String,
    pub summary: String,
    pub fixes: Vec<String>,
    pub backtrace_addrs: Vec<String>,
    pub decoded_frames: Vec<DecodedFrame>,
    pub raw_excerpt: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HeapHealth {
    pub free_heap: Option<u64>,
    pub max_alloc_heap: Option<u64>,
    pub fragmentation_pct: Option<f32>,
    pub reset_reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiagnosticsReport {
    pub issues: Vec<CrashDiagnosis>,
    pub heap: HeapHealth,
}

pub fn extract_backtrace_addrs(log: &str) -> Vec<String> {
    let mut addrs = Vec::new();
    for line in log.lines() {
        if line.contains("Backtrace:") || line.contains("PC      :") || line.contains("EXCVADDR:") {
            for token in line.split_whitespace() {
                let first = token.split(':').next().unwrap_or("");
                let hex_part = first
                    .strip_prefix("0x")
                    .or_else(|| first.strip_prefix("0X"));
                if let Some(hex) = hex_part {
                    if hex.starts_with('4')
                        && hex.len() >= 6
                        && hex.len() <= 8
                        && hex.chars().all(|c| c.is_ascii_hexdigit())
                    {
                        let normalized = format!("0x{}", hex.to_ascii_lowercase());
                        if !addrs.contains(&normalized) {
                            addrs.push(normalized);
                        }
                    }
                }
            }
        }
    }
    addrs
}

pub fn parse_heap_health(log: &str) -> HeapHealth {
    let mut free_heap = None;
    let mut max_alloc_heap = None;
    let mut reset_reason = None;

    for line in log.lines() {
        let lower = line.to_lowercase();
        if let Some(v) = extract_first_u64_after(&lower, "free_heap")
            .or_else(|| extract_first_u64_after(&lower, "freeheap"))
        {
            free_heap = Some(v);
        }
        if let Some(v) = extract_first_u64_after(&lower, "max_alloc_heap")
            .or_else(|| extract_first_u64_after(&lower, "max_alloc"))
            .or_else(|| extract_first_u64_after(&lower, "maxallocheap"))
        {
            max_alloc_heap = Some(v);
        }
        if lower.contains("rst:0x") {
            reset_reason = Some(line.trim().to_string());
        }
    }

    let fragmentation_pct = match (free_heap, max_alloc_heap) {
        (Some(free), Some(max_alloc)) if free > 0 && max_alloc <= free => {
            Some(((1.0 - (max_alloc as f64 / free as f64)) * 100.0) as f32)
        }
        _ => None,
    };

    HeapHealth {
        free_heap,
        max_alloc_heap,
        fragmentation_pct,
        reset_reason,
    }
}

fn extract_first_u64_after(text: &str, anchor: &str) -> Option<u64> {
    let idx = text.find(anchor)?;
    let tail = &text[idx + anchor.len()..];
    let digits: String = tail
        .chars()
        .skip_while(|c| c.is_ascii_alphanumeric() || *c == '_')
        .skip_while(|c| !c.is_ascii_digit())
        .take_while(|c| c.is_ascii_digit())
        .collect();
    digits.parse::<u64>().ok()
}

pub fn analyze_serial_log_sync(log: &str) -> DiagnosticsReport {
    let mut issues = Vec::new();
    let lower = log.to_lowercase();
    let addrs = extract_backtrace_addrs(log);

    if lower.contains("brownout detector was triggered") {
        issues.push(CrashDiagnosis {
            kind: "brownout".into(),
            severity: "critical".into(),
            title: "ESP32 Brownout Reset (3.3V Rail Sag)".into(),
            summary: "The 3.3V supply dipped below ~2.43V, usually during Wi-Fi TX bursts or motor/servo startup inrush current.".into(),
            fixes: vec![
                "Use a shorter, thicker data USB cable or a dedicated 5V/2A power supply.".into(),
                "Power servos/motors from a separate BEC/buck rail and tie GND together (never power motors from the board 5V/3.3V pin).".into(),
                "Add a 470uF–1000uF electrolytic + 100nF ceramic capacitor across the power rail.".into(),
            ],
            backtrace_addrs: vec![],
            decoded_frames: vec![],
            raw_excerpt: find_matching_excerpt(log, "brownout"),
        });
    }

    if lower.contains("cache disabled but cached memory region accessed") {
        issues.push(CrashDiagnosis {
            kind: "iram_attr".into(),
            severity: "critical".into(),
            title: "ISR Missing IRAM_ATTR (Flash Cache Panic)".into(),
            summary: "An interrupt service routine (ISR) executed code stored in SPI Flash while flash cache was disabled.".into(),
            fixes: vec![
                "Add `IRAM_ATTR` before every interrupt handler function: `void IRAM_ATTR onEncoderPulse() { ... }`.".into(),
                "Never call `Serial.print()`, `delay()`, or allocate `String` inside an ISR — set a `volatile bool` flag and handle it in `loop()`.".into(),
            ],
            backtrace_addrs: addrs.clone(),
            decoded_frames: vec![],
            raw_excerpt: find_matching_excerpt(log, "cache disabled"),
        });
    }

    if lower.contains("stack canary watchpoint triggered") {
        issues.push(CrashDiagnosis {
            kind: "stack_canary".into(),
            severity: "critical".into(),
            title: "FreeRTOS Task Stack Overflow (Stack Canary)".into(),
            summary: "A FreeRTOS task exceeded its allocated stack bytes, typically from large local arrays, deep recursion, or heavy `String`/JSON buffers.".into(),
            fixes: vec![
                "Increase task stack size in `xTaskCreatePinnedToCore(..., 8192, ...)` (default loop stack is 8KB).".into(),
                "Move large arrays (`float buf[1024]`) out of function scope into `static` or global memory.".into(),
            ],
            backtrace_addrs: addrs.clone(),
            decoded_frames: vec![],
            raw_excerpt: find_matching_excerpt(log, "stack canary"),
        });
    }

    if lower.contains("task watchdog got triggered") || lower.contains("interrupt wdt timeout") {
        issues.push(CrashDiagnosis {
            kind: "watchdog".into(),
            severity: "critical".into(),
            title: "Watchdog Timer Reset (Blocking Loop)".into(),
            summary: "A tight `while(...)` loop starved the FreeRTOS IDLE task and prevented the watchdog from being fed.".into(),
            fixes: vec![
                "Replace busy-wait `while()` loops with non-blocking `millis()`/`micros()` state machines.".into(),
                "Call `vTaskDelay(1)` or `yield()` inside long-running FreeRTOS tasks so IDLE can reset the WDT.".into(),
            ],
            backtrace_addrs: addrs.clone(),
            decoded_frames: vec![],
            raw_excerpt: find_matching_excerpt(log, "watchdog"),
        });
    }

    if lower.contains("guru meditation error") {
        let subtype = if lower.contains("loadprohibited") {
            "LoadProhibited (NULL or invalid pointer dereference)"
        } else if lower.contains("storeprohibited") {
            "StoreProhibited (writing to NULL or read-only memory)"
        } else if lower.contains("integerdividebyzero") {
            "IntegerDivideByZero (check encoder dt or denominator == 0)"
        } else if lower.contains("illegalinstruction") {
            "IllegalInstruction (corrupted function pointer or stack)"
        } else {
            "CPU Panic Exception"
        };

        issues.push(CrashDiagnosis {
            kind: "guru_meditation".into(),
            severity: "critical".into(),
            title: format!("Guru Meditation Error: {}", subtype),
            summary: "The ESP32 CPU hit an unhandled hardware exception. Check pointer initialization, array bounds, and divide-by-zero guards.".into(),
            fixes: vec![
                "Verify every pointer and sensor object is initialized before calling methods on it.".into(),
                "Guard all divisions (`if (dt > 1e-6f)`) and clamp array indices before read/write.".into(),
                "Click 'Diagnose & Patch' to send the decoded backtrace and active sketch to ASTRO Agent.".into(),
            ],
            backtrace_addrs: addrs.clone(),
            decoded_frames: vec![],
            raw_excerpt: find_matching_excerpt(log, "guru meditation"),
        });
    }

    if lower.contains("i2c")
        && (lower.contains("nack") || lower.contains("timeout") || lower.contains("bus error"))
    {
        issues.push(CrashDiagnosis {
            kind: "i2c_error".into(),
            severity: "warning".into(),
            title: "I2C Bus NACK / Timeout Detected".into(),
            summary: "An I2C sensor did not acknowledge its address or the SDA/SCL lines hung low.".into(),
            fixes: vec![
                "Verify SDA/SCL wiring (ESP32 default: GPIO 21 SDA, GPIO 22 SCL) and common GND.".into(),
                "Add 4.7kΩ pull-up resistors to 3.3V on both SDA and SCL if using bare modules or long wires.".into(),
                "Run ASTRO's 1-Click I2C Bus Scanner to confirm the exact 7-bit sensor address.".into(),
            ],
            backtrace_addrs: vec![],
            decoded_frames: vec![],
            raw_excerpt: find_matching_excerpt(log, "i2c"),
        });
    }

    if lower.contains("hardfault")
        || lower.contains("busfault")
        || lower.contains("usagefault")
        || lower.contains("memmanage")
    {
        issues.push(CrashDiagnosis {
            kind: "arm_hardfault".into(),
            severity: "critical".into(),
            title: "ARM Cortex-M HardFault / BusFault Exception".into(),
            summary: "An ARM Cortex-M MCU (Teensy 4.1 / STM32 / RP2040) triggered a fault exception — commonly caused by NULL/unaligned pointer access, divide-by-zero, or accessing an unclocked peripheral.".into(),
            fixes: vec![
                "Check all pointers, DMA buffers, and array bounds before dereferencing.".into(),
                "Ensure peripheral clocks (I2C/SPI/CAN) are initialized in `setup()` before reading registers.".into(),
                "Verify stack size if running FreeRTOS or large local arrays on STM32 (20KB RAM).".into(),
            ],
            backtrace_addrs: addrs.clone(),
            decoded_frames: vec![],
            raw_excerpt: find_matching_excerpt(log, "fault"),
        });
    }

    if lower.contains("*** panic ***")
        || lower.contains("hard_assertion_failure")
        || lower.contains("assertion \"")
    {
        issues.push(CrashDiagnosis {
            kind: "rp2040_panic".into(),
            severity: "critical".into(),
            title: "RP2040 / Pico SDK Panic or Assertion Failure".into(),
            summary: "Raspberry Pi Pico halted on an SDK panic or failed runtime assertion (commonly invalid PIO/DMA/GPIO configuration or out-of-memory).".into(),
            fixes: vec![
                "Check the printed file/line in the assertion message and validate pin numbers (ADC is GP26–GP28 only).".into(),
                "Ensure PIO state machines and DMA channels are claimed without conflicts.".into(),
            ],
            backtrace_addrs: vec![],
            decoded_frames: vec![],
            raw_excerpt: find_matching_excerpt(log, "panic"),
        });
    }

    if lower.contains("can bus-off")
        || lower.contains("twai_alert_bus_off")
        || (lower.contains("twai")
            && (lower.contains("esp_err_invalid_state") || lower.contains("ret=263")))
        || (lower.contains("mcp2515") && (lower.contains("fail") || lower.contains("error")))
    {
        issues.push(CrashDiagnosis {
            kind: "can_bus_fault".into(),
            severity: "warning".into(),
            title: "CAN / TWAI Bus-Off or Error Passive Fault (TEC >= 256)".into(),
            summary: "CAN/TWAI controller entered Bus-Off (ESP_ERR_INVALID_STATE / ret=263) due to missing ACK, baud mismatch, clock drift, or missing 120Ω termination.".into(),
            fixes: vec![
                "Verify 120Ω termination resistors at both physical ends (60Ω differential) and measure idle CAN_H = CAN_L = 2.5V ± 0.1V.".into(),
                "On ESP32 TWAI, monitor `TWAI_ALERT_BUS_OFF` and call `twai_initiate_recovery()` so the robot does not freeze permanently.".into(),
                "Match oscillator crystal (`MCP_8MHZ` vs `MCP_16MHZ` / STM32 HSE) and confirm at least two active nodes exist for hardware ACK.".into(),
            ],
            backtrace_addrs: vec![],
            decoded_frames: vec![],
            raw_excerpt: find_matching_excerpt(log, "can"),
        });
    }

    if lower.contains("overcurrent")
        || lower.contains("overtemp")
        || lower.contains("foc align fail")
        || lower.contains("vesc fault")
    {
        issues.push(CrashDiagnosis {
            kind: "motor_driver_fault".into(),
            severity: "critical".into(),
            title: "Motor Driver / ESC Overcurrent or FOC Fault".into(),
            summary: "Motor controller reported an overcurrent, overtemperature, or SimpleFOC sensor alignment failure.".into(),
            fixes: vec![
                "Lower `motor.voltage_limit` and `motor.voltage_sensor_align` (e.g. 2–3V) during initial FOC calibration.".into(),
                "Verify magnetic encoder (AS5600) magnet distance (0.5–2.0 mm) and check motor phase continuity.".into(),
            ],
            backtrace_addrs: vec![],
            decoded_frames: vec![],
            raw_excerpt: find_matching_excerpt(log, "fault"),
        });
    }

    if (lower.contains("ledcsetup") || lower.contains("ledcattachpin"))
        && lower.contains("not declared")
    {
        issues.push(CrashDiagnosis {
            kind: "esp32_core3_ledc".into(),
            severity: "critical".into(),
            title: "ESP32 Arduino Core v3.x LEDC API Breakage".into(),
            summary: "`ledcSetup()` and `ledcAttachPin()` were removed in Arduino-ESP32 Core v3.0+. PWM is now managed per pin instead of per channel.".into(),
            fixes: vec![
                "Replace `ledcSetup(ch, freq, res)` + `ledcAttachPin(pin, ch)` with a single call: `ledcAttach(pin, freq, res);`.".into(),
                "IMPORTANT: `ledcWrite(pin, duty)` in Core v3.x takes the GPIO PIN number, NOT the channel number!".into(),
                "Update outdated libraries (like older ESP32Servo) from Library Manager.".into(),
            ],
            backtrace_addrs: vec![],
            decoded_frames: vec![],
            raw_excerpt: find_matching_excerpt(log, "ledc"),
        });
    }

    if (lower.contains("i2c") || lower.contains("wire"))
        && (lower.contains("esp_err_timeout")
            || lower.contains("bus busy")
            || lower.contains("sda stuck")
            || lower.contains("nack"))
    {
        issues.push(CrashDiagnosis {
            kind: "i2c_bus_hang".into(),
            severity: "warning".into(),
            title: "I2C Bus Timeout / SDA Stuck Low or Missing ACK".into(),
            summary: "I2C transaction timed out or received NACK—commonly caused by a slave holding SDA low after a mid-byte reset, missing pull-up resistors, or excessive bus capacitance.".into(),
            fixes: vec![
                "Add external 2.2 kΩ–4.7 kΩ pull-up resistors on SDA and SCL to 3.3V (do not rely on weak 45 kΩ internal pull-ups).".into(),
                "Set `Wire.setTimeOut(50);` so a stuck sensor cannot freeze the main robotics control loop.".into(),
                "Perform a 9-clock SCL bit-bang recovery sequence at boot to release any slave stuck mid-byte.".into(),
            ],
            backtrace_addrs: vec![],
            decoded_frames: vec![],
            raw_excerpt: find_matching_excerpt(log, "i2c"),
        });
    }

    if lower.contains("esp_err_no_mem")
        || lower.contains("pvportmalloc")
        || lower.contains("out of memory")
        || (lower.contains("mbedtls") && lower.contains("alloc"))
    {
        issues.push(CrashDiagnosis {
            kind: "heap_exhaustion".into(),
            severity: "critical".into(),
            title: "FreeRTOS / Heap Memory Exhaustion (ESP_ERR_NO_MEM)".into(),
            summary: "Dynamic allocation failed due to DRAM exhaustion or heap fragmentation (often triggered by String concatenation, TLS/Wi-Fi buffers, or oversized FreeRTOS tasks).".into(),
            fixes: vec![
                "Check contiguous free memory with `heap_caps_get_largest_free_block(MALLOC_CAP_8BIT)` and eliminate `String` reallocations in `loop()`.".into(),
                "Move large buffers to PSRAM (`ps_malloc` / `MALLOC_CAP_SPIRAM`) or allocate tasks statically with `xTaskCreateStatic()`.".into(),
                "Audit stack watermarks with `uxTaskGetStackHighWaterMark(NULL)` and trim unused task stack overhead.".into(),
            ],
            backtrace_addrs: vec![],
            decoded_frames: vec![],
            raw_excerpt: find_matching_excerpt(log, "mem"),
        });
    }

    if lower.contains("timed out waiting for packet header")
        || lower.contains("wrong boot mode detected")
    {
        issues.push(CrashDiagnosis {
            kind: "esp32_boot_mode".into(),
            severity: "critical".into(),
            title: "ESP32 Failed to Enter ROM Download Mode".into(),
            summary: "esptool could not sync with the ESP32 bootloader because GPIO0 was not pulled LOW during reset, a strapping pin conflicted, or the USB cable is charge-only.".into(),
            fixes: vec![
                "Hold the BOOT (IO0) button, tap EN/RST, then release BOOT once 'Connecting...' finishes.".into(),
                "Disconnect anything pulling GPIO12 HIGH or GPIO2 HIGH during flashing.".into(),
                "Try a short, known-good data USB cable and close any other Serial Monitor holding the COM port.".into(),
            ],
            backtrace_addrs: vec![],
            decoded_frames: vec![],
            raw_excerpt: find_matching_excerpt(log, "packet header"),
        });
    }

    if lower.contains("stk500_getsync") || lower.contains("not in sync") {
        issues.push(CrashDiagnosis {
            kind: "avr_old_bootloader".into(),
            severity: "critical".into(),
            title: "AVR Upload Sync Failure (Nano Old Bootloader / UART0)".into(),
            summary: "avrdude failed to sync with ATmega328P. Most CH340 Arduino Nano clones ship with the Old Bootloader (57600 baud instead of 115200).".into(),
            fixes: vec![
                "For Arduino Nano clones, use FQBN `arduino:avr:nano:cpu=atmega328old` (57600 baud).".into(),
                "Disconnect any wires from D0 (RX0) and D1 (TX1) during upload.".into(),
            ],
            backtrace_addrs: vec![],
            decoded_frames: vec![],
            raw_excerpt: find_matching_excerpt(log, "stk500"),
        });
    }

    if lower.contains("unexpected idcode")
        || lower.contains("no st-link detected")
        || lower.contains("device descriptor request failed")
    {
        issues.push(CrashDiagnosis {
            kind: "stm32_clone_swd".into(),
            severity: "warning".into(),
            title: "STM32 Blue Pill USB R10 Bug or Clone IDCODE Mismatch".into(),
            summary: "STM32 flash/USB enumeration failed — commonly caused by the famous R10 10kΩ USB pull-up resistor bug or a CS32F103/CKS32 clone chip.".into(),
            fixes: vec![
                "Check Blue Pill R10 on PA12 (USB D+): if it is 10kΩ instead of 1.5kΩ, solder a 1.8kΩ resistor in parallel or flash via ST-Link SWD.".into(),
                "If ST-Link reports unexpected IDCODE (0x2BA01477), the board uses a CS32F103/CKS32 clone — select SWD under reset (hold NRST).".into(),
            ],
            backtrace_addrs: vec![],
            decoded_frames: vec![],
            raw_excerpt: find_matching_excerpt(log, "idcode"),
        });
    }

    if lower.contains("sketch too big")
        || lower.contains("text section exceeds available space")
        || lower.contains("region `flash' overflowed")
    {
        issues.push(CrashDiagnosis {
            kind: "flash_partition_overflow".into(),
            severity: "critical".into(),
            title: "Firmware Flash Partition Overflow (Sketch Too Big)".into(),
            summary: "Compiled binary exceeded the active Flash app partition (common on ESP32 when combining Wi-Fi + BLE + TLS or on 32KB Arduino Uno/Nano).".into(),
            fixes: vec![
                "On ESP32, switch partition scheme to `Huge APP (3MB No OTA)` or `Minimal SPIFFS` via FQBN option `:PartitionScheme=huge_app`.".into(),
                "Inspect ASTRO's Build Output 'ELF TOP BLOAT' strip to find the largest symbols/libraries consuming Flash.".into(),
            ],
            backtrace_addrs: vec![],
            decoded_frames: vec![],
            raw_excerpt: find_matching_excerpt(log, "sketch too big"),
        });
    }

    let heap = parse_heap_health(log);
    if let Some(frag) = heap.fragmentation_pct {
        if frag >= 45.0 {
            issues.push(CrashDiagnosis {
                kind: "heap_oom".into(),
                severity: "warning".into(),
                title: format!("High Heap Fragmentation ({:.0}%)", frag),
                summary: "Free heap is fragmented into small blocks, which can cause sudden Wi-Fi, TLS, or BLE allocation failures.".into(),
                fixes: vec![
                    "Avoid Arduino `String` concatenation inside `loop()`; use fixed `char buf[128]` with `snprintf()`.".into(),
                    "Pre-allocate buffers once in `setup()` or with `String::reserve()`.".into(),
                ],
                backtrace_addrs: vec![],
                decoded_frames: vec![],
                raw_excerpt: find_matching_excerpt(log, "heap"),
            });
        }
    }

    DiagnosticsReport { issues, heap }
}

fn find_matching_excerpt(log: &str, needle: &str) -> String {
    let lines: Vec<&str> = log.lines().collect();
    for (idx, line) in lines.iter().enumerate() {
        if line.to_lowercase().contains(needle) {
            let start = idx.saturating_sub(1);
            let end = (idx + 4).min(lines.len());
            return lines[start..end].join("\n");
        }
    }
    String::new()
}

/// Attempts to decode ESP32 backtrace addresses using installed `addr2line` toolchains if an `.elf` exists.
pub async fn analyze_serial_log(log: &str, elf_path: Option<&Path>) -> DiagnosticsReport {
    let mut report = analyze_serial_log_sync(log);
    let addrs = extract_backtrace_addrs(log);
    if addrs.is_empty() {
        return report;
    }

    if let Some(elf) = elf_path {
        if elf.exists() {
            let decoded = decode_with_addr2line(elf, &addrs).await;
            if !decoded.is_empty() {
                for issue in &mut report.issues {
                    if !issue.backtrace_addrs.is_empty() {
                        issue.decoded_frames = decoded.clone();
                    }
                }
            }
        }
    }
    report
}

fn discover_arduino15_addr2line_bins() -> Vec<std::path::PathBuf> {
    let mut found = Vec::new();
    let mut roots = Vec::new();
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        roots.push(
            std::path::PathBuf::from(local)
                .join("Arduino15")
                .join("packages")
                .join("esp32")
                .join("tools"),
        );
    }
    if let Ok(home) = std::env::var("HOME") {
        roots.push(
            std::path::PathBuf::from(&home)
                .join(".arduino15")
                .join("packages")
                .join("esp32")
                .join("tools"),
        );
        roots.push(
            std::path::PathBuf::from(home)
                .join("Library")
                .join("Arduino15")
                .join("packages")
                .join("esp32")
                .join("tools"),
        );
    }
    let exe_names = [
        "xtensa-esp32-elf-addr2line.exe",
        "xtensa-esp32s3-elf-addr2line.exe",
        "riscv32-esp-elf-addr2line.exe",
        "xtensa-esp32-elf-addr2line",
        "xtensa-esp32s3-elf-addr2line",
        "riscv32-esp-elf-addr2line",
    ];
    for root in roots {
        let Ok(tools_dir) = std::fs::read_dir(&root) else {
            continue;
        };
        for tool_entry in tools_dir.flatten() {
            let Ok(ver_dir) = std::fs::read_dir(tool_entry.path()) else {
                continue;
            };
            for ver_entry in ver_dir.flatten() {
                let bin_dir = ver_entry.path().join("bin");
                if !bin_dir.is_dir() {
                    continue;
                }
                for name in &exe_names {
                    let cand = bin_dir.join(name);
                    if cand.is_file() {
                        found.push(cand);
                    }
                }
            }
        }
    }
    found
}

async fn decode_with_addr2line(elf: &Path, addrs: &[String]) -> Vec<DecodedFrame> {
    let mut candidates: Vec<std::ffi::OsString> = vec![
        "xtensa-esp32-elf-addr2line".into(),
        "xtensa-esp32s3-elf-addr2line".into(),
        "riscv32-esp-elf-addr2line".into(),
        "addr2line".into(),
    ];
    for path in discover_arduino15_addr2line_bins() {
        candidates.push(path.into_os_string());
    }
    let elf_str = elf.display().to_string();

    for bin in candidates {
        let mut cmd = Command::new(&bin);
        cmd.args(["-pfiaC", "-e", &elf_str]).kill_on_drop(true);
        for a in addrs {
            cmd.arg(a);
        }
        if let Ok(Ok(out)) =
            tokio::time::timeout(std::time::Duration::from_secs(10), cmd.output()).await
        {
            if out.status.success() {
                let stdout = String::from_utf8_lossy(&out.stdout);
                let mut frames = Vec::new();
                for (i, line) in stdout.lines().enumerate() {
                    let addr = addrs.get(i).cloned().unwrap_or_default();
                    let parts: Vec<&str> = line.split(" at ").collect();
                    let function = parts.first().unwrap_or(&"unknown").trim().to_string();
                    let location = parts.get(1).unwrap_or(&"??:?").trim().to_string();
                    let line_num = location
                        .rsplit(':')
                        .next()
                        .and_then(|s| s.split_whitespace().next())
                        .and_then(|s| s.parse::<u32>().ok());
                    frames.push(DecodedFrame {
                        addr,
                        function,
                        location,
                        line: line_num,
                    });
                }
                if !frames.is_empty() {
                    return frames;
                }
            }
        }
    }
    Vec::new()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn crash_doctor_detects_i2c_bus_hang_and_heap_exhaustion() {
        let log = "E (14201) i2c.master: I2C transaction failed: ESP_ERR_TIMEOUT (SDA stuck low)\n\
                   E (14550) wifi: pvPortMalloc failed: ESP_ERR_NO_MEM";
        let report = analyze_serial_log_sync(log);
        let kinds: Vec<&str> = report.issues.iter().map(|i| i.kind.as_str()).collect();
        assert!(
            kinds.contains(&"i2c_bus_hang"),
            "Expected i2c_bus_hang in {kinds:?}"
        );
        assert!(
            kinds.contains(&"heap_exhaustion"),
            "Expected heap_exhaustion in {kinds:?}"
        );
    }
}
