/**
 * ASTRO AI Copilot Pro Workstation — Pure Logic Intelligence Engine
 * Zero DOM dependencies — 100% unit-testable.
 * Covers token/context budget estimation, robotics slash commands & @mentions,
 * engineering playbooks, multi-session thread management, BYOK provider presets
 * & config validation, and MCP server catalog.
 */

export type AiProviderKind = "openai_compat" | "gemini" | "anthropic";

export interface AiProviderPreset {
  id: string;
  label: string;
  provider: AiProviderKind;
  baseUrl: string;
  model: string;
  hint: string;
  requiresKey: boolean;
}

export interface AiConfigLike {
  provider: AiProviderKind;
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
}

export interface AiContextSnapshot {
  systemPromptChars: number;
  skillsPromptChars: number;
  code: string;
  buildLog: string;
  serialTail: string;
  lintSummary: string;
  crashSummary: string;
  historyChars: number;
  includeCode: boolean;
  includeBuild: boolean;
  includeSerial: boolean;
  includeLint: boolean;
  includeCrash: boolean;
}

export interface ContextBudgetBreakdown {
  systemTokens: number;
  codeTokens: number;
  buildTokens: number;
  serialTokens: number;
  diagnosticsTokens: number;
  historyTokens: number;
  totalTokens: number;
  windowTokens: number;
  utilizationPct: number;
  status: "OPTIMAL" | "HEAVY" | "TRIM_RECOMMENDED";
}

export interface AiSlashCommand {
  command: string;
  title: string;
  category: "DEBUG" | "FIRMWARE" | "HARDWARE" | "DOCS";
  description: string;
  recommendedSkills: string[];
  needsCode: boolean;
  needsBuild: boolean;
  needsSerial: boolean;
  promptTemplate: string;
}

export interface AiPlaybook {
  id: string;
  title: string;
  category: "DEBUG" | "FIRMWARE" | "HARDWARE" | "SAFETY";
  summary: string;
  skills: string[];
  includeCode: boolean;
  includeBuild: boolean;
  includeSerial: boolean;
  prompt: string;
}

export interface AiSessionTurn {
  role: "user" | "assistant";
  content: string;
  latencyMs?: number;
}

export interface AiChatSession {
  id: string;
  title: string;
  updatedAt: string;
  pinned?: boolean;
  turns: AiSessionTurn[];
}

export interface McpToolSpec {
  name: string;
  category: "WORKSPACE" | "BUILD" | "HARDWARE" | "ANALYSIS";
  safety: "SAFE" | "APPROVAL";
  description: string;
}

export const AI_PROVIDER_PRESETS: AiProviderPreset[] = [
  {
    id: "gemini",
    label: "Gemini",
    provider: "gemini",
    baseUrl: "",
    model: "gemini-2.5-flash",
    hint: "Google Gemini Native API (1M context)",
    requiresKey: true,
  },
  {
    id: "openai",
    label: "OpenAI",
    provider: "openai_compat",
    baseUrl: "",
    model: "gpt-4o-mini",
    hint: "OpenAI Chat Completions API",
    requiresKey: true,
  },
  {
    id: "anthropic",
    label: "Claude",
    provider: "anthropic",
    baseUrl: "",
    model: "claude-sonnet-4-20250514",
    hint: "Anthropic Messages API (200K context)",
    requiresKey: true,
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    provider: "openai_compat",
    baseUrl: ["https:", "", "openrouter.ai", "api", "v1"].join("/"),
    model: "deepseek/deepseek-chat",
    hint: "Multi-model router (DeepSeek, Qwen, Llama, Claude)",
    requiresKey: true,
  },
  {
    id: "ollama",
    label: "Ollama Local",
    provider: "openai_compat",
    baseUrl: ["http:", "", "127.0.0.1:11434", "v1"].join("/"),
    model: "qwen2.5-coder:7b",
    hint: "100% offline local inference (no API key needed)",
    requiresKey: false,
  },
  {
    id: "custom",
    label: "Custom / vLLM",
    provider: "openai_compat",
    baseUrl: "",
    model: "",
    hint: "Any OpenAI-compatible local or cloud endpoint",
    requiresKey: false,
  },
];

export const AI_SLASH_COMMANDS: AiSlashCommand[] = [
  {
    command: "/audit",
    title: "24/7 Reliability & Safety Audit",
    category: "DEBUG",
    description: "Scan active sketch for WDT traps, blocking delays, ISR safety, strapping pins & I2C hangs.",
    recommendedSkills: ["field_reliability", "wiring_auditor", "rtos_perf"],
    needsCode: true,
    needsBuild: true,
    needsSerial: false,
    promptTemplate:
      "Perform a strict 24/7 embedded reliability audit on the active sketch: identify blocking delays, missing IRAM_ATTR/volatile on ISRs, strapping pin hazards, Watchdog traps, and I2C lockups. Provide a concise issue list and patch the sketch safely.",
  },
  {
    command: "/crash",
    title: "Crash & Panic Root-Cause Doctor",
    category: "DEBUG",
    description: "Correlate Serial Monitor backtrace / Guru Meditation / HardFault with active firmware lines.",
    recommendedSkills: ["build_doctor", "rtos_perf", "field_reliability"],
    needsCode: true,
    needsBuild: true,
    needsSerial: true,
    promptTemplate:
      "Analyze the Serial Monitor output, Crash Doctor summary, and active sketch together. Identify the exact root cause of any Guru Meditation, WDT reset, brownout, or HardFault and provide a verified code fix.",
  },
  {
    command: "/pinout",
    title: "MCU Pinout & Electrical Check",
    category: "HARDWARE",
    description: "Verify every GPIO in the active sketch against input-only, ADC2+WiFi, and boot-strapping rules.",
    recommendedSkills: ["wiring_auditor", "power_pcb"],
    needsCode: true,
    needsBuild: false,
    needsSerial: false,
    promptTemplate:
      "Audit every GPIO pin used in the active sketch for the selected target board. Flag any input-only output usage, ADC2+Wi-Fi conflicts, strapping hazards, 5V/3.3V logic mismatches, or timer collisions, and suggest safe replacements.",
  },
  {
    command: "/pid",
    title: "PID / FOC Control Loop Tuner",
    category: "FIRMWARE",
    description: "Review control loop timing, derivative filtering, anti-windup, and BLDC FOC stability.",
    recommendedSkills: ["pid_tuner", "bldc_foc", "sensor_fusion"],
    needsCode: true,
    needsBuild: false,
    needsSerial: true,
    promptTemplate:
      "Inspect the closed-loop PID / motor control code in the active sketch. Check fixed-dt determinism, integral anti-windup, derivative low-pass filtering, and output clamping. Suggest improved gains and cleaner control code.",
  },
  {
    command: "/optimize",
    title: "Flash & SRAM Memory Optimizer",
    category: "FIRMWARE",
    description: "Eliminate heap fragmentation (String), move literals to Flash, and shrink RAM buffers.",
    recommendedSkills: ["firmware_architect", "rtos_perf"],
    needsCode: true,
    needsBuild: true,
    needsSerial: false,
    promptTemplate:
      "Optimize the active sketch for Flash and SRAM footprint: replace dynamic String concatenations with fixed char buffers + snprintf, wrap constant strings in F() where appropriate, and tighten static buffer sizes without changing behavior.",
  },
  {
    command: "/port",
    title: "Cross-MCU Architecture Porter",
    category: "FIRMWARE",
    description: "Port firmware cleanly between ESP32, ESP32-S3, AVR Uno/Nano, RP2040 Pico, STM32 & Teensy.",
    recommendedSkills: ["firmware_architect", "wiring_auditor"],
    needsCode: true,
    needsBuild: false,
    needsSerial: false,
    promptTemplate:
      "Port the active sketch cleanly to the target MCU architecture (adjusting PWM/LEDC APIs, I2C/SPI pins, interrupt attributes, ADC resolution, and library headers) while preserving all control logic.",
  },
  {
    command: "/wire",
    title: "Pin-by-Pin Wiring & Power Plan",
    category: "HARDWARE",
    description: "Generate a complete wiring table, pull-up/decoupling recommendations, and power rail budget.",
    recommendedSkills: ["wiring_auditor", "power_pcb"],
    needsCode: true,
    needsBuild: false,
    needsSerial: false,
    promptTemplate:
      "Generate a structured pin-by-pin wiring table for the active sketch and target board, including 3.3V/5V level shifters, I2C pull-ups, decoupling capacitors, and total power rail current estimates.",
  },
  {
    command: "/test",
    title: "HIL Diagnostic & Self-Test Harness",
    category: "DEBUG",
    description: "Add non-destructive boot self-tests (I2C bus scan, sensor sanity check, telemetry heartbeat).",
    recommendedSkills: ["firmware_architect", "field_reliability"],
    needsCode: true,
    needsBuild: false,
    needsSerial: false,
    promptTemplate:
      "Generate a compact hardware-in-the-loop (HIL) self-test routine for the active sketch that verifies I2C devices, sensor ranges, and actuator safety limits over Serial at boot without endangering connected hardware.",
  },
  {
    command: "/explain",
    title: "Hardware-Level Code Walkthrough",
    category: "DOCS",
    description: "Explain peripherals, timers, interrupts, and data flow in the active sketch concisely.",
    recommendedSkills: ["firmware_architect"],
    needsCode: true,
    needsBuild: false,
    needsSerial: false,
    promptTemplate:
      "Explain how the active sketch works at the hardware level: peripherals initialized, timer/interrupt flow, memory usage, and potential edge cases under real-world EMI or brownouts.",
  },
  {
    command: "/doc",
    title: "Generate Firmware README & Pin Map",
    category: "DOCS",
    description: "Create clean technical documentation with pinout table, dependencies, and build instructions.",
    recommendedSkills: ["firmware_architect", "wiring_auditor"],
    needsCode: true,
    needsBuild: false,
    needsSerial: false,
    promptTemplate:
      "Write concise, production-grade Markdown documentation for the active sketch: overview, hardware BOM, pinout table, required libraries, serial telemetry format, and bring-up checklist.",
  },
];

