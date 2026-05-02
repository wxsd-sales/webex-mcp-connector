import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TokenStore } from "../src/oauth/token-store.js";
import { TokenManager } from "../src/oauth/token-manager.js";
import { MeetingsMcpClient, isUnauthorized, type MeetingsClientLike } from "../src/meetings/meetings-mcp-client.js";

function tmpStorePath() {
  return join(mkdtempSync(join(tmpdir(), "mtg-")), "tokens.json");
}

async function seedTokens(path: string, accessToken: string, refreshToken: string) {
  const store = new TokenStore(path);
  await store.save({
    access_token: accessToken,
    refresh_token: refreshToken,
    token_type: "Bearer",
    expires_in: 3600,
    refresh_token_expires_in: 7776000,
    scope: "spark:all",
  });
  return store;
}

test("isUnauthorized recognizes typical 401 shapes", () => {
  assert.equal(isUnauthorized({ status: 401 }), true);
  assert.equal(isUnauthorized({ response: { status: 401 } }), true);
  assert.equal(isUnauthorized({ message: "401 Unauthorized" }), true);
  assert.equal(isUnauthorized({ message: "boom" }), false);
  assert.equal(isUnauthorized(undefined), false);
});

test("MeetingsMcpClient prefixes upstream tool names", async () => {
  const path = tmpStorePath();
  await seedTokens(path, "AT-1", "RT-1");
  const tokens = new TokenManager(new TokenStore(path), {
    clientId: "cid",
    clientSecret: "csec",
    redirectUri: "http://localhost/cb",
    http: { post: async () => ({ data: {} }) } as any,
  });

  const fakeClient: MeetingsClientLike = {
    listTools: async () => ({
      tools: [
        { name: "create_meeting", description: "Create" },
        { name: "list_meetings", description: "List" },
      ],
    }),
    callTool: async () => ({ ok: true }),
    close: async () => {},
  };

  const client = new MeetingsMcpClient(tokens, {
    url: "http://localhost/upstream",
    clientFactory: async () => fakeClient,
  });
  const tools = await client.listTools();
  assert.deepEqual(
    tools.map((t) => t.prefixedName),
    ["meetings_create_meeting", "meetings_list_meetings"]
  );

  rmSync(path, { force: true });
});

test("MeetingsMcpClient refreshes once and retries on 401, then succeeds", async () => {
  const path = tmpStorePath();
  await seedTokens(path, "AT-1", "RT-1");

  const refreshHttp: any = {
    post: async () => ({
      data: {
        access_token: "AT-2",
        refresh_token: "RT-2",
        token_type: "Bearer",
        expires_in: 3600,
        refresh_token_expires_in: 7776000,
        scope: "spark:all",
      },
    }),
  };
  const tokens = new TokenManager(new TokenStore(path), {
    clientId: "cid",
    clientSecret: "csec",
    redirectUri: "http://localhost/cb",
    http: refreshHttp,
  });

  let factoryCalls = 0;
  const tokensSeen: string[] = [];
  const factory = async (token: string): Promise<MeetingsClientLike> => {
    tokensSeen.push(token);
    factoryCalls++;
    let attempts = 0;
    return {
      listTools: async () => ({ tools: [] }),
      callTool: async () => {
        attempts++;
        // First and only first call with old token throws 401.
        if (factoryCalls === 1 && attempts === 1) {
          const err: any = new Error("Unauthorized");
          err.status = 401;
          throw err;
        }
        return { ok: true, attempts };
      },
      close: async () => {},
    };
  };

  const client = new MeetingsMcpClient(tokens, {
    url: "http://localhost/upstream",
    clientFactory: factory,
  });

  const result: any = await client.callTool("meetings_create_meeting", { title: "x" });
  assert.equal(result.ok, true);
  assert.equal(factoryCalls, 2, "should rebuild client after refresh");
  assert.equal(tokensSeen[0], "AT-1");
  assert.equal(tokensSeen[1], "AT-2");

  rmSync(path, { force: true });
});

test("MeetingsMcpClient does not loop forever on persistent 401", async () => {
  const path = tmpStorePath();
  await seedTokens(path, "AT-1", "RT-1");
  const refreshHttp: any = {
    post: async () => ({
      data: {
        access_token: "AT-2",
        refresh_token: "RT-2",
        token_type: "Bearer",
        expires_in: 3600,
        refresh_token_expires_in: 7776000,
        scope: "spark:all",
      },
    }),
  };
  const tokens = new TokenManager(new TokenStore(path), {
    clientId: "cid",
    clientSecret: "csec",
    redirectUri: "http://localhost/cb",
    http: refreshHttp,
  });

  let calls = 0;
  const factory = async (): Promise<MeetingsClientLike> => ({
    listTools: async () => ({ tools: [] }),
    callTool: async () => {
      calls++;
      const err: any = new Error("Unauthorized");
      err.status = 401;
      throw err;
    },
    close: async () => {},
  });

  const client = new MeetingsMcpClient(tokens, {
    url: "http://localhost/upstream",
    clientFactory: factory,
  });
  await assert.rejects(
    () => client.callTool("meetings_x", {}),
    /Unauthorized|401/
  );
  assert.equal(calls, 2, "exactly one retry after refresh");
  rmSync(path, { force: true });
});
