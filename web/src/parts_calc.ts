// ASTRO Hardware Engineering Calculators Pro, SMD/Resistor Color Decoder,
// 35-Chip Robotics I2C Address Registry & Stack BOM/Conflict Utilities.

export interface ResistorColorResult {
  ohms: number;
  formatted: string;
  tolerancePct: number;
  bands: string[];
}

export const RESISTOR_DIGIT_COLORS: { name: string; digit: number; hex: string }[] = [
  { name: "Black", digit: 0, hex: "#1e293b" },
  { name: "Brown", digit: 1, hex: "#92400e" },
  { name: "Red", digit: 2, hex: "#dc2626" },
  { name: "Orange", digit: 3, hex: "#f97316" },
  { name: "Yellow", digit: 4, hex: "#eab308" },
  { name: "Green", digit: 5, hex: "#16a34a" },
  { name: "Blue", digit: 6, hex: "#2563eb" },
  { name: "Violet", digit: 7, hex: "#7c3aed" },
  { name: "Grey", digit: 8, hex: "#64748b" },
  { name: "White", digit: 9, hex: "#f1f5f9" },
];

export const RESISTOR_MULT_COLORS: { name: string; mult: number; hex: string }[] = [
  { name: "Silver (0.01x)", mult: 0.01, hex: "#cbd5e1" },
  { name: "Gold (0.1x)", mult: 0.1, hex: "#d97706" },
  { name: "Black (1x)", mult: 1, hex: "#1e293b" },
  { name: "Brown (10x)", mult: 10, hex: "#92400e" },
  { name: "Red (100x)", mult: 100, hex: "#dc2626" },
  { name: "Orange (1k)", mult: 1_000, hex: "#f97316" },
  { name: "Yellow (10k)", mult: 10_000, hex: "#eab308" },
  { name: "Green (100k)", mult: 100_000, hex: "#16a34a" },
  { name: "Blue (1M)", mult: 1_000_000, hex: "#2563eb" },
];

export function formatOhms(ohms: number): string {
  if (!Number.isFinite(ohms) || ohms < 0) return "0 Ω";
  if (ohms >= 1_000_000) return `${+(ohms / 1_000_000).toFixed(3)} MΩ`;
  if (ohms >= 1_000) return `${+(ohms / 1_000).toFixed(3)} kΩ`;
  return `${+ohms.toFixed(2)} Ω`;
}

/**
 * Decodes a 4-band resistor color code (digit1, digit2, multiplier, tolerance%).
 */
export function decode4BandResistor(d1: number, d2: number, mult: number, tolPct = 5): ResistorColorResult {
  const safeD1 = Math.max(0, Math.min(9, Math.floor(d1)));
  const safeD2 = Math.max(0, Math.min(9, Math.floor(d2)));
  const ohms = (safeD1 * 10 + safeD2) * Math.max(0.01, mult);
  const c1 = RESISTOR_DIGIT_COLORS[safeD1]?.hex || "#92400e";
  const c2 = RESISTOR_DIGIT_COLORS[safeD2]?.hex || "#1e293b";
  const cm = RESISTOR_MULT_COLORS.find((m) => m.mult === mult)?.hex || "#dc2626";
  const ct = tolPct <= 1 ? "#92400e" : tolPct <= 2 ? "#dc2626" : "#d97706";
  return {
    ohms,
    formatted: `${formatOhms(ohms)} ±${tolPct}%`,
    tolerancePct: tolPct,
    bands: [c1, c2, cm, ct],
  };
}

/**
 * Decodes standard 3-digit ("472" = 4.7k), 4-digit ("1001" = 1k), and R-notation ("4R7" = 4.7 Ω, "R22" = 0.22 Ω) SMD resistor codes.
 */
export function decodeSmdResistorCode(raw: string): { ok: true; ohms: number; formatted: string } | { ok: false; error: string } {
  const s = raw.trim().toUpperCase();
  if (!s) return { ok: false, error: "Enter SMD code (e.g. 472, 1001, 4R7)" };

  if (s.includes("R")) {
    const m = s.match(/^(\d*)R(\d+)$/);
    if (!m) return { ok: false, error: `Invalid R-code "${s}"` };
    const val = parseFloat(`${m[1] || "0"}.${m[2]}`);
    return { ok: true, ohms: val, formatted: formatOhms(val) };
  }
  if (/^\d{3}$/.test(s)) {
    const base = parseInt(s.slice(0, 2), 10);
    const exp = parseInt(s[2], 10);
    const val = base * Math.pow(10, exp);
    return { ok: true, ohms: val, formatted: formatOhms(val) };
  }
  if (/^\d{4}$/.test(s)) {
    const base = parseInt(s.slice(0, 3), 10);
    const exp = parseInt(s[3], 10);
    const val = base * Math.pow(10, exp);
    return { ok: true, ohms: val, formatted: formatOhms(val) };
  }
  return { ok: false, error: `Unsupported SMD code "${s}" (use 3-digit, 4-digit, or R-notation)` };
}

export interface RcFilterResult {
  cutoffHz: number;
  tauMs: number;
  pt1AlphaAt1kHz: number;
  cppSnippet: string;
}

/**
 * Computes RC Low-Pass / High-Pass cutoff frequency (Hz), time constant (ms),
 * and discrete PT1 filter alpha for 1 kHz control loops.
 */
