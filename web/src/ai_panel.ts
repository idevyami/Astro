/**
 * ASTRO AI Copilot Pro Workstation — Obsidian Glass 5-Tab Autonomous Robotics Agent
 * Zero emojis — crisp inline SVG icons & unified Obsidian Glass design system.
 */

import { computeLineDiff } from "./linter";
import {
  AI_PLAYBOOKS,
  AI_PROVIDER_PRESETS,
  AI_SLASH_COMMANDS,
  ASTRO_MCP_TOOLS,
  AgentAuditEntry,
  AiChatSession,
  AiProviderKind,
  COMMUNITY_ROBOTICS_SKILL_PACKS,
  DEFAULT_TOOL_POLICIES,
  McpClientTarget,
  ToolPermissionPolicy,
  auditAiProposedCode,
  autoFixAiProposedCode,
  buildExternalContextBundle,
  compactSessionTurns,
  computeSessionStats,
  computeUnifiedSketchDiff,
  createAgentAuditEntry,
  createAiSession,
  enhanceEmbeddedPrompt,
  estimateApiCostUsd,
  estimateContextBudget,
  expandSlashCommand,
  exportCustomSkillsJson,
  exportSessionMarkdown,
  exportSessionsJson,
  extractContextMentions,
  extractProposedLibraries,
  forkSessionAtTurn,
  generateContextualSuggestions,
  generateMcpConfig,
  matchContextMentions,
  parseCustomSkillsJson,
  parseSessionsJson,
  resolveToolPolicy,
  runOfflineHardwareTriage,
  sortAndFilterSessions,
  summarizeSessionTitle,
  validateAiConfig,
} from "./ai_intel";

interface RoboticsSkill {
  id: string;
  name: string;
  badge: string;
  description: string;
}

export interface CustomSkill {
  id: string;
  name: string;
  badge: string;
  prompt: string;
  enabled: boolean;
}

export interface AgentAction {
  tool: string;
  args: Record<string, unknown>;
  summary: string;
  requires_approval: boolean;
  status?: "pending" | "done" | "skipped" | "error";
  resultText?: string;
  previousCode?: string;
}

interface ChatTurn {
  role: "user" | "assistant";
  content: string;
  actions?: AgentAction[];
  latencyMs?: number;
}

interface AiConfig {
  provider: AiProviderKind;
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
  customPrompt: string;
  systemPromptOverride: string;
  agentMode: boolean;
  autoRunSafe: boolean;
  voiceLang: "fa-IR" | "en-US";
  activeSkills: string[];
  customSkills: CustomSkill[];
  toolPolicies: Record<string, ToolPermissionPolicy>;
}

export type AiWorkstationTab = "agent" | "playbooks" | "skills" | "engine" | "mcp";

const STORAGE_KEY = "astro_ai_config_v4";
const SESSIONS_STORAGE_KEY = "astro_ai_sessions_v2";
const LEGACY_HISTORY_KEY = "astro_ai_history_v1";

const SKILL_COMBOS: { id: string; label: string; skills: string[] }[] = [
  { id: "field", label: "24/7 Greenhouse/IoT", skills: ["field_reliability", "wiring_auditor", "power_pcb"] },
  { id: "drone", label: "Drone Stack", skills: ["firmware_architect", "pid_tuner", "sensor_fusion", "power_pcb"] },
  { id: "foc", label: "Motor FOC", skills: ["bldc_foc", "pid_tuner", "wiring_auditor"] },
  { id: "debug", label: "Debug All", skills: ["build_doctor", "wiring_auditor", "rtos_perf"] },
  { id: "rover", label: "Rover Nav", skills: ["kinematics", "comms_protocols", "sensor_fusion"] },
];

const SVG = {
  spark: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`,
  mic: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/></svg>`,
  send: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>`,
  stop: `<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="5" width="14" height="14" rx="2"/></svg>`,
  plus: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
  trash: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>`,
  copy: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`,
  download: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`,
  check: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`,
  refresh: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>`,
  undo: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg>`,
  terminal: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/></svg>`,
  warn: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
  play: `<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"/></svg>`,
};

export interface AiContextProvider {
  getCode: () => string;
  getFile: () => string;
  getBoard: () => string;
  getBuildLog: () => string;
  getSerialTail: () => string;
  getLintSummary: () => string;
  getCrashSummary: () => string;
  onInsertCode: (code: string) => void;
  onReplaceCode: (code: string) => void;
  onExecuteAction: (action: AgentAction) => Promise<{ ok: boolean; output: string; previousCode?: string }>;
  onToast: (msg: string, type?: "info" | "ok" | "err") => void;
}

export class AiCopilotView {
  private root: HTMLElement;
  private ctx: AiContextProvider;
  private activeTab: AiWorkstationTab = "agent";
  private skills: RoboticsSkill[] = [];
  private defaultUnifiedPrompt = "";
  private sessions: AiChatSession[] = [];
  private activeSessionId = "";
  private activeTurns: ChatTurn[] = [];
  private cfg: AiConfig;

  private includeCode = true;
  private includeBuild = true;
  private includeSerial = true;
  private includeLint = true;
  private includeCrash = true;

  private showSysPrompt = false;
  private showNewSkillForm = false;
  private showContextInspector = false;
  private sessionQuery = "";
  private playbookFilter: "ALL" | "DEBUG" | "FIRMWARE" | "HARDWARE" | "SAFETY" = "ALL";
  private mcpClient: McpClientTarget = "claude_desktop";
  private draftInput = "";
  private sending = false;
  private listening = false;
  private lastLatencyMs: number | null = null;
  private recognition: any = null;
  private abortCtrl: AbortController | null = null;
  private sessionEpoch = 0;
  private auditLog: AgentAuditEntry[] = [];
  private showSessionImport = false;

  constructor(root: HTMLElement, ctx: AiContextProvider) {
    this.root = root;
    this.ctx = ctx;
    this.cfg = this.loadConfig();
    this.initSessions();
    this.loadSkillsAndPrompt();
    this.render();
  }

  public refresh() {
    this.render();
  }

  public triggerDiagnose(prompt: string, skillId = "build_doctor") {
    if (!this.cfg.activeSkills.includes(skillId)) {
      this.cfg.activeSkills = [skillId, ...this.cfg.activeSkills];
      this.saveConfig();
    }
    this.activeTab = "agent";
    this.includeCode = true;
    this.includeBuild = true;
    this.includeSerial = true;
    this.includeLint = true;
    this.includeCrash = true;
    this.render();
    this.sendMessage(prompt, 0);
  }

