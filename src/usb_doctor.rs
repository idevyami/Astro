use serde::Serialize;
use serialport::{available_ports, SerialPortInfo, SerialPortType};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum FlashVerdict {
    /// Recognized USB-UART bridge or native USB CDC/JTAG device. This is a
    /// candidate only; the user must still confirm the board and FQBN.
    Candidate,
    /// USB serial metadata is incomplete or unrecognized. Do not assume it is
    /// a programmable board.
    Uncertain,
    /// Built-in, virtual, Bluetooth, PCI, or management interface that must not
    /// be used for firmware flashing.
    DoNotFlash,
}

#[derive(Debug, Clone, Serialize)]
pub struct UsbPortDiagnosis {
    pub port_name: String,
    pub chip_family: String,
    pub vid_pid: String,
    pub manufacturer: String,
    pub product: String,
    pub likely_board: String,
    pub driver_hint: String,
    pub boot_sequence: String,
    pub interface_kind: String,
    pub flash_verdict: FlashVerdict,
    pub safety_notes: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct UsbDoctorReport {
    pub status: String, // "ok" | "no_ports" | "warning"
    pub headline: String,
    pub ports: Vec<UsbPortDiagnosis>,
    pub candidate_ports: Vec<String>,
    pub uncertain_ports: Vec<String>,
    pub do_not_flash_ports: Vec<String>,
    pub checklist: Vec<String>,
}

fn default_checklist() -> Vec<String> {
    vec![
        "Charge-only cable check: Many phone USB cables omit D+/D- data wires. Try a known data-sync USB cable.".into(),
        "ESP32 flash stuck at 'Connecting...': Hold BOOT, tap RST once, then release BOOT when upload starts.".into(),
        "Missing COM port on Windows: Install WCH CH340 driver (clones) or Silicon Labs CP210x VCP driver (DevKit v1).".into(),
        "Port busy error: ASTRO auto-releases its own Serial Monitor before flashing, but close Arduino IDE / PuTTY if open.".into(),
        "Never flash built-in, virtual, Bluetooth, PCI, or management interfaces such as Intel AMT SOL. ASTRO marks these do_not_flash from device metadata rather than a hardcoded port name.".into(),
        "A candidate verdict is not proof of board identity. Confirm the selected port and FQBN before uploading firmware.".into(),
    ]
}

fn clean_opt_str(opt: Option<String>, fallback: &str) -> String {
    opt.map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| fallback.to_string())
}

fn natural_port_sort_key(port_name: &str) -> (String, u32, String) {
    let trimmed = port_name.trim();
    let split_idx = trimmed
        .rfind(|c: char| !c.is_ascii_digit())
        .map(|i| i + 1)
        .unwrap_or(0);
    let prefix = trimmed[..split_idx].to_ascii_uppercase();
    let num = trimmed[split_idx..].parse::<u32>().unwrap_or(u32::MAX);
    (prefix, num, trimmed.to_string())
}

pub fn run_usb_doctor() -> UsbDoctorReport {
    match available_ports() {
        Ok(raw_ports) => diagnose_ports(raw_ports),
        Err(err) => UsbDoctorReport {
            status: "warning".into(),
            headline: format!(
                "Unable to enumerate OS serial ports ({}). Check OS USB permissions or reconnect your board.",
                err
            ),
            ports: Vec::new(),
            candidate_ports: Vec::new(),
            uncertain_ports: Vec::new(),
            do_not_flash_ports: Vec::new(),
            checklist: default_checklist(),
        },
    }
}

fn is_intel_amt_sol(manufacturer: &str, product: &str) -> bool {
    let combined = format!("{} {}", manufacturer, product).to_ascii_lowercase();
    combined.contains("intel")
        && (combined.contains("amt")
            || combined.contains("active management")
            || combined.contains("management engine")
            || combined.contains("serial over lan")
            || combined.contains(" sol"))
}

fn is_bluetooth_metadata(manufacturer: &str, product: &str) -> bool {
    let combined = format!("{} {}", manufacturer, product).to_ascii_lowercase();
    combined.contains("bluetooth") || combined.contains("spp")
}