export function computeRcFilter(rOhms: number, cMicroFarads: number, sampleHz = 1000): RcFilterResult {
  const r = Math.max(0.1, rOhms);
  const cF = Math.max(1e-12, cMicroFarads * 1e-6);
  const tauSec = r * cF;
  const cutoffHz = 1 / (2 * Math.PI * tauSec);
  const dt = 1 / Math.max(1, sampleHz);
  const pt1AlphaAt1kHz = dt / (tauSec + dt);
  return {
    cutoffHz,
    tauMs: tauSec * 1000,
    pt1AlphaAt1kHz,
    cppSnippet: `// PT1 Low-Pass (fc=${cutoffHz.toFixed(1)} Hz @ ${sampleHz} Hz)\nconstexpr float LPF_ALPHA = ${pt1AlphaAt1kHz.toFixed(4)}f;\nfiltered += LPF_ALPHA * (raw - filtered);`,
  };
}

export interface PcbTraceWidthResult {
  extWidthMm: number;
  extWidthMil: number;
  intWidthMm: number;
  intWidthMil: number;
  resistanceOhmPerM: number;
}

/**
 * IPC-2221 PCB Trace Width Calculator for external and internal copper layers.
 */
export function computePcbTraceWidth(currentAmps: number, copperOz = 1, tempRiseC = 10): PcbTraceWidthResult {
  const I = Math.max(0.01, currentAmps);
  const dT = Math.max(1, tempRiseC);
  const thicknessMil = Math.max(0.5, copperOz) * 1.378;
  // IPC-2221: Area (mil^2) = (I / (k * dT^0.44))^(1 / 0.725)
  const areaExt = Math.pow(I / (0.048 * Math.pow(dT, 0.44)), 1 / 0.725);
  const areaInt = Math.pow(I / (0.024 * Math.pow(dT, 0.44)), 1 / 0.725);
  const extWidthMil = areaExt / thicknessMil;
  const intWidthMil = areaInt / thicknessMil;
  const extWidthMm = extWidthMil * 0.0254;
  const intWidthMm = intWidthMil * 0.0254;
  // Copper resistivity ~1.72e-8 ohm*m; area in m^2 = areaExt * (2.54e-5)^2
  const areaM2 = Math.max(1e-12, areaExt * 6.4516e-10);
  const resistanceOhmPerM = 1.72e-8 / areaM2;
  return { extWidthMm, extWidthMil, intWidthMm, intWidthMil, resistanceOhmPerM };
}

export interface MosfetThermalResult {
  powerWatts: number;
  junctionTempC: number;
  status: "safe" | "heatsink" | "critical";
  advice: string;
}

/**
 * Computes conduction power loss (I^2 * Rds_on) and steady-state junction temperature for a power MOSFET.
 */
export function computeMosfetThermal(
  loadAmps: number,
  rdsOnMilliOhm: number,
  rThetaJaCPerW = 62,
  ambientC = 25
): MosfetThermalResult {
  const I = Math.max(0, loadAmps);
  const rOhm = Math.max(0.0001, rdsOnMilliOhm / 1000);
  const powerWatts = I * I * rOhm;
  const junctionTempC = ambientC + powerWatts * Math.max(1, rThetaJaCPerW);
  if (junctionTempC >= 125) {
    return {
      powerWatts,
      junctionTempC,
      status: "critical",
      advice: "Over-temp! Add a heatsink, lower Rds(on), or parallel MOSFETs.",
    };
  }
  if (junctionTempC >= 80) {
    return {
      powerWatts,
      junctionTempC,
      status: "heatsink",
      advice: "Runs warm — add a small TO-220 heatsink or copper pour.",
    };
  }
  return {
    powerWatts,
    junctionTempC,
    status: "safe",
    advice: "Safe without heatsink at steady state.",
  };
}

export interface DiffDriveKinematicsResult {
  linearMps: number;
  angularRadPerSec: number;
  turnRadiusM: number | null;
  mmPerTick: number;
}

/**
 * Differential-Drive Robotics Kinematics & Encoder Resolution Calculator.
 */
export function computeDiffDriveKinematics(
  wheelDiaMm: number,
  trackWidthMm: number,
  leftRpm: number,
  rightRpm: number,
  encoderPpr = 600
): DiffDriveKinematicsResult {
  const circM = Math.PI * (Math.max(1, wheelDiaMm) / 1000);
  const trackM = Math.max(0.01, trackWidthMm / 1000);
  const vL = (leftRpm / 60) * circM;
  const vR = (rightRpm / 60) * circM;
  const linearMps = (vL + vR) / 2;
  const angularRadPerSec = (vR - vL) / trackM;
  const turnRadiusM = Math.abs(angularRadPerSec) > 1e-4 ? linearMps / angularRadPerSec : null;
  const mmPerTick = (Math.PI * Math.max(1, wheelDiaMm)) / Math.max(1, encoderPpr);
  return { linearMps, angularRadPerSec, turnRadiusM, mmPerTick };
}

export interface SolarOffGridResult {
  dailyWh: number;
  recommendedPanelW: number;
  recommendedBatteryMah: number;
}

/**
 * Off-Grid IoT / Field Robotics Solar Panel & Battery Sizing Calculator.
 */
export function computeSolarOffGridSizing(
  avgLoadMa: number,
  systemVoltageV: number,
  peakSunHoursPerDay = 4,
  autonomyDays = 3
): SolarOffGridResult {
  const v = Math.max(1, systemVoltageV);
  const dailyWh = (Math.max(0, avgLoadMa) / 1000) * v * 24;
  // 1.35x derating factor for MPPT/charging/dust losses
  const recommendedPanelW = (dailyWh / Math.max(0.5, peakSunHoursPerDay)) * 1.35;
  // 80% usable DoD for LiFePO4 / LiPo
  const neededWh = (dailyWh * Math.max(1, autonomyDays)) / 0.8;
  const recommendedBatteryMah = (neededWh / v) * 1000;
  return { dailyWh, recommendedPanelW, recommendedBatteryMah };
}