  private initSessions() {
    try {
      const raw = localStorage.getItem(SESSIONS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          this.sessions = parsed.slice(0, 20);
          this.activeSessionId = this.sessions[0].id;
          this.activeTurns = this.sessions[0].turns.map((t) => ({ ...t }));
          return;
        }
      }
      // Migrate legacy single-session history if present
      const legacyRaw = localStorage.getItem(LEGACY_HISTORY_KEY);
      if (legacyRaw) {
        const legacyTurns = JSON.parse(legacyRaw);
        if (Array.isArray(legacyTurns) && legacyTurns.length > 0) {
          const valid = legacyTurns
            .filter((t: any) => t && (t.role === "user" || t.role === "assistant") && typeof t.content === "string")
            .slice(-30);
          const firstUser = valid.find((t: any) => t.role === "user")?.content || "Restored Session";
          const migrated = createAiSession(summarizeSessionTitle(firstUser));
          migrated.turns = valid;
          this.sessions = [migrated];
          this.activeSessionId = migrated.id;
          this.activeTurns = valid.map((t: any) => ({ ...t }));
          this.persistSessions();
          return;
        }
      }
    } catch {
      /* ignore */
    }
    const fresh = createAiSession("New Robotics Session");
    this.sessions = [fresh];
    this.activeSessionId = fresh.id;
    this.activeTurns = [];
  }

  private persistSessions() {
    try {
      const current = this.sessions.find((s) => s.id === this.activeSessionId);
      if (current) {
        current.turns = this.activeTurns.slice(-30).map((t) => ({
          role: t.role,
          content: t.content,
          latencyMs: t.latencyMs,
        }));
        current.updatedAt = new Date().toISOString();
      }
      localStorage.setItem(SESSIONS_STORAGE_KEY, JSON.stringify(this.sessions.slice(0, 20)));
    } catch {
      /* ignore */
    }
  }

  private getActiveSession(): AiChatSession {
    return this.sessions.find((s) => s.id === this.activeSessionId) || this.sessions[0];
  }

  private loadConfig(): AiConfig {
    try {
      const raw =
        localStorage.getItem(STORAGE_KEY) ||
        localStorage.getItem("astro_ai_config_v3") ||
        localStorage.getItem("astro_ai_config_v2");
      if (raw) {
        const parsed = JSON.parse(raw);
        const activeSkills =
          Array.isArray(parsed.activeSkills) && parsed.activeSkills.length > 0
            ? parsed.activeSkills.filter((s: unknown): s is string => typeof s === "string")
            : ["firmware_architect"];
        const customSkills: CustomSkill[] = Array.isArray(parsed.customSkills)
          ? parsed.customSkills.filter(
              (c: any): c is CustomSkill =>
                c && typeof c.id === "string" && typeof c.name === "string" && typeof c.prompt === "string",
            )
          : [];
        const temp = typeof parsed.temperature === "number" && Number.isFinite(parsed.temperature) ? parsed.temperature : 0.2;
        return {
          provider: parsed.provider || "gemini",
          baseUrl: parsed.baseUrl || "",
          apiKey: parsed.apiKey || "",
          model: parsed.model || "gemini-2.5-flash",
          temperature: Math.max(0, Math.min(1, temp)),
          customPrompt: parsed.customPrompt || "",
          systemPromptOverride: parsed.systemPromptOverride || "",
          agentMode: parsed.agentMode !== undefined ? parsed.agentMode : true,
          autoRunSafe: parsed.autoRunSafe !== undefined ? parsed.autoRunSafe : true,
          voiceLang: parsed.voiceLang || "fa-IR",
          activeSkills,
          customSkills,
          toolPolicies: { ...DEFAULT_TOOL_POLICIES, ...(parsed.toolPolicies || {}) },
        };
      }
    } catch {
      /* ignore */
    }
    return {
      provider: "gemini",
      baseUrl: "",
      apiKey: "",
      model: "gemini-2.5-flash",
      temperature: 0.2,
      customPrompt: "",
      systemPromptOverride: "",
      agentMode: true,
      autoRunSafe: true,
      voiceLang: "fa-IR",
      activeSkills: ["firmware_architect"],
      customSkills: [],
      toolPolicies: { ...DEFAULT_TOOL_POLICIES },
    };
  }

  private saveConfig() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.cfg));
    } catch {
      /* ignore */
    }
  }

  public dispose() {
    this.abortCtrl?.abort();
    this.abortCtrl = null;
    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch {
        /* ignore */
      }
      this.recognition = null;
    }
    this.listening = false;
  }

  private async loadSkillsAndPrompt() {
    try {
      const [sRes, pRes] = await Promise.all([fetch("/api/ai/skills"), fetch("/api/ai/system-prompt")]);
      if (sRes.ok) {
        const parsedSkills = safeParseJson(await sRes.text());
        if (Array.isArray(parsedSkills)) this.skills = parsedSkills;
      }
      if (pRes.ok) {
        const pj = safeParseJson(await pRes.text());
        if (pj && typeof pj === "object" && typeof (pj as Record<string, unknown>).prompt === "string") {
          this.defaultUnifiedPrompt = (pj as { prompt: string }).prompt;
        }
      }
      this.render();
    } catch {
      /* ignore */
    }
  }

  private toggleSkill(skillId: string) {
    const exists = this.cfg.activeSkills.includes(skillId);
    if (exists) {
      const enabledCustomCount = this.cfg.customSkills.filter((c) => c.enabled).length;
      if (this.cfg.activeSkills.length <= 1 && enabledCustomCount === 0) {
        this.ctx.onToast("Keep at least one active skill selected", "info");
        return;
      }
      this.cfg.activeSkills = this.cfg.activeSkills.filter((id) => id !== skillId);
    } else {
      this.cfg.activeSkills = [...this.cfg.activeSkills, skillId];
    }
    this.saveConfig();
    this.render();
  }

  private toggleVoice() {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      this.ctx.onToast("Voice recognition is not supported in this browser (use Chrome/Edge).", "err");
      return;
    }
    if (this.listening && this.recognition) {
      this.recognition.stop();
      this.listening = false;
      this.render();
      return;
    }
    const rec = new SR();
    rec.lang = this.cfg.voiceLang;
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onstart = () => {
      this.listening = true;
      this.render();
    };
    rec.onresult = (ev: any) => {
      const transcript = ev.results?.[0]?.[0]?.transcript?.trim();
      this.listening = false;
      this.render();
      if (transcript) {
        this.ctx.onToast(`Voice captured: "${transcript}"`, "info");
        this.sendMessage(transcript, 0);
      }
    };
    rec.onerror = () => {
      this.listening = false;
      this.render();
      this.ctx.onToast("Voice capture stopped or microphone permission denied.", "err");
    };
    rec.onend = () => {
      this.listening = false;
      this.render();
    };
    this.recognition = rec;
    rec.start();
  }

  private getActiveSkillSummary(): { count: number; label: string } {
    const builtInNames = this.cfg.activeSkills
      .map((id) => this.skills.find((s) => s.id === id)?.name || id)
      .filter(Boolean);
    const customNames = this.cfg.customSkills.filter((c) => c.enabled).map((c) => c.name);
    const all = [...builtInNames, ...customNames];
    if (all.length === 0) return { count: 1, label: "FIRMWARE ARCHITECT" };
    if (all.length <= 2) return { count: all.length, label: all.join(" + ").toUpperCase() };
    return { count: all.length, label: `${all[0].toUpperCase()} + ${all.length - 1} MORE` };
  }

  private computeBudget() {
    const code = this.ctx.getCode();
    const buildLog = this.ctx.getBuildLog();
    const serialTail = this.ctx.getSerialTail();
    const lintSummary = this.ctx.getLintSummary();
    const crashSummary = this.ctx.getCrashSummary();
    const historyChars = this.activeTurns.slice(-10).reduce((acc, t) => acc + t.content.length, 0);
    const customSkillsChars = this.cfg.customSkills
      .filter((c) => c.enabled)
      .reduce((acc, c) => acc + c.prompt.length, 0);
    return estimateContextBudget(
      {
        systemPromptChars: (this.cfg.systemPromptOverride || this.defaultUnifiedPrompt).length + 600,
        skillsPromptChars: this.cfg.activeSkills.length * 420 + customSkillsChars,
        code,
        buildLog,
        serialTail,
        lintSummary,
        crashSummary,
        historyChars,
        includeCode: this.includeCode,
        includeBuild: this.includeBuild,
        includeSerial: this.includeSerial,
        includeLint: this.includeLint,
        includeCrash: this.includeCrash,
      },
      this.cfg.provider,
      this.cfg.model,
    );
  }

  /* ---------- Tab Renderers ---------- */

  private renderSlashAreaHtml(boardName: string): string {
    const matchingSlash = this.draftInput.trim().startsWith("/")
      ? AI_SLASH_COMMANDS.filter((c) => c.command.startsWith(this.draftInput.trim().toLowerCase().split(" ")[0]))
      : [];
    if (matchingSlash.length > 0) {
      return `<div class="aiw-slash-popup">
        ${matchingSlash
          .slice(0, 5)
          .map(
            (c) => `
          <button type="button" class="aiw-slash-item" data-slash-fill="${escapeAttr(c.command)}">
            <strong>${escapeHtml(c.command)}</strong>
            <span>${escapeHtml(c.title)}</span>
            <small>${escapeHtml(c.description)}</small>
          </button>`,
          )
          .join("")}
      </div>`;
    }
    const matchingMentions = matchContextMentions(this.draftInput);
    if (matchingMentions.length > 0) {
      return `<div class="aiw-slash-popup">
        ${matchingMentions
          .map(
            (m) => `
          <button type="button" class="aiw-slash-item" data-mention-fill="${escapeAttr(m.token)}">
            <strong>${escapeHtml(m.token)}</strong>
            <span>${escapeHtml(m.label)}</span>
            <small>${escapeHtml(m.description)}</small>
          </button>`,
          )
          .join("")}
      </div>`;
    }
    return `<div class="aiw-quick-slash-bar">
      ${AI_SLASH_COMMANDS.slice(0, 6)
        .map(
          (c) => `<button type="button" class="pin3d-pill" data-slash-run="${escapeAttr(c.command)}" title="${escapeAttr(c.description)}">${escapeHtml(c.command)}</button>`,
        )
        .join("")}
      <span class="aiw-mention-hint">Type /command or @mention (Tab to fill) for ${escapeHtml(boardName)}</span>
    </div>`;
  }

  private updateSlashHostInPlace(boardName: string) {
    const host = this.root.querySelector<HTMLElement>("#aiw-slash-host");
    if (!host) return;
    host.innerHTML = this.renderSlashAreaHtml(boardName);
    host.querySelectorAll<HTMLButtonElement>("[data-slash-fill]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.draftInput = (btn.dataset.slashFill || "") + " ";
        const ref = this.root.querySelector<HTMLInputElement>("#ai-input");
        if (ref) {
          ref.value = this.draftInput;
          ref.focus();
          ref.setSelectionRange(this.draftInput.length, this.draftInput.length);
        }
        this.updateSlashHostInPlace(boardName);
      });
    });
    host.querySelectorAll<HTMLButtonElement>("[data-mention-fill]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const tok = btn.dataset.mentionFill || "";
        this.draftInput = this.draftInput.replace(/@[a-z]*$/i, tok + " ");
        const ref = this.root.querySelector<HTMLInputElement>("#ai-input");
        if (ref) {
          ref.value = this.draftInput;
          ref.focus();
          ref.setSelectionRange(this.draftInput.length, this.draftInput.length);
        }
        this.updateSlashHostInPlace(boardName);
      });
    });
    host.querySelectorAll<HTMLButtonElement>("[data-slash-run]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const cmdText = btn.dataset.slashRun || "";
        const exp = expandSlashCommand(cmdText);
        if (exp.matched) {
          this.runSlashOrPlaybook(cmdText, exp.matched.recommendedSkills, {
            code: exp.matched.needsCode,
            build: exp.matched.needsBuild,
            serial: exp.matched.needsSerial,
          });
        }
      });
    });
  }

  private renderAgentTab(boardName: string, budget: ReturnType<AiCopilotView["computeBudget"]>): string {
    const codeKb = (this.ctx.getCode().length / 1024).toFixed(1);
    const hasBuild = this.ctx.getBuildLog().trim().length > 0;
    const hasSerial = this.ctx.getSerialTail().trim().length > 0;
    const hasLint = this.ctx.getLintSummary().trim().length > 0;
    const hasCrash = this.ctx.getCrashSummary().trim().length > 0;
    const visibleSessions = sortAndFilterSessions(this.sessions, this.sessionQuery);

    return `
      <div class="aiw-agent-grid">
        <aside class="aiw-sessions-col">
          <div class="aiw-sessions-head">
            <span>THREADS (${this.sessions.length})</span>
            <button id="btn-ai-new-thread" class="btn btn-primary pin3d-btn-xs">${SVG.plus} NEW</button>
          </div>
          <input id="inp-ai-sess-search" class="aiw-sess-search" type="text" value="${escapeAttr(this.sessionQuery)}" placeholder="Filter threads..." />
          <div class="aiw-session-list">
            ${visibleSessions
              .map(
                (s) => `
              <div class="aiw-session-item ${s.id === this.activeSessionId ? "active" : ""} ${s.pinned ? "pinned" : ""}" data-sess-id="${escapeAttr(s.id)}">
                <div class="aiw-session-title">${s.pinned ? `<span class="aiw-pin-tag">PIN</span> ` : ""}${escapeHtml(s.title)}</div>
                <div class="aiw-session-meta">
                  <span>${s.turns.length} msg</span>
                  <div style="display:flex;align-items:center;gap:4px">
                    <button type="button" class="aiw-sess-pin ${s.pinned ? "active" : ""}" data-pin-sess="${escapeAttr(s.id)}" title="${s.pinned ? "Unpin thread" : "Pin thread"}">${s.pinned ? "UNPIN" : "PIN"}</button>
                    ${
                      this.sessions.length > 1
                        ? `<button type="button" class="aiw-sess-del" data-del-sess="${escapeAttr(s.id)}" title="Delete thread">${SVG.trash}</button>`
                        : ""
                    }
                  </div>
                </div>
              </div>`,
              )
              .join("")}
          </div>
          <div class="aiw-sessions-foot">
            <button id="btn-ai-export" class="btn btn-subtle pin3d-btn-xs" style="flex:1">${SVG.download} MD</button>
            <button id="btn-ai-export-json" class="btn btn-subtle pin3d-btn-xs" title="Copy all threads as portable JSON">JSON</button>
            <button id="btn-ai-import-toggle" class="btn btn-ghost pin3d-btn-xs" title="Import threads JSON">IMP</button>
            <button id="btn-ai-clear" class="btn btn-ghost pin3d-btn-xs" title="Clear current thread">${SVG.trash}</button>
          </div>
          ${
            this.showSessionImport
              ? `<div class="aiw-sess-import">
                  <textarea id="txt-sess-import" rows="2" placeholder="Paste astro-ai-sessions JSON..."></textarea>
                  <button id="btn-ai-import-apply" class="btn btn-primary pin3d-btn-xs">IMPORT THREADS</button>
                </div>`
              : ""
          }
        </aside>

        <section class="aiw-chat-stage">
          <div class="aiw-context-bar">
            <div class="aiw-ctx-chips">
              <span class="pin3d-switch-label">LIVE HARDWARE CONTEXT</span>
              <button class="pin3d-pill ${this.includeCode ? "active" : ""}" id="ctx-code">SKETCH (${codeKb} KB)</button>
              <button class="pin3d-pill ${this.includeBuild ? "active" : ""}" id="ctx-build">BUILD${hasBuild ? " · LIVE" : ""}</button>
              <button class="pin3d-pill ${this.includeSerial ? "active" : ""}" id="ctx-serial">SERIAL${hasSerial ? " · LIVE" : ""}</button>
              <button class="pin3d-pill ${this.includeLint ? "active" : ""}" id="ctx-lint">LINT${hasLint ? " · WARN" : ""}</button>
              <button class="pin3d-pill ${this.includeCrash ? "active" : ""}" id="ctx-crash">CRASH${hasCrash ? " · HIT" : ""}</button>
            </div>
            <div class="aiw-ctx-meter">
              <button class="pin3d-pill ${this.showContextInspector ? "active" : ""}" id="btn-ctx-inspect" title="Inspect token breakdown">INSPECT</button>
              <button class="btn btn-subtle pin3d-btn-xs" id="btn-offline-triage" title="Instant deterministic hardware triage without API key">${SVG.terminal} OFFLINE TRIAGE</button>
              <span>~${budget.totalTokens.toLocaleString()} tok</span>
              <div class="aiw-ctx-track"><div class="aiw-ctx-fill ${budget.status.toLowerCase()}" style="width:${Math.max(4, budget.utilizationPct)}%"></div></div>
            </div>
          </div>

          ${(() => {
            if (!this.showContextInspector) return "";
            const estCost = estimateApiCostUsd(budget.totalTokens, 1200, this.cfg.provider, this.cfg.model, this.cfg.baseUrl);
            const sStats = computeSessionStats(this.activeTurns, this.cfg.provider, this.cfg.model, this.cfg.baseUrl);
            return `<div class="aiw-ctx-drawer">
              <div><span>SYSTEM + SKILLS</span><strong>${budget.systemTokens} tok</strong></div>
              <div><span>SKETCH CODE</span><strong>${budget.codeTokens} tok</strong></div>
              <div><span>BUILD LOG</span><strong>${budget.buildTokens} tok</strong></div>
              <div><span>SERIAL TAIL</span><strong>${budget.serialTokens} tok</strong></div>
              <div><span>LINT + CRASH</span><strong>${budget.diagnosticsTokens} tok</strong></div>
              <div><span>EST. TURN / SESS</span><strong>${escapeHtml(estCost.formatted)} · ${sStats.codeBlockCount} blk</strong></div>
              <div class="aiw-ctx-drawer-act">
                ${
                  this.activeTurns.length > 5
                    ? `<button class="btn btn-primary pin3d-btn-xs" id="btn-compact-ctx">COMPACT OLDER TURNS (${this.activeTurns.length})</button>`
                    : ""
                }
                <button class="btn btn-subtle pin3d-btn-xs" id="btn-copy-ext-ctx">${SVG.copy} COPY FULL CONTEXT BUNDLE</button>
              </div>
            </div>`;
          })()}

          <div id="ai-messages" class="ai-messages aiw-messages"></div>

          ${(() => {
            const suggestions = generateContextualSuggestions({
              boardName,
              code: this.ctx.getCode(),
              buildLog: this.ctx.getBuildLog(),
              serialTail: this.ctx.getSerialTail(),
              lintSummary: this.ctx.getLintSummary(),
              crashSummary: this.ctx.getCrashSummary(),
            });
            return `<div class="aiw-smart-chips">
              <span class="pin3d-switch-label">NEXT ACTIONS</span>
              ${suggestions
                .map(
                  (s) => `<button type="button" class="aiw-smart-chip ${s.severity}" data-smart-prompt="${escapeAttr(s.prompt)}">${escapeHtml(s.label)}</button>`,
                )
                .join("")}
            </div>`;
          })()}

          <div id="aiw-slash-host">${this.renderSlashAreaHtml(boardName)}</div>

          <form id="ai-form" class="ai-input-row aiw-composer">
            <button id="btn-voice-lang" type="button" class="btn btn-ghost pin3d-btn-sm" title="Toggle Voice Language (Persian / English)">${this.cfg.voiceLang === "fa-IR" ? "FA" : "EN"}</button>
            <button id="btn-voice-mic" type="button" class="btn ${this.listening ? "btn-flash" : "btn-subtle"} pin3d-btn-sm" title="Speak command">
              ${SVG.mic} ${this.listening ? "LISTENING..." : "VOICE"}
            </button>
            <input id="ai-input" type="text" value="${escapeAttr(this.draftInput)}" placeholder="Command ASTRO Agent (/audit, @sketch, @crash or Persian/English)..." autocomplete="off" />
            <button id="btn-ai-enhance" type="button" class="btn btn-subtle pin3d-btn-sm" title="Upgrade brief prompt with MCU pin/RTOS constraints">${SVG.spark} ENHANCE</button>
            ${this.sending ? `<button id="btn-ai-stop" type="button" class="btn btn-ghost pin3d-btn-sm">${SVG.stop} STOP</button>` : ""}
            <button id="btn-ai-send" type="submit" class="btn btn-flash pin3d-btn-sm" ${this.sending ? "disabled" : ""}>${SVG.send} ${this.sending ? "ACTING..." : "RUN"}</button>
          </form>
        </section>
      </div>
    `;
  }

  private renderPlaybooksTab(): string {
    const cats: Array<"ALL" | "DEBUG" | "FIRMWARE" | "HARDWARE" | "SAFETY"> = ["ALL", "DEBUG", "FIRMWARE", "HARDWARE", "SAFETY"];
    const filtered = this.playbookFilter === "ALL" ? AI_PLAYBOOKS : AI_PLAYBOOKS.filter((p) => p.category === this.playbookFilter);

    return `
      <div class="pin3d-toolbar-row">
        <div class="pin3d-filter-pills">
          <span class="pin3d-switch-label">PLAYBOOK CATEGORY</span>
          ${cats.map((c) => `<button class="pin3d-pill ${this.playbookFilter === c ? "active" : ""}" data-pb-cat="${c}">${c}</button>`).join("")}
        </div>
        <span class="mono-dim" style="font-size:11px">${filtered.length} engineering playbooks · ${AI_SLASH_COMMANDS.length} slash commands</span>
      </div>

      <div class="aiw-playbooks-grid">
        ${filtered
          .map(
            (pb) => `
          <div class="aiw-playbook-card">
            <div class="aiw-pb-head">
              <span class="pin3d-cat-pill">${pb.category}</span>
              <strong>${escapeHtml(pb.title)}</strong>
            </div>
            <p class="aiw-pb-desc">${escapeHtml(pb.summary)}</p>
            <div class="aiw-pb-foot">
              <div class="aiw-pb-skills">${pb.skills.map((s) => `<span class="libs-mini-pill">${escapeHtml(s)}</span>`).join("")}</div>
              <button class="btn btn-primary pin3d-btn-xs" data-run-playbook="${escapeAttr(pb.id)}">${SVG.play} RUN PLAYBOOK</button>
            </div>
          </div>`,
          )
          .join("")}
      </div>

      <div class="pin3d-glass-panel">
        <div class="pin3d-panel-head">
          <strong>EMBEDDED SLASH COMMAND REFERENCE (${AI_SLASH_COMMANDS.length})</strong>
          <span class="mono-dim">Click any command to execute immediately in Agent Workspace</span>
        </div>
        <div class="pin3d-table-wrap">
          <table class="pin3d-table">
            <thead><tr><th>COMMAND</th><th>CATEGORY</th><th>TITLE</th><th>DESCRIPTION</th><th></th></tr></thead>
            <tbody>
              ${AI_SLASH_COMMANDS.map(
                (c) => `
                <tr>
                  <td><code>${escapeHtml(c.command)}</code></td>
                  <td><span class="pin3d-cat-pill">${c.category}</span></td>
                  <td><strong>${escapeHtml(c.title)}</strong></td>
                  <td class="mono-dim">${escapeHtml(c.description)}</td>
                  <td><button class="btn btn-subtle pin3d-btn-xs" data-slash-run="${escapeAttr(c.command)}">${SVG.play} RUN</button></td>
                </tr>`,
              ).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  private renderSkillsTab(): string {
    const skillSummary = this.getActiveSkillSummary();
    const effectiveSysPrompt = this.cfg.systemPromptOverride || this.defaultUnifiedPrompt;

    return `
      <div class="pin3d-split-2">
        <div class="pin3d-glass-panel">
          <div class="pin3d-panel-head">
            <strong>MULTI-SKILL ROBOTICS STACK (${skillSummary.count} ACTIVE)</strong>
            <div class="pin3d-auto-group">
              <button id="btn-skills-all" class="btn btn-subtle pin3d-btn-xs">TOGGLE ALL</button>
              <button id="btn-toggle-new-skill" class="btn btn-primary pin3d-btn-xs">${this.showNewSkillForm ? "CLOSE" : "+ CUSTOM SKILL"}</button>
            </div>
          </div>

          <div class="pin3d-filter-pills">
            <span class="pin3d-switch-label">PRESET COMBOS</span>
            ${SKILL_COMBOS.map((c) => `<button class="pin3d-pill" data-combo="${c.id}">${escapeHtml(c.label)}</button>`).join("")}
          </div>

          ${
            this.showNewSkillForm
              ? `<div class="aiw-custom-skill-form">
                  <div class="aiw-form-row-2">
                    <input id="new-skill-name" type="text" placeholder="Skill Name (e.g. MAVLink Drone Expert)" />
                    <input id="new-skill-badge" type="text" placeholder="Badge (e.g. MAVLINK / ROS2)" />
                  </div>
                  <textarea id="new-skill-prompt" class="ai-textarea" rows="3" placeholder="Engineering rules this skill enforces when stacked..."></textarea>
                  <button id="btn-save-custom-skill" class="btn btn-primary pin3d-btn-sm">${SVG.plus} ADD CUSTOM SKILL</button>
                </div>`
              : ""
          }

          <div class="skill-list aiw-skill-grid">
            ${this.cfg.customSkills
              .map(
                (cs) => `
              <div class="skill-btn ${cs.enabled ? "active" : ""}" data-custom-skill="${escapeAttr(cs.id)}" style="cursor:pointer">
                <div class="skill-head">
                  <span>${cs.enabled ? SVG.check : ""} ${escapeHtml(cs.name)}</span>
                  <div style="display:flex;gap:4px;align-items:center">
                    <span class="skill-badge">${escapeHtml(cs.badge || "CUSTOM")}</span>
                    <button type="button" class="btn btn-ghost btn-del-cskill pin3d-btn-xs" data-del-cskill="${escapeAttr(cs.id)}" title="Delete custom skill">${SVG.trash}</button>
                  </div>
                </div>
                <div class="skill-desc">${escapeHtml(cs.prompt.slice(0, 110))}${cs.prompt.length > 110 ? "..." : ""}</div>
              </div>`,
              )
              .join("")}
            ${this.skills
              .map((s) => {
                const active = this.cfg.activeSkills.includes(s.id);
                return `
              <button class="skill-btn ${active ? "active" : ""}" data-skill="${escapeAttr(s.id)}">
                <div class="skill-head"><span>${active ? SVG.check : ""} ${escapeHtml(s.name)}</span><span class="skill-badge">${escapeHtml(s.badge)}</span></div>
                <div class="skill-desc">${escapeHtml(s.description)}</div>
              </button>`;
              })
              .join("")}
          </div>
        </div>

        <div class="pin3d-glass-panel">
          <div class="pin3d-panel-head">
            <strong>UNIFIED SYSTEM PROMPT &amp; PERSONAL RULES</strong>
            <div class="pin3d-auto-group">
              <button id="btn-toggle-sysprompt" class="btn btn-subtle pin3d-btn-xs">${this.showSysPrompt ? "HIDE CORE" : "EDIT CORE"}</button>
              <button id="btn-reset-sysprompt" class="btn btn-ghost pin3d-btn-xs">RESET DEFAULT</button>
            </div>
          </div>

          <label class="field-lbl">Extra User Rules (always appended to every request)
            <textarea id="ai-custom-prompt" class="ai-textarea" rows="4" placeholder="e.g. Reply in Persian, prefer ESP32-S3 LEDC v3 APIs, keep explanations concise...">${escapeHtml(this.cfg.customPrompt || "")}</textarea>
          </label>

          ${
            this.showSysPrompt
              ? `<label class="field-lbl">ASTRO Core Unified System Prompt Override
                  <textarea id="ai-sys-override" class="ai-textarea" rows="12">${escapeHtml(effectiveSysPrompt)}</textarea>
                </label>`
              : `<div class="pin3d-empty-muted">ASTRO's engineered embedded robotics system prompt is active (${effectiveSysPrompt.length} chars). Click EDIT CORE above to inspect or customize it.</div>`
          }

          <div class="aiw-pack-section">
            <div class="pin3d-panel-head" style="margin-top:8px">
              <strong>COMMUNITY ROBOTICS SKILL PACKS (1-CLICK INSTALL)</strong>
            </div>
            <div class="pin3d-filter-pills">
              ${COMMUNITY_ROBOTICS_SKILL_PACKS.map(
                (pk) => `<button class="pin3d-pill" data-install-pack="${escapeAttr(pk.id)}" title="${escapeAttr(pk.prompt)}">+ ${escapeHtml(pk.name)}</button>`,
              ).join("")}
            </div>
            <div class="pin3d-export-actions" style="margin-top:8px">
              <button class="btn btn-subtle pin3d-btn-xs" id="btn-export-skills-json">${SVG.download} EXPORT CUSTOM SKILLS JSON</button>
            </div>
            <div class="pin3d-import-box">
              <textarea id="txt-skills-import" rows="2" placeholder="Paste astro-custom-skills JSON to import a skill pack..."></textarea>
              <button class="btn btn-subtle pin3d-btn-xs" id="btn-import-skills-json">IMPORT</button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  private renderEngineTab(): string {
    const validation = validateAiConfig(this.cfg);

    return `
      <div class="pin3d-split-2">
        <div class="pin3d-glass-panel">
          <div class="pin3d-panel-head">
            <strong>UNIVERSAL BYOK ENGINE &amp; PROVIDER PRESETS</strong>
            <button id="btn-test-ai" class="btn btn-primary pin3d-btn-xs">${SVG.play} TEST API PING</button>
          </div>

          <div class="aiw-presets-grid">
            ${AI_PROVIDER_PRESETS.map(
              (p) => `
              <button class="aiw-preset-card ${this.cfg.provider === p.provider && this.cfg.model === p.model ? "active" : ""}" data-preset="${p.id}">
                <strong>${escapeHtml(p.label)}</strong>
                <span>${escapeHtml(p.model || "Custom Model")}</span>
                <small>${escapeHtml(p.hint)}</small>
              </button>`,
            ).join("")}
          </div>

          <div class="aiw-engine-fields">
            <label class="field-lbl">API Protocol
              <select id="ai-provider" class="select-hw">
                <option value="gemini" ${this.cfg.provider === "gemini" ? "selected" : ""}>Google Gemini Native</option>
                <option value="openai_compat" ${this.cfg.provider === "openai_compat" ? "selected" : ""}>OpenAI-Compatible (OpenAI / OpenRouter / DeepSeek / Ollama / vLLM)</option>
                <option value="anthropic" ${this.cfg.provider === "anthropic" ? "selected" : ""}>Anthropic Claude</option>
              </select>
            </label>
            <label class="field-lbl">Custom Base URL (blank = provider default)
              <input id="ai-base-url" type="text" value="${escapeAttr(this.cfg.baseUrl)}" placeholder="Default or custom endpoint URL..." />
            </label>
            <label class="field-lbl">Model ID
              <input id="ai-model" type="text" value="${escapeAttr(this.cfg.model)}" placeholder="gemini-2.5-flash / gpt-4o-mini / claude-sonnet-4-20250514" />
            </label>
            <label class="field-lbl">API Key (stored locally in browser only)
              <input id="ai-key" type="password" value="${escapeAttr(this.cfg.apiKey)}" placeholder="Paste API key (optional for local Ollama)" />
            </label>
            <label class="field-lbl">Temperature: <strong id="ai-temp-val">${this.cfg.temperature.toFixed(2)}</strong> (${this.cfg.temperature <= 0.3 ? "Deterministic Firmware" : this.cfg.temperature <= 0.65 ? "Balanced" : "Creative"})
              <input id="ai-temp" type="range" min="0" max="1" step="0.05" value="${this.cfg.temperature}" />
            </label>
          </div>
        </div>

        <div class="pin3d-glass-panel">
          <div class="pin3d-panel-head">
            <strong>AUTONOMY POLICY &amp; CONFIGURATION HEALTH</strong>
            <span class="pin3d-boot-badge ${validation.valid ? "ok" : "warn"}">${validation.valid ? "READY" : "NEEDS SETUP"}</span>
          </div>

          <div class="aiw-toggle-list">
            <div class="aiw-toggle-row">
              <div>
                <strong>Autonomous Agent Tool Calling</strong>
                <p class="mono-dim">Allows ASTRO Agent to propose sketch patches, compile, inspect USB ports, and load Circuit Lab presets.</p>
              </div>
              <button class="pin3d-pill ${this.cfg.agentMode ? "active" : ""}" id="btn-agent-mode">${this.cfg.agentMode ? "ENABLED" : "OFF"}</button>
            </div>
            <div class="aiw-toggle-row">
              <div>
                <strong>Auto-Run Safe Read/Compile Tools</strong>
                <p class="mono-dim">Automatically executes non-destructive actions (compile, USB doctor, view switch) while gating flash/overwrite behind approval.</p>
              </div>
              <button class="pin3d-pill ${this.cfg.autoRunSafe ? "active" : ""}" id="btn-autorun-safe">${this.cfg.autoRunSafe ? "AUTO-SAFE" : "MANUAL"}</button>
            </div>
          </div>

          ${
            validation.errors.length === 0 && validation.warnings.length === 0
              ? `<div class="pin3d-empty-ok">${SVG.check} Engine configuration validated. Ready for low-latency embedded firmware generation.</div>`
              : `<div class="pin3d-issue-list">
                  ${validation.errors
                    .map((e) => `<div class="pin3d-plan-alert sev-critical">${SVG.warn} <span>${escapeHtml(e)}</span></div>`)
                    .join("")}
                  ${validation.warnings
                    .map((w) => `<div class="pin3d-plan-alert sev-warn">${SVG.warn} <span>${escapeHtml(w)}</span></div>`)
                    .join("")}
                </div>`
          }

          <div class="pin3d-panel-head" style="margin-top:6px">
            <strong>PER-TOOL PERMISSION MATRIX (AUTO / ASK / BLOCK)</strong>
          </div>
          <div class="aiw-policy-matrix">
            ${Object.keys(DEFAULT_TOOL_POLICIES)
              .map((tool) => {
                const cur = this.cfg.toolPolicies[tool] || DEFAULT_TOOL_POLICIES[tool];
                return `<div class="aiw-policy-row">
                  <code>${escapeHtml(tool)}</code>
                  <div class="pin3d-filter-pills">
                    ${(["AUTO", "ASK", "BLOCK"] as ToolPermissionPolicy[])
                      .map(
                        (pol) =>
                          `<button class="pin3d-pill ${cur === pol ? "active" : ""}" data-tool-pol="${escapeAttr(tool)}:${pol}">${pol}</button>`,
                      )
                      .join("")}
                  </div>
                </div>`;
              })
              .join("")}
          </div>
        </div>
      </div>
    `;
  }

  private renderMcpTab(): string {
    const mcpSnippet = generateMcpConfig(this.mcpClient, "sketches");

    return `
      <div class="pin3d-split-2">
        <div class="pin3d-glass-panel">
          <div class="pin3d-panel-head">
            <strong>BUILT-IN ASTRO MCP SERVER (STDIO)</strong>
            <div class="pin3d-filter-pills">
              <button class="pin3d-pill ${this.mcpClient === "claude_desktop" ? "active" : ""}" data-mcp-client="claude_desktop">CLAUDE DESKTOP</button>
              <button class="pin3d-pill ${this.mcpClient === "cursor" ? "active" : ""}" data-mcp-client="cursor">CURSOR</button>
              <button class="pin3d-pill ${this.mcpClient === "vscode" ? "active" : ""}" data-mcp-client="vscode">VS CODE</button>
            </div>
          </div>
          <p class="mono-dim" style="font-size:11.5px;margin:0">Connect any external MCP-compatible AI coding agent directly to ASTRO's local Rust hardware bridge, compiler, serial monitor, and workspace.</p>
          <pre class="pin3d-export-pre">${escapeHtml(mcpSnippet)}</pre>
          <div class="pin3d-export-actions">
            <button id="btn-copy-mcp" class="btn btn-primary pin3d-btn-sm">${SVG.copy} COPY MCP CONFIG</button>
          </div>
        </div>

        <div class="pin3d-glass-panel">
          <div class="pin3d-panel-head">
            <strong>EXPOSED ROBOTICS MCP TOOLS (${ASTRO_MCP_TOOLS.length})</strong>
            <span class="mono-dim">Human-in-the-loop approval enforced on hardware writes</span>
          </div>
          <div class="pin3d-table-wrap">
            <table class="pin3d-table">
              <thead><tr><th>TOOL</th><th>GROUP</th><th>POLICY</th><th>CAPABILITY</th></tr></thead>
              <tbody>
                ${ASTRO_MCP_TOOLS.map(
                  (t) => `
                  <tr>
                    <td><code>${escapeHtml(t.name)}</code></td>
                    <td><span class="pin3d-cat-pill">${t.category}</span></td>
                    <td><span class="pin3d-boot-badge ${t.safety === "SAFE" ? "ok" : "warn"}">${t.safety}</span></td>
                    <td class="mono-dim">${escapeHtml(t.description)}</td>
                  </tr>`,
                ).join("")}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div class="pin3d-glass-panel" style="margin-top:12px">
        <div class="pin3d-panel-head">
          <strong>AGENT EXECUTION AUDIT TRAIL (${this.auditLog.length})</strong>
          <div style="display:flex;gap:6px">
            <button id="btn-copy-audit-json" class="btn btn-subtle pin3d-btn-xs">${SVG.copy} COPY AUDIT JSON</button>
            <button id="btn-clear-audit-log" class="btn btn-ghost pin3d-btn-xs">${SVG.trash} CLEAR</button>
          </div>
        </div>
        ${
          this.auditLog.length === 0
            ? `<p class="mono-dim" style="font-size:11.5px;margin:4px 0">No autonomous tool executions recorded in this session yet. Every AUTO, ASK, and BLOCKED tool call is logged here.</p>`
            : `<div class="pin3d-table-wrap"><table class="pin3d-table"><thead><tr><th>TIME</th><th>TOOL</th><th>POLICY</th><th>STATUS</th><th>DETAILS</th></tr></thead><tbody>${this.auditLog
                .slice(0, 25)
                .map(
                  (e) => `<tr>
                    <td class="mono-dim">${new Date(e.timestamp).toLocaleTimeString()}</td>
                    <td><code>${escapeHtml(e.tool)}</code></td>
                    <td><span class="pin3d-cat-pill">${e.policy}</span></td>
                    <td><span class="pin3d-boot-badge ${e.status === "EXECUTED" ? "ok" : e.status === "BLOCKED" || e.status === "FAILED" ? "err" : "warn"}">${e.status}</span></td>
                    <td class="mono-dim">${escapeHtml(e.summary)}</td>
                  </tr>`,
                )
                .join("")}</tbody></table></div>`
        }
      </div>
    `;
  }

  /* ---------- Main Render ---------- */

  private render() {
    const skillSummary = this.getActiveSkillSummary();
    const boardName = this.ctx.getBoard().split(" (")[0];
    const budget = this.computeBudget();
    const validation = validateAiConfig(this.cfg);

    const tabs: Array<{ id: AiWorkstationTab; label: string; badge?: string }> = [
      { id: "agent", label: "AGENT WORKSPACE", badge: String(this.activeTurns.length) },
      { id: "playbooks", label: "PLAYBOOKS & MACROS", badge: String(AI_PLAYBOOKS.length) },
      { id: "skills", label: "SKILLS & PROMPTS", badge: String(skillSummary.count) },
      { id: "engine", label: "ENGINE & BYOK", badge: validation.valid ? "OK" : "KEY" },
      { id: "mcp", label: "MCP & TOOLS", badge: String(ASTRO_MCP_TOOLS.length) },
    ];

    let bodyHtml = "";
    if (this.activeTab === "agent") bodyHtml = this.renderAgentTab(boardName, budget);
    else if (this.activeTab === "playbooks") bodyHtml = this.renderPlaybooksTab();
    else if (this.activeTab === "skills") bodyHtml = this.renderSkillsTab();
    else if (this.activeTab === "engine") bodyHtml = this.renderEngineTab();
    else bodyHtml = this.renderMcpTab();

    this.root.innerHTML = `
      <div class="aiw-workstation">
        <div class="pin3d-topbar aiw-topbar">
          <div class="pin3d-brand">
            ${SVG.spark}
            <div class="pin3d-brand-text">
              <strong>AI COPILOT PRO</strong>
              <span>${escapeHtml(boardName)} · ${escapeHtml(this.cfg.model || "No Model")}</span>
            </div>
          </div>

          <div class="pin3d-tabs" role="tablist">
            ${tabs
              .map(
                (t) => `
              <button class="pin3d-tab-btn ${this.activeTab === t.id ? "active" : ""}" data-ai-tab="${t.id}" role="tab">
                <span>${t.label}</span>
                ${t.badge !== undefined ? `<span class="pin3d-tab-badge">${t.badge}</span>` : ""}
              </button>`,
              )
              .join("")}
          </div>

          <div class="aiw-top-actions">
            <button class="pin3d-pill ${this.cfg.agentMode ? "active" : ""}" id="btn-top-agent-mode">AGENT: ${this.cfg.agentMode ? "ON" : "OFF"}</button>
            <button class="pin3d-pill ${this.cfg.autoRunSafe ? "active" : ""}" id="btn-top-autorun">AUTO: ${this.cfg.autoRunSafe ? "SAFE" : "ASK"}</button>
          </div>
        </div>

        <div class="pin3d-kpi-ribbon aiw-kpi-ribbon">
          <div class="pin3d-kpi">
            <span>ACTIVE ENGINE</span>
            <strong class="${validation.valid ? "cyan" : "crimson"}">${escapeHtml(this.cfg.model || "UNSET")}</strong>
          </div>
          <div class="pin3d-kpi">
            <span>STACKED SKILLS</span>
            <strong>${skillSummary.count} · ${escapeHtml(skillSummary.label.slice(0, 18))}</strong>
          </div>
          <div class="pin3d-kpi">
            <span>CONTEXT PAYLOAD</span>
            <strong class="${budget.status === "OPTIMAL" ? "emerald" : "crimson"}">~${budget.totalTokens.toLocaleString()} tok (${budget.utilizationPct}%)</strong>
          </div>
          <div class="pin3d-kpi">
            <span>AUTONOMY POLICY</span>
            <strong>${this.cfg.agentMode ? (this.cfg.autoRunSafe ? "AGENT + AUTO-SAFE" : "AGENT + MANUAL") : "CHAT ONLY"}</strong>
          </div>
          <div class="pin3d-kpi">
            <span>LAST LATENCY</span>
            <strong class="emerald">${this.lastLatencyMs !== null ? `${this.lastLatencyMs} ms` : "READY"}</strong>
          </div>
        </div>

        <div class="aiw-content">${bodyHtml}</div>
      </div>
    `;

    if (this.activeTab === "agent") {
      this.renderMessages();
    }
    this.bindEvents();
  }

  private renderMessages() {
    const box = this.root.querySelector("#ai-messages");
    if (!box) return;
    if (this.activeTurns.length === 0) {
      box.innerHTML = `
        <div class="ai-empty aiw-empty-card">
          <div class="aiw-empty-icon">${SVG.terminal}</div>
          <h3>ASTRO Autonomous Robotics Copilot</h3>
          <p>Grounded in your active sketch, GCC build log, Serial Monitor tail, static linter, and 3D pinout rules. Type <code>/command</code>, <code>@mention</code>, or speak in <strong>Persian or English</strong>.</p>
          <div class="aiw-empty-starters">
            <button type="button" class="aiw-starter-btn" data-empty-act="triage"><strong>OFFLINE TRIAGE</strong><span>Instant 0-API hardware &amp; crash scan</span></button>
            <button type="button" class="aiw-starter-btn" data-empty-act="audit"><strong>/audit SKETCH</strong><span>RTOS, ISR, WDT &amp; ESP32 v3 review</span></button>
            <button type="button" class="aiw-starter-btn" data-empty-act="pinout"><strong>/pinout SAFETY</strong><span>Verify strapping, ADC2 &amp; input-only pins</span></button>
          </div>
        </div>
      `;
      box.querySelectorAll<HTMLButtonElement>("[data-empty-act]").forEach((b) => {
        b.addEventListener("click", () => {
          const act = b.dataset.emptyAct;
          if (act === "triage") {
            this.root.querySelector<HTMLButtonElement>("#btn-offline-triage")?.click();
          } else if (act === "audit") {
            this.runSlashOrPlaybook("/audit", ["firmware_architect", "safety_reviewer"], { code: true, build: true });
          } else if (act === "pinout") {
            this.runSlashOrPlaybook("/pinout", ["pinout_expert"], { code: true });
          }
        });
      });
      return;
    }

    box.innerHTML = "";
    this.activeTurns.forEach((turn, turnIdx) => {
      const msgEl = document.createElement("div");
      msgEl.className = `ai-msg ${turn.role}`;

      if (turn.role === "user") {
        msgEl.textContent = turn.content;
      } else {
        const cleaned = turn.content.replace(/```astro_action[\s\S]*?```/g, "").trim();
        const parts = cleaned.split(/```(?:cpp|c\+\+|c|ino|arduino|json|yaml|bash)?\n([\s\S]*?)```/g);
        parts.forEach((part, idx) => {
          if (idx % 2 === 0) {
            if (part.trim()) {
              const p = document.createElement("div");
              p.className = "ai-prose";
              p.innerHTML = renderLightMarkdown(part.trim());
              msgEl.appendChild(p);
            }
          } else {
            let currentCode = part.trim();
            let showDiff = false;
            const wrap = document.createElement("div");
            wrap.className = "ai-code-card";
            const renderCodeCard = () => {
              const board = this.ctx.getBoard();
              const safety = auditAiProposedCode(currentCode, board);
              const autoFixPreview = safety.safe ? { code: currentCode, fixesApplied: [] } : autoFixAiProposedCode(currentCode, board);
              const safetyBadge = safety.safe
                ? `<span class="pin3d-boot-badge ok">PRE-FLIGHT SAFE</span>`
                : `<span class="pin3d-boot-badge ${safety.criticalCount > 0 ? "err" : "warn"}" title="${escapeAttr(safety.issues.map((i) => i.message).join(" | "))}">${safety.issues.length} HARDWARE HAZARD(S)</span>`;
              const safetyBanner = safety.safe
                ? ""
                : `<div class="aiw-safety-strip ${safety.criticalCount > 0 ? "err" : "warn"}">
                    ${safety.issues.map((i) => `<div><strong>[${i.severity}] ${escapeHtml(i.rule)}:</strong> ${escapeHtml(i.message)}</div>`).join("")}
                    ${
                      autoFixPreview.fixesApplied.length > 0
                        ? `<div class="aiw-safety-fix-row"><button type="button" class="btn btn-flash btn-autofix pin3d-btn-xs">${SVG.check} AUTO-FIX SAFE (${autoFixPreview.fixesApplied.length})</button></div>`
                        : ""
                    }
                  </div>`;
              let bodyHtml = `<pre class="code-preview">${escapeHtml(currentCode)}</pre>`;
              if (showDiff) {
                const diff = computeUnifiedSketchDiff(this.ctx.getCode(), currentCode);
                const diffLines = diff.lines
                  .slice(0, 120)
                  .map((l) => {
                    const prefix = l.type === "add" ? "+" : l.type === "del" ? "-" : " ";
                    const cls = l.type === "add" ? "diff-add" : l.type === "del" ? "diff-del" : "diff-ctx";
                    return `<div class="${cls}">${prefix} ${escapeHtml(l.text)}</div>`;
                  })
                  .join("");
                bodyHtml = `<div class="aiw-inline-diff">
                  <div class="aiw-inline-diff-head">
                    <span>UNIFIED DIFF VS ACTIVE SKETCH</span>
                    <div><span class="diff-stat-add">+${diff.added}</span> <span class="diff-stat-del">-${diff.removed}</span></div>
                  </div>
                  <div class="ai-diff-body">${diff.identical ? `<div class="diff-ctx">(identical to active sketch)</div>` : diffLines}</div>
                </div>`;
              }
              const proposedLibs = extractProposedLibraries(currentCode);
              const libsBar = proposedLibs.length > 0
                ? `<div class="aiw-lib-pills">
                    <span class="mono-dim">DETECTED LIBS:</span>
                    ${proposedLibs
                      .map(
                        (l) => `<button type="button" class="pin3d-pill btn-inst-lib" data-lib-name="${escapeAttr(l.library)}" title="Install ${escapeAttr(l.library)} for &lt;${escapeAttr(l.header)}&gt;">+ INSTALL ${escapeHtml(l.library)}</button>`,
                      )
                      .join("")}
                  </div>`
                : "";
              wrap.innerHTML = `
                <div class="ai-code-head">
                  <div style="display:flex;align-items:center;gap:8px">
                    <span class="mono-dim">C++ / EMBEDDED CODE</span>
                    ${safetyBadge}
                  </div>
                  <div class="ai-code-btns">
                    <button class="btn ${showDiff ? "btn-primary" : "btn-ghost"} btn-diff-toggle pin3d-btn-xs">${showDiff ? "VIEW CODE" : "DIFF VS SKETCH"}</button>
                    <button class="btn btn-ghost btn-cpy pin3d-btn-xs">${SVG.copy} COPY</button>
                    <button class="btn btn-subtle btn-ins pin3d-btn-xs">INSERT</button>
                    <button class="btn btn-verify btn-rep pin3d-btn-xs">REPLACE SKETCH</button>
                  </div>
                </div>
                ${libsBar}
                ${safetyBanner}
                ${bodyHtml}
              `;
              wrap.querySelectorAll<HTMLButtonElement>(".btn-inst-lib").forEach((lb) => {
                lb.addEventListener("click", async () => {
                  const libName = lb.dataset.libName || "";
                  if (!libName) return;
                  lb.disabled = true;
                  lb.textContent = `INSTALLING ${libName}...`;
                  try {
                    const res = await this.ctx.onExecuteAction({
                      tool: "install_library",
                      args: { name: libName },
                      summary: `Install library ${libName}`,
                      requires_approval: false,
                    });
                    this.auditLog.unshift(
                      createAgentAuditEntry("install_library", "AUTO", res.ok ? "EXECUTED" : "FAILED", res.output || libName),
                    );
                    lb.textContent = res.ok ? `INSTALLED ${libName}` : `RETRY ${libName}`;
                    lb.disabled = res.ok;
                    this.ctx.onToast(res.ok ? `Installed ${libName}` : `Failed to install ${libName}`, res.ok ? "ok" : "err");
                  } catch (err) {
                    lb.disabled = false;
                    lb.textContent = `+ INSTALL ${libName}`;
                    this.ctx.onToast(String(err), "err");
                  }
                });
              });
              wrap.querySelector(".btn-diff-toggle")?.addEventListener("click", () => {
                showDiff = !showDiff;
                renderCodeCard();
              });
              wrap.querySelector(".btn-autofix")?.addEventListener("click", () => {
                const res = autoFixAiProposedCode(currentCode, this.ctx.getBoard());
                if (res.fixesApplied.length > 0) {
                  currentCode = res.code;
                  renderCodeCard();
                  this.ctx.onToast(`Auto-fixed ${res.fixesApplied.length} hazard(s): ${res.fixesApplied[0]}`, "ok");
                }
              });
              wrap.querySelector(".btn-cpy")?.addEventListener("click", async () => {
                try {
                  await navigator.clipboard.writeText(currentCode);
                  this.ctx.onToast("Copied C++ snippet", "ok");
                } catch {
                  this.ctx.onToast("Clipboard unavailable in this browser context", "err");
                }
              });
              wrap.querySelector(".btn-ins")?.addEventListener("click", () => this.ctx.onInsertCode(currentCode));
              wrap.querySelector(".btn-rep")?.addEventListener("click", () => this.ctx.onReplaceCode(currentCode));
            };
            renderCodeCard();
            msgEl.appendChild(wrap);
          }
        });

        if (turn.actions && turn.actions.length > 0) {
          const stack = document.createElement("div");
          stack.className = "agent-actions-stack";

          const pendingActions = turn.actions.filter((a) => !a.status || a.status === "pending");
          if (pendingActions.length >= 2) {
            const bar = document.createElement("div");
            bar.style.cssText = "display:flex;justify-content:flex-end;margin-bottom:4px";
            const btnAll = document.createElement("button");
            btnAll.className = "btn btn-flash pin3d-btn-sm";
            btnAll.innerHTML = `${SVG.check} APPROVE ALL (${pendingActions.length})`;
            btnAll.addEventListener("click", async () => {
              btnAll.disabled = true;
              btnAll.textContent = "RUNNING ALL...";
              for (const act of pendingActions) {
                try {
                  const res = await this.ctx.onExecuteAction(act);
                  act.status = res.ok ? "done" : "error";
                  act.resultText = res.output;
                  if (res.previousCode !== undefined) act.previousCode = res.previousCode;
                } catch (err) {
                  act.status = "error";
                  act.resultText = String(err);
                }
              }
              this.renderMessages();
            });
            bar.appendChild(btnAll);
            stack.appendChild(bar);
          }

          for (const action of turn.actions) {
            const card = document.createElement("div");
            card.className = `agent-action-card ${action.status || "pending"}`;
            const restoreBtnHtml =
              action.tool === "replace_sketch" && action.status === "done" && action.previousCode !== undefined
                ? `<button class="btn btn-ghost btn-restore-act pin3d-btn-xs" title="Revert sketch to version before this AI edit">${SVG.undo} RESTORE</button>`
                : "";
            const statusBadge =
              action.status === "done"
                ? `<div class="agent-action-btns">${restoreBtnHtml}<span class="badge-ok">EXECUTED</span></div>`
                : action.status === "error"
                  ? `<span class="badge-err">FAILED</span>`
                  : action.status === "skipped"
                    ? `<span class="mono-dim">SKIPPED</span>`
                    : `<div class="agent-action-btns">
                         <button class="btn btn-flash btn-approve-act pin3d-btn-xs">APPROVE &amp; RUN</button>
                         <button class="btn btn-ghost btn-skip-act pin3d-btn-xs">SKIP</button>
                       </div>`;

            let diffHtml = "";
            if (action.tool === "replace_sketch" && typeof action.args?.code === "string") {
              const baseCode = action.previousCode !== undefined ? action.previousCode : this.ctx.getCode();
              const diff = computeLineDiff(baseCode, action.args.code, 36);
              const linesHtml = diff.lines
                .map((l) => {
                  const prefix = l.kind === "add" ? "+" : l.kind === "del" ? "-" : " ";
                  const cls = l.kind === "add" ? "diff-add" : l.kind === "del" ? "diff-del" : "diff-ctx";
                  return `<div class="${cls}">${prefix} ${escapeHtml(l.text)}</div>`;
                })
                .join("");
              diffHtml = `
                <details class="ai-diff-box" ${action.status === "pending" || !action.status ? "open" : ""}>
                  <summary class="ai-diff-summary">
                    <span>CODE DIFF PREVIEW</span>
                    <span class="diff-stat-add">+${diff.added}</span>
                    <span class="diff-stat-del">-${diff.removed}</span>
                  </summary>
                  <div class="ai-diff-body">${linesHtml || `<div class="diff-ctx">(no line changes)</div>`}</div>
                </details>
              `;
            }

            card.innerHTML = `
              <div class="agent-action-head">
                <div>
                  <span class="skill-badge">${escapeHtml(action.tool)}</span>
                  <strong>${escapeHtml(action.summary)}</strong>
                </div>
                ${statusBadge}
              </div>
              ${diffHtml}
              ${action.resultText ? `<div class="agent-action-result mono-dim">${escapeHtml(action.resultText)}</div>` : ""}
            `;

            card.querySelector<HTMLButtonElement>(".btn-restore-act")?.addEventListener("click", () => {
              if (action.previousCode !== undefined) {
                this.ctx.onReplaceCode(action.previousCode);
                this.ctx.onToast("Restored previous sketch version", "ok");
              }
            });

            const approveBtn = card.querySelector<HTMLButtonElement>(".btn-approve-act");
            const skipBtn = card.querySelector<HTMLButtonElement>(".btn-skip-act");
            approveBtn?.addEventListener("click", async () => {
              if (approveBtn.disabled) return;
              approveBtn.disabled = true;
              if (skipBtn) skipBtn.disabled = true;
              approveBtn.textContent = "RUNNING...";
              try {
                const res = await this.ctx.onExecuteAction(action);
                action.status = res.ok ? "done" : "error";
                action.resultText = res.output;
                if (res.previousCode !== undefined) action.previousCode = res.previousCode;
              } catch (err) {
                action.status = "error";
                action.resultText = String(err);
              }
              this.renderMessages();
            });
            skipBtn?.addEventListener("click", () => {
              action.status = "skipped";
              this.renderMessages();
            });
            stack.appendChild(card);
          }
          msgEl.appendChild(stack);
        }

        const isLastTurn = turnIdx === this.activeTurns.length - 1;
        const foot = document.createElement("div");
        foot.className = "mono-dim";
        foot.style.cssText = "display:flex;align-items:center;justify-content:space-between;margin-top:6px;font-size:11px;gap:8px";
        foot.innerHTML = `<span>${turn.latencyMs ? `Responded in ${turn.latencyMs} ms` : ""}</span>`;
        const footActs = document.createElement("div");
        footActs.style.cssText = "display:flex;align-items:center;gap:6px";
        const copyTurnBtn = document.createElement("button");
        copyTurnBtn.className = "btn btn-ghost pin3d-btn-xs";
        copyTurnBtn.innerHTML = `${SVG.copy} COPY`;
        copyTurnBtn.title = "Copy full response as Markdown";
        copyTurnBtn.addEventListener("click", async () => {
          try {
            await navigator.clipboard.writeText(cleaned || turn.content);
            this.ctx.onToast("Copied response Markdown", "ok");
          } catch {
            this.ctx.onToast("Clipboard unavailable in this browser context", "err");
          }
        });
        footActs.appendChild(copyTurnBtn);
        const forkBtn = document.createElement("button");
        forkBtn.className = "btn btn-ghost pin3d-btn-xs";
        forkBtn.textContent = "FORK THREAD";
        forkBtn.title = "Branch a new thread from this turn";
        forkBtn.addEventListener("click", () => {
          this.persistSessions();
          const forked = forkSessionAtTurn(this.getActiveSession(), turnIdx);
          this.sessions.unshift(forked);
          this.activeSessionId = forked.id;
          this.activeTurns = forked.turns.map((t) => ({ ...t }));
          this.persistSessions();
          this.render();
          this.ctx.onToast(`Forked new branch: ${forked.title}`, "ok");
        });
        footActs.appendChild(forkBtn);
        if (isLastTurn && !this.sending) {
          const retryBtn = document.createElement("button");
          retryBtn.className = "btn btn-ghost pin3d-btn-xs";
          retryBtn.innerHTML = `${SVG.refresh} RETRY`;
          retryBtn.addEventListener("click", () => this.regenerateLast());
          footActs.appendChild(retryBtn);
        }
        foot.appendChild(footActs);
        msgEl.appendChild(foot);
      }
      box.appendChild(msgEl);
    });
    box.scrollTop = box.scrollHeight;
  }

  private regenerateLast() {
    if (this.sending || this.activeTurns.length < 2) return;
    if (this.activeTurns[this.activeTurns.length - 1].role !== "assistant") return;
    const lastUser = this.activeTurns[this.activeTurns.length - 2];
    if (!lastUser || lastUser.role !== "user") return;
    const prompt = lastUser.content;
    this.activeTurns.splice(this.activeTurns.length - 2, 2);
    this.persistSessions();
    this.sendMessage(prompt, 0);
  }

  private runSlashOrPlaybook(commandOrPrompt: string, skills?: string[], flags?: { code?: boolean; build?: boolean; serial?: boolean }) {
    if (skills && skills.length > 0) {
      this.cfg.activeSkills = Array.from(new Set([...skills]));
      this.saveConfig();
    }
    if (flags?.code !== undefined) this.includeCode = flags.code;
    if (flags?.build !== undefined) this.includeBuild = flags.build;
    if (flags?.serial !== undefined) this.includeSerial = flags.serial;
    this.activeTab = "agent";
    this.draftInput = "";
    this.render();
    this.sendMessage(commandOrPrompt, 0);
  }

  private bindEvents() {
    // Topbar tabs & quick toggles
    this.root.querySelectorAll<HTMLButtonElement>("[data-ai-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.activeTab = (btn.dataset.aiTab as AiWorkstationTab) || "agent";
        this.render();
      });
    });

    this.root.querySelector("#btn-top-agent-mode")?.addEventListener("click", () => {
      this.cfg.agentMode = !this.cfg.agentMode;
      this.saveConfig();
      this.render();
    });
    this.root.querySelector("#btn-top-autorun")?.addEventListener("click", () => {
      this.cfg.autoRunSafe = !this.cfg.autoRunSafe;
      this.saveConfig();
      this.render();
    });

    // Global slash-run buttons (in Agent or Playbooks tab)
    this.root.querySelectorAll<HTMLButtonElement>("[data-slash-run]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const cmdText = btn.dataset.slashRun || "";
        const exp = expandSlashCommand(cmdText);
        if (exp.matched) {
          this.runSlashOrPlaybook(cmdText, exp.matched.recommendedSkills, {
            code: exp.matched.needsCode,
            build: exp.matched.needsBuild,
            serial: exp.matched.needsSerial,
          });
        }
      });
    });

    // Agent Workspace tab wiring
    if (this.activeTab === "agent") {
      this.root.querySelector("#btn-ai-new-thread")?.addEventListener("click", () => {
        this.sessionEpoch++;
        this.abortCtrl?.abort();
        const fresh = createAiSession("New Robotics Session");
        this.sessions.unshift(fresh);
        this.activeSessionId = fresh.id;
        this.activeTurns = [];
        this.persistSessions();
        this.render();
      });

      this.root.querySelectorAll<HTMLElement>("[data-sess-id]").forEach((row) => {
        row.addEventListener("click", (e) => {
          if ((e.target as HTMLElement).closest("[data-del-sess],[data-pin-sess]")) return;
          const id = row.dataset.sessId || "";
          const found = this.sessions.find((s) => s.id === id);
          if (!found) return;
          this.persistSessions();
          this.activeSessionId = found.id;
          this.activeTurns = found.turns.map((t) => ({ ...t }));
          this.render();
        });
      });

      this.root.querySelectorAll<HTMLButtonElement>("[data-pin-sess]").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          const id = btn.dataset.pinSess || "";
          const target = this.sessions.find((s) => s.id === id);
          if (!target) return;
          target.pinned = !target.pinned;
          this.persistSessions();
          this.render();
        });
      });

      this.root.querySelectorAll<HTMLButtonElement>("[data-del-sess]").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          const id = btn.dataset.delSess || "";
          if (this.sessions.length <= 1) return;
          this.sessions = this.sessions.filter((s) => s.id !== id);
          if (this.activeSessionId === id) {
            this.activeSessionId = this.sessions[0].id;
            this.activeTurns = this.sessions[0].turns.map((t) => ({ ...t }));
          }
          this.persistSessions();
          this.render();
        });
      });

      const sessSearch = this.root.querySelector<HTMLInputElement>("#inp-ai-sess-search");
      sessSearch?.addEventListener("input", () => {
        this.sessionQuery = sessSearch.value;
        const pos = sessSearch.selectionStart ?? this.sessionQuery.length;
        this.render();
        const ref = this.root.querySelector<HTMLInputElement>("#inp-ai-sess-search");
        if (ref) {
          ref.focus();
          ref.setSelectionRange(pos, pos);
        }
      });

      this.root.querySelector("#ctx-code")?.addEventListener("click", () => { this.includeCode = !this.includeCode; this.render(); });
      this.root.querySelector("#ctx-build")?.addEventListener("click", () => { this.includeBuild = !this.includeBuild; this.render(); });
      this.root.querySelector("#ctx-serial")?.addEventListener("click", () => { this.includeSerial = !this.includeSerial; this.render(); });
      this.root.querySelector("#ctx-lint")?.addEventListener("click", () => { this.includeLint = !this.includeLint; this.render(); });
      this.root.querySelector("#ctx-crash")?.addEventListener("click", () => { this.includeCrash = !this.includeCrash; this.render(); });
      this.root.querySelector("#btn-ctx-inspect")?.addEventListener("click", () => {
        this.showContextInspector = !this.showContextInspector;
        this.render();
      });
      this.root.querySelector("#btn-copy-ext-ctx")?.addEventListener("click", async () => {
        const bundle = buildExternalContextBundle({
          boardName: this.ctx.getBoard().split(" (")[0],
          fileName: this.ctx.getFile(),
          code: this.includeCode ? this.ctx.getCode() : "",
          buildLog: this.includeBuild ? this.ctx.getBuildLog() : "",
          serialTail: this.includeSerial ? this.ctx.getSerialTail() : "",
          lintSummary: this.includeLint ? this.ctx.getLintSummary() : "",
          crashSummary: this.includeCrash ? this.ctx.getCrashSummary() : "",
        });
        try {
          await navigator.clipboard.writeText(bundle);
          this.ctx.onToast("Copied full external context bundle to clipboard", "ok");
        } catch {
          this.ctx.onToast("Clipboard unavailable in this browser context", "err");
        }
      });
      this.root.querySelector("#btn-offline-triage")?.addEventListener("click", () => {
        const report = runOfflineHardwareTriage({
          boardName: this.ctx.getBoard().split(" (")[0],
          fileName: this.ctx.getFile(),
          code: this.ctx.getCode(),
          buildLog: this.ctx.getBuildLog(),
          serialTail: this.ctx.getSerialTail(),
          lintSummary: this.ctx.getLintSummary(),
          crashSummary: this.ctx.getCrashSummary(),
        });
        const sess = this.getActiveSession();
        if (this.activeTurns.length === 0 && sess) sess.title = `Offline Triage (${report.healthScore}/100)`;
        this.activeTurns.push({ role: "assistant", content: report.markdown, latencyMs: 1 });
        this.persistSessions();
        this.render();
        this.ctx.onToast(`Offline Triage complete: ${report.healthScore}/100 (${report.findings.length} finding(s))`, "ok");
      });

      this.root.querySelector("#btn-voice-lang")?.addEventListener("click", () => {
        this.cfg.voiceLang = this.cfg.voiceLang === "fa-IR" ? "en-US" : "fa-IR";
        this.saveConfig();
        this.render();
      });
      this.root.querySelector("#btn-voice-mic")?.addEventListener("click", () => this.toggleVoice());

      this.root.querySelector("#btn-ai-stop")?.addEventListener("click", () => {
        this.abortCtrl?.abort();
        this.ctx.onToast("Cancelled AI request", "info");
      });
      this.root.querySelector("#btn-ai-clear")?.addEventListener("click", () => {
        this.sessionEpoch++;
        this.abortCtrl?.abort();
        this.activeTurns = [];
        this.persistSessions();
        this.render();
      });
      this.root.querySelector("#btn-ai-export")?.addEventListener("click", () => {
        if (this.activeTurns.length === 0) {
          this.ctx.onToast("Nothing to export yet", "info");
          return;
        }
        this.persistSessions();
        const md = exportSessionMarkdown(this.getActiveSession(), this.ctx.getBoard());
        const blob = new Blob([md], { type: "text/markdown" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "astro_agent_session.md";
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        this.ctx.onToast("Exported session to astro_agent_session.md", "ok");
      });
      this.root.querySelector("#btn-ai-export-json")?.addEventListener("click", async () => {
        this.persistSessions();
        try {
          await navigator.clipboard.writeText(exportSessionsJson(this.sessions));
          this.ctx.onToast(`Copied ${this.sessions.length} session(s) JSON to clipboard`, "ok");
        } catch {
          this.ctx.onToast("Clipboard unavailable in this browser context", "err");
        }
      });
      this.root.querySelector("#btn-ai-import-toggle")?.addEventListener("click", () => {
        this.showSessionImport = !this.showSessionImport;
        this.render();
      });
      this.root.querySelector("#btn-ai-import-apply")?.addEventListener("click", () => {
        const raw = this.root.querySelector<HTMLTextAreaElement>("#txt-sess-import")?.value || "";
        const parsed = parseSessionsJson(raw);
        if (!parsed.ok || !parsed.sessions) {
          this.ctx.onToast(parsed.error || "Invalid sessions JSON", "err");
          return;
        }
        const existingIds = new Set(this.sessions.map((s) => s.id));
        let added = 0;
        for (const s of parsed.sessions) {
          if (!existingIds.has(s.id)) {
            this.sessions.unshift(s);
            added++;
          }
        }
        this.showSessionImport = false;
        this.persistSessions();
        this.render();
        this.ctx.onToast(`Imported ${added} thread(s)`, "ok");
      });

      const boardName = this.ctx.getBoard().split(" (")[0];
      const inp = this.root.querySelector<HTMLInputElement>("#ai-input");
      inp?.addEventListener("input", () => {
        this.draftInput = inp.value;
        this.updateSlashHostInPlace(boardName);
      });
      this.root.querySelector("#btn-compact-ctx")?.addEventListener("click", () => {
        const res = compactSessionTurns(this.activeTurns, 4);
        if (res.compactedCount === 0) {
          this.ctx.onToast("Thread is already compact", "info");
          return;
        }
        this.activeTurns = res.turns.map((t) => ({ ...t }));
        this.persistSessions();
        this.render();
        this.ctx.onToast(`Compacted ${res.compactedCount} older turns (~${res.savedTokens} tokens saved)`, "ok");
      });
      this.root.querySelectorAll<HTMLButtonElement>("[data-smart-prompt]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const p = btn.dataset.smartPrompt || "";
          if (p) this.sendMessage(p, 0);
        });
      });

      inp?.addEventListener("keydown", (e) => {
        if (e.key === "ArrowUp" && !inp.value.trim()) {
          const prevUser = [...this.activeTurns].reverse().find((t) => t.role === "user");
          if (prevUser) {
            e.preventDefault();
            this.draftInput = prevUser.content;
            inp.value = prevUser.content;
            inp.setSelectionRange(prevUser.content.length, prevUser.content.length);
          }
        } else if (e.key === "Tab" && this.draftInput.trim().startsWith("/")) {
          const first = AI_SLASH_COMMANDS.find((c) => c.command.startsWith(this.draftInput.trim().toLowerCase().split(" ")[0]));
          if (first) {
            e.preventDefault();
            this.draftInput = first.command + " ";
            inp.value = this.draftInput;
            this.updateSlashHostInPlace(boardName);
          }
        } else if (e.key === "Tab") {
          const mMatches = matchContextMentions(this.draftInput);
          if (mMatches.length > 0) {
            e.preventDefault();
            this.draftInput = this.draftInput.replace(/@[a-z]*$/i, mMatches[0].token + " ");
            inp.value = this.draftInput;
            this.updateSlashHostInPlace(boardName);
          }
        } else if (e.key === "Escape" && (this.draftInput.trim().startsWith("/") || matchContextMentions(this.draftInput).length > 0)) {
          this.draftInput = "";
          inp.value = "";
          this.updateSlashHostInPlace(boardName);
        }
      });

      this.root.querySelector("#btn-ai-enhance")?.addEventListener("click", () => {
        const raw = (inp?.value || this.draftInput).trim();
        if (!raw) {
          this.ctx.onToast("Type a brief prompt first, then click ENHANCE", "info");
          return;
        }
        const upgraded = enhanceEmbeddedPrompt(
          raw,
          boardName,
          this.ctx.getFile(),
          this.ctx.getBuildLog().toLowerCase().includes("error:"),
          this.ctx.getCrashSummary().trim().length > 0,
        );
        this.draftInput = upgraded;
        if (inp) {
          inp.value = upgraded;
          inp.focus();
        }
        this.ctx.onToast("Prompt upgraded with MCU & RTOS constraints", "ok");
      });

      this.root.querySelectorAll<HTMLButtonElement>("[data-slash-fill]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.draftInput = (btn.dataset.slashFill || "") + " ";
          if (inp) {
            inp.value = this.draftInput;
            inp.focus();
            inp.setSelectionRange(this.draftInput.length, this.draftInput.length);
          }
          this.updateSlashHostInPlace(boardName);
        });
      });
      this.root.querySelectorAll<HTMLButtonElement>("[data-mention-fill]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const tok = btn.dataset.mentionFill || "";
          this.draftInput = this.draftInput.replace(/@[a-z]*$/i, tok + " ");
          if (inp) {
            inp.value = this.draftInput;
            inp.focus();
            inp.setSelectionRange(this.draftInput.length, this.draftInput.length);
          }
          this.updateSlashHostInPlace(boardName);
        });
      });

      this.root.querySelector("#ai-form")?.addEventListener("submit", (e) => {
        e.preventDefault();
        const el = this.root.querySelector<HTMLInputElement>("#ai-input");
        const text = (el?.value || this.draftInput).trim();
        if (!text) return;
        this.draftInput = "";
        if (el) el.value = "";
        this.sendMessage(text, 0);
      });
    }

    // Playbooks tab wiring
    if (this.activeTab === "playbooks") {
      this.root.querySelectorAll<HTMLButtonElement>("[data-pb-cat]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.playbookFilter = (btn.dataset.pbCat as typeof this.playbookFilter) || "ALL";
          this.render();
        });
      });
      this.root.querySelectorAll<HTMLButtonElement>("[data-run-playbook]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const pb = AI_PLAYBOOKS.find((p) => p.id === btn.dataset.runPlaybook);
          if (!pb) return;
          this.runSlashOrPlaybook(pb.prompt, pb.skills, {
            code: pb.includeCode,
            build: pb.includeBuild,
            serial: pb.includeSerial,
          });
        });
      });
    }

    // Skills tab wiring
    if (this.activeTab === "skills") {
      this.root.querySelectorAll<HTMLElement>("[data-skill]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const id = btn.dataset.skill;
          if (id) this.toggleSkill(id);
        });
      });
      this.root.querySelectorAll<HTMLElement>("[data-combo]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const combo = SKILL_COMBOS.find((c) => c.id === btn.dataset.combo);
          if (!combo) return;
          this.cfg.activeSkills = [...combo.skills];
          this.saveConfig();
          this.render();
          this.ctx.onToast(`Stacked ${combo.label} (${combo.skills.length} skills)`, "ok");
        });
      });
      this.root.querySelector("#btn-skills-all")?.addEventListener("click", () => {
        if (this.skills.length === 0) return;
        this.cfg.activeSkills =
          this.cfg.activeSkills.length === this.skills.length ? [this.skills[0].id] : this.skills.map((s) => s.id);
        this.saveConfig();
        this.render();
      });
      this.root.querySelector("#btn-toggle-new-skill")?.addEventListener("click", () => {
        this.showNewSkillForm = !this.showNewSkillForm;
        this.render();
      });
      this.root.querySelector("#btn-save-custom-skill")?.addEventListener("click", () => {
        const name = (this.root.querySelector("#new-skill-name") as HTMLInputElement | null)?.value.trim() || "";
        const badge = (this.root.querySelector("#new-skill-badge") as HTMLInputElement | null)?.value.trim().toUpperCase() || "CUSTOM";
        const prompt = (this.root.querySelector("#new-skill-prompt") as HTMLTextAreaElement | null)?.value.trim() || "";
        if (!name || !prompt) {
          this.ctx.onToast("Enter both a Skill Name and Instructions", "err");
          return;
        }
        this.cfg.customSkills.push({
          id: `cskill-${Date.now()}`,
          name: name.slice(0, 40),
          badge: badge.slice(0, 14),
          prompt: prompt.slice(0, 1200),
          enabled: true,
        });
        this.showNewSkillForm = false;
        this.saveConfig();
        this.render();
        this.ctx.onToast(`Added custom skill "${name}"`, "ok");
      });
      this.root.querySelectorAll<HTMLElement>("[data-custom-skill]").forEach((card) => {
        card.addEventListener("click", (e) => {
          if ((e.target as HTMLElement)?.closest?.(".btn-del-cskill")) return;
          const cs = this.cfg.customSkills.find((c) => c.id === card.dataset.customSkill);
          if (cs) {
            cs.enabled = !cs.enabled;
            this.saveConfig();
            this.render();
          }
        });
      });
      this.root.querySelectorAll<HTMLElement>("[data-del-cskill]").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          const id = btn.dataset.delCskill;
          this.cfg.customSkills = this.cfg.customSkills.filter((c) => c.id !== id);
          this.saveConfig();
          this.render();
        });
      });
      this.root.querySelector("#btn-toggle-sysprompt")?.addEventListener("click", () => {
        this.showSysPrompt = !this.showSysPrompt;
        this.render();
      });
      this.root.querySelector("#btn-reset-sysprompt")?.addEventListener("click", () => {
        this.cfg.systemPromptOverride = "";
        this.saveConfig();
        this.render();
        this.ctx.onToast("Restored ASTRO unified system prompt", "ok");
      });
      this.root.querySelector<HTMLTextAreaElement>("#ai-custom-prompt")?.addEventListener("input", (e) => {
        this.cfg.customPrompt = (e.target as HTMLTextAreaElement).value;
        this.saveConfig();
      });
      this.root.querySelector<HTMLTextAreaElement>("#ai-sys-override")?.addEventListener("input", (e) => {
        const val = (e.target as HTMLTextAreaElement).value;
        this.cfg.systemPromptOverride = val === this.defaultUnifiedPrompt ? "" : val;
        this.saveConfig();
      });
      this.root.querySelectorAll<HTMLButtonElement>("[data-install-pack]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const packId = btn.dataset.installPack || "";
          const pk = COMMUNITY_ROBOTICS_SKILL_PACKS.find((x) => x.id === packId);
          if (!pk) return;
          if (this.cfg.customSkills.some((s) => s.name.toLowerCase() === pk.name.toLowerCase())) {
            this.ctx.onToast(`Skill "${pk.name}" is already installed`, "info");
            return;
          }
          this.cfg.customSkills.push({
            id: `pack-${pk.id}-${Date.now()}`,
            name: pk.name,
            badge: pk.badge,
            prompt: pk.prompt,
            enabled: true,
          });
          this.saveConfig();
          this.render();
          this.ctx.onToast(`Installed robotics skill pack: ${pk.name}`, "ok");
        });
      });
      this.root.querySelector("#btn-export-skills-json")?.addEventListener("click", async () => {
        const payload = exportCustomSkillsJson(this.cfg.customSkills);
        try {
          await navigator.clipboard.writeText(payload);
          this.ctx.onToast(`Copied ${this.cfg.customSkills.length} custom skill(s) JSON`, "ok");
        } catch {
          this.ctx.onToast("Clipboard unavailable in this browser context", "err");
        }
      });
      this.root.querySelector("#btn-import-skills-json")?.addEventListener("click", () => {
        const txt = this.root.querySelector<HTMLTextAreaElement>("#txt-skills-import")?.value || "";
        const parsed = parseCustomSkillsJson(txt);
        if (!parsed.ok || !parsed.skills) {
          this.ctx.onToast(parsed.error || "Invalid skills JSON", "err");
          return;
        }
        let added = 0;
        for (const sk of parsed.skills) {
          if (!this.cfg.customSkills.some((e) => e.name.toLowerCase() === sk.name.toLowerCase())) {
            this.cfg.customSkills.push(sk);
            added++;
          }
        }
        this.saveConfig();
        this.render();
        this.ctx.onToast(`Imported ${added} custom robotics skill(s)`, "ok");
      });
    }

    // Engine & BYOK tab wiring
    if (this.activeTab === "engine") {
      const syncEngine = () => {
        this.cfg.provider = ((this.root.querySelector("#ai-provider") as HTMLSelectElement)?.value as AiProviderKind) || this.cfg.provider;
        this.cfg.baseUrl = (this.root.querySelector("#ai-base-url") as HTMLInputElement)?.value || "";
        this.cfg.model = (this.root.querySelector("#ai-model") as HTMLInputElement)?.value || "";
        this.cfg.apiKey = (this.root.querySelector("#ai-key") as HTMLInputElement)?.value || "";
        const tempEl = this.root.querySelector<HTMLInputElement>("#ai-temp");
        if (tempEl) {
          const tv = parseFloat(tempEl.value);
          if (Number.isFinite(tv)) {
            this.cfg.temperature = Math.max(0, Math.min(1, tv));
            const lbl = this.root.querySelector("#ai-temp-val");
            if (lbl) lbl.textContent = this.cfg.temperature.toFixed(2);
          }
        }
        this.saveConfig();
      };
      ["#ai-provider", "#ai-base-url", "#ai-model", "#ai-key", "#ai-temp"].forEach((sel) => {
        this.root.querySelector(sel)?.addEventListener("input", syncEngine);
        this.root.querySelector(sel)?.addEventListener("change", syncEngine);
      });

      this.root.querySelectorAll<HTMLButtonElement>("[data-preset]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const p = AI_PROVIDER_PRESETS.find((x) => x.id === btn.dataset.preset);
          if (!p) return;
          this.cfg.provider = p.provider;
          this.cfg.baseUrl = p.baseUrl;
          this.cfg.model = p.model;
          this.saveConfig();
          this.render();
          this.ctx.onToast(`Switched preset to ${p.label}`, "info");
        });
      });

      this.root.querySelector("#btn-agent-mode")?.addEventListener("click", () => {
        this.cfg.agentMode = !this.cfg.agentMode;
        this.saveConfig();
        this.render();
      });
      this.root.querySelector("#btn-autorun-safe")?.addEventListener("click", () => {
        this.cfg.autoRunSafe = !this.cfg.autoRunSafe;
        this.saveConfig();
        this.render();
      });
      this.root.querySelector("#btn-test-ai")?.addEventListener("click", () => {
        this.activeTab = "agent";
        this.render();
        this.sendMessage("Reply with only: ASTRO AGENT ONLINE", 0);
      });
      this.root.querySelectorAll<HTMLButtonElement>("[data-tool-pol]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const raw = btn.dataset.toolPol || "";
          const idx = raw.lastIndexOf(":");
          if (idx <= 0) return;
          const tool = raw.slice(0, idx);
          const pol = raw.slice(idx + 1) as ToolPermissionPolicy;
          if (pol !== "AUTO" && pol !== "ASK" && pol !== "BLOCK") return;
          this.cfg.toolPolicies = { ...(this.cfg.toolPolicies || {}), [tool]: pol };
          this.saveConfig();
          this.render();
          this.ctx.onToast(`Tool ${tool} policy set to ${pol}`, "info");
        });
      });
    }

    // MCP tab wiring
    if (this.activeTab === "mcp") {
      this.root.querySelectorAll<HTMLButtonElement>("[data-mcp-client]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.mcpClient = (btn.dataset.mcpClient as McpClientTarget) || "claude_desktop";
          this.render();
        });
      });
      this.root.querySelector("#btn-copy-mcp")?.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(generateMcpConfig(this.mcpClient, "sketches"));
          this.ctx.onToast("Copied ASTRO MCP JSON config", "ok");
        } catch {
          this.ctx.onToast("Clipboard unavailable in this browser context", "err");
        }
      });
      this.root.querySelector("#btn-copy-audit-json")?.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(JSON.stringify(this.auditLog, null, 2));
          this.ctx.onToast(`Copied ${this.auditLog.length} audit entry(s) as JSON`, "ok");
        } catch {
          this.ctx.onToast("Clipboard unavailable in this browser context", "err");
        }
      });
      this.root.querySelector("#btn-clear-audit-log")?.addEventListener("click", () => {
        this.auditLog = [];
        this.render();
        this.ctx.onToast("Cleared agent audit trail", "info");
      });
    }
  }

  private async sendMessage(rawText: string, autoDepth: number) {
    if (this.sending) return;
    const validation = validateAiConfig(this.cfg);
    if (!validation.valid) {
      this.ctx.onToast(validation.errors[0] || "Configure API key in Engine & BYOK tab", "err");
      this.activeTab = "engine";
      this.render();
      return;
    }

    // Expand /slash command & detect @mentions automatically
    const slash = expandSlashCommand(rawText);
    const mentions = extractContextMentions(rawText);
    const useCode = this.includeCode || mentions.sketch || !!slash.matched?.needsCode;
    const useBuild = this.includeBuild || mentions.build || !!slash.matched?.needsBuild;
    const useSerial = this.includeSerial || mentions.serial || !!slash.matched?.needsSerial;
    const useLint = this.includeLint || mentions.lint;
    const useCrash = this.includeCrash || mentions.crash;
    const outboundMessage = slash.expandedPrompt;

    this.sending = true;
    const epoch = this.sessionEpoch;
    const ctrl = new AbortController();
    this.abortCtrl = ctrl;
    const prevHistory = [...this.activeTurns];

    // Auto-name session on first user prompt
    const sess = this.getActiveSession();
    if (this.activeTurns.length === 0 && sess) {
      sess.title = summarizeSessionTitle(rawText);
    }

    this.activeTurns.push({ role: "user", content: rawText });
    this.persistSessions();
    this.render();

    let followUpObservation: string | null = null;

    try {
      const enabledCustomSkills = this.cfg.customSkills
        .filter((c) => c.enabled && c.prompt.trim())
        .map((c) => ({ name: c.name, badge: c.badge, prompt: c.prompt }));

      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: ctrl.signal,
        body: JSON.stringify({
          provider: this.cfg.provider,
          base_url: this.cfg.baseUrl,
          api_key: this.cfg.apiKey,
          model: this.cfg.model,
          skill_id: this.cfg.activeSkills[0] || "firmware_architect",
          skill_ids: this.cfg.activeSkills,
          custom_skills: enabledCustomSkills,
          temperature: this.cfg.temperature,
          custom_prompt: this.cfg.customPrompt || null,
          system_prompt_override: this.cfg.systemPromptOverride || null,
          agent_mode: this.cfg.agentMode,
          message: outboundMessage,
          history: prevHistory.slice(-10).map((h) => ({ role: h.role, content: h.content })),
          context_code: useCode ? this.ctx.getCode() : null,
          context_file: useCode ? this.ctx.getFile() : null,
          context_board: this.ctx.getBoard(),
          context_build_log: useBuild ? this.ctx.getBuildLog() : null,
          context_serial_tail: useSerial ? this.ctx.getSerialTail() : null,
          context_lint_summary: useLint ? this.ctx.getLintSummary() || null : null,
          context_crash_summary: useCrash ? this.ctx.getCrashSummary() || null : null,
        }),
      });
      if (epoch !== this.sessionEpoch) return;
      const data = await parseAiChatResponse(res);
      if (epoch !== this.sessionEpoch) return;
      this.lastLatencyMs = typeof data.latency_ms === "number" ? data.latency_ms : null;
      const actions: AgentAction[] = data.actions;

      const turn: ChatTurn = {
        role: "assistant",
        content: data.ok ? data.reply : `Error: ${data.error || "Request failed"}`,
        actions,
        latencyMs: this.lastLatencyMs ?? undefined,
      };
      this.activeTurns.push(turn);
      this.persistSessions();
      this.renderMessages();

      if (data.ok && this.cfg.agentMode && actions.length > 0) {
        const obsLines: string[] = [];
        let shouldAutoFollowUp = false;

        for (const action of actions) {
          if (epoch !== this.sessionEpoch) break;
          const pol = resolveToolPolicy(action.tool, this.cfg.toolPolicies || DEFAULT_TOOL_POLICIES, action.requires_approval);
          if (pol === "BLOCK") {
            action.status = "skipped";
            action.resultText = `Blocked by Per-Tool Permission Policy (${action.tool} = BLOCK).`;
            this.auditLog.unshift(createAgentAuditEntry(action.tool, pol, "BLOCKED", action.summary || "Blocked by policy"));
            continue;
          }
          if (pol === "ASK" || !this.cfg.autoRunSafe) {
            action.status = "pending";
            this.auditLog.unshift(createAgentAuditEntry(action.tool, pol, "PENDING", action.summary || "Awaiting human approval"));
            continue;
          }
          const t0 = Date.now();
          const execRes = await this.ctx.onExecuteAction(action);
          action.status = execRes.ok ? "done" : "error";
          action.resultText = execRes.output;
          this.auditLog.unshift(
            createAgentAuditEntry(
              action.tool,
              pol,
              execRes.ok ? "EXECUTED" : "FAILED",
              (execRes.output || action.summary || "").slice(0, 120),
              Date.now() - t0,
            ),
          );
          if (execRes.previousCode !== undefined) action.previousCode = execRes.previousCode;
          obsLines.push(`[${action.tool}] ${execRes.ok ? "OK" : "FAILED"}: ${execRes.output}`);
          if (!execRes.ok && action.tool === "compile_sketch") {
            shouldAutoFollowUp = true;
          }
        }
        if (epoch === this.sessionEpoch) {
          this.renderMessages();
          if (shouldAutoFollowUp && autoDepth < 2) {
            followUpObservation = `Tool execution result:\n${obsLines.join("\n")}\n\nPlease fix the compiler error using replace_sketch and compile_sketch again.`;
          }
        }
      }
    } catch (err) {
      if (epoch === this.sessionEpoch) {
        const isAbort = err instanceof DOMException && err.name === "AbortError";
        this.activeTurns.push({
          role: "assistant",
          content: isAbort ? "Request cancelled." : `Connection error: ${String(err)}`,
        });
        this.persistSessions();
      }
    } finally {
      if (this.abortCtrl === ctrl) this.abortCtrl = null;
      this.sending = false;
      this.render();
    }

    if (followUpObservation && epoch === this.sessionEpoch) {
      await this.sendMessage(followUpObservation, autoDepth + 1);
    }
  }
}

