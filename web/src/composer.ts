export interface ComposerPartDef {
  id: string;
  name: string;
  category: "IMU" | "SENSOR" | "ACTUATOR" | "MOTOR" | "DISPLAY" | "COMMS" | "POWER";
  bus: "I2C" | "SPI" | "PWM" | "GPIO" | "UART";
  i2cAddr?: string;
  voltage: "3.3V" | "5V" | "3.3V-5V";
  logic5vOutput?: boolean;
  currentMa: number;
  externalPowerRecommended?: boolean;
  defaultPins: Record<string, Record<string, string>>; // boardId -> { signal: pin }
  includeLine: string;
  globalSnippet?: (pins: Record<string, string>, idx: number) => string;
  setupSnippet: (pins: Record<string, string>, idx: number) => string;
  loopSnippet: (idx: number) => string;
}

export interface PlacedPart {
  uid: string;
  partId: string;
  pins: Record<string, string>;
  i2cAddr?: string;
}

export interface ComposerAudit {
  level: "error" | "warning" | "ok";
  title: string;
  detail: string;
}

export const COMPOSER_CATALOG: ComposerPartDef[] = [
  {
    id: "mpu6050",
    name: "MPU6050 6-DoF IMU",
    category: "IMU",
    bus: "I2C",
    i2cAddr: "0x68",
    voltage: "3.3V-5V",
    currentMa: 4,
    defaultPins: {
      esp32: { SDA: "GPIO 21", SCL: "GPIO 22" },
      esp32s3: { SDA: "GPIO 8", SCL: "GPIO 9" },
      uno: { SDA: "A4", SCL: "A5" },
      teensy41: { SDA: "PIN 18", SCL: "PIN 19" },
    },
    includeLine: "#include <Wire.h>\n#include <Adafruit_MPU6050.h>",
    setupSnippet: (_p, i) => `  // MPU6050 #${i + 1}\n  if (!mpu_${i}.begin()) { Serial.println("ERR: MPU6050 #${i + 1} not found"); }`,
    loopSnippet: (i) => `  sensors_event_t a_${i}, g_${i}, t_${i}; mpu_${i}.getEvent(&a_${i}, &g_${i}, &t_${i});`,
  },
  {
    id: "bno08x",
    name: "BNO085 9-DoF Quaternion IMU",
    category: "IMU",
    bus: "I2C",
    i2cAddr: "0x4A",
    voltage: "3.3V",
    currentMa: 12,
    defaultPins: {
      esp32: { SDA: "GPIO 21", SCL: "GPIO 22" },
      esp32s3: { SDA: "GPIO 8", SCL: "GPIO 9" },
      uno: { SDA: "A4", SCL: "A5" },
      teensy41: { SDA: "PIN 18", SCL: "PIN 19" },
    },
    includeLine: "#include <Wire.h>\n#include <Adafruit_BNO08x.h>",
    setupSnippet: (_p, i) => `  // BNO085 #${i + 1} (Hardware Sensor Fusion)\n  bno_${i}.begin_I2C();`,
    loopSnippet: (i) => `  // Read BNO085 #${i + 1} rotation vector`,
  },
  {
    id: "vl53l0x",
    name: "VL53L0X Laser ToF Distance",
    category: "SENSOR",
    bus: "I2C",
    i2cAddr: "0x29",
    voltage: "3.3V-5V",
    currentMa: 20,
    defaultPins: {
      esp32: { SDA: "GPIO 21", SCL: "GPIO 22", XSHUT: "GPIO 16" },
      esp32s3: { SDA: "GPIO 8", SCL: "GPIO 9", XSHUT: "GPIO 10" },
      uno: { SDA: "A4", SCL: "A5", XSHUT: "D4" },
      teensy41: { SDA: "PIN 18", SCL: "PIN 19", XSHUT: "PIN 6" },
    },
    includeLine: "#include <Wire.h>\n#include <VL53L0X.h>",
    setupSnippet: (p, i) => `  // VL53L0X #${i + 1} (XSHUT: ${p.XSHUT || "NC"})\n  tof_${i}.init(); tof_${i}.startContinuous();`,
    loopSnippet: (i) => `  uint16_t dist_${i} = tof_${i}.readRangeContinuousMillimeters();`,
  },
  {
    id: "as5600",
    name: "AS5600 12-Bit Magnetic Encoder",
    category: "SENSOR",
    bus: "I2C",
    i2cAddr: "0x36",
    voltage: "3.3V-5V",
    currentMa: 7,
    defaultPins: {
      esp32: { SDA: "GPIO 21", SCL: "GPIO 22" },
      esp32s3: { SDA: "GPIO 8", SCL: "GPIO 9" },
      uno: { SDA: "A4", SCL: "A5" },
      teensy41: { SDA: "PIN 18", SCL: "PIN 19" },
    },
    includeLine: "#include <Wire.h>\n#include <AS5600.h>",
    setupSnippet: (_p, i) => `  as5600_${i}.begin();`,
    loopSnippet: (i) => `  float angle_${i} = as5600_${i}.readAngle() * 0.08789f;`,
  },
  {
    id: "hcsr04",
    name: "HC-SR04 Ultrasonic Rangefinder",
    category: "SENSOR",
    bus: "GPIO",
    voltage: "5V",
    logic5vOutput: true,
    currentMa: 15,
    defaultPins: {
      esp32: { TRIG: "GPIO 25", ECHO: "GPIO 26" },
      esp32s3: { TRIG: "GPIO 4", ECHO: "GPIO 5" },
      uno: { TRIG: "D7", ECHO: "D8" },
      teensy41: { TRIG: "PIN 2", ECHO: "PIN 3" },
    },
    includeLine: "// HC-SR04 Ultrasonic (use 1k/2k divider on ECHO for 3.3V MCUs)",
    setupSnippet: (p, i) => `  pinMode(${pinNum(p.TRIG)}, OUTPUT); pinMode(${pinNum(p.ECHO)}, INPUT); // HC-SR04 #${i + 1}`,
    loopSnippet: (i) => `  // Trigger HC-SR04 #${i + 1} non-blocking`,
  },
  {
    id: "sg90",
    name: "MG996R / SG90 Servo Motor",
    category: "ACTUATOR",
    bus: "PWM",
    voltage: "5V",
    currentMa: 650,
    externalPowerRecommended: true,
    defaultPins: {
      esp32: { PWM: "GPIO 18" },
      esp32s3: { PWM: "GPIO 11" },
      uno: { PWM: "D9" },
      teensy41: { PWM: "PIN 4" },
    },
    includeLine: "#include <ESP32Servo.h>",
    setupSnippet: (p, i) => `  servo_${i}.attach(${pinNum(p.PWM)}, 500, 2400);`,
    loopSnippet: (i) => `  servo_${i}.write(90); // Neutral position`,
  },
  {
    id: "tb6612",
    name: "TB6612FNG Dual DC Motor Driver",
    category: "MOTOR",
    bus: "PWM",
    voltage: "5V",
    currentMa: 1200,
    externalPowerRecommended: true,
    defaultPins: {
      esp32: { PWMA: "GPIO 19", AIN1: "GPIO 23", AIN2: "GPIO 27" },
      esp32s3: { PWMA: "GPIO 12", AIN1: "GPIO 13", AIN2: "GPIO 14" },
      uno: { PWMA: "D5", AIN1: "D6", AIN2: "D7" },
      teensy41: { PWMA: "PIN 5", AIN1: "PIN 7", AIN2: "PIN 8" },
    },
    includeLine: "// TB6612FNG Dual H-Bridge Driver",
    setupSnippet: (p, i) =>
      `  pinMode(${pinNum(p.PWMA)}, OUTPUT); pinMode(${pinNum(p.AIN1)}, OUTPUT); pinMode(${pinNum(p.AIN2)}, OUTPUT); // Motor #${i + 1}`,
    loopSnippet: (i) => `  // Drive TB6612FNG #${i + 1} PWM duty`,
  },
  {
    id: "ssd1306",
    name: "SSD1306 128x64 OLED Display",
    category: "DISPLAY",
    bus: "I2C",
    i2cAddr: "0x3C",
    voltage: "3.3V-5V",
    currentMa: 25,
    defaultPins: {
      esp32: { SDA: "GPIO 21", SCL: "GPIO 22" },
      esp32s3: { SDA: "GPIO 8", SCL: "GPIO 9" },
      uno: { SDA: "A4", SCL: "A5" },
      teensy41: { SDA: "PIN 18", SCL: "PIN 19" },
    },
    includeLine: "#include <Wire.h>\n#include <Adafruit_SSD1306.h>",
    setupSnippet: (_p, i) => `  oled_${i}.begin(SSD1306_SWITCHCAPVCC, 0x3C); oled_${i}.clearDisplay();`,
    loopSnippet: (i) => `  oled_${i}.display();`,
  },
  {
    id: "ina219",
    name: "INA219 Battery Voltage/Current Sensor",
    category: "POWER",
    bus: "I2C",
    i2cAddr: "0x40",
    voltage: "3.3V-5V",
    currentMa: 2,
    defaultPins: {
      esp32: { SDA: "GPIO 21", SCL: "GPIO 22" },
      esp32s3: { SDA: "GPIO 8", SCL: "GPIO 9" },
      uno: { SDA: "A4", SCL: "A5" },
      teensy41: { SDA: "PIN 18", SCL: "PIN 19" },
    },
    includeLine: "#include <Wire.h>\n#include <Adafruit_INA219.h>",
    setupSnippet: (_p, i) => `  ina219_${i}.begin();`,
    loopSnippet: (i) => `  float busV_${i} = ina219_${i}.getBusVoltage_V(); float currMa_${i} = ina219_${i}.getCurrent_mA();`,
  },
  {
    id: "bme280",
    name: "BME280 Barometer / Temp / Humidity",
    category: "SENSOR",
    bus: "I2C",
    i2cAddr: "0x76",
    voltage: "3.3V",
    currentMa: 2,
    defaultPins: {
      esp32: { SDA: "GPIO 21", SCL: "GPIO 22" },
      esp32s3: { SDA: "GPIO 8", SCL: "GPIO 9" },
      uno: { SDA: "A4", SCL: "A5" },
      teensy41: { SDA: "PIN 18", SCL: "PIN 19" },
    },
    includeLine: "#include <Wire.h>\n#include <Adafruit_BME280.h>",
    setupSnippet: (_p, i) => `  if (!bme_${i}.begin(0x76)) { Serial.println("ERR: BME280 #${i + 1} not found"); }`,
    loopSnippet: (i) => `  float press_${i}_hPa = bme_${i}.readPressure() * 0.01f;`,
  },
  {
    id: "mcp2515",
    name: "MCP2515 CAN Bus Transceiver",
    category: "COMMS",
    bus: "SPI",
    voltage: "5V",
    currentMa: 15,
    defaultPins: {
      esp32: { CS: "GPIO 5", SCK: "GPIO 18", MOSI: "GPIO 23", MISO: "GPIO 19", INT: "GPIO 4" },
      esp32s3: { CS: "GPIO 10", SCK: "GPIO 12", MOSI: "GPIO 11", MISO: "GPIO 13", INT: "GPIO 6" },
      uno: { CS: "D10", SCK: "D13", MOSI: "D11", MISO: "D12", INT: "D2" },
      teensy41: { CTX1: "PIN 22", CRX1: "PIN 23" },
    },
    includeLine: "#include <SPI.h>\n#include <mcp_can.h>",
    setupSnippet: (_p, i) => `  can_${i}.begin(MCP_ANY, CAN_500KBPS, MCP_8MHZ);`,
    loopSnippet: (i) => `  // Poll/TX CAN bus frame on can_${i}`,
  },
  {
    id: "pca9685",
    name: "PCA9685 16-Ch Servo PWM Driver",
    category: "ACTUATOR",
    bus: "I2C",
    i2cAddr: "0x40",
    voltage: "3.3V-5V",
    currentMa: 12,
    externalPowerRecommended: true,
    defaultPins: {
      esp32: { SDA: "GPIO 21", SCL: "GPIO 22" },
      esp32s3: { SDA: "GPIO 8", SCL: "GPIO 9" },
      uno: { SDA: "A4", SCL: "A5" },
      teensy41: { SDA: "PIN 18", SCL: "PIN 19" },
    },
    includeLine: "#include <Wire.h>\n#include <Adafruit_PWMServoDriver.h>",
    setupSnippet: (_p, i) => `  pwm_${i}.begin(); pwm_${i}.setPWMFreq(50);`,
    loopSnippet: (i) => `  pwm_${i}.setPWM(0, 0, 375); // Neutral 1.5ms pulse`,
  },
  {
    id: "lm2596",
    name: "LM2596 3A DC-DC Buck Converter BEC",
    category: "POWER",
    bus: "GPIO",
    voltage: "5V",
    currentMa: 5,
    defaultPins: {
      esp32: { VOUT: "VIN (5V)", GND: "GND" },
      esp32s3: { VOUT: "5V IN", GND: "GND" },
      uno: { VOUT: "5V", GND: "GND" },
      teensy41: { VOUT: "VIN (5V)", GND: "GND" },
    },
    includeLine: "// LM2596 3A Buck Converter BEC (verify Vout with multimeter before powering MCU)",
    setupSnippet: (_p, i) => `  // LM2596 Buck Rail #${i + 1} active (shared GND verified)`,
    loopSnippet: (_i) => `  // External 5V BEC rail powering actuators`,
  },
  {
    id: "ds3231",
    name: "DS3231 Precision I2C RTC",
    category: "SENSOR",
    bus: "I2C",
    i2cAddr: "0x68",
    voltage: "3.3V-5V",
    currentMa: 2,
    defaultPins: {
      esp32: { SDA: "GPIO 21", SCL: "GPIO 22" },
      esp32s3: { SDA: "GPIO 8", SCL: "GPIO 9" },
      uno: { SDA: "A4", SCL: "A5" },
      teensy41: { SDA: "PIN 18", SCL: "PIN 19" },
    },
    includeLine: "#include <Wire.h>\n#include <RTClib.h>",
    setupSnippet: (_p, i) => `  if (!rtc_${i}.begin()) { Serial.println("[ERR] DS3231 not found"); }`,
    loopSnippet: (i) => `  uint32_t epoch_${i} = rtc_${i}.now().unixtime(); // Reboot-proof schedule clock`,
  },
  {
    id: "max485",
    name: "MAX485 RS-485 / Modbus RTU",
    category: "COMMS",
    bus: "UART",
    voltage: "3.3V-5V",
    currentMa: 35,
    defaultPins: {
      esp32: { RX: "GPIO 16", TX: "GPIO 17", DE_RE: "GPIO 4" },
      esp32s3: { RX: "GPIO 18", TX: "GPIO 17", DE_RE: "GPIO 4" },
      uno: { RX: "D8", TX: "D9", DE_RE: "D4" },
      teensy41: { RX: "PIN 7", TX: "PIN 8", DE_RE: "PIN 6" },
    },
    includeLine: "// MAX485 RS-485 Half-Duplex (120 Ohm termination at ends)",
    setupSnippet: (p, i) => `  pinMode(${pinNum(p.DE_RE)}, OUTPUT); digitalWrite(${pinNum(p.DE_RE)}, LOW); // RS485 #${i + 1} RX mode`,
    loopSnippet: (_i) => `  // Poll Modbus RTU node over RS-485`,
  },
  {
    id: "soil_cap",
    name: "Capacitive Soil Moisture v1.2",
    category: "SENSOR",
    bus: "GPIO",
    voltage: "3.3V-5V",
    currentMa: 5,
    defaultPins: {
      esp32: { AOUT: "GPIO 34" },
      esp32s3: { AOUT: "GPIO 4" },
      uno: { AOUT: "A0" },
      teensy41: { AOUT: "PIN 14" },
    },
    includeLine: "// Capacitive Soil Moisture Sensor (ADC1 Wi-Fi safe)",
    setupSnippet: (p, i) => `  pinMode(${pinNum(p.AOUT)}, INPUT); // Soil #${i + 1}`,
    loopSnippet: (i) => `  int soilRaw_${i} = analogRead(34); // Map 3100(dry)..1350(wet)`,
  },
  {
    id: "ssr_relay",
    name: "Optocoupled Relay / SSR Pump Driver",
    category: "ACTUATOR",
    bus: "GPIO",
    voltage: "5V",
    currentMa: 85,
    externalPowerRecommended: true,
    defaultPins: {
      esp32: { IN: "GPIO 27" },
      esp32s3: { IN: "GPIO 5" },
      uno: { IN: "D7" },
      teensy41: { IN: "PIN 5" },
    },
    includeLine: "// Optocoupled Relay / SSR (use external 5V + flyback diode across DC pump)",
    setupSnippet: (p, i) => `  pinMode(${pinNum(p.IN)}, OUTPUT); digitalWrite(${pinNum(p.IN)}, LOW); // Pump Relay #${i + 1} safe OFF`,
    loopSnippet: (_i) => `  // Enforce max pump runtime safety interlock`,
  },
  {
    id: "sd_spi",
    name: "MicroSD SPI Blackbox Logger",
    category: "COMMS",
    bus: "SPI",
    voltage: "3.3V-5V",
    currentMa: 120,
    defaultPins: {
      esp32: { CS: "GPIO 5", SCK: "GPIO 18", MOSI: "GPIO 23", MISO: "GPIO 19" },
      esp32s3: { CS: "GPIO 10", SCK: "GPIO 12", MOSI: "GPIO 11", MISO: "GPIO 13" },
      uno: { CS: "D10", SCK: "D13", MOSI: "D11", MISO: "D12" },
      teensy41: { CS: "PIN 10", SCK: "PIN 13", MOSI: "PIN 11", MISO: "PIN 12" },
    },
    includeLine: "#include <SPI.h>\n#include <SD.h>",
    setupSnippet: (p, i) => `  if (!SD.begin(${pinNum(p.CS)})) { Serial.println("[ERR] MicroSD #${i + 1} mount failed"); }`,
    loopSnippet: (_i) => `  // Append CSV telemetry row and flush() to protect FAT32`,
  },
  {
    id: "ads1115",
    name: "ADS1115 16-Bit I2C ADC",
    category: "SENSOR",
    bus: "I2C",
    i2cAddr: "0x48",
    voltage: "3.3V-5V",
    currentMa: 1,
    defaultPins: {
      esp32: { SDA: "GPIO 21", SCL: "GPIO 22" },
      esp32s3: { SDA: "GPIO 8", SCL: "GPIO 9" },
      uno: { SDA: "A4", SCL: "A5" },
      teensy41: { SDA: "PIN 18", SCL: "PIN 19" },
    },
    includeLine: "#include <Wire.h>\n#include <Adafruit_ADS1X15.h>",
    globalSnippet: (_p, i) => `Adafruit_ADS1115 ads_${i + 1};`,
    setupSnippet: (_p, i) => `  ads_${i + 1}.begin(0x48);`,
    loopSnippet: (i) => `  float adsV_${i + 1} = ads_${i + 1}.computeVolts(ads_${i + 1}.readADC_SingleEnded(0));`,
  },
  {
    id: "tca9548a",
    name: "TCA9548A 8-Ch I2C Mux",
    category: "COMMS",
    bus: "I2C",
    i2cAddr: "0x70",
    voltage: "3.3V-5V",
    currentMa: 2,
    defaultPins: {
      esp32: { SDA: "GPIO 21", SCL: "GPIO 22" },
      esp32s3: { SDA: "GPIO 8", SCL: "GPIO 9" },
      uno: { SDA: "A4", SCL: "A5" },
      teensy41: { SDA: "PIN 18", SCL: "PIN 19" },
    },
    includeLine: "#include <Wire.h>",
    setupSnippet: () => `  // TCA9548A I2C Mux @ 0x70 ready — write (1 << ch) to select channel 0..7`,
    loopSnippet: () => `  // Select TCA9548A channel before polling colliding I2C devices`,
  },
  {
    id: "hx711",
    name: "HX711 24-Bit Load Cell",
    category: "SENSOR",
    bus: "GPIO",
    voltage: "3.3V-5V",
    currentMa: 3,
    defaultPins: {
      esp32: { DT: "GPIO 16", SCK: "GPIO 17" },
      esp32s3: { DT: "GPIO 15", SCK: "GPIO 16" },
      uno: { DT: "D2", SCK: "D3" },
      teensy41: { DT: "PIN 6", SCK: "PIN 7" },
    },
    includeLine: "#include <HX711.h>",
    globalSnippet: (_p, i) => `HX711 scale_${i + 1};`,
    setupSnippet: (p, i) => `  scale_${i + 1}.begin(${pinNum(p.DT)}, ${pinNum(p.SCK)}); scale_${i + 1}.tare();`,
    loopSnippet: (i) => `  float force_${i + 1} = scale_${i + 1}.is_ready() ? scale_${i + 1}.get_units(1) : 0.0f;`,
  },
  {
    id: "gps_neo6m",
    name: "NEO-6M GNSS GPS Receiver",
    category: "SENSOR",
    bus: "UART",
    voltage: "3.3V-5V",
    currentMa: 45,
    defaultPins: {
      esp32: { RX: "GPIO 16", TX: "GPIO 17" },
      esp32s3: { RX: "GPIO 18", TX: "GPIO 17" },
      uno: { RX: "D4", TX: "D3" },
      teensy41: { RX: "PIN 0", TX: "PIN 1" },
    },
    includeLine: "#include <TinyGPSPlus.h>",
    globalSnippet: (_p, i) => `TinyGPSPlus gps_${i + 1};`,
    setupSnippet: (p, i) => `  Serial2.begin(9600, SERIAL_8N1, ${pinNum(p.RX)}, ${pinNum(p.TX)}); // GPS #${i + 1}`,
    loopSnippet: (i) => `  while (Serial2.available()) gps_${i + 1}.encode(Serial2.read());`,
  },
];

