/**
 * High-detail vector PCB hardware visuals & interactive color-coded wire harness diagrams
 * for ASTRO's Robotics Hardware Studio. Zero external dependencies.
 */
import { escapeHtml } from "./net_utils";

function pcbMountingHoles(x: number, y: number, w: number, h: number, r = 4): string {
  const pad = r + 5;
  const pts = [
    [x + pad, y + pad],
    [x + w - pad, y + pad],
    [x + pad, y + h - pad],
    [x + w - pad, y + h - pad],
  ];
  return pts
    .map(
      ([cx, cy]) =>
        `<circle cx="${cx}" cy="${cy}" r="${r + 1.5}" fill="#07090e" stroke="#f4c542" stroke-width="1.6"/>`
    )
    .join("");
}

function pcbTraceAccents(x: number, y: number, w: number, h: number, color = "rgba(148,163,184,0.16)"): string {
  return `
    <g stroke="${color}" stroke-width="1.1" fill="none">
      <path d="M${x + 12} ${y + h * 0.35} L${x + w * 0.28} ${y + h * 0.35} L${x + w * 0.34} ${y + h * 0.45}"/>
      <path d="M${x + w - 12} ${y + h * 0.35} L${x + w * 0.72} ${y + h * 0.35} L${x + w * 0.66} ${y + h * 0.45}"/>
      <path d="M${x + 16} ${y + h * 0.68} L${x + w * 0.3} ${y + h * 0.68}"/>
      <path d="M${x + w - 16} ${y + h * 0.68} L${x + w * 0.7} ${y + h * 0.68}"/>
    </g>
  `;
}

