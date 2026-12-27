import "./style.css";
import "./addons.css";
import { decodeWsBatch } from "./protocol";
import { CHANNEL_COLORS, diagnosePidResponse, Oscilloscope, ScopeMathMode } from "./oscilloscope";
import { FftAnalyzer, FftWindowType, generateBiquadNotchCpp } from "./fft";
import { RigPreset, Viewport3D } from "./viewport3d";
import { AstroCodeEditor } from "./editor";
import { PinoutExplorer } from "./pinout";
import { HardwareStudio } from "./components";
import { HardwareComposerPanel, I2C_SCANNER_SKETCH } from "./composer";
import { CircuitWorkbench } from "./workbench";
import { AiCopilotView, AgentAction } from "./ai_panel";
import { HomeHubView } from "./home";
import { CommandPalette, PaletteItem, ROBOTICS_SNIPPETS } from "./palette";
import { applyAllSafeLintFixes, computeLineDiff, detectSketchLibraries, lintEmbeddedCode, LintIssue } from "./linter";
import { insertIncludeIntoCode, mapBoardIdToLibArch } from "./lib_intel";
import { LibraryManagerWorkstation } from "./lib_manager";
import { parseTelemetryCsv, validateCsvFileSize } from "./csv_import";
import { computeReconnectDelayMs, escapeHtml, isCancelledBuildResult, parseBuildResponse, safeFixed } from "./net_utils";
import {
  appendTokenToWsUrl,
  approvedFetch,
  buildApprovalRequest,
  extractTokenFromUrl,
  getStoredAuthToken,
  readApiError,
  storeAuthToken,
  type ApprovalSpec,
} from "./security_client";
import { decodeBusFrame } from "./bus_decoder";
import {
  computeBuildDelta,
  computeSketchMetrics,
  convertNumberRepresentations,
  detectEsp32Panic,
  detectFirmwareLogLevel,
  detectSketchBaudRate,
  evaluatePartitionFit,
  extractCppSymbols,
  extractSerialPlotterSample,
  extractSketchPinUsage,
  extractTodoTags,
  formatSerialPayload,
  formatSerialTimestamp,
  getScopeAtLine,
  parseAnsiSegments,
  parseCompilerDiagnostics,
  parseHexSendInput,
  searchAcrossFiles,
  type BuildHistoryEntry,
  type CompilerDiagnostic,
  type CppSymbol,
  type SerialDisplayMode,
} from "./code_intel";

const MAX_BUFFER_SAMPLES = 20_000;

const initialAuth = extractTokenFromUrl(location.search);
if (initialAuth.token) {
  storeAuthToken(initialAuth.token);
  try {
    history.replaceState(null, "", `${location.pathname}${initialAuth.cleanSearch}${location.hash}`);
  } catch {
    /* history unavailable */
  }
}
const nativeFetch = window.fetch.bind(window);
let authWarningShown = false;
window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  const token = getStoredAuthToken();
  let nextInit = init;
  if (token) {
    const headers = new Headers(init?.headers);
    if (!headers.has("Authorization")) headers.set("Authorization", `Bearer ${token}`);
    nextInit = { ...init, headers };
  }
  return nativeFetch(input, nextInit).then((res) => {
    if (res.status === 401 && !authWarningShown) {
      authWarningShown = true;
      showToast("Authentication required. Reopen ASTRO with a valid ?token= URL.", "err");
    }
    return res;
  });
};

interface BoardDef { id: string; name: string; fqbn: string; mcu: string; clock_mhz: number; flash_kb: number; ram_kb: number; default_baud: number; }
interface FileEntry { path: string; name: string; is_dir: boolean; size: number; }
interface OpenTab { path: string; name: string; content: string; savedContent: string; dirty: boolean; }
interface StatusPayload {
  version: string; transport: string; is_demo: boolean; workspace_root: string; arduino_cli: string | null;
  channels: string[]; total_frames: number; crc_errors: number; recording: boolean;
  sim_params: { kp: number; ki: number; kd: number; setpoint: number; noise_level: number; auto_step: boolean; load_torque?: number; encoder_ppr?: number; autotune_active?: boolean; autotune_status?: string; };
  serial_ports: string[]; boards: BoardDef[];
}
interface ElfSymbolInfo { name: string; size_bytes: number; section: string; }
interface BuildMemoryUsage {
  flash_used: number; flash_max: number; flash_pct: number;
  ram_used: number; ram_max: number; ram_pct: number;
  delta?: { flash_delta: number; ram_delta: number };
  top_symbols?: ElfSymbolInfo[];
}
interface BuildResult { success: boolean; toolchain_found: boolean; command: string; stdout: string; stderr: string; duration_ms: number; error_kind?: string; memory?: BuildMemoryUsage; }

let boards: BoardDef[] = [];
let workspaceFiles: FileEntry[] = [];
let fileTreeFilter = "";
const openTabs: OpenTab[] = [];
let activeFilePath = "";
let channelNames: string[] = ["Setpoint (deg)", "Measured (deg)", "Control (%)", "Velocity (x10)", "Current (A)"];
const timestamps: number[] = [];
let channelBuffers: number[][] = [];
let paused = false;
let recording = false;
let framesSinceLastSec = 0;
let serialTimestamps = false;
let serialDisplayMode: SerialDisplayMode = "ascii";
let serialBusDecode = true;
let serialPlotAuto = true;
let serialPlotCount = 0;
let serialAutoScroll = true;
let serialRegexMode = false;
let serialFrozen = false;
const serialFrozenQueue: string[] = [];
let serialTxHexMode = false;
let serialRxBytes = 0;
let serialTxBytes = 0;
let serialErrCount = 0;
let serialWarnCount = 0;
let serialLastLineMs = 0;
let serialMarkerCount = 0;
let lastSentSerialCmd = "";
let macroRepeatTimer: number | null = null;
let crashScanDebounce: number | null = null;
let autoSaveEnabled = false;
let autoSaveTimer: number | null = null;
let buildInFlight = false;
let lastCompiledFlashBytes = 0;
let autotuneActive = false;
let burnInReboots = 0;
let burnInWdt = 0;
let burnInBrownout = 0;
let latestSymbols: CppSymbol[] = [];
let latestCompilerDiags: CompilerDiagnostic[] = [];
const buildHistory: BuildHistoryEntry[] = [];
let activeCursorLine = 1;
let lastSetpoint = 0;
let stepPeak = 0;
let stepStartVal = 0;
let stepTarget = 35;

const appEl = document.getElementById("app")!;
const selBoard = document.getElementById("sel-board") as HTMLSelectElement;
const selSource = document.getElementById("sel-source") as HTMLSelectElement;
const btnRefreshPorts = document.getElementById("btn-refresh-ports")!;
const btnVerify = document.getElementById("btn-verify") as HTMLButtonElement;
const btnFlash = document.getElementById("btn-flash") as HTMLButtonElement;
const btnBuildCancel = document.getElementById("btn-build-cancel") as HTMLButtonElement | null;
const transportBadge = document.getElementById("transport-badge")!;
const hudRate = document.getElementById("hud-rate")!;
const fileTreeEl = document.getElementById("file-tree")!;
const boardSpecCard = document.getElementById("board-spec-card")!;
const editorTabsEl = document.getElementById("editor-tabs")!;
const saveStatusEl = document.getElementById("save-status")!;
const btnSave = document.getElementById("btn-save")!;
const btnNewFile = document.getElementById("btn-new-file")!;
const serialLogEl = document.getElementById("serial-log")!;
const buildLogEl = document.getElementById("build-log")!;
const serialForm = document.getElementById("serial-form") as HTMLFormElement;
const serialInput = document.getElementById("serial-input") as HTMLInputElement;
const btnClearDock = document.getElementById("btn-clear-dock")!;
const btnSerialTs = document.getElementById("btn-serial-ts")!;
const btnSerialHex = document.getElementById("btn-serial-hex")!;
const btnSerialDecode = document.getElementById("btn-serial-decode");
const btnSerialScroll = document.getElementById("btn-serial-scroll")!;
const bottomDock = document.getElementById("bottom-dock")!;
const dockResizer = document.getElementById("dock-resizer")!;
const studioBanner = document.getElementById("studio-banner")!;
const bannerTitle = document.getElementById("banner-mode-title")!;
const bannerDesc = document.getElementById("banner-mode-desc")!;
const scopeCursor = document.getElementById("scope-cursor")!;
const kpiRate = document.getElementById("kpi-rate")!;
const kpiOs = document.getElementById("kpi-os")!;
const kpiErr = document.getElementById("kpi-err")!;
const kpiFft = document.getElementById("kpi-fft")!;
const fftPeak = document.getElementById("fft-peak")!;
const quatReadout = document.getElementById("quat-readout")!;
const channelBar = document.getElementById("channel-bar")!;
const selFftChannel = document.getElementById("sel-fft-channel") as HTMLSelectElement;
const selFftSize = document.getElementById("sel-fft-size") as HTMLSelectElement;
const selWindow = document.getElementById("sel-window") as HTMLSelectElement;
const btnPause = document.getElementById("btn-pause")!;
const btnRecord = document.getElementById("btn-record")!;
const btnTrigger = document.getElementById("btn-trigger")!;
const btnAutoscale = document.getElementById("btn-autoscale")!;
const btnAutostep = document.getElementById("btn-autostep")!;
const inputCsvReplay = document.getElementById("input-csv-replay") as HTMLInputElement;
const libsPaneEl = document.getElementById("libs-pane")!;
const sbBoard = document.getElementById("sb-board")!;
const sbToolchain = document.getElementById("sb-toolchain")!;
const sbCursor = document.getElementById("sb-cursor")!;
const toastStack = document.getElementById("toast-stack")!;

function showToast(msg: string, type: "info" | "ok" | "err" = "info") {
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.textContent = msg;
  toastStack.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}
const STORAGE_KEY_BOARD = "astro_selected_board";
const STORAGE_KEY_VIEW = "astro_active_view";
const STORAGE_KEY_RIG = "astro_3d_rig";
const VALID_VIEWS = new Set(["home", "code", "split", "studio", "lab", "parts", "libs", "pinout", "ai"]);
const VALID_RIGS = new Set<RigPreset>(["quadcopter", "rover", "imu_gimbal", "balancing_bot", "robot_arm", "hexapod"]);

function loadStoredString(key: string): string | null {
  try {
    const val = window.localStorage.getItem(key);
    return val && val.trim() ? val.trim() : null;
  } catch {
    return null;
  }
}

function saveStoredString(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* ignore storage quota or private mode */
  }
}

function openModal(id: string) { document.getElementById(id)?.classList.remove("hidden"); }
function closeModal(id: string) { document.getElementById(id)?.classList.add("hidden"); }
function closeAllOpenModals(): boolean {
  const open = document.querySelectorAll<HTMLElement>(".modal-overlay:not(.hidden)");
  if (open.length === 0) return false;
  open.forEach((m) => m.classList.add("hidden"));
  return true;
}
document.querySelectorAll("[data-close-modal]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const id = (btn as HTMLElement).dataset.closeModal;
    if (id) closeModal(id);
  });
});
document.querySelectorAll<HTMLElement>(".modal-overlay").forEach((overlay) => {
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) overlay.classList.add("hidden");
  });
});

let latestLintIssues: LintIssue[] = [];
let latestCrashSummary = "";
let lintTimer: number | null = null;

const editor = new AstroCodeEditor(document.getElementById("code-editor")!, {
  onDirty: () => {
    const tab = openTabs.find((t) => t.path === activeFilePath);
    if (tab) { tab.content = editor.getContent(); tab.dirty = tab.content !== tab.savedContent; renderEditorTabs(); }
    saveStatusEl.textContent = tab?.dirty ? "Unsaved" : "Saved";
    if (lintTimer) window.clearTimeout(lintTimer);
    lintTimer = window.setTimeout(() => {
      runStaticLinter();
      refreshCodeIntelligence();
    }, 300);
  },
  onSave: () => saveActiveFile(),
  onCursor: (line, col) => {
    activeCursorLine = line;
    sbCursor.textContent = `Ln ${line}, Col ${col}`;
    const crumbGoto = document.getElementById("btn-crumb-goto");
    if (crumbGoto) crumbGoto.textContent = `Ln ${line}, Col ${col}`;
    updateBreadcrumb();
  },
  onOpenFind: (withReplace) => openFindBar(withReplace),
  onOpenGotoLine: () => openGotoBar(),
  onFormat: () => {
    showToast("Formatted C/C++ code", "ok");
    runStaticLinter();
    refreshCodeIntelligence();
  },
  onBookmarksChange: (lines) => {
    const bmBtn = document.getElementById("btn-crumb-bm");
    if (bmBtn) {
      bmBtn.textContent = `BM: ${lines.length}`;
      bmBtn.classList.toggle("hidden", lines.length === 0);
    }
  },
});

function replaceActiveEditorContent(code: string) {
  editor.setContent(code);
  const tab = openTabs.find((t) => t.path === activeFilePath);
  if (tab) {
    tab.content = code;
    tab.dirty = code !== tab.savedContent;
    renderEditorTabs();
  }
  saveStatusEl.textContent = tab?.dirty ? "Unsaved" : "Saved";
  runStaticLinter();
  refreshCodeIntelligence();
}

const homeHub = new HomeHubView(document.getElementById("home-pane")!, {
  onNavigate: (mode) => setViewMode(mode),
  onSelectBoard: (fqbn, openPinout) => {
    selBoard.value = fqbn;
    updateBoardCard();
    if (openPinout) setViewMode("pinout");
  },
  onOpenSketch: async (path) => {
    setViewMode("code");
    await openFile(path);
  },
  onNewSketch: () => {
    setViewMode("code");
    openModal("modal-new-file");
  },
  onOpenPalette: () => palette.open(),
});
const pinout = new PinoutExplorer(document.getElementById("pinout-pane")!, {
  getSketchCode: () => editor.getContent(),
  onInsertFix: (title, fixCode) => {
    setViewMode("code");
    editor.insertAtCursor(`\n// ASTRO Field Fix: ${title}\n${fixCode}\n`);
    runStaticLinter();
    showToast(`Inserted field fix: ${title}`, "ok");
  },
  onInsertCode: (code, label) => {
    setViewMode("code");
    editor.insertAtCursor(`\n${code}\n`);
    runStaticLinter();
    showToast(`Inserted ${label || "pin code"} into sketch`, "ok");
  },
  onBoardChange: (boardId) => {
    const target = boards.find((b) => b.id === boardId);
    if (target && selBoard.value !== target.fqbn) {
      selBoard.value = target.fqbn;
      updateBoardCard();
    }
  },
  showToast: (msg, type) => showToast(msg, type),
});
const workbench = new CircuitWorkbench(document.getElementById("lab-pane")!, {
  getCode: () => editor.getContent(),
  onApplyCode: (code) => { setViewMode("code"); replaceActiveEditorContent(code); },
  onBoardChange: (boardId) => {
    const target = boards.find((b) => b.id === boardId);
    if (target && selBoard.value !== target.fqbn) {
      selBoard.value = target.fqbn;
      updateBoardCard();
    }
  },
  onToast: (msg, type) => showToast(msg, type),
});
const composerHost = document.getElementById("composer-host")!;
const partsCatalogHost = document.getElementById("parts-catalog-host")!;
const composerPanel = new HardwareComposerPanel(composerHost, {
  onInjectCode: (code, replace) => {
    setViewMode("code");
    if (replace) replaceActiveEditorContent(code);
    else {
      editor.insertAtCursor("\n" + code + "\n");
      runStaticLinter();
    }
  },
  onToast: (msg, type) => showToast(msg, type),
});
const setPartsTab = (tab: "catalog" | "composer" | "calculators" | "i2c_ref" | "pinouts") => {
  document.querySelectorAll<HTMLElement>("[data-parts-tab]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.partsTab === tab);
  });
  if (tab === "composer") {
    composerHost.classList.remove("hidden");
    partsCatalogHost.classList.add("hidden");
  } else {
    composerHost.classList.add("hidden");
    partsCatalogHost.classList.remove("hidden");
    partsStudio.setView(tab);
  }
};
const partsStudio = new HardwareStudio(
  partsCatalogHost,
  (name, code) => {
    setViewMode("code");
    editor.insertAtCursor("\n" + code + "\n");
    runStaticLinter();
    showToast(`Inserted ${name} driver into sketch`, "ok");
  },
  {
    onAddToStack: (composerPartId) => {
      composerPanel.addPart(composerPartId);
      setPartsTab("composer");
      showToast("Added module to Hardware Stack Composer", "ok");
    },
    onToast: (msg, type) => showToast(msg, type),
  }
);
document.querySelectorAll<HTMLElement>("[data-parts-tab]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const tab = (btn.dataset.partsTab as "catalog" | "composer" | "calculators" | "i2c_ref" | "pinouts") || "catalog";
    setPartsTab(tab);
  });
});
const selPartsBoard = document.getElementById("sel-parts-board") as HTMLSelectElement | null;
selPartsBoard?.addEventListener("change", () => {
  const b = selPartsBoard.value || "esp32";
  partsStudio.setBoard(b);
  composerPanel.setBoard(b);
  showToast(`Synced Parts Studio target to ${b.toUpperCase()}`, "info");
});
const aiAgent = new AiCopilotView(document.getElementById("ai-pane")!, {
  getCode: () => editor.getContent(),
  getFile: () => activeFilePath || "untitled.ino",
  getBoard: () => selBoard.options[selBoard.selectedIndex]?.text || "ESP32 DevKit v1",
  getBuildLog: () => buildLogEl.textContent || "",
  getSerialTail: () => serialLogEl.innerText.slice(-2500),
  getLintSummary: () =>
    latestLintIssues.map((i) => `Line ${i.line} [${i.severity.toUpperCase()}] ${i.title}: ${i.detail}`).join("\n"),
  getCrashSummary: () => latestCrashSummary,
  onInsertCode: (code) => { setViewMode("code"); editor.insertAtCursor("\n" + code + "\n"); runStaticLinter(); showToast("Inserted AI code at cursor", "ok"); },
  onReplaceCode: (code) => { setViewMode("code"); replaceActiveEditorContent(code); showToast("Replaced active sketch with AI code", "ok"); },
  onExecuteAction: (action) => executeAgentAction(action),
  onToast: (msg, type) => showToast(msg, type),
});
const scope = new Oscilloscope(document.getElementById("scope-canvas") as HTMLCanvasElement, (text) => (scopeCursor.textContent = text));
const fft = new FftAnalyzer(document.getElementById("fft-canvas") as HTMLCanvasElement, (text) => {
  fftPeak.textContent = text;
  kpiFft.textContent = text.replace("Peak: ", "");
});
const viewport3d = new Viewport3D(document.getElementById("viewport-3d")!);

let ws: WebSocket | null = null;
let wsReconnectTimer: number | null = null;
let wsRetryCount = 0;
let consoleWs: WebSocket | null = null;
let consoleReconnectTimer: number | null = null;
let consoleRetryCount = 0;
const openingFiles = new Map<string, Promise<void>>();
let isSavingFile = false;
let pendingSaveFile = false;
const channelValueEls: HTMLElement[] = [];

function setViewMode(mode: string) {
  const validMode = VALID_VIEWS.has(mode) ? mode : "home";
  appEl.dataset.view = validMode;
  saveStoredString(STORAGE_KEY_VIEW, validMode);
  document.querySelectorAll(".rail-btn").forEach((b) => b.classList.toggle("active", (b as HTMLElement).dataset.mode === validMode));
  const sp = document.getElementById("studio-pane");
  if (sp && (validMode === "split" || validMode === "studio")) {
    const targetLayout = validMode === "split" ? "scope_fft" : "all";
    sp.dataset.studioLayout = targetLayout;
    document.querySelectorAll<HTMLButtonElement>(".layout-seg[data-studio-layout]").forEach((b) => {
      b.classList.toggle("active", b.dataset.studioLayout === targetLayout);
    });
  }
  if (validMode === "libs") {
    libManager.syncBoardArch(mapBoardIdToLibArch(selBoard.value));
    libManager.refresh();
  }
  if (validMode === "pinout") {
    pinout.refresh();
  }
  if (validMode === "ai") {
    aiAgent.refresh();
  }
  requestAnimationFrame(() => { scope.resize(); fft.resize(); viewport3d.resize(); pinout.resize(); });
}
document.querySelectorAll(".rail-btn").forEach((btn) => btn.addEventListener("click", () => setViewMode((btn as HTMLElement).dataset.mode || "code")));

const palette = new CommandPalette((): PaletteItem[] => {
  const items: PaletteItem[] = [
    { id: "v-code", title: "View: Code IDE & Serial Monitor", category: "VIEW", run: () => setViewMode("code") },
    { id: "v-split", title: "View: Split (Code + Live Oscilloscope)", category: "VIEW", run: () => setViewMode("split") },
    { id: "v-studio", title: "View: Telemetry Studio (Scope + FFT + 3D IMU)", category: "VIEW", run: () => setViewMode("studio") },
    { id: "v-lab", title: "View: Circuit Lab (Wokwi-Style Interactive Wiring & Simulator)", category: "VIEW", run: () => setViewMode("lab") },
    { id: "v-parts", title: "View: Hardware Parts, Wiring & Calculators", category: "VIEW", run: () => setViewMode("parts") },
    { id: "v-libs", title: "View: Library Manager & Manual Git/ZIP Install", category: "VIEW", run: () => setViewMode("libs") },
    { id: "v-pinout", title: "View: Board Pinout Explorer (ESP32 / S3 / Uno / Teensy)", category: "VIEW", run: () => setViewMode("pinout") },
    { id: "a-verify", title: "Compile / Verify Active Sketch", category: "ACTION", run: () => runBuild("/api/compile") },
    { id: "a-flash", title: "Compile & Flash to Connected Board", category: "ACTION", run: () => runBuild("/api/upload") },
    { id: "a-save", title: "Save Active File", category: "ACTION", shortcut: "Ctrl+S", run: () => saveActiveFile() },
    { id: "a-format", title: "Format C/C++ Code", category: "ACTION", shortcut: "Alt+Shift+F", run: () => { if (editor.formatCode()) { showToast("Formatted C/C++ code", "ok"); runStaticLinter(); refreshCodeIntelligence(); } } },
    { id: "a-find", title: "Find & Replace in Editor", category: "ACTION", shortcut: "Ctrl+H", run: () => openFindBar(true) },
    { id: "a-goto", title: "Go to Line in Editor", category: "ACTION", shortcut: "Ctrl+G", run: () => openGotoBar() },
    { id: "a-bm", title: "Toggle Line Bookmark", category: "ACTION", shortcut: "Ctrl+F2", run: () => editor.toggleBookmark() },
    { id: "a-diff", title: "Toggle Unsaved Diff vs Disk", category: "ACTION", run: () => toggleUnsavedDiffView() },
    { id: "a-fix-all", title: "Fix All Safe Static Lint Issues", category: "ACTION", run: () => runFixAllSafeIssues() },
    { id: "a-fold", title: "Fold All Code Blocks", category: "ACTION", run: () => editor.foldAllBlocks() },
    { id: "a-unfold", title: "Unfold All Code Blocks", category: "ACTION", run: () => editor.unfoldAllBlocks() },
    { id: "a-drawer", title: "Toggle Right Inspector Drawer (Outline/Problems/Pins)", category: "ACTION", run: () => toggleRightDrawer() },
    { id: "a-new", title: "Create New Sketch / File", category: "ACTION", run: () => openModal("modal-new-file") },
    { id: "a-lib-custom", title: "Install Library Manually (GitHub URL / ZIP)", category: "ACTION", run: () => openModal("modal-custom-lib") },
  ];
  for (const [name, code] of Object.entries(ROBOTICS_SNIPPETS)) {
    items.push({ id: `snip-${name}`, title: `Insert Snippet: ${name}`, category: "SNIPPET", run: () => { setViewMode("code"); editor.insertAtCursor(code); showToast(`Inserted snippet: ${name}`, "ok"); } });
  }
  for (const f of workspaceFiles) {
    if (!f.is_dir) items.push({ id: `file-${f.path}`, title: `Open File: ${f.path}`, category: "FILE", run: () => { setViewMode("code"); openFile(f.path); } });
  }
  return items;
});

document.getElementById("btn-cmd-palette")!.addEventListener("click", () => palette.open());
document.getElementById("btn-snippets")!.addEventListener("click", () => palette.open());

