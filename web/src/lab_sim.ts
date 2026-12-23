import { createComponent, I2C_ADDR_OPTIONS, PinDef, WorkbenchPart, Wire } from "./lab_parts";

export interface CircuitAuditItem {
  level: "ok" | "warn" | "err";
  msg: string;
}

export interface LogicChannel {
  label: string;
  color: string;
  samples: number[]; // 0..1 normalized
  voltage: number;
}

const LOGIC_COLORS = ["#38bdf8", "#34d399", "#f59e0b", "#a78bfa", "#fb7185", "#e2e8f0"];

function combineParallelOhms(pathOhms: number[]): number {
  if (pathOhms.length === 0) return 0;
  if (pathOhms.some((r) => !Number.isFinite(r) || r <= 0)) return 0;
  const invSum = pathOhms.reduce((acc, r) => acc + 1 / r, 0);
  return Number.isFinite(invSum) && invSum > 0 ? 1 / invSum : 0;
}

export function findConnectedBoardPin(
  parts: WorkbenchPart[],
  wires: Wire[],
  partUid: string,
  partPinId: string
): { boardPin: PinDef; seriesOhms: number } | null {
  const mcu = parts.find((p) => p.uid === "mcu-board");
  if (!mcu) return null;

  // Trace all simple paths through series/parallel resistors (up to 6 hops)
  const pathsByBoardPin = new Map<string, { bp: PinDef; ohmsList: number[] }>();

  const dfs = (uid: string, pinId: string, ohms: number, hops: number, visitedRes: Set<string>) => {
    if (hops > 6) return;
    for (const w of wires) {
      let nextUid = "";
      let nextPin = "";
      if (w.fromUid === uid && w.fromPin === pinId) {
        nextUid = w.toUid;
        nextPin = w.toPin;
      } else if (w.toUid === uid && w.toPin === pinId) {
        nextUid = w.fromUid;
        nextPin = w.fromPin;
      } else {
        continue;
      }

      if (nextUid === "mcu-board") {
        const bp = mcu.pins.find((p) => p.id === nextPin);
        if (bp) {
          const entry = pathsByBoardPin.get(bp.id) || { bp, ohmsList: [] };
          entry.ohmsList.push(ohms);
          pathsByBoardPin.set(bp.id, entry);
        }
        continue;
      }

      const nextPart = parts.find((p) => p.uid === nextUid);
      if (nextPart && nextPart.type === "resistor" && !visitedRes.has(nextUid)) {
        const otherPin = nextPin === "A" ? "B" : "A";
        const nextVisited = new Set(visitedRes);
        nextVisited.add(nextUid);
        const rVal = Number.isFinite(nextPart.props.ohms) && (nextPart.props.ohms as number) > 0 ? (nextPart.props.ohms as number) : 220;
        dfs(nextUid, otherPin, ohms + rVal, hops + 1, nextVisited);
      }
    }
  };

  dfs(partUid, partPinId, 0, 0, new Set());

  // Prefer GPIO/signal pins over GND/power if multiple connections exist
  let best: { boardPin: PinDef; seriesOhms: number } | null = null;
  for (const entry of pathsByBoardPin.values()) {
    const eq = combineParallelOhms(entry.ohmsList);
    if (!best || (best.boardPin.gpio === undefined && entry.bp.gpio !== undefined)) {
      best = { boardPin: entry.bp, seriesOhms: eq };
    }
  }
  return best;
}

function getLedForwardVoltage(color?: string): number {
  switch ((color || "").toLowerCase()) {
    case "#38bdf8":
      return 2.8; // Blue
    case "#f8fafc":
      return 3.0; // White
    case "#22c55e":
      return 2.1; // Green
    default:
      return 2.0; // Red / Amber
  }
}

export function auditLabCircuit(
  parts: WorkbenchPart[],
  wires: Wire[],
  syncLedCurrent = true
): CircuitAuditItem[] {
  const out: CircuitAuditItem[] = [];
  const mcu = parts.find((p) => p.uid === "mcu-board");
  const vcc = mcu?.type === "uno" || mcu?.type === "nano" || mcu?.type === "mega" ? 5.0 : 3.3;
  const gpioUsers = new Map<string, string[]>();

  for (const w of wires) {
    const pA = parts.find((p) => p.uid === w.fromUid);
    const pB = parts.find((p) => p.uid === w.toUid);
    const a = pA?.pins.find((p) => p.id === w.fromPin);
    const b = pB?.pins.find((p) => p.id === w.toPin);
    if (!a || !b || !pA || !pB) continue;

    if ((a.kind === "power" && b.kind === "gnd") || (a.kind === "gnd" && b.kind === "power")) {
      out.push({ level: "err", msg: `SHORT CIRCUIT: ${pA.label} (${a.label}) wired directly to ${pB.label} (${b.label})!` });
    }
    if ((a.label === "5V" && b.label === "3V3") || (a.label === "3V3" && b.label === "5V")) {
      out.push({ level: "err", msg: "VOLTAGE HAZARD: 5V power rail shorted directly to 3.3V rail!" });
    }

    const mcuPin = pA.uid === "mcu-board" ? a : pB.uid === "mcu-board" ? b : null;
    const otherPart = pA.uid === "mcu-board" ? pB : pB.uid === "mcu-board" ? pA : null;
    const otherPin = pA.uid === "mcu-board" ? b : pB.uid === "mcu-board" ? a : null;

    if (mcuPin?.gpio !== undefined && otherPin && otherPart) {
      if (mcu?.type === "esp32") {
        if (
          [34, 35, 36, 39].includes(mcuPin.gpio) &&
          ["ANODE", "A", "PWM", "TRIG", "IN", "STEP", "DIR", "EN", "DIN", "FLASH", "CS", "MOSI", "SCK"].includes(otherPin.id)
        ) {
          out.push({ level: "err", msg: `ESP32 GPIO ${mcuPin.gpio} is INPUT-ONLY (cannot drive ${otherPart.label} ${otherPin.label}).` });
        }
        if (mcuPin.gpio === 12) {
          out.push({ level: "warn", msg: "ESP32 Strapping Pin GPIO 12: pulling HIGH on boot sets wrong flash voltage." });
        }
      } else if (mcu?.type === "esp32s3") {
        if ([0, 3, 45, 46].includes(mcuPin.gpio)) {
          out.push({ level: "warn", msg: `ESP32-S3 Strapping Pin GPIO ${mcuPin.gpio}: avoid external pulls that conflict with boot.` });
        }
      }

      if (otherPin.kind !== "i2c") {
        const key = mcuPin.label;
        const arr = gpioUsers.get(key) || [];
        arr.push(otherPart.label);
        gpioUsers.set(key, arr);
      }
    }
  }

  gpioUsers.forEach((names, pinLabel) => {
    if (names.length > 1) {
      out.push({ level: "err", msg: `Pin Collision on ${pinLabel}: shared by ${names.join(" + ")}.` });
    }
  });

  // I2C Address Collision detection across all I2C peripherals
  const i2cMap = new Map<string, string[]>();
  for (const p of parts) {
    if (p.props.i2cAddr) {
      const addr = p.props.i2cAddr.toUpperCase();
      const list = i2cMap.get(addr) || [];
      list.push(p.label);
      i2cMap.set(addr, list);
    }
  }
  i2cMap.forEach((names, addr) => {
    if (names.length > 1) {
      out.push({
        level: "err",
        msg: `I2C Address Collision (${addr}): ${names.join(" + ")}. Change address in Part Inspector.`,
      });
    }
  });

  // Ohm's law LED current check (tracks series & parallel resistors on BOTH anode and cathode legs)
  for (const p of parts) {
    if (p.type === "led") {
      const anodeConn = findConnectedBoardPin(parts, wires, p.uid, "ANODE");
      const cathodeConn = findConnectedBoardPin(parts, wires, p.uid, "GND");
      if (anodeConn) {
        const totalSeriesOhms = anodeConn.seriesOhms + (cathodeConn?.seriesOhms ?? 0);
        const vf = getLedForwardVoltage(p.props.color);
        const r = Math.max(25, totalSeriesOhms); // ~25Ω internal pin resistance if no resistor
        const currentMa = Math.max(0, ((vcc - vf) / r) * 1000);
        if (syncLedCurrent) p.state.currentMa = currentMa;
        if (totalSeriesOhms === 0) {
          out.push({
            level: "warn",
            msg: `${p.label} has NO current-limiting resistor (~${currentMa.toFixed(0)} mA peak)! Insert a 220Ω–330Ω resistor in series.`,
          });
        }
      } else if (syncLedCurrent) {
        p.state.currentMa = 0;
      }
    }
  }

  if (out.length === 0) {
    out.push({
      level: "ok",
      msg: `Electrical Guard Passed (${parts.length - 1} modules · ${wires.length} wires · ${vcc}V logic)`,
    });
  }
  return out;
}

export type LabFaultMode = "none" | "brownout" | "i2c_stuck" | "motor_stall" | "emi_burst";

