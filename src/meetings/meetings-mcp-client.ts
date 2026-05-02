import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { TokenManager } from "../oauth/token-manager.js";

export interface MeetingsClientOptions {
  url: string;
  toolPrefix?: string;
  /**
   * Used by tests to inject a fake transport/client. When provided, the
   * factory below is used instead of the real Streamable HTTP transport.
   */
  clientFactory?: (token: string) => Promise<MeetingsClientLike>;
}

/**
 * Minimal subset of the MCP Client surface we depend on so tests can mock it
 * without spinning up an HTTP server.
 */
export interface MeetingsClientLike {
  listTools(): Promise<{ tools: UpstreamTool[] }>;
  callTool(args: { name: string; arguments?: Record<string, unknown> }): Promise<unknown>;
  close(): Promise<void>;
}

export interface UpstreamTool {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
}

/**
 * Wraps an MCP Client connection to the upstream Webex Meetings MCP server.
 * Responsibilities:
 *  - Inject `Authorization: Bearer <access_token>` on every connection.
 *  - On 401/Unauthorized errors, refresh the OAuth token once and retry once.
 *  - Lazy-connect: nothing happens until the first listTools/callTool call.
 *  - Reconnect on demand when the cached client is stale.
 */
export class MeetingsMcpClient {
  private readonly url: string;
  private readonly toolPrefix: string;
  private readonly tokens: TokenManager;
  private readonly clientFactory: (token: string) => Promise<MeetingsClientLike>;
  private client: MeetingsClientLike | null = null;
  private connectingForToken: string | null = null;

  constructor(tokens: TokenManager, opts: MeetingsClientOptions) {
    if (!opts.url) {
      throw new Error("Meetings MCP URL is required (WEBEX_MEETINGS_MCP_URL).");
    }
    this.url = opts.url;
    this.toolPrefix = opts.toolPrefix ?? "meetings_";
    this.tokens = tokens;
    this.clientFactory = opts.clientFactory ?? this.defaultClientFactory.bind(this);
  }

  public getToolPrefix(): string {
    return this.toolPrefix;
  }

  /**
   * Lists upstream tools. Returns prefixed names plus the original upstream
   * names so the bridge can route call_tool back. Reuses the cached client
   * when possible.
   */
  public async listTools(): Promise<Array<UpstreamTool & { prefixedName: string }>> {
    return this.withRetry(async (client) => {
      const res = await client.listTools();
      const out = res.tools.map((t) => ({ ...t, prefixedName: this.toolPrefix + t.name }));
      return out;
    });
  }

  /**
   * Calls an upstream tool. Accepts either the prefixed bridge name
   * (`meetings_create_meeting`) or the raw upstream name.
   */
  public async callTool(
    nameOrPrefixedName: string,
    args: Record<string, unknown> = {}
  ): Promise<unknown> {
    const upstreamName = nameOrPrefixedName.startsWith(this.toolPrefix)
      ? nameOrPrefixedName.slice(this.toolPrefix.length)
      : nameOrPrefixedName;
    return this.withRetry((client) =>
      client.callTool({ name: upstreamName, arguments: args })
    );
  }

  public async close(): Promise<void> {
    if (this.client) {
      try {
        await this.client.close();
      } catch {
        // Closing failures are non-fatal; the client is already discarded.
      }
      this.client = null;
    }
  }

  private async getClient(): Promise<MeetingsClientLike> {
    const token = await this.tokens.getAccessToken();
    // If we have a cached client built with the same token, reuse it.
    if (this.client && this.connectingForToken === token) {
      return this.client;
    }
    // Otherwise, drop any stale client and build a fresh one.
    if (this.client) {
      try {
        await this.client.close();
      } catch {
        /* ignored */
      }
      this.client = null;
    }
    this.client = await this.clientFactory(token);
    this.connectingForToken = token;
    return this.client;
  }

  private async withRetry<T>(
    fn: (client: MeetingsClientLike) => Promise<T>
  ): Promise<T> {
    const client = await this.getClient();
    try {
      return await fn(client);
    } catch (err) {
      if (!isUnauthorized(err)) throw err;
      // 401 path: refresh once, rebuild the client, retry once.
      try {
        await this.tokens.refresh();
      } catch (refreshErr: any) {
        throw new Error(
          `Upstream returned 401 and token refresh failed: ${
            refreshErr?.message || "unknown error"
          }`
        );
      }
      await this.close();
      const client2 = await this.getClient();
      return fn(client2);
    }
  }

  private async defaultClientFactory(token: string): Promise<MeetingsClientLike> {
    const transport = new StreamableHTTPClientTransport(new URL(this.url), {
      requestInit: {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      },
    });
    const client = new Client(
      { name: "webex-mcp-bridge-meetings-client", version: "1.0.0" },
      { capabilities: {} }
    );
    await client.connect(transport);
    return {
      listTools: () => client.listTools() as Promise<{ tools: UpstreamTool[] }>,
      callTool: (args) => client.callTool(args),
      close: () => client.close(),
    };
  }
}

/** Detect a 401 / Unauthorized signal from various transports. */
export function isUnauthorized(err: unknown): boolean {
  if (!err) return false;
  const anyErr = err as Record<string, unknown>;
  const status =
    (anyErr.status as number | undefined) ??
    ((anyErr.response as Record<string, unknown> | undefined)?.status as
      | number
      | undefined) ??
    (anyErr.code as number | undefined);
  if (status === 401) return true;
  // MCP SDK surfaces transport errors with a numeric `code`.
  if (status === 403 && /unauth/i.test(String(anyErr.message || ""))) return true;
  const message = String(anyErr.message || "");
  return /\b401\b|unauthor/i.test(message);
}