let resizingDock = false;
dockResizer.addEventListener("mousedown", () => (resizingDock = true));
window.addEventListener("mouseup", () => (resizingDock = false));
window.addEventListener("mousemove", (e) => {
  if (!resizingDock) return;
  bottomDock.style.height = `${Math.max(110, Math.min(480, window.innerHeight - e.clientY - 24))}px`;
});

function switchDock(tab: "serial" | "build" | "lint" | "crash") {
  document.querySelectorAll(".dock-tab").forEach((b) => b.classList.toggle("active", (b as HTMLElement).dataset.dock === tab));
  ["serial", "build", "lint", "crash"].forEach((id) => {
    document.getElementById(`dock-${id}`)?.classList.toggle("active", tab === id);
  });
}
document.querySelectorAll(".dock-tab").forEach((btn) => btn.addEventListener("click", () => switchDock(((btn as HTMLElement).dataset.dock as "serial" | "build" | "lint" | "crash") || "serial")));

async function sendSerialCommand(rawCmd: string) {
  const eolSel = (document.getElementById("sel-serial-eol") as HTMLSelectElement | null)?.value || "lf";
  const line = eolSel === "crlf" ? `${rawCmd}\r` : rawCmd;
  lastSentSerialCmd = rawCmd;
  try {
    const res = await approvedFetch(
      "/api/serial/send",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ line }) },
      buildApprovalRequest("serial_send", "serial", { line }),
    );
    if (!res.ok) throw new Error(await readApiError(res));
  } catch (err) {
    showToast(`Failed to send serial command: ${String(err)}`, "err");
  }
}

async function sendSerialHex(hex: string) {
  try {
    const res = await approvedFetch(
      "/api/serial/send",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ hex }) },
      buildApprovalRequest("serial_send", "serial", { hex }),
    );
    if (!res.ok) throw new Error(await readApiError(res));
  } catch (err) {
    showToast(`Failed to send HEX payload: ${String(err)}`, "err");
  }
}

document.querySelectorAll(".macro-pill[data-macro]").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const line = (btn as HTMLElement).dataset.macro;
    if (!line) return;
    await sendSerialCommand(line);
    showToast(`Sent: ${line}`, "info");
  });
});

document.getElementById("sel-macro-repeat")?.addEventListener("change", (e) => {
  const ms = parseInt((e.target as HTMLSelectElement).value, 10) || 0;
  if (macroRepeatTimer !== null) {
    window.clearInterval(macroRepeatTimer);
    macroRepeatTimer = null;
  }
  if (ms > 0) {
    macroRepeatTimer = window.setInterval(() => {
      if (lastSentSerialCmd) void sendSerialCommand(lastSentSerialCmd);
    }, ms);
    showToast(lastSentSerialCmd ? `Repeating "${lastSentSerialCmd}" every ${ms}ms` : `Repeat armed (${ms}ms) — send a command or click a macro`, "info");
  } else {
    showToast("Macro repeat stopped", "info");
  }
});

btnSerialTs.addEventListener("click", () => { serialTimestamps = !serialTimestamps; btnSerialTs.classList.toggle("active", serialTimestamps); });
btnSerialHex.addEventListener("click", () => {
  const order: SerialDisplayMode[] = ["ascii", "hex", "dual"];
  serialDisplayMode = order[(order.indexOf(serialDisplayMode) + 1) % order.length];
  btnSerialHex.textContent = serialDisplayMode.toUpperCase();
  btnSerialHex.classList.toggle("active", serialDisplayMode !== "ascii");
  rerenderSerialDisplayMode();
});
document.getElementById("btn-serial-plot")?.addEventListener("click", (e) => {
  const btn = e.currentTarget as HTMLButtonElement;
  serialPlotAuto = !serialPlotAuto;
  btn.classList.toggle("active", serialPlotAuto);
  btn.textContent = serialPlotAuto ? "ON" : "OFF";
  showToast(serialPlotAuto ? "Serial Plotter Auto-Detect ON (key:val & CSV -> Scope)" : "Serial Plotter Auto-Detect OFF", "info");
});
btnSerialDecode?.addEventListener("click", () => {
  serialBusDecode = !serialBusDecode;
  btnSerialDecode.classList.toggle("active", serialBusDecode);
  btnSerialDecode.textContent = serialBusDecode ? "ON" : "OFF";
  showToast(serialBusDecode ? "Live CAN / Modbus RTU Bus Decoder ON" : "Live Bus Decoder OFF", "info");
});
document.getElementById("btn-serial-test-bus")?.addEventListener("click", () => {
  if (!serialBusDecode) { serialBusDecode = true; btnSerialDecode?.classList.add("active"); if (btnSerialDecode) btnSerialDecode.textContent = "ON"; }
  appendSerialLine("\x1b[1;32mI (1240) ASTRO:\x1b[0m Fieldbus & IMU self-test OK");
  appendSerialLine("\x1b[33mW (1285) TWAI:\x1b[0m RX queue 75% full");
  appendSerialLine("t2018100001F400C82A00");
  appendSerialLine("can0  705   [1]  05");
  appendSerialLine("MB: 01 03 00 00 00 02 C4 0B");
  appendSerialLine("RS485 RX: 01 03 00 00 00 02 FF FF");
  showToast("Injected ANSI + CAN / CANopen / Modbus RTU test frames", "info");
});
btnSerialScroll.addEventListener("click", () => {
  serialAutoScroll = !serialAutoScroll;
  btnSerialScroll.classList.toggle("active", serialAutoScroll);
  if (serialAutoScroll) serialLogEl.scrollTop = serialLogEl.scrollHeight;
});
// Smart Auto-Scroll: pause when user scrolls up, re-enable when scrolled to bottom
serialLogEl.addEventListener("scroll", () => {
  const nearBottom = serialLogEl.scrollHeight - serialLogEl.scrollTop - serialLogEl.clientHeight < 24;
  if (!nearBottom && serialAutoScroll) {
    serialAutoScroll = false;
    btnSerialScroll.classList.remove("active");
  } else if (nearBottom && !serialAutoScroll) {
    serialAutoScroll = true;
    btnSerialScroll.classList.add("active");
  }
}, { passive: true });
btnClearDock.addEventListener("click", () => {
  if (document.getElementById("dock-serial")!.classList.contains("active")) {
    serialLogEl.innerHTML = "";
    serialPlotCount = 0;
    document.getElementById("serial-plot-pill")?.classList.add("hidden");
    document.getElementById("serial-panic-banner")?.classList.add("hidden");
  } else {
    buildLogEl.textContent = "";
    latestCompilerDiags = [];
    editor.setCompilerDiagnostics([]);
    renderBuildErrorsStrip();
  }
});

let isUnloading = false;
let frameLoopId: number | null = null;
let rateIntervalId: number | null = null;

function cleanupResources() {
  if (isUnloading) return;
  isUnloading = true;
  if (lintTimer !== null) { window.clearTimeout(lintTimer); lintTimer = null; }
  if (macroRepeatTimer !== null) { window.clearInterval(macroRepeatTimer); macroRepeatTimer = null; }
  if (wsReconnectTimer !== null) { window.clearTimeout(wsReconnectTimer); wsReconnectTimer = null; }
  if (consoleReconnectTimer !== null) { window.clearTimeout(consoleReconnectTimer); consoleReconnectTimer = null; }
  if (frameLoopId !== null) { window.cancelAnimationFrame(frameLoopId); frameLoopId = null; }
  if (rateIntervalId !== null) { window.clearInterval(rateIntervalId); rateIntervalId = null; }
  try { ws?.close(); } catch { /* ignore */ }
  ws = null;
  try { consoleWs?.close(); } catch { /* ignore */ }
  consoleWs = null;
  try { viewport3d.dispose(); } catch { /* ignore */ }
  try { pinout.dispose(); } catch { /* ignore */ }
  try { scope.dispose(); } catch { /* ignore */ }
  try { fft.dispose(); } catch { /* ignore */ }
  try { editor.dispose(); } catch { /* ignore */ }
  try { aiAgent.dispose(); } catch { /* ignore */ }
  try { workbench.dispose(); } catch { /* ignore */ }
  try { palette.dispose(); } catch { /* ignore */ }
}

window.addEventListener("beforeunload", (e) => {
  if (openTabs.some((t) => t.dirty)) {
    e.preventDefault();
    e.returnValue = "";
  }
});
window.addEventListener("pagehide", () => cleanupResources());

function fileDotClass(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith(".ino")) return "file-dot ext-ino";
  if (lower.endsWith(".h") || lower.endsWith(".hpp")) return "file-dot ext-h";
  if (lower.endsWith(".cpp") || lower.endsWith(".c") || lower.endsWith(".cc")) return "file-dot ext-cpp";
  if (lower.endsWith(".json") || lower.endsWith(".md") || lower.endsWith(".txt") || lower.endsWith(".ini")) return "file-dot ext-cfg";
  return "file-dot";
}

function closeEditorTab(tab: OpenTab) {
  if (tab.dirty && !window.confirm(`Discard unsaved changes in "${tab.name}"?`)) return;
  const idx = openTabs.findIndex((t) => t.path === tab.path);
  if (idx >= 0) openTabs.splice(idx, 1);
  if (activeFilePath === tab.path) {
    const next = openTabs[Math.max(0, idx - 1)];
    if (next) switchToTab(next.path);
    else { activeFilePath = ""; editor.setContent("// All tabs closed. Select a file from Explorer.\n"); refreshCodeIntelligence(); }
  }
  renderEditorTabs(); renderFileTree();
}

function renderEditorTabs() {
  editorTabsEl.innerHTML = "";
  for (const tab of openTabs) {
    const el = document.createElement("div");
    el.className = `ed-tab ${tab.path === activeFilePath ? "active" : ""}`;
    el.title = `${tab.path} (Middle-click to close)`;
    el.innerHTML = `<span class="${fileDotClass(tab.name)}"></span><span>${escapeHtml(tab.name)}</span>${tab.dirty ? '<span class="dirty-dot">●</span>' : ""}<button class="ed-tab-close" title="Close tab">×</button>`;
    el.addEventListener("click", (e) => {
      if ((e.target as HTMLElement).classList.contains("ed-tab-close")) closeEditorTab(tab);
      else switchToTab(tab.path);
    });
    el.addEventListener("auxclick", (e) => {
      if (e.button === 1) { e.preventDefault(); closeEditorTab(tab); }
    });
    editorTabsEl.appendChild(el);
  }
}

function switchToTab(path: string) {
  const tab = openTabs.find((t) => t.path === path);
  if (!tab) return;
  activeFilePath = tab.path;
  editor.setContent(tab.content);
  saveStatusEl.textContent = tab.dirty ? "Unsaved" : "Saved";
  document.getElementById("editor-diff-view")?.classList.add("hidden");
  document.getElementById("btn-editor-diff")?.classList.remove("active");
  renderEditorTabs(); renderFileTree(); runStaticLinter(); refreshCodeIntelligence();
}

async function renameWorkspaceFile(item: FileEntry) {
  const nextPath = window.prompt(`Rename "${item.path}" to:`, item.path);
  if (!nextPath || !nextPath.trim() || nextPath.trim() === item.path) return;
  const target = nextPath.trim();
  if (openTabs.some((t) => t.path === target && t.path !== item.path)) {
    showToast(`A tab is already open for ${target}`, "err");
    return;
  }
  try {
    const res = await approvedFetch(
      "/api/file/rename",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ from: item.path, to: target }),
      },
      buildApprovalRequest("rename_file", item.path, { to: target }),
    );
    if (!res.ok) throw new Error(await readApiError(res));
    const tab = openTabs.find((t) => t.path === item.path);
    if (tab) {
      tab.path = target;
      tab.name = target.split("/").pop() || target;
      if (activeFilePath === item.path) activeFilePath = target;
    }
    await loadFileTree(false);
    renderEditorTabs();
    updateBreadcrumb();
    showToast(`Renamed to ${target}`, "ok");
  } catch (err) {
    showToast(`Rename failed: ${String(err)}`, "err");
  }
}

async function duplicateWorkspaceFile(item: FileEntry) {
  const dotIdx = item.path.lastIndexOf(".");
  const suggested =
    dotIdx > 0
      ? `${item.path.slice(0, dotIdx)}_copy${item.path.slice(dotIdx)}`
      : `${item.path}_copy`;
  const target = window.prompt(`Duplicate "${item.path}" as:`, suggested);
  if (!target || !target.trim()) return;
  const clean = target.trim();
  if (openTabs.some((t) => t.path === clean)) {
    showToast(`A tab is already open for ${clean}`, "err");
    return;
  }
  const sourceDirty = openTabs.some((t) => t.path === item.path && t.dirty);
  try {
    const res = await approvedFetch(
      "/api/file/duplicate",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ from: item.path, to: clean }),
      },
      buildApprovalRequest("duplicate_file", item.path, { to: clean }),
    );
    if (!res.ok) throw new Error(await readApiError(res));
    await loadFileTree(false);
    await openFile(clean);
    showToast(
      sourceDirty
        ? `Duplicated saved version to ${clean} (save first to include unsaved edits)`
        : `Duplicated to ${clean}`,
      "ok",
    );
  } catch (err) {
    showToast(`Duplicate failed: ${String(err)}`, "err");
  }
}

document.getElementById("file-tree-search")?.addEventListener("input", (e) => {
  fileTreeFilter = (e.target as HTMLInputElement).value.trim().toLowerCase();
  renderFileTree();
});

function renderFileTree() {
  fileTreeEl.innerHTML = "";
  const q = fileTreeFilter;
  const filtered = q
    ? workspaceFiles.filter((f) => !f.is_dir && (f.name.toLowerCase().includes(q) || f.path.toLowerCase().includes(q)))
    : workspaceFiles;

  if (filtered.length === 0) {
    fileTreeEl.innerHTML = `<div class="mono-dim" style="padding:10px 8px">No matching files</div>`;
    return;
  }

  for (const item of filtered) {
    if (item.is_dir) {
      const dirEl = document.createElement("div");
      dirEl.className = "tree-dir";
      dirEl.innerHTML = `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg><span>${escapeHtml(item.path)}</span>`;
      fileTreeEl.appendChild(dirEl);
    } else {
      const row = document.createElement("div");
      row.className = `tree-row ${item.path === activeFilePath ? "active" : ""}`;
      const btn = document.createElement("button");
      btn.className = "tree-item";
      btn.title = item.path;
      btn.innerHTML = `<span class="file-dot"></span><span>${escapeHtml(item.name)}</span>`;
      btn.addEventListener("click", () => openFile(item.path));

      const acts = document.createElement("div");
      acts.className = "tree-actions";

      const ren = document.createElement("button");
      ren.className = "tree-act-btn";
      ren.title = "Rename file";
      ren.innerHTML = `<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>`;
      ren.addEventListener("click", (e) => { e.stopPropagation(); void renameWorkspaceFile(item); });

      const dup = document.createElement("button");
      dup.className = "tree-act-btn";
      dup.title = "Duplicate file";
      dup.innerHTML = `<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
      dup.addEventListener("click", (e) => { e.stopPropagation(); void duplicateWorkspaceFile(item); });

      const del = document.createElement("button");
      del.className = "tree-act-btn danger";
      del.title = "Delete file";
      del.innerHTML = `<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`;
      del.addEventListener("click", async (e) => {
        e.stopPropagation();
        if (!window.confirm(`Permanently delete "${item.path}"?`)) return;
        try {
          const res = await approvedFetch(
            `/api/file?path=${encodeURIComponent(item.path)}`,
            { method: "DELETE" },
            buildApprovalRequest("delete_file", item.path, {}),
          );
          if (!res.ok) throw new Error(await readApiError(res));
          const idx = openTabs.findIndex((t) => t.path === item.path);
          if (idx >= 0) openTabs.splice(idx, 1);
          if (activeFilePath === item.path) {
            const next = openTabs[Math.max(0, idx - 1)];
            if (next) switchToTab(next.path);
            else { activeFilePath = ""; editor.setContent("// File deleted. Select a file from Explorer.\n"); refreshCodeIntelligence(); }
          }
          await loadFileTree(false); renderEditorTabs(); showToast(`Deleted ${item.name}`, "info");
        } catch (err) {
          showToast(`Failed to delete ${item.name}: ${String(err)}`, "err");
        }
      });

      acts.appendChild(ren);
      acts.appendChild(dup);
      acts.appendChild(del);
      row.appendChild(btn);
      row.appendChild(acts);
      fileTreeEl.appendChild(row);
    }
  }
}

async function loadFileTree(autoOpenFirst = false) {
  try {
    const res = await fetch("/api/files");
    if (!res.ok) return;
    workspaceFiles = await res.json();
    renderFileTree();
    if (autoOpenFirst && !activeFilePath) {
      const first = workspaceFiles.find((f) => !f.is_dir);
      if (first) await openFile(first.path);
    }
  } catch (err) {
    showToast(`Failed to load workspace files: ${String(err)}`, "err");
  }
}

async function openFile(path: string) {
  if (openTabs.some((t) => t.path === path)) { switchToTab(path); return; }
  const existingPromise = openingFiles.get(path);
  if (existingPromise) { await existingPromise; return; }
  const task = (async () => {
    try {
      const res = await fetch(`/api/file?path=${encodeURIComponent(path)}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const resolvedPath = typeof data?.path === "string" ? data.path : path;
      const fileContent = typeof data?.content === "string" ? data.content : "";
      if (!openTabs.some((t) => t.path === resolvedPath)) {
        openTabs.push({
          path: resolvedPath,
          name: resolvedPath.split("/").pop() || resolvedPath,
          content: fileContent,
          savedContent: fileContent,
          dirty: false,
        });
      }
      switchToTab(resolvedPath);
    } catch (err) {
      showToast(`Failed to open ${path}: ${String(err)}`, "err");
    } finally {
      openingFiles.delete(path);
    }
  })();
  openingFiles.set(path, task);
  await task;
}

async function saveActiveFile(): Promise<boolean> {
  const tab = openTabs.find((t) => t.path === activeFilePath);
  if (!tab) return false;
  if (isSavingFile) {
    pendingSaveFile = true;
    return false;
  }
  isSavingFile = true;
  const contentSnapshot = editor.getContent();
  tab.content = contentSnapshot;
  saveStatusEl.textContent = "Saving...";
  let saved = false;
  try {
    const res = await approvedFetch(
      "/api/file",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: tab.path, content: contentSnapshot }),
      },
      buildApprovalRequest("write_file", tab.path, { content: contentSnapshot }),
    );
    if (res.ok) {
      tab.savedContent = contentSnapshot;
      if (editor.getContent() === contentSnapshot) {
        tab.dirty = false;
        saveStatusEl.textContent = "Saved";
      }
      renderEditorTabs();
      showToast(`Saved ${tab.name}`, "ok");
      saved = true;
    } else {
      saveStatusEl.textContent = "Save failed";
      showToast(`Failed to save file: ${await readApiError(res)}`, "err");
    }
  } catch (err) {
    saveStatusEl.textContent = "Save failed";
    showToast(`Save error: ${String(err)}`, "err");
  } finally {
    isSavingFile = false;
    if (pendingSaveFile) {
      pendingSaveFile = false;
      void saveActiveFile();
    }
  }
  return saved;
}

btnSave.addEventListener("click", saveActiveFile);
btnNewFile.addEventListener("click", () => {
  (document.getElementById("inp-new-file") as HTMLInputElement).value = "";
  openModal("modal-new-file");
  requestAnimationFrame(() => document.getElementById("inp-new-file")?.focus());
});
document.getElementById("form-new-file")!.addEventListener("submit", async (e) => {
  e.preventDefault();
  const clean = (document.getElementById("inp-new-file") as HTMLInputElement).value.trim();
  if (!clean) return;
  const template = `// ${clean}\n#include <Arduino.h>\n\nvoid setup() {\n  Serial.begin(115200);\n  Serial.println("# ASTRO Sketch Ready");\n}\n\nvoid loop() {\n  static uint32_t lastMs = 0;\n  if (millis() - lastMs < 100UL) return;\n  lastMs = millis();\n}\n`;
  if (workspaceFiles.some((f) => f.path === clean)) {
    showToast(`File already exists: ${clean}`, "err");
    return;
  }
  try {
    const res = await approvedFetch(
      "/api/file",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path: clean, content: template, create_only: true }) },
      buildApprovalRequest("write_file", clean, { content: template, create_only: true }),
    );
    if (res.ok) {
      closeModal("modal-new-file");
      await loadFileTree(false);
      await openFile(clean);
      showToast(`Created ${clean}`, "ok");
    } else {
      showToast(`Failed to create ${clean}: ${await readApiError(res)}`, "err");
    }
  } catch (err) {
    showToast(`Create file failed: ${String(err)}`, "err");
  }
});

