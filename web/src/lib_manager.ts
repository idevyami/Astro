/**
 * ASTRO Library Manager Pro Workstation — Obsidian Glass 5-Tab UI Controller
 * Zero emojis — crisp SVG icons & unified Obsidian Glass workstation aesthetic.
 */

import {
  BOARD_MEMORY_BUDGETS,
  CURATED_LIBS,
  CustomLibProfile,
  DependencyTreeNode,
  InstalledLibRecord,
  LibArch,
  LibraryEntry,
  ROBOTICS_BUNDLES,
  auditSketchDependencies,
  classifyUpdateKind,
  detectUnusedInstalledLibraries,
  filterAndSortLibraries,
  findLibraryByName,
  generateAstroLockJson,
  generateIdfComponentYml,
  generatePlatformioIni,
  generateSketchYaml,
  isSafeUpdate,
  parseAstroLockJson,
  validateCustomLibSource,
} from "./lib_intel";

export type LibsTab = "discover" | "installed" | "audit" | "bundles" | "manifest";
export type ManifestFormat = "platformio" | "sketch_yaml" | "idf_component" | "astro_lock";
export type LibStatusFilter = "ALL" | "INSTALLED" | "MISSING" | "PINNED" | "UPDATES" | "FAVORITES";
export type LibSortMode = "popularity" | "ram_asc" | "flash_asc" | "name_asc";

export interface LibraryManagerCallbacks {
  container: HTMLElement;
  getSketchCode: () => string;
  getActiveBoardArch: () => LibArch;
  onInsertInclude: (header: string, libName: string) => void;
  onInsertExample: (exampleCode: string, libName: string) => void;
  onInstallBackend: (name: string, version?: string) => Promise<{ ok: boolean; log?: string; message?: string; cancelled?: boolean }>;
  onInstallCustomBackend: (kind: "git" | "zip", source: string) => Promise<{ ok: boolean; log?: string; message?: string; cancelled?: boolean }>;
  onCancelBackend?: () => Promise<boolean>;
  onSearchRegistryBackend: (
    query: string,
  ) => Promise<Array<{ name: string; author?: string; version?: string; category?: string; sentence?: string }>>;
  onBoardArchChange?: (arch: LibArch) => void;
  showToast: (msg: string, type?: "info" | "ok" | "err") => void;
}

const LS_INSTALLED = "astro_libs_installed_v1";
const LS_FAVORITES = "astro_libs_favorites_v1";
const LS_PROFILES = "astro_libs_profiles_v1";

const DEFAULT_STARTER_INSTALLED: InstalledLibRecord[] = [
  { name: "ArduinoJson", version: "7.1.0", pinned: false, installedAt: "2026-01-10T00:00:00.000Z", source: "curated" },
  { name: "Adafruit BusIO", version: "1.16.2", pinned: false, installedAt: "2026-01-10T00:00:00.000Z", source: "curated" },
  { name: "Adafruit Unified Sensor", version: "1.1.14", pinned: false, installedAt: "2026-01-10T00:00:00.000Z", source: "curated" },
  { name: "PID", version: "1.2.1", pinned: true, installedAt: "2026-01-10T00:00:00.000Z", source: "curated" },
];