export function stepLabSimulation(
  parts: WorkbenchPart[],
  wires: Wire[],
  code: string,
  tSec: number,
  logicHistory: Map<string, LogicChannel>,
  faultMode: LabFaultMode = "none"
): string | null {
  const mcu = parts.find((p) => p.uid === "mcu-board");
  const baseVcc = mcu?.type === "uno" || mcu?.type === "nano" || mcu?.type === "mega" ? 5.0 : 3.3;
  const vcc = faultMode === "brownout" ? 2.7 : baseVcc;

  const pot = parts.find((p) => p.type === "pot");
  const potSlide = parts.find((p) => p.type === "pot_slide");
  const joy = parts.find((p) => p.type === "joystick");
  const potFrac = pot ? (pot.state.value ?? 50) / 100 : potSlide ? (potSlide.state.value ?? 50) / 100 : joy ? (joy.state.value ?? 50) / 100 : null;
  const btn = parts.find((p) => p.type === "button");
  const btnPressed = (btn ? !!btn.state.pressed : false) || (joy ? !!joy.state.pressed : false);
  const sw = parts.find((p) => p.type === "switch");
  const swOn = sw ? !!sw.state.toggled : false;
  const pir = parts.find((p) => p.type === "pir");
  const motion = pir ? !!pir.state.pressed : false;
  const us = parts.find((p) => p.type === "ultrasonic");
  const tof = parts.find((p) => p.type === "vl53l0x");
  const distCm = us ? (us.state.value ?? 42) : tof ? Math.round((tof.state.value ?? 340) / 10) : null;
  const dht = parts.find((p) => p.type === "dht22");
  const bme = parts.find((p) => p.type === "bme280");
  const ntc = parts.find((p) => p.type === "thermistor_ntc");
  const ina = parts.find((p) => p.type === "ina219");
  const mag = parts.find((p) => p.type === "as5600");
  const ldr = parts.find((p) => p.type === "ldr");
  const imu = parts.find((p) => p.type === "mpu6050");
  const soil = parts.find((p) => p.type === "soil_cap");
  const rtc = parts.find((p) => p.type === "ds3231");
  const rfid = parts.find((p) => p.type === "rfid_rc522");
  const rfidTapped = rfid ? !!rfid.state.pressed : false;
  const keypad = parts.find((p) => p.type === "keypad4x4");
  const gps = parts.find((p) => p.type === "gps_neo6m");
  const hx = parts.find((p) => p.type === "hx711");
  const sd = parts.find((p) => p.type === "sdcard");
  const mq2 = parts.find((p) => p.type === "mq2_gas");
  const gasAlarm = mq2 ? (mq2.state.value ?? 120) >= 400 : false;
  const flame = parts.find((p) => p.type === "flame_ir");
  const fireAlarm = flame ? !!flame.state.pressed : false;
  const rain = parts.find((p) => p.type === "rain_drop");

  const blinkMatch = code.match(/delay\s*\(\s*(\d+)\s*\)|millis\(\)\s*\/\s*(\d+)/);
  const blinkPeriodSec = blinkMatch
    ? Math.max(0.15, parseInt(blinkMatch[1] || blinkMatch[2], 10) / 1000)
    : 0.5;
  const blinkHigh = Math.floor(tSec / blinkPeriodSec) % 2 === 0;

  const recordLogic = (pinLabel: string, normVal: number) => {
    let ch = logicHistory.get(pinLabel);
    if (!ch) {
      if (logicHistory.size >= 6) return;
      ch = {
        label: pinLabel,
        color: LOGIC_COLORS[logicHistory.size % LOGIC_COLORS.length],
        samples: Array(80).fill(0),
        voltage: 0,
      };
      logicHistory.set(pinLabel, ch);
    }
    const safe = Number.isFinite(normVal) ? Math.max(0, Math.min(1, normVal)) : 0;
    ch.samples.push(safe);
    if (ch.samples.length > 80) ch.samples.shift();
    ch.voltage = safe * vcc;
  };

  for (const p of parts) {
    if (p.type === "led") {
      const conn = findConnectedBoardPin(parts, wires, p.uid, "ANODE");
      if (!conn) { p.state.lit = 0; continue; }
      const val = btn
        ? btnPressed ? 1 : 0.05
        : sw
        ? swOn ? 1 : 0.05
        : pir
        ? motion ? 1 : 0.05
        : distCm !== null
        ? distCm < 25 ? 1 : 0.05
        : ldr
        ? (ldr.state.value ?? 65) < 35 ? 1 : 0.05
        : blinkHigh ? 1 : 0.05;
      p.state.lit = val;
      recordLogic(conn.boardPin.label, val > 0.5 ? 1 : 0);
    } else if (p.type === "neopixel") {
      const conn = findConnectedBoardPin(parts, wires, p.uid, "DIN");
      if (!conn) { p.state.lit = 0; continue; }
      p.state.lit = 1;
      p.state.hue = ((p.state.hue || 0) + (potFrac !== null ? 2 + potFrac * 18 : 6)) % 360;
      recordLogic(conn.boardPin.label, (Math.sin(tSec * 12) + 1) * 0.5);
    } else if (p.type === "sevenseg") {
      const conn = findConnectedBoardPin(parts, wires, p.uid, "DATA");
      if (!conn) continue;
      p.state.digit = potFrac !== null ? Math.min(9, Math.floor(potFrac * 10)) : Math.floor(tSec) % 10;
      recordLogic(conn.boardPin.label, blinkHigh ? 1 : 0);
    } else if (p.type === "buzzer") {
      const conn = findConnectedBoardPin(parts, wires, p.uid, "SIG");
      if (!conn) { p.state.lit = 0; continue; }
      const active = btnPressed || motion || rfidTapped || gasAlarm || fireAlarm || (distCm !== null && distCm < 20);
      p.state.lit = active ? 1 : 0;
      recordLogic(conn.boardPin.label, active ? 1 : 0);
    } else if (p.type === "buzzer_passive") {
      const conn = findConnectedBoardPin(parts, wires, p.uid, "PWM");
      if (!conn) { p.state.lit = 0; p.state.value = 0; continue; }
      const freq = gasAlarm || fireAlarm
        ? (blinkHigh ? 1400 : 880)
        : potFrac !== null
        ? Math.round(220 + potFrac * 1760)
        : btnPressed || motion
        ? 1000
        : 0;
      p.state.value = freq;
      p.state.lit = freq > 0 ? 1 : 0;
      recordLogic(conn.boardPin.label, freq > 0 ? (Math.sin(tSec * 24) + 1) * 0.5 : 0);
    } else if (p.type === "ws2812_strip") {
      const conn = findConnectedBoardPin(parts, wires, p.uid, "DIN");
      if (!conn) { p.state.lit = 0; continue; }
      p.state.lit = 1;
      p.state.hue = ((p.state.hue || 0) + (potFrac !== null ? 4 + potFrac * 18 : 8)) % 360;
      recordLogic(conn.boardPin.label, (Math.sin(tSec * 14) + 1) * 0.5);
    } else if (p.type === "mq2_gas") {
      const conn = findConnectedBoardPin(parts, wires, p.uid, "AO") || findConnectedBoardPin(parts, wires, p.uid, "DO");
      if (conn) recordLogic(conn.boardPin.label, Math.max(0, Math.min(1, (p.state.value ?? 120) / 2000)));
    } else if (p.type === "flame_ir") {
      const conn = findConnectedBoardPin(parts, wires, p.uid, "DO");
      if (conn) recordLogic(conn.boardPin.label, p.state.pressed ? 0 : 1);
    } else if (p.type === "rain_drop") {
      const conn = findConnectedBoardPin(parts, wires, p.uid, "AO");
      if (conn) recordLogic(conn.boardPin.label, Math.max(0, Math.min(1, (p.state.value ?? 15) / 100)));
    } else if (p.type === "esp_cam") {
      const conn = findConnectedBoardPin(parts, wires, p.uid, "FLASH") || findConnectedBoardPin(parts, wires, p.uid, "TX");
      const flashOn = !!p.state.pressed || btnPressed || motion || fireAlarm;
      p.state.lit = conn && flashOn ? 1 : 0;
      if (conn) recordLogic(conn.boardPin.label, flashOn ? 1 : 0);
    } else if (p.type === "ds3231") {
      const sec = Math.floor(tSec) % 60;
      const min = Math.floor(tSec / 60) % 60;
      const hr = (12 + Math.floor(tSec / 3600)) % 24;
      const pad = (n: number) => String(n).padStart(2, "0");
      p.state.lines = [`${pad(hr)}:${pad(min)}:${pad(sec)}`];
    } else if (p.type === "max485") {
      const conn = findConnectedBoardPin(parts, wires, p.uid, "DE") || findConnectedBoardPin(parts, wires, p.uid, "DI");
      p.state.lit = conn && blinkHigh ? 1 : 0;
      if (conn) recordLogic(conn.boardPin.label, blinkHigh ? 1 : 0);
    } else if (p.type === "gps_neo6m") {
      const conn = findConnectedBoardPin(parts, wires, p.uid, "TX") || findConnectedBoardPin(parts, wires, p.uid, "RX");
      const pps = Math.floor(tSec) % 2 === 0;
      p.state.lit = conn && pps ? 1 : 0;
      const lat = 41.8781 + Math.sin(tSec * 0.08) * 0.0012;
      const lon = 87.6298 + Math.cos(tSec * 0.08) * 0.0012;
      p.state.text = `${lat.toFixed(4)}N,${lon.toFixed(4)}W`;
      if (conn) recordLogic(conn.boardPin.label, pps ? 1 : 0);
    } else if (p.type === "sdcard") {
      const conn = findConnectedBoardPin(parts, wires, p.uid, "CS") || findConnectedBoardPin(parts, wires, p.uid, "MOSI");
      if (!conn) { p.state.lit = 0; continue; }
      p.state.lit = blinkHigh ? 1 : 0;
      p.state.value = Math.round(((p.state.value ?? 0) + 0.12) * 10) / 10;
      recordLogic(conn.boardPin.label, blinkHigh ? 1 : 0);
    } else if (p.type === "l298n") {
      const conn = findConnectedBoardPin(parts, wires, p.uid, "ENA") || findConnectedBoardPin(parts, wires, p.uid, "IN1");
      if (!conn) { p.state.lit = 0; p.state.rpm = 0; continue; }
      const duty = potFrac !== null ? Math.round(potFrac * 100) : swOn || btnPressed ? 85 : 60;
      p.state.rpm = duty;
      p.state.lit = duty > 5 ? 1 : 0;
      recordLogic(conn.boardPin.label, duty / 100);
    } else if (p.type === "mosfet_irf520") {
      const conn = findConnectedBoardPin(parts, wires, p.uid, "SIG");
      if (!conn) { p.state.lit = 0; p.state.value = 0; continue; }
      const duty = potFrac !== null ? Math.round(potFrac * 100) : swOn || btnPressed ? 100 : 40;
      p.state.value = duty;
      p.state.lit = duty > 5 ? 1 : 0;
      recordLogic(conn.boardPin.label, duty / 100);
    } else if (p.type === "transistor_2n2222") {
      const conn = findConnectedBoardPin(parts, wires, p.uid, "B");
      if (!conn) { p.state.lit = 0; continue; }
      const on = btnPressed || swOn || motion || blinkHigh;
      p.state.lit = on ? 1 : 0;
      recordLogic(conn.boardPin.label, on ? 1 : 0);
    } else if (p.type === "rgb_led") {
      const conn = findConnectedBoardPin(parts, wires, p.uid, "R") || findConnectedBoardPin(parts, wires, p.uid, "G") || findConnectedBoardPin(parts, wires, p.uid, "B");
      if (!conn) { p.state.lit = 0; continue; }
      p.state.lit = 1;
      p.state.hue = potFrac !== null ? Math.round(potFrac * 360) : ((p.state.hue || 0) + 12) % 360;
      recordLogic(conn.boardPin.label, ((p.state.hue || 0) % 360) / 360);
    } else if (p.type === "hall_a3144") {
      const conn = findConnectedBoardPin(parts, wires, p.uid, "OUT");
      if (conn) recordLogic(conn.boardPin.label, p.state.pressed ? 0 : 1);
    } else if (p.type === "thermistor_ntc") {
      const conn = findConnectedBoardPin(parts, wires, p.uid, "AO");
      if (conn) recordLogic(conn.boardPin.label, Math.max(0, Math.min(1, ((p.state.value ?? 26) + 20) / 140)));
    } else if (p.type === "led_matrix") {
      const conn = findConnectedBoardPin(parts, wires, p.uid, "DIN") || findConnectedBoardPin(parts, wires, p.uid, "CS");
      if (!conn) { p.state.lit = 0; continue; }
      p.state.lit = 1;
      const lvl = potFrac !== null ? Math.round(potFrac * 8) : hx ? Math.min(8, Math.round((hx.state.value ?? 450) / 600)) : Math.round(4 + 3 * Math.sin(tSec * 3.2));
      p.state.value = Math.max(1, Math.min(8, lvl));
      recordLogic(conn.boardPin.label, p.state.value / 8);
    } else if (p.type === "relay") {
      const conn = findConnectedBoardPin(parts, wires, p.uid, "IN");
      if (!conn) { p.state.toggled = false; continue; }
      const on = swOn || btnPressed || motion || rfidTapped || gasAlarm || fireAlarm || (dht ? (dht.state.value ?? 24) > 30 : false) || (soil ? (soil.state.value ?? 46) < 35 : false);
      p.state.toggled = on;
      recordLogic(conn.boardPin.label, on ? 1 : 0);
    } else if (p.type === "servo") {
      const conn = findConnectedBoardPin(parts, wires, p.uid, "PWM");
      if (!conn) continue;
      const maxDeg = p.props.servoModel === "DS3218" ? 270 : 180;
      const mid = maxDeg / 2;
      const angle =
        potFrac !== null
          ? Math.round(potFrac * maxDeg)
          : imu
          ? Math.max(0, Math.min(maxDeg, Math.round(mid + (imu.state.value ?? 0) * 1.5)))
          : mag
          ? Math.round(((mag.state.angle ?? 90) / 360) * maxDeg)
          : Math.round(mid + (mid - 15) * Math.sin(tSec * 2.1));
      p.state.angle = angle;
      recordLogic(conn.boardPin.label, angle / maxDeg);
    } else if (p.type === "stepper") {
      const conn = findConnectedBoardPin(parts, wires, p.uid, "STEP");
      if (!conn) continue;
      const stepSpeed = swOn || btnPressed ? 12 : potFrac !== null ? potFrac * 14 : 5;
      p.state.spinDeg = ((p.state.spinDeg || 0) + stepSpeed) % 360;
      recordLogic(conn.boardPin.label, Math.floor(tSec * 10) % 2);
    } else if (p.type === "motor") {
      const conn = findConnectedBoardPin(parts, wires, p.uid, "PWM");
      if (!conn) {
        p.state.rpm = 0;
        p.state.currentMa = 0;
        continue;
      }
      const pwmCmdPct =
        distCm !== null
          ? distCm < 18 ? 0 : Math.min(100, distCm * 1.6)
          : potFrac !== null
          ? potFrac * 100
          : 70;
      // 1st-order electromechanical DC/BLDC dynamics with inertia, mechanical load torque & back-EMF current
      const loadPct = Math.max(0, Math.min(100, p.props.loadPct ?? 15));
      const noLoadRpm = pwmCmdPct * 32; // up to 3200 RPM at 100% PWM
      const torqueDropRpm = loadPct * 14.5; // mechanical load pulls down steady-state speed
      const targetRpm = Math.max(0, noLoadRpm - torqueDropRpm);
      const prevRpm = p.state.rpm ?? 0;
      const tauAlpha = 0.28; // rotor inertia lag per 50ms tick
      const nextRpm = Math.max(0, prevRpm + (targetRpm - prevRpm) * tauAlpha);
      // Back-EMF current: stall/load current rises sharply when PWM is high but rotor speed is dragged down
      const supplyV = 12.0 * (pwmCmdPct / 100);
      const backEmfV = (nextRpm / 3200) * 10.6;
      const phaseCurrentMa = Math.round(Math.max(0, ((supplyV - backEmfV) / 1.8) * 1000 + loadPct * 12));

      const stalled = faultMode === "motor_stall";
      const finalRpm = stalled ? 0 : Math.round(nextRpm);
      const finalCurrentMa = stalled ? Math.max(2400, Math.round(phaseCurrentMa * 3.1)) : phaseCurrentMa;
      p.state.rpm = finalRpm;
      p.state.currentMa = finalCurrentMa;
      p.state.spinDeg = stalled ? (p.state.spinDeg || 0) : ((p.state.spinDeg || 0) + (finalRpm / 32) * 0.45) % 360;
      const emiJitter = faultMode === "emi_burst" ? Math.sin(tSec * 197.0) * 0.28 : 0;
      recordLogic(conn.boardPin.label, pwmCmdPct / 100 + emiJitter);

      // Mechanically couple AS5600 12-bit magnetic encoder to motor shaft with quantization + magnetic jitter
      if (mag) {
        const noiseAmp = Math.max(0, p.props.noiseDeg ?? 0.4) + (faultMode === "emi_burst" ? 6.5 : 0);
        const jitter = Math.sin(tSec * 47.3) * noiseAmp * 0.7 + Math.cos(tSec * 113.1) * noiseAmp * 0.3;
        const rawDeg = (((p.state.spinDeg || 0) + jitter) % 360 + 360) % 360;
        const counts12Bit = Math.round((rawDeg / 360) * 4096) % 4096;
        mag.state.angle = Math.round(((counts12Bit / 4096) * 360) * 10) / 10;
      }
      // Reflect live motor current draw & battery rail sag on INA219 power monitor if present
      if (ina) {
        ina.state.value2 = finalCurrentMa;
        ina.state.value = faultMode === "brownout"
          ? 2.7
          : Math.round(Math.max(8.4, 12.0 - (finalCurrentMa / 1000) * 0.28) * 100) / 100;
      }
    } else if (p.type === "oled" || p.type === "oled_sh1106" || p.type === "lcd1602" || p.type === "lcd2004") {
      const conn = findConnectedBoardPin(parts, wires, p.uid, "SDA");
      if (!conn) {
        p.state.lines = ["NO I2C SDA", "WIRE SDA/SCL", "CHECK WIRING", ""];
      } else if (faultMode === "i2c_stuck") {
        p.state.lines = ["I2C BUS LOCKED!", "SDA STUCK LOW", "ESP_ERR_TIMEOUT", "NEED 9-CLK RESET"];
      } else if (faultMode === "brownout") {
        p.state.lines = ["BROWNOUT 2.7V!", "RAIL SAG DETECT", "CHECK USB / BEC", "RESETTING..."];
      } else {
        const servo = parts.find((x) => x.type === "servo");
        const fan = parts.find((x) => x.type === "fan_pwm");
        const row1 = rfid
          ? rfidTapped ? `ACCESS GRANTED` : `TAP RFID CARD...`
          : ina
          ? `${(ina.state.value ?? 11.8).toFixed(1)}V · ${ina.state.value2 ?? 850}mA`
          : ntc
          ? `NTC:${(ntc.state.value ?? 26).toFixed(1)}C ${fan ? `FAN:${Math.round(fan.state.rpm ?? 0)}` : ""}`.trim()
          : bme
          ? `T:${bme.state.value}C ${bme.state.value2}hPa`
          : dht
          ? `T:${dht.state.value}C H:${dht.state.value2}%`
          : `ASTRO LAB ${tSec.toFixed(1)}s`;
        const row2 = keypad && keypad.state.text
          ? `PIN: ${keypad.state.text.slice(-10)}`
          : hx
          ? `LOAD: ${Math.round(hx.state.value ?? 450)} g`
          : soil
          ? `SOIL:${soil.state.value ?? 46}% ${(soil.state.value ?? 46) < 35 ? "PUMP ON" : "OK"}`
          : tof
          ? `TOF: ${tof.state.value ?? 340} mm`
          : potFrac !== null
          ? `POT:${Math.round(potFrac * 100)}% ${fan ? `RPM:${Math.round(fan.state.rpm ?? 0)}` : `ANG:${servo?.state.angle ?? 0}d`}`
          : distCm !== null
          ? `DIST: ${distCm} cm`
          : imu
          ? `IMU P:${imu.state.value} R:${imu.state.value2}`
          : mag
          ? `MAG: ${mag.state.angle ?? 0} deg`
          : `BTN:${btnPressed ? 1 : 0} SW:${swOn ? 1 : 0}`;
        const row3 = gps
          ? `GPS ${Math.round(gps.state.value ?? 8)}SAT ${gps.state.text || ""}`
          : rtc
          ? `RTC ${rtc.state.lines?.[0] || "12:00:00"} · ${vcc}V`
          : `I2C ${p.props.i2cAddr || "0x3C"} · ${vcc}V`;
        const row4 = sd
          ? `SD LOG: ${(sd.state.value ?? 0).toFixed(1)} KB OK`
          : rfid
          ? `UID: ${rfidTapped ? (rfid.state.text || "DE:AD:BE:EF") : "WAITING"}`
          : `UPTIME: ${tSec.toFixed(1)}s · OK`;
        p.state.lines = [row1, row2, row3, row4];
      }
    } else if (p.type === "tft_ili9341") {
      const conn = findConnectedBoardPin(parts, wires, p.uid, "CS") || findConnectedBoardPin(parts, wires, p.uid, "MOSI");
      if (!conn) {
        p.state.lines = ["ILI9341 NO SPI", "WIRE CS/MOSI/SCK"];
      } else {
        const ch1 = hx ? Math.min(100, Math.round(((hx.state.value ?? 450) / 5000) * 100)) : potFrac !== null ? Math.round(potFrac * 100) : Math.round(50 + 35 * Math.sin(tSec * 2.2));
        const ch2 = gps ? Math.min(100, Math.round(((gps.state.value ?? 8) / 14) * 100)) : ina ? Math.min(100, Math.round(((ina.state.value2 ?? 850) / 3000) * 100)) : Math.round(45 + 30 * Math.cos(tSec * 1.6));
        p.state.value = ch1;
        p.state.value2 = ch2;
        p.state.lines = [
          gps ? `GPS ${Math.round(gps.state.value ?? 8)} SATS · LIVE` : `ASTRO TFT · ${tSec.toFixed(1)}s`,
          hx ? `LOAD: ${Math.round(hx.state.value ?? 450)}g · SD ${(sd?.state.value ?? 0).toFixed(1)}KB` : rfid ? (rfidTapped ? `RFID OK: ${rfid.state.text}` : "RFID: STANDBY") : `CH1:${ch1}% CH2:${ch2}%`,
        ];
        recordLogic(conn.boardPin.label, ch1 / 100);
      }
    } else if (p.type === "optocoupler_pc817") {
      const conn = findConnectedBoardPin(parts, wires, p.uid, "ANODE");
      const active = !!conn && (btnPressed || swOn || motion || blinkHigh);
      p.state.lit = active ? 1 : 0;
      if (conn) recordLogic(conn.boardPin.label, active ? 1 : 0);
    } else if (p.type === "current_acs712") {
      const conn = findConnectedBoardPin(parts, wires, p.uid, "OUT");
      const amps = Math.max(-30, Math.min(30, Number(p.state.value ?? 1.8)));
      if (conn) recordLogic(conn.boardPin.label, (amps + 30) / 60);
    } else if (p.type === "solenoid_lock") {
      const conn = findConnectedBoardPin(parts, wires, p.uid, "IN");
      const open = !!conn && (rfidTapped || btnPressed || swOn);
      p.state.toggled = open;
      if (conn) recordLogic(conn.boardPin.label, open ? 1 : 0);
    } else if (p.type === "lora_sx1278") {
      const conn = findConnectedBoardPin(parts, wires, p.uid, "CS") || findConnectedBoardPin(parts, wires, p.uid, "MOSI");
      if (!conn) { p.state.lit = 0; continue; }
      p.state.lit = blinkHigh ? 1 : 0;
      p.state.value = Math.max(1, Math.floor(tSec * 2));
      recordLogic(conn.boardPin.label, blinkHigh ? 1 : 0);
    } else if (p.type === "fan_pwm") {
      const conn = findConnectedBoardPin(parts, wires, p.uid, "PWM");
      if (!conn) { p.state.rpm = 0; continue; }
      const tempC = ntc ? (ntc.state.value ?? 28) : dht ? (dht.state.value ?? 26) : bme ? (bme.state.value ?? 25) : null;
      const thermalDuty = tempC !== null ? Math.max(0.15, Math.min(1, (tempC - 20) / 45)) : null;
      const duty = faultMode === "brownout" ? 0 : Math.max(thermalDuty ?? 0, potFrac ?? 0.45);
      const rpm = Math.round(duty * 3200);
      p.state.rpm = rpm;
      p.state.spinDeg = ((p.state.spinDeg || 0) + (rpm / 60) * 6) % 360;
      recordLogic(conn.boardPin.label, duty);
    } else if (p.type === "dip_switch4") {
      const conn = findConnectedBoardPin(parts, wires, p.uid, "S1") || findConnectedBoardPin(parts, wires, p.uid, "S2");
      const mask = Math.max(0, Math.min(15, Math.round(p.state.value ?? 5)));
      if (conn) recordLogic(conn.boardPin.label, mask / 15);
    } else if (p.type === "bluetooth_hc05") {
      const conn = findConnectedBoardPin(parts, wires, p.uid, "TX") || findConnectedBoardPin(parts, wires, p.uid, "RX");
      if (!conn) { p.state.lit = 0; continue; }
      p.state.lit = blinkHigh ? 1 : 0.4;
      recordLogic(conn.boardPin.label, blinkHigh ? 1 : 0);
    } else if (p.type === "stepper_tmc2209") {
      const conn = findConnectedBoardPin(parts, wires, p.uid, "STEP");
      if (!conn) continue;
      const stall = faultMode === "motor_stall";
      p.state.lit = stall ? 1 : 0;
      if (!stall && faultMode !== "brownout") {
        const speed = potFrac !== null ? 3 + potFrac * 18 : 9;
        p.state.angle = Math.round((((p.state.angle ?? 0) + speed) % 360) * 10) / 10;
      }
      recordLogic(conn.boardPin.label, stall ? 0 : blinkHigh ? 1 : 0);
    } else if (p.type === "lidar_tfmini") {
      const conn = findConnectedBoardPin(parts, wires, p.uid, "TX") || findConnectedBoardPin(parts, wires, p.uid, "RX");
      const dist = Math.max(10, Math.min(1200, Math.round(p.state.value ?? 185)));
      if (conn) recordLogic(conn.boardPin.label, dist / 1200);
    } else if (p.type === "ina226_power") {
      const conn = findConnectedBoardPin(parts, wires, p.uid, "SDA");
      const baseV = faultMode === "brownout" ? 2.7 : Number(p.state.value ?? 24.0);
      const baseA = faultMode === "motor_stall" ? 14.5 : Number(p.state.value2 ?? 3.4);
      p.state.value = Math.round(baseV * 100) / 100;
      p.state.value2 = Math.round(baseA * 100) / 100;
      if (conn) recordLogic(conn.boardPin.label, Math.min(1, baseA / 20));
    } else if (p.type === "dac_mcp4725") {
      const conn = findConnectedBoardPin(parts, wires, p.uid, "SDA");
      if (!conn) continue;
      const wave = potFrac !== null ? potFrac : 0.5 + 0.45 * Math.sin(tSec * 2.6);
      const vOut = Math.round(wave * vcc * 100) / 100;
      p.state.value = vOut;
      recordLogic(conn.boardPin.label, wave);
    } else if (p.type === "ads1115_adc") {
      const conn = findConnectedBoardPin(parts, wires, p.uid, "SDA");
      if (!conn) continue;
      const v0 = potFrac !== null ? potFrac * vcc : 1.65 + 0.85 * Math.sin(tSec * 1.9);
      p.state.value = Math.round(v0 * 1000) / 1000;
      recordLogic(conn.boardPin.label, Math.max(0, Math.min(1, v0 / Math.max(1, vcc))));
    } else if (p.type === "esc_bldc") {
      const conn = findConnectedBoardPin(parts, wires, p.uid, "PWM");
      if (!conn) { p.state.lit = 0; p.state.value = 0; continue; }
      const armed = faultMode !== "brownout";
      p.state.lit = armed ? 1 : 0;
      const pct = armed ? Math.round((potFrac !== null ? potFrac : 0.35 + 0.25 * Math.sin(tSec * 1.5)) * 100) : 0;
      p.state.value = Math.max(0, Math.min(100, pct));
      recordLogic(conn.boardPin.label, pct / 100);
    }
  }

  const acs = parts.find((p) => p.type === "current_acs712");
  const lora = parts.find((p) => p.type === "lora_sx1278");
  const fan = parts.find((p) => p.type === "fan_pwm");
  const dip = parts.find((p) => p.type === "dip_switch4");
  const bt = parts.find((p) => p.type === "bluetooth_hc05");
  const lidar = parts.find((p) => p.type === "lidar_tfmini");
  const ina226 = parts.find((p) => p.type === "ina226_power");
  const dac = parts.find((p) => p.type === "dac_mcp4725");
  const ads = parts.find((p) => p.type === "ads1115_adc");
  const esc = parts.find((p) => p.type === "esc_bldc");
  const faultTag = faultMode === "brownout"
    ? "[FAULT] Brownout detector (2.7V rail sag) "
    : faultMode === "i2c_stuck"
    ? "[FAULT] I2C ESP_ERR_TIMEOUT (SDA stuck LOW) "
    : faultMode === "motor_stall"
    ? "[FAULT] MOTOR STALL (3x current spike) "
    : faultMode === "emi_burst"
    ? "[FAULT] EMI switching noise burst "
    : "";
  return `${faultTag}[${tSec.toFixed(1)}s] ${potFrac !== null ? `pot:${Math.round(potFrac * 100)}% ` : ""}${
    lidar ? `lidar:${(Number(lidar.state.value ?? 185) / 100).toFixed(2)}m ` : tof ? `tof:${tof.state.value}mm ` : distCm !== null ? `dist:${distCm}cm ` : ""
  }${hx ? `load:${Math.round(hx.state.value ?? 450)}g ` : ""}${gps ? `gps:${Math.round(gps.state.value ?? 8)}sat ` : ""}${rfid ? `rfid:${rfidTapped ? (rfid.state.text || "TAG") : "idle"} ` : ""}${keypad?.state.text ? `pin:${keypad.state.text} ` : ""}${sd ? `sd:${(sd.state.value ?? 0).toFixed(1)}KB ` : ""}${soil ? `soil:${soil.state.value}% ` : ""}${rtc ? `rtc:${rtc.state.lines?.[0] || "12:00:00"} ` : ""}${bme ? `P:${bme.state.value2}hPa ` : ""}${ina226 ? `P226:${Number(ina226.state.value ?? 24).toFixed(1)}V/${Number(ina226.state.value2 ?? 3.4).toFixed(1)}A ` : ina ? `V:${(ina.state.value ?? 11.8).toFixed(1)}V ` : ""}${acs ? `I:${Number(acs.state.value ?? 1.8).toFixed(1)}A ` : ""}${dac ? `dac:${Number(dac.state.value ?? 1.65).toFixed(2)}V ` : ""}${ads ? `adc:${Number(ads.state.value ?? 2.48).toFixed(3)}V ` : ""}${esc ? `esc:${Math.round(esc.state.value ?? 0)}% ` : ""}${lora ? `lora:#${Math.round(lora.state.value ?? 0)} ` : ""}${fan ? `fan:${Math.round(fan.state.rpm ?? 0)}rpm ` : ""}${dip ? `dip:0x${Math.round(dip.state.value ?? 5).toString(16).toUpperCase()} ` : ""}${bt ? `bt:${(bt.state.lit || 0) > 0.2 ? "tx" : "idle"} ` : ""}${dht ? `T:${dht.state.value}C ` : ""}${imu ? `pitch:${imu.state.value}° ` : ""}${mq2 ? `mq2:${Math.round(mq2.state.value ?? 120)}ppm ` : ""}${flame ? `flame:${fireAlarm ? "ALARM" : "ok"} ` : ""}${rain ? `rain:${Math.round(rain.state.value ?? 15)}% ` : ""}${btn ? `btn:${btnPressed ? 1 : 0}` : ""}`.trim();
}

