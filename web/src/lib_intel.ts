/**
 * ASTRO Library Manager Pro — Pure Intelligence Engine
 * Zero-DOM module for:
 *  - Curated 37-library robotics & embedded catalog with full metadata
 *  - SemVer parsing, comparison, update classification & version pinning
 *  - Sketch #include parser (comment-aware), transitive dependency resolver,
 *    conflict & ESP32 Core v3 compatibility auditor, and Flash/RAM budget estimator
 *  - Custom GitHub URL / ZIP / Registry source validator & previewer
 *  - 6 Robotics Bundles & custom user profile helpers
 *  - Manifest generators (platformio.ini, sketch.yaml, idf_component.yml, astro-libs.lock.json)
 */

export type LibArch = "ALL" | "ESP32" | "ESP32-S3" | "AVR" | "RP2040" | "STM32" | "TEENSY";
export type LibBus = "I2C" | "SPI" | "UART" | "CAN" | "WIFI" | "BLE" | "MOTOR" | "DISPLAY" | "PWM" | "ONEWIRE" | "NONE";
export type LibCategory = "MOTOR" | "IMU" | "SENSOR" | "ACTUATOR" | "COMMS" | "DISPLAY" | "MATH" | "POWER" | "CORE";
export type Esp32V3Status = "NATIVE" | "COMPATIBLE" | "MIGRATION_NEEDED" | "INCOMPATIBLE";
export type MaintenanceTier = "ACTIVE" | "STABLE" | "LEGACY";
export type UpdateKind = "NONE" | "PATCH" | "MINOR" | "MAJOR";

export interface LibraryEntry {
  id: string;
  name: string;
  author: string;
  category: LibCategory;
  buses: LibBus[];
  latestVersion: string;
  availableVersions: string[];
  architectures: Exclude<LibArch, "ALL">[];
  header: string;
  altHeaders?: string[];
  dependencies: string[];
  flashKb: number;
  ramKb: number;
  license: string;
  maintenance: MaintenanceTier;
  esp32CoreV3: Esp32V3Status;
  esp32CoreV3Note?: string;
  popularity: number;
  repoUrl: string;
  platformioSpec: string;
  idfComponent?: string;
  sentence: string;
  conflictGroup?: string;
  minimalExample: string;
  /** True when dynamically merged from live Arduino registry search */
  fromRegistry?: boolean;
}

export interface InstalledLibRecord {
  name: string;
  version: string;
  pinned: boolean;
  installedAt: string;
  source?: "registry" | "git" | "zip" | "curated";
  customUrl?: string;
}

export interface CustomLibProfile {
  id: string;
  name: string;
  description: string;
  arch: LibArch;
  libraries: string[];
  createdAt: string;
}

export interface RoboticsBundle {
  id: string;
  name: string;
  tagline: string;
  targetArch: Exclude<LibArch, "ALL">;
  category: string;
  libraries: string[];
  notes: string;
}

export interface SemVerParts {
  major: number;
  minor: number;
  patch: number;
  prerelease: string;
}

export interface BoardMemoryBudget {
  arch: Exclude<LibArch, "ALL">;
  label: string;
  flashKb: number;
  ramKb: number;
  pioPlatform: string;
  pioBoard: string;
  arduinoFqbn: string;
}

export const BOARD_MEMORY_BUDGETS: Record<Exclude<LibArch, "ALL">, BoardMemoryBudget> = {
  ESP32: {
    arch: "ESP32",
    label: "ESP32 DevKit",
    flashKb: 1310,
    ramKb: 320,
    pioPlatform: "espressif32",
    pioBoard: "esp32dev",
    arduinoFqbn: "esp32:esp32:esp32",
  },
  "ESP32-S3": {
    arch: "ESP32-S3",
    label: "ESP32-S3",
    flashKb: 3072,
    ramKb: 512,
    pioPlatform: "espressif32",
    pioBoard: "esp32-s3-devkitc-1",
    arduinoFqbn: "esp32:esp32:esp32s3",
  },
  AVR: {
    arch: "AVR",
    label: "Arduino Uno (AVR)",
    flashKb: 32,
    ramKb: 2,
    pioPlatform: "atmelavr",
    pioBoard: "uno",
    arduinoFqbn: "arduino:avr:uno",
  },
  RP2040: {
    arch: "RP2040",
    label: "RP2040 Pico",
    flashKb: 2048,
    ramKb: 264,
    pioPlatform: "raspberrypi",
    pioBoard: "pico",
    arduinoFqbn: "rp2040:rp2040:rpipico",
  },
  STM32: {
    arch: "STM32",
    label: "STM32 Blue Pill",
    flashKb: 64,
    ramKb: 20,
    pioPlatform: "ststm32",
    pioBoard: "bluepill_f103c8",
    arduinoFqbn: "STMicroelectronics:stm32:GenF1",
  },
  TEENSY: {
    arch: "TEENSY",
    label: "Teensy 4.1",
    flashKb: 7936,
    ramKb: 1024,
    pioPlatform: "teensy",
    pioBoard: "teensy41",
    arduinoFqbn: "teensy:avr:teensy41",
  },
};

export function mapBoardIdToLibArch(boardIdOrFqbn: string): LibArch {
  const s = (boardIdOrFqbn || "").toLowerCase();
  if (s.includes("esp32s3") || s.includes("esp32-s3")) return "ESP32-S3";
  if (s.includes("esp32")) return "ESP32";
  if (s.includes("teensy")) return "TEENSY";
  if (s.includes("rp2040") || s.includes("pico")) return "RP2040";
  if (s.includes("stm32") || s.includes("bluepill")) return "STM32";
  if (s.includes("uno") || s.includes("avr") || s.includes("mega") || s.includes("nano")) return "AVR";
  return "ESP32";
}