export const AI_PLAYBOOKS: AiPlaybook[] = [
  {
    id: "pb-usb-doctor",
    title: "USB & Board Connection Doctor",
    category: "HARDWARE",
    summary: "Run USB Doctor, inspect detected serial ports/boards, and diagnose driver or cable issues.",
    skills: ["build_doctor", "wiring_auditor"],
    includeCode: false,
    includeBuild: true,
    includeSerial: true,
    prompt: "Run USB Doctor and check if any board is connected, then summarize port status and next steps.",
  },
  {
    id: "pb-crash-fix",
    title: "Serial Crash Doctor & Auto-Patch",
    category: "DEBUG",
    summary: "Correlate Serial panic/WDT traces with active code, patch the root cause, and verify compile.",
    skills: ["build_doctor", "rtos_perf", "field_reliability"],
    includeCode: true,
    includeBuild: true,
    includeSerial: true,
    prompt: "Analyze my Serial Monitor with Crash Doctor and patch any bug you find in the active sketch.",
  },
  {
    id: "pb-247-harden",
    title: "Harden 24/7 IoT / Greenhouse Firmware",
    category: "SAFETY",
    summary: "Add NVS/RTC schedule persistence, non-blocking Wi-Fi reconnect, hardware WDT & I2C timeout recovery.",
    skills: ["field_reliability", "wiring_auditor", "power_pcb"],
    includeCode: true,
    includeBuild: true,
    includeSerial: false,
    prompt:
      "Audit my active sketch for 24/7 reliability: fix blocking Wi-Fi loops, add NVS/RTC schedule persistence across reboots, add hardware Watchdog + I2C recovery, and patch directly.",
  },
  {
    id: "pb-auto-audit",
    title: "Auto-Audit Linter + Compile Verify",
    category: "DEBUG",
    summary: "Fix blocking delays, strapping pins, unsafe sprintf, and missing IRAM_ATTR, then compile.",
    skills: ["build_doctor", "wiring_auditor", "rtos_perf"],
    includeCode: true,
    includeBuild: true,
    includeSerial: false,
    prompt: "Audit my active sketch for blocking delays, strapping pins, and IRAM_ATTR issues, patch them directly, and compile.",
  },
  {
    id: "pb-drone-lab",
    title: "Load Drone FC Stack in Circuit Lab",
    category: "HARDWARE",
    summary: "Load the Drone Flight Controller preset into Circuit Lab and explain its I2C & power wiring.",
    skills: ["firmware_architect", "pid_tuner", "sensor_fusion", "power_pcb"],
    includeCode: false,
    includeBuild: false,
    includeSerial: false,
    prompt: "Load the Drone FC Stack preset in Circuit Lab and explain its I2C bus wiring and power rail design.",
  },
  {
    id: "pb-wire-sensors",
    title: "Wire IMU + Baro + Power Monitor",
    category: "HARDWARE",
    summary: "Add MPU6050, BME280, and INA219 to Hardware Stack Composer and check for I2C address clashes.",
    skills: ["wiring_auditor", "sensor_fusion", "power_pcb"],
    includeCode: true,
    includeBuild: false,
    includeSerial: false,
    prompt: "Add an MPU6050, BME280, and INA219 to the Wiring Composer, verify I2C addresses, and switch to PARTS view.",
  },
  {
    id: "pb-bldc-foc",
    title: "SimpleFOC BLDC Velocity Loop Setup",
    category: "FIRMWARE",
    summary: "Generate a clean SimpleFOC closed-loop velocity sketch with current/voltage limits and safety stop.",
    skills: ["bldc_foc", "pid_tuner", "wiring_auditor"],
    includeCode: true,
    includeBuild: false,
    includeSerial: false,
    prompt:
      "Design a safe SimpleFOC closed-loop velocity control sketch for the active target board with voltage/current limits, magnetic encoder readout, and serial telemetry.",
  },
  {
    id: "pb-esp32-v3",
    title: "Migrate Sketch to ESP32 Core v3.x",
    category: "FIRMWARE",
    summary: "Upgrade legacy ledcSetup/ledcAttachPin & timerBegin APIs to Arduino-ESP32 Core v3.x.",
    skills: ["firmware_architect", "build_doctor"],
    includeCode: true,
    includeBuild: true,
    includeSerial: false,
    prompt:
      "Check the active sketch for deprecated Arduino-ESP32 Core v2 APIs (ledcSetup, ledcAttachPin, timerBegin, hw_timer_t) and migrate them cleanly to ESP32 Core v3.x.",
  },
];

