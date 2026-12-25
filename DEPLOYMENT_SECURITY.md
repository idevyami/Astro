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
  Do not expose plain HTTP beyond a trusted network.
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

## Summary Table

| Topic | Local desktop | Remote/LAN | v1.0.0 action |
| :--- | :--- | :--- | :--- |
| TLS | Loopback HTTP | Reverse-proxy TLS | Documented; no native TLS |
| Rate limiting | None | Reverse-proxy limits | Documented; no in-app limiter |
| Approvals | In-memory, 120 s, single-use | In-memory + proxy auth; revisit for multi-user | Keep in-memory; no persistence |
