import { renderPartIllustration, renderWireHarnessSvg } from "./part_visuals";
import {
  RESISTOR_DIGIT_COLORS,
  RESISTOR_MULT_COLORS,
  I2C_ADDRESS_REGISTRY,
  MCU_PINOUT_DB,
  decode4BandResistor,
  decodeSmdResistorCode,
  computeRcFilter,
  computePcbTraceWidth,
  computeMosfetThermal,
  computeDiffDriveKinematics,
  computeSolarOffGridSizing,
  computeAdcQuantization,
  computeLdoVsBuck,
  compute555Astable,
  computeBuckInductor,
  computeUartBaudError,
  computeSpiTransfer,
  computeDecouplingCap,
  computeNtcThermistor,
  checkI2cAddressList,
  lookupI2cRegistry,
} from "./parts_calc";

export interface HardwarePart {
  id: string;
  name: string;
  category: "MOTOR" | "IMU" | "SENSOR" | "ACTUATOR" | "COMMS" | "POWER" | "DISPLAY";
  bus: string;
  voltage: string;
  library: string;
  description?: string;
  caution: string;
  wiring: {
    esp32: [string, string][];
    uno: [string, string][];
    teensy41: [string, string][];
  };
  code: string;
}

const PARTS: HardwarePart[] = [
  {
    id: "bldc-foc",
    name: "BLDC 3-Phase Driver (SimpleFOC)",
    category: "MOTOR",
    bus: "3× PWM + EN",
    voltage: "12–24V Power · 3.3/5V Logic",
    library: "Simple FOC",
    caution: "Always share GND between MCU and motor driver. Never power BLDC phases from USB 5V.",
    wiring: {
      esp32: [["IN_A", "GPIO 25"], ["IN_B", "GPIO 26"], ["IN_C", "GPIO 27"], ["EN", "GPIO 14"], ["GND", "GND"]],
      uno: [["IN_A", "D9 (PWM)"], ["IN_B", "D10 (PWM)"], ["IN_C", "D11 (PWM)"], ["EN", "D8"], ["GND", "GND"]],
      teensy41: [["IN_A", "Pin 2 (PWM)"], ["IN_B", "Pin 3 (PWM)"], ["IN_C", "Pin 4 (PWM)"], ["EN", "Pin 5"], ["GND", "GND"]],
    },
    code: `// ASTRO Driver — BLDC 3-Phase SimpleFOC Setup
#include <SimpleFOC.h>

BLDCMotor motor = BLDCMotor(7); // 7 pole pairs
BLDCDriver3PWM driver = BLDCDriver3PWM(25, 26, 27, 14);

void initBldcDriver() {
  driver.voltage_power_supply = 12.0f;
  driver.init();
  motor.linkDriver(&driver);
  motor.voltage_limit = 4.0f;
  motor.controller = MotionControlType::velocity_openloop;
  motor.init();
}
`,
  },
  {
    id: "vesc-can",
    name: "VESC / ODrive High-Power BLDC",
    category: "MOTOR",
    bus: "CAN Bus / UART",
    voltage: "12–48V Pack · 3.3V Logic",
    library: "CAN / VescUart",
    caution: "Use a CAN transceiver (TJA1051/SN65HVD230) and 120 Ω termination at both bus ends.",
    wiring: {
      esp32: [["TX", "GPIO 17 (TX2)"], ["RX", "GPIO 16 (RX2)"], ["CANH", "TWAI TX/RX"], ["GND", "GND"]],
      uno: [["TX", "D11 (SoftTX)"], ["RX", "D10 (SoftRX)"], ["GND", "GND"]],
      teensy41: [["CANH/L", "Pin 22/23 (CAN1)"], ["TX", "Pin 1 (TX1)"], ["RX", "Pin 0 (RX1)"], ["GND", "GND"]],
    },
    code: `// ASTRO Driver — VESC / ODrive CAN Current Setpoint
#include <CAN.h>

void setVescCurrent(uint8_t vescId, float amps) {
  int32_t mA = (int32_t)(amps * 1000.0f);
  CAN.beginExtendedPacket((0x01 << 8) | vescId);
  CAN.write((mA >> 24) & 0xFF); CAN.write((mA >> 16) & 0xFF);
  CAN.write((mA >> 8) & 0xFF);  CAN.write(mA & 0xFF);
  CAN.endPacket();
}
`,
  },
  {
    id: "tmc2209",
    name: "TMC2209 Silent Stepper Driver",
    category: "MOTOR",
    bus: "STEP/DIR + UART",
    voltage: "VM: 12–24V · VIO: 3.3/5V",
    library: "AccelStepper / TMCStepper",
    caution: "NEVER disconnect a stepper motor while VM power is ON — instant driver IC burnout!",
    wiring: {
      esp32: [["STEP", "GPIO 25"], ["DIR", "GPIO 26"], ["EN", "GPIO 27"], ["PDN_UART", "GPIO 17"], ["VIO", "3.3V"]],
      uno: [["STEP", "D3"], ["DIR", "D4"], ["EN", "D5"], ["VIO", "5V"], ["GND", "GND"]],
      teensy41: [["STEP", "Pin 2"], ["DIR", "Pin 3"], ["EN", "Pin 4"], ["PDN_UART", "Pin 1"], ["VIO", "3.3V"]],
    },
    code: `// ASTRO Driver — TMC2209 Non-Blocking AccelStepper
#include <AccelStepper.h>

AccelStepper stepper(AccelStepper::DRIVER, 25, 26); // STEP=25, DIR=26

void initStepper() {
  stepper.setMaxSpeed(3200);
  stepper.setAcceleration(1600);
  stepper.moveTo(1600); // 1 rev at 1/8 microstep
}
`,
  },
  {
    id: "tb6612",
    name: "TB6612FNG Dual DC H-Bridge",
    category: "MOTOR",
    bus: "PWM + 2× DIR",
    voltage: "VM: 4.5–13.5V · VCC: 3.3/5V",
    library: "Built-in Arduino",
    caution: "Pull STBY pin HIGH to enable outputs. Much cooler & more efficient than L298N.",
    wiring: {
      esp32: [["PWMA", "GPIO 25"], ["AIN1", "GPIO 26"], ["AIN2", "GPIO 27"], ["STBY", "GPIO 14"], ["VCC", "3.3V"]],
      uno: [["PWMA", "D5 (PWM)"], ["AIN1", "D7"], ["AIN2", "D8"], ["STBY", "D4"], ["VCC", "5V"]],
      teensy41: [["PWMA", "Pin 2"], ["AIN1", "Pin 3"], ["AIN2", "Pin 4"], ["STBY", "Pin 5"], ["VCC", "3.3V"]],
    },
    code: `// ASTRO Driver — TB6612FNG Dual H-Bridge Control
void setMotorSpeed(int pwmPin, int in1, int in2, int speed255) {
  digitalWrite(in1, speed255 >= 0 ? HIGH : LOW);
  digitalWrite(in2, speed255 < 0 ? HIGH : LOW);
  analogWrite(pwmPin, constrain(abs(speed255), 0, 255));
}
`,
  },
  {
    id: "mpu6050",
    name: "MPU6050 6-DoF IMU (Accel + Gyro)",
    category: "IMU",
    bus: "I2C (0x68)",
    voltage: "3.3V–5V (onboard LDO)",
    library: "Adafruit MPU6050",
    caution: "Set I2C clock to 400 kHz for 500 Hz+ attitude loops. Mount flat near center of mass.",
    wiring: {
      esp32: [["VCC", "3.3V"], ["GND", "GND"], ["SDA", "GPIO 21"], ["SCL", "GPIO 22"], ["INT", "GPIO 19"]],
      uno: [["VCC", "5V"], ["GND", "GND"], ["SDA", "A4"], ["SCL", "A5"], ["INT", "D2 (INT0)"]],
      teensy41: [["VCC", "3.3V"], ["GND", "GND"], ["SDA", "Pin 18"], ["SCL", "Pin 19"], ["INT", "Pin 6"]],
    },
    code: `// ASTRO Driver — MPU6050 6-DoF IMU Telemetry
#include <Adafruit_MPU6050.h>
#include <Adafruit_Sensor.h>

Adafruit_MPU6050 mpu;

void readImuAndStream() {
  sensors_event_t a, g, temp;
  mpu.getEvent(&a, &g, &temp);
  Serial.print("ax:"); Serial.print(a.acceleration.x, 3);
  Serial.print(",ay:"); Serial.print(a.acceleration.y, 3);
  Serial.print(",gz:"); Serial.println(g.gyro.z, 3);
}
`,
  },
  {
    id: "bno085",
    name: "BNO085 9-DoF Quaternion IMU",
    category: "IMU",
    bus: "I2C (0x4A) / SPI",
    voltage: "3.3V Logic",
    library: "Adafruit BNO08x",
    caution: "Hardware sensor fusion outputs drift-free quaternions directly — ideal for ASTRO 3D IMU view.",
    wiring: {
      esp32: [["VIN", "3.3V"], ["GND", "GND"], ["SDA", "GPIO 21"], ["SCL", "GPIO 22"], ["RST", "GPIO 4"]],
      uno: [["VIN", "5V"], ["GND", "GND"], ["SDA", "A4"], ["SCL", "A5"], ["RST", "D4"]],
      teensy41: [["VIN", "3.3V"], ["GND", "GND"], ["SDA", "Pin 18"], ["SCL", "Pin 19"], ["RST", "Pin 7"]],
    },
    code: `// ASTRO Driver — BNO085 Hardware Quaternion Fusion
#include <Adafruit_BNO08x.h>

Adafruit_BNO08x bno08x(-1);
sh2_SensorValue_t sensorValue;

void initBno085() {
  if (bno08x.begin_I2C()) {
    bno08x.enableReport(SH2_ROTATION_VECTOR, 5000); // 200 Hz
  }
}
`,
  },
  {
    id: "as5600",
    name: "AS5600 12-Bit Magnetic Encoder",
    category: "SENSOR",
    bus: "I2C (0x36)",
    voltage: "3.3V / 5V",
    library: "AS5600",
    caution: "Use a diametrically magnetized N35/N52 magnet centered 0.5–2.0 mm above the IC.",
    wiring: {
      esp32: [["VCC", "3.3V"], ["GND", "GND"], ["SDA", "GPIO 21"], ["SCL", "GPIO 22"]],
      uno: [["VCC", "5V"], ["GND", "GND"], ["SDA", "A4"], ["SCL", "A5"]],
      teensy41: [["VCC", "3.3V"], ["GND", "GND"], ["SDA", "Pin 18 (SDA0)"], ["SCL", "Pin 19 (SCL0)"]],
    },
    code: `// ASTRO Driver — AS5600 12-Bit Magnetic Rotary Encoder
#include <Wire.h>
#include <AS5600.h>

AS5600 as5600;

float readEncoderDeg() {
  return as5600.readAngle() * AS5600_RAW_TO_DEGREES;
}
`,
  },
  {
    id: "vl53l0x",
    name: "VL53L0X Laser ToF LiDAR (2m)",
    category: "SENSOR",
    bus: "I2C (0x29)",
    voltage: "2.8–5V (breakout LDO)",
    library: "VL53L0X",
    caution: "Use XSHUT pins to assign unique I2C addresses when chaining multiple ToF sensors.",
    wiring: {
      esp32: [["VIN", "3.3V"], ["GND", "GND"], ["SDA", "GPIO 21"], ["SCL", "GPIO 22"], ["XSHUT", "GPIO 18"]],
      uno: [["VIN", "5V"], ["GND", "GND"], ["SDA", "A4"], ["SCL", "A5"], ["XSHUT", "D6"]],
      teensy41: [["VIN", "3.3V"], ["GND", "GND"], ["SDA", "Pin 18"], ["SCL", "Pin 19"], ["XSHUT", "Pin 9"]],
    },
    code: `// ASTRO Driver — VL53L0X Time-of-Flight Laser Distance
#include <VL53L0X.h>

VL53L0X lidar;

uint16_t readLidarMm() {
  return lidar.readRangeContinuousMillimeters();
}
`,
  },
  {
    id: "hcsr04",
    name: "HC-SR04 Ultrasonic Rangefinder",
    category: "SENSOR",
    bus: "TRIG + ECHO",
    voltage: "5V (Use divider on ECHO for 3.3V MCU!)",
    library: "NewPing",
    caution: "ECHO outputs 5V! Use a 1kΩ / 2kΩ resistor divider before connecting to ESP32 or Teensy 4.1.",
    wiring: {
      esp32: [["VCC", "VIN (5V)"], ["GND", "GND"], ["TRIG", "GPIO 18"], ["ECHO", "GPIO 19 (via 3.3V div)"]],
      uno: [["VCC", "5V"], ["GND", "GND"], ["TRIG", "D9"], ["ECHO", "D10"]],
      teensy41: [["VCC", "VIN (5V)"], ["GND", "GND"], ["TRIG", "Pin 8"], ["ECHO", "Pin 9 (via 3.3V div)"]],
    },
    code: `// ASTRO Driver — Non-Blocking HC-SR04 Ultrasonic (cm)
#include <NewPing.h>

NewPing sonar(18, 19, 300); // TRIG=18, ECHO=19, Max=300cm

float readDistanceCm() {
  return sonar.ping_cm();
}
`,
  },
  {
    id: "bme280",
    name: "BME280 Barometer / Temp / Humidity",
    category: "SENSOR",
    bus: "I2C (0x76 / 0x77)",
    voltage: "3.3V Logic (LDO on breakout)",
    library: "Adafruit BME280",
    caution: "Use 0x76 (SDO→GND) or 0x77 (SDO→VCC). Great for drone altitude hold & climate telemetry.",
    wiring: {
      esp32: [["VCC", "3.3V"], ["GND", "GND"], ["SDA", "GPIO 21"], ["SCL", "GPIO 22"]],
      uno: [["VCC", "3.3V / 5V"], ["GND", "GND"], ["SDA", "A4"], ["SCL", "A5"]],
      teensy41: [["VCC", "3.3V"], ["GND", "GND"], ["SDA", "Pin 18"], ["SCL", "Pin 19"]],
    },
    code: `// ASTRO Driver — BME280 Barometric Altitude & Environment
#include <Wire.h>
#include <Adafruit_BME280.h>

Adafruit_BME280 bme;

void readBaroTelemetry() {
  float tempC = bme.readTemperature();
  float pressHpa = bme.readPressure() * 0.01f;
  float altM = bme.readAltitude(1013.25f);
  Serial.printf("temp:%.2f,hpa:%.2f,alt:%.2f\\n", tempC, pressHpa, altM);
}
`,
  },
  {
    id: "pca9685",
    name: "PCA9685 16-Ch 12-Bit Servo Driver",
    category: "ACTUATOR",
    bus: "I2C (0x40)",
    voltage: "V+: 5–6V Servo Rail · VCC: 3.3/5V",
    library: "Adafruit PWM Servo Driver Library",
    caution: "Power servos through V+ terminal using an external 5V/6V BEC — never from MCU 5V pin.",
    wiring: {
      esp32: [["VCC", "3.3V"], ["GND", "GND"], ["SDA", "GPIO 21"], ["SCL", "GPIO 22"]],
      uno: [["VCC", "5V"], ["GND", "GND"], ["SDA", "A4"], ["SCL", "A5"]],
      teensy41: [["VCC", "3.3V"], ["GND", "GND"], ["SDA", "Pin 18"], ["SCL", "Pin 19"]],
    },
    code: `// ASTRO Driver — PCA9685 16-Channel Robotic Arm / Hexapod Servos
#include <Adafruit_PWMServoDriver.h>

Adafruit_PWMServoDriver pwm = Adafruit_PWMServoDriver(0x40);

void setServoDeg(uint8_t ch, float deg) {
  uint16_t pulse = map(constrain((int)deg, 0, 180), 0, 180, 150, 600);
  pwm.setPWM(ch, 0, pulse);
}
`,
  },
  {
    id: "servo-mg996",
    name: "MG996R / DS3218 High-Torque Servo",
    category: "ACTUATOR",
    bus: "50 Hz PWM (500–2500 µs)",
    voltage: "6.0–7.4V (2–3A stall!)",
    library: "ESP32Servo",
    caution: "Stall current reaches 2.5A per servo. Add a 1000µF capacitor across the external 6V rail.",
    wiring: {
      esp32: [["SIG", "GPIO 13 (LEDC)"], ["VCC", "Ext 6V BEC"], ["GND", "Shared GND"]],
      uno: [["SIG", "D9 (Timer1)"], ["VCC", "Ext 6V BEC"], ["GND", "Shared GND"]],
      teensy41: [["SIG", "Pin 6 (PWM)"], ["VCC", "Ext 6V BEC"], ["GND", "Shared GND"]],
    },
    code: `// ASTRO Driver — High-Torque Servo via ESP32 Hardware LEDC
#include <ESP32Servo.h>

Servo jointServo;

void initJointServo() {
  jointServo.setPeriodHertz(50);
  jointServo.attach(13, 500, 2500);
  jointServo.write(90);
}
`,
  },
  {
    id: "mcp2515",
    name: "MCP2515 CAN Bus Transceiver",
    category: "COMMS",
    bus: "SPI (1 Mbps CAN)",
    voltage: "5V Transceiver (3.3V level shift on ESP32)",
    library: "CAN",
    caution: "Terminate both ends of the CANH/CANL twisted pair with 120 Ω resistors.",
    wiring: {
      esp32: [["CS", "GPIO 5"], ["SCK", "GPIO 18"], ["MOSI", "GPIO 23"], ["MISO", "GPIO 19"], ["INT", "GPIO 4"]],
      uno: [["CS", "D10"], ["SCK", "D13"], ["MOSI", "D11"], ["MISO", "D12"], ["INT", "D2"]],
      teensy41: [["CTX1", "Pin 22 (Native CAN)"], ["CRX1", "Pin 23 (Native CAN)"]],
    },
    code: `// ASTRO Driver — CAN Bus Actuator Frame TX (1 Mbps)
#include <CAN.h>

void sendCanTorque(uint32_t nodeId, float torqueNm) {
  CAN.beginPacket(nodeId);
  CAN.write((uint8_t*)&torqueNm, sizeof(float));
  CAN.endPacket();
}
`,
  },
  {
    id: "nrf24",
    name: "nRF24L01+ 2.4GHz Wireless Radio",
    category: "COMMS",
    bus: "SPI (2 Mbps)",
    voltage: "STRICTLY 3.3V (Add 10µF cap!)",
    library: "RF24",
    caution: "Solder a 10µF electrolytic capacitor directly across VCC/GND on the radio module to prevent TX dropouts.",
    wiring: {
      esp32: [["VCC", "3.3V + 10µF"], ["CE", "GPIO 4"], ["CSN", "GPIO 5"], ["SCK", "GPIO 18"], ["MOSI", "GPIO 23"], ["MISO", "GPIO 19"]],
      uno: [["VCC", "3.3V + 10µF"], ["CE", "D9"], ["CSN", "D10"], ["SCK", "D13"], ["MOSI", "D11"], ["MISO", "D12"]],
      teensy41: [["VCC", "3.3V + 10µF"], ["CE", "Pin 9"], ["CSN", "Pin 10"], ["SCK", "Pin 13"], ["MOSI", "Pin 11"], ["MISO", "Pin 12"]],
    },
    code: `// ASTRO Driver — nRF24L01+ Low-Latency RC / Telemetry Struct
#include <RF24.h>

RF24 radio(4, 5); // CE=4, CSN=5
struct ControlPacket { float throttle; float steer; };

void sendRcPacket(float thr, float str) {
  ControlPacket pkt{thr, str};
  radio.write(&pkt, sizeof(pkt));
}
`,
  },
  {
    id: "espnow",
    name: "ESP-NOW Zero-Router Robot Link",
    category: "COMMS",
    bus: "2.4GHz Built-in Wi-Fi Radio",
    voltage: "Built-in ESP32 / ESP32-S3 (0 external wires)",
    library: "esp_now.h (Built-in)",
    caution: "Sub-2ms peer-to-peer latency up to 250 bytes/packet without needing a Wi-Fi router!",
    wiring: {
      esp32: [["RADIO", "Internal ESP32 RF"], ["ANT", "Onboard PCB Antenna"]],
      uno: [["NOTE", "Requires ESP32 / ESP32-S3"]],
      teensy41: [["NOTE", "Bridge via ESP32 UART"]],
    },
    code: `// ASTRO Driver — ESP-NOW Sub-2ms Peer-to-Peer Robot Telemetry
#include <WiFi.h>
#include <esp_now.h>

struct TelemetryPacket { float angle; float rpm; float volts; };

void initEspNow() {
  WiFi.mode(WIFI_STA);
  esp_now_init();
}
`,
  },
  {
    id: "ina226",
    name: "INA226 36V/20A Power & Current Monitor",
    category: "POWER",
    bus: "I2C (0x40)",
    voltage: "VBUS: 0–36V · VCC: 3.3/5V",
    library: "INA226_WE",
    caution: "Place the shunt resistor on the high side (between LiPo+ and motor driver V+) for accurate pack current.",
    wiring: {
      esp32: [["VCC", "3.3V"], ["GND", "GND"], ["SDA", "GPIO 21"], ["SCL", "GPIO 22"], ["VBUS", "LiPo +"]],
      uno: [["VCC", "5V"], ["GND", "GND"], ["SDA", "A4"], ["SCL", "A5"], ["VBUS", "LiPo +"]],
      teensy41: [["VCC", "3.3V"], ["GND", "GND"], ["SDA", "Pin 18"], ["SCL", "Pin 19"], ["VBUS", "LiPo +"]],
    },
    code: `// ASTRO Driver — INA226 Pack Voltage & Motor Current Telemetry
#include <Wire.h>
#include <INA226_WE.h>

INA226_WE ina226(0x40);

void streamBatteryTelemetry() {
  Serial.print("volts:"); Serial.print(ina226.getBusVoltage_V(), 2);
  Serial.print(",amps:"); Serial.println(ina226.getCurrent_mA() * 0.001f, 2);
}
`,
  },
  {
    id: "ina219",
    name: "INA219 26V/3.2A High-Side Power Monitor",
    category: "POWER",
    bus: "I2C (0x40–0x45)",
    voltage: "VBUS: 0–26V · VCC: 3.3/5V",
    library: "Adafruit INA219",
    caution: "Address jumpers A0/A1 change I2C address (0x40/0x41/0x44/0x45) to avoid PCA9685 conflict.",
    wiring: {
      esp32: [["VCC", "3.3V"], ["GND", "GND"], ["SDA", "GPIO 21"], ["SCL", "GPIO 22"], ["VIN+", "LiPo +"]],
      uno: [["VCC", "5V"], ["GND", "GND"], ["SDA", "A4"], ["SCL", "A5"], ["VIN+", "LiPo +"]],
      teensy41: [["VCC", "3.3V"], ["GND", "GND"], ["SDA", "Pin 18"], ["SCL", "Pin 19"], ["VIN+", "LiPo +"]],
    },
    code: `// ASTRO Driver — INA219 Bus Voltage & Shunt Current Telemetry
#include <Wire.h>
#include <Adafruit_INA219.h>

Adafruit_INA219 ina219(0x40);

void streamIna219() {
  float busV = ina219.getBusVoltage_V();
  float currMa = ina219.getCurrent_mA();
  Serial.printf("volts:%.2f,ma:%.1f\\n", busV, currMa);
}
`,
  },
  {
    id: "lm2596",
    name: "LM2596 3A DC-DC Buck Converter BEC",
    category: "POWER",
    bus: "DC-DC Step-Down Rail",
    voltage: "IN: 4.5–40V · OUT: 3.3V / 5V / 6V",
    library: "Hardware Power Rail",
    caution: "ALWAYS dial the trimmer pot with a multimeter BEFORE connecting ESP32 or servos to OUT+!",
    wiring: {
      esp32: [["IN+", "LiPo 3S/4S +"], ["IN-", "LiPo GND"], ["OUT+", "5V Rail / VIN"], ["OUT-", "Shared GND"]],
      uno: [["IN+", "LiPo 2S/3S +"], ["IN-", "LiPo GND"], ["OUT+", "5V Rail / Servos"], ["OUT-", "Shared GND"]],
      teensy41: [["IN+", "LiPo 3S/4S +"], ["IN-", "LiPo GND"], ["OUT+", "5V Rail / VIN"], ["OUT-", "Shared GND"]],
    },
    code: `// ASTRO Power Rail Note — LM2596 3A Buck Converter BEC
// Set Vout = 5.0V (or 6.0V for MG996R servos) before powering MCU.
// Tie OUT- directly to MCU GND for clean PWM & I2C reference.
constexpr float BEC_TARGET_V = 5.0f;
`,
  },
  {
    id: "ssd1306",
    name: "SSD1306 128×64 I2C OLED Display",
    category: "DISPLAY",
    bus: "I2C (0x3C)",
    voltage: "3.3V / 5V",
    library: "Adafruit SSD1306",
    caution: "Avoid calling display.display() inside a 1 kHz PID loop — refresh OLED at 10–15 Hz on a timer.",
    wiring: {
      esp32: [["VCC", "3.3V"], ["GND", "GND"], ["SDA", "GPIO 21"], ["SCL", "GPIO 22"]],
      uno: [["VCC", "5V"], ["GND", "GND"], ["SDA", "A4"], ["SCL", "A5"]],
      teensy41: [["VCC", "3.3V"], ["GND", "GND"], ["SDA", "Pin 18"], ["SCL", "Pin 19"]],
    },
    code: `// ASTRO Driver — 15Hz Non-Blocking OLED Robot HUD
#include <Adafruit_SSD1306.h>

Adafruit_SSD1306 oled(128, 64, &Wire, -1);

void drawRobotHud(float battV, float angleDeg) {
  oled.clearDisplay();
  oled.setTextColor(SSD1306_WHITE);
  oled.setCursor(0, 0);
  oled.printf("ASTRO  %.1fV\nANGLE: %.1f deg", battV, angleDeg);
  oled.display();
}
`,
  },
  {
    id: "ds3231",
    name: "DS3231 Precision I2C RTC (Battery Backed)",
    category: "SENSOR",
    voltage: "3.3V – 5V + CR2032",
    bus: "I2C (0x68)",
    library: "RTClib",
    description: "Temperature-compensated ±2 ppm Real-Time Clock with coin-cell backup. Eliminates greenhouse/IoT schedule drift across ESP32/Arduino reboots & power outages.",
    caution: "Shares I2C address 0x68 with MPU6050 (pull MPU6050 AD0 HIGH -> 0x69 if both share one bus). Use CR2032 (remove charging resistor R4 on cheap ZS-042 modules!).",
    wiring: {
      esp32: [["VCC", "3.3V"], ["GND", "GND"], ["SDA", "GPIO 21"], ["SCL", "GPIO 22"], ["SQW", "GPIO 4 (Optional Alarm)"]],
      uno: [["VCC", "5V"], ["GND", "GND"], ["SDA", "A4"], ["SCL", "A5"], ["SQW", "D2 (INT0)"]],
      teensy41: [["VCC", "3.3V"], ["GND", "GND"], ["SDA", "Pin 18"], ["SCL", "Pin 19"], ["SQW", "Pin 2"]],
    },
    code: `// ASTRO Driver — DS3231 Reboot-Proof 24/7 Greenhouse / Field Scheduler
#include <Wire.h>
#include <RTClib.h>

RTC_DS3231 rtc;
uint32_t lastCheckEpoch = 0;

void setupRtc() {
  Wire.begin();
  if (!rtc.begin()) { Serial.println("[ERR] DS3231 not found at 0x68"); return; }
  if (rtc.lostPower()) rtc.adjust(DateTime(F(__DATE__), F(__TIME__)));
}

bool isHourlyCheckDue() {
  uint32_t now = rtc.now().unixtime();
  if (now - lastCheckEpoch >= 3600UL) { lastCheckEpoch = now; return true; }
  return false;
}
`,
  },
  {
    id: "max485",
    name: "MAX485 RS-485 / Modbus RTU Transceiver",
    category: "COMMS",
    voltage: "5V (or SP3485 3.3V)",
    bus: "UART + DE/RE",
    library: "ModbusMaster",
    description: "Differential half-duplex industrial bus up to 1200 m, immune to motor/inverter EMI. Ideal for industrial soil/EC sensors, VFDs, and multi-node greenhouses.",
    caution: "Place a 120 Ω termination resistor ONLY at the two physical ends of the A/B twisted pair. Tie DE+RE together to one GPIO and call Serial.flush() before switching back to RX.",
    wiring: {
      esp32: [["VCC", "3.3V (SP3485)"], ["GND", "GND"], ["RO", "GPIO 16 (RX2)"], ["DI", "GPIO 17 (TX2)"], ["DE/RE", "GPIO 4"]],
      uno: [["VCC", "5V"], ["GND", "GND"], ["RO", "D8 (RX)"], ["DI", "D9 (TX)"], ["DE/RE", "D4"]],
      teensy41: [["VCC", "3.3V (SP3485)"], ["GND", "GND"], ["RO", "Pin 7 (RX2)"], ["DI", "Pin 8 (TX2)"], ["DE/RE", "Pin 6"]],
    },
    code: `// ASTRO Driver — MAX485 / Modbus RTU Half-Duplex Frame TX/RX
constexpr int RS485_DIR_PIN = 4;

void sendRs485Frame(HardwareSerial& bus, const uint8_t* buf, size_t len) {
  digitalWrite(RS485_DIR_PIN, HIGH); // Enable TX driver
  delayMicroseconds(50);
  bus.write(buf, len);
  bus.flush(); // Wait until last stop-bit leaves UART!
  digitalWrite(RS485_DIR_PIN, LOW);  // Return to RX mode
}
`,
  },
  {
    id: "soil_cap",
    name: "Capacitive Soil Moisture Sensor v1.2",
    category: "SENSOR",
    voltage: "3.3V – 5V",
    bus: "Analog ADC1",
    library: "Built-in ADC",
    description: "Corrosion-free capacitive soil moisture probe for automated irrigation and greenhouses. Unlike resistive forks, it will not dissolve by electrolysis.",
    caution: "On ESP32, ALWAYS connect AOUT to an ADC1 pin (GPIO 32–39) — ADC2 fails whenever Wi-Fi is active! Waterproof the top SMD PCB edge with conformal coating or epoxy.",
    wiring: {
      esp32: [["VCC", "3.3V"], ["GND", "GND"], ["AOUT", "GPIO 34 (ADC1)"]],
      uno: [["VCC", "5V"], ["GND", "GND"], ["AOUT", "A0"]],
      teensy41: [["VCC", "3.3V"], ["GND", "GND"], ["AOUT", "Pin 14 (A0)"]],
    },
    code: `// ASTRO Driver — Calibrated Capacitive Soil Moisture (Median Filtered)
constexpr int SOIL_PIN = 34; // ESP32 ADC1 (Wi-Fi safe)
constexpr int SOIL_DRY_ADC = 3100;
constexpr int SOIL_WET_ADC = 1350;

float readSoilMoisturePct() {
  int raw = analogRead(SOIL_PIN);
  float pct = 100.0f * (float)(SOIL_DRY_ADC - raw) / (float)(SOIL_DRY_ADC - SOIL_WET_ADC);
  return constrain(pct, 0.0f, 100.0f);
}
`,
  },
  {
    id: "ssr_relay",
    name: "Optocoupled Relay / SSR Pump & Heater Driver",
    category: "ACTUATOR",
    voltage: "3.3V/5V Logic · 10A AC/DC",
    bus: "Isolated GPIO",
    library: "Built-in GPIO",
    description: "Galvanically isolated optocoupler relay or Solid-State Relay for safely switching greenhouse pumps, fans, solenoids, and heaters without resetting the MCU.",
    caution: "NEVER power mechanical relay coils from the ESP32 3V3 pin — inductive kickback causes instant Brownout/I2C hangs. Add a 1N4007 flyback diode across DC pumps/solenoids or an RC snubber on AC loads.",
    wiring: {
      esp32: [["VCC", "5V External"], ["GND", "Shared GND"], ["IN", "GPIO 27 (Non-Strapping)"]],
      uno: [["VCC", "5V External"], ["GND", "Shared GND"], ["IN", "D7"]],
      teensy41: [["VCC", "5V External"], ["GND", "Shared GND"], ["IN", "Pin 5"]],
    },
    code: `// ASTRO Driver — Failsafe Pump Relay with Max Runtime Interlock
constexpr int PUMP_RELAY_PIN = 27;
constexpr uint32_t MAX_PUMP_ON_MS = 120000UL; // 2-min flood safety cutoff
uint32_t pumpStartMs = 0;
bool pumpActive = false;

void setPump(bool on) {
  pumpActive = on;
  if (on) pumpStartMs = millis();
  digitalWrite(PUMP_RELAY_PIN, on ? HIGH : LOW);
}

void enforcePumpSafety() {
  if (pumpActive && (uint32_t)(millis() - pumpStartMs) >= MAX_PUMP_ON_MS) setPump(false);
}
`,
  },
  {
    id: "sd_spi",
    name: "MicroSD SPI Blackbox Data Logger",
    category: "COMMS",
    voltage: "3.3V – 5V",
    bus: "SPI (CS/MOSI/MISO/SCK)",
    library: "SD (Built-in)",
    description: "Persistent CSV telemetry & crash blackbox recorder for offline greenhouses, drones, and field robots when Wi-Fi is unavailable.",
    caution: "SD cards draw up to 100–200 mA bursts during write commits — add a 100 µF cap on VCC and ALWAYS call file.flush()/close() to avoid FAT32 corruption on power loss.",
    wiring: {
      esp32: [["VCC", "3.3V/5V"], ["GND", "GND"], ["CS", "GPIO 5"], ["SCK", "GPIO 18"], ["MOSI", "GPIO 23"], ["MISO", "GPIO 19"]],
      uno: [["VCC", "5V"], ["GND", "GND"], ["CS", "D10"], ["SCK", "D13"], ["MOSI", "D11"], ["MISO", "D12"]],
      teensy41: [["SD", "Built-in SDIO Slot (BUILTIN_SDCARD)"], ["GND", "GND"]],
    },
    code: `// ASTRO Driver — Power-Loss-Safe MicroSD CSV Blackbox Logger
#include <SPI.h>
#include <SD.h>

constexpr int SD_CS_PIN = 5;

bool logTelemetryRow(uint32_t epoch, float tempC, float humPct) {
  File f = SD.open("/astro_log.csv", FILE_APPEND);
  if (!f) return false;
  f.printf("%lu,%.2f,%.2f\n", (unsigned long)epoch, tempC, humPct);
  f.flush();
  f.close();
  return true;
}
`,
  },
  {
    id: "ads1115",
    name: "ADS1115 16-Bit 4-Ch I2C ADC",
    category: "SENSOR",
    bus: "I2C (0x48–0x4B)",
    voltage: "2.0–5.5V",
    library: "Adafruit_ADS1X15",
    caution: "Never exceed VDD + 0.3V on AIN0-AIN3. Use GAIN_ONE (±4.096V) or GAIN_TWOTHIRDS (±6.144V) depending on VDD.",
    wiring: {
      esp32: [["VDD", "3.3V"], ["GND", "GND"], ["SDA", "GPIO 21"], ["SCL", "GPIO 22"], ["ADDR", "GND (0x48)"]],
      uno: [["VDD", "5V"], ["GND", "GND"], ["SDA", "A4"], ["SCL", "A5"], ["ADDR", "GND (0x48)"]],
      teensy41: [["VDD", "3.3V"], ["GND", "GND"], ["SDA", "Pin 18"], ["SCL", "Pin 19"], ["ADDR", "GND (0x48)"]],
    },
    code: `// ASTRO Driver — ADS1115 16-Bit Precision ADC
#include <Wire.h>
#include <Adafruit_ADS1X15.h>

Adafruit_ADS1115 ads;

void initAds1115() {
  Wire.begin();
  ads.setGain(GAIN_ONE);
  if (!ads.begin(0x48)) Serial.println("ADS1115 not found");
}

float readAdsVolts(uint8_t ch) {
  return ads.computeVolts(ads.readADC_SingleEnded(ch));
}
`,
  },
  {
    id: "tca9548a",
    name: "TCA9548A 8-Ch I2C Multiplexer",
    category: "COMMS",
    bus: "I2C (0x70–0x77)",
    voltage: "1.65–5.5V",
    library: "Wire (Built-in)",
    caution: "Select only one channel at a time when multiple sensors share an identical fixed address (e.g. 4x VL53L0X @ 0x29).",
    wiring: {
      esp32: [["VIN", "3.3V"], ["GND", "GND"], ["SDA", "GPIO 21"], ["SCL", "GPIO 22"], ["RST", "3.3V"]],
      uno: [["VIN", "5V"], ["GND", "GND"], ["SDA", "A4"], ["SCL", "A5"], ["RST", "5V"]],
      teensy41: [["VIN", "3.3V"], ["GND", "GND"], ["SDA", "Pin 18"], ["SCL", "Pin 19"], ["RST", "3.3V"]],
    },
    code: `// ASTRO Driver — TCA9548A 8-Channel I2C Multiplexer
#include <Wire.h>

constexpr uint8_t TCA_ADDR = 0x70;

void tcaSelect(uint8_t channel) {
  if (channel > 7) return;
  Wire.beginTransmission(TCA_ADDR);
  Wire.write(1 << channel);
  Wire.endTransmission();
}
`,
  },
  {
    id: "hx711",
    name: "HX711 24-Bit Load Cell Amplifier",
    category: "SENSOR",
    bus: "2-Wire Serial (DT/SCK)",
    voltage: "2.7–5.5V",
    library: "HX711 (bogde)",
    caution: "Keep SCK LOW for <60 µs; holding SCK HIGH >60 µs puts HX711 into power-down sleep. Shield bridge wires from motor EMI.",
    wiring: {
      esp32: [["VCC", "3.3V"], ["GND", "GND"], ["DT", "GPIO 16"], ["SCK", "GPIO 17"]],
      uno: [["VCC", "5V"], ["GND", "GND"], ["DT", "D2"], ["SCK", "D3"]],
      teensy41: [["VCC", "3.3V"], ["GND", "GND"], ["DT", "Pin 6"], ["SCK", "Pin 7"]],
    },
    code: `// ASTRO Driver — HX711 24-Bit Force / Weight Load Cell
#include <HX711.h>

HX711 scale;

void initLoadCell() {
  scale.begin(16, 17);
  scale.set_scale(420.0f);
  scale.tare();
}

float readGrams() {
  return scale.is_ready() ? scale.get_units(3) : NAN;
}
`,
  },
  {
    id: "gps-neo6m",
    name: "NEO-6M / M8N GNSS GPS Receiver",
    category: "SENSOR",
    bus: "UART (9600 baud NMEA)",
    voltage: "3.3–5V VIN · 3.3V UART",
    library: "TinyGPSPlus",
    caution: "Requires clear sky view for first cold-start satellite fix (30–90s). Always cross TX->RX and RX->TX.",
    wiring: {
      esp32: [["VCC", "3.3V/5V"], ["GND", "GND"], ["TX", "GPIO 16 (RX2)"], ["RX", "GPIO 17 (TX2)"]],
      uno: [["VCC", "5V"], ["GND", "GND"], ["TX", "D4 (SoftRX)"], ["RX", "D3 (SoftTX)"]],
      teensy41: [["VCC", "3.3V"], ["GND", "GND"], ["TX", "Pin 0 (RX1)"], ["RX", "Pin 1 (TX1)"]],
    },
    code: `// ASTRO Driver — NEO-6M GNSS UART Parser
#include <TinyGPSPlus.h>

TinyGPSPlus gps;

void initGps() {
  Serial2.begin(9600, SERIAL_8N1, 16, 17);
}

void pollGps() {
  while (Serial2.available()) gps.encode(Serial2.read());
  if (gps.location.isUpdated()) {
    Serial.printf("GPS %.6f, %.6f sats=%lu\n", gps.location.lat(), gps.location.lng(), gps.satellites.value());
  }
}
`,
  },
  {
    id: "lora-sx1278",
    name: "SX1278 / RFM95 LoRa Long-Range",
    category: "COMMS",
    bus: "SPI (433 / 915 MHz)",
    voltage: "3.3V STRICT (120 mA TX)",
    library: "LoRa (sandeepmistry)",
    caution: "NEVER transmit without an antenna attached — reflected RF power destroys the PA output stage!",
    wiring: {
      esp32: [["3V3", "3.3V"], ["GND", "GND"], ["NSS", "GPIO 5"], ["SCK", "GPIO 18"], ["MOSI", "GPIO 23"], ["MISO", "GPIO 19"], ["RST", "GPIO 14"], ["DIO0", "GPIO 26"]],
      uno: [["3V3", "3.3V (Level Shift)"], ["GND", "GND"], ["NSS", "D10"], ["SCK", "D13"], ["MOSI", "D11"], ["MISO", "D12"], ["RST", "D9"], ["DIO0", "D2"]],
      teensy41: [["3V3", "3.3V"], ["GND", "GND"], ["NSS", "Pin 10"], ["SCK", "Pin 13"], ["MOSI", "Pin 11"], ["MISO", "Pin 12"], ["RST", "Pin 9"], ["DIO0", "Pin 2"]],
    },
    code: `// ASTRO Driver — SX1278 LoRa Telemetry Link
#include <SPI.h>
#include <LoRa.h>

void initLora() {
  LoRa.setPins(5, 14, 26);
  if (!LoRa.begin(433E6)) Serial.println("LoRa init failed");
  LoRa.setSyncWord(0xA5);
}

void sendLoraPacket(const char* msg) {
  LoRa.beginPacket();
  LoRa.print(msg);
  LoRa.endPacket();
}
`,
  },
  {
    id: "ws2812b",
    name: "WS2812B Addressable RGB Strip",
    category: "DISPLAY",
    bus: "1-Wire DIN (800 kHz)",
    voltage: "5V Power · 3.3/5V DIN",
    library: "Adafruit_NeoPixel / FastLED",
    caution: "Place a 330–470 Ω resistor in series with DIN and a 1000 µF cap across 5V/GND. Each full-white LED draws 60 mA!",
    wiring: {
      esp32: [["5V", "External 5V PSU"], ["GND", "Common GND"], ["DIN", "GPIO 16 (via 330Ω)"]],
      uno: [["5V", "External 5V PSU"], ["GND", "Common GND"], ["DIN", "D6 (via 330Ω)"]],
      teensy41: [["5V", "External 5V PSU"], ["GND", "Common GND"], ["DIN", "Pin 6 (via 330Ω)"]],
    },
    code: `// ASTRO Driver — WS2812B Status & Telemetry LED Strip
#include <Adafruit_NeoPixel.h>

constexpr int LED_PIN = 16;
constexpr int LED_COUNT = 8;
Adafruit_NeoPixel strip(LED_COUNT, LED_PIN, NEO_GRB + NEO_KHZ800);

void initStatusStrip() {
  strip.begin();
  strip.setBrightness(64);
  strip.fill(strip.Color(0, 180, 255));
  strip.show();
}
`,
  },
];

