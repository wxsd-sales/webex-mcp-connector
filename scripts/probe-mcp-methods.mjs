// Calls each common MCP method against the bridge and reports which ones
// succeed vs error. Used to find -32601 surface gaps that show up in
// MCP Inspector tabs.
//
// Usage: node scripts/probe-mcp-methods.mjs [url]
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const url = process.argv[2] || "http://localhost:3000/mcp";

const transport = new StreamableHTTPClientTransport(new URL(url));
const client = new Client(
  { name: "method-probe", version: "0.0.1" },
  { capabilities: {} }
);
await client.connect(transport);

const methods = [
  ["tools/list",                    () => client.listTools()],
  ["resources/list",                () => client.listResources()],
  ["resources/templates/list",      () => client.listResourceTemplates()],
  ["prompts/list",                  () => client.listPrompts()],
  ["ping",                          () => client.ping()],
];

const results = [];
for (const [name, fn] of methods) {
  try {
    const r = await fn();
    results.push({ method: name, ok: true, summary: summarize(r) });
  } catch (err) {
    results.push({
      method: name,
      ok: false,
      code: err?.code,
      message: String(err?.message || err).slice(0, 160),
    });
  }
}

console.log(JSON.stringify(results, null, 2));
await client.close();
process.exit(0);

function summarize(r) {
  if (!r) return null;
  if (Array.isArray(r.tools)) return `tools=${r.tools.length}`;
  if (Array.isArray(r.resources)) return `resources=${r.resources.length}`;
  if (Array.isArray(r.resourceTemplates)) return `resourceTemplates=${r.resourceTemplates.length}`;
  if (Array.isArray(r.prompts)) return `prompts=${r.prompts.length}`;
  return Object.keys(r).join(",") || "ok";
}
