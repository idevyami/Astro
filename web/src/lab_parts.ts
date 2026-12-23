export type PinKind = "power" | "gnd" | "signal" | "i2c" | "pwm" | "analog" | "passive";

export interface PinDef {
  id: string;
  label: string;
  x: number;
  y: number;
  kind: PinKind;
  gpio?: number;
  voltage?: number;
}

export type PartCategory =
  | "MCU"
  | "PASSIVE"
  | "POWER"
  | "DISPLAY"
  | "INPUT"
  | "SENSOR"
  | "ACTUATOR"
  | "COMMS";

export type BoardType = "esp32" | "esp32s3" | "uno" | "nano" | "mega" | "teensy41" | "pico" | "stm32";

export type PartType =
  | BoardType
  | "resistor"
  | "capacitor"
  | "battery"
  | "buck"
  | "led"
  | "neopixel"
  | "sevenseg"
  | "oled"
  | "lcd1602"
  | "lcd2004"
  | "tft_ili9341"
  | "led_matrix"
  | "button"
  | "switch"
  | "pot"
  | "joystick"
  | "rotary"
  | "keypad4x4"
  | "mpu6050"
  | "dht22"
  | "ultrasonic"
  | "vl53l0x"
  | "bme280"
  | "ina219"
  | "as5600"
  | "ldr"
  | "pir"
  | "ds3231"
  | "soil_cap"
  | "gps_neo6m"
  | "hx711"
  | "servo"
  | "pca9685"
  | "stepper"
  | "motor"
  | "l298n"
  | "mosfet_irf520"
  | "relay"
  | "buzzer"
  | "can_mcp2515"
  | "nrf24"
  | "max485"
  | "rfid_rc522"
  | "sdcard"
  | "diode_1n4007"
  | "transistor_2n2222"
  | "logic_shifter"
  | "rgb_led"
  | "thermistor_ntc"
  | "hall_a3144"
  | "buzzer_passive"
  | "mq2_gas"
  | "flame_ir"
  | "rain_drop"
  | "ws2812_strip"
  | "esp_cam"
  | "optocoupler_pc817"
  | "current_acs712"
  | "solenoid_lock"
  | "lora_sx1278"
  | "bus_bar"
  | "pot_slide"
  | "dip_switch4"
  | "oled_sh1106"
  | "fan_pwm"
  | "bluetooth_hc05"
  | "stepper_tmc2209"
  | "lidar_tfmini"
  | "ina226_power"
  | "dac_mcp4725"
  | "ads1115_adc"
  | "esc_bldc";

export interface WorkbenchPart {
  uid: string;
  type: PartType;
  category: PartCategory;
  family?: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number; // 0, 90, 180, 270
  pins: PinDef[];
  props: {
    color?: string;
    ohms?: number;
    microFarads?: number;
    i2cAddr?: string;
    voltage?: number;
    servoModel?: "SG90" | "MG996R" | "DS3218";
    ledCount?: number;
    loadPct?: number;
    noiseDeg?: number;
  };
  state: {
    lit?: number; // 0..1
    pressed?: boolean;
    toggled?: boolean;
    value?: number; // Pot 0..100, Ultrasonic cm, VL53L0X mm, Temp C, Joystick X, Angle, Weight g
    value2?: number; // Humidity %, Roll deg, Pressure hPa, Joystick Y, Current mA, GPS speed
    angle?: number; // Servo 0..270, Stepper deg, AS5600 deg
    rpm?: number;
    spinDeg?: number;
    digit?: number; // 7-seg 0..9
    hue?: number; // NeoPixel ring
    currentMa?: number;
    lines?: string[];
    text?: string;
    lastKey?: string;
  };
}

export interface Wire {
  id: string;
  fromUid: string;
  fromPin: string;
  toUid: string;
  toPin: string;
  color: string;
}

export interface CatalogItem {
  type: PartType;
  name: string;
  category: PartCategory;
  family: string;
  badge: string;
}

export const LAB_CATALOG: CatalogItem[] = [
  // PASSIVE
  { type: "resistor", name: "Resistor (4-Band)", category: "PASSIVE", family: "Passive", badge: "100Ω–100kΩ" },
  { type: "capacitor", name: "Electrolytic Cap", category: "PASSIVE", family: "Passive", badge: "10–1000µF" },
  { type: "diode_1n4007", name: "1N4007 Flyback Diode", category: "PASSIVE", family: "Protection", badge: "1000V 1A" },
  // POWER
  { type: "battery", name: "LiPo / DC Power", category: "POWER", family: "Power Rail", badge: "3.3V–12V" },
  { type: "buck", name: "LM2596 Buck BEC", category: "POWER", family: "Power Rail", badge: "REGULATOR" },
  { type: "bus_bar", name: "Power Bus Rail (4x2)", category: "POWER", family: "Power Rail", badge: "VCC/GND BUS" },
  { type: "logic_shifter", name: "3.3V-5V Level Shifter", category: "POWER", family: "Level Shift", badge: "4-CH BI-DIR" },
  { type: "optocoupler_pc817", name: "PC817 Optocoupler", category: "POWER", family: "Isolation", badge: "5kV ISO" },
  // DISPLAY
  { type: "led", name: "LED Indicator", category: "DISPLAY", family: "Optics", badge: "20mA" },
  { type: "rgb_led", name: "RGB LED (4-Pin)", category: "DISPLAY", family: "Optics", badge: "PWM RGB" },
  { type: "neopixel", name: "NeoPixel Ring", category: "DISPLAY", family: "Optics", badge: "WS2812B" },
  { type: "ws2812_strip", name: "WS2812B 8-LED Strip", category: "DISPLAY", family: "Optics", badge: "RGB STRIP" },
  { type: "sevenseg", name: "7-Segment Display", category: "DISPLAY", family: "Optics", badge: "DIGIT" },
  { type: "oled", name: "SSD1306 OLED", category: "DISPLAY", family: "I2C Display", badge: "I2C 0x3C" },
  { type: "oled_sh1106", name: "SH1106 1.3in Big OLED", category: "DISPLAY", family: "I2C Display", badge: "I2C 0x3C" },
  { type: "lcd1602", name: "LCD 16x2 I2C", category: "DISPLAY", family: "I2C Display", badge: "I2C 0x27" },
  { type: "lcd2004", name: "LCD 20x4 I2C Big", category: "DISPLAY", family: "I2C Display", badge: "I2C 0x27" },
  { type: "tft_ili9341", name: "ILI9341 2.4in Color TFT", category: "DISPLAY", family: "SPI TFT LCD", badge: "SPI 320x240" },
  { type: "led_matrix", name: "MAX7219 8x8 Matrix", category: "DISPLAY", family: "Optics", badge: "SPI 8x8" },
  // INPUT
  { type: "button", name: "Push Button", category: "INPUT", family: "HMI", badge: "TACTILE" },
  { type: "switch", name: "Slide Switch", category: "INPUT", family: "HMI", badge: "SPDT" },
  { type: "dip_switch4", name: "4-Way DIP Switch", category: "INPUT", family: "HMI", badge: "4-BIT CFG" },
  { type: "pot", name: "Potentiometer", category: "INPUT", family: "Analog HMI", badge: "10kΩ ADC" },
  { type: "pot_slide", name: "Linear Slide Fader 10k", category: "INPUT", family: "Analog HMI", badge: "10kΩ SLIDE" },
  { type: "joystick", name: "2-Axis Joystick", category: "INPUT", family: "Analog HMI", badge: "X/Y + SW" },
  { type: "rotary", name: "KY-040 Encoder", category: "INPUT", family: "HMI", badge: "CLK/DT" },
  { type: "keypad4x4", name: "4x4 Matrix Keypad", category: "INPUT", family: "HMI", badge: "16-KEY" },
  // SENSOR
  { type: "mpu6050", name: "MPU6050 6-DoF IMU", category: "SENSOR", family: "IMU & Nav", badge: "I2C 0x68" },
  { type: "bme280", name: "BME280 Barometer", category: "SENSOR", family: "Environment", badge: "I2C 0x76" },
  { type: "vl53l0x", name: "VL53L0X Laser ToF", category: "SENSOR", family: "Rangefinder", badge: "I2C 0x29" },
  { type: "lidar_tfmini", name: "TFmini-S Laser LiDAR", category: "SENSOR", family: "Rangefinder", badge: "UART 12m" },
  { type: "ultrasonic", name: "HC-SR04 Ultrasonic", category: "SENSOR", family: "Rangefinder", badge: "2–400cm" },
  { type: "as5600", name: "AS5600 Mag Encoder", category: "SENSOR", family: "FOC / Motor", badge: "I2C 0x36" },
  { type: "ina219", name: "INA219 Power Sense", category: "SENSOR", family: "Power Sense", badge: "I2C 0x40" },
  { type: "ina226_power", name: "INA226 36V/20A Monitor", category: "SENSOR", family: "Power Sense", badge: "I2C 0x41" },
  { type: "ads1115_adc", name: "ADS1115 16-Bit 4-Ch ADC", category: "SENSOR", family: "Analog ADC", badge: "I2C 0x48" },
  { type: "current_acs712", name: "ACS712 30A Current", category: "SENSOR", family: "Power Sense", badge: "±30A HALL" },
  { type: "dht22", name: "DHT22 Temp/Hum", category: "SENSOR", family: "Environment", badge: "1-WIRE" },
  { type: "ldr", name: "LDR Light Sensor", category: "SENSOR", family: "Environment", badge: "ANALOG" },
  { type: "pir", name: "PIR Motion Sensor", category: "SENSOR", family: "Environment", badge: "DIGITAL" },
  { type: "ds3231", name: "DS3231 Precision RTC", category: "SENSOR", family: "Timing", badge: "I2C 0x68" },
  { type: "soil_cap", name: "Capacitive Soil v1.2", category: "SENSOR", family: "Environment", badge: "ANALOG" },
  { type: "gps_neo6m", name: "NEO-6M GPS Module", category: "SENSOR", family: "IMU & Nav", badge: "UART NMEA" },
  { type: "hx711", name: "HX711 Load Cell 24-bit", category: "SENSOR", family: "Force / Weight", badge: "0–5000g" },
  { type: "thermistor_ntc", name: "NTC 10kΩ Thermistor", category: "SENSOR", family: "Environment", badge: "-20..120°C" },
  { type: "hall_a3144", name: "A3144 Hall Effect", category: "SENSOR", family: "FOC / Motor", badge: "MAGNETIC" },
  { type: "mq2_gas", name: "MQ-2 Smoke/Gas Sensor", category: "SENSOR", family: "Safety", badge: "0–2000ppm" },
  { type: "flame_ir", name: "IR Flame Detector", category: "SENSOR", family: "Safety", badge: "IR 760nm" },
  { type: "rain_drop", name: "Rain / Water Sensor", category: "SENSOR", family: "Environment", badge: "ANALOG" },
  // ACTUATOR
  { type: "servo", name: "SG90 / MG996R Servo", category: "ACTUATOR", family: "Servo", badge: "PWM" },
  { type: "pca9685", name: "PCA9685 16-Ch PWM", category: "ACTUATOR", family: "Servo", badge: "I2C 0x40" },
  { type: "stepper", name: "NEMA17 + A4988", category: "ACTUATOR", family: "Motion", badge: "STEP/DIR" },
  { type: "stepper_tmc2209", name: "TMC2209 SilentStepStick", category: "ACTUATOR", family: "Motion", badge: "UART 256uS" },
  { type: "motor", name: "BLDC / DC Motor", category: "ACTUATOR", family: "Motion", badge: "PWM" },
  { type: "esc_bldc", name: "30A BLDC Drone ESC", category: "ACTUATOR", family: "Motion", badge: "50Hz/DSHOT" },
  { type: "fan_pwm", name: "12V 4-Pin PWM Fan", category: "ACTUATOR", family: "Thermal", badge: "PWM + TACH" },
  { type: "dac_mcp4725", name: "MCP4725 12-Bit I2C DAC", category: "ACTUATOR", family: "Analog Out", badge: "I2C 0x60" },
  { type: "l298n", name: "L298N Dual H-Bridge", category: "ACTUATOR", family: "Motion", badge: "2A/CH" },
  { type: "mosfet_irf520", name: "IRF520 Power MOSFET", category: "ACTUATOR", family: "Switching", badge: "PWM 24V" },
  { type: "transistor_2n2222", name: "2N2222 NPN BJT", category: "ACTUATOR", family: "Switching", badge: "TO-92 800mA" },
  { type: "relay", name: "5V Relay Module", category: "ACTUATOR", family: "Switching", badge: "NO/NC" },
  { type: "solenoid_lock", name: "12V Solenoid Lock", category: "ACTUATOR", family: "Access / Lock", badge: "12V LATCH" },
  { type: "buzzer", name: "Active Buzzer", category: "ACTUATOR", family: "Audio", badge: "PIEZO" },
  { type: "buzzer_passive", name: "Passive Piezo Speaker", category: "ACTUATOR", family: "Audio", badge: "PWM TONE" },
  // COMMS
  { type: "can_mcp2515", name: "MCP2515 CAN Bus", category: "COMMS", family: "Fieldbus", badge: "SPI/CAN" },
  { type: "max485", name: "MAX485 RS-485 Modbus", category: "COMMS", family: "Fieldbus", badge: "RS-485" },
  { type: "nrf24", name: "nRF24L01+ Radio", category: "COMMS", family: "Wireless", badge: "2.4GHz" },
  { type: "lora_sx1278", name: "LoRa SX1278 433MHz", category: "COMMS", family: "Wireless", badge: "SPI LORA" },
  { type: "bluetooth_hc05", name: "HC-05 Bluetooth SPP", category: "COMMS", family: "Wireless", badge: "UART BT" },
  { type: "rfid_rc522", name: "RC522 RFID/NFC 13.56M", category: "COMMS", family: "Access / NFC", badge: "SPI RFID" },
  { type: "sdcard", name: "MicroSD SPI Logger", category: "COMMS", family: "Storage", badge: "SPI FAT32" },
  { type: "esp_cam", name: "ESP32-CAM OV2640", category: "COMMS", family: "Vision", badge: "CAM + FLASH" },
];

export const I2C_ADDR_OPTIONS: Partial<Record<PartType, string[]>> = {
  oled: ["0x3C", "0x3D"],
  oled_sh1106: ["0x3C", "0x3D"],
  lcd1602: ["0x27", "0x3F"],
  lcd2004: ["0x27", "0x3F"],
  mpu6050: ["0x68", "0x69"],
  ds3231: ["0x68"],
  vl53l0x: ["0x29", "0x30"],
  bme280: ["0x76", "0x77"],
  ina219: ["0x40", "0x41", "0x44", "0x45"],
  ina226_power: ["0x41", "0x40", "0x44", "0x45"],
  ads1115_adc: ["0x48", "0x49", "0x4A", "0x4B"],
  dac_mcp4725: ["0x60", "0x61"],
  as5600: ["0x36"],
  pca9685: ["0x40", "0x41", "0x42", "0x43"],
};

export function createMcuBoard(boardType: BoardType, x = 370, y = 60): WorkbenchPart {
  if (boardType === "uno") {
    const leftPins: [string, number | undefined, PinKind, number?][] = [
      ["5V", undefined, "power", 5],
      ["3V3", undefined, "power", 3.3],
      ["GND", undefined, "gnd", 0],
      ["A0", 14, "analog"],
      ["A1", 15, "analog"],
      ["A2", 16, "analog"],
      ["A3", 17, "analog"],
      ["A4/SDA", 18, "i2c"],
      ["A5/SCL", 19, "i2c"],
    ];
    const rightPins: [string, number | undefined, PinKind, number?][] = [
      ["GND2", undefined, "gnd", 0],
      ["D13", 13, "signal"],
      ["D12", 12, "signal"],
      ["D11~", 11, "pwm"],
      ["D10~", 10, "pwm"],
      ["D9~", 9, "pwm"],
      ["D8", 8, "signal"],
      ["D7", 7, "signal"],
      ["D6~", 6, "pwm"],
      ["D5~", 5, "pwm"],
      ["D4", 4, "signal"],
      ["D3~", 3, "pwm"],
      ["D2", 2, "signal"],
    ];
    const pins: PinDef[] = [];
    leftPins.forEach(([label, gpio, kind, voltage], i) =>
      pins.push({ id: label, label, x: 8, y: 76 + i * 24, kind, gpio, voltage })
    );
    rightPins.forEach(([label, gpio, kind, voltage], i) =>
      pins.push({ id: label, label, x: 204, y: 40 + i * 24, kind, gpio, voltage })
    );
    return {
      uid: "mcu-board",
      type: "uno",
      category: "MCU",
      label: "Arduino Uno R3",
      x,
      y,
      w: 212,
      h: 356,
      rotation: 0,
      pins,
      props: {},
      state: {},
    };
  }

  if (boardType === "teensy41") {
    const leftPins: [string, number | undefined, PinKind, number?][] = [
      ["GND", undefined, "gnd", 0],
      ["D0/RX1", 0, "signal"],
      ["D1/TX1", 1, "signal"],
      ["D2/PWM", 2, "pwm"],
      ["D3/PWM", 3, "pwm"],
      ["D4/PWM", 4, "pwm"],
      ["D5/PWM", 5, "pwm"],
      ["D6/PWM", 6, "pwm"],
      ["D7/PWM", 7, "pwm"],
      ["D8/PWM", 8, "pwm"],
      ["D9/PWM", 9, "pwm"],
      ["D10/CS", 10, "pwm"],
    ];
    const rightPins: [string, number | undefined, PinKind, number?][] = [
      ["5V", undefined, "power", 5],
      ["GND2", undefined, "gnd", 0],
      ["3V3", undefined, "power", 3.3],
      ["D23/A9", 23, "analog"],
      ["D22/CAN1", 22, "signal"],
      ["D21/A7", 21, "analog"],
      ["D20/A6", 20, "analog"],
      ["D19/SCL", 19, "i2c"],
      ["D18/SDA", 18, "i2c"],
      ["D17/A3", 17, "analog"],
      ["D16/A2", 16, "analog"],
      ["D14/A0", 14, "analog"],
    ];
    const pins: PinDef[] = [];
    leftPins.forEach(([label, gpio, kind, voltage], i) =>
      pins.push({ id: label, label, x: 8, y: 48 + i * 24, kind, gpio, voltage })
    );
    rightPins.forEach(([label, gpio, kind, voltage], i) =>
      pins.push({ id: label, label, x: 184, y: 48 + i * 24, kind, gpio, voltage })
    );
    return {
      uid: "mcu-board",
      type: "teensy41",
      category: "MCU",
      label: "Teensy 4.1 (600MHz)",
      x,
      y,
      w: 192,
      h: 356,
      rotation: 0,
      pins,
      props: {},
      state: {},
    };
  }

  if (boardType === "nano") {
    const leftPins: [string, number | undefined, PinKind, number?][] = [
      ["5V", undefined, "power", 5],
      ["3V3", undefined, "power", 3.3],
      ["GND", undefined, "gnd", 0],
      ["A0", 14, "analog"],
      ["A1", 15, "analog"],
      ["A2", 16, "analog"],
      ["A3", 17, "analog"],
      ["A4/SDA", 18, "i2c"],
      ["A5/SCL", 19, "i2c"],
      ["A6", 20, "analog"],
      ["A7", 21, "analog"],
    ];
    const rightPins: [string, number | undefined, PinKind, number?][] = [
      ["GND2", undefined, "gnd", 0],
      ["D13", 13, "signal"],
      ["D12", 12, "signal"],
      ["D11~", 11, "pwm"],
      ["D10~", 10, "pwm"],
      ["D9~", 9, "pwm"],
      ["D8", 8, "signal"],
      ["D6~", 6, "pwm"],
      ["D5~", 5, "pwm"],
      ["D3~", 3, "pwm"],
      ["D2", 2, "signal"],
    ];
    const pins: PinDef[] = [];
    leftPins.forEach(([label, gpio, kind, voltage], i) =>
      pins.push({ id: label, label, x: 8, y: 52 + i * 24, kind, gpio, voltage })
    );
    rightPins.forEach(([label, gpio, kind, voltage], i) =>
      pins.push({ id: label, label, x: 164, y: 52 + i * 24, kind, gpio, voltage })
    );
    return {
      uid: "mcu-board",
      type: "nano",
      category: "MCU",
      label: "Arduino Nano V3",
      x,
      y,
      w: 172,
      h: 332,
      rotation: 0,
      pins,
      props: {},
      state: {},
    };
  }

  if (boardType === "mega") {
    const leftPins: [string, number | undefined, PinKind, number?][] = [
      ["5V", undefined, "power", 5],
      ["3V3", undefined, "power", 3.3],
      ["GND", undefined, "gnd", 0],
      ["A0", 54, "analog"],
      ["A1", 55, "analog"],
      ["A2", 56, "analog"],
      ["A3", 57, "analog"],
      ["D20/SDA", 20, "i2c"],
      ["D21/SCL", 21, "i2c"],
      ["D50/MISO", 50, "signal"],
      ["D51/MOSI", 51, "signal"],
      ["D52/SCK", 52, "signal"],
      ["D53/SS", 53, "signal"],
    ];
    const rightPins: [string, number | undefined, PinKind, number?][] = [
      ["GND2", undefined, "gnd", 0],
      ["D13~", 13, "pwm"],
      ["D12~", 12, "pwm"],
      ["D11~", 11, "pwm"],
      ["D10~", 10, "pwm"],
      ["D9~", 9, "pwm"],
      ["D8~", 8, "pwm"],
      ["D7~", 7, "pwm"],
      ["D6~", 6, "pwm"],
      ["D5~", 5, "pwm"],
      ["D4~", 4, "pwm"],
      ["D3~", 3, "pwm"],
      ["D2~", 2, "pwm"],
    ];
    const pins: PinDef[] = [];
    leftPins.forEach(([label, gpio, kind, voltage], i) =>
      pins.push({ id: label, label, x: 8, y: 44 + i * 24, kind, gpio, voltage })
    );
    rightPins.forEach(([label, gpio, kind, voltage], i) =>
      pins.push({ id: label, label, x: 216, y: 44 + i * 24, kind, gpio, voltage })
    );
    return {
      uid: "mcu-board",
      type: "mega",
      category: "MCU",
      label: "Arduino Mega 2560",
      x,
      y,
      w: 224,
      h: 372,
      rotation: 0,
      pins,
      props: {},
      state: {},
    };
  }

  if (boardType === "pico") {
    const leftPins: [string, number | undefined, PinKind, number?][] = [
      ["GP0/TX0", 0, "signal"],
      ["GP1/RX0", 1, "signal"],
      ["GND", undefined, "gnd", 0],
      ["GP2/PWM", 2, "pwm"],
      ["GP3/PWM", 3, "pwm"],
      ["GP4/SDA", 4, "i2c"],
      ["GP5/SCL", 5, "i2c"],
      ["GP6/PWM", 6, "pwm"],
      ["GP7/PWM", 7, "pwm"],
      ["GP8/PWM", 8, "pwm"],
      ["GP9/PWM", 9, "pwm"],
      ["GP10/SCK", 10, "pwm"],
    ];
    const rightPins: [string, number | undefined, PinKind, number?][] = [
      ["5V/VBUS", undefined, "power", 5],
      ["3V3", undefined, "power", 3.3],
      ["GND2", undefined, "gnd", 0],
      ["GP28/A2", 28, "analog"],
      ["GP27/A1", 27, "analog"],
      ["GP26/A0", 26, "analog"],
      ["GP22", 22, "signal"],
      ["GP21/SCL", 21, "i2c"],
      ["GP20/SDA", 20, "i2c"],
      ["GP19/TX", 19, "pwm"],
      ["GP18/SCK", 18, "pwm"],
      ["GP17/CS", 17, "pwm"],
    ];
    const pins: PinDef[] = [];
    leftPins.forEach(([label, gpio, kind, voltage], i) =>
      pins.push({ id: label, label, x: 8, y: 48 + i * 24, kind, gpio, voltage })
    );
    rightPins.forEach(([label, gpio, kind, voltage], i) =>
      pins.push({ id: label, label, x: 184, y: 48 + i * 24, kind, gpio, voltage })
    );
    return {
      uid: "mcu-board",
      type: "pico",
      category: "MCU",
      label: "Raspberry Pi Pico",
      x,
      y,
      w: 192,
      h: 350,
      rotation: 0,
      pins,
      props: {},
      state: {},
    };
  }

  if (boardType === "stm32") {
    const leftPins: [string, number | undefined, PinKind, number?][] = [
      ["3V3", undefined, "power", 3.3],
      ["GND", undefined, "gnd", 0],
      ["PA0/A0", 0, "analog"],
      ["PA1/A1", 1, "analog"],
      ["PA2/TX2", 2, "pwm"],
      ["PA3/RX2", 3, "pwm"],
      ["PA4/CS", 4, "signal"],
      ["PA5/SCK", 5, "signal"],
      ["PA6/MISO", 6, "pwm"],
      ["PA7/MOSI", 7, "pwm"],
      ["PB0/PWM", 16, "pwm"],
      ["PB1/PWM", 17, "pwm"],
    ];
    const rightPins: [string, number | undefined, PinKind, number?][] = [
      ["5V", undefined, "power", 5],
      ["GND2", undefined, "gnd", 0],
      ["PB9/CAN", 25, "pwm"],
      ["PB8/CAN", 24, "pwm"],
      ["PB7/SDA", 23, "i2c"],
      ["PB6/SCL", 22, "i2c"],
      ["PA10/RX1", 10, "signal"],
      ["PA9/TX1", 9, "signal"],
      ["PA8/PWM", 8, "pwm"],
      ["PB15", 31, "signal"],
      ["PB14", 30, "signal"],
      ["PC13/LED", 32, "signal"],
    ];
    const pins: PinDef[] = [];
    leftPins.forEach(([label, gpio, kind, voltage], i) =>
      pins.push({ id: label, label, x: 8, y: 48 + i * 24, kind, gpio, voltage })
    );
    rightPins.forEach(([label, gpio, kind, voltage], i) =>
      pins.push({ id: label, label, x: 184, y: 48 + i * 24, kind, gpio, voltage })
    );
    return {
      uid: "mcu-board",
      type: "stm32",
      category: "MCU",
      label: "STM32 Blue Pill",
      x,
      y,
      w: 192,
      h: 350,
      rotation: 0,
      pins,
      props: {},
      state: {},
    };
  }

  const isS3 = boardType === "esp32s3";
  const leftPins: [string, number | undefined, PinKind, number?][] = isS3
    ? [
        ["3V3", undefined, "power", 3.3],
        ["GND", undefined, "gnd", 0],
        ["GPIO 4", 4, "analog"],
        ["GPIO 5", 5, "analog"],
        ["GPIO 6", 6, "pwm"],
        ["GPIO 7", 7, "pwm"],
        ["GPIO 15", 15, "pwm"],
        ["GPIO 16", 16, "pwm"],
        ["GPIO 17", 17, "signal"],
        ["GPIO 18", 18, "pwm"],
        ["GPIO 8/SDA", 8, "i2c"],
        ["GPIO 9/SCL", 9, "i2c"],
      ]
    : [
        ["3V3", undefined, "power", 3.3],
        ["GND", undefined, "gnd", 0],
        ["GPIO 13", 13, "signal"],
        ["GPIO 12", 12, "signal"],
        ["GPIO 14", 14, "pwm"],
        ["GPIO 27", 27, "pwm"],
        ["GPIO 26", 26, "pwm"],
        ["GPIO 25", 25, "pwm"],
        ["GPIO 33", 33, "analog"],
        ["GPIO 32", 32, "analog"],
        ["GPIO 35", 35, "analog"],
        ["GPIO 34", 34, "analog"],
      ];
  const rightPins: [string, number | undefined, PinKind, number?][] = isS3
    ? [
        ["5V", undefined, "power", 5],
        ["GND2", undefined, "gnd", 0],
        ["GPIO 10", 10, "pwm"],
        ["GPIO 11", 11, "pwm"],
        ["GPIO 12", 12, "pwm"],
        ["GPIO 13", 13, "signal"],
        ["GPIO 14", 14, "signal"],
        ["GPIO 21", 21, "i2c"],
        ["GPIO 47", 47, "signal"],
        ["GPIO 48", 48, "pwm"],
        ["GPIO 2", 2, "pwm"],
        ["GPIO 1", 1, "analog"],
      ]
    : [
        ["5V", undefined, "power", 5],
        ["GND2", undefined, "gnd", 0],
        ["GPIO 23", 23, "signal"],
        ["GPIO 22", 22, "i2c"],
        ["GPIO 21", 21, "i2c"],
        ["GPIO 19", 19, "pwm"],
        ["GPIO 18", 18, "pwm"],
        ["GPIO 5", 5, "pwm"],
        ["GPIO 17", 17, "signal"],
        ["GPIO 16", 16, "signal"],
        ["GPIO 4", 4, "pwm"],
        ["GPIO 2", 2, "pwm"],
      ];

  const pins: PinDef[] = [];
  leftPins.forEach(([label, gpio, kind, voltage], i) =>
    pins.push({ id: label, label, x: 8, y: 48 + i * 24, kind, gpio, voltage })
  );
  rightPins.forEach(([label, gpio, kind, voltage], i) =>
    pins.push({ id: label, label, x: 184, y: 48 + i * 24, kind, gpio, voltage })
  );

  return {
    uid: "mcu-board",
    type: boardType,
    category: "MCU",
    label: isS3 ? "ESP32-S3 DevKitC" : "ESP32 DevKit v1",
    x,
    y,
    w: 192,
    h: 350,
    rotation: 0,
    pins,
    props: {},
    state: {},
  };
}

