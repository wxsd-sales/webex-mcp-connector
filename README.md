# Webex Meetings MCP Bridge

An OAuth 2.0 front-end for the official
[Webex Meetings MCP server](https://developer.webex.com/create/docs/meetings-mcp-server).

The upstream Webex Meetings MCP server requires every request to carry an
`Authorization: Bearer <webex-oauth-token>` header. Some MCP clients
(notably **Webex AI Agent Studio**, but also custom agents) cannot mint that
token themselves. This bridge sits in the middle: it owns the OAuth flow,
caches the access/refresh tokens on disk, and forwards every MCP call to the
upstream server with a fresh bearer token.

```
┌──────────────────────────┐
│ MCP client               │   no built-in Webex OAuth support
│ (AI Agent Studio,        │
│  MCP Inspector, custom)  │
└────────────┬─────────────┘
             │  Streamable HTTP (MCP)
             ▼
┌──────────────────────────┐
│ This bridge (port 3000)  │
│  - drives Webex OAuth    │
│  - persists refresh token│
│  - injects Bearer token  │
│  - forwards Input/Output │
│    schemas verbatim      │
└────────────┬─────────────┘
             │  Streamable HTTP + Authorization: Bearer ...
             ▼
┌──────────────────────────────────────────────┐
│ https://mcp.webexapis.com/mcp/webex-meeting │
│ (official Webex Meetings MCP server)         │
└──────────────────────────────────────────────┘
```

The bridge exposes **only** the upstream Meetings tools, with a `meetings_`
prefix. Today the upstream surface is 8 tools:

| Bridge tool name | Upstream | Purpose |
|---|---|---|
| `meetings_webex-list-meetings` | `webex-list-meetings` | List/search meetings (filters by date, topic, state, type). |
| `meetings_webex-create-meeting` | `webex-create-meeting` | Create a meeting with title/time/duration/invitees/recurrence/password. |
| `meetings_webex-update-meeting` | `webex-update-meeting` | Update meeting properties; manage invitees. |
| `meetings_webex-delete-meeting` | `webex-delete-meeting` | Delete a scheduled meeting. |
| `meetings_webex-get-meeting-status` | `webex-get-meeting-status` | Meeting details + optional live participant list. |
| `meetings_webex-get-meeting-summary` | `webex-get-meeting-summary` | AI-generated summary + action items (requires Webex AI Assistant). |
| `meetings_webex-list-recordings` | `webex-list-recordings` | Recording metadata + playback URLs. |
| `meetings_webex-list-transcripts` | `webex-list-transcripts` | Transcript metadata + optional download. |

Each tool's full `inputSchema` *and* `outputSchema` is preserved verbatim
from the upstream — so MCP clients (e.g. MCP Inspector) can validate
inputs and parse `structuredContent` exactly as documented by Webex.

---

## Prerequisites

| Requirement | Why |
|---|---|
| Node.js **20.6 or newer** | The bridge uses `node --import tsx --test` for tests and modern ESM. |
| A **Webex Integration** at <https://developer.webex.com/my-apps> | Provides `Client ID` and `Client Secret`. |
| **Admin enablement** in Webex Control Hub | The Webex Meetings MCP server must be enabled by your org's admin (per the [official docs](https://developer.webex.com/create/docs/meetings-mcp-server#prerequisites)). Without this, OAuth succeeds but `tools/list` returns nothing. |
| **`cloudflared`** *(optional)* | Required only if you want to expose the bridge to a remote MCP client like AI Agent Studio. |

---

## 1. Clone and install

```bash
git clone <this-repo-url> webex-meetings-mcp-bridge
cd webex-meetings-mcp-bridge
npm install
npm run build
```

---

## 2. Register a Webex Integration

1. Go to <https://developer.webex.com/my-apps> → **Create a New App** → **Integration**.
2. Fill in the basic details (name, description, icon).
3. **Redirect URI**: enter exactly `http://localhost:3000/oauth/callback`
   (you can add the Cloudflare URL later — see Section 7).
4. **Scopes**: tick **all seven** of these. They are the exact set required by
   the [Meetings MCP server](https://developer.webex.com/create/docs/meetings-mcp-server#scopes):

   ```
   spark:mcp
   meeting:schedules_read
   meeting:schedules_write
   meeting:participants_read
   meeting:summaries_read
   meeting:recordings_read
   meeting:transcripts_read
   ```

   > `spark:mcp` is the one most often missed. Without it, OAuth succeeds
   > but the upstream MCP server rejects you with 401 and the bridge sees
   > zero tools.

5. Click **Save**, then copy the **Client ID** and **Client Secret** —
   you'll paste them into `.env` in the next step.

---

## 3. Configure `.env`

```bash
cp .env.example .env
```

Open `.env` and fill in:

```ini
BRIDGE_PORT=3000
TRANSPORT=http

WEBEX_CLIENT_ID=<paste from step 2>
WEBEX_CLIENT_SECRET=<paste from step 2>

# For local-only setup. If you'll be running OAuth through Cloudflare,
# put your tunnel URL here instead. Must match the redirect URI registered
# in step 2 exactly.
WEBEX_REDIRECT_URI=http://localhost:3000/oauth/callback

# Exact official scope string. Do not deviate.
WEBEX_SCOPES=spark:mcp meeting:schedules_read meeting:schedules_write meeting:participants_read meeting:summaries_read meeting:recordings_read meeting:transcripts_read

WEBEX_MEETINGS_MCP_URL=https://mcp.webexapis.com/mcp/webex-meeting

MEETINGS_TOOL_PREFIX=meetings_
TOKEN_STORE_PATH=./.tokens/webex-oauth.json
```

> `.env` and `.tokens/` are both in `.gitignore`. **Never commit them.**

---

## 4. Start the bridge

```bash
npm start
```

You'll see:

```
[Bridge] Configured. mode=http port=3000 upstream=https://mcp.webexapis.com/mcp/webex-meeting prefix=meetings_
[Bridge] HTTP listening on http://localhost:3000
  health      : http://localhost:3000/health
  mcp         : http://localhost:3000/mcp
  auth-start  : http://localhost:3000/auth/start
  auth-status : http://localhost:3000/auth/status
```

Quick sanity check:

```bash
curl http://localhost:3000/health
```

```json
{"status":"ok","authenticated":false,"meetingTools":"unknown",...}
```

That's expected — you haven't authenticated yet.

---

## 5. Authenticate once (browser-based)

> **The bridge never asks for or stores your Webex password.** OAuth happens
> entirely in your browser at `webexapis.com`. The bridge only ever sees
> the authorization code that Webex hands back, which it exchanges for
> access/refresh tokens.

In your browser, open:

```
http://localhost:3000/auth/start
```

(Or run `npm run auth` to launch the URL automatically.)

You'll be redirected to Webex sign-in. After you complete it and approve
the scopes, Webex sends you to `/oauth/callback`. The bridge exchanges the
code, persists the tokens to `.tokens/webex-oauth.json` (mode `0600`), and
shows a **"Webex authentication complete"** page.

Verify:

```bash
curl http://localhost:3000/auth/status
```

Expected:

```json
{
  "authenticated": true,
  "access_token_expires_at": "2026-05-16T...",
  "refresh_token_expires_at": "2026-07-30T...",
  "scope": "spark:mcp meeting:schedules_read ..."
}
```

```bash
curl http://localhost:3000/health
```

Expected:

```json
{"status":"ok","authenticated":true,"meetingTools":8,...}
```

If `meetingTools` is anything other than `8`, jump to
[Troubleshooting](#troubleshooting).

---

## 6. Try the tools

### Option A — MCP Inspector (most visual)

1. Run MCP Inspector (`npx @modelcontextprotocol/inspector` or your usual
   path).
2. Add a new server:
   - Transport: **Streamable HTTP**
   - URL: `http://localhost:3000/mcp`
3. Click **Connect** → **Tools** tab.
4. You should see **8 tools**, all prefixed `meetings_webex-*`. Click any
   tool — the right-hand pane shows both `Input Schema` and `Output Schema`.
5. Try `meetings_webex-list-meetings` with arguments `{ "max": 10 }`.
   The result panel will show the validated `structuredContent`:

   ```json
   {
     "data": {
       "count": 1,
       "meetings": [
         { "id": "...", "title": "...", "start": "...", "end": "...", "webLink": "...", ... }
       ]
     },
     "success": true
   }
   ```

### Option B — Built-in scripts (no UI needed)

Two scripts in `scripts/` exercise the bridge end-to-end:

```bash
# Just dump tool descriptors (verifies outputSchema is forwarded):
node scripts/dump-tools.mjs http://localhost:3000/mcp

# Full CRUD round-trip: list → create → list → get → delete:
node scripts/e2e-meetings.mjs http://localhost:3000/mcp
```

Sample output of the e2e run (real values from a real account):

```
1. meetings_webex-list-meetings — BEFORE create     →  count: 1
2. meetings_webex-create-meeting                     →  isError: false, id: 2e0e5ef8...
3. meetings_webex-list-meetings — AFTER create      →  count: 2
4. meetings_webex-get-meeting-status                 →  isError: false (full details + participants)
5. meetings_webex-delete-meeting (cleanup)           →  success: true
```

---

## 7. Expose the bridge over Cloudflare *(only if you need a remote client)*

Skip this section if MCP Inspector on the same machine is enough.

### Quick (anonymous, ephemeral) tunnel

```bash
# Linux/macOS
./scripts/cloudflare-quick-tunnel.sh

# Windows PowerShell
./scripts/cloudflare-quick-tunnel.ps1
```

`cloudflared` prints a public URL like
`https://random-words-1234.trycloudflare.com`. Use that URL's `/mcp`
suffix from any remote MCP client.

> The hostname **changes every run.** If you also want OAuth callbacks to
> come back through the tunnel (rather than `localhost`), use a **named**
> tunnel below — quick tunnels are not stable enough for that.

### Named (stable subdomain) tunnel

See [`scripts/cloudflare-named-tunnel.md`](scripts/cloudflare-named-tunnel.md).
Requires a Cloudflare-hosted domain. The DNS routing step is intentionally
left manual.

If you switch to a named tunnel and want OAuth-via-tunnel:
1. Set `WEBEX_REDIRECT_URI=https://<your-host>/oauth/callback` in `.env`.
2. Add the same URL as a **Redirect URI** in your Webex Integration.
3. Restart the bridge and re-run `/auth/start`.

---

## 8. Add the bridge to Webex AI Agent Studio

1. Make sure the bridge is running and authenticated (`/health` shows
   `meetingTools: 8`).
2. Make sure your Cloudflare tunnel is running (Section 7).
3. In AI Agent Studio, add a new MCP server:
   - **URL**: `https://<your-cloudflare-host>/mcp`
   - **Auth**: none (the bridge handles Webex OAuth on its end).
4. Save and refresh. The 8 `meetings_webex-*` tools should appear in the
   tool catalog.
5. Test by asking your agent something like
   *"List my upcoming Webex meetings."*

---

## HTTP endpoints reference

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/health` | bridge status, tool count, auth flag (no token values) |
| `GET` | `/auth/start` | redirect to Webex authorize page |
| `GET` | `/oauth/callback` | OAuth landing; exchanges code for tokens |
| `GET` | `/auth/status` | structured auth state (no token values) |
| `POST` | `/mcp` | MCP Streamable HTTP endpoint |
| `DELETE` | `/mcp` | terminate an MCP session |

---

## Project layout

```
src/
  index.ts                       Express + MCP orchestrator
  oauth/
    token-store.ts               JSON file persistence (mode 0600)
    token-manager.ts             Refresh + rotation, never logs tokens
    oauth-router.ts              /auth/start, /oauth/callback, /auth/status
  meetings/
    meetings-mcp-client.ts       Streamable HTTP client w/ Bearer + 401 retry
tests/
  token-manager.test.ts          Refresh, rotation, redaction
  meetings-client.test.ts        Prefixing, 401 retry, no-loop guard
  meetings-tools.test.ts         MCP server registers proxied tools, discovery handlers wired
  oauth-router.test.ts           Authorize redirect, state validation, no leak
scripts/
  cloudflare-quick-tunnel.{sh,ps1}
  cloudflare-named-tunnel.md
  dump-tools.mjs                 Print all tool descriptors
  e2e-meetings.mjs               Full list/create/get/delete round-trip
  probe-mcp-methods.mjs          Verify all standard MCP methods respond
  probe-upstream.mjs             Bypass the bridge, hit the upstream directly
```

---

## Development

```bash
npm run typecheck    # tsc --noEmit
npm run lint         # currently aliased to typecheck
npm test             # node:test on the tests/ folder (16 tests)
npm run build        # tsc -> dist/
npm run dev          # tsc --watch
npm run auth         # opens /auth/start in your browser
npm run tunnel:quick # cloudflared tunnel --url http://localhost:3000
```

---

## Security notes

- The bridge never asks for or stores a Webex password.
- Token files are written with mode `0600` and live under `.tokens/`
  (gitignored). They contain `access_token`, `refresh_token`, `expires_at`,
  `refresh_token_expires_at`, and `scope` only.
- Refresh tokens are **rotated**: every refresh persists the new pair before
  the next request runs.
- Token values are never logged and never returned by `/auth/status` or
  `/health`. Token-endpoint errors are sanitized so request bodies are not
  echoed.
- Upstream 401s trigger **at most one** refresh + retry per call.
- If you expose `/mcp` publicly via Cloudflare, the public URL accepts MCP
  traffic without an additional auth layer. Either keep the URL
  unguessable, or front it with a reverse proxy that validates a shared
  header.

---

## Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| `/health` shows `"authenticated": false` | OAuth never completed for this `.tokens/` file. | Open `/auth/start` and sign in. |
| `/health` shows `"meetingTools": "unknown"` after auth | Upstream call failed. | Check bridge stderr for `[Bridge] Could not list upstream meetings tools: …`. |
| `meetingTools` is < 8 | Most often: missing `spark:mcp` scope, OR the upstream Meetings MCP server is not enabled in Control Hub. | Verify `/auth/status` shows all 7 scopes. Ask your Webex admin to enable the MCP server. |
| MCP Inspector says **`MCP error -32601: Method not found`** | Inspector cached an old session. | Disconnect and reconnect to `http://localhost:3000/mcp`. |
| Inspector lists 0 tools | Either you haven't auth'd, or you're connected to a stale session. | Do `/auth/start`, then disconnect and reconnect Inspector. |
| `/oauth/callback` shows **"Invalid or expired OAuth state"** | The bridge restarted between `/auth/start` and the callback (state is in-memory). | Re-open `/auth/start`. |
| Webex says **`redirect_uri_mismatch`** | The URI in `.env` doesn't exactly match the URI registered in your Webex Integration. | Make them character-for-character identical (scheme, host, port, path, no trailing slash). |
| `Refresh token has expired` | The refresh token is past its (~90 day) expiry. | Delete `.tokens/webex-oauth.json` and re-run `/auth/start`. |
| You changed scopes but tools still 401 | Tokens are scoped at issue time. The old token doesn't carry the new scopes. | Delete `.tokens/webex-oauth.json` and re-run `/auth/start`. |
| `EADDRINUSE: address already in use :::3000` | Another process is already on the port. | `Get-NetTCPConnection -LocalPort 3000` (Windows) or `lsof -i:3000` (macOS/Linux), kill it, restart. |

For deeper inspection, the two scripts are gold:
- `node scripts/probe-upstream.mjs` — bypasses the bridge and queries the
  upstream Webex Meetings MCP server directly with your stored access
  token. Tells you whether a problem is upstream or in the bridge.
- `node scripts/dump-tools.mjs` — lists every tool the bridge currently
  exposes and whether each one has an `outputSchema`.

---

## License

MIT