const PART_TO_COMPOSER_ID: Record<string, string> = {
  tb6612: "tb6612",
  mpu6050: "mpu6050",
  bno085: "bno08x",
  as5600: "as5600",
  vl53l0x: "vl53l0x",
  hcsr04: "hcsr04",
  bme280: "bme280",
  pca9685: "pca9685",
  "servo-mg996": "sg90",
  mcp2515: "mcp2515",
  ina219: "ina219",
  lm2596: "lm2596",
  ssd1306: "ssd1306",
  ds3231: "ds3231",
  max485: "max485",
  soil_cap: "soil_cap",
  ssr_relay: "ssr_relay",
  sd_spi: "sd_spi",
  ads1115: "ads1115",
  tca9548a: "tca9548a",
  hx711: "hx711",
  "gps-neo6m": "gps_neo6m",
};

const STORAGE_KEY_PINNED_PARTS = "astro_parts_pinned_v1";

export type PartsStudioView = "catalog" | "calculators" | "i2c_ref" | "pinouts";

export class HardwareStudio {
  private root: HTMLElement;
  private activeView: PartsStudioView = "catalog";
  private activeCat = "ALL";
  private activeBus = "ALL";
  private pinnedOnly = false;
  private pinnedIds = new Set<string>();
  private compareIds: string[] = [];
  private searchQuery = "";
  private calcCat: "ALL" | "POWER" | "MOTORS" | "COMMS" | "ANALOG" | "PCB" = "ALL";
  private calcSearch = "";
  private i2cSearch = "";
  private i2cCheckInput = "MPU6050, DS3231, 0x3C";
  private i2cSelectedAddr: number | null = null;
  private pinoutBoard: "esp32" | "esp32s3" | "uno" | "pico" | "teensy41" | "stm32" = "esp32";
  private pinoutFilter: "ALL" | "SAFE" | "BUS" | "ADC" | "PWM" | "HAZARD" = "ALL";
  private activeBoard: "esp32" | "uno" | "teensy41" | "pico" | "stm32" = "esp32";
  private selectedId = PARTS[0].id;
  private onInsertCode: (name: string, code: string) => void;
  private onAddToStack?: (composerPartId: string) => void;
  private onToast?: (msg: string, type?: "info" | "ok" | "err") => void;