export interface AdcQuantizationResult {
  steps: number;
  lsbMv: number;
  inputLsbMv: number;
  maxMeasurableV: number;
}

/**
 * ADC Resolution, LSB Step Size & Scaled Voltage Divider Quantization Calculator.
 */
export function computeAdcQuantization(vRefV: number, bits: number, dividerGain = 1): AdcQuantizationResult {
  const safeBits = Math.max(6, Math.min(24, Math.round(bits)));
  const steps = Math.pow(2, safeBits);
  const vRef = Math.max(0.1, vRefV);
  const gain = Math.max(0.01, dividerGain);
  const lsbMv = (vRef * 1000) / steps;
  return {
    steps,
    lsbMv,
    inputLsbMv: lsbMv * gain,
    maxMeasurableV: vRef * gain,
  };
}

export interface LdoVsBuckResult {
  ldoEfficiencyPct: number;
  ldoHeatWatts: number;
  buckHeatWatts: number;
  batterySavingsPct: number;
  recommendBuck: boolean;
}

/**
 * Compares Linear LDO (e.g. AMS1117) vs Switching Buck Converter heat dissipation and efficiency.
 */
export function computeLdoVsBuck(vinV: number, voutV: number, loadMa: number, buckEffPct = 88): LdoVsBuckResult {
  const vin = Math.max(0.1, vinV);
  const vout = Math.max(0.1, Math.min(vin, voutV));
  const iA = Math.max(0, loadMa) / 1000;
  const pOut = vout * iA;
  const ldoHeatWatts = (vin - vout) * iA;
  const ldoEfficiencyPct = (vout / vin) * 100;
  const buckEff = Math.max(0.5, Math.min(0.98, buckEffPct / 100));
  const pInBuck = pOut / buckEff;
  const buckHeatWatts = Math.max(0, pInBuck - pOut);
  const pInLdo = vin * iA;
  const batterySavingsPct = pInLdo > 0 ? Math.max(0, ((pInLdo - pInBuck) / pInLdo) * 100) : 0;
  return {
    ldoEfficiencyPct,
    ldoHeatWatts,
    buckHeatWatts,
    batterySavingsPct,
    recommendBuck: ldoHeatWatts >= 0.75 || ldoEfficiencyPct < 55,
  };
}

export interface I2cRegistryDevice {
  addr: number;
  hex: string;
  altHex?: string;
  chip: string;
  category: "IMU" | "SENSOR" | "DISPLAY" | "POWER" | "IO" | "RTC" | "MEMORY";
  voltage: string;
  notes: string;
}

/**
 * Curated 32-device Robotics & Embedded 7-bit I2C Address Registry (0x08–0x77).
 */