const libManager = new LibraryManagerWorkstation({
  container: libsPaneEl,
  getSketchCode: () => editor.getContent(),
  getActiveBoardArch: () => mapBoardIdToLibArch(selBoard.value),
  onInsertInclude: (header, libName) => {
    const res = insertIncludeIntoCode(editor.getContent(), header);
    if (res.inserted) {
      editor.setContent(res.code);
      const tab = openTabs.find((t) => t.path === activeFilePath);
      if (tab) { tab.dirty = true; tab.content = res.code; renderEditorTabs(); }
      runStaticLinter();
      refreshCodeIntelligence();
      showToast(`Inserted #include <${header}> (${libName})`, "ok");
    } else {
      showToast(`#include <${header}> is already in the active sketch`, "info");
    }
    setViewMode("code");
  },
  onInsertExample: (exampleCode, libName) => {
    editor.setContent(exampleCode);
    const tab = openTabs.find((t) => t.path === activeFilePath);
    if (tab) { tab.dirty = true; tab.content = exampleCode; renderEditorTabs(); }
    runStaticLinter();
    refreshCodeIntelligence();
    setViewMode("code");
    showToast(`Loaded minimal example for ${libName}`, "ok");
  },
  onInstallBackend: async (name, version) => {
    const spec = (version ? `${name}@${version}` : name).trim();
    try {
      const r = await approvedFetch(
        "/api/libs/install",
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: spec }) },
        buildApprovalRequest("install_library", spec, {}),
      );
      const parsed = await parseBuildResponse(r);
      const out = parsed.result;
      buildLogEl.textContent = `${out.command ? `$ ${out.command}\n\n` : ""}${out.stdout}${out.stderr ? (out.stdout ? "\n" : "") + out.stderr : ""}`;
      return { ok: parsed.ok, log: buildLogEl.textContent, message: parsed.message, cancelled: isCancelledBuildResult(out) };
    } catch (err) {
      return { ok: false, message: String(err) };
    }
  },
  onInstallCustomBackend: async (kind, source) => {
    const cleanKind = kind.trim();
    const cleanSource = source.trim();
    try {
      const r = await approvedFetch(
        "/api/libs/install-custom",
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: cleanKind, source: cleanSource }) },
        buildApprovalRequest("install_custom_library", cleanSource, { kind: cleanKind, source: cleanSource }),
      );
      const parsed = await parseBuildResponse(r);
      const out = parsed.result;
      buildLogEl.textContent = `${out.command ? `$ ${out.command}\n\n` : ""}${out.stdout}${out.stderr ? (out.stdout ? "\n" : "") + out.stderr : ""}`;
      return { ok: parsed.ok, log: buildLogEl.textContent, message: parsed.message, cancelled: isCancelledBuildResult(out) };
    } catch (err) {
      return { ok: false, message: String(err) };
    }
  },
  onCancelBackend: requestBuildCancel,
  onSearchRegistryBackend: async (query) => {
    const res = await fetch(`/api/libs/search?q=${encodeURIComponent(query)}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return Array.isArray(data?.libraries) ? data.libraries : [];
  },
  showToast: (msg, type) => showToast(msg, type),
});
libManager.render();

document.getElementById("form-custom-lib")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.currentTarget as HTMLFormElement;
  const submitBtn = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  const cancelBtn = document.getElementById("btn-custom-lib-cancel") as HTMLButtonElement | null;
  const kind = (document.getElementById("sel-lib-kind") as HTMLSelectElement).value;
  const source = (document.getElementById("inp-lib-source") as HTMLInputElement).value.trim();
  if (!source || submitBtn?.disabled) return;
  if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = "INSTALLING..."; }
  if (cancelBtn) { cancelBtn.classList.remove("hidden"); cancelBtn.disabled = false; cancelBtn.textContent = "CANCEL INSTALL"; }
  showToast("Installing custom library...", "info");
  const cleanKind = kind.trim();
  const cleanSource = source.trim();
  try {
    const r = await approvedFetch(
      "/api/libs/install-custom",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: cleanKind, source: cleanSource }) },
      buildApprovalRequest("install_custom_library", cleanSource, { kind: cleanKind, source: cleanSource }),
    );
    const parsed = await parseBuildResponse(r);
    const out = parsed.result;
    const cancelled = isCancelledBuildResult(out);
    buildLogEl.textContent = `${out.command ? `$ ${out.command}\n\n` : ""}${out.stdout}${out.stderr ? (out.stdout ? "\n" : "") + out.stderr : ""}`;
    if (parsed.ok) {
      closeModal("modal-custom-lib");
      showToast("Custom library installed", "ok");
      libManager.refresh();
    } else if (cancelled) {
      showToast("Custom library install cancelled", "info");
    } else if (parsed.conflict) {
      closeModal("modal-custom-lib");
      showToast(parsed.message, "err");
      setViewMode("code");
      switchDock("build");
    } else {
      closeModal("modal-custom-lib");
      showToast(`Install failed: ${parsed.message}`, "err");
      setViewMode("code");
      switchDock("build");
    }
  } catch (err) {
    showToast(`Custom library install failed: ${String(err)}`, "err");
  } finally {
    if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = "INSTALL LIBRARY"; }
    if (cancelBtn) { cancelBtn.classList.add("hidden"); cancelBtn.disabled = false; cancelBtn.textContent = "CANCEL INSTALL"; }
  }
});
document.getElementById("btn-custom-lib-cancel")?.addEventListener("click", async () => {
  const btn = document.getElementById("btn-custom-lib-cancel") as HTMLButtonElement | null;
  if (!btn || btn.disabled) return;
  btn.disabled = true;
  btn.textContent = "CANCELLING...";
  const cancelled = await requestBuildCancel();
  if (cancelled) {
    showToast("Cancellation requested...", "info");
  } else {
    btn.disabled = false;
    btn.textContent = "CANCEL INSTALL";
    showToast("No active library install to cancel", "err");
  }
});

async function runBuild(endpoint: "/api/compile" | "/api/upload"): Promise<BuildResult | null> {
  if (buildInFlight) {
    showToast("A build or flash is already in progress", "info");
    return null;
  }
  const tab = openTabs.find((t) => t.path === activeFilePath);
  if (tab?.dirty) {
    const saved = await saveActiveFile();
    if (!saved) {
      showToast("Save failed; build aborted to avoid compiling stale code.", "err");
      return null;
    }
  }
  if (!activeFilePath) {
    showToast("Open a sketch file before building", "err");
    return null;
  }
  buildInFlight = true;
  setViewMode(appEl.dataset.view === "split" ? "split" : "code");
  switchDock("build");
  btnVerify.disabled = true; btnFlash.disabled = true;
  if (btnBuildCancel) {
    btnBuildCancel.classList.remove("hidden");
    btnBuildCancel.disabled = false;
  }
  buildLogEl.textContent = endpoint === "/api/upload" ? `Flashing ${activeFilePath}...\n` : `Compiling ${activeFilePath}...\n`;
  try {
    const port = selSource.value.startsWith("serial:") ? selSource.value.replace("serial:", "") : null;
    if (endpoint === "/api/upload" && !port) {
      showToast("Select a USB serial port before flashing", "err");
      return null;
    }
    const payload = { file_path: activeFilePath, fqbn: selBoard.value, port };
    const res = endpoint === "/api/upload" && port
      ? await approvedFetch(
          endpoint,
          { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) },
          buildApprovalRequest("upload_sketch", port, { file_path: activeFilePath, fqbn: selBoard.value, port }),
        )
      : await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    const parsed = await parseBuildResponse(res);
    const result = parsed.result;
    const fullOut = `${result.stdout || ""}\n${result.stderr || ""}`;
    latestCompilerDiags = parseCompilerDiagnostics(fullOut);
    editor.setCompilerDiagnostics(latestCompilerDiags);
    renderBuildErrorsStrip();
    renderDrawerProblems();

    const mem = result.memory as BuildMemoryUsage | undefined;
    // Compute delta vs previous build in history if backend didn't supply one
    const prevBuild = buildHistory[0];
    const clientDelta = computeBuildDelta(prevBuild, {
      flashUsed: mem?.flash_used,
      ramUsed: mem?.ram_used,
    });
    if (mem && !mem.delta && (clientDelta.flashDelta !== undefined || clientDelta.ramDelta !== undefined)) {
      mem.delta = {
        flash_delta: clientDelta.flashDelta ?? 0,
        ram_delta: clientDelta.ramDelta ?? 0,
      };
    }
    renderBuildMemoryBar(mem);

    const b = boards.find((x) => x.fqbn === selBoard.value);
    buildHistory.unshift({
      id: `${Date.now()}`,
      timestamp: Date.now(),
      file: activeFilePath,
      board: b?.name || selBoard.value,
      success: result.success,
      durationMs: result.duration_ms,
      flashUsed: mem?.flash_used,
      flashMax: mem?.flash_max,
      ramUsed: mem?.ram_used,
      ramMax: mem?.ram_max,
      flashDelta: mem?.delta?.flash_delta ?? clientDelta.flashDelta,
      ramDelta: mem?.delta?.ram_delta ?? clientDelta.ramDelta,
      errorCount: latestCompilerDiags.filter((d) => d.severity === "error").length,
      warningCount: latestCompilerDiags.filter((d) => d.severity === "warning").length,
    });
    if (buildHistory.length > 15) buildHistory.length = 15;
    renderBuildHistory();

    const cancelled = isCancelledBuildResult(result);
    const header = result.success
      ? `SUCCESS (${result.duration_ms} ms)\n`
      : cancelled
      ? `CANCELLED (${result.duration_ms} ms)\n`
      : parsed.conflict
      ? `BUSY (409 Conflict)\n`
      : `FAILED (${result.duration_ms} ms)\n`;
    buildLogEl.textContent = `${header}${result.command ? `$ ${result.command}\n\n` : ""}${result.stdout}${result.stderr ? (result.stdout ? "\n" : "") + result.stderr : ""}`;
    showToast(
      result.success
        ? "Build succeeded"
        : cancelled
        ? "Build cancelled"
        : parsed.conflict
        ? parsed.message
        : `Build failed (${latestCompilerDiags.filter((d) => d.severity === "error").length} errors)`,
      result.success ? "ok" : cancelled ? "info" : "err",
    );
    return result;
  } catch (err) {
    buildLogEl.textContent = `Build error: ${String(err)}`;
    showToast(`Build error: ${String(err)}`, "err");
    return null;
  } finally {
    buildInFlight = false;
    btnVerify.disabled = false; btnFlash.disabled = false;
    if (btnBuildCancel) {
      btnBuildCancel.classList.add("hidden");
      btnBuildCancel.disabled = false;
    }
  }
}
btnVerify.addEventListener("click", () => runBuild("/api/compile"));
btnFlash.addEventListener("click", () => runBuild("/api/upload"));
async function requestBuildCancel(): Promise<boolean> {
  try {
    const res = await fetch("/api/build/cancel", { method: "POST" });
    if (!res.ok) throw new Error(await readApiError(res));
    const data = await res.json().catch(() => ({}));
    return Boolean(data?.cancelled);
  } catch (err) {
    showToast(`Cancel failed: ${String(err)}`, "err");
    return false;
  }
}
btnBuildCancel?.addEventListener("click", async () => {
  if (!btnBuildCancel) return;
  btnBuildCancel.disabled = true;
  const cancelled = await requestBuildCancel();
  showToast(cancelled ? "Cancellation requested..." : "No active build to cancel", cancelled ? "info" : "err");
  if (!cancelled) btnBuildCancel.disabled = false;
});

function updateBoardCard() {
  const b = boards.find((x) => x.fqbn === selBoard.value);
  if (!b) return;
  saveStoredString(STORAGE_KEY_BOARD, b.fqbn);
  boardSpecCard.innerHTML = `<div class="spec-name">${escapeHtml(b.name)}</div><div class="spec-meta">${escapeHtml(b.mcu)} · ${escapeHtml(b.clock_mhz)} MHz · ${escapeHtml(b.flash_kb)}KB Flash</div>`;
  sbBoard.textContent = `${b.name} (${b.clock_mhz} MHz)`;
  pinout.setBoard(b.id);
  workbench.setBoard(b.id);
  partsStudio.setBoard(b.id);
  composerPanel.setBoard(b.id);
  runStaticLinter();
  refreshCodeIntelligence();
}
selBoard.addEventListener("change", updateBoardCard);

async function refreshPorts() {
  try {
    const res = await fetch("/api/ports");
    if (!res.ok) return;
    const ports: string[] = await res.json();
    const prev = selSource.value;
    selSource.innerHTML = `<option value="demo">SIMULATOR (Demo 1kHz)</option>`;
    for (const p of ports) { const o = document.createElement("option"); o.value = `serial:${p}`; o.textContent = `USB SERIAL · ${p}`; selSource.appendChild(o); }
    const u = document.createElement("option"); u.value = "udp:0.0.0.0:9000"; u.textContent = "UDP STREAM · :9000"; selSource.appendChild(u);
    if (Array.from(selSource.options).some((o) => o.value === prev)) selSource.value = prev;
  } catch {
    showToast("Could not scan serial ports (server offline?)", "err");
  }
}
btnRefreshPorts.addEventListener("click", async () => { await refreshPorts(); showToast("Scanned USB serial ports", "info"); });

const selBaud = document.getElementById("sel-baud") as HTMLSelectElement | null;
if (selBaud) {
  try {
    const savedBaud = localStorage.getItem("astro_serial_baud");
    if (savedBaud) selBaud.value = savedBaud;
  } catch { /* ignore */ }
}

async function connectActiveTransport() {
  const val = selSource.value;
  const baud = parseInt(selBaud?.value || "115200", 10) || 115200;
  let body: Record<string, unknown> = { mode: "demo", rate_hz: 1000 };
  let approvalSpec: ApprovalSpec | null = null;
  if (val.startsWith("serial:")) {
    const port = val.replace("serial:", "");
    body = { mode: "serial", port, baud };
    approvalSpec = buildApprovalRequest("connect_serial", port, { mode: "serial", port, baud });
  } else if (val.startsWith("udp:")) {
    const addr = val.replace("udp:", "");
    body = { mode: "udp", udp_addr: addr };
    approvalSpec = buildApprovalRequest("connect_udp", addr, { mode: "udp", udp_addr: addr });
  }
  try {
    const init: RequestInit = { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
    const res = approvalSpec ? await approvedFetch("/api/connect", init, approvalSpec) : await fetch("/api/connect", init);
    if (res.ok) { timestamps.length = 0; channelBuffers = []; fetchStatus(); showToast(`Switched transport to ${val}${val.startsWith("serial:") ? ` @ ${baud}` : ""}`, "ok"); }
    else { showToast(`Failed to switch transport: ${await readApiError(res)}`, "err"); }
  } catch (err) {
    showToast(`Transport switch error: ${String(err)}`, "err");
  }
}

selSource.addEventListener("change", () => { void connectActiveTransport(); });
selBaud?.addEventListener("change", () => {
  try { localStorage.setItem("astro_serial_baud", selBaud.value); } catch { /* ignore */ }
  if (selSource.value.startsWith("serial:")) {
    void connectActiveTransport();
  } else {
    showToast(`Serial baud rate set to ${selBaud.value}`, "info");
  }
});

let serialFilterMode: "all" | "err" | "warn" | "sys" | "tx" = "all";
let serialSearchTerm = "";
let serialExcludeTerm = "";

function formatByteSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)}KB`;
  return `${bytes}B`;
}

function updateSerialStatsUi() {
  const st = document.getElementById("serial-stats-pill");
  if (st) st.textContent = `RX: ${formatByteSize(serialRxBytes)} · TX: ${formatByteSize(serialTxBytes)}`;
  const errEl = document.getElementById("sfilter-err-cnt");
  if (errEl) errEl.textContent = String(serialErrCount);
  const warnEl = document.getElementById("sfilter-warn-cnt");
  if (warnEl) warnEl.textContent = String(serialWarnCount);
}

function highlightEscapedHtml(safe: string): string {
  if (!serialSearchTerm) return safe;
  try {
    const pattern = serialRegexMode
      ? new RegExp(serialSearchTerm, "gi")
      : new RegExp(serialSearchTerm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
    return safe.replace(pattern, (m) => `<mark class="log-mark">${m}</mark>`);
  } catch {
    return safe;
  }
}

function buildHighlightedBodyHtml(text: string): string {
  if (serialDisplayMode === "ascii" && text.includes("\x1b[")) {
    const segs = parseAnsiSegments(text);
    return segs
      .map((seg) => {
        const inner = highlightEscapedHtml(escapeHtml(seg.text));
        const styles: string[] = [];
        if (seg.color) styles.push(`color:${seg.color}`);
        if (seg.bold) styles.push("font-weight:700");
        if (seg.dim) styles.push("opacity:0.65");
        return styles.length > 0 ? `<span style="${styles.join(";")}">${inner}</span>` : inner;
      })
      .join("");
  }
  return highlightEscapedHtml(escapeHtml(text));
}

function renderSerialRowContent(div: HTMLElement) {
  if (div.dataset.kind === "marker") return;
  const raw = div.dataset.raw || "";
  const ts = div.dataset.ts || "";
  const delta = div.dataset.delta || "";
  const cleanForHex = raw.replace(/\x1b\[[0-9;]*m/g, "");
  const payload = serialDisplayMode === "ascii" ? raw : formatSerialPayload(cleanForHex, serialDisplayMode);
  const tsHtml = serialTimestamps && ts ? `<span class="log-ts">${escapeHtml(ts)}</span>` : "";
  const deltaHtml = serialTimestamps && delta ? `<span class="log-delta">${escapeHtml(delta)}</span>` : "";
  const bodyHtml = buildHighlightedBodyHtml(payload);
  let badgeHtml = "";
  if (serialBusDecode) {
    const decoded = decodeBusFrame(cleanForHex);
    if (decoded) {
      badgeHtml = `<span class="log-decode-badge ${decoded.ok ? "ok" : "err"}">[${escapeHtml(decoded.badge)}] ${escapeHtml(decoded.summary)}</span>`;
    }
  }
  div.innerHTML = `${tsHtml}${deltaHtml}<span class="log-body">${bodyHtml}</span>${badgeHtml}`;
}

function rerenderSerialDisplayMode() {
  Array.from(serialLogEl.children).forEach((el) => {
    renderSerialRowContent(el as HTMLElement);
  });
}

function matchesPattern(raw: string, term: string): boolean {
  if (serialRegexMode) {
    try {
      return new RegExp(term, "i").test(raw);
    } catch {
      return raw.toLowerCase().includes(term.toLowerCase());
    }
  }
  return raw.toLowerCase().includes(term.toLowerCase());
}

function lineMatchesSerialFilter(div: HTMLElement): boolean {
  if (div.dataset.kind === "marker") return true;
  const raw = (div.dataset.raw || div.textContent || "").replace(/\x1b\[[0-9;]*m/g, "");
  if (serialSearchTerm && !matchesPattern(raw, serialSearchTerm)) return false;
  if (serialExcludeTerm && matchesPattern(raw, serialExcludeTerm)) return false;
  if (serialFilterMode === "err") return div.dataset.kind === "err";
  if (serialFilterMode === "warn") return div.dataset.kind === "warn";
  if (serialFilterMode === "sys") return div.dataset.kind === "sys";
  if (serialFilterMode === "tx") return div.dataset.kind === "tx";
  return true;
}

function applySerialFilters() {
  Array.from(serialLogEl.children).forEach((el) => {
    const h = el as HTMLElement;
    const match = lineMatchesSerialFilter(h);
    h.style.display = match ? "" : "none";
    if (match) renderSerialRowContent(h);
  });
}

function appendSerialLine(line: string) {
  if (serialFrozen) {
    serialFrozenQueue.push(line);
    if (serialFrozenQueue.length > 500) serialFrozenQueue.shift();
    const frBtn = document.getElementById("btn-serial-freeze");
    if (frBtn) frBtn.textContent = `FROZEN (+${serialFrozenQueue.length})`;
    return;
  }

  const nowMs = Date.now();
  const deltaStr = serialLastLineMs > 0 ? `+${Math.min(99999, nowMs - serialLastLineMs)}ms` : "";
  serialLastLineMs = nowMs;

  const cleanLine = line.replace(/\x1b\[[0-9;]*m/g, "");
  const lvl = detectFirmwareLogLevel(line);
  if (lvl === "tx") serialTxBytes += cleanLine.length;
  else serialRxBytes += cleanLine.length;
  if (lvl === "err") serialErrCount++;
  else if (lvl === "warn") serialWarnCount++;
  updateSerialStatsUi();

  const div = document.createElement("div");
  div.dataset.raw = line;
  div.dataset.ts = formatSerialTimestamp(new Date(nowMs));
  div.dataset.delta = deltaStr;
  div.dataset.kind = lvl;
  if (lvl === "tx") div.className = "log-tx";
  else if (lvl === "err") div.className = "log-err";
  else if (lvl === "warn") div.className = "log-warn";
  else if (lvl === "sys") div.className = "log-sys";
  else if (lvl === "dbg") div.className = "log-dbg";

  renderSerialRowContent(div);
  div.style.display = lineMatchesSerialFilter(div) ? "" : "none";
  serialLogEl.appendChild(div);
  while (serialLogEl.childElementCount > 500) serialLogEl.removeChild(serialLogEl.firstChild!);
  if (serialAutoScroll) serialLogEl.scrollTop = serialLogEl.scrollHeight;

  const heapMatch = cleanLine.match(/free_?heap[:=\s]+(\d+)/i);
  if (heapMatch) {
    const pill = document.getElementById("serial-heap-pill");
    if (pill) pill.textContent = `Free Heap: ${(parseInt(heapMatch[1], 10) / 1024).toFixed(1)} KB`;
  }

  // Auto-detect key:val and CSV telemetry lines -> pipe directly to Scope/Plotter
  if (serialPlotAuto && !paused) {
    const sample = extractSerialPlotterSample(cleanLine);
    if (sample && sample.values.length > 0) {
      if (sample.format === "kv" && sample.labels.length > 0 && channelBuffers.length !== sample.values.length) {
        channelNames = sample.labels.slice(0, 8);
      }
      ensureBuffers(sample.values.length);
      const nowUs = performance.now() * 1000;
      timestamps.push(nowUs);
      for (let c = 0; c < sample.values.length; c++) {
        channelBuffers[c].push(sample.values[c]);
      }
      if (timestamps.length > MAX_BUFFER_SAMPLES) {
        const drop = timestamps.length - MAX_BUFFER_SAMPLES;
        timestamps.splice(0, drop);
        for (const buf of channelBuffers) buf.splice(0, drop);
      }
      serialPlotCount++;
      const plotPill = document.getElementById("serial-plot-pill");
      if (plotPill) {
        plotPill.classList.remove("hidden");
        plotPill.textContent = `Plot (${sample.format.toUpperCase()}): ${serialPlotCount}`;
      }
    }
  }

  let healthChanged = false;
  if (/rst:0x|ets jun|esp-rom:|hardfault_handler|\*\*\* panic \*\*\*/i.test(cleanLine)) { burnInReboots++; healthChanged = true; }
  if (/task watchdog|wdt_reset|tg0wdt|tg1wdt|int_wdt/i.test(cleanLine)) { burnInWdt++; healthChanged = true; }
  if (/brownout detector/i.test(cleanLine)) { burnInBrownout++; healthChanged = true; }
  if (healthChanged) {
    const hp = document.getElementById("serial-health-pill");
    if (hp) {
      hp.textContent = `Reboots: ${burnInReboots} · WDT: ${burnInWdt} · Brownout: ${burnInBrownout}`;
      hp.style.color = burnInReboots + burnInWdt + burnInBrownout > 0 ? "#fda4af" : "";
    }
  }

  if (cleanLine.startsWith("[AUTOTUNE] Complete")) {
    autotuneActive = false;
    const btnAt = document.getElementById("btn-autotune");
    if (btnAt) { btnAt.textContent = "AUTO-TUNE"; btnAt.classList.remove("btn-flash"); btnAt.classList.add("btn-verify"); }
    const stEl = document.getElementById("autotune-status");
    if (stEl) stEl.textContent = cleanLine.replace("[AUTOTUNE] ", "");
    const kpM = cleanLine.match(/Kp=([0-9.]+)/);
    const kiM = cleanLine.match(/Ki=([0-9.]+)/);
    const kdM = cleanLine.match(/Kd=([0-9.]+)/);
    if (kpM && kiM && kdM) {
      const setSl = (id: string, valId: string, v: number, d: number) => {
        const sl = document.getElementById(id) as HTMLInputElement | null;
        const lb = document.getElementById(valId);
        if (sl) sl.value = String(v);
        if (lb) lb.textContent = v.toFixed(d);
      };
      setSl("sl-kp", "val-kp", parseFloat(kpM[1]), 2);
      setSl("sl-ki", "val-ki", parseFloat(kiM[1]), 2);
      setSl("sl-kd", "val-kd", parseFloat(kdM[1]), 3);
      btnAutostep.classList.add("active");
      showToast(`PID Auto-Tune applied: Kp=${kpM[1]}, Ki=${kiM[1]}, Kd=${kdM[1]}`, "ok");
    }
  }

  // Live ESP32 Panic & Backtrace detector -> show 1-click Crash Doctor banner (debounced scan)
  const panic = detectEsp32Panic(cleanLine);
  if (panic) {
    const banner = document.getElementById("serial-panic-banner");
    const txt = document.getElementById("serial-panic-text");
    if (banner && txt) {
      txt.textContent = `[${panic.kind}] ${panic.summary}`;
      banner.classList.remove("hidden");
    }
    if (crashScanDebounce !== null) window.clearTimeout(crashScanDebounce);
    crashScanDebounce = window.setTimeout(() => {
      crashScanDebounce = null;
      void runCrashScan(false);
    }, 400);
  }
}
function connectConsoleWs() {
  if (consoleWs && (consoleWs.readyState === WebSocket.OPEN || consoleWs.readyState === WebSocket.CONNECTING)) return;
  if (consoleReconnectTimer !== null) { window.clearTimeout(consoleReconnectTimer); consoleReconnectTimer = null; }
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  const socket = new WebSocket(appendTokenToWsUrl(`${proto}//${location.host}/ws/console`, getStoredAuthToken()));
  consoleWs = socket;
  socket.onopen = () => { consoleRetryCount = 0; };
  socket.onmessage = (ev) => { if (typeof ev.data === "string") appendSerialLine(ev.data); };
  socket.onerror = () => { try { socket.close(); } catch { /* ignore */ } };
  socket.onclose = () => {
    if (consoleWs !== socket) return;
    consoleWs = null;
    if (isUnloading) return;
    const delay = computeReconnectDelayMs(consoleRetryCount++, 1200, 15_000);
    consoleReconnectTimer = window.setTimeout(connectConsoleWs, delay);
  };
}

// Persistent Serial Command History (Up/Down Arrow) + HEX TX Mode
const STORAGE_KEY_SERIAL_HIST = "astro_serial_cmd_history";
let serialCmdHistory: string[] = (() => {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY_SERIAL_HIST) || "[]");
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string").slice(-40) : [];
  } catch {
    return [];
  }
})();
let serialHistCursor = serialCmdHistory.length;

serialInput.addEventListener("keydown", (e) => {
  if (e.key === "ArrowUp") {
    if (serialCmdHistory.length === 0) return;
    e.preventDefault();
    serialHistCursor = Math.max(0, serialHistCursor - 1);
    serialInput.value = serialCmdHistory[serialHistCursor] || "";
  } else if (e.key === "ArrowDown") {
    if (serialCmdHistory.length === 0) return;
    e.preventDefault();
    serialHistCursor = Math.min(serialCmdHistory.length, serialHistCursor + 1);
    serialInput.value = serialHistCursor < serialCmdHistory.length ? serialCmdHistory[serialHistCursor] : "";
  }
});

serialForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const raw = serialInput.value.trim();
  if (!raw) return;
  if (serialCmdHistory[serialCmdHistory.length - 1] !== raw) {
    serialCmdHistory.push(raw);
    if (serialCmdHistory.length > 40) serialCmdHistory.shift();
    try { localStorage.setItem(STORAGE_KEY_SERIAL_HIST, JSON.stringify(serialCmdHistory)); } catch { /* ignore */ }
  }
  serialHistCursor = serialCmdHistory.length;
  serialInput.value = "";

  if (serialTxHexMode) {
    const parsed = parseHexSendInput(raw);
    if (!parsed.ok) {
      showToast(parsed.error, "err");
      return;
    }
    const hex = parsed.bytes.map((b) => b.toString(16).padStart(2, "0")).join("");
    await sendSerialHex(hex);
    appendSerialLine(`>>> [HEX TX] ${parsed.hexLabel}`);
  } else {
    await sendSerialCommand(raw);
  }
});

