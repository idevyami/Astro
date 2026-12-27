export interface BuildMemoryUsage {
  flash_used: number;
  flash_max: number;
  flash_pct: number;
  ram_used: number;
  ram_max: number;
  ram_pct: number;
}

export interface BuildResultPayload {
  success: boolean;
  toolchain_found: boolean;
  command: string;
  stdout: string;
  stderr: string;
  duration_ms: number;
  error_kind?: string;
  memory?: BuildMemoryUsage;
}

export interface ResponseLike {
  ok: boolean;
  status: number;
  statusText?: string;
  text: () => Promise<string>;
}

export interface ParsedBuildResponse {
  ok: boolean;
  status: number;
  conflict: boolean;
  message: string;
  result: BuildResultPayload;
}

export const BUILD_CONFLICT_MESSAGE =
  "عملیات بیلد/فلش دیگری در حال اجراست (409 Conflict). لطفاً تا پایان عملیات قبلی صبر کنید.";

export function escapeHtml(input: unknown): string {
  return String(input ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function safeFixed(val: number, digits: number, fallback = "0.00"): string {
  return Number.isFinite(val) ? val.toFixed(digits) : fallback;
}

export function computeReconnectDelayMs(
  attempt: number,
  baseMs = 1000,
  maxMs = 15_000,
  jitterFactor = 0.2,
  rand: () => number = Math.random
): number {
  const safeAttempt = Math.max(0, Math.min(20, Math.floor(Number.isFinite(attempt) ? attempt : 0)));
  const exp = Math.min(maxMs, baseMs * Math.pow(2, safeAttempt));
  const jitter = exp * Math.max(0, Math.min(0.5, jitterFactor)) * rand();
  return Math.round(exp + jitter);
}

export function isCancelledBuildResult(result: { error_kind?: string } | null | undefined): boolean {
  return result?.error_kind === "cancelled";
}

export async function parseBuildResponse(res: ResponseLike): Promise<ParsedBuildResponse> {
  const raw = await res.text().catch(() => "");
  let parsed: (Partial<BuildResultPayload> & { error?: string; message?: string }) | null = null;
  if (raw.trim().length > 0) {
    try {
      const obj = JSON.parse(raw);
      if (obj && typeof obj === "object") {
        parsed = obj as Partial<BuildResultPayload> & { error?: string; message?: string };
      }
    } catch {
      parsed = null;
    }
  }

  if (res.status === 409) {
    const stderr =
      (parsed && typeof parsed.stderr === "string" && parsed.stderr.trim()) ||
      BUILD_CONFLICT_MESSAGE;
    return {
      ok: false,
      status: 409,
      conflict: true,
      message: BUILD_CONFLICT_MESSAGE,
      result: {
        success: false,
        toolchain_found: parsed?.toolchain_found ?? true,
        command: typeof parsed?.command === "string" ? parsed.command : "",
        stdout: typeof parsed?.stdout === "string" ? parsed.stdout : "",
        stderr,
        duration_ms: typeof parsed?.duration_ms === "number" ? parsed.duration_ms : 0,
        error_kind: parsed?.error_kind,
        memory: parsed?.memory,
      },
    };
  }

  if (!res.ok) {
    const detail =
      (parsed && typeof parsed.stderr === "string" && parsed.stderr.trim()) ||
      (parsed && typeof parsed.message === "string" && parsed.message.trim()) ||
      (parsed && typeof parsed.error === "string" && parsed.error.trim()) ||
      raw.trim().slice(0, 300) ||
      `HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ""}`;
    return {
      ok: false,
      status: res.status,
      conflict: false,
      message: detail,
      result: {
        success: false,
        toolchain_found: parsed?.toolchain_found ?? true,
        command: typeof parsed?.command === "string" ? parsed.command : "",
        stdout: typeof parsed?.stdout === "string" ? parsed.stdout : "",
        stderr: detail,
        duration_ms: typeof parsed?.duration_ms === "number" ? parsed.duration_ms : 0,
        error_kind: parsed?.error_kind,
        memory: parsed?.memory,
      },
    };
  }

  if (!parsed || typeof parsed.success !== "boolean") {
    const msg = `Invalid JSON response from server (HTTP ${res.status}).`;
    return {
      ok: false,
      status: res.status,
      conflict: false,
      message: msg,
      result: {
        success: false,
        toolchain_found: true,
        command: "",
        stdout: "",
        stderr: msg,
        duration_ms: 0,
      },
    };
  }

  const result: BuildResultPayload = {
    success: parsed.success,
    toolchain_found: parsed.toolchain_found ?? true,
    command: typeof parsed.command === "string" ? parsed.command : "",
    stdout: typeof parsed.stdout === "string" ? parsed.stdout : "",
    stderr: typeof parsed.stderr === "string" ? parsed.stderr : "",
    duration_ms: typeof parsed.duration_ms === "number" ? parsed.duration_ms : 0,
    error_kind: typeof parsed.error_kind === "string" ? parsed.error_kind : undefined,
    memory: parsed.memory,
  };
  return {
    ok: result.success,
    status: res.status,
    conflict: false,
    message: result.success ? "OK" : result.stderr || "Operation failed",
    result,
  };
}
