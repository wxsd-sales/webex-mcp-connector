import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const url = process.argv[2] || "http://localhost:3000/mcp";
const transport = new StreamableHTTPClientTransport(new URL(url));
const client = new Client(
  { name: "dump-tools", version: "0.0.1" },
  { capabilities: {} }
);
await client.connect(transport);
const { tools } = await client.listTools();
for (const t of tools) {
  console.log("=".repeat(70));
  console.log(`name        : ${t.name}`);
  console.log(`description : ${(t.description || "").slice(0, 100)}...`);
  console.log(`inputSchema : ${t.inputSchema ? "present" : "ABSENT"}`);
  console.log(`outputSchema: ${t.outputSchema ? "present" : "ABSENT"}`);
}
console.log("=".repeat(70));
console.log(`total tools: ${tools.length}`);
console.log(`tools with outputSchema: ${tools.filter((t) => t.outputSchema).length}`);
await client.close();
process.exit(0);
