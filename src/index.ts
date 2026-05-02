#!/usr/bin/env node
import dotenv from "dotenv";
import express from "express";
import cors from "cors";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import {
  isInitializeRequest,
  ListResourcesRequestSchema,
  ListResourceTemplatesRequestSchema,
  ListPromptsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { randomUUID } from "crypto";
import { z } from "zod";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

import { TokenStore } from "./oauth/token-store.js";
import { TokenManager } from "./oauth/token-manager.js";
import { createOAuthRouter } from "./oauth/oauth-router.js";
import { MeetingsMcpClient } from "./meetings/meetings-mcp-client.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
dotenv.config({ path: join(__dirname, "..", ".env") });

const SERVER_NAME = "webex-meetings-mcp-bridge";
const SERVER_VERSION = "2.0.0";

interface BridgeConfig {
  port: number;
  transport: "http" | "stdio";
  webexClientId: string;
  webexClientSecret: string;
  webexRedirectUri: string;
  webexScopes: string;
  meetingsMcpUrl: string;
  meetingsToolPrefix: string;
  tokenStorePath: string;
}

function loadConfig(): BridgeConfig {
  const port = parseInt(
    process.env.BRIDGE_PORT || process.env.PORT || "3000",
    10
  );
  const modeFromEnv = (
    process.env.TRANSPORT ||
    process.env.MCP_MODE ||
    process.env.MODE ||
    ""
  ).toLowerCase();
  const transport: "http" | "stdio" =
    process.argv.includes("--http") || modeFromEnv === "http" ? "http" : "stdio";

  return {
    port,
    transport,
    webexClientId: process.env.WEBEX_CLIENT_ID || "",
    webexClientSecret: process.env.WEBEX_CLIENT_SECRET || "",
    webexRedirectUri:
      process.env.WEBEX_REDIRECT_URI ||
      `http://localhost:${port}/oauth/callback`,
    webexScopes:
      process.env.WEBEX_SCOPES ||
      "spark:mcp meeting:schedules_read meeting:schedules_write meeting:participants_read meeting:summaries_read meeting:recordings_read meeting:transcripts_read",
    meetingsMcpUrl:
      process.env.WEBEX_MEETINGS_MCP_URL ||
      "https://mcp.webexapis.com/mcp/webex-meeting",
    meetingsToolPrefix: process.env.MEETINGS_TOOL_PREFIX || "meetings_",
    tokenStorePath:
      process.env.TOKEN_STORE_PATH ||
      join(__dirname, "..", ".tokens", "webex-oauth.json"),
  };
}

/**
 * Recursively converts a JSON-Schema node to a zod type. Supports the parts
 * of JSON Schema that the upstream Webex Meetings MCP server actually emits:
 * type, properties, required, items, enum, anyOf/oneOf, additionalProperties.
 */
function jsonSchemaNodeToZod(node: any): z.ZodTypeAny {
  if (!node || typeof node !== "object") return z.unknown();

  if (Array.isArray(node.enum) && node.enum.length > 0) {
    if (node.enum.every((v: unknown) => typeof v === "string")) {
      return z.enum(node.enum as [string, ...string[]]);
    }
    return z.union(node.enum.map((v: unknown) => z.literal(v as any)) as any);
  }

  if (Array.isArray(node.anyOf) && node.anyOf.length > 0) {
    const variants = node.anyOf.map(jsonSchemaNodeToZod);
    return variants.length === 1 ? variants[0] : (z.union(variants as any) as any);
  }
  if (Array.isArray(node.oneOf) && node.oneOf.length > 0) {
    const variants = node.oneOf.map(jsonSchemaNodeToZod);
    return variants.length === 1 ? variants[0] : (z.union(variants as any) as any);
  }

  const t = Array.isArray(node.type) ? node.type[0] : node.type;
  switch (t) {
    case "string":
      return z.string();
    case "number":
      return z.number();
    case "integer":
      return z.number().int();
    case "boolean":
      return z.boolean();
    case "null":
      return z.null();
    case "array": {
      const itemSchema = node.items
        ? jsonSchemaNodeToZod(node.items)
        : z.unknown();
      return z.array(itemSchema);
    }
    case "object":
    default: {
      const props = (node.properties as Record<string, unknown>) || {};
      const required = Array.isArray(node.required) ? node.required : [];
      const shape: Record<string, z.ZodTypeAny> = {};
      for (const [k, v] of Object.entries(props)) {
        let z_ = jsonSchemaNodeToZod(v);
        if (!required.includes(k)) z_ = z_.optional();
        shape[k] = z_;
      }
      // Passthrough: the upstream may add fields we don't know about; do not
      // strip them from structuredContent.
      const obj = z.object(shape).passthrough();
      return obj;
    }
  }
}

/**
 * Builds the raw zod-shape that registerTool() expects. Equivalent to taking
 * a JSON-schema object node and returning {field: zodType, ...}.
 */
function jsonSchemaToShape(
  properties: Record<string, any> | undefined,
  required: string[] = []
): Record<string, z.ZodTypeAny> {
  if (!properties || typeof properties !== "object") return {};
  const shape: Record<string, z.ZodTypeAny> = {};
  for (const [k, v] of Object.entries(properties)) {
    let z_ = jsonSchemaNodeToZod(v);
    if (!required.includes(k)) z_ = z_.optional();
    shape[k] = z_;
  }
  return shape;
}

/**
 * Builds an MCP server pre-registered with the upstream Webex Meetings tools.
 * If the upstream is unreachable (e.g. no OAuth yet), the server is still
 * returned — it will simply expose zero tools until /auth/start completes.
 */
export async function createMcpServer(opts: {
  meetingsClient: MeetingsMcpClient | null;
}): Promise<McpServer> {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    {
      capabilities: {
        tools: { listChanged: false },
        resources: { listChanged: false },
        prompts: { listChanged: false },
      },
    }
  );

  // Always wire empty list handlers for resources/prompts so MCP clients
  // (e.g. Inspector) get a clean empty list rather than a -32601 when they
  // open the Resources or Prompts tabs.
  server.server.setRequestHandler(ListResourcesRequestSchema, async () => ({
    resources: [],
  }));
  server.server.setRequestHandler(
    ListResourceTemplatesRequestSchema,
    async () => ({ resourceTemplates: [] })
  );
  server.server.setRequestHandler(ListPromptsRequestSchema, async () => ({
    prompts: [],
  }));

  let upstream: Awaited<ReturnType<MeetingsMcpClient["listTools"]>> = [];
  if (opts.meetingsClient) {
    try {
      upstream = await opts.meetingsClient.listTools();
    } catch (err: any) {
      console.error(
        `[Bridge] Could not list upstream meetings tools: ${err?.message || err}. ` +
          "No meeting tools will be exposed until /auth/start completes and the upstream is reachable."
      );
    }
  }

  for (const tool of upstream) {
    const inSchema = (tool.inputSchema as any) || {};
    const outSchema = (tool.outputSchema as any) || null;
    const inputShape = jsonSchemaToShape(
      inSchema.properties || {},
      inSchema.required || []
    );
    const outputShape = outSchema
      ? jsonSchemaToShape(
          outSchema.properties || {},
          outSchema.required || []
        )
      : undefined;

    const config: any = {
      title: tool.prefixedName,
      description:
        tool.description || `Proxied Webex Meetings tool: ${tool.name}`,
      inputSchema: inputShape,
    };
    if (outputShape && Object.keys(outputShape).length > 0) {
      config.outputSchema = outputShape;
    }

    server.registerTool(tool.prefixedName, config, async (args: any) => {
      try {
        const result: any = await opts.meetingsClient!.callTool(
          tool.name,
          args ?? {}
        );
        // Pass the upstream CallToolResult through verbatim so we preserve
        // both `content` and `structuredContent`. The MCP SDK validates
        // structuredContent against the registered outputSchema.
        if (result && (Array.isArray(result.content) || result.structuredContent)) {
          return result;
        }
        // Fallback: wrap raw payloads in a content block.
        return {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        };
      } catch (err: any) {
        return {
          content: [
            {
              type: "text",
              text: `Error proxying upstream meetings tool '${tool.name}': ${
                err?.message || "unknown error"
              }`,
            },
          ],
          isError: true,
        };
      }
    });
  }

  // McpServer only wires up tools/list + tools/call once at least one tool is
  // registered. Force initialization so that even with zero upstream tools
  // (e.g. before /auth/start completes), tools/list returns an empty array
  // instead of -32601. McpServer.setToolRequestHandlers is idempotent.
  (server as unknown as { setToolRequestHandlers(): void }).setToolRequestHandlers();

  return server;
}