export const I2C_SCANNER_SKETCH = `// ASTRO 1-Click I2C Bus Scanner + Robotics Chip Identifier
#include <Wire.h>

const char* identifyChip(uint8_t addr) {
  switch (addr) {
    case 0x29: return "VL53L0X / VL53L1X Laser ToF (or BNO055)";
    case 0x36: return "AS5600 12-bit Magnetic Encoder";
    case 0x3C: case 0x3D: return "SSD1306 / SH1106 OLED Display";
    case 0x40: return "PCA9685 16ch PWM or INA219 Current Sensor";
    case 0x4A: case 0x4B: return "BNO085 / BNO08x 9-DoF IMU";
    case 0x68: case 0x69: return "MPU6050 / ICM-20948 / BMI160 IMU";
    case 0x70: return "TCA9548A 8-Channel I2C Multiplexer";
    case 0x76: case 0x77: return "BMP280 / BME280 Barometer";
    default: return "Unknown I2C Peripheral";
  }
}

void setup() {
  Serial.begin(115200);
  Wire.begin();
  delay(200);
  Serial.println("\\n[ASTRO] Starting I2C Bus Scan...");
}

void loop() {
  static uint32_t lastScan = 0;
  if (millis() - lastScan < 3000UL) return;
  lastScan = millis();

  uint8_t found = 0;
  for (uint8_t addr = 1; addr < 127; addr++) {
    Wire.beginTransmission(addr);
    if (Wire.endTransmission() == 0) {
      Serial.printf("[I2C] Found 0x%02X -> %s\\n", addr, identifyChip(addr));
      found++;
    }
  }
  if (found == 0) {
    Serial.println("[I2C] No devices found! Check SDA/SCL wiring, 3.3V power & 4.7k pull-ups.");
  }
}
`;