export const CURATED_LIBS: LibraryEntry[] = [
  {
    id: "simple-foc",
    name: "Simple FOC",
    author: "Antun Skuric",
    category: "MOTOR",
    buses: ["MOTOR", "PWM", "SPI", "I2C"],
    latestVersion: "2.3.4",
    availableVersions: ["2.3.4", "2.3.3", "2.3.2", "2.3.0", "2.2.3"],
    architectures: ["ESP32", "ESP32-S3", "STM32", "RP2040", "TEENSY", "AVR"],
    header: "SimpleFOC.h",
    dependencies: [],
    flashKb: 42,
    ramKb: 4.5,
    license: "MIT",
    maintenance: "ACTIVE",
    esp32CoreV3: "NATIVE",
    esp32CoreV3Note: "v2.3.4+ supports ESP32 Core v3 MCPWM & LEDC APIs cleanly.",
    popularity: 98,
    repoUrl: "https://github.com/simplefoc/Arduino-FOC",
    platformioSpec: "askuric/Simple FOC",
    sentence: "Field Oriented Control (FOC) library for BLDC and stepper motors with closed-loop torque, velocity, and angle control.",
    minimalExample: `#include <SimpleFOC.h>\n\nBLDCMotor motor = BLDCMotor(7);\nBLDCDriver3PWM driver = BLDCDriver3PWM(25, 26, 27, 14);\n\nvoid setup() {\n  Serial.begin(115200);\n  driver.voltage_power_supply = 12;\n  driver.init();\n  motor.linkDriver(&driver);\n  motor.controller = MotionControlType::velocity_openloop;\n  motor.init();\n}\n\nvoid loop() {\n  motor.move(2.0f);\n}`,
  },
  {
    id: "esp32servo",
    name: "ESP32Servo",
    author: "Kevin Harrington",
    category: "ACTUATOR",
    buses: ["PWM", "MOTOR"],
    latestVersion: "3.0.5",
    availableVersions: ["3.0.5", "3.0.4", "1.2.1", "1.1.2"],
    architectures: ["ESP32", "ESP32-S3"],
    header: "ESP32Servo.h",
    dependencies: [],
    flashKb: 11,
    ramKb: 1.2,
    license: "LGPL-2.1",
    maintenance: "ACTIVE",
    esp32CoreV3: "NATIVE",
    esp32CoreV3Note: "v3.0.x migrated to ESP32 Core v3 ledcAttach() API.",
    popularity: 95,
    repoUrl: "https://github.com/madhephaestus/ESP32Servo",
    platformioSpec: "madhephaestus/ESP32Servo",
    sentence: "Hardware LEDC-backed Servo and ESC PWM driver specifically designed for ESP32 and ESP32-S3.",
    conflictGroup: "servo-driver",
    minimalExample: `#include <ESP32Servo.h>\n\nServo jointServo;\n\nvoid setup() {\n  jointServo.setPeriodHertz(50);\n  jointServo.attach(18, 500, 2400);\n}\n\nvoid loop() {\n  jointServo.write(90);\n  delay(500);\n}`,
  },
  {
    id: "arduino-servo",
    name: "Servo",
    author: "Michael Margolis / Arduino",
    category: "ACTUATOR",
    buses: ["PWM", "MOTOR"],
    latestVersion: "1.2.2",
    availableVersions: ["1.2.2", "1.2.1", "1.1.8"],
    architectures: ["AVR", "RP2040", "STM32", "TEENSY"],
    header: "Servo.h",
    dependencies: [],
    flashKb: 4,
    ramKb: 0.4,
    license: "LGPL-2.1",
    maintenance: "STABLE",
    esp32CoreV3: "INCOMPATIBLE",
    esp32CoreV3Note: "Standard AVR Servo.h fails to compile on ESP32; use ESP32Servo.h instead.",
    popularity: 92,
    repoUrl: "https://github.com/arduino-libraries/Servo",
    platformioSpec: "arduino-libraries/Servo",
    sentence: "Standard Arduino timer-interrupt Servo library for AVR, RP2040, STM32, and Teensy boards.",
    conflictGroup: "servo-driver",
    minimalExample: `#include <Servo.h>\n\nServo armServo;\n\nvoid setup() {\n  armServo.attach(9);\n}\n\nvoid loop() {\n  armServo.write(90);\n  delay(500);\n}`,
  },
  {
    id: "accelstepper",
    name: "AccelStepper",
    author: "Mike McCauley",
    category: "MOTOR",
    buses: ["MOTOR", "PWM"],
    latestVersion: "1.64.0",
    availableVersions: ["1.64.0", "1.61.0", "1.59.0"],
    architectures: ["ESP32", "ESP32-S3", "AVR", "RP2040", "STM32", "TEENSY"],
    header: "AccelStepper.h",
    dependencies: [],
    flashKb: 9,
    ramKb: 0.9,
    license: "GPL-3.0",
    maintenance: "STABLE",
    esp32CoreV3: "COMPATIBLE",
    popularity: 94,
    repoUrl: "https://github.com/waspinator/AccelStepper",
    platformioSpec: "waspinator/AccelStepper",
    sentence: "Non-blocking multi-stepper motor controller with trapezoidal acceleration and deceleration ramps.",
    minimalExample: `#include <AccelStepper.h>\n\nAccelStepper stepper(AccelStepper::DRIVER, 18, 19);\n\nvoid setup() {\n  stepper.setMaxSpeed(1200);\n  stepper.setAcceleration(600);\n  stepper.moveTo(2000);\n}\n\nvoid loop() {\n  stepper.run();\n}`,
  },
  {
    id: "tmcstepper",
    name: "TMCStepper",
    author: "teemuatlut",
    category: "MOTOR",
    buses: ["UART", "SPI", "MOTOR"],
    latestVersion: "0.7.3",
    availableVersions: ["0.7.3", "0.7.2", "0.7.1"],
    architectures: ["ESP32", "ESP32-S3", "AVR", "RP2040", "STM32", "TEENSY"],
    header: "TMCStepper.h",
    dependencies: [],
    flashKb: 22,
    ramKb: 2.1,
    license: "MIT",
    maintenance: "STABLE",
    esp32CoreV3: "COMPATIBLE",
    popularity: 84,
    repoUrl: "https://github.com/teemuatlut/TMCStepper",
    platformioSpec: "teemuatlut/TMCStepper",
    sentence: "UART & SPI driver for Trinamic TMC2209, TMC2208, and TMC5160 silent stepper drivers with StallGuard.",
    minimalExample: `#include <TMCStepper.h>\n\nTMC2209Stepper driver(&Serial2, 0.11f, 0b00);\n\nvoid setup() {\n  Serial2.begin(115200);\n  driver.begin();\n  driver.rms_current(800);\n  driver.microsteps(16);\n}\n\nvoid loop() {}`,
  },
  {
    id: "adafruit-pca9685",
    name: "Adafruit PWM Servo Driver Library",
    author: "Adafruit",
    category: "ACTUATOR",
    buses: ["I2C", "PWM", "MOTOR"],
    latestVersion: "3.0.2",
    availableVersions: ["3.0.2", "3.0.1", "2.4.1"],
    architectures: ["ESP32", "ESP32-S3", "AVR", "RP2040", "STM32", "TEENSY"],
    header: "Adafruit_PWMServoDriver.h",
    dependencies: ["Adafruit BusIO"],
    flashKb: 10,
    ramKb: 1.0,
    license: "BSD-3-Clause",
    maintenance: "ACTIVE",
    esp32CoreV3: "NATIVE",
    popularity: 89,
    repoUrl: "https://github.com/adafruit/Adafruit-PWM-Servo-Driver-Library",
    platformioSpec: "adafruit/Adafruit PWM Servo Driver Library",
    sentence: "16-channel 12-bit I2C PWM/Servo driver for PCA9685 robotics expansion boards.",
    minimalExample: `#include <Wire.h>\n#include <Adafruit_PWMServoDriver.h>\n\nAdafruit_PWMServoDriver pwm = Adafruit_PWMServoDriver(0x40);\n\nvoid setup() {\n  pwm.begin();\n  pwm.setPWMFreq(50);\n}\n\nvoid loop() {\n  pwm.setPWM(0, 0, 307);\n  delay(500);\n}`,
  },
  {
    id: "adafruit-mpu6050",
    name: "Adafruit MPU6050",
    author: "Adafruit",
    category: "IMU",
    buses: ["I2C"],
    latestVersion: "2.2.6",
    availableVersions: ["2.2.6", "2.2.5", "2.2.4", "2.0.5"],
    architectures: ["ESP32", "ESP32-S3", "AVR", "RP2040", "STM32", "TEENSY"],
    header: "Adafruit_MPU6050.h",
    dependencies: ["Adafruit BusIO", "Adafruit Unified Sensor"],
    flashKb: 16,
    ramKb: 1.8,
    license: "BSD-3-Clause",
    maintenance: "ACTIVE",
    esp32CoreV3: "NATIVE",
    popularity: 93,
    repoUrl: "https://github.com/adafruit/Adafruit_MPU6050",
    platformioSpec: "adafruit/Adafruit MPU6050",
    sentence: "Unified Sensor API driver for 6-DoF MPU6050 accelerometer and gyroscope over I2C.",
    conflictGroup: "imu-mpu6050",
    minimalExample: `#include <Adafruit_MPU6050.h>\n#include <Adafruit_Sensor.h>\n#include <Wire.h>\n\nAdafruit_MPU6050 mpu;\n\nvoid setup() {\n  Serial.begin(115200);\n  mpu.begin();\n}\n\nvoid loop() {\n  sensors_event_t a, g, temp;\n  mpu.getEvent(&a, &g, &temp);\n  Serial.println(g.gyro.z);\n  delay(50);\n}`,
  },
  {
    id: "mpu6050-light",
    name: "MPU6050_light",
    author: "rfetick",
    category: "IMU",
    buses: ["I2C"],
    latestVersion: "1.2.1",
    availableVersions: ["1.2.1", "1.1.0"],
    architectures: ["ESP32", "ESP32-S3", "AVR", "RP2040", "STM32", "TEENSY"],
    header: "MPU6050_light.h",
    dependencies: [],
    flashKb: 6,
    ramKb: 0.6,
    license: "MIT",
    maintenance: "STABLE",
    esp32CoreV3: "COMPATIBLE",
    popularity: 82,
    repoUrl: "https://github.com/rfetick/MPU6050_light",
    platformioSpec: "rfetick/MPU6050_light",
    sentence: "Ultra-lightweight complementary-filter MPU6050 angle estimator with zero external dependencies.",
    conflictGroup: "imu-mpu6050",
    minimalExample: `#include <Wire.h>\n#include <MPU6050_light.h>\n\nMPU6050 mpu(Wire);\n\nvoid setup() {\n  Serial.begin(115200);\n  Wire.begin();\n  mpu.begin();\n  mpu.calcOffsets();\n}\n\nvoid loop() {\n  mpu.update();\n  Serial.println(mpu.getAngleX());\n}`,
  },
  {
    id: "adafruit-bno08x",
    name: "Adafruit BNO08x",
    author: "Adafruit",
    category: "IMU",
    buses: ["I2C", "SPI", "UART"],
    latestVersion: "1.2.5",
    availableVersions: ["1.2.5", "1.2.3", "1.2.0"],
    architectures: ["ESP32", "ESP32-S3", "RP2040", "STM32", "TEENSY"],
    header: "Adafruit_BNO08x.h",
    dependencies: ["Adafruit BusIO", "Adafruit Unified Sensor"],
    flashKb: 38,
    ramKb: 6.4,
    license: "Apache-2.0",
    maintenance: "ACTIVE",
    esp32CoreV3: "NATIVE",
    popularity: 87,
    repoUrl: "https://github.com/adafruit/Adafruit_BNO08x",
    platformioSpec: "adafruit/Adafruit BNO08x",
    sentence: "9-DoF SH-2 sensor-fusion IMU driver for BNO085/BNO086 with hardware quaternion output.",
    minimalExample: `#include <Adafruit_BNO08x.h>\n\nAdafruit_BNO08x bno08x;\nsh2_SensorValue_t sensorValue;\n\nvoid setup() {\n  Serial.begin(115200);\n  bno08x.begin_I2C();\n  bno08x.enableReport(SH2_ROTATION_VECTOR);\n}\n\nvoid loop() {\n  if (bno08x.getSensorEvent(&sensorValue)) {\n    Serial.println(sensorValue.un.rotationVector.real);\n  }\n}`,
  },
  {
    id: "madgwick",
    name: "Madgwick",
    author: "Arduino / Sebastian Madgwick",
    category: "IMU",
    buses: ["NONE"],
    latestVersion: "1.2.0",
    availableVersions: ["1.2.0", "1.1.0"],
    architectures: ["ESP32", "ESP32-S3", "AVR", "RP2040", "STM32", "TEENSY"],
    header: "MadgwickAHRS.h",
    dependencies: [],
    flashKb: 5,
    ramKb: 0.4,
    license: "LGPL-2.1",
    maintenance: "STABLE",
    esp32CoreV3: "COMPATIBLE",
    popularity: 86,
    repoUrl: "https://github.com/arduino-libraries/MadgwickAHRS",
    platformioSpec: "arduino-libraries/Madgwick",
    sentence: "Gradient-descent AHRS sensor fusion filter computing roll, pitch, yaw, and quaternions from 6/9-DoF IMU data.",
    minimalExample: `#include <MadgwickAHRS.h>\n\nMadgwick filter;\n\nvoid setup() {\n  filter.begin(100.0f);\n}\n\nvoid loop() {\n  filter.updateIMU(0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 1.0f);\n}`,
  },
  {
    id: "adafruit-bme280",
    name: "Adafruit BME280 Library",
    author: "Adafruit",
    category: "SENSOR",
    buses: ["I2C", "SPI"],
    latestVersion: "2.2.4",
    availableVersions: ["2.2.4", "2.2.2", "2.1.4"],
    architectures: ["ESP32", "ESP32-S3", "AVR", "RP2040", "STM32", "TEENSY"],
    header: "Adafruit_BME280.h",
    dependencies: ["Adafruit BusIO", "Adafruit Unified Sensor"],
    flashKb: 14,
    ramKb: 1.5,
    license: "BSD-3-Clause",
    maintenance: "ACTIVE",
    esp32CoreV3: "NATIVE",
    popularity: 91,
    repoUrl: "https://github.com/adafruit/Adafruit_BME280_Library",
    platformioSpec: "adafruit/Adafruit BME280 Library",
    sentence: "Precision temperature, humidity, barometric pressure, and altitude sensor driver for Bosch BME280.",
    minimalExample: `#include <Adafruit_BME280.h>\n\nAdafruit_BME280 bme;\n\nvoid setup() {\n  Serial.begin(115200);\n  bme.begin(0x76);\n}\n\nvoid loop() {\n  Serial.println(bme.readTemperature());\n  delay(1000);\n}`,
  },
  {
    id: "vl53l0x",
    name: "VL53L0X",
    author: "Pololu",
    category: "SENSOR",
    buses: ["I2C"],
    latestVersion: "1.3.1",
    availableVersions: ["1.3.1", "1.3.0", "1.2.0"],
    architectures: ["ESP32", "ESP32-S3", "AVR", "RP2040", "STM32", "TEENSY"],
    header: "VL53L0X.h",
    dependencies: [],
    flashKb: 12,
    ramKb: 1.1,
    license: "MIT",
    maintenance: "STABLE",
    esp32CoreV3: "COMPATIBLE",
    popularity: 88,
    repoUrl: "https://github.com/pololu/vl53l0x-arduino",
    platformioSpec: "pololu/VL53L0X",
    sentence: "Compact Pololu laser Time-of-Flight (ToF) millimeter distance ranging library up to 2 meters.",
    minimalExample: `#include <Wire.h>\n#include <VL53L0X.h>\n\nVL53L0X sensor;\n\nvoid setup() {\n  Serial.begin(115200);\n  Wire.begin();\n  sensor.init();\n  sensor.startContinuous();\n}\n\nvoid loop() {\n  Serial.println(sensor.readRangeContinuousMillimeters());\n}`,
  },
  {
    id: "as5600",
    name: "AS5600",
    author: "Rob Tillaart",
    category: "SENSOR",
    buses: ["I2C"],
    latestVersion: "0.6.4",
    availableVersions: ["0.6.4", "0.6.1", "0.5.3"],
    architectures: ["ESP32", "ESP32-S3", "AVR", "RP2040", "STM32", "TEENSY"],
    header: "AS5600.h",
    dependencies: [],
    flashKb: 7,
    ramKb: 0.6,
    license: "MIT",
    maintenance: "ACTIVE",
    esp32CoreV3: "NATIVE",
    popularity: 85,
    repoUrl: "https://github.com/RobTillaart/AS5600",
    platformioSpec: "robtillaart/AS5600",
    sentence: "12-bit contactless magnetic rotary encoder driver for BLDC commutation and joint angle feedback.",
    minimalExample: `#include <Wire.h>\n#include <AS5600.h>\n\nAS5600 as5600;\n\nvoid setup() {\n  Serial.begin(115200);\n  Wire.begin();\n  as5600.begin();\n}\n\nvoid loop() {\n  Serial.println(as5600.rawAngle());\n  delay(50);\n}`,
  },
  {
    id: "newping",
    name: "NewPing",
    author: "Tim Eckel",
    category: "SENSOR",
    buses: ["NONE"],
    latestVersion: "1.9.7",
    availableVersions: ["1.9.7", "1.9.6", "1.9.4"],
    architectures: ["ESP32", "ESP32-S3", "AVR", "RP2040", "STM32", "TEENSY"],
    header: "NewPing.h",
    dependencies: [],
    flashKb: 5,
    ramKb: 0.5,
    license: "GPL-3.0",
    maintenance: "STABLE",
    esp32CoreV3: "COMPATIBLE",
    popularity: 83,
    repoUrl: "https://bitbucket.org/teckel12/arduino-new-ping",
    platformioSpec: "teckel12/NewPing",
    sentence: "Fast non-blocking ultrasonic sonar library for HC-SR04 and SRF05 with median filtering.",
    minimalExample: `#include <NewPing.h>\n\nNewPing sonar(12, 13, 200);\n\nvoid setup() {\n  Serial.begin(115200);\n}\n\nvoid loop() {\n  Serial.println(sonar.ping_cm());\n  delay(60);\n}`,
  },
  {
    id: "dht-sensor",
    name: "DHT sensor library",
    author: "Adafruit",
    category: "SENSOR",
    buses: ["ONEWIRE"],
    latestVersion: "1.4.6",
    availableVersions: ["1.4.6", "1.4.4", "1.4.3"],
    architectures: ["ESP32", "ESP32-S3", "AVR", "RP2040", "STM32", "TEENSY"],
    header: "DHT.h",
    dependencies: ["Adafruit Unified Sensor"],
    flashKb: 8,
    ramKb: 0.8,
    license: "MIT",
    maintenance: "ACTIVE",
    esp32CoreV3: "NATIVE",
    popularity: 90,
    repoUrl: "https://github.com/adafruit/DHT-sensor-library",
    platformioSpec: "adafruit/DHT sensor library",
    sentence: "Temperature and relative humidity sensor driver for DHT11, DHT22, and AM2302 probes.",
    minimalExample: `#include <DHT.h>\n\nDHT dht(4, DHT22);\n\nvoid setup() {\n  Serial.begin(115200);\n  dht.begin();\n}\n\nvoid loop() {\n  Serial.println(dht.readTemperature());\n  delay(2000);\n}`,
  },
  {
    id: "adafruit-ina219",
    name: "Adafruit INA219",
    author: "Adafruit",
    category: "POWER",
    buses: ["I2C"],
    latestVersion: "1.2.3",
    availableVersions: ["1.2.3", "1.2.1", "1.1.1"],
    architectures: ["ESP32", "ESP32-S3", "AVR", "RP2040", "STM32", "TEENSY"],
    header: "Adafruit_INA219.h",
    dependencies: ["Adafruit BusIO"],
    flashKb: 9,
    ramKb: 0.9,
    license: "BSD-3-Clause",
    maintenance: "ACTIVE",
    esp32CoreV3: "NATIVE",
    popularity: 86,
    repoUrl: "https://github.com/adafruit/Adafruit_INA219",
    platformioSpec: "adafruit/Adafruit INA219",
    sentence: "High-side DC current, bus voltage, and power telemetry sensor for LiPo battery monitoring.",
    minimalExample: `#include <Wire.h>\n#include <Adafruit_INA219.h>\n\nAdafruit_INA219 ina219;\n\nvoid setup() {\n  Serial.begin(115200);\n  ina219.begin();\n}\n\nvoid loop() {\n  Serial.println(ina219.getCurrent_mA());\n  delay(250);\n}`,
  },
  {
    id: "hx711",
    name: "HX711",
    author: "Bogdan Necula",
    category: "SENSOR",
    buses: ["NONE"],
    latestVersion: "0.7.5",
    availableVersions: ["0.7.5", "0.7.4"],
    architectures: ["ESP32", "ESP32-S3", "AVR", "RP2040", "STM32", "TEENSY"],
    header: "HX711.h",
    dependencies: [],
    flashKb: 5,
    ramKb: 0.4,
    license: "MIT",
    maintenance: "STABLE",
    esp32CoreV3: "COMPATIBLE",
    popularity: 81,
    repoUrl: "https://github.com/bogde/HX711",
    platformioSpec: "bogde/HX711",
    sentence: "24-bit ADC load cell amplifier driver for force, weight, and robotic gripper torque sensing.",
    minimalExample: `#include <HX711.h>\n\nHX711 scale;\n\nvoid setup() {\n  Serial.begin(115200);\n  scale.begin(16, 17);\n}\n\nvoid loop() {\n  if (scale.is_ready()) Serial.println(scale.read());\n}`,
  },
  {
    id: "tinygpsplus",
    name: "TinyGPSPlus",
    author: "Mikal Hart",
    category: "SENSOR",
    buses: ["UART"],
    latestVersion: "1.1.0",
    availableVersions: ["1.1.0", "1.0.3"],
    architectures: ["ESP32", "ESP32-S3", "AVR", "RP2040", "STM32", "TEENSY"],
    header: "TinyGPS++.h",
    altHeaders: ["TinyGPSPlus.h"],
    dependencies: [],
    flashKb: 10,
    ramKb: 0.9,
    license: "LGPL-2.1",
    maintenance: "STABLE",
    esp32CoreV3: "COMPATIBLE",
    popularity: 88,
    repoUrl: "https://github.com/mikalhart/TinyGPSPlus",
    platformioSpec: "mikalhart/TinyGPSPlus",
    sentence: "Low-memory NMEA GPS/GNSS parser for u-blox NEO-6M/M8N/M9N navigation receivers.",
    minimalExample: `#include <TinyGPS++.h>\n\nTinyGPSPlus gps;\n\nvoid setup() {\n  Serial.begin(115200);\n  Serial2.begin(9600);\n}\n\nvoid loop() {\n  while (Serial2.available()) gps.encode(Serial2.read());\n}`,
  },
  {
    id: "adafruit-ssd1306",
    name: "Adafruit SSD1306",
    author: "Adafruit",
    category: "DISPLAY",
    buses: ["I2C", "SPI", "DISPLAY"],
    latestVersion: "2.5.13",
    availableVersions: ["2.5.13", "2.5.11", "2.5.9", "2.5.7"],
    architectures: ["ESP32", "ESP32-S3", "AVR", "RP2040", "STM32", "TEENSY"],
    header: "Adafruit_SSD1306.h",
    dependencies: ["Adafruit GFX Library", "Adafruit BusIO"],
    flashKb: 24,
    ramKb: 2.4,
    license: "BSD-3-Clause",
    maintenance: "ACTIVE",
    esp32CoreV3: "NATIVE",
    popularity: 96,
    repoUrl: "https://github.com/adafruit/Adafruit_SSD1306",
    platformioSpec: "adafruit/Adafruit SSD1306",
    sentence: "128x64 and 128x32 monochrome OLED display driver with full Adafruit GFX graphics support.",
    conflictGroup: "oled-display",
    minimalExample: `#include <Wire.h>\n#include <Adafruit_GFX.h>\n#include <Adafruit_SSD1306.h>\n\nAdafruit_SSD1306 display(128, 64, &Wire, -1);\n\nvoid setup() {\n  display.begin(SSD1306_SWITCHCAPVCC, 0x3C);\n  display.clearDisplay();\n  display.setTextSize(1);\n  display.setTextColor(SSD1306_WHITE);\n  display.println("ASTRO READY");\n  display.display();\n}\n\nvoid loop() {}`,
  },
  {
    id: "u8g2",
    name: "U8g2",
    author: "olikraus",
    category: "DISPLAY",
    buses: ["I2C", "SPI", "DISPLAY"],
    latestVersion: "2.35.30",
    availableVersions: ["2.35.30", "2.35.19", "2.34.22"],
    architectures: ["ESP32", "ESP32-S3", "AVR", "RP2040", "STM32", "TEENSY"],
    header: "U8g2lib.h",
    dependencies: [],
    flashKb: 36,
    ramKb: 1.4,
    license: "BSD-2-Clause",
    maintenance: "ACTIVE",
    esp32CoreV3: "NATIVE",
    popularity: 92,
    repoUrl: "https://github.com/olikraus/u8g2",
    platformioSpec: "olikraus/U8g2",
    sentence: "Monochrome OLED/LCD graphics library with 100+ controllers, crisp anti-aliased fonts, and page-buffer RAM mode.",
    conflictGroup: "oled-display",
    minimalExample: `#include <U8g2lib.h>\n\nU8G2_SSD1306_128X64_NONAME_F_HW_I2C u8g2(U8G2_R0);\n\nvoid setup() {\n  u8g2.begin();\n  u8g2.clearBuffer();\n  u8g2.setFont(u8g2_font_6x10_tf);\n  u8g2.drawStr(4, 16, "ASTRO U8G2");\n  u8g2.sendBuffer();\n}\n\nvoid loop() {}`,
  },
  {
    id: "tft-espi",
    name: "TFT_eSPI",
    author: "Bodmer",
    category: "DISPLAY",
    buses: ["SPI", "DISPLAY"],
    latestVersion: "2.5.43",
    availableVersions: ["2.5.43", "2.5.34", "2.5.0"],
    architectures: ["ESP32", "ESP32-S3", "RP2040", "STM32"],
    header: "TFT_eSPI.h",
    dependencies: [],
    flashKb: 54,
    ramKb: 8.5,
    license: "BSD-3-Clause",
    maintenance: "ACTIVE",
    esp32CoreV3: "COMPATIBLE",
    esp32CoreV3Note: "Ensure User_Setup.h SPI pins match ESP32-S3 FSPI when targeting S3.",
    popularity: 93,
    repoUrl: "https://github.com/Bodmer/TFT_eSPI",
    platformioSpec: "bodmer/TFT_eSPI",
    sentence: "DMA-accelerated color TFT LCD library for ILI9341, ST7789, and ST7735 high-FPS telemetry dashboards.",
    minimalExample: `#include <TFT_eSPI.h>\n\nTFT_eSPI tft = TFT_eSPI();\n\nvoid setup() {\n  tft.init();\n  tft.setRotation(1);\n  tft.fillScreen(TFT_BLACK);\n  tft.drawString("ASTRO TFT", 10, 10, 4);\n}\n\nvoid loop() {}`,
  },
  {
    id: "adafruit-gfx",
    name: "Adafruit GFX Library",
    author: "Adafruit",
    category: "DISPLAY",
    buses: ["DISPLAY"],
    latestVersion: "1.11.11",
    availableVersions: ["1.11.11", "1.11.9", "1.11.5"],
    architectures: ["ESP32", "ESP32-S3", "AVR", "RP2040", "STM32", "TEENSY"],
    header: "Adafruit_GFX.h",
    dependencies: ["Adafruit BusIO"],
    flashKb: 18,
    ramKb: 1.2,
    license: "BSD-3-Clause",
    maintenance: "ACTIVE",
    esp32CoreV3: "NATIVE",
    popularity: 97,
    repoUrl: "https://github.com/adafruit/Adafruit-GFX-Library",
    platformioSpec: "adafruit/Adafruit GFX Library",
    sentence: "Core vector graphics primitives, bitmap rendering, and font engine shared by Adafruit displays.",
    minimalExample: `#include <Adafruit_GFX.h>\n// Used as a base graphics library alongside Adafruit_SSD1306 or Adafruit_ILI9341.`,
  },
  {
    id: "fastled",
    name: "FastLED",
    author: "Daniel Garcia / Sam Guyer",
    category: "DISPLAY",
    buses: ["DISPLAY", "ONEWIRE", "SPI"],
    latestVersion: "3.9.4",
    availableVersions: ["3.9.4", "3.7.8", "3.6.0", "3.5.0"],
    architectures: ["ESP32", "ESP32-S3", "AVR", "RP2040", "STM32", "TEENSY"],
    header: "FastLED.h",
    dependencies: [],
    flashKb: 26,
    ramKb: 2.2,
    license: "MIT",
    maintenance: "ACTIVE",
    esp32CoreV3: "MIGRATION_NEEDED",
    esp32CoreV3Note: "Use FastLED >= 3.7.4 on ESP32 Core v3 for updated RMT v5 driver stability.",
    popularity: 95,
    repoUrl: "https://github.com/FastLED/FastLED",
    platformioSpec: "fastled/FastLED",
    sentence: "High-speed addressable RGB LED library for WS2812B, SK6812, and APA102 status arrays.",
    minimalExample: `#include <FastLED.h>\n\n#define NUM_LEDS 8\nCRGB leds[NUM_LEDS];\n\nvoid setup() {\n  FastLED.addLeds<WS2812B, 5, GRB>(leds, NUM_LEDS);\n}\n\nvoid loop() {\n  leds[0] = CRGB::Cyan;\n  FastLED.show();\n  delay(200);\n}`,
  },
  {
    id: "arduinojson",
    name: "ArduinoJson",
    author: "Benoit Blanchon",
    category: "COMMS",
    buses: ["WIFI", "BLE", "UART"],
    latestVersion: "7.2.1",
    availableVersions: ["7.2.1", "7.1.0", "6.21.5"],
    architectures: ["ESP32", "ESP32-S3", "AVR", "RP2040", "STM32", "TEENSY"],
    header: "ArduinoJson.h",
    dependencies: [],
    flashKb: 19,
    ramKb: 2.0,
    license: "MIT",
    maintenance: "ACTIVE",
    esp32CoreV3: "NATIVE",
    popularity: 99,
    repoUrl: "https://github.com/bblanchon/ArduinoJson",
    platformioSpec: "bblanchon/ArduinoJson",
    idfComponent: "bblanchon/arduinojson",
    sentence: "Zero-fragmentation JSON & MessagePack serialization library for embedded telemetry, REST APIs, and MQTT.",
    minimalExample: `#include <ArduinoJson.h>\n\nvoid setup() {\n  Serial.begin(115200);\n  JsonDocument doc;\n  doc["node"] = "astro-rover";\n  doc["vbat"] = 11.8;\n  serializeJson(doc, Serial);\n}\n\nvoid loop() {}`,
  },
  {
    id: "pubsubclient",
    name: "PubSubClient",
    author: "Nick O'Leary",
    category: "COMMS",
    buses: ["WIFI"],
    latestVersion: "2.8.0",
    availableVersions: ["2.8.0", "2.7.0"],
    architectures: ["ESP32", "ESP32-S3", "RP2040", "STM32", "TEENSY", "AVR"],
    header: "PubSubClient.h",
    dependencies: [],
    flashKb: 12,
    ramKb: 1.5,
    license: "MIT",
    maintenance: "STABLE",
    esp32CoreV3: "COMPATIBLE",
    popularity: 94,
    repoUrl: "https://github.com/knolleary/pubsubclient",
    platformioSpec: "knolleary/PubSubClient",
    sentence: "Lightweight MQTT 3.1.1 publish/subscribe telemetry client for WiFi and Ethernet controllers.",
    conflictGroup: "mqtt-client",
    minimalExample: `#include <WiFi.h>\n#include <PubSubClient.h>\n\nWiFiClient espClient;\nPubSubClient mqtt(espClient);\n\nvoid setup() {\n  mqtt.setServer("192.168.1.10", 1883);\n}\n\nvoid loop() {\n  mqtt.loop();\n}`,
  },
  {
    id: "nimble-arduino",
    name: "NimBLE-Arduino",
    author: "h2zero",
    category: "COMMS",
    buses: ["BLE"],
    latestVersion: "1.4.3",
    availableVersions: ["1.4.3", "1.4.2", "1.4.1"],
    architectures: ["ESP32", "ESP32-S3"],
    header: "NimBLEDevice.h",
    dependencies: [],
    flashKb: 180,
    ramKb: 38.0,
    license: "Apache-2.0",
    maintenance: "ACTIVE",
    esp32CoreV3: "NATIVE",
    esp32CoreV3Note: "Uses ~50% less RAM and Flash than the legacy Bluedroid BLE stack on ESP32.",
    popularity: 91,
    repoUrl: "https://github.com/h2zero/NimBLE-Arduino",
    platformioSpec: "h2zero/NimBLE-Arduino",
    sentence: "Low-footprint Apache Mynewt NimBLE Bluetooth Low Energy stack for ESP32 & ESP32-S3.",
    conflictGroup: "ble-stack",
    minimalExample: `#include <NimBLEDevice.h>\n\nvoid setup() {\n  NimBLEDevice::init("ASTRO-BLE");\n  NimBLEAdvertising* adv = NimBLEDevice::getAdvertising();\n  adv->start();\n}\n\nvoid loop() {}`,
  },
  {
    id: "rf24",
    name: "RF24",
    author: "TMRh20",
    category: "COMMS",
    buses: ["SPI"],
    latestVersion: "1.4.10",
    availableVersions: ["1.4.10", "1.4.9", "1.4.8"],
    architectures: ["ESP32", "ESP32-S3", "AVR", "RP2040", "STM32", "TEENSY"],
    header: "RF24.h",
    dependencies: [],
    flashKb: 14,
    ramKb: 1.2,
    license: "GPL-2.0",
    maintenance: "ACTIVE",
    esp32CoreV3: "NATIVE",
    popularity: 89,
    repoUrl: "https://github.com/nRF24/RF24",
    platformioSpec: "nrf24/RF24",
    sentence: "Low-latency 2.4GHz nRF24L01+ radio transceiver library for RC robotics and wireless telemetry.",
    minimalExample: `#include <SPI.h>\n#include <RF24.h>\n\nRF24 radio(4, 5);\n\nvoid setup() {\n  radio.begin();\n  radio.setPALevel(RF24_PA_LOW);\n}\n\nvoid loop() {}`,
  },
  {
    id: "lora",
    name: "LoRa",
    author: "Sandeep Mistry",
    category: "COMMS",
    buses: ["SPI"],
    latestVersion: "0.8.0",
    availableVersions: ["0.8.0", "0.7.2"],
    architectures: ["ESP32", "ESP32-S3", "AVR", "RP2040", "STM32", "TEENSY"],
    header: "LoRa.h",
    dependencies: [],
    flashKb: 11,
    ramKb: 1.0,
    license: "MIT",
    maintenance: "STABLE",
    esp32CoreV3: "COMPATIBLE",
    popularity: 88,
    repoUrl: "https://github.com/sandeepmistry/arduino-LoRa",
    platformioSpec: "sandeepmistry/LoRa",
    sentence: "Long-range sub-GHz LoRa packet radio driver for Semtech SX1276/SX1278 transceivers.",
    minimalExample: `#include <SPI.h>\n#include <LoRa.h>\n\nvoid setup() {\n  Serial.begin(115200);\n  LoRa.setPins(5, 14, 2);\n  LoRa.begin(915E6);\n}\n\nvoid loop() {}`,
  },
  {
    id: "autowp-mcp2515",
    name: "autowp-mcp2515",
    author: "autowp",
    category: "COMMS",
    buses: ["SPI", "CAN"],
    latestVersion: "1.2.1",
    availableVersions: ["1.2.1", "1.0.3"],
    architectures: ["ESP32", "ESP32-S3", "AVR", "RP2040", "STM32", "TEENSY"],
    header: "mcp2515.h",
    dependencies: [],
    flashKb: 12,
    ramKb: 1.1,
    license: "MIT",
    maintenance: "STABLE",
    esp32CoreV3: "COMPATIBLE",
    popularity: 85,
    repoUrl: "https://github.com/autowp/arduino-mcp2515",
    platformioSpec: "autowp/autowp-mcp2515",
    sentence: "CAN 2.0B controller library for external MCP2515 SPI CAN bus transceivers up to 1 Mbps.",
    conflictGroup: "can-bus",
    minimalExample: `#include <SPI.h>\n#include <mcp2515.h>\n\nMCP2515 mcp2515(5);\n\nvoid setup() {\n  mcp2515.reset();\n  mcp2515.setBitrate(CAN_500KBPS);\n  mcp2515.setNormalMode();\n}\n\nvoid loop() {}`,
  },
  {
    id: "can-sandeep",
    name: "CAN",
    author: "Sandeep Mistry",
    category: "COMMS",
    buses: ["CAN"],
    latestVersion: "0.3.1",
    availableVersions: ["0.3.1", "0.3.0"],
    architectures: ["ESP32", "AVR"],
    header: "CAN.h",
    dependencies: [],
    flashKb: 10,
    ramKb: 1.0,
    license: "MIT",
    maintenance: "LEGACY",
    esp32CoreV3: "MIGRATION_NEEDED",
    esp32CoreV3Note: "Legacy ESP32 SJA1000 register access may fail on ESP32 Core v3 / S3; prefer ESP-IDF driver/twai.h or autowp-mcp2515.",
    popularity: 76,
    repoUrl: "https://github.com/sandeepmistry/arduino-CAN",
    platformioSpec: "sandeepmistry/CAN",
    sentence: "Arduino CAN bus library supporting built-in ESP32 SJA1000 and MCP2515 controllers.",
    conflictGroup: "can-bus",
    minimalExample: `#include <CAN.h>\n\nvoid setup() {\n  Serial.begin(115200);\n  CAN.begin(500E3);\n}\n\nvoid loop() {}`,
  },
  {
    id: "packetserial",
    name: "PacketSerial",
    author: "Christopher Baker",
    category: "COMMS",
    buses: ["UART"],
    latestVersion: "1.4.0",
    availableVersions: ["1.4.0", "1.3.0"],
    architectures: ["ESP32", "ESP32-S3", "AVR", "RP2040", "STM32", "TEENSY"],
    header: "PacketSerial.h",
    dependencies: [],
    flashKb: 6,
    ramKb: 0.7,
    license: "MIT",
    maintenance: "STABLE",
    esp32CoreV3: "COMPATIBLE",
    popularity: 80,
    repoUrl: "https://github.com/bakercp/PacketSerial",
    platformioSpec: "bakercp/PacketSerial",
    sentence: "COBS and SLIP binary framing over UART for deterministic host-to-MCU robotics telemetry packets.",
    minimalExample: `#include <PacketSerial.h>\n\nPacketSerial myPacketSerial;\n\nvoid onPacket(const uint8_t* buf, size_t size) {\n  myPacketSerial.send(buf, size);\n}\n\nvoid setup() {\n  myPacketSerial.begin(115200);\n  myPacketSerial.setPacketHandler(&onPacket);\n}\n\nvoid loop() {\n  myPacketSerial.update();\n}`,
  },
  {
    id: "pid-v1",
    name: "PID",
    author: "Brett Beauregard",
    category: "MATH",
    buses: ["NONE"],
    latestVersion: "1.2.1",
    availableVersions: ["1.2.1", "1.2.0"],
    architectures: ["ESP32", "ESP32-S3", "AVR", "RP2040", "STM32", "TEENSY"],
    header: "PID_v1.h",
    dependencies: [],
    flashKb: 4,
    ramKb: 0.3,
    license: "MIT",
    maintenance: "STABLE",
    esp32CoreV3: "COMPATIBLE",
    popularity: 92,
    repoUrl: "https://github.com/br3ttb/Arduino-PID-Library",
    platformioSpec: "br3ttb/PID",
    sentence: "Classic industrial PID feedback controller with anti-windup clamping and derivative-on-measurement.",
    minimalExample: `#include <PID_v1.h>\n\ndouble setpoint = 100, input = 0, output = 0;\nPID ctrl(&input, &output, &setpoint, 2.0, 0.5, 0.1, DIRECT);\n\nvoid setup() {\n  ctrl.SetMode(AUTOMATIC);\n}\n\nvoid loop() {\n  ctrl.Compute();\n}`,
  },
  {
    id: "basic-linear-algebra",
    name: "BasicLinearAlgebra",
    author: "Tom Stewart",
    category: "MATH",
    buses: ["NONE"],
    latestVersion: "5.1.0",
    availableVersions: ["5.1.0", "4.1.0", "3.7.0"],
    architectures: ["ESP32", "ESP32-S3", "AVR", "RP2040", "STM32", "TEENSY"],
    header: "BasicLinearAlgebra.h",
    dependencies: [],
    flashKb: 14,
    ramKb: 1.5,
    license: "MIT",
    maintenance: "ACTIVE",
    esp32CoreV3: "NATIVE",
    popularity: 84,
    repoUrl: "https://github.com/tomstewart89/BasicLinearAlgebra",
    platformioSpec: "tomstewart89/BasicLinearAlgebra",
    sentence: "Template-based fixed-size matrix math and inversion for Kalman filters and inverse kinematics.",
    minimalExample: `#include <BasicLinearAlgebra.h>\nusing namespace BLA;\n\nvoid setup() {\n  Matrix<2, 2> A = {1, 2, 3, 4};\n  Matrix<2, 1> x = {1, 0};\n  Matrix<2, 1> y = A * x;\n  (void)y;\n}\n\nvoid loop() {}`,
  },
  {
    id: "adafruit-busio",
    name: "Adafruit BusIO",
    author: "Adafruit",
    category: "CORE",
    buses: ["I2C", "SPI"],
    latestVersion: "1.16.2",
    availableVersions: ["1.16.2", "1.16.1", "1.15.0"],
    architectures: ["ESP32", "ESP32-S3", "AVR", "RP2040", "STM32", "TEENSY"],
    header: "Adafruit_BusIO_Register.h",
    altHeaders: ["Adafruit_I2CDevice.h", "Adafruit_SPIDevice.h"],
    dependencies: [],
    flashKb: 11,
    ramKb: 0.9,
    license: "MIT",
    maintenance: "ACTIVE",
    esp32CoreV3: "NATIVE",
    popularity: 99,
    repoUrl: "https://github.com/adafruit/Adafruit_BusIO",
    platformioSpec: "adafruit/Adafruit BusIO",
    sentence: "Shared I2C and SPI register abstraction layer required by almost all modern Adafruit sensor & display drivers.",
    minimalExample: `#include <Adafruit_I2CDevice.h>\n\nAdafruit_I2CDevice dev(0x68);\n\nvoid setup() {\n  dev.begin();\n}\n\nvoid loop() {}`,
  },
  {
    id: "adafruit-unified-sensor",
    name: "Adafruit Unified Sensor",
    author: "Adafruit",
    category: "CORE",
    buses: ["NONE"],
    latestVersion: "1.1.14",
    availableVersions: ["1.1.14", "1.1.13", "1.1.9"],
    architectures: ["ESP32", "ESP32-S3", "AVR", "RP2040", "STM32", "TEENSY"],
    header: "Adafruit_Sensor.h",
    dependencies: [],
    flashKb: 4,
    ramKb: 0.4,
    license: "Apache-2.0",
    maintenance: "ACTIVE",
    esp32CoreV3: "NATIVE",
    popularity: 98,
    repoUrl: "https://github.com/adafruit/Adafruit_Sensor",
    platformioSpec: "adafruit/Adafruit Unified Sensor",
    sentence: "Standardized SI-unit sensor event interface required by Adafruit IMU, environmental, and DHT drivers.",
    minimalExample: `#include <Adafruit_Sensor.h>\n// Base interface header included by Adafruit_MPU6050, Adafruit_BME280, and DHT.`,
  },
  {
    id: "esp-async-webserver",
    name: "ESPAsyncWebServer",
    author: "Mathieu Carbou / me-no-dev",
    category: "COMMS",
    buses: ["WIFI"],
    latestVersion: "3.3.21",
    availableVersions: ["3.3.21", "3.1.0", "1.2.4"],
    architectures: ["ESP32", "ESP32-S3"],
    header: "ESPAsyncWebServer.h",
    dependencies: ["AsyncTCP"],
    flashKb: 68,
    ramKb: 14.0,
    license: "LGPL-3.0",
    maintenance: "ACTIVE",
    esp32CoreV3: "MIGRATION_NEEDED",
    esp32CoreV3Note: "Use mathieucarbou/ESPAsyncWebServer v3.x on ESP32 Core v3 (legacy me-no-dev v1.2.x fails to compile).",
    popularity: 93,
    repoUrl: "https://github.com/mathieucarbou/ESPAsyncWebServer",
    platformioSpec: "mathieucarbou/ESPAsyncWebServer",
    sentence: "Non-blocking HTTP and WebSocket server for ESP32 robot telemetry dashboards and OTA control.",
    minimalExample: `#include <WiFi.h>\n#include <ESPAsyncWebServer.h>\n\nAsyncWebServer server(80);\n\nvoid setup() {\n  server.on("/status", HTTP_GET, [](AsyncWebServerRequest* req) {\n    req->send(200, "application/json", "{\\"ok\\":true}");\n  });\n  server.begin();\n}\n\nvoid loop() {}`,
  },
  {
    id: "asynctcp",
    name: "AsyncTCP",
    author: "Mathieu Carbou / me-no-dev",
    category: "CORE",
    buses: ["WIFI"],
    latestVersion: "3.2.14",
    availableVersions: ["3.2.14", "3.1.4", "1.1.1"],
    architectures: ["ESP32", "ESP32-S3"],
    header: "AsyncTCP.h",
    dependencies: [],
    flashKb: 22,
    ramKb: 6.5,
    license: "LGPL-3.0",
    maintenance: "ACTIVE",
    esp32CoreV3: "NATIVE",
    esp32CoreV3Note: "v3.2.x fixes FreeRTOS lwIP deadlock and ESP32 Core v3 compilation issues.",
    popularity: 91,
    repoUrl: "https://github.com/mathieucarbou/AsyncTCP",
    platformioSpec: "mathieucarbou/AsyncTCP",
    sentence: "Asynchronous lwIP TCP socket core library required by ESPAsyncWebServer on ESP32/ESP32-S3.",
    minimalExample: `#include <AsyncTCP.h>\n// Core dependency used by ESPAsyncWebServer.`,
  },
];

