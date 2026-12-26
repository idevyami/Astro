# Deployment Security Decisions

This document records the deployment-security decisions for ASTRO v1.0.0. The
recommendations are based on ASTRO's actual architecture: a single-user,
local-first desktop IDE with an embedded Axum HTTP/WebSocket server, optional
LAN binding, bearer-token authentication, and in-memory single-use approval
grants.

## 1. TLS Termination

### Recommendation

- **Local desktop (default):** Keep plain HTTP/WebSocket bound to `127.0.0.1`.
  Do not add native TLS to the desktop binary.
- **Remote or LAN deployment:** Terminate TLS at a reverse proxy (Caddy, Nginx,
  Traefik, or an organization gateway) and forward to ASTRO over a private
  interface with `--auth-token` (or over loopback for localhost-only access).
  Do not expose plain HTTP beyond a trusted network. ASTRO v1.0.0 supports
  non-local deployment only behind a reverse proxy on a private network; direct
  public exposure of the ASTRO port is not recommended.
- **Native TLS:** Not recommended for v1.0.0. It would add certificate
  management, renewal, and key-storage complexity to a local desktop tool
  without improving the default loopback threat model.

### Rationale

ASTRO's default loopback binding plus `Host` allowlist already prevents
network exposure and DNS rebinding. When an operator deliberately binds to a
non-loopback address, ASTRO requires a bearer token, but it does not provide
confidentiality on the wire. A reverse proxy is the smallest secure solution:
it provides TLS, optional client/IP restrictions, request-size limits, and
centralized access logs without changing the application's trust model.

### Reverse Proxy Notes

- Forward `Host`, `Origin`, and `Sec-Fetch-Site` headers unchanged so ASTRO's
  same-origin checks continue to work.
- **Loopback Host allowlist:** A loopback-bound ASTRO only accepts `Host`
  values `localhost`, `127.0.0.1`, `::1`, or the bound IP. If the public
  hostname is `astro.example`, proxying to `127.0.0.1` with `Host:
  astro.example` is rejected with HTTP 403 `invalid_host`. For a public
  hostname, bind ASTRO to a private interface with `--host <private-ip>
  --auth-token <token>` and firewall the port to the proxy only; non-loopback
  binds skip the loopback Host allowlist and still enforce same-origin
  `Origin`/`Host` checks. Do not rewrite `Host` to `127.0.0.1`, because the
  browser's `Origin` would no longer match.
- For same-host localhost-only access, proxy to `http://127.0.0.1:7331` and
  keep `Host: 127.0.0.1:7331` (or `localhost:7331`).