fn is_known_usb_bridge(vid: u16, pid: u16) -> bool {
    matches!(
        (vid, pid),
        (0x1A86, 0x7523)
            | (0x1A86, 0x7522)
            | (0x1A86, 0x5523)
            | (0x1A86, 0x55D4)
            | (0x1A86, 0x55D3)
            | (0x10C4, 0xEA60)
            | (0x10C4, 0xEA70)
            | (0x10C4, 0xEA71)
            | (0x0403, 0x6001)
            | (0x0403, 0x6010)
            | (0x0403, 0x6011)
            | (0x0403, 0x6014)
            | (0x0403, 0x6015)
            | (0x067B, 0x2303)
            | (0x067B, 0x23A3)
            | (0x067B, 0x23C3)
            | (0x0483, 0x5740)
            | (0x0483, 0x374B)
            | (0x0483, 0x374E)
            | (0x0483, 0x374F)
    )
}

fn is_known_native_usb(vid: u16, pid: u16) -> bool {
    vid == 0x2E8A
        || vid == 0x303A
        || vid == 0x2341
        || vid == 0x2A03
        || (vid == 0x16C0 && (0x0476..=0x048C).contains(&pid))
}

fn classify_usb_interface(
    vid: u16,
    pid: u16,
    manufacturer: &str,
    product: &str,
) -> (&'static str, FlashVerdict, Vec<String>) {
    if is_intel_amt_sol(manufacturer, product) {
        return (
            "intel_amt_sol",
            FlashVerdict::DoNotFlash,
            vec![
                "Intel AMT Serial-over-LAN is a management interface, not a programmable USB board."
                    .to_string(),
            ],
        );
    }
    if is_bluetooth_metadata(manufacturer, product) {
        return (
            "bluetooth_spp",
            FlashVerdict::DoNotFlash,
            vec!["Bluetooth SPP links cannot flash USB bootloaders.".to_string()],
        );
    }
    if vid == 0 && pid == 0 {
        return (
            "usb_unidentified",
            FlashVerdict::Uncertain,
            vec![
                "USB descriptor reports VID/PID 0000:0000; board identity cannot be verified."
                    .to_string(),
            ],
        );
    }
    if is_known_usb_bridge(vid, pid) {
        return (
            "usb_uart_bridge",
            FlashVerdict::Candidate,
            vec![
                "Recognized USB-UART bridge VID/PID; confirm the connected board and FQBN before flashing."
                    .to_string(),
            ],
        );
    }
    if is_known_native_usb(vid, pid) {
        return (
            "native_usb_cdc",
            FlashVerdict::Candidate,
            vec![
                "Recognized native USB CDC/JTAG VID/PID; confirm bootloader mode and board before flashing."
                    .to_string(),
            ],
        );
    }
    (
        "usb_serial_generic",
        FlashVerdict::Uncertain,
        vec![
            "USB serial device with an unrecognized VID/PID; verify board identity before flashing."
                .to_string(),
        ],
    )
}