export interface ParsedAiChatResponse {
  ok: boolean;
  reply: string;
  actions: AgentAction[];
  error?: string;
  latency_ms?: number;
}

function safeParseJson(raw: string): unknown {
  if (!raw || !raw.trim()) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** Validates HTTP status and JSON structure before consuming an /api/ai/chat response. */
export async function parseAiChatResponse(
  res: Pick<Response, "ok" | "status" | "statusText" | "text">,
): Promise<ParsedAiChatResponse> {
  const raw = await res.text();
  const parsed = safeParseJson(raw);
  const obj =
    parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;

  if (!res.ok) {
    const errMsg =
      (obj && typeof obj.message === "string" && obj.message.trim()) ||
      (obj && typeof obj.error === "string" && obj.error.trim()) ||
      `HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ""}${raw.trim() ? `: ${raw.trim().slice(0, 180)}` : ""}`;
    return { ok: false, reply: "", actions: [], error: errMsg };
  }

  if (!obj || typeof obj.ok !== "boolean") {
    return { ok: false, reply: "", actions: [], error: "Invalid JSON response from AI server." };
  }

  const latency_ms =
    typeof obj.latency_ms === "number" && Number.isFinite(obj.latency_ms)
      ? obj.latency_ms
      : undefined;
  const actions: AgentAction[] = Array.isArray(obj.actions)
    ? obj.actions.filter(
        (a): a is AgentAction =>
          Boolean(a && typeof a === "object" && typeof (a as Record<string, unknown>).tool === "string"),
      )
    : [];

  if (!obj.ok) {
    const errMsg = typeof obj.error === "string" && obj.error.trim() ? obj.error : "AI request failed";
    return { ok: false, reply: "", actions: [], error: errMsg, latency_ms };
  }

  if (typeof obj.reply !== "string" || !obj.reply.trim()) {
    return {
      ok: false,
      reply: "",
      actions: [],
      error: "Empty reply received from AI server.",
      latency_ms,
    };
  }

  return { ok: true, reply: obj.reply, actions, latency_ms };
}

function renderLightMarkdown(text: string): string {
  const lines = text.split(/\r?\n/);
  const out: string[] = [];
  let inList = false;

  const fmtInline = (s: string) =>
    escapeHtml(s)
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/`([^`]+)`/g, '<code class="inline-code">$1</code>');

  for (const raw of lines) {
    const line = raw.trimEnd();
    const bullet = line.match(/^\s*(?:[-*]|\d+\.)\s+(.+)$/);
    const heading = line.match(/^#{1,3}\s+(.+)$/);
    if (bullet) {
      if (!inList) {
        out.push('<ul style="margin:6px 0 6px 18px;padding:0">');
        inList = true;
      }
      out.push(`<li style="margin:2px 0">${fmtInline(bullet[1])}</li>`);
    } else {
      if (inList) {
        out.push("</ul>");
        inList = false;
      }
      if (heading) {
        out.push(`<div style="font-weight:700;color:#e2e8f0;margin:8px 0 4px">${fmtInline(heading[1])}</div>`);
      } else if (line.trim()) {
        out.push(`<div style="margin:3px 0">${fmtInline(line)}</div>`);
      }
    }
  }
  if (inList) out.push("</ul>");
  return out.join("");
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function escapeAttr(s: string): string {
  return escapeHtml(s).replace(/"/g, "&quot;");
}
