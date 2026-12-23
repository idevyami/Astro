// Industrial Robotics Fieldbus Live Decoder (CAN 2.0A/B, SLCAN, CANopen, DJI C620/GM6020, Modbus RTU)

export interface DecodedBusFrame {
  protocol: "CAN" | "CANopen" | "MODBUS";
  ok: boolean;
  badge: string;
  summary: string;
}

/** Standard CRC-16/MODBUS (poly 0xA001 reflected, init 0xFFFF). Transmitted low-byte first on RS-485. */
export function crc16Modbus(bytes: readonly number[]): number {
  let crc = 0xffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i] & 0xff;
    for (let b = 0; b < 8; b++) {
      if (crc & 0x0001) {
        crc = (crc >>> 1) ^ 0xa001;
      } else {
        crc >>>= 1;
      }
    }
  }
  return crc & 0xffff;
}

/** Decodes CiA 301 CANopen 11-bit COB-IDs into human-readable service + node ID. */
export function decodeCanOpenCobId(id: number): string | null {
  if (id === 0x000) return "NMT";
  if (id === 0x080) return "SYNC";
  if (id > 0x080 && id <= 0x0ff) return `EMCY N${id - 0x080}`;
  if (id >= 0x181 && id <= 0x1ff) return `TPDO1 N${id - 0x180}`;
  if (id >= 0x201 && id <= 0x27f) return `RPDO1 N${id - 0x200}`;
  if (id >= 0x281 && id <= 0x2ff) return `TPDO2 N${id - 0x280}`;
  if (id >= 0x301 && id <= 0x37f) return `RPDO2 N${id - 0x300}`;
  if (id >= 0x381 && id <= 0x3ff) return `TPDO3 N${id - 0x380}`;
  if (id >= 0x401 && id <= 0x47f) return `RPDO3 N${id - 0x400}`;
  if (id >= 0x481 && id <= 0x4ff) return `TPDO4 N${id - 0x480}`;
  if (id >= 0x501 && id <= 0x57f) return `RPDO4 N${id - 0x500}`;
  if (id >= 0x581 && id <= 0x5ff) return `SDO-TX N${id - 0x580}`;
  if (id >= 0x601 && id <= 0x67f) return `SDO-RX N${id - 0x600}`;
  if (id >= 0x701 && id <= 0x77f) return `HB N${id - 0x700}`;
  return null;
}

/** Decodes DJI RoboMaster M3508/C620 & GM6020 8-byte motor feedback (IDs 0x201..0x20B). */
export function decodeDjiMotorFeedback(id: number, data: readonly number[]): string | null {
  if (id < 0x201 || id > 0x20b || data.length !== 8) return null;
  const rawAngle = ((data[0] << 8) | data[1]) & 0xffff;
  if (rawAngle > 8191) return null;
  const angleDeg = (rawAngle / 8192) * 360;
  let rpm = (data[2] << 8) | data[3];
  if (rpm & 0x8000) rpm -= 0x10000;
  let current = (data[4] << 8) | data[5];
  if (current & 0x8000) current -= 0x10000;
  const tempC = data[6];
  return `M${id - 0x200} ${angleDeg.toFixed(1)}° · ${rpm} RPM · ${current} rawI · ${tempC}°C`;
}

function parseHexBytes(str: string): number[] | null {
  const cleaned = str.trim();
  if (!cleaned) return [];
  const tokens = cleaned.split(/[\s,:-]+/).filter(Boolean);
  const out: number[] = [];
  for (const tok of tokens) {
    const clean = tok.replace(/^0x/i, "");
    if (!/^[0-9a-fA-F]{1,2}$/.test(clean)) return null;
    out.push(parseInt(clean, 16));
  }
  return out;
}

function formatCanResult(id: number, extended: boolean, rtr: boolean, dlc: number, data: number[]): DecodedBusFrame {
  const idHex = `0x${id.toString(16).toUpperCase().padStart(extended ? 8 : 3, "0")}`;
  const canOpen = !extended ? decodeCanOpenCobId(id) : null;
  const dji = !extended && !rtr ? decodeDjiMotorFeedback(id, data) : null;
  const dataHex = rtr
    ? "RTR"
    : data.map((b) => b.toString(16).toUpperCase().padStart(2, "0")).join(" ");

  let extra = "";
  if (dji) {
    extra = ` | ${dji}`;
  } else if (canOpen === "NMT" && data.length >= 2) {
    const cmds: Record<number, string> = { 0x01: "START", 0x02: "STOP", 0x80: "PRE-OP", 0x81: "RESET-NODE", 0x82: "RESET-COMM" };
    extra = ` | ${cmds[data[0]] || `CMD 0x${data[0].toString(16)}`} → Node ${data[1] === 0 ? "ALL" : data[1]}`;
  } else if (canOpen?.startsWith("HB ") && data.length >= 1) {
    const states: Record<number, string> = { 0x00: "BOOTUP", 0x04: "STOPPED", 0x05: "OPERATIONAL", 0x7f: "PRE-OP" };
    extra = ` | State: ${states[data[0] & 0x7f] || `0x${data[0].toString(16)}`}`;
  }

  return {
    protocol: canOpen ? "CANopen" : "CAN",
    ok: data.length === dlc || rtr,
    badge: canOpen ? `CANopen ${canOpen}` : extended ? `CAN2.0B ${idHex}` : `CAN ${idHex}`,
    summary: `${idHex} [${dlc}] ${dataHex}${extra}`,
  };
}