- Preserve WebSocket upgrade headers for `/ws` and `/ws/console`.
- Set `client_max_body_size 4m` (matching ASTRO's request-body cap) or lower.
- Do not log query strings containing `?token=`; prefer the `Authorization:
  Bearer` header for API clients.
- A configurable trusted-host allowlist for loopback-bound public hostnames is
  not implemented in v1.0.0; use the private-interface topology above.

### Forwarded Headers and Proxy Trust

- ASTRO does **not** trust `X-Forwarded-For`, `X-Forwarded-Proto`,
  `X-Forwarded-Host`, `Forwarded`, or similar headers for authentication, Host
  allowlisting, or authorization. It uses the request `Host`, `Origin`, and
  `Sec-Fetch-Site` headers directly.
- The reverse proxy must strip any client-supplied forwarded headers and set
  its own; rate limits and access logs should use the proxy-observed client
  address, not an untrusted header value.
- Preserve `Host`, `Origin`, and `Sec-Fetch-Site` unchanged. Do not rewrite
  `Host` to `127.0.0.1` for a public hostname; use the private-interface bind
  topology described above.
- The proxy owns certificate issuance, renewal, and private-key storage. Use
  TLS 1.2 or newer, enable HSTS at the proxy, and keep the ASTRO port firewalled
  to the proxy only.
- Preserve WebSocket `Upgrade`/`Connection` headers for `/ws` and `/ws/console`.
  Set proxy read/idle timeouts long enough for the console stream, and do not
  buffer WebSocket frames.
- Do not inject or strip `Authorization` at the proxy; ASTRO must enforce the
  bearer token on every `/api/*` and `/ws*` request. Prefer the
  `Authorization: Bearer` header for API clients and redact `?token=` query
  strings from proxy access logs.

## 2. Rate Limiting

### Recommendation

- **Local desktop (default):** Do not add global in-app rate limiting. Local
  interactive use (rapid saves, serial sends, PID tuning, repeated compiles)
  must not be throttled by arbitrary limits.
- **Remote or LAN deployment:** Apply rate limits at the reverse proxy or
  gateway, where client identity and connection state are available. Suggested
  starting limits for a single-user remote deployment:
  - `/api/approvals`: 60 requests/minute per client.
  - `/api/ai/chat`: 30 requests/minute per client (provider costs and latency).
  - `/api/compile`, `/api/upload`, `/api/upload-ota`: 10 requests/minute per
    client (expensive and serialized by the build lock).
  - `/api/libs/install*`, `/api/toolchain/install-core`: 10 requests/minute per
    client.
  - `/api/serial/send`, `/api/connect`: 60 requests/minute per client.
  - WebSocket connections: 5 concurrent connections per client.
  - MCP operations: the MCP server is stdio-only and not reachable over HTTP;
    protect it with the OS user boundary and process permissions. If a future
    HTTP MCP transport is added, apply the compile/upload limits above.
- **In-app limiting:** Not implemented in v1.0.0. If ASTRO later adds a
  first-class multi-user remote mode, add per-identity limits for
  `/api/approvals`, `/api/ai/chat`, and expensive toolchain endpoints, plus
  bounded queues and audit logging.

### Rationale

ASTRO is single-user and serializes builds/flashes with an exclusive build
lock. The main remote risks are credential guessing, provider-cost abuse via AI
chat, and resource exhaustion through repeated compiles/installs. A reverse
proxy can enforce these limits without breaking local desktop workflows. The
approval endpoint is cheap and single-use; limiting it mainly protects against
token-table churn (the manager already caps pending grants at 256).

## 3. Persistent Approval Storage

### Recommendation

- **Keep approvals in memory and short-lived for v1.0.0.** Do not add a
  database or persistent approval subsystem now.
- **Do not persist grants across restarts.** A restart invalidates pending
  grants; clients must request a new grant. This is the safer default for a
  local desktop tool.
- **Revisit only for a remote multi-user deployment.** If ASTRO later supports
  multiple remote users or long-running background jobs, introduce a
  server-side identity/session layer first, then store approvals with:
  - hashed single-use tokens (never plaintext),
  - operation, target, and canonical parameter digest binding,
  - short TTL and explicit revocation,
  - user identity and audit history,
  - replay protection and concurrency controls.

### Rationale

Current approvals are a human-in-the-loop guard against accidental or
AI-initiated mutations, not a durable authorization system. They are
single-use, bound to operation/target/parameters, expire after 120 seconds, and
are capped at 256 pending entries. Persisting them would add replay and
credential-storage risk without a current consumer: the local UI requests a
fresh grant immediately before each mutating action, and remote clients can do
the same. A database-backed approval system is only justified when ASTRO has
persistent user identities, background jobs that outlive a session, or
multi-client remote deployments.

| Scenario | Local desktop | Remote/LAN |
| :--- | :--- | :--- |
| Application restart | Pending grants are lost; request a new grant. | Same; a restart invalidates all pending grants. |
| Background tasks | No background job outlives the process; grants are requested immediately before the action. | Same; long-running jobs would need a durable job/identity model first. |
| Multiple clients | All clients share the in-memory store; a bearer grant can be consumed by any client that possesses the token. There is no per-client identity isolation. | Same; use proxy authentication/identity if clients must be isolated. |
| Remote sessions | Same process and store; no cross-node sharing. | Same; do not load-balance across multiple ASTRO processes without sticky sessions or a shared store. |
| Revocation | No explicit revoke endpoint; grants are single-use with a 120 s TTL, and a restart clears all pending grants. | Same; the proxy can also cut off a client's access. |
| Audit history | No persistent approval audit log; only runtime tracing. | Add proxy access logs; revisit durable audit storage for multi-user mode. |

## Summary Table

| Topic | Local desktop | Remote/LAN | v1.0.0 action |
| :--- | :--- | :--- | :--- |
| TLS | Loopback HTTP | Reverse-proxy TLS | Documented; no native TLS |
| Rate limiting | None | Reverse-proxy limits | Documented; no in-app limiter |
| Approvals | In-memory, 120 s, single-use | In-memory + proxy auth; revisit for multi-user | Keep in-memory; no persistence |