export const I2C_ADDRESS_REGISTRY: I2cRegistryDevice[] = [
  { addr: 0x0d, hex: "0x0D", chip: "QMC5883L", category: "IMU", voltage: "3.3V", notes: "3-axis magnetometer compass" },
  { addr: 0x1e, hex: "0x1E", chip: "HMC5883L / LSM303", category: "IMU", voltage: "3.3V", notes: "3-axis digital compass" },
  { addr: 0x20, hex: "0x20", altHex: "0x20–0x27", chip: "PCF8574 / MCP23017", category: "IO", voltage: "3.3–5V", notes: "8/16-bit I2C GPIO expander & LCD backpack" },
  { addr: 0x23, hex: "0x23", altHex: "0x5C", chip: "BH1750", category: "SENSOR", voltage: "3.3V", notes: "Digital ambient light sensor (lux)" },
  { addr: 0x27, hex: "0x27", altHex: "0x3F", chip: "LCD 16x2 / 20x4 I2C", category: "DISPLAY", voltage: "5V", notes: "PCF8574T HD44780 LCD backpack" },
  { addr: 0x28, hex: "0x28", altHex: "0x29", chip: "BNO055", category: "IMU", voltage: "3.3–5V", notes: "9-DoF absolute orientation IMU" },
  { addr: 0x29, hex: "0x29", chip: "VL53L0X / VL53L1X / TSL2591", category: "SENSOR", voltage: "2.8–5V", notes: "Laser Time-of-Flight distance (use XSHUT for multi)" },
  { addr: 0x36, hex: "0x36", chip: "AS5600 / MAX17048", category: "SENSOR", voltage: "3.3–5V", notes: "12-bit magnetic rotary encoder / LiPo fuel gauge" },
  { addr: 0x38, hex: "0x38", chip: "AHT20 / AHT10", category: "SENSOR", voltage: "3.3V", notes: "Temp & humidity sensor (fixed address)" },
  { addr: 0x3c, hex: "0x3C", altHex: "0x3D", chip: "SSD1306 / SH1106 OLED", category: "DISPLAY", voltage: "3.3–5V", notes: "128x64 monochrome OLED display" },
  { addr: 0x40, hex: "0x40", altHex: "0x40–0x4F", chip: "INA219 / PCA9685 / SHT21", category: "POWER", voltage: "3.3–5V", notes: "Current monitor OR 16-ch PWM servo driver (watch collision!)" },
  { addr: 0x41, hex: "0x41", altHex: "0x40–0x4F", chip: "INA226", category: "POWER", voltage: "3.3–5V", notes: "36V bidirectional high-side power monitor" },
  { addr: 0x44, hex: "0x44", altHex: "0x45", chip: "SHT31 / SHT40", category: "SENSOR", voltage: "3.3–5V", notes: "Precision industrial temp & humidity" },
  { addr: 0x48, hex: "0x48", altHex: "0x48–0x4B", chip: "ADS1115 / TMP102 / LM75", category: "IO", voltage: "3.3–5V", notes: "16-bit 4-channel I2C ADC" },
  { addr: 0x4a, hex: "0x4A", altHex: "0x4B", chip: "BNO085 / BNO080", category: "IMU", voltage: "3.3V", notes: "9-DoF SH-2 quaternion sensor fusion IMU" },
  { addr: 0x50, hex: "0x50", altHex: "0x50–0x57", chip: "AT24C32 / AT24C256", category: "MEMORY", voltage: "3.3–5V", notes: "I2C EEPROM (often bundled on DS3231 boards at 0x57)" },
  { addr: 0x53, hex: "0x53", altHex: "0x1D", chip: "ADXL345", category: "IMU", voltage: "3.3V", notes: "3-axis high-G accelerometer" },
  { addr: 0x57, hex: "0x57", chip: "MAX30102 / AT24C32", category: "SENSOR", voltage: "3.3V", notes: "Pulse oximeter OR DS3231 onboard EEPROM" },
  { addr: 0x5a, hex: "0x5A", chip: "MLX90614 / MPR121 / CCS811", category: "SENSOR", voltage: "3.3V", notes: "IR non-contact thermometer / capacitive touch" },
  { addr: 0x60, hex: "0x60", altHex: "0x61", chip: "MCP4725 / SI5351 / VEML6070", category: "IO", voltage: "3.3–5V", notes: "12-bit I2C DAC" },
  { addr: 0x68, hex: "0x68", altHex: "0x69", chip: "MPU6050 / ICM-20948 / DS3231", category: "IMU", voltage: "3.3–5V", notes: "6/9-DoF IMU OR DS3231 RTC (pull MPU AD0 HIGH for 0x69!)" },
  { addr: 0x69, hex: "0x69", chip: "MPU6050 (AD0=HIGH) / BMI160", category: "IMU", voltage: "3.3V", notes: "Alternate IMU address to avoid DS3231 0x68 conflict" },
  { addr: 0x6a, hex: "0x6A", altHex: "0x6B", chip: "LSM6DS3 / LSM6DSOX", category: "IMU", voltage: "3.3V", notes: "Low-noise 6-DoF IMU with ML core" },
  { addr: 0x70, hex: "0x70", altHex: "0x70–0x77", chip: "TCA9548A / HT16K33", category: "IO", voltage: "3.3–5V", notes: "8-channel I2C multiplexer (solves fixed-address collisions)" },
  { addr: 0x76, hex: "0x76", altHex: "0x77", chip: "BME280 / BMP280 / MS5611", category: "SENSOR", voltage: "3.3V", notes: "Barometric pressure, temp & humidity" },
  { addr: 0x77, hex: "0x77", chip: "BMP180 / BME680 / BME280 (SDO=H)", category: "SENSOR", voltage: "3.3V", notes: "VOC gas & barometric altitude sensor" },
];

export function lookupI2cRegistry(query: string): I2cRegistryDevice[] {
  const q = query.trim().toLowerCase();
  if (!q) return I2C_ADDRESS_REGISTRY;
  return I2C_ADDRESS_REGISTRY.filter(
    (d) =>
      d.hex.toLowerCase().includes(q) ||
      (d.altHex && d.altHex.toLowerCase().includes(q)) ||
      d.chip.toLowerCase().includes(q) ||
      d.category.toLowerCase().includes(q) ||
      d.notes.toLowerCase().includes(q)
  );
}

// === PARTS STUDIO PRO v2: 6 ADDITIONAL EMBEDDED ENGINEERING CALCULATORS ===

export interface Timer555Result {
  freqHz: number;
  periodMs: number;
  dutyPct: number;
  tHighMs: number;
  tLowMs: number;
}

/** 555 Timer Astable mode frequency, period, high/low pulse times & duty cycle. */
export function compute555Astable(r1Ohms: number, r2Ohms: number, cMicroFarads: number): Timer555Result {
  const r1 = Math.max(100, Number.isFinite(r1Ohms) ? r1Ohms : 1000);
  const r2 = Math.max(100, Number.isFinite(r2Ohms) ? r2Ohms : 10000);
  const cF = Math.max(1e-12, (Number.isFinite(cMicroFarads) ? cMicroFarads : 1) * 1e-6);
  const ln2 = Math.LN2;
  const tHighSec = ln2 * (r1 + r2) * cF;
  const tLowSec = ln2 * r2 * cF;
  const periodSec = tHighSec + tLowSec;
  const freqHz = 1 / Math.max(periodSec, 1e-12);
  const dutyPct = (tHighSec / Math.max(periodSec, 1e-12)) * 100;
  return {
    freqHz,
    periodMs: periodSec * 1000,
    dutyPct,
    tHighMs: tHighSec * 1000,
    tLowMs: tLowSec * 1000,
  };
}

export interface BuckInductorResult {
  dutyCycle: number;
  inductanceUh: number;
  rippleAmps: number;
  peakInductorAmps: number;
}