const MODBUS_FC_NAMES: Record<number, string> = {
  0x01: "Read Coils",
  0x02: "Read Discrete In",
  0x03: "Read Holding Regs",
  0x04: "Read Input Regs",
  0x05: "Write Single Coil",
  0x06: "Write Single Reg",
  0x0f: "Write Multi Coils",
  0x10: "Write Multi Regs",
};

const MODBUS_EX_NAMES: Record<number, string> = {
  0x01: "Illegal Function",
  0x02: "Illegal Data Address",
  0x03: "Illegal Data Value",
  0x04: "Slave Device Failure",
  0x05: "Acknowledge",
  0x06: "Slave Device Busy",
};

function decodeModbusBytes(bytes: number[], requireValidCrc: boolean): DecodedBusFrame | null {
  if (bytes.length < 4 || bytes.length > 256) return null;
  const slave = bytes[0];
  const fc = bytes[1];
  const isException = (fc & 0x80) !== 0;
  const baseFc = fc & 0x7f;
  if (!MODBUS_FC_NAMES[baseFc]) return null;

  const payload = bytes.slice(0, bytes.length - 2);
  const rxCrc = bytes[bytes.length - 2] | (bytes[bytes.length - 1] << 8); // Little-endian on wire
  const calcCrc = crc16Modbus(payload);
  const crcOk = rxCrc === calcCrc;
  if (requireValidCrc && !crcOk) return null;

  const fcTag = `FC${baseFc.toString(16).toUpperCase().padStart(2, "0")}`;
  let detail = "";
  if (isException && bytes.length >= 5) {
    const exCode = bytes[2];
    detail = `EXCEPTION ${MODBUS_EX_NAMES[exCode] || `0x${exCode.toString(16).toUpperCase()}`}`;
  } else if ((baseFc === 0x03 || baseFc === 0x04) && bytes.length === 8) {
    const addr = (bytes[2] << 8) | bytes[3];
    const qty = (bytes[4] << 8) | bytes[5];
    detail = `${MODBUS_FC_NAMES[baseFc]} @0x${addr.toString(16).toUpperCase().padStart(4, "0")} ×${qty}`;
  } else if ((baseFc === 0x03 || baseFc === 0x04) && bytes.length >= 5 && bytes[2] === bytes.length - 5) {
    const regs: number[] = [];
    for (let i = 3; i + 1 < bytes.length - 2; i += 2) {
      regs.push((bytes[i] << 8) | bytes[i + 1]);
    }
    detail = `${MODBUS_FC_NAMES[baseFc]} Resp [${regs.slice(0, 6).join(", ")}${regs.length > 6 ? "…" : ""}]`;
  } else if (baseFc === 0x06 && bytes.length === 8) {
    const addr = (bytes[2] << 8) | bytes[3];
    const val = (bytes[4] << 8) | bytes[5];
    detail = `Write Reg @0x${addr.toString(16).toUpperCase().padStart(4, "0")} = ${val}`;
  } else if (baseFc === 0x05 && bytes.length === 8) {
    const addr = (bytes[2] << 8) | bytes[3];
    const val = ((bytes[4] << 8) | bytes[5]) === 0xff00 ? "ON" : "OFF";
    detail = `Write Coil @0x${addr.toString(16).toUpperCase().padStart(4, "0")} = ${val}`;
  } else {
    detail = `${MODBUS_FC_NAMES[baseFc]} (${bytes.length - 4}B payload)`;
  }

  const crcText = crcOk
    ? `CRC OK`
    : `CRC ERR (got 0x${rxCrc.toString(16).toUpperCase().padStart(4, "0")}, exp 0x${calcCrc.toString(16).toUpperCase().padStart(4, "0")})`;

  return {
    protocol: "MODBUS",
    ok: crcOk && !isException,
    badge: `MODBUS S${slave} ${fcTag}`,
    summary: `${detail} · ${crcText}`,
  };
}