export function createComponent(type: PartType, x: number, y: number, idx: number): WorkbenchPart {
  if (
    type === "esp32" ||
    type === "esp32s3" ||
    type === "uno" ||
    type === "nano" ||
    type === "mega" ||
    type === "teensy41" ||
    type === "pico" ||
    type === "stm32"
  ) {
    return createMcuBoard(type, x, y);
  }
  const uid = `${type}-${Date.now()}-${idx}`;
  const base = { uid, type, x, y, rotation: 0, props: {}, state: {} };

  switch (type) {
    case "resistor":
      return {
        ...base,
        category: "PASSIVE",
        family: "Passive",
        label: `R${idx} (220Ω)`,
        w: 112,
        h: 48,
        pins: [
          { id: "A", label: "1", x: 6, y: 24, kind: "passive" },
          { id: "B", label: "2", x: 106, y: 24, kind: "passive" },
        ],
        props: { ohms: 220 },
      };
    case "capacitor":
      return {
        ...base,
        category: "PASSIVE",
        family: "Passive",
        label: `C${idx} (470µF)`,
        w: 92,
        h: 92,
        pins: [
          { id: "POS", label: "+", x: 28, y: 84, kind: "power" },
          { id: "GND", label: "-", x: 64, y: 84, kind: "gnd" },
        ],
        props: { microFarads: 470 },
      };
    case "battery":
      return {
        ...base,
        category: "POWER",
        family: "Power Rail",
        label: `LiPo 11.1V`,
        w: 128,
        h: 92,
        pins: [
          { id: "VCC", label: "V+", x: 34, y: 84, kind: "power", voltage: 11.1 },
          { id: "GND", label: "GND", x: 94, y: 84, kind: "gnd", voltage: 0 },
        ],
        props: { voltage: 11.1 },
      };
    case "buck":
      return {
        ...base,
        category: "POWER",
        family: "Power Rail",
        label: `LM2596 (5V)`,
        w: 144,
        h: 94,
        pins: [
          { id: "VIN", label: "IN+", x: 20, y: 86, kind: "power" },
          { id: "GND_IN", label: "IN-", x: 52, y: 86, kind: "gnd" },
          { id: "VOUT", label: "OUT+", x: 92, y: 86, kind: "power", voltage: 5 },
          { id: "GND", label: "OUT-", x: 124, y: 86, kind: "gnd" },
        ],
        props: { voltage: 5 },
      };
    case "led":
      return {
        ...base,
        category: "DISPLAY",
        family: "Optics",
        label: `LED #${idx}`,
        w: 84,
        h: 92,
        pins: [
          { id: "ANODE", label: "A (+)", x: 26, y: 84, kind: "signal" },
          { id: "GND", label: "K (-)", x: 58, y: 84, kind: "gnd" },
        ],
        props: { color: idx % 2 === 0 ? "#38bdf8" : "#f43f5e" },
        state: { lit: 0, currentMa: 0 },
      };
    case "neopixel":
      return {
        ...base,
        category: "DISPLAY",
        family: "Optics",
        label: `NeoPixel Ring`,
        w: 124,
        h: 132,
        pins: [
          { id: "VCC", label: "5V", x: 26, y: 124, kind: "power" },
          { id: "DIN", label: "DIN", x: 62, y: 124, kind: "signal" },
          { id: "GND", label: "GND", x: 98, y: 124, kind: "gnd" },
        ],
        props: { ledCount: 8 },
        state: { hue: 0, lit: 0 },
      };
    case "sevenseg":
      return {
        ...base,
        category: "DISPLAY",
        family: "Optics",
        label: `7-Seg Digit`,
        w: 92,
        h: 116,
        pins: [
          { id: "DATA", label: "DIN", x: 24, y: 108, kind: "signal" },
          { id: "CLK", label: "CLK", x: 48, y: 108, kind: "signal" },
          { id: "GND", label: "GND", x: 72, y: 108, kind: "gnd" },
        ],
        state: { digit: 0 },
      };
    case "oled":
      return {
        ...base,
        category: "DISPLAY",
        family: "I2C Display",
        label: `SSD1306 OLED`,
        w: 168,
        h: 118,
        pins: [
          { id: "GND", label: "GND", x: 28, y: 110, kind: "gnd" },
          { id: "VCC", label: "3V3", x: 64, y: 110, kind: "power" },
          { id: "SCL", label: "SCL", x: 102, y: 110, kind: "i2c" },
          { id: "SDA", label: "SDA", x: 138, y: 110, kind: "i2c" },
        ],
        props: { i2cAddr: "0x3C" },
        state: { lines: ["ASTRO OS v0.2", "I2C: 0x3C OK", "SIM: READY"] },
      };
    case "lcd1602":
      return {
        ...base,
        category: "DISPLAY",
        family: "I2C Display",
        label: `LCD 16x2 I2C`,
        w: 196,
        h: 102,
        pins: [
          { id: "GND", label: "GND", x: 34, y: 94, kind: "gnd" },
          { id: "VCC", label: "5V", x: 76, y: 94, kind: "power" },
          { id: "SDA", label: "SDA", x: 120, y: 94, kind: "i2c" },
          { id: "SCL", label: "SCL", x: 162, y: 94, kind: "i2c" },
        ],
        props: { i2cAddr: "0x27" },
        state: { lines: ["ASTRO ROBOTICS", "READY TO RUN..."] },
      };
    case "button":
      return {
        ...base,
        category: "INPUT",
        family: "HMI",
        label: `Button #${idx}`,
        w: 94,
        h: 88,
        pins: [
          { id: "SIG", label: "SIG", x: 28, y: 80, kind: "signal" },
          { id: "GND", label: "GND", x: 66, y: 80, kind: "gnd" },
        ],
        state: { pressed: false },
      };
    case "switch":
      return {
        ...base,
        category: "INPUT",
        family: "HMI",
        label: `Slide Switch`,
        w: 104,
        h: 82,
        pins: [
          { id: "VCC", label: "VCC", x: 22, y: 74, kind: "power" },
          { id: "OUT", label: "OUT", x: 52, y: 74, kind: "signal" },
          { id: "GND", label: "GND", x: 82, y: 74, kind: "gnd" },
        ],
        state: { toggled: false },
      };
    case "pot":
      return {
        ...base,
        category: "INPUT",
        family: "Analog HMI",
        label: `Potentiometer`,
        w: 112,
        h: 108,
        pins: [
          { id: "VCC", label: "VCC", x: 22, y: 100, kind: "power" },
          { id: "SIG", label: "SIG", x: 56, y: 100, kind: "analog" },
          { id: "GND", label: "GND", x: 90, y: 100, kind: "gnd" },
        ],
        state: { value: 50 },
      };
    case "joystick":
      return {
        ...base,
        category: "INPUT",
        family: "Analog HMI",
        label: `2-Axis Joystick`,
        w: 132,
        h: 114,
        pins: [
          { id: "VCC", label: "3V3", x: 18, y: 106, kind: "power" },
          { id: "GND", label: "GND", x: 44, y: 106, kind: "gnd" },
          { id: "VRX", label: "VRX", x: 70, y: 106, kind: "analog" },
          { id: "VRY", label: "VRY", x: 96, y: 106, kind: "analog" },
          { id: "SW", label: "SW", x: 118, y: 106, kind: "signal" },
        ],
        state: { value: 50, value2: 50, pressed: false },
      };
    case "rotary":
      return {
        ...base,
        category: "INPUT",
        family: "HMI",
        label: `KY-040 Encoder`,
        w: 122,
        h: 108,
        pins: [
          { id: "CLK", label: "CLK", x: 20, y: 100, kind: "signal" },
          { id: "DT", label: "DT", x: 48, y: 100, kind: "signal" },
          { id: "SW", label: "SW", x: 76, y: 100, kind: "signal" },
          { id: "GND", label: "GND", x: 104, y: 100, kind: "gnd" },
        ],
        state: { angle: 0, pressed: false },
      };
    case "mpu6050":
      return {
        ...base,
        category: "SENSOR",
        family: "IMU & Nav",
        label: `MPU6050 IMU`,
        w: 138,
        h: 98,
        pins: [
          { id: "VCC", label: "3V3", x: 22, y: 90, kind: "power" },
          { id: "GND", label: "GND", x: 54, y: 90, kind: "gnd" },
          { id: "SCL", label: "SCL", x: 86, y: 90, kind: "i2c" },
          { id: "SDA", label: "SDA", x: 116, y: 90, kind: "i2c" },
        ],
        props: { i2cAddr: "0x68" },
        state: { value: 0, value2: 0 },
      };
    case "bme280":
      return {
        ...base,
        category: "SENSOR",
        family: "Environment",
        label: `BME280 Baro`,
        w: 136,
        h: 96,
        pins: [
          { id: "VCC", label: "3V3", x: 22, y: 88, kind: "power" },
          { id: "GND", label: "GND", x: 52, y: 88, kind: "gnd" },
          { id: "SCL", label: "SCL", x: 84, y: 88, kind: "i2c" },
          { id: "SDA", label: "SDA", x: 114, y: 88, kind: "i2c" },
        ],
        props: { i2cAddr: "0x76" },
        state: { value: 23, value2: 1013 }, // temp C, pressure hPa
      };
    case "vl53l0x":
      return {
        ...base,
        category: "SENSOR",
        family: "Rangefinder",
        label: `VL53L0X ToF`,
        w: 140,
        h: 96,
        pins: [
          { id: "VCC", label: "3V3", x: 22, y: 88, kind: "power" },
          { id: "GND", label: "GND", x: 54, y: 88, kind: "gnd" },
          { id: "SCL", label: "SCL", x: 86, y: 88, kind: "i2c" },
          { id: "SDA", label: "SDA", x: 118, y: 88, kind: "i2c" },
        ],
        props: { i2cAddr: "0x29" },
        state: { value: 340 }, // mm
      };
    case "ina219":
      return {
        ...base,
        category: "SENSOR",
        family: "Power Sense",
        label: `INA219 Power`,
        w: 142,
        h: 98,
        pins: [
          { id: "VCC", label: "3V3", x: 22, y: 90, kind: "power" },
          { id: "GND", label: "GND", x: 54, y: 90, kind: "gnd" },
          { id: "SCL", label: "SCL", x: 88, y: 90, kind: "i2c" },
          { id: "SDA", label: "SDA", x: 120, y: 90, kind: "i2c" },
        ],
        props: { i2cAddr: "0x40" },
        state: { value: 11.8, value2: 850 }, // V, mA
      };
    case "as5600":
      return {
        ...base,
        category: "SENSOR",
        family: "FOC / Motor",
        label: `AS5600 Encoder`,
        w: 132,
        h: 104,
        pins: [
          { id: "VCC", label: "3V3", x: 20, y: 96, kind: "power" },
          { id: "GND", label: "GND", x: 50, y: 96, kind: "gnd" },
          { id: "SCL", label: "SCL", x: 82, y: 96, kind: "i2c" },
          { id: "SDA", label: "SDA", x: 112, y: 96, kind: "i2c" },
        ],
        props: { i2cAddr: "0x36" },
        state: { angle: 135 },
      };
    case "dht22":
      return {
        ...base,
        category: "SENSOR",
        family: "Environment",
        label: `DHT22 Sensor`,
        w: 108,
        h: 104,
        pins: [
          { id: "VCC", label: "3V3", x: 24, y: 96, kind: "power" },
          { id: "DATA", label: "DAT", x: 54, y: 96, kind: "signal" },
          { id: "GND", label: "GND", x: 84, y: 96, kind: "gnd" },
        ],
        state: { value: 24, value2: 52 },
      };
    case "ultrasonic":
      return {
        ...base,
        category: "SENSOR",
        family: "Rangefinder",
        label: `HC-SR04`,
        w: 150,
        h: 104,
        pins: [
          { id: "VCC", label: "5V", x: 24, y: 96, kind: "power" },
          { id: "TRIG", label: "TRIG", x: 58, y: 96, kind: "signal" },
          { id: "ECHO", label: "ECHO", x: 94, y: 96, kind: "signal" },
          { id: "GND", label: "GND", x: 128, y: 96, kind: "gnd" },
        ],
        state: { value: 42 },
      };
    case "ldr":
      return {
        ...base,
        category: "SENSOR",
        family: "Environment",
        label: `LDR Light`,
        w: 98,
        h: 94,
        pins: [
          { id: "VCC", label: "3V3", x: 22, y: 86, kind: "power" },
          { id: "AO", label: "AO", x: 50, y: 86, kind: "analog" },
          { id: "GND", label: "GND", x: 78, y: 86, kind: "gnd" },
        ],
        state: { value: 65 },
      };
    case "pir":
      return {
        ...base,
        category: "SENSOR",
        family: "Environment",
        label: `PIR Motion`,
        w: 108,
        h: 102,
        pins: [
          { id: "VCC", label: "5V", x: 24, y: 94, kind: "power" },
          { id: "OUT", label: "OUT", x: 54, y: 94, kind: "signal" },
          { id: "GND", label: "GND", x: 84, y: 94, kind: "gnd" },
        ],
        state: { pressed: false },
      };
    case "ds3231":
      return {
        ...base,
        category: "SENSOR",
        family: "Timing",
        label: `DS3231 RTC`,
        w: 146,
        h: 102,
        pins: [
          { id: "VCC", label: "3V3", x: 24, y: 94, kind: "power" },
          { id: "GND", label: "GND", x: 56, y: 94, kind: "gnd" },
          { id: "SCL", label: "SCL", x: 90, y: 94, kind: "i2c" },
          { id: "SDA", label: "SDA", x: 122, y: 94, kind: "i2c" },
        ],
        props: { i2cAddr: "0x68" },
        state: { value: 24, lines: ["12:00:00"] },
      };
    case "soil_cap":
      return {
        ...base,
        category: "SENSOR",
        family: "Environment",
        label: `Soil Moisture`,
        w: 104,
        h: 124,
        pins: [
          { id: "VCC", label: "3V3", x: 22, y: 116, kind: "power" },
          { id: "AO", label: "AO", x: 52, y: 116, kind: "analog" },
          { id: "GND", label: "GND", x: 82, y: 116, kind: "gnd" },
        ],
        state: { value: 46 },
      };
    case "servo":
      return {
        ...base,
        category: "ACTUATOR",
        family: "Servo",
        label: `SG90 Servo`,
        w: 132,
        h: 110,
        pins: [
          { id: "PWM", label: "PWM", x: 26, y: 102, kind: "pwm" },
          { id: "VCC", label: "5V", x: 66, y: 102, kind: "power" },
          { id: "GND", label: "GND", x: 106, y: 102, kind: "gnd" },
        ],
        props: { servoModel: "SG90" },
        state: { angle: 90 },
      };
    case "pca9685":
      return {
        ...base,
        category: "ACTUATOR",
        family: "Servo",
        label: `PCA9685 16-Ch`,
        w: 164,
        h: 102,
        pins: [
          { id: "VCC", label: "3V3", x: 24, y: 94, kind: "power" },
          { id: "GND", label: "GND", x: 62, y: 94, kind: "gnd" },
          { id: "SCL", label: "SCL", x: 102, y: 94, kind: "i2c" },
          { id: "SDA", label: "SDA", x: 140, y: 94, kind: "i2c" },
        ],
        props: { i2cAddr: "0x40" },
        state: { lit: 0 },
      };
    case "stepper":
      return {
        ...base,
        category: "ACTUATOR",
        family: "Motion",
        label: `NEMA17 Stepper`,
        w: 126,
        h: 118,
        pins: [
          { id: "STEP", label: "STP", x: 28, y: 110, kind: "signal" },
          { id: "DIR", label: "DIR", x: 64, y: 110, kind: "signal" },
          { id: "GND", label: "GND", x: 100, y: 110, kind: "gnd" },
        ],
        state: { angle: 0, spinDeg: 0 },
      };
    case "motor":
      return {
        ...base,
        category: "ACTUATOR",
        family: "Motion",
        label: `BLDC / DC Motor`,
        w: 118,
        h: 112,
        pins: [
          { id: "PWM", label: "PWM", x: 34, y: 104, kind: "pwm" },
          { id: "GND", label: "GND", x: 84, y: 104, kind: "gnd" },
        ],
        props: { loadPct: 15, noiseDeg: 0.4 },
        state: { rpm: 0, spinDeg: 0, currentMa: 0 },
      };
    case "relay":
      return {
        ...base,
        category: "ACTUATOR",
        family: "Switching",
        label: `5V Relay`,
        w: 122,
        h: 100,
        pins: [
          { id: "IN", label: "IN", x: 26, y: 92, kind: "signal" },
          { id: "VCC", label: "5V", x: 62, y: 92, kind: "power" },
          { id: "GND", label: "GND", x: 96, y: 92, kind: "gnd" },
        ],
        state: { toggled: false },
      };
    case "can_mcp2515":
      return {
        ...base,
        category: "COMMS",
        family: "Fieldbus",
        label: `MCP2515 CAN`,
        w: 148,
        h: 100,
        pins: [
          { id: "CS", label: "CS", x: 22, y: 92, kind: "signal" },
          { id: "INT", label: "INT", x: 56, y: 92, kind: "signal" },
          { id: "VCC", label: "5V", x: 90, y: 92, kind: "power" },
          { id: "GND", label: "GND", x: 124, y: 92, kind: "gnd" },
        ],
        state: { lit: 0 },
      };
    case "max485":
      return {
        ...base,
        category: "COMMS",
        family: "Fieldbus",
        label: `MAX485 RS-485`,
        w: 150,
        h: 100,
        pins: [
          { id: "RO", label: "RO", x: 20, y: 92, kind: "signal" },
          { id: "DE", label: "DE", x: 52, y: 92, kind: "signal" },
          { id: "DI", label: "DI", x: 84, y: 92, kind: "signal" },
          { id: "VCC", label: "5V", x: 112, y: 92, kind: "power" },
          { id: "GND", label: "GND", x: 134, y: 92, kind: "gnd" },
        ],
        state: { lit: 0 },
      };
    case "nrf24":
      return {
        ...base,
        category: "COMMS",
        family: "Wireless",
        label: `nRF24L01+`,
        w: 144,
        h: 98,
        pins: [
          { id: "CE", label: "CE", x: 22, y: 90, kind: "signal" },
          { id: "CSN", label: "CSN", x: 54, y: 90, kind: "signal" },
          { id: "VCC", label: "3V3", x: 88, y: 90, kind: "power" },
          { id: "GND", label: "GND", x: 120, y: 90, kind: "gnd" },
        ],
        state: { lit: 0 },
      };
    case "lcd2004":
      return {
        ...base,
        category: "DISPLAY",
        family: "I2C Display",
        label: `LCD 20x4 I2C`,
        w: 214,
        h: 118,
        pins: [
          { id: "GND", label: "GND", x: 34, y: 110, kind: "gnd" },
          { id: "VCC", label: "5V", x: 84, y: 110, kind: "power" },
          { id: "SDA", label: "SDA", x: 134, y: 110, kind: "i2c" },
          { id: "SCL", label: "SCL", x: 180, y: 110, kind: "i2c" },
        ],
        props: { i2cAddr: "0x27" },
        state: { lines: ["ASTRO LAB 20x4 LCD", "I2C ADDR: 0x27 READY", "WIRE SDA/SCL & RUN", "STATUS: STANDBY"] },
      };
    case "tft_ili9341":
      return {
        ...base,
        category: "DISPLAY",
        family: "SPI TFT LCD",
        label: `ILI9341 2.4in TFT`,
        w: 196,
        h: 146,
        pins: [
          { id: "VCC", label: "3V3", x: 22, y: 138, kind: "power" },
          { id: "GND", label: "GND", x: 52, y: 138, kind: "gnd" },
          { id: "CS", label: "CS", x: 84, y: 138, kind: "signal" },
          { id: "DC", label: "DC", x: 114, y: 138, kind: "signal" },
          { id: "MOSI", label: "MOSI", x: 146, y: 138, kind: "signal" },
          { id: "SCK", label: "SCK", x: 176, y: 138, kind: "signal" },
        ],
        state: { lines: ["ASTRO TFT 320x240", "IDLE · CLICK RUN"], value: 50, value2: 30 },
      };
    case "led_matrix":
      return {
        ...base,
        category: "DISPLAY",
        family: "Optics",
        label: `MAX7219 8x8`,
        w: 116,
        h: 122,
        pins: [
          { id: "VCC", label: "5V", x: 18, y: 114, kind: "power" },
          { id: "GND", label: "GND", x: 42, y: 114, kind: "gnd" },
          { id: "DIN", label: "DIN", x: 64, y: 114, kind: "signal" },
          { id: "CS", label: "CS", x: 84, y: 114, kind: "signal" },
          { id: "CLK", label: "CLK", x: 102, y: 114, kind: "signal" },
        ],
        state: { value: 4, lit: 0 },
      };
    case "keypad4x4":
      return {
        ...base,
        category: "INPUT",
        family: "HMI",
        label: `4x4 Keypad`,
        w: 124,
        h: 142,
        pins: [
          { id: "R1", label: "R1", x: 20, y: 134, kind: "signal" },
          { id: "R2", label: "R2", x: 46, y: 134, kind: "signal" },
          { id: "C1", label: "C1", x: 78, y: 134, kind: "signal" },
          { id: "C2", label: "C2", x: 104, y: 134, kind: "signal" },
        ],
        state: { lastKey: "", text: "" },
      };
    case "gps_neo6m":
      return {
        ...base,
        category: "SENSOR",
        family: "IMU & Nav",
        label: `NEO-6M GPS`,
        w: 138,
        h: 112,
        pins: [
          { id: "VCC", label: "3V3", x: 24, y: 104, kind: "power" },
          { id: "RX", label: "RX", x: 56, y: 104, kind: "signal" },
          { id: "TX", label: "TX", x: 88, y: 104, kind: "signal" },
          { id: "GND", label: "GND", x: 116, y: 104, kind: "gnd" },
        ],
        state: { value: 8, value2: 12, lit: 0, text: "41.8781N, 87.6298W" },
      };
    case "hx711":
      return {
        ...base,
        category: "SENSOR",
        family: "Force / Weight",
        label: `HX711 Load Cell`,
        w: 152,
        h: 98,
        pins: [
          { id: "VCC", label: "3V3", x: 24, y: 90, kind: "power" },
          { id: "DT", label: "DT", x: 60, y: 90, kind: "signal" },
          { id: "SCK", label: "SCK", x: 96, y: 90, kind: "signal" },
          { id: "GND", label: "GND", x: 128, y: 90, kind: "gnd" },
        ],
        state: { value: 450 },
      };
    case "l298n":
      return {
        ...base,
        category: "ACTUATOR",
        family: "Motion",
        label: `L298N H-Bridge`,
        w: 150,
        h: 114,
        pins: [
          { id: "ENA", label: "ENA", x: 22, y: 106, kind: "pwm" },
          { id: "IN1", label: "IN1", x: 52, y: 106, kind: "signal" },
          { id: "IN2", label: "IN2", x: 82, y: 106, kind: "signal" },
          { id: "VCC", label: "12V", x: 110, y: 106, kind: "power" },
          { id: "GND", label: "GND", x: 134, y: 106, kind: "gnd" },
        ],
        state: { rpm: 0, lit: 0 },
      };
    case "mosfet_irf520":
      return {
        ...base,
        category: "ACTUATOR",
        family: "Switching",
        label: `IRF520 MOSFET`,
        w: 126,
        h: 100,
        pins: [
          { id: "SIG", label: "SIG", x: 26, y: 92, kind: "pwm" },
          { id: "VCC", label: "VIN", x: 64, y: 92, kind: "power" },
          { id: "GND", label: "GND", x: 100, y: 92, kind: "gnd" },
        ],
        state: { lit: 0, value: 0 },
      };
    case "rfid_rc522":
      return {
        ...base,
        category: "COMMS",
        family: "Access / NFC",
        label: `RC522 RFID`,
        w: 144,
        h: 118,
        pins: [
          { id: "SDA", label: "CS", x: 20, y: 110, kind: "signal" },
          { id: "SCK", label: "SCK", x: 46, y: 110, kind: "signal" },
          { id: "MOSI", label: "MOSI", x: 74, y: 110, kind: "signal" },
          { id: "VCC", label: "3V3", x: 102, y: 110, kind: "power" },
          { id: "GND", label: "GND", x: 126, y: 110, kind: "gnd" },
        ],
        state: { pressed: false, text: "DE:AD:BE:EF" },
      };
    case "sdcard":
      return {
        ...base,
        category: "COMMS",
        family: "Storage",
        label: `MicroSD SPI`,
        w: 138,
        h: 102,
        pins: [
          { id: "CS", label: "CS", x: 20, y: 94, kind: "signal" },
          { id: "MOSI", label: "MOSI", x: 48, y: 94, kind: "signal" },
          { id: "SCK", label: "SCK", x: 76, y: 94, kind: "signal" },
          { id: "VCC", label: "3V3", x: 102, y: 94, kind: "power" },
          { id: "GND", label: "GND", x: 124, y: 94, kind: "gnd" },
        ],
        state: { lit: 0, value: 0 },
      };
    case "diode_1n4007":
      return {
        ...base,
        category: "PASSIVE",
        family: "Protection",
        label: `1N4007 Diode`,
        w: 112,
        h: 58,
        pins: [
          { id: "A", label: "A", x: 8, y: 24, kind: "passive" },
          { id: "K", label: "K", x: 104, y: 24, kind: "passive" },
        ],
        state: {},
      };
    case "transistor_2n2222":
      return {
        ...base,
        category: "ACTUATOR",
        family: "Switching",
        label: `2N2222 NPN`,
        w: 112,
        h: 92,
        pins: [
          { id: "E", label: "E", x: 26, y: 84, kind: "gnd" },
          { id: "B", label: "B", x: 56, y: 84, kind: "signal" },
          { id: "C", label: "C", x: 86, y: 84, kind: "signal" },
        ],
        state: { lit: 0 },
      };
    case "logic_shifter":
      return {
        ...base,
        category: "POWER",
        family: "Level Shift",
        label: `3.3V-5V Shifter`,
        w: 136,
        h: 88,
        pins: [
          { id: "LV", label: "3V3", x: 22, y: 80, kind: "power" },
          { id: "LV1", label: "LV1", x: 52, y: 80, kind: "signal" },
          { id: "HV1", label: "HV1", x: 84, y: 80, kind: "signal" },
          { id: "HV", label: "5V", x: 114, y: 80, kind: "power" },
        ],
        state: {},
      };
    case "rgb_led":
      return {
        ...base,
        category: "DISPLAY",
        family: "Optics",
        label: `RGB LED`,
        w: 108,
        h: 92,
        pins: [
          { id: "R", label: "R", x: 18, y: 84, kind: "pwm" },
          { id: "GND", label: "GND", x: 42, y: 84, kind: "gnd" },
          { id: "G", label: "G", x: 66, y: 84, kind: "pwm" },
          { id: "B", label: "B", x: 90, y: 84, kind: "pwm" },
        ],
        state: { lit: 0, hue: 200 },
      };
    case "thermistor_ntc":
      return {
        ...base,
        category: "SENSOR",
        family: "Environment",
        label: `NTC 10k Temp`,
        w: 112,
        h: 84,
        pins: [
          { id: "AO", label: "AO", x: 26, y: 76, kind: "analog" },
          { id: "VCC", label: "3V3", x: 56, y: 76, kind: "power" },
          { id: "GND", label: "GND", x: 86, y: 76, kind: "gnd" },
        ],
        state: { value: 26 },
      };
    case "hall_a3144":
      return {
        ...base,
        category: "SENSOR",
        family: "FOC / Motor",
        label: `A3144 Hall`,
        w: 116,
        h: 84,
        pins: [
          { id: "VCC", label: "5V", x: 24, y: 76, kind: "power" },
          { id: "GND", label: "GND", x: 58, y: 76, kind: "gnd" },
          { id: "OUT", label: "OUT", x: 92, y: 76, kind: "signal" },
        ],
        state: { pressed: false },
      };
    case "buzzer_passive":
      return {
        ...base,
        category: "ACTUATOR",
        family: "Audio",
        label: `Piezo Speaker`,
        w: 96,
        h: 92,
        pins: [
          { id: "PWM", label: "PWM", x: 30, y: 84, kind: "pwm" },
          { id: "GND", label: "GND", x: 66, y: 84, kind: "gnd" },
        ],
        state: { lit: 0, value: 440 },
      };
    case "mq2_gas":
      return {
        ...base,
        category: "SENSOR",
        family: "Safety",
        label: `MQ-2 Gas Sensor`,
        w: 126,
        h: 92,
        pins: [
          { id: "VCC", label: "5V", x: 20, y: 84, kind: "power" },
          { id: "GND", label: "GND", x: 50, y: 84, kind: "gnd" },
          { id: "DO", label: "DO", x: 80, y: 84, kind: "signal" },
          { id: "AO", label: "AO", x: 108, y: 84, kind: "analog" },
        ],
        state: { value: 120 },
      };
    case "flame_ir":
      return {
        ...base,
        category: "SENSOR",
        family: "Safety",
        label: `IR Flame Sensor`,
        w: 120,
        h: 88,
        pins: [
          { id: "VCC", label: "3V3", x: 22, y: 80, kind: "power" },
          { id: "GND", label: "GND", x: 58, y: 80, kind: "gnd" },
          { id: "DO", label: "DO", x: 96, y: 80, kind: "signal" },
        ],
        state: { pressed: false },
      };
    case "rain_drop":
      return {
        ...base,
        category: "SENSOR",
        family: "Environment",
        label: `Rain Sensor`,
        w: 132,
        h: 94,
        pins: [
          { id: "VCC", label: "3V3", x: 24, y: 86, kind: "power" },
          { id: "GND", label: "GND", x: 66, y: 86, kind: "gnd" },
          { id: "AO", label: "AO", x: 108, y: 86, kind: "analog" },
        ],
        state: { value: 15 },
      };
    case "ws2812_strip":
      return {
        ...base,
        category: "DISPLAY",
        family: "Optics",
        label: `WS2812B Strip`,
        w: 180,
        h: 68,
        pins: [
          { id: "VCC", label: "5V", x: 32, y: 60, kind: "power" },
          { id: "DIN", label: "DIN", x: 90, y: 60, kind: "signal" },
          { id: "GND", label: "GND", x: 148, y: 60, kind: "gnd" },
        ],
        state: { lit: 0, hue: 0 },
      };
    case "esp_cam":
      return {
        ...base,
        category: "COMMS",
        family: "Vision",
        label: `ESP32-CAM`,
        w: 124,
        h: 106,
        pins: [
          { id: "VCC", label: "5V", x: 20, y: 98, kind: "power" },
          { id: "GND", label: "GND", x: 52, y: 98, kind: "gnd" },
          { id: "FLASH", label: "FLSH", x: 82, y: 98, kind: "signal" },
          { id: "TX", label: "TX", x: 108, y: 98, kind: "signal" },
        ],
        state: { pressed: false, lit: 0 },
      };
    case "optocoupler_pc817":
      return {
        ...base,
        category: "POWER",
        family: "Isolation",
        label: `PC817 Opto`,
        w: 116,
        h: 88,
        pins: [
          { id: "ANODE", label: "IN+", x: 18, y: 80, kind: "signal" },
          { id: "CATH", label: "IN-", x: 44, y: 80, kind: "gnd" },
          { id: "COL", label: "COL", x: 72, y: 80, kind: "signal" },
          { id: "EMIT", label: "EMIT", x: 98, y: 80, kind: "gnd" },
        ],
        state: { lit: 0 },
      };
    case "current_acs712":
      return {
        ...base,
        category: "SENSOR",
        family: "Power Sense",
        label: `ACS712 30A`,
        w: 128,
        h: 92,
        pins: [
          { id: "VCC", label: "5V", x: 24, y: 84, kind: "power" },
          { id: "OUT", label: "OUT", x: 64, y: 84, kind: "analog" },
          { id: "GND", label: "GND", x: 104, y: 84, kind: "gnd" },
        ],
        state: { value: 1.8 },
      };
    case "solenoid_lock":
      return {
        ...base,
        category: "ACTUATOR",
        family: "Access / Lock",
        label: `Solenoid Lock`,
        w: 128,
        h: 96,
        pins: [
          { id: "IN", label: "IN", x: 38, y: 88, kind: "signal" },
          { id: "GND", label: "GND", x: 90, y: 88, kind: "gnd" },
        ],
        state: { toggled: false },
      };
    case "lora_sx1278":
      return {
        ...base,
        category: "COMMS",
        family: "Wireless",
        label: `LoRa SX1278`,
        w: 144,
        h: 100,
        pins: [
          { id: "VCC", label: "3V3", x: 18, y: 92, kind: "power" },
          { id: "GND", label: "GND", x: 44, y: 92, kind: "gnd" },
          { id: "CS", label: "NSS", x: 72, y: 92, kind: "signal" },
          { id: "MOSI", label: "MOSI", x: 100, y: 92, kind: "signal" },
          { id: "SCK", label: "SCK", x: 126, y: 92, kind: "signal" },
        ],
        state: { lit: 0, value: 0 },
      };
    case "bus_bar":
      return {
        ...base,
        category: "POWER",
        family: "Power Rail",
        label: `Power Bus Rail`,
        w: 184,
        h: 72,
        pins: [
          { id: "V1", label: "V1", x: 26, y: 6, kind: "power" },
          { id: "V2", label: "V2", x: 68, y: 6, kind: "power" },
          { id: "V3", label: "V3", x: 114, y: 6, kind: "power" },
          { id: "V4", label: "V4", x: 158, y: 6, kind: "power" },
          { id: "G1", label: "G1", x: 26, y: 66, kind: "gnd" },
          { id: "G2", label: "G2", x: 68, y: 66, kind: "gnd" },
          { id: "G3", label: "G3", x: 114, y: 66, kind: "gnd" },
          { id: "G4", label: "G4", x: 158, y: 66, kind: "gnd" },
        ],
        state: {},
      };
    case "pot_slide":
      return {
        ...base,
        category: "INPUT",
        family: "Analog HMI",
        label: `Slide Fader 10k`,
        w: 160,
        h: 74,
        pins: [
          { id: "VCC", label: "VCC", x: 32, y: 66, kind: "power" },
          { id: "SIG", label: "OUT", x: 80, y: 66, kind: "analog" },
          { id: "GND", label: "GND", x: 128, y: 66, kind: "gnd" },
        ],
        state: { value: 50 },
      };
    case "dip_switch4":
      return {
        ...base,
        category: "INPUT",
        family: "HMI",
        label: `4-Way DIP Switch`,
        w: 136,
        h: 88,
        pins: [
          { id: "S1", label: "S1", x: 24, y: 80, kind: "signal" },
          { id: "S2", label: "S2", x: 48, y: 80, kind: "signal" },
          { id: "S3", label: "S3", x: 72, y: 80, kind: "signal" },
          { id: "S4", label: "S4", x: 96, y: 80, kind: "signal" },
          { id: "GND", label: "GND", x: 118, y: 80, kind: "gnd" },
        ],
        state: { value: 5 },
      };
    case "oled_sh1106":
      return {
        ...base,
        category: "DISPLAY",
        family: "I2C Display",
        label: `SH1106 1.3" OLED`,
        w: 184,
        h: 122,
        props: { i2cAddr: "0x3C" },
        pins: [
          { id: "VCC", label: "VCC", x: 34, y: 114, kind: "power" },
          { id: "GND", label: "GND", x: 72, y: 114, kind: "gnd" },
          { id: "SCL", label: "SCL", x: 112, y: 114, kind: "i2c" },
          { id: "SDA", label: "SDA", x: 150, y: 114, kind: "i2c" },
        ],
        state: { lines: ["ASTRO SH1106 1.3\"", "I2C 128x64 Ready", "Bus: 0x3C · 400kHz", "Telemetry Standby"] },
      };
    case "fan_pwm":
      return {
        ...base,
        category: "ACTUATOR",
        family: "Thermal",
        label: `12V PWM Fan`,
        w: 116,
        h: 110,
        pins: [
          { id: "PWM", label: "PWM", x: 28, y: 102, kind: "signal" },
          { id: "TACH", label: "TACH", x: 58, y: 102, kind: "signal" },
          { id: "GND", label: "GND", x: 88, y: 102, kind: "gnd" },
        ],
        state: { rpm: 0, spinDeg: 0 },
      };
    case "bluetooth_hc05":
      return {
        ...base,
        category: "COMMS",
        family: "Wireless",
        label: `HC-05 Bluetooth`,
        w: 136,
        h: 94,
        pins: [
          { id: "VCC", label: "5V", x: 24, y: 86, kind: "power" },
          { id: "GND", label: "GND", x: 54, y: 86, kind: "gnd" },
          { id: "TX", label: "TXD", x: 84, y: 86, kind: "signal" },
          { id: "RX", label: "RXD", x: 112, y: 86, kind: "signal" },
        ],
        state: { lit: 0 },
      };
    case "stepper_tmc2209":
      return {
        ...base,
        category: "ACTUATOR",
        family: "Motion",
        label: `TMC2209 Silent`,
        w: 144,
        h: 92,
        pins: [
          { id: "STEP", label: "STEP", x: 20, y: 84, kind: "signal" },
          { id: "DIR", label: "DIR", x: 48, y: 84, kind: "signal" },
          { id: "EN", label: "EN", x: 76, y: 84, kind: "signal" },
          { id: "DIAG", label: "DIAG", x: 102, y: 84, kind: "signal" },
          { id: "GND", label: "GND", x: 126, y: 84, kind: "gnd" },
        ],
        state: { angle: 0, lit: 0 },
      };
    case "lidar_tfmini":
      return {
        ...base,
        category: "SENSOR",
        family: "Rangefinder",
        label: `TFmini-S LiDAR`,
        w: 144,
        h: 92,
        pins: [
          { id: "VCC", label: "5V", x: 26, y: 84, kind: "power" },
          { id: "GND", label: "GND", x: 58, y: 84, kind: "gnd" },
          { id: "TX", label: "TXD", x: 90, y: 84, kind: "signal" },
          { id: "RX", label: "RXD", x: 120, y: 84, kind: "signal" },
        ],
        state: { value: 185 },
      };
    case "ina226_power":
      return {
        ...base,
        category: "SENSOR",
        family: "Power Sense",
        label: `INA226 36V/20A`,
        w: 156,
        h: 92,
        props: { i2cAddr: "0x41" },
        pins: [
          { id: "VCC", label: "VCC", x: 20, y: 84, kind: "power" },
          { id: "GND", label: "GND", x: 48, y: 84, kind: "gnd" },
          { id: "SCL", label: "SCL", x: 78, y: 84, kind: "i2c" },
          { id: "SDA", label: "SDA", x: 106, y: 84, kind: "i2c" },
          { id: "ALERT", label: "ALRT", x: 136, y: 84, kind: "signal" },
        ],
        state: { value: 24.0, value2: 3.4 },
      };
    case "dac_mcp4725":
      return {
        ...base,
        category: "ACTUATOR",
        family: "Analog Out",
        label: `MCP4725 12b DAC`,
        w: 144,
        h: 92,
        props: { i2cAddr: "0x60" },
        pins: [
          { id: "VCC", label: "VCC", x: 20, y: 84, kind: "power" },
          { id: "GND", label: "GND", x: 46, y: 84, kind: "gnd" },
          { id: "SCL", label: "SCL", x: 74, y: 84, kind: "i2c" },
          { id: "SDA", label: "SDA", x: 100, y: 84, kind: "i2c" },
          { id: "OUT", label: "VOUT", x: 126, y: 84, kind: "analog" },
        ],
        state: { value: 1.65 },
      };
    case "ads1115_adc":
      return {
        ...base,
        category: "SENSOR",
        family: "Analog ADC",
        label: `ADS1115 16b ADC`,
        w: 156,
        h: 92,
        props: { i2cAddr: "0x48" },
        pins: [
          { id: "VCC", label: "VCC", x: 18, y: 84, kind: "power" },
          { id: "GND", label: "GND", x: 44, y: 84, kind: "gnd" },
          { id: "SCL", label: "SCL", x: 70, y: 84, kind: "i2c" },
          { id: "SDA", label: "SDA", x: 96, y: 84, kind: "i2c" },
          { id: "A0", label: "A0", x: 120, y: 84, kind: "analog" },
          { id: "A1", label: "A1", x: 142, y: 84, kind: "analog" },
        ],
        state: { value: 2.482, value2: 1.12 },
      };
    case "esc_bldc":
      return {
        ...base,
        category: "ACTUATOR",
        family: "Motion",
        label: `30A BLDC ESC`,
        w: 152,
        h: 92,
        pins: [
          { id: "PWM", label: "PWM", x: 32, y: 84, kind: "signal" },
          { id: "GND", label: "GND", x: 76, y: 84, kind: "gnd" },
          { id: "BEC5V", label: "5V", x: 120, y: 84, kind: "power", voltage: 5 },
        ],
        state: { value: 0, lit: 0 },
      };
    case "buzzer":
    default:
      return {
        ...base,
        category: "ACTUATOR",
        family: "Audio",
        label: `Active Buzzer`,
        w: 94,
        h: 92,
        pins: [
          { id: "SIG", label: "+", x: 30, y: 84, kind: "signal" },
          { id: "GND", label: "-", x: 64, y: 84, kind: "gnd" },
        ],
        state: { lit: 0 },
      };
  }
}