inputCsvReplay.addEventListener("change", async () => {
  const file = inputCsvReplay.files?.[0];
  if (!file) return;
  try {
    const sizeCheck = validateCsvFileSize(file.size);
    if (!sizeCheck.ok) {
      showToast(sizeCheck.error, "err");
      return;
    }
    const parsed = parseTelemetryCsv(await file.text());
    if (!parsed.ok) {
      showToast(parsed.error, "err");
      return;
    }
    paused = true; btnPause.textContent = "RESUME"; btnPause.classList.add("btn-flash");
    channelNames = parsed.channelNames;
    timestamps.length = 0;
    timestamps.push(...parsed.timestamps);
    channelBuffers = parsed.channelBuffers;
    buildChannelChips(channelNames.length);
    bannerTitle.textContent = `CSV REPLAY · ${file.name}`;
    const skipNote = parsed.skippedRows > 0 ? ` (${parsed.skippedRows.toLocaleString()} invalid rows skipped)` : "";
    bannerDesc.textContent = `Loaded ${timestamps.length.toLocaleString()} recorded samples${skipNote}. Click RESUME for live stream.`;
    showToast(`Loaded ${file.name}${skipNote}`, "ok");
  } catch (err) {
    showToast(`Failed to import CSV: ${String(err)}`, "err");
  } finally {
    inputCsvReplay.value = "";
  }
});

function sendCmd(payload: Record<string, unknown>) { if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload)); }
function buildChannelChips(count: number) {
  channelBar.innerHTML = ""; selFftChannel.innerHTML = ""; channelValueEls.length = 0;
  const chipEls: HTMLButtonElement[] = [];
  const syncChipUi = () => {
    chipEls.forEach((el, idx) => {
      const on = scope.visible[idx] !== false;
      el.classList.toggle("is-muted", !on);
      const st = el.querySelector(".ch-state");
      if (st) st.textContent = on ? "ON" : "OFF";
    });
  };
  for (let i = 0; i < count; i++) {
    const name = channelNames[i] || `CH${i}`; const color = CHANNEL_COLORS[i % CHANNEL_COLORS.length];
    const chip = document.createElement("button");
    chip.className = "ch-chip";
    chip.title = "Click: Show/Hide channel · Double-click: Solo this channel";
    chip.innerHTML = `<span class="ch-swatch" style="background:${escapeHtml(color)}"></span><span class="ch-name">${escapeHtml(name)}</span><span class="ch-val">0.00</span><span class="ch-state">ON</span>`;
    chip.addEventListener("click", () => {
      scope.visible[i] = !scope.visible[i];
      syncChipUi();
    });
    chip.addEventListener("dblclick", (e) => {
      e.preventDefault();
      const othersVisible = chipEls.some((_, idx) => idx !== i && scope.visible[idx]);
      for (let k = 0; k < count; k++) scope.visible[k] = othersVisible ? k === i : true;
      syncChipUi();
    });
    channelBar.appendChild(chip);
    chipEls.push(chip);
    channelValueEls.push(chip.querySelector(".ch-val") as HTMLElement);
    const opt = document.createElement("option"); opt.value = String(i); opt.textContent = name;
    if (i === fft.channelIndex) opt.selected = true;
    selFftChannel.appendChild(opt);
  }
  if (count > 0) {
    const showAllBtn = document.createElement("button");
    showAllBtn.className = "btn btn-ghost";
    showAllBtn.style.cssText = "padding:2px 8px;font-size:9.5px;margin-left:auto";
    showAllBtn.textContent = "Show All";
    showAllBtn.title = "Turn all oscilloscope channels back ON";
    showAllBtn.addEventListener("click", () => {
      for (let k = 0; k < count; k++) scope.visible[k] = true;
      syncChipUi();
    });
    channelBar.appendChild(showAllBtn);
  }
  syncChipUi();
}
function ensureBuffers(count: number) {
  if (channelBuffers.length !== count) { channelBuffers = Array.from({ length: count }, () => []); timestamps.length = 0; buildChannelChips(count); }
}

function connectTelemetryWs() {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
  if (wsReconnectTimer !== null) { window.clearTimeout(wsReconnectTimer); wsReconnectTimer = null; }
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  const socket = new WebSocket(appendTokenToWsUrl(`${proto}//${location.host}/ws`, getStoredAuthToken()));
  socket.binaryType = "arraybuffer";
  ws = socket;
  socket.onopen = () => {
    wsRetryCount = 0;
    fetchStatus();
  };
  socket.onmessage = (ev) => {
    if (!(ev.data instanceof ArrayBuffer)) return;
    const batch = decodeWsBatch(ev.data);
    if (!batch || batch.count <= 0) return;
    framesSinceLastSec += batch.count;
    if (paused) return;
    ensureBuffers(batch.channelCount);
    for (let i = 0; i < batch.count; i++) {
      timestamps.push(batch.timestamps[i]);
      for (let c = 0; c < batch.channelCount; c++) channelBuffers[c].push(batch.channels[c][i]);
      if (batch.channelCount >= 2) {
        const sp = batch.channels[0][i]; const mv = batch.channels[1][i];
        if (Number.isFinite(sp) && Number.isFinite(mv)) {
          if (Math.abs(sp - lastSetpoint) > 5.0) { stepStartVal = mv; stepTarget = sp; stepPeak = mv; lastSetpoint = sp; }
          else { const dir = Math.sign(stepTarget - stepStartVal); if (dir > 0 && mv > stepPeak) stepPeak = mv; if (dir < 0 && mv < stepPeak) stepPeak = mv; }
        }
      }
    }
    if (timestamps.length > MAX_BUFFER_SAMPLES) {
      const drop = timestamps.length - MAX_BUFFER_SAMPLES;
      timestamps.splice(0, drop);
      for (let c = 0; c < channelBuffers.length; c++) channelBuffers[c].splice(0, drop);
    }
    for (let c = 0; c < batch.channelCount; c++) {
      if (channelValueEls[c]) channelValueEls[c].textContent = safeFixed(batch.channels[c][batch.count - 1], 2, "—");
    }
    if (batch.channelCount >= 2) {
      const sp = batch.channels[0][batch.count - 1]; const mv = batch.channels[1][batch.count - 1];
      const stepMag = Math.abs(stepTarget - stepStartVal);
      const rawOs = Number.isFinite(stepMag) && stepMag > 1 ? Math.max(0, (Math.abs(stepPeak - stepStartVal) - stepMag) / stepMag) * 100 : 0;
      kpiOs.textContent = `${safeFixed(rawOs, 1, "0.0")}%`;
      kpiErr.textContent = `${safeFixed(sp - mv, 2, "0.00")}°`;
    }
    if (batch.channelCount >= 3) {
      viewport3d.setTelemetrySpeed(batch.channels[2][batch.count - 1]);
    } else if (batch.channelCount >= 2) {
      viewport3d.setTelemetrySpeed(batch.channels[1][batch.count - 1]);
    }
    if (batch.lastQuat) {
      const [qw, qx, qy, qz] = batch.lastQuat;
      const e = viewport3d.setQuaternion(qw, qx, qy, qz);
      quatReadout.textContent = `R ${safeFixed(e.roll, 1, "0.0")}° · P ${safeFixed(e.pitch, 1, "0.0")}° · Y ${safeFixed(e.yaw, 1, "0.0")}°`;
    }
  };
  socket.onerror = () => { try { socket.close(); } catch { /* ignore */ } };
  socket.onclose = () => {
    if (ws !== socket) return;
    ws = null;
    if (isUnloading) return;
    transportBadge.textContent = "RECONNECTING...";
    transportBadge.className = "badge badge-warn";
    const delay = computeReconnectDelayMs(wsRetryCount++, 1000, 15_000);
    wsReconnectTimer = window.setTimeout(connectTelemetryWs, delay);
  };
}

async function fetchStatus() {
  try {
    const res = await fetch("/api/status");
    if (!res.ok) return;
    const data: StatusPayload = await res.json();
    transportBadge.textContent = data.transport;
    transportBadge.className = `badge ${data.is_demo ? "badge-sim" : "badge-hw"}`;
    studioBanner.classList.toggle("hw-mode", !data.is_demo);
    bannerTitle.textContent = data.is_demo ? "VIRTUAL SIMULATOR MODE" : `LIVE HARDWARE · ${data.transport}`;
    bannerDesc.textContent = data.is_demo
      ? "Running a 1 kHz virtual BLDC motor + PID controller. Select a USB COM port in the top bar for live hardware."
      : "Streaming real telemetry directly from your connected microcontroller.";
    sbToolchain.textContent = data.arduino_cli ? `OK: ${data.arduino_cli.split(" ").slice(0, 3).join(" ")}` : "arduino-cli not installed";
    homeHub.updateStatus(data.transport, data.is_demo, !!data.arduino_cli);
    if (data.boards && boards.length === 0) {
      boards = data.boards; selBoard.innerHTML = "";
      for (const b of boards) { const o = document.createElement("option"); o.value = b.fqbn; o.textContent = b.name; selBoard.appendChild(o); }
      const savedBoard = loadStoredString(STORAGE_KEY_BOARD);
      if (savedBoard && boards.some((b) => b.fqbn === savedBoard)) {
        selBoard.value = savedBoard;
      }
      updateBoardCard();
    }
    if (data.channels && data.channels.length > 0) channelNames = data.channels;
    syncSlider("sl-kp", "val-kp", data.sim_params.kp, 2);
    syncSlider("sl-ki", "val-ki", data.sim_params.ki, 2);
    syncSlider("sl-kd", "val-kd", data.sim_params.kd, 2);
    syncSlider("sl-setpoint", "val-setpoint", data.sim_params.setpoint, 1, "°");
    syncSlider("sl-noise", "val-noise", data.sim_params.noise_level, 2);
    if (typeof data.sim_params.load_torque === "number") syncSlider("sl-load", "val-load", data.sim_params.load_torque, 1);
    const encSel = document.getElementById("sel-encoder-ppr") as HTMLSelectElement | null;
    if (encSel && typeof data.sim_params.encoder_ppr === "number" && document.activeElement !== encSel) {
      encSel.value = String(Math.round(data.sim_params.encoder_ppr));
    }
    btnAutostep.classList.toggle("active", data.sim_params.auto_step);
  } catch { /* ignore */ }
}

function syncSlider(id: string, valId: string, val: number, digits: number, suffix = "") {
  const el = document.getElementById(id) as HTMLInputElement | null;
  const label = document.getElementById(valId);
  if (el && document.activeElement !== el) el.value = String(val);
  if (label) label.textContent = `${val.toFixed(digits)}${suffix}`;
}
function bindSlider(id: string, valId: string, paramName: string, digits: number, suffix = "") {
  const el = document.getElementById(id) as HTMLInputElement;
  const label = document.getElementById(valId)!;
  el.addEventListener("input", () => {
    const v = parseFloat(el.value);
    label.textContent = `${v.toFixed(digits)}${suffix}`;
    if (paramName === "setpoint") btnAutostep.classList.remove("active");
    sendCmd({ type: "set_param", name: paramName, value: v });
  });
}

bindSlider("sl-kp", "val-kp", "kp", 2);
bindSlider("sl-ki", "val-ki", "ki", 2);
bindSlider("sl-kd", "val-kd", "kd", 2);
bindSlider("sl-setpoint", "val-setpoint", "setpoint", 1, "°");
bindSlider("sl-noise", "val-noise", "noise_level", 2);
bindSlider("sl-load", "val-load", "load_torque", 1);
document.getElementById("sel-encoder-ppr")?.addEventListener("change", (e) => {
  const ppr = parseFloat((e.target as HTMLSelectElement).value) || 0;
  sendCmd({ type: "set_param", name: "encoder_ppr", value: ppr });
  showToast(ppr > 0 ? `Encoder quantization set to ${ppr} PPR` : "Encoder quantization: Ideal continuous", "info");
});

selWindow.addEventListener("change", () => (scope.windowSeconds = parseFloat(selWindow.value)));
selFftChannel.addEventListener("change", () => (fft.channelIndex = parseInt(selFftChannel.value, 10)));
selFftSize.addEventListener("change", () => (fft.fftSize = parseInt(selFftSize.value, 10)));

btnPause.addEventListener("click", () => { paused = !paused; btnPause.textContent = paused ? "RESUME" : "PAUSE"; btnPause.classList.toggle("btn-flash", paused); });
btnRecord.addEventListener("click", () => {
  recording = !recording; btnRecord.classList.toggle("recording", recording); btnRecord.textContent = recording ? "STOP REC" : "REC";
  sendCmd({ type: recording ? "start_recording" : "stop_recording" });
  showToast(recording ? "Recording full-rate telemetry..." : "Recording stopped", "info");
});
const trigModes = ["off", "rising", "falling"] as const;
let trigModeIdx = 0;
btnTrigger.addEventListener("click", () => {
  trigModeIdx = (trigModeIdx + 1) % trigModes.length;
  const mode = trigModes[trigModeIdx];
  scope.triggerMode = mode;
  scope.triggerEnabled = mode !== "off";
  btnTrigger.textContent = mode === "rising" ? "TRIG: RISE" : mode === "falling" ? "TRIG: FALL" : "TRIG: OFF";
  btnTrigger.classList.toggle("active", mode !== "off");
});
document.getElementById("sel-trig-ch")?.addEventListener("change", (e) => {
  const ch = parseInt((e.target as HTMLSelectElement).value || "1", 10);
  if (Number.isFinite(ch)) scope.triggerChannel = ch;
});
document.getElementById("inp-trig-level")?.addEventListener("input", (e) => {
  const v = parseFloat((e.target as HTMLInputElement).value);
  if (Number.isFinite(v)) scope.triggerLevel = v;
});
const btnSingleShot = document.getElementById("btn-scope-single");
btnSingleShot?.addEventListener("click", () => {
  if (scope.triggerMode === "off") {
    trigModeIdx = 1;
    scope.triggerMode = "rising";
    scope.triggerEnabled = true;
    btnTrigger.textContent = "TRIG: RISE";
    btnTrigger.classList.add("active");
  }
  scope.singleShotArmed = !scope.singleShotArmed;
  btnSingleShot.classList.toggle("btn-flash", scope.singleShotArmed);
  btnSingleShot.textContent = scope.singleShotArmed ? "ARMED" : "SINGLE";
  if (scope.singleShotArmed && paused) {
    paused = false;
    btnPause.textContent = "PAUSE";
    btnPause.classList.remove("btn-flash");
  }
  showToast(scope.singleShotArmed ? "Single-Shot Trigger ARMED — waiting for edge crossing" : "Single-Shot disarmed", "info");
});
scope.onSingleShotFired = () => {
  paused = true;
  btnPause.textContent = "RESUME";
  btnPause.classList.add("btn-flash");
  if (btnSingleShot) {
    btnSingleShot.classList.remove("btn-flash");
    btnSingleShot.textContent = "SINGLE";
  }
  showToast("Single-Shot Trigger FIRED — waveform frozen for inspection", "ok");
};
scope.onWindowChange = (sec: number) => {
  const cursorEl = document.getElementById("scope-cursor");
  if (cursorEl) cursorEl.textContent = `Timebase: ${sec.toFixed(2)} s`;
};
btnAutoscale.addEventListener("click", () => { scope.autoScale = !scope.autoScale; btnAutoscale.classList.toggle("active", scope.autoScale); });
document.getElementById("btn-scope-yminus")?.addEventListener("click", () => {
  scope.zoomY(1.35);
  btnAutoscale.classList.remove("active");
});
document.getElementById("btn-scope-yplus")?.addEventListener("click", () => {
  scope.zoomY(0.72);
  btnAutoscale.classList.remove("active");
});
document.getElementById("sel-scope-lpf")?.addEventListener("change", (e) => {
  const hz = parseFloat((e.target as HTMLSelectElement).value || "0") || 0;
  scope.pt1CutoffHz = hz;
  showToast(hz > 0 ? `Live PT1 Low-Pass overlay active (${hz} Hz)` : "PT1 Low-Pass overlay OFF", "info");
});
document.getElementById("sel-scope-math")?.addEventListener("change", (e) => {
  const m = ((e.target as HTMLSelectElement).value as ScopeMathMode) || "off";
  scope.mathMode = m;
  showToast(m === "off" ? "Math channel OFF" : `Math channel active: ${m.toUpperCase()}`, "info");
});
document.getElementById("btn-scope-xy")?.addEventListener("click", (e) => {
  const btn = e.currentTarget as HTMLButtonElement;
  scope.viewMode = scope.viewMode === "time" ? "xy" : "time";
  btn.classList.toggle("active", scope.viewMode === "xy");
  btn.textContent = scope.viewMode === "xy" ? "TIME" : "XY";
  showToast(scope.viewMode === "xy" ? "XY Phase Portrait mode active" : "Time-Domain mode active", "info");
});
document.getElementById("btn-scope-stats")?.addEventListener("click", (e) => {
  const btn = e.currentTarget as HTMLButtonElement;
  scope.showStatsTable = !scope.showStatsTable;
  btn.classList.toggle("active", scope.showStatsTable);
});
document.getElementById("btn-scope-clear-cursors")?.addEventListener("click", () => { scope.clearCursors(); showToast("Cleared A/B measurement cursors", "info"); });
document.getElementById("btn-scope-png")?.addEventListener("click", () => { scope.exportPngSnapshot(`astro_scope_${Date.now()}.png`); showToast("Saved oscilloscope PNG snapshot", "ok"); });

// Pro FFT Controls: Waterfall Spectrogram, Log Hz Axis, Window Function, Clear Peak, Copy Biquad Notch C++
document.getElementById("btn-fft-mode")?.addEventListener("click", (e) => {
  const btn = e.currentTarget as HTMLButtonElement;
  fft.displayMode = fft.displayMode === "spectrum" ? "spectrogram" : "spectrum";
  btn.classList.toggle("active", fft.displayMode === "spectrogram");
  btn.textContent = fft.displayMode === "spectrogram" ? "WATERFALL" : "SPEC";
});
document.getElementById("btn-fft-log")?.addEventListener("click", (e) => {
  const btn = e.currentTarget as HTMLButtonElement;
  fft.logScale = !fft.logScale;
  btn.classList.toggle("active", fft.logScale);
});
document.getElementById("sel-fft-window")?.addEventListener("change", (e) => {
  fft.windowType = ((e.target as HTMLSelectElement).value as FftWindowType) || "hann";
  fft.resetPeakHold();
  showToast(`FFT Window set to ${fft.windowType.toUpperCase()}`, "info");
});
document.getElementById("btn-fft-reset")?.addEventListener("click", () => {
  fft.resetPeakHold();
  showToast("Cleared FFT Peak-Hold & Spectrogram history", "info");
});
document.getElementById("btn-fft-notch-cpp")?.addEventListener("click", () => {
  const { notch, sampleRate } = fft.getLatestNotch();
  if (!notch) {
    showToast("No dominant resonance (>10 dB above noise floor) detected yet", "info");
    return;
  }
  const cpp = generateBiquadNotchCpp(notch, sampleRate);
  editor.insertAtCursor(cpp);
  setViewMode("split");
  showToast(`Inserted Biquad Notch Filter (${notch.centerHz.toFixed(1)} Hz, Q=${notch.qFactor.toFixed(2)}) into sketch`, "ok");
});

// Split-Mode Draggable Divider, 3D/PID Drawer Toggle & Scope Focus Mode
const studioPaneEl = document.getElementById("studio-pane");
const splitResizer = document.getElementById("split-resizer");
try {
  const savedSplit = localStorage.getItem("astro_split_ide_pct");
  if (savedSplit) appEl.style.setProperty("--split-ide-pct", `${savedSplit}%`);
} catch { /* ignore */ }
if (splitResizer) {
  let draggingSplit = false;
  splitResizer.addEventListener("mousedown", (e) => {
    e.preventDefault();
    draggingSplit = true;
    splitResizer.classList.add("dragging");
    document.body.style.cursor = "ew-resize";
  });
  window.addEventListener("mousemove", (e) => {
    if (!draggingSplit) return;
    const stage = splitResizer.parentElement?.getBoundingClientRect();
    if (!stage || stage.width <= 0) return;
    const pct = Math.max(25, Math.min(75, Math.round(((e.clientX - stage.left) / stage.width) * 1000) / 10));
    appEl.style.setProperty("--split-ide-pct", `${pct}%`);
    scope.resize();
    fft.resize();
    viewport3d.resize();
  });
  window.addEventListener("mouseup", () => {
    if (!draggingSplit) return;
    draggingSplit = false;
    splitResizer.classList.remove("dragging");
    document.body.style.cursor = "";
    const cur = appEl.style.getPropertyValue("--split-ide-pct").replace("%", "");
    try { if (cur) localStorage.setItem("astro_split_ide_pct", cur); } catch { /* ignore */ }
    scope.resize();
    fft.resize();
    viewport3d.resize();
  });
  splitResizer.addEventListener("dblclick", () => {
    appEl.style.setProperty("--split-ide-pct", "47%");
    try { localStorage.setItem("astro_split_ide_pct", "47"); } catch { /* ignore */ }
    scope.resize();
    fft.resize();
    viewport3d.resize();
  });
}
// Unified 4-Mode Telemetry Layout Switcher (All / Scope+FFT / Scope Only / 3D+PID)
const applyStudioLayout = (layout: "all" | "scope_fft" | "scope_only" | "pose_pid") => {
  if (!studioPaneEl) return;
  studioPaneEl.dataset.studioLayout = layout;
  studioPaneEl.classList.remove("pose-expanded");
  const expBtn = document.getElementById("btn-3d-expand");
  if (expBtn) { expBtn.classList.remove("active"); expBtn.textContent = "Expand"; }
  document.querySelectorAll<HTMLButtonElement>(".layout-seg[data-studio-layout]").forEach((b) => {
    b.classList.toggle("active", b.dataset.studioLayout === layout);
  });
  requestAnimationFrame(() => { scope.resize(); fft.resize(); viewport3d.resize(); });
};
document.querySelectorAll<HTMLButtonElement>(".layout-seg[data-studio-layout]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const mode = btn.dataset.studioLayout as "all" | "scope_fft" | "scope_only" | "pose_pid";
    if (mode) applyStudioLayout(mode);
  });
});
document.getElementById("btn-3d-expand")?.addEventListener("click", (e) => {
  const btn = e.currentTarget as HTMLButtonElement;
  const expanded = studioPaneEl?.classList.toggle("pose-expanded") ?? false;
  btn.classList.toggle("active", expanded);
  btn.textContent = expanded ? "Show PID" : "Expand";
  requestAnimationFrame(() => viewport3d.resize());
});

btnAutostep.addEventListener("click", () => { const next = !btnAutostep.classList.contains("active"); btnAutostep.classList.toggle("active", next); sendCmd({ type: "set_param", name: "auto_step", value: next ? 1.0 : 0.0 }); });
document.getElementById("btn-kick-pos")!.addEventListener("click", () => sendCmd({ type: "inject_disturbance", magnitude: 450.0 }));
document.getElementById("btn-kick-neg")!.addEventListener("click", () => sendCmd({ type: "inject_disturbance", magnitude: -450.0 }));
document.getElementById("btn-reset")!.addEventListener("click", () => {
  autotuneActive = false;
  const btnAt = document.getElementById("btn-autotune");
  if (btnAt) { btnAt.textContent = "AUTO-TUNE"; btnAt.classList.remove("btn-flash"); btnAt.classList.add("btn-verify"); }
  sendCmd({ type: "reset_simulator" });
});
document.getElementById("btn-autotune")?.addEventListener("click", () => {
  const btnAt = document.getElementById("btn-autotune")!;
  const stEl = document.getElementById("autotune-status");
  const profile = (document.getElementById("sel-autotune-profile") as HTMLSelectElement | null)?.value || "tyreus_luyben";
  if (!autotuneActive) {
    autotuneActive = true;
    btnAt.textContent = "STOP TUNE";
    btnAt.classList.remove("btn-verify");
    btnAt.classList.add("btn-flash");
    if (stEl) stEl.textContent = `Running relay feedback test (${profile})...`;
    sendCmd({ type: "start_auto_tune", profile });
    showToast(`Started Åström–Hägglund Relay Auto-Tuner (${profile})`, "info");
  } else {
    autotuneActive = false;
    btnAt.textContent = "AUTO-TUNE";
    btnAt.classList.remove("btn-flash");
    btnAt.classList.add("btn-verify");
    if (stEl) stEl.textContent = "Auto-tune cancelled";
    sendCmd({ type: "stop_auto_tune" });
  }
});
document.getElementById("btn-copy-pid-cpp")?.addEventListener("click", () => {
  const kp = parseFloat((document.getElementById("sl-kp") as HTMLInputElement).value || "4.5").toFixed(2);
  const ki = parseFloat((document.getElementById("sl-ki") as HTMLInputElement).value || "1.2").toFixed(2);
  const kd = parseFloat((document.getElementById("sl-kd") as HTMLInputElement).value || "0.28").toFixed(3);
  const snippet = `\n// ASTRO Auto-Tuned PID Gains\nconstexpr float PID_KP = ${kp}f;\nconstexpr float PID_KI = ${ki}f;\nconstexpr float PID_KD = ${kd}f;\n`;
  editor.insertAtCursor(snippet);
  setViewMode("split");
  showToast(`Inserted PID gains (Kp=${kp}, Ki=${ki}, Kd=${kd}) into sketch`, "ok");
});