async function run(): Promise<void> {
  const cfg = loadConfig();

  if (!cfg.webexClientId || !cfg.webexClientSecret) {
    throw new Error(
      "WEBEX_CLIENT_ID and WEBEX_CLIENT_SECRET are required. Set them in .env. " +
        "Create an Integration at https://developer.webex.com/my-apps to get them."
    );
  }
  if (!cfg.meetingsMcpUrl) {
    throw new Error(
      "WEBEX_MEETINGS_MCP_URL is required. Set it in .env. " +
        "Default is https://mcp.webexapis.com/mcp/webex-meeting"
    );
  }

  const store = new TokenStore(cfg.tokenStorePath);
  const tokenManager = new TokenManager(store, {
    clientId: cfg.webexClientId,
    clientSecret: cfg.webexClientSecret,
    redirectUri: cfg.webexRedirectUri,
  });

  const meetingsClient = new MeetingsMcpClient(tokenManager, {
    url: cfg.meetingsMcpUrl,
    toolPrefix: cfg.meetingsToolPrefix,
  });

  console.error(
    `[Bridge] Configured. mode=${cfg.transport} port=${cfg.port} ` +
      `upstream=${cfg.meetingsMcpUrl} prefix=${cfg.meetingsToolPrefix}`
  );

  if (process.argv.includes("--auth")) {
    await launchAuthFlow(cfg);
    return;
  }

  if (cfg.transport === "stdio") {
    const server = await createMcpServer({ meetingsClient });
    process.on("SIGINT", async () => {
      try {
        await server.close();
      } finally {
        process.exit(0);
      }
    });
    const transport = new StdioServerTransport();
    await server.connect(transport);
    console.error("[Bridge] Connected via STDIO transport.");
    return;
  }

  await startHttpServer(cfg, tokenManager, meetingsClient);
}