/**
 * Inspects a live serial monitor line and decodes CAN / SLCAN / CANopen / DJI Motor
 * or Modbus RTU (RS-485) frames if present. Returns null for regular text logs.
 */
export function decodeBusFrame(rawLine: string): DecodedBusFrame | null {
  const line = rawLine.trim();
  if (!line || line.length < 5) return null;

  // 1. SLCAN (Lawicel): tIIILDDDD... (11-bit), TIIIIIIIILDDDD... (29-bit), rIIIL / RIIIIIIIIL (RTR)
  const slcanStd = line.match(/^([tr])([0-9a-fA-F]{3})([0-8])([0-9a-fA-F]*)$/);
  if (slcanStd) {
    const rtr = slcanStd[1] === "r";
    const id = parseInt(slcanStd[2], 16);
    const dlc = parseInt(slcanStd[3], 10);
    const hexData = slcanStd[4];
    if (!rtr && hexData.length === dlc * 2) {
      const data: number[] = [];
      for (let i = 0; i < hexData.length; i += 2) data.push(parseInt(hexData.slice(i, i + 2), 16));
      return formatCanResult(id, false, false, dlc, data);
    }
    if (rtr && hexData.length === 0) {
      return formatCanResult(id, false, true, dlc, []);
    }
  }

  const slcanExt = line.match(/^([TR])([0-9a-fA-F]{8})([0-8])([0-9a-fA-F]*)$/);
  if (slcanExt) {
    const rtr = slcanExt[1] === "R";
    const id = parseInt(slcanExt[2], 16);
    const dlc = parseInt(slcanExt[3], 10);
    const hexData = slcanExt[4];
    if (!rtr && hexData.length === dlc * 2) {
      const data: number[] = [];
      for (let i = 0; i < hexData.length; i += 2) data.push(parseInt(hexData.slice(i, i + 2), 16));
      return formatCanResult(id, true, false, dlc, data);
    }
    if (rtr && hexData.length === 0) {
      return formatCanResult(id, true, true, dlc, []);
    }
  }

  // 2. candump format: "can0  201   [8]  10 00 01 F4 00 C8 2A 00"
  const candump = line.match(/\b(?:can|vcan|twai)\d*\s+(?:0x)?([0-9a-fA-F]{1,8})\s+\[(\d)\]\s*([0-9a-fA-F\s]*)$/i);
  if (candump) {
    const idHex = candump[1];
    const id = parseInt(idHex, 16);
    const dlc = parseInt(candump[2], 10);
    const bytes = parseHexBytes(candump[3]);
    if (bytes && dlc <= 8) {
      return formatCanResult(id, idHex.length > 3 || id > 0x7ff, false, dlc, bytes);
    }
  }

  // 3. Tagged CAN log: "CAN ID:0x201 DLC:8 [10 00 01 F4 00 C8 2A 00]" or "TWAI id=0x181 data=01 02 03 04"
  const taggedCan = line.match(/\b(?:CAN|TWAI)\b.*?id[:=\s]+(?:0x)?([0-9a-fA-F]{1,8})(?:.*?dlc[:=\s]+(\d))?.*?(?:\[([^\]]+)\]|data[:=\s]+([0-9a-fA-F\s,xX]+))/i);
  if (taggedCan) {
    const idHex = taggedCan[1];
    const id = parseInt(idHex, 16);
    const bytes = parseHexBytes(taggedCan[3] || taggedCan[4] || "");
    if (bytes && bytes.length <= 8) {
      const dlc = taggedCan[2] ? parseInt(taggedCan[2], 10) : bytes.length;
      return formatCanResult(id, idHex.length > 3 || id > 0x7ff, false, dlc, bytes);
    }
  }

  // 4. Tagged Modbus RTU / RS-485 frame: "MB: 01 03 00 00 00 02 C4 0B" or "RS485 RX: 01 06 ..."
  const taggedModbus = line.match(/^(?:\[(?:MB|MODBUS|RS485)[^\]]*\]|(?:MB|MODBUS|RS485)(?:\s+(?:TX|RX))?)\s*[:=\s]\s*((?:(?:0x)?[0-9a-fA-F]{2}[\s,:-]*){4,})$/i);
  if (taggedModbus) {
    const bytes = parseHexBytes(taggedModbus[1]);
    if (bytes) return decodeModbusBytes(bytes, false);
  }

  // 5. Bare space-separated hex stream (must pass strict CRC-16/MODBUS check to avoid false positives)
  if (/^(?:[0-9a-fA-F]{2}\s+){3,}[0-9a-fA-F]{2}$/.test(line)) {
    const bytes = parseHexBytes(line);
    if (bytes) return decodeModbusBytes(bytes, true);
  }

  return null;
}
