// Bypasses the bridge: connects directly to the official Webex Meetings MCP
// server with the access token loaded from the bridge's token store, and
// prints the tools/list result. Used to confirm whether tool filtering is
// happening server-side or in our bridge.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { readFileSync } from "node:fs";

const tokenPath = process.argv[2] || ".tokens/webex-oauth.json";
const tokens = JSON.parse(readFileSync(tokenPath, "utf8"));
const accessToken = tokens.access_token;
console.log("access_token length:", accessToken.length);
console.log("scopes:", tokens.scope);

const url = "https://mcp.webexapis.com/mcp/webex-meeting";
const transport = new StreamableHTTPClientTransport(new URL(url), {
  requestInit: { headers: { Authorization: `Bearer ${accessToken}` } },
});
const client = new Client(
  { name: "upstream-probe", version: "0.0.1" },
  { capabilities: {} }
);
await client.connect(transport);
const { tools } = await client.listTools();
console.log("\nupstream tool count:", tools.length);
for (const t of tools) console.log(" -", t.name);
await client.close();
process.exit(0);
