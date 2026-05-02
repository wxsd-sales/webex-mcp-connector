// Quick MCP round-trip check using the official SDK client.
// Usage:  node scripts/probe-mcp.mjs [url]
// Default URL: http://localhost:3030/mcp
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const url = process.argv[2] || "http://localhost:3030/mcp";

const transport = new StreamableHTTPClientTransport(new URL(url));
const client = new Client(
  { name: "bridge-probe", version: "0.0.1" },
  { capabilities: {} }
);
await client.connect(transport);

const { tools } = await client.listTools();
const deviceCount = tools.filter((t) => !t.name.startsWith("meetings_")).length;
const meetingCount = tools.filter((t) => t.name.startsWith("meetings_")).length;
console.log(JSON.stringify({
  totalTools: tools.length,
  deviceTools: deviceCount,
  meetingTools: meetingCount,
  sampleDeviceTools: tools
    .filter((t) => !t.name.startsWith("meetings_"))
    .slice(0, 5)
    .map((t) => t.name),
  sampleMeetingTools: tools
    .filter((t) => t.name.startsWith("meetings_"))
    .slice(0, 5)
    .map((t) => t.name),
}, null, 2));

await client.close();
process.exit(0);
