/**
 * ASTRO 3D Pins Pro Workstation — Pure Logic & Hardware Pinout Intelligence Engine
 * Zero DOM dependencies — fully unit-testable.
 * Covers 8 robotics MCUs, electrical metadata, comment-aware sketch pin scanner,
 * conflict/hazard detector, interactive pin planner, auto-allocator, board comparator,
 * and C++ / Markdown / CSV / JSON exporters.
 */

export type PinTag = "PWR" | "PWM" | "ADC" | "I2C" | "SPI" | "UART" | "CAN" | "DAC" | "INT" | "WARN";
export type PinBootState = "SAFE" | "STRAPPING" | "INPUT_ONLY" | "USB_UART" | "POWER";
export type PinRole =
  | "GPIO_OUT"
  | "GPIO_IN"
  | "PWM"
  | "ADC"
  | "I2C_SDA"
  | "I2C_SCL"
  | "SPI_MOSI"
  | "SPI_MISO"
  | "SPI_SCK"
  | "SPI_CS"
  | "UART_TX"
  | "UART_RX"
  | "CAN_TX"
  | "CAN_RX"
  | "SERVO"
  | "ENCODER";

export interface PinInfo {
  label: string;
  gpio: string;
  /** Numeric Arduino/GPIO pin number if addressable in code (null for power/reset). */
  gpioNum: number | null;
  tags: PinTag[];
  note: string;
  warn?: boolean;
  maxCurrentMa?: number;
  voltageLogic?: "3.3V" | "5.0V" | "3.3V (5V-FT)" | "PWR";
  bootState?: PinBootState;
  adcGroup?: "ADC0" | "ADC1" | "ADC2" | null;
  timerChannel?: string;
}

export interface BoardElectricalSpecs {
  mcu: string;
  arch: string;
  clockMhz: number;
  logicVoltage: string;
  fiveVoltTolerant: string;
  flashKb: number;
  sramKb: number;
  pwmChannels: number;
  adcChannels: number;
  adcBits: number;
  i2cBuses: number;
  spiBuses: number;
  uartPorts: number;
  canBuses: number;
  usbInterface: string;
  reg3v3MaxMa: number;
  pinMaxCurrentMa: number;
  bestFor: string;
}

export interface BoardPinout {
  id: string;
  title: string;
  shortTitle: string;
  chipLabel: string;
  subtitle: string;
  specs: BoardElectricalSpecs;
  left: PinInfo[];
  right: PinInfo[];
}

export interface BoardFieldIssue {
  id: string;
  severity: "critical" | "warn" | "tip";
  title: string;
  symptom: string;
  fix: string;
  fixCode?: string;
}

export interface BringupCheckItem {
  id: string;
  category: "POWER" | "LOGIC" | "BOOT" | "COMMS";
  text: string;
}

export interface SketchPinRef {
  pinToken: string;
  gpioNum: number | null;
  matchedSide: "left" | "right" | null;
  matchedIndex: number;
  matchedPin: PinInfo | null;
  usages: Array<{
    kind: "DEFINE" | "OUTPUT" | "INPUT" | "PWM" | "ANALOG" | "I2C" | "SPI" | "UART" | "SERVO";
    symbol: string;
    line: number;
  }>;
}

export interface PinAuditIssue {
  severity: "critical" | "warn" | "info";
  code:
    | "INPUT_ONLY_OUTPUT"
    | "STRAPPING_HAZARD"
    | "USB_UART_CONFLICT"
    | "ADC2_WIFI_CONFLICT"
    | "DUPLICATE_PIN"
    | "LOW_CURRENT_SINK"
    | "UNKNOWN_PIN";
  pinLabel: string;
  side: "left" | "right" | null;
  index: number;
  title: string;
  detail: string;
  recommendation: string;
  line?: number;
}

export interface SketchPinAuditResult {
  boardId: string;
  usesWifi: boolean;
  totalPinsOnBoard: number;
  safeGpioCount: number;
  usedPins: SketchPinRef[];
  issues: PinAuditIssue[];
  healthScore: number;
}

export interface PinAssignment {
  side: "left" | "right";
  index: number;
  pinLabel: string;
  gpio: string;
  gpioNum: number | null;
  signalName: string;
  role: PinRole;
  notes?: string;
}

export type Pin3DOverlayState = "normal" | "used" | "planned" | "conflict" | "filter" | "dim";

export const BRINGUP_CHECKLIST: BringupCheckItem[] = [
  {
    id: "short",
    category: "POWER",
    text: "Multimeter Continuity: Verify NO short between VCC (3V3/5V) and GND before applying power",
  },
  {
    id: "usb",
    category: "COMMS",
    text: "Known-Good Data USB Cable: Confirm cable has D+/D- data lines (not charge-only) & < 1 m length",
  },
  {
    id: "rail",
    category: "POWER",
    text: "Power Rail Check: Measure 3.3V (3.15-3.45V) & 5V rail under load; add 470uF cap for Wi-Fi/relays",
  },
  {
    id: "logic",
    category: "LOGIC",
    text: "Logic Level Match: Ensure no 5V sensor output (HC-SR04 Echo / Mega I2C) feeds a 3.3V MCU pin",
  },
  {
    id: "strap",
    category: "BOOT",
    text: "Boot Strapping Pins: Confirm GPIO0/GPIO2/GPIO12 (ESP32) or BOOT0 (STM32) are not held wrong",
  },
  {
    id: "gnd",
    category: "POWER",
    text: "Common Ground Star Point: Tie MCU GND, motor driver logic GND, and sensor GND together",
  },
  {
    id: "i2c_pullup",
    category: "COMMS",
    text: "I2C Pull-Ups: Confirm 4.7kOhm pull-ups on SDA/SCL to MCU logic voltage (not 5V on 3.3V boards)",
  },
  {
    id: "current",
    category: "POWER",
    text: "Current-Limited Bench Bring-Up: Power first boot via 500mA current-limited supply or USB hub",
  },
];