export function renderPartIllustration(partId: string): string {
  switch (partId) {
    case "bldc-foc":
    case "vesc-can":
      return `
        <svg viewBox="0 0 220 130" class="part-svg" aria-label="BLDC Motor and FOC Controller">
          <defs>
            <linearGradient id="stator" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="#2b3348"/><stop offset="100%" stop-color="#111520"/>
            </linearGradient>
            <linearGradient id="copper" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="#f59e0b"/><stop offset="100%" stop-color="#b45309"/>
            </linearGradient>
          </defs>
          <circle cx="68" cy="65" r="46" fill="url(#stator)" stroke="#3b82f6" stroke-opacity="0.55" stroke-width="1.6"/>
          <circle cx="68" cy="65" r="34" fill="#0b0e15" stroke="#475569" stroke-width="1"/>
          <g fill="url(#copper)" opacity="0.92">
            <rect x="63" y="34" width="10" height="12" rx="2"/><rect x="63" y="84" width="10" height="12" rx="2"/>
            <rect x="37" y="60" width="12" height="10" rx="2"/><rect x="87" y="60" width="12" height="10" rx="2"/>
            <rect x="44" y="42" width="10" height="10" rx="2" transform="rotate(45 49 47)"/>
            <rect x="82" y="78" width="10" height="10" rx="2" transform="rotate(45 87 83)"/>
            <rect x="82" y="42" width="10" height="10" rx="2" transform="rotate(-45 87 47)"/>
            <rect x="44" y="78" width="10" height="10" rx="2" transform="rotate(-45 49 83)"/>
          </g>
          <circle cx="68" cy="65" r="11" fill="#cbd5e1" stroke="#0f172a" stroke-width="2"/>
          <circle cx="68" cy="65" r="4" fill="#1e293b"/>
          <path d="M114 52 C128 52, 128 48, 140 48" stroke="#e5484d" stroke-width="2.5" fill="none"/>
          <path d="M114 65 L140 65" stroke="#f59e0b" stroke-width="2.5" fill="none"/>
          <path d="M114 78 C128 78, 128 82, 140 82" stroke="#3b82f6" stroke-width="2.5" fill="none"/>
          <rect x="140" y="24" width="68" height="82" rx="6" fill="#0f1829" stroke="#38bdf8" stroke-opacity="0.5" stroke-width="1.3"/>
          ${pcbMountingHoles(140, 24, 68, 82, 2.5)}
          <rect x="155" y="46" width="38" height="36" rx="3" fill="#07090e" stroke="#64748b"/>
          <circle cx="160" cy="51" r="1.8" fill="#94a3b8"/>
          <text x="174" y="67" text-anchor="middle" fill="#93c5fd" font-family="JetBrains Mono" font-size="8" font-weight="700">${partId === "vesc-can" ? "VESC" : "FOC"}</text>
          <circle cx="195" cy="40" r="2.8" fill="#22c55e"/>
        </svg>`;

    case "tmc2209":
      return `
        <svg viewBox="0 0 220 130" class="part-svg" aria-label="TMC2209 Silent Stepper Driver">
          <rect x="46" y="18" width="128" height="94" rx="7" fill="#1b122b" stroke="#a78bfa" stroke-opacity="0.6" stroke-width="1.5"/>
          ${pcbTraceAccents(46, 18, 128, 94, "rgba(167,139,250,0.16)")}
          <rect x="76" y="36" width="68" height="58" rx="4" fill="#1e293b" stroke="#94a3b8" stroke-width="1.2"/>
          <g stroke="#94a3b8" stroke-width="1.5" opacity="0.55">
            <line x1="86" y1="36" x2="86" y2="94"/><line x1="96" y1="36" x2="96" y2="94"/>
            <line x1="106" y1="36" x2="106" y2="94"/><line x1="116" y1="36" x2="116" y2="94"/>
            <line x1="126" y1="36" x2="126" y2="94"/><line x1="136" y1="36" x2="136" y2="94"/>
          </g>
          <circle cx="62" cy="65" r="7" fill="#cbd5e1" stroke="#475569" stroke-width="1.4"/>
          <line x1="58" y1="65" x2="66" y2="65" stroke="#0f172a" stroke-width="1.5"/>
          <g fill="#f4c542">
            ${Array.from({ length: 8 }, (_, i) => `<circle cx="${62 + i * 13.5}" cy="26" r="3.2"/><circle cx="${62 + i * 13.5}" cy="26" r="1.4" fill="#07090e"/><circle cx="${62 + i * 13.5}" cy="104" r="3.2"/><circle cx="${62 + i * 13.5}" cy="104" r="1.4" fill="#07090e"/>`).join("")}
          </g>
          <text x="110" y="69" text-anchor="middle" fill="#f8fafc" font-family="JetBrains Mono" font-size="8.5" font-weight="700">TMC2209</text>
        </svg>`;

    case "tb6612":
      return `
        <svg viewBox="0 0 220 130" class="part-svg" aria-label="TB6612FNG Dual DC H-Bridge">
          <rect x="44" y="18" width="132" height="94" rx="8" fill="#521220" stroke="#fb7185" stroke-opacity="0.55" stroke-width="1.5"/>
          ${pcbTraceAccents(44, 18, 132, 94, "rgba(251,113,133,0.18)")}
          <rect x="86" y="42" width="48" height="44" rx="3" fill="#090b10" stroke="#94a3b8" stroke-width="1.2"/>
          <circle cx="92" cy="48" r="2" fill="#e2e8f0"/>
          <text x="110" y="68" text-anchor="middle" fill="#fda4af" font-family="JetBrains Mono" font-size="7.5" font-weight="700">TB6612</text>
          <rect x="64" y="48" width="10" height="6" rx="1" fill="#c29b61"/>
          <rect x="146" y="48" width="10" height="6" rx="1" fill="#c29b61"/>
          <g fill="#f4c542">
            ${Array.from({ length: 8 }, (_, i) => `<circle cx="${60 + i * 14}" cy="27" r="3.2"/><circle cx="${60 + i * 14}" cy="27" r="1.3" fill="#07090e"/><circle cx="${60 + i * 14}" cy="103" r="3.2"/><circle cx="${60 + i * 14}" cy="103" r="1.3" fill="#07090e"/>`).join("")}
          </g>
          <text x="110" y="96" text-anchor="middle" fill="#ffe4e6" font-family="JetBrains Mono" font-size="6.8">DUAL H-BRIDGE · 1.2A</text>
        </svg>`;

    case "mpu6050":
    case "bno085":
      return `
        <svg viewBox="0 0 220 130" class="part-svg" aria-label="IMU Breakout Module">
          <rect x="44" y="18" width="132" height="94" rx="8" fill="${partId === "bno085" ? "#131a30" : "#0d2545"}" stroke="#38bdf8" stroke-opacity="0.6" stroke-width="1.5"/>
          ${pcbMountingHoles(44, 18, 132, 94, 3.8)}
          ${pcbTraceAccents(44, 18, 132, 94, "rgba(56,189,248,0.16)")}
          <rect x="90" y="42" width="40" height="38" rx="3" fill="#090b10" stroke="#94a3b8" stroke-width="1.2"/>
          <circle cx="96" cy="48" r="2" fill="#e2e8f0"/>
          <text x="110" y="65" text-anchor="middle" fill="#e2e8f0" font-family="JetBrains Mono" font-size="7.5" font-weight="700">${partId === "bno085" ? "BNO085" : "MPU6050"}</text>
          <path d="M60 76 L78 76 M74 72 L78 76 L74 80" stroke="#ef4444" stroke-width="1.5" fill="none"/>
          <path d="M60 76 L60 58 M56 62 L60 58 L64 62" stroke="#22c55e" stroke-width="1.5" fill="none"/>
          <text x="80" y="79" fill="#fca5a5" font-family="JetBrains Mono" font-size="6.5">X</text>
          <text x="58" y="54" fill="#86efac" font-family="JetBrains Mono" font-size="6.5">Y</text>
          <g fill="#f4c542">
            ${[0, 1, 2, 3, 4, 5].map((i) => `<circle cx="${68 + i * 16.5}" cy="99" r="3.8"/><circle cx="${68 + i * 16.5}" cy="99" r="1.6" fill="#07090e"/>`).join("")}
          </g>
          <circle cx="155" cy="58" r="3" fill="#22c55e"/>
        </svg>`;

    case "bme280":
      return `
        <svg viewBox="0 0 220 130" class="part-svg" aria-label="BME280 Barometer Sensor">
          <rect x="48" y="18" width="124" height="94" rx="8" fill="#32114a" stroke="#c084fc" stroke-opacity="0.6" stroke-width="1.5"/>
          ${pcbMountingHoles(48, 18, 124, 94, 3.8)}
          ${pcbTraceAccents(48, 18, 124, 94, "rgba(192,132,252,0.18)")}
          <rect x="92" y="40" width="36" height="34" rx="3" fill="#d8e0eb" stroke="#94a3b8" stroke-width="1.4"/>
          <circle cx="110" cy="57" r="4" fill="#0f172a"/>
          <rect x="68" y="52" width="10" height="5" rx="1" fill="#c29b61"/>
          <rect x="142" y="52" width="10" height="5" rx="1" fill="#c29b61"/>
          <text x="110" y="86" text-anchor="middle" fill="#f3e8ff" font-family="JetBrains Mono" font-size="7.5" font-weight="700">BME280 · 0x76</text>
          <g fill="#f4c542">
            ${[0, 1, 2, 3].map((i) => `<circle cx="${77 + i * 22}" cy="100" r="3.8"/><circle cx="${77 + i * 22}" cy="100" r="1.6" fill="#07090e"/>`).join("")}
          </g>
        </svg>`;

    case "as5600":
      return `
        <svg viewBox="0 0 220 130" class="part-svg" aria-label="AS5600 Magnetic Encoder">
          <rect x="50" y="18" width="120" height="94" rx="10" fill="#101828" stroke="#f4c542" stroke-opacity="0.55" stroke-width="1.5"/>
          ${pcbMountingHoles(50, 18, 120, 94, 3.6)}
          <circle cx="110" cy="58" r="28" fill="none" stroke="#38bdf8" stroke-dasharray="3 3" stroke-opacity="0.6"/>
          <circle cx="110" cy="58" r="18" fill="none" stroke="#60a5fa" stroke-opacity="0.7"/>
          <rect x="97" y="45" width="26" height="26" rx="3" fill="#080a0f" stroke="#e5b842"/>
          <circle cx="101" cy="49" r="1.5" fill="#cbd5e1"/>
          <text x="110" y="61" text-anchor="middle" fill="#93c5fd" font-family="JetBrains Mono" font-size="7" font-weight="700">AS5600</text>
          <g fill="#f4c542">
            ${[0, 1, 2, 3].map((i) => `<circle cx="${77 + i * 22}" cy="99" r="3.8"/><circle cx="${77 + i * 22}" cy="99" r="1.6" fill="#080a0f"/>`).join("")}
          </g>
        </svg>`;

    case "vl53l0x":
      return `
        <svg viewBox="0 0 220 130" class="part-svg" aria-label="VL53L0X Laser ToF LiDAR">
          <rect x="36" y="22" width="108" height="86" rx="8" fill="#231238" stroke="#a78bfa" stroke-opacity="0.6" stroke-width="1.5"/>
          ${pcbMountingHoles(36, 22, 108, 86, 3.4)}
          <rect x="66" y="44" width="48" height="34" rx="4" fill="#090b10" stroke="#94a3b8"/>
          <circle cx="81" cy="61" r="7.5" fill="#1e1b4b" stroke="#a78bfa" stroke-width="1.5"/>
          <circle cx="99" cy="61" r="5" fill="#312e81" stroke="#f43f5e" stroke-width="1.5"/>
          <polygon points="105,61 200,36 200,86" fill="#f43f5e" fill-opacity="0.14"/>
          <line x1="105" y1="61" x2="200" y2="61" stroke="#f43f5e" stroke-dasharray="4 3" stroke-width="1.5"/>
          <text x="166" y="53" fill="#fda4af" font-family="JetBrains Mono" font-size="8" font-weight="600">940nm ToF</text>
          <g fill="#f4c542">
            ${[0, 1, 2, 3].map((i) => `<circle cx="${60 + i * 20}" cy="96" r="3.5"/><circle cx="${60 + i * 20}" cy="96" r="1.4" fill="#07090e"/>`).join("")}
          </g>
        </svg>`;

    case "hcsr04":
      return `
        <svg viewBox="0 0 220 130" class="part-svg" aria-label="HC-SR04 Ultrasonic Sensor">
          <rect x="24" y="20" width="172" height="86" rx="8" fill="#0d2647" stroke="#38bdf8" stroke-opacity="0.6" stroke-width="1.5"/>
          ${pcbMountingHoles(24, 20, 172, 86, 3.5)}
          <circle cx="70" cy="62" r="27" fill="#cbd5e1" stroke="#475569" stroke-width="2"/>
          <circle cx="70" cy="62" r="20" fill="#1e293b" stroke="#94a3b8" stroke-dasharray="2 2"/>
          <circle cx="150" cy="62" r="27" fill="#cbd5e1" stroke="#475569" stroke-width="2"/>
          <circle cx="150" cy="62" r="20" fill="#1e293b" stroke="#94a3b8" stroke-dasharray="2 2"/>
          <rect x="103" y="45" width="14" height="30" rx="3" fill="#94a3b8"/>
          <text x="70" y="65" text-anchor="middle" fill="#93c5fd" font-family="JetBrains Mono" font-size="8" font-weight="700">TX</text>
          <text x="150" y="65" text-anchor="middle" fill="#4ade80" font-family="JetBrains Mono" font-size="8" font-weight="700">RX</text>
          <g fill="#f4c542">
            ${[0, 1, 2, 3].map((i) => `<circle cx="${86 + i * 16}" cy="97" r="3.2"/><circle cx="${86 + i * 16}" cy="97" r="1.3" fill="#07090e"/>`).join("")}
          </g>
        </svg>`;

    case "pca9685":
      return `
        <svg viewBox="0 0 220 130" class="part-svg" aria-label="PCA9685 16-Channel Servo Driver">
          <rect x="20" y="18" width="180" height="94" rx="7" fill="#0d2240" stroke="#38bdf8" stroke-opacity="0.55" stroke-width="1.5"/>
          ${pcbMountingHoles(20, 18, 180, 94, 3.5)}
          <rect x="34" y="34" width="22" height="34" rx="3" fill="#15803d" stroke="#4ade80"/>
          <circle cx="45" cy="43" r="4" fill="#0f172a"/><circle cx="45" cy="58" r="4" fill="#0f172a"/>
          <rect x="88" y="34" width="42" height="28" rx="3" fill="#090b10" stroke="#64748b"/>
          <circle cx="93" cy="39" r="1.6" fill="#cbd5e1"/>
          <text x="109" y="51" text-anchor="middle" fill="#cbd5e1" font-family="JetBrains Mono" font-size="7" font-weight="700">PCA9685</text>
          <circle cx="176" cy="42" r="3.2" fill="#22c55e"/>
          <g fill="#f4c542">
            ${Array.from({ length: 12 }, (_, i) =>
              `<rect x="${40 + i * 12}" y="76" width="4.5" height="4.5" rx="1"/><rect x="${40 + i * 12}" y="84" width="4.5" height="4.5" rx="1"/><rect x="${40 + i * 12}" y="92" width="4.5" height="4.5" rx="1"/>`
            ).join("")}
          </g>
        </svg>`;

    case "servo-mg996":
      return `
        <svg viewBox="0 0 220 130" class="part-svg" aria-label="High-Torque Metal Gear Servo">
          <rect x="52" y="34" width="116" height="66" rx="6" fill="#161922" stroke="#64748b" stroke-width="1.5"/>
          <rect x="36" y="48" width="16" height="38" rx="2" fill="#1e2433" stroke="#64748b"/>
          <rect x="168" y="48" width="16" height="38" rx="2" fill="#1e2433" stroke="#64748b"/>
          <circle cx="44" cy="56" r="2.6" fill="#07090e"/><circle cx="44" cy="78" r="2.6" fill="#07090e"/>
          <circle cx="176" cy="56" r="2.6" fill="#07090e"/><circle cx="176" cy="78" r="2.6" fill="#07090e"/>
          <circle cx="136" cy="67" r="21" fill="#0b0e15" stroke="#f4c542" stroke-width="2"/>
          <circle cx="136" cy="67" r="7" fill="#cbd5e1"/>
          <rect x="132" y="18" width="8" height="49" rx="4" fill="#ef4444"/>
          <text x="84" y="70" text-anchor="middle" fill="#93c5fd" font-family="JetBrains Mono" font-size="8.5" font-weight="700">20kg·cm</text>
        </svg>`;

    case "ina226":
    case "ina219": {
      const is219 = partId === "ina219";
      return `
        <svg viewBox="0 0 220 130" class="part-svg" aria-label="${is219 ? "INA219" : "INA226"} Power Monitor">
          <rect x="40" y="20" width="140" height="90" rx="8" fill="${is219 ? "#1d142c" : "#1f1522"}" stroke="#f59e0b" stroke-opacity="0.6" stroke-width="1.5"/>
          ${pcbMountingHoles(40, 20, 140, 90, 3.6)}
          <rect x="72" y="38" width="76" height="24" rx="3" fill="#090b10" stroke="#94a3b8" stroke-width="1.5"/>
          <rect x="72" y="38" width="13" height="24" fill="#cbd5e1"/>
          <rect x="135" y="38" width="13" height="24" fill="#cbd5e1"/>
          <text x="110" y="54" text-anchor="middle" fill="#fbbf24" font-family="JetBrains Mono" font-size="9" font-weight="700">${is219 ? "R100 SHUNT" : "R010 SHUNT"}</text>
          <text x="110" y="80" text-anchor="middle" fill="#fde68a" font-family="JetBrains Mono" font-size="8" font-weight="600">${is219 ? "INA219 · 26V / 3.2A" : "INA226 · 36V / 20A"}</text>
          <g fill="#f4c542">
            ${[0, 1, 2, 3].map((i) => `<circle cx="${74 + i * 24}" cy="98" r="3.6"/><circle cx="${74 + i * 24}" cy="98" r="1.5" fill="#07090e"/>`).join("")}
          </g>
        </svg>`;
    }

    case "lm2596":
      return `
        <svg viewBox="0 0 220 130" class="part-svg" aria-label="LM2596 3A DC-DC Buck Converter">
          <rect x="32" y="20" width="156" height="90" rx="8" fill="#0f2b46" stroke="#f59e0b" stroke-opacity="0.6" stroke-width="1.5"/>
          ${pcbMountingHoles(32, 20, 156, 90, 3.6)}
          <rect x="52" y="38" width="38" height="36" rx="5" fill="#1e293b" stroke="#94a3b8" stroke-width="1.5"/>
          <text x="71" y="60" text-anchor="middle" fill="#cbd5e1" font-family="JetBrains Mono" font-size="8" font-weight="700">330</text>
          <rect x="102" y="38" width="24" height="36" rx="2" fill="#0284c7" stroke="#7dd3fc"/>
          <circle cx="114" cy="48" r="4.5" fill="#f4c542" stroke="#0f172a"/>
          <line x1="111" y1="48" x2="117" y2="48" stroke="#0f172a" stroke-width="1.4"/>
          <circle cx="152" cy="56" r="16" fill="#0f172a" stroke="#60a5fa" stroke-width="2"/>
          <path d="M142 56 A10 10 0 0 1 162 56" stroke="#cbd5e1" stroke-width="1.8" fill="none"/>
          <text x="110" y="96" text-anchor="middle" fill="#fde68a" font-family="JetBrains Mono" font-size="8" font-weight="700">LM2596S · 3A BUCK BEC</text>
        </svg>`;

    case "mcp2515":
      return `
        <svg viewBox="0 0 220 130" class="part-svg" aria-label="MCP2515 CAN Bus Transceiver">
          <rect x="32" y="20" width="156" height="90" rx="8" fill="#0d2842" stroke="#38bdf8" stroke-opacity="0.6" stroke-width="1.5"/>
          ${pcbMountingHoles(32, 20, 156, 90, 3.6)}
          ${pcbTraceAccents(32, 20, 156, 90, "rgba(56,189,248,0.16)")}
          <rect x="52" y="42" width="54" height="32" rx="3" fill="#090b10" stroke="#94a3b8"/>
          <circle cx="57" cy="48" r="1.8" fill="#e2e8f0"/>
          <text x="79" y="61" text-anchor="middle" fill="#93c5fd" font-family="JetBrains Mono" font-size="7.5" font-weight="700">MCP2515</text>
          <rect x="118" y="38" width="44" height="40" rx="3" fill="#15803d" stroke="#4ade80"/>
          <circle cx="132" cy="50" r="4.5" fill="#0f172a"/><circle cx="148" cy="50" r="4.5" fill="#0f172a"/>
          <text x="140" y="70" text-anchor="middle" fill="#f8fafc" font-family="JetBrains Mono" font-size="7.5" font-weight="700">CAN H/L</text>
          <text x="110" y="97" text-anchor="middle" fill="#7dd3fc" font-family="JetBrains Mono" font-size="7.5">1 Mbps SPI ↔ CAN 2.0B</text>
        </svg>`;

    case "ssd1306":
      return `
        <svg viewBox="0 0 220 130" class="part-svg" aria-label="SSD1306 128x64 OLED Display">
          <rect x="30" y="16" width="160" height="98" rx="7" fill="#0f1c34" stroke="#38bdf8" stroke-opacity="0.6" stroke-width="1.5"/>
          ${pcbMountingHoles(30, 16, 160, 98, 3.5)}
          <rect x="44" y="30" width="132" height="70" rx="3" fill="#030508" stroke="#334155" stroke-width="1.2"/>
          <text x="54" y="48" fill="#fbbf24" font-family="JetBrains Mono" font-size="8" font-weight="700">ASTRO TELEMETRY</text>
          <path d="M52 78 Q72 52, 92 72 T132 66 T166 70" stroke="#38bdf8" stroke-width="1.8" fill="none"/>
          <text x="54" y="92" fill="#38bdf8" font-family="JetBrains Mono" font-size="7.5">14.8V · 42.1° · 1kHz</text>
        </svg>`;

    case "ds3231":
      return `
        <svg viewBox="0 0 220 130" class="part-svg" aria-label="DS3231 Battery-Backed Precision RTC">
          <rect x="34" y="18" width="152" height="94" rx="8" fill="#0d2842" stroke="#38bdf8" stroke-opacity="0.6" stroke-width="1.5"/>
          ${pcbMountingHoles(34, 18, 152, 94, 3.6)}
          <circle cx="84" cy="60" r="24" fill="#cbd5e1" stroke="#94a3b8" stroke-width="2"/>
          <circle cx="84" cy="60" r="18" fill="#e2e8f0" stroke="#64748b"/>
          <text x="84" y="58" text-anchor="middle" fill="#0f172a" font-family="JetBrains Mono" font-size="7" font-weight="700">CR2032</text>
          <text x="84" y="68" text-anchor="middle" fill="#334155" font-family="JetBrains Mono" font-size="6.5">3V BACKUP</text>
          <rect x="122" y="42" width="46" height="36" rx="3" fill="#090b10" stroke="#94a3b8"/>
          <text x="145" y="62" text-anchor="middle" fill="#7dd3fc" font-family="JetBrains Mono" font-size="7.5" font-weight="700">DS3231</text>
          <text x="110" y="99" text-anchor="middle" fill="#93c5fd" font-family="JetBrains Mono" font-size="7.5">±2ppm I2C RTC · 0x68</text>
        </svg>`;

    case "max485":
      return `
        <svg viewBox="0 0 220 130" class="part-svg" aria-label="MAX485 RS-485 Modbus Transceiver">
          <rect x="34" y="20" width="152" height="90" rx="8" fill="#0f2b46" stroke="#a78bfa" stroke-opacity="0.65" stroke-width="1.5"/>
          ${pcbMountingHoles(34, 20, 152, 90, 3.5)}
          <rect x="54" y="44" width="44" height="30" rx="3" fill="#090b10" stroke="#94a3b8"/>
          <text x="76" y="62" text-anchor="middle" fill="#c4b5fd" font-family="JetBrains Mono" font-size="7.5" font-weight="700">MAX485</text>
          <rect x="118" y="38" width="46" height="42" rx="3" fill="#15803d" stroke="#4ade80"/>
          <circle cx="132" cy="51" r="4.5" fill="#0f172a"/><circle cx="150" cy="51" r="4.5" fill="#0f172a"/>
          <text x="141" y="71" text-anchor="middle" fill="#f8fafc" font-family="JetBrains Mono" font-size="7.5" font-weight="700">A+ / B−</text>
          <text x="110" y="97" text-anchor="middle" fill="#ddd6fe" font-family="JetBrains Mono" font-size="7.5">RS-485 · MODBUS RTU · 1200m</text>
        </svg>`;

    case "soil_cap":
      return `
        <svg viewBox="0 0 220 130" class="part-svg" aria-label="Capacitive Soil Moisture Sensor">
          <rect x="26" y="34" width="168" height="62" rx="10" fill="#111827" stroke="#34d399" stroke-opacity="0.65" stroke-width="1.5"/>
          <rect x="38" y="46" width="88" height="38" rx="6" fill="#064e3b" stroke="#34d399" stroke-dasharray="4 2"/>
          <line x1="46" y1="65" x2="118" y2="65" stroke="#6ee7b7" stroke-width="2"/>
          <rect x="138" y="48" width="38" height="34" rx="3" fill="#090b10" stroke="#94a3b8"/>
          <text x="157" y="68" text-anchor="middle" fill="#a7f3d0" font-family="JetBrains Mono" font-size="7" font-weight="700">TL555</text>
          <text x="110" y="112" text-anchor="middle" fill="#6ee7b7" font-family="JetBrains Mono" font-size="7.5">CAPACITIVE SOIL PROBE · ADC1</text>
        </svg>`;

    case "ssr_relay":
      return `
        <svg viewBox="0 0 220 130" class="part-svg" aria-label="Optocoupled Relay / SSR Driver">
          <rect x="30" y="18" width="160" height="94" rx="8" fill="#1e1b2e" stroke="#f59e0b" stroke-opacity="0.65" stroke-width="1.5"/>
          ${pcbMountingHoles(30, 18, 160, 94, 3.6)}
          <rect x="46" y="42" width="26" height="34" rx="2" fill="#090b10" stroke="#94a3b8"/>
          <text x="59" y="62" text-anchor="middle" fill="#fde68a" font-family="JetBrains Mono" font-size="6.5">OPTO</text>
          <rect x="82" y="32" width="54" height="54" rx="4" fill="#0284c7" stroke="#7dd3fc" stroke-width="1.5"/>
          <text x="109" y="56" text-anchor="middle" fill="#f8fafc" font-family="JetBrains Mono" font-size="8" font-weight="700">10A</text>
          <text x="109" y="69" text-anchor="middle" fill="#e0f2fe" font-family="JetBrains Mono" font-size="6.8">RELAY/SSR</text>
          <rect x="146" y="34" width="30" height="50" rx="3" fill="#15803d" stroke="#4ade80"/>
          <circle cx="161" cy="45" r="3.5" fill="#0f172a"/><circle cx="161" cy="59" r="3.5" fill="#0f172a"/><circle cx="161" cy="73" r="3.5" fill="#0f172a"/>
          <text x="110" y="100" text-anchor="middle" fill="#fcd34d" font-family="JetBrains Mono" font-size="7.5">ISOLATED NO / COM / NC</text>
        </svg>`;

    case "sd_spi":
      return `
        <svg viewBox="0 0 220 130" class="part-svg" aria-label="MicroSD SPI Blackbox Data Logger">
          <rect x="34" y="18" width="152" height="94" rx="8" fill="#0f2540" stroke="#38bdf8" stroke-opacity="0.6" stroke-width="1.5"/>
          ${pcbMountingHoles(34, 18, 152, 94, 3.5)}
          <rect x="64" y="32" width="92" height="54" rx="4" fill="#94a3b8" stroke="#e2e8f0" stroke-width="1.4"/>
          <rect x="74" y="42" width="72" height="34" rx="2" fill="#1e293b"/>
          <text x="110" y="62" text-anchor="middle" fill="#f8fafc" font-family="JetBrains Mono" font-size="8.5" font-weight="700">microSD</text>
          <text x="110" y="99" text-anchor="middle" fill="#7dd3fc" font-family="JetBrains Mono" font-size="7.5">SPI FAT32 BLACKBOX LOGGER</text>
        </svg>`;

    case "nrf24":
    case "espnow":
      return `
        <svg viewBox="0 0 220 130" class="part-svg" aria-label="2.4GHz Wireless Radio Link">
          <rect x="32" y="24" width="114" height="82" rx="7" fill="#0e1726" stroke="#22c55e" stroke-opacity="0.55" stroke-width="1.5"/>
          ${pcbMountingHoles(32, 24, 114, 82, 3)}
          <rect x="48" y="46" width="38" height="36" rx="3" fill="#07090e" stroke="#64748b"/>
          <circle cx="53" cy="51" r="1.6" fill="#cbd5e1"/>
          <text x="67" y="67" text-anchor="middle" fill="#4ade80" font-family="JetBrains Mono" font-size="7.2" font-weight="700">${partId === "espnow" ? "ESP-NOW" : "nRF24"}</text>
          <path d="M98 78 L98 44 L108 44 L108 78 L118 78 L118 44 L128 44 L128 78 L138 78" stroke="#f4c542" stroke-width="2" fill="none"/>
          <path d="M156 50 A22 22 0 0 1 156 80" stroke="#4ade80" stroke-width="2" fill="none"/>
          <path d="M168 40 A34 34 0 0 1 168 90" stroke="#38bdf8" stroke-width="2" fill="none" opacity="0.72"/>
          <path d="M180 30 A46 46 0 0 1 180 100" stroke="#a78bfa" stroke-width="2" fill="none" opacity="0.45"/>
        </svg>`;

    case "ads1115":
    case "tca9548a":
      return `
        <svg viewBox="0 0 220 130" class="part-svg" aria-label="${partId === "ads1115" ? "ADS1115 16-bit ADC" : "TCA9548A 8-Ch I2C Multiplexer"}">
          <rect x="38" y="18" width="144" height="94" rx="8" fill="${partId === "ads1115" ? "#0d2137" : "#1a1433"}" stroke="${partId === "ads1115" ? "#38bdf8" : "#a78bfa"}" stroke-opacity="0.6" stroke-width="1.5"/>
          ${pcbMountingHoles(38, 18, 144, 94, 3.6)}
          ${pcbTraceAccents(38, 18, 144, 94, partId === "ads1115" ? "rgba(56,189,248,0.16)" : "rgba(167,139,250,0.16)")}
          <rect x="82" y="42" width="56" height="38" rx="3" fill="#080b12" stroke="#94a3b8" stroke-width="1.2"/>
          <circle cx="88" cy="48" r="1.8" fill="#cbd5e1"/>
          <text x="110" y="64" text-anchor="middle" fill="${partId === "ads1115" ? "#7dd3fc" : "#c4b5fd"}" font-family="JetBrains Mono" font-size="7.6" font-weight="700">${partId === "ads1115" ? "ADS1115" : "TCA9548A"}</text>
          <text x="110" y="92" text-anchor="middle" fill="#94a3b8" font-family="JetBrains Mono" font-size="6.4">${partId === "ads1115" ? "16-BIT 4-CH ADC · 0x48" : "8-CH I2C MUX · 0x70"}</text>
          <g fill="#f4c542">
            ${Array.from({ length: 10 }, (_, i) => `<circle cx="${52 + i * 12.8}" cy="103" r="3"/><circle cx="${52 + i * 12.8}" cy="103" r="1.2" fill="#07090e"/>`).join("")}
          </g>
        </svg>`;

    case "hx711":
      return `
        <svg viewBox="0 0 220 130" class="part-svg" aria-label="HX711 Load Cell Amplifier">
          <rect x="40" y="20" width="140" height="90" rx="8" fill="#0c2b22" stroke="#34d399" stroke-opacity="0.6" stroke-width="1.5"/>
          ${pcbMountingHoles(40, 20, 140, 90, 3.5)}
          ${pcbTraceAccents(40, 20, 140, 90, "rgba(52,211,153,0.16)")}
          <rect x="86" y="42" width="48" height="44" rx="3" fill="#090c12" stroke="#94a3b8" stroke-width="1.2"/>
          <text x="110" y="67" text-anchor="middle" fill="#6ee7b7" font-family="JetBrains Mono" font-size="8" font-weight="700">HX711</text>
          <g fill="#f4c542">
            ${[0, 1, 2, 3, 4, 5].map((i) => `<circle cx="52" cy="${34 + i * 12}" r="3"/><circle cx="52" cy="${34 + i * 12}" r="1.2" fill="#07090e"/>`).join("")}
            ${[0, 1, 2, 3].map((i) => `<circle cx="168" cy="${44 + i * 14}" r="3"/><circle cx="168" cy="${44 + i * 14}" r="1.2" fill="#07090e"/>`).join("")}
          </g>
          <text x="110" y="99" text-anchor="middle" fill="#a7f3d0" font-family="JetBrains Mono" font-size="6.4">24-BIT BRIDGE AMP</text>
        </svg>`;

    case "gps-neo6m":
      return `
        <svg viewBox="0 0 220 130" class="part-svg" aria-label="NEO-6M GNSS GPS Receiver">
          <rect x="30" y="20" width="102" height="90" rx="8" fill="#102542" stroke="#38bdf8" stroke-opacity="0.6" stroke-width="1.5"/>
          ${pcbMountingHoles(30, 20, 102, 90, 3.2)}
          <rect x="46" y="38" width="52" height="52" rx="4" fill="#cbd5e1" stroke="#475569" stroke-width="1.3"/>
          <text x="72" y="67" text-anchor="middle" fill="#0f172a" font-family="JetBrains Mono" font-size="7.5" font-weight="700">NEO-6M</text>
          <circle cx="114" cy="42" r="3" fill="#22c55e"/>
          <rect x="142" y="30" width="52" height="52" rx="6" fill="#d6b37c" stroke="#92400e" stroke-width="1.4"/>
          <circle cx="168" cy="56" r="6" fill="#f4c542" stroke="#92400e" stroke-width="1"/>
          <text x="168" y="96" text-anchor="middle" fill="#93c5fd" font-family="JetBrains Mono" font-size="6.5">CERAMIC ANT</text>
          <path d="M132 56 L142 56" stroke="#f59e0b" stroke-width="2.2"/>
        </svg>`;

    case "lora-sx1278":
      return `
        <svg viewBox="0 0 220 130" class="part-svg" aria-label="SX1278 LoRa Transceiver">
          <rect x="36" y="20" width="124" height="90" rx="7" fill="#1e1b3a" stroke="#818cf8" stroke-opacity="0.65" stroke-width="1.5"/>
          <rect x="64" y="34" width="66" height="58" rx="4" fill="#cbd5e1" stroke="#64748b" stroke-width="1.3"/>
          <text x="97" y="60" text-anchor="middle" fill="#0f172a" font-family="JetBrains Mono" font-size="8" font-weight="700">SX1278</text>
          <text x="97" y="74" text-anchor="middle" fill="#334155" font-family="JetBrains Mono" font-size="6.5">LoRa 433/915</text>
          <line x1="160" y1="65" x2="196" y2="65" stroke="#f4c542" stroke-width="2.6"/>
          <circle cx="198" cy="65" r="4" fill="#f4c542"/>
          <path d="M174 44 A22 22 0 0 1 174 86" stroke="#818cf8" stroke-width="1.8" fill="none"/>
          <path d="M184 36 A32 32 0 0 1 184 94" stroke="#38bdf8" stroke-width="1.6" fill="none" opacity="0.65"/>
        </svg>`;

    case "ws2812b":
      return `
        <svg viewBox="0 0 220 130" class="part-svg" aria-label="WS2812B Addressable RGB LED Strip">
          <rect x="18" y="42" width="184" height="46" rx="6" fill="#141926" stroke="#475569" stroke-width="1.4"/>
          ${[0, 1, 2, 3, 4].map((i) => {
            const cols = ["#f43f5e", "#f59e0b", "#22c55e", "#38bdf8", "#a855f7"];
            const x = 32 + i * 33;
            return `<rect x="${x}" y="53" width="22" height="22" rx="3" fill="#e2e8f0" stroke="#64748b" stroke-width="1"/><circle cx="${x + 11}" cy="64" r="7" fill="${cols[i]}" opacity="0.92"/>`;
          }).join("")}
          <text x="110" y="106" text-anchor="middle" fill="#cbd5e1" font-family="JetBrains Mono" font-size="7.2">WS2812B · 5V · 1-WIRE DIN (800 kHz)</text>
        </svg>`;

    default:
      return `
        <svg viewBox="0 0 220 130" class="part-svg" aria-label="Robotics Hardware Module">
          <rect x="34" y="20" width="152" height="90" rx="8" fill="#131826" stroke="#38bdf8" stroke-opacity="0.5" stroke-width="1.5"/>
          ${pcbMountingHoles(34, 20, 152, 90, 3.6)}
          ${pcbTraceAccents(34, 20, 152, 90)}
          <rect x="80" y="40" width="60" height="40" rx="4" fill="#080a0f" stroke="#64748b" stroke-width="1.2"/>
          <circle cx="86" cy="46" r="1.8" fill="#cbd5e1"/>
          <text x="110" y="63" text-anchor="middle" fill="#93c5fd" font-family="JetBrains Mono" font-size="8.5" font-weight="700">${escapeHtml(partId.toUpperCase())}</text>
          <g fill="#f4c542">
            ${[0, 1, 2, 3, 4, 5].map((i) => `<circle cx="${60 + i * 20}" cy="97" r="3.6"/><circle cx="${60 + i * 20}" cy="97" r="1.5" fill="#07090e"/>`).join("")}
          </g>
          <circle cx="164" cy="40" r="3.2" fill="#22c55e"/>
        </svg>`;
  }
}