  constructor(
    root: HTMLElement,
    onInsertCode: (name: string, code: string) => void,
    opts?: {
      onAddToStack?: (composerPartId: string) => void;
      onToast?: (msg: string, type?: "info" | "ok" | "err") => void;
    }
  ) {
    this.root = root;
    this.onInsertCode = onInsertCode;
    this.onAddToStack = opts?.onAddToStack;
    this.onToast = opts?.onToast;
    try {
      const raw = localStorage.getItem(STORAGE_KEY_PINNED_PARTS);
      if (raw) (JSON.parse(raw) as string[]).forEach((id) => this.pinnedIds.add(id));
    } catch { /* ignore */ }
    this.render();
  }

  public setView(view: PartsStudioView) {
    this.activeView = view;
    this.render();
  }

  public setBoard(boardId: string) {
    if (boardId === "uno" || boardId === "nano" || boardId === "mega") this.activeBoard = "uno";
    else if (boardId === "teensy41") this.activeBoard = "teensy41";
    else if (boardId === "pico") this.activeBoard = "pico";
    else if (boardId === "stm32") this.activeBoard = "stm32";
    else this.activeBoard = "esp32";
    this.render();
  }

  private savePinned() {
    try {
      localStorage.setItem(STORAGE_KEY_PINNED_PARTS, JSON.stringify(Array.from(this.pinnedIds)));
    } catch { /* ignore */ }
  }

  private matchesBus(part: HardwarePart, busFilter: string): boolean {
    if (busFilter === "ALL") return true;
    const b = part.bus.toUpperCase();
    if (busFilter === "GPIO") return b.includes("GPIO") || b.includes("ANALOG") || b.includes("ADC") || b.includes("TRIG") || b.includes("RELAY") || b.includes("BUCK");
    return b.includes(busFilter);
  }

  private resolveWiringPairs(part: HardwarePart): [string, string][] {
    if (this.activeBoard === "esp32" || this.activeBoard === "uno" || this.activeBoard === "teensy41") {
      return part.wiring[this.activeBoard];
    }
    const base = part.wiring.esp32;
    if (this.activeBoard === "pico") {
      let gp = 2;
      return base.map(([sig, dst]) => {
        const s = sig.toUpperCase();
        if (s === "SDA") return [sig, "GP4 (I2C0 SDA)"];
        if (s === "SCL") return [sig, "GP5 (I2C0 SCL)"];
        if (s === "CS" || s === "CSN") return [sig, "GP17 (SPI0 CS)"];
        if (s === "SCK") return [sig, "GP18 (SPI0 SCK)"];
        if (s === "MOSI") return [sig, "GP19 (SPI0 TX)"];
        if (s === "MISO") return [sig, "GP16 (SPI0 RX)"];
        if (s === "TX") return [sig, "GP0 (UART0 TX)"];
        if (s === "RX") return [sig, "GP1 (UART0 RX)"];
        if (s === "VCC" || s === "VIN" || s === "GND" || s === "VBUS" || s === "IN+" || s === "IN-" || s === "OUT+" || s === "OUT-") return [sig, dst];
        if (s === "RADIO" || s === "ANT") return [sig, "Requires Pico W / ESP32"];
        return [sig, `GP${gp++} (PWM/PIO)`];
      });
    }
    const stmPins = ["PA0", "PA1", "PA2", "PA3", "PA8", "PB0"];
    let si = 0;
    return base.map(([sig, dst]) => {
      const s = sig.toUpperCase();
      if (s === "SDA") return [sig, "PB7 (I2C1 SDA)"];
      if (s === "SCL") return [sig, "PB6 (I2C1 SCL)"];
      if (s === "CS" || s === "CSN") return [sig, "PA4 (SPI1 CS)"];
      if (s === "SCK") return [sig, "PA5 (SPI1 SCK)"];
      if (s === "MISO") return [sig, "PA6 (SPI1 MISO)"];
      if (s === "MOSI") return [sig, "PA7 (SPI1 MOSI)"];
      if (s === "TX") return [sig, "PA9 (USART1 TX)"];
      if (s === "RX") return [sig, "PA10 (USART1 RX)"];
      if (s === "CANH" || s === "CANL") return [sig, "PB9/PB8 (CAN1)"];
      if (s === "VCC" || s === "VIN" || s === "GND" || s === "VBUS" || s === "IN+" || s === "IN-" || s === "OUT+" || s === "OUT-") return [sig, dst];
      if (s === "RADIO" || s === "ANT") return [sig, "Bridge via ESP32 UART"];
      return [sig, `${stmPins[si++ % stmPins.length]} (TIM PWM)`];
    });
  }