async function startHttpServer(
  cfg: BridgeConfig,
  tokenManager: TokenManager,
  meetingsClient: MeetingsMcpClient
): Promise<void> {
  const app = express();
  app.use(express.json({ limit: "1mb" }));
  app.use(
    cors({
      origin: "*",
      exposedHeaders: ["mcp-session-id"],
    })
  );

  app.use(
    createOAuthRouter(tokenManager, {
      clientId: cfg.webexClientId,
      redirectUri: cfg.webexRedirectUri,
      scopes: cfg.webexScopes,
    })
  );

  app.get("/health", async (_req, res) => {
    let authenticated = false;
    let meetingTools: number | "unknown" = "unknown";
    try {
      authenticated = await tokenManager.isAuthenticated();
    } catch {
      authenticated = false;
    }
    if (authenticated) {
      try {
        const tools = await meetingsClient.listTools();
        meetingTools = tools.length;
      } catch {
        meetingTools = "unknown";
      }
    }
    res.status(200).json({
      status: "ok",
      bridge: "running",
      server: SERVER_NAME,
      version: SERVER_VERSION,
      transport: "streamable-http",
      upstream: cfg.meetingsMcpUrl,
      meetingTools,
      authenticated,
    });
  });

  const transports: Record<string, StreamableHTTPServerTransport> = {};

  app.post("/mcp", async (req, res) => {
    const sessionId = req.headers["mcp-session-id"] as string | undefined;
    try {
      let transport: StreamableHTTPServerTransport | undefined;
      if (sessionId && transports[sessionId]) {
        transport = transports[sessionId];
      } else if (!sessionId && isInitializeRequest(req.body)) {
        transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => randomUUID(),
          onsessioninitialized: (sid: string) => {
            if (transport) transports[sid] = transport;
          },
          onsessionclosed: (sid: string) => {
            delete transports[sid];
          },
        });
        transport.onclose = () => {
          const sid = (transport as any)?.sessionId;
          if (sid) delete transports[sid];
        };
        const server = await createMcpServer({ meetingsClient });
        await server.connect(transport);
      } else {
        res.status(400).json({
          jsonrpc: "2.0",
          error: {
            code: -32000,
            message: "Bad Request: No valid session ID provided",
          },
          id: null,
        });
        return;
      }
      if (transport) await transport.handleRequest(req, res, req.body);
    } catch (err) {
      console.error("[Bridge] MCP request error:", err);
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: "2.0",
          error: { code: -32603, message: "Internal server error" },
          id: null,
        });
      }
    }
  });

  app.delete("/mcp", async (req, res) => {
    const sessionId = req.headers["mcp-session-id"] as string | undefined;
    if (!sessionId || !transports[sessionId]) {
      res.status(400).send("Invalid or missing session ID");
      return;
    }
    await transports[sessionId].handleRequest(req, res);
  });

  await new Promise<void>((resolve) => {
    app.listen(cfg.port, () => {
      console.error(`[Bridge] HTTP listening on http://localhost:${cfg.port}`);
      console.error(`  health      : http://localhost:${cfg.port}/health`);
      console.error(`  mcp         : http://localhost:${cfg.port}/mcp`);
      console.error(`  auth-start  : http://localhost:${cfg.port}/auth/start`);
      console.error(`  auth-status : http://localhost:${cfg.port}/auth/status`);
      resolve();
    });
  });
}

/** Convenience: opens the browser at /auth/start. Used by `npm run auth`. */
async function launchAuthFlow(cfg: BridgeConfig): Promise<void> {
  const { default: openBrowser } = (await import("open")) as any;
  const url = `http://localhost:${cfg.port}/auth/start`;
  console.error(
    `[Bridge] Opening ${url} in your default browser. ` +
      "Sign in with the Webex account that should own these meeting tools."
  );
  try {
    await openBrowser(url);
  } catch {
    console.error(`[Bridge] Could not auto-open browser. Visit ${url} manually.`);
  }
}

const isDirectInvocation =
  process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isDirectInvocation) {
  run().catch((err) => {
    console.error("[Bridge] Fatal:", err);
    process.exit(1);
  });
}