/** Synchronous/Asynchronous Buck Converter minimum inductance (µH) & peak inductor current. */
export function computeBuckInductor(
  vinV: number,
  voutV: number,
  ioutA: number,
  fswKhz = 500,
  ripplePct = 30
): BuckInductorResult {
  const vin = Math.max(1, Number.isFinite(vinV) ? vinV : 12);
  const vout = Math.max(0.5, Math.min(vin * 0.95, Number.isFinite(voutV) ? voutV : 5));
  const iout = Math.max(0.05, Number.isFinite(ioutA) ? ioutA : 2);
  const fswHz = Math.max(20_000, (Number.isFinite(fswKhz) ? fswKhz : 500) * 1000);
  const rFrac = Math.max(0.1, Math.min(0.6, (Number.isFinite(ripplePct) ? ripplePct : 30) / 100));
  const dutyCycle = vout / vin;
  const rippleAmps = iout * rFrac;
  const inductanceH = ((vin - vout) * dutyCycle) / (fswHz * rippleAmps);
  const peakInductorAmps = iout + rippleAmps / 2;
  return {
    dutyCycle,
    inductanceUh: inductanceH * 1e6,
    rippleAmps,
    peakInductorAmps,
  };
}

export interface UartBaudErrorResult {
  divisor: number;
  actualBaud: number;
  errorPct: number;
  safe: boolean;
}

/** Computes hardware UART integer prescaler (16x oversampling) actual baud rate & framing error %. */
export function computeUartBaudError(fCpuMhz: number, targetBaud: number, oversample = 16): UartBaudErrorResult {
  const fCpuHz = Math.max(1_000_000, (Number.isFinite(fCpuMhz) ? fCpuMhz : 16) * 1_000_000);
  const target = Math.max(300, Number.isFinite(targetBaud) ? targetBaud : 115200);
  const os = Math.max(8, oversample);
  const divisor = Math.max(1, Math.round(fCpuHz / (os * target)));
  const actualBaud = fCpuHz / (os * divisor);
  const errorPct = ((actualBaud - target) / target) * 100;
  return {
    divisor,
    actualBaud,
    errorPct,
    safe: Math.abs(errorPct) <= 2.0,
  };
}

export interface SpiTransferResult {
  spiClockMhz: number;
  transferUs: number;
  maxFramesPerSec: number;
}

/** Computes SPI bus clock, payload transfer time (µs), and theoretical max display/sensor frame rate. */
export function computeSpiTransfer(busClockMhz: number, divider: number, payloadBytes: number): SpiTransferResult {
  const bus = Math.max(1, Number.isFinite(busClockMhz) ? busClockMhz : 80);
  const div = Math.max(1, Number.isFinite(divider) ? divider : 4);
  const bytes = Math.max(1, Math.round(Number.isFinite(payloadBytes) ? payloadBytes : 1024));
  const spiClockMhz = bus / div;
  const totalBits = bytes * 8;
  const transferUs = totalBits / Math.max(spiClockMhz, 0.001);
  const maxFramesPerSec = 1_000_000 / Math.max(transferUs, 0.01);
  return { spiClockMhz, transferUs, maxFramesPerSec };
}

export interface DecouplingCapResult {
  minCapUf: number;
  recommendedStandardUf: number;
  advice: string;
}

/** Computes bulk holdup / decoupling capacitance (C = I * dt / dV) for transient load steps (Wi-Fi TX, servo surge). */
export function computeDecouplingCap(loadStepMa: number, allowedDroopV: number, pulseMs: number): DecouplingCapResult {
  const iA = Math.max(0.001, (Number.isFinite(loadStepMa) ? loadStepMa : 300) / 1000);
  const dV = Math.max(0.01, Number.isFinite(allowedDroopV) ? allowedDroopV : 0.15);
  const dtSec = Math.max(0.00001, (Number.isFinite(pulseMs) ? pulseMs : 0.5) / 1000);
  const minCapUf = ((iA * dtSec) / dV) * 1e6;
  const stdCaps = [1, 2.2, 4.7, 10, 22, 47, 100, 220, 470, 1000, 2200, 4700];
  const recommendedStandardUf = stdCaps.find((c) => c >= minCapUf) ?? Math.ceil(minCapUf / 1000) * 1000;
  const advice =
    recommendedStandardUf <= 22
      ? "Use low-ESR X7R ceramic (0805/1206) close to VCC pin."
      : recommendedStandardUf <= 470
      ? "Pair 100nF ceramic + low-ESR electrolytic/tantalum bulk cap."
      : "High surge: use low-ESR electrolytic bank + dedicated buck rail.";
  return { minCapUf, recommendedStandardUf, advice };
}

export interface NtcThermistorResult {
  tempC: number;
  tempF: number;
  cppSnippet: string;
}

/** Computes temperature (°C / °F) from NTC thermistor resistance using Beta equation (25°C ref). */
export function computeNtcThermistor(rMeasuredOhm: number, r25Ohm = 10000, betaK = 3950): NtcThermistorResult {
  const r = Math.max(1, Number.isFinite(rMeasuredOhm) ? rMeasuredOhm : 10000);
  const r0 = Math.max(10, Number.isFinite(r25Ohm) ? r25Ohm : 10000);
  const beta = Math.max(500, Number.isFinite(betaK) ? betaK : 3950);
  const invT = 1 / 298.15 + Math.log(r / r0) / beta;
  const tempC = 1 / invT - 273.15;
  const tempF = tempC * 1.8 + 32;
  const cppSnippet = `// NTC Beta Equation (R25=${r0} Ohm, B=${beta}K)\nfloat ntcTempC(float rOhm) {\n  float invT = (1.0f / 298.15f) + logf(rOhm / ${r0}.0f) / ${beta}.0f;\n  return (1.0f / invT) - 273.15f;\n}`;
  return { tempC, tempF, cppSnippet };
}