  private render() {
    if (this.activeView === "calculators") {
      this.renderCalculatorsView();
      return;
    }
    if (this.activeView === "i2c_ref") {
      this.renderI2cRefView();
      return;
    }
    if (this.activeView === "pinouts") {
      this.renderPinoutsView();
      return;
    }
    this.renderCatalogView();
  }

  private renderCatalogView() {
    const cats = ["ALL", "MOTOR", "IMU", "SENSOR", "ACTUATOR", "COMMS", "POWER", "DISPLAY"];
    const buses = ["ALL", "I2C", "SPI", "UART", "PWM", "CAN", "GPIO"];
    const q = this.searchQuery.trim().toLowerCase();
    const filtered = PARTS.filter((p) => {
      const catOk = this.activeCat === "ALL" || p.category === this.activeCat;
      const busOk = this.matchesBus(p, this.activeBus);
      const pinOk = !this.pinnedOnly || this.pinnedIds.has(p.id);
      const qOk = !q || p.name.toLowerCase().includes(q) || p.bus.toLowerCase().includes(q) || p.library.toLowerCase().includes(q) || p.caution.toLowerCase().includes(q);
      return catOk && busOk && pinOk && qOk;
    });
    const active = filtered.find((p) => p.id === this.selectedId) || filtered[0] || PARTS[0];
    this.selectedId = active.id;

    const wiringPairs = this.resolveWiringPairs(active);
    const harnessSvg = renderWireHarnessSvg(active.name, this.activeBoard, wiringPairs);
    const visualSvg = renderPartIllustration(active.id);
    const composerId = PART_TO_COMPOSER_ID[active.id];
    const compareParts = this.compareIds.map((id) => PARTS.find((p) => p.id === id)).filter(Boolean) as HardwarePart[];

    const warnSvg = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`;
    const starSvg = (filled: boolean) => `<svg width="12" height="12" viewBox="0 0 24 24" fill="${filled ? "currentColor" : "none"}" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`;

    this.root.innerHTML = `
      <div class="parts-shell">
        <div class="parts-filter-bar">
          <div class="parts-filter-row">
            <input id="parts-search" class="hero-search" type="text" value="${escapeAttr(this.searchQuery)}" placeholder="Search ${PARTS.length} modules (BLDC, CAN, I2C, LiDAR, Servo, Driver)..." />
            <div class="parts-filters">
              ${cats.map((c) => `<button class="btn btn-ghost ${this.activeCat === c ? "active" : ""}" data-cat="${c}">${c}</button>`).join("")}
            </div>
          </div>
          <div class="parts-filter-row parts-bus-row">
            <span class="mono-dim" style="font-size:10px;letter-spacing:.08em">BUS:</span>
            <div class="parts-filters">
              ${buses.map((b) => `<button class="btn btn-ghost btn-xs ${this.activeBus === b ? "active" : ""}" data-bus="${b}">${b}</button>`).join("")}
            </div>
            <div class="parts-filter-right">
              <button id="btn-parts-pinned" class="btn btn-ghost btn-xs ${this.pinnedOnly ? "active" : ""}">${starSvg(this.pinnedOnly)} PINNED (${this.pinnedIds.size})</button>
              <span class="mono-dim" style="font-size:10.5px">${filtered.length}/${PARTS.length} shown</span>
            </div>
          </div>
        </div>

        ${
          compareParts.length > 0
            ? `<div class="parts-compare-drawer">
                <div class="parts-compare-head">
                  <span class="panel-title">SIDE-BY-SIDE PART COMPARE (${compareParts.length}/2)</span>
                  <button id="btn-clear-compare" class="btn btn-ghost btn-xs">CLEAR</button>
                </div>
                <div class="parts-compare-grid">
                  ${compareParts
                    .map(
                      (cp) => `<div class="parts-compare-col">
                        <div class="parts-compare-title"><strong>${cp.name}</strong> <span class="part-cat">${cp.category}</span></div>
                        <div class="parts-compare-kv"><span>Bus</span><strong>${cp.bus}</strong></div>
                        <div class="parts-compare-kv"><span>Voltage</span><strong>${cp.voltage}</strong></div>
                        <div class="parts-compare-kv"><span>Library</span><strong>${cp.library}</strong></div>
                        <div class="parts-compare-kv"><span>Pins (${this.activeBoard.toUpperCase()})</span><strong>${this.resolveWiringPairs(cp).length} wires</strong></div>
                        <div class="parts-compare-note">${cp.caution}</div>
                      </div>`
                    )
                    .join("")}
                  ${compareParts.length === 1 ? `<div class="parts-compare-col parts-compare-empty mono-dim">Click "CMP" on a second part card to compare side by side.</div>` : ""}
                </div>
              </div>`
            : ""
        }

        <div class="parts-layout">
          <div class="parts-list">
            ${
              filtered.length === 0
                ? `<div class="mono-dim" style="padding:16px">No parts match current filters.</div>`
                : filtered
                    .map((p) => {
                      const isPinned = this.pinnedIds.has(p.id);
                      const isCmp = this.compareIds.includes(p.id);
                      return `
                      <div class="part-card ${p.id === active.id ? "active" : ""}" data-part="${p.id}">
                        <div class="part-card-top">
                          <span class="part-name">${p.name}</span>
                          <div class="part-card-actions">
                            <button class="part-mini-btn ${isCmp ? "active" : ""}" data-cmp="${p.id}" title="Compare 2 parts">CMP</button>
                            <button class="part-mini-btn ${isPinned ? "pinned" : ""}" data-pin="${p.id}" title="Pin favorite">${starSvg(isPinned)}</button>
                            <span class="part-cat">${p.category}</span>
                          </div>
                        </div>
                        <div class="part-sub">${p.bus} · ${p.voltage}</div>
                      </div>`;
                    })
                    .join("")
            }
          </div>

          <div class="part-detail">
            <div class="part-hero-row">
              <div class="part-visual-card">${visualSvg}</div>
              <div class="part-hero-info">
                <div class="part-detail-head">
                  <div>
                    <h3>${active.name}</h3>
                    <div class="mono-dim">${active.bus} · ${active.voltage} · Lib: <strong>${active.library}</strong></div>
                  </div>
                  <div class="part-board-switch">
                    <button class="btn btn-ghost ${this.activeBoard === "esp32" ? "active" : ""}" data-pboard="esp32">ESP32</button>
                    <button class="btn btn-ghost ${this.activeBoard === "uno" ? "active" : ""}" data-pboard="uno">UNO</button>
                    <button class="btn btn-ghost ${this.activeBoard === "teensy41" ? "active" : ""}" data-pboard="teensy41">TEENSY 4.1</button>
                    <button class="btn btn-ghost ${this.activeBoard === "pico" ? "active" : ""}" data-pboard="pico">PICO</button>
                    <button class="btn btn-ghost ${this.activeBoard === "stm32" ? "active" : ""}" data-pboard="stm32">STM32</button>
                  </div>
                </div>
                <div class="part-caution">${warnSvg}<span>${active.caution}</span></div>
                <div class="part-quick-bar">
                  <button id="btn-copy-wiring" class="btn btn-ghost btn-xs">COPY WIRING MD</button>
                  <button id="btn-copy-defines" class="btn btn-ghost btn-xs">COPY #DEFINE</button>
                  <button id="btn-copy-driver" class="btn btn-ghost btn-xs">COPY C++ DRIVER</button>
                  ${composerId && this.onAddToStack ? `<button id="btn-add-to-stack" class="btn btn-verify btn-xs">+ ADD TO STACK COMPOSER</button>` : ""}
                </div>
              </div>
            </div>

            <div class="part-split part-split-visual">
              <div class="wire-box">
                <div class="panel-title">VISUAL WIRE HARNESS (${this.activeBoard.toUpperCase()})</div>
                ${harnessSvg}
                <table class="wire-mini-table">
                  <thead><tr><th>SIGNAL</th><th>${this.activeBoard.toUpperCase()} PIN</th></tr></thead>
                  <tbody>
                    ${wiringPairs.map(([s, d]) => `<tr><td class="mono-strong">${escapeHtml(s)}</td><td class="mono-dim">${escapeHtml(d)}</td></tr>`).join("")}
                  </tbody>
                </table>
              </div>
              <div class="code-preview-box">
                <div class="code-preview-head">
                  <span class="panel-title">GENERATED C++ DRIVER</span>
                  <button id="btn-inject-driver" class="btn btn-flash">+ INSERT INTO SKETCH</button>
                </div>
                <pre class="code-preview">${escapeHtml(active.code)}</pre>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    const searchInp = this.root.querySelector("#parts-search") as HTMLInputElement | null;
    searchInp?.addEventListener("input", () => {
      this.searchQuery = searchInp.value;
      const pos = searchInp.selectionStart || this.searchQuery.length;
      this.render();
      const next = this.root.querySelector("#parts-search") as HTMLInputElement | null;
      if (next) { next.focus(); next.setSelectionRange(pos, pos); }
    });

    this.root.querySelectorAll("[data-cat]").forEach((el) => {
      el.addEventListener("click", () => { this.activeCat = (el as HTMLElement).dataset.cat || "ALL"; this.render(); });
    });
    this.root.querySelectorAll("[data-bus]").forEach((el) => {
      el.addEventListener("click", () => { this.activeBus = (el as HTMLElement).dataset.bus || "ALL"; this.render(); });
    });
    this.root.querySelector("#btn-parts-pinned")?.addEventListener("click", () => {
      this.pinnedOnly = !this.pinnedOnly;
      this.render();
    });
    this.root.querySelector("#btn-clear-compare")?.addEventListener("click", () => {
      this.compareIds = [];
      this.render();
    });
    this.root.querySelectorAll("[data-pin]").forEach((el) => {
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        const id = (el as HTMLElement).dataset.pin || "";
        if (this.pinnedIds.has(id)) this.pinnedIds.delete(id);
        else this.pinnedIds.add(id);
        this.savePinned();
        this.render();
      });
    });
    this.root.querySelectorAll("[data-cmp]").forEach((el) => {
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        const id = (el as HTMLElement).dataset.cmp || "";
        if (this.compareIds.includes(id)) {
          this.compareIds = this.compareIds.filter((x) => x !== id);
        } else {
          this.compareIds = [...this.compareIds.slice(-1), id];
        }
        this.render();
      });
    });
    this.root.querySelectorAll("[data-part]").forEach((el) => {
      el.addEventListener("click", () => { this.selectedId = (el as HTMLElement).dataset.part || PARTS[0].id; this.render(); });
    });
    this.root.querySelectorAll("[data-pboard]").forEach((el) => {
      el.addEventListener("click", () => { this.activeBoard = ((el as HTMLElement).dataset.pboard as "esp32" | "uno" | "teensy41" | "pico" | "stm32") || "esp32"; this.render(); });
    });
    this.root.querySelector("#btn-inject-driver")?.addEventListener("click", () => {
      this.onInsertCode(active.name, active.code);
    });
    this.root.querySelector("#btn-copy-driver")?.addEventListener("click", () => {
      navigator.clipboard?.writeText(active.code).catch(() => {});
      this.onToast?.(`Copied ${active.name} C++ driver`, "ok");
    });
    this.root.querySelector("#btn-copy-wiring")?.addEventListener("click", () => {
      const md = [
        `## ${active.name} (${this.activeBoard.toUpperCase()})`,
        `| Module Signal | ${this.activeBoard.toUpperCase()} Pin |`,
        `| --- | --- |`,
        ...wiringPairs.map(([s, d]) => `| ${s} | ${d} |`),
      ].join("\n");
      navigator.clipboard?.writeText(md).catch(() => {});
      this.onToast?.(`Copied ${active.name} wiring table (Markdown)`, "ok");
    });
    this.root.querySelector("#btn-copy-defines")?.addEventListener("click", () => {
      const prefix = active.id.replace(/[^a-z0-9]/gi, "_").toUpperCase();
      const lines = [`// ${active.name} Pin Macros (${this.activeBoard.toUpperCase()})`];
      for (const [sig, dst] of wiringPairs) {
        const m = dst.match(/(?:GPIO|GP|Pin|D|A)\s*(\d+)/i);
        if (!m) continue;
        const cleanSig = sig.replace(/[^a-z0-9]/gi, "_").toUpperCase();
        lines.push(`#define ${prefix}_${cleanSig}_PIN ${m[1]}`);
      }
      navigator.clipboard?.writeText(lines.join("\n") + "\n").catch(() => {});
      this.onToast?.(`Copied #define pin macros for ${active.name}`, "ok");
    });
    this.root.querySelector("#btn-add-to-stack")?.addEventListener("click", () => {
      if (composerId && this.onAddToStack) this.onAddToStack(composerId);
    });
  }

  private renderCalculatorsView() {
    const calcCats: Array<"ALL" | "POWER" | "MOTORS" | "COMMS" | "ANALOG" | "PCB"> = ["ALL", "POWER", "MOTORS", "COMMS", "ANALOG", "PCB"];
    const digitOpts = RESISTOR_DIGIT_COLORS.map((c) => `<option value="${c.digit}">${c.digit} ${c.name}</option>`).join("");
    const multOpts = RESISTOR_MULT_COLORS.map((c) => `<option value="${c.mult}">${c.name}</option>`).join("");

    this.root.innerHTML = `
      <div class="parts-shell">
        <div class="parts-filter-bar">
          <div class="parts-filter-row">
            <input id="calc-search" class="hero-search" type="text" value="${escapeAttr(this.calcSearch)}" placeholder="Filter 28 calculators (555, Buck, UART, SPI, NTC, PCB, MOSFET, Resistor, LiPo, CAN, Solar)..." />
            <div class="parts-filters">
              ${calcCats.map((c) => `<button class="btn btn-ghost ${this.calcCat === c ? "active" : ""}" data-ccat="${c}">${c}</button>`).join("")}
            </div>
          </div>
        </div>

        <div class="calc-section" style="margin-top:0">
          <div class="calc-grid" id="parts-calc-grid">
            <div class="calc-card" data-calc-cat="PCB" data-calc-tags="resistor color code 4-band smd 472 1001 4r7">
              <div class="calc-title">Resistor 4-Band &amp; SMD Code Decoder</div>
              <div id="c-res-svg" class="res-svg-wrap"></div>
              <div class="calc-inputs">
                <label>Band 1 <select id="c-res-d1">${digitOpts}</select></label>
                <label>Band 2 <select id="c-res-d2">${digitOpts}</select></label>
                <label>Mult <select id="c-res-m">${multOpts}</select></label>
                <label>SMD Code <input id="c-res-smd" type="text" value="472" style="width:74px" /></label>
              </div>
              <div id="c-res-out" class="calc-out">4.7 kΩ ±5% · SMD "472" = 4.7 kΩ</div>
            </div>

            <div class="calc-card" data-calc-cat="ANALOG" data-calc-tags="rc low pass filter cutoff pt1 alpha cpp">
              <div class="calc-title-row">
                <span class="calc-title" style="margin:0">RC Low-Pass Filter &amp; PT1 Alpha</span>
                <button id="btn-insert-rc" class="btn btn-ghost btn-xs">+ C++</button>
              </div>
              <div class="calc-inputs">
                <label>R (Ω) <input id="c-rc-r" type="number" value="1000" step="100" /></label>
                <label>C (µF) <input id="c-rc-c" type="number" value="0.1" step="0.01" /></label>
                <label>Fs (Hz) <input id="c-rc-fs" type="number" value="1000" step="100" /></label>
              </div>
              <div id="c-rc-out" class="calc-out">fc 1591.5 Hz · tau 0.10 ms · alpha 0.9091</div>
            </div>

            <div class="calc-card" data-calc-cat="PCB" data-calc-tags="ipc-2221 pcb trace width copper oz amp">
              <div class="calc-title">IPC-2221 PCB Trace Width</div>
              <div class="calc-inputs">
                <label>Current (A) <input id="c-pcb-a" type="number" value="3.0" step="0.5" /></label>
                <label>Copper (oz) <input id="c-pcb-oz" type="number" value="1" step="0.5" min="0.5" max="4" /></label>
                <label>Temp Rise (°C) <input id="c-pcb-dt" type="number" value="10" step="5" /></label>
              </div>
              <div id="c-pcb-out" class="calc-out">Ext: 1.54 mm (60 mil) · Int: 4.00 mm</div>
            </div>

            <div class="calc-card" data-calc-cat="POWER" data-calc-tags="mosfet thermal power loss rds on junction heatsink">
              <div class="calc-title">MOSFET Power Loss &amp; Thermal Tj</div>
              <div class="calc-inputs">
                <label>Load (A) <input id="c-mos-a" type="number" value="12" step="1" /></label>
                <label>Rds(on) mΩ <input id="c-mos-rds" type="number" value="18" step="1" /></label>
                <label>RθJA (°C/W) <input id="c-mos-rth" type="number" value="62" step="5" /></label>
              </div>
              <div id="c-mos-out" class="calc-out">2.59 W · Tj 186°C — Over-temp!</div>
            </div>

            <div class="calc-card" data-calc-cat="MOTORS" data-calc-tags="diff drive differential kinematics odometry encoder ppr mm tick">
              <div class="calc-title">Diff-Drive Kinematics &amp; Encoder mm/tick</div>
              <div class="calc-inputs">
                <label>Wheel Ø (mm) <input id="c-dd-dia" type="number" value="65" /></label>
                <label>Track (mm) <input id="c-dd-trk" type="number" value="200" /></label>
                <label>L / R RPM <input id="c-dd-rpm" type="text" value="120 / 150" style="width:92px" /></label>
                <label>PPR <input id="c-dd-ppr" type="number" value="600" /></label>
              </div>
              <div id="c-dd-out" class="calc-out">0.46 m/s · 0.51 rad/s · R 0.90 m · 0.340 mm/tick</div>
            </div>

            <div class="calc-card" data-calc-cat="POWER" data-calc-tags="solar off grid panel battery sizing iot greenhouse">
              <div class="calc-title">Off-Grid Solar Panel &amp; Battery Sizing</div>
              <div class="calc-inputs">
                <label>Avg Load (mA) <input id="c-sol-ma" type="number" value="45" step="5" /></label>
                <label>Sys (V) <input id="c-sol-v" type="number" value="3.7" step="0.1" /></label>
                <label>Sun h / Days <input id="c-sol-hd" type="text" value="4 / 3" style="width:78px" /></label>
              </div>
              <div id="c-sol-out" class="calc-out">4.0 Wh/day · Panel &gt;= 1.4 W · Batt &gt;= 4050 mAh</div>
            </div>

            <div class="calc-card" data-calc-cat="ANALOG" data-calc-tags="adc quantization lsb resolution bits vref divider">
              <div class="calc-title">ADC Quantization &amp; LSB Resolution</div>
              <div class="calc-inputs">
                <label>Vref (V) <input id="c-adc-v" type="number" value="3.3" step="0.1" /></label>
                <label>Bits <input id="c-adc-b" type="number" value="12" min="6" max="24" /></label>
                <label>Divider Gain <input id="c-adc-g" type="number" value="5.7" step="0.1" /></label>
              </div>
              <div id="c-adc-out" class="calc-out">4,096 steps · 0.806 mV/LSB · Input 4.59 mV/LSB (Max 18.8V)</div>
            </div>

            <div class="calc-card" data-calc-cat="POWER" data-calc-tags="ldo buck switching regulator efficiency heat ams1117 lm2596">
              <div class="calc-title">LDO vs Buck Efficiency &amp; Heat Loss</div>
              <div class="calc-inputs">
                <label>Vin (V) <input id="c-lb-vin" type="number" value="12" step="0.5" /></label>
                <label>Vout (V) <input id="c-lb-vout" type="number" value="3.3" step="0.1" /></label>
                <label>Load (mA) <input id="c-lb-ma" type="number" value="250" step="25" /></label>
              </div>
              <div id="c-lb-out" class="calc-out">LDO: 27.5% (2.18W heat) vs Buck: 0.11W — Use Buck!</div>
            </div>

            <div class="calc-card" data-calc-cat="MOTORS" data-calc-tags="wheel speed gear ratio rpm">
              <div class="calc-title">Wheel Speed &amp; Gear Ratio</div>
              <div class="calc-inputs">
                <label>Motor RPM <input id="c-rpm" type="number" value="3000" /></label>
                <label>Gear Ratio <input id="c-gear" type="number" value="10" step="0.5" /></label>
                <label>Wheel Ø (mm) <input id="c-dia" type="number" value="65" /></label>
              </div>
              <div id="c-wheel-out" class="calc-out">1.02 m/s · 3.68 km/h · 300 RPM out</div>
            </div>

            <div class="calc-card" data-calc-cat="POWER" data-calc-tags="lipo battery pack runtime cells dod">
              <div class="calc-title">LiPo Battery Pack Runtime</div>
              <div class="calc-inputs">
                <label>Cells (S) <input id="c-cells" type="number" value="4" min="1" max="12" /></label>
                <label>Capacity (mAh) <input id="c-mah" type="number" value="2200" /></label>
                <label>Avg Load (A) <input id="c-amps" type="number" value="6.5" step="0.5" /></label>
              </div>
              <div id="c-lipo-out" class="calc-out">16.2 min (80% DoD) · 14.8V nom · 13.2V cutoff</div>
            </div>

            <div class="calc-card" data-calc-cat="MOTORS" data-calc-tags="esp32 ledc pwm resolution frequency">
              <div class="calc-title">ESP32 LEDC PWM Resolution</div>
              <div class="calc-inputs">
                <label>PWM Freq (Hz) <input id="c-pwm" type="number" value="20000" /></label>
              </div>
              <div id="c-pwm-out" class="calc-out">Max 11-bit (2048 steps) @ 80 MHz APB</div>
            </div>

            <div class="calc-card" data-calc-cat="ANALOG" data-calc-tags="adc battery voltage divider r1 r2">
              <div class="calc-title">ADC Battery Voltage Divider</div>
              <div class="calc-inputs">
                <label>Max Vin (V) <input id="c-vin" type="number" value="16.8" step="0.1" /></label>
                <label>R1 (kΩ) <input id="c-r1" type="number" value="47" /></label>
                <label>R2 (kΩ) <input id="c-r2" type="number" value="10" /></label>
              </div>
              <div id="c-div-out" class="calc-out">Vout: 2.95V (Safe for 3.3V ESP32 ADC [OK])</div>
            </div>

            <div class="calc-card" data-calc-cat="COMMS" data-calc-tags="crc16 checksum ccitt modbus hex">
              <div class="calc-title">CRC-16 Checksum (CCITT &amp; Modbus)</div>
              <div class="calc-inputs">
                <label>Hex Bytes <input id="c-crc-hex" type="text" value="A5 01 00 02" style="width:130px" /></label>
              </div>
              <div id="c-crc-out" class="calc-out">CCITT: 0x0000 · Modbus: 0x0000</div>
            </div>

            <div class="calc-card" data-calc-cat="COMMS" data-calc-tags="ieee 754 float32 hex binary">
              <div class="calc-title">IEEE-754 Float32 &lt;-&gt; Hex</div>
              <div class="calc-inputs">
                <label>Float or 0xHex <input id="c-f32-in" type="text" value="3.14159" style="width:130px" /></label>
              </div>
              <div id="c-f32-out" class="calc-out">0x40490FD0 · LE: D0 0F 49 40</div>
            </div>

            <div class="calc-card" data-calc-cat="COMMS" data-calc-tags="i2c 7bit 8bit address read write">
              <div class="calc-title">I2C 7-bit &lt;-&gt; 8-bit R/W Address</div>
              <div class="calc-inputs">
                <label>7-bit Addr (Hex) <input id="c-i2c-in" type="text" value="0x68" style="width:90px" /></label>
              </div>
              <div id="c-i2c-out" class="calc-out">W: 0xD0 · R: 0xD1 · bin: 1101000 (MPU6050)</div>
            </div>

            <div class="calc-card" data-calc-cat="COMMS" data-calc-tags="i2c pullup resistor nxp ti capacitance">
              <div class="calc-title">I2C Pull-Up Resistor (NXP/TI Spec)</div>
              <div class="calc-inputs">
                <label>Vdd (V) <input id="c-i2c-vdd" type="number" value="3.3" step="0.1" /></label>
                <label>Clock (kHz) <input id="c-i2c-khz" type="number" value="400" step="100" /></label>
                <label>Bus Cap (pF) <input id="c-i2c-cap" type="number" value="100" step="10" /></label>
              </div>
              <div id="c-i2c-rp-out" class="calc-out">Window: 0.97k–3.54kΩ · Pick 2.2 kΩ</div>
            </div>

            <div class="calc-card" data-calc-cat="POWER" data-calc-tags="power wire awg cable brownout voltage drop">
              <div class="calc-title">Power Wire AWG &amp; Brownout Drop</div>
              <div class="calc-inputs">
                <label>AWG <input id="c-awg" type="number" value="24" step="2" min="12" max="30" /></label>
                <label>Cable (m) <input id="c-wire-m" type="number" value="1.5" step="0.5" /></label>
                <label>Current (A) <input id="c-wire-a" type="number" value="1.0" step="0.2" /></label>
              </div>
              <div id="c-awg-out" class="calc-out">Drop: 0.25V (0.25Ω round-trip)</div>
            </div>

            <div class="calc-card" data-calc-cat="POWER" data-calc-tags="iot deep sleep battery life duty cycle">
              <div class="calc-title">IoT Deep-Sleep Battery Life</div>
              <div class="calc-inputs">
                <label>Batt (mAh) <input id="c-ds-mah" type="number" value="2500" step="100" /></label>
                <label>Sleep (µA) <input id="c-ds-ua" type="number" value="50" step="10" /></label>
                <label>Wake (mA / s / min) <input id="c-ds-wake" type="text" value="120 / 4 / 15" style="width:105px" /></label>
              </div>
              <div id="c-ds-out" class="calc-out">Avg 0.58 mA · ~143 days (4.8 mo)</div>
            </div>

            <div class="calc-card" data-calc-cat="PCB" data-calc-tags="led current limiting resistor gpio">
              <div class="calc-title">LED Current-Limiting Resistor</div>
              <div class="calc-inputs">
                <label>Vs (V) <input id="c-led-vs" type="number" value="3.3" step="0.1" /></label>
                <label>Vf (V) <input id="c-led-vf" type="number" value="2.0" step="0.1" /></label>
                <label>If (mA) <input id="c-led-ma" type="number" value="10" step="1" /></label>
              </div>
              <div id="c-led-out" class="calc-out">130 Ω -&gt; Pick 150 Ω (13 mW)</div>
            </div>

            <div class="calc-card" data-calc-cat="COMMS" data-calc-tags="can twai bus load bit time">
              <div class="calc-title">CAN / TWAI Bus Load &amp; Bit-Time</div>
              <div class="calc-inputs">
                <label>Baud (kbps) <input id="c-can-baud" type="number" value="500" step="125" /></label>
                <label>Rate (Hz) <input id="c-can-hz" type="number" value="1000" step="100" /></label>
                <label>Bytes <input id="c-can-bytes" type="number" value="8" min="0" max="8" /></label>
              </div>
              <div id="c-can-out" class="calc-out">Bit 2.00 µs · ~133 bits/frame · 26.6% load</div>
            </div>

            <div class="calc-card" data-calc-cat="MOTORS" data-calc-tags="stepper step rate resonance microstep rpm">
              <div class="calc-title">Stepper Step-Rate &amp; Resonance</div>
              <div class="calc-inputs">
                <label>Steps/Rev <input id="c-stp-spr" type="number" value="200" step="100" /></label>
                <label>Microstep <input id="c-stp-ms" type="number" value="16" step="1" /></label>
                <label>RPM <input id="c-stp-rpm" type="number" value="180" step="10" /></label>
              </div>
              <div id="c-stp-out" class="calc-out">9,600 Hz (104 µs/step) · OK for ESP32/STM32</div>
            </div>

            <div class="calc-card" data-calc-cat="POWER" data-calc-tags="lipo c-rate peak voltage sag brownout">
              <div class="calc-title">LiPo C-Rate &amp; Peak Voltage Sag</div>
              <div class="calc-inputs">
                <label>Cells (S) <input id="c-sag-s" type="number" value="4" min="1" max="12" /></label>
                <label>mAh / C <input id="c-sag-cap" type="text" value="2200 / 35" style="width:86px" /></label>
                <label>Peak (A) <input id="c-sag-a" type="number" value="45" step="5" /></label>
              </div>
              <div id="c-sag-out" class="calc-out">Max 77A (58% C) · Sag 2.16V -&gt; 12.64V</div>
            </div>

            <div class="calc-card" data-calc-cat="ANALOG" data-calc-tags="555 timer astable frequency duty cycle oscillator">
              <div class="calc-title">555 Timer Astable Oscillator</div>
              <div class="calc-inputs">
                <label>R1 (Ω) <input id="c-555-r1" type="number" value="1000" step="100" /></label>
                <label>R2 (Ω) <input id="c-555-r2" type="number" value="10000" step="1000" /></label>
                <label>C (µF) <input id="c-555-c" type="number" value="0.1" step="0.01" /></label>
              </div>
              <div id="c-555-out" class="calc-out">686.5 Hz · 52.4% duty · T 1.46 ms</div>
            </div>

            <div class="calc-card" data-calc-cat="POWER" data-calc-tags="buck converter inductor uh ripple current switching">
              <div class="calc-title">Buck Converter Inductor &amp; Ripple</div>
              <div class="calc-inputs">
                <label>Vin / Vout <input id="c-bk-v" type="text" value="12 / 5" style="width:82px" /></label>
                <label>Iout (A) <input id="c-bk-i" type="number" value="2.0" step="0.5" /></label>
                <label>Fsw (kHz) <input id="c-bk-f" type="number" value="500" step="50" /></label>
              </div>
              <div id="c-bk-out" class="calc-out">L &gt;= 9.7 µH · Ripple 0.60A · Ipeak 2.30A</div>
            </div>

            <div class="calc-card" data-calc-cat="COMMS" data-calc-tags="uart baud rate error clock prescaler serial">
              <div class="calc-title">UART Baud Rate Error &amp; Prescaler</div>
              <div class="calc-inputs">
                <label>F_CPU (MHz) <input id="c-ub-cpu" type="number" value="16" step="1" /></label>
                <label>Baud <input id="c-ub-baud" type="number" value="115200" step="9600" /></label>
              </div>
              <div id="c-ub-out" class="calc-out">Div 9 · 111,111 bps (-3.55% err — Framing Risk!)</div>
            </div>

            <div class="calc-card" data-calc-cat="COMMS" data-calc-tags="spi clock divider transfer time fps oled tft">
              <div class="calc-title">SPI Clock &amp; Display Frame Time</div>
              <div class="calc-inputs">
                <label>Bus (MHz) <input id="c-spi-bus" type="number" value="80" step="8" /></label>
                <label>Div <input id="c-spi-div" type="number" value="4" min="1" /></label>
                <label>Bytes <input id="c-spi-b" type="number" value="1024" step="256" /></label>
              </div>
              <div id="c-spi-out" class="calc-out">20.0 MHz · 410 µs/frame · ~2441 FPS max</div>
            </div>

            <div class="calc-card" data-calc-cat="PCB" data-calc-tags="decoupling capacitor bulk holdup transient droop wifi">
              <div class="calc-title">Decoupling &amp; Bulk Holdup Capacitor</div>
              <div class="calc-inputs">
                <label>Surge (mA) <input id="c-cap-ma" type="number" value="300" step="50" /></label>
                <label>Droop (V) <input id="c-cap-dv" type="number" value="0.15" step="0.05" /></label>
                <label>Pulse (ms) <input id="c-cap-ms" type="number" value="0.5" step="0.1" /></label>
              </div>
              <div id="c-cap-out" class="calc-out">Min 1000 µF -&gt; Pick 1000 µF</div>
            </div>

            <div class="calc-card" data-calc-cat="ANALOG" data-calc-tags="ntc thermistor beta temperature steinhart cpp">
              <div class="calc-title-row">
                <span class="calc-title" style="margin:0">NTC Thermistor Beta Temp</span>
                <button id="btn-insert-ntc" class="btn btn-ghost btn-xs">+ C++</button>
              </div>
              <div class="calc-inputs">
                <label>R_meas (Ω) <input id="c-ntc-r" type="number" value="4500" step="100" /></label>
                <label>R25 (Ω) <input id="c-ntc-r0" type="number" value="10000" step="1000" /></label>
                <label>Beta (K) <input id="c-ntc-b" type="number" value="3950" step="50" /></label>
              </div>
              <div id="c-ntc-out" class="calc-out">45.1 °C (113.2 °F)</div>
            </div>
          </div>
        </div>
      </div>
    `;

    // Set default 4.7kΩ (Yellow-Violet-Red) for resistor decoder
    const d1Sel = this.root.querySelector("#c-res-d1") as HTMLSelectElement | null;
    const d2Sel = this.root.querySelector("#c-res-d2") as HTMLSelectElement | null;
    const mSel = this.root.querySelector("#c-res-m") as HTMLSelectElement | null;
    if (d1Sel) d1Sel.value = "4";
    if (d2Sel) d2Sel.value = "7";
    if (mSel) mSel.value = "100";

    const applyCalcFilter = () => {
      const q = this.calcSearch.trim().toLowerCase();
      this.root.querySelectorAll<HTMLElement>("#parts-calc-grid .calc-card").forEach((card) => {
        const cat = card.dataset.calcCat || "ALL";
        const tags = (card.dataset.calcTags || "") + " " + (card.querySelector(".calc-title")?.textContent || "");
        const catOk = this.calcCat === "ALL" || cat === this.calcCat;
        const qOk = !q || tags.toLowerCase().includes(q);
        card.style.display = catOk && qOk ? "" : "none";
      });
    };

    const calcSearchInp = this.root.querySelector("#calc-search") as HTMLInputElement | null;
    calcSearchInp?.addEventListener("input", () => {
      this.calcSearch = calcSearchInp.value;
      applyCalcFilter();
    });
    this.root.querySelectorAll("[data-ccat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.calcCat = ((btn as HTMLElement).dataset.ccat as typeof this.calcCat) || "ALL";
        this.root.querySelectorAll("[data-ccat]").forEach((b) => b.classList.toggle("active", b === btn));
        applyCalcFilter();
      });
    });

    applyCalcFilter();
    this.bindCalculators();
  }

  private renderI2cRefView() {
    const occupiedMap = new Map<number, typeof I2C_ADDRESS_REGISTRY>();
    for (const dev of I2C_ADDRESS_REGISTRY) {
      const arr = occupiedMap.get(dev.addr) || [];
      arr.push(dev);
      occupiedMap.set(dev.addr, arr);
    }
    const collisionAddrs = new Set([0x29, 0x40, 0x50, 0x57, 0x68, 0x76, 0x77]);
    const matches = this.i2cSelectedAddr !== null
      ? I2C_ADDRESS_REGISTRY.filter((d) => d.addr === this.i2cSelectedAddr)
      : lookupI2cRegistry(this.i2cSearch);

    const cells: string[] = [];
    for (let addr = 0; addr < 128; addr++) {
      const hex = addr.toString(16).toUpperCase().padStart(2, "0");
      const isReserved = addr <= 0x07 || addr >= 0x78;
      const devs = occupiedMap.get(addr);
      const isSel = this.i2cSelectedAddr === addr;
      const cls = [
        "i2c-cell",
        isReserved ? "reserved" : devs ? (collisionAddrs.has(addr) ? "busy-warn" : "busy") : "free",
        isSel ? "selected" : "",
      ].filter(Boolean).join(" ");
      const title = isReserved
        ? `0x${hex} — Reserved by I2C Spec`
        : devs
        ? `0x${hex}: ${devs.map((d) => d.chip).join(", ")}`
        : `0x${hex} — Free`;
      cells.push(`<button class="${cls}" data-i2c-addr="${addr}" title="${escapeAttr(title)}"${isReserved ? " disabled" : ""}>${hex}</button>`);
    }

    this.root.innerHTML = `
      <div class="parts-shell">
        <div class="parts-filter-bar">
          <div class="parts-filter-row">
            <input id="i2c-ref-search" class="hero-search" type="text" value="${escapeAttr(this.i2cSearch)}" placeholder="Search I2C chip, hex address (0x68, BME280, OLED, IMU, MUX)..." />
            <div class="i2c-legend">
              <span class="i2c-leg-item"><i class="i2c-dot free"></i>Free</span>
              <span class="i2c-leg-item"><i class="i2c-dot busy"></i>Known Device</span>
              <span class="i2c-leg-item"><i class="i2c-dot warn"></i>Common Collision</span>
              <span class="i2c-leg-item"><i class="i2c-dot res"></i>Reserved</span>
              ${this.i2cSelectedAddr !== null ? `<button id="btn-i2c-clear" class="btn btn-ghost btn-xs">SHOW ALL</button>` : ""}
            </div>
          </div>
        </div>

        <div class="i2c-matrix-card">
          <div class="panel-title">7-BIT I2C ADDRESS MAP (0x00 - 0x7F · CLICK ANY CELL TO INSPECT)</div>
          <div class="i2c-matrix-grid">${cells.join("")}</div>
        </div>

        <div class="i2c-table-card">
          <div class="panel-title">ROBOTICS I2C REGISTRY (${matches.length} DEVICES)</div>
          <div class="i2c-table-wrap">
            <table class="i2c-table">
              <thead>
                <tr><th>7-BIT</th><th>ALT RANGE</th><th>CHIP / MODULE</th><th>CAT</th><th>VOLT</th><th>NOTES</th><th></th></tr>
              </thead>
              <tbody>
                ${matches
                  .map(
                    (d) => `<tr>
                      <td class="mono-strong">${d.hex}</td>
                      <td class="mono-dim">${d.altHex || "Fixed"}</td>
                      <td><strong>${escapeHtml(d.chip)}</strong></td>
                      <td><span class="part-cat">${d.category}</span></td>
                      <td class="mono-dim">${d.voltage}</td>
                      <td class="mono-dim">${escapeHtml(d.notes)}</td>
                      <td><button class="btn btn-ghost btn-xs" data-i2c-probe="${d.hex}" data-i2c-chip="${escapeAttr(d.chip)}">+ PROBE</button></td>
                    </tr>`
                  )
                  .join("")}
              </tbody>
            </table>
          </div>
        </div>

        <div class="i2c-matrix-card">
          <div class="panel-title">QUICK I2C BUS CONFLICT CHECKER (COMMA-SEPARATED CHIPS OR HEX)</div>
          <div class="parts-filter-row" style="margin-top:8px">
            <input id="i2c-conflict-in" class="hero-search" type="text" value="${escapeAttr(this.i2cCheckInput)}" placeholder="e.g. MPU6050, DS3231, 0x3C, BME280, INA219, PCA9685" />
          </div>
          <div id="i2c-conflict-out" class="i2c-conflict-out"></div>
        </div>

        <div class="bus-cheatsheet-grid">
          <div class="bus-cheat-card">
            <div class="bus-cheat-title">I2C / TWI</div>
            <div class="mono-dim">Std: 100 kHz · Fast: 400 kHz · Fast+: 1 MHz · Pull-ups: 2.2k–4.7kΩ to VDD · Max bus cap: 400 pF</div>
          </div>
          <div class="bus-cheat-card">
            <div class="bus-cheat-title">SPI MODES 0–3</div>
            <div class="mono-dim">Mode 0 (CPOL=0, CPHA=0) most common · Full duplex MOSI/MISO/SCK + 1 dedicated CS per slave</div>
          </div>
          <div class="bus-cheat-card">
            <div class="bus-cheat-title">UART / RS-485</div>
            <div class="mono-dim">8N1 = 10 bits/byte · Keep baud clock error &lt;2% · RS-485: 120 Ω termination + DE/RE direction pin</div>
          </div>
          <div class="bus-cheat-card">
            <div class="bus-cheat-title">CAN 2.0 / TWAI</div>
            <div class="mono-dim">125k–1 Mbps · 120 Ω resistors at BOTH ends (60 Ω measured) · Keep stub lengths &lt;30 cm @ 1 Mbps</div>
          </div>
        </div>
      </div>
    `;

    const renderConflictCheck = () => {
      const out = this.root.querySelector("#i2c-conflict-out");
      if (!out) return;
      const res = checkI2cAddressList(this.i2cCheckInput);
      if (res.resolved.length === 0 && res.unresolved.length === 0) {
        out.innerHTML = `<span class="mono-dim">Enter chip names or hex addresses separated by commas to verify bus conflicts.</span>`;
        return;
      }
      const blocks: string[] = [];
      if (res.collisions.length === 0) {
        blocks.push(`<div class="i2c-chk-ok">NO COLLISIONS (${res.resolved.length} devices): ${res.resolved.map((r) => `${escapeHtml(r.token)}=${r.hex}`).join(" · ")}</div>`);
      } else {
        for (const col of res.collisions) {
          blocks.push(`<div class="i2c-chk-err"><strong>COLLISION @ ${col.hex}</strong>: ${escapeHtml(col.tokens.join(" vs "))} — ${escapeHtml(col.fixHint)}</div>`);
        }
      }
      if (res.unresolved.length > 0) {
        blocks.push(`<div class="mono-dim" style="margin-top:4px">Unrecognized: ${escapeHtml(res.unresolved.join(", "))}</div>`);
      }
      out.innerHTML = blocks.join("");
    };
    renderConflictCheck();

    const confInp = this.root.querySelector("#i2c-conflict-in") as HTMLInputElement | null;
    confInp?.addEventListener("input", () => {
      this.i2cCheckInput = confInp.value;
      renderConflictCheck();
    });

    const sInp = this.root.querySelector("#i2c-ref-search") as HTMLInputElement | null;
    sInp?.addEventListener("input", () => {
      this.i2cSearch = sInp.value;
      this.i2cSelectedAddr = null;
      const pos = sInp.selectionStart || this.i2cSearch.length;
      this.render();
      const next = this.root.querySelector("#i2c-ref-search") as HTMLInputElement | null;
      if (next) { next.focus(); next.setSelectionRange(pos, pos); }
    });
    this.root.querySelector("#btn-i2c-clear")?.addEventListener("click", () => {
      this.i2cSelectedAddr = null;
      this.render();
    });
    this.root.querySelectorAll<HTMLElement>("[data-i2c-addr]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const addr = parseInt(btn.dataset.i2cAddr || "", 10);
        if (!Number.isFinite(addr)) return;
        this.i2cSelectedAddr = this.i2cSelectedAddr === addr ? null : addr;
        this.render();
      });
    });
    this.root.querySelectorAll<HTMLElement>("[data-i2c-probe]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const hex = btn.dataset.i2cProbe || "0x68";
        const chip = btn.dataset.i2cChip || "I2C Device";
        const snippet = `// ASTRO I2C Probe — ${chip} (${hex})\n#include <Wire.h>\n\nbool probe_${hex.replace(/^0x/i, "")}() {\n  Wire.beginTransmission(${hex});\n  uint8_t err = Wire.endTransmission();\n  Serial.printf("[I2C] ${chip} @ ${hex}: %s\\n", err == 0 ? "ACK" : "NACK");\n  return err == 0;\n}\n`;
        this.onInsertCode(`${chip} Probe`, snippet);
      });
    });
  }

  private renderPinoutsView() {
    const board = MCU_PINOUT_DB.find((b) => b.id === this.pinoutBoard) || MCU_PINOUT_DB[0];
    const filters: Array<typeof this.pinoutFilter> = ["ALL", "SAFE", "BUS", "ADC", "PWM", "HAZARD"];
    const rows = board.pins.filter((p) => {
      if (this.pinoutFilter === "ALL") return true;
      if (this.pinoutFilter === "SAFE") return p.safety === "SAFE" || p.safety === "5V_TOLERANT";
      if (this.pinoutFilter === "BUS") return p.buses.some((b) => /I2C|SPI|UART|CAN|USB/i.test(b));
      if (this.pinoutFilter === "ADC") return p.adc !== "None";
      if (this.pinoutFilter === "PWM") return p.pwm;
      return p.safety === "FLASH_FATAL" || p.safety === "STRAPPING" || p.safety === "INPUT_ONLY" || p.safety === "ADC2_WIFI";
    });

    this.root.innerHTML = `
      <div class="parts-shell">
        <div class="parts-filter-bar">
          <div class="parts-filter-row">
            <div class="parts-filters">
              ${MCU_PINOUT_DB.map((b) => `<button class="btn btn-ghost ${b.id === board.id ? "active" : ""}" data-pinboard="${b.id}">${escapeHtml(b.name.split(" (")[0])}</button>`).join("")}
            </div>
            <div class="parts-filter-right">
              <button id="btn-copy-pinout-md" class="btn btn-ghost btn-xs">COPY PINOUT MD</button>
            </div>
          </div>
          <div class="parts-filter-row parts-bus-row">
            <span class="mono-dim" style="font-size:10px;letter-spacing:.08em">FILTER:</span>
            <div class="parts-filters">
              ${filters.map((f) => `<button class="btn btn-ghost btn-xs ${this.pinoutFilter === f ? "active" : ""}" data-pinfilt="${f}">${f}</button>`).join("")}
            </div>
            <div class="parts-filter-right mono-dim" style="font-size:10.5px">
              ${escapeHtml(board.mcu)} · ${escapeHtml(board.logicV)} · ${escapeHtml(board.maxPinMa)}
            </div>
          </div>
        </div>

        <div class="i2c-table-card">
          <div class="panel-title">${escapeHtml(board.name.toUpperCase())} — BOOT &amp; PERIPHERAL SAFETY MATRIX</div>
          <div class="mono-dim" style="margin:6px 0 10px">${escapeHtml(board.summary)}</div>
          <div class="i2c-table-wrap">
            <table class="i2c-table">
              <thead>
                <tr><th>PIN</th><th>BUSES / FUNCTIONS</th><th>ADC</th><th>PWM</th><th>SAFETY</th><th>ENGINEERING NOTES</th></tr>
              </thead>
              <tbody>
                ${rows
                  .map(
                    (p) => `<tr>
                      <td class="mono-strong">${escapeHtml(p.pin)}</td>
                      <td>${p.buses.map((b) => `<span class="part-cat" style="margin-right:4px">${escapeHtml(b)}</span>`).join("")}</td>
                      <td class="mono-dim">${escapeHtml(p.adc)}</td>
                      <td class="mono-dim">${p.pwm ? "YES" : "NO"}</td>
                      <td><span class="pin-safety-tag tag-${p.safety.toLowerCase()}">${p.safety.replace(/_/g, " ")}</span></td>
                      <td class="mono-dim">${escapeHtml(p.notes)}</td>
                    </tr>`
                  )
                  .join("")}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    this.root.querySelectorAll<HTMLElement>("[data-pinboard]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.pinoutBoard = (btn.dataset.pinboard as typeof this.pinoutBoard) || "esp32";
        this.render();
      });
    });
    this.root.querySelectorAll<HTMLElement>("[data-pinfilt]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.pinoutFilter = (btn.dataset.pinfilt as typeof this.pinoutFilter) || "ALL";
        this.render();
      });
    });
    this.root.querySelector("#btn-copy-pinout-md")?.addEventListener("click", () => {
      const md = [
        `## ${board.name} Pinout (${board.logicV})`,
        `| Pin | Buses | ADC | PWM | Safety | Notes |`,
        `| --- | --- | --- | --- | --- | --- |`,
        ...board.pins.map((p) => `| ${p.pin} | ${p.buses.join(", ")} | ${p.adc} | ${p.pwm ? "Yes" : "No"} | ${p.safety} | ${p.notes} |`),
      ].join("\n");
      navigator.clipboard?.writeText(md).catch(() => {});
      this.onToast?.(`Copied ${board.name} pinout table (Markdown)`, "ok");
    });
  }

  private bindCalculators() {
    const num = (id: string) => parseFloat((this.root.querySelector(`#${id}`) as HTMLInputElement | HTMLSelectElement)?.value || "0") || 0;
    const str = (id: string) => ((this.root.querySelector(`#${id}`) as HTMLInputElement | HTMLSelectElement)?.value || "").trim();
    let latestRcCpp = "";
    let latestNtcCpp = "";

    const recalc = () => {
      // 1. Resistor 4-band + SMD
      const r4 = decode4BandResistor(num("c-res-d1"), num("c-res-d2"), num("c-res-m") || 100, 5);
      const smd = decodeSmdResistorCode(str("c-res-smd"));
      const resSvgEl = this.root.querySelector("#c-res-svg");
      if (resSvgEl) {
        resSvgEl.innerHTML = `<svg viewBox="0 0 220 44" width="100%" height="38" aria-label="Resistor color bands">
          <line x1="6" y1="22" x2="44" y2="22" stroke="#94a3b8" stroke-width="3"/>
          <line x1="176" y1="22" x2="214" y2="22" stroke="#94a3b8" stroke-width="3"/>
          <rect x="44" y="8" width="132" height="28" rx="9" fill="#d6b37c" stroke="#8b6f47" stroke-width="1.4"/>
          <rect x="64" y="8" width="12" height="28" fill="${r4.bands[0]}"/>
          <rect x="90" y="8" width="12" height="28" fill="${r4.bands[1]}"/>
          <rect x="116" y="8" width="12" height="28" fill="${r4.bands[2]}"/>
          <rect x="150" y="8" width="10" height="28" fill="${r4.bands[3]}"/>
        </svg>`;
      }
      const resOut = this.root.querySelector("#c-res-out");
      if (resOut) {
        resOut.textContent = smd.ok
          ? `4-Band: ${r4.formatted} · SMD "${str("c-res-smd").toUpperCase()}" = ${smd.formatted}`
          : `4-Band: ${r4.formatted} · ${smd.error}`;
      }

      // 2. RC Filter
      const rc = computeRcFilter(num("c-rc-r"), num("c-rc-c"), num("c-rc-fs") || 1000);
      latestRcCpp = rc.cppSnippet;
      const rcEl = this.root.querySelector("#c-rc-out");
      if (rcEl) rcEl.textContent = `fc ${rc.cutoffHz.toFixed(1)} Hz · tau ${rc.tauMs.toFixed(2)} ms · PT1 alpha ${rc.pt1AlphaAt1kHz.toFixed(4)}`;

      // 3. IPC-2221 PCB Trace Width
      const pcb = computePcbTraceWidth(num("c-pcb-a"), num("c-pcb-oz") || 1, num("c-pcb-dt") || 10);
      const pcbEl = this.root.querySelector("#c-pcb-out");
      if (pcbEl) pcbEl.textContent = `Ext: ${pcb.extWidthMm.toFixed(2)} mm (${pcb.extWidthMil.toFixed(0)} mil) · Int: ${pcb.intWidthMm.toFixed(2)} mm · ${pcb.resistanceOhmPerM.toFixed(2)} Ω/m`;

      // 4. MOSFET Thermal
      const mos = computeMosfetThermal(num("c-mos-a"), num("c-mos-rds"), num("c-mos-rth") || 62);
      const mosEl = this.root.querySelector("#c-mos-out");
      if (mosEl) {
        mosEl.textContent = `${mos.powerWatts.toFixed(2)} W · Tj ${mos.junctionTempC.toFixed(0)}°C — ${mos.advice}`;
        mosEl.classList.toggle("calc-warn", mos.status !== "safe");
      }

      // 5. Diff-Drive Kinematics
      const ddParts = str("c-dd-rpm").split(/[\/,\s]+/).map(Number).filter(Number.isFinite);
      const dd = computeDiffDriveKinematics(num("c-dd-dia") || 65, num("c-dd-trk") || 200, ddParts[0] ?? 120, ddParts[1] ?? 150, num("c-dd-ppr") || 600);
      const ddEl = this.root.querySelector("#c-dd-out");
      if (ddEl) {
        const radStr = dd.turnRadiusM === null ? "Straight" : `R ${dd.turnRadiusM.toFixed(2)} m`;
        ddEl.textContent = `${dd.linearMps.toFixed(2)} m/s · ${dd.angularRadPerSec.toFixed(2)} rad/s · ${radStr} · ${dd.mmPerTick.toFixed(3)} mm/tick`;
      }

      // 6. Solar Off-Grid
      const solParts = str("c-sol-hd").split(/[\/,\s]+/).map(Number).filter(Number.isFinite);
      const sol = computeSolarOffGridSizing(num("c-sol-ma"), num("c-sol-v") || 3.7, solParts[0] ?? 4, solParts[1] ?? 3);
      const solEl = this.root.querySelector("#c-sol-out");
      if (solEl) solEl.textContent = `${sol.dailyWh.toFixed(2)} Wh/day · Panel >= ${sol.recommendedPanelW.toFixed(1)} W · Batt >= ${Math.round(sol.recommendedBatteryMah)} mAh`;

      // 7. ADC Quantization
      const adc = computeAdcQuantization(num("c-adc-v") || 3.3, num("c-adc-b") || 12, num("c-adc-g") || 1);
      const adcEl = this.root.querySelector("#c-adc-out");
      if (adcEl) adcEl.textContent = `${adc.steps.toLocaleString()} steps · ${adc.lsbMv.toFixed(3)} mV/LSB · Input ${adc.inputLsbMv.toFixed(2)} mV/LSB (Max ${adc.maxMeasurableV.toFixed(1)}V)`;

      // 8. LDO vs Buck
      const lb = computeLdoVsBuck(num("c-lb-vin") || 12, num("c-lb-vout") || 3.3, num("c-lb-ma"));
      const lbEl = this.root.querySelector("#c-lb-out");
      if (lbEl) {
        lbEl.textContent = `LDO: ${lb.ldoEfficiencyPct.toFixed(1)}% (${lb.ldoHeatWatts.toFixed(2)}W) vs Buck: ${lb.buckHeatWatts.toFixed(2)}W (${lb.batterySavingsPct.toFixed(0)}% saved)${lb.recommendBuck ? " — Use Buck!" : " — LDO OK"}`;
        lbEl.classList.toggle("calc-warn", lb.recommendBuck);
      }

      // 9. Wheel Speed
      const rpm = Math.max(0, num("c-rpm"));
      const gear = Math.max(num("c-gear"), 0.01);
      const dia = Math.max(0, num("c-dia"));
      const rpmOut = rpm / gear;
      const mps = (rpmOut / 60) * Math.PI * (dia / 1000);
      const wheelEl = this.root.querySelector("#c-wheel-out");
      if (wheelEl) wheelEl.textContent = `${mps.toFixed(2)} m/s · ${(mps * 3.6).toFixed(2)} km/h · ${rpmOut.toFixed(0)} RPM out`;

      // 10. LiPo Runtime
      const cells = Math.max(1, num("c-cells"));
      const mah = Math.max(0, num("c-mah"));
      const amps = Math.max(num("c-amps"), 0.05);
      const mins = ((mah / 1000) * 0.8 / amps) * 60;
      const lipoEl = this.root.querySelector("#c-lipo-out");
      if (lipoEl) lipoEl.textContent = `${mins.toFixed(1)} min (80% DoD) · ${(cells * 3.7).toFixed(1)}V nom · ${(cells * 3.3).toFixed(1)}V cutoff`;

      // 11. ESP32 LEDC PWM
      const freq = Math.max(1, num("c-pwm"));
      const rawBits = Math.floor(Math.log2(80_000_000 / freq));
      const maxBits = Number.isFinite(rawBits) ? Math.min(16, Math.max(1, rawBits)) : 1;
      const pwmEl = this.root.querySelector("#c-pwm-out");
      if (pwmEl) pwmEl.textContent = `Max ${maxBits}-bit (${(1 << maxBits).toLocaleString()} steps) @ 80 MHz APB`;

      // 12. ADC Battery Voltage Divider
      const vin = Math.max(0, num("c-vin"));
      const r1 = Math.max(0, num("c-r1")), r2 = Math.max(0, num("c-r2"));
      const vout = vin * (r2 / Math.max(r1 + r2, 0.001));
      const safe = vout <= 3.3;
      const divEl = this.root.querySelector("#c-div-out");
      if (divEl) {
        divEl.textContent = `Vout: ${vout.toFixed(2)}V (${safe ? "Safe for 3.3V ESP32 ADC [OK]" : "EXCEEDS 3.3V! Increase R1 [WARN]"})`;
        divEl.classList.toggle("calc-warn", !safe);
      }

      // 13. CRC-16
      const crcEl = this.root.querySelector("#c-crc-out");
      if (crcEl) {
        const bytes = parseHexBytes(str("c-crc-hex"));
        if (bytes.length === 0) {
          crcEl.textContent = "Enter space-separated hex bytes (e.g. A5 01 00 02)";
        } else {
          const ccitt = computeCrc16Ccitt(bytes).toString(16).toUpperCase().padStart(4, "0");
          const modbus = computeCrc16Modbus(bytes).toString(16).toUpperCase().padStart(4, "0");
          crcEl.textContent = `CCITT: 0x${ccitt} · Modbus: 0x${modbus} (${bytes.length}B)`;
        }
      }

      // 14. Float32
      const f32El = this.root.querySelector("#c-f32-out");
      if (f32El) {
        const raw = str("c-f32-in");
        if (/^0x[0-9a-f]{1,8}$/i.test(raw)) {
          const val = hexToFloat32(raw);
          f32El.textContent = `Float32 = ${Number.isFinite(val) ? val.toPrecision(7) : String(val)}`;
        } else {
          const f = parseFloat(raw);
          if (Number.isFinite(f)) {
            const info = float32ToHex(f);
            f32El.textContent = `${info.hex} · LE: ${info.leBytes}`;
          } else {
            f32El.textContent = "Enter decimal float (3.14) or 0xHEX";
          }
        }
      }

      // 15. I2C 7-bit <-> 8-bit
      const i2cEl = this.root.querySelector("#c-i2c-out");
      if (i2cEl) i2cEl.textContent = formatI2cAddressInfo(str("c-i2c-in"));

      // 16. I2C Pull-Up
      const rpEl = this.root.querySelector("#c-i2c-rp-out");
      if (rpEl) {
        const rp = computeI2cPullupWindow(num("c-i2c-vdd"), num("c-i2c-khz"), num("c-i2c-cap"));
        rpEl.textContent = rp.summary;
        rpEl.classList.toggle("calc-warn", !rp.valid);
      }

      // 17. AWG Drop
      const awgEl = this.root.querySelector("#c-awg-out");
      if (awgEl) {
        const wd = computeWireVoltageDrop(num("c-awg"), num("c-wire-m"), num("c-wire-a"));
        awgEl.textContent = wd.summary;
        awgEl.classList.toggle("calc-warn", wd.brownoutRisk);
      }

      // 18. Deep Sleep
      const dsEl = this.root.querySelector("#c-ds-out");
      if (dsEl) {
        const wakeParts = str("c-ds-wake").split(/[\/,\s]+/).map(Number).filter(Number.isFinite);
        const ds = computeDeepSleepBatteryDays(num("c-ds-mah"), num("c-ds-ua"), wakeParts[0] ?? 120, wakeParts[1] ?? 4, wakeParts[2] ?? 15);
        dsEl.textContent = ds.summary;
        dsEl.classList.toggle("calc-warn", ds.sleepDrainWarning);
      }

      // 19. LED Resistor
      const ledEl = this.root.querySelector("#c-led-out");
      if (ledEl) {
        const lr = computeLedResistor(num("c-led-vs"), num("c-led-vf"), num("c-led-ma"));
        ledEl.textContent = lr.summary;
        ledEl.classList.toggle("calc-warn", lr.gpioOverload);
      }

      // 20. CAN Bus
      const canEl = this.root.querySelector("#c-can-out");
      if (canEl) {
        const cb = computeCanBusUtilization(num("c-can-baud"), num("c-can-hz"), num("c-can-bytes"));
        canEl.textContent = cb.summary;
        canEl.classList.toggle("calc-warn", cb.saturated);
      }

      // 21. Stepper
      const stpEl = this.root.querySelector("#c-stp-out");
      if (stpEl) {
        const st = computeStepperStepRate(num("c-stp-spr"), num("c-stp-ms"), num("c-stp-rpm"));
        stpEl.textContent = st.summary;
        stpEl.classList.toggle("calc-warn", st.resonanceRisk || st.avrOverload);
      }

      // 22. LiPo Sag
      const sagEl = this.root.querySelector("#c-sag-out");
      if (sagEl) {
        const parts = str("c-sag-cap").split(/[\/,\s]+/).map(Number).filter(Number.isFinite);
        const sg = computeLipoDischarge(num("c-sag-s"), parts[0] ?? 2200, parts[1] ?? 35, num("c-sag-a"));
        sagEl.textContent = sg.summary;
        sagEl.classList.toggle("calc-warn", sg.overload || sg.brownoutRisk);
      }

      // 23. 555 Timer Astable
      const t555El = this.root.querySelector("#c-555-out");
      if (t555El) {
        const t5 = compute555Astable(num("c-555-r1"), num("c-555-r2"), num("c-555-c"));
        t555El.textContent = `${t5.freqHz.toFixed(1)} Hz · ${t5.dutyPct.toFixed(1)}% duty · T ${t5.periodMs.toFixed(2)} ms (H ${t5.tHighMs.toFixed(2)} / L ${t5.tLowMs.toFixed(2)})`;
      }

      // 24. Buck Converter Inductor
      const bkEl = this.root.querySelector("#c-bk-out");
      if (bkEl) {
        const vParts = str("c-bk-v").split(/[\/,\s]+/).map(Number).filter(Number.isFinite);
        const bk = computeBuckInductor(vParts[0] ?? 12, vParts[1] ?? 5, num("c-bk-i") || 2, num("c-bk-f") || 500);
        bkEl.textContent = `L >= ${bk.inductanceUh.toFixed(1)} µH · Ripple ${bk.rippleAmps.toFixed(2)}A · Ipeak ${bk.peakInductorAmps.toFixed(2)}A (D ${(bk.dutyCycle * 100).toFixed(0)}%)`;
      }

      // 25. UART Baud Rate Error
      const ubEl = this.root.querySelector("#c-ub-out");
      if (ubEl) {
        const ub = computeUartBaudError(num("c-ub-cpu") || 16, num("c-ub-baud") || 115200);
        ubEl.textContent = `Div ${ub.divisor} · ${Math.round(ub.actualBaud).toLocaleString()} bps (${ub.errorPct >= 0 ? "+" : ""}${ub.errorPct.toFixed(2)}% err ${ub.safe ? "[OK]" : "— Framing Risk!"})`;
        ubEl.classList.toggle("calc-warn", !ub.safe);
      }

      // 26. SPI Clock & Frame Time
      const spiEl = this.root.querySelector("#c-spi-out");
      if (spiEl) {
        const sp = computeSpiTransfer(num("c-spi-bus") || 80, num("c-spi-div") || 4, num("c-spi-b") || 1024);
        spiEl.textContent = `${sp.spiClockMhz.toFixed(1)} MHz · ${sp.transferUs.toFixed(0)} µs/frame · ~${Math.round(sp.maxFramesPerSec).toLocaleString()} FPS max`;
      }

      // 27. Decoupling & Bulk Holdup Cap
      const capEl = this.root.querySelector("#c-cap-out");
      if (capEl) {
        const cp = computeDecouplingCap(num("c-cap-ma"), num("c-cap-dv") || 0.15, num("c-cap-ms") || 0.5);
        capEl.textContent = `Min ${cp.minCapUf.toFixed(0)} µF -> Pick ${cp.recommendedStandardUf} µF · ${cp.advice}`;
      }

      // 28. NTC Thermistor Beta
      const ntcEl = this.root.querySelector("#c-ntc-out");
      if (ntcEl) {
        const ntc = computeNtcThermistor(num("c-ntc-r") || 4500, num("c-ntc-r0") || 10000, num("c-ntc-b") || 3950);
        latestNtcCpp = ntc.cppSnippet;
        ntcEl.textContent = `${ntc.tempC.toFixed(1)} °C (${ntc.tempF.toFixed(1)} °F)`;
      }
    };

    this.root.querySelectorAll(".calc-card input, .calc-card select").forEach((inp) => {
      inp.addEventListener("input", recalc);
      inp.addEventListener("change", recalc);
    });
    this.root.querySelectorAll<HTMLElement>(".calc-out").forEach((outEl) => {
      outEl.title = "Click to copy result";
      outEl.style.cursor = "pointer";
      outEl.addEventListener("click", () => {
        const txt = outEl.textContent?.trim() || "";
        if (!txt) return;
        navigator.clipboard?.writeText(txt).catch(() => {});
        this.onToast?.("Copied calculator output", "ok");
      });
    });
    this.root.querySelector("#btn-insert-rc")?.addEventListener("click", () => {
      if (latestRcCpp) this.onInsertCode("PT1 Low-Pass Filter", latestRcCpp);
    });
    this.root.querySelector("#btn-insert-ntc")?.addEventListener("click", () => {
      if (latestNtcCpp) this.onInsertCode("NTC Thermistor Beta", latestNtcCpp);
    });
    recalc();
  }
}