const BAND_COLORS = [
  "#0f172a", // 0 black
  "#78350f", // 1 brown
  "#ef4444", // 2 red
  "#f97316", // 3 orange
  "#eab308", // 4 yellow
  "#22c55e", // 5 green
  "#3b82f6", // 6 blue
  "#a855f7", // 7 violet
  "#64748b", // 8 grey
  "#f8fafc", // 9 white
];

export function resistorBands(ohms: number): [string, string, string] {
  const safe = Number.isFinite(ohms) && ohms > 0 ? ohms : 220;
  const val = Math.max(10, Math.round(safe));
  const s = String(val);
  const d1 = parseInt(s[0], 10) || 0;
  const d2 = parseInt(s[1] || "0", 10) || 0;
  const mult = Math.max(0, Math.min(9, s.length - 2));
  return [BAND_COLORS[d1], BAND_COLORS[d2], BAND_COLORS[mult]];
}

const SEVEN_SEG_MAP: Record<number, number[]> = {
  0: [1, 1, 1, 1, 1, 1, 0],
  1: [0, 1, 1, 0, 0, 0, 0],
  2: [1, 1, 0, 1, 1, 0, 1],
  3: [1, 1, 1, 1, 0, 0, 1],
  4: [0, 1, 1, 0, 0, 1, 1],
  5: [1, 0, 1, 1, 0, 1, 1],
  6: [1, 0, 1, 1, 1, 1, 1],
  7: [1, 1, 1, 0, 0, 0, 0],
  8: [1, 1, 1, 1, 1, 1, 1],
  9: [1, 1, 1, 1, 0, 1, 1],
};