pub fn diagnose_ports(raw_ports: Vec<SerialPortInfo>) -> UsbDoctorReport {
    let mut usb_ports = Vec::new();
    let mut non_usb_ports = Vec::new();

    for p in raw_ports {
        match p.port_type {
            SerialPortType::UsbPort(info) => {
                let manufacturer = clean_opt_str(info.manufacturer, "Unknown");
                let product = clean_opt_str(info.product, "USB Serial Device");
                let (interface_kind, flash_verdict, safety_notes) =
                    classify_usb_interface(info.vid, info.pid, &manufacturer, &product);
                if info.vid == 0 && info.pid == 0 {
                    non_usb_ports.push(UsbPortDiagnosis {
                        port_name: p.port_name,
                        chip_family: "Unidentified USB Serial (0000:0000)".into(),
                        vid_pid: "0000:0000".into(),
                        manufacturer,
                        product,
                        likely_board: "Virtual / Incomplete USB Descriptor".into(),
                        driver_hint: "VID/PID reported as 0000:0000. Reinstall USB-UART driver or try another USB port/cable.".into(),
                        boot_sequence: "Verify Device Manager shows a valid COM port without yellow warning icon.".into(),
                        interface_kind: interface_kind.into(),
                        flash_verdict,
                        safety_notes,
                    });
                    continue;
                }
                let (chip, board, driver, boot) = classify_usb_chip(info.vid, info.pid);
                usb_ports.push(UsbPortDiagnosis {
                    port_name: p.port_name,
                    chip_family: chip.into(),
                    vid_pid: format!("{:04X}:{:04X}", info.vid, info.pid),
                    manufacturer,
                    product,
                    likely_board: board.into(),
                    driver_hint: driver.into(),
                    boot_sequence: boot.into(),
                    interface_kind: interface_kind.into(),
                    flash_verdict,
                    safety_notes,
                });
            }
            SerialPortType::BluetoothPort => {
                non_usb_ports.push(UsbPortDiagnosis {
                    port_name: p.port_name,
                    chip_family: "Bluetooth Serial".into(),
                    vid_pid: "—".into(),
                    manufacturer: "Bluetooth".into(),
                    product: "Bluetooth Virtual COM".into(),
                    likely_board: "Bluetooth SPP Link (not for USB flashing)".into(),
                    driver_hint: "Bluetooth COM ports cannot flash ESP32/Arduino bootloaders. Select a USB COM port instead.".into(),
                    boot_sequence: "N/A".into(),
                    interface_kind: "bluetooth_spp".into(),
                    flash_verdict: FlashVerdict::DoNotFlash,
                    safety_notes: vec![
                        "Bluetooth SPP links cannot flash USB bootloaders.".to_string(),
                    ],
                });
            }
            SerialPortType::PciPort => {
                non_usb_ports.push(UsbPortDiagnosis {
                    port_name: p.port_name,
                    chip_family: "PCI / System UART".into(),
                    vid_pid: "—".into(),
                    manufacturer: "System".into(),
                    product: "PCI Serial Port".into(),
                    likely_board: "Built-in / PCI UART (not a USB bootloader)".into(),
                    driver_hint: "PCI/system UARTs are not USB bootloader interfaces. Select a detected USB-UART bridge instead.".into(),
                    boot_sequence: "N/A".into(),
                    interface_kind: "pci_or_system_uart".into(),
                    flash_verdict: FlashVerdict::DoNotFlash,
                    safety_notes: vec![
                        "PCI/system UART is not a USB bootloader interface.".to_string(),
                    ],
                });
            }
            _ => {
                non_usb_ports.push(UsbPortDiagnosis {
                    port_name: p.port_name,
                    chip_family: "Legacy / Virtual COM".into(),
                    vid_pid: "—".into(),
                    manufacturer: "System".into(),
                    product: "Serial Port".into(),
                    likely_board: "Unknown / Built-in UART / Virtual Port".into(),
                    driver_hint: "Not a USB-UART bridge. Prefer a detected USB COM port for flashing.".into(),
                    boot_sequence: "N/A".into(),
                    interface_kind: "legacy_or_virtual".into(),
                    flash_verdict: FlashVerdict::DoNotFlash,
                    safety_notes: vec![
                        "No USB-UART bridge metadata; built-in, virtual, or management UARTs (including Intel AMT SOL) must not be flashed.".to_string(),
                    ],
                });
            }
        }
    }

    usb_ports.sort_by_key(|p| natural_port_sort_key(&p.port_name));
    non_usb_ports.sort_by_key(|p| natural_port_sort_key(&p.port_name));
    let mut ports = usb_ports;
    ports.extend(non_usb_ports);

    let candidate_ports: Vec<String> = ports
        .iter()
        .filter(|p| p.flash_verdict == FlashVerdict::Candidate)
        .map(|p| p.port_name.clone())
        .collect();
    let uncertain_ports: Vec<String> = ports
        .iter()
        .filter(|p| p.flash_verdict == FlashVerdict::Uncertain)
        .map(|p| p.port_name.clone())
        .collect();
    let do_not_flash_ports: Vec<String> = ports
        .iter()
        .filter(|p| p.flash_verdict == FlashVerdict::DoNotFlash)
        .map(|p| p.port_name.clone())
        .collect();

    let checklist = default_checklist();

    if ports.is_empty() {
        UsbDoctorReport {
            status: "no_ports".into(),
            headline: "No USB-Serial boards detected. Check your USB cable (must support data) and USB-UART driver.".into(),
            ports,
            candidate_ports,
            uncertain_ports,
            do_not_flash_ports,
            checklist,
        }
    } else if candidate_ports.is_empty() {
        UsbDoctorReport {
            status: "warning".into(),
            headline: format!(
                "No confirmed USB-UART board candidate found among {} port(s) ({} uncertain, {} do_not_flash). Do not flash built-in, virtual, Bluetooth, or management interfaces; check the USB data cable or CH340/CP210x driver.",
                ports.len(),
                uncertain_ports.len(),
                do_not_flash_ports.len()
            ),
            ports,
            candidate_ports,
            uncertain_ports,
            do_not_flash_ports,
            checklist,
        }
    } else {
        UsbDoctorReport {
            status: "ok".into(),
            headline: format!(
                "Detected {} USB-UART/native USB board candidate(s) among {} serial port(s); {} port(s) are do_not_flash and {} are uncertain. Confirm the board and FQBN before flashing.",
                candidate_ports.len(),
                ports.len(),
                do_not_flash_ports.len(),
                uncertain_ports.len()
            ),
            ports,
            candidate_ports,
            uncertain_ports,
            do_not_flash_ports,
            checklist,
        }
    }
}