function pinNum(label: string | undefined): string {
  if (!label) return "0";
  const m = label.match(/\d+/);
  return m ? m[0] : label;
}

export function auditWiring(placed: PlacedPart[], boardId: string): { audits: ComposerAudit[]; totalMa: number } {
  const audits: ComposerAudit[] = [];
  const is3v3Board =
    boardId === "esp32" ||
    boardId === "esp32s3" ||
    boardId === "teensy41" ||
    boardId === "pico" ||
    boardId === "stm32";
  const pinUsage = new Map<string, { partName: string; signal: string; bus: string }[]>();
  const i2cAddrs = new Map<string, string[]>();
  let totalMa = 80; // Base MCU current

  for (const item of placed) {
    const def = COMPOSER_CATALOG.find((c) => c.id === item.partId);
    if (!def) continue;
    totalMa += def.currentMa;

    if (is3v3Board && def.logic5vOutput) {
      audits.push({
        level: "error",
        title: `5V → 3.3V Logic Hazard: ${def.name}`,
        detail: `${def.name} outputs 5V logic (ECHO pin) which can damage ${boardId.toUpperCase()} 3.3V GPIOs. Insert a 1kΩ / 2kΩ voltage divider or BSS138 level shifter.`,
      });
    }

    if (def.externalPowerRecommended) {
      audits.push({
        level: "warning",
        title: `External Power Rail Recommended: ${def.name}`,
        detail: `Peak current (~${def.currentMa} mA) can trigger ESP32/Arduino brownout resets. Power from a dedicated 5V/6V BEC or buck converter with common GND.`,
      });
    }

    if (def.bus === "I2C" && (item.i2cAddr || def.i2cAddr)) {
      const rawAddr = (item.i2cAddr || def.i2cAddr || "").trim().toUpperCase();
      const addr = rawAddr.startsWith("0X") ? "0x" + rawAddr.slice(2) : rawAddr;
      const arr = i2cAddrs.get(addr) || [];
      arr.push(def.name);
      i2cAddrs.set(addr, arr);
    }

    for (const [sig, pin] of Object.entries(item.pins)) {
      const normPin = pin.trim().toUpperCase();
      if (!normPin) continue;
      const arr = pinUsage.get(normPin) || [];
      arr.push({ partName: def.name, signal: sig, bus: def.bus });
      pinUsage.set(normPin, arr);
    }
  }

  // Check I2C address collisions
  i2cAddrs.forEach((names, addr) => {
    if (names.length > 1) {
      audits.push({
        level: "error",
        title: `I2C Address Collision at ${addr}`,
        detail: `${names.join(" + ")} share default I2C address ${addr}. Use XSHUT pins to reassign addresses at boot or add a TCA9548A I2C multiplexer.`,
      });
    }
  });

  // Check pin collisions (allow shared I2C SDA/SCL)
  pinUsage.forEach((uses, pin) => {
    if (uses.length <= 1) return;
    const allSharedI2c = uses.every((u) => u.bus === "I2C" && (u.signal === "SDA" || u.signal === "SCL"));
    if (!allSharedI2c) {
      audits.push({
        level: "error",
        title: `Pin Collision on ${pin}`,
        detail: `Assigned to multiple incompatible signals: ${uses.map((u) => `${u.partName} (${u.signal})`).join(", ")}.`,
      });
    }
  });

  const isEsp32Wifi = boardId === "esp32" || boardId === "esp32s3";
  const peakMa = isEsp32Wifi ? totalMa + 350 : totalMa;
  if (totalMa > 500) {
    audits.push({
      level: "warning",
      title: `USB Power Budget Exceeded (${totalMa} mA > 500 mA)`,
      detail: "Total estimated draw exceeds standard USB 2.0 500 mA limit. Use an external 5V/2A BEC rail + 470–1000 µF bulk cap.",
    });
  } else if (isEsp32Wifi && peakMa > 500) {
    audits.push({
      level: "warning",
      title: `ESP32 Wi-Fi TX Peak Brownout Risk (~${peakMa} mA peak)`,
      detail: `Base modules (${totalMa} mA) + Wi-Fi TX burst (+350 mA) can dip below 2.44V on weak USB cables. Add 470 µF electrolytic + 100 nF ceramic decoupling caps.`,
    });
  }

  if (audits.length === 0 && placed.length > 0) {
    audits.push({
      level: "ok",
      title: "Wiring & Power Safety Check Passed [OK]",
      detail: `No pin collisions, no I2C address conflicts, and logic levels are safe for ${boardId.toUpperCase()} (~${totalMa} mA est.).`,
    });
  }

  return { audits, totalMa };
}