export const PINOUT_BOARDS: Record<string, BoardPinout> = {
  esp32: {
    id: "esp32",
    title: "ESP32 DevKit v1 (30-Pin)",
    shortTitle: "ESP32 DevKit v1",
    chipLabel: "ESP32-WROOM",
    subtitle: "Dual-Core Xtensa LX6 · 240 MHz · 3.3V Logic · Wi-Fi / BLE · 16x LEDC PWM",
    specs: {
      mcu: "ESP32-D0WDQ6",
      arch: "Xtensa LX6 Dual-Core",
      clockMhz: 240,
      logicVoltage: "3.3V",
      fiveVoltTolerant: "No (strictly 3.3V)",
      flashKb: 4096,
      sramKb: 520,
      pwmChannels: 16,
      adcChannels: 18,
      adcBits: 12,
      i2cBuses: 2,
      spiBuses: 3,
      uartPorts: 3,
      canBuses: 1,
      usbInterface: "CP2102 / CH340 UART",
      reg3v3MaxMa: 500,
      pinMaxCurrentMa: 20,
      bestFor: "Wi-Fi/BLE robots, telemetry, dual-core PID + comms",
    },
    left: [
      { label: "EN", gpio: "RESET", gpioNum: null, tags: ["PWR"], note: "Active-low chip enable / reset pin", voltageLogic: "PWR", bootState: "POWER" },
      { label: "VP", gpio: "GPIO 36", gpioNum: 36, tags: ["ADC"], note: "ADC1_CH0 · Input-only, no internal pull-up", voltageLogic: "3.3V", bootState: "INPUT_ONLY", adcGroup: "ADC1", maxCurrentMa: 0 },
      { label: "VN", gpio: "GPIO 39", gpioNum: 39, tags: ["ADC"], note: "ADC1_CH3 · Input-only, no internal pull-up", voltageLogic: "3.3V", bootState: "INPUT_ONLY", adcGroup: "ADC1", maxCurrentMa: 0 },
      { label: "D34", gpio: "GPIO 34", gpioNum: 34, tags: ["ADC"], note: "ADC1_CH6 · Input-only (ideal for analog sensors)", voltageLogic: "3.3V", bootState: "INPUT_ONLY", adcGroup: "ADC1", maxCurrentMa: 0 },
      { label: "D35", gpio: "GPIO 35", gpioNum: 35, tags: ["ADC"], note: "ADC1_CH7 · Input-only (ideal for battery/current sense)", voltageLogic: "3.3V", bootState: "INPUT_ONLY", adcGroup: "ADC1", maxCurrentMa: 0 },
      { label: "D32", gpio: "GPIO 32", gpioNum: 32, tags: ["PWM", "ADC"], note: "ADC1_CH4 · Safe GPIO & quadrature encoder input", voltageLogic: "3.3V", bootState: "SAFE", adcGroup: "ADC1", maxCurrentMa: 20, timerChannel: "LEDC" },
      { label: "D33", gpio: "GPIO 33", gpioNum: 33, tags: ["PWM", "ADC"], note: "ADC1_CH5 · Safe GPIO & quadrature encoder input", voltageLogic: "3.3V", bootState: "SAFE", adcGroup: "ADC1", maxCurrentMa: 20, timerChannel: "LEDC" },
      { label: "D25", gpio: "GPIO 25", gpioNum: 25, tags: ["PWM", "ADC", "DAC"], note: "DAC1 / ADC2_CH8 / PWM · Ideal for BLDC / H-Bridge motor PWM", voltageLogic: "3.3V", bootState: "SAFE", adcGroup: "ADC2", maxCurrentMa: 20, timerChannel: "LEDC / DAC1" },
      { label: "D26", gpio: "GPIO 26", gpioNum: 26, tags: ["PWM", "ADC", "DAC"], note: "DAC2 / ADC2_CH9 / PWM · Ideal for BLDC / H-Bridge motor PWM", voltageLogic: "3.3V", bootState: "SAFE", adcGroup: "ADC2", maxCurrentMa: 20, timerChannel: "LEDC / DAC2" },
      { label: "D27", gpio: "GPIO 27", gpioNum: 27, tags: ["PWM", "ADC"], note: "ADC2_CH7 · Safe general-purpose GPIO / PWM / Encoder", voltageLogic: "3.3V", bootState: "SAFE", adcGroup: "ADC2", maxCurrentMa: 20, timerChannel: "LEDC" },
      { label: "D14", gpio: "GPIO 14", gpioNum: 14, tags: ["PWM", "SPI", "ADC"], note: "HSPI_CLK / ADC2_CH6 · Outputs PWM briefly at boot", warn: true, voltageLogic: "3.3V", bootState: "STRAPPING", adcGroup: "ADC2", maxCurrentMa: 20, timerChannel: "HSPI / LEDC" },
      { label: "D12", gpio: "GPIO 12", gpioNum: 12, tags: ["PWM", "SPI", "WARN"], note: "STRAPPING PIN: Boot fails if pulled HIGH at reset!", warn: true, voltageLogic: "3.3V", bootState: "STRAPPING", adcGroup: "ADC2", maxCurrentMa: 20, timerChannel: "HSPI / MTDI" },
      { label: "D13", gpio: "GPIO 13", gpioNum: 13, tags: ["PWM", "SPI", "ADC"], note: "HSPI_MOSI / ADC2_CH4 · Safe GPIO / PWM", voltageLogic: "3.3V", bootState: "SAFE", adcGroup: "ADC2", maxCurrentMa: 20, timerChannel: "HSPI / LEDC" },
      { label: "GND", gpio: "GND", gpioNum: null, tags: ["PWR"], note: "Ground reference", voltageLogic: "PWR", bootState: "POWER" },
      { label: "VIN", gpio: "5V IN", gpioNum: null, tags: ["PWR"], note: "5V unregulated supply input", voltageLogic: "PWR", bootState: "POWER" },
    ],
    right: [
      { label: "D23", gpio: "GPIO 23", gpioNum: 23, tags: ["PWM", "SPI"], note: "VSPI_MOSI · Standard SPI data out", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 20, timerChannel: "VSPI / LEDC" },
      { label: "D22", gpio: "GPIO 22", gpioNum: 22, tags: ["PWM", "I2C"], note: "Default I2C SCL (MPU6050 / BNO085 / AS5600 / OLED)", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 20, timerChannel: "I2C0 / LEDC" },
      { label: "TX0", gpio: "GPIO 1", gpioNum: 1, tags: ["UART", "WARN"], note: "USB Serial TX0 · Used by ASTRO telemetry", warn: true, voltageLogic: "3.3V", bootState: "USB_UART", maxCurrentMa: 20, timerChannel: "UART0" },
      { label: "RX0", gpio: "GPIO 3", gpioNum: 3, tags: ["UART", "WARN"], note: "USB Serial RX0 · Used by ASTRO telemetry", warn: true, voltageLogic: "3.3V", bootState: "USB_UART", maxCurrentMa: 20, timerChannel: "UART0" },
      { label: "D21", gpio: "GPIO 21", gpioNum: 21, tags: ["PWM", "I2C"], note: "Default I2C SDA (MPU6050 / BNO085 / AS5600 / OLED)", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 20, timerChannel: "I2C0 / LEDC" },
      { label: "D19", gpio: "GPIO 19", gpioNum: 19, tags: ["PWM", "SPI", "CAN"], note: "VSPI_MISO · Safe GPIO / PWM / TWAI CAN", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 20, timerChannel: "VSPI / LEDC" },
      { label: "D18", gpio: "GPIO 18", gpioNum: 18, tags: ["PWM", "SPI", "CAN"], note: "VSPI_CLK · Safe GPIO / PWM / TWAI CAN", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 20, timerChannel: "VSPI / LEDC" },
      { label: "D5", gpio: "GPIO 5", gpioNum: 5, tags: ["PWM", "SPI", "WARN"], note: "VSPI_CS · Strapping pin (outputs PWM at boot)", warn: true, voltageLogic: "3.3V", bootState: "STRAPPING", maxCurrentMa: 20, timerChannel: "VSPI / LEDC" },
      { label: "TX2", gpio: "GPIO 17", gpioNum: 17, tags: ["PWM", "UART"], note: "UART2 TX · Great for GPS / LiDAR / Smart ESC", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 20, timerChannel: "UART2 / LEDC" },
      { label: "RX2", gpio: "GPIO 16", gpioNum: 16, tags: ["PWM", "UART"], note: "UART2 RX · Great for GPS / LiDAR / Smart ESC", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 20, timerChannel: "UART2 / LEDC" },
      { label: "D4", gpio: "GPIO 4", gpioNum: 4, tags: ["PWM", "ADC"], note: "Safe GPIO / PWM (ADC2_CH0 unavailable during Wi-Fi)", voltageLogic: "3.3V", bootState: "SAFE", adcGroup: "ADC2", maxCurrentMa: 20, timerChannel: "LEDC" },
      { label: "D2", gpio: "GPIO 2", gpioNum: 2, tags: ["PWM", "ADC", "WARN"], note: "Onboard LED · Must be floating/LOW during flashing", warn: true, voltageLogic: "3.3V", bootState: "STRAPPING", adcGroup: "ADC2", maxCurrentMa: 20, timerChannel: "LEDC" },
      { label: "D15", gpio: "GPIO 15", gpioNum: 15, tags: ["PWM", "ADC", "WARN"], note: "Strapping pin · Outputs PWM signal at boot", warn: true, voltageLogic: "3.3V", bootState: "STRAPPING", adcGroup: "ADC2", maxCurrentMa: 20, timerChannel: "LEDC" },
      { label: "GND", gpio: "GND", gpioNum: null, tags: ["PWR"], note: "Ground reference", voltageLogic: "PWR", bootState: "POWER" },
      { label: "3V3", gpio: "3.3V", gpioNum: null, tags: ["PWR"], note: "Regulated 3.3V output (max ~500mA)", voltageLogic: "PWR", bootState: "POWER", maxCurrentMa: 500 },
    ],
  },
  esp32s3: {
    id: "esp32s3",
    title: "ESP32-S3 DevKitC-1",
    shortTitle: "ESP32-S3 DevKitC-1",
    chipLabel: "ESP32-S3-WROOM",
    subtitle: "Dual-Core Xtensa LX7 · 240 MHz + AI SIMD · Native USB-OTG · 8MB Flash · PSRAM",
    specs: {
      mcu: "ESP32-S3-WROOM-1",
      arch: "Xtensa LX7 Dual-Core + SIMD",
      clockMhz: 240,
      logicVoltage: "3.3V",
      fiveVoltTolerant: "No (strictly 3.3V)",
      flashKb: 8192,
      sramKb: 512,
      pwmChannels: 8,
      adcChannels: 20,
      adcBits: 12,
      i2cBuses: 2,
      spiBuses: 4,
      uartPorts: 3,
      canBuses: 1,
      usbInterface: "Native USB-OTG + UART0",
      reg3v3MaxMa: 600,
      pinMaxCurrentMa: 20,
      bestFor: "Edge AI, camera/vision bots, USB HID/CDC, PSRAM buffers",
    },
    left: [
      { label: "3V3", gpio: "3.3V", gpioNum: null, tags: ["PWR"], note: "Regulated 3.3V rail", voltageLogic: "PWR", bootState: "POWER", maxCurrentMa: 600 },
      { label: "RST", gpio: "EN", gpioNum: null, tags: ["PWR"], note: "Chip reset", voltageLogic: "PWR", bootState: "POWER" },
      { label: "IO4", gpio: "GPIO 4", gpioNum: 4, tags: ["PWM", "ADC"], note: "ADC1_CH3 · Safe high-speed PWM / Analog", voltageLogic: "3.3V", bootState: "SAFE", adcGroup: "ADC1", maxCurrentMa: 20, timerChannel: "LEDC / MCPWM" },
      { label: "IO5", gpio: "GPIO 5", gpioNum: 5, tags: ["PWM", "ADC"], note: "ADC1_CH4 · Safe GPIO / Motor PWM", voltageLogic: "3.3V", bootState: "SAFE", adcGroup: "ADC1", maxCurrentMa: 20, timerChannel: "LEDC / MCPWM" },
      { label: "IO6", gpio: "GPIO 6", gpioNum: 6, tags: ["PWM", "ADC"], note: "ADC1_CH5 · Safe GPIO / Motor PWM", voltageLogic: "3.3V", bootState: "SAFE", adcGroup: "ADC1", maxCurrentMa: 20, timerChannel: "LEDC / MCPWM" },
      { label: "IO7", gpio: "GPIO 7", gpioNum: 7, tags: ["PWM", "ADC"], note: "ADC1_CH6 · Safe GPIO / Encoder", voltageLogic: "3.3V", bootState: "SAFE", adcGroup: "ADC1", maxCurrentMa: 20, timerChannel: "PCNT / LEDC" },
      { label: "IO8", gpio: "GPIO 8", gpioNum: 8, tags: ["PWM", "I2C", "ADC"], note: "Default I2C SDA on ESP32-S3 (ADC1_CH7)", voltageLogic: "3.3V", bootState: "SAFE", adcGroup: "ADC1", maxCurrentMa: 20, timerChannel: "I2C0 / LEDC" },
      { label: "IO9", gpio: "GPIO 9", gpioNum: 9, tags: ["PWM", "I2C", "ADC"], note: "Default I2C SCL on ESP32-S3 (ADC1_CH8)", voltageLogic: "3.3V", bootState: "SAFE", adcGroup: "ADC1", maxCurrentMa: 20, timerChannel: "I2C0 / LEDC" },
      { label: "IO10", gpio: "GPIO 10", gpioNum: 10, tags: ["PWM", "SPI", "ADC"], note: "FSPI CS0 · Safe SPI / PWM", voltageLogic: "3.3V", bootState: "SAFE", adcGroup: "ADC1", maxCurrentMa: 20, timerChannel: "FSPI" },
      { label: "IO11", gpio: "GPIO 11", gpioNum: 11, tags: ["PWM", "SPI", "ADC"], note: "FSPI MOSI · Safe SPI / PWM", voltageLogic: "3.3V", bootState: "SAFE", adcGroup: "ADC2", maxCurrentMa: 20, timerChannel: "FSPI" },
      { label: "IO12", gpio: "GPIO 12", gpioNum: 12, tags: ["PWM", "SPI", "ADC"], note: "FSPI CLK · Safe SPI / PWM", voltageLogic: "3.3V", bootState: "SAFE", adcGroup: "ADC2", maxCurrentMa: 20, timerChannel: "FSPI" },
      { label: "IO13", gpio: "GPIO 13", gpioNum: 13, tags: ["PWM", "SPI", "ADC"], note: "FSPI MISO · Safe SPI / PWM", voltageLogic: "3.3V", bootState: "SAFE", adcGroup: "ADC2", maxCurrentMa: 20, timerChannel: "FSPI" },
    ],
    right: [
      { label: "GND", gpio: "GND", gpioNum: null, tags: ["PWR"], note: "Ground reference", voltageLogic: "PWR", bootState: "POWER" },
      { label: "TX", gpio: "GPIO 43", gpioNum: 43, tags: ["UART", "WARN"], note: "UART0 TX", warn: true, voltageLogic: "3.3V", bootState: "USB_UART", maxCurrentMa: 20, timerChannel: "UART0" },
      { label: "RX", gpio: "GPIO 44", gpioNum: 44, tags: ["UART", "WARN"], note: "UART0 RX", warn: true, voltageLogic: "3.3V", bootState: "USB_UART", maxCurrentMa: 20, timerChannel: "UART0" },
      { label: "IO1", gpio: "GPIO 1", gpioNum: 1, tags: ["PWM", "ADC"], note: "ADC1_CH0 · Safe analog / PWM", voltageLogic: "3.3V", bootState: "SAFE", adcGroup: "ADC1", maxCurrentMa: 20, timerChannel: "LEDC" },
      { label: "IO2", gpio: "GPIO 2", gpioNum: 2, tags: ["PWM", "ADC"], note: "ADC1_CH1 · Safe analog / PWM", voltageLogic: "3.3V", bootState: "SAFE", adcGroup: "ADC1", maxCurrentMa: 20, timerChannel: "LEDC" },
      { label: "IO42", gpio: "GPIO 42", gpioNum: 42, tags: ["PWM", "UART"], note: "JTAG MTMS · Safe GPIO / UART when JTAG unused", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 20, timerChannel: "LEDC" },
      { label: "IO41", gpio: "GPIO 41", gpioNum: 41, tags: ["PWM", "UART"], note: "JTAG MTDI · Safe GPIO / UART when JTAG unused", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 20, timerChannel: "LEDC" },
      { label: "IO40", gpio: "GPIO 40", gpioNum: 40, tags: ["PWM", "CAN"], note: "JTAG MTDO · Safe GPIO / TWAI CAN when JTAG unused", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 20, timerChannel: "LEDC" },
      { label: "IO19", gpio: "GPIO 19", gpioNum: 19, tags: ["UART", "WARN"], note: "Native USB D- (do not reuse if USB CDC active)", warn: true, voltageLogic: "3.3V", bootState: "USB_UART", maxCurrentMa: 20, timerChannel: "USB_D-" },
      { label: "IO20", gpio: "GPIO 20", gpioNum: 20, tags: ["UART", "WARN"], note: "Native USB D+ (do not reuse if USB CDC active)", warn: true, voltageLogic: "3.3V", bootState: "USB_UART", maxCurrentMa: 20, timerChannel: "USB_D+" },
      { label: "IO0", gpio: "GPIO 0", gpioNum: 0, tags: ["WARN"], note: "BOOT strapping pin (hold LOW to enter ROM bootloader)", warn: true, voltageLogic: "3.3V", bootState: "STRAPPING", maxCurrentMa: 20 },
      { label: "5V", gpio: "5V IN", gpioNum: null, tags: ["PWR"], note: "5V supply rail", voltageLogic: "PWR", bootState: "POWER" },
    ],
  },
  uno: {
    id: "uno",
    title: "Arduino Uno R3 (ATmega328P)",
    shortTitle: "Arduino Uno R3",
    chipLabel: "ATmega328P",
    subtitle: "8-bit AVR · 16 MHz · 5V Logic · 6x Hardware PWM · 6x 10-bit ADC",
    specs: {
      mcu: "ATmega328P",
      arch: "8-bit AVR RISC",
      clockMhz: 16,
      logicVoltage: "5.0V",
      fiveVoltTolerant: "Yes (native 5V)",
      flashKb: 32,
      sramKb: 2,
      pwmChannels: 6,
      adcChannels: 6,
      adcBits: 10,
      i2cBuses: 1,
      spiBuses: 1,
      uartPorts: 1,
      canBuses: 0,
      usbInterface: "ATmega16U2 / CH340",
      reg3v3MaxMa: 50,
      pinMaxCurrentMa: 20,
      bestFor: "5V shields, simple actuator benches, classroom kits",
    },
    left: [
      { label: "IOREF", gpio: "5V REF", gpioNum: null, tags: ["PWR"], note: "Shield logic voltage reference (5V)", voltageLogic: "PWR", bootState: "POWER" },
      { label: "RST", gpio: "RESET", gpioNum: null, tags: ["PWR"], note: "Active-low hardware reset", voltageLogic: "PWR", bootState: "POWER" },
      { label: "3.3V", gpio: "3.3V", gpioNum: null, tags: ["PWR"], note: "3.3V output (max 50 mA - do not power servos)", voltageLogic: "PWR", bootState: "POWER", maxCurrentMa: 50 },
      { label: "5V", gpio: "5V", gpioNum: null, tags: ["PWR"], note: "Regulated 5V rail", voltageLogic: "PWR", bootState: "POWER", maxCurrentMa: 500 },
      { label: "GND", gpio: "GND", gpioNum: null, tags: ["PWR"], note: "Ground reference", voltageLogic: "PWR", bootState: "POWER" },
      { label: "VIN", gpio: "7-12V", gpioNum: null, tags: ["PWR"], note: "External battery input (7-12V)", voltageLogic: "PWR", bootState: "POWER" },
      { label: "A0", gpio: "PC0", gpioNum: 14, tags: ["ADC"], note: "10-bit Analog Input 0", voltageLogic: "5.0V", bootState: "SAFE", adcGroup: "ADC0", maxCurrentMa: 20 },
      { label: "A1", gpio: "PC1", gpioNum: 15, tags: ["ADC"], note: "10-bit Analog Input 1", voltageLogic: "5.0V", bootState: "SAFE", adcGroup: "ADC0", maxCurrentMa: 20 },
      { label: "A2", gpio: "PC2", gpioNum: 16, tags: ["ADC"], note: "10-bit Analog Input 2", voltageLogic: "5.0V", bootState: "SAFE", adcGroup: "ADC0", maxCurrentMa: 20 },
      { label: "A3", gpio: "PC3", gpioNum: 17, tags: ["ADC"], note: "10-bit Analog Input 3", voltageLogic: "5.0V", bootState: "SAFE", adcGroup: "ADC0", maxCurrentMa: 20 },
      { label: "A4", gpio: "SDA", gpioNum: 18, tags: ["ADC", "I2C"], note: "Hardware I2C SDA (IMU / Sensors)", voltageLogic: "5.0V", bootState: "SAFE", adcGroup: "ADC0", maxCurrentMa: 20, timerChannel: "TWI SDA" },
      { label: "A5", gpio: "SCL", gpioNum: 19, tags: ["ADC", "I2C"], note: "Hardware I2C SCL (IMU / Sensors)", voltageLogic: "5.0V", bootState: "SAFE", adcGroup: "ADC0", maxCurrentMa: 20, timerChannel: "TWI SCL" },
    ],
    right: [
      { label: "D13", gpio: "PB5", gpioNum: 13, tags: ["SPI"], note: "SPI SCK + Onboard LED", voltageLogic: "5.0V", bootState: "SAFE", maxCurrentMa: 20, timerChannel: "SPI SCK" },
      { label: "D12", gpio: "PB4", gpioNum: 12, tags: ["SPI"], note: "SPI MISO", voltageLogic: "5.0V", bootState: "SAFE", maxCurrentMa: 20, timerChannel: "SPI MISO" },
      { label: "D11", gpio: "PB3", gpioNum: 11, tags: ["PWM", "SPI"], note: "Hardware PWM (~490 Hz) / SPI MOSI", voltageLogic: "5.0V", bootState: "SAFE", maxCurrentMa: 20, timerChannel: "OC2A" },
      { label: "D10", gpio: "PB2", gpioNum: 10, tags: ["PWM", "SPI"], note: "Hardware PWM (~490 Hz) / SPI SS", voltageLogic: "5.0V", bootState: "SAFE", maxCurrentMa: 20, timerChannel: "OC1B" },
      { label: "D9", gpio: "PB1", gpioNum: 9, tags: ["PWM"], note: "16-bit Timer1 PWM (best for Servo / ESC)", voltageLogic: "5.0V", bootState: "SAFE", maxCurrentMa: 20, timerChannel: "OC1A" },
      { label: "D8", gpio: "PB0", gpioNum: 8, tags: ["PWM"], note: "Digital I/O + Timer1 ICP", voltageLogic: "5.0V", bootState: "SAFE", maxCurrentMa: 20, timerChannel: "ICP1" },
      { label: "D6", gpio: "PD6", gpioNum: 6, tags: ["PWM"], note: "Hardware PWM (~980 Hz)", voltageLogic: "5.0V", bootState: "SAFE", maxCurrentMa: 20, timerChannel: "OC0A" },
      { label: "D5", gpio: "PD5", gpioNum: 5, tags: ["PWM"], note: "Hardware PWM (~980 Hz)", voltageLogic: "5.0V", bootState: "SAFE", maxCurrentMa: 20, timerChannel: "OC0B" },
      { label: "D3", gpio: "INT1", gpioNum: 3, tags: ["PWM", "INT"], note: "External Interrupt INT1 (Encoder) + PWM", voltageLogic: "5.0V", bootState: "SAFE", maxCurrentMa: 20, timerChannel: "OC2B / INT1" },
      { label: "D2", gpio: "INT0", gpioNum: 2, tags: ["INT"], note: "External Interrupt INT0 (Encoder)", voltageLogic: "5.0V", bootState: "SAFE", maxCurrentMa: 20, timerChannel: "INT0" },
      { label: "TX1", gpio: "PD1", gpioNum: 1, tags: ["UART", "WARN"], note: "USB Serial TX - disconnect during upload", warn: true, voltageLogic: "5.0V", bootState: "USB_UART", maxCurrentMa: 20, timerChannel: "USART0" },
      { label: "RX0", gpio: "PD0", gpioNum: 0, tags: ["UART", "WARN"], note: "USB Serial RX - disconnect during upload", warn: true, voltageLogic: "5.0V", bootState: "USB_UART", maxCurrentMa: 20, timerChannel: "USART0" },
    ],
  },
  teensy41: {
    id: "teensy41",
    title: "Teensy 4.1 (ARM Cortex-M7)",
    shortTitle: "Teensy 4.1",
    chipLabel: "IMXRT1062",
    subtitle: "600 MHz ARM Cortex-M7 · 3.3V ONLY · 3x Native CAN-FD · 35x PWM · 8x UART",
    specs: {
      mcu: "NXP i.MX RT1062",
      arch: "ARM Cortex-M7 (FPU64)",
      clockMhz: 600,
      logicVoltage: "3.3V",
      fiveVoltTolerant: "No (instant damage at 5V)",
      flashKb: 8192,
      sramKb: 1024,
      pwmChannels: 35,
      adcChannels: 18,
      adcBits: 12,
      i2cBuses: 3,
      spiBuses: 3,
      uartPorts: 8,
      canBuses: 3,
      usbInterface: "Native 480Mbps USB HS",
      reg3v3MaxMa: 250,
      pinMaxCurrentMa: 10,
      bestFor: "High-rate FOC, flight controllers, multi-CAN quadrupeds",
    },
    left: [
      { label: "GND", gpio: "GND", gpioNum: null, tags: ["PWR"], note: "Ground reference", voltageLogic: "PWR", bootState: "POWER" },
      { label: "P0", gpio: "RX1", gpioNum: 0, tags: ["UART", "PWM", "CAN"], note: "Serial1 RX / CAN2 TX / FlexPWM", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 10, timerChannel: "FlexPWM1_1X" },
      { label: "P1", gpio: "TX1", gpioNum: 1, tags: ["UART", "PWM", "CAN"], note: "Serial1 TX / CAN2 RX / FlexPWM", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 10, timerChannel: "FlexPWM1_0X" },
      { label: "P2", gpio: "PWM", gpioNum: 2, tags: ["PWM"], note: "FlexPWM4_2A · High-frequency BLDC PWM", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 10, timerChannel: "FlexPWM4_2A" },
      { label: "P3", gpio: "PWM", gpioNum: 3, tags: ["PWM"], note: "FlexPWM4_2B · High-frequency BLDC PWM", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 10, timerChannel: "FlexPWM4_2B" },
      { label: "P4", gpio: "PWM", gpioNum: 4, tags: ["PWM"], note: "FlexPWM2_0A · High-frequency BLDC PWM", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 10, timerChannel: "FlexPWM2_0A" },
      { label: "P5", gpio: "PWM", gpioNum: 5, tags: ["PWM"], note: "FlexPWM2_1A · Motor Enable / Servo", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 10, timerChannel: "FlexPWM2_1A" },
      { label: "P7", gpio: "RX2", gpioNum: 7, tags: ["UART", "PWM"], note: "Serial2 RX (SBUS / CRSF RC Receiver)", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 10, timerChannel: "FlexPWM1_3B" },
      { label: "P8", gpio: "TX2", gpioNum: 8, tags: ["UART", "PWM"], note: "Serial2 TX (Telemetry / Smart ESC)", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 10, timerChannel: "FlexPWM1_3A" },
      { label: "P10", gpio: "CS0", gpioNum: 10, tags: ["SPI", "PWM"], note: "SPI0 Chip Select", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 10, timerChannel: "QuadTimer1_0" },
      { label: "P11", gpio: "MOSI0", gpioNum: 11, tags: ["SPI", "PWM"], note: "SPI0 MOSI", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 10, timerChannel: "QuadTimer1_2" },
      { label: "P12", gpio: "MISO0", gpioNum: 12, tags: ["SPI", "PWM"], note: "SPI0 MISO", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 10, timerChannel: "QuadTimer1_1" },
    ],
    right: [
      { label: "VIN", gpio: "5V IN", gpioNum: null, tags: ["PWR"], note: "3.6-5.5V supply input", voltageLogic: "PWR", bootState: "POWER" },
      { label: "3.3V", gpio: "3.3V", gpioNum: null, tags: ["PWR", "WARN"], note: "ALL I/O PINS ARE STRICTLY 3.3V (NOT 5V TOLERANT!)", warn: true, voltageLogic: "PWR", bootState: "POWER", maxCurrentMa: 250 },
      { label: "P23", gpio: "CRX1", gpioNum: 23, tags: ["PWM", "ADC", "CAN"], note: "Native CAN1 RX + ADC1", voltageLogic: "3.3V", bootState: "SAFE", adcGroup: "ADC1", maxCurrentMa: 10, timerChannel: "FlexPWM4_1A" },
      { label: "P22", gpio: "CTX1", gpioNum: 22, tags: ["PWM", "ADC", "CAN"], note: "Native CAN1 TX + ADC1", voltageLogic: "3.3V", bootState: "SAFE", adcGroup: "ADC1", maxCurrentMa: 10, timerChannel: "FlexPWM4_0A" },
      { label: "P21", gpio: "RX5", gpioNum: 21, tags: ["UART", "ADC"], note: "Serial5 RX + Analog", voltageLogic: "3.3V", bootState: "SAFE", adcGroup: "ADC1", maxCurrentMa: 10 },
      { label: "P20", gpio: "TX5", gpioNum: 20, tags: ["UART", "ADC"], note: "Serial5 TX + Analog", voltageLogic: "3.3V", bootState: "SAFE", adcGroup: "ADC1", maxCurrentMa: 10 },
      { label: "P19", gpio: "SCL0", gpioNum: 19, tags: ["I2C", "PWM", "ADC"], note: "Hardware I2C0 SCL (up to 1 MHz Fast-Mode+)", voltageLogic: "3.3V", bootState: "SAFE", adcGroup: "ADC1", maxCurrentMa: 10, timerChannel: "QuadTimer3_0" },
      { label: "P18", gpio: "SDA0", gpioNum: 18, tags: ["I2C", "PWM", "ADC"], note: "Hardware I2C0 SDA (up to 1 MHz Fast-Mode+)", voltageLogic: "3.3V", bootState: "SAFE", adcGroup: "ADC1", maxCurrentMa: 10, timerChannel: "QuadTimer3_1" },
      { label: "P17", gpio: "SDA1", gpioNum: 17, tags: ["I2C", "UART"], note: "Hardware I2C1 SDA / Serial4 TX", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 10 },
      { label: "P16", gpio: "SCL1", gpioNum: 16, tags: ["I2C", "UART"], note: "Hardware I2C1 SCL / Serial4 RX", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 10 },
      { label: "P14", gpio: "A0", gpioNum: 14, tags: ["ADC", "PWM"], note: "12-bit ADC + FlexPWM", voltageLogic: "3.3V", bootState: "SAFE", adcGroup: "ADC1", maxCurrentMa: 10, timerChannel: "QuadTimer3_2" },
      { label: "P13", gpio: "SCK0", gpioNum: 13, tags: ["SPI", "PWM"], note: "SPI0 SCK + Built-in LED", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 10, timerChannel: "SPI0 SCK" },
    ],
  },
  nano: {
    id: "nano",
    title: "Arduino Nano (ATmega328P)",
    shortTitle: "Arduino Nano",
    chipLabel: "ATmega328P",
    subtitle: "8-bit AVR · 16 MHz · 5V Logic · Breadboard Compact · 8x 10-bit ADC · 6x PWM",
    specs: {
      mcu: "ATmega328P",
      arch: "8-bit AVR RISC",
      clockMhz: 16,
      logicVoltage: "5.0V",
      fiveVoltTolerant: "Yes (native 5V)",
      flashKb: 32,
      sramKb: 2,
      pwmChannels: 6,
      adcChannels: 8,
      adcBits: 10,
      i2cBuses: 1,
      spiBuses: 1,
      uartPorts: 1,
      canBuses: 0,
      usbInterface: "FT232RL / CH340G",
      reg3v3MaxMa: 50,
      pinMaxCurrentMa: 20,
      bestFor: "Compact breadboard prototypes, 5V servo/sensor nodes",
    },
    left: [
      { label: "D13", gpio: "PB5", gpioNum: 13, tags: ["SPI"], note: "SPI SCK + Onboard LED (L)", voltageLogic: "5.0V", bootState: "SAFE", maxCurrentMa: 20, timerChannel: "SPI SCK" },
      { label: "3V3", gpio: "3.3V", gpioNum: null, tags: ["PWR"], note: "FTDI/CH340 3.3V output (max 50 mA only)", voltageLogic: "PWR", bootState: "POWER", maxCurrentMa: 50 },
      { label: "REF", gpio: "AREF", gpioNum: null, tags: ["ADC"], note: "Analog reference voltage input", voltageLogic: "PWR", bootState: "POWER" },
      { label: "A0", gpio: "PC0", gpioNum: 14, tags: ["ADC"], note: "10-bit Analog Input 0 / Digital I/O", voltageLogic: "5.0V", bootState: "SAFE", adcGroup: "ADC0", maxCurrentMa: 20 },
      { label: "A1", gpio: "PC1", gpioNum: 15, tags: ["ADC"], note: "10-bit Analog Input 1 / Digital I/O", voltageLogic: "5.0V", bootState: "SAFE", adcGroup: "ADC0", maxCurrentMa: 20 },
      { label: "A2", gpio: "PC2", gpioNum: 16, tags: ["ADC"], note: "10-bit Analog Input 2 / Digital I/O", voltageLogic: "5.0V", bootState: "SAFE", adcGroup: "ADC0", maxCurrentMa: 20 },
      { label: "A3", gpio: "PC3", gpioNum: 17, tags: ["ADC"], note: "10-bit Analog Input 3 / Digital I/O", voltageLogic: "5.0V", bootState: "SAFE", adcGroup: "ADC0", maxCurrentMa: 20 },
      { label: "A4", gpio: "SDA", gpioNum: 18, tags: ["ADC", "I2C"], note: "Hardware I2C SDA (IMU / OLED / Sensors)", voltageLogic: "5.0V", bootState: "SAFE", adcGroup: "ADC0", maxCurrentMa: 20 },
      { label: "A5", gpio: "SCL", gpioNum: 19, tags: ["ADC", "I2C"], note: "Hardware I2C SCL (IMU / OLED / Sensors)", voltageLogic: "5.0V", bootState: "SAFE", adcGroup: "ADC0", maxCurrentMa: 20 },
      { label: "A6", gpio: "ADC6", gpioNum: 20, tags: ["ADC", "WARN"], note: "ANALOG INPUT-ONLY! Cannot be used as digital output", warn: true, voltageLogic: "5.0V", bootState: "INPUT_ONLY", adcGroup: "ADC0", maxCurrentMa: 0 },
      { label: "A7", gpio: "ADC7", gpioNum: 21, tags: ["ADC", "WARN"], note: "ANALOG INPUT-ONLY! Cannot be used as digital output", warn: true, voltageLogic: "5.0V", bootState: "INPUT_ONLY", adcGroup: "ADC0", maxCurrentMa: 0 },
      { label: "5V", gpio: "5V", gpioNum: null, tags: ["PWR"], note: "Regulated 5V rail", voltageLogic: "PWR", bootState: "POWER", maxCurrentMa: 500 },
      { label: "GND", gpio: "GND", gpioNum: null, tags: ["PWR"], note: "Ground reference", voltageLogic: "PWR", bootState: "POWER" },
      { label: "VIN", gpio: "7-12V", gpioNum: null, tags: ["PWR"], note: "Unregulated external battery input (7-12V)", voltageLogic: "PWR", bootState: "POWER" },
    ],
    right: [
      { label: "D12", gpio: "PB4", gpioNum: 12, tags: ["SPI"], note: "SPI MISO", voltageLogic: "5.0V", bootState: "SAFE", maxCurrentMa: 20 },
      { label: "D11", gpio: "PB3", gpioNum: 11, tags: ["PWM", "SPI"], note: "Hardware PWM (~490 Hz) / SPI MOSI", voltageLogic: "5.0V", bootState: "SAFE", maxCurrentMa: 20, timerChannel: "OC2A" },
      { label: "D10", gpio: "PB2", gpioNum: 10, tags: ["PWM", "SPI"], note: "Hardware PWM (~490 Hz) / SPI SS", voltageLogic: "5.0V", bootState: "SAFE", maxCurrentMa: 20, timerChannel: "OC1B" },
      { label: "D9", gpio: "PB1", gpioNum: 9, tags: ["PWM"], note: "16-bit Timer1 PWM (ideal for Servo / ESC)", voltageLogic: "5.0V", bootState: "SAFE", maxCurrentMa: 20, timerChannel: "OC1A" },
      { label: "D8", gpio: "PB0", gpioNum: 8, tags: ["PWM"], note: "Digital I/O / ICP1", voltageLogic: "5.0V", bootState: "SAFE", maxCurrentMa: 20 },
      { label: "D7", gpio: "PD7", gpioNum: 7, tags: ["PWM"], note: "Digital I/O", voltageLogic: "5.0V", bootState: "SAFE", maxCurrentMa: 20 },
      { label: "D6", gpio: "PD6", gpioNum: 6, tags: ["PWM"], note: "Hardware PWM (~980 Hz)", voltageLogic: "5.0V", bootState: "SAFE", maxCurrentMa: 20, timerChannel: "OC0A" },
      { label: "D5", gpio: "PD5", gpioNum: 5, tags: ["PWM"], note: "Hardware PWM (~980 Hz)", voltageLogic: "5.0V", bootState: "SAFE", maxCurrentMa: 20, timerChannel: "OC0B" },
      { label: "D4", gpio: "PD4", gpioNum: 4, tags: ["PWM"], note: "Digital I/O", voltageLogic: "5.0V", bootState: "SAFE", maxCurrentMa: 20 },
      { label: "D3", gpio: "INT1", gpioNum: 3, tags: ["PWM", "INT"], note: "External Interrupt INT1 (Encoder) + PWM", voltageLogic: "5.0V", bootState: "SAFE", maxCurrentMa: 20, timerChannel: "OC2B / INT1" },
      { label: "D2", gpio: "INT0", gpioNum: 2, tags: ["INT"], note: "External Interrupt INT0 (Encoder)", voltageLogic: "5.0V", bootState: "SAFE", maxCurrentMa: 20, timerChannel: "INT0" },
      { label: "GND", gpio: "GND", gpioNum: null, tags: ["PWR"], note: "Ground reference", voltageLogic: "PWR", bootState: "POWER" },
      { label: "RX0", gpio: "PD0", gpioNum: 0, tags: ["UART", "WARN"], note: "USB Serial RX - disconnect during upload", warn: true, voltageLogic: "5.0V", bootState: "USB_UART", maxCurrentMa: 20 },
      { label: "TX1", gpio: "PD1", gpioNum: 1, tags: ["UART", "WARN"], note: "USB Serial TX - disconnect during upload", warn: true, voltageLogic: "5.0V", bootState: "USB_UART", maxCurrentMa: 20 },
    ],
  },
  mega: {
    id: "mega",
    title: "Arduino Mega 2560 (ATmega2560)",
    shortTitle: "Arduino Mega 2560",
    chipLabel: "ATmega2560",
    subtitle: "8-bit AVR · 16 MHz · 5V Logic · 54 Digital I/O · 15x PWM · 16x ADC · 4x Hardware UART",
    specs: {
      mcu: "ATmega2560",
      arch: "8-bit AVR RISC",
      clockMhz: 16,
      logicVoltage: "5.0V",
      fiveVoltTolerant: "Yes (native 5V)",
      flashKb: 256,
      sramKb: 8,
      pwmChannels: 15,
      adcChannels: 16,
      adcBits: 10,
      i2cBuses: 1,
      spiBuses: 1,
      uartPorts: 4,
      canBuses: 0,
      usbInterface: "ATmega16U2 UART0",
      reg3v3MaxMa: 50,
      pinMaxCurrentMa: 20,
      bestFor: "3D printers (RAMPS), high-pin-count multi-servo rigs",
    },
    left: [
      { label: "5V", gpio: "5V", gpioNum: null, tags: ["PWR"], note: "Regulated 5V rail (max ~500mA via USB)", voltageLogic: "PWR", bootState: "POWER", maxCurrentMa: 500 },
      { label: "3.3V", gpio: "3.3V", gpioNum: null, tags: ["PWR"], note: "Regulated 3.3V output (max 50 mA)", voltageLogic: "PWR", bootState: "POWER", maxCurrentMa: 50 },
      { label: "GND", gpio: "GND", gpioNum: null, tags: ["PWR"], note: "Ground reference", voltageLogic: "PWR", bootState: "POWER" },
      { label: "VIN", gpio: "7-12V", gpioNum: null, tags: ["PWR"], note: "External battery input (7-12V)", voltageLogic: "PWR", bootState: "POWER" },
      { label: "A0", gpio: "PF0", gpioNum: 54, tags: ["ADC"], note: "10-bit Analog Input 0", voltageLogic: "5.0V", bootState: "SAFE", adcGroup: "ADC0", maxCurrentMa: 20 },
      { label: "A1", gpio: "PF1", gpioNum: 55, tags: ["ADC"], note: "10-bit Analog Input 1", voltageLogic: "5.0V", bootState: "SAFE", adcGroup: "ADC0", maxCurrentMa: 20 },
      { label: "A2", gpio: "PF2", gpioNum: 56, tags: ["ADC"], note: "10-bit Analog Input 2", voltageLogic: "5.0V", bootState: "SAFE", adcGroup: "ADC0", maxCurrentMa: 20 },
      { label: "A8", gpio: "PK0", gpioNum: 62, tags: ["ADC"], note: "Analog Input 8 + Pin Change Interrupt", voltageLogic: "5.0V", bootState: "SAFE", adcGroup: "ADC0", maxCurrentMa: 20 },
      { label: "D50", gpio: "MISO", gpioNum: 50, tags: ["SPI"], note: "Hardware SPI MISO (different from Uno D12!)", voltageLogic: "5.0V", bootState: "SAFE", maxCurrentMa: 20 },
      { label: "D51", gpio: "MOSI", gpioNum: 51, tags: ["SPI"], note: "Hardware SPI MOSI (different from Uno D11!)", voltageLogic: "5.0V", bootState: "SAFE", maxCurrentMa: 20 },
      { label: "D52", gpio: "SCK", gpioNum: 52, tags: ["SPI"], note: "Hardware SPI SCK (different from Uno D13!)", voltageLogic: "5.0V", bootState: "SAFE", maxCurrentMa: 20 },
      { label: "D53", gpio: "SS", gpioNum: 53, tags: ["SPI"], note: "Hardware SPI SS (keep OUTPUT in master mode)", voltageLogic: "5.0V", bootState: "SAFE", maxCurrentMa: 20 },
      { label: "TX1", gpio: "D18", gpioNum: 18, tags: ["UART", "INT"], note: "Hardware Serial1 TX + External INT5", voltageLogic: "5.0V", bootState: "SAFE", maxCurrentMa: 20 },
      { label: "RX1", gpio: "D19", gpioNum: 19, tags: ["UART", "INT"], note: "Hardware Serial1 RX + External INT4", voltageLogic: "5.0V", bootState: "SAFE", maxCurrentMa: 20 },
    ],
    right: [
      { label: "D20", gpio: "SDA", gpioNum: 20, tags: ["I2C", "INT"], note: "Hardware I2C SDA (onboard 10kOhm pull-ups to 5V!)", voltageLogic: "5.0V", bootState: "SAFE", maxCurrentMa: 20 },
      { label: "D21", gpio: "SCL", gpioNum: 21, tags: ["I2C", "INT"], note: "Hardware I2C SCL (onboard 10kOhm pull-ups to 5V!)", voltageLogic: "5.0V", bootState: "SAFE", maxCurrentMa: 20 },
      { label: "D13", gpio: "PB7", gpioNum: 13, tags: ["PWM"], note: "Hardware PWM + Onboard LED", voltageLogic: "5.0V", bootState: "SAFE", maxCurrentMa: 20, timerChannel: "OC0A/OC1C" },
      { label: "D12", gpio: "PB6", gpioNum: 12, tags: ["PWM"], note: "Hardware PWM (Timer1)", voltageLogic: "5.0V", bootState: "SAFE", maxCurrentMa: 20, timerChannel: "OC1B" },
      { label: "D11", gpio: "PB5", gpioNum: 11, tags: ["PWM"], note: "Hardware PWM (Timer1 - Servo/ESC)", voltageLogic: "5.0V", bootState: "SAFE", maxCurrentMa: 20, timerChannel: "OC1A" },
      { label: "D10", gpio: "PB4", gpioNum: 10, tags: ["PWM"], note: "Hardware PWM (Timer2)", voltageLogic: "5.0V", bootState: "SAFE", maxCurrentMa: 20, timerChannel: "OC2A" },
      { label: "D9", gpio: "PH6", gpioNum: 9, tags: ["PWM"], note: "Hardware PWM (Timer2)", voltageLogic: "5.0V", bootState: "SAFE", maxCurrentMa: 20, timerChannel: "OC2B" },
      { label: "D8", gpio: "PH5", gpioNum: 8, tags: ["PWM"], note: "Hardware PWM (Timer4)", voltageLogic: "5.0V", bootState: "SAFE", maxCurrentMa: 20, timerChannel: "OC4C" },
      { label: "D6", gpio: "PH3", gpioNum: 6, tags: ["PWM"], note: "Hardware PWM (Timer4)", voltageLogic: "5.0V", bootState: "SAFE", maxCurrentMa: 20, timerChannel: "OC4A" },
      { label: "D5", gpio: "PE3", gpioNum: 5, tags: ["PWM"], note: "Hardware PWM (Timer3)", voltageLogic: "5.0V", bootState: "SAFE", maxCurrentMa: 20, timerChannel: "OC3A" },
      { label: "D3", gpio: "INT5", gpioNum: 3, tags: ["PWM", "INT"], note: "External Interrupt + PWM (Encoder)", voltageLogic: "5.0V", bootState: "SAFE", maxCurrentMa: 20, timerChannel: "OC3C" },
      { label: "D2", gpio: "INT4", gpioNum: 2, tags: ["PWM", "INT"], note: "External Interrupt + PWM (Encoder)", voltageLogic: "5.0V", bootState: "SAFE", maxCurrentMa: 20, timerChannel: "OC3B" },
      { label: "TX0", gpio: "D1", gpioNum: 1, tags: ["UART", "WARN"], note: "USB Serial0 TX - used by ASTRO", warn: true, voltageLogic: "5.0V", bootState: "USB_UART", maxCurrentMa: 20 },
      { label: "RX0", gpio: "D0", gpioNum: 0, tags: ["UART", "WARN"], note: "USB Serial0 RX - used by ASTRO", warn: true, voltageLogic: "5.0V", bootState: "USB_UART", maxCurrentMa: 20 },
    ],
  },
  pico: {
    id: "pico",
    title: "Raspberry Pi Pico (RP2040)",
    shortTitle: "Raspberry Pi Pico",
    chipLabel: "RP2040",
    subtitle: "Dual ARM Cortex-M0+ · 133 MHz · 3.3V ONLY · 8x Programmable PIO · 16x PWM · 2x I2C/SPI/UART",
    specs: {
      mcu: "RP2040",
      arch: "Dual ARM Cortex-M0+",
      clockMhz: 133,
      logicVoltage: "3.3V",
      fiveVoltTolerant: "No (strictly 3.3V)",
      flashKb: 2048,
      sramKb: 264,
      pwmChannels: 16,
      adcChannels: 3,
      adcBits: 12,
      i2cBuses: 2,
      spiBuses: 2,
      uartPorts: 2,
      canBuses: 0,
      usbInterface: "Native USB 1.1 Device/Host",
      reg3v3MaxMa: 300,
      pinMaxCurrentMa: 12,
      bestFor: "PIO deterministic timing, DShot/encoders, dual-core low-cost bots",
    },
    left: [
      { label: "GP0", gpio: "UART0 TX", gpioNum: 0, tags: ["UART", "I2C", "PWM"], note: "UART0 TX / I2C0 SDA / SPI0 RX / PWM0A", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 12, timerChannel: "PWM0A" },
      { label: "GP1", gpio: "UART0 RX", gpioNum: 1, tags: ["UART", "I2C", "PWM"], note: "UART0 RX / I2C0 SCL / SPI0 CS / PWM0B", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 12, timerChannel: "PWM0B" },
      { label: "GND", gpio: "GND", gpioNum: null, tags: ["PWR"], note: "Ground reference", voltageLogic: "PWR", bootState: "POWER" },
      { label: "GP2", gpio: "I2C1 SDA", gpioNum: 2, tags: ["I2C", "SPI", "PWM"], note: "I2C1 SDA / SPI0 SCK / PWM1A", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 12, timerChannel: "PWM1A" },
      { label: "GP3", gpio: "I2C1 SCL", gpioNum: 3, tags: ["I2C", "SPI", "PWM"], note: "I2C1 SCL / SPI0 TX / PWM1B", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 12, timerChannel: "PWM1B" },
      { label: "GP4", gpio: "I2C0 SDA", gpioNum: 4, tags: ["I2C", "UART", "PWM"], note: "Default Arduino-Pico I2C0 SDA", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 12, timerChannel: "PWM2A" },
      { label: "GP5", gpio: "I2C0 SCL", gpioNum: 5, tags: ["I2C", "UART", "PWM"], note: "Default Arduino-Pico I2C0 SCL", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 12, timerChannel: "PWM2B" },
      { label: "GP6", gpio: "PWM3A", gpioNum: 6, tags: ["PWM", "I2C"], note: "Safe GPIO / High-speed PWM / PIO", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 12, timerChannel: "PWM3A" },
      { label: "GP7", gpio: "PWM3B", gpioNum: 7, tags: ["PWM", "I2C"], note: "Safe GPIO / High-speed PWM / PIO", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 12, timerChannel: "PWM3B" },
      { label: "GP8", gpio: "UART1 TX", gpioNum: 8, tags: ["UART", "PWM"], note: "UART1 TX / PWM4A", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 12, timerChannel: "PWM4A" },
      { label: "GP9", gpio: "UART1 RX", gpioNum: 9, tags: ["UART", "PWM"], note: "UART1 RX / PWM4B", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 12, timerChannel: "PWM4B" },
      { label: "GP10", gpio: "SPI1 SCK", gpioNum: 10, tags: ["SPI", "PWM"], note: "SPI1 SCK / PWM5A", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 12, timerChannel: "PWM5A" },
      { label: "GP11", gpio: "SPI1 TX", gpioNum: 11, tags: ["SPI", "PWM"], note: "SPI1 MOSI / PWM5B", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 12, timerChannel: "PWM5B" },
      { label: "GP12", gpio: "SPI1 RX", gpioNum: 12, tags: ["SPI", "PWM"], note: "SPI1 MISO / PWM6A", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 12, timerChannel: "PWM6A" },
    ],
    right: [
      { label: "VBUS", gpio: "5V USB", gpioNum: null, tags: ["PWR"], note: "5V from Micro-USB VBUS", voltageLogic: "PWR", bootState: "POWER" },
      { label: "VSYS", gpio: "1.8-5.5V", gpioNum: null, tags: ["PWR"], note: "Main system input (via Schottky diode for battery)", voltageLogic: "PWR", bootState: "POWER" },
      { label: "3V3", gpio: "3.3V OUT", gpioNum: null, tags: ["PWR", "WARN"], note: "3.3V Buck-Boost output (max 300 mA · NOT 5V TOLERANT!)", warn: true, voltageLogic: "PWR", bootState: "POWER", maxCurrentMa: 300 },
      { label: "GP28", gpio: "ADC2", gpioNum: 28, tags: ["ADC", "PWM"], note: "12-bit ADC2 (0-3.3V) / PWM6A", voltageLogic: "3.3V", bootState: "SAFE", adcGroup: "ADC0", maxCurrentMa: 12, timerChannel: "PWM6A" },
      { label: "GP27", gpio: "ADC1", gpioNum: 27, tags: ["ADC", "I2C", "PWM"], note: "12-bit ADC1 (0-3.3V) / I2C1 SCL", voltageLogic: "3.3V", bootState: "SAFE", adcGroup: "ADC0", maxCurrentMa: 12, timerChannel: "PWM5B" },
      { label: "GP26", gpio: "ADC0", gpioNum: 26, tags: ["ADC", "I2C", "PWM"], note: "12-bit ADC0 (0-3.3V) / I2C1 SDA", voltageLogic: "3.3V", bootState: "SAFE", adcGroup: "ADC0", maxCurrentMa: 12, timerChannel: "PWM5A" },
      { label: "GP22", gpio: "PWM3A", gpioNum: 22, tags: ["PWM"], note: "Safe general-purpose GPIO / PIO", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 12, timerChannel: "PWM3A" },
      { label: "GP21", gpio: "I2C0 SCL", gpioNum: 21, tags: ["I2C", "PWM"], note: "I2C0 SCL / PWM2B", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 12, timerChannel: "PWM2B" },
      { label: "GP20", gpio: "I2C0 SDA", gpioNum: 20, tags: ["I2C", "PWM"], note: "I2C0 SDA / PWM2A", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 12, timerChannel: "PWM2A" },
      { label: "GP19", gpio: "SPI0 TX", gpioNum: 19, tags: ["SPI", "PWM"], note: "SPI0 MOSI / PWM1B", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 12, timerChannel: "PWM1B" },
      { label: "GP18", gpio: "SPI0 SCK", gpioNum: 18, tags: ["SPI", "PWM"], note: "SPI0 SCK / PWM1A", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 12, timerChannel: "PWM1A" },
      { label: "GP17", gpio: "SPI0 CS", gpioNum: 17, tags: ["SPI", "PWM"], note: "SPI0 Chip Select / PWM0B", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 12, timerChannel: "PWM0B" },
      { label: "GP16", gpio: "SPI0 RX", gpioNum: 16, tags: ["SPI", "PWM"], note: "SPI0 MISO / PWM0A", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 12, timerChannel: "PWM0A" },
      { label: "GND", gpio: "GND", gpioNum: null, tags: ["PWR"], note: "Ground reference", voltageLogic: "PWR", bootState: "POWER" },
    ],
  },
  stm32: {
    id: "stm32",
    title: "STM32F103C8 (Blue Pill)",
    shortTitle: "STM32F103 Blue Pill",
    chipLabel: "STM32F103",
    subtitle: "ARM Cortex-M3 · 72 MHz · 3.3V Logic (5V-tolerant FT pins) · Native CAN + USB + 12-bit ADC",
    specs: {
      mcu: "STM32F103C8T6",
      arch: "ARM Cortex-M3",
      clockMhz: 72,
      logicVoltage: "3.3V",
      fiveVoltTolerant: "Partial (FT pins only)",
      flashKb: 64,
      sramKb: 20,
      pwmChannels: 15,
      adcChannels: 10,
      adcBits: 12,
      i2cBuses: 2,
      spiBuses: 2,
      uartPorts: 3,
      canBuses: 1,
      usbInterface: "Native USB FS (shared w/ CAN)",
      reg3v3MaxMa: 300,
      pinMaxCurrentMa: 15,
      bestFor: "Industrial CAN nodes, BLDC TIM1 complementary PWM, SWD debug",
    },
    left: [
      { label: "VBAT", gpio: "RTC PWR", gpioNum: null, tags: ["PWR"], note: "Backup battery input for RTC", voltageLogic: "PWR", bootState: "POWER" },
      { label: "PC13", gpio: "LED", gpioNum: 32, tags: ["WARN"], note: "Onboard LED (active-low) · Max 3 mA sink only!", warn: true, voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 3 },
      { label: "PA0", gpio: "ADC0", gpioNum: 0, tags: ["ADC", "PWM"], note: "12-bit ADC0 / TIM2_CH1 PWM / WKUP", voltageLogic: "3.3V", bootState: "SAFE", adcGroup: "ADC1", maxCurrentMa: 15, timerChannel: "TIM2_CH1" },
      { label: "PA1", gpio: "ADC1", gpioNum: 1, tags: ["ADC", "PWM"], note: "12-bit ADC1 / TIM2_CH2 PWM", voltageLogic: "3.3V", bootState: "SAFE", adcGroup: "ADC1", maxCurrentMa: 15, timerChannel: "TIM2_CH2" },
      { label: "PA2", gpio: "TX2", gpioNum: 2, tags: ["UART", "ADC", "PWM"], note: "USART2 TX / TIM2_CH3 PWM", voltageLogic: "3.3V", bootState: "SAFE", adcGroup: "ADC1", maxCurrentMa: 15, timerChannel: "TIM2_CH3" },
      { label: "PA3", gpio: "RX2", gpioNum: 3, tags: ["UART", "ADC", "PWM"], note: "USART2 RX / TIM2_CH4 PWM", voltageLogic: "3.3V", bootState: "SAFE", adcGroup: "ADC1", maxCurrentMa: 15, timerChannel: "TIM2_CH4" },
      { label: "PA4", gpio: "SPI1 CS", gpioNum: 4, tags: ["SPI", "ADC"], note: "SPI1 NSS / ADC4", voltageLogic: "3.3V", bootState: "SAFE", adcGroup: "ADC1", maxCurrentMa: 15 },
      { label: "PA5", gpio: "SPI1 SCK", gpioNum: 5, tags: ["SPI", "ADC"], note: "SPI1 SCK / ADC5", voltageLogic: "3.3V", bootState: "SAFE", adcGroup: "ADC1", maxCurrentMa: 15 },
      { label: "PA6", gpio: "SPI1 MISO", gpioNum: 6, tags: ["SPI", "ADC", "PWM"], note: "SPI1 MISO / TIM3_CH1 PWM", voltageLogic: "3.3V", bootState: "SAFE", adcGroup: "ADC1", maxCurrentMa: 15, timerChannel: "TIM3_CH1" },
      { label: "PA7", gpio: "SPI1 MOSI", gpioNum: 7, tags: ["SPI", "ADC", "PWM"], note: "SPI1 MOSI / TIM3_CH2 PWM", voltageLogic: "3.3V", bootState: "SAFE", adcGroup: "ADC1", maxCurrentMa: 15, timerChannel: "TIM3_CH2" },
      { label: "PB0", gpio: "ADC8", gpioNum: 16, tags: ["ADC", "PWM"], note: "12-bit ADC8 / TIM3_CH3 PWM", voltageLogic: "3.3V", bootState: "SAFE", adcGroup: "ADC1", maxCurrentMa: 15, timerChannel: "TIM3_CH3" },
      { label: "PB1", gpio: "ADC9", gpioNum: 17, tags: ["ADC", "PWM"], note: "12-bit ADC9 / TIM3_CH4 PWM", voltageLogic: "3.3V", bootState: "SAFE", adcGroup: "ADC1", maxCurrentMa: 15, timerChannel: "TIM3_CH4" },
      { label: "PB10", gpio: "TX3/SCL2", gpioNum: 26, tags: ["UART", "I2C"], note: "USART3 TX / I2C2 SCL (5V-tolerant FT)", voltageLogic: "3.3V (5V-FT)", bootState: "SAFE", maxCurrentMa: 15 },
      { label: "PB11", gpio: "RX3/SDA2", gpioNum: 27, tags: ["UART", "I2C"], note: "USART3 RX / I2C2 SDA (5V-tolerant FT)", voltageLogic: "3.3V (5V-FT)", bootState: "SAFE", maxCurrentMa: 15 },
    ],
    right: [
      { label: "5V", gpio: "5V IN", gpioNum: null, tags: ["PWR"], note: "5V USB / External input", voltageLogic: "PWR", bootState: "POWER" },
      { label: "GND", gpio: "GND", gpioNum: null, tags: ["PWR"], note: "Ground reference", voltageLogic: "PWR", bootState: "POWER" },
      { label: "3.3V", gpio: "3.3V", gpioNum: null, tags: ["PWR"], note: "Regulated 3.3V rail (RT9193 ~300 mA)", voltageLogic: "PWR", bootState: "POWER", maxCurrentMa: 300 },
      { label: "PB9", gpio: "PWM/CAN", gpioNum: 25, tags: ["PWM", "I2C", "CAN"], note: "TIM4_CH4 / Remapped CAN TX / I2C1 SDA (FT)", voltageLogic: "3.3V (5V-FT)", bootState: "SAFE", maxCurrentMa: 15, timerChannel: "TIM4_CH4" },
      { label: "PB8", gpio: "PWM/CAN", gpioNum: 24, tags: ["PWM", "I2C", "CAN"], note: "TIM4_CH3 / Remapped CAN RX / I2C1 SCL (FT)", voltageLogic: "3.3V (5V-FT)", bootState: "SAFE", maxCurrentMa: 15, timerChannel: "TIM4_CH3" },
      { label: "PB7", gpio: "I2C1 SDA", gpioNum: 23, tags: ["I2C", "PWM"], note: "Default Hardware I2C1 SDA (5V-tolerant FT)", voltageLogic: "3.3V (5V-FT)", bootState: "SAFE", maxCurrentMa: 15, timerChannel: "TIM4_CH2" },
      { label: "PB6", gpio: "I2C1 SCL", gpioNum: 22, tags: ["I2C", "PWM"], note: "Default Hardware I2C1 SCL (5V-tolerant FT)", voltageLogic: "3.3V (5V-FT)", bootState: "SAFE", maxCurrentMa: 15, timerChannel: "TIM4_CH1" },
      { label: "PB5", gpio: "GPIO", gpioNum: 21, tags: ["PWM"], note: "Safe GPIO", voltageLogic: "3.3V", bootState: "SAFE", maxCurrentMa: 15 },
      { label: "PA12", gpio: "USB D+", gpioNum: 12, tags: ["CAN", "WARN"], note: "Native USB D+ / CAN TX (shared with USB!)", warn: true, voltageLogic: "3.3V (5V-FT)", bootState: "USB_UART", maxCurrentMa: 15 },
      { label: "PA11", gpio: "USB D-", gpioNum: 11, tags: ["CAN", "WARN"], note: "Native USB D- / CAN RX (shared with USB!)", warn: true, voltageLogic: "3.3V (5V-FT)", bootState: "USB_UART", maxCurrentMa: 15 },
      { label: "PA10", gpio: "RX1", gpioNum: 10, tags: ["UART"], note: "USART1 RX (5V-tolerant FT - Bootloader UART)", voltageLogic: "3.3V (5V-FT)", bootState: "SAFE", maxCurrentMa: 15 },
      { label: "PA9", gpio: "TX1", gpioNum: 9, tags: ["UART"], note: "USART1 TX (5V-tolerant FT - Bootloader UART)", voltageLogic: "3.3V (5V-FT)", bootState: "SAFE", maxCurrentMa: 15 },
      { label: "PA8", gpio: "TIM1_CH1", gpioNum: 8, tags: ["PWM"], note: "Advanced Timer1 PWM (BLDC FOC complementary)", voltageLogic: "3.3V (5V-FT)", bootState: "SAFE", maxCurrentMa: 15, timerChannel: "TIM1_CH1" },
      { label: "PB15", gpio: "SPI2 MOSI", gpioNum: 31, tags: ["SPI"], note: "SPI2 MOSI (5V-tolerant FT)", voltageLogic: "3.3V (5V-FT)", bootState: "SAFE", maxCurrentMa: 15 },
    ],
  },
};

