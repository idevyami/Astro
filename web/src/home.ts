import { escapeHtml } from "./net_utils";

export interface HomeHubCallbacks {
  onNavigate: (mode: string) => void;
  onSelectBoard: (fqbn: string, openPinout: boolean) => void;
  onOpenSketch: (path: string) => void;
  onNewSketch: () => void;
  onOpenPalette: () => void;
}

const HOME_SVG = {
  code: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>`,
  scope: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>`,
  lab: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="7" cy="12" r="2"/><circle cx="17" cy="12" r="2"/><path d="M9 12h6"/></svg>`,
  parts: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>`,
  libs: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>`,
  pins: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="6" y="6" width="12" height="12" rx="1"/><path d="M9 1v5M15 1v5M9 18v5M15 18v5M1 9h5M1 15h5M18 9h5M18 15h5"/></svg>`,
  ai: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 2L15.09 8.26L22 9.27L17 14.14L18.18 21.02L12 17.77L5.82 21.02L7 14.14L2 9.27L8.91 8.26L12 2Z"/></svg>`,
  arrow: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>`,
};

export class HomeHubView {
  private root: HTMLElement;
  private cb: HomeHubCallbacks;
  private transportLabel = "SIMULATOR (1000 Hz)";
  private isDemo = true;
  private cliReady = false;

  constructor(root: HTMLElement, cb: HomeHubCallbacks) {
    this.root = root;
    this.cb = cb;
    this.render();
  }

  public updateStatus(transport: string, isDemo: boolean, cliReady: boolean) {
    this.transportLabel = transport;
    this.isDemo = isDemo;
    this.cliReady = cliReady;
    const pill = this.root.querySelector("#home-live-pill");
    if (pill) {
      pill.textContent = transport;
      pill.className = `home-status-pill ${isDemo ? "sim" : "hw"}`;
    }
    const cli = this.root.querySelector("#home-cli-pill");
    if (cli) {
      cli.textContent = cliReady ? "arduino-cli READY" : "arduino-cli Optional (Install for Flash)";
      cli.className = `home-status-pill ${cliReady ? "hw" : "muted"}`;
    }
  }

  private render() {
    this.root.innerHTML = `
      <div class="home-shell">
        <!-- HERO BANNER -->
        <section class="home-hero">
          <div class="home-hero-copy">
            <div class="home-eyebrow">
              <span class="pulse-dot"></span>
              <span>ASTRO ROBOTICS STUDIO · RUST ENGINE · GOLD MASTER</span>
            </div>
            <h1>Build, Flash &amp; Tune<br/><span class="grad-text">Real-Time Robotics Hardware.</span></h1>
            <p class="home-lead">
              One lightweight Rust binary uniting 7 Obsidian Glass engineering workstations: Code IDE Pro v2, 72-part Circuit Lab v10
              (FLIR Thermal, V-MAP, Auto-Wire, Auto-Fix ERC), 1 kHz Scope &amp; FFT + 6 3D Rigs, Hardware Parts Studio Pro (28 Calculators &amp; Stack Composer),
              Library Manager Pro (37 Curated Libs &amp; 4 Manifests), 3D Pins Pro v2 (8 MCUs), and AI Copilot Pro v5 with Pre-Flight Safety Gate &amp; 13 MCP tools.
            </p>
            <div class="home-hero-actions">
              <button class="btn btn-flash btn-lg" data-go="code">Open Code IDE ${HOME_SVG.arrow}</button>
              <button class="btn btn-verify btn-lg" data-go="lab">Circuit Lab (72 Parts)</button>
              <button class="btn btn-subtle btn-lg" data-go="ai">AI Copilot Pro v5</button>
              <button class="btn btn-subtle btn-lg" data-go="pinout">3D Pins (8 MCUs)</button>
              <button class="btn btn-subtle btn-lg" id="home-btn-cmd">Palette (Ctrl+K)</button>
            </div>
            <div class="home-pills">
              <span id="home-live-pill" class="home-status-pill ${this.isDemo ? "sim" : "hw"}">${escapeHtml(this.transportLabel)}</span>
              <span id="home-cli-pill" class="home-status-pill ${this.cliReady ? "hw" : "muted"}">${this.cliReady ? "arduino-cli READY" : "arduino-cli Optional (Install for Flash)"}</span>
            </div>
          </div>

          <div class="home-hero-orb" aria-hidden="true">
            <svg viewBox="0 0 260 260" class="atomic-svg">
              <defs>
                <radialGradient id="coreGlow" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stop-color="#e5484d" stop-opacity="0.95"/>
                  <stop offset="45%" stop-color="#3b82f6" stop-opacity="0.35"/>
                  <stop offset="100%" stop-color="#06070a" stop-opacity="0"/>
                </radialGradient>
              </defs>
              <circle cx="130" cy="130" r="105" fill="url(#coreGlow)"/>
              <ellipse cx="130" cy="130" rx="96" ry="38" fill="none" stroke="#60a5fa" stroke-opacity="0.45" stroke-width="1.3" transform="rotate(-24 130 130)"/>
              <ellipse cx="130" cy="130" rx="96" ry="38" fill="none" stroke="#e5484d" stroke-opacity="0.5" stroke-width="1.3" transform="rotate(36 130 130)"/>
              <ellipse cx="130" cy="130" rx="96" ry="38" fill="none" stroke="#a78bfa" stroke-opacity="0.4" stroke-width="1.3" transform="rotate(96 130 130)"/>
              <circle cx="130" cy="130" r="22" fill="#0d1018" stroke="#f87171" stroke-width="2"/>
              <circle cx="130" cy="130" r="9" fill="#e5484d"/>
              <circle cx="212" cy="94" r="4.5" fill="#60a5fa"/>
              <circle cx="62" cy="176" r="4" fill="#a78bfa"/>
              <circle cx="144" cy="36" r="3.5" fill="#4ade80"/>
            </svg>
          </div>
        </section>

        <!-- SYSTEM CAPABILITY KPI STRIP -->
        <section class="home-kpi-strip">
          <div class="home-kpi-card"><span>CIRCUIT LAB</span><strong>72 Parts · 18 Presets</strong></div>
          <div class="home-kpi-card"><span>3D MCU BOARDS</span><strong>8 Interactive PCBs</strong></div>
          <div class="home-kpi-card"><span>ENGINEERING TOOLS</span><strong>28 Calculators · I2C 128</strong></div>
          <div class="home-kpi-card"><span>CURATED LIBRARIES</span><strong>37 Libs · 6 Bundles</strong></div>
          <div class="home-kpi-card"><span>AI &amp; MCP AGENT</span><strong>v5 Safety Gate · 13 Tools</strong></div>
        </section>

        <!-- ALL 7 WORKSPACE WORKSTATIONS -->
        <section class="home-section">
          <div class="home-section-head">
            <span class="panel-title">GOLD MASTER WORKSTATIONS (7)</span>
            <span class="mono-dim">Instant switching · zero page reloads · unified target MCU</span>
          </div>
          <div class="home-cards-grid">
            <button class="feature-tile" data-go="code">
              <div class="tile-icon icon-blue">${HOME_SVG.code}</div>
              <div class="tile-title">Code IDE Pro v2</div>
              <div class="tile-desc">Outline, Breadcrumb, FreeRTOS/WDT Linter, Serial Pro v2 (ANSI/HEX/Panic), Bitwise Lab &amp; Partition Analyzer.</div>
            </button>
            <button class="feature-tile" data-go="studio">
              <div class="tile-icon icon-cyan">${HOME_SVG.scope}</div>
              <div class="tile-title">Scope &amp; Split Pro</div>
              <div class="tile-desc">1 kHz WebSocket Oscilloscope, RMS/P2P Stats, Math Channel, FFT Biquad Notch C++, PID Advisor &amp; 6 3D Rigs.</div>
            </button>
            <button class="feature-tile" data-go="lab">
              <div class="tile-icon icon-crimson">${HOME_SVG.lab}</div>
              <div class="tile-title">Circuit Lab v10</div>
              <div class="tile-desc">72 interactive parts, 18 presets, FLIR Thermal Heatmap, V-MAP, Virtual I2C Scanner, Auto-Wire &amp; Auto-Fix ERC.</div>
            </button>
            <button class="feature-tile" data-go="parts">
              <div class="tile-icon icon-green">${HOME_SVG.parts}</div>
              <div class="tile-title">Hardware Parts Studio Pro</div>
              <div class="tile-desc">30 PCB vector modules, 22-module Stack Composer with USB power bar, 28 calculators &amp; 128-cell I2C conflict matrix.</div>
            </button>
            <button class="feature-tile" data-go="libs">
              <div class="tile-icon icon-amber">${HOME_SVG.libs}</div>
              <div class="tile-title">Library Manager Pro</div>
              <div class="tile-desc">37 curated libraries, SemVer pin/rollback, live #include audit, 6 bundles &amp; PlatformIO / sketch.yaml / ESP-IDF export.</div>
            </button>
            <button class="feature-tile" data-go="pinout">
              <div class="tile-icon icon-blue">${HOME_SVG.pins}</div>
              <div class="tile-title">3D Pins Pro v2</div>
              <div class="tile-desc">8 3D boards, floating callouts, 3D bus arcs, 5 robotics stack templates, Cross-MCU migration &amp; printable SVG sheet.</div>
            </button>
            <button class="feature-tile" data-go="ai">
              <div class="tile-icon icon-violet">${HOME_SVG.ai}</div>
              <div class="tile-title">AI Copilot Pro v5</div>
              <div class="tile-desc">Pre-Flight Safety Gate + Auto-Fix, inline diff vs sketch, Offline Triage, Per-Tool Policy Matrix, 6 skill packs &amp; 13 MCP tools.</div>
            </button>
          </div>
        </section>

        <!-- SUPPORTED 3D BOARDS + STARTER SKETCHES -->
        <section class="home-bottom-grid">
          <div class="home-section">
            <div class="home-section-head">
              <span class="panel-title">8 INTERACTIVE 3D BOARDS</span>
              <span class="mono-dim">Click to select &amp; inspect 3D PCB</span>
            </div>
            <div class="board-deck">
              <button class="board-tile" data-fqbn="esp32:esp32:esp32">
                <div class="board-tile-top"><strong>ESP32 DevKit v1</strong><span class="board-tag">240 MHz</span></div>
                <div class="mono-dim">Dual-Core Xtensa · Wi-Fi/BLE · 3.3V</div>
              </button>
              <button class="board-tile" data-fqbn="esp32:esp32:esp32s3">
                <div class="board-tile-top"><strong>ESP32-S3 DevKitC</strong><span class="board-tag">AI SIMD</span></div>
                <div class="mono-dim">Dual USB-C · 8MB Flash · PSRAM</div>
              </button>
              <button class="board-tile" data-fqbn="teensy:avr:teensy41">
                <div class="board-tile-top"><strong>Teensy 4.1</strong><span class="board-tag">600 MHz</span></div>
                <div class="mono-dim">ARM Cortex-M7 · 3x CAN-FD · microSD</div>
              </button>
              <button class="board-tile" data-fqbn="rp2040:rp2040:rpipico">
                <div class="board-tile-top"><strong>Raspberry Pi Pico</strong><span class="board-tag">RP2040</span></div>
                <div class="mono-dim">133 MHz Dual M0+ · 8x PIO · 3.3V</div>
              </button>
              <button class="board-tile" data-fqbn="STMicroelectronics:stm32:GenF1">
                <div class="board-tile-top"><strong>STM32 Blue Pill</strong><span class="board-tag">72 MHz</span></div>
                <div class="mono-dim">ARM Cortex-M3 · Native CAN + USB</div>
              </button>
              <button class="board-tile" data-fqbn="arduino:avr:uno">
                <div class="board-tile-top"><strong>Arduino Uno R3</strong><span class="board-tag">5V AVR</span></div>
                <div class="mono-dim">ATmega328P · Classic Prototyping</div>
              </button>
              <button class="board-tile" data-fqbn="arduino:avr:nano">
                <div class="board-tile-top"><strong>Arduino Nano V3</strong><span class="board-tag">COMPACT</span></div>
                <div class="mono-dim">ATmega328P TQFP · 8x ADC · Breadboard</div>
              </button>
              <button class="board-tile" data-fqbn="arduino:avr:mega">
                <div class="board-tile-top"><strong>Arduino Mega 2560</strong><span class="board-tag">54 I/O</span></div>
                <div class="mono-dim">ATmega2560 · 4x UART · 15x PWM</div>
              </button>
            </div>
          </div>

          <div class="home-section">
            <div class="home-section-head">
              <span class="panel-title">STARTER ROBOTICS SKETCHES</span>
              <button class="btn btn-ghost" id="home-new-sketch">+ NEW SKETCH</button>
            </div>
            <div class="sketch-deck">
              <button class="sketch-tile" data-sketch="bldc_pid_controller/bldc_pid_controller.ino">
                <div><strong>BLDC 1 kHz PID Controller</strong><div class="mono-dim">PT1-filtered derivative + live SET commands</div></div>
                <span class="sketch-arrow">${HOME_SVG.arrow}</span>
              </button>
              <button class="sketch-tile" data-sketch="esp32_imu_3d/esp32_imu_3d.ino">
                <div><strong>ESP32 3D IMU Attitude Streamer</strong><div class="mono-dim">I2C 400 kHz Roll / Pitch / Yaw loop</div></div>
                <span class="sketch-arrow">${HOME_SVG.arrow}</span>
              </button>
              <button class="sketch-tile" data-sketch="diff_drive_robot/diff_drive_robot.ino">
                <div><strong>2-Wheel Differential Drive</strong><div class="mono-dim">Inverse wheel velocity kinematics</div></div>
                <span class="sketch-arrow">${HOME_SVG.arrow}</span>
              </button>
            </div>

            <div class="home-kbd-strip">
              <span><kbd>Ctrl+K</kbd> Palette</span>
              <span><kbd>Ctrl+Shift+B</kbd> Verify</span>
              <span><kbd>Ctrl+J</kbd> Quick Agent</span>
              <span><kbd>Ctrl+S</kbd> Save</span>
            </div>
          </div>
        </section>
      </div>
    `;

    this.root.querySelectorAll("[data-go]").forEach((el) => {
      el.addEventListener("click", () => this.cb.onNavigate((el as HTMLElement).dataset.go || "code"));
    });
    this.root.querySelectorAll("[data-fqbn]").forEach((el) => {
      el.addEventListener("click", () => this.cb.onSelectBoard((el as HTMLElement).dataset.fqbn || "esp32:esp32:esp32", true));
    });
    this.root.querySelectorAll("[data-sketch]").forEach((el) => {
      el.addEventListener("click", () => this.cb.onOpenSketch((el as HTMLElement).dataset.sketch || ""));
    });
    this.root.querySelector("#home-new-sketch")?.addEventListener("click", () => this.cb.onNewSketch());
    this.root.querySelector("#home-btn-cmd")?.addEventListener("click", () => this.cb.onOpenPalette());
  }
}