export const ROBOTICS_BUNDLES: RoboticsBundle[] = [
  {
    id: "esp32-autonomous-rover",
    name: "ESP32 Autonomous Rover",
    tagline: "Closed-loop drive, 6-DoF IMU, ToF obstacle avoidance, steering servo & JSON telemetry",
    targetArch: "ESP32",
    category: "MOBILE ROBOTICS",
    libraries: [
      "Simple FOC",
      "Adafruit MPU6050",
      "VL53L0X",
      "ESP32Servo",
      "ArduinoJson",
      "PID",
      "Adafruit BusIO",
      "Adafruit Unified Sensor",
    ],
    notes: "All dependencies pre-resolved for ESP32 Core v3 without Servo.h conflicts.",
  },
  {
    id: "drone-flight-controller",
    name: "Drone / Flight Controller",
    tagline: "9-DoF quaternion IMU, Madgwick AHRS, matrix Kalman math, PID stabilization, GPS & 2.4GHz RC",
    targetArch: "ESP32-S3",
    category: "AERIAL / UAV",
    libraries: [
      "Adafruit BNO08x",
      "Madgwick",
      "PID",
      "BasicLinearAlgebra",
      "RF24",
      "TinyGPSPlus",
      "Adafruit BusIO",
      "Adafruit Unified Sensor",
    ],
    notes: "Optimized for high-rate 400Hz+ attitude loops on ESP32-S3 or Teensy 4.1.",
  },
  {
    id: "simplefoc-bldc-motion",
    name: "SimpleFOC BLDC Motion",
    tagline: "Field-Oriented Control with 12-bit magnetic encoder, current telemetry & binary UART framing",
    targetArch: "ESP32",
    category: "MOTION CONTROL",
    libraries: [
      "Simple FOC",
      "AS5600",
      "PID",
      "PacketSerial",
      "Adafruit INA219",
      "Adafruit BusIO",
    ],
    notes: "Ideal for robotic joints, gimbals, and direct-drive actuators.",
  },
  {
    id: "can-industrial-fieldbus",
    name: "CAN / Industrial Fieldbus",
    tagline: "1 Mbps MCP2515 CAN 2.0B, COBS binary UART, load-cell torque sensing & bus power monitoring",
    targetArch: "STM32",
    category: "INDUSTRIAL",
    libraries: [
      "autowp-mcp2515",
      "PacketSerial",
      "ArduinoJson",
      "HX711",
      "Adafruit INA219",
      "Adafruit BusIO",
    ],
    notes: "Deterministic fieldbus stack compatible with STM32, ESP32, and Teensy.",
  },
  {
    id: "smart-iot-greenhouse",
    name: "Smart IoT Greenhouse",
    tagline: "BME280 + DHT22 environmental sensing, MQTT broker telemetry & Async Web dashboard",
    targetArch: "ESP32",
    category: "IOT & SENSING",
    libraries: [
      "Adafruit BME280 Library",
      "DHT sensor library",
      "PubSubClient",
      "ArduinoJson",
      "ESPAsyncWebServer",
      "AsyncTCP",
      "Adafruit BusIO",
      "Adafruit Unified Sensor",
    ],
    notes: "Uses ESP32 Core v3 compatible AsyncTCP & ESPAsyncWebServer v3.x.",
  },
  {
    id: "oled-telemetry-pro",
    name: "OLED + Telemetry Pro",
    tagline: "128x64 OLED dashboard, low-RAM NimBLE wireless telemetry, JSON packets & battery gauge",
    targetArch: "ESP32-S3",
    category: "TELEMETRY & UI",
    libraries: [
      "Adafruit SSD1306",
      "Adafruit GFX Library",
      "Adafruit BusIO",
      "ArduinoJson",
      "NimBLE-Arduino",
      "Adafruit INA219",
    ],
    notes: "Complete wireless HUD & telemetry kit with ~50% lower BLE RAM footprint.",
  },
];

