import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TokenStore } from "../src/oauth/token-store.js";
import { TokenManager } from "../src/oauth/token-manager.js";
import {
  MeetingsMcpClient,
  type MeetingsClientLike,
} from "../src/meetings/meetings-mcp-client.js";
import { createMcpServer } from "../src/index.js";

function tmpStorePath() {
  return join(mkdtempSync(join(tmpdir(), "mtg-tools-")), "tokens.json");
}

test("createMcpServer registers proxied meeting tools with the meetings_ prefix", async () => {
  const path = tmpStorePath();
  const store = new TokenStore(path);
  await store.save({
    access_token: "AT",
    refresh_token: "RT",
    token_type: "Bearer",
    expires_in: 3600,
    refresh_token_expires_in: 7776000,
    scope: "spark:mcp",
  });
  const tokens = new TokenManager(store, {
    clientId: "cid",
    clientSecret: "csec",
    redirectUri: "http://localhost/cb",
    http: { post: async () => ({ data: {} }) } as any,
  });

  const fakeUpstream: MeetingsClientLike = {
    listTools: async () => ({
      tools: [
        {
          name: "webex-create-meeting",
          description: "Create a meeting",
          inputSchema: {
            type: "object",
            properties: { title: { type: "string" } },
            required: ["title"],
          },
        },
        { name: "webex-list-meetings", description: "List meetings" },
      ],
    }),
    callTool: async () => ({ content: [{ type: "text", text: "ok" }] }),
    close: async () => {},
  };
  const meetings = new MeetingsMcpClient(tokens, {
    url: "http://localhost/upstream",
    clientFactory: async () => fakeUpstream,
  });

  const server: any = await createMcpServer({ meetingsClient: meetings });
  const registered: Record<string, unknown> =
    server._registeredTools || server.registeredTools || {};
  const names = Object.keys(registered);

  assert.ok(names.includes("meetings_webex-create-meeting"));
  assert.ok(names.includes("meetings_webex-list-meetings"));
  // Only meeting tools — no device tools should leak in.
  for (const n of names) {
    assert.ok(
      n.startsWith("meetings_"),
      `unexpected non-meetings tool: ${n}`
    );
  }
  rmSync(path, { force: true });
});

test("createMcpServer with no meetings client registers zero tools", async () => {
  const server: any = await createMcpServer({ meetingsClient: null });
  const registered: Record<string, unknown> =
    server._registeredTools || server.registeredTools || {};
  assert.equal(Object.keys(registered).length, 0);
});

test("createMcpServer wires tools/list, resources/list, prompts/list even with zero tools", async () => {
  // Even when no upstream tools are registered, the bridge must answer the
  // standard MCP discovery methods so MCP Inspector tabs do not show -32601.
  const server: any = await createMcpServer({ meetingsClient: null });
  const handlers: Map<string, unknown> =
    server.server._requestHandlers || new Map();
  const wired = Array.from(handlers.keys());
  assert.ok(wired.includes("tools/list"), `tools/list missing. Have: ${wired.join(", ")}`);
  assert.ok(wired.includes("resources/list"), `resources/list missing. Have: ${wired.join(", ")}`);
  assert.ok(
    wired.includes("resources/templates/list"),
    `resources/templates/list missing. Have: ${wired.join(", ")}`
  );
  assert.ok(wired.includes("prompts/list"), `prompts/list missing. Have: ${wired.join(", ")}`);
});

test("createMcpServer survives upstream listTools failure (registers zero meeting tools)", async () => {
  const path = tmpStorePath();
  const store = new TokenStore(path);
  await store.save({
    access_token: "AT",
    refresh_token: "RT",
    token_type: "Bearer",
    expires_in: 3600,
    refresh_token_expires_in: 7776000,
    scope: "spark:mcp",
  });
  const tokens = new TokenManager(store, {
    clientId: "cid",
    clientSecret: "csec",
    redirectUri: "http://localhost/cb",
    http: { post: async () => ({ data: {} }) } as any,
  });
  const failingUpstream: MeetingsClientLike = {
    listTools: async () => {
      throw new Error("upstream offline");
    },
    callTool: async () => ({}),
    close: async () => {},
  };
  const meetings = new MeetingsMcpClient(tokens, {
    url: "http://localhost/upstream",
    clientFactory: async () => failingUpstream,
  });

  // Suppress the expected stderr warning so test output stays clean.
  const originalError = console.error;
  console.error = () => {};
  try {
    const server: any = await createMcpServer({ meetingsClient: meetings });
    const registered: Record<string, unknown> =
      server._registeredTools || server.registeredTools || {};
    assert.equal(Object.keys(registered).length, 0);
  } finally {
    console.error = originalError;
  }
  rmSync(path, { force: true });
});
