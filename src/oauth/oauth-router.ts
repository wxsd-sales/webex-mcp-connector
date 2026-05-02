import { randomBytes } from "crypto";
import { Router, type Request, type Response } from "express";
import type { TokenManager } from "./token-manager.js";

const STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes

export interface OAuthRouterOptions {
  clientId: string;
  redirectUri: string;
  scopes: string;
  /** Override the Webex authorize endpoint (used by tests). */
  authorizeUrl?: string;
}

const DEFAULT_AUTHORIZE_URL = "https://webexapis.com/v1/authorize";

interface PendingState {
  expiresAt: number;
}

/**
 * Builds the Express sub-router that drives the Webex OAuth Authorization
 * Code flow:
 *   GET /auth/start    -> redirect to Webex authorize page
 *   GET /oauth/callback -> validate state, exchange code, persist tokens
 *   GET /auth/status   -> token presence + expiry, but NEVER token values
 */
export function createOAuthRouter(
  tokenManager: TokenManager,
  opts: OAuthRouterOptions
): Router {
  const authorizeUrl = opts.authorizeUrl ?? DEFAULT_AUTHORIZE_URL;
  const pendingStates = new Map<string, PendingState>();

  const purgeExpired = () => {
    const now = Date.now();
    for (const [state, { expiresAt }] of pendingStates) {
      if (expiresAt < now) pendingStates.delete(state);
    }
  };

  const router = Router();

  router.get("/auth/start", (_req: Request, res: Response) => {
    purgeExpired();
    const state = randomBytes(24).toString("base64url");
    pendingStates.set(state, { expiresAt: Date.now() + STATE_TTL_MS });

    const url = new URL(authorizeUrl);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("client_id", opts.clientId);
    url.searchParams.set("redirect_uri", opts.redirectUri);
    url.searchParams.set("scope", opts.scopes);
    url.searchParams.set("state", state);

    res.redirect(302, url.toString());
  });

  router.get("/oauth/callback", async (req: Request, res: Response) => {
    purgeExpired();
    const code = typeof req.query.code === "string" ? req.query.code : "";
    const state = typeof req.query.state === "string" ? req.query.state : "";
    const errorParam =
      typeof req.query.error === "string" ? req.query.error : "";

    if (errorParam) {
      res
        .status(400)
        .type("html")
        .send(renderErrorHtml(`Webex returned an error: ${escapeHtml(errorParam)}.`));
      return;
    }
    if (!code || !state) {
      res
        .status(400)
        .type("html")
        .send(renderErrorHtml("Missing authorization code or state parameter."));
      return;
    }

    const pending = pendingStates.get(state);
    if (!pending || pending.expiresAt < Date.now()) {
      res
        .status(400)
        .type("html")
        .send(
          renderErrorHtml(
            "Invalid or expired OAuth state. Re-start the flow at /auth/start."
          )
        );
      return;
    }
    pendingStates.delete(state);

    try {
      const stored = await tokenManager.exchangeAuthorizationCode(code);
      res
        .status(200)
        .type("html")
        .send(
          renderSuccessHtml(
            stored.expires_at,
            stored.refresh_token_expires_at
          )
        );
    } catch (err: any) {
      // Error message is sanitized inside TokenManager; no token values are
      // exposed.
      res
        .status(500)
        .type("html")
        .send(
          renderErrorHtml(
            `Failed to exchange authorization code: ${escapeHtml(
              err?.message || "unknown error"
            )}`
          )
        );
    }
  });

  router.get("/auth/status", async (_req: Request, res: Response) => {
    const tokens = await tokenManager.peek();
    if (!tokens) {
      res.status(200).json({
        authenticated: false,
        message:
          "No Webex tokens on file. Open GET /auth/start in a browser to begin OAuth.",
      });
      return;
    }
    const now = Date.now();
    res.status(200).json({
      authenticated: tokens.expires_at - now > 0,
      access_token_expires_at: new Date(tokens.expires_at).toISOString(),
      access_token_expires_in_seconds: Math.max(
        0,
        Math.floor((tokens.expires_at - now) / 1000)
      ),
      refresh_token_expires_at: new Date(
        tokens.refresh_token_expires_at
      ).toISOString(),
      refresh_token_expires_in_seconds: Math.max(
        0,
        Math.floor((tokens.refresh_token_expires_at - now) / 1000)
      ),
      scope: tokens.scope ?? null,
    });
  });

  return router;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderSuccessHtml(
  accessExpiresAt: number,
  refreshExpiresAt: number
): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Webex MCP Bridge - Connected</title>
<style>body{font-family:system-ui,sans-serif;max-width:560px;margin:5rem auto;color:#111}
.card{border:1px solid #d0d7de;border-radius:12px;padding:2rem;background:#f6f8fa}
h1{margin-top:0}code{background:#eef;padding:.1rem .35rem;border-radius:4px}
small{color:#57606a}</style></head>
<body><div class="card">
<h1>Webex authentication complete.</h1>
<p>Tokens are stored locally in the file referenced by <code>TOKEN_STORE_PATH</code>.</p>
<p>Access token expires at <code>${escapeHtml(
    new Date(accessExpiresAt).toISOString()
  )}</code>.</p>
<p>Refresh token expires at <code>${escapeHtml(
    new Date(refreshExpiresAt).toISOString()
  )}</code>.</p>
<p>You can close this tab. The MCP bridge will refresh the access token automatically.</p>
<small>Tip: confirm by opening <code>/auth/status</code>.</small>
</div></body></html>`;
}

function renderErrorHtml(message: string): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Webex MCP Bridge - Error</title>
<style>body{font-family:system-ui,sans-serif;max-width:560px;margin:5rem auto;color:#111}
.card{border:1px solid #ffcdd2;border-radius:12px;padding:2rem;background:#fff5f5}
h1{margin-top:0;color:#b71c1c}</style></head>
<body><div class="card"><h1>Authentication failed</h1>
<p>${message}</p>
<p>Try again by opening <code>/auth/start</code>.</p>
</div></body></html>`;
}