pub fn classify_usb_chip(
    vid: u16,
    pid: u16,
) -> (&'static str, &'static str, &'static str, &'static str) {
    match (vid, pid) {
        (0x1A86, 0x7523)
        | (0x1A86, 0x7522)
        | (0x1A86, 0x5523)
        | (0x1A86, 0x55D4)
        | (0x1A86, 0x55D3) => (
            "WCH CH340 / CH343 / CH9102",
            "ESP32 / Arduino Nano / Uno Clone",
            "CH34x driver is active ✓",
            "If flash times out: Hold BOOT (IO0), tap EN/RST, release BOOT.",
        ),
        (0x10C4, 0xEA60) | (0x10C4, 0xEA70) | (0x10C4, 0xEA71) => (
            "Silicon Labs CP210x",
            "ESP32 DevKit v1 / NodeMCU",
            "CP210x VCP driver is active ✓",
            "Auto-reset supported; if stuck on Connecting, hold BOOT for 2s.",
        ),
        (0x0403, 0x6001)
        | (0x0403, 0x6010)
        | (0x0403, 0x6011)
        | (0x0403, 0x6014)
        | (0x0403, 0x6015) => (
            "FTDI FT232R / FT2232 / FT4232",
            "Arduino Pro / Custom Robotics Board",
            "FTDI VCP driver is active ✓",
            "Auto-reset via DTR/RTS.",
        ),
        (0x067B, 0x2303) | (0x067B, 0x23A3) | (0x067B, 0x23C3) => (
            "Prolific PL2303",
            "USB-TTL Serial Adapter / MCU",
            "Prolific PL2303 VCP driver is active ✓",
            "Ensure TX/RX are crossed and press RESET manually if DTR is unwired.",
        ),
        (0x0483, 0x5740) | (0x0483, 0x374B) | (0x0483, 0x374E) | (0x0483, 0x374F) => (
            "STMicroelectronics ST-LINK / VCP",
            "STM32 Nucleo / Discovery / Flight Controller",
            "STM32 USB CDC / ST-LINK driver active ✓",
            "Use ST-LINK or hold BOOT0 + tap NRST for DFU/UART flashing.",
        ),
        (0x2E8A, _) => (
            "Raspberry Pi RP2040 / Pico USB",
            "Raspberry Pi Pico / RP2040 Board",
            "RP2040 USB CDC driver active ✓",
            "Hold BOOTSEL while plugging in USB to enter UF2 bootloader if needed.",
        ),
        (0x303A, _) => (
            "Espressif Native USB-JTAG/CDC",
            "ESP32-S3 / ESP32-C3 / ESP32-S2",
            "Built-in Windows/OS CDC driver active ✓",
            "Hold BOOT (GPIO 0 / GPIO 9), press RST, release BOOT for ROM download mode.",
        ),
        (0x2341, _) | (0x2A03, _) => (
            "Official Arduino USB",
            "Arduino Uno / Mega / Leonardo / Nano Every",
            "Official Arduino USB driver active ✓",
            "Auto-reset on 1200-baud touch / DTR.",
        ),
        (0x16C0, 0x0476..=0x048C) => (
            "PJRC Teensy USB",
            "Teensy 4.1 / Teensy 4.0",
            "Teensy USB HID/Serial active ✓",
            "Press physical Program button on Teensy if auto-reboot fails.",
        ),
        _ => (
            "Generic USB-UART Bridge",
            "Embedded Microcontroller",
            "USB CDC / Serial device enumerated ✓",
            "Verify correct board FQBN & baud rate before flashing.",
        ),
    }
}