export const ASTRO_MCP_TOOLS: McpToolSpec[] = [
  { name: "list_sketches", category: "WORKSPACE", safety: "SAFE", description: "List all files in the active ASTRO workspace." },
  { name: "read_sketch", category: "WORKSPACE", safety: "SAFE", description: "Read the full source code of a sketch file." },
  { name: "write_sketch", category: "WORKSPACE", safety: "APPROVAL", description: "Create or update a firmware source file (requires --mcp-allow-write)." },
  { name: "list_hardware", category: "HARDWARE", safety: "SAFE", description: "List supported boards and currently connected USB serial ports." },
  { name: "compile_sketch", category: "BUILD", safety: "SAFE", description: "Compile a sketch with arduino-cli and return GCC diagnostics." },
  { name: "upload_sketch", category: "BUILD", safety: "APPROVAL", description: "Compile and flash firmware to a connected MCU (requires --mcp-allow-upload)." },
  { name: "list_robotics_libraries", category: "BUILD", safety: "SAFE", description: "Return ASTRO's curated robotics library catalog." },
  { name: "usb_doctor", category: "HARDWARE", safety: "SAFE", description: "Probe connected USB-UART bridges, COM ports, and boot guidance." },
  { name: "analyze_crash_log", category: "ANALYSIS", safety: "SAFE", description: "Analyze ESP32/ARM/RP2040/Arduino serial crash logs and backtraces." },
  { name: "lint_sketch", category: "ANALYSIS", safety: "SAFE", description: "Run embedded FreeRTOS, WDT, ISR, and pin-safety static checks." },
  { name: "detect_missing_libraries", category: "BUILD", safety: "SAFE", description: "Scan #include headers and identify required arduino-cli libraries." },
  { name: "pid_autotune_calc", category: "ANALYSIS", safety: "SAFE", description: "Calculate PID gains from ultimate gain/period or relay feedback." },
  { name: "i2c_pullup_calc", category: "ANALYSIS", safety: "SAFE", description: "Calculate the I2C pull-up resistor window and recommended value." },
];

/* ---------- Context Budget & Token Estimator ---------- */

export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 3.8);
}

export function detectModelContextWindow(provider: AiProviderKind, model: string): number {
  const m = (model || "").toLowerCase();
  if (provider === "gemini" || m.includes("gemini")) return 1_000_000;
  if (provider === "anthropic" || m.includes("claude")) return 200_000;
  if (m.includes("gpt-4o") || m.includes("gpt-5") || m.includes("deepseek") || m.includes("o3") || m.includes("o4")) {
    return 128_000;
  }
  if (m.includes("qwen") || m.includes("llama") || m.includes("mistral") || m.includes("coder")) {
    return 32_768;
  }
  return 64_000;
}

export function estimateContextBudget(
  snap: AiContextSnapshot,
  provider: AiProviderKind,
  model: string,
): ContextBudgetBreakdown {
  const systemTokens = Math.ceil((snap.systemPromptChars + snap.skillsPromptChars) / 3.8);
  const codeTokens = snap.includeCode ? estimateTokens(snap.code) : 0;
  const buildTokens = snap.includeBuild ? estimateTokens(snap.buildLog) : 0;
  const serialTokens = snap.includeSerial ? estimateTokens(snap.serialTail) : 0;
  const diagnosticsTokens =
    (snap.includeLint ? estimateTokens(snap.lintSummary) : 0) +
    (snap.includeCrash ? estimateTokens(snap.crashSummary) : 0);
  const historyTokens = Math.ceil(snap.historyChars / 3.8);

  const totalTokens = systemTokens + codeTokens + buildTokens + serialTokens + diagnosticsTokens + historyTokens;
  const windowTokens = detectModelContextWindow(provider, model);
  const utilizationPct = Math.min(100, Number(((totalTokens / Math.max(1000, windowTokens)) * 100).toFixed(1)));
  const status = utilizationPct >= 65 ? "TRIM_RECOMMENDED" : utilizationPct >= 30 ? "HEAVY" : "OPTIMAL";

  return {
    systemTokens,
    codeTokens,
    buildTokens,
    serialTokens,
    diagnosticsTokens,
    historyTokens,
    totalTokens,
    windowTokens,
    utilizationPct,
    status,
  };
}

/* ---------- Slash Commands & @Mentions ---------- */

export function expandSlashCommand(rawInput: string): {
  matched: AiSlashCommand | null;
  expandedPrompt: string;
  extraArgs: string;
} {
  const trimmed = rawInput.trim();
  if (!trimmed.startsWith("/")) {
    return { matched: null, expandedPrompt: trimmed, extraArgs: "" };
  }
  const spaceIdx = trimmed.indexOf(" ");
  const cmdToken = (spaceIdx === -1 ? trimmed : trimmed.slice(0, spaceIdx)).toLowerCase();
  const extraArgs = spaceIdx === -1 ? "" : trimmed.slice(spaceIdx + 1).trim();
  const cmd = AI_SLASH_COMMANDS.find((c) => c.command === cmdToken) || null;
  if (!cmd) {
    return { matched: null, expandedPrompt: trimmed, extraArgs: "" };
  }
  const expandedPrompt = extraArgs
    ? `${cmd.promptTemplate}\n\nAdditional user focus: ${extraArgs}`
    : cmd.promptTemplate;
  return { matched: cmd, expandedPrompt, extraArgs };
}

export function extractContextMentions(text: string): {
  sketch: boolean;
  build: boolean;
  serial: boolean;
  lint: boolean;
  crash: boolean;
} {
  const lower = (text || "").toLowerCase();
  const all = /(?:^|\s)@all\b/.test(lower);
  return {
    sketch: all || /(?:^|\s)@(?:sketch|code)\b/.test(lower),
    build: all || /(?:^|\s)@build\b/.test(lower),
    serial: all || /(?:^|\s)@serial\b/.test(lower),
    lint: all || /(?:^|\s)@lint\b/.test(lower),
    crash: all || /(?:^|\s)@crash\b/.test(lower),
  };
}

/* ---------- BYOK Configuration Validator ---------- */

export function validateAiConfig(cfg: AiConfigLike): { valid: boolean; warnings: string[]; errors: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const base = (cfg.baseUrl || "").trim();
  const isLocal = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(?::\d+)?/i.test(base);

  if (!cfg.apiKey.trim() && !isLocal) {
    errors.push("API Key is required for cloud providers (or configure a local Ollama/vLLM URL on 127.0.0.1).");
  }
  if (base && !/^https?:\/\/.+/i.test(base)) {
    errors.push("Custom Base URL must start with http or https protocol.");
  }
  if (!cfg.model.trim()) {
    errors.push("Model ID cannot be empty (e.g. gemini-2.5-flash, gpt-4o-mini, claude-sonnet-4-20250514).");
  }
  if (!Number.isFinite(cfg.temperature) || cfg.temperature < 0 || cfg.temperature > 1) {
    errors.push("Temperature must be between 0.0 and 1.0.");
  }
  if (cfg.temperature > 0.7) {
    warnings.push("High temperature (> 0.70) may introduce non-deterministic syntax or register errors in C++ firmware.");
  }
  return { valid: errors.length === 0, warnings, errors };
}

/* ---------- Multi-Session Thread Helpers ---------- */

export function summarizeSessionTitle(firstPrompt: string): string {
  const clean = (firstPrompt || "").replace(/\s+/g, " ").trim();
  if (!clean) return "Untitled Session";
  return clean.length > 44 ? clean.slice(0, 41) + "..." : clean;
}