export function renderWireHarnessSvg(
  partName: string,
  boardLabel: string,
  pairs: [string, string][]
): string {
  const rowH = 30;
  const topOffset = 34;
  const h = Math.max(128, pairs.length * rowH + topOffset + 14);

  const wireColor = (pin: string) => {
    const p = pin.toUpperCase();
    if (p.includes("VCC") || p.includes("VIN") || p.includes("3.3") || p.includes("5V") || p.includes("VBUS") || p.includes("IN+") || p.includes("OUT+")) return "#ef4444";
    if (p.includes("GND") || p.includes("IN-") || p.includes("OUT-")) return "#94a3b8";
    if (p.includes("SDA") || p.includes("MOSI") || p.includes("PWM") || p.includes("IN_A") || p.includes("STEP") || p.includes("CANH") || p.includes("CTX")) return "#38bdf8";
    if (p.includes("SCL") || p.includes("SCK") || p.includes("IN_B") || p.includes("DIR") || p.includes("CANL") || p.includes("CRX")) return "#a78bfa";
    if (p.includes("TX") || p.includes("RX") || p.includes("CS")) return "#f59e0b";
    return "#34d399";
  };

  const rows = pairs
    .map(([src, dst], idx) => {
      const y = topOffset + 14 + idx * rowH;
      const col = wireColor(src);
      const bow = (idx - (pairs.length - 1) / 2) * 3;
      return `
        <g>
          <rect x="10" y="${y - 10}" width="84" height="20" rx="4" fill="#0d1320" stroke="${col}" stroke-opacity="0.65" stroke-width="1.2"/>
          <text x="48" y="${y + 3.5}" text-anchor="middle" fill="#f1f5f9" font-family="JetBrains Mono" font-size="9.5" font-weight="600">${escapeHtml(src)}</text>
          <circle cx="94" cy="${y}" r="4.2" fill="#07090e" stroke="#f4c542" stroke-width="1.6"/>
          <circle cx="94" cy="${y}" r="2" fill="${col}"/>
          <path d="M98 ${y} C134 ${y + bow}, 152 ${y - bow}, 188 ${y}" stroke="${col}" stroke-width="4.5" stroke-opacity="0.16" fill="none" stroke-linecap="round"/>
          <path d="M98 ${y} C134 ${y + bow}, 152 ${y - bow}, 188 ${y}" stroke="${col}" stroke-width="2.2" fill="none" stroke-linecap="round"/>
          <circle cx="192" cy="${y}" r="4.2" fill="#07090e" stroke="#f4c542" stroke-width="1.6"/>
          <circle cx="192" cy="${y}" r="2" fill="${col}"/>
          <rect x="196" y="${y - 10}" width="114" height="20" rx="4" fill="#0d1320" stroke="#334155" stroke-width="1.2"/>
          <text x="253" y="${y + 3.5}" text-anchor="middle" fill="#86efac" font-family="JetBrains Mono" font-size="9.5" font-weight="600">${escapeHtml(dst)}</text>
        </g>
      `;
    })
    .join("");

  return `
    <svg viewBox="0 0 320 ${h}" class="harness-svg">
      <rect x="4" y="24" width="96" height="${h - 30}" rx="7" fill="#0a0f1a" stroke="#1e293b" stroke-width="1.2"/>
      <rect x="186" y="24" width="130" height="${h - 30}" rx="7" fill="#0a0f1a" stroke="#1e293b" stroke-width="1.2"/>
      <text x="52" y="16" text-anchor="middle" fill="#94a3b8" font-family="JetBrains Mono" font-size="8.5" font-weight="700">${escapeHtml(partName.split(" ")[0].toUpperCase())} HEADER</text>
      <text x="251" y="16" text-anchor="middle" fill="#94a3b8" font-family="JetBrains Mono" font-size="8.5" font-weight="700">${escapeHtml(boardLabel.toUpperCase())} PINS</text>
      ${rows}
    </svg>
  `;
}