function escSvg(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function mountingHoles(w: number, h: number, r = 4): string {
  return `
    <circle cx="10" cy="10" r="${r}" fill="#070a10" stroke="#e5b842" stroke-width="1.4" />
    <circle cx="${w - 10}" cy="10" r="${r}" fill="#070a10" stroke="#e5b842" stroke-width="1.4" />
  `;
}

export function renderPartBodySvg(p: WorkbenchPart, running: boolean, selected: boolean): string {
  const selStroke = selected ? "#38bdf8" : "#334155";
  const selW = selected ? 2.3 : 1.3;

  switch (p.type) {
    case "esp32":
    case "esp32s3": {
      const isS3 = p.type === "esp32s3";
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="11" fill="url(#wb-pcb-dark)" stroke="${selStroke}" stroke-width="${selW}" />
        <rect x="4" y="4" width="${p.w - 8}" height="${p.h - 8}" rx="8" fill="none" stroke="rgba(148,163,184,0.16)" stroke-width="1" />
        ${mountingHoles(p.w, p.h, 3.6)}
        <!-- Antenna Keepout Zone + Gold Meander Trace -->
        <rect x="46" y="3" width="100" height="16" rx="2" fill="#070a10" stroke="rgba(229,184,66,0.28)" stroke-width="0.8" />
        <path d="M54 15 L54 7 L68 7 L68 15 L82 15 L82 7 L96 7 L96 15 L110 15 L110 7 L124 7 L124 15 L138 15" stroke="#e5b842" stroke-width="2" fill="none" stroke-linecap="square"/>
        <!-- Brushed Aluminum RF Shield Can -->
        <rect x="44" y="20" width="104" height="72" rx="4" fill="url(#wb-metal-grad)" stroke="#64748b" stroke-width="1.2" />
        <rect x="48" y="24" width="96" height="64" rx="2" fill="#ffffff" opacity="0.14" />
        <rect x="52" y="28" width="14" height="14" rx="2" fill="#0f172a" opacity="0.22" />
        <text x="96" y="48" text-anchor="middle" fill="#0f172a" font-size="10.2" font-weight="700" font-family="JetBrains Mono">${isS3 ? "ESP32-S3-WROOM" : "ESP-WROOM-32"}</text>
        <text x="96" y="63" text-anchor="middle" fill="#1e293b" font-size="7.8" font-weight="600" font-family="JetBrains Mono">${isS3 ? "LX7 DUAL · 8MB PSRAM" : "240MHz · WiFi / BLE"}</text>
        <text x="96" y="78" text-anchor="middle" fill="#334155" font-size="6.5" font-family="JetBrains Mono">CE · FCC ID: 2AC7Z</text>
        <!-- Copper PCB Routing Traces -->
        <path d="M52 94 L52 118 L64 118 M140 94 L140 124 L126 124 M96 92 L96 146 M68 134 L68 164 L80 164 M124 134 L124 164 L112 164" stroke="rgba(56,189,248,0.2)" stroke-width="1.2" fill="none" />
        <!-- AMS1117-3.3 LDO Regulator with Metal Tab + Decoupling Caps -->
        <rect x="58" y="109" width="24" height="6" rx="1" fill="url(#wb-metal-grad)" />
        <rect x="58" y="115" width="24" height="15" rx="1.5" fill="#090b10" stroke="#475569" />
        <text x="70" y="125" text-anchor="middle" fill="#94a3b8" font-size="5.5" font-family="JetBrains Mono">1117</text>
        <rect x="46" y="116" width="8" height="12" rx="1.5" fill="#ca8a04" stroke="#713f12" />
        <!-- USB-UART QFN-28 IC with metallic pins -->
        <g transform="rotate(45 116 124)">
          <rect x="104" y="112" width="24" height="24" rx="2" fill="#090b10" stroke="#64748b" />
          <circle cx="109" cy="117" r="1.5" fill="#cbd5e1" />
        </g>
        <!-- SMD Status LEDs (PWR Red, TX Cyan, RGB on S3) -->
        <rect x="64" y="150" width="9" height="5" rx="1" fill="#1e293b" stroke="#64748b" />
        <circle cx="68.5" cy="152.5" r="2.8" fill="${running ? "#ef4444" : "#334155"}" ${running ? `filter="url(#wb-glow)"` : ""} />
        <text x="68.5" y="164" text-anchor="middle" fill="#94a3b8" font-size="6" font-family="JetBrains Mono">PWR</text>
        <rect x="92" y="150" width="9" height="5" rx="1" fill="#1e293b" stroke="#64748b" />
        <circle cx="96.5" cy="152.5" r="2.8" fill="${running ? "#38bdf8" : "#1e293b"}" ${running ? `filter="url(#wb-glow)"` : ""} />
        <text x="96.5" y="164" text-anchor="middle" fill="#94a3b8" font-size="6" font-family="JetBrains Mono">${isS3 ? "RGB" : "TX"}</text>
        <rect x="120" y="150" width="9" height="5" rx="1" fill="#1e293b" stroke="#64748b" />
        <circle cx="124.5" cy="152.5" r="2.8" fill="${running ? "#10b981" : "#1e293b"}" ${running ? `filter="url(#wb-glow)"` : ""} />
        <text x="124.5" y="164" text-anchor="middle" fill="#94a3b8" font-size="6" font-family="JetBrains Mono">IO2</text>
        <text x="96" y="182" text-anchor="middle" fill="#64748b" font-size="7.5" font-weight="600" font-family="JetBrains Mono">${running ? "3.3V RAIL ACTIVE" : "STANDBY"}</text>
        <!-- Tactile EN / BOOT Micro-Switches -->
        <rect x="48" y="${p.h - 50}" width="28" height="18" rx="3" fill="url(#wb-metal-grad)" stroke="#475569" />
        <circle cx="62" cy="${p.h - 41}" r="4.5" fill="#1e293b" stroke="#94a3b8" stroke-width="0.8" />
        <text x="62" y="${p.h - 54}" text-anchor="middle" fill="#94a3b8" font-size="6.8" font-family="JetBrains Mono">EN</text>
        <rect x="116" y="${p.h - 50}" width="28" height="18" rx="3" fill="url(#wb-metal-grad)" stroke="#475569" />
        <circle cx="130" cy="${p.h - 41}" r="4.5" fill="#1e293b" stroke="#94a3b8" stroke-width="0.8" />
        <text x="130" y="${p.h - 54}" text-anchor="middle" fill="#94a3b8" font-size="6.8" font-family="JetBrains Mono">BOOT</text>
        <!-- Metallic USB-C Port(s) -->
        ${
          isS3
            ? `<rect x="52" y="${p.h - 21}" width="36" height="19" rx="4" fill="url(#wb-metal-grad)" stroke="#e2e8f0" stroke-width="1" />
               <rect x="58" y="${p.h - 14}" width="24" height="5" rx="2.5" fill="#0f172a" />
               <rect x="104" y="${p.h - 21}" width="36" height="19" rx="4" fill="url(#wb-metal-grad)" stroke="#e2e8f0" stroke-width="1" />
               <rect x="110" y="${p.h - 14}" width="24" height="5" rx="2.5" fill="#0f172a" />`
            : `<rect x="72" y="${p.h - 22}" width="48" height="20" rx="5" fill="url(#wb-metal-grad)" stroke="#e2e8f0" stroke-width="1" />
               <rect x="80" y="${p.h - 15}" width="32" height="6" rx="3" fill="#0f172a" />`
        }
      `;
    }
    case "teensy41":
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="10" fill="url(#wb-pcb-green)" stroke="${selStroke}" stroke-width="${selW}" />
        <rect x="4" y="4" width="${p.w - 8}" height="${p.h - 8}" rx="7" fill="none" stroke="rgba(52,211,153,0.22)" />
        <!-- Brushed Metallic MicroSD Cage -->
        <rect x="54" y="8" width="84" height="62" rx="4" fill="url(#wb-metal-grad)" stroke="#64748b" stroke-width="1.2" />
        <rect x="64" y="14" width="64" height="46" rx="2" fill="#0f172a" opacity="0.18" />
        <text x="96" y="42" text-anchor="middle" fill="#0f172a" font-size="8.5" font-weight="700" font-family="JetBrains Mono">microSD</text>
        <!-- Copper Traces + 24MHz Crystal -->
        <path d="M56 80 L56 108 M136 80 L136 108 M96 72 L96 108" stroke="rgba(52,211,153,0.22)" stroke-width="1.2" fill="none" />
        <rect x="74" y="84" width="44" height="14" rx="5" fill="url(#wb-metal-grad)" stroke="#64748b" />
        <text x="96" y="93.5" text-anchor="middle" fill="#1e293b" font-size="6.2" font-weight="700" font-family="JetBrains Mono">24.000M</text>
        <!-- NXP i.MX RT1062 BGA Package -->
        <rect x="54" y="110" width="84" height="84" rx="4" fill="#090d14" stroke="#64748b" stroke-width="1.3" />
        <circle cx="62" cy="118" r="2.2" fill="#cbd5e1" />
        <text x="96" y="148" text-anchor="middle" fill="#e2e8f0" font-size="9" font-weight="700" font-family="JetBrains Mono">MIMXRT1062</text>
        <text x="96" y="164" text-anchor="middle" fill="#34d399" font-size="8" font-family="JetBrains Mono">600MHz M7</text>
        <text x="96" y="179" text-anchor="middle" fill="#64748b" font-size="6.5" font-family="JetBrains Mono">FPU · 3×CAN-FD</text>
        <!-- Program Tactile Button + LED -->
        <rect x="84" y="204" width="24" height="16" rx="3" fill="#f8fafc" stroke="#64748b" />
        <circle cx="96" cy="212" r="4" fill="#cbd5e1" />
        <circle cx="66" cy="212" r="4" fill="${running ? "#f59e0b" : "#334155"}" ${running ? `filter="url(#wb-glow)"` : ""} />
        <text x="96" y="236" text-anchor="middle" fill="#86efac" font-size="8.5" font-weight="700" font-family="JetBrains Mono">TEENSY 4.1</text>
        <rect x="74" y="${p.h - 22}" width="44" height="19" rx="4" fill="url(#wb-metal-grad)" stroke="#e2e8f0" />
        <rect x="82" y="${p.h - 15}" width="28" height="5" rx="2" fill="#0f172a" />
      `;
    case "nano":
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="9" fill="url(#wb-pcb-teal)" stroke="${selStroke}" stroke-width="${selW}" />
        <rect x="4" y="4" width="${p.w - 8}" height="${p.h - 8}" rx="6" fill="none" stroke="rgba(186,230,253,0.22)" />
        <rect x="64" y="4" width="44" height="24" rx="3" fill="url(#wb-metal-grad)" stroke="#64748b" />
        <text x="86" y="19" text-anchor="middle" fill="#0f172a" font-size="7.5" font-weight="700" font-family="JetBrains Mono">USB</text>
        <!-- TQFP-32 ATmega328P rotated 45 deg with gull-wing pins -->
        <g transform="rotate(45 86 142)">
          <rect x="59" y="115" width="54" height="54" rx="2" fill="none" stroke="#cbd5e1" stroke-width="3" stroke-dasharray="2.5 2.5" />
          <rect x="62" y="118" width="48" height="48" rx="3" fill="#090d14" stroke="#64748b" />
          <circle cx="68" cy="124" r="2" fill="#94a3b8" />
        </g>
        <text x="86" y="145" text-anchor="middle" fill="#e2e8f0" font-size="7.5" font-weight="700" font-family="JetBrains Mono">328P</text>
        <rect x="74" y="200" width="24" height="18" rx="3" fill="url(#wb-metal-grad)" stroke="#64748b" />
        <circle cx="86" cy="209" r="4.5" fill="#f8fafc" stroke="#94a3b8" />
        <text x="86" y="234" text-anchor="middle" fill="#bae6fd" font-size="8.2" font-weight="700" font-family="JetBrains Mono">ARDUINO NANO</text>
        <circle cx="72" cy="254" r="3.2" fill="${running ? "#22c55e" : "#334155"}" ${running ? `filter="url(#wb-glow)"` : ""} />
        <circle cx="86" cy="254" r="3.2" fill="${running ? "#f59e0b" : "#334155"}" />
        <circle cx="100" cy="254" r="3.2" fill="${running ? "#38bdf8" : "#334155"}" />
      `;
    case "mega":
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="10" fill="url(#wb-pcb-teal)" stroke="${selStroke}" stroke-width="${selW}" />
        <rect x="4" y="4" width="${p.w - 8}" height="${p.h - 8}" rx="7" fill="none" stroke="rgba(186,230,253,0.22)" />
        <rect x="44" y="4" width="54" height="36" rx="3" fill="url(#wb-metal-grad)" stroke="#64748b" />
        <text x="71" y="26" text-anchor="middle" fill="#0f172a" font-size="8" font-weight="700" font-family="JetBrains Mono">USB-B</text>
        <rect x="138" y="4" width="38" height="44" rx="3" fill="#0f172a" stroke="#475569" />
        <circle cx="157" cy="26" r="7" fill="#1e293b" stroke="#64748b" />
        <!-- 16MHz Crystal + Red Reset -->
        <rect x="52" y="64" width="34" height="14" rx="7" fill="url(#wb-metal-grad)" stroke="#64748b" />
        <rect x="142" y="62" width="24" height="18" rx="3" fill="url(#wb-metal-grad)" stroke="#475569" />
        <circle cx="154" cy="71" r="4.5" fill="#dc2626" />
        <!-- TQFP-100 ATmega2560 with metallic pins -->
        <rect x="62" y="114" width="100" height="100" rx="2" fill="none" stroke="#cbd5e1" stroke-width="3.2" stroke-dasharray="2.5 2.5" />
        <rect x="66" y="118" width="92" height="92" rx="4" fill="#090d14" stroke="#64748b" stroke-width="1.3" />
        <circle cx="75" cy="127" r="2.6" fill="#94a3b8" />
        <text x="112" y="161" text-anchor="middle" fill="#e2e8f0" font-size="9" font-weight="700" font-family="JetBrains Mono">ATmega2560</text>
        <text x="112" y="177" text-anchor="middle" fill="#38bdf8" font-size="7.5" font-family="JetBrains Mono">54 I/O · 4×UART</text>
        <rect x="44" y="${p.h - 32}" width="136" height="20" rx="3" fill="#0b0d12" stroke="#e5b842" stroke-opacity="0.7" />
        <text x="112" y="${p.h - 19}" text-anchor="middle" fill="#fde68a" font-size="7.5" font-family="JetBrains Mono">D22–D53 DUAL HEADER</text>
        <circle cx="112" cy="242" r="4.5" fill="${running ? "#22c55e" : "#334155"}" ${running ? `filter="url(#wb-glow)"` : ""} />
      `;
    case "pico":
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="10" fill="url(#wb-pcb-green)" stroke="${selStroke}" stroke-width="${selW}" />
        <rect x="4" y="4" width="${p.w - 8}" height="${p.h - 8}" rx="7" fill="none" stroke="rgba(134,239,172,0.25)" />
        ${mountingHoles(p.w, p.h, 3.5)}
        <!-- Metallic Micro-USB -->
        <rect x="74" y="4" width="44" height="22" rx="4" fill="url(#wb-metal-grad)" stroke="#64748b" />
        <rect x="82" y="9" width="28" height="5" rx="2" fill="#0f172a" />
        <!-- White BOOTSEL Switch + Green Status LED -->
        <rect x="56" y="50" width="26" height="18" rx="3" fill="#f8fafc" stroke="#64748b" />
        <circle cx="69" cy="59" r="4.5" fill="#e2e8f0" stroke="#94a3b8" />
        <text x="69" y="80" text-anchor="middle" fill="#bbf7d0" font-size="6.8" font-family="JetBrains Mono">BOOTSEL</text>
        <circle cx="126" cy="59" r="4" fill="${running ? "#4ade80" : "#1e293b"}" ${running ? `filter="url(#wb-glow)"` : ""} />
        <text x="126" y="75" text-anchor="middle" fill="#86efac" font-size="6.2" font-family="JetBrains Mono">GP25</text>
        <!-- QFN-56 RP2040 + Copper Traces -->
        <path d="M96 86 L96 118 M62 154 L42 154 M130 154 L150 154" stroke="rgba(134,239,172,0.22)" stroke-width="1.3" fill="none" />
        <rect x="64" y="120" width="64" height="64" rx="4" fill="#090d14" stroke="#94a3b8" stroke-width="1.2" />
        <circle cx="72" cy="128" r="2" fill="#cbd5e1" />
        <text x="96" y="150" text-anchor="middle" fill="#f8fafc" font-size="9.5" font-weight="700" font-family="JetBrains Mono">RP2040</text>
        <text x="96" y="165" text-anchor="middle" fill="#4ade80" font-size="7.5" font-family="JetBrains Mono">133MHz · PIO</text>
        <text x="96" y="218" text-anchor="middle" fill="#dcfce7" font-size="8.5" font-weight="700" font-family="JetBrains Mono">RASPBERRY PI PICO</text>
        <!-- 3-Pin SWD Debug Pads -->
        <circle cx="80" cy="${p.h - 14}" r="3.5" fill="#0f172a" stroke="#e5b842" stroke-width="1.5" />
        <circle cx="96" cy="${p.h - 14}" r="3.5" fill="#0f172a" stroke="#e5b842" stroke-width="1.5" />
        <circle cx="112" cy="${p.h - 14}" r="3.5" fill="#0f172a" stroke="#e5b842" stroke-width="1.5" />
        <text x="96" y="${p.h - 24}" text-anchor="middle" fill="#bbf7d0" font-size="6" font-family="JetBrains Mono">SWD DEBUG</text>
      `;
    case "stm32":
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="10" fill="url(#wb-pcb-blue)" stroke="${selStroke}" stroke-width="${selW}" />
        <rect x="4" y="4" width="${p.w - 8}" height="${p.h - 8}" rx="7" fill="none" stroke="rgba(147,197,253,0.24)" />
        <rect x="74" y="4" width="44" height="22" rx="4" fill="url(#wb-metal-grad)" stroke="#64748b" />
        <!-- 8MHz + 32.768kHz Crystals -->
        <rect x="76" y="42" width="40" height="14" rx="7" fill="url(#wb-metal-grad)" stroke="#64748b" />
        <text x="96" y="51.5" text-anchor="middle" fill="#0f172a" font-size="6.2" font-weight="700" font-family="JetBrains Mono">8.000M</text>
        <!-- LQFP-48 STM32F103C8T6 rotated 45 deg with metallic pins -->
        <g transform="rotate(45 96 130)">
          <rect x="61" y="95" width="70" height="70" rx="2" fill="none" stroke="#cbd5e1" stroke-width="3" stroke-dasharray="2.4 2.4" />
          <rect x="64" y="98" width="64" height="64" rx="3" fill="#090d14" stroke="#64748b" />
          <circle cx="71" cy="105" r="2.2" fill="#94a3b8" />
        </g>
        <text x="96" y="128" text-anchor="middle" fill="#f8fafc" font-size="8.5" font-weight="700" font-family="JetBrains Mono">STM32</text>
        <text x="96" y="141" text-anchor="middle" fill="#93c5fd" font-size="7" font-family="JetBrains Mono">F103C8T6</text>
        <!-- Yellow BOOT0 / BOOT1 Jumper Headers -->
        <rect x="74" y="198" width="44" height="12" rx="2" fill="#facc15" stroke="#854d0e" />
        <rect x="74" y="214" width="44" height="12" rx="2" fill="#facc15" stroke="#854d0e" />
        <text x="96" y="242" text-anchor="middle" fill="#dbeafe" font-size="8" font-weight="700" font-family="JetBrains Mono">BLUE PILL 72MHz</text>
        <circle cx="82" cy="264" r="3.8" fill="${running ? "#ef4444" : "#334155"}" />
        <circle cx="110" cy="264" r="3.8" fill="${running ? "#34d399" : "#1e293b"}" ${running ? `filter="url(#wb-glow)"` : ""} />
      `;
    case "uno":
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="10" fill="url(#wb-pcb-teal)" stroke="${selStroke}" stroke-width="${selW}" />
        <rect x="4" y="4" width="${p.w - 8}" height="${p.h - 8}" rx="7" fill="none" stroke="rgba(186,230,253,0.22)" />
        <!-- Metallic USB-B Housing & Barrel Jack -->
        <rect x="42" y="4" width="54" height="38" rx="3" fill="url(#wb-metal-grad)" stroke="#64748b" stroke-width="1.2" />
        <rect x="52" y="10" width="34" height="24" rx="2" fill="#94a3b8" opacity="0.35" />
        <text x="69" y="26" text-anchor="middle" fill="#0f172a" font-size="8.2" font-weight="700" font-family="JetBrains Mono">USB-B</text>
        <rect x="132" y="4" width="40" height="46" rx="3" fill="#0f172a" stroke="#475569" stroke-width="1.2" />
        <circle cx="152" cy="26" r="8" fill="#1e293b" stroke="#64748b" />
        <!-- 16MHz Oval Quartz Crystal + Red Tactile RESET -->
        <rect x="48" y="54" width="36" height="14" rx="7" fill="url(#wb-metal-grad)" stroke="#64748b" />
        <text x="66" y="63.5" text-anchor="middle" fill="#0f172a" font-size="6" font-weight="700" font-family="JetBrains Mono">16.00M</text>
        <rect x="140" y="58" width="24" height="18" rx="3" fill="url(#wb-metal-grad)" stroke="#475569" />
        <circle cx="152" cy="67" r="4.5" fill="#dc2626" />
        <!-- DIP-28 ATmega328P-PU with metallic legs -->
        <g fill="url(#wb-metal-grad)">
          ${Array.from({ length: 12 }, (_, i) => `<rect x="57" y="${116 + i * 10}" width="7" height="4" rx="0.5"/><rect x="148" y="${116 + i * 10}" width="7" height="4" rx="0.5"/>`).join("")}
        </g>
        <rect x="64" y="108" width="84" height="132" rx="4" fill="#0c111b" stroke="#475569" stroke-width="1.2" />
        <path d="M98 108 A8 8 0 0 0 114 108" fill="#1e293b" stroke="#475569" />
        <text x="106" y="170" text-anchor="middle" fill="#e2e8f0" font-size="9.5" font-weight="700" font-family="JetBrains Mono">ATmega328P</text>
        <text x="106" y="186" text-anchor="middle" fill="#38bdf8" font-size="8.2" font-family="JetBrains Mono">16MHz · 5V AVR</text>
        <!-- Status LEDs (ON, L, TX, RX) -->
        <circle cx="98" cy="76" r="4.2" fill="${running ? "#22c55e" : "#334155"}" ${running ? `filter="url(#wb-glow)"` : ""} />
        <circle cx="114" cy="76" r="4.2" fill="${running ? "#f59e0b" : "#334155"}" ${running ? `filter="url(#wb-glow)"` : ""} />
        <text x="106" y="96" text-anchor="middle" fill="#bae6fd" font-size="8.5" font-weight="700" font-family="JetBrains Mono">ARDUINO UNO R3</text>
        <!-- ICSP 2x3 Gold Header -->
        <g fill="#0f172a" stroke="#e5b842" stroke-width="1.3">
          <circle cx="96" cy="${p.h - 24}" r="2.8"/><circle cx="106" cy="${p.h - 24}" r="2.8"/><circle cx="116" cy="${p.h - 24}" r="2.8"/>
          <circle cx="96" cy="${p.h - 14}" r="2.8"/><circle cx="106" cy="${p.h - 14}" r="2.8"/><circle cx="116" cy="${p.h - 14}" r="2.8"/>
        </g>
      `;
    case "resistor": {
      const ohms = Number.isFinite(p.props.ohms) && (p.props.ohms as number) > 0 ? (p.props.ohms as number) : 220;
      const [b1, b2, b3] = resistorBands(ohms);
      const lbl = ohms >= 1000 ? `${(ohms / 1000).toFixed(ohms % 1000 === 0 ? 0 : 1)}kΩ` : `${ohms}Ω`;
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="8" fill="rgba(15,23,42,0.8)" stroke="${selStroke}" stroke-width="${selW}" />
        <line x1="6" y1="22" x2="106" y2="22" stroke="#cbd5e1" stroke-width="3.2" />
        <rect x="24" y="10" width="64" height="24" rx="9" fill="#d6b48a" stroke="#78350f" stroke-width="1.3" />
        <rect x="28" y="12" width="56" height="5" rx="2" fill="#fff" opacity="0.22" />
        <rect x="36" y="10" width="6" height="24" fill="${b1}" />
        <rect x="48" y="10" width="6" height="24" fill="${b2}" />
        <rect x="60" y="10" width="6" height="24" fill="${b3}" />
        <rect x="74" y="10" width="4.5" height="24" fill="#eab308" />
        <text x="56" y="44" text-anchor="middle" fill="#e2e8f0" font-size="8.5" font-weight="600" font-family="JetBrains Mono">${lbl}</text>
      `;
    }
    case "capacitor": {
      const uf = p.props.microFarads || 470;
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="10" fill="#0f172a" stroke="${selStroke}" stroke-width="${selW}" />
        <circle cx="46" cy="38" r="24" fill="#1e3a8a" stroke="#60a5fa" stroke-width="1.5" />
        <path d="M58 18 A24 24 0 0 1 58 58 L50 58 L50 18 Z" fill="#cbd5e1" opacity="0.85" />
        <circle cx="46" cy="38" r="16" fill="#0f172a" stroke="#94a3b8" stroke-width="1" />
        <path d="M36 38 L56 38 M46 28 L46 48" stroke="#475569" stroke-width="1.2" />
        <text x="46" y="74" text-anchor="middle" fill="#93c5fd" font-size="8.5" font-weight="600" font-family="JetBrains Mono">${uf}µF 25V</text>
      `;
    }
    case "battery": {
      const v = p.props.voltage || 11.1;
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="9" fill="#141824" stroke="${selStroke}" stroke-width="${selW}" />
        <rect x="10" y="12" width="${p.w - 20}" height="52" rx="6" fill="#1e293b" stroke="#eab308" stroke-width="1.5" />
        <rect x="18" y="20" width="16" height="36" rx="2" fill="#eab308" />
        <text x="26" y="41" text-anchor="middle" fill="#0f172a" font-size="8" font-weight="700" font-family="JetBrains Mono">XT</text>
        <text x="76" y="35" text-anchor="middle" fill="#f8fafc" font-size="11" font-weight="700" font-family="JetBrains Mono">${v.toFixed(1)}V DC</text>
        <text x="76" y="51" text-anchor="middle" fill="#fbbf24" font-size="8" font-family="JetBrains Mono">${v > 6 ? "3S LiPo 45C" : "REGULATED"}</text>
      `;
    }
    case "buck": {
      const v = p.props.voltage || 5;
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="8" fill="#0d294a" stroke="${selStroke}" stroke-width="${selW}" />
        ${mountingHoles(p.w, p.h, 3)}
        <rect x="18" y="22" width="32" height="32" rx="4" fill="#111827" stroke="#94a3b8" stroke-width="1.4" />
        <text x="34" y="41" text-anchor="middle" fill="#cbd5e1" font-size="8" font-family="JetBrains Mono">330</text>
        <rect x="60" y="24" width="24" height="28" rx="2" fill="#0284c7" stroke="#7dd3fc" />
        <circle cx="72" cy="34" r="4" fill="#eab308" />
        <circle cx="110" cy="38" r="14" fill="#1e293b" stroke="#94a3b8" stroke-width="1.5" />
        <text x="72" y="72" text-anchor="middle" fill="#e0f2fe" font-size="8.5" font-weight="600" font-family="JetBrains Mono">LM2596 → ${v}V</text>
      `;
    }
    case "led": {
      const lit = p.state.lit || 0;
      const rawCol = p.props.color || "#f43f5e";
      const col = /^#[0-9a-fA-F]{3,8}$/.test(rawCol) ? rawCol : "#f43f5e";
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="10" fill="#111827" stroke="${selStroke}" stroke-width="${selW}" />
        ${lit > 0.15 ? `<circle cx="42" cy="35" r="28" fill="${col}" opacity="${(lit * 0.26).toFixed(2)}" filter="url(#wb-glow)" /><circle cx="42" cy="35" r="19" fill="${col}" opacity="${(lit * 0.48).toFixed(2)}" />` : ""}
        <circle cx="42" cy="35" r="15" fill="${lit > 0.15 ? col : "#1e293b"}" stroke="${col}" stroke-width="2" ${lit > 0.15 ? `filter="url(#wb-glow)"` : ""} />
        <path d="M54 27 L54 43" stroke="#0f172a" stroke-width="2.5" opacity="0.6" />
        <ellipse cx="37" cy="29" rx="4.5" ry="3" fill="#fff" opacity="${lit > 0.15 ? "0.78" : "0.2"}" transform="rotate(-30 37 29)" />
        <text x="42" y="66" text-anchor="middle" fill="#cbd5e1" font-size="8.5" font-family="JetBrains Mono">${p.state.currentMa ? `${p.state.currentMa.toFixed(1)}mA` : escSvg(p.label)}</text>
      `;
    }
    case "neopixel": {
      const hue = p.state.hue || 0;
      const lit = p.state.lit || 0;
      const count = p.props.ledCount || 8;
      let dots = "";
      for (let i = 0; i < count; i++) {
        const ang = (i / count) * Math.PI * 2 - Math.PI / 2;
        const cx = 62 + Math.cos(ang) * 35;
        const cy = 55 + Math.sin(ang) * 35;
        const fill = lit > 0 ? `hsl(${(hue + (i * 360) / count) % 360}, 95%, 60%)` : "#1e293b";
        const r = count > 12 ? 4.8 : 6.4;
        dots += `<rect x="${(cx - r).toFixed(1)}" y="${(cy - r).toFixed(1)}" width="${(r * 2).toFixed(1)}" height="${(r * 2).toFixed(1)}" rx="2" fill="#e2e8f0" opacity="0.22"/><circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${(r * 0.78).toFixed(1)}" fill="${fill}" stroke="#475569" stroke-width="0.9" ${lit > 0 ? `filter="url(#wb-glow)"` : ""} />`;
      }
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="12" fill="#0f172a" stroke="${selStroke}" stroke-width="${selW}" />
        <circle cx="62" cy="55" r="45" fill="none" stroke="#182032" stroke-width="15" />
        ${dots}
        <text x="62" y="53" text-anchor="middle" fill="#94a3b8" font-size="8" font-weight="600" font-family="JetBrains Mono">WS2812B</text>
        <text x="62" y="64" text-anchor="middle" fill="#64748b" font-size="7.5" font-family="JetBrains Mono">${count} LEDs</text>
      `;
    }
    case "sevenseg": {
      const d = Math.abs(Math.round(p.state.digit || 0)) % 10;
      const segs = SEVEN_SEG_MAP[d] || SEVEN_SEG_MAP[0];
      const on = (i: number) => (segs[i] && running ? "#ef4444" : "#1f2937");
      const flt = (i: number) => (segs[i] && running ? `filter="url(#wb-glow)"` : "");
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="8" fill="#090d14" stroke="${selStroke}" stroke-width="${selW}" />
        <rect x="24" y="16" width="44" height="7" rx="3" fill="${on(0)}" ${flt(0)} />
        <rect x="64" y="23" width="7" height="28" rx="3" fill="${on(1)}" ${flt(1)} />
        <rect x="64" y="55" width="7" height="28" rx="3" fill="${on(2)}" ${flt(2)} />
        <rect x="24" y="81" width="44" height="7" rx="3" fill="${on(3)}" ${flt(3)} />
        <rect x="20" y="55" width="7" height="28" rx="3" fill="${on(4)}" ${flt(4)} />
        <rect x="20" y="23" width="7" height="28" rx="3" fill="${on(5)}" ${flt(5)} />
        <rect x="24" y="48" width="44" height="7" rx="3" fill="${on(6)}" ${flt(6)} />
        <circle cx="78" cy="84" r="3" fill="${running ? "#ef4444" : "#1f2937"}" ${running ? `filter="url(#wb-glow)"` : ""} />
      `;
    }
    case "oled": {
      const lines = p.state.lines || ["ASTRO OLED"];
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="10" fill="url(#wb-pcb-blue)" stroke="${selStroke}" stroke-width="${selW}" />
        ${mountingHoles(p.w, p.h, 3.5)}
        <rect x="8" y="14" width="152" height="80" rx="5" fill="#090d14" stroke="#475569" stroke-width="1.4" />
        <rect x="11" y="17" width="146" height="74" rx="3" fill="#020617" stroke="#38bdf8" stroke-width="1.1" />
        <path d="M12 18 L92 18 L52 90 L12 90 Z" fill="#ffffff" opacity="0.035" pointer-events="none" />
        <rect x="11" y="17" width="146" height="20" rx="2" fill="rgba(250,204,21,0.09)" />
        <text x="18" y="31" fill="#fbbf24" font-size="9.8" font-weight="700" font-family="JetBrains Mono">${escSvg(lines[0] || "")}</text>
        <text x="18" y="54" fill="#e0f2fe" font-size="9.8" font-family="JetBrains Mono">${escSvg(lines[1] || "")}</text>
        <text x="18" y="75" fill="#38bdf8" font-size="9.2" font-family="JetBrains Mono">${escSvg(lines[2] || "")}</text>
        <text x="${p.w - 14}" y="103" text-anchor="end" fill="#93c5fd" font-size="6.5" font-family="JetBrains Mono">SSD1306 ${escSvg(p.props.i2cAddr || "0x3C")}</text>
      `;
    }
    case "lcd1602": {
      const lines = p.state.lines || ["ASTRO 16x2 LCD", "READY"];
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="8" fill="url(#wb-pcb-green)" stroke="${selStroke}" stroke-width="${selW}" />
        ${mountingHoles(p.w, p.h, 3.5)}
        <rect x="9" y="13" width="178" height="64" rx="5" fill="#0b0f19" stroke="#334155" stroke-width="1.6" />
        <rect x="13" y="17" width="170" height="56" rx="3" fill="${running ? "#84cc16" : "#365314"}" stroke="#1a2e05" stroke-width="1.4" />
        <path d="M14 18 L110 18 L66 72 L14 72 Z" fill="#ffffff" opacity="0.12" pointer-events="none" />
        <text x="20" y="38" fill="#052e16" font-size="11.2" font-weight="700" font-family="JetBrains Mono">${escSvg((lines[0] || "").slice(0, 16))}</text>
        <text x="20" y="60" fill="#052e16" font-size="11.2" font-weight="700" font-family="JetBrains Mono">${escSvg((lines[1] || "").slice(0, 16))}</text>
      `;
    }
    case "button":
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="10" fill="#111827" stroke="${selStroke}" stroke-width="${selW}" />
        <rect x="23" y="12" width="48" height="48" rx="6" fill="#cbd5e1" stroke="#475569" stroke-width="1.5" />
        <circle cx="30" cy="19" r="2.5" fill="#1e293b" /><circle cx="64" cy="19" r="2.5" fill="#1e293b" />
        <circle cx="30" cy="53" r="2.5" fill="#1e293b" /><circle cx="64" cy="53" r="2.5" fill="#1e293b" />
        <circle class="wb-interactive-btn" data-part-btn="${escSvg(p.uid)}" cx="47" cy="36" r="14" fill="${p.state.pressed ? "#ef4444" : "#dc2626"}" stroke="#fca5a5" stroke-width="${p.state.pressed ? 3 : 1.2}" />
        <text x="47" y="72" text-anchor="middle" fill="#cbd5e1" font-size="8" font-family="JetBrains Mono">${p.state.pressed ? "PRESSED" : "CLICK BTN"}</text>
      `;
    case "switch":
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="10" fill="#111827" stroke="${selStroke}" stroke-width="${selW}" />
        <rect class="wb-interactive-sw" data-part-sw="${escSvg(p.uid)}" x="20" y="18" width="64" height="28" rx="14" fill="${p.state.toggled ? "#065f46" : "#1e293b"}" stroke="${p.state.toggled ? "#34d399" : "#475569"}" stroke-width="1.5" />
        <circle class="wb-interactive-sw" data-part-sw="${escSvg(p.uid)}" cx="${p.state.toggled ? 68 : 36}" cy="32" r="10" fill="${p.state.toggled ? "#34d399" : "#94a3b8"}" />
        <text x="52" y="60" text-anchor="middle" fill="#cbd5e1" font-size="8.5" font-family="JetBrains Mono">SW: ${p.state.toggled ? "ON" : "OFF"}</text>
      `;
    case "pot": {
      const deg = -135 + ((p.state.value ?? 50) / 100) * 270;
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="10" fill="url(#wb-pcb-dark)" stroke="${selStroke}" stroke-width="${selW}" />
        <circle cx="56" cy="46" r="31" fill="none" stroke="rgba(148,163,184,0.28)" stroke-width="2" stroke-dasharray="2 4.5" />
        <circle cx="56" cy="46" r="26" fill="url(#wb-metal-grad)" stroke="#475569" stroke-width="1.5" />
        <circle cx="56" cy="46" r="19" fill="#0f172a" stroke="#64748b" stroke-width="1.2" />
        <g transform="translate(56,46) rotate(${deg})">
          <line x1="0" y1="-4" x2="0" y2="-17" stroke="#f59e0b" stroke-width="3.6" stroke-linecap="round" />
        </g>
        <text x="56" y="88" text-anchor="middle" fill="#f59e0b" font-size="8.8" font-weight="700" font-family="JetBrains Mono">10kΩ · ${p.state.value ?? 50}%</text>
      `;
    }
    case "joystick": {
      const jx = ((p.state.value ?? 50) - 50) * 0.28;
      const jy = ((p.state.value2 ?? 50) - 50) * 0.28;
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="10" fill="#0f172a" stroke="${selStroke}" stroke-width="${selW}" />
        ${mountingHoles(p.w, p.h, 3)}
        <circle cx="66" cy="48" r="28" fill="#1e293b" stroke="#475569" stroke-width="2" />
        <circle cx="66" cy="48" r="18" fill="#090d14" stroke="#334155" />
        <circle cx="${(66 + jx).toFixed(1)}" cy="${(48 + jy).toFixed(1)}" r="12" fill="${p.state.pressed ? "#38bdf8" : "#334155"}" stroke="#94a3b8" stroke-width="1.6" />
        <text x="66" y="90" text-anchor="middle" fill="#93c5fd" font-size="8" font-family="JetBrains Mono">X:${p.state.value ?? 50} Y:${p.state.value2 ?? 50}</text>
      `;
    }
    case "rotary": {
      const ang = p.state.angle ?? 0;
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="10" fill="#0f172a" stroke="${selStroke}" stroke-width="${selW}" />
        <rect x="33" y="16" width="56" height="56" rx="6" fill="#1e293b" stroke="#64748b" />
        <circle cx="61" cy="44" r="20" fill="#cbd5e1" stroke="#475569" stroke-width="2" />
        <g transform="translate(61,44) rotate(${ang})">
          <line x1="0" y1="0" x2="0" y2="-16" stroke="#0f172a" stroke-width="3.5" stroke-linecap="round" />
        </g>
        <text x="61" y="86" text-anchor="middle" fill="#38bdf8" font-size="8.5" font-family="JetBrains Mono">ENC ${Math.round(ang)}°</text>
      `;
    }
    case "mpu6050":
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="8" fill="#172f66" stroke="${selStroke}" stroke-width="${selW}" />
        ${mountingHoles(p.w, p.h, 3.2)}
        <rect x="49" y="20" width="40" height="36" rx="3" fill="#090d14" stroke="#60a5fa" stroke-width="1.2" />
        <circle cx="55" cy="26" r="2" fill="#94a3b8" />
        <path d="M18 52 L34 52 M30 48 L34 52 L30 56" stroke="#ef4444" stroke-width="1.4" fill="none" />
        <path d="M18 52 L18 36 M14 40 L18 36 L22 40" stroke="#22c55e" stroke-width="1.4" fill="none" />
        <text x="69" y="42" text-anchor="middle" fill="#93c5fd" font-size="7.5" font-weight="600" font-family="JetBrains Mono">MPU6050</text>
        <text x="69" y="72" text-anchor="middle" fill="#e0f2fe" font-size="8.5" font-family="JetBrains Mono">P:${p.state.value ?? 0}° R:${p.state.value2 ?? 0}°</text>
      `;
    case "bme280":
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="8" fill="#3b1254" stroke="${selStroke}" stroke-width="${selW}" />
        ${mountingHoles(p.w, p.h, 3)}
        <rect x="50" y="20" width="36" height="32" rx="3" fill="#cbd5e1" stroke="#94a3b8" stroke-width="1.2" />
        <circle cx="68" cy="36" r="3.5" fill="#0f172a" />
        <text x="68" y="68" text-anchor="middle" fill="#f3e8ff" font-size="8.5" font-family="JetBrains Mono">${p.state.value ?? 23}°C · ${p.state.value2 ?? 1013}hPa</text>
      `;
    case "vl53l0x":
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="8" fill="#2e1042" stroke="${selStroke}" stroke-width="${selW}" />
        ${mountingHoles(p.w, p.h, 3)}
        <rect x="44" y="18" width="52" height="34" rx="4" fill="#090d14" stroke="#a78bfa" stroke-width="1.3" />
        <circle cx="60" cy="35" r="7" fill="#1e1b4b" stroke="#a78bfa" stroke-width="1.4" />
        <circle cx="80" cy="35" r="5" fill="#312e81" stroke="#f43f5e" stroke-width="1.4" />
        <text x="70" y="68" text-anchor="middle" fill="#fda4af" font-size="8.5" font-weight="600" font-family="JetBrains Mono">ToF ${p.state.value ?? 340}mm</text>
      `;
    case "ina219":
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="8" fill="#1e162e" stroke="${selStroke}" stroke-width="${selW}" />
        ${mountingHoles(p.w, p.h, 3)}
        <rect x="34" y="20" width="74" height="24" rx="3" fill="#090d14" stroke="#cbd5e1" stroke-width="1.3" />
        <rect x="34" y="20" width="12" height="24" fill="#cbd5e1" />
        <rect x="96" y="20" width="12" height="24" fill="#cbd5e1" />
        <text x="71" y="36" text-anchor="middle" fill="#fbbf24" font-size="8.5" font-weight="700" font-family="JetBrains Mono">R100</text>
        <text x="71" y="68" text-anchor="middle" fill="#fde68a" font-size="8.5" font-family="JetBrains Mono">${(p.state.value ?? 11.8).toFixed(1)}V · ${p.state.value2 ?? 850}mA</text>
      `;
    case "as5600": {
      const ang = p.state.angle ?? 135;
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="10" fill="#101828" stroke="${selStroke}" stroke-width="${selW}" />
        ${mountingHoles(p.w, p.h, 3)}
        <circle cx="66" cy="44" r="24" fill="none" stroke="#38bdf8" stroke-dasharray="3 3" stroke-width="1.2" />
        <rect x="54" y="32" width="24" height="24" rx="3" fill="#090d14" stroke="#e5b842" />
        <g transform="translate(66,44) rotate(${ang})">
          <line x1="0" y1="0" x2="0" y2="-20" stroke="#f59e0b" stroke-width="2.5" stroke-linecap="round" />
        </g>
        <text x="66" y="80" text-anchor="middle" fill="#93c5fd" font-size="8.5" font-family="JetBrains Mono">MAG ${Math.round(ang)}°</text>
      `;
    }
    case "dht22":
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="8" fill="#f8fafc" stroke="${selStroke}" stroke-width="${selW}" />
        <rect x="14" y="12" width="80" height="44" rx="4" fill="#e2e8f0" stroke="#94a3b8" />
        <text x="54" y="32" text-anchor="middle" fill="#0f172a" font-size="10" font-weight="700" font-family="JetBrains Mono">${p.state.value ?? 24}°C</text>
        <text x="54" y="48" text-anchor="middle" fill="#0284c7" font-size="9.5" font-weight="600" font-family="JetBrains Mono">${p.state.value2 ?? 52}% RH</text>
        <text x="54" y="74" text-anchor="middle" fill="#334155" font-size="8.5" font-weight="600" font-family="JetBrains Mono">DHT22</text>
      `;
    case "ultrasonic":
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="10" fill="#0d2647" stroke="${selStroke}" stroke-width="${selW}" />
        <circle cx="42" cy="40" r="23" fill="url(#wb-metal-grad)" stroke="#475569" stroke-width="2" />
        <circle cx="42" cy="40" r="16" fill="#0f172a" stroke="#94a3b8" stroke-dasharray="2 2" />
        <circle cx="108" cy="40" r="23" fill="url(#wb-metal-grad)" stroke="#475569" stroke-width="2" />
        <circle cx="108" cy="40" r="16" fill="#0f172a" stroke="#94a3b8" stroke-dasharray="2 2" />
        <rect x="70" y="28" width="10" height="24" rx="3" fill="url(#wb-metal-grad)" />
        <text x="75" y="78" text-anchor="middle" fill="#38bdf8" font-size="9" font-weight="600" font-family="JetBrains Mono">HC-SR04 · ${p.state.value ?? 42}cm</text>
      `;
    case "ldr":
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="10" fill="#111827" stroke="${selStroke}" stroke-width="${selW}" />
        <circle cx="49" cy="38" r="18" fill="#78350f" stroke="#f59e0b" stroke-width="2" />
        <path d="M 38 34 Q 44 26, 49 34 T 60 34 M 38 42 Q 44 34, 49 42 T 60 42" stroke="#fde047" stroke-width="2" fill="none" />
        <text x="49" y="70" text-anchor="middle" fill="#fde047" font-size="8.5" font-family="JetBrains Mono">LUX ${p.state.value ?? 65}%</text>
      `;
    case "pir":
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="10" fill="#111827" stroke="${selStroke}" stroke-width="${selW}" />
        <circle class="wb-interactive-btn" data-part-btn="${escSvg(p.uid)}" cx="54" cy="42" r="24" fill="${p.state.pressed ? "#f59e0b" : "#cbd5e1"}" stroke="#94a3b8" stroke-width="2" />
        <circle cx="54" cy="42" r="15" fill="none" stroke="rgba(15,23,42,0.22)" stroke-dasharray="4 3" />
        <text x="54" y="78" text-anchor="middle" fill="#cbd5e1" font-size="8.5" font-family="JetBrains Mono">${p.state.pressed ? "MOTION!" : "PIR IDLE"}</text>
      `;
    case "ds3231": {
      const clk = p.state.lines?.[0] || "12:00:00";
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="8" fill="#162a4f" stroke="${selStroke}" stroke-width="${selW}" />
        ${mountingHoles(p.w, p.h, 3)}
        <!-- Brushed Silver CR2032 Coin Cell Holder -->
        <circle cx="50" cy="42" r="23" fill="url(#wb-metal-grad)" stroke="#94a3b8" stroke-width="1.6" />
        <circle cx="50" cy="42" r="17" fill="none" stroke="rgba(15,23,42,0.25)" stroke-width="1" />
        <text x="50" y="40" text-anchor="middle" fill="#0f172a" font-size="7" font-weight="700" font-family="JetBrains Mono">CR2032</text>
        <text x="50" y="49" text-anchor="middle" fill="#334155" font-size="6.5" font-family="JetBrains Mono">3V +</text>
        <!-- DS3231 TCXO IC -->
        <rect x="84" y="24" width="44" height="32" rx="3" fill="#090d14" stroke="#60a5fa" stroke-width="1.2" />
        <text x="106" y="39" text-anchor="middle" fill="#93c5fd" font-size="7" font-weight="700" font-family="JetBrains Mono">DS3231</text>
        <text x="106" y="50" text-anchor="middle" fill="#34d399" font-size="6.5" font-family="JetBrains Mono">±2ppm</text>
        <text x="73" y="78" text-anchor="middle" fill="#e0f2fe" font-size="8.5" font-weight="600" font-family="JetBrains Mono">RTC ${escSvg(clk)}</text>
      `;
    }
    case "soil_cap": {
      const pct = Math.max(0, Math.min(100, Math.round(p.state.value ?? 46)));
      const barH = Math.round((pct / 100) * 44);
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="9" fill="#0f172a" stroke="${selStroke}" stroke-width="${selW}" />
        <!-- Capacitive PCB Probe Blade -->
        <path d="M26 12 L78 12 L78 76 L52 94 L26 76 Z" fill="#111827" stroke="#334155" stroke-width="1.4" />
        <rect x="34" y="20" width="12" height="52" rx="2" fill="url(#wb-gold-grad)" opacity="0.85" />
        <rect x="58" y="20" width="12" height="52" rx="2" fill="url(#wb-gold-grad)" opacity="0.85" />
        <!-- Live Moisture Level Fill -->
        <rect x="48" y="${72 - barH}" width="8" height="${barH}" rx="2" fill="#38bdf8" opacity="0.9" />
        <text x="52" y="105" text-anchor="middle" fill="#7dd3fc" font-size="8.5" font-weight="700" font-family="JetBrains Mono">SOIL ${pct}%</text>
      `;
    }
    case "servo": {
      const model = p.props.servoModel || "SG90";
      const maxDeg = model === "DS3218" ? 270 : 180;
      const ang = (p.state.angle ?? 90) - maxDeg / 2;
      const bodyCol = model === "SG90" ? "#1d4ed8" : "#1e293b";
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="10" fill="#111827" stroke="${selStroke}" stroke-width="${selW}" />
        <rect x="10" y="34" width="112" height="22" rx="3" fill="${bodyCol}" stroke="#60a5fa" opacity="0.7" />
        <rect x="18" y="18" width="96" height="54" rx="6" fill="${bodyCol}" stroke="#60a5fa" />
        <g transform="translate(66,45) rotate(${ang})">
          <rect x="-5" y="-32" width="10" height="38" rx="5" fill="#f8fafc" stroke="#94a3b8" />
          <circle cx="0" cy="0" r="7" fill="#cbd5e1" />
          <circle cx="0" cy="0" r="2.5" fill="#334155" />
        </g>
        <text x="66" y="88" text-anchor="middle" fill="#cbd5e1" font-size="9" font-weight="600" font-family="JetBrains Mono">${model} · ${p.state.angle ?? 90}°</text>
      `;
    }
    case "pca9685":
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="8" fill="#0d2240" stroke="${selStroke}" stroke-width="${selW}" />
        ${mountingHoles(p.w, p.h, 3)}
        <rect x="16" y="20" width="22" height="32" rx="3" fill="#15803d" stroke="#4ade80" />
        <rect x="64" y="20" width="38" height="28" rx="3" fill="#090d14" stroke="#64748b" />
        <text x="83" y="37" text-anchor="middle" fill="#cbd5e1" font-size="7" font-family="JetBrains Mono">PCA9685</text>
        <g fill="#e5b842">
          ${Array.from({ length: 8 }, (_, i) => `<rect x="${46 + i * 13}" y="58" width="5" height="5" rx="1"/><rect x="${46 + i * 13}" y="66" width="5" height="5" rx="1"/>`).join("")}
        </g>
        <circle cx="144" cy="28" r="3.5" fill="${running ? "#22c55e" : "#334155"}" />
      `;
    case "stepper": {
      const rot = p.state.spinDeg || 0;
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="10" fill="#111827" stroke="${selStroke}" stroke-width="${selW}" />
        <rect x="26" y="14" width="74" height="68" rx="8" fill="#1f2937" stroke="#94a3b8" stroke-width="1.8" />
        <circle cx="34" cy="22" r="3" fill="#0f172a" /><circle cx="92" cy="22" r="3" fill="#0f172a" />
        <circle cx="34" cy="74" r="3" fill="#0f172a" /><circle cx="92" cy="74" r="3" fill="#0f172a" />
        <circle cx="63" cy="48" r="22" fill="#0f172a" stroke="#94a3b8" />
        <g transform="translate(63,48) rotate(${rot})">
          <line x1="0" y1="0" x2="0" y2="-18" stroke="#38bdf8" stroke-width="3.5" stroke-linecap="round" />
        </g>
        <text x="63" y="96" text-anchor="middle" fill="#cbd5e1" font-size="8.5" font-family="JetBrains Mono">STEP ${Math.round(rot)}°</text>
      `;
    }
    case "motor": {
      const rot = p.state.spinDeg || 0;
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="10" fill="#111827" stroke="${selStroke}" stroke-width="${selW}" />
        <circle cx="59" cy="46" r="29" fill="#1e293b" stroke="#38bdf8" stroke-width="2" />
        <circle cx="59" cy="46" r="19" fill="#0f172a" stroke="#d97706" stroke-width="3" stroke-dasharray="6 4" />
        <g transform="translate(59,46) rotate(${rot})">
          <line x1="-22" y1="0" x2="22" y2="0" stroke="#a78bfa" stroke-width="4" stroke-linecap="round" />
          <line x1="0" y1="-22" x2="0" y2="22" stroke="#38bdf8" stroke-width="4" stroke-linecap="round" />
        </g>
        <circle cx="59" cy="46" r="5" fill="#e5b842" />
        <text x="59" y="88" text-anchor="middle" fill="#cbd5e1" font-size="9" font-weight="600" font-family="JetBrains Mono">PWM ${p.state.rpm || 0}%</text>
      `;
    }
    case "relay":
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="10" fill="#111827" stroke="${selStroke}" stroke-width="${selW}" />
        <rect x="18" y="14" width="86" height="48" rx="4" fill="#0284c7" stroke="#38bdf8" />
        <circle cx="34" cy="38" r="5" fill="${p.state.toggled ? "#22c55e" : "#1e293b"}" ${p.state.toggled ? `filter="url(#wb-glow)"` : ""} />
        <text x="72" y="41" text-anchor="middle" fill="#f8fafc" font-size="9.5" font-weight="600" font-family="JetBrains Mono">${p.state.toggled ? "CLOSED" : "OPEN"}</text>
        <text x="61" y="76" text-anchor="middle" fill="#cbd5e1" font-size="8.5" font-family="JetBrains Mono">5V RELAY</text>
      `;
    case "can_mcp2515":
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="8" fill="#0d2842" stroke="${selStroke}" stroke-width="${selW}" />
        ${mountingHoles(p.w, p.h, 3)}
        <rect x="26" y="20" width="46" height="28" rx="3" fill="#090d14" stroke="#64748b" />
        <text x="49" y="37" text-anchor="middle" fill="#93c5fd" font-size="7" font-family="JetBrains Mono">MCP2515</text>
        <rect x="86" y="18" width="42" height="32" rx="3" fill="#15803d" stroke="#4ade80" />
        <text x="107" y="37" text-anchor="middle" fill="#f8fafc" font-size="7.5" font-weight="700" font-family="JetBrains Mono">CAN H/L</text>
        <text x="74" y="70" text-anchor="middle" fill="#7dd3fc" font-size="8" font-family="JetBrains Mono">1Mbps CAN BUS</text>
      `;
    case "max485": {
      const tx = (p.state.lit || 0) > 0.2;
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="8" fill="#0f2d4a" stroke="${selStroke}" stroke-width="${selW}" />
        ${mountingHoles(p.w, p.h, 3)}
        <rect x="22" y="20" width="48" height="30" rx="3" fill="#090d14" stroke="#64748b" />
        <text x="46" y="38" text-anchor="middle" fill="#93c5fd" font-size="7.5" font-weight="700" font-family="JetBrains Mono">MAX485</text>
        <!-- Industrial Green 2-Pin A/B Screw Terminal -->
        <rect x="84" y="16" width="46" height="36" rx="3" fill="#15803d" stroke="#4ade80" stroke-width="1.2" />
        <circle cx="98" cy="34" r="6" fill="url(#wb-metal-grad)" stroke="#0f172a" />
        <circle cx="116" cy="34" r="6" fill="url(#wb-metal-grad)" stroke="#0f172a" />
        <text x="98" y="24" text-anchor="middle" fill="#dcfce7" font-size="6.5" font-weight="700" font-family="JetBrains Mono">A</text>
        <text x="116" y="24" text-anchor="middle" fill="#dcfce7" font-size="6.5" font-weight="700" font-family="JetBrains Mono">B</text>
        <circle cx="76" cy="24" r="3.5" fill="${tx ? "#34d399" : "#1e293b"}" ${tx ? `filter="url(#wb-glow)"` : ""} />
        <text x="75" y="72" text-anchor="middle" fill="#7dd3fc" font-size="8" font-family="JetBrains Mono">RS-485 MODBUS</text>
      `;
    }
    case "nrf24":
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="8" fill="#0e1726" stroke="${selStroke}" stroke-width="${selW}" />
        <rect x="20" y="24" width="38" height="32" rx="3" fill="#090d14" stroke="#22c55e" />
        <text x="39" y="43" text-anchor="middle" fill="#4ade80" font-size="7" font-weight="600" font-family="JetBrains Mono">nRF24</text>
        <path d="M76 52 L76 22 L90 22 L90 52 L104 52 L104 22 L118 22 L118 52 L130 52" stroke="#e5b842" stroke-width="2.2" fill="none" />
        <text x="72" y="72" text-anchor="middle" fill="#86efac" font-size="8" font-family="JetBrains Mono">2.4GHz RF LINK</text>
      `;
    case "lcd2004": {
      const lines = p.state.lines || ["ASTRO LAB 20x4 LCD", "I2C ADDR: 0x27 READY", "WIRE SDA/SCL & RUN", "STATUS: STANDBY"];
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="8" fill="#0f3d28" stroke="${selStroke}" stroke-width="${selW}" />
        ${mountingHoles(p.w, p.h, 3.2)}
        <rect x="12" y="10" width="${p.w - 24}" height="80" rx="5" fill="#0c1524" stroke="#1e293b" stroke-width="1.5" />
        <rect x="17" y="15" width="${p.w - 34}" height="70" rx="3" fill="${running ? "#1d4ed8" : "#1e3a8a"}" stroke="#3b82f6" />
        <text x="23" y="30" fill="#e0f2fe" font-size="8.5" font-weight="600" font-family="JetBrains Mono">${escSvg((lines[0] || "").slice(0, 22))}</text>
        <text x="23" y="45" fill="#bae6fd" font-size="8.5" font-family="JetBrains Mono">${escSvg((lines[1] || "").slice(0, 22))}</text>
        <text x="23" y="60" fill="#bae6fd" font-size="8.5" font-family="JetBrains Mono">${escSvg((lines[2] || "").slice(0, 22))}</text>
        <text x="23" y="75" fill="#7dd3fc" font-size="8.5" font-family="JetBrains Mono">${escSvg((lines[3] || "").slice(0, 22))}</text>
        <text x="${p.w - 20}" y="99" text-anchor="end" fill="#86efac" font-size="6.8" font-family="JetBrains Mono">20x4 · ${escSvg(p.props.i2cAddr || "0x27")}</text>
      `;
    }
    case "tft_ili9341": {
      const lines = p.state.lines || ["ASTRO TFT 320x240", "IDLE · CLICK RUN"];
      const bar1 = Math.max(4, Math.min(100, p.state.value ?? 55));
      const bar2 = Math.max(4, Math.min(100, p.state.value2 ?? 32));
      const wavePts = Array.from({ length: 16 }, (_, i) => {
        const wx = 20 + i * 10;
        const wy = 98 - Math.sin((i + (bar1 * 0.15)) * 0.7) * (running ? 11 : 4);
        return `${wx},${wy.toFixed(1)}`;
      }).join(" ");
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="8" fill="#7f1d1d" stroke="${selStroke}" stroke-width="${selW}" />
        ${mountingHoles(p.w, p.h, 3.2)}
        <rect x="12" y="10" width="${p.w - 24}" height="108" rx="4" fill="#030712" stroke="#334155" stroke-width="1.5" />
        <rect x="16" y="14" width="${p.w - 32}" height="16" rx="2" fill="#0f172a" />
        <text x="22" y="25" fill="#38bdf8" font-size="8" font-weight="700" font-family="JetBrains Mono">${escSvg((lines[0] || "").slice(0, 20))}</text>
        <text x="22" y="44" fill="#f8fafc" font-size="8.2" font-family="JetBrains Mono">${escSvg((lines[1] || "").slice(0, 20))}</text>
        <text x="22" y="57" fill="#94a3b8" font-size="7" font-family="JetBrains Mono">CH1</text>
        <rect x="42" y="51" width="128" height="7" rx="2" fill="#1e293b" />
        <rect x="42" y="51" width="${Math.round(bar1 * 1.28)}" height="7" rx="2" fill="#38bdf8" />
        <text x="22" y="70" fill="#94a3b8" font-size="7" font-family="JetBrains Mono">CH2</text>
        <rect x="42" y="64" width="128" height="7" rx="2" fill="#1e293b" />
        <rect x="42" y="64" width="${Math.round(bar2 * 1.28)}" height="7" rx="2" fill="#34d399" />
        <rect x="18" y="78" width="160" height="34" rx="2" fill="#070d19" stroke="#1e293b" />
        <polyline points="${wavePts}" fill="none" stroke="#f59e0b" stroke-width="1.6" />
        <text x="${p.w - 16}" y="128" text-anchor="end" fill="#fca5a5" font-size="6.8" font-family="JetBrains Mono">ILI9341 2.4in SPI</text>
      `;
    }
    case "led_matrix": {
      const level = Math.max(0, Math.min(8, Math.round(p.state.value ?? 4)));
      const active = (p.state.lit || 0) > 0.1 || running;
      let dots = "";
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const cx = 20 + c * 10.8;
          const cy = 18 + r * 10.2;
          const colH = Math.max(1, Math.min(8, Math.round(level + Math.sin(c * 0.9 + level) * 2)));
          const on = active && 7 - r < colH;
          dots += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="3.4" fill="${on ? "#ef4444" : "#1f2937"}" ${on ? `filter="url(#wb-glow)"` : ""} />`;
        }
      }
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="7" fill="#0f172a" stroke="${selStroke}" stroke-width="${selW}" />
        <rect x="11" y="9" width="94" height="88" rx="4" fill="#020617" stroke="#334155" />
        ${dots}
        <text x="58" y="106" text-anchor="middle" fill="#94a3b8" font-size="6.8" font-family="JetBrains Mono">MAX7219 8x8</text>
      `;
    }
    case "keypad4x4": {
      const keys = [
        ["1", "2", "3", "A"],
        ["4", "5", "6", "B"],
        ["7", "8", "9", "C"],
        ["*", "0", "#", "D"],
      ];
      let gridSvg = "";
      keys.forEach((row, r) => {
        row.forEach((k, c) => {
          const kx = 14 + c * 25;
          const ky = 22 + r * 24;
          const isAlpha = c === 3;
          const isLast = p.state.lastKey === k;
          gridSvg += `
            <rect x="${kx}" y="${ky}" width="21" height="20" rx="3" fill="${isLast ? "#f59e0b" : isAlpha ? "#991b1b" : "#1e3a8a"}" stroke="${isLast ? "#fef08a" : "#60a5fa"}" stroke-width="0.9" />
            <text x="${kx + 10.5}" y="${ky + 13}" text-anchor="middle" fill="#f8fafc" font-size="8.5" font-weight="700" font-family="JetBrains Mono">${k}</text>
          `;
        });
      });
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="8" fill="#111827" stroke="${selStroke}" stroke-width="${selW}" />
        <rect x="12" y="6" width="100" height="12" rx="2" fill="#020617" stroke="#334155" />
        <text x="62" y="14.5" text-anchor="middle" fill="#38bdf8" font-size="7.5" font-family="JetBrains Mono">PIN: ${escSvg((p.state.text || "----").slice(-8))}</text>
        ${gridSvg}
      `;
    }
    case "gps_neo6m": {
      const pps = (p.state.lit || 0) > 0.4;
      const sats = Math.round(p.state.value ?? 8);
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="8" fill="#163263" stroke="${selStroke}" stroke-width="${selW}" />
        ${mountingHoles(p.w, p.h, 3)}
        <!-- Beige Ceramic Patch Antenna -->
        <rect x="14" y="14" width="52" height="52" rx="5" fill="#d6c5a3" stroke="#92400e" stroke-width="1.2" />
        <circle cx="40" cy="40" r="5" fill="#cbd5e1" stroke="#64748b" />
        <!-- u-blox Shield -->
        <rect x="74" y="16" width="50" height="40" rx="3" fill="url(#wb-metal-grad)" stroke="#475569" />
        <text x="99" y="34" text-anchor="middle" fill="#0f172a" font-size="7" font-weight="700" font-family="JetBrains Mono">NEO-6M</text>
        <text x="99" y="46" text-anchor="middle" fill="#1e293b" font-size="6.8" font-family="JetBrains Mono">${sats} SATS</text>
        <circle cx="84" cy="64" r="3.5" fill="${pps ? "#22c55e" : "#1e293b"}" ${pps ? `filter="url(#wb-glow)"` : ""} />
        <text x="92" y="66.5" fill="#86efac" font-size="6.5" font-family="JetBrains Mono">1PPS</text>
        <text x="69" y="84" text-anchor="middle" fill="#bae6fd" font-size="7.5" font-family="JetBrains Mono">${escSvg((p.state.text || "41.88N, 87.63W").slice(0, 18))}</text>
      `;
    }
    case "hx711": {
      const grams = Math.round(p.state.value ?? 450);
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="8" fill="#14532d" stroke="${selStroke}" stroke-width="${selW}" />
        ${mountingHoles(p.w, p.h, 3)}
        <!-- Aluminum Strain-Gauge Load Bar -->
        <rect x="14" y="14" width="124" height="22" rx="3" fill="url(#wb-metal-grad)" stroke="#475569" />
        <circle cx="32" cy="25" r="3.5" fill="#0f172a" />
        <circle cx="120" cy="25" r="3.5" fill="#0f172a" />
        <rect x="64" y="17" width="24" height="16" rx="2" fill="#f8fafc" stroke="#94a3b8" />
        <rect x="16" y="42" width="44" height="24" rx="3" fill="#090d14" stroke="#4ade80" />
        <text x="38" y="57" text-anchor="middle" fill="#86efac" font-size="7.5" font-weight="700" font-family="JetBrains Mono">HX711</text>
        <rect x="66" y="42" width="70" height="24" rx="3" fill="#020617" stroke="#334155" />
        <text x="101" y="57.5" text-anchor="middle" fill="#fbbf24" font-size="9.5" font-weight="700" font-family="JetBrains Mono">${grams} g</text>
      `;
    }
    case "l298n": {
      const active = (p.state.lit || 0) > 0.2;
      const pct = Math.round(p.state.rpm ?? 0);
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="8" fill="#991b1b" stroke="${selStroke}" stroke-width="${selW}" />
        ${mountingHoles(p.w, p.h, 3.2)}
        <!-- Ribbed Black Aluminum Heatsink -->
        <rect x="42" y="12" width="66" height="42" rx="3" fill="#0f172a" stroke="#475569" stroke-width="1.2" />
        <line x1="52" y1="14" x2="52" y2="52" stroke="#334155" stroke-width="2" />
        <line x1="64" y1="14" x2="64" y2="52" stroke="#334155" stroke-width="2" />
        <line x1="76" y1="14" x2="76" y2="52" stroke="#334155" stroke-width="2" />
        <line x1="88" y1="14" x2="88" y2="52" stroke="#334155" stroke-width="2" />
        <text x="75" y="36" text-anchor="middle" fill="#e2e8f0" font-size="8" font-weight="700" font-family="JetBrains Mono">L298N</text>
        <!-- Left & Right Motor Screw Terminals -->
        <rect x="10" y="18" width="24" height="34" rx="2" fill="#1d4ed8" stroke="#60a5fa" />
        <rect x="116" y="18" width="24" height="34" rx="2" fill="#1d4ed8" stroke="#60a5fa" />
        <circle cx="22" cy="28" r="4" fill="url(#wb-metal-grad)" />
        <circle cx="22" cy="42" r="4" fill="url(#wb-metal-grad)" />
        <circle cx="128" cy="28" r="4" fill="url(#wb-metal-grad)" />
        <circle cx="128" cy="42" r="4" fill="url(#wb-metal-grad)" />
        <circle cx="48" cy="68" r="3.5" fill="${active ? "#22c55e" : "#1e293b"}" ${active ? `filter="url(#wb-glow)"` : ""} />
        <text x="78" y="71" text-anchor="middle" fill="#fecaca" font-size="8" font-family="JetBrains Mono">OUT A/B · ${pct}% PWM</text>
      `;
    }
    case "mosfet_irf520": {
      const duty = Math.round(p.state.value ?? 0);
      const on = (p.state.lit || 0) > 0.1;
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="8" fill="#172554" stroke="${selStroke}" stroke-width="${selW}" />
        ${mountingHoles(p.w, p.h, 3)}
        <!-- TO-220 MOSFET Tab -->
        <rect x="18" y="14" width="38" height="12" rx="2" fill="url(#wb-metal-grad)" stroke="#64748b" />
        <circle cx="37" cy="20" r="3" fill="#0f172a" />
        <rect x="18" y="26" width="38" height="24" rx="2" fill="#090d14" stroke="#475569" />
        <text x="37" y="41" text-anchor="middle" fill="#cbd5e1" font-size="7" font-weight="700" font-family="JetBrains Mono">IRF520</text>
        <!-- Load Terminal -->
        <rect x="68" y="16" width="44" height="34" rx="3" fill="#1d4ed8" stroke="#60a5fa" />
        <circle cx="80" cy="33" r="5" fill="url(#wb-metal-grad)" />
        <circle cx="100" cy="33" r="5" fill="url(#wb-metal-grad)" />
        <circle cx="37" cy="64" r="3.5" fill="${on ? "#f59e0b" : "#1e293b"}" ${on ? `filter="url(#wb-glow)"` : ""} />
        <text x="80" y="67" text-anchor="middle" fill="#93c5fd" font-size="7.8" font-family="JetBrains Mono">GATE ${duty}%</text>
      `;
    }
    case "rfid_rc522": {
      const tapped = !!p.state.pressed;
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="8" fill="#1d4ed8" stroke="${tapped ? "#34d399" : selStroke}" stroke-width="${tapped ? 2.4 : selW}" />
        ${mountingHoles(p.w, p.h, 3)}
        <!-- Copper Spiral Antenna Coil -->
        <rect x="14" y="12" width="116" height="58" rx="6" fill="none" stroke="${tapped ? "#34d399" : "#eab308"}" stroke-width="2" />
        <rect x="20" y="18" width="104" height="46" rx="4" fill="none" stroke="${tapped ? "#6ee7b7" : "#ca8a04"}" stroke-width="1.4" />
        <rect x="52" y="28" width="40" height="26" rx="3" fill="#090d14" stroke="#93c5fd" />
        <text x="72" y="43.5" text-anchor="middle" fill="#f8fafc" font-size="7.5" font-weight="700" font-family="JetBrains Mono">RC522</text>
        <text x="72" y="86" text-anchor="middle" fill="${tapped ? "#6ee7b7" : "#bfdbfe"}" font-size="8" font-weight="700" font-family="JetBrains Mono">${tapped ? `TAG ${escSvg(p.state.text || "DE:AD:BE:EF")}` : "13.56MHz · TAP"}</text>
      `;
    }
    case "sdcard": {
      const writing = (p.state.lit || 0) > 0.3;
      const kb = (p.state.value ?? 0).toFixed(1);
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="8" fill="#1e3a8a" stroke="${selStroke}" stroke-width="${selW}" />
        ${mountingHoles(p.w, p.h, 3)}
        <!-- Brushed Metal MicroSD Holder -->
        <rect x="26" y="12" width="86" height="48" rx="4" fill="url(#wb-metal-grad)" stroke="#475569" stroke-width="1.3" />
        <rect x="44" y="18" width="50" height="34" rx="2" fill="#0f172a" stroke="#334155" />
        <text x="69" y="38" text-anchor="middle" fill="#e2e8f0" font-size="8" font-weight="700" font-family="JetBrains Mono">microSD</text>
        <circle cx="22" cy="70" r="3.5" fill="${writing ? "#f59e0b" : "#1e293b"}" ${writing ? `filter="url(#wb-glow)"` : ""} />
        <text x="76" y="73" text-anchor="middle" fill="#bae6fd" font-size="7.8" font-family="JetBrains Mono">${running ? `LOG ${kb} KB` : "FAT32 SPI"}</text>
      `;
    }
    case "diode_1n4007":
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="8" fill="rgba(15,23,42,0.85)" stroke="${selStroke}" stroke-width="${selW}" />
        <line x1="8" y1="24" x2="104" y2="24" stroke="url(#wb-metal-grad)" stroke-width="3.2" />
        <rect x="28" y="11" width="56" height="26" rx="4" fill="#090d14" stroke="#475569" stroke-width="1.2" />
        <rect x="70" y="11" width="8" height="26" fill="#cbd5e1" />
        <text x="48" y="27" text-anchor="middle" fill="#94a3b8" font-size="7.5" font-weight="700" font-family="JetBrains Mono">1N4007</text>
        <text x="56" y="47" text-anchor="middle" fill="#cbd5e1" font-size="7.2" font-family="JetBrains Mono">FLYBACK 1A</text>
      `;
    case "transistor_2n2222": {
      const conducting = (p.state.lit || 0) > 0.2;
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="9" fill="url(#wb-pcb-dark)" stroke="${selStroke}" stroke-width="${selW}" />
        <path d="M28 52 A28 28 0 1 1 84 52 Z" fill="#090d14" stroke="${conducting ? "#34d399" : "#64748b"}" stroke-width="1.6" />
        <text x="56" y="38" text-anchor="middle" fill="#e2e8f0" font-size="8" font-weight="700" font-family="JetBrains Mono">2N2222</text>
        <text x="56" y="49" text-anchor="middle" fill="${conducting ? "#34d399" : "#94a3b8"}" font-size="6.8" font-family="JetBrains Mono">${conducting ? "NPN SAT ON" : "NPN BJT"}</text>
        <line x1="26" y1="52" x2="26" y2="76" stroke="url(#wb-metal-grad)" stroke-width="2.2" />
        <line x1="56" y1="52" x2="56" y2="76" stroke="url(#wb-metal-grad)" stroke-width="2.2" />
        <line x1="86" y1="52" x2="86" y2="76" stroke="url(#wb-metal-grad)" stroke-width="2.2" />
      `;
    }
    case "logic_shifter":
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="8" fill="url(#wb-pcb-blue)" stroke="${selStroke}" stroke-width="${selW}" />
        ${mountingHoles(p.w, p.h, 2.8)}
        <line x1="${p.w / 2}" y1="10" x2="${p.w / 2}" y2="${p.h - 24}" stroke="#eab308" stroke-width="1.2" stroke-dasharray="3 2" />
        <rect x="20" y="20" width="38" height="22" rx="2" fill="#090d14" stroke="#60a5fa" />
        <text x="39" y="34" text-anchor="middle" fill="#93c5fd" font-size="7.5" font-weight="700" font-family="JetBrains Mono">LV 3.3V</text>
        <rect x="78" y="20" width="38" height="22" rx="2" fill="#090d14" stroke="#facc15" />
        <text x="97" y="34" text-anchor="middle" fill="#fde047" font-size="7.5" font-weight="700" font-family="JetBrains Mono">HV 5.0V</text>
        <text x="68" y="60" text-anchor="middle" fill="#e0f2fe" font-size="7.4" font-family="JetBrains Mono">4-CH BI-DIR SHIFTER</text>
      `;
    case "rgb_led": {
      const lit = (p.state.lit || 0) > 0.1;
      const hue = p.state.hue || 200;
      const col = lit ? `hsl(${hue % 360}, 95%, 58%)` : "#1e293b";
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="10" fill="url(#wb-pcb-dark)" stroke="${selStroke}" stroke-width="${selW}" />
        ${lit ? `<circle cx="54" cy="36" r="28" fill="${col}" opacity="0.25" filter="url(#wb-glow)" />` : ""}
        <circle cx="54" cy="36" r="17" fill="${col}" stroke="#e2e8f0" stroke-width="1.6" ${lit ? `filter="url(#wb-glow)"` : ""} />
        <ellipse cx="48" cy="30" rx="5" ry="3" fill="#fff" opacity="0.55" transform="rotate(-25 48 30)" />
        <text x="54" y="68" text-anchor="middle" fill="#cbd5e1" font-size="7.6" font-weight="600" font-family="JetBrains Mono">RGB LED</text>
      `;
    }
    case "thermistor_ntc": {
      const tempC = Math.round(p.state.value ?? 26);
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="8" fill="url(#wb-pcb-dark)" stroke="${selStroke}" stroke-width="${selW}" />
        <line x1="16" y1="30" x2="96" y2="30" stroke="url(#wb-metal-grad)" stroke-width="2.4" />
        <circle cx="56" cy="30" r="15" fill="#92400e" stroke="#f59e0b" stroke-width="1.6" />
        <text x="56" y="33" text-anchor="middle" fill="#fef3c7" font-size="7.5" font-weight="700" font-family="JetBrains Mono">10k</text>
        <text x="56" y="60" text-anchor="middle" fill="#fbbf24" font-size="8.5" font-weight="700" font-family="JetBrains Mono">NTC ${tempC}°C</text>
      `;
    }
    case "hall_a3144": {
      const mag = !!p.state.pressed;
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="8" fill="url(#wb-pcb-dark)" stroke="${mag ? "#a78bfa" : selStroke}" stroke-width="${mag ? 2.2 : selW}" />
        <rect x="36" y="14" width="44" height="30" rx="3" fill="#090d14" stroke="${mag ? "#a78bfa" : "#64748b"}" stroke-width="1.4" />
        <text x="58" y="32" text-anchor="middle" fill="#e2e8f0" font-size="7.5" font-weight="700" font-family="JetBrains Mono">A3144</text>
        <circle cx="92" cy="24" r="3.8" fill="${mag ? "#a78bfa" : "#1e293b"}" ${mag ? `filter="url(#wb-glow)"` : ""} />
        <text x="58" y="60" text-anchor="middle" fill="${mag ? "#c4b5fd" : "#94a3b8"}" font-size="7.8" font-weight="700" font-family="JetBrains Mono">${mag ? "MAGNET DETECTED" : "HALL SENSOR"}</text>
      `;
    }
    case "buzzer_passive": {
      const hz = Math.round(p.state.value ?? 0);
      const on = (p.state.lit || 0) > 0.1 && hz > 0;
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="10" fill="url(#wb-pcb-dark)" stroke="${selStroke}" stroke-width="${selW}" />
        ${on ? `<circle cx="48" cy="38" r="27" fill="none" stroke="#38bdf8" stroke-width="1.4" stroke-dasharray="5 3" />` : ""}
        <circle cx="48" cy="38" r="19" fill="#020617" stroke="${on ? "#38bdf8" : "#475569"}" stroke-width="2" />
        <circle cx="48" cy="38" r="7" fill="${on ? "#38bdf8" : "#334155"}" ${on ? `filter="url(#wb-glow)"` : ""} />
        <text x="48" y="70" text-anchor="middle" fill="${on ? "#7dd3fc" : "#94a3b8"}" font-size="8" font-weight="700" font-family="JetBrains Mono">${on ? `${hz} Hz PWM` : "PIEZO PWM"}</text>
      `;
    }
    case "mq2_gas": {
      const ppm = Math.round(p.state.value ?? 120);
      const alarm = ppm >= 400;
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="8" fill="url(#wb-pcb-blue)" stroke="${alarm ? "#ef4444" : selStroke}" stroke-width="${alarm ? 2.2 : selW}" />
        ${mountingHoles(p.w, p.h, 2.8)}
        <circle cx="44" cy="38" r="22" fill="url(#wb-metal-grad)" stroke="#475569" stroke-width="1.5" />
        <circle cx="44" cy="38" r="16" fill="#0f172a" stroke="#cbd5e1" stroke-width="1.2" stroke-dasharray="2 2" />
        <text x="44" y="41" text-anchor="middle" fill="#e2e8f0" font-size="7.5" font-weight="700" font-family="JetBrains Mono">MQ-2</text>
        <circle cx="96" cy="24" r="4" fill="${alarm ? "#ef4444" : "#22c55e"}" ${alarm ? `filter="url(#wb-glow)"` : ""} />
        <text x="96" y="46" text-anchor="middle" fill="${alarm ? "#fca5a5" : "#bae6fd"}" font-size="8.5" font-weight="700" font-family="JetBrains Mono">${ppm}</text>
        <text x="96" y="57" text-anchor="middle" fill="#94a3b8" font-size="6.8" font-family="JetBrains Mono">PPM</text>
      `;
    }
    case "flame_ir": {
      const fire = !!p.state.pressed;
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="8" fill="url(#wb-pcb-blue)" stroke="${fire ? "#f97316" : selStroke}" stroke-width="${fire ? 2.2 : selW}" />
        ${mountingHoles(p.w, p.h, 2.8)}
        <circle cx="40" cy="34" r="14" fill="${fire ? "#f97316" : "#1e1b4b"}" stroke="${fire ? "#fef08a" : "#60a5fa"}" stroke-width="1.8" ${fire ? `filter="url(#wb-glow)"` : ""} />
        <rect x="64" y="22" width="38" height="22" rx="2" fill="#090d14" stroke="#64748b" />
        <text x="83" y="36" text-anchor="middle" fill="#93c5fd" font-size="7" font-family="JetBrains Mono">LM393</text>
        <text x="60" y="64" text-anchor="middle" fill="${fire ? "#fdba74" : "#cbd5e1"}" font-size="8" font-weight="700" font-family="JetBrains Mono">${fire ? "FLAME ALARM!" : "IR FLAME"}</text>
      `;
    }
    case "rain_drop": {
      const wet = Math.round(p.state.value ?? 15);
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="8" fill="url(#wb-pcb-dark)" stroke="${selStroke}" stroke-width="${selW}" />
        ${mountingHoles(p.w, p.h, 2.8)}
        <rect x="14" y="14" width="104" height="44" rx="3" fill="#0b0f19" stroke="#e5b842" stroke-width="1.1" />
        ${Array.from({ length: 8 }, (_, i) => `<line x1="${22 + i * 12}" y1="18" x2="${22 + i * 12}" y2="54" stroke="#e5b842" stroke-width="2.2" />`).join("")}
        ${wet > 20 ? `<circle cx="44" cy="34" r="6" fill="#38bdf8" opacity="0.65" /><circle cx="84" cy="40" r="8" fill="#38bdf8" opacity="0.55" />` : ""}
        <text x="66" y="72" text-anchor="middle" fill="#7dd3fc" font-size="8" font-weight="700" font-family="JetBrains Mono">RAIN ${wet}%</text>
      `;
    }
    case "ws2812_strip": {
      const hue = p.state.hue || 0;
      const lit = (p.state.lit || 0) > 0.1;
      const leds = Array.from({ length: 8 }, (_, i) => {
        const cx = 20 + i * 20;
        const fill = lit ? `hsl(${(hue + i * 38) % 360}, 95%, 58%)` : "#1e293b";
        return `<rect x="${cx - 6}" y="18" width="12" height="12" rx="2" fill="#e2e8f0" opacity="0.22" /><circle cx="${cx}" cy="24" r="4.8" fill="${fill}" ${lit ? `filter="url(#wb-glow)"` : ""} />`;
      }).join("");
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="7" fill="#090d14" stroke="${selStroke}" stroke-width="${selW}" />
        <line x1="10" y1="24" x2="${p.w - 10}" y2="24" stroke="#334155" stroke-width="1.2" />
        ${leds}
        <text x="${p.w / 2}" y="46" text-anchor="middle" fill="#94a3b8" font-size="7.2" font-weight="600" font-family="JetBrains Mono">WS2812B 8-LED STRIP</text>
      `;
    }
    case "esp_cam": {
      const flash = (p.state.lit || 0) > 0.2 || !!p.state.pressed;
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="8" fill="url(#wb-pcb-dark)" stroke="${selStroke}" stroke-width="${selW}" />
        ${mountingHoles(p.w, p.h, 2.8)}
        <rect x="34" y="14" width="54" height="54" rx="5" fill="#020617" stroke="#475569" stroke-width="1.4" />
        <circle cx="61" cy="41" r="19" fill="#0f172a" stroke="#38bdf8" stroke-width="1.6" />
        <circle cx="61" cy="41" r="10" fill="#1e3a8a" stroke="#60a5fa" />
        <circle cx="57" cy="37" r="3" fill="#e0f2fe" opacity="0.65" />
        <circle cx="104" cy="24" r="6" fill="${flash ? "#fef08a" : "#334155"}" stroke="#eab308" ${flash ? `filter="url(#wb-glow)"` : ""} />
        <text x="61" y="82" text-anchor="middle" fill="${flash ? "#fef08a" : "#93c5fd"}" font-size="7.8" font-weight="700" font-family="JetBrains Mono">${flash ? "OV2640 CAPTURE" : "ESP32-CAM"}</text>
      `;
    }
    case "optocoupler_pc817": {
      const iso = (p.state.lit || 0) > 0.2;
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="7" fill="url(#wb-pcb-dark)" stroke="${iso ? "#38bdf8" : selStroke}" stroke-width="${selW}" />
        <rect x="20" y="14" width="76" height="44" rx="4" fill="#090d14" stroke="#64748b" stroke-width="1.4" />
        <circle cx="28" cy="22" r="2.5" fill="#475569" />
        <path d="M36 28 L46 36 L36 44 Z" fill="${iso ? "#38bdf8" : "#334155"}" ${iso ? `filter="url(#wb-glow)"` : ""} />
        <line x1="47" y1="28" x2="47" y2="44" stroke="${iso ? "#7dd3fc" : "#475569"}" stroke-width="1.5" />
        <line x1="54" y1="32" x2="62" y2="32" stroke="${iso ? "#34d399" : "#334155"}" stroke-width="1.2" stroke-dasharray="2 1" />
        <line x1="54" y1="40" x2="62" y2="40" stroke="${iso ? "#34d399" : "#334155"}" stroke-width="1.2" stroke-dasharray="2 1" />
        <line x1="68" y1="26" x2="68" y2="46" stroke="#94a3b8" stroke-width="1.8" />
        <line x1="68" y1="33" x2="80" y2="25" stroke="#94a3b8" stroke-width="1.4" />
        <line x1="68" y1="39" x2="80" y2="47" stroke="#94a3b8" stroke-width="1.4" />
        <text x="58" y="68" text-anchor="middle" fill="${iso ? "#7dd3fc" : "#94a3b8"}" font-size="7.5" font-weight="700" font-family="JetBrains Mono">PC817 ${iso ? "ISOLATED ON" : "OPTO"}</text>
      `;
    }
    case "current_acs712": {
      const amps = Number(p.state.value ?? 1.8);
      const hot = Math.abs(amps) >= 15;
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="8" fill="url(#wb-pcb-blue)" stroke="${hot ? "#f59e0b" : selStroke}" stroke-width="${hot ? 2.2 : selW}" />
        ${mountingHoles(p.w, p.h, 2.8)}
        <rect x="16" y="16" width="44" height="36" rx="3" fill="#090d14" stroke="#60a5fa" />
        <text x="38" y="31" text-anchor="middle" fill="#93c5fd" font-size="7.2" font-weight="700" font-family="JetBrains Mono">ACS712</text>
        <text x="38" y="43" text-anchor="middle" fill="#e2e8f0" font-size="6.5" font-family="JetBrains Mono">30A HALL</text>
        <rect x="68" y="14" width="44" height="40" rx="3" fill="#15803d" stroke="#4ade80" stroke-width="1.2" />
        <circle cx="81" cy="34" r="5.5" fill="url(#wb-metal-grad)" stroke="#0f172a" />
        <circle cx="99" cy="34" r="5.5" fill="url(#wb-metal-grad)" stroke="#0f172a" />
        <text x="64" y="68" text-anchor="middle" fill="${hot ? "#fde047" : "#7dd3fc"}" font-size="8.5" font-weight="700" font-family="JetBrains Mono">${amps >= 0 ? "+" : ""}${amps.toFixed(1)} A</text>
      `;
    }
    case "solenoid_lock": {
      const open = !!p.state.toggled;
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="8" fill="#111827" stroke="${open ? "#22c55e" : selStroke}" stroke-width="${open ? 2.2 : selW}" />
        <rect x="14" y="14" width="76" height="48" rx="4" fill="url(#wb-metal-grad)" stroke="#475569" stroke-width="1.5" />
        <rect x="22" y="22" width="60" height="32" rx="2" fill="#1e293b" stroke="#64748b" />
        <text x="52" y="41" text-anchor="middle" fill="${open ? "#4ade80" : "#f8fafc"}" font-size="8" font-weight="700" font-family="JetBrains Mono">${open ? "UNLOCKED" : "LOCKED"}</text>
        <rect x="${open ? 88 : 90}" y="29" width="${open ? 12 : 28}" height="18" rx="3" fill="#e2e8f0" stroke="#475569" stroke-width="1.4" />
        <circle cx="28" cy="28" r="3.2" fill="${open ? "#22c55e" : "#ef4444"}" ${open ? `filter="url(#wb-glow)"` : ""} />
        <text x="64" y="75" text-anchor="middle" fill="#cbd5e1" font-size="7.8" font-family="JetBrains Mono">12V SOLENOID</text>
      `;
    }
    case "lora_sx1278": {
      const tx = (p.state.lit || 0) > 0.2;
      const pkts = Math.round(p.state.value ?? 0);
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="8" fill="url(#wb-pcb-green)" stroke="${selStroke}" stroke-width="${selW}" />
        ${mountingHoles(p.w, p.h, 2.8)}
        <rect x="16" y="14" width="76" height="50" rx="4" fill="url(#wb-metal-grad)" stroke="#475569" stroke-width="1.4" />
        <text x="54" y="34" text-anchor="middle" fill="#0f172a" font-size="8" font-weight="700" font-family="JetBrains Mono">SX1278</text>
        <text x="54" y="46" text-anchor="middle" fill="#1e293b" font-size="6.8" font-weight="700" font-family="JetBrains Mono">LoRa 433MHz</text>
        <text x="54" y="57" text-anchor="middle" fill="#0f766e" font-size="6.5" font-family="JetBrains Mono">PKT:${pkts} -62dBm</text>
        <!-- Brass SMA Antenna Connector -->
        <rect x="98" y="28" width="24" height="14" rx="2" fill="url(#wb-gold-grad)" stroke="#92400e" stroke-width="1.2" />
        <rect x="122" y="31" width="14" height="8" rx="1" fill="#eab308" />
        <circle cx="108" cy="18" r="3.5" fill="${tx ? "#38bdf8" : "#1e293b"}" ${tx ? `filter="url(#wb-glow)"` : ""} />
        <text x="72" y="78" text-anchor="middle" fill="#a7f3d0" font-size="7.6" font-weight="600" font-family="JetBrains Mono">SPI LORA RF</text>
      `;
    }
    case "bus_bar": {
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="8" fill="#0f172a" stroke="${selStroke}" stroke-width="${selW}" />
        <rect x="10" y="10" width="${p.w - 20}" height="22" rx="4" fill="#1e293b" stroke="#ef4444" stroke-width="1.2" />
        <line x1="18" y1="21" x2="${p.w - 18}" y2="21" stroke="#ef4444" stroke-width="3" stroke-linecap="round" />
        <text x="${p.w / 2}" y="24" text-anchor="middle" fill="#fecaca" font-size="7.5" font-weight="700" font-family="JetBrains Mono">+VCC POWER RAIL (4-WAY)</text>
        <rect x="10" y="38" width="${p.w - 20}" height="22" rx="4" fill="#1e293b" stroke="#38bdf8" stroke-width="1.2" />
        <line x1="18" y1="49" x2="${p.w - 18}" y2="49" stroke="#38bdf8" stroke-width="3" stroke-linecap="round" />
        <text x="${p.w / 2}" y="52" text-anchor="middle" fill="#bae6fd" font-size="7.5" font-weight="700" font-family="JetBrains Mono">GND COMMON RAIL (4-WAY)</text>
      `;
    }
    case "pot_slide": {
      const val = Math.max(0, Math.min(100, Math.round(p.state.value ?? 50)));
      const knobX = 22 + (val / 100) * 116;
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="8" fill="#111827" stroke="${selStroke}" stroke-width="${selW}" />
        ${mountingHoles(p.w, p.h, 2.6)}
        <rect x="18" y="24" width="124" height="10" rx="5" fill="#020617" stroke="#334155" stroke-width="1.2" />
        <rect x="20" y="27" width="${Math.max(4, knobX - 20)}" height="4" rx="2" fill="#f59e0b" />
        <rect x="${knobX - 8}" y="14" width="16" height="30" rx="3" fill="url(#wb-metal-grad)" stroke="#f59e0b" stroke-width="1.4" />
        <line x1="${knobX}" y1="18" x2="${knobX}" y2="40" stroke="#0f172a" stroke-width="2" />
        <text x="${p.w / 2}" y="57" text-anchor="middle" fill="#fde68a" font-size="8" font-weight="700" font-family="JetBrains Mono">SLIDE 10kΩ · ${val}%</text>
      `;
    }
    case "dip_switch4": {
      const mask = Math.max(0, Math.min(15, Math.round(p.state.value ?? 5)));
      const switches = [0, 1, 2, 3].map((i) => {
        const on = ((mask >> i) & 1) === 1;
        const sx = 22 + i * 26;
        return `
          <rect x="${sx}" y="18" width="16" height="32" rx="2" fill="#7f1d1d" stroke="#fca5a5" stroke-width="0.9" />
          <rect x="${sx + 2}" y="${on ? 20 : 34}" width="12" height="14" rx="1.5" fill="${on ? "#f8fafc" : "#cbd5e1"}" stroke="#1e293b" stroke-width="0.8" />
          <text x="${sx + 8}" y="58" text-anchor="middle" fill="#fecaca" font-size="7" font-weight="700" font-family="JetBrains Mono">${i + 1}</text>
        `;
      }).join("");
      const binStr = mask.toString(2).padStart(4, "0");
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="8" fill="#b91c1c" stroke="${selStroke}" stroke-width="${selW}" />
        <text x="16" y="13" fill="#fef2f2" font-size="6.8" font-weight="700" font-family="JetBrains Mono">ON ↑</text>
        <text x="${p.w - 14}" y="13" text-anchor="end" fill="#fde047" font-size="7.2" font-weight="700" font-family="JetBrains Mono">0b${binStr}</text>
        ${switches}
        <text x="${p.w / 2}" y="70" text-anchor="middle" fill="#fee2e2" font-size="7.4" font-weight="700" font-family="JetBrains Mono">DIP-4 BANK (HEX 0x${mask.toString(16).toUpperCase()})</text>
      `;
    }
    case "oled_sh1106": {
      const lines = p.state.lines || ["ASTRO SH1106 1.3\"", "I2C 128x64 Ready", "Bus: 0x3C · 400kHz", "Telemetry Standby"];
      const addr = p.props.i2cAddr || "0x3C";
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="8" fill="url(#wb-pcb-blue)" stroke="${selStroke}" stroke-width="${selW}" />
        ${mountingHoles(p.w, p.h, 2.8)}
        <rect x="10" y="12" width="${p.w - 20}" height="82" rx="4" fill="#020617" stroke="#22d3ee" stroke-width="1.4" />
        <text x="18" y="29" fill="#67e8f9" font-size="8.6" font-weight="700" font-family="JetBrains Mono">${escSvg(lines[0] || "")}</text>
        <text x="18" y="46" fill="#22d3ee" font-size="8.2" font-family="JetBrains Mono">${escSvg(lines[1] || "")}</text>
        <text x="18" y="63" fill="#a5f3fc" font-size="8.0" font-family="JetBrains Mono">${escSvg(lines[2] || "")}</text>
        <text x="18" y="80" fill="#38bdf8" font-size="8.0" font-family="JetBrains Mono">${escSvg(lines[3] || "")}</text>
        <text x="${p.w / 2}" y="106" text-anchor="middle" fill="#bae6fd" font-size="7.5" font-weight="600" font-family="JetBrains Mono">SH1106 1.3" · ${escSvg(addr)}</text>
      `;
    }
    case "fan_pwm": {
      const rpm = Math.round(p.state.rpm || 0);
      const spin = p.state.spinDeg || 0;
      const running = rpm > 10;
      const blades = [0, 60, 120, 180, 240, 300]
        .map(
          (a) =>
            `<path d="M0,0 C8,-6 18,-14 24,-8 C26,-2 14,4 0,0 Z" fill="${running ? "#38bdf8" : "#64748b"}" transform="rotate(${a})" />`
        )
        .join("");
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="10" fill="#1e293b" stroke="${selStroke}" stroke-width="${selW}" />
        ${mountingHoles(p.w, p.h, 3.2)}
        <circle cx="58" cy="46" r="32" fill="#020617" stroke="${running ? "#38bdf8" : "#475569"}" stroke-width="2" />
        <g transform="translate(58,46) rotate(${spin})">
          ${blades}
          <circle cx="0" cy="0" r="8" fill="#0f172a" stroke="#94a3b8" stroke-width="1.4" />
        </g>
        <text x="58" y="92" text-anchor="middle" fill="${running ? "#38bdf8" : "#94a3b8"}" font-size="8" font-weight="700" font-family="JetBrains Mono">${rpm > 0 ? `${rpm} RPM` : "12V PWM FAN"}</text>
      `;
    }
    case "bluetooth_hc05": {
      const paired = (p.state.lit || 0) > 0.2;
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="8" fill="url(#wb-pcb-blue)" stroke="${selStroke}" stroke-width="${selW}" />
        ${mountingHoles(p.w, p.h, 2.6)}
        <rect x="14" y="14" width="76" height="50" rx="4" fill="url(#wb-pcb-green)" stroke="#4ade80" stroke-width="1.2" />
        <rect x="26" y="24" width="28" height="28" rx="2" fill="#090d14" stroke="#64748b" />
        <text x="40" y="40" text-anchor="middle" fill="#cbd5e1" font-size="6.4" font-family="JetBrains Mono">BC417</text>
        <path d="M96 56 V20 H104 V56 H112 V20 H120 V56" fill="none" stroke="#eab308" stroke-width="2.2" stroke-linejoin="round" />
        <circle cx="78" cy="24" r="3.6" fill="${paired ? "#38bdf8" : "#ef4444"}" ${paired ? `filter="url(#wb-glow)"` : ""} />
        <text x="68" y="76" text-anchor="middle" fill="#bae6fd" font-size="7.6" font-weight="700" font-family="JetBrains Mono">HC-05 BT ${paired ? "PAIRED" : "SPP"}</text>
      `;
    }
    case "stepper_tmc2209": {
      const deg = Math.round(p.state.angle ?? 0);
      const stall = (p.state.lit || 0) > 0.5;
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="8" fill="#0f172a" stroke="${selStroke}" stroke-width="${selW}" />
        ${mountingHoles(p.w, p.h, 2.5)}
        <!-- Blue anodized aluminum heatsink fins -->
        <rect x="26" y="14" width="88" height="44" rx="4" fill="#1d4ed8" stroke="#60a5fa" stroke-width="1.3" />
        <line x1="40" y1="14" x2="40" y2="58" stroke="#0f172a" stroke-width="2" />
        <line x1="54" y1="14" x2="54" y2="58" stroke="#0f172a" stroke-width="2" />
        <line x1="68" y1="14" x2="68" y2="58" stroke="#0f172a" stroke-width="2" />
        <line x1="82" y1="14" x2="82" y2="58" stroke="#0f172a" stroke-width="2" />
        <line x1="96" y1="14" x2="96" y2="58" stroke="#0f172a" stroke-width="2" />
        <rect x="38" y="25" width="64" height="22" rx="3" fill="#020617" opacity="0.88" />
        <text x="70" y="39" text-anchor="middle" fill="#38bdf8" font-size="8" font-weight="700" font-family="JetBrains Mono">TMC2209 · ${deg}°</text>
        <circle cx="124" cy="22" r="3.6" fill="${stall ? "#ef4444" : "#22c55e"}" ${stall ? `filter="url(#wb-glow)"` : ""} />
        <text x="72" y="74" text-anchor="middle" fill="${stall ? "#fda4af" : "#93c5fd"}" font-size="7.4" font-weight="700" font-family="JetBrains Mono">${stall ? "STALLGUARD TRIP!" : "STEALTHCHOP 256uS"}</text>
      `;
    }
    case "lidar_tfmini": {
      const distCm = Math.round(p.state.value ?? 185);
      const distM = (distCm / 100).toFixed(2);
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="10" fill="#111827" stroke="${selStroke}" stroke-width="${selW}" />
        <rect x="10" y="10" width="${p.w - 20}" height="52" rx="6" fill="#020617" stroke="#334155" stroke-width="1.3" />
        <!-- Dual optical lenses (Emitter + Receiver) -->
        <circle cx="46" cy="36" r="17" fill="#090d14" stroke="#f43f5e" stroke-width="2" />
        <circle cx="46" cy="36" r="8" fill="#881337" />
        <circle cx="43" cy="33" r="2.5" fill="#fda4af" opacity="0.7" />
        <circle cx="98" cy="36" r="17" fill="#090d14" stroke="#38bdf8" stroke-width="2" />
        <circle cx="98" cy="36" r="8" fill="#0c4a6e" />
        <circle cx="95" cy="33" r="2.5" fill="#7dd3fc" opacity="0.7" />
        <text x="72" y="76" text-anchor="middle" fill="#fda4af" font-size="8" font-weight="700" font-family="JetBrains Mono">TFMINI-S · ${distM}m</text>
      `;
    }
    case "ina226_power": {
      const volts = Number(p.state.value ?? 24.0).toFixed(2);
      const amps = Number(p.state.value2 ?? 3.4).toFixed(2);
      const watts = (Number(volts) * Number(amps)).toFixed(1);
      const addr = p.props.i2cAddr || "0x41";
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="8" fill="url(#wb-pcb-green)" stroke="${selStroke}" stroke-width="${selW}" />
        ${mountingHoles(p.w, p.h, 2.6)}
        <rect x="14" y="14" width="38" height="44" rx="3" fill="#0f172a" stroke="#eab308" stroke-width="1.4" />
        <text x="33" y="34" text-anchor="middle" fill="#fde047" font-size="6.8" font-weight="700" font-family="JetBrains Mono">R002</text>
        <text x="33" y="46" text-anchor="middle" fill="#94a3b8" font-size="6.2" font-family="JetBrains Mono">SHUNT</text>
        <rect x="58" y="14" width="84" height="44" rx="4" fill="#020617" stroke="#34d399" stroke-width="1.2" />
        <text x="100" y="29" text-anchor="middle" fill="#4ade80" font-size="7.8" font-weight="700" font-family="JetBrains Mono">${volts}V · ${amps}A</text>
        <text x="100" y="42" text-anchor="middle" fill="#38bdf8" font-size="7.6" font-weight="700" font-family="JetBrains Mono">${watts} W</text>
        <text x="100" y="53" text-anchor="middle" fill="#94a3b8" font-size="6.2" font-family="JetBrains Mono">INA226 ${escSvg(addr)}</text>
        <text x="78" y="74" text-anchor="middle" fill="#bbf7d0" font-size="7.2" font-weight="700" font-family="JetBrains Mono">36V 20A I2C POWER</text>
      `;
    }
    case "dac_mcp4725": {
      const vOut = Number(p.state.value ?? 1.65).toFixed(2);
      const addr = p.props.i2cAddr || "0x60";
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="8" fill="#7f1d1d" stroke="${selStroke}" stroke-width="${selW}" />
        ${mountingHoles(p.w, p.h, 2.5)}
        <rect x="14" y="14" width="${p.w - 28}" height="46" rx="4" fill="#090d14" stroke="#f87171" stroke-width="1.2" />
        <path d="M22 44 C34 22, 46 22, 58 44 S82 62, 94 38 S110 22, 122 40" fill="none" stroke="#fde047" stroke-width="1.8" />
        <text x="${p.w / 2}" y="27" text-anchor="middle" fill="#fde047" font-size="8" font-weight="700" font-family="JetBrains Mono">VOUT: ${vOut}V</text>
        <text x="${p.w / 2}" y="74" text-anchor="middle" fill="#fecaca" font-size="7.3" font-weight="700" font-family="JetBrains Mono">MCP4725 12b DAC ${escSvg(addr)}</text>
      `;
    }
    case "ads1115_adc": {
      const ch0 = Number(p.state.value ?? 2.482).toFixed(3);
      const addr = p.props.i2cAddr || "0x48";
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="8" fill="url(#wb-pcb-blue)" stroke="${selStroke}" stroke-width="${selW}" />
        ${mountingHoles(p.w, p.h, 2.6)}
        <rect x="14" y="14" width="${p.w - 28}" height="46" rx="4" fill="#020617" stroke="#38bdf8" stroke-width="1.3" />
        <text x="${p.w / 2}" y="30" text-anchor="middle" fill="#7dd3fc" font-size="7.6" font-weight="700" font-family="JetBrains Mono">ADS1115 16-BIT</text>
        <text x="${p.w / 2}" y="44" text-anchor="middle" fill="#34d399" font-size="8.6" font-weight="700" font-family="JetBrains Mono">A0: ${ch0} V</text>
        <text x="${p.w / 2}" y="55" text-anchor="middle" fill="#94a3b8" font-size="6.4" font-family="JetBrains Mono">860 SPS · I2C ${escSvg(addr)}</text>
        <text x="${p.w / 2}" y="74" text-anchor="middle" fill="#bae6fd" font-size="7.2" font-weight="700" font-family="JetBrains Mono">4-CH DIFF ADC</text>
      `;
    }
    case "esc_bldc": {
      const pct = Math.max(0, Math.min(100, Math.round(p.state.value ?? 0)));
      const armed = (p.state.lit || 0) > 0.2;
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="8" fill="#090d14" stroke="${selStroke}" stroke-width="${selW}" />
        <rect x="10" y="10" width="${p.w - 20}" height="52" rx="5" fill="#1e293b" stroke="${armed ? "#f59e0b" : "#475569"}" stroke-width="1.5" />
        <text x="20" y="25" fill="#fbbf24" font-size="8.2" font-weight="700" font-family="JetBrains Mono">30A BLDC ESC</text>
        <circle cx="${p.w - 22}" cy="22" r="3.6" fill="${armed ? "#22c55e" : "#ef4444"}" ${armed ? `filter="url(#wb-glow)"` : ""} />
        <rect x="20" y="34" width="${p.w - 40}" height="10" rx="3" fill="#020617" stroke="#334155" />
        <rect x="21" y="35" width="${Math.round(((p.w - 42) * pct) / 100)}" height="8" rx="2" fill="#f59e0b" />
        <text x="${p.w / 2}" y="56" text-anchor="middle" fill="#e2e8f0" font-size="7.4" font-weight="700" font-family="JetBrains Mono">THROTTLE: ${pct}% · BEC 5V</text>
        <text x="${p.w / 2}" y="75" text-anchor="middle" fill="#94a3b8" font-size="7.1" font-family="JetBrains Mono">50Hz PWM / DSHOT</text>
      `;
    }
    case "buzzer":
    default: {
      const lit = p.state.lit || 0;
      return `
        <rect x="0" y="0" width="${p.w}" height="${p.h}" rx="10" fill="#111827" stroke="${selStroke}" stroke-width="${selW}" />
        ${lit > 0.2 ? `<circle cx="47" cy="40" r="28" fill="none" stroke="#f59e0b" stroke-width="1.5" stroke-dasharray="4 3" />` : ""}
        <circle cx="47" cy="40" r="20" fill="#020617" stroke="${lit > 0.2 ? "#f59e0b" : "#475569"}" stroke-width="2" />
        <circle cx="47" cy="40" r="6" fill="${lit > 0.2 ? "#f59e0b" : "#334155"}" />
        <text x="47" y="72" text-anchor="middle" fill="#cbd5e1" font-size="9" font-family="JetBrains Mono">${lit > 0.2 ? "BEEP!" : "BUZZER"}</text>
      `;
    }
  }
}