export function createAiSession(title = "New Robotics Session"): AiChatSession {
  return {
    id: `sess-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title,
    updatedAt: new Date().toISOString(),
    turns: [],
  };
}

export function exportSessionMarkdown(session: AiChatSession, boardName: string): string {
  const lines = [
    `# ASTRO AI Session — ${session.title}`,
    ``,
    `- **Board**: ${boardName}`,
    `- **Updated**: ${session.updatedAt}`,
    `- **Turns**: ${session.turns.length}`,
    ``,
  ];
  for (const t of session.turns) {
    lines.push(`## ${t.role === "user" ? "USER" : "ASTRO AGENT"}`);
    if (t.latencyMs) lines.push(`_Latency: ${t.latencyMs} ms_`);
    lines.push(``, t.content, ``);
  }
  return lines.join("\n");
}

/* ---------- MCP Config Generator ---------- */

export type McpClientTarget = "claude_desktop" | "cursor" | "vscode";

export function generateMcpConfig(target: McpClientTarget, workspaceDir = "sketches"): string {
  if (target === "vscode") {
    return JSON.stringify(
      {
        servers: {
          "astro-robotics-ide": {
            type: "stdio",
            command: "astro",
            args: ["--mcp", "--workspace", workspaceDir],
          },
        },
      },
      null,
      2,
    );
  }
  return JSON.stringify(
    {
      mcpServers: {
        "astro-robotics-ide": {
          command: "astro",
          args: ["--mcp", "--workspace", workspaceDir],
        },
      },
    },
    null,
    2,
  );
}

/* ============================================================================
 * AI Copilot Pro v2 — Offline Hardware Triage, Session Search/Portability &
 * Custom Skill Pack Export/Import
 * ============================================================================ */

export interface OfflineTriageInput {
  boardName: string;
  fileName: string;
  code: string;
  buildLog: string;
  serialTail: string;
  lintSummary: string;
  crashSummary: string;
}

export interface OfflineTriageFinding {
  severity: "CRITICAL" | "WARN" | "INFO";
  source: "SERIAL" | "BUILD" | "LINT" | "SKETCH";
  title: string;
  action: string;
}

export interface OfflineTriageReport {
  healthScore: number;
  findings: OfflineTriageFinding[];
  markdown: string;
}

/** Deterministic offline triage that works with zero API key by correlating code, build, serial & linter. */
export function runOfflineHardwareTriage(input: OfflineTriageInput): OfflineTriageReport {
  const findings: OfflineTriageFinding[] = [];
  const serial = input.serialTail || "";
  const build = input.buildLog || "";
  const code = input.code || "";
  const lint = input.lintSummary || "";
  const crash = input.crashSummary || "";

  // 1. Serial / Crash panic signatures
  if (/brownout detector was triggered/i.test(serial + "\n" + crash)) {
    findings.push({
      severity: "CRITICAL",
      source: "SERIAL",
      title: "Brownout Reset Detected on Power Rail",
      action: "Add 470uF electrolytic + 100nF ceramic capacitors across 3V3/GND and use a dedicated 5V/2A power supply for Wi-Fi or relay loads.",
    });
  }
  if (/Guru Meditation Error|LoadProhibited|StoreProhibited|InstrFetchProhibited/i.test(serial + "\n" + crash)) {
    findings.push({
      severity: "CRITICAL",
      source: "SERIAL",
      title: "ESP32 Memory Exception (Guru Meditation / Null Pointer)",
      action: "Check pointer dereferences, array bounds, and missing IRAM_ATTR on interrupt handlers before flashing.",
    });
  }
  if (/Task watchdog got triggered|TWDT|WDT reset/i.test(serial + "\n" + crash)) {
    findings.push({
      severity: "CRITICAL",
      source: "SERIAL",
      title: "Watchdog Timer (WDT) Reset Detected",
      action: "Remove blocking while() loops or long delay() calls inside FreeRTOS tasks; call vTaskDelay(1) or yield() periodically.",
    });
  }

  // 2. GCC Build Log error signatures
  const gccErrors = build.match(/:\d+:\d+:\s*error:\s*[^\r\n]+/gi) || [];
  if (gccErrors.length > 0) {
    findings.push({
      severity: "CRITICAL",
      source: "BUILD",
      title: `${gccErrors.length} GCC Compiler Error(s) in Build Log`,
      action: `First error: ${(gccErrors[0] || "").trim().slice(0, 140)}`,
    });
  }
  if (/No such file or directory/i.test(build)) {
    findings.push({
      severity: "CRITICAL",
      source: "BUILD",
      title: "Missing Library Header in Build",
      action: "Open Library Manager -> SKETCH AUDIT & DEPS and click INSTALL ALL MISSING.",
    });
  }

  // 3. Static Linter summary
  const lintLines = lint
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lintLines.length > 0) {
    findings.push({
      severity: lintLines.some((l) => /\[ERROR\]|\[CRITICAL\]/i.test(l)) ? "CRITICAL" : "WARN",
      source: "LINT",
      title: `${lintLines.length} Static Linter Finding(s) Active`,
      action: lintLines.slice(0, 3).join(" | "),
    });
  }

  // 4. Quick Sketch heuristics
  if (/\bwhile\s*\(\s*!Serial\s*\)\s*;/.test(code)) {
    findings.push({
      severity: "WARN",
      source: "SKETCH",
      title: "Unbounded while (!Serial); Boot Hang Risk",
      action: "Add a 2500 ms timeout guard so the board boots cleanly on battery or wall power without PC USB.",
    });
  }
  if (/\bdelay\s*\(\s*(\d{4,})\s*\)/.test(code)) {
    findings.push({
      severity: "WARN",
      source: "SKETCH",
      title: "Long Blocking delay() Detected (>= 1000 ms)",
      action: "Replace long blocking delay() with non-blocking (uint32_t)(millis() - lastMs) >= intervalMs scheduling.",
    });
  }
  if (/\bString\s+\w+/.test(code) && /\bloop\s*\(/.test(code)) {
    findings.push({
      severity: "INFO",
      source: "SKETCH",
      title: "Dynamic Arduino String Usage Detected",
      action: "Prefer fixed char[] buffers with snprintf() for 24/7 long-running firmware to avoid heap fragmentation.",
    });
  }

  const critCount = findings.filter((f) => f.severity === "CRITICAL").length;
  const warnCount = findings.filter((f) => f.severity === "WARN").length;
  const healthScore = Math.max(0, Math.min(100, 100 - critCount * 24 - warnCount * 10));

  const mdLines = [
    `### ASTRO Offline Hardware Triage (${input.boardName} · ${input.fileName})`,
    `**Health Score:** \`${healthScore}/100\` · **Findings:** ${findings.length}`,
  ];
  if (findings.length === 0) {
    mdLines.push(`- No critical serial panics, GCC build errors, or blocking boot traps detected in active workspace context.`);
  } else {
    for (const f of findings) {
      mdLines.push(`- **[${f.severity} · ${f.source}] ${f.title}** — ${f.action}`);
    }
  }

  return {
    healthScore,
    findings,
    markdown: mdLines.join("\n"),
  };
}

export function filterSessions(sessions: AiChatSession[], query: string): AiChatSession[] {
  const q = (query || "").trim().toLowerCase();
  if (!q) return sessions;
  return sessions.filter(
    (s) =>
      s.title.toLowerCase().includes(q) ||
      s.turns.some((t) => t.content.toLowerCase().includes(q)),
  );
}

export function exportSessionsJson(sessions: AiChatSession[]): string {
  return JSON.stringify(
    {
      schema: "astro-ai-sessions/v1",
      exportedAt: new Date().toISOString(),
      sessions,
    },
    null,
    2,
  );
}