export const BOARD_FIELD_ERRATA: Record<string, BoardFieldIssue[]> = {
  esp32: [
    {
      id: "esp32-wifi-greenhouse",
      severity: "critical",
      title: "Wi-Fi Drop / Reset Breaks Long Timers (Greenhouse / 24-7)",
      symptom: "If Wi-Fi drops or brownout resets ESP32 at minute 30 of a 1h schedule, RAM millis() restarts from 0 (total delay becomes 1.5h+).",
      fix: "Persist next-run epoch in Preferences (NVS) + RTC_DATA_ATTR, disable WiFi.setSleep(false), and use non-blocking reconnect with TWDT.",
      fixCode: `#include <Preferences.h>\n#include <esp_task_wdt.h>\nPreferences prefs;\nRTC_DATA_ATTR int64_t nextCheckEpoch = 0;\n// Use time(nullptr) >= nextCheckEpoch + prefs.putLong64("next", nextCheckEpoch);`,
    },
    {
      id: "esp32-brownout-wifi",
      severity: "critical",
      title: "Brownout Reset on Wi-Fi TX or Relay Switch (500 mA Spike)",
      symptom: "Board prints 'Brownout detector was triggered' whenever Wi-Fi transmits or a 5V relay/pump energizes.",
      fix: "Add 100uF electrolytic + 100nF ceramic capacitors across 3V3/GND near the ESP32, use a dedicated 5V/2A supply, and optocouple relays.",
    },
    {
      id: "esp32-i2c-hang",
      severity: "warn",
      title: "I2C Bus Freeze (SDA Stuck LOW After EMI/Brownout)",
      symptom: "MPU6050/BME280/OLED stops responding randomly until full power cycle.",
      fix: "Set Wire.setTimeOut(50) and clock SCL 16x before Wire.begin() to release stuck slaves (I2C Spec 3.1.16).",
      fixCode: `Wire.begin(21, 22);\nWire.setTimeOut(50); // Prevent infinite I2C hang`,
    },
    {
      id: "esp32-rev0-wdt",
      severity: "tip",
      title: "Rev0 Spurious WDT Reset on First Power-On",
      symptom: "Older WROOM-32 boards fail Wi-Fi on every odd power-on until WDT reboots ~10s later (Espressif ECO 3.1).",
      fix: "Check rtc_get_reset_reason(0) == POWERON_RESET or use Arduino-ESP32 Core v3.x.",
    },
  ],
  esp32s3: [
    {
      id: "s3-serial-hang",
      severity: "critical",
      title: "while (!Serial); Freezes Forever on Battery / Wall Adapter",
      symptom: "Sketch works on PC USB, but refuses to boot when powered from a 5V power bank or LiPo.",
      fix: "Always bound USB CDC wait with a 2.5s timeout.",
      fixCode: `Serial.begin(115200);\nunsigned long _t0 = millis();\nwhile (!Serial && millis() - _t0 < 2500UL) { delay(10); }`,
    },
    {
      id: "s3-usb-pins",
      severity: "warn",
      title: "GPIO 19 & 20 Are Native USB D-/D+",
      symptom: "Assigning GPIO 19/20 to sensors or PWM instantly disconnects USB Serial & flashing.",
      fix: "Leave GPIO 19/20 free; use GPIO 4-14 for safe PWM/ADC1/SPI.",
    },
    {
      id: "s3-wifi-sleep",
      severity: "warn",
      title: "Multi-Day Wi-Fi + MQTT Silent Disconnects",
      symptom: "ESP32-S3 stops sending MQTT telemetry after 24-48h of continuous operation.",
      fix: "Call WiFi.setSleep(false), enable Task Watchdog (15s), and use static IP or DHCP reservation on 2.4GHz fixed channel 1/6/11.",
    },
  ],
  uno: [
    {
      id: "uno-millis-rollover",
      severity: "critical",
      title: "49.7-Day millis() Overflow Freeze",
      symptom: "System stops triggering timers after 49 days, 17 hours because millis() >= nextTime wraps to 0.",
      fix: "Always compare unsigned subtraction: (uint32_t)(millis() - lastMs) >= intervalMs.",
      fixCode: `if ((uint32_t)(millis() - lastRunMs) >= 60000UL) { lastRunMs += 60000UL; }`,
    },
    {
      id: "uno-sram-crash",
      severity: "warn",
      title: "2 KB SRAM Silent Stack Corruption",
      symptom: "Random gibberish on Serial or sudden reboot when using String or long Serial.println literals.",
      fix: "Wrap constant strings in F(...) to store in Flash, avoid String concatenation in loop(), and keep dynamic RAM < 70%.",
    },
    {
      id: "uno-wdt",
      severity: "tip",
      title: "Hardware Watchdog for Unattended Operation",
      symptom: "EMI from motors/relays can lock ATmega328P permanently without recovery.",
      fix: "Enable <avr/wdt.h> (wdt_enable(WDTO_4S)) and call wdt_reset() every loop.",
      fixCode: `#include <avr/wdt.h>\n// setup(): wdt_enable(WDTO_4S);\n// loop():  wdt_reset();`,
    },
  ],
  nano: [
    {
      id: "nano-bootloader",
      severity: "critical",
      title: "avrdude: stk500_getsync() Upload Failure (Old Bootloader)",
      symptom: "Nano clones fail to flash with default FQBN at 115200 baud.",
      fix: "Most CH340 Nano clones use the Old Bootloader (57600 baud): use FQBN arduino:avr:nano:cpu=atmega328old.",
    },
    {
      id: "nano-a6-a7",
      severity: "critical",
      title: "A6 & A7 Are Strictly Analog Input-Only",
      symptom: "digitalWrite(A6, HIGH) or digitalRead(A7) does nothing.",
      fix: "Only use analogRead(A6) / analogRead(A7); move digital I/O to D2-D12 or A0-A5.",
    },
    {
      id: "nano-3v3-rail",
      severity: "warn",
      title: "3.3V Pin Limited to ~50 mA (CH340/FTDI Internal LDO)",
      symptom: "Powering nRF24L01+, ESP-01, or OLED from Nano 3.3V pin causes brownouts and packet loss.",
      fix: "Use an external AMS1117-3.3 or LM2596 buck converter + 100uF cap for 3.3V radios.",
    },
  ],
  mega: [
    {
      id: "mega-triple-bang",
      severity: "warn",
      title: "Famous '!!!' Bootloader Hang (STK500v2)",
      symptom: "Upload stalls at 90% and times out if your code contains three exclamation marks (!!!) in any string.",
      fix: "Never put !!! in Serial logs or comments compiled into strings; older Mega bootloaders enter monitor mode on !!!.",
    },
    {
      id: "mega-5v-logic",
      severity: "critical",
      title: "5V I2C Pull-Ups Can Damage 3.3V Sensors",
      symptom: "Mega 2560 has onboard 10kOhm pull-ups to 5V on SDA (D20) and SCL (D21).",
      fix: "Always insert a bidirectional 5V/3.3V I2C level shifter before connecting 3.3V IMUs (MPU6050/BME280/VL53L0X).",
    },
  ],
  teensy41: [
    {
      id: "teensy-3v3-strict",
      severity: "critical",
      title: "ALL I/O Pins Are Strictly 3.3V (Instant Damage at 5V)",
      symptom: "Applying 5V from an HC-SR04 Echo or 5V encoder directly to IMXRT1062 permanently kills the chip.",
      fix: "Use a resistor voltage divider or 74LVC245 / TXS0108E level shifter on every 5V input.",
    },
    {
      id: "teensy-crashreport",
      severity: "tip",
      title: "Built-In Post-Mortem CrashReport on Boot",
      symptom: "HardFaults reboot Teensy silently without showing which line crashed.",
      fix: "Check if (CrashReport) Serial.print(CrashReport); at top of setup() to print exact fault address.",
      fixCode: `if (CrashReport) { Serial.print(CrashReport); CrashReport.clear(); }`,
    },
  ],
  pico: [
    {
      id: "pico-adc-noise",
      severity: "warn",
      title: "RP2040 ADC Noise from Onboard SMPS (RT6150)",
      symptom: "Analog readings on GP26-GP28 jitter by +/-15-30 LSB when idle.",
      fix: "Set GP23 HIGH to force the SMPS into low-noise PWM mode during ADC sampling, and filter ADC_VREF with 1uF+100nF.",
      fixCode: `pinMode(23, OUTPUT); digitalWrite(23, HIGH); // Force low-noise PWM SMPS mode`,
    },
    {
      id: "pico-no-eeprom",
      severity: "warn",
      title: "Zero Hardware EEPROM (Flash Emulation Wear)",
      symptom: "Writing config frequently wears out QSPI Flash and briefly halts Core 1 (XIP stall).",
      fix: "Batch saves in LittleFS or add an external I2C FRAM/EEPROM, and call rp2040.idleOtherCore() before flash writes.",
    },
  ],
  stm32: [
    {
      id: "stm32-r10-usb",
      severity: "critical",
      title: "Famous Blue Pill R10 10kOhm USB Pull-Up Bug",
      symptom: "Windows/Linux reports 'Unknown USB Device (Device Descriptor Request Failed)' on Blue Pill USB.",
      fix: "Many clones ship with R10 = 10kOhm instead of 1.5kOhm on PA12 (USB D+). Solder a 1.8kOhm resistor in parallel with R10 (or use ST-Link SWD).",
    },
    {
      id: "stm32-clones",
      severity: "warn",
      title: "Counterfeit CS32F103 / CKS32 / GD32 Clones",
      symptom: "ST-Link fails with 'Unexpected IDCODE' or timers/I2C behave differently.",
      fix: "Verify chip ID via SWD; use STM32duino Generic F103C8 and enable Wire.setSDA(PB7); Wire.setSCL(PB6); explicitly.",
    },
    {
      id: "stm32-pc13",
      severity: "tip",
      title: "PC13 RTC Domain Max 3 mA Sink Current",
      symptom: "Driving relays or bright LEDs from PC13 browns out the RTC backup domain.",
      fix: "Reserve PC13 strictly for the active-low onboard status LED.",
    },
  ],
};