// ---------------------------------------------------------------------------
// SemVer Utilities
// ---------------------------------------------------------------------------

export function parseSemVer(version: string): SemVerParts {
  const clean = (version || "0.0.0").trim().replace(/^v/i, "");
  const [core, ...preParts] = clean.split("-");
  const nums = core.split(".").map((n) => {
    const parsed = Number.parseInt(n, 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  });
  return {
    major: nums[0] ?? 0,
    minor: nums[1] ?? 0,
    patch: nums[2] ?? 0,
    prerelease: preParts.join("-"),
  };
}

export function compareSemVer(a: string, b: string): number {
  const pa = parseSemVer(a);
  const pb = parseSemVer(b);
  if (pa.major !== pb.major) return pa.major - pb.major;
  if (pa.minor !== pb.minor) return pa.minor - pb.minor;
  if (pa.patch !== pb.patch) return pa.patch - pb.patch;
  if (pa.prerelease === pb.prerelease) return 0;
  if (!pa.prerelease) return 1;
  if (!pb.prerelease) return -1;
  return pa.prerelease.localeCompare(pb.prerelease);
}

export function classifyUpdateKind(installedVersion: string, latestVersion: string): UpdateKind {
  if (compareSemVer(latestVersion, installedVersion) <= 0) return "NONE";
  const a = parseSemVer(installedVersion);
  const b = parseSemVer(latestVersion);
  if (b.major > a.major) return "MAJOR";
  if (b.minor > a.minor) return "MINOR";
  return "PATCH";
}

export function isSafeUpdate(installedVersion: string, latestVersion: string): boolean {
  const kind = classifyUpdateKind(installedVersion, latestVersion);
  return kind === "PATCH" || kind === "MINOR";
}

// ---------------------------------------------------------------------------
// Catalog Lookup & Filtering
// ---------------------------------------------------------------------------

export function findLibraryByName(name: string, catalog: LibraryEntry[] = CURATED_LIBS): LibraryEntry | undefined {
  const key = name.trim().toLowerCase();
  return catalog.find((l) => l.name.toLowerCase() === key || l.id.toLowerCase() === key);
}

export function findLibraryByHeader(header: string, catalog: LibraryEntry[] = CURATED_LIBS): LibraryEntry | undefined {
  const key = header.trim().toLowerCase();
  return catalog.find(
    (l) =>
      l.header.toLowerCase() === key ||
      (l.altHeaders && l.altHeaders.some((h) => h.toLowerCase() === key)),
  );
}

export interface LibFilterOptions {
  query?: string;
  category?: string;
  bus?: string;
  arch?: LibArch;
  status?: "ALL" | "INSTALLED" | "MISSING" | "PINNED" | "UPDATES" | "FAVORITES";
  sort?: "popularity" | "ram_asc" | "flash_asc" | "name_asc";
  installedMap?: Map<string, InstalledLibRecord>;
  favorites?: Set<string>;
  sketchMissingNames?: Set<string>;
}

export function filterAndSortLibraries(catalog: LibraryEntry[], opts: LibFilterOptions): LibraryEntry[] {
  const q = (opts.query || "").trim().toLowerCase();
  const cat = (opts.category || "ALL").toUpperCase();
  const bus = (opts.bus || "ALL").toUpperCase();
  const arch = opts.arch || "ALL";
  const status = opts.status || "ALL";
  const installedMap = opts.installedMap ?? new Map<string, InstalledLibRecord>();
  const favorites = opts.favorites ?? new Set<string>();
  const sketchMissing = opts.sketchMissingNames ?? new Set<string>();

  const filtered = catalog.filter((lib) => {
    if (cat !== "ALL" && lib.category.toUpperCase() !== cat) return false;
    if (bus !== "ALL" && !lib.buses.includes(bus as LibBus)) return false;
    if (arch !== "ALL" && !lib.architectures.includes(arch)) return false;

    const inst = installedMap.get(lib.name.toLowerCase());
    if (status === "INSTALLED" && !inst) return false;
    if (status === "MISSING" && !sketchMissing.has(lib.name.toLowerCase())) return false;
    if (status === "PINNED" && !(inst && inst.pinned)) return false;
    if (status === "UPDATES" && !(inst && classifyUpdateKind(inst.version, lib.latestVersion) !== "NONE")) return false;
    if (status === "FAVORITES" && !favorites.has(lib.name.toLowerCase())) return false;

    if (q) {
      const hay = `${lib.name} ${lib.author} ${lib.header} ${lib.category} ${lib.sentence} ${lib.buses.join(" ")}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const sort = opts.sort || "popularity";
  return [...filtered].sort((a, b) => {
    if (sort === "ram_asc") return a.ramKb - b.ramKb || a.name.localeCompare(b.name);
    if (sort === "flash_asc") return a.flashKb - b.flashKb || a.name.localeCompare(b.name);
    if (sort === "name_asc") return a.name.localeCompare(b.name);
    return b.popularity - a.popularity || a.name.localeCompare(b.name);
  });
}

// ---------------------------------------------------------------------------
// Sketch #include Parser & Transitive Dependency Auditor
// ---------------------------------------------------------------------------

const BUILTIN_CORE_HEADERS = new Set([
  "arduino.h",
  "wire.h",
  "spi.h",
  "wifi.h",
  "wificlient.h",
  "wificlientsecure.h",
  "wifiserver.h",
  "wifiudp.h",
  "httpclient.h",
  "webserver.h",
  "eeprom.h",
  "preferences.h",
  "fs.h",
  "spiffs.h",
  "littlefs.h",
  "sd.h",
  "sd_mmc.h",
  "esp_now.h",
  "esp_wifi.h",
  "esp_system.h",
  "esp_timer.h",
  "esp_task_wdt.h",
  "driver/twai.h",
  "driver/ledc.h",
  "driver/gpio.h",
  "freertos/freertos.h",
  "freertos/task.h",
  "freertos/queue.h",
  "softwareserial.h",
  "hardwareserial.h",
  "math.h",
  "cmath",
  "stdint.h",
  "cstdint",
  "stdbool.h",
  "stdio.h",
  "stdlib.h",
  "string.h",
  "cstring",
  "vector",
  "array",
  "algorithm",
  "functional",
]);

export interface ParsedInclude {
  header: string;
  line: number;
  isSystemAngle: boolean;
  isBuiltin: boolean;
}

export function parseSketchIncludes(code: string): ParsedInclude[] {
  // Strip block comments while preserving line count
  const stripped = code.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
  const lines = stripped.split(/\r?\n/);
  const out: ParsedInclude[] = [];
  const seen = new Set<string>();
  const re = /^\s*#\s*include\s*([<"])([^>"]+)[>"]/i;

  for (let i = 0; i < lines.length; i++) {
    const lineNoComment = lines[i].replace(/\/\/.*$/, "");
    const m = re.exec(lineNoComment);
    if (!m) continue;
    const isSystemAngle = m[1] === "<";
    const header = m[2].trim();
    const key = header.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      header,
      line: i + 1,
      isSystemAngle,
      isBuiltin: BUILTIN_CORE_HEADERS.has(key),
    });
  }
  return out;
}

export interface LibConflictIssue {
  severity: "error" | "warning";
  code: "ARCH_INCOMPATIBLE" | "CONFLICT_GROUP" | "ESP32_V3_MIGRATION" | "MISSING_TRANSITIVE";
  libraries: string[];
  message: string;
  recommendation: string;
}

export interface DependencyTreeNode {
  name: string;
  header: string;
  installed: boolean;
  direct: boolean;
  flashKb: number;
  ramKb: number;
  children: DependencyTreeNode[];
}

export interface SketchAuditReport {
  boardArch: Exclude<LibArch, "ALL">;
  includes: ParsedInclude[];
  builtinHeaders: string[];
  unknownHeaders: string[];
  directLibraries: LibraryEntry[];
  transitiveLibraries: LibraryEntry[];
  allRequiredLibraries: LibraryEntry[];
  missingLibraries: LibraryEntry[];
  missingTransitiveNames: string[];
  conflicts: LibConflictIssue[];
  dependencyTree: DependencyTreeNode[];
  totalFlashKb: number;
  totalRamKb: number;
  flashPct: number;
  ramPct: number;
}

export function resolveTransitiveDependencies(
  directLibs: LibraryEntry[],
  catalog: LibraryEntry[] = CURATED_LIBS,
): LibraryEntry[] {
  const directSet = new Set(directLibs.map((l) => l.name.toLowerCase()));
  const visited = new Set<string>(directSet);
  const transitive: LibraryEntry[] = [];
  const queue = [...directLibs];

  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const depName of cur.dependencies) {
      const key = depName.toLowerCase();
      if (visited.has(key)) continue;
      visited.add(key);
      const depLib = findLibraryByName(depName, catalog);
      if (depLib) {
        transitive.push(depLib);
        queue.push(depLib);
      }
    }
  }
  return transitive;
}

export function auditSketchDependencies(
  code: string,
  boardArch: LibArch,
  installedMap: Map<string, InstalledLibRecord>,
  catalog: LibraryEntry[] = CURATED_LIBS,
): SketchAuditReport {
  const effectiveArch: Exclude<LibArch, "ALL"> = boardArch === "ALL" ? "ESP32" : boardArch;
  const includes = parseSketchIncludes(code);
  const builtinHeaders: string[] = [];
  const unknownHeaders: string[] = [];
  const directLibraries: LibraryEntry[] = [];
  const seenDirect = new Set<string>();

  for (const inc of includes) {
    if (inc.isBuiltin) {
      builtinHeaders.push(inc.header);
      continue;
    }
    const lib = findLibraryByHeader(inc.header, catalog);
    if (lib) {
      if (!seenDirect.has(lib.name.toLowerCase())) {
        seenDirect.add(lib.name.toLowerCase());
        directLibraries.push(lib);
      }
    } else {
      unknownHeaders.push(inc.header);
    }
  }

  const transitiveLibraries = resolveTransitiveDependencies(directLibraries, catalog);
  const allRequiredLibraries = [...directLibraries, ...transitiveLibraries];
  const missingLibraries = allRequiredLibraries.filter((l) => !installedMap.has(l.name.toLowerCase()));
  const missingTransitiveNames = transitiveLibraries
    .filter((l) => !installedMap.has(l.name.toLowerCase()))
    .map((l) => l.name);

  const conflicts: LibConflictIssue[] = [];

  // 1. Architecture compatibility & ESP32 Core v3 checks
  for (const lib of allRequiredLibraries) {
    if (!lib.architectures.includes(effectiveArch)) {
      const altRec =
        lib.name === "Servo" && (effectiveArch === "ESP32" || effectiveArch === "ESP32-S3")
          ? "Replace #include <Servo.h> with #include <ESP32Servo.h> and install ESP32Servo."
          : `Switch target board or select a ${effectiveArch}-compatible alternative.`;
      conflicts.push({
        severity: "error",
        code: "ARCH_INCOMPATIBLE",
        libraries: [lib.name],
        message: `${lib.name} (${lib.header}) does not support target architecture ${effectiveArch}.`,
        recommendation: altRec,
      });
    } else if (
      (effectiveArch === "ESP32" || effectiveArch === "ESP32-S3") &&
      (lib.esp32CoreV3 === "MIGRATION_NEEDED" || lib.esp32CoreV3 === "INCOMPATIBLE")
    ) {
      conflicts.push({
        severity: lib.esp32CoreV3 === "INCOMPATIBLE" ? "error" : "warning",
        code: "ESP32_V3_MIGRATION",
        libraries: [lib.name],
        message: `ESP32 Core v3 note for ${lib.name}: ${lib.esp32CoreV3Note || "Verify v3 compatibility."}`,
        recommendation: `Pin ${lib.name} to latest v${lib.latestVersion} or migrate to the v3-native driver.`,
      });
    }
  }

  // 2. Duplicate functional conflict groups (e.g., two OLED or two MPU6050 libraries)
  const byGroup = new Map<string, LibraryEntry[]>();
  for (const lib of allRequiredLibraries) {
    if (!lib.conflictGroup) continue;
    const arr = byGroup.get(lib.conflictGroup) ?? [];
    arr.push(lib);
    byGroup.set(lib.conflictGroup, arr);
  }
  for (const [group, libs] of byGroup.entries()) {
    if (libs.length > 1) {
      conflicts.push({
        severity: "warning",
        code: "CONFLICT_GROUP",
        libraries: libs.map((l) => l.name),
        message: `Overlapping libraries in "${group}" group: ${libs.map((l) => l.name).join(" + ")}.`,
        recommendation: `Keep a single ${group} driver to prevent symbol collisions and wasted Flash/RAM.`,
      });
    }
  }

  // 3. Missing transitive dependencies notice
  if (missingTransitiveNames.length > 0) {
    conflicts.push({
      severity: "warning",
      code: "MISSING_TRANSITIVE",
      libraries: missingTransitiveNames,
      message: `Indirect dependencies required by your sketch are missing: ${missingTransitiveNames.join(", ")}.`,
      recommendation: "Click INSTALL ALL MISSING to pull both direct and transitive dependencies.",
    });
  }

  // Build dependency tree
  const buildNode = (lib: LibraryEntry, direct: boolean, trail: Set<string>): DependencyTreeNode => {
    const nextTrail = new Set(trail);
    nextTrail.add(lib.name.toLowerCase());
    const children: DependencyTreeNode[] = [];
    for (const depName of lib.dependencies) {
      if (nextTrail.has(depName.toLowerCase())) continue;
      const depLib = findLibraryByName(depName, catalog);
      if (depLib) children.push(buildNode(depLib, false, nextTrail));
    }
    return {
      name: lib.name,
      header: lib.header,
      installed: installedMap.has(lib.name.toLowerCase()),
      direct,
      flashKb: lib.flashKb,
      ramKb: lib.ramKb,
      children,
    };
  };

  const dependencyTree = directLibraries.map((lib) => buildNode(lib, true, new Set()));

  const totalFlashKb = Number(allRequiredLibraries.reduce((s, l) => s + l.flashKb, 0).toFixed(1));
  const totalRamKb = Number(allRequiredLibraries.reduce((s, l) => s + l.ramKb, 0).toFixed(1));
  const budget = BOARD_MEMORY_BUDGETS[effectiveArch];
  const flashPct = Number(Math.min(100, (totalFlashKb / budget.flashKb) * 100).toFixed(1));
  const ramPct = Number(Math.min(100, (totalRamKb / budget.ramKb) * 100).toFixed(1));

  return {
    boardArch: effectiveArch,
    includes,
    builtinHeaders,
    unknownHeaders,
    directLibraries,
    transitiveLibraries,
    allRequiredLibraries,
    missingLibraries,
    missingTransitiveNames,
    conflicts,
    dependencyTree,
    totalFlashKb,
    totalRamKb,
    flashPct,
    ramPct,
  };
}

export function detectUnusedInstalledLibraries(
  code: string,
  installedMap: Map<string, InstalledLibRecord>,
  catalog: LibraryEntry[] = CURATED_LIBS,
): InstalledLibRecord[] {
  const audit = auditSketchDependencies(code, "ESP32", installedMap, catalog);
  const usedSet = new Set(audit.allRequiredLibraries.map((l) => l.name.toLowerCase()));
  const unused: InstalledLibRecord[] = [];
  for (const rec of installedMap.values()) {
    if (!usedSet.has(rec.name.toLowerCase())) {
      unused.push(rec);
    }
  }
  return unused.sort((a, b) => a.name.localeCompare(b.name));
}

// ---------------------------------------------------------------------------
// Custom Manual Source Validation & Preview (GitHub URL / ZIP / Name)
// ---------------------------------------------------------------------------

export interface CustomSourcePreview {
  valid: boolean;
  kind: "git" | "zip" | "registry";
  normalizedSource: string;
  displayName: string;
  repoOwner?: string;
  repoName?: string;
  refTag?: string;
  error?: string;
  warning?: string;
}

export function validateCustomLibSource(kind: "git" | "zip" | "registry", rawInput: string): CustomSourcePreview {
  const raw = (rawInput || "").trim();
  if (!raw) {
    return { valid: false, kind, normalizedSource: "", displayName: "", error: "Source input cannot be empty." };
  }
  if (/[;&|`$<>]/.test(raw)) {
    return { valid: false, kind, normalizedSource: raw, displayName: "", error: "Shell metacharacters are not permitted." };
  }

  if (kind === "git") {
    // Support https://github.com/owner/repo[@tag] or #branch
    const tagMatch = raw.match(/^(https:\/\/(?:github\.com|gitlab\.com|bitbucket\.org)\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?)(?:[@#]([A-Za-z0-9._/-]+))?$/i);
    if (!tagMatch) {
      return {
        valid: false,
        kind,
        normalizedSource: raw,
        displayName: "",
        error: "Expected https://github.com/<owner>/<repo>[@tag] (or GitLab / Bitbucket HTTPS URL).",
      };
    }
    const baseUrl = tagMatch[1].endsWith(".git") ? tagMatch[1] : `${tagMatch[1]}.git`;
    const repoOwner = tagMatch[2];
    const repoName = tagMatch[3].replace(/\.git$/i, "");
    const refTag = tagMatch[4] || undefined;
    return {
      valid: true,
      kind,
      normalizedSource: refTag ? `${baseUrl}#${refTag}` : baseUrl,
      displayName: `${repoOwner}/${repoName}`,
      repoOwner,
      repoName,
      refTag,
      warning: refTag ? undefined : "No @tag specified — will track default branch HEAD.",
    };
  }

  if (kind === "zip") {
    if (!/\.zip$/i.test(raw)) {
      return {
        valid: false,
        kind,
        normalizedSource: raw,
        displayName: "",
        error: "ZIP source must end with .zip (local path or HTTPS archive URL).",
      };
    }
    const base = raw.split(/[\\/]/).pop() || raw;
    return {
      valid: true,
      kind,
      normalizedSource: raw,
      displayName: base.replace(/\.zip$/i, ""),
    };
  }

  // registry library name, optional @version
  const regMatch = raw.match(/^([A-Za-z0-9][A-Za-z0-9 _.-]{1,64})(?:@([0-9]+\.[0-9]+\.[0-9]+(?:-[A-Za-z0-9.-]+)?))?$/);
  if (!regMatch) {
    return {
      valid: false,
      kind,
      normalizedSource: raw,
      displayName: "",
      error: "Invalid library name. Use e.g. 'ArduinoJson' or 'ArduinoJson@7.2.1'.",
    };
  }
  return {
    valid: true,
    kind,
    normalizedSource: regMatch[2] ? `${regMatch[1].trim()}@${regMatch[2]}` : regMatch[1].trim(),
    displayName: regMatch[1].trim(),
    refTag: regMatch[2],
  };
}

// ---------------------------------------------------------------------------
// Manifest Generators & Lockfile Round-Trip
// ---------------------------------------------------------------------------

export function generatePlatformioIni(
  installed: InstalledLibRecord[],
  boardArch: LibArch,
  catalog: LibraryEntry[] = CURATED_LIBS,
): string {
  const effectiveArch: Exclude<LibArch, "ALL"> = boardArch === "ALL" ? "ESP32" : boardArch;
  const budget = BOARD_MEMORY_BUDGETS[effectiveArch];
  const sorted = [...installed].sort((a, b) => a.name.localeCompare(b.name));
  const depLines = sorted.map((rec) => {
    if (rec.source === "git" && rec.customUrl) {
      return `    ${rec.customUrl}`;
    }
    const meta = findLibraryByName(rec.name, catalog);
    const spec = meta?.platformioSpec || rec.name;
    const op = rec.pinned ? "==" : "^";
    return `    ${spec}@${op}${rec.version}`;
  });
  return [
    `; Generated by ASTRO Library Manager Pro`,
    `[env:${budget.pioBoard}]`,
    `platform = ${budget.pioPlatform}`,
    `board = ${budget.pioBoard}`,
    `framework = arduino`,
    `monitor_speed = 115200`,
    `lib_deps =`,
    ...(depLines.length > 0 ? depLines : ["    ; No libraries installed yet"]),
    "",
  ].join("\n");
}

export function generateSketchYaml(
  installed: InstalledLibRecord[],
  boardArch: LibArch,
): string {
  const effectiveArch: Exclude<LibArch, "ALL"> = boardArch === "ALL" ? "ESP32" : boardArch;
  const budget = BOARD_MEMORY_BUDGETS[effectiveArch];
  const profileName = effectiveArch.toLowerCase().replace(/[^a-z0-9]/g, "_");
  const sorted = [...installed].sort((a, b) => a.name.localeCompare(b.name));
  const libLines = sorted.map((rec) => `      - ${rec.name} (${rec.version})`);
  return [
    `# Generated by ASTRO Library Manager Pro (arduino-cli profile)`,
    `default_profile: ${profileName}`,
    `profiles:`,
    `  ${profileName}:`,
    `    fqbn: ${budget.arduinoFqbn}`,
    `    libraries:`,
    ...(libLines.length > 0 ? libLines : ["      # No libraries installed yet"]),
    "",
  ].join("\n");
}

export function generateIdfComponentYml(
  installed: InstalledLibRecord[],
  catalog: LibraryEntry[] = CURATED_LIBS,
): string {
  const sorted = [...installed].sort((a, b) => a.name.localeCompare(b.name));
  const lines = [
    `# Generated by ASTRO Library Manager Pro (ESP-IDF Component Manager)`,
    `dependencies:`,
    `  idf: ">=5.1.0"`,
  ];
  for (const rec of sorted) {
    const meta = findLibraryByName(rec.name, catalog);
    const compKey = meta?.idfComponent || rec.name.toLowerCase().replace(/[^a-z0-9]+/g, "_");
    const verExpr = rec.pinned ? `"==${rec.version}"` : `"^${rec.version}"`;
    lines.push(`  ${compKey}:`);
    lines.push(`    version: ${verExpr}`);
    if (rec.source === "git" && rec.customUrl) {
      lines.push(`    git: "${rec.customUrl}"`);
    }
  }
  lines.push("");
  return lines.join("\n");
}

export interface AstroLockfileV1 {
  schema: "astro-libs-lock/v1";
  generatedAt: string;
  boardArch: LibArch;
  libraries: InstalledLibRecord[];
  favorites: string[];
  customProfiles: CustomLibProfile[];
}

export function generateAstroLockJson(
  installed: InstalledLibRecord[],
  boardArch: LibArch,
  favorites: string[] = [],
  customProfiles: CustomLibProfile[] = [],
): string {
  const payload: AstroLockfileV1 = {
    schema: "astro-libs-lock/v1",
    generatedAt: new Date().toISOString(),
    boardArch,
    libraries: [...installed].sort((a, b) => a.name.localeCompare(b.name)),
    favorites: [...favorites].sort(),
    customProfiles,
  };
  return JSON.stringify(payload, null, 2);
}

export function parseAstroLockJson(jsonText: string): { ok: true; data: AstroLockfileV1 } | { ok: false; error: string } {
  try {
    const parsed = JSON.parse(jsonText);
    if (!parsed || typeof parsed !== "object") {
      return { ok: false, error: "Lockfile root must be a JSON object." };
    }
    if (parsed.schema !== "astro-libs-lock/v1") {
      return { ok: false, error: `Unsupported lockfile schema: ${String(parsed.schema || "missing")}.` };
    }
    if (!Array.isArray(parsed.libraries)) {
      return { ok: false, error: "Lockfile 'libraries' field must be an array." };
    }
    const libraries: InstalledLibRecord[] = [];
    for (const item of parsed.libraries) {
      if (!item || typeof item.name !== "string" || typeof item.version !== "string") {
        return { ok: false, error: "Each library entry must have string 'name' and 'version'." };
      }
      libraries.push({
        name: item.name.trim(),
        version: item.version.trim(),
        pinned: Boolean(item.pinned),
        installedAt: typeof item.installedAt === "string" ? item.installedAt : new Date().toISOString(),
        source: item.source || "curated",
        customUrl: typeof item.customUrl === "string" ? item.customUrl : undefined,
      });
    }
    return {
      ok: true,
      data: {
        schema: "astro-libs-lock/v1",
        generatedAt: typeof parsed.generatedAt === "string" ? parsed.generatedAt : new Date().toISOString(),
        boardArch: (parsed.boardArch as LibArch) || "ESP32",
        libraries,
        favorites: Array.isArray(parsed.favorites) ? parsed.favorites.filter((x: unknown): x is string => typeof x === "string") : [],
        customProfiles: Array.isArray(parsed.customProfiles) ? parsed.customProfiles : [],
      },
    };
  } catch (err) {
    return { ok: false, error: `Invalid JSON: ${String(err)}` };
  }
}

// ---------------------------------------------------------------------------
// Editor Code Helpers
// ---------------------------------------------------------------------------

export function insertIncludeIntoCode(code: string, header: string): { code: string; inserted: boolean } {
  const cleanHeader = header.trim().replace(/^<|>$/g, "");
  const includeLine = `#include <${cleanHeader}>`;
  const existing = parseSketchIncludes(code);
  if (existing.some((e) => e.header.toLowerCase() === cleanHeader.toLowerCase())) {
    return { code, inserted: false };
  }
  const lines = code.split(/\r?\n/);
  let lastIncludeIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*#\s*include\s*[<"]/.test(lines[i])) {
      lastIncludeIdx = i;
    }
  }
  if (lastIncludeIdx >= 0) {
    lines.splice(lastIncludeIdx + 1, 0, includeLine);
  } else {
    lines.unshift(includeLine, "");
  }
  return { code: lines.join("\n"), inserted: true };
}
