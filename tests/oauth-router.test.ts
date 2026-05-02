import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import http from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TokenStore } from "../src/oauth/token-store.js";
import { TokenManager } from "../src/oauth/token-manager.js";
import { createOAuthRouter } from "../src/oauth/oauth-router.js";

function tmpPath() {
  return join(mkdtempSync(join(tmpdir(), "oauth-")), "tokens.json");
}

interface RawResponse {
  status: number;
  body: string;
  headers: Record<string, string>;
}

function fetchRaw(url: string): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    http
      .get(url, (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          resolve({
            status: res.statusCode || 0,
            body: Buffer.concat(chunks).toString("utf8"),
            headers: Object.fromEntries(
              Object.entries(res.headers).map(([k, v]) => [k, String(v)])
            ),
          });
        });
      })
      .on("error", reject);
  });
}

async function withServer<T>(
  app: express.Express,
  fn: (port: number) => Promise<T>
): Promise<T> {
  const server = app.listen(0);
  await new Promise<void>((r) => server.once("listening", () => r()));
  const port = (server.address() as any).port;
  try {
    return await fn(port);
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }
}

test("/auth/start redirects to Webex authorize URL with state and scopes", async () => {
  const path = tmpPath();
  const tokens = new TokenManager(new TokenStore(path), {
    clientId: "TEST_CID",
    clientSecret: "TEST_CSEC",
    redirectUri: "http://localhost/cb",
    http: { post: async () => ({ data: {} }) } as any,
  });
  const app = express();
  app.use(
    createOAuthRouter(tokens, {
      clientId: "TEST_CID",
      redirectUri: "http://localhost/cb",
      scopes: "spark:all meeting:schedules_read",
      authorizeUrl: "https://example.test/authorize",
    })
  );

  await withServer(app, async (port) => {
    // We do not want to follow the redirect; raw HTTP is enough.
    const res = await fetchRaw(`http://127.0.0.1:${port}/auth/start`);
    assert.equal(res.status, 302);
    const location = res.headers.location;
    assert.ok(location, "missing Location header");
    const u = new URL(location);
    assert.equal(u.origin + u.pathname, "https://example.test/authorize");
    assert.equal(u.searchParams.get("response_type"), "code");
    assert.equal(u.searchParams.get("client_id"), "TEST_CID");
    assert.equal(u.searchParams.get("redirect_uri"), "http://localhost/cb");
    assert.equal(
      u.searchParams.get("scope"),
      "spark:all meeting:schedules_read"
    );
    assert.ok(u.searchParams.get("state"), "missing state");
  });
  rmSync(path, { force: true });
});

test("/oauth/callback rejects unknown state without exchanging code", async () => {
  const path = tmpPath();
  let postCalled = false;
  const tokens = new TokenManager(new TokenStore(path), {
    clientId: "cid",
    clientSecret: "csec",
    redirectUri: "http://localhost/cb",
    http: {
      post: async () => {
        postCalled = true;
        return { data: {} };
      },
    } as any,
  });
  const app = express();
  app.use(
    createOAuthRouter(tokens, {
      clientId: "cid",
      redirectUri: "http://localhost/cb",
      scopes: "spark:all",
      authorizeUrl: "https://example.test/authorize",
    })
  );
  await withServer(app, async (port) => {
    const res = await fetchRaw(
      `http://127.0.0.1:${port}/oauth/callback?code=abc&state=NOT-REAL`
    );
    assert.equal(res.status, 400);
    assert.equal(postCalled, false, "should not exchange code on bad state");
  });
  rmSync(path, { force: true });
});

test("/auth/status reports unauthenticated when no token file exists", async () => {
  const path = tmpPath();
  const tokens = new TokenManager(new TokenStore(path), {
    clientId: "cid",
    clientSecret: "csec",
    redirectUri: "http://localhost/cb",
    http: { post: async () => ({ data: {} }) } as any,
  });
  const app = express();
  app.use(
    createOAuthRouter(tokens, {
      clientId: "cid",
      redirectUri: "http://localhost/cb",
      scopes: "spark:all",
      authorizeUrl: "https://example.test/authorize",
    })
  );
  await withServer(app, async (port) => {
    const res = await fetchRaw(`http://127.0.0.1:${port}/auth/status`);
    assert.equal(res.status, 200);
    const body = JSON.parse(res.body);
    assert.equal(body.authenticated, false);
    // Crucial: no actual token values leak.
    assert.doesNotMatch(res.body, /access_token"\s*:\s*"\w+"/);
    assert.doesNotMatch(res.body, /refresh_token"\s*:\s*"\w+"/);
  });
});