// Blackbox Timeline Scrubber & Event Bookmarks
const slScrub = document.getElementById("sl-scope-scrub") as HTMLInputElement | null;
const valScrub = document.getElementById("val-scope-scrub");
const btnScopeLive = document.getElementById("btn-scope-live");
const bmBar = document.getElementById("scope-bookmark-bar");
const setScrubOffset = (sec: number) => {
  const clamped = Math.max(0, Math.min(16, Math.round(sec * 10) / 10));
  scope.scrubOffsetSec = clamped;
  if (slScrub) slScrub.value = String(clamped);
  if (valScrub) valScrub.textContent = clamped <= 0.05 ? "LIVE" : `-${clamped.toFixed(1)}s`;
  btnScopeLive?.classList.toggle("active", clamped <= 0.05);
};
slScrub?.addEventListener("input", () => setScrubOffset(parseFloat(slScrub.value || "0") || 0));
btnScopeLive?.addEventListener("click", () => setScrubOffset(0));
const renderBookmarkPills = () => {
  if (!bmBar) return;
  bmBar.innerHTML = scope
    .getBookmarks()
    .map((bm) => `<button class="bm-pill" data-bm-tus="${bm.tUs}" style="border-color:${bm.color};color:${bm.color}" title="Jump to bookmark ${bm.label}">${bm.label}</button>`)
    .join("");
  bmBar.querySelectorAll<HTMLButtonElement>("[data-bm-tus]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const targetUs = parseFloat(btn.dataset.bmTus || "0");
      const latestUs = timestamps[timestamps.length - 1] || 0;
      if (latestUs > 0 && targetUs > 0) {
        const offsetSec = Math.max(0, (latestUs - targetUs) / 1_000_000 - scope.windowSeconds * 0.5);
        setScrubOffset(offsetSec);
      }
    });
  });
};
document.getElementById("btn-scope-mark")?.addEventListener("click", () => {
  const latestUs = timestamps[timestamps.length - 1] || 0;
  if (latestUs <= 0) return;
  const markUs = latestUs - scope.scrubOffsetSec * 1_000_000;
  const bm = scope.addBookmark(markUs);
  renderBookmarkPills();
  showToast(`Added timeline bookmark ${bm.label}`, "ok");
});

// Clean Glass Popovers for Scope Tools, FFT Options, 3D Options & CSV Data
const studioPopPairs: [HTMLElement | null, HTMLElement | null][] = [
  [document.getElementById("btn-scope-tools-pop"), document.getElementById("scope-tools-popover")],
  [document.getElementById("btn-fft-opt-pop"), document.getElementById("fft-opt-popover")],
  [document.getElementById("btn-3d-opt-pop"), document.getElementById("pose-opt-popover")],
  [document.getElementById("btn-csv-pop"), document.getElementById("csv-popover")],
];
const closeStudioPopovers = () => {
  for (const [btn, pop] of studioPopPairs) {
    pop?.classList.add("hidden");
    btn?.classList.remove("active");
  }
};
for (const [btn, pop] of studioPopPairs) {
  btn?.addEventListener("click", (e) => {
    e.stopPropagation();
    const willOpen = pop?.classList.contains("hidden") ?? false;
    closeStudioPopovers();
    if (willOpen) { pop?.classList.remove("hidden"); btn.classList.add("active"); }
  });
  pop?.addEventListener("click", (e) => e.stopPropagation());
}
document.addEventListener("click", closeStudioPopovers);
window.addEventListener("keydown", (e) => { if (e.key === "Escape") closeStudioPopovers(); });

document.getElementById("btn-scope-reset-view")?.addEventListener("click", () => {
  scope.windowSeconds = 4.0;
  selWindow.value = "4";
  scope.autoScale = true;
  btnAutoscale.classList.add("active");
  scope.pt1CutoffHz = 0;
  const lpfEl = document.getElementById("sel-scope-lpf") as HTMLSelectElement | null;
  if (lpfEl) lpfEl.value = "0";
  scope.mathMode = "off";
  const mathEl = document.getElementById("sel-scope-math") as HTMLSelectElement | null;
  if (mathEl) mathEl.value = "off";
  scope.viewMode = "time";
  const xyBtn = document.getElementById("btn-scope-xy");
  if (xyBtn) { xyBtn.classList.remove("active"); xyBtn.textContent = "Phase XY"; }
  scope.triggerMode = "off";
  scope.triggerEnabled = false;
  scope.singleShotArmed = false;
  btnTrigger.textContent = "Trigger: Off";
  btnTrigger.classList.remove("active");
  scope.clearCursors();
  scope.clearBookmarks();
  renderBookmarkPills();
  setScrubOffset(0);
  closeStudioPopovers();
  showToast("Reset Oscilloscope view, zoom, math, trigger & cursors", "info");
});

// 3D Attitude Tip-Trail & Thrust/Gravity Vectors
document.getElementById("btn-3d-trail")?.addEventListener("click", (e) => {
  const btn = e.currentTarget as HTMLButtonElement;
  const next = !btn.classList.contains("active");
  btn.classList.toggle("active", next);
  viewport3d.setTrailEnabled(next);
});
document.getElementById("btn-3d-vectors")?.addEventListener("click", (e) => {
  const btn = e.currentTarget as HTMLButtonElement;
  const next = !btn.classList.contains("active");
  btn.classList.toggle("active", next);
  viewport3d.setVectorsEnabled(next);
});

// 1-Click Betaflight-style PID Presets (Smooth / Locked-In / Stiff)
const PID_PRESETS: Record<string, { kp: number; ki: number; kd: number; label: string }> = {
  smooth: { kp: 3.0, ki: 0.8, kd: 0.36, label: "Smooth Damped" },
  locked: { kp: 6.5, ki: 1.6, kd: 0.42, label: "Locked-In Freestyle" },
  stiff: { kp: 12.0, ki: 2.4, kd: 0.65, label: "Stiff Industrial" },
};
document.querySelectorAll<HTMLButtonElement>("[data-pid-preset]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const p = PID_PRESETS[btn.dataset.pidPreset || ""];
    if (!p) return;
    const setSlider = (id: string, valId: string, name: string, val: number) => {
      const sl = document.getElementById(id) as HTMLInputElement | null;
      const vl = document.getElementById(valId);
      if (sl) sl.value = String(val);
      if (vl) vl.textContent = val.toFixed(2);
      sendCmd({ type: "set_param", name, value: val });
    };
    setSlider("sl-kp", "val-kp", "kp", p.kp);
    setSlider("sl-ki", "val-ki", "ki", p.ki);
    setSlider("sl-kd", "val-kd", "kd", p.kd);
    showToast(`Applied ${p.label} PID preset (Kp=${p.kp}, Ki=${p.ki}, Kd=${p.kd})`, "ok");
  });
});

rateIntervalId = window.setInterval(() => {
  const hzText = `${framesSinceLastSec.toLocaleString()} Hz`;
  hudRate.textContent = hzText; kpiRate.textContent = hzText; framesSinceLastSec = 0;

  // Update Live PID Diagnostic Advisor Card
  const diagCard = document.getElementById("pid-diag-card");
  const diagHead = document.getElementById("pid-diag-head");
  const diagAdvice = document.getElementById("pid-diag-advice");
  if (diagCard && diagHead && diagAdvice) {
    const { notch } = fft.getLatestNotch();
    const diag = diagnosePidResponse(scope.getLatestStepMetrics(), notch?.centerHz ?? 0, notch?.prominenceDb ?? 0);
    diagCard.className = `pid-diag-card ${diag.status}`;
    diagHead.textContent = diag.headline;
    diagAdvice.textContent = diag.advice;
  }
}, 1000);

function frameLoop() {
  if (isUnloading) return;
  if (appEl.dataset.view === "studio" || appEl.dataset.view === "split") {
    const layout = studioPaneEl?.dataset.studioLayout || "all";
    if (layout !== "pose_pid") {
      scope.render(timestamps, channelBuffers, channelNames);
    }
    if (layout === "all" || layout === "scope_fft") {
      fft.render(timestamps, channelBuffers);
    }
    if (layout === "all" || layout === "pose_pid") {
      viewport3d.render();
    }
  }
  frameLoopId = requestAnimationFrame(frameLoop);
}

// === PHASE 1: EMBEDDED STATIC SAFETY LINTER ===
function runStaticLinter() {
  const b = boards.find((x) => x.fqbn === selBoard.value);
  const boardId = b?.id || "esp32";
  const src = editor.getContent();
  latestLintIssues = lintEmbeddedCode(src, boardId);
  editor.setLintIssues(latestLintIssues, () => {
    const tab = openTabs.find((t) => t.path === activeFilePath);
    if (tab) { tab.dirty = true; tab.content = editor.getContent(); renderEditorTabs(); }
    runStaticLinter();
  });
  const depsBar = document.getElementById("lint-deps-bar");
  if (depsBar) {
    const libs = detectSketchLibraries(src);
    if (libs.length === 0) {
      depsBar.classList.add("hidden");
      depsBar.innerHTML = "";
    } else {
      depsBar.classList.remove("hidden");
      depsBar.innerHTML = `<span class="mono-dim">DETECTED #INCLUDE LIBS:</span>` + libs
        .map((l) => `<button class="macro-pill btn-quick-lib" data-lib="${escapeHtml(l.library)}" title="Install ${escapeHtml(l.library)} via arduino-cli">+ ${escapeHtml(l.library)} (${escapeHtml(l.header)})</button>`)
        .join("");
      depsBar.querySelectorAll<HTMLButtonElement>(".btn-quick-lib").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const libName = btn.dataset.lib || "";
          btn.disabled = true;
          btn.textContent = `Installing ${libName}...`;
          try {
            const cleanLib = libName.trim();
            const r = await approvedFetch(
              "/api/libs/install",
              { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: cleanLib }) },
              buildApprovalRequest("install_library", cleanLib, {}),
            );
            const parsed = await parseBuildResponse(r);
            showToast(parsed.ok ? `Installed ${cleanLib}` : `Install failed: ${parsed.message}`, parsed.ok ? "ok" : "err");
            btn.textContent = parsed.ok ? `OK: ${cleanLib}` : `Retry ${cleanLib}`;
          } catch (e) {
            showToast(`Library install error: ${String(e)}`, "err");
            btn.textContent = `Retry ${libName}`;
          } finally {
            btn.disabled = false;
          }
        });
      });
    }
  }
  const badge = document.getElementById("lint-badge");
  if (badge) {
    badge.textContent = String(latestLintIssues.length);
    badge.classList.toggle("has-issues", latestLintIssues.length > 0);
  }
  const safeCount = latestLintIssues.filter((i) => i.safeFix && i.applyFix).length;
  const sumEl = document.getElementById("lint-summary-pill");
  if (sumEl) {
    sumEl.textContent =
      latestLintIssues.length === 0
        ? `Clean for ${boardId.toUpperCase()} (0 issues)`
        : `${latestLintIssues.length} issue(s) · ${safeCount} safe auto-fixable`;
  }
  const fixAllBtn = document.getElementById("btn-lint-fix-all") as HTMLButtonElement | null;
  if (fixAllBtn) {
    fixAllBtn.disabled = safeCount === 0;
    fixAllBtn.textContent = safeCount > 0 ? `FIX ALL SAFE (${safeCount})` : "FIX ALL SAFE";
  }
  renderDrawerProblems();

  const list = document.getElementById("lint-list");
  if (!list) return;
  if (latestLintIssues.length === 0) {
    list.innerHTML = `<div class="diag-ok">Pre-compile safety check clean for ${escapeHtml(boardId.toUpperCase())} (no blocking delays, FreeRTOS return traps, unsafe C strings, strapping hazards, ADC2/Wi-Fi conflicts, or missing IRAM_ATTR).</div>`;
    return;
  }
  list.innerHTML = "";
  for (const issue of latestLintIssues) {
    const row = document.createElement("div");
    row.className = `diag-item ${escapeHtml(issue.severity)}`;
    row.innerHTML = `
      <div class="diag-head">
        <span class="diag-line">Ln ${escapeHtml(issue.line)}</span>
        <strong>${escapeHtml(issue.title)}</strong>
        <span class="skill-badge">${escapeHtml(issue.rule)}</span>
      </div>
      <div class="mono-dim">${escapeHtml(issue.detail)}</div>
      <div class="diag-btns">
        <button class="btn btn-ghost btn-jump">JUMP TO LINE</button>
        ${issue.fixLabel ? `<button class="btn btn-verify btn-autofix">${escapeHtml(issue.fixLabel)}</button>` : ""}
      </div>
    `;
    row.querySelector(".btn-jump")?.addEventListener("click", () => { setViewMode("code"); editor.jumpToLine(issue.line); });
    row.querySelector(".btn-autofix")?.addEventListener("click", () => {
      if (!issue.applyFix) return;
      const updated = issue.applyFix(editor.getContent());
      editor.setContent(updated);
      const tab = openTabs.find((t) => t.path === activeFilePath);
      if (tab) { tab.content = updated; tab.dirty = updated !== tab.savedContent; renderEditorTabs(); }
      runStaticLinter();
      refreshCodeIntelligence();
      showToast(`Applied quick-fix: ${issue.fixLabel}`, "ok");
    });
    list.appendChild(row);
  }
}

// === PHASE 1: LIVE CRASH DOCTOR ===
async function runCrashScan(openTab = true): Promise<string> {
  const logText = serialLogEl.innerText || "";
  let report: any;
  try {
    const res = await fetch("/api/diagnostics/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ serial_log: logText, file_path: activeFilePath || null }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    report = await res.json();
  } catch (err) {
    showToast(`Crash Doctor unavailable: ${String(err)}`, "err");
    return "Diagnostics request failed.";
  }
  const issues: any[] = report.issues || [];
  const badge = document.getElementById("crash-badge");
  if (badge) {
    badge.textContent = String(issues.length);
    badge.classList.toggle("has-issues", issues.length > 0);
  }
  latestCrashSummary = issues.map((i) => `${i.title}: ${i.summary}`).join("\n");
  const list = document.getElementById("crash-list");
  if (list) {
    if (issues.length === 0) {
      list.innerHTML = `<div class="diag-ok">OK: No ESP32 Guru Meditation, Brownout, Watchdog, or Stack Canary crashes detected in Serial Monitor.</div>`;
    } else {
      list.innerHTML = issues
        .map(
          (i) => `
          <div class="diag-item error">
            <div class="diag-head"><strong>${escapeHtml(i.title)}</strong><span class="skill-badge">${escapeHtml(i.kind)}</span></div>
            <div class="mono-dim">${escapeHtml(i.summary)}</div>
            <ul class="diag-fixes">${(i.fixes || []).map((f: string) => `<li>${escapeHtml(f)}</li>`).join("")}</ul>
            ${
              (i.decoded_frames || []).length > 0
                ? `<div class="diag-bt">${i.decoded_frames.map((fr: any) => `<button class="btn btn-ghost btn-bt-line" data-line="${escapeHtml(fr.line || 1)}">${escapeHtml(fr.addr)} · ${escapeHtml(fr.function)} (${escapeHtml(fr.location)})</button>`).join("")}</div>`
                : ""
            }
          </div>`
        )
        .join("");
      list.querySelectorAll<HTMLButtonElement>(".btn-bt-line").forEach((b) => {
        b.addEventListener("click", () => { setViewMode("code"); editor.jumpToLine(parseInt(b.dataset.line || "1", 10)); });
      });
    }
  }
  if (openTab) switchDock("crash");
  if (issues.length > 0) showToast(`Crash Doctor detected ${issues.length} hardware/firmware crash(es)`, "err");
  return issues.length > 0 ? latestCrashSummary : "No crashes detected in current serial log.";
}
document.getElementById("btn-run-crash-scan")?.addEventListener("click", () => runCrashScan(true));
document.getElementById("btn-build-diagnose")?.addEventListener("click", () => {
  setViewMode("ai");
  aiAgent.triggerDiagnose("Diagnose the latest compiler/flash error in Build Output, patch the active sketch with replace_sketch, and run compile_sketch to verify.", "build_doctor");
});
document.getElementById("btn-crash-diagnose")?.addEventListener("click", () => {
  setViewMode("ai");
  aiAgent.triggerDiagnose("Analyze the detected Serial Monitor crash / backtrace, explain the root cause, and patch the active sketch with replace_sketch.", "build_doctor");
});

// === PHASE 3: USB & FLASH DOCTOR ===
async function openUsbDoctor(): Promise<string> {
  openModal("modal-usb-doctor");
  const body = document.getElementById("usb-doctor-body")!;
  body.innerHTML = "<div class='mono-dim'>Scanning USB-Serial VID/PID devices...</div>";
  let rep: any;
  try {
    const res = await fetch("/api/usb/doctor");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    rep = await res.json();
  } catch (err) {
    body.textContent = `Failed to query USB Doctor: ${String(err)}`;
    showToast("USB Doctor request failed (server offline?)", "err");
    return "Failed";
  }
  body.innerHTML = `
    <div class="diag-item ${rep.status === "ok" ? "info" : "warning"}" style="margin-bottom:10px">
      <strong>${escapeHtml(rep.headline)}</strong>
    </div>
    ${
      (rep.ports || []).length > 0
        ? rep.ports
            .map(
              (p: any) => `
          <div class="placed-card" style="margin-bottom:8px">
            <div class="placed-head"><strong>${escapeHtml(p.port_name)}</strong><span class="skill-badge">${escapeHtml(p.chip_family)}</span><span class="skill-badge">${escapeHtml(p.flash_verdict || "unknown")}</span><span class="mono-dim">VID:PID ${escapeHtml(p.vid_pid)}</span></div>
            <div class="mono-dim">Likely Board: ${escapeHtml(p.likely_board)} · ${escapeHtml(p.driver_hint)}</div>
            ${(p.safety_notes || []).map((note: string) => `<div class="mono-dim" style="margin-top:4px;color:${p.flash_verdict === "do_not_flash" ? "#fca5a5" : p.flash_verdict === "uncertain" ? "#fcd34d" : "#86efac"}">Safety: ${escapeHtml(note)}</div>`).join("")}
            <div class="mono-dim" style="margin-top:4px;color:#93c5fd">Boot Tip: ${escapeHtml(p.boot_sequence)}</div>
          </div>`
            )
            .join("")
        : ""
    }
    <div class="panel-title" style="margin:10px 0 6px">RECOVERY CHECKLIST</div>
    <ul class="diag-fixes">${(rep.checklist || []).map((c: string) => `<li>${escapeHtml(c)}</li>`).join("")}</ul>
  `;
  return rep.headline;
}
document.getElementById("btn-usb-doctor")?.addEventListener("click", () => openUsbDoctor());

// === PHASE 4: WIRELESS ESP32 OTA FLASH ===
document.getElementById("btn-ota-flash")?.addEventListener("click", () => {
  openModal("modal-ota");
  requestAnimationFrame(() => document.getElementById("inp-ota-ip")?.focus());
});
document.getElementById("form-ota")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const ip = (document.getElementById("inp-ota-ip") as HTMLInputElement).value.trim();
  if (!ip) return;
  closeModal("modal-ota");
  const tab = openTabs.find((t) => t.path === activeFilePath);
  if (tab?.dirty) {
    const saved = await saveActiveFile();
    if (!saved) {
      showToast("Save failed; OTA flash aborted to avoid flashing stale code.", "err");
      return;
    }
  }
  setViewMode("code");
  switchDock("build");
  buildLogEl.textContent = `Flashing ${activeFilePath} over Wi-Fi OTA to ${ip}...\n`;
  try {
    const res = await approvedFetch(
      "/api/upload-ota",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ file_path: activeFilePath, fqbn: selBoard.value, host_ip: ip }),
      },
      buildApprovalRequest("upload_ota", ip, { file_path: activeFilePath, fqbn: selBoard.value, host_ip: ip }),
    );
    const parsed = await parseBuildResponse(res);
    const out = parsed.result;
    const hdr = out.success ? `OK: OTA SUCCESS (${out.duration_ms} ms)` : parsed.conflict ? "WARN: BUSY (409 Conflict)" : `ERR: OTA FAILED (${out.duration_ms} ms)`;
    buildLogEl.textContent = `${hdr}\n${out.command ? `$ ${out.command}\n\n` : ""}${out.stdout}${out.stderr ? (out.stdout ? "\n" : "") + out.stderr : ""}`;
    showToast(out.success ? `OTA flashed to ${ip}` : parsed.conflict ? parsed.message : `OTA flash failed: ${parsed.message}`, out.success ? "ok" : "err");
  } catch (err) {
    buildLogEl.textContent = `ERR: OTA REQUEST ERROR: ${String(err)}`;
    showToast(`OTA upload failed: ${String(err)}`, "err");
  }
});

// === PHASE 4: RUN-TO-RUN CSV DIFF OVERLAY ===
const inputCsvDiff = document.getElementById("input-csv-diff") as HTMLInputElement;
const btnClearDiff = document.getElementById("btn-clear-diff")!;
inputCsvDiff?.addEventListener("change", async () => {
  const file = inputCsvDiff.files?.[0];
  if (!file) return;
  try {
    const sizeCheck = validateCsvFileSize(file.size);
    if (!sizeCheck.ok) {
      showToast(sizeCheck.error, "err");
      return;
    }
    const parsed = parseTelemetryCsv(await file.text());
    if (!parsed.ok) {
      showToast(parsed.error, "err");
      return;
    }
    const refTs = parsed.timestamps;
    const refVals = parsed.channelBuffers[1] || parsed.channelBuffers[0] || [];
    if (refTs.length === 0 || refVals.length === 0) {
      showToast("Reference CSV contains no valid numeric channel data.", "err");
      return;
    }
    scope.setReferenceOverlay(file.name, refTs, refVals);
    btnClearDiff.classList.remove("hidden");
    const diffBanner = document.getElementById("csv-diff-banner");
    if (diffBanner && refVals.length > 1) {
      let refMax = -Infinity;
      let refMin = Infinity;
      for (let i = 0; i < refVals.length; i++) {
        const v = refVals[i];
        if (v > refMax) refMax = v;
        if (v < refMin) refMin = v;
      }
      const curArr = channelBuffers[1] || channelBuffers[0] || [];
      const curSlice = curArr.slice(-1000);
      let curMax = 0;
      if (curSlice.length > 0) {
        curMax = -Infinity;
        for (let i = 0; i < curSlice.length; i++) {
          if (curSlice[i] > curMax) curMax = curSlice[i];
        }
      }
      const delta = curMax - refMax;
      diffBanner.classList.remove("hidden");
      diffBanner.innerHTML = `<span><strong>RUN DIFF ACTIVE</strong> · Ref: <code>${escapeHtml(file.name)}</code> (Peak ${safeFixed(refMax, 2)}, Min ${safeFixed(refMin, 2)}) vs Live Peak ${safeFixed(curMax, 2)} (<strong style="color:${delta <= 0 ? "#34d399" : "#fb7185"}">${delta >= 0 ? "+" : ""}${safeFixed(delta, 2)}</strong>)</span><span class="mono-dim">Dashed Amber = Reference CSV</span>`;
    }
    showToast(`Overlaying reference run: ${file.name} (dashed amber)`, "ok");
  } catch (err) {
    showToast(`Failed to load CSV diff: ${String(err)}`, "err");
  } finally {
    inputCsvDiff.value = "";
  }
});
btnClearDiff?.addEventListener("click", () => {
  scope.clearReferenceOverlay();
  btnClearDiff.classList.add("hidden");
  document.getElementById("csv-diff-banner")?.classList.add("hidden");
  showToast("Cleared CSV diff overlay", "info");
});
const btnExportCsv = document.getElementById("btn-export-csv") as HTMLButtonElement | null;
btnExportCsv?.addEventListener("click", async () => {
  btnExportCsv.disabled = true;
  try {
    const res = await fetch("/api/export.csv");
    if (!res.ok) throw new Error(await readApiError(res));
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "astro_telemetry.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showToast("Exported telemetry CSV", "ok");
  } catch (err) {
    showToast(`CSV export failed: ${String(err)}`, "err");
  } finally {
    btnExportCsv.disabled = false;
  }
});