export function parseSessionsJson(raw: string): { ok: boolean; sessions?: AiChatSession[]; error?: string } {
  try {
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed) ? parsed : parsed?.sessions;
    if (!Array.isArray(list)) return { ok: false, error: "Invalid JSON: missing sessions array." };
    const clean: AiChatSession[] = [];
    for (const s of list) {
      if (!s || typeof s !== "object" || typeof s.id !== "string") continue;
      const turns = Array.isArray(s.turns)
        ? s.turns.filter((t: any) => t && (t.role === "user" || t.role === "assistant") && typeof t.content === "string")
        : [];
      clean.push({
        id: s.id,
        title: typeof s.title === "string" && s.title.trim() ? s.title.slice(0, 60) : "Imported Session",
        updatedAt: typeof s.updatedAt === "string" ? s.updatedAt : new Date().toISOString(),
        turns: turns.slice(-30),
      });
    }
    if (clean.length === 0) return { ok: false, error: "No valid sessions found in JSON." };
    return { ok: true, sessions: clean.slice(0, 20) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Failed to parse JSON." };
  }
}

export interface PortableCustomSkill {
  id: string;
  name: string;
  badge: string;
  prompt: string;
  enabled: boolean;
}

export function exportCustomSkillsJson(skills: PortableCustomSkill[]): string {
  return JSON.stringify(
    {
      schema: "astro-custom-skills/v1",
      exportedAt: new Date().toISOString(),
      skills,
    },
    null,
    2,
  );
}

export function parseCustomSkillsJson(raw: string): { ok: boolean; skills?: PortableCustomSkill[]; error?: string } {
  try {
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed) ? parsed : parsed?.skills;
    if (!Array.isArray(list)) return { ok: false, error: "Invalid JSON: missing skills array." };
    const clean: PortableCustomSkill[] = [];
    for (const c of list) {
      if (!c || typeof c !== "object" || typeof c.name !== "string" || typeof c.prompt !== "string") continue;
      clean.push({
        id: typeof c.id === "string" && c.id.trim() ? c.id : `cskill-${Date.now()}-${clean.length}`,
        name: c.name.trim().slice(0, 40),
        badge: typeof c.badge === "string" && c.badge.trim() ? c.badge.trim().toUpperCase().slice(0, 14) : "CUSTOM",
        prompt: c.prompt.trim().slice(0, 1200),
        enabled: c.enabled !== false,
      });
    }
    if (clean.length === 0) return { ok: false, error: "No valid custom skills found." };
    return { ok: true, skills: clean };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Failed to parse skills JSON." };
  }
}

/* ============================================================================
 * AI Copilot Pro v3 — Pre-Flight AI Code Safety Gate, Cost Estimator,
 * Granular Tool Permissions, Community Skill Packs & External Context Bundle
 * ============================================================================ */

export interface AiCodeSafetyIssue {
  severity: "CRITICAL" | "WARN";
  rule: string;
  message: string;
}

export interface AiCodeSafetyReport {
  safe: boolean;
  criticalCount: number;
  warnCount: number;
  issues: AiCodeSafetyIssue[];
}