/* ---------- Helper utilities ---------- */

export function getBoardPinList(board: BoardPinout): Array<{ side: "left" | "right"; index: number; pin: PinInfo }> {
  const out: Array<{ side: "left" | "right"; index: number; pin: PinInfo }> = [];
  board.left.forEach((pin, index) => out.push({ side: "left", index, pin }));
  board.right.forEach((pin, index) => out.push({ side: "right", index, pin }));
  return out;
}

export function getPinDefineSnippet(boardId: string, pin: PinInfo, customName?: string): string {
  const macroBase = (customName || `PIN_${pin.label}`)
    .toUpperCase()
    .replace(/[^A-Z0-9_]/g, "_")
    .replace(/^_+/, "") || "PIN_IO";
  if (boardId === "stm32" && /^P[A-C]\d+$/.test(pin.label)) {
    return `#define ${macroBase} ${pin.label} // ${pin.gpio} (${pin.tags.join("/")})`;
  }
  if (/^A\d+$/.test(pin.label)) {
    return `#define ${macroBase} ${pin.label} // ${pin.gpio} (${pin.tags.join("/")})`;
  }
  const val = pin.gpioNum !== null ? String(pin.gpioNum) : pin.label;
  return `#define ${macroBase} ${val} // ${pin.label} · ${pin.gpio}`;
}