export interface I2cConflictCheckResult {
  resolved: { token: string; hex: string; chip: string }[];
  collisions: { hex: string; tokens: string[]; fixHint: string }[];
  unresolved: string[];
}

/** Parses a comma/space list of I2C hex addresses or chip names and reports exact bus collisions. */
export function checkI2cAddressList(input: string): I2cConflictCheckResult {
  const tokens = input
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const resolved: { token: string; hex: string; chip: string }[] = [];
  const unresolved: string[] = [];

  for (const tok of tokens) {
    const hexMatch = tok.match(/^0x([0-9a-f]{1,2})$/i);
    if (hexMatch) {
      const addr = parseInt(hexMatch[1], 16);
      const hex = "0x" + addr.toString(16).toUpperCase().padStart(2, "0");
      const reg = I2C_ADDRESS_REGISTRY.find((d) => d.addr === addr);
      resolved.push({ token: tok, hex, chip: reg ? reg.chip : "Custom Device" });
      continue;
    }
    const q = tok.toLowerCase();
    const match = I2C_ADDRESS_REGISTRY.find((d) => d.chip.toLowerCase().includes(q));
    if (match) {
      resolved.push({ token: tok, hex: match.hex, chip: match.chip });
    } else {
      unresolved.push(tok);
    }
  }

  const byHex = new Map<string, { token: string; chip: string }[]>();
  for (const r of resolved) {
    const arr = byHex.get(r.hex) || [];
    arr.push({ token: r.token, chip: r.chip });
    byHex.set(r.hex, arr);
  }

  const collisions: { hex: string; tokens: string[]; fixHint: string }[] = [];
  for (const [hex, list] of byHex.entries()) {
    if (list.length > 1) {
      const reg = I2C_ADDRESS_REGISTRY.find((d) => d.hex === hex);
      const fixHint = reg?.altHex
        ? `Shift one device to alt range ${reg.altHex} (via AD0/SDO/A0 jumper) or use TCA9548A MUX.`
        : "Fixed address — isolate behind a TCA9548A 8-ch I2C multiplexer (0x70) or secondary Wire1 bus.";
      collisions.push({
        hex,
        tokens: list.map((x) => `${x.token} (${x.chip})`),
        fixHint,
      });
    }
  }

  return { resolved, collisions, unresolved };
}

// === MULTI-BOARD MCU PINOUT & BOOT-SAFETY DATABASE ===

export type PinSafetyTag = "SAFE" | "STRAPPING" | "INPUT_ONLY" | "FLASH_FATAL" | "ADC2_WIFI" | "5V_TOLERANT";

export interface McuPinSpec {
  pin: string;
  buses: string[];
  adc: string;
  pwm: boolean;
  safety: PinSafetyTag;
  notes: string;
}

export interface McuBoardPinout {
  id: "esp32" | "esp32s3" | "uno" | "pico" | "teensy41" | "stm32";
  name: string;
  mcu: string;
  logicV: string;
  maxPinMa: string;
  summary: string;
  pins: McuPinSpec[];
}