// === PHASE 4: CUSTOM 3D ROBOT CHASSIS (.STL / .OBJ) & PRESET RIGS ===
const sel3dRig = document.getElementById("sel-3d-rig") as HTMLSelectElement | null;
const savedRig = loadStoredString(STORAGE_KEY_RIG) as RigPreset | null;
if (savedRig && VALID_RIGS.has(savedRig) && sel3dRig) {
  sel3dRig.value = savedRig;
  viewport3d.setRigPreset(savedRig);
}
sel3dRig?.addEventListener("change", () => {
  const preset = sel3dRig.value as RigPreset;
  if (!VALID_RIGS.has(preset)) return;
  viewport3d.setRigPreset(preset);
  saveStoredString(STORAGE_KEY_RIG, preset);
  btnReset3d.classList.add("hidden");
  showToast(`Switched 3D Attitude rig to ${sel3dRig.options[sel3dRig.selectedIndex]?.text || preset}`, "info");
});
let wire3dOn = false;
const btn3dWire = document.getElementById("btn-3d-wireframe");
btn3dWire?.addEventListener("click", () => {
  wire3dOn = !wire3dOn;
  viewport3d.setWireframe(wire3dOn);
  btn3dWire.classList.toggle("active", wire3dOn);
  showToast(`3D CAD Wireframe ${wire3dOn ? "ON" : "OFF"}`, "info");
});
const lightThemes = ["studio", "neon", "daylight"] as const;
let lightIdx = 0;
const btn3dTheme = document.getElementById("btn-3d-theme");
btn3dTheme?.addEventListener("click", () => {
  lightIdx = (lightIdx + 1) % lightThemes.length;
  const next = lightThemes[lightIdx];
  viewport3d.setLightingTheme(next);
  btn3dTheme.textContent = next.toUpperCase();
  btn3dTheme.classList.toggle("active", next !== "studio");
  showToast(`3D Lighting Theme: ${next.toUpperCase()}`, "info");
});
const modalShortcuts = document.getElementById("modal-shortcuts");
document.getElementById("sb-shortcuts")?.addEventListener("click", () => {
  modalShortcuts?.classList.remove("hidden");
});
window.addEventListener("keydown", (e) => {
  if (e.key === "?" && !e.ctrlKey && !e.metaKey && !e.altKey) {
    const el = document.activeElement as HTMLElement | null;
    const tag = el?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el?.isContentEditable || el?.closest(".cm-editor")) return;
    e.preventDefault();
    modalShortcuts?.classList.toggle("hidden");
  }
});
const input3dModel = document.getElementById("input-3d-model") as HTMLInputElement;
const btnReset3d = document.getElementById("btn-reset-3d")!;
input3dModel?.addEventListener("change", async () => {
  const file = input3dModel.files?.[0];
  if (!file) return;
  try {
    const buf = await file.arrayBuffer();
    const res = viewport3d.loadCustomModel(file.name, buf);
    if (res.ok) {
      btnReset3d.classList.remove("hidden");
      showToast(`Loaded 3D chassis ${file.name} (${res.triangles.toLocaleString()} tris)`, "ok");
    } else {
      showToast(res.error || "Failed to parse 3D model", "err");
    }
  } catch (err) {
    showToast(`Failed to read 3D model: ${String(err)}`, "err");
  } finally {
    input3dModel.value = "";
  }
});
btnReset3d?.addEventListener("click", () => {
  viewport3d.resetDefaultRig();
  btnReset3d.classList.add("hidden");
  showToast("Restored built-in 3D rig", "info");
});

// === PHASE 2: ASTRO AUTONOMOUS AGENT ACTION EXECUTOR ===
async function executeAgentAction(action: AgentAction): Promise<{ ok: boolean; output: string; previousCode?: string }> {
  const a = action.args || {};
  try {
    switch (action.tool) {
      case "replace_sketch": {
        const code = String(a.code || "");
        if (!code) return { ok: false, output: "Empty code provided." };
        if (!activeFilePath) return { ok: false, output: "No active sketch file is open." };
        const originPath = activeFilePath;
        const originTab = openTabs.find((t) => t.path === originPath);
        const prevCode = editor.getContent();
        const prevTabContent = originTab?.content;
        const prevTabDirty = originTab?.dirty;
        try {
          sessionStorage.setItem("astro_last_agent_backup", JSON.stringify({ path: originPath, content: prevCode, ts: Date.now() }));
        } catch { /* ignore quota */ }
        editor.setContent(code);
        const saved = await saveActiveFile();
        if (!saved) {
          if (originTab) {
            originTab.content = prevTabContent ?? prevCode;
            originTab.dirty = prevTabDirty ?? true;
          }
          if (activeFilePath === originPath) {
            editor.setContent(prevCode);
          }
          renderEditorTabs();
          return { ok: false, output: "Failed to save sketch; previous editor content restored." };
        }
        runStaticLinter();
        return { ok: true, output: `Updated & saved ${originPath} (${code.split("\n").length} lines · backup ready).`, previousCode: prevCode };
      }
      case "insert_code": {
        const code = String(a.code || "");
        editor.insertAtCursor("\n" + code + "\n");
        runStaticLinter();
        return { ok: true, output: "Inserted snippet at cursor." };
      }
      case "compile_sketch": {
        const r = await runBuild("/api/compile");
        if (!r) return { ok: false, output: "No active sketch to compile." };
        return { ok: r.success, output: r.success ? `Compiled cleanly in ${r.duration_ms} ms.` : (r.stderr || r.stdout).slice(0, 1200) };
      }
      case "upload_sketch": {
        const r = await runBuild("/api/upload");
        if (!r) return { ok: false, output: "No active sketch to upload." };
        return { ok: r.success, output: r.success ? `Flashed in ${r.duration_ms} ms.` : (r.stderr || r.stdout).slice(0, 1200) };
      }
      case "select_board": {
        const target = boards.find((b) => b.id === a.board_id || b.fqbn === a.board_id);
        if (!target) return { ok: false, output: `Board '${a.board_id}' not found.` };
        selBoard.value = target.fqbn;
        updateBoardCard();
        return { ok: true, output: `Switched target board to ${target.name}.` };
      }
      case "install_library": {
        const name = String(a.name || "").trim();
        if (!name) return { ok: false, output: "Library name is required." };
        const r = await approvedFetch(
          "/api/libs/install",
          { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) },
          buildApprovalRequest("install_library", name, {}),
        );
        const parsed = await parseBuildResponse(r);
        return { ok: parsed.ok, output: parsed.ok ? `Installed ${name}` : (parsed.conflict ? parsed.message : parsed.result.stderr.slice(0, 600)) };
      }
      case "switch_view": {
        setViewMode(String(a.view || "code"));
        return { ok: true, output: `Switched IDE view to ${String(a.view || "code").toUpperCase()}.` };
      }
      case "load_lab_preset": {
        const preset = String(a.preset || "smart_servo") as Parameters<CircuitWorkbench["loadPreset"]>[0];
        setViewMode("lab");
        workbench.loadPreset(preset);
        return { ok: true, output: `Loaded Circuit Lab preset '${preset}'.` };
      }
      case "switch_transport": {
        const mode = String(a.mode || "demo").trim().toLowerCase();
        if (mode === "serial") {
          return { ok: false, output: "Serial transport requires an explicit port; select it in the toolbar." };
        }
        let r: Response;
        if (mode === "udp") {
          const addr = "0.0.0.0:9000";
          r = await approvedFetch(
            "/api/connect",
            { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode, udp_addr: addr, rate_hz: 1000 }) },
            buildApprovalRequest("connect_udp", addr, { mode: "udp", udp_addr: addr }),
          );
        } else {
          r = await fetch("/api/connect", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode, rate_hz: 1000 }) });
        }
        if (!r.ok) return { ok: false, output: `Failed to switch transport: ${await readApiError(r)}` };
        await fetchStatus();
        return { ok: true, output: `Switched telemetry transport to ${mode.toUpperCase()}.` };
      }
      case "set_pid": {
        for (const k of ["kp", "ki", "kd", "setpoint"]) {
          if (typeof a[k] === "number") sendCmd({ type: "set_param", name: k, value: a[k] });
        }
        return { ok: true, output: `Updated live PID parameters: ${JSON.stringify(a)}` };
      }
      case "send_serial": {
        const line = String(a.line || "");
        if (!line) return { ok: false, output: "Serial command line is required." };
        const r = await approvedFetch(
          "/api/serial/send",
          { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ line }) },
          buildApprovalRequest("serial_send", "serial", { line }),
        );
        if (!r.ok) return { ok: false, output: `Serial send failed: ${await readApiError(r)}` };
        return { ok: true, output: `Sent serial command: ${line}` };
      }
      case "run_usb_doctor": {
        const summary = await openUsbDoctor();
        return { ok: true, output: summary };
      }
      case "run_crash_doctor": {
        const summary = await runCrashScan(true);
        return { ok: true, output: summary };
      }
      case "add_composer_part": {
        const partId = String(a.part_id || "").toLowerCase();
        composerPanel.addPart(partId);
        return { ok: true, output: `Added '${partId}' to Hardware-to-Pin Composer.` };
      }
      case "inject_i2c_scanner": {
        setViewMode("code");
        replaceActiveEditorContent(I2C_SCANNER_SKETCH);
        return { ok: true, output: "Loaded 1-Click I2C Bus Scanner sketch into Editor." };
      }
      case "highlight_pin": {
        setViewMode("pinout");
        return { ok: true, output: `Opened 3D Pinout Explorer for ${String(a.pin || "board")}.` };
      }
      default:
        return { ok: false, output: `Unknown agent tool: ${action.tool}` };
    }
  } catch (err) {
    return { ok: false, output: String(err) };
  }
}

// === FLASH / RAM MEMORY USAGE BARS ===
function formatMemDelta(bytes: number): string {
  if (bytes === 0) return `<span class="mem-delta flat">±0B</span>`;
  const sign = bytes > 0 ? "+" : "";
  const cls = bytes > 0 ? "up" : "down";
  const txt = Math.abs(bytes) >= 1024 ? `${sign}${(bytes / 1024).toFixed(1)}KB` : `${sign}${bytes}B`;
  return `<span class="mem-delta ${cls}">${txt}</span>`;
}

function renderBuildMemoryBar(mem?: BuildMemoryUsage) {
  const el = document.getElementById("build-mem-bar");
  const symEl = document.getElementById("build-elf-symbols");
  if (!el) return;
  if (!mem) {
    el.innerHTML = `<span class="mono-dim">Compiler & Flash Output</span>`;
    if (symEl) { symEl.classList.add("hidden"); symEl.innerHTML = ""; }
    return;
  }
  const fCls = mem.flash_pct > 90 ? "crit" : mem.flash_pct > 75 ? "warn" : "";
  const rCls = mem.ram_pct > 90 ? "crit" : mem.ram_pct > 75 ? "warn" : "";
  const fDelta = mem.delta ? formatMemDelta(mem.delta.flash_delta) : "";
  const rDelta = mem.delta ? formatMemDelta(mem.delta.ram_delta) : "";
  el.innerHTML = `
    <span class="mem-meter">FLASH <strong>${mem.flash_pct.toFixed(0)}%</strong><span class="mem-track"><span class="mem-fill ${fCls}" style="width:${Math.min(100, mem.flash_pct)}%"></span></span><span class="mono-dim">${(mem.flash_used / 1024).toFixed(0)}/${(mem.flash_max / 1024).toFixed(0)}KB</span>${fDelta}</span>
    <span class="mem-meter">RAM <strong>${mem.ram_pct.toFixed(0)}%</strong><span class="mem-track"><span class="mem-fill ${rCls}" style="width:${Math.min(100, mem.ram_pct)}%"></span></span><span class="mono-dim">${(mem.ram_used / 1024).toFixed(0)}/${(mem.ram_max / 1024).toFixed(0)}KB</span>${rDelta}</span>
  `;
  if (symEl) {
    if (mem.top_symbols && mem.top_symbols.length > 0) {
      symEl.classList.remove("hidden");
      symEl.innerHTML = `<span class="mono-dim">ELF TOP BLOAT:</span>` + mem.top_symbols.slice(0, 8)
        .map((s) => `<span class="elf-sym-pill" title="Section: ${escapeHtml(s.section)}"><strong>${escapeHtml(s.name)}</strong> ${(s.size_bytes >= 1024 ? (s.size_bytes / 1024).toFixed(1) + "KB" : s.size_bytes + "B")} <em>${escapeHtml(s.section)}</em></span>`)
        .join("");
    } else {
      symEl.classList.add("hidden");
      symEl.innerHTML = "";
    }
  }
}

// === SERIAL FILTER BAR, REGEX, SAVE LOG, CUSTOM MACROS & SAMPLE CRASH TEST ===
document.querySelectorAll<HTMLButtonElement>("[data-sfilter]").forEach((btn) => {
  btn.addEventListener("click", () => {
    serialFilterMode = (btn.dataset.sfilter as typeof serialFilterMode) || "all";
    document.querySelectorAll("[data-sfilter]").forEach((b) => b.classList.toggle("active", b === btn));
    applySerialFilters();
  });
});
document.getElementById("serial-search")?.addEventListener("input", (e) => {
  serialSearchTerm = (e.target as HTMLInputElement).value.trim();
  applySerialFilters();
});
document.getElementById("serial-health-pill")?.addEventListener("click", () => {
  burnInReboots = 0; burnInWdt = 0; burnInBrownout = 0;
  const hp = document.getElementById("serial-health-pill");
  if (hp) { hp.textContent = "Reboots: 0 · WDT: 0 · Brownout: 0"; hp.style.color = ""; }
  showToast("Reset 24/7 burn-in stability counters", "info");
});
document.getElementById("btn-serial-regex")?.addEventListener("click", (e) => {
  serialRegexMode = !serialRegexMode;
  (e.currentTarget as HTMLElement).classList.toggle("active", serialRegexMode);
  applySerialFilters();
  showToast(serialRegexMode ? "Serial Regex filter ON" : "Serial Regex filter OFF", "info");
});
document.getElementById("btn-serial-save")?.addEventListener("click", () => {
  const lines = Array.from(serialLogEl.children).map((el) => (el as HTMLElement).dataset.raw || el.textContent || "");
  if (lines.length === 0) { showToast("Serial log is empty", "info"); return; }
  const blob = new Blob([lines.join("\n") + "\n"], { type: "text/plain" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `astro_serial_${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}.log`;
  a.click();
  URL.revokeObjectURL(url);
  showToast(`Saved ${lines.length} serial lines (.log)`, "ok");
});

const STORAGE_KEY_MACROS = "astro_serial_macros";
function loadCustomMacros(): { label: string; cmd: string }[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY_MACROS) || "[]");
    return Array.isArray(parsed) ? parsed.filter((m) => m && typeof m.label === "string" && typeof m.cmd === "string").slice(0, 8) : [];
  } catch {
    return [];
  }
}
function renderCustomMacros() {
  const bar = document.getElementById("serial-macro-bar");
  const addBtn = document.getElementById("btn-add-macro");
  if (!bar || !addBtn) return;
  bar.querySelectorAll(".custom-macro-pill").forEach((el) => el.remove());
  for (const m of loadCustomMacros()) {
    const btn = document.createElement("button");
    btn.className = "macro-pill custom-macro-pill";
    btn.textContent = m.label;
    btn.title = `${m.cmd} (Right-click to remove)`;
    btn.addEventListener("click", async () => {
      await sendSerialCommand(m.cmd);
    });
    btn.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
      const next = loadCustomMacros().filter((x) => !(x.label === m.label && x.cmd === m.cmd));
      try { localStorage.setItem(STORAGE_KEY_MACROS, JSON.stringify(next)); } catch { /* ignore */ }
      renderCustomMacros();
      showToast(`Removed macro '${m.label}'`, "info");
    });
    bar.insertBefore(btn, addBtn);
  }
}
renderCustomMacros();
document.getElementById("btn-add-macro")?.addEventListener("click", () => {
  const cmd = window.prompt("Enter Serial command to save as macro (e.g. SET setpoint 30 or CAL_IMU):");
  if (!cmd || !cmd.trim()) return;
  const label = window.prompt("Short button label (e.g. cal, sp=30):", cmd.trim().slice(0, 12)) || cmd.trim().slice(0, 12);
  const next = [...loadCustomMacros(), { label: label.trim().slice(0, 16), cmd: cmd.trim() }].slice(-8);
  try { localStorage.setItem(STORAGE_KEY_MACROS, JSON.stringify(next)); } catch { /* ignore */ }
  renderCustomMacros();
  showToast(`Saved serial macro '${label.trim()}'`, "ok");
});
document.getElementById("btn-copy-diag-report")?.addEventListener("click", async () => {
  const b = boards.find((x) => x.fqbn === selBoard.value);
  const serialLines = Array.from(serialLogEl.children)
    .slice(-50)
    .map((el) => (el as HTMLElement).dataset.raw || el.textContent || "");
  const lintSummary = latestLintIssues.length
    ? latestLintIssues.map((i) => `- [${i.severity.toUpperCase()}] Ln ${i.line} (${i.rule}): ${i.title}`).join("\n")
    : "- Clean (0 issues)";
  const report = [
    "# ASTRO Field Diagnostic Bundle",
    `- **Board**: ${b ? `${b.name} (\`${b.fqbn}\`)` : selBoard.value}`,
    `- **Active Sketch**: \`${activeFilePath || "none"}\``,
    `- **24/7 Burn-In Health**: Reboots=${burnInReboots}, WDT=${burnInWdt}, Brownout=${burnInBrownout}`,
    `- **Serial Heap**: ${document.getElementById("serial-heap-pill")?.textContent || "—"}`,
    "",
    "## Safety Linter Findings",
    lintSummary,
    "",
    "## Recent Serial Tail (last 50 lines)",
    "```text",
    serialLines.join("\n") || "(empty)",
    "```",
    "",
    "## Last Build Output",
    "```text",
    (buildLogEl.textContent || "").slice(-2500),
    "```",
  ].join("\n");
  try {
    await navigator.clipboard.writeText(report);
    showToast("Copied full Markdown Diagnostic Bundle to clipboard", "ok");
  } catch {
    showToast("Clipboard unavailable in this browser context", "err");
  }
});
document.getElementById("btn-test-crash")?.addEventListener("click", () => {
  const sample = [
    "rst:0xc (SW_CPU_RESET),boot:0x13 (SPI_FAST_FLASH_BOOT)",
    "Brownout detector was triggered",
    "Guru Meditation Error: Core 1 panic'ed (LoadProhibited). Exception was unhandled.",
    "Backtrace: 0x400d1a2c:0x3ffb2210 0x400d1b84:0x3ffb2230",
    "free_heap: 112000 max_alloc_heap: 48000",
  ];
  sample.forEach((l) => appendSerialLine(l));
  runCrashScan(true);
});

// === 1-CLICK TOOLCHAIN & BOARD CORE MANAGER ===
let toolchainInstallInFlight = false;
let toolchainInstallCoreId: string | null = null;
async function openToolchainManager() {
  openModal("modal-toolchain");
  const body = document.getElementById("toolchain-body")!;
  body.innerHTML = `<div class="mono-dim">Querying arduino-cli & installed board cores...</div>`;
  let data: any;
  try {
    const res = await fetch("/api/toolchain/cores");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    data = await res.json();
  } catch (err) {
    body.textContent = `Failed to query toolchain: ${String(err)}`;
    showToast("Toolchain query failed (server offline?)", "err");
    return;
  }
  const cliOk = !!data.arduino_cli;
  body.innerHTML = `
    <div class="diag-item ${cliOk ? "info" : "warning"}" style="margin-bottom:10px">
      <strong>${cliOk ? `OK: ${escapeHtml(data.arduino_cli)}` : "arduino-cli not found in PATH"}</strong>
      ${!cliOk ? `<div class="mono-dim">Install in PowerShell: <code>winget install ArduinoSA.CLI</code> then restart ASTRO.</div>` : ""}
    </div>
    <div style="display:flex;justify-content:flex-end;margin-bottom:8px">
      <button id="btn-toolchain-cancel" type="button" class="btn btn-ghost ${toolchainInstallInFlight ? "" : "hidden"}">CANCEL INSTALL</button>
    </div>
    ${(data.cores || [])
      .map(
        (c: any) => `
      <div class="placed-card" style="margin-bottom:8px;display:flex;align-items:center;justify-content:space-between;gap:10px">
        <div>
          <strong>${escapeHtml(c.name)}</strong> <span class="skill-badge">${escapeHtml(c.id)}</span>
          <div class="mono-dim">${escapeHtml(c.boards)} · Version: ${escapeHtml(c.version)}</div>
        </div>
        <button class="btn ${c.installed ? "btn-ghost" : "btn-flash"} btn-install-core" data-core="${escapeHtml(c.id)}" ${!cliOk || toolchainInstallInFlight ? "disabled" : ""}>${toolchainInstallInFlight && toolchainInstallCoreId === c.id ? "INSTALLING..." : c.installed ? "INSTALLED" : "INSTALL CORE"}</button>
      </div>`
      )
      .join("")}
  `;
  const toolchainCancelBtn = body.querySelector<HTMLButtonElement>("#btn-toolchain-cancel");
  toolchainCancelBtn?.addEventListener("click", async () => {
    if (!toolchainCancelBtn || toolchainCancelBtn.disabled) return;
    toolchainCancelBtn.disabled = true;
    toolchainCancelBtn.textContent = "CANCELLING...";
    const cancelled = await requestBuildCancel();
    if (cancelled) {
      showToast("Cancellation requested...", "info");
    } else {
      toolchainCancelBtn.disabled = false;
      toolchainCancelBtn.textContent = "CANCEL INSTALL";
      showToast("No active core install to cancel", "err");
    }
  });
  body.querySelectorAll<HTMLButtonElement>(".btn-install-core").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (toolchainInstallInFlight) return;
      const coreId = btn.dataset.core || "";
      toolchainInstallInFlight = true;
      toolchainInstallCoreId = coreId;
      body.querySelectorAll<HTMLButtonElement>(".btn-install-core").forEach((b) => { b.disabled = true; });
      btn.textContent = "INSTALLING...";
      if (toolchainCancelBtn) {
        toolchainCancelBtn.classList.remove("hidden");
        toolchainCancelBtn.disabled = false;
        toolchainCancelBtn.textContent = "CANCEL INSTALL";
      }
      showToast(`Installing ${coreId} core (may take 1–2 min)...`, "info");
      let refreshAfter = false;
      try {
        const r = await approvedFetch(
          "/api/toolchain/install-core",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ core_id: coreId }),
          },
          buildApprovalRequest("install_core", coreId, {}),
        );
        const parsed = await parseBuildResponse(r);
        const out = parsed.result;
        const cancelled = isCancelledBuildResult(out);
        buildLogEl.textContent = `${out.command ? `$ ${out.command}\n\n` : ""}${out.stdout}${out.stderr ? (out.stdout ? "\n" : "") + out.stderr : ""}`;
        if (parsed.ok) {
          showToast(`Installed ${coreId} core`, "ok");
          refreshAfter = true;
        } else if (cancelled) {
          showToast(`Core install cancelled: ${coreId}`, "info");
          refreshAfter = true;
        } else {
          btn.textContent = "RETRY";
          showToast(parsed.conflict ? parsed.message : `Core install failed: ${parsed.message}`, "err");
        }
      } catch (err) {
        btn.textContent = "RETRY";
        showToast(`Core install request failed: ${String(err)}`, "err");
      } finally {
        toolchainInstallInFlight = false;
        toolchainInstallCoreId = null;
        if (refreshAfter) {
          void openToolchainManager();
        } else {
          body.querySelectorAll<HTMLButtonElement>(".btn-install-core").forEach((b) => { b.disabled = false; });
          const currentCancelBtn = body.querySelector<HTMLButtonElement>("#btn-toolchain-cancel");
          if (currentCancelBtn) {
            currentCancelBtn.classList.add("hidden");
            currentCancelBtn.disabled = false;
            currentCancelBtn.textContent = "CANCEL INSTALL";
          }
        }
      }
    });
  });
}
sbToolchain.addEventListener("click", () => openToolchainManager());

