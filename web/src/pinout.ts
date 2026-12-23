/**
 * ASTRO 3D Pins Pro Workstation — Obsidian Glass 5-Tab Hardware Pinout Studio
 * Zero emojis — crisp SVG icons & unified Obsidian Glass workstation aesthetic.
 */

import { Board3DViewer } from "./board3d";
import {
  AutoPeripheralPreset,
  BOARD_FIELD_ERRATA,
  BRINGUP_CHECKLIST,
  BoardFieldIssue,
  BoardPinout,
  PINOUT_BOARDS,
  Pin3DOverlayState,
  PinAssignment,
  PinInfo,
  PinMigrationResult,
  PinNeedId,
  PinRole,
  ROBOTICS_PIN_TEMPLATES,
  SketchPinAuditResult,
  analyzePowerAndLevelShifting,
  analyzeTimerAndBusResources,
  applyRoboticsPinTemplate,
  autoAssignPeripheral,
  compareBoards,
  computeBusArcsForBoard,
  findBestPinsForNeed,
  generatePinPlanCsv,
  generatePinPlanHeader,
  generatePinPlanJson,
  generatePinPlanMarkdown,
  generatePrintablePinoutSvg,
  getBoardPinList,
  getPinDefineSnippet,
  migratePinPlan,
  parsePinPlanJson,
  scanSketchPinUsage,
  validatePinPlan,
} from "./pinout_intel";

export { BOARD_FIELD_ERRATA, PINOUT_BOARDS };
export type { BoardFieldIssue, BoardPinout, PinAssignment, PinInfo };

export type Pin3DTab = "explorer" | "audit" | "planner" | "compare" | "errata";
export type Pin3DOverlayMode = "filter" | "sketch" | "planner" | "advisor";
export type PinExportFormat = "cpp" | "markdown" | "csv" | "json" | "svg";

export interface PinoutExplorerCallbacks {
  getSketchCode?: () => string;
  onInsertFix?: (title: string, code: string) => void;
  onInsertCode?: (code: string, label?: string) => void;
  onBoardChange?: (boardId: string) => void;
  showToast?: (msg: string, type?: "info" | "ok" | "err") => void;
}

const LS_PLAN_PREFIX = "astro_pin_plan_v1_";
const LS_BRINGUP_PREFIX = "astro_bringup_";

const SVG = {
  chip: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><line x1="9" y1="1" x2="9" y2="4"/><line x1="15" y1="1" x2="15" y2="4"/><line x1="9" y1="20" x2="9" y2="23"/><line x1="15" y1="20" x2="15" y2="23"/><line x1="20" y1="9" x2="23" y2="9"/><line x1="20" y1="14" x2="23" y2="14"/><line x1="1" y1="9" x2="4" y2="9"/><line x1="1" y1="14" x2="4" y2="14"/></svg>`,
  search: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>`,
  copy: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`,
  code: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>`,
  download: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`,
  upload: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>`,
  warn: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
  check: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`,
  trash: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>`,
  plus: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
  cube: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>`,
  refresh: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>`,
};

const PIN_ROLES: PinRole[] = [
  "GPIO_OUT",
  "GPIO_IN",
  "PWM",
  "ADC",
  "I2C_SDA",
  "I2C_SCL",
  "SPI_MOSI",
  "SPI_MISO",
  "SPI_SCK",
  "SPI_CS",
  "UART_TX",
  "UART_RX",
  "CAN_TX",
  "CAN_RX",
  "SERVO",
  "ENCODER",
];

function esc(s: string): string {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function saveJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* ignore */
  }
}

export class PinoutExplorer {
  private root: HTMLElement;
  private cb: PinoutExplorerCallbacks;
  private activeTab: Pin3DTab = "explorer";
  private activeBoard = "esp32";
  private compareBoardB = "esp32s3";
  private migrateTargetBoard = "esp32s3";
  private migrationPreview: PinMigrationResult | null = null;
  private activeFilter = "ALL";
  private activeAdvisorNeed: PinNeedId | null = null;
  private pinSearch = "";
  private overlayMode: Pin3DOverlayMode = "sketch";
  private xrayMode = false;
  private explodeMode = false;
  private showBusArcs = true;
  private signalPulse = true;
  private autoRotate = true;

  private selectedPin: PinInfo | null = null;
  private selectedSide: "left" | "right" | null = null;
  private selectedIdx = -1;
  private viewer3d: Board3DViewer | null = null;

  private exportFormat: PinExportFormat = "cpp";
  private importJsonText = "";
  private planCache = new Map<string, PinAssignment[]>();

  constructor(
    root: HTMLElement,
    cbOrInsertFix?: PinoutExplorerCallbacks | ((title: string, code: string) => void),
  ) {
    this.root = root;
    if (typeof cbOrInsertFix === "function") {
      this.cb = { onInsertFix: cbOrInsertFix };
    } else {
      this.cb = cbOrInsertFix || {};
    }
    this.render();
  }

  public resize() {
    this.viewer3d?.resize();
  }

  public dispose() {
    this.viewer3d?.dispose();
    this.viewer3d = null;
  }

  public refresh() {
    this.render();
  }

  public setBoard(boardId: string) {
    if (PINOUT_BOARDS[boardId]) {
      this.activeBoard = boardId;
      if (this.compareBoardB === boardId) {
        this.compareBoardB = boardId === "esp32" ? "esp32s3" : "esp32";
      }
      if (this.migrateTargetBoard === boardId) {
        this.migrateTargetBoard = boardId === "esp32" ? "esp32s3" : "esp32";
      }
      this.migrationPreview = null;
      this.selectedPin = null;
      this.selectedSide = null;
      this.selectedIdx = -1;
      this.render();
    }
  }

  private getBoard(): BoardPinout {
    return PINOUT_BOARDS[this.activeBoard] || PINOUT_BOARDS.esp32;
  }

  private getPlan(boardId = this.activeBoard): PinAssignment[] {
    if (!this.planCache.has(boardId)) {
      const stored = loadJson<PinAssignment[]>(`${LS_PLAN_PREFIX}${boardId}`, []);
      this.planCache.set(boardId, Array.isArray(stored) ? stored : []);
    }
    return this.planCache.get(boardId)!;
  }

  private savePlan(boardId: string, list: PinAssignment[]) {
    this.planCache.set(boardId, list);
    saveJson(`${LS_PLAN_PREFIX}${boardId}`, list);
  }

  private getAudit(): SketchPinAuditResult {
    const code = this.cb.getSketchCode ? this.cb.getSketchCode() : "";
    return scanSketchPinUsage(code, this.activeBoard);
  }

  private toast(msg: string, type: "info" | "ok" | "err" = "info") {
    this.cb.showToast?.(msg, type);
  }

