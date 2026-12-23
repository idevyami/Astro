// ASTRO Code Intelligence Engine — Symbol Outline, Breadcrumbs, C/C++ Formatter,
// GCC/Clang Error Parser, Build History, Pin Usage Table, Serial Dual Hex-Dump,
// Serial Plotter Auto-Detector, and Live ESP32 Panic Detector.

export type CppSymbolKind = "setup" | "loop" | "function" | "struct" | "class" | "enum" | "macro";

export interface CppSymbol {
  name: string;
  kind: CppSymbolKind;
  line: number;
  endLine: number;
  signature: string;
  detail?: string;
}

export interface CompilerDiagnostic {
  file: string;
  line: number;
  col: number;
  severity: "error" | "warning" | "note";
  message: string;
  rawLine: string;
}

export interface BuildHistoryEntry {
  id: string;
  timestamp: number;
  file: string;
  board: string;
  success: boolean;
  durationMs: number;
  flashUsed?: number;
  flashMax?: number;
  ramUsed?: number;
  ramMax?: number;
  flashDelta?: number;
  ramDelta?: number;
  errorCount: number;
  warningCount: number;
}

export interface PinUsageEntry {
  pin: string;
  gpioNum: number | null;
  aliases: string[];
  modes: string[];
  lines: number[];
  conflict: boolean;
  hazard: "none" | "flash-fatal" | "input-only" | "strapping" | "warn";
  hazardNote?: string;
}

export type SerialDisplayMode = "ascii" | "hex" | "dual";

export interface SerialPlotterSample {
  format: "kv" | "csv";
  labels: string[];
  values: number[];
}

export interface Esp32PanicEvent {
  kind:
    | "Guru Meditation"
    | "LoadProhibited"
    | "StoreProhibited"
    | "InstrFetchProhibited"
    | "Stack Canary"
    | "Brownout"
    | "Task WDT"
    | "Backtrace"
    | "Panic";
  severity: "error" | "warning";
  summary: string;
  addresses: string[];
}

const C_CONTROL_KEYWORDS = new Set([
  "if",
  "for",
  "while",
  "switch",
  "catch",
  "else",
  "do",
  "return",
  "sizeof",
  "alignof",
  "decltype",
]);

function stripLineCommentsAndStrings(line: string, state: { inBlock: boolean }): string {
  let out = "";
  let inStr: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    const next = line[i + 1];
    if (state.inBlock) {
      if (ch === "*" && next === "/") {
        state.inBlock = false;
        i++;
      }
      continue;
    }
    if (inStr) {
      if (ch === "\\") {
        i++;
      } else if (ch === inStr) {
        inStr = null;
      }
      continue;
    }
    if (ch === "/" && next === "/") break;
    if (ch === "/" && next === "*") {
      state.inBlock = true;
      i++;
      continue;
    }
    if (ch === "\"" || ch === "'") {
      inStr = ch;
      out += ch + ch;
      continue;
    }
    out += ch;
  }
  return out;
}

function findMatchingBraceLine(strippedLines: string[], startIdx: number): number {
  let depth = 0;
  let seenOpen = false;
  for (let i = startIdx; i < strippedLines.length; i++) {
    const ln = strippedLines[i];
    for (let c = 0; c < ln.length; c++) {
      if (ln[c] === "{") {
        depth++;
        seenOpen = true;
      } else if (ln[c] === "}") {
        depth--;
        if (seenOpen && depth <= 0) {
          return i + 1;
        }
      }
    }
  }
  return startIdx + 1;
}

/**
 * Extracts C/C++ / Arduino symbols (setup, loop, functions, struct/class, enum, #define)
 * along with their start and end lines for Symbol Outline and Breadcrumb navigation.
 */