// === QUICK AGENT COMMAND POPOVER (Ctrl+J) ===
function openQuickAgent() {
  openModal("modal-quick-agent");
  requestAnimationFrame(() => document.getElementById("inp-quick-agent")?.focus());
}
document.getElementById("btn-quick-agent")?.addEventListener("click", openQuickAgent);
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (closeAllOpenModals()) {
      e.preventDefault();
      return;
    }
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "j") {
    e.preventDefault();
    openQuickAgent();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "b") {
    e.preventDefault();
    if (!btnVerify.disabled) void runBuild("/api/compile");
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
    const target = e.target as HTMLElement | null;
    const tag = target?.tagName?.toLowerCase() || "";
    const inFormField = tag === "input" || tag === "textarea" || tag === "select" || !!target?.isContentEditable;
    if (!inFormField && !btnVerify.disabled) {
      e.preventDefault();
      void runBuild("/api/compile");
    }
  }
});
document.getElementById("form-quick-agent")?.addEventListener("submit", (e) => {
  e.preventDefault();
  const inp = document.getElementById("inp-quick-agent") as HTMLInputElement;
  const cmd = inp.value.trim();
  if (!cmd) return;
  inp.value = "";
  closeModal("modal-quick-agent");
  setViewMode("ai");
  aiAgent.triggerDiagnose(cmd, "firmware_architect");
});

// === CODE IDE PRO WORKSTATION: OUTLINE, BREADCRUMB, FIND/REPLACE, GOTO, DIFF, SETTINGS, DRAWER, BUILD ERRORS & HISTORY ===
function updateBreadcrumb() {
  const trail = document.getElementById("crumb-trail");
  if (!trail) return;
  if (!activeFilePath) {
    trail.innerHTML = `<span class="crumb-file">No file open</span>`;
    return;
  }
  const parts = activeFilePath.split("/");
  const fileHtml = parts
    .map((p, i) =>
      i < parts.length - 1
        ? `<span class="crumb-file">${escapeHtml(p)}</span><span class="crumb-sep">/</span>`
        : `<span class="crumb-file" style="color:#e2e8f0">${escapeHtml(p)}</span>`
    )
    .join("");
  const scopeSym = getScopeAtLine(latestSymbols, activeCursorLine);
  const scopeHtml = scopeSym
    ? `<span class="crumb-sep">&rsaquo;</span><button class="crumb-scope" id="btn-crumb-scope" title="Click to view in Outline">${escapeHtml(scopeSym.name)}()</button>`
    : "";
  trail.innerHTML = `${fileHtml}${scopeHtml}`;
  trail.querySelector("#btn-crumb-scope")?.addEventListener("click", () => {
    openRightDrawerTab("outline");
    if (scopeSym) editor.jumpToLine(scopeSym.line);
  });
}

function renderOutline() {
  const listEl = document.getElementById("outline-list");
  if (!listEl) return;
  const q = ((document.getElementById("outline-filter") as HTMLInputElement | null)?.value || "").trim().toLowerCase();
  const filtered = q
    ? latestSymbols.filter((s) => s.name.toLowerCase().includes(q) || s.kind.toLowerCase().includes(q))
    : latestSymbols;
  if (filtered.length === 0) {
    listEl.innerHTML = `<div class="mono-dim" style="padding:8px">No symbols found</div>`;
    return;
  }
  const badgeLabel: Record<CppSymbol["kind"], string> = {
    setup: "SETUP",
    loop: "LOOP",
    function: "FN",
    struct: "STRUCT",
    class: "CLASS",
    enum: "ENUM",
    macro: "DEF",
  };
  listEl.innerHTML = "";
  for (const sym of filtered) {
    const btn = document.createElement("button");
    btn.className = "outline-item";
    btn.title = sym.signature;
    btn.innerHTML = `<span class="sym-badge sym-${sym.kind}">${badgeLabel[sym.kind]}</span><span class="sym-name">${escapeHtml(sym.name)}</span><span class="sym-line">:${sym.line}</span>`;
    btn.addEventListener("click", () => editor.jumpToLine(sym.line));
    listEl.appendChild(btn);
  }
}

function renderDrawerProblems() {
  const listEl = document.getElementById("drawer-problems-list");
  const countEl = document.getElementById("drawer-prob-count");
  const sumEl = document.getElementById("drawer-prob-summary");
  const fixBtn = document.getElementById("btn-drawer-fix-all") as HTMLButtonElement | null;
  const total = latestLintIssues.length + latestCompilerDiags.length;
  const safeCount = latestLintIssues.filter((i) => i.safeFix && i.applyFix).length;
  if (countEl) {
    countEl.textContent = String(total);
    countEl.classList.toggle("has-issues", total > 0);
  }
  if (sumEl) sumEl.textContent = `${total} issue${total === 1 ? "" : "s"}`;
  if (fixBtn) {
    fixBtn.disabled = safeCount === 0;
    fixBtn.textContent = safeCount > 0 ? `FIX SAFE (${safeCount})` : "FIX SAFE";
  }
  if (!listEl) return;
  if (total === 0) {
    listEl.innerHTML = `<div class="mono-dim" style="padding:8px;color:#86efac">No compiler or linter issues.</div>`;
    return;
  }
  listEl.innerHTML = "";
  for (const cd of latestCompilerDiags) {
    const row = document.createElement("div");
    row.className = `diag-item ${cd.severity === "error" ? "error" : "warning"}`;
    row.style.padding = "6px 8px";
    row.innerHTML = `<div class="diag-head"><span class="diag-line">Ln ${cd.line}:${cd.col}</span><strong>${escapeHtml(cd.message)}</strong></div>`;
    row.style.cursor = "pointer";
    row.addEventListener("click", () => editor.jumpToLine(cd.line, cd.col));
    listEl.appendChild(row);
  }
  for (const issue of latestLintIssues) {
    const row = document.createElement("div");
    row.className = `diag-item ${escapeHtml(issue.severity)}`;
    row.style.padding = "6px 8px";
    row.innerHTML = `
      <div class="diag-head"><span class="diag-line">Ln ${issue.line}</span><strong>${escapeHtml(issue.title)}</strong></div>
      <div class="diag-btns" style="margin-top:4px">
        <button class="btn btn-ghost btn-jump" style="padding:2px 6px;font-size:9.5px">JUMP</button>
        ${issue.fixLabel ? `<button class="btn btn-verify btn-fix" style="padding:2px 6px;font-size:9.5px">${escapeHtml(issue.fixLabel)}</button>` : ""}
      </div>
    `;
    row.querySelector(".btn-jump")?.addEventListener("click", () => editor.jumpToLine(issue.line));
    row.querySelector(".btn-fix")?.addEventListener("click", () => {
      if (!issue.applyFix) return;
      const updated = issue.applyFix(editor.getContent());
      editor.setContent(updated);
      const tab = openTabs.find((t) => t.path === activeFilePath);
      if (tab) { tab.content = updated; tab.dirty = updated !== tab.savedContent; renderEditorTabs(); }
      runStaticLinter();
      refreshCodeIntelligence();
      showToast(`Applied: ${issue.fixLabel}`, "ok");
    });
    listEl.appendChild(row);
  }
}

function renderDrawerPins() {
  const host = document.getElementById("drawer-pins-table");
  const sumEl = document.getElementById("drawer-pins-summary");
  if (!host) return;
  const b = boards.find((x) => x.fqbn === selBoard.value);
  const boardId = b?.id || "esp32";
  const pins = extractSketchPinUsage(editor.getContent(), boardId);
  const conflicts = pins.filter((p) => p.conflict || p.hazard === "flash-fatal" || p.hazard === "input-only").length;
  if (sumEl) {
    sumEl.textContent = conflicts > 0 ? `${pins.length} pins · ${conflicts} hazard/conflict` : `${pins.length} pins used`;
    sumEl.style.color = conflicts > 0 ? "#fda4af" : "";
  }
  if (pins.length === 0) {
    host.innerHTML = `<div class="mono-dim" style="padding:8px">No GPIO pins detected in active sketch.</div>`;
    return;
  }
  host.innerHTML = "";
  for (const p of pins) {
    const cls = p.conflict ? "conflict" : p.hazard !== "none" ? p.hazard : "";
    const row = document.createElement("div");
    row.className = `pin-usage-row ${cls}`;
    const statusBadge = p.conflict
      ? `<span class="wb-pin-badge conflict">CONFLICT</span>`
      : p.hazard === "flash-fatal"
      ? `<span class="wb-pin-badge conflict">SPI FLASH</span>`
      : p.hazard === "input-only"
      ? `<span class="wb-pin-badge conflict">IN-ONLY</span>`
      : p.hazard === "strapping"
      ? `<span class="wb-pin-badge shared">STRAP</span>`
      : `<span class="wb-pin-badge used">OK</span>`;
    row.innerHTML = `
      <div class="pin-usage-top"><strong>${escapeHtml(p.pin)}</strong>${statusBadge}</div>
      <div class="pin-usage-meta">${escapeHtml(p.aliases.join(", ") || "direct")} · ${escapeHtml(p.modes.join("/") || "REF")} · Ln ${p.lines.slice(0, 3).join(",")}</div>
      ${p.hazardNote ? `<div style="color:#fda4af;font-size:9.5px">${escapeHtml(p.hazardNote)}</div>` : ""}
    `;
    row.addEventListener("click", () => editor.jumpToLine(p.lines[0] || 1));
    host.appendChild(row);
  }
}

function renderDrawerSnippets() {
  const host = document.getElementById("drawer-snippets-list");
  if (!host) return;
  const q = ((document.getElementById("snippets-filter") as HTMLInputElement | null)?.value || "").trim().toLowerCase();
  const entries = Object.entries(ROBOTICS_SNIPPETS).filter(
    ([name, body]) => !q || name.toLowerCase().includes(q) || body.toLowerCase().includes(q)
  );
  host.innerHTML = "";
  for (const [name, code] of entries) {
    const firstComment = (code.split("\n")[0] || "").replace(/^\/\/\s*/, "").trim();
    const card = document.createElement("button");
    card.className = "snippet-card";
    card.innerHTML = `<span class="snippet-card-title">${escapeHtml(name)}</span><span class="snippet-card-sub">${escapeHtml(firstComment.slice(0, 56))}</span>`;
    card.addEventListener("click", () => {
      editor.insertAtCursor(`\n${code}\n`);
      runStaticLinter();
      refreshCodeIntelligence();
      showToast(`Inserted: ${name}`, "ok");
    });
    host.appendChild(card);
  }
}

function renderOutlineTodos(src: string) {
  const wrap = document.getElementById("outline-todos-wrap");
  const list = document.getElementById("outline-todo-list");
  const cnt = document.getElementById("outline-todo-count");
  if (!wrap || !list) return;
  const todos = extractTodoTags(src);
  if (cnt) cnt.textContent = String(todos.length);
  if (todos.length === 0) {
    wrap.classList.add("hidden");
    list.innerHTML = "";
    return;
  }
  wrap.classList.remove("hidden");
  list.innerHTML = "";
  for (const td of todos) {
    const btn = document.createElement("button");
    btn.className = "outline-item";
    btn.title = `Line ${td.line}: ${td.text}`;
    btn.innerHTML = `<span class="sym-badge todo-badge-${td.tag}">${td.tag}</span><span class="sym-name">${escapeHtml(td.text)}</span><span class="sym-line">:${td.line}</span>`;
    btn.addEventListener("click", () => editor.jumpToLine(td.line));
    list.appendChild(btn);
  }
}

function updateBaudMismatchWarning(src: string) {
  const pill = document.getElementById("serial-baud-warn");
  if (!pill || !selBaud) return;
  const sketchBaud = detectSketchBaudRate(src);
  const monBaud = parseInt(selBaud.value, 10) || 115200;
  if (sketchBaud && sketchBaud !== monBaud) {
    pill.classList.remove("hidden");
    pill.innerHTML = `<span>Baud mismatch: sketch=${sketchBaud}</span><button type="button" class="btn btn-ghost" id="btn-sync-baud" style="padding:0 5px;font-size:9px;color:#fef08a">SYNC</button>`;
    pill.querySelector("#btn-sync-baud")?.addEventListener("click", () => {
      if (!Array.from(selBaud.options).some((o) => o.value === String(sketchBaud))) {
        const opt = document.createElement("option");
        opt.value = String(sketchBaud);
        opt.textContent = String(sketchBaud);
        selBaud.appendChild(opt);
      }
      selBaud.value = String(sketchBaud);
      selBaud.dispatchEvent(new Event("change"));
      updateBaudMismatchWarning(editor.getContent());
      showToast(`Synced Serial Monitor baud to ${sketchBaud}`, "ok");
    });
  } else {
    pill.classList.add("hidden");
    pill.innerHTML = "";
  }
}

function refreshCodeIntelligence() {
  const src = editor.getContent();
  latestSymbols = extractCppSymbols(src);
  updateBreadcrumb();
  renderOutline();
  renderOutlineTodos(src);
  renderDrawerPins();
  updateBaudMismatchWarning(src);

  const metrics = computeSketchMetrics(src);
  const mEl = document.getElementById("crumb-metrics");
  if (mEl) {
    const ramTxt = metrics.estimatedStaticRamBytes >= 1024
      ? `${(metrics.estimatedStaticRamBytes / 1024).toFixed(1)}KB`
      : `${metrics.estimatedStaticRamBytes}B`;
    mEl.textContent = `${metrics.totalLines} ln · ${metrics.functions} fn · ~${ramTxt} RAM`;
  }

  if (!document.getElementById("editor-diff-view")?.classList.contains("hidden")) {
    renderUnsavedDiff();
  }

  if (autoSaveEnabled && activeFilePath) {
    const tab = openTabs.find((t) => t.path === activeFilePath);
    if (tab?.dirty) {
      if (autoSaveTimer !== null) window.clearTimeout(autoSaveTimer);
      autoSaveTimer = window.setTimeout(() => {
        autoSaveTimer = null;
        void saveActiveFile();
      }, 1500);
    }
  }
}

function runFixAllSafeIssues() {
  const b = boards.find((x) => x.fqbn === selBoard.value);
  const boardId = b?.id || "esp32";
  const res = applyAllSafeLintFixes(editor.getContent(), boardId);
  if (res.appliedCount === 0) {
    showToast("No safe auto-fixable issues found", "info");
    return;
  }
  editor.setContent(res.code);
  const tab = openTabs.find((t) => t.path === activeFilePath);
  if (tab) { tab.content = res.code; tab.dirty = res.code !== tab.savedContent; renderEditorTabs(); }
  runStaticLinter();
  refreshCodeIntelligence();
  showToast(`Fixed ${res.appliedCount} safe issue(s)`, "ok");
}

function renderBuildErrorsStrip() {
  const strip = document.getElementById("build-errors-list");
  const badge = document.getElementById("build-err-badge");
  const errCount = latestCompilerDiags.filter((d) => d.severity === "error").length;
  if (badge) {
    badge.textContent = String(errCount);
    badge.classList.toggle("has-issues", errCount > 0);
  }
  if (!strip) return;
  if (latestCompilerDiags.length === 0) {
    strip.classList.add("hidden");
    strip.innerHTML = "";
    return;
  }
  strip.classList.remove("hidden");
  strip.innerHTML = "";
  for (const cd of latestCompilerDiags.slice(0, 30)) {
    const btn = document.createElement("button");
    btn.className = `build-err-row ${cd.severity}`;
    const shortFile = cd.file.split(/[\\/]/).pop() || cd.file;
    btn.innerHTML = `<span class="build-err-loc">${escapeHtml(shortFile)}:${cd.line}:${cd.col}</span><span>${escapeHtml(cd.message)}</span>`;
    btn.addEventListener("click", () => {
      setViewMode(appEl.dataset.view === "split" ? "split" : "code");
      editor.jumpToLine(cd.line, cd.col);
    });
    strip.appendChild(btn);
  }
}

function renderBuildHistory() {
  const host = document.getElementById("build-history-list");
  if (!host) return;
  if (buildHistory.length === 0) {
    host.innerHTML = `<div class="mono-dim">No builds recorded yet.</div>`;
    return;
  }
  host.innerHTML = buildHistory
    .map((h) => {
      const t = new Date(h.timestamp).toLocaleTimeString("en-US", { hour12: false });
      const fStr =
        typeof h.flashUsed === "number"
          ? `Flash ${(h.flashUsed / 1024).toFixed(1)}KB${typeof h.flashDelta === "number" ? ` (${h.flashDelta >= 0 ? "+" : ""}${h.flashDelta}B)` : ""}`
          : "";
      const rStr =
        typeof h.ramUsed === "number"
          ? `RAM ${(h.ramUsed / 1024).toFixed(1)}KB${typeof h.ramDelta === "number" ? ` (${h.ramDelta >= 0 ? "+" : ""}${h.ramDelta}B)` : ""}`
          : "";
      return `
        <div class="build-hist-row ${h.success ? "ok" : "fail"}">
          <div style="display:flex;justify-content:space-between;gap:8px">
            <strong>${h.success ? "OK" : "FAIL"} · ${escapeHtml(h.file.split("/").pop() || h.file)}</strong>
            <span class="mono-dim">${t} · ${h.durationMs}ms</span>
          </div>
          <div class="mono-dim">${escapeHtml([fStr, rStr, h.errorCount ? `${h.errorCount} err` : ""].filter(Boolean).join(" · ") || h.board)}</div>
        </div>`;
    })
    .join("");
}

// Collapsible Right Drawer
const rightDrawerEl = document.getElementById("code-right-drawer");
const btnToggleDrawer = document.getElementById("btn-toggle-drawer");
function openRightDrawerTab(tab: "outline" | "problems" | "pins" | "snippets" | "tools") {
  rightDrawerEl?.classList.remove("collapsed");
  btnToggleDrawer?.classList.add("active");
  document.querySelectorAll(".drawer-tab").forEach((b) => b.classList.toggle("active", (b as HTMLElement).dataset.drawer === tab));
  ["outline", "problems", "pins", "snippets", "tools"].forEach((id) => {
    document.getElementById(`drawer-${id}`)?.classList.toggle("active", id === tab);
  });
  if (tab === "tools") {
    renderBitwiseLab();
    renderPartitionAnalyzer();
  }
}
function toggleRightDrawer() {
  if (!rightDrawerEl) return;
  const collapsed = rightDrawerEl.classList.toggle("collapsed");
  btnToggleDrawer?.classList.toggle("active", !collapsed);
  saveStoredString("astro_code_drawer_collapsed", collapsed ? "1" : "0");
}
if (loadStoredString("astro_code_drawer_collapsed") === "1") {
  rightDrawerEl?.classList.add("collapsed");
  btnToggleDrawer?.classList.remove("active");
}
btnToggleDrawer?.addEventListener("click", toggleRightDrawer);
document.querySelectorAll(".drawer-tab").forEach((b) => {
  b.addEventListener("click", () =>
    openRightDrawerTab(((b as HTMLElement).dataset.drawer as "outline" | "problems" | "pins" | "snippets" | "tools") || "outline")
  );
});
document.getElementById("outline-filter")?.addEventListener("input", renderOutline);
document.getElementById("snippets-filter")?.addEventListener("input", renderDrawerSnippets);
document.getElementById("btn-lint-fix-all")?.addEventListener("click", runFixAllSafeIssues);
document.getElementById("btn-drawer-fix-all")?.addEventListener("click", runFixAllSafeIssues);
document.getElementById("btn-serial-panic-jump")?.addEventListener("click", () => {
  document.getElementById("serial-panic-banner")?.classList.add("hidden");
  void runCrashScan(true);
});

// Floating Find & Replace Bar (Ctrl+F / Ctrl+H)
const findBarEl = document.getElementById("editor-find-bar");
const inpFindQuery = document.getElementById("inp-find-query") as HTMLInputElement | null;
const inpReplaceText = document.getElementById("inp-replace-text") as HTMLInputElement | null;
const findReplaceRow = document.getElementById("find-replace-row");
const findMatchCountEl = document.getElementById("find-match-count");
let findCase = false;
let findWord = false;
let findRegex = false;

function syncEditorSearch() {
  if (!inpFindQuery) return;
  const res = editor.applySearch({
    search: inpFindQuery.value,
    replace: inpReplaceText?.value ?? "",
    caseSensitive: findCase,
    wholeWord: findWord,
    regexp: findRegex,
  });
  inpFindQuery.classList.toggle("invalid", !res.valid);
  if (findMatchCountEl) {
    findMatchCountEl.textContent = res.valid ? `${res.current}/${res.total}` : "ERR";
  }
}
function openFindBar(withReplace: boolean) {
  document.getElementById("editor-goto-bar")?.classList.add("hidden");
  findBarEl?.classList.remove("hidden");
  findReplaceRow?.classList.toggle("hidden", !withReplace);
  requestAnimationFrame(() => {
    inpFindQuery?.focus();
    inpFindQuery?.select();
    syncEditorSearch();
  });
}
function closeFindBar() {
  findBarEl?.classList.add("hidden");
  editor.clearSearch();
  editor.focus();
}
document.getElementById("btn-editor-find")?.addEventListener("click", () => openFindBar(true));
document.getElementById("btn-find-close")?.addEventListener("click", closeFindBar);
inpFindQuery?.addEventListener("input", syncEditorSearch);
inpReplaceText?.addEventListener("input", syncEditorSearch);
inpFindQuery?.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { e.preventDefault(); closeFindBar(); }
  else if (e.key === "Enter") { e.preventDefault(); if (e.shiftKey) editor.findPrevMatch(); else editor.findNextMatch(); syncEditorSearch(); }
});
inpReplaceText?.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { e.preventDefault(); closeFindBar(); }
  else if (e.key === "Enter") { e.preventDefault(); editor.replaceCurrentMatch(); syncEditorSearch(); }
});
document.getElementById("btn-find-case")?.addEventListener("click", (e) => { findCase = !findCase; (e.currentTarget as HTMLElement).classList.toggle("active", findCase); syncEditorSearch(); });
document.getElementById("btn-find-word")?.addEventListener("click", (e) => { findWord = !findWord; (e.currentTarget as HTMLElement).classList.toggle("active", findWord); syncEditorSearch(); });
document.getElementById("btn-find-regex")?.addEventListener("click", (e) => { findRegex = !findRegex; (e.currentTarget as HTMLElement).classList.toggle("active", findRegex); syncEditorSearch(); });
document.getElementById("btn-find-next")?.addEventListener("click", () => { editor.findNextMatch(); syncEditorSearch(); });
document.getElementById("btn-find-prev")?.addEventListener("click", () => { editor.findPrevMatch(); syncEditorSearch(); });
document.getElementById("btn-replace-one")?.addEventListener("click", () => { editor.replaceCurrentMatch(); syncEditorSearch(); });
document.getElementById("btn-replace-all")?.addEventListener("click", () => { editor.replaceAllMatches(); syncEditorSearch(); showToast("Replaced all matches", "ok"); });

// Floating Go to Line Bar (Ctrl+G)
const gotoBarEl = document.getElementById("editor-goto-bar");
const inpGotoLine = document.getElementById("inp-goto-line") as HTMLInputElement | null;
function openGotoBar() {
  findBarEl?.classList.add("hidden");
  gotoBarEl?.classList.remove("hidden");
  if (inpGotoLine) inpGotoLine.value = String(activeCursorLine);
  requestAnimationFrame(() => { inpGotoLine?.focus(); inpGotoLine?.select(); });
}
function runGotoLine() {
  const raw = (inpGotoLine?.value || "").trim();
  const [lnStr, colStr] = raw.split(":");
  const ln = parseInt(lnStr, 10);
  const col = parseInt(colStr || "1", 10) || 1;
  if (Number.isFinite(ln) && ln >= 1) {
    editor.jumpToLine(ln, col);
    gotoBarEl?.classList.add("hidden");
  }
}
document.getElementById("btn-crumb-goto")?.addEventListener("click", openGotoBar);
document.getElementById("btn-crumb-bm")?.addEventListener("click", () => editor.nextBookmark());
document.getElementById("btn-goto-go")?.addEventListener("click", runGotoLine);
document.getElementById("btn-goto-close")?.addEventListener("click", () => { gotoBarEl?.classList.add("hidden"); editor.focus(); });
inpGotoLine?.addEventListener("keydown", (e) => {
  if (e.key === "Enter") { e.preventDefault(); runGotoLine(); }
  else if (e.key === "Escape") { e.preventDefault(); gotoBarEl?.classList.add("hidden"); editor.focus(); }
});

