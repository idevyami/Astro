export interface ApprovalSpec {
  operation: string;
  target: string;
  params: Record<string, unknown>;
}

export interface ApprovalGrant {
  approval_id: string;
  token: string;
  operation: string;
  target: string;
  expires_in_ms: number;
}

export const AUTH_TOKEN_STORAGE_KEY = "astro_auth_token";

/** Extracts a one-time `?token=` from the URL and returns the cleaned query string. */
export function extractTokenFromUrl(search: string): { token: string | null; cleanSearch: string } {
  if (!search) return { token: null, cleanSearch: "" };
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const token = params.get("token");
  if (!token) return { token: null, cleanSearch: search };
  params.delete("token");
  const rest = params.toString();
  return { token, cleanSearch: rest ? `?${rest}` : "" };
}

export function buildApprovalRequest(
  operation: string,
  target: string,
  params: Record<string, unknown> = {},
): ApprovalSpec {
  return { operation, target, params };
}

export function getStoredAuthToken(): string | null {
  try {
    return sessionStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function storeAuthToken(token: string): void {
  try {
    sessionStorage.setItem(AUTH_TOKEN_STORAGE_KEY, token);
  } catch {
    /* storage unavailable */
  }
}

export function authHeaders(token: string | null): Record<string, string> {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export function appendTokenToWsUrl(url: string, token: string | null): string {
  if (!token) return url;
  const sep = url.includes("?") ? "&" : "?";
  return `${url}${sep}token=${encodeURIComponent(token)}`;
}

export async function readApiError(
  res: Pick<Response, "status" | "statusText" | "text">,
): Promise<string> {
  let raw = "";
  try {
    raw = await res.text();
  } catch {
    /* ignore */
  }
  if (raw.trim()) {
    try {
      const obj = JSON.parse(raw);
      if (obj && typeof obj === "object") {
        const record = obj as Record<string, unknown>;
        const msg =
          typeof record.message === "string" && record.message.trim()
            ? record.message
            : typeof record.error === "string" && record.error.trim()
              ? record.error
              : "";
        if (msg) return msg;
      }
    } catch {
      /* not JSON */
    }
    return raw.trim().slice(0, 300);
  }
  return `HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ""}`;
}

export async function requestApproval(spec: ApprovalSpec): Promise<string> {
  const res = await fetch("/api/approvals", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(spec),
  });
  if (!res.ok) {
    throw new Error(await readApiError(res));
  }
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    throw new Error("Invalid approval response from server.");
  }
  const token =
    data && typeof data === "object" && typeof (data as Record<string, unknown>).token === "string"
      ? ((data as Record<string, unknown>).token as string)
      : "";
  if (!token) throw new Error("Server did not return an approval token.");
  return token;
}

export async function approvedFetch(
  input: RequestInfo | URL,
  init: RequestInit,
  spec: ApprovalSpec,
): Promise<Response> {
  const token = await requestApproval(spec);
  const headers = new Headers(init.headers);
  headers.set("X-Astro-Approval", token);
  return fetch(input, { ...init, headers });
}