export function extractCppSymbols(code: string): CppSymbol[] {
  const rawLines = code.split(/\r?\n/);
  const commentState = { inBlock: false };
  const strippedLines = rawLines.map((ln) => stripLineCommentsAndStrings(ln, commentState));
  const symbols: CppSymbol[] = [];

  let braceDepth = 0;

  for (let i = 0; i < rawLines.length; i++) {
    const lineNum = i + 1;
    const raw = rawLines[i];
    const stripped = strippedLines[i];
    const depthBefore = braceDepth;

    // 1. Preprocessor #define macros
    const defMatch = raw.match(/^\s*#\s*define\s+([A-Za-z_]\w*)(?:\s*\(([^)]*)\))?(?:\s+(.+))?$/);
    if (defMatch) {
      const name = defMatch[1];
      const params = defMatch[2];
      const val = (defMatch[3] || "").replace(/\/\/.*$/, "").trim();
      symbols.push({
        name,
        kind: "macro",
        line: lineNum,
        endLine: lineNum,
        signature: params !== undefined ? `#define ${name}(${params})` : `#define ${name}`,
        detail: val ? val.slice(0, 32) : undefined,
      });
    }

    // 2. Top-level struct / class / enum declarations
    if (depthBefore === 0) {
      const typeMatch = stripped.match(/^\s*(?:typedef\s+)?(struct|class|enum(?:\s+class)?)\s+([A-Za-z_]\w*)\b/);
      if (typeMatch && (stripped.includes("{") || !stripped.trim().endsWith(";"))) {
        const rawKind = typeMatch[1];
        const kind: CppSymbolKind = rawKind.startsWith("enum")
          ? "enum"
          : rawKind === "class"
            ? "class"
            : "struct";
        const name = typeMatch[2];
        const endLine = findMatchingBraceLine(strippedLines, i);
        symbols.push({
          name,
          kind,
          line: lineNum,
          endLine,
          signature: `${rawKind} ${name}`,
        });
      } else {
        // 3. Top-level function definitions (supports IRAM_ATTR, static, inline, templates, pointer/ref returns)
        const fnMatch = stripped.match(
          /^\s*(?:(?:static|inline|virtual|extern|constexpr|IRAM_ATTR|DRAM_ATTR|ICACHE_RAM_ATTR|unsigned|signed|const)\s+)*([A-Za-z_][\w:<>*&\s]*?)\s+([A-Za-z_]\w*(?:::[A-Za-z_]\w*)?)\s*\(([^;{}]*)\)\s*(?:const\s*)?(?:\{|$)/
        );
        if (fnMatch) {
          const retType = fnMatch[1].trim();
          const fnName = fnMatch[2].trim();
          const params = fnMatch[3].trim();
          const shortName = fnName.includes("::") ? fnName.split("::").pop()! : fnName;
          const looksLikeDefinition =
            stripped.includes("{") ||
            (i + 1 < strippedLines.length && /^\s*\{/.test(strippedLines[i + 1]));

          if (
            looksLikeDefinition &&
            !C_CONTROL_KEYWORDS.has(shortName) &&
            !C_CONTROL_KEYWORDS.has(retType) &&
            !retType.startsWith("#") &&
            !stripped.trim().endsWith(";")
          ) {
            const kind: CppSymbolKind =
              shortName === "setup" ? "setup" : shortName === "loop" ? "loop" : "function";
            const endLine = findMatchingBraceLine(strippedLines, i);
            symbols.push({
              name: fnName,
              kind,
              line: lineNum,
              endLine,
              signature: `${retType} ${fnName}(${params})`,
              detail: retType,
            });
          }
        }
      }
    }

    for (let c = 0; c < stripped.length; c++) {
      if (stripped[c] === "{") braceDepth++;
      else if (stripped[c] === "}") braceDepth = Math.max(0, braceDepth - 1);
    }
  }

  return symbols;
}

/**
 * Returns the innermost enclosing symbol (function/setup/loop/class/struct/enum)
 * at a given 1-based cursor line for the editor Breadcrumb bar.
 */
export function getScopeAtLine(symbols: readonly CppSymbol[], line: number): CppSymbol | null {
  let best: CppSymbol | null = null;
  for (const sym of symbols) {
    if (sym.kind === "macro") continue;
    if (line >= sym.line && line <= sym.endLine) {
      if (!best || sym.endLine - sym.line <= best.endLine - best.line) {
        best = sym;
      }
    }
  }
  return best;
}

/**
 * Clean, deterministic C/C++ / Arduino auto-formatter (Alt+Shift+F).
 * Preserves strings, block comments, and preprocessor directives while normalizing
 * brace indentation, switch labels, access specifiers, and excessive blank lines.
 */
export function formatCppCode(code: string, indentSize = 2): string {
  const unit = " ".repeat(Math.max(2, Math.min(8, indentSize)));
  const rawLines = code.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  let indent = 0;
  const commentState = { inBlock: false };
  let prevWasBlank = false;

  for (let i = 0; i < rawLines.length; i++) {
    const raw = rawLines[i];
    const trimmed = raw.trim();

    if (trimmed === "") {
      if (!prevWasBlank && out.length > 0) {
        out.push("");
        prevWasBlank = true;
      }
      continue;
    }
    prevWasBlank = false;

    const wasInBlock = commentState.inBlock;
    const stripped = stripLineCommentsAndStrings(raw, commentState);

    // Preprocessor lines stay flush-left
    if (!wasInBlock && trimmed.startsWith("#")) {
      out.push(trimmed);
      continue;
    }

    // Block comment continuation lines get slight alignment
    if (wasInBlock) {
      const prefix = unit.repeat(indent);
      out.push(trimmed.startsWith("*") ? `${prefix} ${trimmed}` : `${prefix}${trimmed}`);
      continue;
    }

    // Count leading closing braces on this line
    const strippedTrim = stripped.trim();
    let leadingCloses = 0;
    for (let c = 0; c < strippedTrim.length; c++) {
      if (strippedTrim[c] === "}") leadingCloses++;
      else break;
    }
    if (leadingCloses > 0) {
      indent = Math.max(0, indent - leadingCloses);
    }

    // Outdent switch case/default and C++ access specifiers by 1 level
    const isLabel =
      /^(?:case\b[^:]*:|default\s*:|public\s*:|private\s*:|protected\s*:)/.test(strippedTrim);
    const effectiveIndent = isLabel ? Math.max(0, indent - 1) : indent;

    out.push(`${unit.repeat(effectiveIndent)}${trimmed}`);

    // Compute net brace delta after leading closes
    let openCount = 0;
    let closeCount = 0;
    let skippedCloses = 0;
    for (let c = 0; c < strippedTrim.length; c++) {
      if (strippedTrim[c] === "{") {
        openCount++;
      } else if (strippedTrim[c] === "}") {
        if (skippedCloses < leadingCloses) skippedCloses++;
        else closeCount++;
      }
    }
    indent = Math.max(0, indent + openCount - closeCount);
  }

  // Trim trailing blank lines and end with single newline
  while (out.length > 0 && out[out.length - 1] === "") out.pop();
  return out.length > 0 ? `${out.join("\n")}\n` : "";
}

/**
 * Parses GCC / Clang / arduino-cli compiler output into clickable file:line:col diagnostics.
 */
export function parseCompilerDiagnostics(output: string): CompilerDiagnostic[] {
  const diags: CompilerDiagnostic[] = [];
  const seen = new Set<string>();
  const lines = output.split(/\r?\n/);

  // Matches both POSIX (/path/file.ino:12:5: error: msg) and Windows (E:\path\file.ino:12:5: error: msg)
  const re =
    /^\s*((?:[A-Za-z]:)?[^:\r\n]+\.(?:ino|cpp|cc|cxx|c|hpp|hh|h)):(\d+)(?::(\d+))?:\s*(fatal error|error|warning|note):\s*(.+)$/i;

  for (const rawLine of lines) {
    const m = rawLine.match(re);
    if (!m) continue;
    const file = m[1].trim();
    const line = Math.max(1, parseInt(m[2], 10) || 1);
    const col = Math.max(1, parseInt(m[3] || "1", 10) || 1);
    const sevRaw = m[4].toLowerCase();
    const severity: "error" | "warning" | "note" =
      sevRaw.includes("error") ? "error" : sevRaw === "warning" ? "warning" : "note";
    const message = m[5].trim();
    const key = `${file}:${line}:${col}:${severity}:${message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    diags.push({ file, line, col, severity, message, rawLine });
  }

  return diags;
}

/**
 * Computes Flash and RAM byte deltas between the previous build and the current build.
 */
export function computeBuildDelta(
  previous: BuildHistoryEntry | undefined,
  current: { flashUsed?: number; ramUsed?: number }
): { flashDelta?: number; ramDelta?: number } {
  const out: { flashDelta?: number; ramDelta?: number } = {};
  if (
    previous &&
    typeof previous.flashUsed === "number" &&
    typeof current.flashUsed === "number"
  ) {
    out.flashDelta = current.flashUsed - previous.flashUsed;
  }
  if (
    previous &&
    typeof previous.ramUsed === "number" &&
    typeof current.ramUsed === "number"
  ) {
    out.ramDelta = current.ramUsed - previous.ramUsed;
  }
  return out;
}

/**
 * Formats a timestamp as [HH:MM:SS.mmm] for millisecond-accurate serial logging.
 */
export function formatSerialTimestamp(date: Date = new Date()): string {
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  const ss = String(date.getSeconds()).padStart(2, "0");
  const ms = String(date.getMilliseconds()).padStart(3, "0");
  return `[${hh}:${mm}:${ss}.${ms}]`;
}

/**
 * Formats a serial monitor line in ASCII, pure HEX, or Dual Hex-Dump (16-byte rows + ASCII sidebar).
 */
export function formatSerialPayload(line: string, mode: SerialDisplayMode): string {
  if (mode === "ascii") return line;
  const bytes = Array.from(new TextEncoder().encode(line));
  if (mode === "hex") {
    return bytes.map((b) => b.toString(16).toUpperCase().padStart(2, "0")).join(" ");
  }
  // Dual Hex-Dump: "0000 | 48 65 6C 6C 6F ... | Hello..."
  if (bytes.length === 0) return "0000 | (empty)";
  const rows: string[] = [];
  for (let off = 0; off < bytes.length; off += 16) {
    const chunk = bytes.slice(off, off + 16);
    const addr = off.toString(16).toUpperCase().padStart(4, "0");
    const hexPart = chunk
      .map((b) => b.toString(16).toUpperCase().padStart(2, "0"))
      .join(" ")
      .padEnd(16 * 3 - 1, " ");
    const asciiPart = chunk
      .map((b) => (b >= 32 && b <= 126 ? String.fromCharCode(b) : "."))
      .join("");
    rows.push(`${addr} | ${hexPart} | ${asciiPart}`);
  }
  return rows.join("\n");
}

/**
 * Auto-detects key:val (e.g. "target:45.0,measured:42.3,pwm:18.5") or numeric CSV
 * lines from the Serial Monitor so they can be piped directly into the Oscilloscope.
 */
export function extractSerialPlotterSample(rawLine: string): SerialPlotterSample | null {
  const line = rawLine.trim();
  if (!line || line.startsWith("#") || line.startsWith(">>>") || line.startsWith("[")) {
    return null;
  }

  // 1. Key:Value / Key=Value pairs (e.g., "kp:4.5,err:-0.2" or "temp=24.3 hum=55.1")
  const kvRegex = /([A-Za-z_][\w.-]{0,23})\s*[:=]\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)/g;
  const labels: string[] = [];
  const values: number[] = [];
  let match: RegExpExecArray | null;
  while ((match = kvRegex.exec(line)) !== null) {
    const num = Number(match[2]);
    if (Number.isFinite(num)) {
      labels.push(match[1]);
      values.push(num);
    }
  }
  if (values.length >= 1 && values.length <= 8) {
    // Reject obvious non-telemetry lines like "Guru Meditation Error: Core 1" or "Backtrace: 0x..."
    if (!/guru meditation|backtrace|rst:0x|boot:0x|brownout|watchdog/i.test(line)) {
      return { format: "kv", labels, values };
    }
  }

  // 2. Pure numeric CSV / tab-separated row (at least 2 numbers, up to 8 channels)
  const parts = line.split(/[,\t]+/).map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 2 && parts.length <= 8) {
    const nums: number[] = [];
    for (const p of parts) {
      if (!/^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/.test(p)) {
        return null;
      }
      const n = Number(p);
      if (!Number.isFinite(n)) return null;
      nums.push(n);
    }
    return {
      format: "csv",
      labels: nums.map((_, idx) => `Ch${idx}`),
      values: nums,
    };
  }

  return null;
}

/**
 * Live detector for ESP32 Panic, Guru Meditation, LoadProhibited, StoreProhibited,
 * Stack Canary, Brownout, Task WDT, and Backtrace lines in the Serial Monitor.
 */
export function detectEsp32Panic(rawLine: string): Esp32PanicEvent | null {
  const line = rawLine.trim();
  if (!line) return null;

  const addresses = Array.from(line.matchAll(/0x4[0-9a-fA-F]{7}/g)).map((m) => m[0]);

  if (/LoadProhibited/i.test(line)) {
    return {
      kind: "LoadProhibited",
      severity: "error",
      summary: "Null/invalid pointer read (LoadProhibited) — check uninitialized pointers or ISR buffers.",
      addresses,
    };
  }
  if (/StoreProhibited/i.test(line)) {
    return {
      kind: "StoreProhibited",
      severity: "error",
      summary: "Invalid memory write (StoreProhibited) — check array bounds or write-to-NULL pointer.",
      addresses,
    };
  }
  if (/InstrFetchProhibited/i.test(line)) {
    return {
      kind: "InstrFetchProhibited",
      severity: "error",
      summary: "Invalid instruction fetch — corrupted function pointer or missing IRAM_ATTR in ISR.",
      addresses,
    };
  }
  if (/Guru Meditation Error/i.test(line)) {
    return {
      kind: "Guru Meditation",
      severity: "error",
      summary: line.slice(0, 120),
      addresses,
    };
  }
  if (/Stack canary watchpoint triggered/i.test(line)) {
    return {
      kind: "Stack Canary",
      severity: "error",
      summary: "FreeRTOS task stack overflow — increase xTaskCreate stack size (e.g. 4096+ bytes).",
      addresses,
    };
  }
  if (/Brownout detector was triggered/i.test(line)) {
    return {
      kind: "Brownout",
      severity: "warning",
      summary: "Supply voltage sagged below brownout threshold — check 5V/3.3V rail & decoupling cap.",
      addresses,
    };
  }
  if (/Task watchdog got triggered|TG0WDT_SYS_RESET|TG1WDT_SYS_RESET|INT_WDT|wdt_reset/i.test(line)) {
    return {
      kind: "Task WDT",
      severity: "error",
      summary: "Task Watchdog timeout — blocking loop without yield()/vTaskDelay() or hung I2C/Wi-Fi call.",
      addresses,
    };
  }
  if (/^Backtrace:\s*0x/i.test(line) && addresses.length > 0) {
    return {
      kind: "Backtrace",
      severity: "error",
      summary: `Captured ${addresses.length} backtrace PC address(es) — open Crash Doctor to decode.`,
      addresses,
    };
  }
  if (/Cache disabled but cached memory region accessed/i.test(line)) {
    return {
      kind: "Panic",
      severity: "error",
      summary: "ISR executed code in Flash while cache was disabled — add IRAM_ATTR to ISR.",
      addresses,
    };
  }

  return null;
}

const ESP32_FLASH_PINS = new Set([6, 7, 8, 9, 10, 11]);
const ESP32_INPUT_ONLY = new Set([34, 35, 36, 39]);
const ESP32_STRAPPING = new Set([0, 2, 5, 12, 15]);
const ESP32S3_STRAPPING = new Set([0, 3, 45, 46]);

/**
 * Builds a complete Pin Usage Summary Table across the entire sketch, resolving
 * macro/const aliases and flagging multi-signal conflicts and ESP32 hardware hazards.
 */
export function extractSketchPinUsage(code: string, boardId: string): PinUsageEntry[] {
  const lines = code.split(/\r?\n/);
  const commentState = { inBlock: false };
  const isEsp32Classic = boardId === "esp32";
  const isEsp32S3 = boardId === "esp32s3";

  const aliasToPin = new Map<string, string>();
  const pinMap = new Map<
    string,
    { gpioNum: number | null; aliases: Set<string>; modes: Set<string>; lines: Set<number> }
  >();

  const touchPin = (pinKey: string, lineNum: number, alias?: string, mode?: string) => {
    const clean = pinKey.trim();
    if (!clean) return;
    const num = /^\d+$/.test(clean) ? parseInt(clean, 10) : null;
    let entry = pinMap.get(clean);
    if (!entry) {
      entry = { gpioNum: num, aliases: new Set(), modes: new Set(), lines: new Set() };
      pinMap.set(clean, entry);
    }
    entry.lines.add(lineNum);
    if (alias) entry.aliases.add(alias);
    if (mode) entry.modes.add(mode);
  };

  const resolvePinToken = (token: string): string | null => {
    const t = token.trim();
    if (/^\d+$/.test(t) || /^A\d+$/.test(t) || /^P[A-E]\d+$/i.test(t) || /^D\d+$/.test(t)) {
      return t;
    }
    return aliasToPin.get(t) ?? null;
  };

  lines.forEach((rawLine, idx) => {
    const lineNum = idx + 1;
    const stripped = stripLineCommentsAndStrings(rawLine, commentState);

    // 1. Pin macro / const declarations
    const defM = stripped.match(
      /^\s*#define\s+([A-Z0-9_]*(?:PIN|GPIO|SDA|SCL|PWM|DIR|EN|CS|TX|RX|ENC|SERVO|TRIG|ECHO|LED|BTN|RELAY|MOTOR)[A-Z0-9_]*)\s+(\d+|A\d+|P[A-E]\d+)\b/
    );
    const constM = stripped.match(
      /^\s*(?:constexpr|const)\s+(?:int|uint8_t|byte)\s+(\w*(?:pin|Pin|PIN|Gpio|Sda|Scl|Pwm|Dir|Enc|Led|Btn|Servo|Trig|Echo)\w*)\s*=\s*(\d+|A\d+|P[A-E]\d+)\s*;/
    );
    const decl = defM || constM;
    if (decl) {
      const alias = decl[1];
      const pinVal = decl[2];
      aliasToPin.set(alias, pinVal);
      touchPin(pinVal, lineNum, alias, "DEF");
    }

    // 2. pinMode(pin, mode)
    for (const m of stripped.matchAll(/\bpinMode\s*\(\s*([^,]+),\s*([^)]+)\)/g)) {
      const resolved = resolvePinToken(m[1]);
      if (resolved) touchPin(resolved, lineNum, undefined, m[2].trim());
    }

    // 3. digitalWrite / digitalRead / analogRead / analogWrite / ledcAttach / dacWrite
    for (const m of stripped.matchAll(
      /\b(digitalWrite|digitalRead|analogRead|analogWrite|ledcAttach|dacWrite)\s*\(\s*([^,)]+)/g
    )) {
      const fn = m[1];
      const resolved = resolvePinToken(m[2]);
      if (resolved) {
        const modeMap: Record<string, string> = {
          digitalWrite: "DOUT",
          digitalRead: "DIN",
          analogRead: "ADC",
          analogWrite: "PWM",
          ledcAttach: "LEDC PWM",
          dacWrite: "DAC",
        };
        touchPin(resolved, lineNum, undefined, modeMap[fn] || fn);
      }
    }

    // 4. attachInterrupt(digitalPinToInterrupt(pin) | pin, ...)
    for (const m of stripped.matchAll(
      /\battachInterrupt\s*\(\s*(?:digitalPinToInterrupt\s*\(\s*([^)]+)\s*\)|([^,]+))/g
    )) {
      const resolved = resolvePinToken(m[1] || m[2] || "");
      if (resolved) touchPin(resolved, lineNum, undefined, "ISR");
    }

    // 5. Wire.begin(sda, scl)
    const wireM = stripped.match(/\bWire\.begin\s*\(\s*([^,)]+),\s*([^,)]+)\s*\)/);
    if (wireM) {
      const sda = resolvePinToken(wireM[1]);
      const scl = resolvePinToken(wireM[2]);
      if (sda) touchPin(sda, lineNum, undefined, "I2C SDA");
      if (scl) touchPin(scl, lineNum, undefined, "I2C SCL");
    }
  });

  const out: PinUsageEntry[] = [];
  for (const [pin, info] of pinMap.entries()) {
    const aliases = Array.from(info.aliases);
    const modes = Array.from(info.modes);
    const conflict = aliases.length > 1;
    let hazard: PinUsageEntry["hazard"] = "none";
    let hazardNote: string | undefined;

    if (isEsp32Classic && info.gpioNum !== null) {
      if (ESP32_FLASH_PINS.has(info.gpioNum)) {
        hazard = "flash-fatal";
        hazardNote = "Internal SPI Flash (fatal boot loop)";
      } else if (
        ESP32_INPUT_ONLY.has(info.gpioNum) &&
        modes.some((m) => m === "OUTPUT" || m === "DOUT" || m === "PWM" || m === "LEDC PWM")
      ) {
        hazard = "input-only";
        hazardNote = "Input-only GPIO (cannot drive OUTPUT)";
      } else if (ESP32_STRAPPING.has(info.gpioNum)) {
        hazard = "strapping";
        hazardNote = info.gpioNum === 12 ? "Boot flash voltage strapping pin" : "Boot strapping pin";
      }
    } else if (isEsp32S3 && info.gpioNum !== null && ESP32S3_STRAPPING.has(info.gpioNum)) {
      hazard = "strapping";
      hazardNote = "ESP32-S3 boot strapping pin";
    }

    out.push({
      pin: info.gpioNum !== null ? `GPIO ${info.gpioNum}` : pin,
      gpioNum: info.gpioNum,
      aliases,
      modes,
      lines: Array.from(info.lines).sort((a, b) => a - b),
      conflict,
      hazard,
      hazardNote,
    });
  }

  return out.sort((a, b) => {
    if (a.gpioNum !== null && b.gpioNum !== null) return a.gpioNum - b.gpioNum;
    return a.pin.localeCompare(b.pin);
  });
}

// ============================================================================
// CODE IDE PRO v2 ENGINES (ANSI Renderer, ESP-IDF Log Level, HEX TX Parser,
// Baud Mismatch Detector, TODO/FIXME Scanner, Sketch Metrics, Bitwise/Register
// Converter, ESP32 Partition Table Analyzer, Multi-File Workspace Search)
// ============================================================================

export interface AnsiSegment {
  text: string;
  color?: string;
  bold?: boolean;
  dim?: boolean;
}

const ANSI_FG_MAP: Record<number, string> = {
  30: "#64748b",
  31: "#fb7185",
  32: "#4ade80",
  33: "#fbbf24",
  34: "#60a5fa",
  35: "#c084fc",
  36: "#22d3ee",
  37: "#e2e8f0",
  90: "#94a3b8",
  91: "#fda4af",
  92: "#86efac",
  93: "#fde68a",
  94: "#93c5fd",
  95: "#d8b4fe",
  96: "#67e8f9",
  97: "#ffffff",
};

/**
 * Parses ANSI SGR escape sequences (\x1b[...m) into safe styled text segments
 * so ESP-IDF, Zephyr, and colored firmware logs render cleanly without raw garbage.
 */
export function parseAnsiSegments(input: string): AnsiSegment[] {
  const segments: AnsiSegment[] = [];
  const re = /\x1b\[([0-9;]*)m/g;
  let lastIdx = 0;
  let color: string | undefined;
  let bold = false;
  let dim = false;
  let m: RegExpExecArray | null;

  while ((m = re.exec(input)) !== null) {
    if (m.index > lastIdx) {
      segments.push({ text: input.slice(lastIdx, m.index), color, bold, dim });
    }
    const codes = (m[1] || "0").split(";").map((c) => parseInt(c, 10) || 0);
    for (const code of codes) {
      if (code === 0) {
        color = undefined;
        bold = false;
        dim = false;
      } else if (code === 1) {
        bold = true;
      } else if (code === 2) {
        dim = true;
      } else if (code === 22) {
        bold = false;
        dim = false;
      } else if (code === 39) {
        color = undefined;
      } else if (ANSI_FG_MAP[code]) {
        color = ANSI_FG_MAP[code];
      }
    }
    lastIdx = re.lastIndex;
  }

  if (lastIdx < input.length) {
    segments.push({ text: input.slice(lastIdx), color, bold, dim });
  }
  return segments;
}

export type FirmwareLogLevel = "err" | "warn" | "info" | "dbg" | "tx" | "sys" | "plain";

/**
 * Classifies serial lines using ESP-IDF (E/W/I/D (ms)), Zephyr (<err>/<wrn>/<inf>/<dbg>),
 * and ASTRO/Arduino markers for per-level filtering and color coding.
 */
export function detectFirmwareLogLevel(rawLine: string): FirmwareLogLevel {
  const clean = rawLine.replace(/\x1b\[[0-9;]*m/g, "").trim();
  if (clean.startsWith(">>>")) return "tx";
  if (clean.startsWith("[ASTRO]") || clean.startsWith("[SERIAL]") || clean.startsWith("[AUTOTUNE]")) return "sys";
  if (
    /^E\s*\(\d+\)/.test(clean) ||
    /^<err>/i.test(clean) ||
    /^\[(?:ERR|ERROR|FATAL|CRIT)\]/i.test(clean) ||
    /guru meditation|brownout|watchdog|canary|panic|loadprohibited|storeprohibited|hardfault/i.test(clean)
  ) {
    return "err";
  }
  if (/^W\s*\(\d+\)/.test(clean) || /^<wrn>/i.test(clean) || /^\[(?:WRN|WARN|WARNING)\]/i.test(clean)) {
    return "warn";
  }
  if (/^D\s*\(\d+\)|^V\s*\(\d+\)/.test(clean) || /^<dbg>/i.test(clean) || /^\[(?:DBG|DEBUG|TRACE)\]/i.test(clean)) {
    return "dbg";
  }
  if (/^I\s*\(\d+\)/.test(clean) || /^<inf>/i.test(clean) || /^\[INFO\]/i.test(clean)) {
    return "info";
  }
  return "plain";
}

/**
 * Parses a space/comma-separated HEX string (e.g. "AA 55 01 0D" or "0xAA, 0x55")
 * into raw byte values for HEX Serial TX mode.
 */
export function parseHexSendInput(input: string): { ok: true; bytes: number[]; hexLabel: string } | { ok: false; error: string } {
  const tokens = input
    .trim()
    .split(/[\s,:-]+/)
    .filter(Boolean);
  if (tokens.length === 0) return { ok: false, error: "Enter at least one hex byte (e.g. AA 55 01)" };
  const bytes: number[] = [];
  for (const tok of tokens) {
    const clean = tok.replace(/^0x/i, "");
    if (!/^[0-9a-fA-F]{1,2}$/.test(clean)) {
      return { ok: false, error: `Invalid hex byte: "${tok}"` };
    }
    bytes.push(parseInt(clean, 16));
  }
  const hexLabel = bytes.map((b) => b.toString(16).toUpperCase().padStart(2, "0")).join(" ");
  return { ok: true, bytes, hexLabel };
}

export interface TodoTagItem {
  tag: "TODO" | "FIXME" | "HACK" | "BUG" | "NOTE";
  line: number;
  text: string;
}

/**
 * Scans C/C++ comments for TODO / FIXME / HACK / BUG / NOTE annotations.
 */
export function extractTodoTags(code: string): TodoTagItem[] {
  const out: TodoTagItem[] = [];
  const lines = code.split(/\r?\n/);
  const re = /(?:\/\/|\/\*|\*)\s*\b(TODO|FIXME|HACK|BUG|NOTE)\b\s*[:\-]?\s*(.+?)(?:\*\/)?$/i;
  lines.forEach((ln, idx) => {
    const m = ln.match(re);
    if (m) {
      out.push({
        tag: m[1].toUpperCase() as TodoTagItem["tag"],
        line: idx + 1,
        text: m[2].trim(),
      });
    }
  });
  return out;
}

/**
 * Detects the active sketch's Serial.begin(baud) rate (ignoring commented lines)
 * to warn when the Serial Monitor baud rate dropdown is mismatched.
 */
export function detectSketchBaudRate(code: string): number | null {
  const lines = code.split(/\r?\n/);
  const state = { inBlock: false };
  for (const raw of lines) {
    const stripped = stripLineCommentsAndStrings(raw, state);
    const m = stripped.match(/\bSerial\.begin\s*\(\s*(\d{4,7})\s*(?:,|\))/);
    if (m) {
      const baud = parseInt(m[1], 10);
      if (Number.isFinite(baud) && baud >= 1200) return baud;
    }
  }
  return null;
}

export interface SketchMetrics {
  totalLines: number;
  codeLines: number;
  bytes: number;
  functions: number;
  includes: number;
  estimatedStaticRamBytes: number;
}

/**
 * Computes live code complexity & estimated static/global RAM footprint for the active sketch.
 */
export function computeSketchMetrics(code: string): SketchMetrics {
  const lines = code.split(/\r?\n/);
  const codeLines = lines.filter((l) => l.trim().length > 0 && !l.trim().startsWith("//")).length;
  const bytes = new TextEncoder().encode(code).length;
  const syms = extractCppSymbols(code);
  const functions = syms.filter((s) => s.kind === "function" || s.kind === "setup" || s.kind === "loop").length;
  const includes = (code.match(/^\s*#\s*include\b/gm) || []).length;

  // Estimate global/static array & primitive allocations
  const typeSize: Record<string, number> = {
    bool: 1,
    char: 1,
    byte: 1,
    uint8_t: 1,
    int8_t: 1,
    short: 2,
    uint16_t: 2,
    int16_t: 2,
    int: 4,
    uint32_t: 4,
    int32_t: 4,
    long: 4,
    float: 4,
    double: 8,
    uint64_t: 8,
    int64_t: 8,
  };
  let estimatedStaticRamBytes = 0;
  let braceDepth = 0;
  const state = { inBlock: false };
  for (const raw of lines) {
    const stripped = stripLineCommentsAndStrings(raw, state);
    if (braceDepth === 0) {
      const arrM = stripped.match(
        /^\s*(?:static\s+|volatile\s+)*(bool|char|byte|uint8_t|int8_t|short|uint16_t|int16_t|int|uint32_t|int32_t|long|float|double|uint64_t|int64_t)\s+[A-Za-z_]\w*\s*\[\s*(\d+)\s*\]/
      );
      if (arrM) {
        estimatedStaticRamBytes += (typeSize[arrM[1]] || 4) * Math.min(1_000_000, parseInt(arrM[2], 10) || 1);
      } else {
        const primM = stripped.match(
          /^\s*(?:static\s+|volatile\s+)*(bool|char|byte|uint8_t|int8_t|short|uint16_t|int16_t|int|uint32_t|int32_t|long|float|double|uint64_t|int64_t)\s+[A-Za-z_]\w*\s*(?:=|;)/
        );
        if (primM && !/\bconst(?:expr)?\b/.test(stripped)) {
          estimatedStaticRamBytes += typeSize[primM[1]] || 4;
        }
      }
    }
    for (let i = 0; i < stripped.length; i++) {
      if (stripped[i] === "{") braceDepth++;
      else if (stripped[i] === "}") braceDepth = Math.max(0, braceDepth - 1);
    }
  }

  return { totalLines: lines.length, codeLines, bytes, functions, includes, estimatedStaticRamBytes };
}

export interface ConvertedNumber {
  ok: true;
  unsigned32: number;
  signed32: number;
  hex: string;
  bin: string;
  oct: string;
  ascii: string;
  activeBits: number[];
}

/**
 * Live Embedded Bitwise & Number Converter supporting hex (0x...), binary (0b...),
 * decimal, and bit-shift expressions (e.g. "1 << 5" or "(1 << 3) | (1 << 7)").
 */
export function convertNumberRepresentations(rawInput: string): ConvertedNumber | { ok: false; error: string } {
  const expr = rawInput.trim();
  if (!expr) return { ok: false, error: "Enter a number or bitmask (e.g. 0x1F, 0b1010, 1<<5)" };

  let value: number | null = null;
  if (/^0x[0-9a-fA-F_]+$/i.test(expr)) {
    value = parseInt(expr.replace(/_/g, ""), 16);
  } else if (/^0b[01_]+$/i.test(expr)) {
    value = parseInt(expr.slice(2).replace(/_/g, ""), 2);
  } else if (/^-?\d+$/.test(expr)) {
    value = parseInt(expr, 10);
  } else if (/^[0-9a-fA-FxXbB\s<>|&^~()+-]+$/.test(expr)) {
    // Safe restricted bitwise expression evaluator (only literals & bitwise operators)
    const normalized = expr.replace(/0b([01]+)/gi, (_, bits) => String(parseInt(bits, 2)));
    try {
      const fn = new Function(`"use strict"; return (${normalized});`);
      const res = fn();
      if (typeof res === "number" && Number.isFinite(res)) value = Math.trunc(res);
    } catch {
      return { ok: false, error: "Invalid bitwise expression" };
    }
  } else {
    return { ok: false, error: "Unsupported format (use 0x.., 0b.., dec, or 1<<n)" };
  }

  if (value === null || !Number.isFinite(value)) {
    return { ok: false, error: "Could not parse number" };
  }

  const unsigned32 = value >>> 0;
  const signed32 = value | 0;
  const hex = `0x${unsigned32.toString(16).toUpperCase()}`;
  const rawBin = unsigned32.toString(2);
  const padLen = rawBin.length <= 8 ? 8 : rawBin.length <= 16 ? 16 : 32;
  const binGrouped = rawBin.padStart(padLen, "0").replace(/(.{4})(?=.)/g, "$1_");
  const oct = `0o${unsigned32.toString(8)}`;
  const ascii = unsigned32 >= 32 && unsigned32 <= 126 ? `'${String.fromCharCode(unsigned32)}'` : "non-printable";
  const activeBits: number[] = [];
  for (let b = 0; b < 32; b++) {
    if ((unsigned32 & (1 << b)) !== 0) activeBits.push(b);
  }

  return { ok: true, unsigned32, signed32, hex, bin: `0b${binGrouped}`, oct, ascii, activeBits };
}

export interface Esp32PartitionEntry {
  name: string;
  type: "app" | "data";
  sizeKb: number;
  color: string;
}

export interface Esp32PartitionScheme {
  id: string;
  label: string;
  flashMb: number;
  appSlotKb: number;
  otaSupported: boolean;
  partitions: Esp32PartitionEntry[];
}

export const ESP32_PARTITION_SCHEMES: Esp32PartitionScheme[] = [
  {
    id: "default_4mb",
    label: "Default 4MB (2x 1.25MB OTA + SPIFFS)",
    flashMb: 4,
    appSlotKb: 1280,
    otaSupported: true,
    partitions: [
      { name: "nvs", type: "data", sizeKb: 20, color: "#64748b" },
      { name: "otadata", type: "data", sizeKb: 8, color: "#94a3b8" },
      { name: "app0", type: "app", sizeKb: 1280, color: "#3b82f6" },
      { name: "app1 (OTA)", type: "app", sizeKb: 1280, color: "#0ea5e9" },
      { name: "spiffs", type: "data", sizeKb: 1408, color: "#22c55e" },
    ],
  },
  {
    id: "huge_app_4mb",
    label: "Huge APP 4MB (3MB No-OTA + 1MB SPIFFS)",
    flashMb: 4,
    appSlotKb: 3072,
    otaSupported: false,
    partitions: [
      { name: "nvs", type: "data", sizeKb: 20, color: "#64748b" },
      { name: "app0 (Huge)", type: "app", sizeKb: 3072, color: "#3b82f6" },
      { name: "spiffs", type: "data", sizeKb: 896, color: "#22c55e" },
    ],
  },
  {
    id: "min_spiffs_4mb",
    label: "Minimal SPIFFS 4MB (2x 1.9MB OTA)",
    flashMb: 4,
    appSlotKb: 1920,
    otaSupported: true,
    partitions: [
      { name: "nvs", type: "data", sizeKb: 20, color: "#64748b" },
      { name: "app0", type: "app", sizeKb: 1920, color: "#3b82f6" },
      { name: "app1 (OTA)", type: "app", sizeKb: 1920, color: "#0ea5e9" },
      { name: "spiffs", type: "data", sizeKb: 192, color: "#22c55e" },
    ],
  },
  {
    id: "default_8mb",
    label: "8MB Flash (2x 3.25MB OTA + 1.4MB LittleFS)",
    flashMb: 8,
    appSlotKb: 3328,
    otaSupported: true,
    partitions: [
      { name: "nvs", type: "data", sizeKb: 32, color: "#64748b" },
      { name: "app0", type: "app", sizeKb: 3328, color: "#3b82f6" },
      { name: "app1 (OTA)", type: "app", sizeKb: 3328, color: "#0ea5e9" },
      { name: "littlefs", type: "data", sizeKb: 1472, color: "#22c55e" },
    ],
  },
];

export function evaluatePartitionFit(schemeId: string, binaryBytes: number) {
  const scheme = ESP32_PARTITION_SCHEMES.find((s) => s.id === schemeId) || ESP32_PARTITION_SCHEMES[0];
  const slotBytes = scheme.appSlotKb * 1024;
  const pct = slotBytes > 0 ? (binaryBytes / slotBytes) * 100 : 0;
  const freeKb = Math.max(0, (slotBytes - binaryBytes) / 1024);
  return {
    scheme,
    fits: binaryBytes <= slotBytes,
    usagePct: Math.round(pct * 10) / 10,
    freeKb: Math.round(freeKb * 10) / 10,
  };
}

export interface WorkspaceSearchMatch {
  path: string;
  line: number;
  preview: string;
}

/**
 * Searches across multiple workspace files (plain text or regex) for Ctrl+Shift+F global search.
 */
export function searchAcrossFiles(
  files: { path: string; content: string }[],
  query: string,
  opts: { caseSensitive?: boolean; regexp?: boolean; maxResults?: number } = {}
): WorkspaceSearchMatch[] {
  const q = query.trim();
  if (!q) return [];
  const maxResults = opts.maxResults ?? 120;
  let re: RegExp;
  try {
    re = opts.regexp
      ? new RegExp(q, opts.caseSensitive ? "" : "i")
      : new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), opts.caseSensitive ? "" : "i");
  } catch {
    return [];
  }

  const out: WorkspaceSearchMatch[] = [];
  for (const f of files) {
    const lines = f.content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (re.test(lines[i])) {
        out.push({ path: f.path, line: i + 1, preview: lines[i].trim().slice(0, 120) });
        if (out.length >= maxResults) return out;
      }
    }
  }
  return out;
}

