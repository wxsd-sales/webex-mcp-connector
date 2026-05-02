import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TokenStore } from "../src/oauth/token-store.js";
import { TokenManager } from "../src/oauth/token-manager.js";

function mkTmpStorePath(): string {
  const dir = mkdtempSync(join(tmpdir(), "webex-tokens-"));
  return join(dir, "tokens.json");
}

/**
 * Minimal axios-like stub. We only need .post(); records calls so we can
 * assert that secrets aren't echoed back through any logged surface.
 */
function makeFakeAxios(handler: (url: string, body: string) => any) {
  const calls: Array<{ url: string; body: string }> = [];
  const fake: any = {
    post: async (url: string, body: string) => {
      calls.push({ url, body });
      const result = handler(url, body);
      if (result instanceof Error) throw result;
      return { data: result };
    },
  };
  return { fake, calls };
}

test("TokenStore.save persists rotated refresh token and access token expiry", async () => {
  const path = mkTmpStorePath();
  const store = new TokenStore(path);
  const stored = await store.save({
    access_token: "AT1",
    refresh_token: "RT1",
    token_type: "Bearer",
    expires_in: 3600,
    refresh_token_expires_in: 7776000,
    scope: "spark:all",
  });
  assert.equal(stored.access_token, "AT1");
  assert.equal(stored.refresh_token, "RT1");
  assert.ok(stored.expires_at > Date.now());
  assert.ok(stored.refresh_token_expires_at > stored.expires_at);

  const reloaded = await store.load();
  assert.deepEqual(reloaded, stored);
  rmSync(path, { force: true });
});

test("TokenManager throws clear error when no token present", async () => {
  const path = mkTmpStorePath();
  const store = new TokenStore(path);
  const { fake } = makeFakeAxios(() => new Error("should not be called"));
  const tm = new TokenManager(store, {
    clientId: "cid",
    clientSecret: "csec",
    redirectUri: "http://localhost/cb",
    http: fake,
  });
  await assert.rejects(
    () => tm.getAccessToken(),
    /Visit \/auth\/start/
  );
});

test("TokenManager refreshes when access token is expired and rotates refresh token", async () => {
  const path = mkTmpStorePath();
  const store = new TokenStore(path);
  // Seed an already-expired token bundle.
  await store.save({
    access_token: "OLD-AT",
    refresh_token: "OLD-RT",
    token_type: "Bearer",
    expires_in: -1,
    refresh_token_expires_in: 7776000,
    scope: "spark:all",
  });

  const { fake, calls } = makeFakeAxios(() => ({
    access_token: "NEW-AT",
    refresh_token: "NEW-RT",
    token_type: "Bearer",
    expires_in: 3600,
    refresh_token_expires_in: 7776000,
    scope: "spark:all",
  }));

  const tm = new TokenManager(store, {
    clientId: "cid",
    clientSecret: "csec",
    redirectUri: "http://localhost/cb",
    http: fake,
    refreshLeewaySeconds: 0,
  });

  const at = await tm.getAccessToken();
  assert.equal(at, "NEW-AT");
  assert.equal(calls.length, 1);
  assert.match(calls[0].body, /grant_type=refresh_token/);
  assert.match(calls[0].body, /refresh_token=OLD-RT/);

  // Persisted the rotated refresh token AND new access token.
  const fileText = readFileSync(path, "utf8");
  const parsed = JSON.parse(fileText);
  assert.equal(parsed.access_token, "NEW-AT");
  assert.equal(parsed.refresh_token, "NEW-RT");

  rmSync(path, { force: true });
});

test("TokenManager exchangeAuthorizationCode persists tokens", async () => {
  const path = mkTmpStorePath();
  const store = new TokenStore(path);
  const { fake, calls } = makeFakeAxios(() => ({
    access_token: "AT-NEW",
    refresh_token: "RT-NEW",
    token_type: "Bearer",
    expires_in: 1800,
    refresh_token_expires_in: 7776000,
    scope: "spark:all",
  }));
  const tm = new TokenManager(store, {
    clientId: "cid",
    clientSecret: "csec",
    redirectUri: "http://localhost/cb",
    http: fake,
  });
  const stored = await tm.exchangeAuthorizationCode("AUTHCODE");
  assert.equal(stored.access_token, "AT-NEW");
  assert.match(calls[0].body, /grant_type=authorization_code/);
  assert.match(calls[0].body, /code=AUTHCODE/);
  assert.ok(existsSync(path));
  rmSync(path, { force: true });
});

test("TokenManager error from token endpoint never echoes the request body or token values", async () => {
  const path = mkTmpStorePath();
  const store = new TokenStore(path);
  const { fake } = makeFakeAxios(() => {
    const err: any = new Error("Request failed with status code 400");
    err.response = {
      status: 400,
      data: { error: "invalid_grant", error_description: "Authorization code expired" },
    };
    return err;
  });
  const tm = new TokenManager(store, {
    clientId: "cid",
    clientSecret: "MY-CLIENT-SECRET",
    redirectUri: "http://localhost/cb",
    http: fake,
  });
  try {
    await tm.exchangeAuthorizationCode("BADCODE");
    assert.fail("should have thrown");
  } catch (err: any) {
    assert.match(err.message, /Authorization code expired/);
    assert.doesNotMatch(err.message, /MY-CLIENT-SECRET/);
    assert.doesNotMatch(err.message, /BADCODE/);
  }
});