function formatBoardPinMacro(mcuType: string | undefined, bp: PinDef | undefined, fallback: string): string {
  if (!bp) return fallback;
  if (mcuType === "uno" && bp.label.startsWith("A")) {
    return bp.label.split("/")[0]; // A0..A5
  }
  return bp.gpio !== undefined ? String(bp.gpio) : fallback;
}

export function generateSketchFromLab(parts: WorkbenchPart[], wires: Wire[]): string {
  const mcu = parts.find((p) => p.uid === "mcu-board");
  const isUno = mcu?.type === "uno" || mcu?.type === "nano" || mcu?.type === "mega";
  const isS3 = mcu?.type === "esp32s3";
  const isEsp32Classic = mcu?.type === "esp32";
  const defs: string[] = [];
  const setups: string[] = [];
  const loops: string[] = [];
  const includes = new Set<string>(["#include <Arduino.h>"]);
  let wireInitialized = false;

  const ensureWireInit = () => {
    if (wireInitialized) return;
    wireInitialized = true;
    includes.add("#include <Wire.h>");
    if (isS3) {
      setups.push("  Wire.begin(8, 9);");
      setups.push("  Wire.setTimeOut(50); // Prevent I2C SDA-stuck freeze");
    } else if (isEsp32Classic) {
      setups.push("  Wire.begin(21, 22);");
      setups.push("  Wire.setTimeOut(50); // Prevent I2C SDA-stuck freeze");
    } else setups.push("  Wire.begin();");
  };

  parts.forEach((p, idx) => {
    if (p.uid === "mcu-board" || p.type === "resistor" || p.type === "capacitor" || p.type === "battery" || p.type === "buck") return;
    if (p.type === "led") {
      const g = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "ANODE")?.boardPin, isUno ? "13" : "2");
      defs.push(`#define LED_${idx}_PIN ${g}`);
      setups.push(`  pinMode(LED_${idx}_PIN, OUTPUT);`);
      loops.push(`  digitalWrite(LED_${idx}_PIN, (millis() / 500) % 2);`);
    } else if (p.type === "button") {
      const g = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "SIG")?.boardPin, isUno ? "2" : "14");
      defs.push(`#define BTN_${idx}_PIN ${g}`);
      setups.push(`  pinMode(BTN_${idx}_PIN, INPUT_PULLUP);`);
      loops.push(`  bool btn_${idx} = (digitalRead(BTN_${idx}_PIN) == LOW);`);
    } else if (p.type === "switch") {
      const g = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "OUT")?.boardPin, isUno ? "3" : "13");
      defs.push(`#define SW_${idx}_PIN ${g}`);
      setups.push(`  pinMode(SW_${idx}_PIN, INPUT);`);
      loops.push(`  bool sw_${idx} = digitalRead(SW_${idx}_PIN);`);
    } else if (p.type === "pot") {
      const g = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "SIG")?.boardPin, isUno ? "A0" : isS3 ? "4" : "34");
      defs.push(`#define POT_${idx}_PIN ${g}`);
      loops.push(`  int pot_${idx} = analogRead(POT_${idx}_PIN);`);
    } else if (p.type === "ldr") {
      const g = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "AO")?.boardPin, isUno ? "A1" : isS3 ? "5" : "35");
      defs.push(`#define LDR_${idx}_PIN ${g}`);
      loops.push(`  int ldr_${idx} = analogRead(LDR_${idx}_PIN);`);
    } else if (p.type === "pir") {
      const g = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "OUT")?.boardPin, isUno ? "4" : "27");
      defs.push(`#define PIR_${idx}_PIN ${g}`);
      setups.push(`  pinMode(PIR_${idx}_PIN, INPUT);`);
      loops.push(`  bool motion_${idx} = digitalRead(PIR_${idx}_PIN);`);
    } else if (p.type === "ultrasonic") {
      const trig = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "TRIG")?.boardPin, isUno ? "7" : "25");
      const echo = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "ECHO")?.boardPin, isUno ? "6" : "26");
      defs.push(`#define US_${idx}_TRIG ${trig}\n#define US_${idx}_ECHO ${echo}`);
      setups.push(`  pinMode(US_${idx}_TRIG, OUTPUT);\n  pinMode(US_${idx}_ECHO, INPUT);`);
      loops.push(`  digitalWrite(US_${idx}_TRIG, LOW); delayMicroseconds(2); digitalWrite(US_${idx}_TRIG, HIGH); delayMicroseconds(10); digitalWrite(US_${idx}_TRIG, LOW);\n  float dist_${idx}_cm = pulseIn(US_${idx}_ECHO, HIGH, 25000UL) * 0.01715f;`);
    } else if (p.type === "servo") {
      includes.add(isUno ? "#include <Servo.h>" : "#include <ESP32Servo.h>");
      const g = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "PWM")?.boardPin, isUno ? "9" : "18");
      defs.push(`#define SERVO_${idx}_PIN ${g}\nServo servo_${idx};`);
      setups.push(`  servo_${idx}.attach(SERVO_${idx}_PIN, 500, 2400);`);
      loops.push(`  servo_${idx}.write((int)(90 + 60 * sin(millis() * 0.002f)));`);
    } else if (p.type === "stepper") {
      const stepPin = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "STEP")?.boardPin, isUno ? "9" : "18");
      const dirPin = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "DIR")?.boardPin, isUno ? "8" : "19");
      defs.push(`#define STEPPER_${idx}_STEP ${stepPin}\n#define STEPPER_${idx}_DIR ${dirPin}`);
      setups.push(`  pinMode(STEPPER_${idx}_STEP, OUTPUT);\n  pinMode(STEPPER_${idx}_DIR, OUTPUT);\n  digitalWrite(STEPPER_${idx}_DIR, HIGH);`);
      loops.push(`  digitalWrite(STEPPER_${idx}_STEP, HIGH); delayMicroseconds(400); digitalWrite(STEPPER_${idx}_STEP, LOW);`);
    } else if (p.type === "sevenseg") {
      const g = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "DATA")?.boardPin, isUno ? "5" : "17");
      defs.push(`#define SEVENSEG_${idx}_DATA ${g}`);
      setups.push(`  pinMode(SEVENSEG_${idx}_DATA, OUTPUT);`);
    } else if (p.type === "neopixel") {
      includes.add("#include <FastLED.h>");
      const cnt = p.props.ledCount || 8;
      const g = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "DIN")?.boardPin, isUno ? "6" : "16");
      defs.push(`#define NEO_${idx}_PIN ${g}\nCRGB leds_${idx}[${cnt}];`);
      setups.push(`  FastLED.addLeds<WS2812B, NEO_${idx}_PIN, GRB>(leds_${idx}, ${cnt});`);
      loops.push(`  fill_rainbow(leds_${idx}, ${cnt}, (millis() / 15) & 0xFF, 32); FastLED.show();`);
    } else if (p.type === "joystick") {
      const gx = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "VRX")?.boardPin, isUno ? "A0" : "34");
      const gy = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "VRY")?.boardPin, isUno ? "A1" : "35");
      defs.push(`#define JOY_${idx}_X ${gx}\n#define JOY_${idx}_Y ${gy}`);
      loops.push(`  int joyX_${idx} = analogRead(JOY_${idx}_X); int joyY_${idx} = analogRead(JOY_${idx}_Y);`);
    } else if (p.type === "rotary") {
      const clk = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "CLK")?.boardPin, isUno ? "2" : "32");
      const dt = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "DT")?.boardPin, isUno ? "3" : "33");
      defs.push(`#define ENC_${idx}_CLK ${clk}\n#define ENC_${idx}_DT ${dt}`);
      setups.push(`  pinMode(ENC_${idx}_CLK, INPUT_PULLUP);\n  pinMode(ENC_${idx}_DT, INPUT_PULLUP);`);
    } else if (p.type === "dht22") {
      includes.add("#include <DHT.h>");
      const g = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "DATA")?.boardPin, isUno ? "4" : "14");
      defs.push(`DHT dht_${idx}(${g}, DHT22);`);
      setups.push(`  dht_${idx}.begin();`);
      loops.push(`  float temp_${idx} = dht_${idx}.readTemperature();`);
    } else if (p.type === "mpu6050") {
      ensureWireInit();
      includes.add("#include <Adafruit_MPU6050.h>");
      const addr = p.props.i2cAddr || "0x68";
      defs.push(`Adafruit_MPU6050 mpu_${idx};`);
      setups.push(`  mpu_${idx}.begin(${addr});`);
      loops.push(`  sensors_event_t a_${idx}, g_${idx}, t_${idx}; mpu_${idx}.getEvent(&a_${idx}, &g_${idx}, &t_${idx});`);
    } else if (p.type === "bme280") {
      ensureWireInit();
      includes.add("#include <Adafruit_BME280.h>");
      const addr = p.props.i2cAddr || "0x76";
      defs.push(`Adafruit_BME280 bme_${idx};`);
      setups.push(`  bme_${idx}.begin(${addr});`);
      loops.push(`  float press_${idx}_hPa = bme_${idx}.readPressure() * 0.01f;`);
    } else if (p.type === "vl53l0x") {
      ensureWireInit();
      includes.add("#include <Adafruit_VL53L0X.h>");
      defs.push(`Adafruit_VL53L0X tof_${idx};`);
      setups.push(`  tof_${idx}.begin();`);
      loops.push(`  VL53L0X_RangingMeasurementData_t m_${idx}; tof_${idx}.rangingTest(&m_${idx}, false);`);
    } else if (p.type === "ina219") {
      ensureWireInit();
      includes.add("#include <Adafruit_INA219.h>");
      const addr = p.props.i2cAddr || "0x40";
      defs.push(`Adafruit_INA219 ina_${idx}(${addr});`);
      setups.push(`  ina_${idx}.begin();`);
      loops.push(`  float busV_${idx} = ina_${idx}.getBusVoltage_V(); float currMa_${idx} = ina_${idx}.getCurrent_mA();`);
    } else if (p.type === "as5600") {
      ensureWireInit();
      includes.add("#include <AS5600.h>");
      defs.push(`AS5600 as5600_${idx};`);
      setups.push(`  as5600_${idx}.begin();`);
      loops.push(`  uint16_t rawAngle_${idx} = as5600_${idx}.readAngle();`);
    } else if (p.type === "pca9685") {
      ensureWireInit();
      includes.add("#include <Adafruit_PWMServoDriver.h>");
      const addr = p.props.i2cAddr || "0x40";
      defs.push(`Adafruit_PWMServoDriver pwm_${idx}(${addr});`);
      setups.push(`  pwm_${idx}.begin(); pwm_${idx}.setPWMFreq(50);`);
    } else if (p.type === "can_mcp2515") {
      includes.add("#include <SPI.h>");
      includes.add("#include <mcp_can.h>");
      const cs = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "CS")?.boardPin, isUno ? "10" : "5");
      defs.push(`MCP_CAN CAN_${idx}(${cs});`);
      setups.push(`  CAN_${idx}.begin(MCP_ANY, CAN_500KBPS, MCP_8MHZ);`);
    } else if (p.type === "ds3231") {
      ensureWireInit();
      includes.add("#include <RTClib.h>");
      defs.push(`RTC_DS3231 rtc_${idx};`);
      setups.push(`  rtc_${idx}.begin();`);
      loops.push(`  DateTime now_${idx} = rtc_${idx}.now();`);
    } else if (p.type === "soil_cap") {
      const g = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "AO")?.boardPin, isUno ? "A0" : "34");
      defs.push(`#define SOIL_${idx}_PIN ${g}`);
      loops.push(`  int soilPct_${idx} = constrain(map(analogRead(SOIL_${idx}_PIN), 3100, 1300, 0, 100), 0, 100);`);
    } else if (p.type === "max485") {
      const de = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "DE")?.boardPin, isUno ? "4" : "16");
      defs.push(`#define RS485_${idx}_DE_PIN ${de}`);
      setups.push(`  pinMode(RS485_${idx}_DE_PIN, OUTPUT);\n  digitalWrite(RS485_${idx}_DE_PIN, LOW); // RX mode`);
      loops.push(`  // Toggle RS485_${idx}_DE_PIN HIGH before Modbus TX, flush(), then LOW for RX`);
    } else if (p.type === "nrf24") {
      includes.add("#include <SPI.h>");
      includes.add("#include <RF24.h>");
      const ce = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "CE")?.boardPin, isUno ? "7" : "4");
      const csn = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "CSN")?.boardPin, isUno ? "8" : "5");
      defs.push(`RF24 radio_${idx}(${ce}, ${csn});`);
      setups.push(`  radio_${idx}.begin();`);
    } else if (p.type === "oled") {
      ensureWireInit();
      includes.add("#include <Adafruit_SSD1306.h>");
      const addr = p.props.i2cAddr || "0x3C";
      defs.push(`Adafruit_SSD1306 oled_${idx}(128, 64, &Wire, -1);`);
      setups.push(`  oled_${idx}.begin(SSD1306_SWITCHCAPVCC, ${addr});`);
      loops.push(`  oled_${idx}.clearDisplay(); oled_${idx}.setCursor(0,0); oled_${idx}.println("ASTRO LIVE"); oled_${idx}.display();`);
    } else if (p.type === "lcd1602" || p.type === "lcd2004") {
      ensureWireInit();
      includes.add("#include <LiquidCrystal_I2C.h>");
      const addr = p.props.i2cAddr || "0x27";
      const cols = p.type === "lcd2004" ? 20 : 16;
      const rows = p.type === "lcd2004" ? 4 : 2;
      defs.push(`LiquidCrystal_I2C lcd_${idx}(${addr}, ${cols}, ${rows});`);
      setups.push(`  lcd_${idx}.init(); lcd_${idx}.backlight();`);
      loops.push(`  lcd_${idx}.setCursor(0, 0); lcd_${idx}.print("ASTRO LIVE");`);
    } else if (p.type === "tft_ili9341") {
      includes.add("#include <SPI.h>");
      includes.add("#include <Adafruit_GFX.h>");
      includes.add("#include <Adafruit_ILI9341.h>");
      const cs = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "CS")?.boardPin, isUno ? "10" : "5");
      const dc = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "DC")?.boardPin, isUno ? "9" : "2");
      defs.push(`Adafruit_ILI9341 tft_${idx}(${cs}, ${dc});`);
      setups.push(`  tft_${idx}.begin(); tft_${idx}.setRotation(1); tft_${idx}.fillScreen(ILI9341_BLACK);`);
      loops.push(`  tft_${idx}.setCursor(10, 10); tft_${idx}.setTextColor(ILI9341_CYAN, ILI9341_BLACK); tft_${idx}.println("ASTRO TFT");`);
    } else if (p.type === "led_matrix") {
      includes.add("#include <LedControl.h>");
      const din = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "DIN")?.boardPin, isUno ? "11" : "23");
      const clk = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "CLK")?.boardPin, isUno ? "13" : "18");
      const cs = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "CS")?.boardPin, isUno ? "10" : "5");
      defs.push(`LedControl matrix_${idx}(${din}, ${clk}, ${cs}, 1);`);
      setups.push(`  matrix_${idx}.shutdown(0, false); matrix_${idx}.setIntensity(0, 6); matrix_${idx}.clearDisplay(0);`);
    } else if (p.type === "keypad4x4") {
      includes.add("#include <Keypad.h>");
      defs.push(`char lastKey_${idx} = 0; // Wire 4x4 Keypad rows & cols to GPIO`);
    } else if (p.type === "gps_neo6m") {
      includes.add("#include <TinyGPSPlus.h>");
      defs.push(`TinyGPSPlus gps_${idx};`);
      loops.push(`  while (Serial2.available()) gps_${idx}.encode(Serial2.read());`);
    } else if (p.type === "hx711") {
      includes.add("#include <HX711.h>");
      const dt = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "DT")?.boardPin, isUno ? "3" : "16");
      const sck = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "SCK")?.boardPin, isUno ? "2" : "4");
      defs.push(`HX711 scale_${idx};`);
      setups.push(`  scale_${idx}.begin(${dt}, ${sck}); scale_${idx}.set_scale(2280.f); scale_${idx}.tare();`);
      loops.push(`  float weightG_${idx} = scale_${idx}.get_units(1);`);
    } else if (p.type === "rfid_rc522") {
      includes.add("#include <SPI.h>");
      includes.add("#include <MFRC522.h>");
      const cs = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "SDA")?.boardPin, isUno ? "10" : "5");
      defs.push(`MFRC522 rfid_${idx}(${cs}, -1);`);
      setups.push(`  SPI.begin(); rfid_${idx}.PCD_Init();`);
      loops.push(`  if (rfid_${idx}.PICC_IsNewCardPresent() && rfid_${idx}.PICC_ReadCardSerial()) { Serial.println("RFID TAG"); }`);
    } else if (p.type === "sdcard") {
      includes.add("#include <SPI.h>");
      includes.add("#include <SD.h>");
      const cs = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "CS")?.boardPin, isUno ? "4" : "5");
      defs.push(`#define SD_${idx}_CS ${cs}`);
      setups.push(`  SD.begin(SD_${idx}_CS);`);
    } else if (p.type === "l298n") {
      const ena = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "ENA")?.boardPin, isUno ? "9" : "25");
      const in1 = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "IN1")?.boardPin, isUno ? "8" : "26");
      const in2 = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "IN2")?.boardPin, isUno ? "7" : "27");
      defs.push(`#define L298N_${idx}_ENA ${ena}
#define L298N_${idx}_IN1 ${in1}
#define L298N_${idx}_IN2 ${in2}`);
      setups.push(`  pinMode(L298N_${idx}_ENA, OUTPUT); pinMode(L298N_${idx}_IN1, OUTPUT); pinMode(L298N_${idx}_IN2, OUTPUT);`);
    } else if (p.type === "rgb_led") {
      const r = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "R")?.boardPin, isUno ? "9" : "25");
      const g = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "G")?.boardPin, isUno ? "10" : "26");
      const b = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "B")?.boardPin, isUno ? "11" : "27");
      defs.push(`#define RGB_${idx}_R ${r}\n#define RGB_${idx}_G ${g}\n#define RGB_${idx}_B ${b}`);
      setups.push(`  pinMode(RGB_${idx}_R, OUTPUT); pinMode(RGB_${idx}_G, OUTPUT); pinMode(RGB_${idx}_B, OUTPUT);`);
    } else if (p.type === "thermistor_ntc") {
      const ao = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "AO")?.boardPin, isUno ? "A0" : "34");
      defs.push(`#define NTC_${idx}_PIN ${ao}`);
      loops.push(`  float ntcC_${idx} = 1.0f / (log(10000.0f / max(1, 4095 - analogRead(NTC_${idx}_PIN))) / 3950.0f + 1.0f / 298.15f) - 273.15f;`);
    } else if (p.type === "hall_a3144") {
      const outPin = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "OUT")?.boardPin, isUno ? "2" : "15");
      defs.push(`#define HALL_${idx}_PIN ${outPin}`);
      setups.push(`  pinMode(HALL_${idx}_PIN, INPUT_PULLUP);`);
      loops.push(`  bool magnet_${idx} = (digitalRead(HALL_${idx}_PIN) == LOW);`);
    } else if (p.type === "buzzer_passive") {
      const pwmPin = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "PWM")?.boardPin, isUno ? "8" : "25");
      defs.push(`#define PIEZO_${idx}_PIN ${pwmPin}`);
      setups.push(`  pinMode(PIEZO_${idx}_PIN, OUTPUT);`);
      loops.push(`  tone(PIEZO_${idx}_PIN, 880, 120);`);
    } else if (p.type === "mq2_gas") {
      const ao = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "AO")?.boardPin, isUno ? "A2" : "35");
      defs.push(`#define MQ2_${idx}_PIN ${ao}`);
      loops.push(`  int mq2Ppm_${idx} = map(analogRead(MQ2_${idx}_PIN), 0, ${isUno ? "1023" : "4095"}, 0, 2000);`);
    } else if (p.type === "flame_ir") {
      const doPin = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "DO")?.boardPin, isUno ? "4" : "14");
      defs.push(`#define FLAME_${idx}_PIN ${doPin}`);
      setups.push(`  pinMode(FLAME_${idx}_PIN, INPUT);`);
      loops.push(`  bool flame_${idx} = (digitalRead(FLAME_${idx}_PIN) == LOW);`);
    } else if (p.type === "rain_drop") {
      const ao = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "AO")?.boardPin, isUno ? "A3" : "36");
      defs.push(`#define RAIN_${idx}_PIN ${ao}`);
      loops.push(`  int rainPct_${idx} = map(analogRead(RAIN_${idx}_PIN), ${isUno ? "1023" : "4095"}, 0, 0, 100);`);
    } else if (p.type === "ws2812_strip") {
      includes.add("#include <Adafruit_NeoPixel.h>");
      const din = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "DIN")?.boardPin, isUno ? "6" : "16");
      defs.push(`#define STRIP_${idx}_PIN ${din}\nAdafruit_NeoPixel strip_${idx}(8, STRIP_${idx}_PIN, NEO_GRB + NEO_KHZ800);`);
      setups.push(`  strip_${idx}.begin();\n  strip_${idx}.show();`);
      loops.push(`  strip_${idx}.rainbow((millis() * 32) & 0xFFFF);\n  strip_${idx}.show();`);
    } else if (p.type === "esp_cam") {
      const flashPin = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "FLASH")?.boardPin, "4");
      defs.push(`#define CAM_${idx}_FLASH_PIN ${flashPin}`);
      setups.push(`  pinMode(CAM_${idx}_FLASH_PIN, OUTPUT);\n  digitalWrite(CAM_${idx}_FLASH_PIN, LOW);`);
      loops.push(`  // Trigger CAM_${idx}_FLASH_PIN HIGH during OV2640 frame capture`);
    } else if (p.type === "optocoupler_pc817") {
      const inPin = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "ANODE")?.boardPin, isUno ? "7" : "25");
      defs.push(`#define OPTO_${idx}_PIN ${inPin}`);
      setups.push(`  pinMode(OPTO_${idx}_PIN, OUTPUT);`);
    } else if (p.type === "current_acs712") {
      const outPin = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "OUT")?.boardPin, isUno ? "A1" : "35");
      defs.push(`#define ACS712_${idx}_PIN ${outPin}`);
      loops.push(`  float amps_${idx} = ((analogRead(ACS712_${idx}_PIN) / ${isUno ? "1023.0f) * 5.0f - 2.5f" : "4095.0f) * 3.3f - 1.65f"}) / 0.066f;`);
    } else if (p.type === "solenoid_lock") {
      const inPin = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "IN")?.boardPin, isUno ? "8" : "26");
      defs.push(`#define SOLENOID_${idx}_PIN ${inPin}`);
      setups.push(`  pinMode(SOLENOID_${idx}_PIN, OUTPUT);\n  digitalWrite(SOLENOID_${idx}_PIN, LOW);`);
    } else if (p.type === "lora_sx1278") {
      includes.add("#include <SPI.h>");
      includes.add("#include <LoRa.h>");
      const csPin = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "CS")?.boardPin, isUno ? "10" : "5");
      defs.push(`#define LORA_${idx}_CS ${csPin}`);
      setups.push(`  LoRa.setPins(LORA_${idx}_CS, -1, -1);\n  LoRa.begin(433E6);`);
      loops.push(`  LoRa.beginPacket(); LoRa.print("ASTRO_TEL"); LoRa.endPacket();`);
    } else if (p.type === "pot_slide") {
      const sigPin = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "SIG")?.boardPin, isUno ? "A1" : "34");
      defs.push(`#define FADER_${idx}_PIN ${sigPin}`);
      loops.push(`  int faderPct_${idx} = map(analogRead(FADER_${idx}_PIN), 0, ${isUno ? "1023" : "4095"}, 0, 100);`);
    } else if (p.type === "dip_switch4") {
      const s1 = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "S1")?.boardPin, isUno ? "2" : "13");
      defs.push(`#define DIP_${idx}_S1 ${s1}`);
      setups.push(`  pinMode(DIP_${idx}_S1, INPUT_PULLUP);`);
      loops.push(`  uint8_t dipBit0_${idx} = (digitalRead(DIP_${idx}_S1) == LOW) ? 1 : 0;`);
    } else if (p.type === "oled_sh1106") {
      ensureWireInit();
      includes.add("#include <Adafruit_GFX.h>");
      includes.add("#include <Adafruit_SH110X.h>");
      defs.push(`Adafruit_SH1106G sh1106_${idx}(128, 64, &Wire, -1);`);
      setups.push(`  sh1106_${idx}.begin(${p.props.i2cAddr || "0x3C"}, true);\n  sh1106_${idx}.clearDisplay();\n  sh1106_${idx}.display();`);
    } else if (p.type === "fan_pwm") {
      const pwmPin = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "PWM")?.boardPin, isUno ? "9" : "25");
      defs.push(`#define FAN_${idx}_PWM ${pwmPin}`);
      setups.push(`  pinMode(FAN_${idx}_PWM, OUTPUT);`);
      loops.push(`  analogWrite(FAN_${idx}_PWM, 180); // Thermal PWM duty (0..255)`);
    } else if (p.type === "bluetooth_hc05") {
      const txPin = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "TX")?.boardPin, isUno ? "10" : "16");
      const rxPin = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "RX")?.boardPin, isUno ? "11" : "17");
      if (isUno) {
        includes.add("#include <SoftwareSerial.h>");
        defs.push(`SoftwareSerial btSerial_${idx}(${txPin}, ${rxPin});`);
        setups.push(`  btSerial_${idx}.begin(9600);`);
      } else {
        setups.push(`  Serial2.begin(9600, SERIAL_8N1, ${txPin}, ${rxPin}); // HC-05 SPP`);
      }
    } else if (p.type === "stepper_tmc2209") {
      includes.add("#include <TMCStepper.h>");
      const stepPin = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "STEP")?.boardPin, isUno ? "3" : "18");
      const dirPin = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "DIR")?.boardPin, isUno ? "4" : "19");
      defs.push(`#define TMC_${idx}_STEP ${stepPin}\n#define TMC_${idx}_DIR ${dirPin}`);
      setups.push(`  pinMode(TMC_${idx}_STEP, OUTPUT);\n  pinMode(TMC_${idx}_DIR, OUTPUT);`);
      loops.push(`  digitalWrite(TMC_${idx}_STEP, HIGH); delayMicroseconds(600); digitalWrite(TMC_${idx}_STEP, LOW);`);
    } else if (p.type === "lidar_tfmini") {
      const txPin = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "TX")?.boardPin, isUno ? "10" : "16");
      const rxPin = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "RX")?.boardPin, isUno ? "11" : "17");
      setups.push(isUno ? `  // TFmini-S LiDAR UART (${txPin}, ${rxPin}) @ 115200` : `  Serial2.begin(115200, SERIAL_8N1, ${txPin}, ${rxPin}); // TFmini-S LiDAR`);
      loops.push(`  // Read 9-byte 0x59 0x59 TFmini-S LiDAR frame`);
    } else if (p.type === "ina226_power") {
      ensureWireInit();
      includes.add("#include <INA226_WE.h>");
      defs.push(`INA226_WE ina226_${idx}(${p.props.i2cAddr || "0x41"});`);
      setups.push(`  ina226_${idx}.init();`);
      loops.push(`  float busV_${idx} = ina226_${idx}.getBusVoltage_V();\n  float currA_${idx} = ina226_${idx}.getCurrent_mA() / 1000.0f;`);
    } else if (p.type === "dac_mcp4725") {
      ensureWireInit();
      includes.add("#include <Adafruit_MCP4725.h>");
      defs.push(`Adafruit_MCP4725 dac_${idx};`);
      setups.push(`  dac_${idx}.begin(${p.props.i2cAddr || "0x60"});`);
      loops.push(`  dac_${idx}.setVoltage(2048, false); // 12-bit analog out`);
    } else if (p.type === "ads1115_adc") {
      ensureWireInit();
      includes.add("#include <Adafruit_ADS1X15.h>");
      defs.push(`Adafruit_ADS1115 ads_${idx};`);
      setups.push(`  ads_${idx}.begin(${p.props.i2cAddr || "0x48"});`);
      loops.push(`  int16_t adc0_${idx} = ads_${idx}.readADC_SingleEnded(0);`);
    } else if (p.type === "esc_bldc") {
      includes.add(isUno ? "#include <Servo.h>" : "#include <ESP32Servo.h>");
      const pwmPin = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, "PWM")?.boardPin, isUno ? "9" : "26");
      defs.push(`#define ESC_${idx}_PIN ${pwmPin}\nServo esc_${idx};`);
      setups.push(`  esc_${idx}.attach(ESC_${idx}_PIN, 1000, 2000);\n  esc_${idx}.writeMicroseconds(1000); // Arm ESC`);
      loops.push(`  esc_${idx}.writeMicroseconds(1450);`);
    } else if (p.type === "transistor_2n2222" || p.type === "mosfet_irf520" || p.type === "motor" || p.type === "relay" || p.type === "buzzer") {
      const pinId = p.type === "motor" ? "PWM" : p.type === "relay" ? "IN" : p.type === "transistor_2n2222" ? "B" : "SIG";
      const g = formatBoardPinMacro(mcu?.type, findConnectedBoardPin(parts, wires, p.uid, pinId)?.boardPin, isUno ? "10" : "19");
      defs.push(`#define ${p.type.toUpperCase()}_${idx}_PIN ${g}`);
      setups.push(`  pinMode(${p.type.toUpperCase()}_${idx}_PIN, OUTPUT);`);
    }
  });

  return `// Auto-generated by ASTRO Circuit Lab (${mcu?.label || "ESP32"})
${Array.from(includes).join("\n")}

${defs.join("\n")}

void setup() {
  Serial.begin(115200);
${setups.join("\n")}
  Serial.println("[ASTRO LAB] Circuit initialized");
}

void loop() {
  static uint32_t lastTick = 0;
  if (millis() - lastTick < 20UL) return; // 50 Hz deterministic loop
  lastTick = millis();

${loops.join("\n")}
}
`;
}