export function renderCatalogThumbSvg(type: PartType): string {
  let inner = "";
  switch (type) {
    case "resistor":
      inner = `<line x1="1" y1="10" x2="27" y2="10" stroke="#cbd5e1" stroke-width="2"/><rect x="6" y="5" width="16" height="10" rx="4" fill="#d6b48a" stroke="#78350f"/><rect x="9" y="5" width="2.2" height="10" fill="#ef4444"/><rect x="13" y="5" width="2.2" height="10" fill="#ef4444"/><rect x="17" y="5" width="2.2" height="10" fill="#78350f"/>`;
      break;
    case "capacitor":
      inner = `<circle cx="14" cy="10" r="7.5" fill="#1e3a8a" stroke="#60a5fa" stroke-width="1.3"/><path d="M18 4 A7.5 7.5 0 0 1 18 16 L15.5 16 L15.5 4 Z" fill="#cbd5e1"/><circle cx="14" cy="10" r="4" fill="#0f172a"/>`;
      break;
    case "battery":
      inner = `<rect x="3" y="4" width="22" height="12" rx="2.5" fill="#1e293b" stroke="#eab308" stroke-width="1.4"/><rect x="5" y="6" width="5" height="8" rx="1" fill="#eab308"/><text x="17" y="13" text-anchor="middle" fill="#f8fafc" font-size="6.5" font-weight="700" font-family="monospace">DC</text>`;
      break;
    case "buck":
      inner = `<rect x="2" y="3" width="24" height="14" rx="2" fill="#0d294a" stroke="#38bdf8"/><rect x="5" y="6" width="7" height="8" rx="1" fill="#111827" stroke="#94a3b8"/><rect x="14" y="6" width="5" height="8" fill="#0284c7"/><circle cx="22" cy="10" r="2.8" fill="#1e293b" stroke="#94a3b8"/>`;
      break;
    case "led":
      inner = `<circle cx="14" cy="10" r="7" fill="#f43f5e" opacity="0.25"/><circle cx="14" cy="10" r="5" fill="#f43f5e" stroke="#fda4af" stroke-width="1.2"/><circle cx="12.5" cy="8.5" r="1.5" fill="#fff" opacity="0.7"/>`;
      break;
    case "neopixel":
      inner = `<circle cx="14" cy="10" r="7" fill="none" stroke="#1e293b" stroke-width="3.5"/><circle cx="14" cy="3" r="1.6" fill="#ef4444"/><circle cx="21" cy="10" r="1.6" fill="#22c55e"/><circle cx="14" cy="17" r="1.6" fill="#38bdf8"/><circle cx="7" cy="10" r="1.6" fill="#f59e0b"/>`;
      break;
    case "sevenseg":
      inner = `<rect x="6" y="2" width="16" height="16" rx="2" fill="#090d14" stroke="#475569"/><path d="M10 5 H18 M18 5 V15 M10 15 H18 M10 10 H18 M10 5 V10" stroke="#ef4444" stroke-width="1.6" fill="none" stroke-linecap="round"/>`;
      break;
    case "oled":
      inner = `<rect x="2" y="3" width="24" height="14" rx="2" fill="#0e2240" stroke="#38bdf8"/><rect x="4" y="5" width="20" height="10" rx="1" fill="#020617"/><line x1="6" y1="8" x2="18" y2="8" stroke="#fbbf24" stroke-width="1.4"/><line x1="6" y1="12" x2="21" y2="12" stroke="#38bdf8" stroke-width="1.4"/>`;
      break;
    case "lcd1602":
      inner = `<rect x="2" y="3" width="24" height="14" rx="2" fill="#14532d" stroke="#4ade80"/><rect x="4" y="5" width="20" height="10" rx="1" fill="#84cc16"/><line x1="6" y1="8.5" x2="20" y2="8.5" stroke="#052e16" stroke-width="1.5"/><line x1="6" y1="12" x2="16" y2="12" stroke="#052e16" stroke-width="1.5"/>`;
      break;
    case "button":
      inner = `<rect x="6" y="2" width="16" height="16" rx="2.5" fill="#cbd5e1" stroke="#475569"/><circle cx="14" cy="10" r="5" fill="#dc2626" stroke="#fca5a5"/>`;
      break;
    case "switch":
      inner = `<rect x="4" y="5" width="20" height="10" rx="5" fill="#065f46" stroke="#34d399"/><circle cx="18" cy="10" r="3.6" fill="#34d399"/>`;
      break;
    case "pot":
    case "rotary":
      inner = `<circle cx="14" cy="10" r="7.5" fill="#1e293b" stroke="#94a3b8" stroke-width="1.4"/><line x1="14" y1="10" x2="18.5" y2="5.5" stroke="#f59e0b" stroke-width="2" stroke-linecap="round"/>`;
      break;
    case "joystick":
      inner = `<rect x="4" y="2" width="20" height="16" rx="3" fill="#0f172a" stroke="#475569"/><circle cx="14" cy="10" r="5.5" fill="#1e293b" stroke="#94a3b8"/><circle cx="15.5" cy="9" r="3" fill="#38bdf8"/>`;
      break;
    case "ds3231":
      inner = `<rect x="2" y="3" width="24" height="14" rx="2" fill="#162a4f" stroke="#60a5fa"/><circle cx="10" cy="10" r="5" fill="#cbd5e1" stroke="#64748b"/><rect x="17" y="6" width="7" height="8" rx="1" fill="#090d14" stroke="#34d399"/>`;
      break;
    case "soil_cap":
      inner = `<path d="M9 2 L19 2 L19 14 L14 19 L9 14 Z" fill="#111827" stroke="#475569"/><rect x="10.8" y="4" width="2.2" height="9" fill="#e5b842"/><rect x="15" y="4" width="2.2" height="9" fill="#e5b842"/><rect x="13.2" y="8" width="1.6" height="5" fill="#38bdf8"/>`;
      break;
    case "ultrasonic":
      inner = `<rect x="2" y="3" width="24" height="14" rx="2" fill="#0d2647" stroke="#38bdf8"/><circle cx="8.5" cy="10" r="4.5" fill="#cbd5e1" stroke="#0f172a"/><circle cx="19.5" cy="10" r="4.5" fill="#cbd5e1" stroke="#0f172a"/>`;
      break;
    case "servo":
      inner = `<rect x="4" y="5" width="20" height="11" rx="2" fill="#1d4ed8" stroke="#60a5fa"/><rect x="12" y="2" width="4" height="9" rx="2" fill="#f8fafc"/><circle cx="14" cy="10" r="2.2" fill="#cbd5e1"/>`;
      break;
    case "stepper":
    case "motor":
      inner = `<circle cx="14" cy="10" r="7.5" fill="#1e293b" stroke="#38bdf8" stroke-width="1.4"/><circle cx="14" cy="10" r="4.5" fill="#0f172a" stroke="#d97706" stroke-dasharray="2 1.5"/><circle cx="14" cy="10" r="1.8" fill="#e5b842"/>`;
      break;
    case "relay":
      inner = `<rect x="4" y="3" width="20" height="14" rx="2" fill="#0284c7" stroke="#38bdf8"/><circle cx="9" cy="10" r="2" fill="#22c55e"/><line x1="13" y1="10" x2="21" y2="10" stroke="#f8fafc" stroke-width="1.5"/>`;
      break;
    case "buzzer":
      inner = `<circle cx="14" cy="10" r="7.2" fill="#020617" stroke="#f59e0b" stroke-width="1.5"/><circle cx="14" cy="10" r="2.2" fill="#f59e0b"/>`;
      break;
    case "can_mcp2515":
    case "max485":
      inner = `<rect x="2" y="3" width="24" height="14" rx="2" fill="#0d2842" stroke="#38bdf8"/><rect x="5" y="6" width="9" height="8" rx="1" fill="#090d14" stroke="#64748b"/><rect x="16" y="5" width="8" height="10" rx="1" fill="#15803d" stroke="#4ade80"/>`;
      break;
    case "nrf24":
      inner = `<rect x="2" y="3" width="24" height="14" rx="2" fill="#0e1726" stroke="#22c55e"/><rect x="5" y="6" width="7" height="8" rx="1" fill="#090d14" stroke="#22c55e"/><path d="M15 14 V6 H18 V14 H21 V6 H24" stroke="#e5b842" stroke-width="1.4" fill="none"/>`;
      break;
    case "lcd2004":
      inner = `<rect x="2" y="2" width="24" height="16" rx="2" fill="#0f3d28" stroke="#3b82f6"/><rect x="4" y="4" width="20" height="12" rx="1" fill="#1d4ed8"/><line x1="6" y1="7" x2="21" y2="7" stroke="#e0f2fe" stroke-width="1.2"/><line x1="6" y1="10" x2="18" y2="10" stroke="#bae6fd" stroke-width="1.2"/><line x1="6" y1="13" x2="20" y2="13" stroke="#7dd3fc" stroke-width="1.2"/>`;
      break;
    case "tft_ili9341":
      inner = `<rect x="2" y="2" width="24" height="16" rx="2" fill="#7f1d1d" stroke="#f87171"/><rect x="4" y="4" width="20" height="12" rx="1" fill="#020617"/><rect x="6" y="6" width="12" height="2" fill="#38bdf8"/><rect x="6" y="10" width="9" height="2" fill="#34d399"/><polyline points="6,14 10,12 14,15 18,12 22,14" fill="none" stroke="#f59e0b" stroke-width="1.2"/>`;
      break;
    case "led_matrix":
      inner = `<rect x="5" y="2" width="18" height="16" rx="2" fill="#020617" stroke="#475569"/><circle cx="9" cy="6" r="1.4" fill="#ef4444"/><circle cx="14" cy="6" r="1.4" fill="#ef4444"/><circle cx="19" cy="6" r="1.4" fill="#334155"/><circle cx="9" cy="10" r="1.4" fill="#ef4444"/><circle cx="14" cy="10" r="1.4" fill="#ef4444"/><circle cx="19" cy="10" r="1.4" fill="#ef4444"/><circle cx="9" cy="14" r="1.4" fill="#ef4444"/><circle cx="14" cy="14" r="1.4" fill="#ef4444"/><circle cx="19" cy="14" r="1.4" fill="#ef4444"/>`;
      break;
    case "keypad4x4":
      inner = `<rect x="5" y="2" width="18" height="16" rx="2" fill="#111827" stroke="#60a5fa"/><rect x="7" y="4" width="4" height="4" fill="#1e3a8a"/><rect x="12" y="4" width="4" height="4" fill="#1e3a8a"/><rect x="17" y="4" width="4" height="4" fill="#991b1b"/><rect x="7" y="9" width="4" height="4" fill="#1e3a8a"/><rect x="12" y="9" width="4" height="4" fill="#1e3a8a"/><rect x="17" y="9" width="4" height="4" fill="#991b1b"/><rect x="7" y="14" width="14" height="2" fill="#38bdf8"/>`;
      break;
    case "gps_neo6m":
      inner = `<rect x="2" y="3" width="24" height="14" rx="2" fill="#163263" stroke="#60a5fa"/><rect x="4" y="5" width="10" height="10" rx="1.5" fill="#d6c5a3" stroke="#92400e"/><circle cx="9" cy="10" r="1.5" fill="#cbd5e1"/><rect x="16" y="5" width="8" height="7" rx="1" fill="#cbd5e1"/><circle cx="20" cy="14.5" r="1.4" fill="#22c55e"/>`;
      break;
    case "hx711":
      inner = `<rect x="2" y="3" width="24" height="14" rx="2" fill="#14532d" stroke="#4ade80"/><rect x="4" y="5" width="20" height="4" rx="1" fill="#cbd5e1"/><rect x="6" y="11" width="16" height="4" rx="1" fill="#090d14" stroke="#fbbf24"/>`;
      break;
    case "l298n":
      inner = `<rect x="2" y="3" width="24" height="14" rx="2" fill="#991b1b" stroke="#f87171"/><rect x="8" y="4" width="12" height="10" rx="1" fill="#0f172a" stroke="#64748b"/><rect x="3" y="6" width="4" height="8" fill="#1d4ed8"/><rect x="21" y="6" width="4" height="8" fill="#1d4ed8"/>`;
      break;
    case "mosfet_irf520":
      inner = `<rect x="2" y="3" width="24" height="14" rx="2" fill="#172554" stroke="#60a5fa"/><rect x="5" y="5" width="8" height="4" fill="#cbd5e1"/><rect x="5" y="9" width="8" height="6" fill="#090d14"/><rect x="15" y="5" width="9" height="10" rx="1" fill="#1d4ed8"/>`;
      break;
    case "rfid_rc522":
      inner = `<rect x="2" y="3" width="24" height="14" rx="2" fill="#1d4ed8" stroke="#60a5fa"/><rect x="5" y="5" width="18" height="10" rx="1.5" fill="none" stroke="#eab308" stroke-width="1.3"/><rect x="10" y="7.5" width="8" height="5" fill="#090d14"/>`;
      break;
    case "sdcard":
      inner = `<rect x="2" y="3" width="24" height="14" rx="2" fill="#1e3a8a" stroke="#60a5fa"/><rect x="6" y="5" width="16" height="10" rx="1.5" fill="#cbd5e1" stroke="#475569"/><rect x="10" y="7" width="8" height="6" fill="#0f172a"/>`;
      break;
    case "diode_1n4007":
      inner = `<line x1="1" y1="10" x2="27" y2="10" stroke="#cbd5e1" stroke-width="2"/><rect x="7" y="5" width="14" height="10" rx="2" fill="#090d14" stroke="#64748b"/><rect x="17" y="5" width="3" height="10" fill="#e2e8f0"/>`;
      break;
    case "transistor_2n2222":
      inner = `<path d="M8 14 A6 6 0 1 1 20 14 Z" fill="#090d14" stroke="#94a3b8" stroke-width="1.3"/><line x1="10" y1="14" x2="10" y2="19" stroke="#cbd5e1" stroke-width="1.5"/><line x1="14" y1="14" x2="14" y2="19" stroke="#cbd5e1" stroke-width="1.5"/><line x1="18" y1="14" x2="18" y2="19" stroke="#cbd5e1" stroke-width="1.5"/>`;
      break;
    case "logic_shifter":
      inner = `<rect x="3" y="3" width="22" height="14" rx="2" fill="#1d4ed8" stroke="#60a5fa"/><line x1="14" y1="3" x2="14" y2="17" stroke="#eab308" stroke-dasharray="2 1.5"/><text x="8.5" y="12.5" text-anchor="middle" fill="#f8fafc" font-size="6" font-family="monospace">3V</text><text x="19.5" y="12.5" text-anchor="middle" fill="#fde047" font-size="6" font-family="monospace">5V</text>`;
      break;
    case "rgb_led":
      inner = `<circle cx="14" cy="10" r="6.5" fill="#1e293b" stroke="#e2e8f0" stroke-width="1.2"/><circle cx="11.5" cy="9" r="2.2" fill="#ef4444"/><circle cx="16.5" cy="9" r="2.2" fill="#22c55e"/><circle cx="14" cy="12.8" r="2.2" fill="#38bdf8"/>`;
      break;
    case "thermistor_ntc":
      inner = `<line x1="1" y1="10" x2="27" y2="10" stroke="#cbd5e1" stroke-width="1.8"/><circle cx="14" cy="10" r="5.5" fill="#b45309" stroke="#f59e0b" stroke-width="1.3"/>`;
      break;
    case "hall_a3144":
      inner = `<rect x="4" y="3" width="20" height="14" rx="2" fill="#111827" stroke="#a78bfa"/><path d="M9 13 V7 H13 V13 M15 7 H19 V13" stroke="#38bdf8" stroke-width="1.4" fill="none"/>`;
      break;
    case "buzzer_passive":
      inner = `<circle cx="14" cy="10" r="7" fill="#090d14" stroke="#38bdf8" stroke-width="1.4"/><circle cx="14" cy="10" r="3" fill="#38bdf8"/>`;
      break;
    case "mq2_gas":
      inner = `<rect x="2" y="3" width="24" height="14" rx="2" fill="#172f66" stroke="#60a5fa"/><circle cx="14" cy="10" r="5.5" fill="#cbd5e1" stroke="#64748b" stroke-dasharray="1.5 1"/>`;
      break;
    case "flame_ir":
      inner = `<rect x="3" y="3" width="22" height="14" rx="2" fill="#172f66" stroke="#f97316"/><circle cx="14" cy="10" r="4.5" fill="#1e1b4b" stroke="#fb923c" stroke-width="1.3"/>`;
      break;
    case "rain_drop":
      inner = `<rect x="3" y="3" width="22" height="14" rx="2" fill="#111827" stroke="#eab308"/><path d="M6 6v8M10 6v8M14 6v8M18 6v8M22 6v8" stroke="#e5b842" stroke-width="1.2"/>`;
      break;
    case "ws2812_strip":
      inner = `<rect x="2" y="6" width="24" height="8" rx="2" fill="#0f172a" stroke="#64748b"/><circle cx="6" cy="10" r="1.8" fill="#ef4444"/><circle cx="11.3" cy="10" r="1.8" fill="#eab308"/><circle cx="16.6" cy="10" r="1.8" fill="#22c55e"/><circle cx="22" cy="10" r="1.8" fill="#38bdf8"/>`;
      break;
    case "esp_cam":
      inner = `<rect x="3" y="2" width="22" height="16" rx="2" fill="#0f172a" stroke="#64748b"/><circle cx="14" cy="10" r="5" fill="#020617" stroke="#38bdf8" stroke-width="1.4"/><circle cx="14" cy="10" r="2" fill="#1e3a8a"/><circle cx="21" cy="5.5" r="1.5" fill="#fef08a"/>`;
      break;
    case "optocoupler_pc817":
      inner = `<rect x="4" y="4" width="20" height="12" rx="2" fill="#090d14" stroke="#64748b"/><path d="M8 7l3 3-3 3M16 7v6M16 10l3-2.5M16 10l3 2.5" stroke="#38bdf8" stroke-width="1.2" fill="none"/>`;
      break;
    case "current_acs712":
      inner = `<rect x="2" y="3" width="24" height="14" rx="2" fill="#172f66" stroke="#38bdf8"/><rect x="16" y="5" width="8" height="10" rx="1" fill="#15803d" stroke="#4ade80"/><rect x="5" y="7" width="8" height="6" rx="1" fill="#090d14" stroke="#94a3b8"/>`;
      break;
    case "solenoid_lock":
      inner = `<rect x="3" y="4" width="16" height="12" rx="2" fill="#334155" stroke="#94a3b8"/><rect x="19" y="7.5" width="7" height="5" rx="1" fill="#e2e8f0" stroke="#475569"/>`;
      break;
    case "lora_sx1278":
      inner = `<rect x="3" y="4" width="18" height="12" rx="2" fill="#0f5132" stroke="#34d399"/><rect x="6" y="6" width="12" height="8" rx="1" fill="#cbd5e1"/><line x1="21" y1="10" x2="26" y2="10" stroke="#eab308" stroke-width="2.2"/>`;
      break;
    case "bus_bar":
      inner = `<rect x="2" y="4" width="24" height="12" rx="2" fill="#0f172a" stroke="#64748b"/><line x1="4" y1="7.5" x2="24" y2="7.5" stroke="#ef4444" stroke-width="2"/><line x1="4" y1="12.5" x2="24" y2="12.5" stroke="#38bdf8" stroke-width="2"/>`;
      break;
    case "pot_slide":
      inner = `<rect x="2" y="5" width="24" height="10" rx="2" fill="#1e293b" stroke="#94a3b8"/><line x1="5" y1="10" x2="23" y2="10" stroke="#020617" stroke-width="2.2"/><rect x="13" y="6" width="5" height="8" rx="1" fill="#f59e0b" stroke="#fef3c7" stroke-width="0.8"/>`;
      break;
    case "dip_switch4":
      inner = `<rect x="3" y="4" width="22" height="12" rx="2" fill="#dc2626" stroke="#fca5a5"/><rect x="6" y="6" width="3" height="5" fill="#f8fafc"/><rect x="10.5" y="9" width="3" height="5" fill="#f8fafc"/><rect x="15" y="6" width="3" height="5" fill="#f8fafc"/><rect x="19.5" y="9" width="3" height="5" fill="#f8fafc"/>`;
      break;
    case "oled_sh1106":
      inner = `<rect x="2" y="2" width="24" height="16" rx="2" fill="#0e2240" stroke="#22d3ee"/><rect x="4" y="4" width="20" height="12" rx="1" fill="#020617"/><line x1="6" y1="7" x2="20" y2="7" stroke="#22d3ee" stroke-width="1.3"/><line x1="6" y1="10" x2="18" y2="10" stroke="#67e8f9" stroke-width="1.2"/><line x1="6" y1="13" x2="22" y2="13" stroke="#a5f3fc" stroke-width="1.2"/>`;
      break;
    case "fan_pwm":
      inner = `<rect x="4" y="2" width="20" height="16" rx="3" fill="#1e293b" stroke="#64748b"/><circle cx="14" cy="10" r="6" fill="#020617" stroke="#38bdf8"/><path d="M14 5 L16 10 L14 15 L12 10 Z M9 10 L14 8 L19 10 L14 12 Z" fill="#94a3b8"/>`;
      break;
    case "bluetooth_hc05":
      inner = `<rect x="2" y="3" width="24" height="14" rx="2" fill="#1d4ed8" stroke="#60a5fa"/><rect x="5" y="5" width="11" height="10" rx="1" fill="#15803d" stroke="#86efac"/><path d="M19 6 L23 10 L19 14 M19 6 V14" stroke="#eab308" stroke-width="1.3" fill="none"/>`;
      break;
    case "stepper_tmc2209":
      inner = `<rect x="3" y="3" width="22" height="14" rx="2" fill="#0f172a" stroke="#38bdf8"/><rect x="8" y="5" width="12" height="10" rx="1" fill="#1d4ed8" stroke="#93c5fd"/><line x1="11" y1="5" x2="11" y2="15" stroke="#0f172a" stroke-width="1.2"/><line x1="17" y1="5" x2="17" y2="15" stroke="#0f172a" stroke-width="1.2"/>`;
      break;
    case "lidar_tfmini":
      inner = `<rect x="2" y="4" width="24" height="12" rx="2.5" fill="#111827" stroke="#f43f5e"/><circle cx="9.5" cy="10" r="3.6" fill="#020617" stroke="#fb7185" stroke-width="1.3"/><circle cx="18.5" cy="10" r="3.6" fill="#020617" stroke="#38bdf8" stroke-width="1.3"/>`;
      break;
    case "ina226_power":
      inner = `<rect x="2" y="3" width="24" height="14" rx="2" fill="#14532d" stroke="#4ade80"/><rect x="5" y="5" width="8" height="10" rx="1" fill="#111827" stroke="#eab308"/><rect x="15" y="6" width="8" height="8" rx="1" fill="#090d14" stroke="#34d399"/>`;
      break;
    case "dac_mcp4725":
      inner = `<rect x="3" y="3" width="22" height="14" rx="2" fill="#7f1d1d" stroke="#f87171"/><path d="M6 12 c2-6 4-6 6 0 s4 6 6 0 s3-4 4 0" fill="none" stroke="#fde047" stroke-width="1.4"/>`;
      break;
    case "ads1115_adc":
      inner = `<rect x="2" y="3" width="24" height="14" rx="2" fill="#1e3a8a" stroke="#60a5fa"/><rect x="8" y="6" width="12" height="8" rx="1" fill="#090d14" stroke="#38bdf8"/><text x="14" y="12" text-anchor="middle" fill="#38bdf8" font-size="5.5" font-family="monospace">16B</text>`;
      break;
    case "esc_bldc":
      inner = `<rect x="3" y="4" width="22" height="12" rx="2" fill="#090d14" stroke="#f59e0b" stroke-width="1.3"/><rect x="6" y="7" width="16" height="6" rx="1" fill="#1e293b"/><text x="14" y="12" text-anchor="middle" fill="#fbbf24" font-size="5.5" font-weight="700" font-family="monospace">30A</text>`;
      break;
    default:
      // Sensor / I2C PCB breakout icon
      inner = `<rect x="3" y="3" width="22" height="14" rx="2" fill="#172f66" stroke="#60a5fa"/><rect x="9" y="6" width="10" height="8" rx="1" fill="#090d14" stroke="#93c5fd"/><circle cx="6" cy="6" r="1.2" fill="#e5b842"/><circle cx="22" cy="6" r="1.2" fill="#e5b842"/>`;
      break;
  }
  return `<svg class="wb-part-thumb" viewBox="0 0 28 20" width="28" height="20" aria-hidden="true">${inner}</svg>`;
}