/** Pre-flight embedded safety gate that audits AI-proposed C++ code before applying to the MCU sketch. */
export function auditAiProposedCode(code: string, boardName: string): AiCodeSafetyReport {
  const issues: AiCodeSafetyIssue[] = [];
  const b = (boardName || "").toLowerCase();
  const isEsp32 = b.includes("esp32");

  if (isEsp32 && /#\s*include\s*[<"]Servo\.h[>"]/.test(code)) {
    issues.push({
      severity: "CRITICAL",
      rule: "ESP32_SERVO_LIB",
      message: "AI used AVR Servo.h on ESP32; replace with <ESP32Servo.h>.",
    });
  }
  if (isEsp32 && /\b(?:ledcSetup|ledcAttachPin)\s*\(/.test(code)) {
    issues.push({
      severity: "WARN",
      rule: "ESP32_V3_LEDC",
      message: "Deprecated ESP32 Core v2 LEDC API detected (use ledcAttach in Core v3.x).",
    });
  }
  if (isEsp32 && /\bpinMode\s*\(\s*(?:34|35|36|39)\s*,\s*OUTPUT\s*\)/.test(code)) {
    issues.push({
      severity: "CRITICAL",
      rule: "ESP32_INPUT_ONLY",
      message: "GPIO 34/35/36/39 are strictly input-only on ESP32 and cannot be set to OUTPUT.",
    });
  }
  if (/\bwhile\s*\(\s*!Serial\s*\)\s*;/.test(code)) {
    issues.push({
      severity: "WARN",
      rule: "SERIAL_BOOT_HANG",
      message: "Unbounded while (!Serial); hangs forever when powered from battery/wall adapter.",
    });
  }
  if (/\b(?:sprintf|strcpy|strcat)\s*\(/.test(code)) {
    issues.push({
      severity: "WARN",
      rule: "UNSAFE_C_STR",
      message: "Unsafe C string call (sprintf/strcpy); prefer snprintf/strncpy for buffer safety.",
    });
  }
  if (/\bdelay\s*\(\s*(?:[1-9]\d{3,})\s*\)/.test(code)) {
    issues.push({
      severity: "WARN",
      rule: "BLOCKING_DELAY",
      message: "Long blocking delay(>=1000ms) can starve PID loops or trigger Watchdog resets.",
    });
  }

  const criticalCount = issues.filter((i) => i.severity === "CRITICAL").length;
  const warnCount = issues.filter((i) => i.severity === "WARN").length;
  return {
    safe: criticalCount === 0 && warnCount === 0,
    criticalCount,
    warnCount,
    issues,
  };
}

export interface ApiCostEstimate {
  usd: number;
  formatted: string;
  isLocal: boolean;
}

export function estimateApiCostUsd(
  inputTokens: number,
  outputTokens: number,
  provider: AiProviderKind,
  model: string,
  baseUrl = "",
): ApiCostEstimate {
  const isLocal = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(?::\d+)?/i.test((baseUrl || "").trim());
  if (isLocal) {
    return { usd: 0, formatted: "$0.0000 (LOCAL)", isLocal: true };
  }
  const m = (model || "").toLowerCase();
  let inRate = 0.5;
  let outRate = 1.5;
  if (provider === "gemini" || m.includes("gemini")) {
    inRate = m.includes("pro") ? 1.25 : 0.15;
    outRate = m.includes("pro") ? 5.0 : 0.6;
  } else if (provider === "anthropic" || m.includes("claude")) {
    inRate = m.includes("opus") ? 15.0 : m.includes("haiku") ? 0.8 : 3.0;
    outRate = m.includes("opus") ? 75.0 : m.includes("haiku") ? 4.0 : 15.0;
  } else if (m.includes("deepseek")) {
    inRate = 0.27;
    outRate = 1.1;
  } else if (m.includes("gpt-4o-mini")) {
    inRate = 0.15;
    outRate = 0.6;
  } else if (m.includes("gpt-4o") || m.includes("gpt-5")) {
    inRate = 2.5;
    outRate = 10.0;
  }
  const usd = (Math.max(0, inputTokens) * inRate + Math.max(0, outputTokens) * outRate) / 1_000_000;
  return {
    usd,
    formatted: `$${usd.toFixed(4)}`,
    isLocal: false,
  };
}

export type ToolPermissionPolicy = "AUTO" | "ASK" | "BLOCK";

export const DEFAULT_TOOL_POLICIES: Record<string, ToolPermissionPolicy> = {
  compile_sketch: "AUTO",
  usb_doctor: "AUTO",
  run_usb_doctor: "AUTO",
  run_crash_doctor: "AUTO",
  read_serial_tail: "AUTO",
  open_pinout: "AUTO",
  highlight_pin: "AUTO",
  load_lab_preset: "AUTO",
  select_board: "AUTO",
  switch_view: "AUTO",
  add_composer_part: "AUTO",
  insert_code: "AUTO",
  inject_i2c_scanner: "ASK",
  replace_sketch: "ASK",
  install_library: "ASK",
  upload_sketch: "ASK",
  flash_board: "ASK",
  send_serial: "ASK",
  set_pid: "ASK",
  switch_transport: "ASK",
};

export function resolveToolPolicy(
  toolName: string,
  policies: Record<string, ToolPermissionPolicy>,
  fallbackRequiresApproval: boolean,
): ToolPermissionPolicy {
  const explicit = policies[toolName];
  if (explicit === "AUTO" || explicit === "ASK" || explicit === "BLOCK") return explicit;
  return fallbackRequiresApproval ? "ASK" : "AUTO";
}

export const COMMUNITY_ROBOTICS_SKILL_PACKS: PortableCustomSkill[] = [
  {
    id: "pack-microros",
    name: "ROS2 / micro-ROS Node",
    badge: "ROS2",
    prompt: "Design deterministic micro-ROS / ROS2 nodes with static rcl_allocator, bounded executor timers, QoS best-effort sensor publishers, and zero heap allocation inside callbacks.",
    enabled: true,
  },
  {
    id: "pack-simplefoc-20k",
    name: "SimpleFOC 20kHz Engineer",
    badge: "FOC",
    prompt: "Enforce 20kHz+ PWM carrier frequency, voltage/current limits, SPI magnetic encoder alignment, low-pass velocity filtering, and safe motor.disable() fault guards.",
    enabled: true,
  },
  {
    id: "pack-canopen",
    name: "CANopen / DroneCAN Bus",
    badge: "CAN-FD",
    prompt: "Enforce standard 11-bit/29-bit CAN arbitration IDs, 120-ohm termination checks, non-blocking ring buffers, heartbeat timeouts, and safe bus-off recovery.",
    enabled: true,
  },
  {
    id: "pack-deep-sleep",
    name: "Ultra-Low-Power Deep Sleep",
    badge: "SLEEP",
    prompt: "Minimize battery draw using RTC_DATA_ATTR state retention, gpio_hold_en for latch pins, ADC/Wi-Fi power-down before esp_deep_sleep_start(), and wakeup cause inspection.",
    enabled: true,
  },
  {
    id: "pack-misra",
    name: "MISRA-C Safety Reviewer",
    badge: "SAFETY",
    prompt: "Apply safety-critical C++ rules: fixed-width integer types (uint32_t), explicit bounds checks, no dynamic malloc/String in loops, checked return codes, and hardware watchdog feeds.",
    enabled: true,
  },
  {
    id: "pack-modbus",
    name: "Modbus RTU / RS-485 Pro",
    badge: "RS485",
    prompt: "Enforce half-duplex DE/RE direction switching with TX flush timing, CRC-16 verification, silent 3.5-char framing intervals, and retry backoff on slave timeout.",
    enabled: true,
  },
];

export function buildExternalContextBundle(input: {
  boardName: string;
  fileName: string;
  code: string;
  buildLog: string;
  serialTail: string;
  lintSummary: string;
  crashSummary: string;
}): string {
  const parts: string[] = [
    `# ASTRO Hardware Context Bundle`,
    `- **Target Board**: ${input.boardName}`,
    `- **Active File**: ${input.fileName}`,
  ];
  if (input.lintSummary.trim()) {
    parts.push(``, `## Static Linter Findings`, "```text", input.lintSummary.trim(), "```");
  }
  if (input.crashSummary.trim()) {
    parts.push(``, `## Crash Doctor Summary`, "```text", input.crashSummary.trim(), "```");
  }
  if (input.buildLog.trim()) {
    parts.push(``, `## GCC Build Log`, "```text", input.buildLog.trim().slice(-2500), "```");
  }
  if (input.serialTail.trim()) {
    parts.push(``, `## Serial Monitor Tail`, "```text", input.serialTail.trim().slice(-2000), "```");
  }
  if (input.code.trim()) {
    parts.push(``, `## Active Sketch (${input.fileName})`, "```cpp", input.code.trim(), "```");
  }
  return parts.join("\n");
}

/* ---------- AI Copilot Pro v4: Auto-Fix Gate, Unified Diff, Prompt Enhancer, @Mentions, Fork & Audit Ledger ---------- */

export interface AiCodeAutoFixResult {
  code: string;
  fixesApplied: string[];
}

/** Deterministically repairs safe, mechanical embedded hazards flagged by auditAiProposedCode. */
export function autoFixAiProposedCode(code: string, boardName: string): AiCodeAutoFixResult {
  let out = code;
  const fixesApplied: string[] = [];
  const isEsp32 = (boardName || "").toLowerCase().includes("esp32");

  if (isEsp32 && /#\s*include\s*[<"]Servo\.h[>"]/.test(out)) {
    out = out.replace(/#\s*include\s*[<"]Servo\.h[>"]/g, "#include <ESP32Servo.h>");
    fixesApplied.push("Replaced AVR <Servo.h> with <ESP32Servo.h>");
  }

  if (/\bwhile\s*\(\s*!Serial\s*\)\s*;/.test(out)) {
    out = out.replace(
      /\bwhile\s*\(\s*!Serial\s*\)\s*;/g,
      "for (uint32_t _astroT0 = millis(); !Serial && (millis() - _astroT0 < 2500); delay(10));",
    );
    fixesApplied.push("Bounded while (!Serial); with 2500ms timeout");
  }

  if (/\bsprintf\s*\(\s*([A-Za-z_]\w*)\s*,/.test(out)) {
    out = out.replace(/\bsprintf\s*\(\s*([A-Za-z_]\w*)\s*,/g, "snprintf($1, sizeof($1),");
    fixesApplied.push("Upgraded sprintf() to bounds-checked snprintf()");
  }

  if (/\bstrcpy\s*\(\s*([A-Za-z_]\w*)\s*,\s*([^)]+)\)/.test(out)) {
    out = out.replace(
      /\bstrcpy\s*\(\s*([A-Za-z_]\w*)\s*,\s*([^)]+)\)/g,
      "strncpy($1, $2, sizeof($1) - 1); $1[sizeof($1) - 1] = '\\0'",
    );
    fixesApplied.push("Upgraded strcpy() to null-terminated strncpy()");
  }

  return { code: out, fixesApplied };
}

export interface SketchDiffLine {
  type: "ctx" | "add" | "del";
  oldLine?: number;
  newLine?: number;
  text: string;
}

export interface SketchDiffResult {
  lines: SketchDiffLine[];
  added: number;
  removed: number;
  unchanged: number;
  identical: boolean;
}

/** Computes a fast LCS line-by-line unified diff between the active sketch and AI-proposed code. */
export function computeUnifiedSketchDiff(currentCode: string, proposedCode: string): SketchDiffResult {
  const a = currentCode.replace(/\r\n/g, "\n").split("\n");
  const b = proposedCode.replace(/\r\n/g, "\n").split("\n");
  if (a.length === b.length && a.every((l, i) => l === b[i])) {
    return {
      lines: a.map((text, idx) => ({ type: "ctx", oldLine: idx + 1, newLine: idx + 1, text })),
      added: 0,
      removed: 0,
      unchanged: a.length,
      identical: true,
    };
  }

  // Fast bounded LCS (guard huge sketches > 450 lines to keep UI sub-5ms)
  const maxLcs = 450;
  if (a.length > maxLcs || b.length > maxLcs) {
    const lines: SketchDiffLine[] = [];
    const maxLen = Math.max(a.length, b.length);
    let added = 0;
    let removed = 0;
    let unchanged = 0;
    for (let i = 0; i < maxLen; i++) {
      const la = a[i];
      const lb = b[i];
      if (la === lb && la !== undefined) {
        lines.push({ type: "ctx", oldLine: i + 1, newLine: i + 1, text: la });
        unchanged++;
      } else {
        if (la !== undefined) {
          lines.push({ type: "del", oldLine: i + 1, text: la });
          removed++;
        }
        if (lb !== undefined) {
          lines.push({ type: "add", newLine: i + 1, text: lb });
          added++;
        }
      }
    }
    return { lines, added, removed, unchanged, identical: added === 0 && removed === 0 };
  }

  const m = a.length;
  const n = b.length;
  const dp: Uint16Array[] = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
  for (let i = m - 1; i >= 0; i--) {
    const row = dp[i];
    const next = dp[i + 1];
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) row[j] = next[j + 1] + 1;
      else row[j] = next[j] >= row[j + 1] ? next[j] : row[j + 1];
    }
  }

  const lines: SketchDiffLine[] = [];
  let i = 0;
  let j = 0;
  let added = 0;
  let removed = 0;
  let unchanged = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      lines.push({ type: "ctx", oldLine: i + 1, newLine: j + 1, text: a[i] });
      i++;
      j++;
      unchanged++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      lines.push({ type: "del", oldLine: i + 1, text: a[i] });
      i++;
      removed++;
    } else {
      lines.push({ type: "add", newLine: j + 1, text: b[j] });
      j++;
      added++;
    }
  }
  while (i < m) {
    lines.push({ type: "del", oldLine: i + 1, text: a[i] });
    i++;
    removed++;
  }
  while (j < n) {
    lines.push({ type: "add", newLine: j + 1, text: b[j] });
    j++;
    added++;
  }
  return { lines, added, removed, unchanged, identical: added === 0 && removed === 0 };
}