export function findPinByToken(
  board: BoardPinout,
  token: string,
): { side: "left" | "right"; index: number; pin: PinInfo } | null {
  const clean = token.trim().toUpperCase();
  const all = getBoardPinList(board);

  // Direct label match (e.g. "A4", "PA8", "PC13", "GP21", "D13", "P18")
  for (const item of all) {
    if (item.pin.label.toUpperCase() === clean) return item;
  }

  // Numeric GPIO match (e.g. "21", "GPIO21", "D21", "GP21")
  const numMatch = clean.match(/^(?:GPIO_?|GP|D|P)?(\d+)$/);
  if (numMatch) {
    const n = parseInt(numMatch[1], 10);
    for (const item of all) {
      if (item.pin.gpioNum === n) return item;
    }
  }
  return null;
}

function stripCppCommentsPreserveLines(code: string): string {
  let out = "";
  let i = 0;
  let inStr: string | null = null;
  while (i < code.length) {
    const ch = code[i];
    const next = code[i + 1];
    if (inStr) {
      out += ch;
      if (ch === "\\" && i + 1 < code.length) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === inStr) inStr = null;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inStr = ch;
      out += ch;
      i++;
      continue;
    }
    if (ch === "/" && next === "/") {
      while (i < code.length && code[i] !== "\n") {
        out += " ";
        i++;
      }
      continue;
    }
    if (ch === "/" && next === "*") {
      out += "  ";
      i += 2;
      while (i < code.length && !(code[i] === "*" && code[i + 1] === "/")) {
        out += code[i] === "\n" ? "\n" : " ";
        i++;
      }
      if (i < code.length) {
        out += "  ";
        i += 2;
      }
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

/* ---------- Live Active Sketch Pin Scanner ---------- */

export function scanSketchPinUsage(code: string, boardId: string): SketchPinAuditResult {
  const board = PINOUT_BOARDS[boardId] || PINOUT_BOARDS.esp32;
  const cleaned = stripCppCommentsPreserveLines(code || "");
  const lines = cleaned.split(/\r?\n/);
  const usesWifi = /#\s*include\s*[<"]\s*(?:WiFi|ESPAsyncWebServer|esp_wifi)\.h\s*[>"]/i.test(cleaned);

  // 1. Collect symbolic pin definitions (#define NAME 21, const int NAME = 21)
  const symbolToToken = new Map<string, { token: string; line: number }>();
  const refMap = new Map<string, SketchPinRef>();

  const recordUsage = (
    rawToken: string,
    kind: SketchPinRef["usages"][number]["kind"],
    symbol: string,
    line: number,
  ) => {
    const resolved = symbolToToken.get(rawToken)?.token || rawToken;
    const trimmed = resolved.trim();
    if (!trimmed) return;
    const match = findPinByToken(board, trimmed);
    const key = match ? `${match.side}:${match.index}` : `RAW:${trimmed.toUpperCase()}`;
    let entry = refMap.get(key);
    if (!entry) {
      entry = {
        pinToken: match ? match.pin.label : trimmed,
        gpioNum: match ? match.pin.gpioNum : /^\d+$/.test(trimmed) ? parseInt(trimmed, 10) : null,
        matchedSide: match ? match.side : null,
        matchedIndex: match ? match.index : -1,
        matchedPin: match ? match.pin : null,
        usages: [],
      };
      refMap.set(key, entry);
    }
    const already = entry.usages.some((u) => u.kind === kind && u.line === line && u.symbol === symbol);
    if (!already) {
      entry.usages.push({ kind, symbol, line });
    }
  };

  lines.forEach((lineText, idx) => {
    const lineNo = idx + 1;

    // #define PIN_MOTOR 25 or #define SDA_PIN A4
    const defMatch = lineText.match(/^\s*#\s*define\s+([A-Za-z_]\w*)\s+((?:A|D|GP|PA|PB|PC)\d+|\d+)\b/);
    if (defMatch) {
      const sym = defMatch[1];
      const tok = defMatch[2];
      if (/PIN|GPIO|SDA|SCL|MOSI|MISO|SCK|CS|TX|RX|PWM|LED|MOTOR|SERVO|ENC|TRIG|ECHO|RELAY|BTN|ADC|CAN/i.test(sym)) {
        symbolToToken.set(sym, { token: tok, line: lineNo });
        recordUsage(tok, "DEFINE", sym, lineNo);
      }
    }

    // const int / constexpr uint8_t pinX = 25;
    const constMatch = lineText.match(
      /\b(?:const|constexpr)\s+(?:int|uint8_t|int8_t|byte|uint16_t)\s+([A-Za-z_]\w*)\s*=\s*((?:A|D|GP|PA|PB|PC)\d+|\d+)\b/,
    );
    if (constMatch) {
      const sym = constMatch[1];
      const tok = constMatch[2];
      if (/pin|gpio|sda|scl|mosi|miso|sck|cs|tx|rx|pwm|led|motor|servo|enc|trig|echo|relay|btn|adc|can/i.test(sym)) {
        symbolToToken.set(sym, { token: tok, line: lineNo });
        recordUsage(tok, "DEFINE", sym, lineNo);
      }
    }

    // pinMode(pin, OUTPUT/INPUT)
    const pmRegex = /\bpinMode\s*\(\s*([A-Za-z_]\w*|\d+)\s*,\s*([A-Z_]+)\s*\)/g;
    let m: RegExpExecArray | null;
    while ((m = pmRegex.exec(lineText)) !== null) {
      const kind = m[2].includes("OUTPUT") ? "OUTPUT" : "INPUT";
      recordUsage(m[1], kind, `pinMode(${m[1]}, ${m[2]})`, lineNo);
    }

    // digitalWrite(pin, ...)
    const dwRegex = /\bdigitalWrite\s*\(\s*([A-Za-z_]\w*|\d+)\s*,/g;
    while ((m = dwRegex.exec(lineText)) !== null) {
      recordUsage(m[1], "OUTPUT", `digitalWrite(${m[1]})`, lineNo);
    }

    // analogWrite / ledcAttach / ledcAttachPin
    const pwmRegex = /\b(?:analogWrite|ledcAttach|ledcAttachPin)\s*\(\s*([A-Za-z_]\w*|\d+)\s*,/g;
    while ((m = pwmRegex.exec(lineText)) !== null) {
      recordUsage(m[1], "PWM", `${m[0].split("(")[0].trim()}(${m[1]})`, lineNo);
    }

    // analogRead(pin)
    const arRegex = /\banalogRead\s*\(\s*([A-Za-z_]\w*|\d+)\s*\)/g;
    while ((m = arRegex.exec(lineText)) !== null) {
      recordUsage(m[1], "ANALOG", `analogRead(${m[1]})`, lineNo);
    }

    // Wire.begin(sda, scl)
    const wireRegex = /\bWire\d*\.begin\s*\(\s*([A-Za-z_]\w*|\d+)\s*,\s*([A-Za-z_]\w*|\d+)/g;
    while ((m = wireRegex.exec(lineText)) !== null) {
      recordUsage(m[1], "I2C", `Wire.begin SDA(${m[1]})`, lineNo);
      recordUsage(m[2], "I2C", `Wire.begin SCL(${m[2]})`, lineNo);
    }

    // servo.attach(pin)
    const servoRegex = /\.\s*attach\s*\(\s*([A-Za-z_]\w*|\d+)/g;
    while ((m = servoRegex.exec(lineText)) !== null) {
      recordUsage(m[1], "SERVO", `attach(${m[1]})`, lineNo);
    }

    // Serial2.begin(baud, SERIAL_8N1, rx, tx)
    const serRegex = /\bSerial[123]\.begin\s*\([^,]+,[^,]+,\s*([A-Za-z_]\w*|\d+)\s*,\s*([A-Za-z_]\w*|\d+)/g;
    while ((m = serRegex.exec(lineText)) !== null) {
      recordUsage(m[1], "UART", `Serial RX(${m[1]})`, lineNo);
      recordUsage(m[2], "UART", `Serial TX(${m[2]})`, lineNo);
    }
  });

  const usedPins = Array.from(refMap.values());
  const issues: PinAuditIssue[] = [];

  for (const ref of usedPins) {
    const pin = ref.matchedPin;
    const firstLine = ref.usages[0]?.line;

    // Duplicate distinct #define symbols mapped to the exact same physical pin
    const defines = ref.usages.filter((u) => u.kind === "DEFINE");
    const uniqueDefineNames = Array.from(new Set(defines.map((d) => d.symbol)));
    if (uniqueDefineNames.length > 1) {
      issues.push({
        severity: "critical",
        code: "DUPLICATE_PIN",
        pinLabel: ref.pinToken,
        side: ref.matchedSide,
        index: ref.matchedIndex,
        title: `Duplicate Pin Assignment on ${ref.pinToken}`,
        detail: `Multiple macros map to ${ref.pinToken}: ${uniqueDefineNames.join(", ")}.`,
        recommendation: "Reassign one of the conflicting signals to an unused safe GPIO.",
        line: defines[1]?.line,
      });
    }

    if (!pin) continue;

    const hasOutput = ref.usages.some((u) => u.kind === "OUTPUT" || u.kind === "PWM" || u.kind === "SERVO");
    const hasAnalog = ref.usages.some((u) => u.kind === "ANALOG");

    // Input-only pin used as OUTPUT/PWM
    if (pin.bootState === "INPUT_ONLY" && hasOutput) {
      issues.push({
        severity: "critical",
        code: "INPUT_ONLY_OUTPUT",
        pinLabel: pin.label,
        side: ref.matchedSide,
        index: ref.matchedIndex,
        title: `${pin.label} (${pin.gpio}) Is Strictly Input-Only`,
        detail: `Sketch drives ${pin.label} as OUTPUT/PWM, which has no output driver on ${board.shortTitle}.`,
        recommendation: "Move output/PWM to a bidirectional safe GPIO (e.g. GPIO 25/26/27/32/33 on ESP32 or D2-D12 on AVR).",
        line: firstLine,
      });
    }

    // Boot strapping pin warning
    if (pin.bootState === "STRAPPING") {
      issues.push({
        severity: pin.label === "D12" || pin.label === "IO0" ? "critical" : "warn",
        code: "STRAPPING_HAZARD",
        pinLabel: pin.label,
        side: ref.matchedSide,
        index: ref.matchedIndex,
        title: `Boot Strapping Pin Used: ${pin.label} (${pin.gpio})`,
        detail: pin.note,
        recommendation: "Avoid external pull-ups/loads that force boot state, or migrate to a safe GPIO.",
        line: firstLine,
      });
    }

    // USB / Primary UART0 conflict
    if (pin.bootState === "USB_UART") {
      issues.push({
        severity: "warn",
        code: "USB_UART_CONFLICT",
        pinLabel: pin.label,
        side: ref.matchedSide,
        index: ref.matchedIndex,
        title: `USB / Serial0 Pin Used: ${pin.label} (${pin.gpio})`,
        detail: `${pin.note}. Reusing this pin can break flashing or ASTRO Serial telemetry.`,
        recommendation: "Use secondary UART (UART2/Serial1) or a free GPIO instead.",
        line: firstLine,
      });
    }

    // ESP32 ADC2 + Wi-Fi conflict
    if ((board.id === "esp32" || board.id === "esp32s3") && usesWifi && hasAnalog && pin.adcGroup === "ADC2") {
      issues.push({
        severity: "critical",
        code: "ADC2_WIFI_CONFLICT",
        pinLabel: pin.label,
        side: ref.matchedSide,
        index: ref.matchedIndex,
        title: `ADC2 + Wi-Fi Hardware Conflict on ${pin.label}`,
        detail: `Sketch includes Wi-Fi and calls analogRead() on ${pin.label} (ADC2), which is locked by the Wi-Fi radio.`,
        recommendation: "Move analog sensor to an ADC1 pin (GPIO 32-39 on ESP32, GPIO 1-10 on ESP32-S3).",
        line: firstLine,
      });
    }

    // STM32 PC13 max 3mA warning
    if (board.id === "stm32" && pin.label === "PC13" && hasOutput) {
      issues.push({
        severity: "info",
        code: "LOW_CURRENT_SINK",
        pinLabel: pin.label,
        side: ref.matchedSide,
        index: ref.matchedIndex,
        title: "PC13 RTC Domain Current Limit (3 mA Max)",
        detail: "PC13 is powered from the RTC domain and can only sink 3 mA safely.",
        recommendation: "Use PC13 only for the onboard status LED; drive actuators from PA/PB pins.",
        line: firstLine,
      });
    }
  }

  const allPins = getBoardPinList(board);
  const safeGpioCount = allPins.filter((p) => p.pin.bootState === "SAFE").length;
  const critCount = issues.filter((i) => i.severity === "critical").length;
  const warnCount = issues.filter((i) => i.severity === "warn").length;
  const healthScore = Math.max(0, Math.min(100, 100 - critCount * 22 - warnCount * 8));

  return {
    boardId: board.id,
    usesWifi,
    totalPinsOnBoard: allPins.length,
    safeGpioCount,
    usedPins,
    issues,
    healthScore,
  };
}

/* ---------- Interactive Pin Planner & Auto-Allocator ---------- */

export function validatePinPlan(boardId: string, assignments: PinAssignment[]): PinAuditIssue[] {
  const board = PINOUT_BOARDS[boardId] || PINOUT_BOARDS.esp32;
  const issues: PinAuditIssue[] = [];
  const seenPins = new Map<string, string>();
  const seenNames = new Map<string, string>();

  for (const a of assignments) {
    const key = `${a.side}:${a.index}`;
    const list = a.side === "left" ? board.left : board.right;
    const pin = list[a.index];
    if (!pin) continue;

    if (seenPins.has(key)) {
      issues.push({
        severity: "critical",
        code: "DUPLICATE_PIN",
        pinLabel: pin.label,
        side: a.side,
        index: a.index,
        title: `Pin Collision on ${pin.label}`,
        detail: `Both "${seenPins.get(key)}" and "${a.signalName}" are assigned to ${pin.label}.`,
        recommendation: "Move one signal to another free GPIO.",
      });
    } else {
      seenPins.set(key, a.signalName);
    }

    const normName = a.signalName.trim().toUpperCase();
    if (normName && seenNames.has(normName)) {
      issues.push({
        severity: "warn",
        code: "DUPLICATE_PIN",
        pinLabel: pin.label,
        side: a.side,
        index: a.index,
        title: `Duplicate Signal Name: ${a.signalName}`,
        detail: `Signal "${a.signalName}" is already assigned to ${seenNames.get(normName)}.`,
        recommendation: "Use unique C++ macro names for each pin assignment.",
      });
    } else if (normName) {
      seenNames.set(normName, pin.label);
    }

    const isOutputRole =
      a.role === "GPIO_OUT" ||
      a.role === "PWM" ||
      a.role === "SERVO" ||
      a.role === "SPI_MOSI" ||
      a.role === "SPI_SCK" ||
      a.role === "SPI_CS" ||
      a.role === "UART_TX" ||
      a.role === "CAN_TX";

    if (pin.bootState === "INPUT_ONLY" && isOutputRole) {
      issues.push({
        severity: "critical",
        code: "INPUT_ONLY_OUTPUT",
        pinLabel: pin.label,
        side: a.side,
        index: a.index,
        title: `${pin.label} Cannot Drive ${a.role}`,
        detail: `${pin.label} (${pin.gpio}) is strictly input-only.`,
        recommendation: "Reassign to a bidirectional GPIO.",
      });
    }

    if (pin.bootState === "STRAPPING") {
      issues.push({
        severity: "warn",
        code: "STRAPPING_HAZARD",
        pinLabel: pin.label,
        side: a.side,
        index: a.index,
        title: `Strapping Pin Assigned: ${pin.label}`,
        detail: pin.note,
        recommendation: "Verify boot state or move to a SAFE GPIO.",
      });
    }

    if (pin.bootState === "USB_UART") {
      issues.push({
        severity: "warn",
        code: "USB_UART_CONFLICT",
        pinLabel: pin.label,
        side: a.side,
        index: a.index,
        title: `USB/Serial0 Pin Assigned: ${pin.label}`,
        detail: pin.note,
        recommendation: "Avoid reusing primary USB/Serial0 pins during development.",
      });
    }
  }

  return issues;
}

export type AutoPeripheralPreset = "I2C" | "SPI" | "UART" | "MOTOR_PWM" | "ENCODER";

export function autoAssignPeripheral(
  boardId: string,
  preset: AutoPeripheralPreset,
  existing: PinAssignment[],
): { added: PinAssignment[]; note: string } {
  const board = PINOUT_BOARDS[boardId] || PINOUT_BOARDS.esp32;
  const all = getBoardPinList(board);
  const occupied = new Set(existing.map((a) => `${a.side}:${a.index}`));

  const pick = (predicate: (p: PinInfo) => boolean, count: number): Array<{ side: "left" | "right"; index: number; pin: PinInfo }> => {
    const safeFirst = all.filter(
      (item) =>
        !occupied.has(`${item.side}:${item.index}`) &&
        item.pin.bootState === "SAFE" &&
        predicate(item.pin),
    );
    const chosen: Array<{ side: "left" | "right"; index: number; pin: PinInfo }> = [];
    for (const item of safeFirst) {
      if (chosen.length >= count) break;
      chosen.push(item);
      occupied.add(`${item.side}:${item.index}`);
    }
    return chosen;
  };

  const toAssign = (
    item: { side: "left" | "right"; index: number; pin: PinInfo },
    signalName: string,
    role: PinRole,
    notes: string,
  ): PinAssignment => ({
    side: item.side,
    index: item.index,
    pinLabel: item.pin.label,
    gpio: item.pin.gpio,
    gpioNum: item.pin.gpioNum,
    signalName,
    role,
    notes,
  });

  const added: PinAssignment[] = [];

  if (preset === "I2C") {
    const sda = pick((p) => p.tags.includes("I2C") && /sda/i.test(p.note + " " + p.gpio), 1)[0];
    const scl = pick((p) => p.tags.includes("I2C") && /scl/i.test(p.note + " " + p.gpio), 1)[0];
    if (sda) added.push(toAssign(sda, "I2C_SDA", "I2C_SDA", "Hardware I2C Data"));
    if (scl) added.push(toAssign(scl, "I2C_SCL", "I2C_SCL", "Hardware I2C Clock"));
    return { added, note: added.length === 2 ? "Allocated hardware I2C bus (SDA/SCL)." : "No free hardware I2C pair available." };
  }

  if (preset === "SPI") {
    const mosi = pick((p) => p.tags.includes("SPI") && /mosi|tx/i.test(p.note + " " + p.gpio), 1)[0];
    const miso = pick((p) => p.tags.includes("SPI") && /miso|rx/i.test(p.note + " " + p.gpio), 1)[0];
    const sck = pick((p) => p.tags.includes("SPI") && /sck|clk/i.test(p.note + " " + p.gpio), 1)[0];
    const cs = pick((p) => p.tags.includes("SPI") && /cs|ss|nss/i.test(p.note + " " + p.gpio), 1)[0] || pick((p) => p.tags.includes("PWM"), 1)[0];
    if (mosi) added.push(toAssign(mosi, "SPI_MOSI", "SPI_MOSI", "SPI Master Out"));
    if (miso) added.push(toAssign(miso, "SPI_MISO", "SPI_MISO", "SPI Master In"));
    if (sck) added.push(toAssign(sck, "SPI_SCK", "SPI_SCK", "SPI Clock"));
    if (cs) added.push(toAssign(cs, "SPI_CS", "SPI_CS", "SPI Chip Select"));
    return { added, note: added.length >= 3 ? `Allocated ${added.length}-wire SPI bus.` : "Insufficient free SPI pins." };
  }

  if (preset === "UART") {
    const tx = pick((p) => p.tags.includes("UART") && /tx/i.test(p.note + " " + p.gpio), 1)[0];
    const rx = pick((p) => p.tags.includes("UART") && /rx/i.test(p.note + " " + p.gpio), 1)[0];
    if (tx) added.push(toAssign(tx, "AUX_UART_TX", "UART_TX", "Secondary Hardware UART TX"));
    if (rx) added.push(toAssign(rx, "AUX_UART_RX", "UART_RX", "Secondary Hardware UART RX"));
    return { added, note: added.length === 2 ? "Allocated secondary hardware UART pair." : "No free safe secondary UART pair on this board." };
  }

  if (preset === "MOTOR_PWM") {
    const pwms = pick((p) => p.tags.includes("PWM"), 4);
    const names = ["MOTOR_L_PWM", "MOTOR_L_DIR", "MOTOR_R_PWM", "MOTOR_R_DIR"];
    pwms.forEach((item, i) => {
      added.push(toAssign(item, names[i] || `MOTOR_PWM_${i + 1}`, i % 2 === 0 ? "PWM" : "GPIO_OUT", "Dual H-Bridge / Motor Channel"));
    });
    return { added, note: added.length > 0 ? `Allocated ${added.length} motor control pins.` : "No free safe PWM pins." };
  }

  // ENCODER
  const encs = pick((p) => p.tags.includes("INT") || p.tags.includes("PWM"), 2);
  if (encs[0]) added.push(toAssign(encs[0], "ENC_A", "ENCODER", "Quadrature Encoder Channel A"));
  if (encs[1]) added.push(toAssign(encs[1], "ENC_B", "ENCODER", "Quadrature Encoder Channel B"));
  return { added, note: added.length === 2 ? "Allocated quadrature encoder pair (A/B)." : "Insufficient free safe pins for encoder." };
}

/* ---------- Pin Plan Exporters & Importer ---------- */

export function generatePinPlanHeader(boardId: string, assignments: PinAssignment[]): string {
  const board = PINOUT_BOARDS[boardId] || PINOUT_BOARDS.esp32;
  const lines: string[] = [
    `// ============================================================================`,
    `// ASTRO 3D Pins Pro — Generated Pin Configuration (${board.title})`,
    `// Logic Rail: ${board.specs.logicVoltage} · 5V Tolerant: ${board.specs.fiveVoltTolerant}`,
    `// ============================================================================`,
    `#pragma once`,
    `#include <Arduino.h>`,
    ``,
  ];

  if (assignments.length === 0) {
    lines.push(`// No custom pin assignments yet. Add pins in ASTRO 3D Pins -> Pin Planner.`);
    return lines.join("\n");
  }

  for (const a of assignments) {
    const macro = a.signalName
      .toUpperCase()
      .replace(/[^A-Z0-9_]/g, "_")
      .replace(/^_+/, "") || `PIN_${a.pinLabel}`;
    const pinVal =
      board.id === "stm32" && /^P[A-C]\d+$/.test(a.pinLabel)
        ? a.pinLabel
        : /^A\d+$/.test(a.pinLabel)
          ? a.pinLabel
          : a.gpioNum !== null
            ? String(a.gpioNum)
            : a.pinLabel;
    lines.push(`#define ${macro.padEnd(20, " ")} ${pinVal.padEnd(6, " ")} // ${a.pinLabel} (${a.gpio}) · ${a.role}${a.notes ? " — " + a.notes : ""}`);
  }

  lines.push(``, `inline void astroInitPins() {`);
  for (const a of assignments) {
    const macro = a.signalName
      .toUpperCase()
      .replace(/[^A-Z0-9_]/g, "_")
      .replace(/^_+/, "") || `PIN_${a.pinLabel}`;
    if (a.role === "GPIO_OUT" || a.role === "PWM" || a.role === "SPI_CS") {
      lines.push(`  pinMode(${macro}, OUTPUT);`);
    } else if (a.role === "GPIO_IN" || a.role === "ENCODER") {
      lines.push(`  pinMode(${macro}, INPUT_PULLUP);`);
    }
  }
  lines.push(`}`);
  return lines.join("\n");
}

export function generatePinPlanMarkdown(boardId: string, assignments: PinAssignment[]): string {
  const board = PINOUT_BOARDS[boardId] || PINOUT_BOARDS.esp32;
  const rows = [
    `# ${board.title} — Pin Assignment Sheet`,
    ``,
    `| Signal | Pin | GPIO | Role | Side | Notes |`,
    `| :--- | :--- | :--- | :--- | :--- | :--- |`,
  ];
  for (const a of assignments) {
    rows.push(`| \`${a.signalName}\` | ${a.pinLabel} | ${a.gpio} | ${a.role} | ${a.side.toUpperCase()} | ${a.notes || "-"} |`);
  }
  return rows.join("\n");
}

export function generatePinPlanCsv(boardId: string, assignments: PinAssignment[]): string {
  const header = "board,signal_name,pin_label,gpio,gpio_num,role,side,notes";
  const body = assignments.map((a) => {
    const escCsv = (s: string) => `"${String(s).replace(/"/g, '""')}"`;
    return [
      boardId,
      escCsv(a.signalName),
      escCsv(a.pinLabel),
      escCsv(a.gpio),
      a.gpioNum === null ? "" : String(a.gpioNum),
      a.role,
      a.side,
      escCsv(a.notes || ""),
    ].join(",");
  });
  return [header, ...body].join("\n");
}

export function generatePinPlanJson(boardId: string, assignments: PinAssignment[]): string {
  return JSON.stringify(
    {
      schema: "astro-pin-plan/v1",
      boardId,
      generatedAt: new Date().toISOString(),
      assignments,
    },
    null,
    2,
  );
}

export function parsePinPlanJson(raw: string): { ok: boolean; boardId?: string; assignments?: PinAssignment[]; error?: string } {
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.assignments)) {
      return { ok: false, error: "Invalid JSON: missing assignments array." };
    }
    const boardId = typeof parsed.boardId === "string" && PINOUT_BOARDS[parsed.boardId] ? parsed.boardId : "esp32";
    const board = PINOUT_BOARDS[boardId];
    const clean: PinAssignment[] = [];
    for (const item of parsed.assignments) {
      if (!item || typeof item !== "object") continue;
      const side = item.side === "right" ? "right" : "left";
      const list = side === "left" ? board.left : board.right;
      const idx = Number(item.index);
      if (!Number.isInteger(idx) || idx < 0 || idx >= list.length) continue;
      const pin = list[idx];
      clean.push({
        side,
        index: idx,
        pinLabel: pin.label,
        gpio: pin.gpio,
        gpioNum: pin.gpioNum,
        signalName: String(item.signalName || `SIG_${pin.label}`).slice(0, 40),
        role: (item.role as PinRole) || "GPIO_OUT",
        notes: typeof item.notes === "string" ? item.notes.slice(0, 120) : "",
      });
    }
    return { ok: true, boardId, assignments: clean };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Failed to parse JSON." };
  }
}

/* ---------- Side-by-Side Board Comparison ---------- */

export interface BoardCompareRow {
  metric: string;
  leftVal: string;
  rightVal: string;
  winner: "left" | "right" | "tie" | "none";
}

export function compareBoards(boardAId: string, boardBId: string): BoardCompareRow[] {
  const a = PINOUT_BOARDS[boardAId] || PINOUT_BOARDS.esp32;
  const b = PINOUT_BOARDS[boardBId] || PINOUT_BOARDS.esp32s3;

  const cmpNum = (va: number, vb: number): "left" | "right" | "tie" =>
    va > vb ? "left" : vb > va ? "right" : "tie";

  const safeA = getBoardPinList(a).filter((p) => p.pin.bootState === "SAFE").length;
  const safeB = getBoardPinList(b).filter((p) => p.pin.bootState === "SAFE").length;

  return [
    { metric: "MCU / Core", leftVal: `${a.specs.mcu} (${a.specs.arch})`, rightVal: `${b.specs.mcu} (${b.specs.arch})`, winner: "none" },
    { metric: "CPU Clock", leftVal: `${a.specs.clockMhz} MHz`, rightVal: `${b.specs.clockMhz} MHz`, winner: cmpNum(a.specs.clockMhz, b.specs.clockMhz) },
    { metric: "Logic Voltage", leftVal: a.specs.logicVoltage, rightVal: b.specs.logicVoltage, winner: "none" },
    { metric: "5V Tolerance", leftVal: a.specs.fiveVoltTolerant, rightVal: b.specs.fiveVoltTolerant, winner: "none" },
    { metric: "Flash Memory", leftVal: `${a.specs.flashKb} KB`, rightVal: `${b.specs.flashKb} KB`, winner: cmpNum(a.specs.flashKb, b.specs.flashKb) },
    { metric: "SRAM", leftVal: `${a.specs.sramKb} KB`, rightVal: `${b.specs.sramKb} KB`, winner: cmpNum(a.specs.sramKb, b.specs.sramKb) },
    { metric: "Safe Header GPIOs", leftVal: `${safeA} safe`, rightVal: `${safeB} safe`, winner: cmpNum(safeA, safeB) },
    { metric: "Hardware PWM", leftVal: `${a.specs.pwmChannels} ch`, rightVal: `${b.specs.pwmChannels} ch`, winner: cmpNum(a.specs.pwmChannels, b.specs.pwmChannels) },
    { metric: "ADC Channels / Res", leftVal: `${a.specs.adcChannels} ch (${a.specs.adcBits}-bit)`, rightVal: `${b.specs.adcChannels} ch (${b.specs.adcBits}-bit)`, winner: cmpNum(a.specs.adcChannels * a.specs.adcBits, b.specs.adcChannels * b.specs.adcBits) },
    { metric: "I2C / SPI / UART", leftVal: `${a.specs.i2cBuses} / ${a.specs.spiBuses} / ${a.specs.uartPorts}`, rightVal: `${b.specs.i2cBuses} / ${b.specs.spiBuses} / ${b.specs.uartPorts}`, winner: cmpNum(a.specs.i2cBuses + a.specs.spiBuses + a.specs.uartPorts, b.specs.i2cBuses + b.specs.spiBuses + b.specs.uartPorts) },
    { metric: "Native CAN Bus", leftVal: a.specs.canBuses > 0 ? `${a.specs.canBuses}x CAN` : "None", rightVal: b.specs.canBuses > 0 ? `${b.specs.canBuses}x CAN` : "None", winner: cmpNum(a.specs.canBuses, b.specs.canBuses) },
    { metric: "3.3V Rail Limit", leftVal: `${a.specs.reg3v3MaxMa} mA`, rightVal: `${b.specs.reg3v3MaxMa} mA`, winner: cmpNum(a.specs.reg3v3MaxMa, b.specs.reg3v3MaxMa) },
    { metric: "USB Interface", leftVal: a.specs.usbInterface, rightVal: b.specs.usbInterface, winner: "none" },
    { metric: "Best Robotics Fit", leftVal: a.specs.bestFor, rightVal: b.specs.bestFor, winner: "none" },
  ];
}

/* ============================================================================
 * 3D Pins Pro v2 — Robotics Stack Templates, MCU Migration, Timer/Power Audit,
 * Quick Pin Advisor, 3D Bus Arcs & Printable Vector SVG Pinout Sheet
 * ============================================================================ */

export interface RoboticsPinTemplate {
  id: string;
  name: string;
  subtitle: string;
  signals: Array<{ signalName: string; role: PinRole; notes: string }>;
}

export const ROBOTICS_PIN_TEMPLATES: RoboticsPinTemplate[] = [
  {
    id: "rover_2wd",
    name: "Autonomous 2WD Rover",
    subtitle: "I2C IMU/OLED + Dual H-Bridge PWM + Quadrature Encoder + Aux UART",
    signals: [
      { signalName: "I2C_SDA", role: "I2C_SDA", notes: "IMU / OLED SDA" },
      { signalName: "I2C_SCL", role: "I2C_SCL", notes: "IMU / OLED SCL" },
      { signalName: "MOTOR_L_PWM", role: "PWM", notes: "Left Motor Speed" },
      { signalName: "MOTOR_L_DIR", role: "GPIO_OUT", notes: "Left Motor Direction" },
      { signalName: "MOTOR_R_PWM", role: "PWM", notes: "Right Motor Speed" },
      { signalName: "MOTOR_R_DIR", role: "GPIO_OUT", notes: "Right Motor Direction" },
      { signalName: "ENC_L_A", role: "ENCODER", notes: "Left Encoder A" },
      { signalName: "ENC_R_A", role: "ENCODER", notes: "Right Encoder A" },
      { signalName: "LIDAR_TX", role: "UART_TX", notes: "LiDAR / GPS TX" },
      { signalName: "LIDAR_RX", role: "UART_RX", notes: "LiDAR / GPS RX" },
    ],
  },
  {
    id: "bldc_foc",
    name: "BLDC FOC Motion Node",
    subtitle: "3-Phase Complementary PWM + Enable + SPI Magnetic Encoder + CAN",
    signals: [
      { signalName: "FOC_PWM_U", role: "PWM", notes: "Phase U High-Freq PWM" },
      { signalName: "FOC_PWM_V", role: "PWM", notes: "Phase V High-Freq PWM" },
      { signalName: "FOC_PWM_W", role: "PWM", notes: "Phase W High-Freq PWM" },
      { signalName: "FOC_ENABLE", role: "GPIO_OUT", notes: "Driver Enable" },
      { signalName: "ENC_MOSI", role: "SPI_MOSI", notes: "AS5048A MOSI" },
      { signalName: "ENC_MISO", role: "SPI_MISO", notes: "AS5048A MISO" },
      { signalName: "ENC_SCK", role: "SPI_SCK", notes: "AS5048A SCK" },
      { signalName: "ENC_CS", role: "SPI_CS", notes: "AS5048A Chip Select" },
      { signalName: "BUS_CAN_TX", role: "CAN_TX", notes: "CAN Transceiver TX" },
      { signalName: "BUS_CAN_RX", role: "CAN_RX", notes: "CAN Transceiver RX" },
    ],
  },
  {
    id: "telemetry_hub",
    name: "Telemetry & Sensor Hub",
    subtitle: "I2C Sensors + SPI LoRa/SD + Dual ADC1 Battery/Current Sense",
    signals: [
      { signalName: "SENS_SDA", role: "I2C_SDA", notes: "BME280 / INA219 SDA" },
      { signalName: "SENS_SCL", role: "I2C_SCL", notes: "BME280 / INA219 SCL" },
      { signalName: "RADIO_MOSI", role: "SPI_MOSI", notes: "LoRa / SD MOSI" },
      { signalName: "RADIO_MISO", role: "SPI_MISO", notes: "LoRa / SD MISO" },
      { signalName: "RADIO_SCK", role: "SPI_SCK", notes: "LoRa / SD SCK" },
      { signalName: "RADIO_CS", role: "SPI_CS", notes: "LoRa / SD CS" },
      { signalName: "VBAT_ADC", role: "ADC", notes: "LiPo Voltage Divider" },
      { signalName: "ISENSE_ADC", role: "ADC", notes: "ACS712 / Shunt Sense" },
    ],
  },
  {
    id: "multi_servo",
    name: "Multi-Servo Quadruped",
    subtitle: "6x Safe Servo PWM + I2C 9-DOF IMU + UART SBUS/CRSF Receiver",
    signals: [
      { signalName: "SERVO_FL", role: "SERVO", notes: "Front-Left Leg" },
      { signalName: "SERVO_FR", role: "SERVO", notes: "Front-Right Leg" },
      { signalName: "SERVO_RL", role: "SERVO", notes: "Rear-Left Leg" },
      { signalName: "SERVO_RR", role: "SERVO", notes: "Rear-Right Leg" },
      { signalName: "SERVO_PAN", role: "SERVO", notes: "Head Pan" },
      { signalName: "SERVO_TILT", role: "SERVO", notes: "Head Tilt" },
      { signalName: "IMU_SDA", role: "I2C_SDA", notes: "BNO085 SDA" },
      { signalName: "IMU_SCL", role: "I2C_SCL", notes: "BNO085 SCL" },
      { signalName: "RC_RX", role: "UART_RX", notes: "CRSF / SBUS Input" },
    ],
  },
  {
    id: "iot_greenhouse",
    name: "Smart IoT Greenhouse",
    subtitle: "I2C Climate + 2x Optocoupled Relay Outputs + Wi-Fi-Safe ADC1 Soil/Light",
    signals: [
      { signalName: "CLIMATE_SDA", role: "I2C_SDA", notes: "SHT31 / OLED SDA" },
      { signalName: "CLIMATE_SCL", role: "I2C_SCL", notes: "SHT31 / OLED SCL" },
      { signalName: "PUMP_RELAY", role: "GPIO_OUT", notes: "Optocoupled Water Pump" },
      { signalName: "FAN_PWM", role: "PWM", notes: "Ventilation Fan PWM" },
      { signalName: "SOIL_ADC", role: "ADC", notes: "Capacitive Soil Sensor" },
      { signalName: "LUX_ADC", role: "ADC", notes: "Ambient Light Analog" },
    ],
  },
];

function scorePinForRole(pin: PinInfo, role: PinRole): number {
  if (pin.bootState === "POWER") return -1000;
  let score = 0;
  if (pin.bootState === "SAFE") score += 40;
  else if (pin.bootState === "INPUT_ONLY") {
    score += role === "ADC" || role === "GPIO_IN" ? 38 : -500;
  } else if (pin.bootState === "STRAPPING") score -= 35;
  else if (pin.bootState === "USB_UART") score -= 50;

  const text = `${pin.gpio} ${pin.note}`.toLowerCase();
  if (role === "I2C_SDA") score += pin.tags.includes("I2C") && text.includes("sda") ? 100 : -200;
  else if (role === "I2C_SCL") score += pin.tags.includes("I2C") && text.includes("scl") ? 100 : -200;
  else if (role === "SPI_MOSI") score += pin.tags.includes("SPI") && (text.includes("mosi") || text.includes("tx")) ? 100 : -200;
  else if (role === "SPI_MISO") score += pin.tags.includes("SPI") && (text.includes("miso") || text.includes("rx")) ? 100 : -200;
  else if (role === "SPI_SCK") score += pin.tags.includes("SPI") && (text.includes("sck") || text.includes("clk")) ? 100 : -200;
  else if (role === "SPI_CS") score += pin.tags.includes("SPI") && (text.includes("cs") || text.includes("ss") || text.includes("nss")) ? 95 : pin.tags.includes("PWM") ? 20 : -50;
  else if (role === "UART_TX") score += pin.tags.includes("UART") && text.includes("tx") ? 95 : -200;
  else if (role === "UART_RX") score += pin.tags.includes("UART") && text.includes("rx") ? 95 : -200;
  else if (role === "CAN_TX") score += pin.tags.includes("CAN") ? 95 : -200;
  else if (role === "CAN_RX") score += pin.tags.includes("CAN") ? 95 : -200;
  else if (role === "ADC") {
    if (!pin.tags.includes("ADC")) return -300;
    score += 70;
    if (pin.adcGroup === "ADC1" || pin.adcGroup === "ADC0") score += 25;
  } else if (role === "PWM" || role === "SERVO") {
    score += pin.tags.includes("PWM") ? 75 : -200;
  } else if (role === "ENCODER") {
    score += pin.tags.includes("INT") ? 90 : pin.tags.includes("PWM") ? 60 : -100;
  } else if (role === "GPIO_OUT" || role === "GPIO_IN") {
    score += 40;
    if (pin.tags.includes("I2C") || pin.tags.includes("SPI")) score -= 8; // preserve dedicated buses when possible
  }
  return score;
}

export function applyRoboticsPinTemplate(
  boardId: string,
  templateId: string,
): { assignments: PinAssignment[]; skipped: string[]; templateName: string } {
  const board = PINOUT_BOARDS[boardId] || PINOUT_BOARDS.esp32;
  const tpl = ROBOTICS_PIN_TEMPLATES.find((t) => t.id === templateId) || ROBOTICS_PIN_TEMPLATES[0];
  const all = getBoardPinList(board);
  const occupied = new Set<string>();
  const assignments: PinAssignment[] = [];
  const skipped: string[] = [];

  for (const sig of tpl.signals) {
    let best: { side: "left" | "right"; index: number; pin: PinInfo; score: number } | null = null;
    for (const item of all) {
      const key = `${item.side}:${item.index}`;
      if (occupied.has(key)) continue;
      const sc = scorePinForRole(item.pin, sig.role);
      if (sc > 0 && (!best || sc > best.score)) {
        best = { ...item, score: sc };
      }
    }
    if (best) {
      occupied.add(`${best.side}:${best.index}`);
      assignments.push({
        side: best.side,
        index: best.index,
        pinLabel: best.pin.label,
        gpio: best.pin.gpio,
        gpioNum: best.pin.gpioNum,
        signalName: sig.signalName,
        role: sig.role,
        notes: sig.notes,
      });
    } else {
      skipped.push(`${sig.signalName} (${sig.role})`);
    }
  }
  return { assignments, skipped, templateName: tpl.name };
}

/* ---------- Cross-MCU Pin Plan Migration Assistant ---------- */

export interface PinMigrationRow {
  signalName: string;
  role: PinRole;
  fromPin: string;
  toPin: string | null;
  toGpio: string | null;
  status: "MAPPED" | "CAUTION" | "UNMAPPED";
  reason: string;
}

export interface PinMigrationResult {
  fromBoardId: string;
  toBoardId: string;
  rows: PinMigrationRow[];
  migratedAssignments: PinAssignment[];
  mappedCount: number;
  unmappedCount: number;
}

export function migratePinPlan(
  fromBoardId: string,
  toBoardId: string,
  sourcePlan: PinAssignment[],
): PinMigrationResult {
  const targetBoard = PINOUT_BOARDS[toBoardId] || PINOUT_BOARDS.esp32;
  const all = getBoardPinList(targetBoard);
  const occupied = new Set<string>();
  const rows: PinMigrationRow[] = [];
  const migratedAssignments: PinAssignment[] = [];

  for (const src of sourcePlan) {
    let best: { side: "left" | "right"; index: number; pin: PinInfo; score: number } | null = null;
    for (const item of all) {
      const key = `${item.side}:${item.index}`;
      if (occupied.has(key)) continue;
      const sc = scorePinForRole(item.pin, src.role);
      if (sc > -10 && (!best || sc > best.score)) {
        best = { ...item, score: sc };
      }
    }

    if (best && best.score > 0) {
      occupied.add(`${best.side}:${best.index}`);
      const isCaution = best.pin.bootState === "STRAPPING" || best.pin.bootState === "USB_UART" || !!best.pin.warn;
      migratedAssignments.push({
        side: best.side,
        index: best.index,
        pinLabel: best.pin.label,
        gpio: best.pin.gpio,
        gpioNum: best.pin.gpioNum,
        signalName: src.signalName,
        role: src.role,
        notes: src.notes,
      });
      rows.push({
        signalName: src.signalName,
        role: src.role,
        fromPin: `${src.pinLabel} (${src.gpio})`,
        toPin: best.pin.label,
        toGpio: best.pin.gpio,
        status: isCaution ? "CAUTION" : "MAPPED",
        reason: isCaution ? `Mapped to caution pin: ${best.pin.note}` : `Safe ${src.role} match on ${targetBoard.shortTitle}`,
      });
    } else {
      rows.push({
        signalName: src.signalName,
        role: src.role,
        fromPin: `${src.pinLabel} (${src.gpio})`,
        toPin: null,
        toGpio: null,
        status: "UNMAPPED",
        reason: `No free compatible ${src.role} pin on ${targetBoard.shortTitle}`,
      });
    }
  }

  return {
    fromBoardId,
    toBoardId,
    rows,
    migratedAssignments,
    mappedCount: migratedAssignments.length,
    unmappedCount: rows.length - migratedAssignments.length,
  };
}

/* ---------- Hardware Timer / PWM Slice & Power Budget Analyzer ---------- */

export interface TimerResourceAlert {
  severity: "critical" | "warn" | "info";
  title: string;
  detail: string;
  pins: string[];
}

export function analyzeTimerAndBusResources(
  boardId: string,
  code: string,
  plan: PinAssignment[],
): TimerResourceAlert[] {
  const board = PINOUT_BOARDS[boardId] || PINOUT_BOARDS.esp32;
  const alerts: TimerResourceAlert[] = [];
  const cleaned = stripCppCommentsPreserveLines(code || "");

  // 1. AVR Timer1 (Servo.h) & Timer2 (tone) hardware PWM collisions
  if (board.id === "uno" || board.id === "nano") {
    const usesServo = /#\s*include\s*[<"]Servo\.h[>"]|\.\s*attach\s*\(/i.test(cleaned) || plan.some((p) => p.role === "SERVO");
    const usesD9orD10 =
      plan.some((p) => (p.pinLabel === "D9" || p.pinLabel === "D10") && p.role === "PWM") ||
      /\banalogWrite\s*\(\s*(?:9|10)\b/.test(cleaned);
    if (usesServo && usesD9orD10) {
      alerts.push({
        severity: "critical",
        title: "AVR Timer1 Collision: Servo.h Disables analogWrite() on D9 & D10",
        detail: "Servo.h takes ownership of 16-bit Timer1 on ATmega328P, silently disabling hardware PWM on D9 and D10.",
        pins: ["D9", "D10"],
      });
    }
    const usesTone = /\btone\s*\(/i.test(cleaned);
    const usesD3orD11 =
      plan.some((p) => (p.pinLabel === "D3" || p.pinLabel === "D11") && p.role === "PWM") ||
      /\banalogWrite\s*\(\s*(?:3|11)\b/.test(cleaned);
    if (usesTone && usesD3orD11) {
      alerts.push({
        severity: "warn",
        title: "AVR Timer2 Collision: tone() Disables analogWrite() on D3 & D11",
        detail: "tone() claims Timer2, breaking hardware PWM on D3 and D11 while active.",
        pins: ["D3", "D11"],
      });
    }
  }

  // 2. RP2040 shared PWM slice frequency warning (e.g. PWM0A & PWM0B share slice 0)
  if (board.id === "pico") {
    const sliceMap = new Map<string, string[]>();
    for (const a of plan) {
      if (a.role !== "PWM" && a.role !== "SERVO") continue;
      const list = a.side === "left" ? board.left : board.right;
      const tc = list[a.index]?.timerChannel || "";
      const sm = tc.match(/^(PWM\d+)[AB]/);
      if (sm) {
        const arr = sliceMap.get(sm[1]) || [];
        arr.push(`${a.pinLabel} (${a.signalName})`);
        sliceMap.set(sm[1], arr);
      }
    }
    for (const [slice, pins] of sliceMap.entries()) {
      if (pins.length > 1) {
        alerts.push({
          severity: "info",
          title: `RP2040 Shared PWM Slice ${slice}`,
          detail: `${pins.join(" & ")} share ${slice} and must run at the exact same PWM frequency (duty cycle stays independent).`,
          pins,
        });
      }
    }
  }

  // 3. STM32 USB + CAN shared peripheral conflict
  if (board.id === "stm32") {
    const usesCan = plan.some((p) => p.role === "CAN_TX" || p.role === "CAN_RX");
    if (usesCan) {
      alerts.push({
        severity: "warn",
        title: "STM32F103 USB & CAN Share 512-Byte Packet SRAM",
        detail: "Native USB FS and bxCAN cannot operate simultaneously on STM32F103C8. Use UART1 (PA9/PA10) or SWD for debug when CAN is active.",
        pins: ["PA11", "PA12"],
      });
    }
  }

  // 4. PWM channel budget check across all boards
  const plannedPwmCount = plan.filter((p) => p.role === "PWM" || p.role === "SERVO").length;
  if (plannedPwmCount > board.specs.pwmChannels) {
    alerts.push({
      severity: "critical",
      title: `PWM Channel Limit Exceeded (${plannedPwmCount} > ${board.specs.pwmChannels})`,
      detail: `${board.shortTitle} supports up to ${board.specs.pwmChannels} hardware PWM channels. Use a PCA9685 I2C PWM driver for additional channels.`,
      pins: [],
    });
  }

  return alerts;
}

export interface PowerAndLevelReport {
  estimatedGpioCurrentMa: number;
  regulatorLimitMa: number;
  loadPercent: number;
  status: "OK" | "WARN" | "OVERLOAD";
  levelShifterAdvice: string;
}

export function analyzePowerAndLevelShifting(
  boardId: string,
  plan: PinAssignment[],
  usedPinCount: number,
): PowerAndLevelReport {
  const board = PINOUT_BOARDS[boardId] || PINOUT_BOARDS.esp32;
  const activeOutputs = Math.max(
    plan.filter((p) => p.role === "GPIO_OUT" || p.role === "PWM" || p.role === "SERVO" || p.role === "SPI_MOSI" || p.role === "SPI_SCK").length,
    Math.ceil(usedPinCount * 0.5),
  );
  // Conservative 12mA typical active driver load per output + 80mA base MCU rail (240mA for Wi-Fi ESP32)
  const baseMcuMa = board.id === "esp32" || board.id === "esp32s3" ? 180 : board.id === "teensy41" ? 100 : 45;
  const estimatedGpioCurrentMa = baseMcuMa + activeOutputs * 12;
  const regulatorLimitMa = board.specs.reg3v3MaxMa;
  const loadPercent = Math.min(140, Math.round((estimatedGpioCurrentMa / Math.max(50, regulatorLimitMa)) * 100));
  const status = loadPercent >= 95 ? "OVERLOAD" : loadPercent >= 70 ? "WARN" : "OK";

  const levelShifterAdvice =
    board.specs.logicVoltage === "5.0V"
      ? "5V native MCU: Insert a bidirectional 5V/3.3V MOSFET level shifter (BSS138) before connecting 3.3V IMUs, LiDAR, or LoRa modules."
      : board.id === "stm32"
        ? "3.3V MCU with 5V-tolerant (FT) pins: Digital inputs on FT pins tolerate 5V, but ADC pins (PA0-PA7, PB0-PB1) are strictly 3.3V max."
        : "Strictly 3.3V MCU (NOT 5V tolerant): Use a resistor divider or TXS0108E/74LVC245 level shifter on any 5V sensor echo or encoder.";

  return {
    estimatedGpioCurrentMa,
    regulatorLimitMa,
    loadPercent,
    status,
    levelShifterAdvice,
  };
}

/* ---------- Quick Pin Advisor ("I Need...") ---------- */

export type PinNeedId = "wifi_adc" | "motor_pwm" | "hw_i2c" | "irq_encoder" | "five_volt_ft" | "hw_spi";

export interface PinAdvisorResult {
  needId: PinNeedId;
  title: string;
  summary: string;
  matches: Array<{ side: "left" | "right"; index: number; pin: PinInfo }>;
}

export function findBestPinsForNeed(boardId: string, needId: PinNeedId): PinAdvisorResult {
  const board = PINOUT_BOARDS[boardId] || PINOUT_BOARDS.esp32;
  const all = getBoardPinList(board);

  if (needId === "wifi_adc") {
    const matches = all.filter(
      (i) => i.pin.tags.includes("ADC") && (i.pin.adcGroup === "ADC1" || i.pin.adcGroup === "ADC0"),
    );
    return {
      needId,
      title: "Wi-Fi-Safe Analog Inputs (ADC1 / ADC0)",
      summary:
        matches.length > 0
          ? `${matches.length} analog pins immune to Wi-Fi ADC2 lockouts on ${board.shortTitle}.`
          : "No ADC1/ADC0 pins mapped on this board.",
      matches,
    };
  }

  if (needId === "motor_pwm") {
    const matches = all.filter((i) => i.pin.bootState === "SAFE" && i.pin.tags.includes("PWM"));
    return {
      needId,
      title: "Safe High-Speed Motor / Servo PWM",
      summary: `${matches.length} boot-safe hardware PWM pins (no strapping glitches at power-on).`,
      matches,
    };
  }

  if (needId === "hw_i2c") {
    const matches = all.filter((i) => i.pin.tags.includes("I2C"));
    return {
      needId,
      title: "Hardware I2C Bus Pins (SDA / SCL)",
      summary: `${matches.length} hardware I2C header pins on ${board.shortTitle}.`,
      matches,
    };
  }

  if (needId === "irq_encoder") {
    const matches = all.filter(
      (i) => i.pin.bootState === "SAFE" && (i.pin.tags.includes("INT") || i.pin.tags.includes("PWM")),
    );
    return {
      needId,
      title: "Quadrature Encoder / External Interrupt Pins",
      summary: `${matches.length} safe interrupt-capable pins suitable for high-CPR motor encoders.`,
      matches: matches.slice(0, 8),
    };
  }

  if (needId === "five_volt_ft") {
    const matches = all.filter(
      (i) => i.pin.voltageLogic === "5.0V" || i.pin.voltageLogic === "3.3V (5V-FT)",
    );
    return {
      needId,
      title: "5V-Tolerant Digital I/O Pins",
      summary:
        matches.length > 0
          ? `${matches.length} pins tolerate 5V logic directly on ${board.shortTitle}.`
          : `${board.shortTitle} has ZERO 5V-tolerant pins — always use a level shifter!`,
      matches,
    };
  }

  // hw_spi
  const matches = all.filter((i) => i.pin.tags.includes("SPI"));
  return {
    needId,
    title: "Hardware SPI Bus Pins (MOSI / MISO / SCK / CS)",
    summary: `${matches.length} hardware SPI pins for high-speed displays, SD cards, and IMUs.`,
    matches,
  };
}

/* ---------- 3D Bus Arc Connections ---------- */

export interface BusArcConnection {
  fromSide: "left" | "right";
  fromIndex: number;
  toSide: "left" | "right";
  toIndex: number;
  colorHex: number;
  label: string;
}

export function computeBusArcsForBoard(boardId: string, plan: PinAssignment[]): BusArcConnection[] {
  const board = PINOUT_BOARDS[boardId] || PINOUT_BOARDS.esp32;
  const all = getBoardPinList(board);
  const arcs: BusArcConnection[] = [];

  // 1. Pair planned I2C / UART / CAN / ENCODER signals if present
  const pairRoles: Array<[PinRole, PinRole, number, string]> = [
    ["I2C_SDA", "I2C_SCL", 0x38bdf8, "I2C"],
    ["UART_TX", "UART_RX", 0xa855f7, "UART"],
    ["CAN_TX", "CAN_RX", 0xf59e0b, "CAN"],
    ["SPI_MOSI", "SPI_MISO", 0x10b981, "SPI"],
  ];

  for (const [r1, r2, colorHex, label] of pairRoles) {
    const a = plan.find((p) => p.role === r1);
    const b = plan.find((p) => p.role === r2);
    if (a && b) {
      arcs.push({ fromSide: a.side, fromIndex: a.index, toSide: b.side, toIndex: b.index, colorHex, label });
    }
  }

  // 2. If user has no planned pairs yet, show the board's default I2C + SPI arcs
  if (arcs.length === 0) {
    const i2cPins = all.filter((i) => i.pin.tags.includes("I2C"));
    if (i2cPins.length >= 2) {
      arcs.push({
        fromSide: i2cPins[0].side,
        fromIndex: i2cPins[0].index,
        toSide: i2cPins[1].side,
        toIndex: i2cPins[1].index,
        colorHex: 0x38bdf8,
        label: "I2C",
      });
    }
    const spiPins = all.filter((i) => i.pin.tags.includes("SPI") && i.pin.bootState === "SAFE");
    if (spiPins.length >= 2) {
      arcs.push({
        fromSide: spiPins[0].side,
        fromIndex: spiPins[0].index,
        toSide: spiPins[1].side,
        toIndex: spiPins[1].index,
        colorHex: 0xf59e0b,
        label: "SPI",
      });
    }
  }

  return arcs;
}

/* ---------- Printable Vector SVG Pinout Sheet Generator ---------- */

export function generatePrintablePinoutSvg(boardId: string, plan: PinAssignment[]): string {
  const board = PINOUT_BOARDS[boardId] || PINOUT_BOARDS.esp32;
  const maxRows = Math.max(board.left.length, board.right.length);
  const rowH = 26;
  const topY = 86;
  const svgW = 880;
  const svgH = topY + maxRows * rowH + 56;
  const planMap = new Map<string, PinAssignment>();
  plan.forEach((p) => planMap.set(`${p.side}:${p.index}`, p));

  const escXml = (s: string) =>
    String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  const pinColor = (p: PinInfo) =>
    p.warn || p.bootState === "STRAPPING"
      ? "#fb7185"
      : p.tags.includes("PWR")
        ? "#f59e0b"
        : p.tags.includes("I2C")
          ? "#38bdf8"
          : p.tags.includes("SPI")
            ? "#a855f7"
            : p.tags.includes("ADC")
              ? "#34d399"
              : "#94a3b8";

  const leftRows = board.left
    .map((p, i) => {
      const y = topY + i * rowH;
      const assigned = planMap.get(`left:${i}`);
      const c = pinColor(p);
      return `
        <line x1="255" y1="${y}" x2="310" y2="${y}" stroke="${c}" stroke-width="2" />
        <circle cx="316" cy="${y}" r="5" fill="#f4c542" stroke="#0f172a" stroke-width="1.5" />
        <text x="330" y="${y + 4}" fill="#f8fafc" font-size="11" font-weight="700" font-family="monospace">${escXml(p.label)}</text>
        <text x="246" y="${y + 4}" fill="${c}" font-size="10.5" text-anchor="end" font-family="monospace">${escXml(p.gpio)}</text>
        ${assigned ? `<rect x="20" y="${y - 9}" width="150" height="18" rx="4" fill="#0c4a6e" stroke="#38bdf8" /><text x="95" y="${y + 4}" fill="#e0f2fe" font-size="10" font-weight="700" text-anchor="middle" font-family="monospace">${escXml(assigned.signalName)}</text>` : ""}
      `;
    })
    .join("");

  const rightRows = board.right
    .map((p, i) => {
      const y = topY + i * rowH;
      const assigned = planMap.get(`right:${i}`);
      const c = pinColor(p);
      return `
        <line x1="570" y1="${y}" x2="625" y2="${y}" stroke="${c}" stroke-width="2" />
        <circle cx="564" cy="${y}" r="5" fill="#f4c542" stroke="#0f172a" stroke-width="1.5" />
        <text x="550" y="${y + 4}" fill="#f8fafc" font-size="11" font-weight="700" text-anchor="end" font-family="monospace">${escXml(p.label)}</text>
        <text x="634" y="${y + 4}" fill="${c}" font-size="10.5" font-family="monospace">${escXml(p.gpio)}</text>
        ${assigned ? `<rect x="710" y="${y - 9}" width="150" height="18" rx="4" fill="#0c4a6e" stroke="#38bdf8" /><text x="785" y="${y + 4}" fill="#e0f2fe" font-size="10" font-weight="700" text-anchor="middle" font-family="monospace">${escXml(assigned.signalName)}</text>` : ""}
      `;
    })
    .join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${svgW} ${svgH}" width="${svgW}" height="${svgH}">
  <rect width="${svgW}" height="${svgH}" rx="12" fill="#080c16" />
  <rect x="12" y="12" width="${svgW - 24}" height="${svgH - 24}" rx="10" fill="none" stroke="#1e293b" stroke-width="1.5" />
  <text x="440" y="38" fill="#f8fafc" font-size="16" font-weight="700" text-anchor="middle" font-family="monospace">${escXml(board.title)} — ASTRO PINOUT SHEET</text>
  <text x="440" y="58" fill="#94a3b8" font-size="11" text-anchor="middle" font-family="monospace">${escXml(board.specs.logicVoltage)} Logic · ${board.specs.clockMhz} MHz · ${board.specs.flashKb}KB Flash · ${plan.length} Assigned Signals</text>
  <rect x="304" y="${topY - 20}" width="272" height="${maxRows * rowH + 22}" rx="10" fill="#111827" stroke="#38bdf8" stroke-width="1.5" />
  <rect x="382" y="${topY + 26}" width="116" height="84" rx="6" fill="#1e293b" stroke="#475569" />
  <text x="440" y="${topY + 72}" fill="#e2e8f0" font-size="12" font-weight="700" text-anchor="middle" font-family="monospace">${escXml(board.chipLabel)}</text>
  ${leftRows}
  ${rightRows}
  <text x="440" y="${svgH - 20}" fill="#64748b" font-size="10" text-anchor="middle" font-family="monospace">Generated by ASTRO 3D Pins Pro Workstation · Cyan boxes indicate planned project signals</text>
</svg>`;
}