export function normalizeRotation(deg: unknown): 0 | 90 | 180 | 270 {
  const n = Number(deg);
  if (!Number.isFinite(n)) return 0;
  const norm = (((Math.round(n / 90) * 90) % 360) + 360) % 360;
  return (norm === 90 || norm === 180 || norm === 270 ? norm : 0) as 0 | 90 | 180 | 270;
}

export function getPinWorldPosition(part: WorkbenchPart, pinId: string): { x: number; y: number } | null {
  const pin = part.pins.find((pn) => pn.id === pinId);
  if (!pin) return null;
  const rot = normalizeRotation(part.rotation);
  const cx = part.w / 2;
  const cy = part.h / 2;
  const dx = pin.x - cx;
  const dy = pin.y - cy;
  let rx = dx;
  let ry = dy;
  if (rot === 90) {
    rx = -dy;
    ry = dx;
  } else if (rot === 180) {
    rx = -dx;
    ry = -dy;
  } else if (rot === 270) {
    rx = dy;
    ry = -dx;
  }
  return { x: part.x + cx + rx, y: part.y + cy + ry };
}

export interface SerializedDiagramPart {
  uid: string;
  type: PartType;
  label: string;
  x: number;
  y: number;
  rotation: 0 | 90 | 180 | 270;
  props: WorkbenchPart["props"];
}