  private copyText(text: string, label: string) {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(
        () => this.toast(`Copied ${label} to clipboard`, "ok"),
        () => this.toast(`Failed to copy ${label}`, "err"),
      );
    }
  }

  private downloadFile(filename: string, content: string, mime = "text/plain") {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    this.toast(`Downloaded ${filename}`, "ok");
  }

  private matchesFilter(pin: PinInfo): boolean {
    const q = this.pinSearch.trim().toLowerCase();
    if (q) {
      const hay = `${pin.label} ${pin.gpio} ${pin.tags.join(" ")} ${pin.note} ${pin.timerChannel || ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (this.activeFilter === "ALL") return true;
    if (this.activeFilter === "WARN") return !!pin.warn || pin.bootState === "STRAPPING" || pin.bootState === "INPUT_ONLY";
    if (this.activeFilter === "SAFE") return pin.bootState === "SAFE";
    return pin.tags.includes(this.activeFilter as PinInfo["tags"][number]);
  }

  private compute3DOverlayStates(board: BoardPinout, audit: SketchPinAuditResult, plan: PinAssignment[]): Map<string, Pin3DOverlayState> {
    const map = new Map<string, Pin3DOverlayState>();
    const all = getBoardPinList(board);

    if (this.overlayMode === "advisor" && this.activeAdvisorNeed) {
      const res = findBestPinsForNeed(board.id, this.activeAdvisorNeed);
      const hitKeys = new Set(res.matches.map((m) => `${m.side}:${m.index}`));
      for (const item of all) {
        const key = `${item.side}:${item.index}`;
        map.set(key, hitKeys.has(key) ? "filter" : "dim");
      }
      return map;
    }

    if (this.overlayMode === "filter") {
      const hasFilter = this.activeFilter !== "ALL" || this.pinSearch.trim().length > 0;
      for (const item of all) {
        const key = `${item.side}:${item.index}`;
        if (!hasFilter) {
          map.set(key, "normal");
        } else {
          map.set(key, this.matchesFilter(item.pin) ? "filter" : "dim");
        }
      }
      return map;
    }

    if (this.overlayMode === "sketch") {
      const conflictKeys = new Set(
        audit.issues.filter((i) => i.side && i.index >= 0).map((i) => `${i.side}:${i.index}`),
      );
      const usedKeys = new Set(
        audit.usedPins.filter((u) => u.matchedSide && u.matchedIndex >= 0).map((u) => `${u.matchedSide}:${u.matchedIndex}`),
      );
      for (const item of all) {
        const key = `${item.side}:${item.index}`;
        if (conflictKeys.has(key)) map.set(key, "conflict");
        else if (usedKeys.has(key)) map.set(key, "used");
        else if (!this.matchesFilter(item.pin)) map.set(key, "dim");
        else map.set(key, "normal");
      }
      return map;
    }

    // planner mode
    const planIssues = validatePinPlan(board.id, plan);
    const conflictKeys = new Set(
      planIssues.filter((i) => i.side && i.index >= 0).map((i) => `${i.side}:${i.index}`),
    );
    const plannedKeys = new Set(plan.map((p) => `${p.side}:${p.index}`));
    for (const item of all) {
      const key = `${item.side}:${item.index}`;
      if (conflictKeys.has(key)) map.set(key, "conflict");
      else if (plannedKeys.has(key)) map.set(key, "planned");
      else if (!this.matchesFilter(item.pin)) map.set(key, "dim");
      else map.set(key, "normal");
    }
    return map;
  }

  private renderInspectorHtml(
    board: BoardPinout,
    pin: PinInfo | null,
    side: "left" | "right" | null,
    idx: number,
    audit: SketchPinAuditResult,
    plan: PinAssignment[],
    isHover = false,
  ): string {
    if (!pin) {
      return `
        <div class="pin3d-inspector-empty">
          ${SVG.cube}
          <span>Drag the 3D PCB to orbit 360 deg, use camera presets above, or hover/click any header pin to inspect electrical limits, live sketch references, and generate #define macros.</span>
        </div>
      `;
    }

    const railLabel = pin.voltageLogic || (pin.tags.includes("PWR") ? pin.gpio : board.specs.logicVoltage);
    const maxMa = pin.maxCurrentMa !== undefined ? `${pin.maxCurrentMa} mA max` : "Power / Ref";
    const bootLabel = pin.bootState || "SAFE";
    const caps = pin.tags.filter((t) => t !== "WARN");
    const sketchRef = side ? audit.usedPins.find((u) => u.matchedSide === side && u.matchedIndex === idx) : null;
    const planEntry = side ? plan.find((p) => p.side === side && p.index === idx) : null;
    const defineCode = getPinDefineSnippet(board.id, pin, planEntry?.signalName);

    return `
      <div class="pin3d-inspector-card">
        <div class="pin3d-insp-head">
          <div class="pin3d-insp-id">
            <strong>${esc(pin.label)}</strong>
            <span class="pin3d-insp-gpio">${esc(pin.gpio)}</span>
            ${pin.gpioNum !== null ? `<span class="pin3d-chip-pill">ID ${pin.gpioNum}</span>` : ""}
            <span class="pin-tag tag-pwr">${esc(railLabel)}</span>
            ${caps.map((t) => `<span class="pin-tag tag-${t.toLowerCase()}">${esc(t)}</span>`).join("")}
            ${bootLabel === "INPUT_ONLY" ? `<span class="pin-tag tag-warn">INPUT-ONLY</span>` : ""}
            ${bootLabel === "STRAPPING" ? `<span class="pin-tag tag-warn">STRAPPING / BOOT</span>` : ""}
            ${bootLabel === "USB_UART" ? `<span class="pin-tag tag-warn">USB / SERIAL0</span>` : ""}
          </div>
          <div class="pin3d-insp-status">
            ${isHover ? `<span class="pin3d-preview-badge">HOVER PREVIEW · CLICK TO LOCK</span>` : `<span class="pin3d-locked-badge">LOCKED PIN</span>`}
          </div>
        </div>

        <p class="pin3d-insp-note">${esc(pin.note)}</p>

        <div class="pin3d-insp-metrics">
          <div class="pin3d-mini-stat"><span>CURRENT LIMIT</span><strong>${esc(maxMa)}</strong></div>
          <div class="pin3d-mini-stat"><span>BOOT SAFETY</span><strong class="${bootLabel === "SAFE" || bootLabel === "POWER" ? "ok" : "warn"}">${esc(bootLabel)}</strong></div>
          <div class="pin3d-mini-stat"><span>TIMER / BUS</span><strong>${esc(pin.timerChannel || "Standard GPIO")}</strong></div>
          <div class="pin3d-mini-stat"><span>ADC GROUP</span><strong>${esc(pin.adcGroup || "None")}</strong></div>
          <div class="pin3d-mini-stat"><span>SKETCH STATUS</span><strong class="${sketchRef ? "ok" : ""}">${sketchRef ? `${sketchRef.usages.length} ref(s) in code` : "Unused in sketch"}</strong></div>
          <div class="pin3d-mini-stat"><span>PLANNER</span><strong class="${planEntry ? "cyan" : ""}">${planEntry ? `${esc(planEntry.signalName)} (${esc(planEntry.role)})` : "Unassigned"}</strong></div>
        </div>

        <div class="pin3d-insp-code-row">
          <code class="pin3d-code-preview">${esc(defineCode)}</code>
          <div class="pin3d-insp-actions">
            <button class="btn btn-subtle pin3d-btn-sm" data-insp-copy-def="${esc(defineCode)}">${SVG.copy} COPY #DEFINE</button>
            <button class="btn btn-primary pin3d-btn-sm" data-insp-insert-def="${esc(defineCode)}">${SVG.code} + INSERT #DEFINE</button>
            ${
              pin.bootState !== "POWER" && side !== null
                ? `<button class="btn btn-subtle pin3d-btn-sm" data-insp-assign="${side}:${idx}">${SVG.plus} ${planEntry ? "EDIT IN PLANNER" : "ASSIGN TO PLANNER"}</button>`
                : ""
            }
          </div>
        </div>
      </div>
    `;
  }

  private updateInspectorInPlace(board: BoardPinout, pin: PinInfo | null, side: "left" | "right" | null, idx: number, isHover = false) {
    const host = this.root.querySelector("#pin-inspector-host");
    if (!host) return;
    const audit = this.getAudit();
    const plan = this.getPlan();
    host.innerHTML = this.renderInspectorHtml(board, pin, side, idx, audit, plan, isHover);
    this.bindInspectorActions(host);
  }

  private bindInspectorActions(scope: Element) {
    scope.querySelector<HTMLButtonElement>("[data-insp-copy-def]")?.addEventListener("click", (e) => {
      const code = (e.currentTarget as HTMLElement).dataset.inspCopyDef || "";
      this.copyText(code, "#define macro");
    });
    scope.querySelector<HTMLButtonElement>("[data-insp-insert-def]")?.addEventListener("click", (e) => {
      const code = (e.currentTarget as HTMLElement).dataset.inspInsertDef || "";
      if (this.cb.onInsertCode) {
        this.cb.onInsertCode(code, "Pin #define");
      } else if (this.cb.onInsertFix) {
        this.cb.onInsertFix("Pin Macro", code);
      }
    });
    scope.querySelector<HTMLButtonElement>("[data-insp-assign]")?.addEventListener("click", (e) => {
      const raw = (e.currentTarget as HTMLElement).dataset.inspAssign || "";
      const [s, iStr] = raw.split(":");
      const side = s === "right" ? "right" : "left";
      const idx = parseInt(iStr || "-1", 10);
      this.quickAssignPin(side, idx);
    });
  }

  private quickAssignPin(side: "left" | "right", idx: number) {
    const board = this.getBoard();
    const pin = (side === "left" ? board.left : board.right)[idx];
    if (!pin || pin.bootState === "POWER") return;
    const plan = [...this.getPlan()];
    const exists = plan.some((p) => p.side === side && p.index === idx);
    if (!exists) {
      const defaultRole: PinRole = pin.tags.includes("I2C")
        ? "I2C_SDA"
        : pin.tags.includes("SPI")
          ? "SPI_MOSI"
          : pin.tags.includes("UART")
            ? "UART_TX"
            : pin.tags.includes("PWM")
              ? "PWM"
              : pin.tags.includes("ADC")
                ? "ADC"
                : "GPIO_OUT";
      plan.push({
        side,
        index: idx,
        pinLabel: pin.label,
        gpio: pin.gpio,
        gpioNum: pin.gpioNum,
        signalName: `PIN_${pin.label}`,
        role: defaultRole,
        notes: pin.note.slice(0, 60),
      });
      this.savePlan(board.id, plan);
      this.toast(`Assigned ${pin.label} to Pin Planner`, "ok");
    }
    this.activeTab = "planner";
    this.render();
  }

  private syncSelectedRowClasses(side: "left" | "right" | null, idx: number) {
    this.root.querySelectorAll<HTMLElement>("[data-pin]").forEach((el) => {
      const match = side !== null && el.dataset.side === side && Number(el.dataset.idx) === idx;
      el.classList.toggle("selected", match);
    });
  }

  private syncHoverRowClasses(side: "left" | "right" | null, idx: number) {
    this.root.querySelectorAll<HTMLElement>("[data-pin]").forEach((el) => {
      const match = side !== null && el.dataset.side === side && Number(el.dataset.idx) === idx;
      el.classList.toggle("pin3d-row-hover", match);
    });
  }

  private updateExplorerInPlace(board: BoardPinout, audit: SketchPinAuditResult, plan: PinAssignment[]) {
    const overlayStates = this.compute3DOverlayStates(board, audit, plan);
    this.viewer3d?.setPinStates(overlayStates);

    this.root.querySelectorAll<HTMLElement>("[data-pin]").forEach((el) => {
      const side = (el.dataset.side as "left" | "right") || "left";
      const idx = parseInt(el.dataset.idx || "-1", 10);
      const pin = (side === "left" ? board.left : board.right)[idx];
      if (!pin) return;
      const lit = this.matchesFilter(pin);
      const st = overlayStates.get(`${side}:${idx}`) || "normal";
      el.classList.toggle("lit", lit && st !== "dim");
      el.classList.toggle("dim", !lit || st === "dim");
      el.classList.toggle("pin3d-row-used", st === "used");
      el.classList.toggle("pin3d-row-planned", st === "planned");
      el.classList.toggle("pin3d-row-conflict", st === "conflict");
    });

    this.root.querySelectorAll<HTMLButtonElement>("[data-filter]").forEach((b) => {
      b.classList.toggle("active", b.dataset.filter === this.activeFilter);
    });
    this.root.querySelectorAll<HTMLButtonElement>("[data-overlay]").forEach((b) => {
      b.classList.toggle("active", b.dataset.overlay === this.overlayMode);
    });
    this.root.querySelectorAll<HTMLButtonElement>("[data-advisor-need]").forEach((b) => {
      b.classList.toggle("active", this.overlayMode === "advisor" && b.dataset.advisorNeed === this.activeAdvisorNeed);
    });

    const msgHost = this.root.querySelector<HTMLElement>("#pin3d-advisor-msg-host");
    if (msgHost) {
      if (this.activeAdvisorNeed && this.overlayMode === "advisor") {
        const res = findBestPinsForNeed(board.id, this.activeAdvisorNeed);
        msgHost.innerHTML = `<div class="pin3d-advisor-msg"><strong>${esc(res.title)}:</strong> ${esc(res.summary)}</div>`;
      } else {
        msgHost.innerHTML = "";
      }
    }
    const clearBtn = this.root.querySelector<HTMLButtonElement>("#btn-clear-advisor");
    if (clearBtn) {
      clearBtn.style.display = this.activeAdvisorNeed ? "" : "none";
    }
  }

  /* ---------- Tab Renderers ---------- */

  private renderExplorerTab(board: BoardPinout, audit: SketchPinAuditResult, plan: PinAssignment[]): string {
    const filters = ["ALL", "SAFE", "PWM", "ADC", "I2C", "SPI", "UART", "CAN", "WARN"];
    const overlayStates = this.compute3DOverlayStates(board, audit, plan);

    const renderPin = (pin: PinInfo, side: "left" | "right", idx: number) => {
      const lit = this.matchesFilter(pin);
      const key = `${side}:${idx}`;
      const st = overlayStates.get(key) || "normal";
      const cls = [
        "pin-row",
        side,
        lit ? "lit" : "dim",
        pin.warn ? "warn" : "",
        st === "used" ? "pin3d-row-used" : "",
        st === "planned" ? "pin3d-row-planned" : "",
        st === "conflict" ? "pin3d-row-conflict" : "",
        this.selectedSide === side && this.selectedIdx === idx ? "selected" : "",
      ]
        .filter(Boolean)
        .join(" ");

      const tagsHtml = pin.tags
        .map((t) => `<span class="pin-tag tag-${t.toLowerCase()}">${t}</span>`)
        .join("");

      return `
        <button class="${cls}" data-pin="${esc(pin.label)}" data-side="${side}" data-idx="${idx}">
          <span class="pin-tags">${tagsHtml}</span>
          <span class="pin-gpio">${esc(pin.gpio)}</span>
          <span class="pin-pad">${esc(pin.label)}</span>
        </button>
      `;
    };

    const advisorItems: Array<{ id: PinNeedId; label: string }> = [
      { id: "wifi_adc", label: "WIFI-SAFE ADC" },
      { id: "motor_pwm", label: "MOTOR PWM" },
      { id: "hw_i2c", label: "HW I2C" },
      { id: "irq_encoder", label: "IRQ ENCODER" },
      { id: "five_volt_ft", label: "5V TOLERANT" },
      { id: "hw_spi", label: "HW SPI" },
    ];
    const advisorResult = this.activeAdvisorNeed ? findBestPinsForNeed(board.id, this.activeAdvisorNeed) : null;

    return `
      <div class="pin3d-toolbar-row">
        <div class="pin3d-search-wrap">
          ${SVG.search}
          <input id="inp-pin3d-search" type="text" value="${esc(this.pinSearch)}" placeholder="Search pin, GPIO, I2C, SPI, ADC1, TIM1..." />
        </div>
        <div class="pin3d-filter-pills">
          ${filters
            .map(
              (f) => `<button class="pin3d-pill ${this.activeFilter === f ? "active" : ""}" data-filter="${f}">${f}</button>`,
            )
            .join("")}
        </div>
        <div class="pin3d-overlay-switch">
          <span class="pin3d-switch-label">3D OVERLAY</span>
          <button class="pin3d-pill ${this.overlayMode === "sketch" ? "active" : ""}" data-overlay="sketch">SKETCH LIVE</button>
          <button class="pin3d-pill ${this.overlayMode === "planner" ? "active" : ""}" data-overlay="planner">PLANNER</button>
          <button class="pin3d-pill ${this.overlayMode === "filter" ? "active" : ""}" data-overlay="filter">BUS FILTER</button>
        </div>
      </div>

      <div class="pin3d-advisor-bar">
        <span class="pin3d-switch-label">QUICK PIN ADVISOR</span>
        <div class="pin3d-filter-pills">
          ${advisorItems
            .map(
              (a) =>
                `<button class="pin3d-pill ${this.activeAdvisorNeed === a.id && this.overlayMode === "advisor" ? "active" : ""}" data-advisor-need="${a.id}">${a.label}</button>`,
            )
            .join("")}
          <button class="pin3d-pill" id="btn-clear-advisor" style="${this.activeAdvisorNeed ? '' : 'display:none'}">CLEAR</button>
        </div>
        <div id="pin3d-advisor-msg-host" style="width:100%">
          ${
            advisorResult && this.overlayMode === "advisor"
              ? `<div class="pin3d-advisor-msg"><strong>${esc(advisorResult.title)}:</strong> ${esc(advisorResult.summary)}</div>`
              : ""
          }
        </div>
      </div>

      <div class="pinout-stage pinout-stage-3d pin3d-stage-glass">
        <div class="pin-col">${board.left.map((p, i) => renderPin(p, "left", i)).join("")}</div>
        <div class="pcb-3d-wrap pin3d-viewport-wrap">
          <div class="pin3d-hud-top">
            <div class="pin3d-hud-group">
              <button class="pin3d-hud-btn" data-cam="iso">ISO</button>
              <button class="pin3d-hud-btn" data-cam="top">TOP</button>
              <button class="pin3d-hud-btn" data-cam="bottom">BTM</button>
              <button class="pin3d-hud-btn" data-cam="side">SIDE</button>
              <button class="pin3d-hud-btn" data-cam="front">USB</button>
            </div>
            <div class="pin3d-hud-group">
              <button class="pin3d-hud-btn ${this.autoRotate ? "active" : ""}" id="btn-pin3d-rot">ORBIT</button>
              <button class="pin3d-hud-btn ${this.xrayMode ? "active" : ""}" id="btn-pin3d-xray">X-RAY</button>
              <button class="pin3d-hud-btn ${this.explodeMode ? "active" : ""}" id="btn-pin3d-explode">EXPLODE</button>
              <button class="pin3d-hud-btn ${this.showBusArcs ? "active" : ""}" id="btn-pin3d-arcs">ARCS</button>
              <button class="pin3d-hud-btn ${this.signalPulse ? "active" : ""}" id="btn-pin3d-pulse">PULSE</button>
              <button class="pin3d-hud-btn" id="btn-pin3d-reset">RESET</button>
            </div>
          </div>
          <div id="pcb-3d-canvas" class="pcb-3d-canvas"></div>
          <div class="pin3d-legend-bar">
            <span><i class="dot dot-used"></i>Sketch Used</span>
            <span><i class="dot dot-planned"></i>Planned</span>
            <span><i class="dot dot-conflict"></i>Hazard / Conflict</span>
            <span><i class="dot dot-sel"></i>Selected</span>
          </div>
        </div>
        <div class="pin-col">${board.right.map((p, i) => renderPin(p, "right", i)).join("")}</div>
      </div>

      <div id="pin-inspector-host">
        ${this.renderInspectorHtml(board, this.selectedPin, this.selectedSide, this.selectedIdx, audit, plan, false)}
      </div>
    `;
  }

  private renderAuditTab(board: BoardPinout, audit: SketchPinAuditResult): string {
    const scoreClass = audit.healthScore >= 85 ? "ok" : audit.healthScore >= 60 ? "warn" : "crit";

    return `
      <div class="pin3d-audit-header">
        <div class="pin3d-health-card ${scoreClass}">
          <div class="pin3d-health-score">${audit.healthScore}<span>/100</span></div>
          <div>
            <strong>PIN SAFETY HEALTH SCORE (${esc(board.shortTitle)})</strong>
            <p class="mono-dim">${audit.usedPins.length} pins detected in active sketch · ${audit.issues.length} electrical/boot issue(s) · Wi-Fi active: ${audit.usesWifi ? "YES" : "NO"}</p>
          </div>
        </div>
        <div class="pin3d-audit-actions">
          <button class="btn btn-subtle" id="btn-pin3d-rescan">${SVG.refresh} RESCAN ACTIVE SKETCH</button>
          <button class="btn btn-primary" id="btn-pin3d-view-overlay">${SVG.cube} VIEW ON 3D PCB</button>
        </div>
      </div>

      <div class="pin3d-split-2">
        <div class="pin3d-glass-panel">
          <div class="pin3d-panel-head">
            <strong>DETECTED CONFLICTS &amp; ELECTRICAL HAZARDS (${audit.issues.length})</strong>
          </div>
          ${
            audit.issues.length === 0
              ? `<div class="pin3d-empty-ok">${SVG.check} Zero pin conflicts, strapping traps, or ADC2/Wi-Fi hazards detected in active sketch.</div>`
              : `<div class="pin3d-issue-list">
                  ${audit.issues
                    .map(
                      (iss) => `
                    <div class="pin3d-issue-card sev-${iss.severity}">
                      <div class="pin3d-issue-head">
                        <span class="errata-badge ${iss.severity === "info" ? "tip" : iss.severity}">${iss.severity.toUpperCase()}</span>
                        <strong>${esc(iss.title)}</strong>
                        ${iss.line ? `<span class="mono-dim">L${iss.line}</span>` : ""}
                        ${
                          iss.side && iss.index >= 0
                            ? `<button class="btn btn-subtle pin3d-btn-xs" data-jump-pin="${iss.side}:${iss.index}">LOCATE 3D</button>`
                            : ""
                        }
                      </div>
                      <div class="pin3d-issue-detail">${esc(iss.detail)}</div>
                      <div class="pin3d-issue-fix"><strong>Recommendation:</strong> ${esc(iss.recommendation)}</div>
                    </div>`,
                    )
                    .join("")}
                </div>`
          }
        </div>

        <div class="pin3d-glass-panel">
          <div class="pin3d-panel-head">
            <strong>ACTIVE SKETCH PIN MAP (${audit.usedPins.length})</strong>
          </div>
          ${
            audit.usedPins.length === 0
              ? `<div class="pin3d-empty-muted">No GPIO pin declarations or calls (pinMode, digitalWrite, analogRead, Wire.begin, ledcAttach) found in the active editor buffer.</div>`
              : `<div class="pin3d-table-wrap">
                  <table class="pin3d-table">
                    <thead>
                      <tr>
                        <th>PIN</th>
                        <th>GPIO</th>
                        <th>USAGES</th>
                        <th>SAFETY</th>
                        <th>ACTION</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${audit.usedPins
                        .map((u) => {
                          const boot = u.matchedPin?.bootState || "UNKNOWN";
                          const usageBadges = u.usages
                            .slice(0, 3)
                            .map((x) => `<span class="pin3d-usage-tag">${esc(x.kind)} L${x.line}</span>`)
                            .join("");
                          return `
                            <tr>
                              <td><strong>${esc(u.pinToken)}</strong></td>
                              <td class="mono-dim">${esc(u.matchedPin?.gpio || "Unmapped")}</td>
                              <td>${usageBadges}</td>
                              <td><span class="pin3d-boot-badge ${boot === "SAFE" ? "ok" : "warn"}">${esc(boot)}</span></td>
                              <td>
                                ${
                                  u.matchedSide && u.matchedIndex >= 0
                                    ? `<button class="btn btn-subtle pin3d-btn-xs" data-jump-pin="${u.matchedSide}:${u.matchedIndex}">3D</button>`
                                    : `<span class="mono-dim">-</span>`
                                }
                              </td>
                            </tr>
                          `;
                        })
                        .join("")}
                    </tbody>
                  </table>
                </div>`
          }
        </div>
      </div>

      ${(() => {
        const code = this.cb.getSketchCode ? this.cb.getSketchCode() : "";
        const plan = this.getPlan();
        const timers = analyzeTimerAndBusResources(board.id, code, plan);
        const pwr = analyzePowerAndLevelShifting(board.id, plan, audit.usedPins.length);
        return `
          <div class="pin3d-split-2">
            <div class="pin3d-glass-panel">
              <div class="pin3d-panel-head">
                <strong>HARDWARE TIMER / PWM SLICE &amp; BUS RESOURCE AUDIT (${timers.length})</strong>
              </div>
              ${
                timers.length === 0
                  ? `<div class="pin3d-empty-ok">${SVG.check} No AVR Timer1/Timer2, RP2040 PWM slice, STM32 USB/CAN, or PWM channel budget conflicts detected.</div>`
                  : `<div class="pin3d-issue-list">${timers
                      .map(
                        (t) => `
                      <div class="pin3d-issue-card sev-${t.severity}">
                        <div class="pin3d-issue-head">
                          <span class="errata-badge ${t.severity === "info" ? "tip" : t.severity}">${t.severity.toUpperCase()}</span>
                          <strong>${esc(t.title)}</strong>
                        </div>
                        <div class="pin3d-issue-detail">${esc(t.detail)}</div>
                      </div>`,
                      )
                      .join("")}</div>`
              }
            </div>

            <div class="pin3d-glass-panel">
              <div class="pin3d-panel-head">
                <strong>3.3V RAIL HEADROOM &amp; LOGIC LEVEL-SHIFTER ADVISOR</strong>
                <span class="pin3d-boot-badge ${pwr.status === "OK" ? "ok" : "warn"}">${pwr.estimatedGpioCurrentMa} / ${pwr.regulatorLimitMa} mA (${pwr.loadPercent}%)</span>
              </div>
              <div class="pin3d-rail-meter">
                <div class="pin3d-rail-fill ${pwr.status.toLowerCase()}" style="width:${Math.min(100, pwr.loadPercent)}%"></div>
              </div>
              <p class="pin3d-issue-detail">${esc(pwr.levelShifterAdvice)}</p>
            </div>
          </div>
        `;
      })()}
    `;
  }

  private renderPlannerTab(board: BoardPinout, plan: PinAssignment[]): string {
    const planIssues = validatePinPlan(board.id, plan);
    const allPins = getBoardPinList(board).filter((p) => p.pin.bootState !== "POWER");
    const exportOutput =
      this.exportFormat === "cpp"
        ? generatePinPlanHeader(board.id, plan)
        : this.exportFormat === "markdown"
          ? generatePinPlanMarkdown(board.id, plan)
          : this.exportFormat === "csv"
            ? generatePinPlanCsv(board.id, plan)
            : this.exportFormat === "svg"
              ? generatePrintablePinoutSvg(board.id, plan)
              : generatePinPlanJson(board.id, plan);

    return `
      <div class="pin3d-planner-bar">
        <div class="pin3d-auto-group">
          <span class="pin3d-switch-label">AUTO-ALLOCATE SAFE BUS</span>
          <button class="btn btn-subtle pin3d-btn-sm" data-auto-preset="I2C">${SVG.plus} I2C BUS</button>
          <button class="btn btn-subtle pin3d-btn-sm" data-auto-preset="SPI">${SVG.plus} SPI BUS</button>
          <button class="btn btn-subtle pin3d-btn-sm" data-auto-preset="UART">${SVG.plus} AUX UART</button>
          <button class="btn btn-subtle pin3d-btn-sm" data-auto-preset="MOTOR_PWM">${SVG.plus} 4x MOTOR PWM</button>
          <button class="btn btn-subtle pin3d-btn-sm" data-auto-preset="ENCODER">${SVG.plus} ENCODER A/B</button>
        </div>
        <div class="pin3d-auto-group">
          <button class="btn btn-subtle pin3d-btn-sm" id="btn-plan-view-3d">${SVG.cube} OVERLAY ON 3D</button>
          <button class="btn btn-subtle pin3d-btn-sm" id="btn-plan-clear">${SVG.trash} CLEAR PLAN</button>
        </div>
      </div>

      <div class="pin3d-templates-row">
        <span class="pin3d-switch-label">1-CLICK FULL ROBOTICS STACKS</span>
        <div class="pin3d-auto-group">
          ${ROBOTICS_PIN_TEMPLATES.map(
            (t) => `<button class="btn btn-subtle pin3d-btn-sm" data-pin-tpl="${t.id}" title="${esc(t.subtitle)}">${SVG.plus} ${esc(t.name)}</button>`,
          ).join("")}
        </div>
      </div>

      <form class="pin3d-add-form" id="form-plan-add">
        <select id="sel-plan-pin">
          ${allPins
            .map(
              (item) =>
                `<option value="${item.side}:${item.index}">${esc(item.pin.label)} (${esc(item.pin.gpio)}) · ${esc(item.pin.tags.join("/"))}</option>`,
            )
            .join("")}
        </select>
        <input id="inp-plan-signal" type="text" placeholder="Signal Macro (e.g. MOTOR_L_PWM)" required />
        <select id="sel-plan-role">
          ${PIN_ROLES.map((r) => `<option value="${r}">${r}</option>`).join("")}
        </select>
        <input id="inp-plan-note" type="text" placeholder="Optional wiring note" />
        <button type="submit" class="btn btn-primary pin3d-btn-sm">${SVG.plus} ADD PIN</button>
      </form>

      ${
        planIssues.length > 0
          ? `<div class="pin3d-plan-alerts">
              ${planIssues
                .map(
                  (iss) => `<div class="pin3d-plan-alert sev-${iss.severity}">${SVG.warn} <strong>${esc(iss.title)}:</strong> ${esc(iss.detail)}</div>`,
                )
                .join("")}
            </div>`
          : ""
      }

      <div class="pin3d-split-2">
        <div class="pin3d-glass-panel">
          <div class="pin3d-panel-head">
            <strong>ASSIGNED SIGNALS (${plan.length})</strong>
            <span class="mono-dim">${planIssues.length === 0 ? "0 conflicts" : `${planIssues.length} warning(s)`}</span>
          </div>
          ${
            plan.length === 0
              ? `<div class="pin3d-empty-muted">No pins assigned yet. Use the quick Auto-Allocate buttons above or add individual pins to build a conflict-free wiring sheet.</div>`
              : `<div class="pin3d-table-wrap">
                  <table class="pin3d-table">
                    <thead>
                      <tr>
                        <th>SIGNAL</th>
                        <th>PIN</th>
                        <th>ROLE</th>
                        <th>NOTE</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      ${plan
                        .map(
                          (a, i) => `
                        <tr>
                          <td><code>${esc(a.signalName)}</code></td>
                          <td><strong>${esc(a.pinLabel)}</strong> <span class="mono-dim">${esc(a.gpio)}</span></td>
                          <td><span class="pin3d-usage-tag">${esc(a.role)}</span></td>
                          <td class="mono-dim">${esc(a.notes || "-")}</td>
                          <td class="pin3d-td-act">
                            <button class="btn btn-subtle pin3d-btn-xs" data-jump-pin="${a.side}:${a.index}">3D</button>
                            <button class="btn btn-subtle pin3d-btn-xs" data-plan-del="${i}">${SVG.trash}</button>
                          </td>
                        </tr>`,
                        )
                        .join("")}
                    </tbody>
                  </table>
                </div>`
          }
        </div>

        <div class="pin3d-glass-panel">
          <div class="pin3d-panel-head">
            <strong>CODE, NETLIST &amp; VECTOR SHEET EXPORT</strong>
            <div class="pin3d-filter-pills">
              <button class="pin3d-pill ${this.exportFormat === "cpp" ? "active" : ""}" data-exp-fmt="cpp">C++ HEADER</button>
              <button class="pin3d-pill ${this.exportFormat === "markdown" ? "active" : ""}" data-exp-fmt="markdown">MARKDOWN</button>
              <button class="pin3d-pill ${this.exportFormat === "csv" ? "active" : ""}" data-exp-fmt="csv">CSV</button>
              <button class="pin3d-pill ${this.exportFormat === "json" ? "active" : ""}" data-exp-fmt="json">JSON</button>
              <button class="pin3d-pill ${this.exportFormat === "svg" ? "active" : ""}" data-exp-fmt="svg">SVG SHEET</button>
            </div>
          </div>
          ${
            this.exportFormat === "svg"
              ? `<div class="pin3d-svg-preview">${exportOutput}</div>`
              : `<pre class="pin3d-export-pre">${esc(exportOutput)}</pre>`
          }
          <div class="pin3d-export-actions">
            <button class="btn btn-subtle pin3d-btn-sm" id="btn-plan-copy">${SVG.copy} COPY</button>
            <button class="btn btn-subtle pin3d-btn-sm" id="btn-plan-download">${SVG.download} DOWNLOAD</button>
            ${
              this.exportFormat === "cpp"
                ? `<button class="btn btn-primary pin3d-btn-sm" id="btn-plan-insert">${SVG.code} + INSERT INTO SKETCH</button>`
                : ""
            }
          </div>
          <div class="pin3d-import-box">
            <textarea id="txt-plan-import" rows="2" placeholder="Paste astro-pin-plan JSON to restore a saved pin map...">${esc(this.importJsonText)}</textarea>
            <button class="btn btn-subtle pin3d-btn-sm" id="btn-plan-import">${SVG.upload} IMPORT JSON</button>
          </div>
        </div>
      </div>

      <div class="pin3d-glass-panel">
        <div class="pin3d-panel-head">
          <strong>CROSS-MCU PIN PLAN MIGRATION ASSISTANT</strong>
          <div class="pin3d-auto-group">
            <span class="pin3d-switch-label">MIGRATE ${esc(board.shortTitle.toUpperCase())} TO</span>
            <select id="sel-migrate-target" class="pin3d-inline-select">
              ${Object.values(PINOUT_BOARDS)
                .filter((b) => b.id !== board.id)
                .map(
                  (b) => `<option value="${b.id}" ${b.id === this.migrateTargetBoard ? "selected" : ""}>${esc(b.shortTitle)}</option>`,
                )
                .join("")}
            </select>
            <button class="btn btn-subtle pin3d-btn-sm" id="btn-run-migrate">PREVIEW MIGRATION</button>
            ${
              this.migrationPreview && this.migrationPreview.mappedCount > 0
                ? `<button class="btn btn-primary pin3d-btn-sm" id="btn-apply-migrate">APPLY TO ${esc((PINOUT_BOARDS[this.migrationPreview.toBoardId]?.shortTitle || "").toUpperCase())}</button>`
                : ""
            }
          </div>
        </div>
        ${
          !this.migrationPreview
            ? `<div class="pin3d-empty-muted">Port your entire ${plan.length}-signal pin plan to another MCU in one click — automatically remapping I2C, SPI, UART, ADC1, PWM, and Encoder roles to the safest pins on the target board.</div>`
            : `<div class="pin3d-table-wrap">
                <table class="pin3d-table">
                  <thead><tr><th>SIGNAL</th><th>ROLE</th><th>FROM (${esc(board.shortTitle)})</th><th>TO (${esc(PINOUT_BOARDS[this.migrationPreview.toBoardId]?.shortTitle || "")})</th><th>STATUS</th><th>REASON</th></tr></thead>
                  <tbody>
                    ${this.migrationPreview.rows
                      .map(
                        (r) => `<tr>
                          <td><code>${esc(r.signalName)}</code></td>
                          <td><span class="pin3d-usage-tag">${esc(r.role)}</span></td>
                          <td class="mono-dim">${esc(r.fromPin)}</td>
                          <td><strong>${esc(r.toPin || "-")}</strong> <span class="mono-dim">${esc(r.toGpio || "")}</span></td>
                          <td><span class="pin3d-boot-badge ${r.status === "MAPPED" ? "ok" : "warn"}">${r.status}</span></td>
                          <td class="mono-dim">${esc(r.reason)}</td>
                        </tr>`,
                      )
                      .join("")}
                  </tbody>
                </table>
              </div>`
        }
      </div>
    `;
  }

  private renderCompareTab(boardA: BoardPinout): string {
    const boardB = PINOUT_BOARDS[this.compareBoardB] || PINOUT_BOARDS.esp32s3;
    const rows = compareBoards(boardA.id, boardB.id);
    const allBoards = Object.values(PINOUT_BOARDS);

    return `
      <div class="pin3d-compare-bar">
        <div class="pin3d-compare-pick">
          <span class="pin3d-switch-label">BOARD A (ACTIVE)</span>
          <strong>${esc(boardA.title)}</strong>
        </div>
        <span class="pin3d-vs-pill">VS</span>
        <div class="pin3d-compare-pick">
          <span class="pin3d-switch-label">BOARD B</span>
          <select id="sel-compare-b">
            ${allBoards
              .map((b) => `<option value="${b.id}" ${b.id === boardB.id ? "selected" : ""}>${esc(b.title)}</option>`)
              .join("")}
          </select>
        </div>
      </div>

      <div class="pin3d-glass-panel">
        <div class="pin3d-table-wrap">
          <table class="pin3d-table pin3d-compare-table">
            <thead>
              <tr>
                <th>SPECIFICATION</th>
                <th>${esc(boardA.shortTitle)}</th>
                <th>${esc(boardB.shortTitle)}</th>
              </tr>
            </thead>
            <tbody>
              ${rows
                .map(
                  (r) => `
                <tr>
                  <td class="pin3d-spec-key">${esc(r.metric)}</td>
                  <td class="${r.winner === "left" ? "pin3d-win" : ""}">${esc(r.leftVal)}</td>
                  <td class="${r.winner === "right" ? "pin3d-win" : ""}">${esc(r.rightVal)}</td>
                </tr>`,
                )
                .join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  private renderErrataTab(board: BoardPinout): string {
    const errataList = BOARD_FIELD_ERRATA[board.id] || [];
    let doneCount = 0;
    const checks = BRINGUP_CHECKLIST.map((item) => {
      let checked = false;
      try {
        checked = localStorage.getItem(`${LS_BRINGUP_PREFIX}${item.id}`) === "1";
      } catch {
        /* ignore */
      }
      if (checked) doneCount++;
      return { ...item, checked };
    });
    const pct = Math.round((doneCount / Math.max(1, checks.length)) * 100);

    return `
      <div class="pin3d-glass-panel">
        <div class="pin3d-panel-head">
          <strong>FIELD ERRATA &amp; 24/7 HARDWARE SURVIVAL GUIDE (${esc(board.shortTitle.toUpperCase())})</strong>
          <span class="mono-dim">${errataList.length} verified field issue(s)</span>
        </div>
        <div class="errata-grid">
          ${errataList
            .map(
              (e, i) => `
            <div class="errata-card errata-${e.severity}">
              <div class="errata-head">
                <span class="errata-badge ${e.severity}">${e.severity.toUpperCase()}</span>
                <strong>${esc(e.title)}</strong>
                ${
                  e.fixCode
                    ? `<button class="btn btn-subtle btn-inject-errata" data-errata-idx="${i}" title="Insert field-hardened C++ fix into active sketch">${SVG.code} + INJECT FIX</button>`
                    : ""
                }
              </div>
              <div class="errata-symptom"><strong>Symptom:</strong> ${esc(e.symptom)}</div>
              <div class="errata-fix"><strong>Fix:</strong> ${esc(e.fix)}</div>
            </div>`,
            )
            .join("")}
        </div>
      </div>

      <div class="pin3d-glass-panel">
        <div class="pin3d-panel-head">
          <strong>PRE-POWER HARDWARE BRING-UP &amp; SMOKE-TEST CHECKLIST</strong>
          <div class="pin3d-bringup-prog">
            <span>${doneCount}/${checks.length} VERIFIED (${pct}%)</span>
            <div class="pin3d-prog-track"><div class="pin3d-prog-fill" style="width:${pct}%"></div></div>
            <button class="btn btn-subtle pin3d-btn-xs" id="btn-bringup-reset">RESET</button>
          </div>
        </div>
        <div class="bringup-grid">
          ${checks
            .map(
              (c) => `
            <label class="bringup-item">
              <input type="checkbox" data-bringup="${c.id}" ${c.checked ? "checked" : ""} />
              <span class="pin3d-cat-pill">${c.category}</span>
              <span>${esc(c.text)}</span>
            </label>`,
            )
            .join("")}
        </div>
      </div>
    `;
  }

  /* ---------- Main Render & Wiring ---------- */

  private render() {
    this.viewer3d?.dispose();
    this.viewer3d = null;

    const board = this.getBoard();
    const audit = this.getAudit();
    const plan = this.getPlan();
    const planIssues = validatePinPlan(board.id, plan);
    const totalHazards = audit.issues.length + planIssues.length;

    const tabs: Array<{ id: Pin3DTab; label: string; badge?: string }> = [
      { id: "explorer", label: "3D EXPLORER & INSPECTOR" },
      { id: "audit", label: "SKETCH PIN AUDIT", badge: String(audit.issues.length) },
      { id: "planner", label: "PIN PLANNER & EXPORT", badge: String(plan.length) },
      { id: "compare", label: "BOARD COMPARE & SPECS" },
      { id: "errata", label: "ERRATA & BRING-UP", badge: String((BOARD_FIELD_ERRATA[board.id] || []).length) },
    ];

    let tabBody = "";
    if (this.activeTab === "explorer") tabBody = this.renderExplorerTab(board, audit, plan);
    else if (this.activeTab === "audit") tabBody = this.renderAuditTab(board, audit);
    else if (this.activeTab === "planner") tabBody = this.renderPlannerTab(board, plan);
    else if (this.activeTab === "compare") tabBody = this.renderCompareTab(board);
    else tabBody = this.renderErrataTab(board);

    this.root.innerHTML = `
      <div class="pin3d-workstation">
        <div class="pin3d-topbar">
          <div class="pin3d-brand">
            ${SVG.chip}
            <div class="pin3d-brand-text">
              <strong>3D PINS PRO</strong>
              <span>${esc(board.shortTitle)} · ${esc(board.specs.logicVoltage)}</span>
            </div>
          </div>

          <div class="pin3d-tabs" role="tablist">
            ${tabs
              .map(
                (t) => `
              <button class="pin3d-tab-btn ${this.activeTab === t.id ? "active" : ""}" data-pin3d-tab="${t.id}" role="tab">
                <span>${t.label}</span>
                ${t.badge !== undefined ? `<span class="pin3d-tab-badge">${t.badge}</span>` : ""}
              </button>`,
              )
              .join("")}
          </div>

          <div class="pin3d-board-picker">
            <label for="sel-pin3d-board">TARGET MCU</label>
            <select id="sel-pin3d-board">
              ${Object.values(PINOUT_BOARDS)
                .map((b) => `<option value="${b.id}" ${b.id === board.id ? "selected" : ""}>${esc(b.shortTitle)}</option>`)
                .join("")}
            </select>
          </div>
        </div>

        <div class="pin3d-kpi-ribbon">
          <div class="pin3d-kpi">
            <span>SAFE / TOTAL PINS</span>
            <strong>${audit.safeGpioCount} / ${audit.totalPinsOnBoard}</strong>
          </div>
          <div class="pin3d-kpi">
            <span>SKETCH USED PINS</span>
            <strong class="emerald">${audit.usedPins.length}</strong>
          </div>
          <div class="pin3d-kpi">
            <span>HAZARDS &amp; CONFLICTS</span>
            <strong class="${totalHazards > 0 ? "crimson" : "emerald"}">${totalHazards}</strong>
          </div>
          <div class="pin3d-kpi">
            <span>PLANNED SIGNALS</span>
            <strong class="cyan">${plan.length}</strong>
          </div>
          <div class="pin3d-kpi">
            <span>LOGIC RAIL / 3V3 MAX</span>
            <strong>${esc(board.specs.logicVoltage)} · ${board.specs.reg3v3MaxMa} mA</strong>
          </div>
        </div>

        <div class="pin3d-content">${tabBody}</div>
      </div>
    `;

    this.bindEvents(board, audit, plan);
  }

  private bindEvents(board: BoardPinout, audit: SketchPinAuditResult, plan: PinAssignment[]) {
    // Topbar tabs & board selector
    this.root.querySelectorAll<HTMLButtonElement>("[data-pin3d-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.activeTab = (btn.dataset.pin3dTab as Pin3DTab) || "explorer";
        this.render();
      });
    });

    this.root.querySelector<HTMLSelectElement>("#sel-pin3d-board")?.addEventListener("change", (e) => {
      const nextId = (e.target as HTMLSelectElement).value;
      if (PINOUT_BOARDS[nextId]) {
        this.activeBoard = nextId;
        this.selectedPin = null;
        this.selectedSide = null;
        this.selectedIdx = -1;
        this.cb.onBoardChange?.(nextId);
        this.render();
      }
    });

    // Jump to 3D pin from Audit or Planner
    this.root.querySelectorAll<HTMLButtonElement>("[data-jump-pin]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const [s, iStr] = (btn.dataset.jumpPin || "").split(":");
        const side = s === "right" ? "right" : "left";
        const idx = parseInt(iStr || "-1", 10);
        const list = side === "left" ? board.left : board.right;
        if (list[idx]) {
          this.selectedSide = side;
          this.selectedIdx = idx;
          this.selectedPin = list[idx];
          this.activeTab = "explorer";
          this.render();
        }
      });
    });

    // Explorer tab wiring
    if (this.activeTab === "explorer") {
      const canvasHost = this.root.querySelector("#pcb-3d-canvas") as HTMLElement | null;
      if (canvasHost) {
        this.viewer3d = new Board3DViewer(canvasHost);
        this.viewer3d.buildBoard(board.id, board.left.length, board.right.length);
        this.viewer3d.setAutoRotate(this.autoRotate);
        this.viewer3d.setXrayMode(this.xrayMode);
        this.viewer3d.setExplodeMode(this.explodeMode);
        this.viewer3d.setShowArcs(this.showBusArcs);
        this.viewer3d.setSignalPulse(this.signalPulse);
        this.viewer3d.setPinStates(this.compute3DOverlayStates(board, audit, plan));
        this.viewer3d.setBusArcs(computeBusArcsForBoard(board.id, plan));
        this.viewer3d.setPinCallbacks({
          onHover: (side, idx) => {
            const list = side === "left" ? board.left : board.right;
            const pin = list[idx] || null;
            if (pin) {
              this.syncHoverRowClasses(side, idx);
              this.viewer3d?.setPinCallout(side, idx, pin.label, pin.gpio);
              this.updateInspectorInPlace(board, pin, side, idx, true);
            }
          },
          onClick: (side, idx) => {
            const list = side === "left" ? board.left : board.right;
            const pin = list[idx] || null;
            if (!pin) return;
            this.selectedPin = pin;
            this.selectedSide = side;
            this.selectedIdx = idx;
            this.syncHoverRowClasses(null, -1);
            this.viewer3d?.setPinCallout(side, idx, pin.label, pin.gpio);
            this.syncSelectedRowClasses(side, idx);
            this.updateInspectorInPlace(board, pin, side, idx, false);
          },
        });
        if (this.selectedSide && this.selectedIdx >= 0 && this.selectedPin) {
          this.viewer3d.highlightPin(this.selectedSide, this.selectedIdx);
          this.viewer3d.setPinCallout(this.selectedSide, this.selectedIdx, this.selectedPin.label, this.selectedPin.gpio);
        }
        requestAnimationFrame(() => this.viewer3d?.resize());
      }

      const searchInp = this.root.querySelector<HTMLInputElement>("#inp-pin3d-search");
      searchInp?.addEventListener("input", () => {
        this.pinSearch = searchInp.value;
        if (this.pinSearch.trim()) this.overlayMode = "filter";
        this.updateExplorerInPlace(board, audit, plan);
      });

      this.root.querySelectorAll<HTMLButtonElement>("[data-filter]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.activeFilter = btn.dataset.filter || "ALL";
          this.activeAdvisorNeed = null;
          this.overlayMode = this.activeFilter === "ALL" ? "sketch" : "filter";
          this.updateExplorerInPlace(board, audit, plan);
        });
      });

      this.root.querySelectorAll<HTMLButtonElement>("[data-overlay]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.overlayMode = (btn.dataset.overlay as Pin3DOverlayMode) || "sketch";
          if (this.overlayMode !== "advisor") this.activeAdvisorNeed = null;
          this.updateExplorerInPlace(board, audit, plan);
        });
      });

      this.root.querySelectorAll<HTMLButtonElement>("[data-advisor-need]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const need = (btn.dataset.advisorNeed as PinNeedId) || "wifi_adc";
          this.activeAdvisorNeed = need;
          this.overlayMode = "advisor";
          this.updateExplorerInPlace(board, audit, plan);
        });
      });

      this.root.querySelector("#btn-clear-advisor")?.addEventListener("click", () => {
        this.activeAdvisorNeed = null;
        this.overlayMode = "sketch";
        this.updateExplorerInPlace(board, audit, plan);
      });

      this.root.querySelectorAll<HTMLButtonElement>("[data-cam]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const preset = (btn.dataset.cam as "iso" | "top" | "bottom" | "side" | "front") || "iso";
          this.autoRotate = false;
          this.viewer3d?.setCameraPreset(preset);
          this.root.querySelector("#btn-pin3d-rot")?.classList.remove("active");
        });
      });

      this.root.querySelector("#btn-pin3d-rot")?.addEventListener("click", (e) => {
        this.autoRotate = !this.autoRotate;
        this.viewer3d?.setAutoRotate(this.autoRotate);
        (e.currentTarget as HTMLElement).classList.toggle("active", this.autoRotate);
      });

      this.root.querySelector("#btn-pin3d-xray")?.addEventListener("click", (e) => {
        this.xrayMode = !this.xrayMode;
        this.viewer3d?.setXrayMode(this.xrayMode);
        (e.currentTarget as HTMLElement).classList.toggle("active", this.xrayMode);
      });

      this.root.querySelector("#btn-pin3d-explode")?.addEventListener("click", (e) => {
        this.explodeMode = !this.explodeMode;
        this.viewer3d?.setExplodeMode(this.explodeMode);
        (e.currentTarget as HTMLElement).classList.toggle("active", this.explodeMode);
      });

      this.root.querySelector("#btn-pin3d-arcs")?.addEventListener("click", (e) => {
        this.showBusArcs = !this.showBusArcs;
        this.viewer3d?.setShowArcs(this.showBusArcs);
        (e.currentTarget as HTMLElement).classList.toggle("active", this.showBusArcs);
      });

      this.root.querySelector("#btn-pin3d-pulse")?.addEventListener("click", (e) => {
        this.signalPulse = !this.signalPulse;
        this.viewer3d?.setSignalPulse(this.signalPulse);
        (e.currentTarget as HTMLElement).classList.toggle("active", this.signalPulse);
      });

      this.root.querySelector("#btn-pin3d-reset")?.addEventListener("click", () => {
        this.viewer3d?.resetCamera();
      });

      this.root.querySelectorAll<HTMLElement>("[data-pin]").forEach((el) => {
        const side = (el.dataset.side as "left" | "right") || "left";
        const idx = parseInt(el.dataset.idx || "-1", 10);
        const list = side === "left" ? board.left : board.right;
        const pin = list[idx] || null;

        el.addEventListener("mouseenter", () => {
          if (!pin) return;
          this.viewer3d?.highlightPin(side, idx);
          this.viewer3d?.setPinCallout(side, idx, pin.label, pin.gpio);
          this.updateInspectorInPlace(board, pin, side, idx, true);
        });

        el.addEventListener("click", () => {
          if (!pin) return;
          this.selectedPin = pin;
          this.selectedSide = side;
          this.selectedIdx = idx;
          this.viewer3d?.highlightPin(side, idx);
          this.viewer3d?.setPinCallout(side, idx, pin.label, pin.gpio);
          this.syncSelectedRowClasses(side, idx);
          this.updateInspectorInPlace(board, pin, side, idx, false);
        });
      });

      this.root.querySelectorAll(".pin-col").forEach((col) => {
        col.addEventListener("mouseleave", () => {
          if (this.selectedSide && this.selectedIdx >= 0 && this.selectedPin) {
            this.viewer3d?.highlightPin(this.selectedSide, this.selectedIdx);
            this.updateInspectorInPlace(board, this.selectedPin, this.selectedSide, this.selectedIdx, false);
          } else {
            this.viewer3d?.clearHighlight();
            this.updateInspectorInPlace(board, null, null, -1, false);
          }
        });
      });

      const inspHost = this.root.querySelector("#pin-inspector-host");
      if (inspHost) this.bindInspectorActions(inspHost);
    }

    // Audit tab wiring
    if (this.activeTab === "audit") {
      this.root.querySelector("#btn-pin3d-rescan")?.addEventListener("click", () => {
        this.toast("Rescanned active sketch pin map", "ok");
        this.render();
      });
      this.root.querySelector("#btn-pin3d-view-overlay")?.addEventListener("click", () => {
        this.overlayMode = "sketch";
        this.activeTab = "explorer";
        this.render();
      });
    }

    // Planner tab wiring
    if (this.activeTab === "planner") {
      this.root.querySelectorAll<HTMLButtonElement>("[data-auto-preset]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const preset = (btn.dataset.autoPreset as AutoPeripheralPreset) || "I2C";
          const current = [...this.getPlan()];
          const res = autoAssignPeripheral(board.id, preset, current);
          if (res.added.length > 0) {
            this.savePlan(board.id, [...current, ...res.added]);
            this.toast(res.note, "ok");
            this.render();
          } else {
            this.toast(res.note, "err");
          }
        });
      });

      this.root.querySelectorAll<HTMLButtonElement>("[data-pin-tpl]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const tplId = btn.dataset.pinTpl || "rover_2wd";
          const res = applyRoboticsPinTemplate(board.id, tplId);
          this.savePlan(board.id, res.assignments);
          this.migrationPreview = null;
          const skipNote = res.skipped.length > 0 ? ` (${res.skipped.length} skipped)` : "";
          this.toast(`Applied ${res.templateName}: ${res.assignments.length} pins mapped${skipNote}`, "ok");
          this.render();
        });
      });

      this.root.querySelector<HTMLSelectElement>("#sel-migrate-target")?.addEventListener("change", (e) => {
        this.migrateTargetBoard = (e.target as HTMLSelectElement).value;
        this.migrationPreview = null;
      });

      this.root.querySelector("#btn-run-migrate")?.addEventListener("click", () => {
        if (plan.length === 0) {
          this.toast("Add pins or apply a robotics stack first to migrate", "err");
          return;
        }
        const target = this.root.querySelector<HTMLSelectElement>("#sel-migrate-target")?.value || this.migrateTargetBoard;
        this.migrateTargetBoard = target;
        this.migrationPreview = migratePinPlan(board.id, target, plan);
        this.toast(`Migration preview: ${this.migrationPreview.mappedCount}/${plan.length} mapped to ${target}`, "ok");
        this.render();
      });

      this.root.querySelector("#btn-apply-migrate")?.addEventListener("click", () => {
        if (!this.migrationPreview) return;
        const target = this.migrationPreview.toBoardId;
        this.savePlan(target, this.migrationPreview.migratedAssignments);
        this.activeBoard = target;
        this.migrationPreview = null;
        this.cb.onBoardChange?.(target);
        this.toast(`Migrated pin plan to ${PINOUT_BOARDS[target]?.shortTitle || target}`, "ok");
        this.render();
      });

      this.root.querySelector("#btn-plan-view-3d")?.addEventListener("click", () => {
        this.overlayMode = "planner";
        this.activeTab = "explorer";
        this.render();
      });

      this.root.querySelector("#btn-plan-clear")?.addEventListener("click", () => {
        this.savePlan(board.id, []);
        this.migrationPreview = null;
        this.toast("Cleared pin plan for " + board.shortTitle, "info");
        this.render();
      });

      this.root.querySelector<HTMLFormElement>("#form-plan-add")?.addEventListener("submit", (e) => {
        e.preventDefault();
        const pinSel = this.root.querySelector<HTMLSelectElement>("#sel-plan-pin")?.value || "left:0";
        const [s, iStr] = pinSel.split(":");
        const side: "left" | "right" = s === "right" ? "right" : "left";
        const idx = parseInt(iStr || "0", 10);
        const pin = (side === "left" ? board.left : board.right)[idx];
        const sig = (this.root.querySelector<HTMLInputElement>("#inp-plan-signal")?.value || "").trim();
        const role = (this.root.querySelector<HTMLSelectElement>("#sel-plan-role")?.value as PinRole) || "GPIO_OUT";
        const note = (this.root.querySelector<HTMLInputElement>("#inp-plan-note")?.value || "").trim();
        if (!pin || !sig) return;
        const next = [
          ...this.getPlan(),
          {
            side,
            index: idx,
            pinLabel: pin.label,
            gpio: pin.gpio,
            gpioNum: pin.gpioNum,
            signalName: sig.toUpperCase().replace(/[^A-Z0-9_]/g, "_"),
            role,
            notes: note,
          },
        ];
        this.savePlan(board.id, next);
        this.toast(`Assigned ${sig} -> ${pin.label}`, "ok");
        this.render();
      });

      this.root.querySelectorAll<HTMLButtonElement>("[data-plan-del]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const i = parseInt(btn.dataset.planDel || "-1", 10);
          const next = this.getPlan().filter((_, idx) => idx !== i);
          this.savePlan(board.id, next);
          this.render();
        });
      });

      this.root.querySelectorAll<HTMLButtonElement>("[data-exp-fmt]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.exportFormat = (btn.dataset.expFmt as PinExportFormat) || "cpp";
          this.render();
        });
      });

      const getCurrentExport = () => {
        if (this.exportFormat === "cpp") return { txt: generatePinPlanHeader(board.id, plan), ext: "h", name: `${board.id}_pins.h`, mime: "text/plain" };
        if (this.exportFormat === "markdown") return { txt: generatePinPlanMarkdown(board.id, plan), ext: "md", name: `${board.id}_pins.md`, mime: "text/markdown" };
        if (this.exportFormat === "csv") return { txt: generatePinPlanCsv(board.id, plan), ext: "csv", name: `${board.id}_pins.csv`, mime: "text/csv" };
        if (this.exportFormat === "svg") return { txt: generatePrintablePinoutSvg(board.id, plan), ext: "svg", name: `${board.id}_pinout_sheet.svg`, mime: "image/svg+xml" };
        return { txt: generatePinPlanJson(board.id, plan), ext: "json", name: `${board.id}_pins.json`, mime: "application/json" };
      };

      this.root.querySelector("#btn-plan-copy")?.addEventListener("click", () => {
        const exp = getCurrentExport();
        this.copyText(exp.txt, exp.name);
      });

      this.root.querySelector("#btn-plan-download")?.addEventListener("click", () => {
        const exp = getCurrentExport();
        this.downloadFile(exp.name, exp.txt, exp.mime);
      });

      this.root.querySelector("#btn-plan-insert")?.addEventListener("click", () => {
        const code = generatePinPlanHeader(board.id, plan);
        if (this.cb.onInsertCode) this.cb.onInsertCode(code, `${board.shortTitle} Pin Plan`);
        else if (this.cb.onInsertFix) this.cb.onInsertFix(`${board.shortTitle} Pin Plan`, code);
      });

      const txtImport = this.root.querySelector<HTMLTextAreaElement>("#txt-plan-import");
      txtImport?.addEventListener("input", () => {
        this.importJsonText = txtImport.value;
      });

      this.root.querySelector("#btn-plan-import")?.addEventListener("click", () => {
        const res = parsePinPlanJson(this.importJsonText);
        if (!res.ok || !res.assignments) {
          this.toast(res.error || "Invalid JSON pin plan", "err");
          return;
        }
        const targetBoard = res.boardId || board.id;
        this.savePlan(targetBoard, res.assignments);
        this.activeBoard = targetBoard;
        this.importJsonText = "";
        this.toast(`Imported ${res.assignments.length} pin assignments for ${targetBoard}`, "ok");
        this.render();
      });
    }

    // Compare tab wiring
    if (this.activeTab === "compare") {
      this.root.querySelector<HTMLSelectElement>("#sel-compare-b")?.addEventListener("change", (e) => {
        this.compareBoardB = (e.target as HTMLSelectElement).value;
        this.render();
      });
    }

    // Errata tab wiring
    if (this.activeTab === "errata") {
      const errataList = BOARD_FIELD_ERRATA[board.id] || [];
      this.root.querySelectorAll<HTMLButtonElement>(".btn-inject-errata").forEach((btn) => {
        btn.addEventListener("click", () => {
          const idx = parseInt(btn.dataset.errataIdx || "-1", 10);
          const item = errataList[idx];
          if (item?.fixCode && this.cb.onInsertFix) {
            this.cb.onInsertFix(item.title, item.fixCode);
          }
        });
      });

      this.root.querySelectorAll<HTMLInputElement>("input[data-bringup]").forEach((cb) => {
        cb.addEventListener("change", () => {
          const k = cb.dataset.bringup;
          if (k) {
            try {
              localStorage.setItem(`${LS_BRINGUP_PREFIX}${k}`, cb.checked ? "1" : "0");
            } catch {
              /* ignore */
            }
          }
          this.render();
        });
      });

      this.root.querySelector("#btn-bringup-reset")?.addEventListener("click", () => {
        for (const item of BRINGUP_CHECKLIST) {
          try {
            localStorage.removeItem(`${LS_BRINGUP_PREFIX}${item.id}`);
          } catch {
            /* ignore */
          }
        }
        this.toast("Reset bring-up checklist", "info");
        this.render();
      });
    }
  }
}