export interface ContextMentionSpec {
  token: string;
  label: string;
  description: string;
}

export const AI_CONTEXT_MENTIONS: ContextMentionSpec[] = [
  { token: "@sketch", label: "Active Sketch", description: "Inject full active C++/Arduino source code" },
  { token: "@build", label: "GCC Build Log", description: "Inject latest compiler errors & warnings" },
  { token: "@serial", label: "Serial Tail", description: "Inject recent UART telemetry & panic logs" },
  { token: "@lint", label: "Static Linter", description: "Inject ASTRO embedded linter diagnostics" },
  { token: "@crash", label: "Crash Doctor", description: "Inject decoded Guru Meditation / WDT crash summary" },
  { token: "@board", label: "Board Specs", description: "Anchor pinout, voltage & peripheral limits to target MCU" },
];

export function matchContextMentions(draft: string): ContextMentionSpec[] {
  const m = /(?:^|\s)(@[a-z]*)$/i.exec(draft);
  if (!m) return [];
  const prefix = m[1].toLowerCase();
  return AI_CONTEXT_MENTIONS.filter((c) => c.token.startsWith(prefix));
}

/** Deterministically upgrades a brief prompt into a structured, board-aware robotics engineering prompt. */
export function enhanceEmbeddedPrompt(
  rawPrompt: string,
  boardName: string,
  fileName: string,
  hasBuildErrors: boolean,
  hasCrash: boolean,
): string {
  const trimmed = rawPrompt.trim();
  if (!trimmed || trimmed.startsWith("/") || trimmed.length > 260) return trimmed;
  const focus: string[] = [
    `Target MCU: ${boardName || "ESP32"} (file: ${fileName || "main.ino"}).`,
    "Requirements: respect board pin/voltage/strapping limits, keep ISR/FreeRTOS loops non-blocking (no long delay() or unsafe sprintf), and provide a concise root-cause explanation followed by compile-ready C++ code.",
  ];
  if (hasCrash) focus.push("Also correlate against the active Crash Doctor / Serial panic report.");
  else if (hasBuildErrors) focus.push("Also resolve any active GCC build errors.");
  return `${trimmed}\n\n[ASTRO Context Constraints] ${focus.join(" ")}`;
}

export type AgentAuditStatus = "EXECUTED" | "PENDING" | "BLOCKED" | "FAILED";

export interface AgentAuditEntry {
  id: string;
  timestamp: number;
  tool: string;
  policy: ToolPermissionPolicy;
  status: AgentAuditStatus;
  summary: string;
  durationMs?: number;
}