export const MCU_PINOUT_DB: McuBoardPinout[] = [
  {
    id: "esp32",
    name: "ESP32 DevKit v1 (WROOM-32)",
    mcu: "Xtensa LX6 Dual-Core 240 MHz",
    logicV: "3.3V (NOT 5V tolerant)",
    maxPinMa: "12 mA rec / 40 mA abs",
    summary: "Avoid GPIO 6-11 (SPI Flash), keep ADC2 free when Wi-Fi is active, and respect boot strapping pins.",
    pins: [
      { pin: "GPIO 0", buses: ["BOOT", "ADC2"], adc: "ADC2_1", pwm: true, safety: "STRAPPING", notes: "Must be HIGH at boot (LOW enters flash mode)" },
      { pin: "GPIO 1 / 3", buses: ["UART0 TX/RX"], adc: "None", pwm: true, safety: "STRAPPING", notes: "USB Serial Monitor TX/RX — avoid for general I/O" },
      { pin: "GPIO 2", buses: ["LED", "ADC2"], adc: "ADC2_2", pwm: true, safety: "STRAPPING", notes: "Must be floating/LOW during flashing" },
      { pin: "GPIO 4", buses: ["GPIO", "ADC2"], adc: "ADC2_0", pwm: true, safety: "ADC2_WIFI", notes: "General I/O; ADC2 unavailable while Wi-Fi is on" },
      { pin: "GPIO 5", buses: ["VSPI CS"], adc: "None", pwm: true, safety: "STRAPPING", notes: "Default SPI CS; outputs PWM pulse at boot" },
      { pin: "GPIO 6-11", buses: ["SPI FLASH"], adc: "None", pwm: false, safety: "FLASH_FATAL", notes: "DO NOT USE — wired to internal QSPI flash (instant crash)" },
      { pin: "GPIO 12", buses: ["HSPI MISO", "ADC2"], adc: "ADC2_5", pwm: true, safety: "STRAPPING", notes: "Boot fails if pulled HIGH (sets flash voltage to 1.8V)" },
      { pin: "GPIO 13", buses: ["HSPI MOSI", "ADC2"], adc: "ADC2_4", pwm: true, safety: "SAFE", notes: "Safe GPIO / PWM / HSPI MOSI" },
      { pin: "GPIO 14", buses: ["HSPI SCK", "ADC2"], adc: "ADC2_6", pwm: true, safety: "SAFE", notes: "Safe GPIO / PWM (brief PWM glitch at boot)" },
      { pin: "GPIO 16 / 17", buses: ["UART2 RX/TX"], adc: "None", pwm: true, safety: "SAFE", notes: "Best hardware UART2 for GPS / LiDAR / RS-485" },
      { pin: "GPIO 18 / 19 / 23", buses: ["VSPI SCK/MISO/MOSI"], adc: "None", pwm: true, safety: "SAFE", notes: "Default hardware VSPI bus (up to 40 MHz)" },
      { pin: "GPIO 21 / 22", buses: ["I2C SDA/SCL"], adc: "None", pwm: true, safety: "SAFE", notes: "Default hardware I2C0 (Wire.begin(21, 22))" },
      { pin: "GPIO 25 / 26", buses: ["DAC1/2", "GPIO"], adc: "ADC2_8/9", pwm: true, safety: "SAFE", notes: "True 8-bit analog DAC outputs + safe motor PWM" },
      { pin: "GPIO 27", buses: ["GPIO", "ADC2"], adc: "ADC2_7", pwm: true, safety: "SAFE", notes: "Clean general purpose I/O & PWM" },
      { pin: "GPIO 32 / 33", buses: ["GPIO", "ADC1"], adc: "ADC1_4/5", pwm: true, safety: "SAFE", notes: "Best Wi-Fi-safe ADC1 + full output/PWM capability" },
      { pin: "GPIO 34 / 35", buses: ["ADC1"], adc: "ADC1_6/7", pwm: false, safety: "INPUT_ONLY", notes: "Input-only! No internal pull-up/down; ideal for battery ADC" },
      { pin: "GPIO 36 / 39", buses: ["ADC1 (VP/VN)"], adc: "ADC1_0/3", pwm: false, safety: "INPUT_ONLY", notes: "Input-only! No internal pull-up/down; ideal for analog sensors" },
    ],
  },
  {
    id: "esp32s3",
    name: "ESP32-S3 DevKitC-1",
    mcu: "Xtensa LX7 Dual-Core 240 MHz + AI SIMD",
    logicV: "3.3V (Native USB-CDC)",
    maxPinMa: "20 mA rec / 40 mA abs",
    summary: "Full GPIO matrix allows routing I2C/SPI/UART/TWAI to almost any safe pin. Avoid GPIO 19/20 if using native USB.",
    pins: [
      { pin: "GPIO 0", buses: ["BOOT"], adc: "None", pwm: true, safety: "STRAPPING", notes: "Boot mode strap pin" },
      { pin: "GPIO 1-10", buses: ["ADC1", "GPIO", "SPI"], adc: "ADC1_0-9", pwm: true, safety: "SAFE", notes: "Clean Wi-Fi-safe ADC1 + general PWM/I2C/SPI" },
      { pin: "GPIO 8 / 9", buses: ["I2C SDA/SCL"], adc: "ADC1_7/8", pwm: true, safety: "SAFE", notes: "Common default I2C pins on S3 dev boards" },
      { pin: "GPIO 11-14", buses: ["FSPI MOSI/SCK/MISO/CS"], adc: "ADC2", pwm: true, safety: "SAFE", notes: "High-speed SPI bus; ADC2 conflicts with Wi-Fi" },
      { pin: "GPIO 19 / 20", buses: ["USB D-/D+"], adc: "ADC2", pwm: false, safety: "STRAPPING", notes: "Dedicated Native USB-CDC/JTAG — do not reuse if USB active" },
      { pin: "GPIO 35-37", buses: ["OCTAL PSRAM"], adc: "None", pwm: false, safety: "FLASH_FATAL", notes: "Reserved on Octal-PSRAM N16R8 boards — do not connect" },
      { pin: "GPIO 43 / 44", buses: ["UART0 TX/RX"], adc: "None", pwm: true, safety: "SAFE", notes: "Hardware UART0 console" },
      { pin: "GPIO 45 / 46", buses: ["STRAP"], adc: "None", pwm: true, safety: "STRAPPING", notes: "VDD_SPI & ROM log strapping pins" },
    ],
  },
  {
    id: "uno",
    name: "Arduino Uno / Nano (ATmega328P)",
    mcu: "AVR 8-bit 16 MHz (2 KB RAM)",
    logicV: "5V Logic",
    maxPinMa: "20 mA rec / 40 mA abs",
    summary: "Only D2 & D3 support hardware external interrupts (attachInterrupt). Use 3.3V level shifters for ESP/IMU modules.",
    pins: [
      { pin: "D0 / D1", buses: ["UART RX/TX"], adc: "None", pwm: false, safety: "STRAPPING", notes: "Shared with USB programmer — disconnect before uploading" },
      { pin: "D2 / D3", buses: ["EXT INT0/1", "PWM (D3)"], adc: "None", pwm: true, safety: "SAFE", notes: "Only hardware external interrupt pins (ideal for encoders)" },
      { pin: "D5 / D6", buses: ["PWM (Timer0)"], adc: "None", pwm: true, safety: "SAFE", notes: "980 Hz PWM; Timer0 also drives millis()/delay()" },
      { pin: "D9 / D10", buses: ["PWM (Timer1)", "SPI SS"], adc: "None", pwm: true, safety: "SAFE", notes: "Servo.h disables PWM on D9/D10; D10 must stay OUTPUT for SPI master" },
      { pin: "D11 / D12 / D13", buses: ["SPI MOSI/MISO/SCK"], adc: "None", pwm: true, safety: "SAFE", notes: "Hardware SPI; D13 drives onboard LED" },
      { pin: "A0-A3", buses: ["ADC", "GPIO"], adc: "10-bit ADC", pwm: false, safety: "SAFE", notes: "10-bit analog inputs (0-5V) or digital GPIO" },
      { pin: "A4 / A5", buses: ["I2C SDA/SCL"], adc: "10-bit ADC", pwm: false, safety: "SAFE", notes: "Hardware I2C (Wire); add level shifter for 3.3V sensors" },
    ],
  },
  {
    id: "pico",
    name: "Raspberry Pi Pico (RP2040)",
    mcu: "Dual ARM Cortex-M0+ 133 MHz + 8 PIO",
    logicV: "3.3V (NOT 5V tolerant)",
    maxPinMa: "12 mA max / 50 mA total",
    summary: "Every GPIO supports PWM and PIO state machines. Only GP26-GP28 have ADC inputs.",
    pins: [
      { pin: "GP0 / GP1", buses: ["UART0 TX/RX", "I2C0"], adc: "None", pwm: true, safety: "SAFE", notes: "Default hardware UART0" },
      { pin: "GP4 / GP5", buses: ["I2C0 SDA/SCL"], adc: "None", pwm: true, safety: "SAFE", notes: "Default hardware I2C0 bus" },
      { pin: "GP6 / GP7", buses: ["I2C1 SDA/SCL"], adc: "None", pwm: true, safety: "SAFE", notes: "Secondary hardware I2C1 bus" },
      { pin: "GP16-19", buses: ["SPI0 RX/CS/SCK/TX"], adc: "None", pwm: true, safety: "SAFE", notes: "Default hardware SPI0 (DMA capable)" },
      { pin: "GP26 / 27 / 28", buses: ["ADC0/1/2", "GPIO"], adc: "12-bit ADC", pwm: true, safety: "SAFE", notes: "Only 3 user ADC pins (12-bit, 3.3V max)" },
    ],
  },
  {
    id: "teensy41",
    name: "Teensy 4.1 (i.MX RT1062)",
    mcu: "ARM Cortex-M7 600 MHz (1 MB RAM)",
    logicV: "3.3V STRICT (NOT 5V tolerant!)",
    maxPinMa: "10 mA rec",
    summary: "Ultra-fast robotics controller with 3x hardware CAN (incl. CAN-FD), 8x UARTs, 3x I2C, and native Ethernet/SD.",
    pins: [
      { pin: "Pin 0 / 1", buses: ["UART1 RX/TX", "CAN2"], adc: "None", pwm: true, safety: "SAFE", notes: "Hardware Serial1 / CAN2" },
      { pin: "Pin 2-6", buses: ["FlexPWM"], adc: "None", pwm: true, safety: "SAFE", notes: "High-res hardware PWM for BLDC/Servos" },
      { pin: "Pin 10-13", buses: ["SPI0 CS/MOSI/MISO/SCK"], adc: "None", pwm: true, safety: "SAFE", notes: "Primary hardware SPI" },
      { pin: "Pin 18 / 19", buses: ["I2C0 SDA/SCL"], adc: "12-bit ADC", pwm: true, safety: "SAFE", notes: "Primary Wire I2C0" },
      { pin: "Pin 22 / 23", buses: ["CAN1 TX/RX"], adc: "12-bit ADC", pwm: true, safety: "SAFE", notes: "Native FlexCAN_T4 CAN1 (needs transceiver)" },
      { pin: "Pin 30 / 31", buses: ["CAN3 FD RX/TX"], adc: "None", pwm: false, safety: "SAFE", notes: "Native CAN-FD controller (up to 5 Mbps)" },
    ],
  },
  {
    id: "stm32",
    name: "STM32F103C8 (Blue Pill)",
    mcu: "ARM Cortex-M3 72 MHz",
    logicV: "3.3V (Many pins 5V tolerant!)",
    maxPinMa: "20 mA / 150 mA total",
    summary: "Check FT (5V-tolerant) pins carefully; ADC pins PA0-PB1 are strictly 3.3V max. Hardware CAN1 shares SRAM with USB.",
    pins: [
      { pin: "PA0-PA3", buses: ["ADC1", "TIM2 PWM"], adc: "12-bit ADC", pwm: true, safety: "SAFE", notes: "3.3V max only (NOT 5V tolerant); TIM2 encoder/PWM" },
      { pin: "PA4-PA7", buses: ["SPI1 CS/SCK/MISO/MOSI"], adc: "12-bit ADC", pwm: true, safety: "SAFE", notes: "Hardware SPI1 bus (3.3V max)" },
      { pin: "PA9 / PA10", buses: ["USART1 TX/RX"], adc: "None", pwm: true, safety: "5V_TOLERANT", notes: "5V-tolerant hardware UART1 & serial bootloader" },
      { pin: "PA11 / PA12", buses: ["USB / CAN1"], adc: "None", pwm: false, safety: "STRAPPING", notes: "USB D-/D+ shares hardware SRAM with CAN1 (cannot run simultaneously)" },
      { pin: "PB6 / PB7", buses: ["I2C1 SCL/SDA"], adc: "None", pwm: true, safety: "5V_TOLERANT", notes: "5V-tolerant hardware I2C1 bus" },
      { pin: "PB8 / PB9", buses: ["CAN1 RX/TX (Remap)"], adc: "None", pwm: true, safety: "5V_TOLERANT", notes: "5V-tolerant remapped CAN1 pins" },
    ],
  },
];