function composerGlobalDecl(partId: string, idx: number): string | null {
  switch (partId) {
    case "mpu6050":
      return `Adafruit_MPU6050 mpu_${idx};`;
    case "bno08x":
      return `Adafruit_BNO08x bno_${idx}(-1);`;
    case "vl53l0x":
      return `VL53L0X tof_${idx};`;
    case "as5600":
      return `AS5600 as5600_${idx};`;
    case "sg90":
      return `Servo servo_${idx};`;
    case "ssd1306":
      return `Adafruit_SSD1306 oled_${idx}(128, 64, &Wire, -1);`;
    case "ina219":
      return `Adafruit_INA219 ina219_${idx};`;
    case "bme280":
      return `Adafruit_BME280 bme_${idx};`;
    case "mcp2515":
      return `MCP_CAN can_${idx}(5);`;
    case "pca9685":
      return `Adafruit_PWMServoDriver pwm_${idx}(0x40);`;
    case "ds3231":
      return `RTC_DS3231 rtc_${idx};`;
    default:
      return null;
  }
}

function escAttr(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function generateComposerSketch(placed: PlacedPart[], boardId: string): string {
  const includes = new Set<string>(["#include <Arduino.h>"]);
  const globals: string[] = [];
  const setups: string[] = [];
  const loops: string[] = [];
  const isEsp32Family = boardId === "esp32" || boardId === "esp32s3";
  let needsWire = false;

  placed.forEach((item, idx) => {
    const def = COMPOSER_CATALOG.find((c) => c.id === item.partId);
    if (!def) return;
    if (def.bus === "I2C") needsWire = true;
    if (item.partId === "sg90") {
      includes.add(isEsp32Family ? "#include <ESP32Servo.h>" : "#include <Servo.h>");
    } else {
      def.includeLine.split("\n").forEach((l) => includes.add(l));
    }
    const decl = def.globalSnippet ? def.globalSnippet(item.pins, idx) : composerGlobalDecl(item.partId, idx);
    if (decl) globals.push(decl);
    setups.push(def.setupSnippet(item.pins, idx));
    loops.push(def.loopSnippet(idx));
  });

  const wireInitLine = needsWire
    ? boardId === "esp32s3"
      ? "  Wire.begin(8, 9);\n"
      : boardId === "esp32"
      ? "  Wire.begin(21, 22);\n"
      : boardId === "pico"
      ? "  Wire.setSDA(4); Wire.setSCL(5); Wire.begin();\n"
      : boardId === "stm32"
      ? "  Wire.setSDA(PB7); Wire.setSCL(PB6); Wire.begin();\n"
      : "  Wire.begin();\n"
    : "";

  return `// Auto-generated by ASTRO Hardware-to-Pin Composer (${boardId.toUpperCase()})
${Array.from(includes).join("\n")}

${globals.join("\n")}

void setup() {
  Serial.begin(115200);
${wireInitLine}${setups.join("\n")}
  Serial.println("[ASTRO] Hardware initialized");
}

void loop() {
  static uint32_t lastTick = 0;
  if (millis() - lastTick < 10UL) return; // 100 Hz deterministic loop
  lastTick = millis();

${loops.join("\n")}
}
`;
}

export interface ComposerStackPreset {
  id: string;
  label: string;
  description: string;
  partIds: string[];
}

export const COMPOSER_STACK_PRESETS: ComposerStackPreset[] = [
  {
    id: "rover",
    label: "Autonomous 4WD Rover",
    description: "MPU6050 + VL53L0X ToF + TB6612FNG + OLED + INA219",
    partIds: ["mpu6050", "vl53l0x", "tb6612", "ssd1306", "ina219"],
  },
  {
    id: "drone",
    label: "Quadcopter Flight Stack",
    description: "BNO085 Quaternion IMU + BME280 Baro + INA219 + OLED",
    partIds: ["bno08x", "bme280", "ina219", "ssd1306"],
  },
  {
    id: "greenhouse",
    label: "24/7 Smart Greenhouse",
    description: "DS3231 RTC + BME280 + Soil Moisture + SSR Relay + MicroSD",
    partIds: ["ds3231", "bme280", "soil_cap", "ssr_relay", "sd_spi"],
  },
  {
    id: "arm",
    label: "6-DoF Servo Robotic Arm",
    description: "PCA9685 16-Ch PWM + MPU6050 + INA219 + LM2596 Buck",
    partIds: ["pca9685", "mpu6050", "ina219", "lm2596"],
  },
  {
    id: "can_node",
    label: "Industrial CAN + RS-485 Node",
    description: "MCP2515 CAN + MAX485 RS-485 + BME280 + INA219",
    partIds: ["mcp2515", "max485", "bme280", "ina219"],
  },
  {
    id: "foc_motion",
    label: "Closed-Loop Encoder Axis",
    description: "AS5600 12-Bit Magnetic Encoder + TB6612FNG + OLED",
    partIds: ["as5600", "tb6612", "ssd1306"],
  },
];

const ALT_I2C_ADDRS: Record<string, string[]> = {
  "0x68": ["0x69"],
  "0x76": ["0x77"],
  "0x3C": ["0x3D"],
  "0x40": ["0x41", "0x44", "0x45"],
  "0x4A": ["0x4B"],
};

const SAFE_FREE_PINS: Record<string, string[]> = {
  esp32: ["GPIO 13", "GPIO 14", "GPIO 16", "GPIO 17", "GPIO 18", "GPIO 19", "GPIO 23", "GPIO 25", "GPIO 26", "GPIO 27", "GPIO 32", "GPIO 33"],
  esp32s3: ["GPIO 4", "GPIO 5", "GPIO 6", "GPIO 7", "GPIO 10", "GPIO 11", "GPIO 12", "GPIO 13", "GPIO 14", "GPIO 15", "GPIO 16", "GPIO 17"],
  uno: ["D2", "D3", "D4", "D5", "D6", "D7", "D8", "D9", "D10", "D11", "D12", "D13"],
  nano: ["D2", "D3", "D4", "D5", "D6", "D7", "D8", "D9", "D10", "D11", "D12", "D13"],
  mega: ["D2", "D3", "D4", "D5", "D6", "D7", "D8", "D9", "D10", "D11", "D12", "D13"],
  pico: ["GP2", "GP3", "GP6", "GP7", "GP8", "GP9", "GP10", "GP11", "GP12", "GP13", "GP14", "GP15"],
  teensy41: ["PIN 2", "PIN 3", "PIN 4", "PIN 5", "PIN 6", "PIN 7", "PIN 8", "PIN 9", "PIN 10", "PIN 11", "PIN 12"],
  stm32: ["PA0", "PA1", "PA2", "PA3", "PA8", "PB0", "PB1", "PB10", "PB11", "PB12"],
};

const SHARED_SIGNALS = new Set(["SDA", "SCL", "SCK", "MOSI", "MISO", "GND", "VCC", "VOUT", "3V3", "5V"]);

export interface ComposerAutoFixResult {
  placed: PlacedPart[];
  fixedCount: number;
  actions: string[];
}

/**
 * Automatically resolves I2C address collisions (using hardware alt addresses like AD0=HIGH)
 * and non-shared GPIO pin collisions across all placed modules.
 */
export function autoResolveComposerConflicts(placed: PlacedPart[], boardId: string): ComposerAutoFixResult {
  const next: PlacedPart[] = placed.map((p) => ({ ...p, pins: { ...p.pins } }));
  const actions: string[] = [];
  let fixedCount = 0;

  // 1. Resolve I2C address collisions (fixed-address chips like DS3231 claim first; movable chips shift to alt addr)
  const normHex = (a: string) => {
    const clean = a.trim().replace(/^0x/i, "").toUpperCase();
    return clean ? `0x${clean}` : "";
  };
  const FIXED_I2C_PARTS = new Set(["ds3231", "as5600", "vl53l0x"]);
  const i2cOrder = [...next].sort((a, b) => Number(FIXED_I2C_PARTS.has(b.partId)) - Number(FIXED_I2C_PARTS.has(a.partId)));
  const usedI2c = new Set<string>();
  for (const item of i2cOrder) {
    const def = COMPOSER_CATALOG.find((c) => c.id === item.partId);
    if (!def || def.bus !== "I2C") continue;
    const curAddr = normHex(item.i2cAddr || def.i2cAddr || "");
    if (!curAddr) continue;
    if (usedI2c.has(curAddr)) {
      const alts = ALT_I2C_ADDRS[curAddr] || [];
      const freeAlt = alts.find((a) => !usedI2c.has(normHex(a)));
      if (freeAlt) {
        item.i2cAddr = freeAlt;
        usedI2c.add(normHex(freeAlt));
        fixedCount++;
        actions.push(`Reassigned ${def.name} I2C ${curAddr} -> ${freeAlt}`);
      }
    } else {
      usedI2c.add(curAddr);
    }
  }

  // 2. Resolve non-shared GPIO pin collisions
  const usedPins = new Set<string>();
  const pool = SAFE_FREE_PINS[boardId] || SAFE_FREE_PINS.esp32;
  for (const item of next) {
    for (const [sig, rawPin] of Object.entries(item.pins)) {
      const norm = rawPin.trim().toUpperCase();
      if (!norm || SHARED_SIGNALS.has(sig.toUpperCase())) {
        if (norm) usedPins.add(norm);
        continue;
      }
      if (usedPins.has(norm)) {
        const candidate = pool.find((p) => !usedPins.has(p.toUpperCase()));
        if (candidate) {
          item.pins[sig] = candidate;
          usedPins.add(candidate.toUpperCase());
          fixedCount++;
          actions.push(`Moved ${item.partId}.${sig} from ${rawPin} -> ${candidate}`);
        }
      } else {
        usedPins.add(norm);
      }
    }
  }

  return { placed: next, fixedCount, actions };
}

const PART_EST_USD: Record<string, number> = {
  mpu6050: 3.5,
  bno08x: 24.9,
  vl53l0x: 6.5,
  as5600: 4.5,
  hcsr04: 2.2,
  sg90: 4.0,
  tb6612: 4.8,
  ssd1306: 4.5,
  ina219: 5.5,
  bme280: 6.0,
  mcp2515: 4.2,
  pca9685: 6.5,
  lm2596: 2.8,
  ds3231: 3.8,
  max485: 2.5,
  soil_cap: 3.2,
  ssr_relay: 7.5,
  sd_spi: 2.5,
  ads1115: 4.5,
  tca9548a: 3.2,
  hx711: 2.8,
  gps_neo6m: 11.5,
};

export function summarizeComposerPowerAndBom(placed: PlacedPart[]) {
  let logicMa = 0;
  let extMa = 0;
  let estUsd = 0;
  const counts = new Map<string, { def: ComposerPartDef; qty: number; unitUsd: number }>();
  for (const item of placed) {
    const def = COMPOSER_CATALOG.find((c) => c.id === item.partId);
    if (!def) continue;
    if (def.externalPowerRecommended) extMa += def.currentMa;
    else logicMa += def.currentMa;
    const unitUsd = PART_EST_USD[def.id] ?? 5.0;
    estUsd += unitUsd;
    const cur = counts.get(def.id);
    if (cur) cur.qty++;
    else counts.set(def.id, { def, qty: 1, unitUsd });
  }
  return {
    logicMa,
    extMa,
    totalMa: logicMa + extMa,
    estUsd: Math.round(estUsd * 100) / 100,
    rows: Array.from(counts.values()),
  };
}

export function generateComposerBomMarkdown(placed: PlacedPart[], boardId: string): string {
  const sum = summarizeComposerPowerAndBom(placed);
  const lines = [
    `# ASTRO Hardware Stack BOM (${boardId.toUpperCase()})`,
    `- **Logic Rail (3.3V/5V MCU)**: ${sum.logicMa} mA`,
    `- **External Actuator Rail**: ${sum.extMa} mA`,
    `- **Total Peak Current**: ${sum.totalMa} mA`,
    `- **Estimated Module Cost**: $${sum.estUsd.toFixed(2)}`,
    "",
    "| Qty | Module | Bus | Voltage | Current (mA) | Est. Unit ($) |",
    "| ---: | --- | --- | --- | ---: | ---: |",
    ...sum.rows.map(
      (r) =>
        `| ${r.qty} | ${r.def.name} | ${r.def.bus}${r.def.i2cAddr ? ` (${r.def.i2cAddr})` : ""} | ${r.def.voltage} | ${r.def.currentMa * r.qty} | $${r.unitUsd.toFixed(2)} |`
    ),
  ];
  return lines.join("\n");
}

export function generateComposerBomCsv(placed: PlacedPart[], boardId: string): string {
  const sum = summarizeComposerPowerAndBom(placed);
  const header = "board,qty,module,category,bus,i2c_addr,voltage,total_ma,unit_usd,subtotal_usd";
  const rows = sum.rows.map((r) =>
    [
      boardId,
      r.qty,
      `"${r.def.name.replace(/"/g, '""')}"`,
      r.def.category,
      r.def.bus,
      r.def.i2cAddr || "",
      r.def.voltage,
      r.def.currentMa * r.qty,
      r.unitUsd.toFixed(2),
      (r.unitUsd * r.qty).toFixed(2),
    ].join(",")
  );
  return [header, ...rows].join("\n") + "\n";
}

const STORAGE_KEY_CUSTOM_STACK = "astro_composer_saved_stack_v1";

export class HardwareComposerPanel {
  private root: HTMLElement;
  private placed: PlacedPart[] = [];
  private boardId = "esp32";
  private activeTab: "composer" | "probes" | "calibrate" = "composer";
  private servoMinUs = 500;
  private servoMaxUs = 2400;
  private gyroBias = [0.012, -0.008, 0.004];
  private adcCalRefV = 3.3;
  private adcCalScale = 5.7;
  private onInjectCode: (code: string, replace?: boolean) => void;
  private onToast: (msg: string, type?: "info" | "ok" | "err") => void;

  constructor(
    root: HTMLElement,
    opts: {
      onInjectCode: (code: string, replace?: boolean) => void;
      onToast: (msg: string, type?: "info" | "ok" | "err") => void;
    }
  ) {
    this.root = root;
    this.onInjectCode = opts.onInjectCode;
    this.onToast = opts.onToast;
    this.addPart("mpu6050");
    this.addPart("ssd1306");
  }

  public setBoard(boardId: string) {
    this.boardId = boardId;
    this.render();
  }

  private resolveDefaultPins(def: ComposerPartDef): Record<string, string> {
    if (def.defaultPins[this.boardId]) return { ...def.defaultPins[this.boardId] };
    const base = def.defaultPins.uno || def.defaultPins.esp32;
    if (this.boardId === "nano") return { ...base };
    if (this.boardId === "mega") {
      const mapped: Record<string, string> = {};
      for (const [sig, pin] of Object.entries(base)) {
        if (sig === "SDA") mapped[sig] = "D20 (SDA)";
        else if (sig === "SCL") mapped[sig] = "D21 (SCL)";
        else if (sig === "CS") mapped[sig] = "D53";
        else if (sig === "SCK") mapped[sig] = "D52";
        else if (sig === "MOSI") mapped[sig] = "D51";
        else if (sig === "MISO") mapped[sig] = "D50";
        else mapped[sig] = pin;
      }
      return mapped;
    }
    if (this.boardId === "pico") {
      const mapped: Record<string, string> = {};
      let nextGp = 6;
      for (const sig of Object.keys(base)) {
        if (sig === "SDA") mapped[sig] = "GP4";
        else if (sig === "SCL") mapped[sig] = "GP5";
        else if (sig === "CS") mapped[sig] = "GP17";
        else if (sig === "SCK") mapped[sig] = "GP18";
        else if (sig === "MOSI") mapped[sig] = "GP19";
        else if (sig === "MISO") mapped[sig] = "GP16";
        else if (sig === "GND") mapped[sig] = "GND";
        else if (sig === "VOUT") mapped[sig] = "VSYS (5V)";
        else mapped[sig] = `GP${nextGp++}`;
      }
      return mapped;
    }
    if (this.boardId === "stm32") {
      const mapped: Record<string, string> = {};
      const gpios = ["PA0", "PA1", "PA2", "PA3", "PA8", "PB0"];
      let gi = 0;
      for (const sig of Object.keys(base)) {
        if (sig === "SDA") mapped[sig] = "PB7";
        else if (sig === "SCL") mapped[sig] = "PB6";
        else if (sig === "CS") mapped[sig] = "PA4";
        else if (sig === "SCK") mapped[sig] = "PA5";
        else if (sig === "MISO") mapped[sig] = "PA6";
        else if (sig === "MOSI") mapped[sig] = "PA7";
        else if (sig === "GND") mapped[sig] = "GND";
        else if (sig === "VOUT") mapped[sig] = "5V";
        else mapped[sig] = gpios[gi++ % gpios.length];
      }
      return mapped;
    }
    return { ...def.defaultPins.esp32 };
  }

  public addPart(partId: string) {
    const def = COMPOSER_CATALOG.find((c) => c.id === partId);
    if (!def) return;
    this.placed.push({
      uid: `${partId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      partId,
      pins: this.resolveDefaultPins(def),
      i2cAddr: def.i2cAddr,
    });
    this.render();
  }

  public render() {
    const { audits } = auditWiring(this.placed, this.boardId);
    const bom = summarizeComposerPowerAndBom(this.placed);
    const errCount = audits.filter((a) => a.level === "error").length;

    this.root.innerHTML = `
      <div class="composer-shell">
        <div class="composer-head">
          <div style="flex:1;min-width:260px">
            <div class="panel-title">VISUAL HARDWARE-TO-PIN COMPOSER &amp; BOM</div>
            <div class="mono-dim">Target: <strong>${escAttr(this.boardId.toUpperCase())}</strong> · Logic: <strong>${bom.logicMa} mA</strong> · Ext: <strong>${bom.extMa} mA</strong> · Est. BOM: <strong>$${bom.estUsd.toFixed(2)}</strong> · ${errCount > 0 ? `<span style="color:#f43f5e">${errCount} conflict(s)</span>` : `<span style="color:#10b981">Wiring Clean</span>`}</div>
            <div class="comp-power-bar" title="USB 500 mA Logic Rail Budget">
              <div class="comp-power-fill ${bom.logicMa > 500 ? "over" : bom.logicMa > 350 ? "warn" : "ok"}" style="width:${Math.min(100, Math.round((bom.logicMa / 500) * 100))}%"></div>
              <span class="comp-power-lbl">USB 500mA Rail: ${bom.logicMa} / 500 mA (${Math.round((bom.logicMa / 500) * 100)}%)</span>
            </div>
          </div>
          <div class="composer-tabs">
            <button class="btn btn-ghost ${this.activeTab === "composer" ? "active" : ""}" data-ctab="composer">WIRING COMPOSER</button>
            <button class="btn btn-ghost ${this.activeTab === "probes" ? "active" : ""}" data-ctab="probes">I2C SCANNER</button>
            <button class="btn btn-ghost ${this.activeTab === "calibrate" ? "active" : ""}" data-ctab="calibrate">CALIBRATION WIZARDS</button>
          </div>
        </div>

        ${this.activeTab === "composer" ? this.renderComposerTab(audits, errCount) : ""}
        ${this.activeTab === "probes" ? this.renderProbesTab() : ""}
        ${this.activeTab === "calibrate" ? this.renderCalibrateTab() : ""}
      </div>
    `;

    this.bindEvents();
  }

  private renderComposerTab(audits: ComposerAudit[], errCount: number): string {
    const pinOwners = new Map<string, { sig: string; part: string }[]>();
    for (const item of this.placed) {
      const def = COMPOSER_CATALOG.find((c) => c.id === item.partId);
      const label = def ? def.name.split(" ")[0] : item.partId;
      for (const [sig, pin] of Object.entries(item.pins)) {
        const norm = pin.trim().toUpperCase();
        if (!norm) continue;
        const arr = pinOwners.get(norm) || [];
        arr.push({ sig: sig.toUpperCase(), part: label });
        pinOwners.set(norm, arr);
      }
    }
    const pinChips = Array.from(pinOwners.entries())
      .map(([pin, owners]) => {
        const isShared = owners.every((o) => SHARED_SIGNALS.has(o.sig));
        const isCollision = owners.length > 1 && !isShared;
        const cls = isCollision ? "pin-used-err" : isShared ? "pin-used-bus" : "pin-used-ok";
        return `<span class="comp-pin-pill ${cls}" title="${escAttr(owners.map((o) => `${o.part}.${o.sig}`).join(", "))}"><strong>${escAttr(pin)}</strong> ${escAttr(owners.map((o) => o.sig).join("/"))}</span>`;
      })
      .join("");

    return `
      <div class="composer-grid">
        <div class="composer-palette">
          <div class="panel-title" style="margin-bottom:6px">ADD MODULE TO STACK (${COMPOSER_CATALOG.length})</div>
          <input id="comp-palette-search" class="hero-search" type="text" placeholder="Filter modules (I2C, SPI, GPS, ADC)..." style="width:100%;margin-bottom:8px;padding:6px 9px;font-size:11px" />
          <div class="composer-add-list" id="comp-add-list">
            ${COMPOSER_CATALOG.map(
              (c) => `<button class="composer-add-btn" data-add-part="${c.id}" data-psearch="${escAttr((c.name + " " + c.bus + " " + c.category).toLowerCase())}">
                <span>${c.name}</span>
                <span class="badge-mini">${c.bus}${c.i2cAddr ? " " + c.i2cAddr : ""} · ${c.currentMa}mA</span>
              </button>`
            ).join("")}
          </div>
        </div>

        <div class="composer-canvas">
          <div class="code-preview-head" style="margin-bottom:8px;flex-wrap:wrap;gap:6px">
            <span class="panel-title">WIRED MODULES (${this.placed.length})</span>
            <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center">
              <select id="sel-composer-preset" class="select-compact" title="Load a curated Robotics/IoT Stack Preset">
                <option value="">Load Stack Preset...</option>
                ${COMPOSER_STACK_PRESETS.map((p) => `<option value="${p.id}">${escAttr(p.label)}</option>`).join("")}
              </select>
              ${errCount > 0 ? `<button id="btn-composer-autofix" class="btn btn-verify" title="Auto-resolve I2C address &amp; GPIO pin conflicts">AUTO-FIX (${errCount})</button>` : ""}
              <button id="btn-composer-save" class="btn btn-ghost" title="Save current stack to browser storage">SAVE</button>
              <button id="btn-composer-load" class="btn btn-ghost" title="Load saved custom stack">LOAD</button>
              <button id="btn-composer-bom-md" class="btn btn-ghost" title="Copy BOM Markdown table to clipboard">BOM MD</button>
              <button id="btn-composer-bom-csv" class="btn btn-ghost" title="Download BOM as CSV">BOM CSV</button>
              <button id="btn-composer-clear" class="btn btn-ghost">CLEAR</button>
              <button id="btn-composer-gen" class="btn btn-flash">GENERATE SKETCH</button>
            </div>
          </div>

          <div class="placed-list">
            ${
              this.placed.length === 0
                ? `<div class="mono-dim">Select a preset above or click any module on the left to wire it onto ${escAttr(this.boardId.toUpperCase())}.</div>`
                : this.placed
                    .map((item) => {
                      const def = COMPOSER_CATALOG.find((c) => c.id === item.partId);
                      if (!def) return "";
                      return `
                      <div class="placed-card">
                        <div class="placed-head">
                          <strong>${escAttr(def.name)}</strong>
                          <span class="mono-dim">${escAttr(def.voltage)} · ${def.currentMa}mA${def.externalPowerRecommended ? " · EXT PWR" : ""}</span>
                          <button class="btn btn-ghost btn-rm-part" data-uid="${escAttr(item.uid)}" title="Remove module">×</button>
                        </div>
                        <div class="placed-pins">
                          ${
                            def.bus === "I2C"
                              ? `<label class="pin-chip-edit"><span>ADDR</span><input type="text" data-i2c-uid="${escAttr(item.uid)}" value="${escAttr(item.i2cAddr || def.i2cAddr || "0x68")}" style="width:54px" /></label>`
                              : ""
                          }
                          ${Object.entries(item.pins)
                            .map(
                              ([sig, pin]) => `
                              <label class="pin-chip-edit">
                                <span>${escAttr(sig)}</span>
                                <input type="text" data-uid="${escAttr(item.uid)}" data-sig="${escAttr(sig)}" value="${escAttr(pin)}" />
                              </label>`
                            )
                            .join("")}
                        </div>
                      </div>`;
                    })
                    .join("")
            }
          </div>

          ${pinChips ? `<div class="comp-pinmap-strip"><span class="mono-dim" style="font-size:9.5px;letter-spacing:.08em">LIVE PIN MAP:</span>${pinChips}</div>` : ""}

          <div class="audit-stack">
            ${audits
              .map(
                (a) => `
                <div class="audit-row ${a.level}">
                  <strong>${escAttr(a.title)}</strong>
                  <div class="mono-dim">${escAttr(a.detail)}</div>
                </div>`
              )
              .join("")}
          </div>
        </div>
      </div>
    `;
  }

  private renderProbesTab(): string {
    return `
      <div class="probe-card">
        <div class="code-preview-head">
          <div>
            <strong>1-Click I2C Bus Scanner + Chip Auto-Identifier</strong>
            <div class="mono-dim">Detects all connected I2C sensors (MPU6050, BNO085, VL53L0X, AS5600, SSD1306, PCA9685, INA219) and prints exact hex addresses.</div>
          </div>
          <button id="btn-load-i2c-scanner" class="btn btn-flash">LOAD INTO EDITOR</button>
        </div>
        <pre class="code-preview" style="max-height:260px;overflow:auto;margin-top:10px">${escAttr(I2C_SCANNER_SKETCH)}</pre>
      </div>
    `;
  }

  private renderCalibrateTab(): string {
    return `
      <div class="cal-grid">
        <div class="probe-card">
          <strong>Servo / BLDC ESC PWM Range Calibration</strong>
          <div class="mono-dim" style="margin:4px 0 10px">Tune true mechanical endpoints (µs) without stalling gears, then inject directly into your sketch.</div>
          <label class="field-lbl">Min Pulse (µs): <span id="cal-min-val">${this.servoMinUs}</span>
            <input id="cal-min" type="range" min="400" max="1200" step="10" value="${this.servoMinUs}" />
          </label>
          <label class="field-lbl">Max Pulse (µs): <span id="cal-max-val">${this.servoMaxUs}</span>
            <input id="cal-max" type="range" min="1800" max="2600" step="10" value="${this.servoMaxUs}" />
          </label>
          <button id="btn-inject-servo-cal" class="btn btn-verify" style="margin-top:8px">INJECT SERVO CONSTANTS</button>
        </div>

        <div class="probe-card">
          <strong>IMU Gyroscope Bias Calibration</strong>
          <div class="mono-dim" style="margin:4px 0 10px">Enter stationary zero-rate bias offsets (rad/s) measured from Serial Monitor to eliminate attitude drift.</div>
          <div class="placed-pins">
            <label class="pin-chip-edit"><span>GX</span><input id="cal-gx" type="number" step="0.001" value="${this.gyroBias[0]}" /></label>
            <label class="pin-chip-edit"><span>GY</span><input id="cal-gy" type="number" step="0.001" value="${this.gyroBias[1]}" /></label>
            <label class="pin-chip-edit"><span>GZ</span><input id="cal-gz" type="number" step="0.001" value="${this.gyroBias[2]}" /></label>
          </div>
          <button id="btn-inject-imu-cal" class="btn btn-verify" style="margin-top:10px">INJECT IMU BIAS ARRAY</button>
        </div>

        <div class="probe-card">
          <strong>ADC Battery Voltage Divider Calibration</strong>
          <div class="mono-dim" style="margin:4px 0 10px">Generate exact scaled <code>readBatteryVolts()</code> helper from your reference voltage and resistor divider ratio.</div>
          <div class="placed-pins">
            <label class="pin-chip-edit"><span>VREF</span><input id="cal-adc-vref" type="number" step="0.01" value="${this.adcCalRefV}" /></label>
            <label class="pin-chip-edit"><span>SCALE</span><input id="cal-adc-scale" type="number" step="0.05" value="${this.adcCalScale}" /></label>
          </div>
          <button id="btn-inject-adc-cal" class="btn btn-verify" style="margin-top:10px">INJECT BATTERY ADC HELPER</button>
        </div>

        <div class="probe-card">
          <strong>DC / BLDC Motor Deadband Finder</strong>
          <div class="mono-dim" style="margin:4px 0 10px">Generates a non-blocking PWM ramp to measure exact breakaway duty cycle where stiction is overcome.</div>
          <div class="placed-pins">
            <label class="pin-chip-edit"><span>PWM PIN</span><input id="cal-db-pin" type="number" value="25" /></label>
            <label class="pin-chip-edit"><span>STEP MS</span><input id="cal-db-ms" type="number" value="250" step="50" /></label>
          </div>
          <button id="btn-inject-deadband" class="btn btn-verify" style="margin-top:10px">INJECT DEADBAND RAMP</button>
        </div>
      </div>
    `;
  }

  private bindEvents() {
    this.root.querySelectorAll("[data-ctab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.activeTab = (btn as HTMLElement).dataset.ctab as typeof this.activeTab;
        this.render();
      });
    });

    this.root.querySelectorAll("[data-add-part]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = (btn as HTMLElement).dataset.addPart;
        if (id) this.addPart(id);
      });
    });

    this.root.querySelectorAll(".btn-rm-part").forEach((btn) => {
      btn.addEventListener("click", () => {
        const uid = (btn as HTMLElement).dataset.uid;
        this.placed = this.placed.filter((p) => p.uid !== uid);
        this.render();
      });
    });

    this.root.querySelectorAll<HTMLInputElement>(".pin-chip-edit input[data-uid]").forEach((inp) => {
      inp.addEventListener("change", () => {
        const item = this.placed.find((p) => p.uid === inp.dataset.uid);
        if (item && inp.dataset.sig) {
          item.pins[inp.dataset.sig] = inp.value;
          this.render();
        }
      });
    });

    this.root.querySelectorAll<HTMLInputElement>(".pin-chip-edit input[data-i2c-uid]").forEach((inp) => {
      inp.addEventListener("change", () => {
        const item = this.placed.find((p) => p.uid === inp.dataset.i2cUid);
        if (item) {
          item.i2cAddr = inp.value.trim();
          this.render();
        }
      });
    });

    this.root.querySelector<HTMLSelectElement>("#sel-composer-preset")?.addEventListener("change", (e) => {
      const sel = e.currentTarget as HTMLSelectElement;
      const preset = COMPOSER_STACK_PRESETS.find((p) => p.id === sel.value);
      if (!preset) return;
      this.placed = [];
      for (const id of preset.partIds) this.addPart(id);
      const autoRes = autoResolveComposerConflicts(this.placed, this.boardId);
      this.placed = autoRes.placed;
      this.render();
      this.onToast(`Loaded preset: ${preset.label}`, "ok");
    });

    this.root.querySelector("#btn-composer-autofix")?.addEventListener("click", () => {
      const res = autoResolveComposerConflicts(this.placed, this.boardId);
      this.placed = res.placed;
      this.render();
      this.onToast(
        res.fixedCount > 0 ? `Auto-resolved ${res.fixedCount} wiring/I2C conflict(s)` : "No auto-resolvable conflicts found",
        res.fixedCount > 0 ? "ok" : "info"
      );
    });

    this.root.querySelector("#btn-composer-save")?.addEventListener("click", () => {
      try {
        localStorage.setItem(STORAGE_KEY_CUSTOM_STACK, JSON.stringify(this.placed));
        this.onToast(`Saved stack (${this.placed.length} modules)`, "ok");
      } catch {
        this.onToast("Browser storage unavailable", "err");
      }
    });

    this.root.querySelector("#btn-composer-load")?.addEventListener("click", () => {
      try {
        const raw = localStorage.getItem(STORAGE_KEY_CUSTOM_STACK);
        if (!raw) { this.onToast("No saved custom stack found", "info"); return; }
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          this.placed = parsed;
          this.render();
          this.onToast(`Loaded saved stack (${this.placed.length} modules)`, "ok");
        }
      } catch {
        this.onToast("Failed to load saved stack", "err");
      }
    });

    this.root.querySelector("#btn-composer-bom-md")?.addEventListener("click", async () => {
      const md = generateComposerBomMarkdown(this.placed, this.boardId);
      try {
        await navigator.clipboard.writeText(md);
        this.onToast("Copied Markdown BOM table to clipboard", "ok");
      } catch {
        this.onToast("Clipboard unavailable", "err");
      }
    });

    this.root.querySelector("#btn-composer-bom-csv")?.addEventListener("click", () => {
      const csv = generateComposerBomCsv(this.placed, this.boardId);
      const blob = new Blob([csv], { type: "text/csv" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `astro_bom_${this.boardId}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      this.onToast("Exported BOM (.csv)", "ok");
    });

    this.root.querySelector("#btn-composer-clear")?.addEventListener("click", () => {
      this.placed = [];
      this.render();
    });

    this.root.querySelector("#btn-composer-gen")?.addEventListener("click", () => {
      if (this.placed.length === 0) {
        this.onToast("Add at least one module first", "info");
        return;
      }
      const code = generateComposerSketch(this.placed, this.boardId);
      this.onInjectCode(code, true);
      this.onToast("Generated full wired firmware sketch", "ok");
    });

    this.root.querySelector("#btn-load-i2c-scanner")?.addEventListener("click", () => {
      this.onInjectCode(I2C_SCANNER_SKETCH, true);
      this.onToast("Loaded 1-Click I2C Bus Scanner into Editor", "ok");
    });

    const minSl = this.root.querySelector<HTMLInputElement>("#cal-min");
    const maxSl = this.root.querySelector<HTMLInputElement>("#cal-max");
    minSl?.addEventListener("input", () => {
      const val = parseInt(minSl.value, 10);
      if (Number.isFinite(val)) this.servoMinUs = val;
      const v = this.root.querySelector("#cal-min-val");
      if (v) v.textContent = String(this.servoMinUs);
    });
    maxSl?.addEventListener("input", () => {
      const val = parseInt(maxSl.value, 10);
      if (Number.isFinite(val)) this.servoMaxUs = val;
      const v = this.root.querySelector("#cal-max-val");
      if (v) v.textContent = String(this.servoMaxUs);
    });

    this.root.querySelector("#btn-inject-servo-cal")?.addEventListener("click", () => {
      const minUs = Math.min(this.servoMinUs, this.servoMaxUs - 10);
      const maxUs = Math.max(this.servoMaxUs, minUs + 10);
      const snippet = `\n// ASTRO Calibrated Servo/ESC PWM Endpoints\nconstexpr int SERVO_MIN_US = ${minUs};\nconstexpr int SERVO_MAX_US = ${maxUs};\n`;
      this.onInjectCode(snippet, false);
      this.onToast("Injected Servo/ESC calibration constants", "ok");
    });

    this.root.querySelector("#btn-inject-imu-cal")?.addEventListener("click", () => {
      const rawGx = parseFloat((this.root.querySelector("#cal-gx") as HTMLInputElement)?.value || "0");
      const rawGy = parseFloat((this.root.querySelector("#cal-gy") as HTMLInputElement)?.value || "0");
      const rawGz = parseFloat((this.root.querySelector("#cal-gz") as HTMLInputElement)?.value || "0");
      const gx = Number.isFinite(rawGx) ? rawGx : 0;
      const gy = Number.isFinite(rawGy) ? rawGy : 0;
      const gz = Number.isFinite(rawGz) ? rawGz : 0;
      this.gyroBias = [gx, gy, gz];
      const snippet = `\n// ASTRO Calibrated IMU Gyro Bias (rad/s)\nconstexpr float IMU_GYRO_BIAS[3] = { ${gx.toFixed(4)}f, ${gy.toFixed(4)}f, ${gz.toFixed(4)}f };\n`;
      this.onInjectCode(snippet, false);
      this.onToast("Injected IMU gyro bias array", "ok");
    });

    this.root.querySelector("#btn-inject-adc-cal")?.addEventListener("click", () => {
      const vref = parseFloat((this.root.querySelector("#cal-adc-vref") as HTMLInputElement)?.value || "3.3") || 3.3;
      const scale = parseFloat((this.root.querySelector("#cal-adc-scale") as HTMLInputElement)?.value || "5.7") || 5.7;
      this.adcCalRefV = vref;
      this.adcCalScale = scale;
      const snippet = `\n// ASTRO Calibrated Battery Voltage Helper (Vref=${vref.toFixed(2)}V, Divider Scale=${scale.toFixed(2)}x)\nfloat readBatteryVolts(int adcPin) {\n  return (analogRead(adcPin) / 4095.0f) * ${vref.toFixed(2)}f * ${scale.toFixed(2)}f;\n}\n`;
      this.onInjectCode(snippet, false);
      this.onToast("Injected calibrated readBatteryVolts() helper", "ok");
    });

    this.root.querySelector("#btn-inject-deadband")?.addEventListener("click", () => {
      const pin = parseInt((this.root.querySelector("#cal-db-pin") as HTMLInputElement)?.value || "25", 10) || 25;
      const stepMs = parseInt((this.root.querySelector("#cal-db-ms") as HTMLInputElement)?.value || "250", 10) || 250;
      const snippet = `\n// ASTRO Non-Blocking Motor Deadband Ramp (PWM Pin ${pin})\nvoid stepDeadbandTest() {\n  static uint32_t lastMs = 0;\n  static int duty = 0;\n  if (millis() - lastMs < ${stepMs}UL) return;\n  lastMs = millis();\n  analogWrite(${pin}, duty);\n  Serial.printf("[DEADBAND] PWM=%d (%.1f%%)\n", duty, (duty / 255.0f) * 100.0f);\n  duty = (duty >= 160) ? 0 : duty + 4;\n}\n`;
      this.onInjectCode(snippet, false);
      this.onToast("Injected non-blocking motor deadband ramp", "ok");
    });

    const palSearch = this.root.querySelector("#comp-palette-search") as HTMLInputElement | null;
    palSearch?.addEventListener("input", () => {
      const q = palSearch.value.trim().toLowerCase();
      this.root.querySelectorAll<HTMLElement>("#comp-add-list .composer-add-btn").forEach((btn) => {
        const hay = btn.dataset.psearch || "";
        btn.style.display = !q || hay.includes(q) ? "" : "none";
      });
    });
  }
}