export function createAgentAuditEntry(
  tool: string,
  policy: ToolPermissionPolicy,
  status: AgentAuditStatus,
  summary: string,
  durationMs?: number,
): AgentAuditEntry {
  return {
    id: `aud-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: Date.now(),
    tool,
    policy,
    status,
    summary,
    durationMs,
  };
}

/** Sorts sessions with pinned threads first, then newest updatedAt, filtered by query. */
export function sortAndFilterSessions(sessions: AiChatSession[], query: string): AiChatSession[] {
  const filtered = filterSessions(sessions, query);
  return [...filtered].sort((a, b) => {
    const ap = a.pinned ? 1 : 0;
    const bp = b.pinned ? 1 : 0;
    if (ap !== bp) return bp - ap;
    return String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""));
  });
}

/** Forks a session up through turnIndex into a new independent branch session. */
export function forkSessionAtTurn(session: AiChatSession, turnIndex: number): AiChatSession {
  const end = Math.max(0, Math.min(session.turns.length - 1, turnIndex));
  const forked = createAiSession(`${session.title.slice(0, 28)} (Fork)`);
  forked.turns = session.turns.slice(0, end + 1).map((t) => ({ ...t }));
  return forked;
}

/* ---------- AI Copilot Pro v5: Proposed Library Extractor, Smart Contextual Chips, Compaction & Session Telemetry ---------- */

const BUILTIN_HEADERS = new Set([
  "arduino.h", "wire.h", "spi.h", "wifi.h", "eeprom.h", "fs.h", "sd.h", "sd_mmc.h",
  "preferences.h", "httpclient.h", "webserver.h", "bledevice.h", "bluetoothserial.h",
  "esp_task_wdt.h", "esp_sleep.h", "driver/twai.h", "driver/ledc.h", "driver/gpio.h",
  "freertos/freertos.h", "freertos/task.h", "freertos/queue.h", "freertos/semphr.h",
  "math.h", "stdint.h", "stdio.h", "stdlib.h", "string.h", "stdbool.h", "ctype.h",
  "avr/pgmspace.h", "avr/wdt.h", "avr/interrupt.h", "softwareserial.h", "hardwareserial.h",
]);

const HEADER_TO_LIBRARY: Record<string, string> = {
  "esp32servo.h": "ESP32Servo",
  "servo.h": "Servo",
  "adafruit_mpu6050.h": "Adafruit MPU6050",
  "adafruit_bno055.h": "Adafruit BNO055",
  "adafruit_bno08x.h": "Adafruit BNO08x",
  "adafruit_bme280.h": "Adafruit BME280 Library",
  "adafruit_ssd1306.h": "Adafruit SSD1306",
  "adafruit_gfx.h": "Adafruit GFX Library",
  "adafruit_ina219.h": "Adafruit INA219",
  "adafruit_neopixel.h": "Adafruit NeoPixel",
  "adafruit_sensor.h": "Adafruit Unified Sensor",
  "u8g2lib.h": "U8g2",
  "fastled.h": "FastLED",
  "simplefoc.h": "Simple FOC",
  "arduinojson.h": "ArduinoJson",
  "pubsubclient.h": "PubSubClient",
  "accelstepper.h": "AccelStepper",
  "tmcstepper.h": "TMCStepper",
  "pid_v1.h": "PID",
  "mpu6050.h": "MPU6050",
  "vl53l0x.h": "VL53L0X",
  "hx711.h": "HX711 Arduino Library",
  "tinygpsplus.h": "TinyGPSPlus",
  "tinygps++.h": "TinyGPSPlus",
  "mcp_can.h": "mcp_can",
  "modbusmaster.h": "ModbusMaster",
  "lora.h": "LoRa",
  "rtclib.h": "RTClib",
  "dht.h": "DHT sensor library",
  "mfrc522.h": "MFRC522",
  "liquidcrystal_i2c.h": "LiquidCrystal I2C",
};

export interface ProposedLibraryRef {
  header: string;
  library: string;
}

/** Extracts non-builtin third-party #include headers from AI-proposed C++ code for 1-click install. */
export function extractProposedLibraries(code: string): ProposedLibraryRef[] {
  const seen = new Set<string>();
  const out: ProposedLibraryRef[] = [];
  const re = /#\s*include\s*[<"]([^>"]+\.h)[>"]/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(code)) !== null) {
    const header = m[1].trim();
    const key = header.toLowerCase();
    if (BUILTIN_HEADERS.has(key) || seen.has(key)) continue;
    seen.add(key);
    const mapped = HEADER_TO_LIBRARY[key] || header.replace(/\.h$/i, "").replace(/_/g, " ");
    out.push({ header, library: mapped });
  }
  return out.slice(0, 6);
}

export interface ContextualSuggestion {
  id: string;
  label: string;
  severity: "err" | "warn" | "info";
  prompt: string;
}

/** Generates live workspace-aware 1-click next-action chips from build, serial, lint, crash, and sketch signals. */
export function generateContextualSuggestions(input: {
  boardName: string;
  code: string;
  buildLog: string;
  serialTail: string;
  lintSummary: string;
  crashSummary: string;
}): ContextualSuggestion[] {
  const out: ContextualSuggestion[] = [];
  const board = input.boardName || "ESP32";

  if (input.crashSummary.trim() || /guru meditation|panic|watchdog|brownout/i.test(input.serialTail)) {
    out.push({
      id: "fix-crash",
      label: "FIX PANIC / CRASH",
      severity: "err",
      prompt: `/crash Analyze the active Crash Doctor & Serial panic on ${board} and provide a minimal fix.`,
    });
  }
  if (/\berror:/i.test(input.buildLog)) {
    out.push({
      id: "fix-build",
      label: "FIX GCC BUILD ERROR",
      severity: "err",
      prompt: `/build Fix the active GCC compiler error for ${board} with minimal diff.`,
    });
  }
  if (input.lintSummary.trim() && !/0\s*errors?,\s*0\s*warnings?/i.test(input.lintSummary)) {
    out.push({
      id: "fix-lint",
      label: "RESOLVE LINTER HAZARDS",
      severity: "warn",
      prompt: `/audit Fix the active ASTRO static linter hazards in @sketch for ${board}.`,
    });
  }
  if (/\bWire\.begin\b/i.test(input.code)) {
    out.push({
      id: "audit-i2c",
      label: "AUDIT I2C & BUS RECOVERY",
      severity: "info",
      prompt: `Review I2C pull-ups, address collisions, clock speed, and bus-hang recovery in @sketch for ${board}.`,
    });
  }
  if (/\bpid\b|kp\s*=|ki\s*=|kd\s*=/i.test(input.code)) {
    out.push({
      id: "tune-pid",
      label: "TUNE PID & ANTI-WINDUP",
      severity: "info",
      prompt: `/pid Audit dt stability, derivative filtering, and integral anti-windup in @sketch.`,
    });
  }
  if (out.length < 3) {
    out.push({
      id: "pin-safety",
      label: `CHECK ${board.toUpperCase()} PINOUT`,
      severity: "info",
      prompt: `/pinout Verify all GPIOs in @sketch against ${board} strapping, ADC2, and input-only limits.`,
    });
  }
  return out.slice(0, 4);
}

export interface CompactTurnsResult {
  turns: AiChatSession["turns"];
  compactedCount: number;
  savedTokens: number;
}

/** Deterministically compacts older turns into a single engineering digest while keeping the newest turns intact. */
export function compactSessionTurns(
  turns: AiChatSession["turns"],
  keepRecent = 4,
): CompactTurnsResult {
  const keep = Math.max(2, keepRecent);
  if (turns.length <= keep + 1) {
    return { turns: turns.map((t) => ({ ...t })), compactedCount: 0, savedTokens: 0 };
  }
  const older = turns.slice(0, turns.length - keep);
  const recent = turns.slice(turns.length - keep).map((t) => ({ ...t }));
  const oldChars = older.reduce((sum, t) => sum + t.content.length, 0);

  const bullets = older
    .map((t, idx) => {
      const firstLine = t.content
        .replace(/```[\s\S]*?```/g, "[code]")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 120);
      return `- [${idx + 1} ${t.role.toUpperCase()}] ${firstLine}`;
    })
    .join("\n");

  const digest = `[ASTRO Context Compaction — ${older.length} earlier turns summarized]\n${bullets}`;
  const savedChars = Math.max(0, oldChars - digest.length);
  return {
    turns: [{ role: "assistant", content: digest }, ...recent],
    compactedCount: older.length,
    savedTokens: Math.ceil(savedChars / 4),
  };
}

export interface AiSessionStats {
  turnCount: number;
  totalTokens: number;
  avgLatencyMs: number;
  costFormatted: string;
  codeBlockCount: number;
}

/** Computes cumulative token, latency, code-block, and estimated API cost stats for a session. */
export function computeSessionStats(
  turns: AiChatSession["turns"],
  provider: AiProviderKind,
  model: string,
  baseUrl = "",
): AiSessionStats {
  let inChars = 0;
  let outChars = 0;
  let latencySum = 0;
  let latencyCount = 0;
  let codeBlockCount = 0;

  for (const t of turns) {
    if (t.role === "user") inChars += t.content.length;
    else outChars += t.content.length;
    if (typeof t.latencyMs === "number" && t.latencyMs > 0) {
      latencySum += t.latencyMs;
      latencyCount++;
    }
    const blocks = t.content.match(/```(?:cpp|c\+\+|c|ino|arduino)?\n[\s\S]*?```/gi);
    if (blocks) codeBlockCount += blocks.length;
  }

  const inTok = Math.ceil(inChars / 4);
  const outTok = Math.ceil(outChars / 4);
  const cost = estimateApiCostUsd(inTok, outTok, provider, model, baseUrl);
  return {
    turnCount: turns.length,
    totalTokens: inTok + outTok,
    avgLatencyMs: latencyCount > 0 ? Math.round(latencySum / latencyCount) : 0,
    costFormatted: cost.formatted,
    codeBlockCount,
  };
}