const SVG = {
  pkg: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>`,
  search: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>`,
  star: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`,
  starFilled: `<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`,
  lock: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`,
  unlock: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/></svg>`,
  copy: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`,
  download: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`,
  upload: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>`,
  code: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>`,
  warn: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
  check: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`,
  trash: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>`,
  git: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M13 6h3a2 2 0 0 1 2 2v7"/><line x1="6" y1="9" x2="6" y2="21"/></svg>`,
  refresh: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>`,
  external: `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>`,
};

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
    /* ignore storage errors */
  }
}

export class LibraryManagerWorkstation {
  private cb: LibraryManagerCallbacks;
  private activeTab: LibsTab = "discover";
  private boardArch: LibArch = "ALL";
  private catalog: LibraryEntry[] = [...CURATED_LIBS];
  private installedMap: Map<string, InstalledLibRecord> = new Map();
  private favorites: Set<string> = new Set();
  private customProfiles: CustomLibProfile[] = [];

  private query = "";
  private activeCategory = "ALL";
  private activeBus = "ALL";
  private activeStatus: LibStatusFilter = "ALL";
  private sortMode: LibSortMode = "popularity";
  private selectedLibId: string = CURATED_LIBS[0].id;
  private compareLibId: string | null = null;
  private showCustomInstall = false;
  private customKind: "git" | "zip" | "registry" = "git";
  private customSourceInput = "";
  private registryStatusMsg = "";

  private manifestFormat: ManifestFormat = "platformio";
  private lockImportText = "";
  private busyNames: Set<string> = new Set();
  private cancelRequested = false;
  private cancelInFlight = false;
  private lastInstallCancelled = false;

  constructor(cb: LibraryManagerCallbacks) {
    this.cb = cb;
    this.boardArch = cb.getActiveBoardArch();
    const storedInstalled = loadJson<InstalledLibRecord[] | null>(LS_INSTALLED, null);
    const initialList = storedInstalled && Array.isArray(storedInstalled) ? storedInstalled : DEFAULT_STARTER_INSTALLED;
    for (const rec of initialList) {
      this.installedMap.set(rec.name.toLowerCase(), rec);
    }
    const storedFavs = loadJson<string[]>(LS_FAVORITES, ["simple foc", "arduinojson"]);
    this.favorites = new Set(storedFavs.map((x) => x.toLowerCase()));
    this.customProfiles = loadJson<CustomLibProfile[]>(LS_PROFILES, []);
  }

  public syncBoardArch(arch: LibArch) {
    if (this.boardArch === arch) return;
    this.boardArch = arch;
    this.render();
  }

  public refresh() {
    this.render();
  }

  public markInstalledExternally(name: string, version?: string) {
    const meta = findLibraryByName(name, this.catalog);
    const ver = version || meta?.latestVersion || "1.0.0";
    this.installedMap.set(name.toLowerCase(), {
      name: meta?.name || name,
      version: ver,
      pinned: false,
      installedAt: new Date().toISOString(),
      source: "registry",
    });
    this.persistInstalled();
    this.render();
  }

  public openCustomInstallPanel() {
    this.activeTab = "discover";
    this.showCustomInstall = true;
    this.render();
  }

  private persistInstalled() {
    saveJson(LS_INSTALLED, Array.from(this.installedMap.values()));
  }

  private persistFavorites() {
    saveJson(LS_FAVORITES, Array.from(this.favorites.values()));
  }

  private persistProfiles() {
    saveJson(LS_PROFILES, this.customProfiles);
  }

  private async installLibrary(name: string, version?: string, source: "curated" | "registry" = "curated"): Promise<boolean> {
    const key = name.toLowerCase();
    this.lastInstallCancelled = false;
    this.busyNames.add(key);
    this.render();
    try {
      const meta = findLibraryByName(name, this.catalog);
      const targetVer = version || meta?.latestVersion || "1.0.0";
      const res = await this.cb.onInstallBackend(meta?.name || name, version);
      if (res.cancelled) {
        this.lastInstallCancelled = true;
        this.cb.showToast(`Install cancelled: ${meta?.name || name}`, "info");
        return false;
      }
      if (res.ok) {
        const prev = this.installedMap.get(key);
        this.installedMap.set(key, {
          name: meta?.name || name,
          version: targetVer,
          pinned: prev?.pinned ?? Boolean(version),
          installedAt: new Date().toISOString(),
          source,
        });
        this.persistInstalled();
        this.cb.showToast(`Installed ${meta?.name || name} v${targetVer}`, "ok");
        return true;
      } else {
        this.cb.showToast(`Install failed: ${res.message || "check build log"}`, "err");
        return false;
      }
    } finally {
      this.busyNames.delete(key);
      this.cancelInFlight = false;
      if (this.busyNames.size === 0) this.cancelRequested = false;
      this.render();
    }
  }

  private async installCustom(kind: "git" | "zip" | "registry", rawSource: string) {
    const preview = validateCustomLibSource(kind, rawSource);
    if (!preview.valid) {
      this.cb.showToast(preview.error || "Invalid library source", "err");
      return;
    }
    if (kind === "registry") {
      await this.installLibrary(preview.displayName, preview.refTag, "registry");
      return;
    }
    const key = preview.displayName.toLowerCase();
    this.lastInstallCancelled = false;
    this.busyNames.add(key);
    this.render();
    this.cb.showToast(`Installing ${preview.displayName}...`, "info");
    try {
      const res = await this.cb.onInstallCustomBackend(kind, preview.normalizedSource);
      if (res.cancelled) {
        this.lastInstallCancelled = true;
        this.cb.showToast(`Custom install cancelled: ${preview.displayName}`, "info");
        return;
      }
      if (res.ok) {
        const name = preview.repoName || preview.displayName;
        this.installedMap.set(name.toLowerCase(), {
          name,
          version: preview.refTag || "0.0.0-git",
          pinned: Boolean(preview.refTag),
          installedAt: new Date().toISOString(),
          source: kind,
          customUrl: preview.normalizedSource,
        });
        this.persistInstalled();
        this.customSourceInput = "";
        this.showCustomInstall = false;
        this.cb.showToast(`Installed custom library ${name}`, "ok");
      } else {
        this.cb.showToast(`Custom install failed: ${res.message || "check build log"}`, "err");
      }
    } finally {
      this.busyNames.delete(key);
      this.cancelInFlight = false;
      if (this.busyNames.size === 0) this.cancelRequested = false;
      this.render();
    }
  }

  private async runRegistrySearch(q: string) {
    const trimmed = q.trim();
    if (!trimmed) {
      this.registryStatusMsg = `Showing ${this.catalog.length} curated & loaded libraries`;
      this.render();
      return;
    }
    this.registryStatusMsg = `Querying live Arduino registry for "${trimmed}"...`;
    this.render();
    try {
      const results = await this.cb.onSearchRegistryBackend(trimmed);
      let added = 0;
      for (const item of results) {
        if (!item?.name) continue;
        if (!findLibraryByName(item.name, this.catalog)) {
          const id = item.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
          const ver = item.version || "1.0.0";
          this.catalog.push({
            id,
            name: item.name,
            author: item.author || "Arduino Registry",
            category: "CORE",
            buses: ["NONE"],
            latestVersion: ver,
            availableVersions: [ver],
            architectures: ["ESP32", "ESP32-S3", "AVR", "RP2040", "STM32", "TEENSY"],
            header: `${item.name.replace(/[^A-Za-z0-9_]/g, "_")}.h`,
            dependencies: [],
            flashKb: 10,
            ramKb: 1.0,
            license: "MIT",
            maintenance: "STABLE",
            esp32CoreV3: "COMPATIBLE",
            popularity: 60,
            repoUrl: "",
            platformioSpec: item.name,
            sentence: item.sentence || "Package returned by Arduino Library Registry.",
            minimalExample: `#include <${item.name.replace(/[^A-Za-z0-9_]/g, "_")}.h>\n\nvoid setup() {}\nvoid loop() {}`,
            fromRegistry: true,
          });
          added++;
        }
      }
      this.registryStatusMsg =
        results.length > 0
          ? `Registry returned ${results.length} matches (${added} new merged into catalog)`
          : `Filtered local catalog for "${trimmed}"`;
    } catch {
      this.registryStatusMsg = `Offline mode — filtered ${this.catalog.length} local libraries for "${trimmed}"`;
    }
    this.render();
  }

  private computeKpis() {
    const code = this.cb.getSketchCode();
    const audit = auditSketchDependencies(code, this.boardArch, this.installedMap, this.catalog);
    let updatesCount = 0;
    let safeUpdatesCount = 0;
    for (const rec of this.installedMap.values()) {
      const meta = findLibraryByName(rec.name, this.catalog);
      if (meta && classifyUpdateKind(rec.version, meta.latestVersion) !== "NONE") {
        updatesCount++;
        if (!rec.pinned && isSafeUpdate(rec.version, meta.latestVersion)) {
          safeUpdatesCount++;
        }
      }
    }
    return {
      installedCount: this.installedMap.size,
      updatesCount,
      safeUpdatesCount,
      missingCount: audit.missingLibraries.length,
      audit,
    };
  }

  public openWithSearch(query: string) {
    this.activeTab = "discover";
    this.query = query;
    this.activeCategory = "ALL";
    this.activeBus = "ALL";
    this.activeStatus = "ALL";
    this.render();
  }

  public render() {
    const prevScroll = this.cb.container.scrollTop;
    const prevListScroll = this.cb.container.querySelector<HTMLElement>(".libs-list")?.scrollTop || 0;
    const { installedCount, updatesCount, safeUpdatesCount, missingCount, audit } = this.computeKpis();
    const budget = BOARD_MEMORY_BUDGETS[audit.boardArch];

    this.cb.container.innerHTML = `
      <div class="libs-workstation">
        <div class="libs-topbar">
          <div class="libs-topbar-brand">
            ${SVG.pkg}
            <span class="libs-topbar-title">LIBRARY WORKSTATION</span>
            <span class="libs-topbar-pill">${this.catalog.length} PACKAGES · ${ROBOTICS_BUNDLES.length} BUNDLES · SEMVER LOCK</span>
          </div>
          <div class="libs-tab-strip" role="tablist">
            <button class="libs-tab-btn ${this.activeTab === "discover" ? "active" : ""}" data-ltab="discover" role="tab">DISCOVER &amp; CURATED</button>
            <button class="libs-tab-btn ${this.activeTab === "installed" ? "active" : ""}" data-ltab="installed" role="tab">INSTALLED &amp; UPDATES${updatesCount > 0 ? ` (${updatesCount})` : ""}</button>
            <button class="libs-tab-btn ${this.activeTab === "audit" ? "active" : ""}" data-ltab="audit" role="tab">SKETCH AUDIT &amp; DEPS${missingCount > 0 ? ` (${missingCount})` : ""}</button>
            <button class="libs-tab-btn ${this.activeTab === "bundles" ? "active" : ""}" data-ltab="bundles" role="tab">BUNDLES &amp; PROFILES</button>
            <button class="libs-tab-btn ${this.activeTab === "manifest" ? "active" : ""}" data-ltab="manifest" role="tab">MANIFEST &amp; EXPORT</button>
          </div>
          <div class="libs-arch-sync">
            ${this.busyNames.size > 0 ? `<button id="btn-lib-cancel-install" type="button" class="btn btn-ghost btn-xs" ${this.cancelInFlight ? "disabled" : ""}>${this.cancelInFlight ? "CANCELLING..." : "CANCEL INSTALL"}</button>` : ""}
            <span class="mono-dim" style="font-size:9.5px;letter-spacing:.08em">ARCH:</span>
            <select id="sel-libs-arch" class="select-compact" title="Filter and audit libraries for target MCU architecture">
              ${(["ALL", "ESP32", "ESP32-S3", "AVR", "RP2040", "STM32", "TEENSY"] as LibArch[])
                .map((a) => `<option value="${a}" ${this.boardArch === a ? "selected" : ""}>${a}</option>`)
                .join("")}
            </select>
          </div>
        </div>

        <div class="libs-kpi-ribbon">
          <button class="libs-kpi-card" data-kpi-jump="installed">
            <span class="libs-kpi-lbl">INSTALLED</span>
            <span class="libs-kpi-val">${installedCount}</span>
            <span class="libs-kpi-sub">tracked in workspace</span>
          </button>
          <button class="libs-kpi-card ${updatesCount > 0 ? "kpi-amber" : ""}" data-kpi-jump="installed">
            <span class="libs-kpi-lbl">UPDATES AVAILABLE</span>
            <span class="libs-kpi-val">${updatesCount}</span>
            <span class="libs-kpi-sub">${safeUpdatesCount} safe auto-updatable</span>
          </button>
          <button class="libs-kpi-card ${missingCount > 0 ? "kpi-rose" : "kpi-ok"}" data-kpi-jump="audit">
            <span class="libs-kpi-lbl">SKETCH MISSING</span>
            <span class="libs-kpi-val">${missingCount}</span>
            <span class="libs-kpi-sub">${audit.conflicts.length} diagnostics on ${audit.boardArch}</span>
          </button>
          <div class="libs-kpi-card libs-kpi-mem">
            <div class="libs-kpi-mem-head">
              <span class="libs-kpi-lbl">EST. SKETCH FOOTPRINT (${budget.arch})</span>
              <span class="mono-dim" style="font-size:10px">${audit.totalFlashKb} KB Flash · ${audit.totalRamKb} KB RAM</span>
            </div>
            <div class="libs-mem-bars">
              <div class="libs-mem-row">
                <span>FLASH ${audit.flashPct}%</span>
                <div class="libs-mem-track"><div class="libs-mem-fill ${audit.flashPct > 80 ? "warn" : ""}" style="width:${Math.min(100, audit.flashPct)}%"></div></div>
              </div>
              <div class="libs-mem-row">
                <span>RAM ${audit.ramPct}%</span>
                <div class="libs-mem-track"><div class="libs-mem-fill ram ${audit.ramPct > 75 ? "warn" : ""}" style="width:${Math.min(100, audit.ramPct)}%"></div></div>
              </div>
            </div>
          </div>
        </div>

        <div class="libs-body">
          ${this.activeTab === "discover" ? this.renderDiscoverTab(audit.missingLibraries) : ""}
          ${this.activeTab === "installed" ? this.renderInstalledTab() : ""}
          ${this.activeTab === "audit" ? this.renderAuditTab(audit) : ""}
          ${this.activeTab === "bundles" ? this.renderBundlesTab() : ""}
          ${this.activeTab === "manifest" ? this.renderManifestTab() : ""}
        </div>
      </div>
    `;

    this.bindEvents(audit);
    this.cb.container.scrollTop = prevScroll;
    const nextList = this.cb.container.querySelector<HTMLElement>(".libs-list");
    if (nextList) nextList.scrollTop = prevListScroll;
  }

  private renderDiscoverTab(missingLibraries: LibraryEntry[]): string {
    const missingSet = new Set(missingLibraries.map((l) => l.name.toLowerCase()));
    const filtered = filterAndSortLibraries(this.catalog, {
      query: this.query,
      category: this.activeCategory,
      bus: this.activeBus,
      arch: this.boardArch,
      status: this.activeStatus,
      sort: this.sortMode,
      installedMap: this.installedMap,
      favorites: this.favorites,
      sketchMissingNames: missingSet,
    });

    const selectedLib =
      this.catalog.find((l) => l.id === this.selectedLibId) ||
      filtered[0] ||
      this.catalog[0];
    const compareLib = this.compareLibId ? this.catalog.find((l) => l.id === this.compareLibId) || null : null;
    const customPreview = this.customSourceInput.trim()
      ? validateCustomLibSource(this.customKind, this.customSourceInput)
      : null;

    const categories = ["ALL", "MOTOR", "IMU", "SENSOR", "ACTUATOR", "COMMS", "DISPLAY", "MATH", "POWER", "CORE"];
    const buses = ["ALL", "I2C", "SPI", "UART", "CAN", "WIFI", "BLE", "MOTOR", "DISPLAY", "PWM"];
    const statuses: Array<{ id: LibStatusFilter; label: string }> = [
      { id: "ALL", label: "ALL" },
      { id: "INSTALLED", label: "INSTALLED" },
      { id: "MISSING", label: "MISSING" },
      { id: "PINNED", label: "PINNED" },
      { id: "UPDATES", label: "UPDATES" },
      { id: "FAVORITES", label: "FAVORITES" },
    ];

    const customPlaceholder =
      this.customKind === "git"
        ? "Enter HTTPS Git repository URL (optional @tag)"
        : this.customKind === "zip"
          ? "C:\\Downloads\\MySensorLib.zip"
          : "ArduinoJson@7.2.1";

    return `
      <div class="libs-filter-panel">
        <div class="libs-search-row">
          <form id="libs-pro-search-form" class="libs-search-form">
            <span class="libs-search-icon">${SVG.search}</span>
            <input id="libs-pro-search-input" type="text" value="${esc(this.query)}" placeholder="Search by library, header (#include), bus, or sensor (e.g. SimpleFOC, VL53L0X, NimBLE)..." />
            <button type="submit" class="btn btn-verify">REGISTRY SEARCH</button>
          </form>
          <select id="sel-libs-sort" class="select-compact" title="Sort libraries">
            <option value="popularity" ${this.sortMode === "popularity" ? "selected" : ""}>SORT: POPULARITY</option>
            <option value="ram_asc" ${this.sortMode === "ram_asc" ? "selected" : ""}>SORT: LOWEST RAM</option>
            <option value="flash_asc" ${this.sortMode === "flash_asc" ? "selected" : ""}>SORT: LOWEST FLASH</option>
            <option value="name_asc" ${this.sortMode === "name_asc" ? "selected" : ""}>SORT: A-Z</option>
          </select>
          <button id="btn-toggle-custom-install" class="btn ${this.showCustomInstall ? "btn-verify" : "btn-flash"}">${SVG.git} ADD GIT / ZIP / URL</button>
        </div>

        ${
          this.showCustomInstall
            ? `
          <div class="libs-custom-drawer">
            <div class="libs-custom-head">
              <span class="mono-title">MANUAL INSTALL — GITHUB URL / LOCAL ZIP / REGISTRY NAME</span>
              <button type="button" class="btn btn-ghost btn-xs" id="btn-close-custom-install">CLOSE</button>
            </div>
            <form id="libs-custom-inline-form" class="libs-custom-form">
              <select id="sel-inline-custom-kind" class="select-compact">
                <option value="git" ${this.customKind === "git" ? "selected" : ""}>Git URL (GitHub/GitLab @tag)</option>
                <option value="zip" ${this.customKind === "zip" ? "selected" : ""}>ZIP Archive Path / URL</option>
                <option value="registry" ${this.customKind === "registry" ? "selected" : ""}>Registry Name (@SemVer)</option>
              </select>
              <input id="inp-inline-custom-source" type="text" value="${esc(this.customSourceInput)}" placeholder="${esc(customPlaceholder)}" />
              <button type="submit" class="btn btn-flash" ${customPreview && !customPreview.valid ? "disabled" : ""}>INSTALL SOURCE</button>
            </form>
            ${
              customPreview
                ? `
              <div class="libs-custom-preview ${customPreview.valid ? "ok" : "err"}">
                ${
                  customPreview.valid
                    ? `<span>VALID ${customPreview.kind.toUpperCase()}: <strong>${esc(customPreview.displayName)}</strong>${
                        customPreview.refTag ? ` · ref <code>${esc(customPreview.refTag)}</code>` : ""
                      } -> <code>${esc(customPreview.normalizedSource)}</code>${
                        customPreview.warning ? ` · <span class="libs-warn-txt">${esc(customPreview.warning)}</span>` : ""
                      }</span>`
                    : `<span>${SVG.warn} ${esc(customPreview.error || "Invalid source")}</span>`
                }
              </div>
            `
                : `<div class="mono-dim" style="font-size:10.5px">Supports pinned Git tags (<code>@v2.3.4</code>), local <code>.zip</code> archives, or exact <code>LibraryName@1.2.3</code>.</div>`
            }
          </div>
        `
            : ""
        }

        <div class="libs-chip-rows">
          <div class="libs-chip-row">
            <span class="libs-chip-lbl">CATEGORY</span>
            ${categories.map((c) => `<button class="libs-chip ${this.activeCategory === c ? "active" : ""}" data-lcat="${c}">${c}</button>`).join("")}
          </div>
          <div class="libs-chip-row">
            <span class="libs-chip-lbl">BUS</span>
            ${buses.map((b) => `<button class="libs-chip ${this.activeBus === b ? "active" : ""}" data-lbus="${b}">${b}</button>`).join("")}
          </div>
          <div class="libs-chip-row">
            <span class="libs-chip-lbl">STATUS</span>
            ${statuses.map((s) => `<button class="libs-chip ${this.activeStatus === s.id ? "active" : ""}" data-lstatus="${s.id}">${s.label}</button>`).join("")}
            <span class="libs-count-badge">${filtered.length} / ${this.catalog.length} SHOWN</span>
          </div>
        </div>
        ${this.registryStatusMsg ? `<div class="libs-status-line">${esc(this.registryStatusMsg)}</div>` : ""}
      </div>

      <div class="libs-discover-split">
        <div class="libs-cards-grid">
          ${
            filtered.length === 0
              ? `<div class="libs-empty-state">No libraries match the current filters. Try clearing Bus/Status filters or run a live Registry Search.</div>`
              : filtered.map((lib) => this.renderLibCard(lib, selectedLib?.id === lib.id, missingSet)).join("")
          }
        </div>
        <aside class="libs-inspector-pane">
          ${selectedLib ? this.renderInspectorPanel(selectedLib, compareLib) : ""}
        </aside>
      </div>
    `;
  }

  private renderLibCard(lib: LibraryEntry, isSelected: boolean, missingSet: Set<string>): string {
    const inst = this.installedMap.get(lib.name.toLowerCase());
    const isFav = this.favorites.has(lib.name.toLowerCase());
    const isMissing = missingSet.has(lib.name.toLowerCase());
    const isBusy = this.busyNames.has(lib.name.toLowerCase());
    const updateKind = inst ? classifyUpdateKind(inst.version, lib.latestVersion) : "NONE";
    const archCompat = this.boardArch === "ALL" || lib.architectures.includes(this.boardArch);

    return `
      <div class="lib-pro-card ${isSelected ? "selected" : ""} ${!archCompat ? "arch-warn" : ""}" data-select-lib="${esc(lib.id)}">
        <div class="lib-pro-head">
          <div class="lib-pro-title-wrap">
            <span class="lib-pro-name">${esc(lib.name)}</span>
            <span class="lib-pro-ver">v${esc(inst ? inst.version : lib.latestVersion)}</span>
            ${inst?.pinned ? `<span class="lib-badge badge-pin" title="Version pinned">${SVG.lock} PIN</span>` : ""}
            ${updateKind !== "NONE" ? `<span class="lib-badge badge-upd">UPGRADE v${esc(lib.latestVersion)}</span>` : ""}
            ${isMissing ? `<span class="lib-badge badge-miss">SKETCH MISSING</span>` : ""}
          </div>
          <div class="lib-pro-head-right">
            <span class="lib-cat-tag">${esc(lib.category)}</span>
            <button class="lib-fav-btn ${isFav ? "active" : ""}" data-fav-lib="${esc(lib.name)}" title="Toggle Favorite">${isFav ? SVG.starFilled : SVG.star}</button>
          </div>
        </div>
        <p class="lib-pro-desc">${esc(lib.sentence)}</p>
        <div class="lib-pro-meta-row">
          <code class="lib-hdr-pill">#include &lt;${esc(lib.header)}&gt;</code>
          <span class="lib-mem-pill">${lib.flashKb}KB F / ${lib.ramKb}KB R</span>
          <span class="lib-v3-pill v3-${lib.esp32CoreV3.toLowerCase()}">ESP32 v3: ${esc(lib.esp32CoreV3.replace("_", " "))}</span>
        </div>
        <div class="lib-pro-foot">
          <span class="mono-dim" style="font-size:10px">${esc(lib.author)} · ${esc(lib.license)}</span>
          <div class="lib-pro-actions">
            <button class="btn btn-ghost btn-xs" data-quick-include="${esc(lib.id)}" title="Insert #include into Code Editor">+ #INCLUDE</button>
            <button class="btn ${inst ? (updateKind !== "NONE" ? "btn-verify" : "btn-subtle") : "btn-flash"} btn-xs" data-install-lib="${esc(lib.name)}" ${isBusy ? "disabled" : ""}>
              ${isBusy ? "INSTALLING..." : inst ? (updateKind !== "NONE" ? "UPDATE" : "INSTALLED") : "INSTALL"}
            </button>
          </div>
        </div>
      </div>
    `;
  }

  private renderInspectorPanel(lib: LibraryEntry, compareLib: LibraryEntry | null): string {
    const inst = this.installedMap.get(lib.name.toLowerCase());
    const archCompat = this.boardArch === "ALL" || lib.architectures.includes(this.boardArch);
    const isBusy = this.busyNames.has(lib.name.toLowerCase());

    return `
      <div class="libs-inspector-card">
        <div class="libs-insp-head">
          <div>
            <div class="libs-insp-title">${esc(lib.name)}</div>
            <div class="mono-dim" style="font-size:10.5px">${esc(lib.author)} · Latest v${esc(lib.latestVersion)} · ${esc(lib.license)}</div>
          </div>
          <span class="lib-maint-badge maint-${lib.maintenance.toLowerCase()}">${esc(lib.maintenance)}</span>
        </div>

        <p class="libs-insp-desc">${esc(lib.sentence)}</p>

        <div class="libs-insp-include-box">
          <code>#include &lt;${esc(lib.header)}&gt;</code>
          <button class="btn btn-ghost btn-xs" data-copy-text="#include <${esc(lib.header)}>" title="Copy #include line">${SVG.copy} COPY</button>
        </div>

        <div class="libs-insp-cta-row">
          <button class="btn btn-verify btn-xs" data-insp-include="${esc(lib.id)}">${SVG.code} + INSERT #INCLUDE</button>
          <button class="btn btn-subtle btn-xs" data-insp-example="${esc(lib.id)}">${SVG.code} + INSERT EXAMPLE</button>
          <button class="btn btn-flash btn-xs" data-install-lib="${esc(lib.name)}" ${isBusy ? "disabled" : ""}>${isBusy ? "INSTALLING..." : inst ? "REINSTALL" : "INSTALL"}</button>
        </div>

        ${
          !archCompat
            ? `<div class="libs-insp-alert err">${SVG.warn} <strong>Incompatible with ${esc(this.boardArch)}</strong>: Supported architectures are ${esc(lib.architectures.join(", "))}.</div>`
            : ""
        }
        ${
          lib.esp32CoreV3Note
            ? `<div class="libs-insp-alert ${lib.esp32CoreV3 === "INCOMPATIBLE" ? "err" : lib.esp32CoreV3 === "MIGRATION_NEEDED" ? "warn" : "ok"}">
                <strong>ESP32 Core v3 (${esc(lib.esp32CoreV3.replace("_", " "))}):</strong> ${esc(lib.esp32CoreV3Note)}
              </div>`
            : ""
        }

        <div class="libs-insp-grid">
          <div class="libs-insp-stat"><span>FLASH EST.</span><strong>${lib.flashKb} KB</strong></div>
          <div class="libs-insp-stat"><span>RAM EST.</span><strong>${lib.ramKb} KB</strong></div>
          <div class="libs-insp-stat"><span>POPULARITY</span><strong>${lib.popularity}/100</strong></div>
          <div class="libs-insp-stat"><span>BUSES</span><strong>${esc(lib.buses.join(", "))}</strong></div>
        </div>

        <div class="libs-insp-section">
          <div class="libs-insp-sec-title">SUPPORTED ARCHITECTURES</div>
          <div class="libs-arch-pills">
            ${lib.architectures.map((a) => `<span class="libs-mini-pill ${this.boardArch === a ? "active" : ""}">${esc(a)}</span>`).join("")}
          </div>
        </div>

        <div class="libs-insp-section">
          <div class="libs-insp-sec-title">DEPENDENCIES (${lib.dependencies.length})</div>
          ${
            lib.dependencies.length === 0
              ? `<div class="mono-dim" style="font-size:10.5px">Zero external dependencies (standalone).</div>`
              : `<div class="libs-dep-pills">${lib.dependencies
                  .map((d) => {
                    const ok = this.installedMap.has(d.toLowerCase());
                    return `<span class="libs-mini-pill ${ok ? "ok" : "miss"}">${esc(d)} (${ok ? "INSTALLED" : "MISSING"})</span>`;
                  })
                  .join("")}</div>`
          }
        </div>

        <div class="libs-insp-section">
          <div class="libs-insp-sec-title">MINIMAL COMPILE-READY EXAMPLE</div>
          <pre class="libs-code-preview"><code>${esc(lib.minimalExample)}</code></pre>
        </div>

        <div class="libs-insp-section">
          <div class="libs-insp-sec-title">SIDE-BY-SIDE COMPARE</div>
          <select id="sel-libs-compare" class="select-compact" style="width:100%">
            <option value="">Select another library to compare...</option>
            ${this.catalog
              .filter((c) => c.id !== lib.id)
              .map((c) => `<option value="${esc(c.id)}" ${compareLib?.id === c.id ? "selected" : ""}>${esc(c.name)} (${c.category})</option>`)
              .join("")}
          </select>
          ${
            compareLib
              ? `
            <table class="libs-compare-tbl">
              <thead><tr><th>METRIC</th><th>${esc(lib.name)}</th><th>${esc(compareLib.name)}</th></tr></thead>
              <tbody>
                <tr><td>Version</td><td>v${esc(lib.latestVersion)}</td><td>v${esc(compareLib.latestVersion)}</td></tr>
                <tr><td>Flash / RAM</td><td>${lib.flashKb}KB / ${lib.ramKb}KB</td><td>${compareLib.flashKb}KB / ${compareLib.ramKb}KB</td></tr>
                <tr><td>Deps</td><td>${lib.dependencies.length}</td><td>${compareLib.dependencies.length}</td></tr>
                <tr><td>ESP32 v3</td><td>${esc(lib.esp32CoreV3)}</td><td>${esc(compareLib.esp32CoreV3)}</td></tr>
                <tr><td>License</td><td>${esc(lib.license)}</td><td>${esc(compareLib.license)}</td></tr>
              </tbody>
            </table>
          `
              : ""
          }
        </div>

        <div class="libs-insp-footer">
          ${lib.repoUrl ? `<a href="${esc(lib.repoUrl)}" target="_blank" rel="noopener noreferrer" class="libs-repo-link">${SVG.external} OPEN REPOSITORY</a>` : `<span class="mono-dim" style="font-size:10px">Registry Package</span>`}
          <span class="mono-dim" style="font-size:10px">PIO: ${esc(lib.platformioSpec)}</span>
        </div>
      </div>
    `;
  }

  private renderInstalledTab(): string {
    const code = this.cb.getSketchCode();
    const unused = detectUnusedInstalledLibraries(code, this.installedMap, this.catalog);
    const unusedSet = new Set(unused.map((u) => u.name.toLowerCase()));
    const list = Array.from(this.installedMap.values()).sort((a, b) => a.name.localeCompare(b.name));

    const safeUpdatable = list.filter((rec) => {
      const meta = findLibraryByName(rec.name, this.catalog);
      return meta && !rec.pinned && isSafeUpdate(rec.version, meta.latestVersion);
    });

    return `
      <div class="libs-panel-bar">
        <div>
          <div class="mono-title">INSTALLED LIBRARIES &amp; SEMVER VERSION CONTROL</div>
          <div class="mono-dim" style="font-size:11px">${list.length} installed · ${safeUpdatable.length} safe updates ready · ${unused.length} unused in active sketch</div>
        </div>
        <div class="libs-bar-actions">
          <button id="btn-update-all-safe" class="btn btn-verify" ${safeUpdatable.length === 0 ? "disabled" : ""}>${SVG.refresh} UPDATE ALL SAFE (${safeUpdatable.length})</button>
          <button id="btn-cleanup-unused" class="btn btn-ghost" ${unused.length === 0 ? "disabled" : ""}>${SVG.trash} UNUSED CLEANUP (${unused.length})</button>
        </div>
      </div>

      ${
        list.length === 0
          ? `<div class="libs-empty-state">No libraries installed yet. Browse DISCOVER &amp; CURATED or install a 1-click bundle.</div>`
          : `
        <div class="libs-table-wrap">
          <table class="libs-pro-table">
            <thead>
              <tr>
                <th>LIBRARY</th>
                <th>INSTALLED / SELECT VERSION</th>
                <th>LATEST</th>
                <th>SKETCH USAGE</th>
                <th>PIN LOCK</th>
                <th>ACTIONS</th>
              </tr>
            </thead>
            <tbody>
              ${list
                .map((rec) => {
                  const meta = findLibraryByName(rec.name, this.catalog);
                  const latest = meta?.latestVersion || rec.version;
                  const updKind = classifyUpdateKind(rec.version, latest);
                  const versions = meta?.availableVersions?.includes(rec.version)
                    ? meta.availableVersions
                    : [rec.version, ...(meta?.availableVersions || [])];
                  const isUnused = unusedSet.has(rec.name.toLowerCase());
                  return `
                    <tr>
                      <td>
                        <div class="lib-tbl-name">${esc(rec.name)}</div>
                        <div class="mono-dim" style="font-size:10px">${esc(meta?.header || rec.customUrl || rec.source || "custom")} · ${meta ? `${meta.flashKb}KB F / ${meta.ramKb}KB R` : "Custom"}</div>
                      </td>
                      <td>
                        <select class="select-compact sel-ver-rollback" data-ver-lib="${esc(rec.name)}" title="Select exact SemVer version (rollback or upgrade)">
                          ${versions.map((v) => `<option value="${esc(v)}" ${v === rec.version ? "selected" : ""}>v${esc(v)}</option>`).join("")}
                        </select>
                      </td>
                      <td>
                        <span class="mono-dim">v${esc(latest)}</span>
                        ${
                          updKind === "NONE"
                            ? `<span class="lib-badge badge-ok">UP TO DATE</span>`
                            : `<span class="lib-badge ${updKind === "MAJOR" ? "badge-miss" : "badge-upd"}">${updKind}</span>`
                        }
                      </td>
                      <td>
                        ${isUnused ? `<span class="lib-badge badge-unused">UNUSED</span>` : `<span class="lib-badge badge-ok">ACTIVE IN SKETCH</span>`}
                      </td>
                      <td>
                        <button class="btn btn-xs ${rec.pinned ? "btn-verify" : "btn-ghost"}" data-pin-lib="${esc(rec.name)}" title="Lock version against auto-updates">
                          ${rec.pinned ? `${SVG.lock} PINNED` : `${SVG.unlock} UNLOCKED`}
                        </button>
                      </td>
                      <td>
                        <div class="lib-tbl-actions">
                          ${
                            updKind !== "NONE"
                              ? `<button class="btn btn-verify btn-xs" data-update-single="${esc(rec.name)}" ${rec.pinned ? "disabled title='Unpin first to update'" : ""}>UPDATE</button>`
                              : ""
                          }
                          <button class="btn btn-ghost btn-xs btn-danger-hover" data-uninstall-lib="${esc(rec.name)}">${SVG.trash} REMOVE</button>
                        </div>
                      </td>
                    </tr>
                  `;
                })
                .join("")}
            </tbody>
          </table>
        </div>
      `
      }
    `;
  }

  private renderTreeHtml(nodes: DependencyTreeNode[], depth = 0): string {
    if (nodes.length === 0) return "";
    return nodes
      .map(
        (n) => `
      <div class="libs-tree-node" style="padding-left:${depth * 22}px">
        <span class="libs-tree-branch">${depth > 0 ? "└─" : "●"}</span>
        <span class="libs-tree-name">${esc(n.name)}</span>
        <code class="libs-tree-hdr">&lt;${esc(n.header)}&gt;</code>
        <span class="lib-badge ${n.direct ? "badge-direct" : "badge-trans"}">${n.direct ? "DIRECT" : "TRANSITIVE"}</span>
        <span class="lib-badge ${n.installed ? "badge-ok" : "badge-miss"}">${n.installed ? "INSTALLED" : "MISSING"}</span>
        <span class="mono-dim" style="font-size:10px;margin-left:auto">${n.flashKb}KB F · ${n.ramKb}KB R</span>
      </div>
      ${this.renderTreeHtml(n.children, depth + 1)}
    `,
      )
      .join("");
  }

  private renderAuditTab(audit: ReturnType<typeof auditSketchDependencies>): string {
    const budget = BOARD_MEMORY_BUDGETS[audit.boardArch];
    return `
      <div class="libs-panel-bar">
        <div>
          <div class="mono-title">ACTIVE SKETCH #INCLUDE AUDIT &amp; DEPENDENCY GRAPH (${esc(budget.label)})</div>
          <div class="mono-dim" style="font-size:11px">
            ${audit.includes.length} #include directives · ${audit.directLibraries.length} direct libs · ${audit.transitiveLibraries.length} transitive deps · ${audit.builtinHeaders.length} core headers
          </div>
        </div>
        <div class="libs-bar-actions">
          <button id="btn-rescan-sketch" class="btn btn-ghost">${SVG.refresh} RE-SCAN SKETCH</button>
          <button id="btn-install-all-missing" class="btn btn-flash" ${audit.missingLibraries.length === 0 ? "disabled" : ""}>
            ${SVG.download} INSTALL ALL MISSING (${audit.missingLibraries.length})
          </button>
        </div>
      </div>

      ${
        audit.conflicts.length > 0
          ? `
        <div class="libs-audit-section">
          <div class="libs-insp-sec-title">CONFLICTS, COMPATIBILITY &amp; ESP32 CORE V3 DIAGNOSTICS (${audit.conflicts.length})</div>
          <div class="libs-conflicts-list">
            ${audit.conflicts
              .map(
                (c) => `
              <div class="libs-conflict-card sev-${c.severity}">
                <div class="libs-conflict-head">
                  ${SVG.warn}
                  <strong>${esc(c.code.replace(/_/g, " "))}</strong>
                  <span class="libs-mini-pill">${esc(c.libraries.join(" + "))}</span>
                </div>
                <div class="libs-conflict-msg">${esc(c.message)}</div>
                <div class="libs-conflict-rec">FIX: ${esc(c.recommendation)}</div>
              </div>
            `,
              )
              .join("")}
          </div>
        </div>
      `
          : `<div class="libs-audit-ok-banner">${SVG.check} Zero library conflicts or ESP32 Core v3 incompatibilities detected for ${esc(budget.label)}.</div>`
      }

      <div class="libs-audit-grid">
        <div class="libs-audit-card">
          <div class="libs-insp-sec-title">DEPENDENCY TREE (DIRECT &amp; TRANSITIVE)</div>
          ${
            audit.dependencyTree.length === 0
              ? `<div class="mono-dim" style="font-size:11px;padding:10px 0">No external library #includes detected in the active editor sketch. Add #includes or click "+ INSERT #INCLUDE" from Discover.</div>`
              : `<div class="libs-tree-wrap">${this.renderTreeHtml(audit.dependencyTree)}</div>`
          }
          ${
            audit.unknownHeaders.length > 0
              ? `<div class="libs-unknown-hdrs"><span class="mono-dim">UNMAPPED HEADERS (LOCAL OR CUSTOM):</span> ${audit.unknownHeaders.map((h) => `<code>${esc(h)}</code>`).join(" ")}</div>`
              : ""
          }
        </div>

        <div class="libs-audit-card">
          <div class="libs-insp-sec-title">PROJECT FLASH &amp; RAM FOOTPRINT BREAKDOWN</div>
          <table class="libs-pro-table compact">
            <thead>
              <tr><th>LIBRARY</th><th>ROLE</th><th>FLASH</th><th>RAM</th><th>STATUS</th></tr>
            </thead>
            <tbody>
              ${
                audit.allRequiredLibraries.length === 0
                  ? `<tr><td colspan="5" class="mono-dim" style="text-align:center">No external libraries in sketch</td></tr>`
                  : audit.allRequiredLibraries
                      .map((l) => {
                        const isDirect = audit.directLibraries.some((d) => d.id === l.id);
                        const isInst = this.installedMap.has(l.name.toLowerCase());
                        return `
                        <tr>
                          <td><strong>${esc(l.name)}</strong></td>
                          <td>${isDirect ? "Direct" : "Transitive"}</td>
                          <td>${l.flashKb} KB</td>
                          <td>${l.ramKb} KB</td>
                          <td>
                            ${
                              isInst
                                ? `<span class="lib-badge badge-ok">OK</span>`
                                : `<button class="btn btn-flash btn-xs" data-install-lib="${esc(l.name)}">INSTALL</button>`
                            }
                          </td>
                        </tr>
                      `;
                      })
                      .join("")
              }
            </tbody>
            <tfoot>
              <tr>
                <td colspan="2"><strong>TOTAL (${esc(budget.label)} Budget: ${budget.flashKb}KB / ${budget.ramKb}KB)</strong></td>
                <td><strong>${audit.totalFlashKb} KB (${audit.flashPct}%)</strong></td>
                <td><strong>${audit.totalRamKb} KB (${audit.ramPct}%)</strong></td>
                <td></td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    `;
  }

  private renderBundlesTab(): string {
    return `
      <div class="libs-panel-bar">
        <div>
          <div class="mono-title">CURATED ROBOTICS BUNDLES (1-CLICK STACK INSTALL)</div>
          <div class="mono-dim" style="font-size:11px">Pre-validated multi-library stacks with transitive dependencies resolved and ESP32 Core v3 checked.</div>
        </div>
      </div>

      <div class="libs-bundles-grid">
        ${ROBOTICS_BUNDLES.map((b) => {
          const entries = b.libraries.map((n) => findLibraryByName(n, this.catalog)).filter((x): x is LibraryEntry => Boolean(x));
          const totalFlash = Number(entries.reduce((s, e) => s + e.flashKb, 0).toFixed(1));
          const totalRam = Number(entries.reduce((s, e) => s + e.ramKb, 0).toFixed(1));
          const missingInBundle = b.libraries.filter((n) => !this.installedMap.has(n.toLowerCase()));
          return `
            <div class="libs-bundle-card">
              <div class="libs-bundle-head">
                <div>
                  <span class="lib-cat-tag">${esc(b.category)}</span>
                  <span class="libs-mini-pill">${esc(b.targetArch)}</span>
                </div>
                <span class="mono-dim" style="font-size:10px">${b.libraries.length} LIBS · ${totalFlash}KB F / ${totalRam}KB R</span>
              </div>
              <div class="libs-bundle-title">${esc(b.name)}</div>
              <p class="libs-bundle-desc">${esc(b.tagline)}</p>
              <div class="libs-bundle-pills">
                ${b.libraries
                  .map((n) => {
                    const inst = this.installedMap.has(n.toLowerCase());
                    return `<span class="libs-mini-pill ${inst ? "ok" : ""}">${esc(n)}</span>`;
                  })
                  .join("")}
              </div>
              <div class="libs-bundle-foot">
                <span class="mono-dim" style="font-size:10px">${esc(b.notes)}</span>
                <button class="btn ${missingInBundle.length === 0 ? "btn-subtle" : "btn-flash"} btn-xs" data-install-bundle="${esc(b.id)}">
                  ${missingInBundle.length === 0 ? "ALL INSTALLED" : `INSTALL BUNDLE (+${missingInBundle.length})`}
                </button>
              </div>
            </div>
          `;
        }).join("")}
      </div>

      <div class="libs-profiles-box">
        <div class="libs-panel-bar" style="margin-bottom:10px">
          <div>
            <div class="mono-title">CUSTOM USER PROFILES</div>
            <div class="mono-dim" style="font-size:11px">Save your current ${this.installedMap.size} installed libraries as a reusable team or robot profile.</div>
          </div>
        </div>
        <form id="form-save-profile" class="libs-profile-form">
          <input id="inp-profile-name" type="text" placeholder="Profile name (e.g. Quadruped V2 Stack)" required />
          <input id="inp-profile-desc" type="text" placeholder="Short notes (optional)" />
          <button type="submit" class="btn btn-verify">SAVE CURRENT PROFILE</button>
        </form>
        <div class="libs-profiles-list">
          ${
            this.customProfiles.length === 0
              ? `<div class="mono-dim" style="font-size:11px;padding:8px 0">No custom profiles saved yet.</div>`
              : this.customProfiles
                  .map(
                    (p) => `
                <div class="libs-profile-row">
                  <div>
                    <strong>${esc(p.name)}</strong> <span class="libs-mini-pill">${esc(p.arch)}</span> <span class="mono-dim" style="font-size:10.5px">${p.libraries.length} libraries</span>
                    ${p.description ? `<div class="mono-dim" style="font-size:10.5px">${esc(p.description)}</div>` : ""}
                  </div>
                  <div class="lib-tbl-actions">
                    <button class="btn btn-flash btn-xs" data-apply-profile="${esc(p.id)}">INSTALL PROFILE</button>
                    <button class="btn btn-ghost btn-xs" data-delete-profile="${esc(p.id)}">${SVG.trash}</button>
                  </div>
                </div>
              `,
                  )
                  .join("")
          }
        </div>
      </div>
    `;
  }

  private getManifestOutput(): { filename: string; content: string } {
    const installed = Array.from(this.installedMap.values());
    if (this.manifestFormat === "platformio") {
      return { filename: "platformio.ini", content: generatePlatformioIni(installed, this.boardArch, this.catalog) };
    }
    if (this.manifestFormat === "sketch_yaml") {
      return { filename: "sketch.yaml", content: generateSketchYaml(installed, this.boardArch) };
    }
    if (this.manifestFormat === "idf_component") {
      return { filename: "idf_component.yml", content: generateIdfComponentYml(installed, this.catalog) };
    }
    return {
      filename: "astro-libs.lock.json",
      content: generateAstroLockJson(installed, this.boardArch, Array.from(this.favorites), this.customProfiles),
    };
  }

  private renderManifestTab(): string {
    const { filename, content } = this.getManifestOutput();
    return `
      <div class="libs-panel-bar">
        <div>
          <div class="mono-title">MANIFEST GENERATOR &amp; LOCKFILE PORTABILITY</div>
          <div class="mono-dim" style="font-size:11px">Export pinned dependencies for PlatformIO, arduino-cli, ESP-IDF, or migrate your ASTRO workspace.</div>
        </div>
        <div class="libs-bar-actions">
          <button id="btn-copy-manifest" class="btn btn-verify">${SVG.copy} COPY ${esc(filename.toUpperCase())}</button>
          <button id="btn-dl-manifest" class="btn btn-flash">${SVG.download} DOWNLOAD ${esc(filename)}</button>
        </div>
      </div>

      <div class="libs-manifest-tabs">
        <button class="libs-chip ${this.manifestFormat === "platformio" ? "active" : ""}" data-mfmt="platformio">platformio.ini</button>
        <button class="libs-chip ${this.manifestFormat === "sketch_yaml" ? "active" : ""}" data-mfmt="sketch_yaml">sketch.yaml (arduino-cli)</button>
        <button class="libs-chip ${this.manifestFormat === "idf_component" ? "active" : ""}" data-mfmt="idf_component">idf_component.yml (ESP-IDF)</button>
        <button class="libs-chip ${this.manifestFormat === "astro_lock" ? "active" : ""}" data-mfmt="astro_lock">astro-libs.lock.json</button>
      </div>

      <div class="libs-manifest-grid">
        <div class="libs-manifest-viewer">
          <div class="libs-insp-sec-title">GENERATED ${esc(filename)}</div>
          <pre class="libs-manifest-pre"><code>${esc(content)}</code></pre>
        </div>

        <div class="libs-manifest-import">
          <div class="libs-insp-sec-title">IMPORT ASTRO-LIBS.LOCK.JSON</div>
          <p class="mono-dim" style="font-size:11px;margin:0 0 8px">Paste a lockfile JSON or load a <code>.json</code> file from another workstation to restore exact versions, pins, favorites, and custom profiles.</p>
          <div class="libs-import-file-row">
            <label class="btn btn-subtle btn-xs" style="cursor:pointer">
              ${SVG.upload} LOAD .JSON FILE
              <input id="inp-lockfile-upload" type="file" accept=".json,application/json" style="display:none" />
            </label>
          </div>
          <textarea id="txt-lockfile-import" class="libs-lock-textarea" placeholder='{"schema":"astro-libs-lock/v1","libraries":[...]}'>${esc(this.lockImportText)}</textarea>
          <button id="btn-apply-lockfile" class="btn btn-flash" style="margin-top:8px">VALIDATE &amp; IMPORT LOCKFILE</button>
        </div>
      </div>
    `;
  }

  private bindEvents(audit: ReturnType<typeof auditSketchDependencies>) {
    const root = this.cb.container;

    root.querySelectorAll<HTMLButtonElement>("[data-ltab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.activeTab = (btn.dataset.ltab as LibsTab) || "discover";
        this.render();
      });
    });

    root.querySelectorAll<HTMLElement>("[data-kpi-jump]").forEach((el) => {
      el.addEventListener("click", () => {
        this.activeTab = (el.dataset.kpiJump as LibsTab) || "discover";
        this.render();
      });
    });

    root.querySelector("#btn-lib-cancel-install")?.addEventListener("click", async () => {
      if (this.cancelInFlight || !this.cb.onCancelBackend) return;
      this.cancelInFlight = true;
      this.cancelRequested = true;
      this.render();
      const cancelled = await this.cb.onCancelBackend();
      if (!cancelled) {
        this.cancelRequested = false;
        this.cancelInFlight = false;
        this.cb.showToast("No active library install to cancel", "err");
        this.render();
      } else {
        this.cb.showToast("Cancellation requested...", "info");
      }
    });

    root.querySelector<HTMLSelectElement>("#sel-libs-arch")?.addEventListener("change", (e) => {
      this.boardArch = ((e.target as HTMLSelectElement).value as LibArch) || "ALL";
      this.cb.onBoardArchChange?.(this.boardArch);
      this.render();
    });

    const searchInput = root.querySelector<HTMLInputElement>("#libs-pro-search-input");
    searchInput?.addEventListener("input", () => {
      this.query = searchInput.value;
      const pos = searchInput.selectionStart ?? this.query.length;
      this.render();
      const refreshed = this.cb.container.querySelector<HTMLInputElement>("#libs-pro-search-input");
      if (refreshed) {
        refreshed.focus();
        refreshed.setSelectionRange(pos, pos);
      }
    });
    root.querySelector<HTMLFormElement>("#libs-pro-search-form")?.addEventListener("submit", (e) => {
      e.preventDefault();
      this.runRegistrySearch(this.query);
    });
    root.querySelector<HTMLSelectElement>("#sel-libs-sort")?.addEventListener("change", (e) => {
      this.sortMode = (e.target as HTMLSelectElement).value as LibSortMode;
      this.render();
    });

    root.querySelector("#btn-toggle-custom-install")?.addEventListener("click", () => {
      this.showCustomInstall = !this.showCustomInstall;
      this.render();
    });
    root.querySelector("#btn-close-custom-install")?.addEventListener("click", () => {
      this.showCustomInstall = false;
      this.render();
    });
    root.querySelector<HTMLSelectElement>("#sel-inline-custom-kind")?.addEventListener("change", (e) => {
      this.customKind = (e.target as HTMLSelectElement).value as "git" | "zip" | "registry";
      this.render();
    });
    const customInput = root.querySelector<HTMLInputElement>("#inp-inline-custom-source");
    customInput?.addEventListener("input", () => {
      this.customSourceInput = customInput.value;
      const pos = customInput.selectionStart ?? this.customSourceInput.length;
      this.render();
      const refreshed = this.cb.container.querySelector<HTMLInputElement>("#inp-inline-custom-source");
      if (refreshed) {
        refreshed.focus();
        refreshed.setSelectionRange(pos, pos);
      }
    });
    root.querySelector<HTMLFormElement>("#libs-custom-inline-form")?.addEventListener("submit", (e) => {
      e.preventDefault();
      this.installCustom(this.customKind, this.customSourceInput);
    });

    root.querySelectorAll<HTMLButtonElement>("[data-lcat]").forEach((b) =>
      b.addEventListener("click", () => {
        this.activeCategory = b.dataset.lcat || "ALL";
        this.render();
      }),
    );
    root.querySelectorAll<HTMLButtonElement>("[data-lbus]").forEach((b) =>
      b.addEventListener("click", () => {
        this.activeBus = b.dataset.lbus || "ALL";
        this.render();
      }),
    );
    root.querySelectorAll<HTMLButtonElement>("[data-lstatus]").forEach((b) =>
      b.addEventListener("click", () => {
        this.activeStatus = (b.dataset.lstatus as LibStatusFilter) || "ALL";
        this.render();
      }),
    );

    root.querySelectorAll<HTMLElement>("[data-select-lib]").forEach((card) => {
      card.addEventListener("click", (e) => {
        if ((e.target as HTMLElement).closest("button")) return;
        this.selectedLibId = card.dataset.selectLib || this.selectedLibId;
        this.render();
      });
    });

    root.querySelectorAll<HTMLButtonElement>("[data-fav-lib]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const key = (btn.dataset.favLib || "").toLowerCase();
        if (!key) return;
        if (this.favorites.has(key)) this.favorites.delete(key);
        else this.favorites.add(key);
        this.persistFavorites();
        this.render();
      });
    });

    root.querySelectorAll<HTMLButtonElement>("[data-quick-include], [data-insp-include]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const id = btn.dataset.quickInclude || btn.dataset.inspInclude || "";
        const lib = this.catalog.find((l) => l.id === id);
        if (lib) this.cb.onInsertInclude(lib.header, lib.name);
      });
    });
    root.querySelectorAll<HTMLButtonElement>("[data-insp-example]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const lib = this.catalog.find((l) => l.id === btn.dataset.inspExample);
        if (lib) this.cb.onInsertExample(lib.minimalExample, lib.name);
      });
    });

    root.querySelectorAll<HTMLButtonElement>("[data-copy-text]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const text = btn.dataset.copyText || "";
        try {
          await navigator.clipboard.writeText(text);
          this.cb.showToast(`Copied ${text}`, "ok");
        } catch {
          this.cb.showToast("Clipboard unavailable", "err");
        }
      });
    });

    root.querySelector<HTMLSelectElement>("#sel-libs-compare")?.addEventListener("change", (e) => {
      this.compareLibId = (e.target as HTMLSelectElement).value || null;
      this.render();
    });

    root.querySelectorAll<HTMLButtonElement>("[data-install-lib]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const name = btn.dataset.installLib || "";
        if (name) this.installLibrary(name);
      });
    });

    root.querySelectorAll<HTMLSelectElement>(".sel-ver-rollback").forEach((sel) => {
      sel.addEventListener("change", () => {
        const name = sel.dataset.verLib || "";
        const ver = sel.value;
        const rec = this.installedMap.get(name.toLowerCase());
        if (rec && ver) {
          rec.version = ver;
          rec.pinned = true;
          this.persistInstalled();
          this.cb.showToast(`Switched ${rec.name} to v${ver} (pinned)`, "ok");
          this.render();
        }
      });
    });

    root.querySelectorAll<HTMLButtonElement>("[data-pin-lib]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = (btn.dataset.pinLib || "").toLowerCase();
        const rec = this.installedMap.get(key);
        if (!rec) return;
        rec.pinned = !rec.pinned;
        this.persistInstalled();
        this.cb.showToast(`${rec.name} ${rec.pinned ? "pinned at" : "unpinned from"} v${rec.version}`, "info");
        this.render();
      });
    });

    root.querySelectorAll<HTMLButtonElement>("[data-update-single]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const name = btn.dataset.updateSingle || "";
        const meta = findLibraryByName(name, this.catalog);
        if (meta) this.installLibrary(meta.name, meta.latestVersion);
      });
    });

    root.querySelectorAll<HTMLButtonElement>("[data-uninstall-lib]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const name = btn.dataset.uninstallLib || "";
        this.installedMap.delete(name.toLowerCase());
        this.persistInstalled();
        this.cb.showToast(`Removed ${name} from workspace`, "info");
        this.render();
      });
    });

    root.querySelector("#btn-update-all-safe")?.addEventListener("click", async () => {
      const targets: LibraryEntry[] = [];
      for (const rec of this.installedMap.values()) {
        const meta = findLibraryByName(rec.name, this.catalog);
        if (meta && !rec.pinned && isSafeUpdate(rec.version, meta.latestVersion)) {
          targets.push(meta);
        }
      }
      let cancelled = false;
      for (const t of targets) {
        await this.installLibrary(t.name, t.latestVersion);
        if (this.lastInstallCancelled) {
          cancelled = true;
          break;
        }
      }
      if (targets.length > 0) this.cb.showToast(cancelled ? "Library update cancelled" : `Updated ${targets.length} safe libraries`, cancelled ? "info" : "ok");
    });

    root.querySelector("#btn-cleanup-unused")?.addEventListener("click", () => {
      const unused = detectUnusedInstalledLibraries(this.cb.getSketchCode(), this.installedMap, this.catalog);
      for (const u of unused) this.installedMap.delete(u.name.toLowerCase());
      this.persistInstalled();
      this.cb.showToast(`Cleaned up ${unused.length} unused libraries`, "ok");
      this.render();
    });

    root.querySelector("#btn-rescan-sketch")?.addEventListener("click", () => {
      this.render();
      this.cb.showToast("Sketch #include audit refreshed", "info");
    });
    root.querySelector("#btn-install-all-missing")?.addEventListener("click", async () => {
      for (const lib of audit.missingLibraries) {
        await this.installLibrary(lib.name);
        if (this.lastInstallCancelled) break;
      }
    });

    root.querySelectorAll<HTMLButtonElement>("[data-install-bundle]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const bundle = ROBOTICS_BUNDLES.find((b) => b.id === btn.dataset.installBundle);
        if (!bundle) return;
        let count = 0;
        let cancelled = false;
        for (const libName of bundle.libraries) {
          if (!this.installedMap.has(libName.toLowerCase())) {
            const ok = await this.installLibrary(libName);
            if (ok) count++;
            if (this.lastInstallCancelled) {
              cancelled = true;
              break;
            }
          }
        }
        this.cb.showToast(cancelled ? `Bundle install cancelled: ${bundle.name}` : count > 0 ? `Installed ${count} packages from ${bundle.name}` : `${bundle.name} already installed`, cancelled ? "info" : "ok");
      });
    });

    root.querySelector<HTMLFormElement>("#form-save-profile")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const nameInp = root.querySelector<HTMLInputElement>("#inp-profile-name");
      const descInp = root.querySelector<HTMLInputElement>("#inp-profile-desc");
      const pName = (nameInp?.value || "").trim();
      if (!pName) return;
      this.customProfiles.unshift({
        id: `prof-${Date.now()}`,
        name: pName,
        description: (descInp?.value || "").trim(),
        arch: this.boardArch,
        libraries: Array.from(this.installedMap.values()).map((r) => r.name),
        createdAt: new Date().toISOString(),
      });
      this.persistProfiles();
      this.cb.showToast(`Saved profile "${pName}"`, "ok");
      this.render();
    });

    root.querySelectorAll<HTMLButtonElement>("[data-apply-profile]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const prof = this.customProfiles.find((p) => p.id === btn.dataset.applyProfile);
        if (!prof) return;
        let cancelled = false;
        for (const libName of prof.libraries) {
          if (!this.installedMap.has(libName.toLowerCase())) {
            await this.installLibrary(libName);
            if (this.lastInstallCancelled) {
              cancelled = true;
              break;
            }
          }
        }
        this.cb.showToast(cancelled ? `Profile apply cancelled: ${prof.name}` : `Applied profile "${prof.name}"`, cancelled ? "info" : "ok");
      });
    });

    root.querySelectorAll<HTMLButtonElement>("[data-delete-profile]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.customProfiles = this.customProfiles.filter((p) => p.id !== btn.dataset.deleteProfile);
        this.persistProfiles();
        this.render();
      });
    });

    root.querySelectorAll<HTMLButtonElement>("[data-mfmt]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.manifestFormat = (btn.dataset.mfmt as ManifestFormat) || "platformio";
        this.render();
      });
    });

    root.querySelector("#btn-copy-manifest")?.addEventListener("click", async () => {
      const { filename, content } = this.getManifestOutput();
      try {
        await navigator.clipboard.writeText(content);
        this.cb.showToast(`Copied ${filename} to clipboard`, "ok");
      } catch {
        this.cb.showToast("Clipboard unavailable", "err");
      }
    });

    root.querySelector("#btn-dl-manifest")?.addEventListener("click", () => {
      const { filename, content } = this.getManifestOutput();
      const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      this.cb.showToast(`Downloaded ${filename}`, "ok");
    });

    const lockArea = root.querySelector<HTMLTextAreaElement>("#txt-lockfile-import");
    lockArea?.addEventListener("input", () => {
      this.lockImportText = lockArea.value;
    });

    root.querySelector<HTMLInputElement>("#inp-lockfile-upload")?.addEventListener("change", async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      this.lockImportText = await file.text();
      this.render();
    });

    root.querySelector("#btn-apply-lockfile")?.addEventListener("click", () => {
      const parsed = parseAstroLockJson(this.lockImportText);
      if (!parsed.ok) {
        this.cb.showToast(parsed.error, "err");
        return;
      }
      this.installedMap.clear();
      for (const rec of parsed.data.libraries) {
        this.installedMap.set(rec.name.toLowerCase(), rec);
      }
      this.favorites = new Set(parsed.data.favorites.map((f) => f.toLowerCase()));
      if (parsed.data.customProfiles.length > 0) {
        this.customProfiles = parsed.data.customProfiles;
      }
      this.boardArch = parsed.data.boardArch;
      this.persistInstalled();
      this.persistFavorites();
      this.persistProfiles();
      this.lockImportText = "";
      this.cb.showToast(`Imported ${parsed.data.libraries.length} libraries from lockfile`, "ok");
      this.render();
    });
  }
}
