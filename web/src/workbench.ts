import {
  BoardType,
  createComponent,
  createMcuBoard,
  getPinWorldPosition,
  I2C_ADDR_OPTIONS,
  LAB_CATALOG,
  normalizeRotation,
  parseLabDiagram,
  PartCategory,
  PartType,
  renderCatalogThumbSvg,
  renderPartBodySvg,
  serializeLabDiagram,
  WorkbenchPart,
  Wire,
} from "./lab_parts";
import {
  AnalogTraceChannel,
  auditLabCircuit,
  autoFixCircuitIssues,
  computeAllNets,
  computeAutoWireAllPlan,
  computeAutoWirePlan,
  computeCircuitHealthScore,
  computeLivePinVoltages,
  computeMcuPinoutMatrix,
  computePartThermalMap,
  computeTidyCircuitLayout,
  ConnectedNet,
  estimateCircuitPowerBudget,
  exportLogicChannelsToVcd,
  generateCircuitReportMarkdown,
  generateLabBomMarkdown,
  generateSketchFromLab,
  generateWiringNetlistMarkdown,
  LabFaultMode,
  LogicChannel,
  measureDifferentialProbe,
  recordAnalogTraces,
  renderAnalogScopeCanvas,
  renderLogicAnalyzerCanvas,
  scanLabI2cBus,
  stepLabSimulation,
  traceConnectedNet,
} from "./lab_sim";
import { labIcon } from "./lab_icons";

const WIRE_COLORS = [
  { id: "auto", hex: "auto", label: "Auto" },
  { id: "red", hex: "#ef4444", label: "VCC" },
  { id: "blk", hex: "#64748b", label: "GND" },
  { id: "cyn", hex: "#38bdf8", label: "Sig" },
  { id: "grn", hex: "#34d399", label: "I2C" },
  { id: "amb", hex: "#f59e0b", label: "Analog" },
  { id: "vio", hex: "#a78bfa", label: "PWM" },
  { id: "wht", hex: "#e2e8f0", label: "Aux" },
];



function escHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export class CircuitWorkbench {
  private root: HTMLElement;
  private boardType: BoardType = "esp32";
  private parts: WorkbenchPart[] = [];
  private wires: Wire[] = [];
  private undoStack: { parts: string; wires: string }[] = [];
  private redoStack: { parts: string; wires: string }[] = [];

  private running = false;
  private simTick = 0;
  private simSpeed = 1;
  private simTimer: number | null = null;
  private simLogs: string[] = [];
  private logicHistory = new Map<string, LogicChannel>();
  private analogHistory = new Map<string, AnalogTraceChannel>();
  private scopeMode: "logic" | "analog" = "logic";

  // Canvas & tool state
  private zoom = 1.0;
  private panX = 0;
  private panY = 0;
  private snapGrid = true;
  private canvasExpanded = false;
  private hideLeft = false;
  private hideRight = false;
  private inspectorTab: "inspect" | "inputs" | "nets" | "pins" | "guard" = "inspect";
  private pinFilter: "all" | "free" | "used" = "all";
  private showHelp = false;
  private showExportMenu = false;
  private showProjectsMenu = false;
  private cmdOpen = false;
  private cmdQuery = "";
  private cmdIndex = 0;
  private ctxMenu: { uid: string; x: number; y: number } | null = null;
  private thermalView = false;
  private voltageView = false;
  private probeMode = false;
  private probePinA: { uid: string; pin: string } | null = null;
  private notes: { id: string; x: number; y: number; text: string }[] = [];
  private faultMode: LabFaultMode = "none";
  private highlightedNet: ConnectedNet | null = null;
  private wireStyle: "ortho" | "bezier" = "ortho";
  private wireColor = "auto";
  private selectedUid: string | null = null;
  private selectedUids = new Set<string>();
  private selectedWireId: string | null = null;
  private activeCategory: "ALL" | PartCategory = "ALL";
  private searchQuery = "";
  private hoveredPinInfo = "Hover pin to inspect · Shift+Drag multi-select · Ctrl+K Command Palette · Space Run/Stop · ? Help";

  private draggingPart: { uid: string; offX: number; offY: number } | null = null;
  private draggingGroup: { items: { uid: string; origX: number; origY: number }[]; startX: number; startY: number } | null = null;
  private draggingNote: { id: string; offX: number; offY: number } | null = null;
  private marquee: { x0: number; y0: number; x1: number; y1: number } | null = null;
  private panningCanvas: { startX: number; startY: number; origPanX: number; origPanY: number } | null = null;
  private pendingWire: { uid: string; pinId: string; x: number; y: number } | null = null;
  private mousePos = { x: 0, y: 0 };
  private partCounter = 1;

  private getCode: () => string;
  private onApplyCode: (code: string) => void;
  private onBoardChange?: (boardId: BoardType) => void;
  private onToast: (msg: string, type?: "info" | "ok" | "err") => void;
  private onKeyDown: (e: KeyboardEvent) => void;

  constructor(
    root: HTMLElement,
    opts: {
      getCode: () => string;
      onApplyCode: (code: string) => void;
      onBoardChange?: (boardId: BoardType) => void;
      onToast: (msg: string, type?: "info" | "ok" | "err") => void;
    }
  ) {
    this.root = root;
    this.getCode = opts.getCode;
    this.onApplyCode = opts.onApplyCode;
    this.onBoardChange = opts.onBoardChange;
    this.onToast = opts.onToast;
    if (this.restoreAutosave()) {
      this.render();
    } else {
      this.loadPreset("smart_servo");
    }

    this.onKeyDown = (e: KeyboardEvent) => {
      if (document.getElementById("app")?.dataset.view !== "lab") return;
      const key = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && key === "k") {
        e.preventDefault();
        this.cmdOpen = !this.cmdOpen;
        this.cmdQuery = "";
        this.cmdIndex = 0;
        this.render();
        if (this.cmdOpen) (this.root.querySelector("#wb-cmd-input") as HTMLInputElement | null)?.focus();
        return;
      }
      const tag = document.activeElement?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      if ((e.ctrlKey || e.metaKey) && key === "a") {
        e.preventDefault();
        this.selectedUids = new Set(this.parts.filter((p) => p.uid !== "mcu-board").map((p) => p.uid));
        this.selectedUid = this.selectedUids.size > 0 ? Array.from(this.selectedUids)[0] : null;
        this.selectedWireId = null;
        if (this.selectedUids.size > 0) this.inspectorTab = "inspect";
        this.render();
      } else if (e.code === "Space") {
        e.preventDefault();
        if (this.running) this.stopSim();
        else this.startSim();
      } else if (e.key === "?") {
        e.preventDefault();
        this.showHelp = !this.showHelp;
        this.render();
      } else if (e.key === "[") {
        e.preventDefault();
        this.hideLeft = !this.hideLeft;
        this.render();
      } else if (e.key === "]") {
        e.preventDefault();
        this.hideRight = !this.hideRight;
        this.render();
      } else if (e.key === "/") {
        e.preventDefault();
        if (this.hideLeft) { this.hideLeft = false; this.render(); }
        (this.root.querySelector("#wb-part-search") as HTMLInputElement | null)?.focus();
      } else if ((e.ctrlKey || e.metaKey) && key === "z" && !e.shiftKey) {
        e.preventDefault();
        this.undo();
      } else if ((e.ctrlKey || e.metaKey) && (key === "y" || (key === "z" && e.shiftKey))) {
        e.preventDefault();
        this.redo();
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey && key === "r") {
        if (this.selectedUid && this.selectedUid !== "mcu-board") {
          e.preventDefault();
          this.rotatePart(this.selectedUid);
        }
      } else if (e.key === "Delete" || e.key === "Backspace") {
        if (this.selectedWireId) {
          e.preventDefault();
          this.deleteWire(this.selectedWireId);
        } else if (this.selectedUids.size >= 2) {
          e.preventDefault();
          this.deleteSelectedParts();
        } else if (this.selectedUid && this.selectedUid !== "mcu-board") {
          e.preventDefault();
          this.deletePart(this.selectedUid);
        }
      } else if (e.key === "Escape") {
        if (this.pendingWire || this.selectedWireId || this.selectedUid || this.selectedUids.size > 0 || this.ctxMenu || this.showHelp || this.cmdOpen || this.showExportMenu || this.showProjectsMenu) {
          this.pendingWire = null;
          this.selectedWireId = null;
          this.selectedUid = null;
          this.selectedUids.clear();
          this.ctxMenu = null;
          this.showHelp = false;
          this.cmdOpen = false;
          this.showExportMenu = false;
          this.showProjectsMenu = false;
          this.render();
        }
      } else if ((e.ctrlKey || e.metaKey) && key === "d") {
        if (this.selectedUid && this.selectedUid !== "mcu-board") {
          e.preventDefault();
          this.duplicatePart(this.selectedUid);
        }
      }
    };
    window.addEventListener("keydown", this.onKeyDown);
  }

  public dispose() {
    this.stopSim();
    window.removeEventListener("keydown", this.onKeyDown);
  }

  private pushUndo() {
    this.undoStack.push({
      parts: JSON.stringify(this.parts),
      wires: JSON.stringify(this.wires),
    });
    this.redoStack = [];
    if (this.undoStack.length > 25) this.undoStack.shift();
  }

  private undo() {
    const snap = this.undoStack.pop();
    if (!snap) return;
    this.redoStack.push({ parts: JSON.stringify(this.parts), wires: JSON.stringify(this.wires) });
    this.parts = JSON.parse(snap.parts);
    this.wires = JSON.parse(snap.wires);
    this.render();
    this.onToast("Undid last circuit edit", "info");
  }

  private redo() {
    const snap = this.redoStack.pop();
    if (!snap) return;
    this.undoStack.push({ parts: JSON.stringify(this.parts), wires: JSON.stringify(this.wires) });
    this.parts = JSON.parse(snap.parts);
    this.wires = JSON.parse(snap.wires);
    this.render();
    this.onToast("Redid circuit edit", "info");
  }

  private autoWirePart(uid: string) {
    const plan = computeAutoWirePlan(this.parts, this.wires, uid);
    if (plan.length === 0) {
      this.onToast("All pins on this component are already wired", "info");
      return;
    }
    this.pushUndo();
    for (const edge of plan) {
      this.connect(edge.fromUid, edge.fromPin, edge.toUid, edge.toPin, edge.color);
    }
    this.render();
    this.onToast(`Auto-wired ${plan.length} pin(s) to MCU`, "ok");
  }

  private exportBom() {
    const md = generateLabBomMarkdown(this.parts, this.wires);
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(md).catch(() => {});
    }
    const blob = new Blob([md], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `astro_bom_${this.boardType}.md`;
    a.click();
    URL.revokeObjectURL(url);
    this.showExportMenu = false;
    this.render();
    this.onToast(`Exported & copied BOM (${this.parts.length} parts)`, "ok");
  }

  private exportDesignReport() {
    const md = generateCircuitReportMarkdown(this.parts, this.wires);
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(md).catch(() => {});
    }
    const blob = new Blob([md], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `astro_design_report_${this.boardType}.md`;
    a.click();
    URL.revokeObjectURL(url);
    this.showExportMenu = false;
    this.render();
    this.onToast("Exported & copied Full Hardware Design Report (.md)", "ok");
  }

  private tidyLayout() {
    this.pushUndo();
    const layout = computeTidyCircuitLayout(this.parts);
    for (const p of this.parts) {
      const next = layout.get(p.uid);
      if (next) {
        p.x = next.x;
        p.y = next.y;
      }
    }
    this.zoom = 1.0;
    this.panX = 0;
    this.panY = 0;
    this.render();
    this.onToast(`Auto-arranged ${this.parts.length} parts cleanly`, "ok");
  }

  private autoWireAll() {
    const plan = computeAutoWireAllPlan(this.parts, this.wires);
    if (plan.length === 0) {
      this.onToast("All components on the schematic are already wired", "info");
      return;
    }
    this.pushUndo();
    for (const edge of plan) {
      this.connect(edge.fromUid, edge.fromPin, edge.toUid, edge.toPin, edge.color);
    }
    this.render();
    this.onToast(`Auto-wired ${plan.length} pin(s) across all components`, "ok");
  }

  private singleStepSim() {
    if (this.running) this.stopSim();
    this.simTick++;
    const logLine = stepLabSimulation(this.parts, this.wires, this.getCode(), this.simTick * 0.05, this.logicHistory, this.faultMode);
    if (logLine) {
      this.simLogs.push(`[STEP] ${logLine}`);
      if (this.simLogs.length > 20) this.simLogs.shift();
    }
    this.updateLiveVisuals();
    this.onToast(`Stepped +50ms (t=${(this.simTick * 0.05).toFixed(2)}s)`, "info");
  }

  private runI2cScanner() {
    const res = scanLabI2cBus(this.parts, this.wires, this.faultMode);
    this.simLogs.push(res.reportText);
    if (this.simLogs.length > 20) this.simLogs.shift();
    const logEl = this.root.querySelector("#wb-sim-log");
    if (logEl) logEl.textContent = this.simLogs.join("\n");
    this.onToast(res.reportText, res.busLocked || res.collisions.length > 0 ? "err" : "ok");
  }

  private addSchematicNote() {
    const txt = window.prompt("Enter schematic engineering note (click note on canvas to remove):", "3.3V Logic Only — Max 12mA/pin");
    if (!txt || !txt.trim()) return;
    this.notes.push({
      id: `note-${Date.now()}`,
      x: 372,
      y: Math.max(14, 18 + this.notes.length * 30),
      text: txt.trim().slice(0, 64),
    });
    this.render();
    this.onToast("Added engineering note to schematic", "ok");
  }

  private exportNetlist() {
    const md = generateWiringNetlistMarkdown(this.parts, this.wires);
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(md).catch(() => {});
    }
    const blob = new Blob([md], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `astro_netlist_${this.boardType}.md`;
    a.click();
    URL.revokeObjectURL(url);
    this.onToast(`Exported & copied Wiring Netlist (${this.wires.length} wires)`, "ok");
  }

  private saveAutosave() {
    try {
      const payload = serializeLabDiagram(this.boardType, this.parts, this.wires);
      localStorage.setItem("astro_circuit_lab_autosave_v6", JSON.stringify({ ...payload, notes: this.notes }));
    } catch { /* ignore storage quota */ }
  }

  private restoreAutosave(): boolean {
    try {
      const raw = localStorage.getItem("astro_circuit_lab_autosave_v6");
      if (!raw) return false;
      const data = JSON.parse(raw);
      const parsed = parseLabDiagram(data);
      if (parsed.parts.length === 0) return false;
      this.boardType = parsed.board;
      this.parts = parsed.parts;
      this.wires = parsed.wires;
      this.notes = Array.isArray(data.notes) ? data.notes.slice(0, 12) : [];
      this.partCounter = this.parts.length + 1;
      return true;
    } catch {
      return false;
    }
  }

  public loadPreset(preset: "smart_servo" | "imu_gimbal" | "drone_fc" | "greenhouse_24_7" | "climate_hub" | "rover_us" | "stepper_counter" | "access_rfid" | "tft_telemetry" | "foc_motor_bench" | "mixed_3v3_5v_bridge" | "i2c_multi_sensor_lab" | "fire_gas_alarm" | "smart_weather_station" | "lora_industrial_node" | "thermal_fan_controller" | "autonomous_lidar_rover" | "precision_analog_daq") {
    this.stopSim();
    this.pushUndo();
    this.boardType = preset === "stepper_counter" ? "uno" : "esp32";
    this.parts = [createMcuBoard(this.boardType, 372, 56)];
    this.wires = [];
    this.notes = [];
    this.selectedUid = null;
    this.selectedUids.clear();
    this.partCounter = 1;
    this.logicHistory.clear();
    this.analogHistory.clear();

    if (preset === "smart_servo") {
      const pot = createComponent("pot", 60, 68, this.partCounter++);
      const res = createComponent("resistor", 196, 268, this.partCounter++);
      const led = createComponent("led", 72, 240, this.partCounter++);
      const servo = createComponent("servo", 650, 68, this.partCounter++);
      const oled = createComponent("oled", 640, 248, this.partCounter++);
      this.parts.push(pot, res, led, servo, oled);
      this.connect(pot.uid, "VCC", "mcu-board", "3V3", "#ef4444");
      this.connect(pot.uid, "GND", "mcu-board", "GND", "#64748b");
      this.connect(pot.uid, "SIG", "mcu-board", "GPIO 34", "#f59e0b");
      // Series 220Ω resistor -> LED!
      this.connect("mcu-board", "GPIO 2", res.uid, "B", "#38bdf8");
      this.connect(res.uid, "A", led.uid, "ANODE", "#38bdf8");
      this.connect(led.uid, "GND", "mcu-board", "GND", "#64748b");
      this.connect(servo.uid, "PWM", "mcu-board", "GPIO 18", "#a78bfa");
      this.connect(servo.uid, "VCC", "mcu-board", "5V", "#ef4444");
      this.connect(servo.uid, "GND", "mcu-board", "GND2", "#64748b");
      this.connect(oled.uid, "SDA", "mcu-board", "GPIO 21", "#34d399");
      this.connect(oled.uid, "SCL", "mcu-board", "GPIO 22", "#38bdf8");
      this.connect(oled.uid, "VCC", "mcu-board", "3V3", "#ef4444");
      this.connect(oled.uid, "GND", "mcu-board", "GND2", "#64748b");
    } else if (preset === "imu_gimbal") {
      const imu = createComponent("mpu6050", 60, 84, this.partCounter++);
      const neo = createComponent("neopixel", 72, 236, this.partCounter++);
      const servo = createComponent("servo", 652, 84, this.partCounter++);
      const oled = createComponent("oled", 640, 248, this.partCounter++);
      this.parts.push(imu, neo, servo, oled);
      this.connect(imu.uid, "SDA", "mcu-board", "GPIO 21", "#34d399");
      this.connect(imu.uid, "SCL", "mcu-board", "GPIO 22", "#38bdf8");
      this.connect(neo.uid, "DIN", "mcu-board", "GPIO 16", "#f59e0b");
      this.connect(servo.uid, "PWM", "mcu-board", "GPIO 18", "#a78bfa");
      this.connect(oled.uid, "SDA", "mcu-board", "GPIO 21", "#34d399");
      this.connect(oled.uid, "SCL", "mcu-board", "GPIO 22", "#38bdf8");
    } else if (preset === "drone_fc") {
      const imu = createComponent("mpu6050", 48, 56, this.partCounter++);
      const baro = createComponent("bme280", 48, 178, this.partCounter++);
      const tof = createComponent("vl53l0x", 48, 298, this.partCounter++);
      const ina = createComponent("ina219", 644, 62, this.partCounter++);
      const oled = createComponent("oled", 640, 238, this.partCounter++);
      this.parts.push(imu, baro, tof, ina, oled);
      for (const dev of [imu, baro, tof, ina, oled]) {
        this.connect(dev.uid, "SDA", "mcu-board", "GPIO 21", "#34d399");
        this.connect(dev.uid, "SCL", "mcu-board", "GPIO 22", "#38bdf8");
      }
    } else if (preset === "greenhouse_24_7") {
      const bme = createComponent("bme280", 48, 44, this.partCounter++);
      const rtc = createComponent("ds3231", 44, 166, this.partCounter++);
      const soil = createComponent("soil_cap", 64, 294, this.partCounter++);
      const relay = createComponent("relay", 652, 56, this.partCounter++);
      relay.label = "Pump Relay";
      const oled = createComponent("oled", 640, 198, this.partCounter++);
      const buz = createComponent("buzzer", 664, 332, this.partCounter++);
      this.parts.push(bme, rtc, soil, relay, oled, buz);
      this.connect(bme.uid, "SDA", "mcu-board", "GPIO 21", "#34d399");
      this.connect(bme.uid, "SCL", "mcu-board", "GPIO 22", "#38bdf8");
      this.connect(rtc.uid, "SDA", "mcu-board", "GPIO 21", "#34d399");
      this.connect(rtc.uid, "SCL", "mcu-board", "GPIO 22", "#38bdf8");
      this.connect(soil.uid, "VCC", "mcu-board", "3V3", "#ef4444");
      this.connect(soil.uid, "GND", "mcu-board", "GND", "#64748b");
      this.connect(soil.uid, "AO", "mcu-board", "GPIO 34", "#f59e0b");
      this.connect(relay.uid, "IN", "mcu-board", "GPIO 27", "#a78bfa");
      this.connect(oled.uid, "SDA", "mcu-board", "GPIO 21", "#34d399");
      this.connect(oled.uid, "SCL", "mcu-board", "GPIO 22", "#38bdf8");
      this.connect(buz.uid, "SIG", "mcu-board", "GPIO 4", "#fb7185");
    } else if (preset === "climate_hub") {
      const dht = createComponent("dht22", 72, 84, this.partCounter++);
      const sw = createComponent("switch", 72, 248, this.partCounter++);
      const relay = createComponent("relay", 652, 84, this.partCounter++);
      const lcd = createComponent("lcd1602", 632, 248, this.partCounter++);
      this.parts.push(dht, sw, relay, lcd);
      this.connect(dht.uid, "DATA", "mcu-board", "GPIO 14", "#38bdf8");
      this.connect(sw.uid, "OUT", "mcu-board", "GPIO 13", "#f59e0b");
      this.connect(relay.uid, "IN", "mcu-board", "GPIO 19", "#a78bfa");
      this.connect(lcd.uid, "SDA", "mcu-board", "GPIO 21", "#34d399");
      this.connect(lcd.uid, "SCL", "mcu-board", "GPIO 22", "#38bdf8");
    } else if (preset === "rover_us") {
      const us = createComponent("ultrasonic", 56, 84, this.partCounter++);
      const pir = createComponent("pir", 76, 248, this.partCounter++);
      const motor = createComponent("motor", 656, 78, this.partCounter++);
      const buz = createComponent("buzzer", 666, 250, this.partCounter++);
      this.parts.push(us, pir, motor, buz);
      this.connect(us.uid, "TRIG", "mcu-board", "GPIO 25", "#38bdf8");
      this.connect(us.uid, "ECHO", "mcu-board", "GPIO 26", "#f59e0b");
      this.connect(pir.uid, "OUT", "mcu-board", "GPIO 27", "#34d399");
      this.connect(motor.uid, "PWM", "mcu-board", "GPIO 19", "#a78bfa");
      this.connect(buz.uid, "SIG", "mcu-board", "GPIO 4", "#fb7185");
    } else if (preset === "access_rfid") {
      const rfid = createComponent("rfid_rc522", 42, 46, this.partCounter++);
      const pad = createComponent("keypad4x4", 54, 198, this.partCounter++);
      const lcd = createComponent("lcd2004", 626, 46, this.partCounter++);
      const relay = createComponent("relay", 640, 194, this.partCounter++);
      relay.label = "Door Lock Relay";
      const buz = createComponent("buzzer", 656, 320, this.partCounter++);
      this.parts.push(rfid, pad, lcd, relay, buz);
      this.connect(rfid.uid, "SDA", "mcu-board", "GPIO 5", "#38bdf8");
      this.connect(rfid.uid, "VCC", "mcu-board", "3V3", "#ef4444");
      this.connect(rfid.uid, "GND", "mcu-board", "GND", "#64748b");
      this.connect(lcd.uid, "SDA", "mcu-board", "GPIO 21", "#34d399");
      this.connect(lcd.uid, "SCL", "mcu-board", "GPIO 22", "#38bdf8");
      this.connect(relay.uid, "IN", "mcu-board", "GPIO 27", "#a78bfa");
      this.connect(buz.uid, "SIG", "mcu-board", "GPIO 4", "#fb7185");
    } else if (preset === "tft_telemetry") {
      const gps = createComponent("gps_neo6m", 46, 52, this.partCounter++);
      const hx = createComponent("hx711", 40, 198, this.partCounter++);
      const sd = createComponent("sdcard", 48, 326, this.partCounter++);
      const tft = createComponent("tft_ili9341", 634, 62, this.partCounter++);
      const mat = createComponent("led_matrix", 666, 242, this.partCounter++);
      this.parts.push(gps, hx, sd, tft, mat);
      this.connect(gps.uid, "TX", "mcu-board", "GPIO 16", "#38bdf8");
      this.connect(gps.uid, "RX", "mcu-board", "GPIO 17", "#f59e0b");
      this.connect(hx.uid, "DT", "mcu-board", "GPIO 25", "#34d399");
      this.connect(hx.uid, "SCK", "mcu-board", "GPIO 26", "#38bdf8");
      this.connect(sd.uid, "CS", "mcu-board", "GPIO 13", "#a78bfa");
      this.connect(tft.uid, "CS", "mcu-board", "GPIO 5", "#38bdf8");
      this.connect(tft.uid, "DC", "mcu-board", "GPIO 2", "#f59e0b");
      this.connect(mat.uid, "DIN", "mcu-board", "GPIO 23", "#fb7185");
    } else if (preset === "foc_motor_bench") {
      const pot = createComponent("pot", 58, 56, this.partCounter++);
      const ina = createComponent("ina219", 46, 200, this.partCounter++);
      const l298 = createComponent("l298n", 42, 322, this.partCounter++);
      const motor = createComponent("motor", 656, 52, this.partCounter++);
      const enc = createComponent("as5600", 644, 194, this.partCounter++);
      const oled = createComponent("oled", 640, 316, this.partCounter++);
      this.parts.push(pot, ina, l298, motor, enc, oled);
      this.connect(pot.uid, "SIG", "mcu-board", "GPIO 34", "#f59e0b");
      this.connect(ina.uid, "SDA", "mcu-board", "GPIO 21", "#34d399");
      this.connect(ina.uid, "SCL", "mcu-board", "GPIO 22", "#38bdf8");
      this.connect(l298.uid, "ENA", "mcu-board", "GPIO 25", "#a78bfa");
      this.connect(motor.uid, "PWM", "mcu-board", "GPIO 19", "#a78bfa");
      this.connect(enc.uid, "SDA", "mcu-board", "GPIO 21", "#34d399");
      this.connect(enc.uid, "SCL", "mcu-board", "GPIO 22", "#38bdf8");
      this.connect(oled.uid, "SDA", "mcu-board", "GPIO 21", "#34d399");
      this.connect(oled.uid, "SCL", "mcu-board", "GPIO 22", "#38bdf8");
    } else if (preset === "mixed_3v3_5v_bridge") {
      const ntc = createComponent("thermistor_ntc", 56, 48, this.partCounter++);
      const hall = createComponent("hall_a3144", 54, 162, this.partCounter++);
      const shifter = createComponent("logic_shifter", 44, 276, this.partCounter++);
      const rgb = createComponent("rgb_led", 662, 48, this.partCounter++);
      const bjt = createComponent("transistor_2n2222", 660, 174, this.partCounter++);
      const diode = createComponent("diode_1n4007", 660, 300, this.partCounter++);
      this.parts.push(ntc, hall, shifter, rgb, bjt, diode);
      this.notes = [{ id: "n1", x: 372, y: 18, text: "3.3V Logic -> 5V Bridge + Flyback Guard" }];
      this.connect(ntc.uid, "AO", "mcu-board", "GPIO 34", "#f59e0b");
      this.connect(hall.uid, "OUT", "mcu-board", "GPIO 15", "#38bdf8");
      this.connect(shifter.uid, "LV", "mcu-board", "3V3", "#ef4444");
      this.connect(shifter.uid, "HV", "mcu-board", "5V", "#ef4444");
      this.connect(rgb.uid, "R", "mcu-board", "GPIO 25", "#ef4444");
      this.connect(rgb.uid, "G", "mcu-board", "GPIO 26", "#34d399");
      this.connect(rgb.uid, "B", "mcu-board", "GPIO 27", "#38bdf8");
      this.connect(bjt.uid, "B", "mcu-board", "GPIO 19", "#a78bfa");
    } else if (preset === "i2c_multi_sensor_lab") {
      const bme = createComponent("bme280", 48, 36, this.partCounter++);
      const imu = createComponent("mpu6050", 48, 154, this.partCounter++);
      const tof = createComponent("vl53l0x", 48, 276, this.partCounter++);
      const ina = createComponent("ina219", 644, 36, this.partCounter++);
      const enc = createComponent("as5600", 644, 158, this.partCounter++);
      const oled = createComponent("oled", 640, 286, this.partCounter++);
      this.parts.push(bme, imu, tof, ina, enc, oled);
      this.notes = [{ id: "n1", x: 372, y: 18, text: "Click I2C SCAN to inspect all 6 bus addresses" }];
      for (const dev of [bme, imu, tof, ina, enc, oled]) {
        this.connect(dev.uid, "SDA", "mcu-board", "GPIO 21", "#34d399");
        this.connect(dev.uid, "SCL", "mcu-board", "GPIO 22", "#38bdf8");
      }
    } else if (preset === "fire_gas_alarm") {
      const mq2 = createComponent("mq2_gas", 44, 48, this.partCounter++);
      const flame = createComponent("flame_ir", 44, 172, this.partCounter++);
      const cam = createComponent("esp_cam", 44, 294, this.partCounter++);
      const piezo = createComponent("buzzer_passive", 656, 48, this.partCounter++);
      const relay = createComponent("relay", 650, 174, this.partCounter++);
      relay.label = "Shutoff Relay";
      const oled = createComponent("oled", 640, 304, this.partCounter++);
      this.parts.push(mq2, flame, cam, piezo, relay, oled);
      this.notes = [{ id: "n1", x: 372, y: 18, text: "Raise MQ-2 >= 400ppm or Dbl-Click Flame to trigger alarm" }];
      this.connect(mq2.uid, "AO", "mcu-board", "GPIO 35", "#f59e0b");
      this.connect(flame.uid, "DO", "mcu-board", "GPIO 14", "#ef4444");
      this.connect(cam.uid, "FLASH", "mcu-board", "GPIO 4", "#fb7185");
      this.connect(piezo.uid, "PWM", "mcu-board", "GPIO 25", "#a78bfa");
      this.connect(relay.uid, "IN", "mcu-board", "GPIO 27", "#38bdf8");
      this.connect(oled.uid, "SDA", "mcu-board", "GPIO 21", "#34d399");
      this.connect(oled.uid, "SCL", "mcu-board", "GPIO 22", "#38bdf8");
    } else if (preset === "smart_weather_station") {
      const bme = createComponent("bme280", 48, 52, this.partCounter++);
      const rain = createComponent("rain_drop", 44, 196, this.partCounter++);
      const strip = createComponent("ws2812_strip", 632, 48, this.partCounter++);
      const servo = createComponent("servo", 652, 148, this.partCounter++);
      servo.label = "Roof Vent Servo";
      const lcd = createComponent("lcd1602", 632, 292, this.partCounter++);
      this.parts.push(bme, rain, strip, servo, lcd);
      this.notes = [{ id: "n1", x: 372, y: 18, text: "Weather Station: BME280 + Rain + WS2812B Strip" }];
      this.connect(bme.uid, "SDA", "mcu-board", "GPIO 21", "#34d399");
      this.connect(bme.uid, "SCL", "mcu-board", "GPIO 22", "#38bdf8");
      this.connect(rain.uid, "AO", "mcu-board", "GPIO 34", "#f59e0b");
      this.connect(strip.uid, "DIN", "mcu-board", "GPIO 16", "#a78bfa");
      this.connect(servo.uid, "PWM", "mcu-board", "GPIO 18", "#38bdf8");
      this.connect(lcd.uid, "SDA", "mcu-board", "GPIO 21", "#34d399");
      this.connect(lcd.uid, "SCL", "mcu-board", "GPIO 22", "#38bdf8");
    } else if (preset === "lora_industrial_node") {
      const lora = createComponent("lora_sx1278", 40, 44, this.partCounter++);
      const acs = createComponent("current_acs712", 44, 174, this.partCounter++);
      const rfid = createComponent("rfid_rc522", 40, 298, this.partCounter++);
      const opto = createComponent("optocoupler_pc817", 652, 48, this.partCounter++);
      const lock = createComponent("solenoid_lock", 648, 174, this.partCounter++);
      const oled = createComponent("oled", 640, 304, this.partCounter++);
      this.parts.push(lora, acs, rfid, opto, lock, oled);
      this.notes = [{ id: "n1", x: 372, y: 18, text: "Tap RFID to unlock 12V Solenoid · LoRa 433MHz Live" }];
      this.connect(lora.uid, "CS", "mcu-board", "GPIO 5", "#38bdf8");
      this.connect(acs.uid, "OUT", "mcu-board", "GPIO 35", "#f59e0b");
      this.connect(rfid.uid, "SDA", "mcu-board", "GPIO 13", "#34d399");
      this.connect(opto.uid, "ANODE", "mcu-board", "GPIO 25", "#a78bfa");
      this.connect(lock.uid, "IN", "mcu-board", "GPIO 26", "#ef4444");
      this.connect(oled.uid, "SDA", "mcu-board", "GPIO 21", "#34d399");
      this.connect(oled.uid, "SCL", "mcu-board", "GPIO 22", "#38bdf8");
    } else if (preset === "thermal_fan_controller") {
      const ntc = createComponent("thermistor_ntc", 44, 48, this.partCounter++);
      const fader = createComponent("pot_slide", 36, 168, this.partCounter++);
      const bus = createComponent("bus_bar", 32, 294, this.partCounter++);
      const fan = createComponent("fan_pwm", 654, 42, this.partCounter++);
      const oled = createComponent("oled_sh1106", 636, 174, this.partCounter++);
      const bt = createComponent("bluetooth_hc05", 648, 316, this.partCounter++);
      this.parts.push(ntc, fader, bus, fan, oled, bt);
      this.notes = [{ id: "n1", x: 372, y: 18, text: "Raise NTC Temp or Slide Fader -> Closed-Loop 12V PWM Fan" }];
      this.connect(bus.uid, "V1", "mcu-board", "3V3", "#ef4444");
      this.connect(bus.uid, "G1", "mcu-board", "GND", "#64748b");
      this.connect(ntc.uid, "AO", "mcu-board", "GPIO 34", "#f59e0b");
      this.connect(fader.uid, "SIG", "mcu-board", "GPIO 35", "#f59e0b");
      this.connect(fan.uid, "PWM", "mcu-board", "GPIO 25", "#a78bfa");
      this.connect(fan.uid, "GND", "mcu-board", "GND", "#64748b");
      this.connect(oled.uid, "SDA", "mcu-board", "GPIO 21", "#34d399");
      this.connect(oled.uid, "SCL", "mcu-board", "GPIO 22", "#38bdf8");
      this.connect(bt.uid, "TX", "mcu-board", "GPIO 16", "#38bdf8");
      this.connect(bt.uid, "RX", "mcu-board", "GPIO 17", "#60a5fa");
    } else if (preset === "autonomous_lidar_rover") {
      const lidar = createComponent("lidar_tfmini", 38, 44, this.partCounter++);
      const ina226 = createComponent("ina226_power", 34, 172, this.partCounter++);
      const imu = createComponent("mpu6050", 44, 298, this.partCounter++);
      const tmc = createComponent("stepper_tmc2209", 648, 44, this.partCounter++);
      const oled = createComponent("oled_sh1106", 636, 172, this.partCounter++);
      this.parts.push(lidar, ina226, imu, tmc, oled);
      this.notes = [{ id: "n1", x: 372, y: 18, text: "Autonomous Rover: TFmini-S LiDAR + Silent TMC2209 + INA226 36V" }];
      this.connect(lidar.uid, "TX", "mcu-board", "GPIO 16", "#f43f5e");
      this.connect(lidar.uid, "RX", "mcu-board", "GPIO 17", "#fb7185");
      this.connect(ina226.uid, "SDA", "mcu-board", "GPIO 21", "#34d399");
      this.connect(ina226.uid, "SCL", "mcu-board", "GPIO 22", "#38bdf8");
      this.connect(imu.uid, "SDA", "mcu-board", "GPIO 21", "#34d399");
      this.connect(imu.uid, "SCL", "mcu-board", "GPIO 22", "#38bdf8");
      this.connect(tmc.uid, "STEP", "mcu-board", "GPIO 18", "#a78bfa");
      this.connect(tmc.uid, "DIR", "mcu-board", "GPIO 19", "#38bdf8");
      this.connect(oled.uid, "SDA", "mcu-board", "GPIO 21", "#34d399");
      this.connect(oled.uid, "SCL", "mcu-board", "GPIO 22", "#38bdf8");
    } else if (preset === "precision_analog_daq") {
      const ads = createComponent("ads1115_adc", 34, 48, this.partCounter++);
      const fader = createComponent("pot_slide", 34, 180, this.partCounter++);
      const dac = createComponent("dac_mcp4725", 648, 48, this.partCounter++);
      const esc = createComponent("esc_bldc", 644, 178, this.partCounter++);
      const oled = createComponent("oled", 640, 304, this.partCounter++);
      this.parts.push(ads, fader, dac, esc, oled);
      this.notes = [{ id: "n1", x: 372, y: 18, text: "Switch bottom panel to SCOPE to view live 16-bit ADC / 12-bit DAC curves!" }];
      this.connect(ads.uid, "SDA", "mcu-board", "GPIO 21", "#34d399");
      this.connect(ads.uid, "SCL", "mcu-board", "GPIO 22", "#38bdf8");
      this.connect(fader.uid, "SIG", "mcu-board", "GPIO 34", "#f59e0b");
      this.connect(dac.uid, "SDA", "mcu-board", "GPIO 21", "#34d399");
      this.connect(dac.uid, "SCL", "mcu-board", "GPIO 22", "#38bdf8");
      this.connect(esc.uid, "PWM", "mcu-board", "GPIO 26", "#fb923c");
      this.connect(oled.uid, "SDA", "mcu-board", "GPIO 21", "#34d399");
      this.connect(oled.uid, "SCL", "mcu-board", "GPIO 22", "#38bdf8");
    } else {
      const btn = createComponent("button", 72, 92, this.partCounter++);
      const pot = createComponent("pot", 64, 244, this.partCounter++);
      const step = createComponent("stepper", 660, 80, this.partCounter++);
      const seg = createComponent("sevenseg", 674, 248, this.partCounter++);
      this.parts.push(btn, pot, step, seg);
      this.connect(btn.uid, "SIG", "mcu-board", "D2", "#34d399");
      this.connect(pot.uid, "SIG", "mcu-board", "A0", "#f59e0b");
      this.connect(step.uid, "STEP", "mcu-board", "D9~", "#a78bfa");
      this.connect(step.uid, "DIR", "mcu-board", "D8", "#38bdf8");
      this.connect(seg.uid, "DATA", "mcu-board", "D5~", "#fb7185");
    }

    this.render();
  }

  public setBoard(boardId: string) {
    const valid: BoardType[] = ["esp32", "esp32s3", "uno", "nano", "mega", "teensy41", "pico", "stm32"];
    if (!valid.includes(boardId as BoardType)) return;
    const next = boardId as BoardType;
    if (this.boardType === next) return;
    this.switchBoard(next, false);
  }

  private switchBoard(nextBoard: BoardType, notifyParent = true) {
    this.stopSim();
    this.pushUndo();
    this.boardType = nextBoard;
    const old = this.parts.find((p) => p.uid === "mcu-board");
    const newBoard = createMcuBoard(nextBoard, old?.x ?? 372, old?.y ?? 56);
    this.parts = [newBoard, ...this.parts.filter((p) => p.uid !== "mcu-board")];
    this.wires = this.wires.filter((w) => {
      if (w.fromUid === "mcu-board" && !newBoard.pins.some((p) => p.id === w.fromPin)) return false;
      if (w.toUid === "mcu-board" && !newBoard.pins.some((p) => p.id === w.toPin)) return false;
      return true;
    });
    this.render();
    if (notifyParent) {
      this.onBoardChange?.(nextBoard);
      this.onToast(`Switched Circuit Lab board to ${newBoard.label}`, "info");
    }
  }

  private connect(fromUid: string, fromPin: string, toUid: string, toPin: string, explicitColor?: string) {
    if (fromUid === toUid && fromPin === toPin) return;
    const dup = this.wires.some(
      (w) =>
        (w.fromUid === fromUid && w.fromPin === fromPin && w.toUid === toUid && w.toPin === toPin) ||
        (w.fromUid === toUid && w.fromPin === toPin && w.toUid === fromUid && w.toPin === fromPin)
    );
    if (dup) return;

    const palette = ["#38bdf8", "#34d399", "#f59e0b", "#a78bfa", "#fb7185", "#e2e8f0"];
    const color =
      explicitColor ||
      (this.wireColor !== "auto"
        ? this.wireColor
        : fromPin.includes("GND") || toPin.includes("GND")
        ? "#64748b"
        : fromPin.includes("V") || toPin.includes("V")
        ? "#ef4444"
        : palette[this.wires.length % palette.length]);

    this.wires.push({
      id: `w-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      fromUid,
      fromPin,
      toUid,
      toPin,
      color,
    });
  }

  private deletePart(uid: string) {
    if (uid === "mcu-board") return;
    this.pushUndo();
    this.parts = this.parts.filter((p) => p.uid !== uid);
    this.wires = this.wires.filter((w) => w.fromUid !== uid && w.toUid !== uid);
    if (this.selectedUid === uid) this.selectedUid = null;
    if (this.selectedWireId && !this.wires.some((w) => w.id === this.selectedWireId)) {
      this.selectedWireId = null;
    }
    this.render();
  }

  private deleteWire(wireId: string) {
    if (!this.wires.some((w) => w.id === wireId)) return;
    this.pushUndo();
    this.wires = this.wires.filter((w) => w.id !== wireId);
    if (this.selectedWireId === wireId) this.selectedWireId = null;
    this.render();
    this.onToast("Deleted wire (Ctrl+Z to undo)", "info");
  }

  private rotatePart(uid: string) {
    const part = this.parts.find((p) => p.uid === uid);
    if (!part || part.uid === "mcu-board" || part.category === "MCU") return;
    this.pushUndo();
    part.rotation = normalizeRotation((part.rotation || 0) + 90);
    this.render();
  }

  private duplicatePart(uid: string) {
    const src = this.parts.find((p) => p.uid === uid);
    if (!src || src.uid === "mcu-board") return;
    this.pushUndo();
    const clone = createComponent(src.type, src.x + 28, src.y + 28, this.partCounter++);
    clone.props = { ...src.props };
    clone.rotation = normalizeRotation(src.rotation);
    this.parts.push(clone);
    this.selectedUid = clone.uid;
    this.selectedWireId = null;
    this.render();
  }

  private getPinWorldPos(uid: string, pinId: string): { x: number; y: number } | null {
    const part = this.parts.find((p) => p.uid === uid);
    if (!part) return null;
    return getPinWorldPosition(part, pinId);
  }

  private startSim() {
    if (this.running) return;
    const audits = auditLabCircuit(this.parts, this.wires);
    if (audits.some((a) => a.level === "err")) {
      this.inspectorTab = "guard";
      this.hideRight = false;
      this.render();
      this.onToast("Fix electrical short/hazard before running simulation!", "err");
      return;
    }
    this.running = true;
    this.simTick = 0;
    this.logicHistory.clear();
    this.analogHistory.clear();
    if (this.countInteractiveParts() > 0) this.inspectorTab = "inputs";
    this.simLogs = [`[SIM] Booting virtual ${this.boardType.toUpperCase()} (${this.wires.length} wires, ${this.simSpeed}x)...`];
    this.simTimer = window.setInterval(() => this.tickSim(), Math.max(12, Math.round(50 / this.simSpeed)));
    this.render();
  }

  private stopSim() {
    this.running = false;
    if (this.simTimer !== null) {
      window.clearInterval(this.simTimer);
      this.simTimer = null;
    }
    for (const p of this.parts) {
      if (p.type === "led" || p.type === "buzzer" || p.type === "buzzer_passive" || p.type === "neopixel" || p.type === "ws2812_strip" || p.type === "esp_cam" || p.type === "optocoupler_pc817" || p.type === "lora_sx1278" || p.type === "bluetooth_hc05" || p.type === "stepper_tmc2209" || p.type === "esc_bldc") p.state.lit = 0;
      if (p.type === "esc_bldc") p.state.value = 0;
      if (p.type === "motor" || p.type === "fan_pwm") p.state.rpm = 0;
      if (p.type === "relay" || p.type === "solenoid_lock") p.state.toggled = false;
    }
    this.render();
  }

  private tickSim() {
    this.simTick++;
    const logLine = stepLabSimulation(this.parts, this.wires, this.getCode(), this.simTick * 0.05, this.logicHistory, this.faultMode);
    recordAnalogTraces(this.parts, this.analogHistory);
    if (this.simTick % 16 === 0 && logLine) {
      this.simLogs.push(logLine);
      if (this.simLogs.length > 20) this.simLogs.shift();
    }
    this.updateLiveVisuals();
  }

  private updateLiveVisuals() {
    const partsLayer = this.root.querySelector("#wb-parts-layer");
    if (partsLayer) {
      partsLayer.innerHTML = this.renderPartsSvg();
    }
    const pendingLayer = this.root.querySelector("#wb-pending-layer");
    if (pendingLayer) {
      pendingLayer.innerHTML = this.renderPendingWireSvg();
    }
    const logEl = this.root.querySelector("#wb-sim-log");
    if (logEl) logEl.textContent = this.simLogs.join("\n");
    const laCanvas = this.root.querySelector("#wb-logic-canvas") as HTMLCanvasElement | null;
    const vcc = this.boardType === "uno" || this.boardType === "nano" || this.boardType === "mega" ? 5.0 : 3.3;
    if (laCanvas) {
      if (this.scopeMode === "analog") renderAnalogScopeCanvas(laCanvas, this.analogHistory);
      else renderLogicAnalyzerCanvas(laCanvas, this.logicHistory, vcc);
    }
  }

  private computeWirePath(w: Wire): string | null {
    const a = this.getPinWorldPos(w.fromUid, w.fromPin);
    const b = this.getPinWorldPos(w.toUid, w.toPin);
    if (!a || !b) return null;
    if (this.wireStyle === "ortho") {
      const midX = (a.x + b.x) / 2;
      return `M ${a.x} ${a.y} L ${midX} ${a.y} L ${midX} ${b.y} L ${b.x} ${b.y}`;
    }
    const dx = Math.max(40, Math.abs(b.x - a.x) * 0.45);
    return `M ${a.x} ${a.y} C ${a.x + (b.x > a.x ? dx : -dx)} ${a.y}, ${b.x - (b.x > a.x ? dx : -dx)} ${b.y}, ${b.x} ${b.y}`;
  }

  private partTransform(part: WorkbenchPart): string {
    const rot = part.uid === "mcu-board" || part.category === "MCU" ? 0 : normalizeRotation(part.rotation);
    return rot ? `translate(${part.x},${part.y}) rotate(${rot},${part.w / 2},${part.h / 2})` : `translate(${part.x},${part.y})`;
  }

  private updateDraggedPartDom(part: WorkbenchPart) {
    const svg = this.root.querySelector("#wb-svg");
    if (!svg) return;
    const partEl = svg.querySelector<SVGGElement>(`.wb-part[data-part-uid="${CSS.escape(part.uid)}"]`);
    if (partEl) partEl.setAttribute("transform", this.partTransform(part));
    for (const w of this.wires) {
      if (w.fromUid !== part.uid && w.toUid !== part.uid) continue;
      const d = this.computeWirePath(w);
      if (!d) continue;
      svg.querySelectorAll<SVGPathElement>(`[data-wire-id="${CSS.escape(w.id)}"]`).forEach((el) => {
        el.setAttribute("d", d);
      });
    }
  }

  private exportDiagramJson() {
    const payload = serializeLabDiagram(this.boardType, this.parts, this.wires);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "diagram.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    this.onToast("Exported Wokwi-style diagram.json", "ok");
  }

  private async importDiagramJson(file: File) {
    try {
      if (file.size > 5 * 1024 * 1024) {
        throw new Error("Diagram JSON exceeds 5 MB limit");
      }
      const data = JSON.parse(await file.text());
      const parsed = parseLabDiagram(data);

      this.stopSim();
      this.pushUndo();
      this.boardType = parsed.board;
      this.parts = parsed.parts;
      this.wires = parsed.wires;
      this.selectedUid = null;
      this.selectedWireId = null;
      this.render();
      const note =
        parsed.skippedParts || parsed.skippedWires
          ? ` (skipped ${parsed.skippedParts} invalid part(s), ${parsed.skippedWires} wire(s))`
          : "";
      this.onToast(`Imported ${file.name} (${this.parts.length} parts, ${this.wires.length} wires)${note}`, "ok");
    } catch (err) {
      this.onToast(`Failed to import diagram: ${String(err)}`, "err");
    }
  }

  public render() {
    this.saveAutosave();
    const audits = auditLabCircuit(this.parts, this.wires);
    const powerBudget = estimateCircuitPowerBudget(this.parts);
    const health = computeCircuitHealthScore(this.parts, this.wires, audits, this.faultMode);
    const inputCount = this.countInteractiveParts();
    const filteredCatalog = LAB_CATALOG.filter((c) => {
      if (this.activeCategory !== "ALL" && c.category !== this.activeCategory) return false;
      if (this.searchQuery && !`${c.name} ${c.badge} ${c.category} ${c.family}`.toLowerCase().includes(this.searchQuery)) return false;
      return true;
    });

    const selectedPart = this.parts.find((p) => p.uid === this.selectedUid) || null;
    const ctxPart = this.ctxMenu ? this.parts.find((p) => p.uid === this.ctxMenu!.uid) || null : null;
    const errCount = audits.filter((a) => a.level === "err").length;
    const warnCount = audits.filter((a) => a.level === "warn").length;

    const ctxMenuHtml =
      this.ctxMenu && ctxPart
        ? `<div class="wb-ctx-menu" style="left:${Math.round(this.ctxMenu.x)}px;top:${Math.round(this.ctxMenu.y)}px">
            <div class="wb-ctx-head">${escHtml(ctxPart.label)}</div>
            <button class="wb-ctx-item" data-ctx-act="autowire">${labIcon("bolt", 13)}Auto-Wire to MCU</button>
            <button class="wb-ctx-item" data-ctx-act="rotate">${labIcon("rotate", 13)}Rotate 90° (R)</button>
            <button class="wb-ctx-item" data-ctx-act="duplicate">${labIcon("copy", 13)}Duplicate (Ctrl+D)</button>
            <button class="wb-ctx-item danger" data-ctx-act="delete">${labIcon("trash", 13)}Delete Part (Del)</button>
          </div>`
        : "";

    const helpCardHtml = this.showHelp
      ? `<div class="wb-help-card">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">
            <span class="panel-title">KEYBOARD SHORTCUTS</span>
            <button id="btn-wb-help-close" class="btn btn-ghost" style="padding:1px 6px;font-size:10px">ESC</button>
          </div>
          <div class="wb-help-row"><span>Command Palette (Add/Run)</span><kbd>Ctrl+K</kbd></div>
          <div class="wb-help-row"><span>Run / Stop Simulation</span><kbd>Space</kbd></div>
          <div class="wb-help-row"><span>Search ${LAB_CATALOG.length} Parts</span><kbd>/</kbd></div>
          <div class="wb-help-row"><span>Box Multi-Select</span><kbd>Shift+Drag</kbd></div>
          <div class="wb-help-row"><span>Select All Parts</span><kbd>Ctrl+A</kbd></div>
          <div class="wb-help-row"><span>Rotate / Duplicate</span><kbd>R / Ctrl+D</kbd></div>
          <div class="wb-help-row"><span>Delete Selection</span><kbd>Del</kbd></div>
          <div class="wb-help-row"><span>Undo / Redo Edit</span><kbd>Ctrl+Z / Y</kbd></div>
          <div class="wb-help-row"><span>Toggle Sidebars</span><kbd>[ / ]</kbd></div>
          <div class="wb-help-row"><span>Part Menu / Toggle</span><kbd>R-Click / Dbl</kbd></div>
        </div>`
      : "";

    const cmdItems = this.cmdOpen ? this.getCommandItems() : [];
    const cmdOverlayHtml = this.cmdOpen
      ? `<div id="wb-cmd-overlay" class="wb-cmd-overlay">
          <div class="wb-cmd-modal">
            <input id="wb-cmd-input" class="wb-cmd-input" type="text" value="${escHtml(this.cmdQuery)}" placeholder="Type a part name, preset, or command... (Enter to run, Esc to close)" />
            <div class="wb-cmd-list">
              ${
                cmdItems.length > 0
                  ? cmdItems
                      .map(
                        (it, idx) => `<button class="wb-cmd-row ${idx === this.cmdIndex ? "active" : ""}" data-cmd-idx="${idx}">
                          <span>${escHtml(it.label)}</span>
                          <span class="wb-cmd-tag">${escHtml(it.tag)}</span>
                        </button>`
                      )
                      .join("")
                  : `<div class="mono-dim" style="padding:12px">No matching parts or commands.</div>`
              }
            </div>
          </div>
        </div>`
      : "";

    const exportMenuHtml = this.showExportMenu
      ? `<div class="wb-export-menu">
          <button id="btn-wb-report" class="wb-ctx-item">${labIcon("bom", 13)}Full Design Report (.md)</button>
          <button id="btn-wb-bom" class="wb-ctx-item">${labIcon("bom", 13)}Export BOM (.md)</button>
          <button id="btn-wb-netlist" class="wb-ctx-item">${labIcon("netlist", 13)}Wiring Netlist (.md)</button>
          <button id="btn-wb-export-svg" class="wb-ctx-item">${labIcon("camera", 13)}Schematic Image (.svg)</button>
          <button id="btn-wb-export" class="wb-ctx-item">${labIcon("export", 13)}Diagram JSON (.json)</button>
          <label class="wb-ctx-item" style="margin:0">${labIcon("sync", 13)}Import diagram.json<input id="inp-wb-import" type="file" accept=".json" hidden /></label>
        </div>`
      : "";

    const savedProjects = this.showProjectsMenu ? this.getSavedProjects() : [];
    const projectsMenuHtml = this.showProjectsMenu
      ? `<div class="wb-export-menu" style="min-width:248px;padding:8px">
          <div class="panel-title" style="margin-bottom:6px">${labIcon("save", 12)}SAVED CIRCUITS (${savedProjects.length})</div>
          <div style="display:flex;gap:4px;margin-bottom:8px">
            <input id="inp-wb-proj-name" class="serial-search" style="flex:1;min-width:0" type="text" placeholder="Project name..." />
            <button id="btn-wb-proj-save" class="btn btn-verify" style="padding:2px 8px">SAVE</button>
          </div>
          <div style="max-height:180px;overflow-y:auto">
            ${
              savedProjects.length > 0
                ? savedProjects
                    .map(
                      (pr) => `<div class="wb-proj-row">
                        <div style="min-width:0">
                          <div style="font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escHtml(pr.name)}</div>
                          <div class="wb-proj-meta">${escHtml(pr.board.toUpperCase())} · ${pr.partsCount}P · ${pr.wiresCount}W</div>
                        </div>
                        <div style="display:flex;gap:3px;flex-shrink:0">
                          <button class="btn btn-ghost" style="padding:1px 6px;font-size:10px" data-proj-load="${escHtml(pr.id)}">LOAD</button>
                          <button class="btn btn-ghost" style="padding:1px 5px;font-size:10px;color:#f87171" data-proj-del="${escHtml(pr.id)}">x</button>
                        </div>
                      </div>`
                    )
                    .join("")
                : `<div class="mono-dim" style="padding:4px 0">No saved circuits yet. Save your current schematic above.</div>`
            }
          </div>
        </div>`
      : "";

    this.root.innerHTML = `
      <div class="wb-shell">
        <div class="wb-toolbar">
          <div class="wb-bar-row">
            <div class="wb-tool-group">
              <span class="panel-title" style="padding:0 4px">${labIcon("cpu")}CIRCUIT LAB v10</span>
              <select id="wb-board-sel" class="select-compact" title="Switch Virtual Microcontroller">
                <option value="esp32" ${this.boardType === "esp32" ? "selected" : ""}>ESP32 DevKit v1 (3.3V)</option>
                <option value="esp32s3" ${this.boardType === "esp32s3" ? "selected" : ""}>ESP32-S3 DevKitC (3.3V)</option>
                <option value="uno" ${this.boardType === "uno" ? "selected" : ""}>Arduino Uno R3 (5V)</option>
                <option value="nano" ${this.boardType === "nano" ? "selected" : ""}>Arduino Nano V3 (5V)</option>
                <option value="mega" ${this.boardType === "mega" ? "selected" : ""}>Arduino Mega 2560 (5V)</option>
                <option value="teensy41" ${this.boardType === "teensy41" ? "selected" : ""}>Teensy 4.1 (600MHz 3.3V)</option>
                <option value="pico" ${this.boardType === "pico" ? "selected" : ""}>Raspberry Pi Pico (RP2040 3.3V)</option>
                <option value="stm32" ${this.boardType === "stm32" ? "selected" : ""}>STM32 Blue Pill (72MHz 3.3V)</option>
              </select>
              <select id="wb-preset-sel" class="select-compact" title="Load Starter Circuit Preset">
                <option value="">Starter Circuits (18)...</option>
                <option value="autonomous_lidar_rover">NEW v10: Autonomous LiDAR Rover (TFmini-S + TMC2209 + INA226 + IMU)</option>
                <option value="precision_analog_daq">NEW v10: 16-Bit Precision Analog DAQ (ADS1115 + MCP4725 + 30A ESC)</option>
                <option value="thermal_fan_controller">Smart Thermal PWM Fan + SH1106 + HC-05 BT + Bus Rail</option>
                <option value="fire_gas_alarm">Smart Fire & Gas Safety Hub (MQ-2 + Flame + CAM + Piezo)</option>
                <option value="smart_weather_station">Smart Weather & Rain Guard (BME280 + Rain + 8-LED Strip)</option>
                <option value="lora_industrial_node">LoRa 433MHz Access & Current Node (LoRa + ACS712 + Solenoid)</option>
                <option value="smart_servo">Pot -> Servo + OLED + 220R LED</option>
                <option value="access_rfid">Smart RFID + 4x4 Keypad + LCD 20x4 + Door Relay</option>
                <option value="tft_telemetry">Color ILI9341 TFT + NEO-6M GPS + HX711 + MicroSD</option>
                <option value="foc_motor_bench">BLDC Motor + AS5600 Encoder + INA219 + L298N</option>
                <option value="mixed_3v3_5v_bridge">3.3V-5V Level Shifter + RGB LED + NTC + Hall + Flyback</option>
                <option value="i2c_multi_sensor_lab">6-Device I2C Multi-Sensor Bus Lab (Ready for I2C SCAN)</option>
                <option value="drone_fc">Drone FC Stack: IMU + Baro + ToF + INA219</option>
                <option value="imu_gimbal">MPU6050 Gimbal + Servo + NeoPixel</option>
                <option value="greenhouse_24_7">24/7 Smart Greenhouse (BME280 + Soil + Pump Relay)</option>
                <option value="climate_hub">DHT22 Climate + Relay + LCD 16x2</option>
                <option value="rover_us">Ultrasonic + PIR Obstacle Rover</option>
                <option value="stepper_counter">Arduino Uno: Stepper + 7-Seg + Btn</option>
              </select>
            </div>

            <div class="wb-tool-group">
              <span class="badge-mini" style="background:rgba(56,189,248,0.12);color:#7dd3fc;border:1px solid rgba(56,189,248,0.28)">${Math.max(0, this.parts.length - 1)} parts · ${this.wires.length} wires · ${this.boardType === "uno" || this.boardType === "nano" || this.boardType === "mega" ? "5V" : "3.3V"}</span>
              <button id="btn-wb-health-jump" class="badge-mini" style="cursor:pointer;border:1px solid ${health.color};color:${health.color};background:rgba(15,23,42,0.8)" title="Click to open Electrical Guard">${health.score}/100 · ${health.grade}</button>
              <span class="badge-mini" title="Live Estimated Circuit Current Draw" style="background:${powerBudget.usbOverload ? "rgba(245,158,11,0.16)" : "rgba(16,185,129,0.12)"};color:${powerBudget.usbOverload ? "#fcd34d" : "#6ee7b7"};border:1px solid ${powerBudget.usbOverload ? "rgba(245,158,11,0.45)" : "rgba(52,211,153,0.32)"}">${powerBudget.usbOverload ? labIcon("alert", 11) : labIcon("check", 11)}${escHtml(powerBudget.summary.replace(/[OKWARN]/g, "").trim())}</span>
            </div>

            <div class="wb-tool-group" style="margin-left:auto">
              <button id="btn-wb-toggle-left" class="btn btn-ghost ${!this.hideLeft ? "active" : ""}" title="Toggle Parts Palette ([)">PALETTE</button>
              <button id="btn-wb-toggle-right" class="btn btn-ghost ${!this.hideRight ? "active" : ""}" title="Toggle Inspector Panel (])">PANEL</button>
              <button id="btn-wb-sync" class="btn btn-verify">${labIcon("sync")}SYNC C++</button>
              <select id="wb-speed-sel" class="select-compact" title="Simulation Clock Multiplier">
                <option value="0.25" ${this.simSpeed === 0.25 ? "selected" : ""}>0.25x</option>
                <option value="0.5" ${this.simSpeed === 0.5 ? "selected" : ""}>0.5x</option>
                <option value="1" ${this.simSpeed === 1 ? "selected" : ""}>1x</option>
                <option value="2" ${this.simSpeed === 2 ? "selected" : ""}>2x</option>
                <option value="5" ${this.simSpeed === 5 ? "selected" : ""}>5x</option>
              </select>
              <button id="btn-wb-step" class="btn btn-ghost" title="Single-step simulation (+50ms)">${labIcon("step")}STEP</button>
              <button id="btn-wb-run" class="btn ${this.running ? "btn-flash" : "btn-subtle"}" title="Run / Stop Simulation (Space)">${this.running ? `${labIcon("stop")}STOP` : `${labIcon("play")}RUN SIM`}</button>
            </div>
          </div>

          <div class="wb-bar-row">
            <div class="wb-tool-group">
              <button id="btn-wb-wirestyle" class="btn btn-ghost">${labIcon("wire")}${this.wireStyle.toUpperCase()}</button>
              <button id="btn-wb-snap" class="btn btn-ghost ${this.snapGrid ? "active" : ""}">${labIcon("snap")}SNAP</button>
              <div class="wire-color-bar">
                ${WIRE_COLORS.map(
                  (c) =>
                    `<button class="wcol-dot ${this.wireColor === c.hex ? "active" : ""}" data-wcol="${c.hex}" title="Wire Color: ${c.label}" style="background:${
                      c.hex === "auto" ? "conic-gradient(#ef4444,#38bdf8,#34d399,#f59e0b,#ef4444)" : c.hex
                    }"></button>`
                ).join("")}
              </div>
              <button id="btn-wb-autowire-all" class="btn btn-ghost" title="Auto-wire all unwired components to MCU">${labIcon("bolt")}WIRE ALL</button>
              <button id="btn-wb-tidy" class="btn btn-ghost" title="Smart auto-layout all components cleanly around MCU">${labIcon("layout")}TIDY</button>
            </div>

            <div class="wb-tool-group">
              <button id="btn-wb-thermal" class="btn btn-ghost ${this.thermalView ? "active" : ""}" title="Toggle live FLIR-style thermal & wattage dissipation heatmap">${labIcon("thermal")}THERMAL</button>
              <button id="btn-wb-vmap" class="btn btn-ghost ${this.voltageView ? "active" : ""}" title="Toggle live pin voltage badges on schematic">${labIcon("meter")}V-MAP</button>
              <button id="btn-wb-probe" class="btn btn-ghost ${this.probeMode ? "active" : ""}" title="Differential DMM Probe: click Pin A then Pin B for dV & Continuity">${labIcon("probe")}PROBE</button>
              <button id="btn-wb-i2c-scan" class="btn btn-ghost" title="Run virtual i2cdetect scan across 0x03..0x77">${labIcon("scan")}I2C SCAN</button>
              <select id="wb-fault-sel" class="select-compact ${this.faultMode !== "none" ? "wb-fault-active" : ""}" title="Hardware Fault Injection Stress-Test">
                <option value="none" ${this.faultMode === "none" ? "selected" : ""}>Fault: Nominal</option>
                <option value="brownout" ${this.faultMode === "brownout" ? "selected" : ""}>Fault: Brownout 2.7V</option>
                <option value="i2c_stuck" ${this.faultMode === "i2c_stuck" ? "selected" : ""}>Fault: I2C SDA Stuck</option>
                <option value="motor_stall" ${this.faultMode === "motor_stall" ? "selected" : ""}>Fault: Motor Stall 3x</option>
                <option value="emi_burst" ${this.faultMode === "emi_burst" ? "selected" : ""}>Fault: EMI Noise Burst</option>
              </select>
            </div>

            <div class="wb-tool-group" style="margin-left:auto">
              <button id="btn-wb-note" class="btn btn-ghost" title="Add an engineering callout note on the schematic">${labIcon("note")}NOTE</button>
              <button id="btn-wb-undo" class="btn btn-ghost" title="Undo (Ctrl+Z)">${labIcon("undo")}</button>
              <button id="btn-wb-redo" class="btn btn-ghost" title="Redo (Ctrl+Y)">${labIcon("redo")}</button>
              <button id="btn-wb-clearwires" class="btn btn-ghost" title="Clear all wires">CLR WIRES</button>
              <button id="btn-wb-clearall" class="btn btn-ghost" title="Reset canvas to bare MCU board">${labIcon("clear")}NEW</button>
              <div class="wb-export-wrap">
                <button id="btn-wb-projects-menu" class="btn btn-ghost ${this.showProjectsMenu ? "active" : ""}" title="Save, Load & Manage Local Circuit Projects">${labIcon("save")}PROJECTS</button>
                ${projectsMenuHtml}
              </div>
              <div class="wb-export-wrap">
                <button id="btn-wb-export-menu" class="btn btn-ghost ${this.showExportMenu ? "active" : ""}" title="Export BOM, Netlist, SVG, JSON or Import">${labIcon("export")}EXPORT</button>
                ${exportMenuHtml}
              </div>
            </div>
          </div>
        </div>

        <div class="wb-workspace-3col${this.hideLeft ? " hide-left" : ""}${this.hideRight ? " hide-right" : ""}">
          <aside class="wb-palette">
            <input id="wb-part-search" class="serial-search" style="width:100%;margin-bottom:8px" type="text" value="${escHtml(this.searchQuery)}" placeholder="Search ${LAB_CATALOG.length} parts (/ or Ctrl+K)..." />
            <div class="wb-cat-pills">
              ${(["ALL", "PASSIVE", "POWER", "DISPLAY", "INPUT", "SENSOR", "ACTUATOR", "COMMS"] as const)
                .map((cat) => {
                  const cnt = cat === "ALL" ? LAB_CATALOG.length : LAB_CATALOG.filter((x) => x.category === cat).length;
                  return `<button class="btn btn-ghost ${this.activeCategory === cat ? "active" : ""}" data-wbcat="${cat}">${cat} (${cnt})</button>`;
                })
                .join("")}
            </div>
            <div class="wb-add-list">
              ${filteredCatalog
                .map(
                  (c) => `<button class="wb-add-btn" data-add-wb="${c.type}" title="Family: ${escHtml(c.family)}">
                    <span class="wb-add-main">${renderCatalogThumbSvg(c.type)}<span class="wb-add-name">${c.name}</span></span>
                    <span class="badge-mini">${c.badge}</span>
                  </button>`
                )
                .join("")}
            </div>
          </aside>

          <div class="wb-center-col">
            <div class="wb-canvas-wrap">
              <svg id="wb-svg" class="wb-svg" viewBox="${this.panX} ${this.panY} ${960 / this.zoom} ${460 / this.zoom}" preserveAspectRatio="xMidYMid meet">
                ${this.renderSvgContent()}
              </svg>
              ${this.renderMinimapSvg()}
              <div id="wb-multimeter" class="wb-multimeter">${escHtml(this.hoveredPinInfo)}</div>
              <div class="wb-canvas-hud">
                <button id="btn-wb-cmd" class="btn btn-ghost" title="Quick Command Palette (Ctrl+K)">${labIcon("command", 12)}CMD</button>
                <button id="btn-wb-zoom-out" class="btn btn-ghost" title="Zoom Out">-</button>
                <span id="wb-zoom-lbl" class="mono-dim" style="min-width:34px;text-align:center">${Math.round(this.zoom * 100)}%</span>
                <button id="btn-wb-zoom-in" class="btn btn-ghost" title="Zoom In">+</button>
                <button id="btn-wb-fit" class="btn btn-ghost" title="Fit Circuit to View">FIT</button>
                <button id="btn-wb-expand" class="btn btn-ghost ${this.canvasExpanded ? "active" : ""}" title="Toggle maximized schematic canvas">${this.canvasExpanded ? `${labIcon("collapse", 12)}SPLIT` : `${labIcon("expand", 12)}EXPAND`}</button>
                <button id="btn-wb-help" class="btn btn-ghost ${this.showHelp ? "active" : ""}" title="Keyboard Shortcuts (?)">?</button>
              </div>
              ${ctxMenuHtml}
              ${helpCardHtml}
              ${cmdOverlayHtml}
            </div>

            <div class="wb-instruments${this.canvasExpanded ? " hidden" : ""}">
              <div class="wb-la-box">
                <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px">
                  <div style="display:flex;align-items:center;gap:6px">
                    <span class="panel-title">${this.scopeMode === "analog" ? `${labIcon("scope", 12)}LIVE ANALOG OSCILLOSCOPE` : "LIVE 6-CH LOGIC ANALYZER"}</span>
                    <div class="wb-scope-tabs">
                      <button class="wb-scope-tab ${this.scopeMode === "logic" ? "active" : ""}" data-scope-mode="logic">LOGIC</button>
                      <button class="wb-scope-tab ${this.scopeMode === "analog" ? "active" : ""}" data-scope-mode="analog">SCOPE</button>
                    </div>
                  </div>
                  <div style="display:flex;gap:4px">
                    <button id="btn-wb-la-clear" class="btn btn-ghost" style="padding:1px 7px;font-size:10px" title="Clear waveforms">CLR</button>
                    <button id="btn-wb-export-vcd" class="btn btn-ghost" style="padding:1px 7px;font-size:10px" title="Export IEEE-1364 .vcd for PulseView / GTKWave">${labIcon("vcd", 11)}VCD</button>
                  </div>
                </div>
                <canvas id="wb-logic-canvas" width="600" height="118" style="width:100%;height:118px;border-radius:6px;border:1px solid rgba(255,255,255,0.07)"></canvas>
              </div>
              <div class="wb-serial-box">
                <div class="panel-title" style="margin-bottom:4px">VIRTUAL SERIAL MONITOR</div>
                <pre id="wb-sim-log" class="wb-sim-log">${escHtml(this.simLogs.length ? this.simLogs.join("\n") : "Press Space or click RUN SIM to boot MCU & trace GPIO waveforms.")}</pre>
              </div>
            </div>
          </div>

          <aside class="wb-inspector">
            <div class="wb-insp-tabs">
              <button class="wb-insp-tab ${this.inspectorTab === "inspect" ? "active" : ""}" data-insp-tab="inspect">INSP</button>
              <button class="wb-insp-tab ${this.inspectorTab === "inputs" ? "active" : ""}" data-insp-tab="inputs">IN (${inputCount})</button>
              <button class="wb-insp-tab ${this.inspectorTab === "nets" ? "active" : ""}" data-insp-tab="nets">NET (${this.wires.length})</button>
              <button class="wb-insp-tab ${this.inspectorTab === "pins" ? "active" : ""}" data-insp-tab="pins">PINS</button>
              <button class="wb-insp-tab ${this.inspectorTab === "guard" ? "active" : ""}" data-insp-tab="guard" style="${errCount > 0 ? "color:#fb7185" : warnCount > 0 ? "color:#fcd34d" : ""}">ERC (${health.score})</button>
            </div>

            ${
              this.inspectorTab === "inspect"
                ? `<div class="panel-title" style="margin-bottom:6px">PART & WIRE INSPECTOR</div>
                   ${this.renderInspector(selectedPart)}`
                : this.inspectorTab === "inputs"
                ? `<div class="panel-title" style="margin-bottom:6px">LIVE SENSOR & ACTUATOR CONTROLS</div>
                   <div class="wb-controls">${this.renderInteractiveControls()}</div>`
                : this.inspectorTab === "nets"
                ? `<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">
                     <span class="panel-title">${labIcon("layers", 12)}ELECTRICAL NETS & WIRES</span>
                     <span class="badge-mini">${this.wires.length} WIRES</span>
                   </div>
                   ${this.renderNetsInspector()}`
                : this.inspectorTab === "pins"
                ? this.renderPinMapInspector()
                : `<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">
                     <span class="panel-title">ELECTRICAL GUARD</span>
                     <div style="display:flex;align-items:center;gap:4px">
                       <button id="btn-wb-autofix-erc" class="btn btn-verify" style="padding:1px 6px;font-size:9.5px" title="Auto-resolve I2C address collisions & add 220R resistors on bare LEDs">${labIcon("wrench", 10)}AUTO-FIX</button>
                       <span class="badge-mini" style="border:1px solid ${health.color};color:${health.color};background:rgba(15,23,42,0.8)">${health.score}/100</span>
                     </div>
                   </div>
                   <div class="audit-stack">
                     ${audits.map((a) => `<div class="audit-row ${a.level === "err" ? "error" : a.level === "warn" ? "warning" : "ok"}">${escHtml(a.msg)}</div>`).join("")}
                   </div>`
            }
          </aside>
        </div>
      </div>
    `;

    this.bindEvents();
    const laCanvas = this.root.querySelector("#wb-logic-canvas") as HTMLCanvasElement | null;
    const vcc = this.boardType === "uno" || this.boardType === "nano" || this.boardType === "mega" ? 5.0 : 3.3;
    if (laCanvas) {
      if (this.scopeMode === "analog") renderAnalogScopeCanvas(laCanvas, this.analogHistory);
      else renderLogicAnalyzerCanvas(laCanvas, this.logicHistory, vcc);
    }
  }

  private describeWire(w: Wire): string {
    const pA = this.parts.find((p) => p.uid === w.fromUid);
    const pB = this.parts.find((p) => p.uid === w.toUid);
    const pinA = pA?.pins.find((pn) => pn.id === w.fromPin)?.label || w.fromPin;
    const pinB = pB?.pins.find((pn) => pn.id === w.toPin)?.label || w.toPin;
    return `${pA?.label || w.fromUid} (${pinA}) <-> ${pB?.label || w.toUid} (${pinB})`;
  }

  private renderInspector(p: WorkbenchPart | null): string {
    if (this.selectedUids.size >= 2) {
      const selList = this.parts.filter((x) => this.selectedUids.has(x.uid));
      return `
        <div class="placed-card">
          <div class="placed-head">
            <strong>${selList.length} Parts Selected</strong>
            <span class="skill-badge">MULTI-SELECT</span>
          </div>
          <div class="mono-dim" style="margin-bottom:6px">Drag any selected part to move group together. Shift+Drag empty canvas to box-select.</div>
          <div class="wb-align-grid">
            <button id="btn-grp-align-l" class="btn btn-subtle" title="Align all selected parts to leftmost X">${labIcon("align", 12)}ALIGN LEFT</button>
            <button id="btn-grp-align-t" class="btn btn-subtle" title="Align all selected parts to topmost Y">${labIcon("align", 12)}ALIGN TOP</button>
            <button id="btn-grp-dist-h" class="btn btn-subtle" title="Distribute evenly horizontally">${labIcon("layout", 12)}DISTRIB H</button>
            <button id="btn-grp-dist-v" class="btn btn-subtle" title="Distribute evenly vertically">${labIcon("layout", 12)}DISTRIB V</button>
          </div>
          <div style="display:flex;gap:6px;margin-top:6px">
            <button id="btn-grp-autowire" class="btn btn-verify">${labIcon("bolt", 12)}AUTO-WIRE GROUP</button>
            <button id="btn-grp-del" class="btn btn-ghost" style="color:#fb7185">${labIcon("trash", 12)}DELETE</button>
          </div>
        </div>
      `;
    }
    if (!p) {
      const selWire = this.wires.find((w) => w.id === this.selectedWireId) || null;
      if (selWire) {
        const net = traceConnectedNet(this.wires, selWire.fromUid, selWire.fromPin);
        return `
          <div class="placed-card">
            <div class="placed-head">
              <strong>Selected Wire</strong>
              <span class="skill-badge" style="border-color:${escHtml(selWire.color)};color:${escHtml(selWire.color)}">NET · ${net.nodeCount} NODES</span>
            </div>
            <div class="mono-dim" style="margin-bottom:8px">${escHtml(this.describeWire(selWire))}</div>
            <div class="wire-color-bar" style="margin-bottom:8px">
              ${WIRE_COLORS.filter((c) => c.hex !== "auto")
                .map((c) => `<button class="wcol-dot ${selWire.color === c.hex ? "active" : ""}" data-recolor-wire="${c.hex}" title="Recolor wire: ${c.label}" style="background:${c.hex}"></button>`)
                .join("")}
            </div>
            <div style="display:flex;gap:6px">
              <button id="btn-insp-del-wire" class="btn btn-ghost" style="color:#fb7185">${labIcon("trash")}DELETE WIRE (DEL)</button>
            </div>
          </div>
        `;
      }
      return `<div class="mono-dim">Click any component to configure (Ω, µF, I2C addr, Voltage, Servo, Rotate R) or click a wire to select/delete.</div>`;
    }
    const i2cChoices = I2C_ADDR_OPTIONS[p.type];
    return `
      <div class="placed-card">
        <div class="placed-head">
          <strong>${escHtml(p.label)}</strong>
          <span class="skill-badge">${escHtml(p.family || p.category)}</span>
        </div>
        <label class="field-lbl">Label
          <input id="insp-label" type="text" value="${escHtml(p.label)}" />
        </label>
        ${
          p.type === "resistor"
            ? `<label class="field-lbl">Resistance (Ω) — live 4-band color
                <select id="insp-ohms" class="select-hw">
                  ${[100, 220, 330, 470, 1000, 2200, 4700, 10000, 47000, 100000]
                    .map((v) => `<option value="${v}" ${(p.props.ohms || 220) === v ? "selected" : ""}>${v >= 1000 ? v / 1000 + " kΩ" : v + " Ω"}</option>`)
                    .join("")}
                </select>
              </label>`
            : ""
        }
        ${
          p.type === "capacitor"
            ? `<label class="field-lbl">Capacitance (µF)
                <select id="insp-uf" class="select-hw">
                  ${[10, 47, 100, 220, 470, 1000]
                    .map((v) => `<option value="${v}" ${(p.props.microFarads || 470) === v ? "selected" : ""}>${v} µF</option>`)
                    .join("")}
                </select>
              </label>`
            : ""
        }
        ${
          p.type === "battery" || p.type === "buck"
            ? `<label class="field-lbl">Output Voltage (V)
                <select id="insp-volt" class="select-hw">
                  ${(p.type === "buck" ? [3.3, 5, 6, 9] : [3.3, 5, 7.4, 11.1, 12, 14.8])
                    .map((v) => `<option value="${v}" ${(p.props.voltage || 5) === v ? "selected" : ""}>${v} V</option>`)
                    .join("")}
                </select>
              </label>`
            : ""
        }
        ${
          p.type === "led"
            ? `<label class="field-lbl">LED Color
                <select id="insp-color" class="select-hw">
                  ${[
                    ["#f43f5e", "Red (2.0V)"],
                    ["#22c55e", "Green (2.1V)"],
                    ["#38bdf8", "Blue (2.8V)"],
                    ["#f59e0b", "Amber (2.0V)"],
                    ["#f8fafc", "White (3.0V)"],
                  ]
                    .map(([hex, name]) => `<option value="${hex}" ${(p.props.color || "#f43f5e") === hex ? "selected" : ""}>${name}</option>`)
                    .join("")}
                </select>
              </label>`
            : ""
        }
        ${
          p.type === "neopixel"
            ? `<label class="field-lbl">LED Ring Count
                <select id="insp-ledcount" class="select-hw">
                  ${[8, 12, 16]
                    .map((v) => `<option value="${v}" ${(p.props.ledCount || 8) === v ? "selected" : ""}>${v} WS2812B LEDs</option>`)
                    .join("")}
                </select>
              </label>`
            : ""
        }
        ${
          p.type === "servo"
            ? `<label class="field-lbl">Servo Model
                <select id="insp-servo" class="select-hw">
                  ${[
                    ["SG90", "SG90 Micro (180°)"],
                    ["MG996R", "MG996R Metal Gear (180°)"],
                    ["DS3218", "DS3218 20kg (270°)"],
                  ]
                    .map(([id, name]) => `<option value="${id}" ${(p.props.servoModel || "SG90") === id ? "selected" : ""}>${name}</option>`)
                    .join("")}
                </select>
              </label>`
            : ""
        }
        ${
          p.type === "motor"
            ? `<label class="field-lbl">Mechanical Load Torque (<strong>${p.props.loadPct ?? 15}%</strong>)
                <input id="insp-motor-load" type="range" min="0" max="100" step="5" value="${p.props.loadPct ?? 15}" />
              </label>
              <label class="field-lbl">Encoder Magnetic Noise (<strong>${(p.props.noiseDeg ?? 0.4).toFixed(1)}°</strong>)
                <input id="insp-motor-noise" type="range" min="0" max="3" step="0.1" value="${p.props.noiseDeg ?? 0.4}" />
              </label>
              <div class="mono-dim" style="font-size:11px;margin-top:4px">Live: ${p.state.rpm ?? 0} RPM · ${p.state.currentMa ?? 0} mA</div>`
            : ""
        }
        ${
          i2cChoices && i2cChoices.length > 0
            ? `<label class="field-lbl">I2C Address
                <select id="insp-i2c" class="select-hw">
                  ${i2cChoices
                    .map((a) => `<option value="${a}" ${(p.props.i2cAddr || i2cChoices[0]) === a ? "selected" : ""}>${a}</option>`)
                    .join("")}
                </select>
              </label>`
            : ""
        }
        ${
          p.uid !== "mcu-board"
            ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px">
                <button id="btn-insp-autowire" class="btn btn-verify" title="Automatically connect VCC, GND, I2C/SPI & GPIO pins to the MCU">${labIcon("bolt")}AUTO-WIRE</button>
                <button id="btn-insp-rot" class="btn btn-subtle" title="Rotate 90° clockwise (R)">${labIcon("rotate")}ROTATE (${normalizeRotation(p.rotation)}°)</button>
                <button id="btn-insp-dup" class="btn btn-subtle">${labIcon("copy")}DUPLICATE</button>
                <button id="btn-insp-del" class="btn btn-ghost" style="color:#fb7185">${labIcon("trash")}DELETE</button>
              </div>`
            : ""
        }
      </div>
    `;
  }

  private renderInteractiveControls(): string {
    const out: string[] = [];
    for (const p of this.parts) {
      if (p.type === "pot") {
        out.push(`<label class="field-lbl">${escHtml(p.label)}: <strong>${p.state.value ?? 50}%</strong><input type="range" min="0" max="100" value="${p.state.value ?? 50}" data-ctrl-val="${p.uid}" data-suffix="%" /></label>`);
      } else if (p.type === "joystick") {
        out.push(`<label class="field-lbl">Joystick X: <strong>${p.state.value ?? 50}%</strong><input type="range" min="0" max="100" value="${p.state.value ?? 50}" data-ctrl-val="${p.uid}" data-suffix="%" /></label>`);
        out.push(`<label class="field-lbl">Joystick Y: <strong>${p.state.value2 ?? 50}%</strong><input type="range" min="0" max="100" value="${p.state.value2 ?? 50}" data-ctrl-val2="${p.uid}" data-suffix="%" /></label>`);
        out.push(`<button class="btn ${p.state.pressed ? "btn-flash" : "btn-subtle"}" data-ctrl-btn="${p.uid}">${p.state.pressed ? "JOYSTICK CLICKED" : "CLICK JOYSTICK SW"}</button>`);
      } else if (p.type === "rotary" || p.type === "as5600") {
        const lbl = p.type === "as5600" ? "AS5600 Magnet" : "KY-040 Dial";
        out.push(`<label class="field-lbl">${lbl}: <strong>${p.state.angle ?? 0}°</strong><input type="range" min="0" max="360" value="${p.state.angle ?? 0}" data-ctrl-angle="${p.uid}" /></label>`);
      } else if (p.type === "ultrasonic") {
        out.push(`<label class="field-lbl">HC-SR04 Dist: <strong>${p.state.value ?? 42}cm</strong><input type="range" min="4" max="200" value="${p.state.value ?? 42}" data-ctrl-val="${p.uid}" data-suffix="cm" /></label>`);
      } else if (p.type === "vl53l0x") {
        out.push(`<label class="field-lbl">VL53L0X ToF: <strong>${p.state.value ?? 340}mm</strong><input type="range" min="30" max="2000" step="10" value="${p.state.value ?? 340}" data-ctrl-val="${p.uid}" data-suffix="mm" /></label>`);
      } else if (p.type === "hx711") {
        out.push(`<label class="field-lbl">HX711 Load Cell: <strong>${Math.round(p.state.value ?? 450)}g</strong><input type="range" min="0" max="5000" step="25" value="${p.state.value ?? 450}" data-ctrl-val="${p.uid}" data-suffix="g" /></label>`);
      } else if (p.type === "gps_neo6m") {
        out.push(`<label class="field-lbl">GPS Satellites: <strong>${Math.round(p.state.value ?? 8)} sats</strong><input type="range" min="0" max="14" step="1" value="${p.state.value ?? 8}" data-ctrl-val="${p.uid}" data-suffix=" sats" /></label>`);
      } else if (p.type === "bme280") {
        out.push(`<label class="field-lbl">BME280 Temp: <strong>${p.state.value ?? 23}°C</strong><input type="range" min="-10" max="55" value="${p.state.value ?? 23}" data-ctrl-val="${p.uid}" data-suffix="°C" /></label>`);
        out.push(`<label class="field-lbl">BME280 Press: <strong>${p.state.value2 ?? 1013}hPa</strong><input type="range" min="950" max="1050" value="${p.state.value2 ?? 1013}" data-ctrl-val2="${p.uid}" data-suffix="hPa" /></label>`);
      } else if (p.type === "ina219") {
        out.push(`<label class="field-lbl">INA219 Bus V: <strong>${(p.state.value ?? 11.8).toFixed(1)}V</strong><input type="range" min="3.0" max="24.0" step="0.1" value="${p.state.value ?? 11.8}" data-ctrl-val="${p.uid}" data-suffix="V" /></label>`);
        out.push(`<label class="field-lbl">INA219 Load: <strong>${p.state.value2 ?? 850}mA</strong><input type="range" min="0" max="3200" step="25" value="${p.state.value2 ?? 850}" data-ctrl-val2="${p.uid}" data-suffix="mA" /></label>`);
      } else if (p.type === "soil_cap") {
        out.push(`<label class="field-lbl">Soil Moisture: <strong>${p.state.value ?? 46}%</strong><input type="range" min="0" max="100" value="${p.state.value ?? 46}" data-ctrl-val="${p.uid}" data-suffix="%" /></label>`);
      } else if (p.type === "thermistor_ntc") {
        out.push(`<label class="field-lbl">NTC Temp: <strong>${Math.round(p.state.value ?? 26)}°C</strong><input type="range" min="-20" max="120" value="${p.state.value ?? 26}" data-ctrl-val="${p.uid}" data-suffix="°C" /></label>`);
      } else if (p.type === "hall_a3144") {
        out.push(`<button class="btn ${p.state.pressed ? "btn-verify" : "btn-subtle"}" data-ctrl-rfid="${p.uid}">${p.state.pressed ? "MAGNET APPLIED (LOW)" : "APPLY MAGNET (HALL)"}</button>`);
      } else if (p.type === "ldr") {
        out.push(`<label class="field-lbl">LDR Light: <strong>${p.state.value ?? 65}%</strong><input type="range" min="0" max="100" value="${p.state.value ?? 65}" data-ctrl-val="${p.uid}" data-suffix="%" /></label>`);
      } else if (p.type === "dht22") {
        out.push(`<label class="field-lbl">DHT22 Temp: <strong>${p.state.value ?? 24}°C</strong><input type="range" min="0" max="50" value="${p.state.value ?? 24}" data-ctrl-val="${p.uid}" data-suffix="°C" /></label>`);
        out.push(`<label class="field-lbl">DHT22 Hum: <strong>${p.state.value2 ?? 52}%</strong><input type="range" min="10" max="95" value="${p.state.value2 ?? 52}" data-ctrl-val2="${p.uid}" data-suffix="%" /></label>`);
      } else if (p.type === "mpu6050") {
        out.push(`<label class="field-lbl">IMU Pitch: <strong>${p.state.value ?? 0}°</strong><input type="range" min="-60" max="60" value="${p.state.value ?? 0}" data-ctrl-val="${p.uid}" data-suffix="°" /></label>`);
        out.push(`<label class="field-lbl">IMU Roll: <strong>${p.state.value2 ?? 0}°</strong><input type="range" min="-60" max="60" value="${p.state.value2 ?? 0}" data-ctrl-val2="${p.uid}" data-suffix="°" /></label>`);
      } else if (p.type === "rfid_rc522") {
        out.push(`<button class="btn ${p.state.pressed ? "btn-verify" : "btn-subtle"}" data-ctrl-rfid="${p.uid}">${labIcon("rfid")}${p.state.pressed ? `RFID TAG ACTIVE (${escHtml(p.state.text || "DE:AD:BE:EF")})` : "TAP RFID CARD"}</button>`);
      } else if (p.type === "keypad4x4") {
        const keys = ["1", "2", "3", "A", "4", "5", "6", "B", "7", "8", "9", "C", "*", "0", "#", "D"];
        out.push(`<div class="field-lbl">4x4 Keypad (PIN: <strong>${escHtml(p.state.text || "----")}</strong>)
          <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:3px;margin-top:4px">
            ${keys.map((k) => `<button class="btn btn-ghost" style="padding:3px 0;font-size:10.5px" data-ctrl-key="${k}" data-ctrl-key-uid="${p.uid}">${k}</button>`).join("")}
          </div>
          <button class="btn btn-ghost" style="margin-top:3px;width:100%;font-size:10px" data-ctrl-key="CLR" data-ctrl-key-uid="${p.uid}">CLEAR PIN</button>
        </div>`);
      } else if (p.type === "mq2_gas") {
        const ppm = Math.round(p.state.value ?? 120);
        out.push(`<label class="field-lbl">MQ-2 Gas/Smoke: <strong>${ppm} ppm</strong><input type="range" min="50" max="2000" step="10" value="${ppm}" data-ctrl-val="${p.uid}" data-suffix=" ppm" /></label>`);
      } else if (p.type === "flame_ir") {
        out.push(`<button class="btn ${p.state.pressed ? "btn-flash" : "btn-subtle"}" data-ctrl-rfid="${p.uid}">${p.state.pressed ? "FLAME DETECTED! (LOW)" : "TRIGGER IR FLAME"}</button>`);
      } else if (p.type === "rain_drop") {
        const wet = Math.round(p.state.value ?? 15);
        out.push(`<label class="field-lbl">Rain / Water: <strong>${wet}%</strong><input type="range" min="0" max="100" value="${wet}" data-ctrl-val="${p.uid}" data-suffix="%" /></label>`);
      } else if (p.type === "esp_cam") {
        out.push(`<button class="btn ${p.state.pressed ? "btn-verify" : "btn-subtle"}" data-ctrl-rfid="${p.uid}">${labIcon("camera")}${p.state.pressed ? "CAM FLASH & CAPTURE ON" : "CAPTURE / FLASH LED"}</button>`);
      } else if (p.type === "current_acs712") {
        const amps = Number(p.state.value ?? 1.8);
        out.push(`<label class="field-lbl">ACS712 Current: <strong>${amps.toFixed(1)}A</strong><input type="range" min="-30" max="30" step="0.1" value="${amps}" data-ctrl-val="${p.uid}" data-suffix="A" /></label>`);
      } else if (p.type === "pot_slide") {
        const val = Math.round(p.state.value ?? 50);
        out.push(`<label class="field-lbl">Slide Fader: <strong>${val}%</strong><input type="range" min="0" max="100" value="${val}" data-ctrl-val="${p.uid}" data-suffix="%" /></label>`);
      } else if (p.type === "dip_switch4") {
        const mask = Math.max(0, Math.min(15, Math.round(p.state.value ?? 5)));
        out.push(`<div class="field-lbl">DIP-4 Config: <strong>0b${mask.toString(2).padStart(4, "0")} (0x${mask.toString(16).toUpperCase()})</strong>
          <div class="wb-dip-grid">
            ${[0, 1, 2, 3].map((b) => {
              const on = ((mask >> b) & 1) === 1;
              return `<button class="wb-dip-btn ${on ? "on" : ""}" data-ctrl-dip-uid="${p.uid}" data-ctrl-dip-bit="${b}">S${b + 1}:${on ? "1" : "0"}</button>`;
            }).join("")}
          </div>
        </div>`);
      } else if (p.type === "lidar_tfmini") {
        const cm = Math.round(p.state.value ?? 185);
        out.push(`<label class="field-lbl">TFmini-S LiDAR: <strong>${(cm / 100).toFixed(2)} m (${cm} cm)</strong><input type="range" min="10" max="1200" step="5" value="${cm}" data-ctrl-val="${p.uid}" data-suffix=" cm" /></label>`);
      } else if (p.type === "ina226_power") {
        const v = Number(p.state.value ?? 24.0);
        const a = Number(p.state.value2 ?? 3.4);
        out.push(`<label class="field-lbl">INA226 Bus Voltage: <strong>${v.toFixed(1)} V</strong><input type="range" min="5" max="36" step="0.5" value="${v}" data-ctrl-val="${p.uid}" data-suffix=" V" /></label>`);
        out.push(`<label class="field-lbl">INA226 Load Current: <strong>${a.toFixed(1)} A</strong><input type="range" min="0" max="20" step="0.2" value="${a}" data-ctrl-val2="${p.uid}" data-suffix=" A" /></label>`);
      } else if (p.type === "button" || p.type === "pir") {
        out.push(`<button class="btn ${p.state.pressed ? "btn-flash" : "btn-subtle"}" data-ctrl-btn="${p.uid}">${p.type === "pir" ? (p.state.pressed ? "MOTION ACTIVE" : "TRIGGER PIR MOTION") : p.state.pressed ? "BUTTON HELD" : "HOLD PUSH BUTTON"}</button>`);
      } else if (p.type === "switch") {
        out.push(`<button class="btn ${p.state.toggled ? "btn-verify" : "btn-subtle"}" data-ctrl-sw="${p.uid}">SWITCH: ${p.state.toggled ? "ON" : "OFF"}</button>`);
      }
    }
    return out.length > 0 ? out.join("") : `<div class="mono-dim">Place interactive inputs (Pot, Slide Fader, DIP-4, LiDAR, INA226, MQ-2, Flame, Rain, ACS712, IMU, Button, RFID) to control them live.</div>`;
  }

  private countInteractiveParts(): number {
    const interactive = new Set([
      "pot", "pot_slide", "dip_switch4", "lidar_tfmini", "ina226_power", "joystick", "rotary", "as5600", "ultrasonic", "vl53l0x", "hx711", "gps_neo6m",
      "bme280", "ina219", "soil_cap", "thermistor_ntc", "hall_a3144", "ldr", "dht22",
      "mpu6050", "rfid_rc522", "keypad4x4", "button", "pir", "switch",
      "mq2_gas", "flame_ir", "rain_drop", "esp_cam", "current_acs712",
    ]);
    return this.parts.filter((p) => interactive.has(p.type)).length;
  }

  private renderPinMapInspector(): string {
    const allRows = computeMcuPinoutMatrix(this.parts, this.wires);
    const usedCnt = allRows.filter((r) => r.status !== "free").length;
    const freeCnt = allRows.length - usedCnt;
    const conflictCnt = allRows.filter((r) => r.status === "conflict").length;
    const rows =
      this.pinFilter === "free"
        ? allRows.filter((r) => r.status === "free")
        : this.pinFilter === "used"
        ? allRows.filter((r) => r.status !== "free")
        : allRows;
    const header = `<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:5px">
      <span class="panel-title">${labIcon("pinmap", 12)}MCU PINOUT MATRIX</span>
      <span class="badge-mini" style="${conflictCnt > 0 ? "color:#fda4af;border:1px solid #f43f5e" : ""}">${usedCnt}/${allRows.length} USED</span>
    </div>
    <div class="wb-scope-tabs" style="width:100%;margin-bottom:6px;display:grid;grid-template-columns:repeat(3,1fr)">
      <button class="wb-scope-tab ${this.pinFilter === "all" ? "active" : ""}" data-pin-filter="all">ALL (${allRows.length})</button>
      <button class="wb-scope-tab ${this.pinFilter === "free" ? "active" : ""}" data-pin-filter="free">FREE (${freeCnt})</button>
      <button class="wb-scope-tab ${this.pinFilter === "used" ? "active" : ""}" data-pin-filter="used">USED (${usedCnt})</button>
    </div>`;
    const body = rows
      .map((r) => {
        const sub = r.connectedTo.length > 0 ? r.connectedTo.join(", ") : r.note;
        return `<div class="wb-pinmap-row" data-pinmap-pin="${escHtml(r.pinId)}" title="${escHtml(`${r.label} (${r.note}) -> ${sub}`)}">
          <div style="min-width:0">
            <div style="font-weight:700">${escHtml(r.label)} <span style="color:#64748b;font-weight:400">· ${escHtml(r.note)}</span></div>
            <div style="color:#94a3b8;font-size:9px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escHtml(sub)}</div>
          </div>
          <span class="wb-pin-badge ${r.status}">${r.status.toUpperCase()}</span>
        </div>`;
      })
      .join("");
    return `${header}<div style="max-height:390px;overflow-y:auto">${body || `<div class="mono-dim">No pins match this filter.</div>`}</div>`;
  }

  private runAutoFixErc() {
    this.pushUndo();
    const res = autoFixCircuitIssues(this.parts, this.wires, this.partCounter);
    this.partCounter = res.nextCounter;
    this.render();
    if (res.fixedCount > 0) {
      this.onToast(`Auto-Fixed ${res.fixedCount} ERC issue(s): ${res.summary[0]}`, "ok");
    } else {
      this.onToast("No auto-fixable I2C collisions or bare LEDs found!", "info");
    }
  }

  private renderNetsInspector(): string {
    const nets = computeAllNets(this.parts, this.wires);
    if (nets.length === 0) {
      return `<div class="mono-dim">No wires yet. Click any pin to route a wire, or click WIRE ALL.</div>`;
    }
    return nets
      .map(
        (net) => `<div class="wb-net-card" style="border-left-color:${escHtml(net.color)}">
          <div class="wb-net-head" data-net-focus="${escHtml(net.wireIds[0] || "")}" title="Click to highlight this electrical net">
            <span>${escHtml(net.label)}</span>
            <span class="wb-net-badge">${net.wires.length}W · ${net.nodeCount}P</span>
          </div>
          ${net.wires
            .map(
              (w) => `<div class="wb-net-wire-row ${w.id === this.selectedWireId ? "active" : ""}" data-net-wire="${escHtml(w.id)}">
                <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escHtml(this.describeWire(w))}</span>
                <button class="wb-net-wire-del" data-net-wire-del="${escHtml(w.id)}" title="Delete wire">x</button>
              </div>`
            )
            .join("")}
        </div>`
      )
      .join("");
  }

  private getSavedProjects(): { id: string; name: string; savedAt: string; board: BoardType; partsCount: number; wiresCount: number; json: string }[] {
    try {
      const raw = localStorage.getItem("astro_circuit_lab_projects_v9");
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private saveCircuitProject(name: string) {
    const list = this.getSavedProjects();
    const json = JSON.stringify(serializeLabDiagram(this.boardType, this.parts, this.wires));
    const entry = {
      id: `proj-${Date.now()}`,
      name,
      savedAt: new Date().toLocaleDateString(),
      board: this.boardType,
      partsCount: Math.max(0, this.parts.length - 1),
      wiresCount: this.wires.length,
      json,
    };
    list.unshift(entry);
    try {
      localStorage.setItem("astro_circuit_lab_projects_v9", JSON.stringify(list.slice(0, 20)));
    } catch {
      // ignore quota errors
    }
    this.showProjectsMenu = true;
    this.render();
    this.onToast(`Saved project "${name}" to Circuit Library`, "ok");
  }

  private loadCircuitProject(id: string) {
    const item = this.getSavedProjects().find((x) => x.id === id);
    if (!item) return;
    let parsed: ReturnType<typeof parseLabDiagram> | null = null;
    try {
      parsed = parseLabDiagram(JSON.parse(item.json));
    } catch {
      parsed = null;
    }
    if (!parsed) {
      this.onToast("Could not load saved circuit project", "err");
      return;
    }
    this.stopSim();
    this.pushUndo();
    this.boardType = parsed.board;
    this.parts = parsed.parts;
    this.wires = parsed.wires;
    this.selectedUid = null;
    this.selectedUids.clear();
    this.selectedWireId = null;
    this.highlightedNet = null;
    this.showProjectsMenu = false;
    this.render();
    this.onBoardChange?.(this.boardType);
    this.onToast(`Loaded saved project "${item.name}"`, "ok");
  }

  private deleteCircuitProject(id: string) {
    const next = this.getSavedProjects().filter((x) => x.id !== id);
    try {
      localStorage.setItem("astro_circuit_lab_projects_v9", JSON.stringify(next));
    } catch {
      // ignore
    }
    this.render();
    this.onToast("Deleted saved project from Library", "info");
  }

  private renderPartsSvg(): string {
    const thermalMap = this.thermalView ? computePartThermalMap(this.parts, this.running, this.faultMode) : null;
    const vMap = this.voltageView ? computeLivePinVoltages(this.parts, this.wires, this.running, this.faultMode) : null;
    return this.parts
      .map((p) => {
        const body = renderPartBodySvg(p, this.running, p.uid === this.selectedUid || this.selectedUids.has(p.uid));
        const pinsSvg = p.pins
          .map((pin) => {
            const fill =
              pin.kind === "power" ? "#ef4444" : pin.kind === "gnd" ? "#64748b" : pin.kind === "i2c" ? "#34d399" : pin.kind === "passive" ? "#cbd5e1" : "#38bdf8";
            const isMcu = p.category === "MCU";
            const isLeft = isMcu && pin.x < p.w / 2;
            const isRight = isMcu && pin.x >= p.w / 2;
            const lbl = isLeft
              ? `<text x="${pin.x + 11}" y="${pin.y + 3}" fill="#94a3b8" font-size="8.2" font-family="JetBrains Mono">${escHtml(pin.label)}</text>`
              : isRight
              ? `<text x="${pin.x - 11}" y="${pin.y + 3}" text-anchor="end" fill="#94a3b8" font-size="8.2" font-family="JetBrains Mono">${escHtml(pin.label)}</text>`
              : `<text x="${pin.x}" y="${pin.y - 9}" text-anchor="middle" fill="#94a3b8" font-size="7.3" font-family="JetBrains Mono">${escHtml(pin.label)}</text>`;
            const vBadge = vMap?.get(`${p.uid}::${pin.id}`);
            const vTag = vBadge
              ? `<rect x="${pin.x - 15}" y="${pin.y + 7}" width="30" height="11" rx="2.5" fill="#060910" stroke="${vBadge.color}" stroke-width="0.9" pointer-events="none" /><text x="${pin.x}" y="${pin.y + 15}" text-anchor="middle" fill="${vBadge.color}" font-size="6.4" font-weight="700" font-family="JetBrains Mono" pointer-events="none">${escHtml(vBadge.label)}</text>`
              : "";
            return `${lbl}<circle cx="${pin.x}" cy="${pin.y}" r="6.1" fill="#070a10" stroke="#e5b842" stroke-width="1.35" pointer-events="none" /><circle class="wb-pin" data-uid="${escHtml(p.uid)}" data-pin="${escHtml(pin.id)}" data-info="${escHtml(p.label)} · ${escHtml(pin.label)} (${pin.kind.toUpperCase()}${pin.gpio !== undefined ? ` / GPIO ${pin.gpio}` : ""})" cx="${pin.x}" cy="${pin.y}" r="4.3" fill="${fill}" stroke="#0b0f19" stroke-width="1" />${vTag}`;
          })
          .join("");
        const th = thermalMap?.get(p.uid);
        const thermalOverlay = th
          ? `<rect x="-3" y="-3" width="${p.w + 6}" height="${p.h + 6}" rx="11" fill="${th.color}" fill-opacity="${th.level === "critical" ? "0.26" : th.level === "hot" ? "0.2" : "0.12"}" stroke="${th.color}" stroke-width="1.8" stroke-dasharray="5 3" pointer-events="none" />
             <rect x="${Math.max(4, p.w - 64)}" y="-13" width="60" height="16" rx="4" fill="#090d14" stroke="${th.color}" stroke-width="1.2" pointer-events="none" />
             <text x="${Math.max(4, p.w - 64) + 30}" y="-2" text-anchor="middle" fill="${th.color}" font-size="8.5" font-weight="700" font-family="JetBrains Mono" pointer-events="none">${th.tempC}°C${th.watts >= 0.5 ? ` ${th.watts.toFixed(1)}W` : ""}</text>`
          : "";
        return `<g class="wb-part" data-part-uid="${escHtml(p.uid)}" transform="${this.partTransform(p)}" filter="url(#wb-shadow)">${body}${pinsSvg}${thermalOverlay}</g>`;
      })
      .join("");
  }

  private renderWiresSvg(): string {
    const net = this.highlightedNet;
    return this.wires
      .map((w) => {
        const d = this.computeWirePath(w);
        if (!d) return "";
        const isSel = w.id === this.selectedWireId;
        const inNet = net ? net.wireIds.has(w.id) : false;
        const dimmed = net && !inNet;
        const info = `WIRE: ${this.describeWire(w)} · ${isSel ? "Click again or press Del to delete" : "Click to select · Click again or Del to delete"}`;
        const halo = isSel || inNet
          ? `<path class="wb-wire-halo" data-wire-id="${escHtml(w.id)}" d="${d}" stroke="${escHtml(w.color)}" stroke-width="${isSel ? 9 : 7}" fill="none" stroke-linecap="round" stroke-linejoin="round" />`
          : "";
        const pulse = this.running && !dimmed
          ? `<path class="wb-wire-flow" d="${d}" stroke="#ffffff" stroke-opacity="0.65" stroke-width="1.6" fill="none" stroke-dasharray="5 13" stroke-linecap="round" pointer-events="none" />`
          : "";
        return `<g class="wb-wire-group" data-wire-id="${escHtml(w.id)}" data-wire-info="${escHtml(info)}" opacity="${dimmed ? "0.22" : "1"}">
          <path class="wb-wire-hit" data-wire-id="${escHtml(w.id)}" data-wire-info="${escHtml(info)}" d="${d}" stroke="transparent" stroke-width="14" fill="none" stroke-linecap="round" stroke-linejoin="round" />
          ${halo}
          <path class="wb-wire${isSel ? " selected" : ""}" data-wire-id="${escHtml(w.id)}" data-wire-info="${escHtml(info)}" d="${d}" stroke="${escHtml(w.color)}" stroke-width="${inNet ? 3.5 : 2.8}" fill="none" stroke-linecap="round" stroke-linejoin="round" />
          ${pulse}
        </g>`;
      })
      .join("");
  }

  private renderPendingWireSvg(): string {
    const wireSvg = this.pendingWire
      ? `<line x1="${this.pendingWire.x}" y1="${this.pendingWire.y}" x2="${this.mousePos.x}" y2="${this.mousePos.y}" stroke="#38bdf8" stroke-width="2.4" stroke-dasharray="6 4" pointer-events="none" />`
      : "";
    const marqueeSvg = this.marquee
      ? `<rect class="wb-marquee" x="${Math.min(this.marquee.x0, this.marquee.x1)}" y="${Math.min(this.marquee.y0, this.marquee.y1)}" width="${Math.abs(this.marquee.x1 - this.marquee.x0)}" height="${Math.abs(this.marquee.y1 - this.marquee.y0)}" fill="rgba(56,189,248,0.12)" stroke="#38bdf8" stroke-width="1.5" stroke-dasharray="5 3" pointer-events="none" />`
      : "";
    return `${wireSvg}${marqueeSvg}`;
  }

  private renderNotesSvg(): string {
    return this.notes
      .map((n) => {
        const w = Math.max(124, n.text.length * 6.5 + 34);
        return `<g class="wb-note" data-note-id="${escHtml(n.id)}" transform="translate(${n.x},${n.y})" style="cursor:grab">
          <rect x="0" y="0" width="${w}" height="24" rx="5" fill="rgba(15,23,42,0.94)" stroke="#f59e0b" stroke-width="1.2" />
          <text x="10" y="15" fill="#fde68a" font-size="9" font-weight="600" font-family="JetBrains Mono">${escHtml(n.text)}</text>
          <g class="wb-note-del" data-note-del="${escHtml(n.id)}" style="cursor:pointer">
            <rect x="${w - 18}" y="4" width="14" height="16" rx="3" fill="rgba(244,63,94,0.18)" />
            <text x="${w - 11}" y="15" text-anchor="middle" fill="#fda4af" font-size="10" font-weight="700" font-family="JetBrains Mono">x</text>
          </g>
        </g>`;
      })
      .join("");
  }

  private renderMinimapSvg(): string {
    const vw = 960 / this.zoom;
    const vh = 460 / this.zoom;
    const rects = this.parts
      .map((p) => {
        const isSel = p.uid === this.selectedUid || this.selectedUids.has(p.uid);
        const fill = p.uid === "mcu-board" ? "#38bdf8" : isSel ? "#f59e0b" : "#34d399";
        return `<rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" rx="8" fill="${fill}" opacity="${p.uid === "mcu-board" ? "0.75" : "0.62"}" />`;
      })
      .join("");
    return `<svg id="wb-minimap" class="wb-minimap" viewBox="-120 -80 1200 620" preserveAspectRatio="xMidYMid meet" title="Schematic Minimap — Click to jump camera">
      ${rects}
      <rect x="${this.panX}" y="${this.panY}" width="${vw}" height="${vh}" fill="rgba(56,189,248,0.1)" stroke="#7dd3fc" stroke-width="10" />
    </svg>`;
  }

  private alignSelectedParts(mode: "left" | "top" | "distH" | "distV") {
    const list = this.parts.filter((p) => this.selectedUids.has(p.uid) && p.uid !== "mcu-board");
    if (list.length < 2) return;
    this.pushUndo();
    if (mode === "left") {
      const minX = Math.min(...list.map((p) => p.x));
      list.forEach((p) => { p.x = minX; });
    } else if (mode === "top") {
      const minY = Math.min(...list.map((p) => p.y));
      list.forEach((p) => { p.y = minY; });
    } else if (mode === "distH") {
      list.sort((a, b) => a.x - b.x);
      const start = list[0].x;
      const end = list[list.length - 1].x;
      const step = list.length > 1 ? (end - start) / (list.length - 1) : 0;
      list.forEach((p, i) => { p.x = Math.round((start + i * step) / 12) * 12; });
    } else if (mode === "distV") {
      list.sort((a, b) => a.y - b.y);
      const start = list[0].y;
      const end = list[list.length - 1].y;
      const step = list.length > 1 ? (end - start) / (list.length - 1) : 0;
      list.forEach((p, i) => { p.y = Math.round((start + i * step) / 12) * 12; });
    }
    this.render();
    this.onToast(`Aligned ${list.length} selected parts`, "ok");
  }

  private deleteSelectedParts() {
    const uids = new Set(Array.from(this.selectedUids).filter((id) => id !== "mcu-board"));
    if (uids.size === 0) return;
    this.pushUndo();
    this.parts = this.parts.filter((p) => !uids.has(p.uid));
    this.wires = this.wires.filter((w) => !uids.has(w.fromUid) && !uids.has(w.toUid));
    this.selectedUids.clear();
    this.selectedUid = null;
    this.render();
    this.onToast(`Deleted ${uids.size} selected part(s)`, "info");
  }

  private getCommandItems(): { kind: "part" | "preset" | "action"; id: string; label: string; tag: string }[] {
    const q = this.cmdQuery.trim().toLowerCase();
    const actions: { kind: "action"; id: string; label: string; tag: string }[] = [
      { kind: "action", id: "run", label: this.running ? "Stop Simulation" : "Run Simulation", tag: "SPACE" },
      { kind: "action", id: "autowire_all", label: "Auto-Wire All Components to MCU", tag: "ACTION" },
      { kind: "action", id: "tidy", label: "Smart Tidy Auto-Layout", tag: "ACTION" },
      { kind: "action", id: "i2c_scan", label: "Run Virtual I2C Bus Scanner", tag: "DIAG" },
      { kind: "action", id: "thermal", label: "Toggle FLIR Thermal Heatmap", tag: "DIAG" },
      { kind: "action", id: "vmap", label: "Toggle Live Pin Voltage Map (V-MAP)", tag: "DIAG" },
      { kind: "action", id: "probe", label: "Toggle Differential DMM Probe", tag: "DIAG" },
      { kind: "action", id: "autofix", label: "Auto-Fix ERC (I2C Collisions & Bare LEDs)", tag: "FIX" },
      { kind: "action", id: "scope", label: "Toggle Analog Oscilloscope / Logic Analyzer", tag: "SCOPE" },
      { kind: "action", id: "sync", label: "Sync Circuit Wires to C++ Code Editor", tag: "CODE" },
      { kind: "action", id: "note", label: "Add Engineering Callout Note", tag: "NOTE" },
      { kind: "action", id: "bom", label: "Export Markdown BOM", tag: "EXPORT" },
      { kind: "action", id: "report", label: "Export Full Hardware Design Report (.md)", tag: "EXPORT" },
      { kind: "action", id: "netlist", label: "Export Pin-to-Pin Wiring Netlist", tag: "EXPORT" },
      { kind: "action", id: "json", label: "Export Wokwi-style diagram.json", tag: "EXPORT" },
    ];
    const presets: { kind: "preset"; id: string; label: string; tag: string }[] = [
      { kind: "preset", id: "autonomous_lidar_rover", label: "Load Preset: Autonomous LiDAR Rover + TMC2209 + INA226", tag: "PRESET" },
      { kind: "preset", id: "precision_analog_daq", label: "Load Preset: 16-Bit Precision Analog DAQ (ADS1115 + MCP4725 + ESC)", tag: "PRESET" },
      { kind: "preset", id: "thermal_fan_controller", label: "Load Preset: Smart Thermal PWM Fan + SH1106 + HC-05 BT", tag: "PRESET" },
      { kind: "preset", id: "fire_gas_alarm", label: "Load Preset: Smart Fire & Gas Safety Hub (MQ-2 + Flame + CAM)", tag: "PRESET" },
      { kind: "preset", id: "smart_weather_station", label: "Load Preset: Smart Weather & Rain Guard (BME280 + Rain + Strip)", tag: "PRESET" },
      { kind: "preset", id: "lora_industrial_node", label: "Load Preset: LoRa 433MHz Industrial Access & Current Node", tag: "PRESET" },
      { kind: "preset", id: "smart_servo", label: "Load Preset: Pot -> Servo + OLED + 220R LED", tag: "PRESET" },
      { kind: "preset", id: "foc_motor_bench", label: "Load Preset: BLDC Motor + AS5600 + INA219 + L298N", tag: "PRESET" },
      { kind: "preset", id: "i2c_multi_sensor_lab", label: "Load Preset: 6-Device I2C Multi-Sensor Bus Lab", tag: "PRESET" },
    ];
    const parts: { kind: "part"; id: string; label: string; tag: string }[] = LAB_CATALOG.map((c) => ({
      kind: "part",
      id: c.type,
      label: `Add Part: ${c.name} (${c.badge})`,
      tag: c.category,
    }));
    const all = [...actions, ...presets, ...parts];
    return (q ? all.filter((it) => `${it.label} ${it.tag} ${it.id}`.toLowerCase().includes(q)) : all).slice(0, 18);
  }

  private executeCommandItem(item: { kind: "part" | "preset" | "action"; id: string; label: string; tag: string }) {
    this.cmdOpen = false;
    if (item.kind === "part") {
      this.pushUndo();
      const cx = Math.round((this.panX + (960 / this.zoom) * 0.35) / 12) * 12;
      const cy = Math.round((this.panY + (460 / this.zoom) * 0.35) / 12) * 12;
      const part = createComponent(item.id as PartType, cx, cy, this.partCounter++);
      this.parts.push(part);
      this.selectedUid = part.uid;
      this.selectedUids = new Set([part.uid]);
      this.inspectorTab = "inspect";
      this.render();
      this.onToast(`Added ${part.label} to schematic`, "ok");
    } else if (item.kind === "preset") {
      this.loadPreset(item.id as any);
    } else {
      if (item.id === "run") { if (this.running) this.stopSim(); else this.startSim(); }
      else if (item.id === "autowire_all") this.autoWireAll();
      else if (item.id === "tidy") this.tidyLayout();
      else if (item.id === "i2c_scan") { this.render(); this.runI2cScanner(); }
      else if (item.id === "autofix") this.runAutoFixErc();
      else if (item.id === "scope") { this.scopeMode = this.scopeMode === "logic" ? "analog" : "logic"; this.render(); }
      else if (item.id === "thermal") { this.thermalView = !this.thermalView; this.render(); }
      else if (item.id === "vmap") { this.voltageView = !this.voltageView; this.render(); }
      else if (item.id === "probe") { this.probeMode = !this.probeMode; this.probePinA = null; this.render(); }
      else if (item.id === "sync") { this.onApplyCode(generateSketchFromLab(this.parts, this.wires)); this.render(); this.onToast("Synced Circuit Lab wires into Code Editor", "ok"); }
      else if (item.id === "note") { this.render(); this.addSchematicNote(); }
      else if (item.id === "bom") { this.render(); this.exportBom(); }
      else if (item.id === "report") { this.render(); this.exportDesignReport(); }
      else if (item.id === "netlist") { this.render(); this.exportNetlist(); }
      else if (item.id === "json") { this.render(); this.exportDiagramJson(); }
      else this.render();
    }
  }

  private renderSvgContent(): string {
    const grid = `
      <defs>
        <pattern id="wb-grid-minor" width="24" height="24" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1" fill="#1c273a" />
        </pattern>
        <pattern id="wb-grid-major" width="96" height="96" patternUnits="userSpaceOnUse">
          <rect width="96" height="96" fill="url(#wb-grid-minor)" />
          <path d="M 96 0 L 0 0 0 96" fill="none" stroke="rgba(56,189,248,0.06)" stroke-width="1" />
        </pattern>
        <linearGradient id="wb-metal-grad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#e2e8f0" />
          <stop offset="45%" stop-color="#cbd5e1" />
          <stop offset="100%" stop-color="#94a3b8" />
        </linearGradient>
        <linearGradient id="wb-pcb-dark" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#141c2c" />
          <stop offset="55%" stop-color="#0d1320" />
          <stop offset="100%" stop-color="#080c15" />
        </linearGradient>
        <linearGradient id="wb-pcb-teal" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#0e5f7c" />
          <stop offset="60%" stop-color="#0a4661" />
          <stop offset="100%" stop-color="#073146" />
        </linearGradient>
        <linearGradient id="wb-pcb-green" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#0f6b3c" />
          <stop offset="60%" stop-color="#0b4f2c" />
          <stop offset="100%" stop-color="#07341d" />
        </linearGradient>
        <linearGradient id="wb-pcb-blue" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#1749a6" />
          <stop offset="60%" stop-color="#103680" />
          <stop offset="100%" stop-color="#0b2459" />
        </linearGradient>
        <radialGradient id="wb-gold-grad" cx="35%" cy="35%" r="70%">
          <stop offset="0%" stop-color="#fef08a" />
          <stop offset="55%" stop-color="#e5b842" />
          <stop offset="100%" stop-color="#a16207" />
        </radialGradient>
        <filter id="wb-shadow" x="-12%" y="-12%" width="128%" height="132%">
          <feDropShadow dx="0" dy="5" stdDeviation="4" flood-color="#020617" flood-opacity="0.65" />
        </filter>
        <filter id="wb-glow" x="-45%" y="-45%" width="190%" height="190%">
          <feGaussianBlur stdDeviation="2.8" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      <rect x="-1000" y="-1000" width="3200" height="2600" fill="#070a10" />
      <rect x="-1000" y="-1000" width="3200" height="2600" fill="url(#wb-grid-major)" />
    `;
    return `${grid}<g id="wb-parts-layer">${this.renderPartsSvg()}</g><g id="wb-wires-layer">${this.renderWiresSvg()}</g><g id="wb-notes-layer">${this.renderNotesSvg()}</g><g id="wb-pending-layer">${this.renderPendingWireSvg()}</g>`;
  }

  private bindEvents() {
    this.root.querySelector("#btn-wb-export-menu")?.addEventListener("click", (e) => {
      e.stopPropagation();
      this.showExportMenu = !this.showExportMenu;
      this.showProjectsMenu = false;
      this.render();
    });
    this.root.querySelector("#btn-wb-projects-menu")?.addEventListener("click", (e) => {
      e.stopPropagation();
      this.showProjectsMenu = !this.showProjectsMenu;
      this.showExportMenu = false;
      this.render();
    });
    this.root.querySelector("#btn-wb-proj-save")?.addEventListener("click", () => {
      const inp = this.root.querySelector<HTMLInputElement>("#inp-wb-proj-name");
      const name = (inp?.value || "").trim() || `Circuit ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
      this.saveCircuitProject(name);
    });
    this.root.querySelectorAll<HTMLButtonElement>("[data-proj-load]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (btn.dataset.projLoad) this.loadCircuitProject(btn.dataset.projLoad);
      });
    });
    this.root.querySelectorAll<HTMLButtonElement>("[data-proj-del]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (btn.dataset.projDel) this.deleteCircuitProject(btn.dataset.projDel);
      });
    });
    this.root.querySelector("#btn-wb-cmd")?.addEventListener("click", () => {
      this.cmdOpen = true;
      this.cmdQuery = "";
      this.cmdIndex = 0;
      this.render();
      (this.root.querySelector("#wb-cmd-input") as HTMLInputElement | null)?.focus();
    });
    this.root.querySelector("#wb-cmd-overlay")?.addEventListener("click", (e) => {
      if ((e.target as HTMLElement).id === "wb-cmd-overlay") {
        this.cmdOpen = false;
        this.render();
      }
    });
    const cmdInput = this.root.querySelector<HTMLInputElement>("#wb-cmd-input");
    if (cmdInput) {
      cmdInput.addEventListener("input", () => {
        this.cmdQuery = cmdInput.value;
        this.cmdIndex = 0;
        this.render();
        const nextInp = this.root.querySelector<HTMLInputElement>("#wb-cmd-input");
        if (nextInp) {
          nextInp.focus();
          nextInp.setSelectionRange(nextInp.value.length, nextInp.value.length);
        }
      });
      cmdInput.addEventListener("keydown", (e) => {
        const items = this.getCommandItems();
        if (e.key === "ArrowDown") {
          e.preventDefault();
          this.cmdIndex = items.length ? (this.cmdIndex + 1) % items.length : 0;
          this.render();
          this.root.querySelector<HTMLInputElement>("#wb-cmd-input")?.focus();
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          this.cmdIndex = items.length ? (this.cmdIndex - 1 + items.length) % items.length : 0;
          this.render();
          this.root.querySelector<HTMLInputElement>("#wb-cmd-input")?.focus();
        } else if (e.key === "Enter") {
          e.preventDefault();
          const chosen = items[this.cmdIndex];
          if (chosen) this.executeCommandItem(chosen);
        } else if (e.key === "Escape") {
          e.preventDefault();
          this.cmdOpen = false;
          this.render();
        }
      });
    }
    this.root.querySelectorAll<HTMLButtonElement>("[data-cmd-idx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = parseInt(btn.dataset.cmdIdx || "0", 10);
        const items = this.getCommandItems();
        if (items[idx]) this.executeCommandItem(items[idx]);
      });
    });
    this.root.querySelector<SVGSVGElement>("#wb-minimap")?.addEventListener("click", (e) => {
      const mm = e.currentTarget as SVGSVGElement;
      const rect = mm.getBoundingClientRect();
      const fx = (e.clientX - rect.left) / Math.max(1, rect.width);
      const fy = (e.clientY - rect.top) / Math.max(1, rect.height);
      const targetX = -120 + fx * 1200;
      const targetY = -80 + fy * 620;
      this.panX = targetX - (960 / this.zoom) / 2;
      this.panY = targetY - (460 / this.zoom) / 2;
      this.render();
    });
    this.root.querySelector("#btn-grp-align-l")?.addEventListener("click", () => this.alignSelectedParts("left"));
    this.root.querySelector("#btn-grp-align-t")?.addEventListener("click", () => this.alignSelectedParts("top"));
    this.root.querySelector("#btn-grp-dist-h")?.addEventListener("click", () => this.alignSelectedParts("distH"));
    this.root.querySelector("#btn-grp-dist-v")?.addEventListener("click", () => this.alignSelectedParts("distV"));
    this.root.querySelector("#btn-grp-autowire")?.addEventListener("click", () => {
      const uids = Array.from(this.selectedUids);
      let count = 0;
      this.pushUndo();
      for (const uid of uids) {
        const plan = computeAutoWirePlan(this.parts, this.wires, uid);
        for (const edge of plan) {
          this.connect(edge.fromUid, edge.fromPin, edge.toUid, edge.toPin, edge.color);
          count++;
        }
      }
      this.render();
      this.onToast(count > 0 ? `Auto-wired ${count} pin(s) for ${uids.length} selected parts` : "Selected parts are already wired", count > 0 ? "ok" : "info");
    });
    this.root.querySelector("#btn-grp-del")?.addEventListener("click", () => this.deleteSelectedParts());

    this.root.querySelector("#btn-wb-toggle-left")?.addEventListener("click", () => {
      this.hideLeft = !this.hideLeft;
      this.render();
    });
    this.root.querySelector("#btn-wb-toggle-right")?.addEventListener("click", () => {
      this.hideRight = !this.hideRight;
      this.render();
    });
    this.root.querySelector("#btn-wb-health-jump")?.addEventListener("click", () => {
      this.hideRight = false;
      this.inspectorTab = "guard";
      this.render();
    });
    this.root.querySelectorAll<HTMLButtonElement>("[data-insp-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const t = btn.dataset.inspTab as "inspect" | "inputs" | "nets" | "pins" | "guard";
        if (t) {
          this.inspectorTab = t;
          this.render();
        }
      });
    });
    this.root.querySelector("#btn-wb-help")?.addEventListener("click", () => {
      this.showHelp = !this.showHelp;
      this.render();
    });
    this.root.querySelector("#btn-wb-help-close")?.addEventListener("click", () => {
      this.showHelp = false;
      this.render();
    });
    this.root.querySelectorAll<HTMLButtonElement>("[data-ctx-act]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const act = btn.dataset.ctxAct;
        const uid = this.ctxMenu?.uid;
        this.ctxMenu = null;
        if (!uid) { this.render(); return; }
        if (act === "autowire") this.autoWirePart(uid);
        else if (act === "rotate") this.rotatePart(uid);
        else if (act === "duplicate") this.duplicatePart(uid);
        else if (act === "delete") this.deletePart(uid);
        else this.render();
      });
    });
    this.root.querySelector<HTMLSelectElement>("#wb-board-sel")?.addEventListener("change", (e) => {
      this.switchBoard((e.target as HTMLSelectElement).value as any);
    });
    this.root.querySelector<HTMLSelectElement>("#wb-preset-sel")?.addEventListener("change", (e) => {
      const v = (e.target as HTMLSelectElement).value;
      if (v) this.loadPreset(v as any);
    });
    this.root.querySelector("#btn-wb-wirestyle")?.addEventListener("click", () => {
      this.wireStyle = this.wireStyle === "ortho" ? "bezier" : "ortho";
      this.render();
    });
    this.root.querySelector("#btn-wb-snap")?.addEventListener("click", () => {
      this.snapGrid = !this.snapGrid;
      this.render();
    });
    this.root.querySelector("#btn-wb-undo")?.addEventListener("click", () => this.undo());
    this.root.querySelector("#btn-wb-redo")?.addEventListener("click", () => this.redo());
    this.root.querySelector("#btn-wb-thermal")?.addEventListener("click", () => {
      this.thermalView = !this.thermalView;
      this.render();
      this.onToast(this.thermalView ? "FLIR Thermal Dissipation Overlay ON" : "Thermal Overlay OFF", "info");
    });
    this.root.querySelector("#btn-wb-vmap")?.addEventListener("click", () => {
      this.voltageView = !this.voltageView;
      this.render();
      this.onToast(this.voltageView ? "Live Pin Voltage Map (V-MAP) ON" : "Pin Voltage Map OFF", "info");
    });
    this.root.querySelector("#btn-wb-tidy")?.addEventListener("click", () => this.tidyLayout());
    this.root.querySelector("#btn-wb-autowire-all")?.addEventListener("click", () => this.autoWireAll());
    this.root.querySelector("#btn-wb-step")?.addEventListener("click", () => this.singleStepSim());
    this.root.querySelector<HTMLSelectElement>("#wb-speed-sel")?.addEventListener("change", (e) => {
      this.simSpeed = parseFloat((e.target as HTMLSelectElement).value) || 1;
      if (this.running && this.simTimer !== null) {
        window.clearInterval(this.simTimer);
        this.simTimer = window.setInterval(() => this.tickSim(), Math.max(12, Math.round(50 / this.simSpeed)));
      }
      this.onToast(`Simulation speed: ${this.simSpeed}x`, "info");
    });
    this.root.querySelector("#btn-wb-i2c-scan")?.addEventListener("click", () => this.runI2cScanner());
    this.root.querySelector("#btn-wb-probe")?.addEventListener("click", () => {
      this.probeMode = !this.probeMode;
      this.probePinA = null;
      this.render();
      this.onToast(this.probeMode ? "DMM Probe ON — click Pin A then Pin B to measure dV & Continuity" : "DMM Probe OFF", "info");
    });
    this.root.querySelector("#btn-wb-note")?.addEventListener("click", () => this.addSchematicNote());
    this.root.querySelector("#btn-wb-netlist")?.addEventListener("click", () => this.exportNetlist());
    this.root.querySelector("#btn-wb-clearall")?.addEventListener("click", () => {
      this.stopSim();
      this.pushUndo();
      this.parts = [createMcuBoard(this.boardType, 372, 56)];
      this.wires = [];
      this.notes = [];
      this.selectedUid = null;
      this.selectedWireId = null;
      this.render();
      this.onToast("Cleared schematic to bare MCU board", "info");
    });
    this.root.querySelector("#btn-wb-la-clear")?.addEventListener("click", () => {
      this.logicHistory.clear();
      this.analogHistory.clear();
      this.updateLiveVisuals();
      this.onToast("Cleared Logic Analyzer & Analog Scope traces", "info");
    });
    this.root.querySelectorAll<HTMLButtonElement>("[data-scope-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const mode = btn.dataset.scopeMode as "logic" | "analog";
        if (mode) {
          this.scopeMode = mode;
          this.render();
        }
      });
    });
    this.root.querySelector("#btn-wb-autofix-erc")?.addEventListener("click", () => this.runAutoFixErc());
    this.root.querySelectorAll<HTMLElement>("[data-pinmap-pin]").forEach((row) => {
      row.addEventListener("click", () => {
        const pinId = row.dataset.pinmapPin;
        if (!pinId) return;
        const net = traceConnectedNet(this.wires, "mcu-board", pinId);
        if (net.wireIds.size > 0) {
          this.highlightedNet = net;
          this.render();
        } else {
          this.onToast(`MCU pin ${pinId} is FREE (unwired)`, "info");
        }
      });
    });
    this.root.querySelector<HTMLSelectElement>("#wb-fault-sel")?.addEventListener("change", (e) => {
      this.faultMode = ((e.target as HTMLSelectElement).value as LabFaultMode) || "none";
      this.render();
      this.onToast(
        this.faultMode === "none" ? "Fault Injector: Nominal operation" : `Fault Injected: ${this.faultMode.toUpperCase()}`,
        this.faultMode === "none" ? "ok" : "err"
      );
    });
    this.root.querySelector("#btn-wb-bom")?.addEventListener("click", () => this.exportBom());
    this.root.querySelector("#btn-wb-report")?.addEventListener("click", () => this.exportDesignReport());
    this.root.querySelectorAll<HTMLButtonElement>("[data-pin-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const f = btn.dataset.pinFilter as "all" | "free" | "used";
        if (f) {
          this.pinFilter = f;
          this.render();
        }
      });
    });
    this.root.querySelector("#btn-wb-expand")?.addEventListener("click", () => {
      this.canvasExpanded = !this.canvasExpanded;
      this.render();
    });
    this.root.querySelector("#btn-wb-clearwires")?.addEventListener("click", () => {
      this.pushUndo();
      this.wires = [];
      this.render();
    });
    this.root.querySelectorAll<HTMLButtonElement>("[data-wcol]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.wireColor = btn.dataset.wcol || "auto";
        this.render();
      });
    });

    this.root.querySelector("#btn-wb-zoom-in")?.addEventListener("click", () => { this.zoom = Math.min(1.8, this.zoom + 0.15); this.render(); });
    this.root.querySelector("#btn-wb-zoom-out")?.addEventListener("click", () => { this.zoom = Math.max(0.55, this.zoom - 0.15); this.render(); });
    this.root.querySelector("#btn-wb-fit")?.addEventListener("click", () => {
      if (this.parts.length === 0) {
        this.zoom = 1.0; this.panX = 0; this.panY = 0; this.render(); return;
      }
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const p of this.parts) {
        minX = Math.min(minX, p.x);
        minY = Math.min(minY, p.y);
        maxX = Math.max(maxX, p.x + p.w);
        maxY = Math.max(maxY, p.y + p.h);
      }
      const pad = 42;
      const bw = Math.max(240, maxX - minX + pad * 2);
      const bh = Math.max(180, maxY - minY + pad * 2);
      this.zoom = Math.max(0.55, Math.min(1.6, Math.min(960 / bw, 460 / bh)));
      const vw = 960 / this.zoom;
      const vh = 460 / this.zoom;
      this.panX = (minX + maxX) / 2 - vw / 2;
      this.panY = (minY + maxY) / 2 - vh / 2;
      this.render();
    });

    this.root.querySelector("#btn-wb-export-svg")?.addEventListener("click", () => {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 460" width="1920" height="920">${this.renderSvgContent()}</svg>`;
      const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `astro_circuit_${this.boardType}.svg`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      this.onToast("Exported high-res SVG circuit image", "ok");
    });
    this.root.querySelector("#btn-wb-export")?.addEventListener("click", () => this.exportDiagramJson());
    this.root.querySelector("#btn-wb-export-vcd")?.addEventListener("click", () => {
      if (this.logicHistory.size === 0) {
        this.onToast("Run simulation first to capture GPIO waveforms for VCD export", "info");
        return;
      }
      const vcd = exportLogicChannelsToVcd(this.logicHistory, 50);
      const blob = new Blob([vcd], { type: "text/plain" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "astro_logic.vcd";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      this.onToast("Exported IEEE-1364 astro_logic.vcd (PulseView / GTKWave)", "ok");
    });
    this.root.querySelector<HTMLInputElement>("#inp-wb-import")?.addEventListener("change", (e) => {
      const inp = e.target as HTMLInputElement;
      const f = inp.files?.[0];
      if (f) this.importDiagramJson(f);
      inp.value = "";
    });
    this.root.querySelector("#btn-wb-sync")?.addEventListener("click", () => {
      const code = generateSketchFromLab(this.parts, this.wires);
      this.onApplyCode(code);
      this.onToast("Synced Circuit Lab wires into Code Editor", "ok");
    });
    this.root.querySelector("#btn-wb-run")?.addEventListener("click", () => {
      if (this.running) this.stopSim();
      else this.startSim();
    });

    this.root.querySelector<HTMLInputElement>("#wb-part-search")?.addEventListener("input", (e) => {
      this.searchQuery = (e.target as HTMLInputElement).value.trim().toLowerCase();
      this.render();
      const inp = this.root.querySelector<HTMLInputElement>("#wb-part-search");
      if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
    });
    this.root.querySelectorAll<HTMLButtonElement>("[data-wbcat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.activeCategory = (btn.dataset.wbcat as any) || "ALL";
        this.render();
      });
    });
    this.root.querySelectorAll<HTMLButtonElement>("[data-add-wb]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.pushUndo();
        const type = btn.dataset.addWb as PartType;
        const x = 60 + ((this.partCounter * 48) % 720);
        const y = 60 + ((this.partCounter * 36) % 260);
        const part = createComponent(type, x, y, this.partCounter++);
        this.parts.push(part);
        this.selectedUid = part.uid;
        this.render();
      });
    });

    // Inspector bindings
    const sel = this.parts.find((p) => p.uid === this.selectedUid);
    if (sel) {
      this.root.querySelector<HTMLInputElement>("#insp-label")?.addEventListener("change", (e) => {
        sel.label = (e.target as HTMLInputElement).value;
        this.render();
      });
      this.root.querySelector<HTMLSelectElement>("#insp-ohms")?.addEventListener("change", (e) => {
        const ohms = parseInt((e.target as HTMLSelectElement).value, 10);
        if (!Number.isFinite(ohms) || ohms <= 0) return;
        sel.props.ohms = ohms;
        sel.label = `${sel.label.split(" ")[0]} (${ohms >= 1000 ? ohms / 1000 + "kΩ" : ohms + "Ω"})`;
        this.render();
      });
      this.root.querySelector<HTMLSelectElement>("#insp-uf")?.addEventListener("change", (e) => {
        const uf = parseInt((e.target as HTMLSelectElement).value, 10);
        if (!Number.isFinite(uf) || uf <= 0) return;
        sel.props.microFarads = uf;
        sel.label = `${sel.label.split(" ")[0]} (${uf}µF)`;
        this.render();
      });
      this.root.querySelector<HTMLSelectElement>("#insp-volt")?.addEventListener("change", (e) => {
        const v = parseFloat((e.target as HTMLSelectElement).value);
        if (!Number.isFinite(v) || v <= 0) return;
        sel.props.voltage = v;
        sel.label = sel.type === "buck" ? `LM2596 (${v}V)` : `LiPo ${v}V`;
        this.render();
      });
      this.root.querySelector<HTMLSelectElement>("#insp-color")?.addEventListener("change", (e) => {
        sel.props.color = (e.target as HTMLSelectElement).value;
        this.render();
      });
      this.root.querySelector<HTMLSelectElement>("#insp-ledcount")?.addEventListener("change", (e) => {
        const cnt = parseInt((e.target as HTMLSelectElement).value, 10);
        if (Number.isFinite(cnt) && cnt > 0) {
          sel.props.ledCount = cnt;
          this.render();
        }
      });
      this.root.querySelector<HTMLSelectElement>("#insp-servo")?.addEventListener("change", (e) => {
        const model = (e.target as HTMLSelectElement).value as "SG90" | "MG996R" | "DS3218";
        sel.props.servoModel = model;
        sel.label = `${model} Servo`;
        this.render();
      });
      this.root.querySelector<HTMLSelectElement>("#insp-i2c")?.addEventListener("change", (e) => {
        sel.props.i2cAddr = (e.target as HTMLSelectElement).value;
        this.render();
      });
      this.root.querySelector<HTMLInputElement>("#insp-motor-load")?.addEventListener("input", (e) => {
        const v = parseFloat((e.target as HTMLInputElement).value);
        if (Number.isFinite(v)) {
          sel.props.loadPct = v;
          const strong = (e.target as HTMLInputElement).parentElement?.querySelector("strong");
          if (strong) strong.textContent = `${v}%`;
        }
      });
      this.root.querySelector<HTMLInputElement>("#insp-motor-noise")?.addEventListener("input", (e) => {
        const v = parseFloat((e.target as HTMLInputElement).value);
        if (Number.isFinite(v)) {
          sel.props.noiseDeg = v;
          const strong = (e.target as HTMLInputElement).parentElement?.querySelector("strong");
          if (strong) strong.textContent = `${v.toFixed(1)}°`;
        }
      });
      this.root.querySelector("#btn-insp-autowire")?.addEventListener("click", () => this.autoWirePart(sel.uid));
      this.root.querySelector("#btn-insp-rot")?.addEventListener("click", () => this.rotatePart(sel.uid));
      this.root.querySelector("#btn-insp-dup")?.addEventListener("click", () => this.duplicatePart(sel.uid));
      this.root.querySelector("#btn-insp-del")?.addEventListener("click", () => this.deletePart(sel.uid));
    } else if (this.selectedWireId) {
      const wireId = this.selectedWireId;
      this.root.querySelector("#btn-insp-del-wire")?.addEventListener("click", () => this.deleteWire(wireId));
      this.root.querySelectorAll<HTMLButtonElement>("[data-recolor-wire]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const w = this.wires.find((x) => x.id === wireId);
          const col = btn.dataset.recolorWire;
          if (w && col) {
            this.pushUndo();
            w.color = col;
            this.render();
          }
        });
      });
    }

    // Live interactive controls
    this.root.querySelectorAll<HTMLInputElement>("[data-ctrl-val]").forEach((inp) => {
      inp.addEventListener("input", () => {
        const p = this.parts.find((x) => x.uid === inp.dataset.ctrlVal);
        const v = parseFloat(inp.value);
        if (p && Number.isFinite(v)) {
          p.state.value = v;
          const strong = inp.parentElement?.querySelector("strong");
          if (strong) strong.textContent = `${inp.step === "0.1" ? v.toFixed(1) : Math.round(v)}${inp.dataset.suffix || ""}`;
          if (!this.running) this.updateLiveVisuals();
        }
      });
    });
    this.root.querySelectorAll<HTMLInputElement>("[data-ctrl-val2]").forEach((inp) => {
      inp.addEventListener("input", () => {
        const p = this.parts.find((x) => x.uid === inp.dataset.ctrlVal2);
        const v = parseFloat(inp.value);
        if (p && Number.isFinite(v)) {
          p.state.value2 = v;
          const strong = inp.parentElement?.querySelector("strong");
          if (strong) strong.textContent = `${Math.round(v)}${inp.dataset.suffix || ""}`;
          if (!this.running) this.updateLiveVisuals();
        }
      });
    });
    this.root.querySelectorAll<HTMLInputElement>("[data-ctrl-angle]").forEach((inp) => {
      inp.addEventListener("input", () => {
        const p = this.parts.find((x) => x.uid === inp.dataset.ctrlAngle);
        const v = parseInt(inp.value, 10);
        if (p && Number.isFinite(v)) {
          p.state.angle = v;
          const strong = inp.parentElement?.querySelector("strong");
          if (strong) strong.textContent = `${v}°`;
          if (!this.running) this.updateLiveVisuals();
        }
      });
    });
    this.root.querySelectorAll<HTMLButtonElement>("[data-ctrl-btn]").forEach((btn) => {
      const setP = (v: boolean) => {
        const p = this.parts.find((x) => x.uid === btn.dataset.ctrlBtn);
        if (p) { p.state.pressed = v; this.updateLiveVisuals(); }
      };
      btn.addEventListener("mousedown", () => setP(true));
      btn.addEventListener("mouseup", () => setP(false));
      btn.addEventListener("mouseleave", () => setP(false));
    });
    this.root.querySelectorAll<HTMLButtonElement>("[data-ctrl-sw]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const p = this.parts.find((x) => x.uid === btn.dataset.ctrlSw);
        if (p) { p.state.toggled = !p.state.toggled; this.render(); }
      });
    });
    this.root.querySelectorAll<HTMLButtonElement>("[data-ctrl-dip-uid]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const p = this.parts.find((x) => x.uid === btn.dataset.ctrlDipUid);
        const bit = parseInt(btn.dataset.ctrlDipBit || "0", 10);
        if (p) {
          const cur = Math.max(0, Math.min(15, Math.round(p.state.value ?? 5)));
          p.state.value = cur ^ (1 << bit);
          this.render();
        }
      });
    });
    this.root.querySelectorAll<HTMLElement>("[data-net-focus]").forEach((el) => {
      el.addEventListener("click", () => {
        const wId = el.dataset.netFocus;
        const w = this.wires.find((x) => x.id === wId);
        if (!w) return;
        this.highlightedNet = traceConnectedNet(this.wires, w.fromUid, w.fromPin);
        this.selectedWireId = w.id;
        this.render();
      });
    });
    this.root.querySelectorAll<HTMLElement>("[data-net-wire]").forEach((el) => {
      el.addEventListener("click", (e) => {
        if ((e.target as HTMLElement).closest("[data-net-wire-del]")) return;
        const wId = el.dataset.netWire;
        const w = this.wires.find((x) => x.id === wId);
        if (!w) return;
        this.selectedWireId = w.id;
        this.highlightedNet = traceConnectedNet(this.wires, w.fromUid, w.fromPin);
        this.render();
      });
    });
    this.root.querySelectorAll<HTMLButtonElement>("[data-net-wire-del]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const wId = btn.dataset.netWireDel;
        if (!wId) return;
        this.pushUndo();
        this.wires = this.wires.filter((x) => x.id !== wId);
        if (this.selectedWireId === wId) this.selectedWireId = null;
        this.highlightedNet = null;
        this.render();
      });
    });
    this.root.querySelectorAll<HTMLButtonElement>("[data-ctrl-rfid]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const p = this.parts.find((x) => x.uid === btn.dataset.ctrlRfid);
        if (p) {
          p.state.pressed = !p.state.pressed;
          this.render();
          const msg =
            p.type === "rfid_rc522"
              ? p.state.pressed ? `RFID Card Tapped (${p.state.text || "DE:AD:BE:EF"})` : "RFID Card Removed"
              : p.type === "hall_a3144"
              ? p.state.pressed ? "Hall Sensor: Magnet Applied" : "Hall Sensor: Idle"
              : p.type === "flame_ir"
              ? p.state.pressed ? "IR Flame Sensor: FLAME ALARM!" : "IR Flame Sensor: Clear"
              : p.type === "esp_cam"
              ? p.state.pressed ? "ESP32-CAM: Flash LED & Capture ON" : "ESP32-CAM: Standby"
              : `${p.label}: ${p.state.pressed ? "ON" : "OFF"}`;
          this.onToast(msg, p.state.pressed ? "ok" : "info");
        }
      });
    });
    this.root.querySelectorAll<HTMLButtonElement>("[data-ctrl-key]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const uid = btn.dataset.ctrlKeyUid;
        const k = btn.dataset.ctrlKey || "";
        const p = this.parts.find((x) => x.uid === uid);
        if (!p) return;
        if (k === "CLR") {
          p.state.text = "";
          p.state.lastKey = "";
        } else {
          p.state.lastKey = k;
          p.state.text = `${p.state.text || ""}${k}`.slice(-8);
        }
        this.render();
      });
    });

    const svg = this.root.querySelector("#wb-svg") as SVGSVGElement | null;
    if (svg) this.bindSvgEvents(svg);
  }

  private bindSvgEvents(svg: SVGSVGElement) {
    const toSvg = (e: MouseEvent) => {
      const rect = svg.getBoundingClientRect();
      const rw = Math.max(1, rect.width);
      const rh = Math.max(1, rect.height);
      return {
        x: this.panX + ((e.clientX - rect.left) / rw) * (960 / this.zoom),
        y: this.panY + ((e.clientY - rect.top) / rh) * (460 / this.zoom),
      };
    };

    // Delegated hover for multimeter readout, net tracer & wire hints
    svg.onmouseover = (e) => {
      const target = e.target as Element | null;
      const pinEl = target?.closest?.(".wb-pin") as HTMLElement | null;
      if (pinEl) {
        const uid = pinEl.dataset.uid || "";
        const pinId = pinEl.dataset.pin || "";
        const net = traceConnectedNet(this.wires, uid, pinId);
        this.highlightedNet = net.wireIds.size > 0 ? net : null;
        const wiresLayer = svg.querySelector("#wb-wires-layer");
        if (wiresLayer) wiresLayer.innerHTML = this.renderWiresSvg();
        const netNote = net.wireIds.size > 0 ? ` · NET (${net.nodeCount} nodes)` : "";
        this.hoveredPinInfo = `${pinEl.dataset.info || "Pin"}${netNote}`;
        const mm = this.root.querySelector("#wb-multimeter");
        if (mm) mm.textContent = this.hoveredPinInfo;
        return;
      }
      const wireEl = target?.closest?.(".wb-wire-group") as HTMLElement | null;
      if (wireEl) {
        const w = this.wires.find((x) => x.id === wireEl.dataset.wireId);
        if (w) {
          this.highlightedNet = traceConnectedNet(this.wires, w.fromUid, w.fromPin);
          const wiresLayer = svg.querySelector("#wb-wires-layer");
          if (wiresLayer) wiresLayer.innerHTML = this.renderWiresSvg();
        }
        this.hoveredPinInfo = wireEl.dataset.wireInfo || "Wire · Click to select or delete";
        const mm = this.root.querySelector("#wb-multimeter");
        if (mm) mm.textContent = this.hoveredPinInfo;
        return;
      }
      if (this.highlightedNet) {
        this.highlightedNet = null;
        const wiresLayer = svg.querySelector("#wb-wires-layer");
        if (wiresLayer) wiresLayer.innerHTML = this.renderWiresSvg();
      }
    };
    svg.onmouseleave = () => {
      if (this.highlightedNet) {
        this.highlightedNet = null;
        const wiresLayer = svg.querySelector("#wb-wires-layer");
        if (wiresLayer) wiresLayer.innerHTML = this.renderWiresSvg();
      }
    };

    svg.oncontextmenu = (e) => {
      const partEl = (e.target as Element | null)?.closest?.(".wb-part") as HTMLElement | null;
      if (!partEl) {
        if (this.ctxMenu) { this.ctxMenu = null; this.render(); }
        return;
      }
      const uid = partEl.dataset.partUid || "";
      if (!uid || uid === "mcu-board") return;
      e.preventDefault();
      e.stopPropagation();
      const wrap = this.root.querySelector(".wb-canvas-wrap") as HTMLElement | null;
      const rect = wrap?.getBoundingClientRect() || svg.getBoundingClientRect();
      this.selectedUid = uid;
      this.selectedWireId = null;
      this.inspectorTab = "inspect";
      this.ctxMenu = {
        uid,
        x: Math.max(8, Math.min(rect.width - 178, e.clientX - rect.left)),
        y: Math.max(8, Math.min(rect.height - 170, e.clientY - rect.top)),
      };
      this.render();
    };

    svg.ondblclick = (e) => {
      const target = e.target as Element | null;
      const noteEl = target?.closest?.(".wb-note") as HTMLElement | null;
      if (noteEl && !target?.closest?.(".wb-note-del")) {
        e.stopPropagation();
        const note = this.notes.find((n) => n.id === noteEl.dataset.noteId);
        if (note) {
          const next = window.prompt("Edit schematic note:", note.text);
          if (next && next.trim()) {
            note.text = next.trim().slice(0, 64);
            this.render();
          }
        }
        return;
      }
      const partEl = target?.closest?.(".wb-part") as HTMLElement | null;
      if (!partEl) return;
      const p = this.parts.find((x) => x.uid === partEl.dataset.partUid);
      if (!p) return;
      if (p.type === "switch") {
        p.state.toggled = !p.state.toggled;
        this.render();
        this.onToast(`${p.label}: ${p.state.toggled ? "ON" : "OFF"}`, "info");
      } else if (
        p.type === "button" ||
        p.type === "pir" ||
        p.type === "rfid_rc522" ||
        p.type === "hall_a3144" ||
        p.type === "flame_ir" ||
        p.type === "esp_cam"
      ) {
        p.state.pressed = !p.state.pressed;
        this.render();
        this.onToast(
          p.type === "rfid_rc522"
            ? p.state.pressed ? `RFID Tag Scanned (${p.state.text || "DE:AD:BE:EF"})` : "RFID Tag Removed"
            : p.type === "hall_a3144"
            ? p.state.pressed ? "Hall Sensor: Magnet Applied" : "Hall Sensor: Idle"
            : p.type === "flame_ir"
            ? p.state.pressed ? "IR Flame Sensor: FLAME ALARM!" : "IR Flame Sensor: Clear"
            : p.type === "esp_cam"
            ? p.state.pressed ? "ESP32-CAM: Flash & Capture ON" : "ESP32-CAM: Standby"
            : `${p.label}: ${p.state.pressed ? "ACTIVE" : "IDLE"}`,
          p.state.pressed ? "ok" : "info"
        );
      }
    };

    svg.onmousedown = (e) => {
      if ((this.ctxMenu || this.showExportMenu) && e.button === 0) {
        this.ctxMenu = null;
        this.showExportMenu = false;
        this.render();
      }
      const target = e.target as Element | null;
      const noteDelEl = target?.closest?.(".wb-note-del") as HTMLElement | null;
      if (noteDelEl) {
        e.stopPropagation();
        const noteId = noteDelEl.dataset.noteDel;
        this.notes = this.notes.filter((n) => n.id !== noteId);
        this.render();
        this.onToast("Removed schematic note", "info");
        return;
      }
      const noteEl = target?.closest?.(".wb-note") as HTMLElement | null;
      if (noteEl) {
        e.stopPropagation();
        const note = this.notes.find((n) => n.id === noteEl.dataset.noteId);
        if (note) {
          const pt = toSvg(e);
          this.draggingNote = { id: note.id, offX: pt.x - note.x, offY: pt.y - note.y };
        }
        return;
      }
      const btnEl = target?.closest?.(".wb-interactive-btn") as HTMLElement | null;
      if (btnEl) {
        e.stopPropagation();
        const p = this.parts.find((x) => x.uid === btnEl.dataset.partBtn);
        if (p) { p.state.pressed = true; this.updateLiveVisuals(); }
        return;
      }
      if (target?.closest?.(".wb-pin") || target?.closest?.(".wb-wire-group") || target?.closest?.(".wb-interactive-sw")) {
        return;
      }
      const partEl = target?.closest?.(".wb-part") as HTMLElement | null;
      if (partEl) {
        e.stopPropagation();
        const uid = partEl.dataset.partUid || "";
        const part = this.parts.find((p) => p.uid === uid);
        if (!part) return;
        const pt = toSvg(e);
        if (e.shiftKey && uid !== "mcu-board") {
          if (this.selectedUids.has(uid)) this.selectedUids.delete(uid);
          else this.selectedUids.add(uid);
          this.selectedUid = this.selectedUids.size === 1 ? Array.from(this.selectedUids)[0] : uid;
          this.selectedWireId = null;
          this.inspectorTab = "inspect";
          this.render();
          return;
        }
        if (this.selectedUids.has(uid) && this.selectedUids.size >= 2) {
          this.pushUndo();
          const items = Array.from(this.selectedUids)
            .map((id) => this.parts.find((p) => p.uid === id))
            .filter((p): p is WorkbenchPart => !!p)
            .map((p) => ({ uid: p.uid, origX: p.x, origY: p.y }));
          this.draggingGroup = { items, startX: pt.x, startY: pt.y };
          return;
        }
        this.selectedUid = uid;
        this.selectedUids = uid === "mcu-board" ? new Set() : new Set([uid]);
        this.selectedWireId = null;
        this.inspectorTab = "inspect";
        this.draggingPart = { uid, offX: pt.x - part.x, offY: pt.y - part.y };
        return;
      }
      if (e.button === 0 && !this.draggingPart && !this.pendingWire) {
        if (e.shiftKey) {
          const pt = toSvg(e);
          this.marquee = { x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y };
        } else {
          this.panningCanvas = { startX: e.clientX, startY: e.clientY, origPanX: this.panX, origPanY: this.panY };
        }
      }
    };

    svg.onmousemove = (e) => {
      if (this.panningCanvas) {
        const rect = svg.getBoundingClientRect();
        const rw = Math.max(1, rect.width);
        const rh = Math.max(1, rect.height);
        const dx = ((e.clientX - this.panningCanvas.startX) / rw) * (960 / this.zoom);
        const dy = ((e.clientY - this.panningCanvas.startY) / rh) * (460 / this.zoom);
        this.panX = this.panningCanvas.origPanX - dx;
        this.panY = this.panningCanvas.origPanY - dy;
        svg.setAttribute("viewBox", `${this.panX} ${this.panY} ${960 / this.zoom} ${460 / this.zoom}`);
        return;
      }
      const pt = toSvg(e);
      if (this.marquee) {
        this.marquee.x1 = pt.x;
        this.marquee.y1 = pt.y;
        const pendingLayer = this.root.querySelector("#wb-pending-layer");
        if (pendingLayer) pendingLayer.innerHTML = this.renderPendingWireSvg();
        return;
      }
      if (this.draggingNote) {
        const note = this.notes.find((n) => n.id === this.draggingNote!.id);
        if (note) {
          let nx = pt.x - this.draggingNote.offX;
          let ny = pt.y - this.draggingNote.offY;
          if (this.snapGrid) {
            nx = Math.round(nx / 12) * 12;
            ny = Math.round(ny / 12) * 12;
          }
          note.x = nx;
          note.y = ny;
          const noteEl = svg.querySelector<SVGGElement>(`.wb-note[data-note-id="${CSS.escape(note.id)}"]`);
          if (noteEl) noteEl.setAttribute("transform", `translate(${note.x},${note.y})`);
        }
        return;
      }
      if (this.draggingGroup) {
        const dx = pt.x - this.draggingGroup.startX;
        const dy = pt.y - this.draggingGroup.startY;
        for (const it of this.draggingGroup.items) {
          const part = this.parts.find((p) => p.uid === it.uid);
          if (!part) continue;
          let nx = it.origX + dx;
          let ny = it.origY + dy;
          if (this.snapGrid) {
            nx = Math.round(nx / 12) * 12;
            ny = Math.round(ny / 12) * 12;
          }
          part.x = nx;
          part.y = ny;
          this.updateDraggedPartDom(part);
        }
        return;
      }
      if (this.draggingPart) {
        const part = this.parts.find((p) => p.uid === this.draggingPart!.uid);
        if (part) {
          let nx = pt.x - this.draggingPart.offX;
          let ny = pt.y - this.draggingPart.offY;
          if (this.snapGrid) {
            nx = Math.round(nx / 12) * 12;
            ny = Math.round(ny / 12) * 12;
          }
          part.x = nx;
          part.y = ny;
          this.updateDraggedPartDom(part);
        }
      } else if (this.pendingWire) {
        this.mousePos = pt;
        const pendingLayer = this.root.querySelector("#wb-pending-layer");
        if (pendingLayer) pendingLayer.innerHTML = this.renderPendingWireSvg();
      }
    };

    svg.onmouseup = () => {
      let releasedBtn = false;
      for (const p of this.parts) {
        if ((p.type === "button" || p.type === "pir") && p.state.pressed) {
          p.state.pressed = false;
          releasedBtn = true;
        }
      }
      if (this.marquee) {
        const minX = Math.min(this.marquee.x0, this.marquee.x1);
        const maxX = Math.max(this.marquee.x0, this.marquee.x1);
        const minY = Math.min(this.marquee.y0, this.marquee.y1);
        const maxY = Math.max(this.marquee.y0, this.marquee.y1);
        const picked = new Set<string>();
        for (const p of this.parts) {
          if (p.uid === "mcu-board") continue;
          if (p.x + p.w >= minX && p.x <= maxX && p.y + p.h >= minY && p.y <= maxY) {
            picked.add(p.uid);
          }
        }
        this.marquee = null;
        this.selectedUids = picked;
        this.selectedUid = picked.size > 0 ? Array.from(picked)[0] : null;
        this.selectedWireId = null;
        if (picked.size > 0) this.inspectorTab = "inspect";
        this.render();
        return;
      }
      const wasDragging = !!this.draggingPart || !!this.draggingGroup || !!this.draggingNote;
      const wasPanning = !!this.panningCanvas;
      this.draggingPart = null;
      this.draggingGroup = null;
      this.draggingNote = null;
      this.panningCanvas = null;
      if (wasDragging || wasPanning) this.render();
      else if (releasedBtn) this.updateLiveVisuals();
    };

    svg.onwheel = (e) => {
      e.preventDefault();
      const rect = svg.getBoundingClientRect();
      const rw = Math.max(1, rect.width);
      const rh = Math.max(1, rect.height);
      const fracX = (e.clientX - rect.left) / rw;
      const fracY = (e.clientY - rect.top) / rh;
      const oldW = 960 / this.zoom;
      const oldH = 460 / this.zoom;
      const cursorSvgX = this.panX + fracX * oldW;
      const cursorSvgY = this.panY + fracY * oldH;

      const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
      const nextZoom = Math.max(0.5, Math.min(2.2, this.zoom * factor));
      const newW = 960 / nextZoom;
      const newH = 460 / nextZoom;
      this.zoom = nextZoom;
      this.panX = cursorSvgX - fracX * newW;
      this.panY = cursorSvgY - fracY * newH;
      svg.setAttribute("viewBox", `${this.panX} ${this.panY} ${newW} ${newH}`);
      const zoomLbl = this.root.querySelector("#wb-zoom-lbl");
      if (zoomLbl) zoomLbl.textContent = `${Math.round(this.zoom * 100)}%`;
    };

    svg.onclick = (e) => {
      const target = e.target as Element | null;
      const pinEl = target?.closest?.(".wb-pin") as HTMLElement | null;
      if (pinEl) {
        e.stopPropagation();
        this.selectedWireId = null;
        const uid = pinEl.dataset.uid || "";
        const pinId = pinEl.dataset.pin || "";
        if (this.probeMode) {
          if (!this.probePinA) {
            this.probePinA = { uid, pin: pinId };
            this.hoveredPinInfo = `PROBE A locked on ${pinEl.dataset.info || pinId} — click Pin B to measure dV & Continuity`;
            const mm = this.root.querySelector("#wb-multimeter");
            if (mm) mm.textContent = this.hoveredPinInfo;
          } else {
            const res = measureDifferentialProbe(this.parts, this.wires, this.probePinA, { uid, pin: pinId }, this.running, this.faultMode);
            this.hoveredPinInfo = res.summary;
            this.probePinA = null;
            const mm = this.root.querySelector("#wb-multimeter");
            if (mm) mm.textContent = res.summary;
            this.onToast(res.summary, res.continuous ? "ok" : "info");
          }
          return;
        }
        const pos = this.getPinWorldPos(uid, pinId);
        if (!pos) return;
        if (!this.pendingWire) {
          this.pendingWire = { uid, pinId, x: pos.x, y: pos.y };
          this.mousePos = { ...pos };
          const pendingLayer = this.root.querySelector("#wb-pending-layer");
          if (pendingLayer) pendingLayer.innerHTML = this.renderPendingWireSvg();
        } else {
          this.pushUndo();
          this.connect(this.pendingWire.uid, this.pendingWire.pinId, uid, pinId);
          this.pendingWire = null;
          this.render();
        }
        return;
      }
      const wireEl = target?.closest?.(".wb-wire-group") as HTMLElement | null;
      if (wireEl && !this.pendingWire) {
        e.stopPropagation();
        const id = wireEl.dataset.wireId || "";
        if (!id) return;
        if (this.selectedWireId === id) {
          this.deleteWire(id);
        } else {
          this.selectedWireId = id;
          this.selectedUid = null;
          this.inspectorTab = "inspect";
          this.render();
        }
        return;
      }
      const swEl = target?.closest?.(".wb-interactive-sw") as HTMLElement | null;
      if (swEl) {
        e.stopPropagation();
        const p = this.parts.find((x) => x.uid === swEl.dataset.partSw);
        if (p) { p.state.toggled = !p.state.toggled; this.render(); }
        return;
      }
      if (this.pendingWire) {
        this.pendingWire = null;
        const pendingLayer = this.root.querySelector("#wb-pending-layer");
        if (pendingLayer) pendingLayer.innerHTML = "";
        return;
      }
      if (!target?.closest?.(".wb-part") && this.selectedWireId) {
        this.selectedWireId = null;
        this.render();
      }
    };
  }
}