// Auto-Format Button (Alt+Shift+F)
document.getElementById("btn-editor-format")?.addEventListener("click", () => {
  if (editor.formatCode()) {
    runStaticLinter();
    refreshCodeIntelligence();
    showToast("Formatted C/C++ code", "ok");
  } else {
    showToast("Code is already cleanly formatted", "info");
  }
});

// Unsaved Diff vs Disk Overlay
function renderUnsavedDiff() {
  const body = document.getElementById("editor-diff-body");
  const stats = document.getElementById("diff-view-stats");
  if (!body) return;
  const tab = openTabs.find((t) => t.path === activeFilePath);
  if (!tab) {
    body.innerHTML = `<div class="diff-row-ctx">No active file open.</div>`;
    return;
  }
  const diff = computeLineDiff(tab.savedContent, editor.getContent(), 500);
  if (stats) stats.innerHTML = `<span class="diff-stat-add">+${diff.added}</span> / <span class="diff-stat-del">-${diff.removed}</span>`;
  if (diff.added === 0 && diff.removed === 0) {
    body.innerHTML = `<div class="diff-row-ctx" style="padding:14px">No unsaved changes relative to last saved version on disk.</div>`;
    return;
  }
  body.innerHTML = diff.lines
    .map((l) => {
      const prefix = l.kind === "add" ? "+ " : l.kind === "del" ? "- " : "  ";
      return `<div class="diff-row-${l.kind}">${escapeHtml(prefix + l.text)}</div>`;
    })
    .join("");
}
function toggleUnsavedDiffView() {
  const view = document.getElementById("editor-diff-view");
  const btn = document.getElementById("btn-editor-diff");
  if (!view) return;
  const opening = view.classList.contains("hidden");
  view.classList.toggle("hidden", !opening);
  btn?.classList.toggle("active", opening);
  if (opening) renderUnsavedDiff();
}
document.getElementById("btn-editor-diff")?.addEventListener("click", toggleUnsavedDiffView);
document.getElementById("btn-diff-close")?.addEventListener("click", () => {
  document.getElementById("editor-diff-view")?.classList.add("hidden");
  document.getElementById("btn-editor-diff")?.classList.remove("active");
});
document.getElementById("btn-diff-revert")?.addEventListener("click", () => {
  const tab = openTabs.find((t) => t.path === activeFilePath);
  if (!tab) return;
  if (!window.confirm(`Revert "${tab.name}" to last saved version on disk?`)) return;
  editor.setContent(tab.savedContent);
  tab.content = tab.savedContent;
  tab.dirty = false;
  saveStatusEl.textContent = "Saved";
  renderEditorTabs();
  runStaticLinter();
  refreshCodeIntelligence();
  document.getElementById("editor-diff-view")?.classList.add("hidden");
  document.getElementById("btn-editor-diff")?.classList.remove("active");
  showToast(`Reverted ${tab.name} to disk`, "info");
});

// Editor Settings Glass Popover + Build History Popover
const edSettingsPop = document.getElementById("editor-settings-popover");
const buildHistPop = document.getElementById("build-history-popover");
document.getElementById("btn-editor-settings-pop")?.addEventListener("click", (e) => {
  e.stopPropagation();
  edSettingsPop?.classList.toggle("hidden");
  buildHistPop?.classList.add("hidden");
});
document.getElementById("btn-build-history-pop")?.addEventListener("click", (e) => {
  e.stopPropagation();
  renderBuildHistory();
  buildHistPop?.classList.toggle("hidden");
  edSettingsPop?.classList.add("hidden");
});
document.addEventListener("click", (e) => {
  const t = e.target as Node;
  if (edSettingsPop && !edSettingsPop.contains(t) && t !== document.getElementById("btn-editor-settings-pop")) {
    edSettingsPop.classList.add("hidden");
  }
  if (buildHistPop && !buildHistPop.contains(t) && t !== document.getElementById("btn-build-history-pop")) {
    buildHistPop.classList.add("hidden");
  }
});

function syncEditorSettingsUi() {
  const s = editor.getSettings();
  const fontVal = document.getElementById("val-ed-font");
  if (fontVal) fontVal.textContent = `${s.fontSize}px`;
  const wrapBtn = document.getElementById("btn-ed-wrap");
  if (wrapBtn) { wrapBtn.textContent = s.wordWrap ? "ON" : "OFF"; wrapBtn.classList.toggle("active", s.wordWrap); }
  const wsBtn = document.getElementById("btn-ed-ws");
  if (wsBtn) { wsBtn.textContent = s.showWhitespace ? "ON" : "OFF"; wsBtn.classList.toggle("active", s.showWhitespace); }
  const mmBtn = document.getElementById("btn-ed-minimap");
  if (mmBtn) { mmBtn.textContent = s.showMinimap ? "ON" : "OFF"; mmBtn.classList.toggle("active", s.showMinimap); }
}
// Restore saved editor settings
try {
  const savedEd = JSON.parse(localStorage.getItem("astro_editor_settings") || "null");
  if (savedEd && typeof savedEd === "object") editor.applySettings(savedEd);
} catch { /* ignore */ }
syncEditorSettingsUi();
const persistEdSettings = () => {
  syncEditorSettingsUi();
  try { localStorage.setItem("astro_editor_settings", JSON.stringify(editor.getSettings())); } catch { /* ignore */ }
};
document.getElementById("btn-ed-font-dec")?.addEventListener("click", () => { editor.applySettings({ fontSize: Math.max(11, editor.getSettings().fontSize - 1) }); persistEdSettings(); });
document.getElementById("btn-ed-font-inc")?.addEventListener("click", () => { editor.applySettings({ fontSize: Math.min(20, editor.getSettings().fontSize + 1) }); persistEdSettings(); });
document.getElementById("btn-ed-wrap")?.addEventListener("click", () => { editor.applySettings({ wordWrap: !editor.getSettings().wordWrap }); persistEdSettings(); });
document.getElementById("btn-ed-ws")?.addEventListener("click", () => { editor.applySettings({ showWhitespace: !editor.getSettings().showWhitespace }); persistEdSettings(); });
document.getElementById("btn-ed-minimap")?.addEventListener("click", () => { editor.applySettings({ showMinimap: !editor.getSettings().showMinimap }); persistEdSettings(); });
document.getElementById("btn-ed-fold-all")?.addEventListener("click", () => { editor.foldAllBlocks(); edSettingsPop?.classList.add("hidden"); });
document.getElementById("btn-ed-unfold-all")?.addEventListener("click", () => { editor.unfoldAllBlocks(); edSettingsPop?.classList.add("hidden"); });
document.getElementById("btn-ed-goto")?.addEventListener("click", () => { edSettingsPop?.classList.add("hidden"); openGotoBar(); });
document.getElementById("btn-ed-bm")?.addEventListener("click", () => { editor.toggleBookmark(); edSettingsPop?.classList.add("hidden"); });

// === CODE IDE PRO v2 CONTROLLERS (Sidebar Collapse, Multi-File Search, Zen Mode, Auto-Save, Quick Edits, Bitwise Lab, ESP32 Partition Analyzer, Serial Pro v2) ===

// 1. Auto-Save Toggle (persisted)
const btnEdAutosave = document.getElementById("btn-ed-autosave");
const autosavePill = document.getElementById("autosave-pill");
function syncAutoSaveUi() {
  if (btnEdAutosave) {
    btnEdAutosave.textContent = autoSaveEnabled ? "ON" : "OFF";
    btnEdAutosave.classList.toggle("active", autoSaveEnabled);
  }
  autosavePill?.classList.toggle("hidden", !autoSaveEnabled);
}
autoSaveEnabled = loadStoredString("astro_editor_autosave") === "1";
syncAutoSaveUi();
btnEdAutosave?.addEventListener("click", () => {
  autoSaveEnabled = !autoSaveEnabled;
  saveStoredString("astro_editor_autosave", autoSaveEnabled ? "1" : "0");
  syncAutoSaveUi();
  showToast(autoSaveEnabled ? "Auto-Save enabled (1.5s debounce)" : "Auto-Save disabled", "info");
});

// 2. Quick Edit Actions in Settings Popover
document.getElementById("btn-ed-dup-line")?.addEventListener("click", () => { editor.duplicateLine(); edSettingsPop?.classList.add("hidden"); });
document.getElementById("btn-ed-comment")?.addEventListener("click", () => { editor.toggleLineComment(); edSettingsPop?.classList.add("hidden"); });
document.getElementById("btn-ed-sort")?.addEventListener("click", () => {
  const ok = editor.sortSelectedLines();
  edSettingsPop?.classList.add("hidden");
  showToast(ok ? "Sorted selected lines" : "Select 2+ lines to sort", ok ? "ok" : "info");
});
document.getElementById("btn-ed-pragma")?.addEventListener("click", () => {
  editor.insertHeaderGuard();
  edSettingsPop?.classList.add("hidden");
  showToast("Inserted #pragma once header guard", "ok");
});

// 3. Collapsible Explorer Sidebar (Ctrl+B) & FILES | SEARCH Multi-File Workspace Search (Ctrl+Shift+F)
const codeSidebarEl = document.getElementById("code-sidebar");
const btnToggleSidebar = document.getElementById("btn-toggle-sidebar");
function toggleExplorerSidebar() {
  if (!codeSidebarEl) return;
  const collapsed = codeSidebarEl.classList.toggle("collapsed");
  btnToggleSidebar?.classList.toggle("active", !collapsed);
  saveStoredString("astro_code_sidebar_collapsed", collapsed ? "1" : "0");
}
if (loadStoredString("astro_code_sidebar_collapsed") === "1") {
  codeSidebarEl?.classList.add("collapsed");
  btnToggleSidebar?.classList.remove("active");
}
btnToggleSidebar?.addEventListener("click", toggleExplorerSidebar);

function setSidebarMode(mode: "files" | "search") {
  codeSidebarEl?.classList.remove("collapsed");
  btnToggleSidebar?.classList.add("active");
  document.querySelectorAll(".sb-seg").forEach((b) => b.classList.toggle("active", (b as HTMLElement).dataset.sbMode === mode));
  document.getElementById("sb-files-pane")?.classList.toggle("active", mode === "files");
  document.getElementById("sb-search-pane")?.classList.toggle("active", mode === "search");
  if (mode === "search") {
    requestAnimationFrame(() => document.getElementById("ws-global-search")?.focus());
  }
}
document.querySelectorAll(".sb-seg").forEach((b) => {
  b.addEventListener("click", () => setSidebarMode(((b as HTMLElement).dataset.sbMode as "files" | "search") || "files"));
});

let wsSearchRegex = false;
const wsFileCache = new Map<string, string>();
let wsSearchDebounce: number | null = null;

async function runWorkspaceGlobalSearch() {
  const q = ((document.getElementById("ws-global-search") as HTMLInputElement | null)?.value || "").trim();
  const statusEl = document.getElementById("ws-search-status");
  const listEl = document.getElementById("ws-search-results");
  if (!listEl || !statusEl) return;
  if (!q) {
    statusEl.textContent = "Type to search across workspace";
    listEl.innerHTML = "";
    return;
  }
  statusEl.textContent = "Searching workspace...";
  const filesToSearch: { path: string; content: string }[] = [];
  const fileEntries = workspaceFiles.filter((f) => !f.is_dir).slice(0, 40);
  for (const f of fileEntries) {
    const openTab = openTabs.find((t) => t.path === f.path);
    if (openTab) {
      filesToSearch.push({ path: f.path, content: openTab.content });
      continue;
    }
    if (wsFileCache.has(f.path)) {
      filesToSearch.push({ path: f.path, content: wsFileCache.get(f.path)! });
      continue;
    }
    try {
      const r = await fetch(`/api/file?path=${encodeURIComponent(f.path)}`);
      if (r.ok) {
        const d = await r.json();
        const content = typeof d?.content === "string" ? d.content : "";
        wsFileCache.set(f.path, content);
        filesToSearch.push({ path: f.path, content });
      }
    } catch { /* ignore individual fetch failure */ }
  }

  const matches = searchAcrossFiles(filesToSearch, q, { regexp: wsSearchRegex, maxResults: 100 });
  statusEl.textContent = `${matches.length} match${matches.length === 1 ? "" : "es"} across ${filesToSearch.length} file(s)`;
  listEl.innerHTML = "";
  for (const m of matches) {
    const btn = document.createElement("button");
    btn.className = "ws-match-item";
    const shortName = m.path.split("/").pop() || m.path;
    btn.innerHTML = `<span class="ws-match-head">${escapeHtml(shortName)}:${m.line}</span><span class="ws-match-preview">${escapeHtml(m.preview)}</span>`;
    btn.addEventListener("click", async () => {
      await openFile(m.path);
      editor.jumpToLine(m.line);
    });
    listEl.appendChild(btn);
  }
}

document.getElementById("ws-global-search")?.addEventListener("input", () => {
  if (wsSearchDebounce !== null) window.clearTimeout(wsSearchDebounce);
  wsSearchDebounce = window.setTimeout(() => { void runWorkspaceGlobalSearch(); }, 220);
});
document.getElementById("btn-ws-search-regex")?.addEventListener("click", (e) => {
  wsSearchRegex = !wsSearchRegex;
  (e.currentTarget as HTMLElement).classList.toggle("active", wsSearchRegex);
  void runWorkspaceGlobalSearch();
});

// 4. Zen Focus Mode (Ctrl+Shift+Z)
const idePaneEl = document.getElementById("ide-pane");
const btnEditorZen = document.getElementById("btn-editor-zen");
function toggleZenMode() {
  if (!idePaneEl) return;
  const active = idePaneEl.classList.toggle("zen-mode");
  btnEditorZen?.classList.toggle("active", active);
  showToast(active ? "Zen Focus Mode ON (Ctrl+Shift+Z to exit)" : "Zen Focus Mode OFF", "info");
}
btnEditorZen?.addEventListener("click", toggleZenMode);

// 5. Bitwise & Register 16-Bit Interactive Lab (TOOLS tab)
let currentBitwiseHex = "0xA5";
function renderBitwiseLab() {
  const inp = document.getElementById("inp-bit-expr") as HTMLInputElement | null;
  const readout = document.getElementById("bit-readout");
  const grid = document.getElementById("bit-toggle-grid");
  if (!inp || !readout || !grid) return;
  const conv = convertNumberRepresentations(inp.value);
  if (!conv.ok) {
    readout.innerHTML = `<div style="color:#fda4af">${escapeHtml(conv.error)}</div>`;
    grid.innerHTML = "";
    return;
  }
  currentBitwiseHex = conv.hex;
  readout.innerHTML = `
    <div class="bit-readout-row"><em>HEX</em><strong>${escapeHtml(conv.hex)}</strong></div>
    <div class="bit-readout-row"><em>U32 / I32</em><strong>${conv.unsigned32} / ${conv.signed32}</strong></div>
    <div class="bit-readout-row"><em>BIN</em><strong>${escapeHtml(conv.bin)}</strong></div>
    <div class="bit-readout-row"><em>OCT / CHR</em><strong>${escapeHtml(conv.oct)} · ${escapeHtml(conv.ascii)}</strong></div>
  `;
  grid.innerHTML = "";
  for (let b = 15; b >= 0; b--) {
    const isOn = (conv.unsigned32 & (1 << b)) !== 0;
    const cell = document.createElement("button");
    cell.className = `bit-cell ${isOn ? "on" : ""}`;
    cell.innerHTML = `<span>${b}</span><strong>${isOn ? "1" : "0"}</strong>`;
    cell.addEventListener("click", () => {
      const nextVal = (conv.unsigned32 ^ (1 << b)) >>> 0;
      inp.value = `0x${nextVal.toString(16).toUpperCase()}`;
      renderBitwiseLab();
    });
    grid.appendChild(cell);
  }
}
document.getElementById("inp-bit-expr")?.addEventListener("input", renderBitwiseLab);
document.getElementById("btn-bit-insert")?.addEventListener("click", () => {
  editor.insertAtCursor(currentBitwiseHex);
  showToast(`Inserted ${currentBitwiseHex} at cursor`, "ok");
});

// 6. ESP32 Partition Table Visual Analyzer (TOOLS tab)
function renderPartitionAnalyzer() {
  const sel = document.getElementById("sel-part-scheme") as HTMLSelectElement | null;
  const bar = document.getElementById("part-visual-bar");
  const legend = document.getElementById("part-legend");
  if (!sel || !bar || !legend) return;
  const latestFlash = buildHistory[0]?.flashUsed ?? lastCompiledFlashBytes;
  const evalRes = evaluatePartitionFit(sel.value, latestFlash);
  const totalKb = evalRes.scheme.partitions.reduce((acc, p) => acc + p.sizeKb, 0);
  bar.innerHTML = evalRes.scheme.partitions
    .map((p) => {
      const pct = Math.max(2, (p.sizeKb / totalKb) * 100);
      return `<div class="part-seg" style="width:${pct.toFixed(1)}%;background:${p.color}" title="${escapeHtml(p.name)}: ${p.sizeKb} KB"></div>`;
    })
    .join("");
  const fitBanner =
    latestFlash > 0
      ? `<div style="margin-top:4px;color:${evalRes.fits ? "#86efac" : "#fda4af"}">Last Build: ${(latestFlash / 1024).toFixed(0)}KB / ${evalRes.scheme.appSlotKb}KB (${evalRes.usagePct}% · ${evalRes.fits ? `${evalRes.freeKb}KB free` : "OVERFLOW"})</div>`
      : `<div class="mono-dim" style="margin-top:4px">App Slot: ${evalRes.scheme.appSlotKb} KB · ${evalRes.scheme.otaSupported ? "OTA Ready" : "No OTA"}</div>`;
  legend.innerHTML =
    evalRes.scheme.partitions
      .map(
        (p) =>
          `<div class="part-legend-row"><span><span class="part-dot" style="background:${p.color}"></span>${escapeHtml(p.name)}</span><span class="mono-dim">${p.sizeKb} KB</span></div>`
      )
      .join("") + fitBanner;
}
document.getElementById("sel-part-scheme")?.addEventListener("change", renderPartitionAnalyzer);

// 7. Serial Monitor Pro v2 Controls (FREEZE, MARK, COPY ALL/FILTERED, EXCLUDE, MAXIMIZE, TX HEX)
document.getElementById("btn-serial-freeze")?.addEventListener("click", (e) => {
  const btn = e.currentTarget as HTMLButtonElement;
  serialFrozen = !serialFrozen;
  btn.classList.toggle("active", serialFrozen);
  if (serialFrozen) {
    btn.textContent = "FROZEN (0)";
    showToast("Serial display frozen — incoming lines buffering in background", "info");
  } else {
    btn.textContent = "FREEZE";
    const flushed = serialFrozenQueue.splice(0, serialFrozenQueue.length);
    for (const ln of flushed) appendSerialLine(ln);
    showToast(flushed.length > 0 ? `Resumed & flushed ${flushed.length} buffered line(s)` : "Serial display resumed", "ok");
  }
});

document.getElementById("btn-serial-mark")?.addEventListener("click", () => {
  serialMarkerCount++;
  const div = document.createElement("div");
  div.className = "log-marker";
  div.dataset.kind = "marker";
  div.dataset.raw = `--- MARK #${serialMarkerCount} ${formatSerialTimestamp(new Date())} ---`;
  div.textContent = `─── MARK #${serialMarkerCount}  ${formatSerialTimestamp(new Date())} ───`;
  serialLogEl.appendChild(div);
  if (serialAutoScroll) serialLogEl.scrollTop = serialLogEl.scrollHeight;
});

document.getElementById("btn-serial-copy")?.addEventListener("click", async () => {
  const visible = Array.from(serialLogEl.children)
    .filter((el) => (el as HTMLElement).style.display !== "none")
    .map((el) => {
      const h = el as HTMLElement;
      const raw = (h.dataset.raw || h.textContent || "").replace(/\x1b\[[0-9;]*m/g, "");
      return serialTimestamps && h.dataset.ts ? `${h.dataset.ts} ${raw}` : raw;
    });
  if (visible.length === 0) {
    showToast("No visible serial lines to copy", "info");
    return;
  }
  try {
    await navigator.clipboard.writeText(visible.join("\n"));
    showToast(`Copied ${visible.length} serial line(s) to clipboard`, "ok");
  } catch {
    showToast("Clipboard unavailable in this browser context", "err");
  }
});

document.getElementById("serial-exclude")?.addEventListener("input", (e) => {
  serialExcludeTerm = (e.target as HTMLInputElement).value.trim();
  applySerialFilters();
});

document.getElementById("btn-dock-max")?.addEventListener("click", (e) => {
  const btn = e.currentTarget as HTMLButtonElement;
  const maximized = bottomDock.classList.toggle("dock-maximized");
  btn.classList.toggle("active", maximized);
  btn.textContent = maximized ? "MIN" : "MAX";
});

document.getElementById("btn-serial-tx-mode")?.addEventListener("click", (e) => {
  const btn = e.currentTarget as HTMLButtonElement;
  serialTxHexMode = !serialTxHexMode;
  btn.classList.toggle("active", serialTxHexMode);
  btn.textContent = serialTxHexMode ? "TX: HEX" : "TX: ASCII";
  serialInput.placeholder = serialTxHexMode
    ? "Send raw hex bytes (e.g. AA 55 01 0D or 0x01, 0x03)..."
    : "Send command (Up/Down for history, e.g. SET kp 8.5)...";
});

// Keyboard shortcuts: Ctrl+B (Sidebar), Ctrl+Shift+F (Workspace Search), Ctrl+Shift+Z (Zen Mode)
window.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "b") {
    if (appEl.dataset.view === "code" || appEl.dataset.view === "split") {
      e.preventDefault();
      toggleExplorerSidebar();
    }
  } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "f") {
    if (appEl.dataset.view === "code" || appEl.dataset.view === "split") {
      e.preventDefault();
      setSidebarMode("search");
    }
  } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "z") {
    if (appEl.dataset.view === "code" || appEl.dataset.view === "split") {
      e.preventDefault();
      toggleZenMode();
    }
  }
});

selBaud?.addEventListener("change", () => updateBaudMismatchWarning(editor.getContent()));

// Upward Glass Popovers for Serial Macros & Serial Tools + .txt Export
const serialMacrosPop = document.getElementById("serial-macros-popover");
const serialToolsPop = document.getElementById("serial-tools-popover");
document.getElementById("btn-serial-macros-pop")?.addEventListener("click", (e) => {
  e.stopPropagation();
  serialMacrosPop?.classList.toggle("hidden");
  serialToolsPop?.classList.add("hidden");
});
document.getElementById("btn-serial-tools-pop")?.addEventListener("click", (e) => {
  e.stopPropagation();
  serialToolsPop?.classList.toggle("hidden");
  serialMacrosPop?.classList.add("hidden");
});
document.addEventListener("click", (e) => {
  const t = e.target as Node;
  if (serialMacrosPop && !serialMacrosPop.contains(t) && t !== document.getElementById("btn-serial-macros-pop")) {
    serialMacrosPop.classList.add("hidden");
  }
  if (serialToolsPop && !serialToolsPop.contains(t) && t !== document.getElementById("btn-serial-tools-pop")) {
    serialToolsPop.classList.add("hidden");
  }
});
document.getElementById("btn-serial-save-txt")?.addEventListener("click", () => {
  const lines = Array.from(serialLogEl.children).map((el) =>
    ((el as HTMLElement).dataset.raw || el.textContent || "").replace(/\x1b\[[0-9;]*m/g, "")
  );
  if (lines.length === 0) { showToast("Serial log is empty", "info"); return; }
  const blob = new Blob([lines.join("\n") + "\n"], { type: "text/plain" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `astro_serial_${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}.txt`;
  a.click();
  URL.revokeObjectURL(url);
  serialToolsPop?.classList.add("hidden");
  showToast(`Saved ${lines.length} serial lines (.txt)`, "ok");
});

renderDrawerSnippets();
renderBitwiseLab();
renderPartitionAnalyzer();
refreshCodeIntelligence();

const savedView = loadStoredString(STORAGE_KEY_VIEW);
if (savedView && VALID_VIEWS.has(savedView)) {
  setViewMode(savedView);
}
refreshPorts();
loadFileTree(true);
connectTelemetryWs();
connectConsoleWs();
frameLoopId = requestAnimationFrame(frameLoop);