export interface SerializedLabDiagram {
  version: number;
  editor: string;
  board: BoardType;
  parts: SerializedDiagramPart[];
  wires: Wire[];
}

export function serializeLabDiagram(
  board: BoardType,
  parts: WorkbenchPart[],
  wires: Wire[]
): SerializedLabDiagram {
  return {
    version: 1,
    editor: "ASTRO Circuit Lab",
    board,
    parts: parts.map((p) => ({
      uid: p.uid,
      type: p.type,
      label: p.label,
      x: p.x,
      y: p.y,
      rotation: p.uid === "mcu-board" || p.category === "MCU" ? 0 : normalizeRotation(p.rotation),
      props: { ...p.props },
    })),
    wires: wires.map((w) => ({ ...w })),
  };
}

const VALID_BOARD_TYPES = new Set<BoardType>(["esp32", "esp32s3", "uno", "nano", "mega", "teensy41", "pico", "stm32"]);

const VALID_DIAGRAM_PART_TYPES = new Set<string>([
  ...VALID_BOARD_TYPES,
  ...LAB_CATALOG.map((c) => c.type),
]);

export function parseLabDiagram(data: unknown): {
  board: BoardType;
  parts: WorkbenchPart[];
  wires: Wire[];
  skippedParts: number;
  skippedWires: number;
} {
  const obj = data as Record<string, unknown> | null;
  if (!obj || !Array.isArray(obj.parts) || !Array.isArray(obj.wires)) {
    throw new Error("Invalid diagram.json: missing parts/wires arrays");
  }
  if (obj.parts.length > 200 || obj.wires.length > 500) {
    throw new Error("Diagram exceeds safety limits (max 200 parts, 500 wires)");
  }
  const board: BoardType =
    typeof obj.board === "string" && VALID_BOARD_TYPES.has(obj.board as BoardType)
      ? (obj.board as BoardType)
      : "esp32";

  const parts: WorkbenchPart[] = [];
  const seenUids = new Set<string>();
  let skippedParts = 0;

  obj.parts.forEach((raw: any, i: number) => {
    if (!raw || typeof raw.type !== "string" || !VALID_DIAGRAM_PART_TYPES.has(raw.type)) {
      skippedParts++;
      return;
    }
    const x = Number.isFinite(Number(raw.x)) ? Number(raw.x) : 80;
    const y = Number.isFinite(Number(raw.y)) ? Number(raw.y) : 80;
    const built = createComponent(raw.type as PartType, x, y, i + 1);
    const uid = typeof raw.uid === "string" && raw.uid.trim() && !seenUids.has(raw.uid) ? raw.uid : built.uid;
    built.uid = uid;
    seenUids.add(uid);
    if (typeof raw.label === "string" && raw.label.trim()) built.label = raw.label.slice(0, 48);
    if (raw.props && typeof raw.props === "object") built.props = { ...built.props, ...raw.props };
    built.rotation = built.uid === "mcu-board" || built.category === "MCU" ? 0 : normalizeRotation(raw.rotation);
    parts.push(built);
  });

  if (!parts.some((p) => p.uid === "mcu-board")) {
    parts.unshift(createMcuBoard(board, 372, 56));
  }

  const partMap = new Map(parts.map((p) => [p.uid, p]));
  const wires: Wire[] = [];
  let skippedWires = 0;

  for (const raw of obj.wires as any[]) {
    if (!raw || typeof raw.fromUid !== "string" || typeof raw.toUid !== "string") {
      skippedWires++;
      continue;
    }
    const pA = partMap.get(raw.fromUid);
    const pB = partMap.get(raw.toUid);
    const pinA = pA?.pins.find((pn) => pn.id === raw.fromPin);
    const pinB = pB?.pins.find((pn) => pn.id === raw.toPin);
    if (!pinA || !pinB) {
      skippedWires++;
      continue;
    }
    wires.push({
      id: typeof raw.id === "string" && raw.id ? raw.id : `w-${Date.now()}-${wires.length}`,
      fromUid: raw.fromUid,
      fromPin: raw.fromPin,
      toUid: raw.toUid,
      toPin: raw.toPin,
      color: typeof raw.color === "string" && /^#[0-9a-fA-F]{3,8}$/.test(raw.color) ? raw.color : "#38bdf8",
    });
  }

  return { board, parts, wires, skippedParts, skippedWires };
}