export function parseHexBytes(input: string): Uint8Array {
  const tokens = input
    .replace(/0x/gi, "")
    .split(/[\s,;]+/)
    .filter(Boolean);
  const bytes: number[] = [];
  for (const tok of tokens) {
    if (!/^[0-9a-f]{1,2}$/i.test(tok)) return new Uint8Array();
    bytes.push(parseInt(tok, 16) & 0xff);
  }
  return new Uint8Array(bytes);
}

/** CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF — matches ASTRO COBS telemetry protocol). */
export function computeCrc16Ccitt(data: Uint8Array): number {
  let crc = 0xffff;
  for (let i = 0; i < data.length; i++) {
    crc ^= data[i] << 8;
    for (let b = 0; b < 8; b++) {
      crc = (crc & 0x8000) !== 0 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc;
}

/** CRC-16/MODBUS (poly 0xA001 reflected, init 0xFFFF). */
export function computeCrc16Modbus(data: Uint8Array): number {
  let crc = 0xffff;
  for (let i = 0; i < data.length; i++) {
    crc ^= data[i];
    for (let b = 0; b < 8; b++) {
      crc = (crc & 0x0001) !== 0 ? ((crc >>> 1) ^ 0xa001) & 0xffff : (crc >>> 1) & 0xffff;
    }
  }
  return crc;
}

export function float32ToHex(val: number): { hex: string; leBytes: string } {
  const buf = new ArrayBuffer(4);
  const view = new DataView(buf);
  view.setFloat32(0, val, false);
  const u32 = view.getUint32(0, false);
  const hex = "0x" + u32.toString(16).toUpperCase().padStart(8, "0");
  const leBytes = [3, 2, 1, 0]
    .map((i) => view.getUint8(i).toString(16).toUpperCase().padStart(2, "0"))
    .join(" ");
  return { hex, leBytes };
}

export function hexToFloat32(hexStr: string): number {
  const clean = hexStr.trim().replace(/^0x/i, "");
  const u32 = parseInt(clean, 16) >>> 0;
  const buf = new ArrayBuffer(4);
  const view = new DataView(buf);
  view.setUint32(0, u32, false);
  return view.getFloat32(0, false);
}

const KNOWN_I2C_DEVICES: Record<number, string> = {
  0x29: "VL53L0X ToF",
  0x36: "AS5600 Encoder",
  0x3c: "SSD1306 OLED",
  0x40: "PCA9685 / INA219",
  0x4a: "BNO08x IMU",
  0x68: "MPU6050 / DS3231",
  0x76: "BME280 / BMP280",
  0x77: "BME280 Alt",
};

export function formatI2cAddressInfo(input: string): string {
  const clean = input.trim().replace(/^0x/i, "");
  const addr = parseInt(clean, 16);
  if (!Number.isFinite(addr) || addr < 0x03 || addr > 0x77) {
    return "Enter valid 7-bit I2C addr (0x03–0x77)";
  }
  const w = ((addr << 1) & 0xfe).toString(16).toUpperCase().padStart(2, "0");
  const r = (((addr << 1) | 1) & 0xff).toString(16).toUpperCase().padStart(2, "0");
  const bin = addr.toString(2).padStart(7, "0");
  const hint = KNOWN_I2C_DEVICES[addr] ? ` (${KNOWN_I2C_DEVICES[addr]})` : "";
  return `W: 0x${w} · R: 0x${r} · bin: ${bin}${hint}`;
}

export interface I2cPullupResult {
  valid: boolean;
  rpMinOhm: number;
  rpMaxOhm: number;
  recommendedOhm: number | null;
  summary: string;
}

/**
 * Computes NXP/TI I2C pull-up resistor window:
 *   Rp_min = (Vdd - 0.4V) / 3 mA
 *   Rp_max = t_r(max) / (0.8473 * C_bus)
 * where t_r(max) = 1000ns (100kHz), 300ns (400kHz), 120ns (1MHz).
 */
export function computeI2cPullupWindow(vddV: number, clockKhz: number, capPf: number): I2cPullupResult {
  const vdd = Math.max(1.8, Math.min(5.5, Number.isFinite(vddV) ? vddV : 3.3));
  const clk = Math.max(10, Number.isFinite(clockKhz) ? clockKhz : 400);
  const cap = Math.max(10, Number.isFinite(capPf) ? capPf : 100);

  const trNs = clk > 500 ? 120 : clk > 150 ? 300 : 1000;
  const iolA = clk > 500 ? 0.02 : 0.003;
  const rpMinOhm = Math.round((vdd - 0.4) / iolA);
  const rpMaxOhm = Math.round((trNs * 1e-9) / (0.8473 * cap * 1e-12));

  if (cap > 400 || rpMinOhm > rpMaxOhm) {
    return {
      valid: false,
      rpMinOhm,
      rpMaxOhm,
      recommendedOhm: null,
      summary: `Out of spec (Rp_min ${(rpMinOhm / 1000).toFixed(2)}k > Rp_max ${(rpMaxOhm / 1000).toFixed(2)}k) — lower clock or add LTC4311 buffer [WARN]`,
    };
  }

  const stdValues = [1000, 1500, 2200, 3300, 4700, 6800, 10000];
  const target = Math.sqrt(rpMinOhm * rpMaxOhm);
  const fitting = stdValues.filter((r) => r >= rpMinOhm && r <= rpMaxOhm);
  const recommendedOhm =
    fitting.length > 0
      ? fitting.reduce((best, cur) => (Math.abs(cur - target) < Math.abs(best - target) ? cur : best), fitting[0])
      : Math.round(target);

  return {
    valid: true,
    rpMinOhm,
    rpMaxOhm,
    recommendedOhm,
    summary: `Window: ${(rpMinOhm / 1000).toFixed(2)}k–${(rpMaxOhm / 1000).toFixed(2)}kΩ · Pick ${(recommendedOhm / 1000).toFixed(1)} kΩ [OK]`,
  };
}

export interface WireDropResult {
  ohmRoundTrip: number;
  dropV: number;
  brownoutRisk: boolean;
  summary: string;
}

const AWG_OHM_PER_M: Record<number, number> = {
  12: 0.00521,
  14: 0.00829,
  16: 0.01317,
  18: 0.02095,
  20: 0.03331,
  22: 0.05296,
  24: 0.08422,
  26: 0.1339,
  28: 0.2129,
  30: 0.3386,
};

/** Computes round-trip copper wire resistance & voltage drop (V+ and GND return). */
export function computeWireVoltageDrop(awg: number, lengthM: number, amps: number): WireDropResult {
  const clampedAwg = Math.max(12, Math.min(30, Math.round((Number.isFinite(awg) ? awg : 24) / 2) * 2));
  const len = Math.max(0.05, Number.isFinite(lengthM) ? lengthM : 1.0);
  const current = Math.max(0, Number.isFinite(amps) ? amps : 0.5);
  const ohmPerM = AWG_OHM_PER_M[clampedAwg] ?? 0.08422;
  const ohmRoundTrip = ohmPerM * len * 2;
  const dropV = ohmRoundTrip * current;
  const brownoutRisk = dropV >= 0.35;
  const summary = brownoutRisk
    ? `Drop: ${dropV.toFixed(2)}V (${ohmRoundTrip.toFixed(2)}Ω) — Brownout risk! Use thicker AWG [WARN]`
    : `Drop: ${dropV.toFixed(2)}V (${ohmRoundTrip.toFixed(2)}Ω round-trip, ${clampedAwg} AWG) [OK]`;
  return { ohmRoundTrip, dropV, brownoutRisk, summary };
}

export interface DeepSleepBatteryResult {
  avgMa: number;
  days: number;
  sleepDrainWarning: boolean;
  summary: string;
}

/**
 * Estimates usable 80%-DoD battery runtime for duty-cycled IoT / Greenhouse Deep-Sleep nodes.
 */
export function computeDeepSleepBatteryDays(
  capacityMah: number,
  sleepUa: number,
  wakeMa: number,
  wakeSec: number,
  periodMin: number
): DeepSleepBatteryResult {
  const cap = Math.max(50, Number.isFinite(capacityMah) ? capacityMah : 2500) * 0.8;
  const sMa = Math.max(0.001, (Number.isFinite(sleepUa) ? sleepUa : 50) / 1000);
  const wMa = Math.max(1, Number.isFinite(wakeMa) ? wakeMa : 120);
  const periodSec = Math.max(5, (Number.isFinite(periodMin) ? periodMin : 15) * 60);
  const wSec = Math.min(periodSec, Math.max(0.1, Number.isFinite(wakeSec) ? wakeSec : 4));
  const duty = wSec / periodSec;
  const avgMa = wMa * duty + sMa * (1 - duty);
  const days = cap / Math.max(avgMa, 0.001) / 24;
  const sleepDrainWarning = sMa >= 1.0;
  const span = days >= 60 ? `${Math.round(days)} days (${(days / 30).toFixed(1)} mo)` : `${days.toFixed(1)} days`;
  const summary = sleepDrainWarning
    ? `Avg ${avgMa.toFixed(2)} mA · ${span} (High sleep drain — check AMS1117/LED! [WARN])`
    : `Avg ${avgMa.toFixed(2)} mA · ~${span} (80% DoD) [OK]`;
  return { avgMa, days, sleepDrainWarning, summary };
}

export interface CanBusUtilizationResult {
  bitTimeUs: number;
  bitsPerFrame: number;
  busLoadPct: number;
  saturated: boolean;
  summary: string;
}

/**
 * Computes CAN 2.0A / ESP32 TWAI bus utilization including worst-case bit-stuffing (~20% overhead).
 * Flags >70% load as saturated (risk of arbitration starvation / Bus-Off on robotics control buses).
 */
export function computeCanBusUtilization(
  baudKbps: number,
  frameRateHz: number,
  payloadBytes: number
): CanBusUtilizationResult {
  const baud = Math.max(10, Number.isFinite(baudKbps) ? baudKbps : 500);
  const hz = Math.max(1, Number.isFinite(frameRateHz) ? frameRateHz : 1000);
  const bytes = Math.max(0, Math.min(8, Math.round(Number.isFinite(payloadBytes) ? payloadBytes : 8)));
  const bitTimeUs = 1000 / baud;
  // Standard 11-bit CAN 2.0A: 47 overhead bits + 8*DLC payload + ~20% worst-case bit stuffing
  const baseBits = 47 + bytes * 8;
  const bitsPerFrame = Math.round(baseBits * 1.2);
  const busLoadPct = ((bitsPerFrame * hz) / (baud * 1000)) * 100;
  const saturated = busLoadPct > 70;
  const summary = saturated
    ? `Bit ${bitTimeUs.toFixed(2)} µs · ~${bitsPerFrame}b · ${busLoadPct.toFixed(1)}% LOAD (>70% saturation risk! [WARN])`
    : `Bit ${bitTimeUs.toFixed(2)} µs · ~${bitsPerFrame} bits/frame · ${busLoadPct.toFixed(1)}% load [OK]`;
  return { bitTimeUs, bitsPerFrame, busLoadPct, saturated, summary };
}

export interface LedResistorResult {
  exactOhm: number;
  standardOhm: number;
  powerMw: number;
  gpioOverload: boolean;
  summary: string;
}

/** Computes LED current-limiting resistor (E12 standard pick), power dissipation & GPIO pin safety. */
export function computeLedResistor(vsV: number, vfV: number, ifMa: number): LedResistorResult {
  const vs = Math.max(0.5, Number.isFinite(vsV) ? vsV : 3.3);
  const vf = Math.max(0.5, Number.isFinite(vfV) ? vfV : 2.0);
  const ma = Math.max(1, Number.isFinite(ifMa) ? ifMa : 10);
  if (vs <= vf) {
    return { exactOhm: 0, standardOhm: 0, powerMw: 0, gpioOverload: true, summary: "Vs must exceed LED Vf! [WARN]" };
  }
  const exactOhm = (vs - vf) / (ma / 1000);
  const e12 = [47, 68, 82, 100, 120, 150, 180, 220, 270, 330, 390, 470, 560, 680, 820, 1000, 1500, 2200];
  const standardOhm = e12.find((r) => r >= exactOhm) ?? Math.ceil(exactOhm / 100) * 100;
  const powerMw = (((vs - vf) * (vs - vf)) / standardOhm) * 1000;
  const gpioOverload = ma > 15;
  const summary = gpioOverload
    ? `${Math.round(exactOhm)} Ω -> Pick ${standardOhm} Ω (${Math.round(powerMw)} mW) · >15mA: use MOSFET/NPN! [WARN]`
    : `${Math.round(exactOhm)} Ω -> Pick ${standardOhm} Ω (${Math.round(powerMw)} mW) [OK]`;
  return { exactOhm, standardOhm, powerMw, gpioOverload, summary };
}

export interface StepperStepRateResult {
  fullStepsPerSec: number;
  stepsPerSec: number;
  stepIntervalUs: number;
  resonanceRisk: boolean;
  avrOverload: boolean;
  summary: string;
}

/** Computes stepper pulse frequency, period (µs), mid-band resonance (80–250 full-steps/s) & AVR AccelStepper 4kHz ceiling. */
export function computeStepperStepRate(stepsPerRev: number, microstepping: number, targetRpm: number): StepperStepRateResult {
  const spr = Math.max(12, Number.isFinite(stepsPerRev) ? stepsPerRev : 200);
  const ms = Math.max(1, Number.isFinite(microstepping) ? microstepping : 16);
  const rpm = Math.max(0.1, Number.isFinite(targetRpm) ? targetRpm : 180);
  const fullStepsPerSec = (spr * rpm) / 60;
  const stepsPerSec = fullStepsPerSec * ms;
  const stepIntervalUs = 1_000_000 / Math.max(stepsPerSec, 1);
  const resonanceRisk = fullStepsPerSec >= 80 && fullStepsPerSec <= 250 && ms <= 4;
  const avrOverload = stepsPerSec > 4000;
  const flags: string[] = [];
  if (resonanceRisk) flags.push("Mid-band resonance (use >=1/8 microstep) [WARN]");
  if (avrOverload) flags.push(">4 kHz: exceeds AVR AccelStepper — use ESP32/STM32/DMA");
  const summary = `${Math.round(stepsPerSec).toLocaleString()} Hz (${stepIntervalUs.toFixed(0)} µs/step)${flags.length ? " · " + flags.join(" · ") : " [OK]"}`;
  return { fullStepsPerSec, stepsPerSec, stepIntervalUs, resonanceRisk, avrOverload, summary };
}

export interface LipoDischargeResult {
  nominalV: number;
  maxContAmps: number;
  utilizationPct: number;
  sagV: number;
  loadedV: number;
  overload: boolean;
  brownoutRisk: boolean;
  summary: string;
}

/** Estimates LiPo max continuous discharge current, C-rate margin, and loaded pack voltage sag (assuming ~12 mΩ/cell IR). */
export function computeLipoDischarge(cellsS: number, capacityMah: number, cRating: number, peakLoadAmps: number, irMohmPerCell = 12): LipoDischargeResult {
  const s = Math.max(1, Math.min(16, Math.round(Number.isFinite(cellsS) ? cellsS : 4)));
  const ah = Math.max(0.1, (Number.isFinite(capacityMah) ? capacityMah : 2200) / 1000);
  const c = Math.max(1, Number.isFinite(cRating) ? cRating : 35);
  const amps = Math.max(0, Number.isFinite(peakLoadAmps) ? peakLoadAmps : 45);
  const ir = Math.max(1, Number.isFinite(irMohmPerCell) ? irMohmPerCell : 12);
  const nominalV = s * 3.7;
  const minSafeV = s * 3.3;
  const maxContAmps = ah * c;
  const utilizationPct = (amps / Math.max(maxContAmps, 0.1)) * 100;
  const packIrOhm = (s * ir) / 1000;
  const sagV = amps * packIrOhm;
  const loadedV = Math.max(0, nominalV - sagV);
  const overload = utilizationPct > 80;
  const brownoutRisk = loadedV < minSafeV;
  const warn = brownoutRisk
    ? `BROWNOUT <${minSafeV.toFixed(1)}V! [WARN]`
    : overload
    ? `>80% C-rate limit! [WARN]`
    : "[OK]";
  const summary = `Max ${maxContAmps.toFixed(0)}A (${utilizationPct.toFixed(0)}% C) · Sag ${sagV.toFixed(2)}V -> ${loadedV.toFixed(2)}V ${warn}`;
  return { nominalV, maxContAmps, utilizationPct, sagV, loadedV, overload, brownoutRisk, summary };
}

function escapeHtml(s: string): string { return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
function escapeAttr(s: string): string { return escapeHtml(s).replace(/"/g, "&quot;"); }