export function renderLogicAnalyzerCanvas(
  canvas: HTMLCanvasElement,
  channels: Map<string, LogicChannel>,
  vcc = 3.3
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  if (w <= 0 || h <= 0) return;

  ctx.fillStyle = "#060910";
  ctx.fillRect(0, 0, w, h);

  const list = Array.from(channels.values());
  const startX = 148;
  const rightPad = 34;
  const plotW = Math.max(40, w - startX - rightPad);
  const headerH = 14;

  // Vertical timebase grid lines (8 divisions = 4.0s window @ 50ms/sample * 80 samples)
  const divs = 8;
  ctx.save();
  ctx.strokeStyle = "rgba(148, 163, 184, 0.11)";
  ctx.lineWidth = 1;
  ctx.setLineDash([2, 3]);
  for (let d = 0; d <= divs; d++) {
    const gx = Math.round(startX + (d / divs) * plotW) + 0.5;
    ctx.beginPath();
    ctx.moveTo(gx, headerH);
    ctx.lineTo(gx, h);
    ctx.stroke();
  }
  ctx.restore();

  // Header bar with timebase & logic rail scale
  ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
  ctx.fillRect(0, 0, w, headerH);
  ctx.fillStyle = "#64748b";
  ctx.font = '9px "JetBrains Mono", monospace';
  ctx.fillText("CHANNEL / PIN", 8, 10);
  ctx.fillText("500ms/div (4.0s window)", startX + 4, 10);
  ctx.textAlign = "right";
  ctx.fillText(`${vcc.toFixed(1)}V RAIL`, w - 6, 10);
  ctx.textAlign = "left";

  if (list.length === 0) {
    ctx.fillStyle = "#64748b";
    ctx.font = '11px "JetBrains Mono", monospace';
    ctx.fillText("Logic Analyzer: Run simulation to capture live GPIO / PWM traces...", 14, (h + headerH) / 2 + 4);
    return;
  }

  const availH = Math.max(24, h - headerH);
  const rowH = Math.floor(availH / list.length);

  list.forEach((ch, idx) => {
    const rowTop = headerH + idx * rowH;
    const padY = Math.max(3, Math.min(6, Math.floor(rowH * 0.16)));
    const yTop = rowTop + padY;
    const traceH = Math.max(8, rowH - padY * 2);
    const yBot = yTop + traceH;

    // Channel gutter background
    ctx.fillStyle = idx % 2 === 0 ? "rgba(15, 23, 42, 0.55)" : "rgba(10, 14, 24, 0.55)";
    ctx.fillRect(0, rowTop, startX - 2, rowH);

    // Row divider
    ctx.strokeStyle = "rgba(255,255,255,0.07)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, rowTop + rowH);
    ctx.lineTo(w, rowTop + rowH);
    ctx.stroke();

    // Subtle 0V baseline & HIGH rail guide
    ctx.strokeStyle = "rgba(148,163,184,0.12)";
    ctx.beginPath();
    ctx.moveTo(startX, yBot);
    ctx.lineTo(startX + plotW, yBot);
    ctx.stroke();

    // Color swatch pill + clear pin name + live voltage
    ctx.fillStyle = ch.color;
    ctx.fillRect(6, rowTop + Math.max(3, Math.floor((rowH - 10) / 2)), 3, Math.min(10, rowH - 6));

    ctx.fillStyle = "#e2e8f0";
    ctx.font = 'bold 10px "JetBrains Mono", monospace';
    const textY = rowTop + Math.floor(rowH / 2) + 3.5;
    const shortLbl = ch.label.length > 10 ? ch.label.slice(0, 10) : ch.label;
    ctx.fillText(shortLbl, 14, textY);

    const vText = Number.isFinite(ch.voltage) ? `${ch.voltage.toFixed(1)}V` : "0.0V";
    const highCount = ch.samples.filter((s) => s >= 0.5).length;
    const dutyPct = ch.samples.length > 0 ? Math.round((highCount / ch.samples.length) * 100) : 0;
    let risingEdges = 0;
    for (let si = 1; si < ch.samples.length; si++) {
      if (ch.samples[si - 1] < 0.5 && ch.samples[si] >= 0.5) risingEdges++;
    }
    const freqHz = risingEdges / 4.0; // 4.0s window
    const metricText = freqHz >= 0.25 ? `${vText} ${freqHz.toFixed(1)}Hz` : `${vText} ${dutyPct}%`;
    ctx.fillStyle = ch.color;
    ctx.font = '9px "JetBrains Mono", monospace';
    ctx.textAlign = "right";
    ctx.fillText(metricText, startX - 6, textY);
    ctx.textAlign = "left";

    // Right voltage scale ticks (HI / 0V)
    ctx.fillStyle = "rgba(148,163,184,0.55)";
    ctx.font = '8px "JetBrains Mono", monospace';
    if (rowH >= 20) {
      ctx.fillText(`${vcc.toFixed(1)}V`, startX + plotW + 4, yTop + 6);
      ctx.fillText("0V", startX + plotW + 4, yBot);
    } else {
      ctx.fillText(`${vcc.toFixed(0)}V`, startX + plotW + 4, textY);
    }

    // Translucent area fill + crisp waveform trace
    ctx.beginPath();
    ch.samples.forEach((v, sIdx) => {
      const x = startX + (sIdx / Math.max(1, ch.samples.length - 1)) * plotW;
      const y = yBot - v * traceH;
      if (sIdx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = ch.color;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Soft fill beneath trace
    ctx.lineTo(startX + plotW, yBot);
    ctx.lineTo(startX, yBot);
    ctx.closePath();
    ctx.save();
    ctx.globalAlpha = 0.12;
    ctx.fillStyle = ch.color;
    ctx.fill();
    ctx.restore();
  });
}

/**
 * Exports captured Logic Analyzer channels to IEEE 1364 Value Change Dump (.vcd) format,
 * compatible with PulseView / sigrok and GTKWave (inspired by Wokwi Logic Analyzer).
 */
export function exportLogicChannelsToVcd(
  channels: Map<string, LogicChannel>,
  samplePeriodMs = 50
): string {
  const list = Array.from(channels.values());
  const safePeriodMs = Number.isFinite(samplePeriodMs) && samplePeriodMs > 0 ? Math.round(samplePeriodMs) : 50;
  const lines: string[] = [
    "$version ASTRO Circuit Lab Logic Analyzer $end",
    "$timescale 1ms $end",
    "$scope module astro_mcu $end",
  ];

  const symbols = list.map((ch, idx) => {
    const sym = String.fromCharCode(33 + (idx % 90)); // '!' .. '~'
    const safeName = ch.label.replace(/[^A-Za-z0-9_]/g, "_") || `CH${idx}`;
    lines.push(`$var wire 1 ${sym} ${safeName} $end`);
    return { sym, ch };
  });

  lines.push("$upscope $end");
  lines.push("$enddefinitions $end");

  const maxSamples = list.reduce((m, c) => Math.max(m, c.samples.length), 0);
  if (symbols.length === 0 || maxSamples === 0) {
    lines.push("#0");
    return lines.join("\n") + "\n";
  }

  const prevBit: (number | null)[] = symbols.map(() => null);
  for (let i = 0; i < maxSamples; i++) {
    const changes: string[] = [];
    symbols.forEach(({ sym, ch }, idx) => {
      const raw = ch.samples[i] ?? 0;
      const bit = Number.isFinite(raw) && raw >= 0.5 ? 1 : 0;
      if (i === 0 || prevBit[idx] !== bit) {
        changes.push(`${bit}${sym}`);
        prevBit[idx] = bit;
      }
    });
    if (changes.length > 0) {
      lines.push(`#${i * safePeriodMs}`);
      if (i === 0) {
        lines.push("$dumpvars");
        lines.push(...changes);
        lines.push("$end");
      } else {
        lines.push(...changes);
      }
    }
  }
  lines.push(`#${maxSamples * safePeriodMs}`);
  return lines.join("\n") + "\n";
}

export interface CircuitPowerBudget {
  totalMa: number;
  usbOverload: boolean;
  summary: string;
}

const TYPICAL_PART_CURRENT_MA: Record<string, number> = {
  esp32: 120,
  esp32s3: 130,
  uno: 45,
  nano: 35,
  mega: 65,
  teensy41: 110,
  pico: 40,
  stm32: 45,
  led: 12,
  neopixel: 160,
  sevenseg: 40,
  oled: 20,
  lcd1602: 25,
  lcd2004: 35,
  tft_ili9341: 85,
  led_matrix: 120,
  servo: 250,
  pca9685: 15,
  stepper: 650,
  motor: 450,
  l298n: 300,
  mosfet_irf520: 150,
  relay: 75,
  buzzer: 30,
  gps_neo6m: 45,
  rfid_rc522: 26,
  sdcard: 60,
  can_mcp2515: 15,
  max485: 15,
  nrf24: 18,
  ultrasonic: 15,
  vl53l0x: 20,
  mpu6050: 4,
  bme280: 1,
  as5600: 7,
  ina219: 2,
  dht22: 2,
  hx711: 2,
  ds3231: 1,
  soil_cap: 5,
  pir: 2,
  buzzer_passive: 25,
  mq2_gas: 150,
  flame_ir: 10,
  rain_drop: 5,
  ws2812_strip: 180,
  esp_cam: 220,
  optocoupler_pc817: 12,
  current_acs712: 10,
  solenoid_lock: 450,
  lora_sx1278: 120,
  bus_bar: 0,
  pot_slide: 1,
  dip_switch4: 1,
  oled_sh1106: 25,
  fan_pwm: 220,
  bluetooth_hc05: 40,
  stepper_tmc2209: 800,
  lidar_tfmini: 140,
  ina226_power: 2,
  dac_mcp4725: 1,
  ads1115_adc: 1,
  esc_bldc: 1200,
};

/** Estimates real-time total circuit current draw (mA) and flags USB 500mA overload. */
export function estimateCircuitPowerBudget(parts: WorkbenchPart[]): CircuitPowerBudget {
  let totalMa = 0;
  for (const p of parts) {
    if (p.type === "motor" && typeof p.state.currentMa === "number" && p.state.currentMa > 0) {
      totalMa += p.state.currentMa;
    } else if (p.type === "led" && typeof p.state.currentMa === "number" && p.state.currentMa > 0) {
      totalMa += p.state.currentMa;
    } else if (p.type === "neopixel") {
      totalMa += (p.props.ledCount || 8) * 18;
    } else {
      totalMa += TYPICAL_PART_CURRENT_MA[p.type] ?? 1;
    }
  }
  totalMa = Math.round(totalMa);
  const usbOverload = totalMa > 500;
  const summary = usbOverload
    ? `~${totalMa} mA (>500mA USB — Use External BEC!)`
    : `~${totalMa} mA / 500mA USB`;
  return { totalMa, usbOverload, summary };
}

/** Generates a clean Markdown Bill of Materials (BOM) table for the current Circuit Lab schematic. */
export function generateLabBomMarkdown(parts: WorkbenchPart[], wires: Wire[]): string {
  const budget = estimateCircuitPowerBudget(parts);
  const rows = new Map<string, { name: string; category: string; spec: string; qty: number; estMa: number }>();
  for (const p of parts) {
    const specParts: string[] = [];
    if (p.props.ohms) specParts.push(`${p.props.ohms}Ω`);
    if (p.props.microFarads) specParts.push(`${p.props.microFarads}µF`);
    if (p.props.i2cAddr) specParts.push(`I2C ${p.props.i2cAddr}`);
    if (p.props.voltage) specParts.push(`${p.props.voltage}V`);
    if (p.props.servoModel) specParts.push(p.props.servoModel);
    if (p.props.ledCount) specParts.push(`${p.props.ledCount} LEDs`);
    const spec = specParts.join(", ") || "—";
    const key = `${p.type}|${spec}`;
    const prev = rows.get(key);
    const estMa = TYPICAL_PART_CURRENT_MA[p.type] ?? 1;
    if (prev) {
      prev.qty += 1;
    } else {
      rows.set(key, { name: p.label, category: p.category, spec, qty: 1, estMa });
    }
  }
  const lines = [
    `# ASTRO Circuit Lab — Bill of Materials (BOM)`,
    `- **Components**: ${parts.length} (${wires.length} jumper wires)`,
    `- **Estimated Peak Current**: ${budget.summary}`,
    ``,
    `| Qty | Component | Category | Specs / Addr | Est. Current |`,
    `|---:|---|---|---|---:|`,
  ];
  for (const r of rows.values()) {
    lines.push(`| ${r.qty} | ${r.name} | ${r.category} | ${r.spec} | ${r.estMa * r.qty} mA |`);
  }
  return lines.join("\n") + "\n";
}

export interface AutoWireEdge {
  fromUid: string;
  fromPin: string;
  toUid: string;
  toPin: string;
  color: string;
}

/**
 * Computes an automatic, collision-free wiring plan from a target component to the active MCU board.
 * Routes VCC -> 3V3/5V, GND -> GND, SDA/SCL -> I2C pins, SPI -> MOSI/SCK, and Signal/PWM/Analog -> free GPIOs.
 */
export function computeAutoWirePlan(
  parts: WorkbenchPart[],
  wires: Wire[],
  targetUid: string
): AutoWireEdge[] {
  const mcu = parts.find((p) => p.uid === "mcu-board");
  const part = parts.find((p) => p.uid === targetUid);
  if (!mcu || !part || part.uid === "mcu-board") return [];

  const isAlreadyWired = (uid: string, pinId: string) =>
    wires.some((w) => (w.fromUid === uid && w.fromPin === pinId) || (w.toUid === uid && w.toPin === pinId));

  const usedMcuGpios = new Set<string>();
  for (const w of wires) {
    if (w.fromUid === mcu.uid) usedMcuGpios.add(w.fromPin);
    if (w.toUid === mcu.uid) usedMcuGpios.add(w.toPin);
  }

  const pickMcuPin = (predicate: (p: PinDef) => boolean, allowShared = false): PinDef | undefined =>
    mcu.pins.find((mp) => predicate(mp) && (allowShared || !usedMcuGpios.has(mp.id)));

  const espInputOnly = new Set([34, 35, 36, 39]);
  const isSafeOutputMcuPin = (mp: PinDef) => {
    if (mp.gpio === undefined || mp.kind === "i2c" || mp.kind === "power" || mp.kind === "gnd") return false;
    if (mcu.type === "esp32" && (espInputOnly.has(mp.gpio) || mp.gpio === 12)) return false;
    return true;
  };

  const plan: AutoWireEdge[] = [];
  for (const pin of part.pins) {
    if (isAlreadyWired(part.uid, pin.id)) continue;
    const lbl = pin.label.toUpperCase();
    let targetPin: PinDef | undefined;
    let color = "#38bdf8";

    if (pin.kind === "gnd" || lbl === "GND" || lbl === "-") {
      targetPin = pickMcuPin((mp) => mp.kind === "gnd", true);
      color = "#64748b";
    } else if (pin.kind === "power" || lbl === "VCC" || lbl === "3V3" || lbl === "5V" || lbl === "12V" || lbl === "VIN") {
      const wants5v = lbl === "5V" || lbl === "12V" || lbl === "VIN";
      targetPin =
        pickMcuPin((mp) => mp.kind === "power" && (wants5v ? mp.label.includes("5V") : mp.label.includes("3V3")), true) ||
        pickMcuPin((mp) => mp.kind === "power", true);
      color = "#ef4444";
    } else if (pin.id === "SDA" || lbl === "SDA") {
      targetPin =
        pickMcuPin((mp) => mp.kind === "i2c" && /SDA|21|GPIO 8|GP4|PB7|A4/i.test(mp.label), true) ||
        pickMcuPin((mp) => mp.kind === "i2c", true);
      color = "#34d399";
    } else if (pin.id === "SCL" || lbl === "SCL") {
      targetPin =
        pickMcuPin((mp) => mp.kind === "i2c" && /SCL|22|GPIO 9|GP5|PB6|A5/i.test(mp.label), true) ||
        pickMcuPin((mp) => mp.kind === "i2c" && !/SDA|21|A4/i.test(mp.label), true);
      color = "#38bdf8";
    } else if (pin.kind === "analog" || lbl === "AO" || (lbl === "SIG" && (part.type === "pot" || part.type === "pot_slide"))) {
      targetPin = pickMcuPin((mp) => mp.kind === "analog") || pickMcuPin((mp) => mp.gpio !== undefined && mp.kind !== "i2c");
      color = "#f59e0b";
    } else if (pin.kind === "pwm" || lbl === "PWM" || lbl === "ENA") {
      targetPin = pickMcuPin((mp) => mp.kind === "pwm" && isSafeOutputMcuPin(mp)) || pickMcuPin(isSafeOutputMcuPin);
      color = "#a78bfa";
    } else {
      targetPin = pickMcuPin(isSafeOutputMcuPin) || pickMcuPin((mp) => mp.gpio !== undefined && mp.kind !== "i2c" && mp.kind !== "power" && mp.kind !== "gnd");
      color = "#38bdf8";
    }

    if (targetPin) {
      if (targetPin.kind !== "power" && targetPin.kind !== "gnd" && targetPin.kind !== "i2c") {
        usedMcuGpios.add(targetPin.id);
      }
      plan.push({
        fromUid: part.uid,
        fromPin: pin.id,
        toUid: mcu.uid,
        toPin: targetPin.id,
        color,
      });
    }
  }
  return plan;
}

export interface PartThermalInfo {
  tempC: number;
  watts: number;
  level: "cool" | "warm" | "hot" | "critical";
  color: string;
}

/**
 * Live FLIR-style Thermal / Power Dissipation Model for every placed component.
 * Estimates steady-state surface temperature (ambient 25C + P_dissipated * R_theta_JA).
 */
export function computePartThermalMap(
  parts: WorkbenchPart[],
  running: boolean,
  faultMode: LabFaultMode = "none"
): Map<string, PartThermalInfo> {
  const map = new Map<string, PartThermalInfo>();
  const ambient = 25;
  for (const p of parts) {
    let watts = 0.02;
    let rTheta = 42;
    if (!running) {
      map.set(p.uid, { tempC: ambient, watts: 0, level: "cool", color: "#3b82f6" });
      continue;
    }
    if (p.category === "MCU") {
      watts = p.type === "esp32" || p.type === "esp32s3" || p.type === "teensy41" ? 0.45 : 0.22;
      rTheta = 38;
    } else if (p.type === "motor") {
      const ma = p.state.currentMa && p.state.currentMa > 0 ? p.state.currentMa : 450;
      watts = (ma / 1000) * (faultMode === "motor_stall" ? 6.5 : 1.8);
      rTheta = 11;
    } else if (p.type === "l298n") {
      watts = faultMode === "motor_stall" ? 4.8 : 1.65;
      rTheta = 18;
    } else if (p.type === "mosfet_irf520") {
      const duty = (p.state.value ?? 40) / 100;
      watts = 0.3 + duty * 1.4;
      rTheta = 24;
    } else if (p.type === "buck") {
      watts = faultMode === "motor_stall" ? 2.4 : 0.85;
      rTheta = 28;
    } else if (p.type === "stepper") {
      watts = 2.6;
      rTheta = 14;
    } else if (p.type === "stepper_tmc2209") {
      watts = faultMode === "motor_stall" ? 3.8 : 1.45;
      rTheta = 18;
    } else if (p.type === "esc_bldc") {
      const pct = Math.max(0, Math.min(100, Number(p.state.value ?? 0))) / 100;
      watts = (faultMode === "motor_stall" ? 5.2 : 0.4 + pct * 2.8);
      rTheta = 14;
    } else if (p.type === "fan_pwm") {
      const duty = Math.min(1, Number(p.state.rpm ?? 0) / 3200);
      watts = 0.25 + duty * 1.9;
      rTheta = 16;
    } else if (p.type === "solenoid_lock") {
      watts = p.state.toggled ? 3.2 : 0.02;
      rTheta = 17;
    } else if (p.type === "mq2_gas") {
      watts = 0.85; // Built-in SnO2 5V heater coil
      rTheta = 38;
    } else if (p.type === "esp_cam") {
      watts = p.state.pressed ? 1.35 : 0.65;
      rTheta = 30;
    } else if (p.type === "servo") {
      watts = 0.9;
      rTheta = 25;
    } else if (p.type === "led") {
      const ma = p.state.currentMa ?? 12;
      watts = (ma / 1000) * 2.1;
      rTheta = ma > 30 ? 320 : 85;
    } else if (p.type === "tft_ili9341" || p.type === "led_matrix" || p.type === "neopixel" || p.type === "ws2812_strip") {
      watts = 0.52;
      rTheta = 34;
    } else if (p.type === "relay") {
      watts = p.state.toggled ? 0.38 : 0.03;
      rTheta = 40;
    } else {
      watts = ((TYPICAL_PART_CURRENT_MA[p.type] ?? 5) / 1000) * 3.3;
      rTheta = 45;
    }
    if (faultMode === "brownout" && p.category === "MCU") watts *= 1.25;
    const tempC = Math.round(Math.min(125, ambient + watts * rTheta));
    const level: PartThermalInfo["level"] =
      tempC >= 75 ? "critical" : tempC >= 52 ? "hot" : tempC >= 36 ? "warm" : "cool";
    const color =
      level === "critical" ? "#ef4444" : level === "hot" ? "#f97316" : level === "warm" ? "#eab308" : "#38bdf8";
    map.set(p.uid, { tempC, watts: Math.round(watts * 100) / 100, level, color });
  }
  return map;
}

export interface ConnectedNet {
  wireIds: Set<string>;
  nodeKeys: Set<string>;
  nodeCount: number;
}

/** BFS net tracer: finds all wires and pins electrically connected to a starting pin. */
export function traceConnectedNet(wires: Wire[], startUid: string, startPin: string): ConnectedNet {
  const wireIds = new Set<string>();
  const nodeKeys = new Set<string>();
  const queue: [string, string][] = [[startUid, startPin]];
  nodeKeys.add(`${startUid}::${startPin}`);

  while (queue.length > 0) {
    const [u, p] = queue.shift()!;
    for (const w of wires) {
      if (wireIds.has(w.id)) continue;
      if (w.fromUid === u && w.fromPin === p) {
        wireIds.add(w.id);
        const key = `${w.toUid}::${w.toPin}`;
        if (!nodeKeys.has(key)) {
          nodeKeys.add(key);
          queue.push([w.toUid, w.toPin]);
        }
      } else if (w.toUid === u && w.toPin === p) {
        wireIds.add(w.id);
        const key = `${w.fromUid}::${w.fromPin}`;
        if (!nodeKeys.has(key)) {
          nodeKeys.add(key);
          queue.push([w.fromUid, w.fromPin]);
        }
      }
    }
  }
  return { wireIds, nodeKeys, nodeCount: nodeKeys.size };
}

export interface CircuitHealthResult {
  score: number;
  grade: "OPTIMAL" | "GOOD" | "WARN" | "CRITICAL";
  color: string;
  floatingCount: number;
}

/** Computes a live 0–100 Circuit Readiness Score combining Electrical Guard, USB power budget, faults & floating parts. */
export function computeCircuitHealthScore(
  parts: WorkbenchPart[],
  wires: Wire[],
  audits: CircuitAuditItem[],
  faultMode: LabFaultMode = "none"
): CircuitHealthResult {
  let score = 100;
  for (const a of audits) {
    if (a.level === "err") score -= 35;
    else if (a.level === "warn") score -= 12;
  }
  const budget = estimateCircuitPowerBudget(parts);
  if (budget.usbOverload) score -= 15;
  if (faultMode !== "none") score -= 25;

  const wiredUids = new Set<string>();
  for (const w of wires) {
    wiredUids.add(w.fromUid);
    wiredUids.add(w.toUid);
  }
  let floatingCount = 0;
  for (const p of parts) {
    if (p.uid !== "mcu-board" && !wiredUids.has(p.uid)) floatingCount++;
  }
  score -= Math.min(20, floatingCount * 5);
  score = Math.max(0, Math.min(100, Math.round(score)));

  const grade: CircuitHealthResult["grade"] =
    score >= 90 ? "OPTIMAL" : score >= 70 ? "GOOD" : score >= 45 ? "WARN" : "CRITICAL";
  const color =
    grade === "OPTIMAL" ? "#34d399" : grade === "GOOD" ? "#38bdf8" : grade === "WARN" ? "#f59e0b" : "#f43f5e";
  return { score, grade, color, floatingCount };
}

/** Computes live pin voltage/signal badges (`3.3V`, `5.0V`, `0.0V`, `2.7V!`, `I2C`) for the schematic V-MAP overlay. */
export function computeLivePinVoltages(
  parts: WorkbenchPart[],
  wires: Wire[],
  running: boolean,
  faultMode: LabFaultMode = "none"
): Map<string, { label: string; color: string }> {
  const out = new Map<string, { label: string; color: string }>();
  const mcu = parts.find((p) => p.uid === "mcu-board");
  const baseVcc = mcu?.type === "uno" || mcu?.type === "nano" || mcu?.type === "mega" ? 5.0 : 3.3;
  const vcc = faultMode === "brownout" ? 2.7 : baseVcc;

  const wiredKeys = new Set<string>();
  for (const w of wires) {
    wiredKeys.add(`${w.fromUid}::${w.fromPin}`);
    wiredKeys.add(`${w.toUid}::${w.toPin}`);
  }

  for (const p of parts) {
    for (const pin of p.pins) {
      const key = `${p.uid}::${pin.id}`;
      if (!wiredKeys.has(key)) continue;
      if (pin.kind === "gnd") {
        out.set(key, { label: "0.0V", color: "#94a3b8" });
      } else if (pin.kind === "power") {
        const v = pin.voltage ? (faultMode === "brownout" ? Math.min(2.7, pin.voltage) : pin.voltage) : vcc;
        out.set(key, { label: faultMode === "brownout" ? `${v.toFixed(1)}V!` : `${v.toFixed(1)}V`, color: faultMode === "brownout" ? "#f43f5e" : "#fb7185" });
      } else if (pin.kind === "i2c") {
        out.set(key, { label: faultMode === "i2c_stuck" ? "0V LK" : running ? `${vcc.toFixed(1)}V` : "I2C", color: faultMode === "i2c_stuck" ? "#f43f5e" : "#34d399" });
      } else if (pin.kind === "pwm") {
        out.set(key, { label: running ? `${(vcc * 0.65).toFixed(1)}V~` : "0.0V", color: "#c084fc" });
      } else if (pin.kind === "analog") {
        const frac = p.state.value !== undefined ? Math.max(0, Math.min(1, p.state.value / 100)) : 0.5;
        out.set(key, { label: running ? `${(vcc * frac).toFixed(1)}V` : "ADC", color: "#fbbf24" });
      } else {
        out.set(key, { label: running ? `${vcc.toFixed(1)}V` : "0.0V", color: "#38bdf8" });
      }
    }
  }
  return out;
}

/** Smart Auto-Layout: neatly arranges Inputs/Sensors/Power on the left and Displays/Actuators/Comms on the right of the MCU. */
export function computeTidyCircuitLayout(parts: WorkbenchPart[]): Map<string, { x: number; y: number }> {
  const pos = new Map<string, { x: number; y: number }>();
  const mcu = parts.find((p) => p.uid === "mcu-board");
  const mcuX = 372;
  const mcuY = 56;
  if (mcu) pos.set(mcu.uid, { x: mcuX, y: mcuY });

  const leftParts = parts.filter((p) => p.uid !== "mcu-board" && (p.category === "INPUT" || p.category === "SENSOR" || p.category === "POWER" || p.category === "PASSIVE"));
  const rightParts = parts.filter((p) => p.uid !== "mcu-board" && !leftParts.includes(p));

  let ly = 36;
  for (const p of leftParts) {
    pos.set(p.uid, { x: Math.max(24, mcuX - p.w - 92), y: ly });
    ly += p.h + 28;
  }
  let ry = 36;
  const rightX = mcuX + (mcu?.w ?? 192) + 92;
  for (const p of rightParts) {
    pos.set(p.uid, { x: rightX, y: ry });
    ry += p.h + 28;
  }
  return pos;
}

/** Auto-wires ALL unwired components on the entire schematic to the MCU without pin collisions. */
export function computeAutoWireAllPlan(parts: WorkbenchPart[], existingWires: Wire[]): AutoWireEdge[] {
  const virtualWires: Wire[] = [...existingWires];
  const added: AutoWireEdge[] = [];
  let seq = 1;
  for (const p of parts) {
    if (p.uid === "mcu-board" || p.type === "resistor" || p.type === "capacitor" || p.type === "diode_1n4007") continue;
    const plan = computeAutoWirePlan(parts, virtualWires, p.uid);
    for (const edge of plan) {
      added.push(edge);
      virtualWires.push({ id: `aw-${seq++}`, ...edge });
    }
  }
  return added;
}

export interface I2cScanResult {
  found: { addr: string; label: string; uid: string }[];
  collisions: string[];
  busLocked: boolean;
  reportText: string;
}

/** Virtual `i2cdetect` bus scanner across 0x03..0x77 detecting wired I2C devices, address collisions & SDA stuck fault. */
export function scanLabI2cBus(
  parts: WorkbenchPart[],
  wires: Wire[],
  faultMode: LabFaultMode = "none"
): I2cScanResult {
  if (faultMode === "i2c_stuck") {
    return {
      found: [],
      collisions: [],
      busLocked: true,
      reportText: "[I2C SCAN] BUS LOCKED — SDA stuck LOW (ESP_ERR_TIMEOUT). Send 9 SCL recovery clocks.",
    };
  }
  const found: { addr: string; label: string; uid: string }[] = [];
  const byAddr = new Map<string, string[]>();
  const defaultAddr: Partial<Record<string, string>> = {
    oled: "0x3C",
    oled_sh1106: "0x3C",
    lcd1602: "0x27",
    lcd2004: "0x27",
    mpu6050: "0x68",
    ds3231: "0x68",
    bme280: "0x76",
    vl53l0x: "0x29",
    ina219: "0x40",
    ina226_power: "0x41",
    ads1115_adc: "0x48",
    dac_mcp4725: "0x60",
    as5600: "0x36",
    pca9685: "0x40",
  };
  for (const p of parts) {
    const def = defaultAddr[p.type];
    if (!def) continue;
    const hasSda = !!findConnectedBoardPin(parts, wires, p.uid, "SDA");
    if (!hasSda) continue;
    const addr = (p.props.i2cAddr || def).toUpperCase();
    found.push({ addr, label: p.label, uid: p.uid });
    const list = byAddr.get(addr) || [];
    list.push(p.label);
    byAddr.set(addr, list);
  }
  const collisions: string[] = [];
  byAddr.forEach((labels, addr) => {
    if (labels.length > 1) collisions.push(`${addr} (${labels.join(" + ")})`);
  });
  if (found.length === 0) {
    return { found, collisions, busLocked: false, reportText: "[I2C SCAN] 0 devices found on SDA/SCL." };
  }
  const devList = found.map((d) => `${d.addr}:${d.label}`).join(", ");
  const colWarn = collisions.length ? ` | COLLISION: ${collisions.join("; ")}` : " | Bus Clean";
  return {
    found,
    collisions,
    busLocked: false,
    reportText: `[I2C SCAN] Found ${found.length} device(s): ${devList}${colWarn}`,
  };
}

export interface DifferentialProbeResult {
  deltaV: number;
  va: number;
  vb: number;
  continuous: boolean;
  summary: string;
}

/** Virtual DMM differential probe measuring ΔV = V_A - V_B and continuity between any two schematic pins. */
export function measureDifferentialProbe(
  parts: WorkbenchPart[],
  wires: Wire[],
  pinA: { uid: string; pin: string },
  pinB: { uid: string; pin: string },
  running: boolean,
  faultMode: LabFaultMode = "none"
): DifferentialProbeResult {
  const vMap = computeLivePinVoltages(parts, wires, running, faultMode);
  const parseV = (uid: string, pinId: string): number => {
    const entry = vMap.get(`${uid}::${pinId}`);
    if (entry) {
      const m = entry.label.match(/([0-9.]+)/);
      if (m) return parseFloat(m[1]);
    }
    const p = parts.find((x) => x.uid === uid);
    const pn = p?.pins.find((x) => x.id === pinId);
    if (pn?.kind === "gnd") return 0;
    if (pn?.kind === "power") return faultMode === "brownout" ? 2.7 : pn.voltage ?? 3.3;
    return 0;
  };
  const va = parseV(pinA.uid, pinA.pin);
  const vb = parseV(pinB.uid, pinB.pin);
  const deltaV = Math.round((va - vb) * 100) / 100;
  const netA = traceConnectedNet(wires, pinA.uid, pinA.pin);
  const continuous = netA.nodeKeys.has(`${pinB.uid}::${pinB.pin}`);
  const summary = `PROBE dV=${deltaV >= 0 ? "+" : ""}${deltaV.toFixed(2)}V (A:${va.toFixed(1)}V B:${vb.toFixed(1)}V) · ${
    continuous ? "CONT: BEEP (0.0 Ohm)" : "CONT: OL (Open)"
  }`;
  return { deltaV, va, vb, continuous, summary };
}

/** Generates a complete Pin-to-Pin Wiring Table & SPICE-style Netlist in Markdown. */
export function generateWiringNetlistMarkdown(parts: WorkbenchPart[], wires: Wire[]): string {
  const lines = [
    `# ASTRO Circuit Lab — Pin-to-Pin Wiring Table & Netlist`,
    `- **Total Parts**: ${parts.length} | **Total Jumper Wires**: ${wires.length}`,
    ``,
    `| # | From Component | Pin | To Component | Pin | Wire Color |`,
    `|---:|---|---|---|---|---|`,
  ];
  wires.forEach((w, i) => {
    const pA = parts.find((p) => p.uid === w.fromUid);
    const pB = parts.find((p) => p.uid === w.toUid);
    const pinA = pA?.pins.find((pn) => pn.id === w.fromPin)?.label || w.fromPin;
    const pinB = pB?.pins.find((pn) => pn.id === w.toPin)?.label || w.toPin;
    lines.push(`| ${i + 1} | ${pA?.label || w.fromUid} | ${pinA} | ${pB?.label || w.toUid} | ${pinB} | \`${w.color}\` |`);
  });
  lines.forEach((l) => l);
  return lines.join("\n") + "\n";
}

export interface LabNetGroup {
  id: string;
  label: string;
  color: string;
  kind: "power" | "gnd" | "i2c" | "signal";
  wireIds: string[];
  wires: Wire[];
  nodeCount: number;
}

/** Groups all schematic jumper wires into connected electrical nets with semantic labels & colors. */
export function computeAllNets(parts: WorkbenchPart[], wires: Wire[]): LabNetGroup[] {
  const visitedWires = new Set<string>();
  const groups: LabNetGroup[] = [];
  const partMap = new Map(parts.map((p) => [p.uid, p]));

  for (const w of wires) {
    if (visitedWires.has(w.id)) continue;
    const traced = traceConnectedNet(wires, w.fromUid, w.fromPin);
    const netWires = wires.filter((x) => traced.wireIds.has(x.id));
    netWires.forEach((x) => visitedWires.add(x.id));

    let kind: LabNetGroup["kind"] = "signal";
    let label = "";
    const labels: string[] = [];

    for (const nk of traced.nodeKeys) {
      const [uid, pinId] = nk.split("::");
      const p = partMap.get(uid);
      const pn = p?.pins.find((x) => x.id === pinId);
      if (!pn) continue;
      if (pn.kind === "gnd") {
        kind = "gnd";
        label = "GND";
      } else if (pn.kind === "power" && kind !== "gnd") {
        kind = "power";
        label = pn.label.includes("3") ? "VCC_3V3" : pn.label.includes("12") ? "VIN_12V" : "VCC_5V";
      } else if (pn.kind === "i2c" && kind === "signal") {
        kind = "i2c";
        label = pn.label.toUpperCase().includes("SCL") ? "I2C_SCL" : "I2C_SDA";
      }
      if (p?.uid === "mcu-board") {
        labels.unshift(pn.label);
      } else {
        labels.push(`${p?.label.split(" ")[0] || uid}.${pn.label}`);
      }
    }

    if (!label) {
      label = labels[0] ? `NET_${labels[0].replace(/[^A-Za-z0-9_]/g, "")}` : `NET_${groups.length + 1}`;
    }

    const color =
      kind === "gnd"
        ? "#64748b"
        : kind === "power"
        ? "#ef4444"
        : kind === "i2c"
        ? "#22d3ee"
        : netWires[0]?.color || "#38bdf8";

    groups.push({
      id: `net-${groups.length + 1}`,
      label,
      color,
      kind,
      wireIds: netWires.map((x) => x.id),
      wires: netWires,
      nodeCount: traced.nodeKeys.size,
    });
  }

  const order: Record<LabNetGroup["kind"], number> = { power: 0, gnd: 1, i2c: 2, signal: 3 };
  return groups.sort((a, b) => order[a.kind] - order[b.kind] || b.wires.length - a.wires.length);
}

export interface McuPinStatusRow {
  pinId: string;
  label: string;
  kind: string;
  gpio?: number;
  connectedTo: string[];
  status: "free" | "used" | "shared" | "conflict";
  note: string;
}

/** Computes a complete MCU Pinout Utilization & Conflict Matrix for the active microcontroller. */
export function computeMcuPinoutMatrix(parts: WorkbenchPart[], wires: Wire[]): McuPinStatusRow[] {
  const mcu = parts.find((p) => p.uid === "mcu-board");
  if (!mcu) return [];
  const partMap = new Map(parts.map((p) => [p.uid, p]));
  const isEsp32 = mcu.type === "esp32" || mcu.type === "esp32s3";
  const espInputOnly = new Set([34, 35, 36, 39]);
  const espStrapping = new Set([0, 2, 12, 15]);

  return mcu.pins.map((pin) => {
    const connected: string[] = [];
    for (const w of wires) {
      if (w.fromUid === mcu.uid && w.fromPin === pin.id) {
        const other = partMap.get(w.toUid);
        connected.push(`${other?.label || w.toUid}.${w.toPin}`);
      } else if (w.toUid === mcu.uid && w.toPin === pin.id) {
        const other = partMap.get(w.fromUid);
        connected.push(`${other?.label || w.fromUid}.${w.fromPin}`);
      }
    }

    const shareable = pin.kind === "power" || pin.kind === "gnd" || pin.kind === "i2c";
    let status: McuPinStatusRow["status"] = "free";
    if (connected.length === 1) status = "used";
    else if (connected.length > 1) status = shareable ? "shared" : "conflict";

    let note = pin.kind.toUpperCase();
    if (pin.kind === "power") note = "Power Rail";
    else if (pin.kind === "gnd") note = "Common GND";
    else if (pin.kind === "i2c") note = "Shared I2C Bus";
    else if (isEsp32 && pin.gpio !== undefined && espInputOnly.has(pin.gpio)) note = "Input-Only ADC1";
    else if (isEsp32 && pin.gpio !== undefined && espStrapping.has(pin.gpio)) note = "Boot Strap Pin";

    return {
      pinId: pin.id,
      label: pin.label,
      kind: pin.kind,
      gpio: pin.gpio,
      connectedTo: connected,
      status,
      note,
    };
  });
}

export interface AnalogTraceChannel {
  id: string;
  label: string;
  unit: string;
  color: string;
  samples: number[];
  min: number;
  max: number;
}

/** Records live analog telemetry traces (Voltage, Current, Temp, LiDAR, RPM, DAC) for the Analog Oscilloscope. */
export function recordAnalogTraces(
  parts: WorkbenchPart[],
  analogHistory: Map<string, AnalogTraceChannel>
): void {
  const push = (id: string, label: string, unit: string, color: string, val: number) => {
    let ch = analogHistory.get(id);
    if (!ch) {
      ch = { id, label, unit, color, samples: [], min: val, max: val };
      analogHistory.set(id, ch);
    }
    ch.samples.push(val);
    if (ch.samples.length > 140) ch.samples.shift();
    ch.min = Math.min(...ch.samples);
    ch.max = Math.max(...ch.samples);
  };

  for (const p of parts) {
    if (p.type === "pot" || p.type === "pot_slide") {
      push(`pot-${p.uid}`, p.type === "pot_slide" ? "FADER" : "POT", "%", "#f59e0b", Number(p.state.value ?? 50));
    } else if (p.type === "thermistor_ntc" || p.type === "dht22" || p.type === "bme280") {
      push(`temp-${p.uid}`, "TEMP", "°C", "#fb7185", Number(p.state.value ?? 25));
    } else if (p.type === "fan_pwm" || p.type === "motor") {
      push(`rpm-${p.uid}`, p.type === "fan_pwm" ? "FAN" : "MOTOR", "RPM", "#38bdf8", Number(p.state.rpm ?? 0));
    } else if (p.type === "lidar_tfmini") {
      push(`lidar-${p.uid}`, "LIDAR", "cm", "#f43f5e", Number(p.state.value ?? 185));
    } else if (p.type === "ina226_power" || p.type === "ina219") {
      push(`pwr-${p.uid}`, p.type === "ina226_power" ? "INA226" : "INA219", p.type === "ina226_power" ? "A" : "mA", "#4ade80", Number(p.state.value2 ?? 0));
    } else if (p.type === "dac_mcp4725") {
      push(`dac-${p.uid}`, "DAC", "V", "#fde047", Number(p.state.value ?? 1.65));
    } else if (p.type === "ads1115_adc") {
      push(`adc-${p.uid}`, "ADS16b", "V", "#22d3ee", Number(p.state.value ?? 2.48));
    } else if (p.type === "current_acs712") {
      push(`acs-${p.uid}`, "ACS30A", "A", "#a78bfa", Number(p.state.value ?? 1.8));
    } else if (p.type === "esc_bldc") {
      push(`esc-${p.uid}`, "ESC", "%", "#fb923c", Number(p.state.value ?? 0));
    }
  }
}

/** Renders up to 4 live smooth analog waveforms onto the bottom Oscilloscope canvas. */
export function renderAnalogScopeCanvas(
  canvas: HTMLCanvasElement,
  analogHistory: Map<string, AnalogTraceChannel>
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.fillStyle = "#05080f";
  ctx.fillRect(0, 0, w, h);

  // Graticule grid
  ctx.strokeStyle = "rgba(56, 189, 248, 0.09)";
  ctx.lineWidth = 1;
  for (let gx = 40; gx < w; gx += 48) {
    ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, h); ctx.stroke();
  }
  for (let gy = 24; gy < h; gy += 24) {
    ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke();
  }

  const chans = Array.from(analogHistory.values()).slice(0, 4);
  if (chans.length === 0) {
    ctx.fillStyle = "#64748b";
    ctx.font = "11px 'JetBrains Mono', monospace";
    ctx.fillText("ANALOG SCOPE — Run simulation with sensors, DAC, ADC, Fan or LiDAR to plot live curves.", 14, h / 2 + 4);
    return;
  }

  const plotLeft = 10;
  const plotRight = w - 118;
  const plotW = Math.max(80, plotRight - plotLeft);

  chans.forEach((ch, idx) => {
    const samples = ch.samples;
    if (samples.length < 2) return;
    const lo = Math.min(ch.min, ch.max - 1);
    const hi = Math.max(ch.max, lo + 1);
    const span = hi - lo;

    ctx.strokeStyle = ch.color;
    ctx.lineWidth = 1.75;
    ctx.beginPath();
    samples.forEach((v, i) => {
      const x = plotLeft + (i / Math.max(1, samples.length - 1)) * plotW;
      const y = h - 12 - ((v - lo) / span) * (h - 24);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    const latest = samples[samples.length - 1];
    const rowY = 18 + idx * 24;
    ctx.fillStyle = ch.color;
    ctx.fillRect(plotRight + 8, rowY - 8, 7, 7);
    ctx.font = "10px 'JetBrains Mono', monospace";
    ctx.fillText(`${ch.label}: ${latest.toFixed(latest >= 100 ? 0 : 2)}${ch.unit}`, plotRight + 19, rowY);
  });
}

export interface AutoFixResult {
  fixedCount: number;
  summary: string[];
  addedParts: WorkbenchPart[];
  nextCounter: number;
}

/** One-click Electrical Guard Auto-Fix: resolves I2C address collisions & inserts 220Ω resistors on bare LEDs. */
export function autoFixCircuitIssues(
  parts: WorkbenchPart[],
  wires: Wire[],
  startCounter: number
): AutoFixResult {
  let counter = startCounter;
  const summary: string[] = [];
  const addedParts: WorkbenchPart[] = [];

  // 1. Auto-resolve I2C Address Collisions
  const usedAddrs = new Set<string>();
  for (const p of parts) {
    const opts = I2C_ADDR_OPTIONS[p.type];
    if (!opts || opts.length === 0) continue;
    const hasSda = !!findConnectedBoardPin(parts, wires, p.uid, "SDA");
    if (!hasSda) continue;
    const cur = (p.props.i2cAddr || opts[0]).toUpperCase();
    if (!usedAddrs.has(cur)) {
      usedAddrs.add(cur);
    } else {
      const alt = opts.find((o) => !usedAddrs.has(o.toUpperCase()));
      if (alt) {
        p.props.i2cAddr = alt;
        usedAddrs.add(alt.toUpperCase());
        summary.push(`Reassigned ${p.label} I2C address ${cur} -> ${alt}`);
      }
    }
  }

  // 2. Auto-insert 220Ω series resistor on any bare LED wired directly to MCU without a resistor
  for (const p of [...parts]) {
    if (p.type !== "led") continue;
    const anodePinId = p.pins.find((pn) => pn.id === "ANODE" || pn.id === "A")?.id || "ANODE";
    const cathodePinId = p.pins.find((pn) => pn.id === "GND" || pn.id === "K")?.id || "GND";
    const anodeWire = wires.find(
      (w) =>
        (w.fromUid === p.uid && (w.fromPin === anodePinId || w.fromPin === "A")) ||
        (w.toUid === p.uid && (w.toPin === anodePinId || w.toPin === "A"))
    );
    if (!anodeWire) continue;
    const actualLedPin = anodeWire.fromUid === p.uid ? anodeWire.fromPin : anodeWire.toPin;
    const otherUid = anodeWire.fromUid === p.uid ? anodeWire.toUid : anodeWire.fromUid;
    if (otherUid !== "mcu-board") continue;
    // Check if cathode already goes through a resistor
    const kConn = findConnectedBoardPin(parts, wires, p.uid, cathodePinId) || findConnectedBoardPin(parts, wires, p.uid, "K");
    if (kConn && kConn.seriesOhms >= 100) continue;

    const rx = Math.max(24, Math.round((p.x + 370) / 2));
    const ry = Math.max(24, p.y + 12);
    const res = createComponent("resistor", rx, ry, counter++);
    res.props.ohms = 220;
    parts.push(res);
    addedParts.push(res);

    const mcuPin = anodeWire.fromUid === "mcu-board" ? anodeWire.fromPin : anodeWire.toPin;
    const origColor = anodeWire.color;
    const idx = wires.indexOf(anodeWire);
    if (idx >= 0) wires.splice(idx, 1);

    wires.push(
      { id: `w-fix-${Date.now()}-${counter}-a`, fromUid: "mcu-board", fromPin: mcuPin, toUid: res.uid, toPin: "P1", color: origColor },
      { id: `w-fix-${Date.now()}-${counter}-b`, fromUid: res.uid, fromPin: "P2", toUid: p.uid, toPin: actualLedPin, color: origColor }
    );
    summary.push(`Inserted 220Ω current-limiting resistor in series with ${p.label}`);
  }

  return { fixedCount: summary.length, summary, addedParts, nextCounter: counter };
}

/** Generates a complete Markdown Hardware Design Report (Health, ERC, Power Budget, Pinout Matrix, Nets, BOM). */
export function generateCircuitReportMarkdown(parts: WorkbenchPart[], wires: Wire[]): string {
  const mcu = parts.find((p) => p.uid === "mcu-board");
  const audits = auditLabCircuit(parts, wires, false);
  const budget = estimateCircuitPowerBudget(parts);
  const health = computeCircuitHealthScore(parts, wires, audits, "none");
  const pinMatrix = computeMcuPinoutMatrix(parts, wires);
  const usedPins = pinMatrix.filter((r) => r.status !== "free");
  const nets = computeAllNets(parts, wires);

  const lines: string[] = [
    `# ASTRO Circuit Lab — Full Hardware Design Report`,
    `- **Controller**: ${mcu?.label || "MCU"} | **Health Score**: ${health.score}/100 (Grade ${health.grade})`,
    `- **Components**: ${Math.max(0, parts.length - 1)} modules | **Wires**: ${wires.length} | **Electrical Nets**: ${nets.length}`,
    `- **Power Budget**: ${budget.summary}`,
    ``,
    `## 1. Electrical Rules Check (ERC)`,
    ...audits.map((a) => `- [${a.level.toUpperCase()}] ${a.msg}`),
    ``,
    `## 2. MCU Pinout Utilization (${usedPins.length}/${pinMatrix.length} Pins Active)`,
    `| MCU Pin | Status | Role / Note | Connected To |`,
    `|---|---|---|---|`,
    ...usedPins.map((r) => `| ${r.label} | ${r.status.toUpperCase()} | ${r.note} | ${r.connectedTo.join(", ")} |`),
    ``,
    `## 3. Electrical Nets (${nets.length})`,
    ...nets.map((n) => `- **${n.label}** (${n.kind.toUpperCase()}): ${n.wires.length} wire(s), ${n.nodeCount} node(s)`),
    ``,
    generateLabBomMarkdown(parts, wires),
    generateWiringNetlistMarkdown(parts, wires),
  ];
  return lines.join("\n");
}
