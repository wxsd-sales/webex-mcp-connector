// End-to-end exercise of the bridge's proxied Webex Meetings MCP tools.
// 1. list_meetings (before)
// 2. create_meeting
// 3. list_meetings (after, expect +1)
// 4. get_meeting_status for the created meeting
// 5. delete_meeting (cleanup)
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const url = process.argv[2] || "http://localhost:3000/mcp";

const transport = new StreamableHTTPClientTransport(new URL(url));
const client = new Client(
  { name: "e2e-meetings", version: "0.0.1" },
  { capabilities: {} }
);
await client.connect(transport);

const banner = (s) => console.log("\n" + "═".repeat(72) + "\n" + s + "\n" + "═".repeat(72));

// ---- 0. tools/list with outputSchema sample ----------------------------------
banner("0. tools/list — confirm outputSchema for webex-list-meetings");
const { tools } = await client.listTools();
const listTool = tools.find((t) => t.name === "meetings_webex-list-meetings");
console.log(JSON.stringify(listTool.outputSchema, null, 2).slice(0, 1200) + "...");

// ---- 1. list meetings (before) ----------------------------------------------
banner("1. meetings_webex-list-meetings — BEFORE create");
const before = await client.callTool({
  name: "meetings_webex-list-meetings",
  arguments: { max: 10 },
});
const beforeData = before.structuredContent ?? extractFromContent(before);
console.log("isError:", before.isError === true);
console.log("count   :", beforeData?.data?.count);
console.log("titles  :", (beforeData?.data?.meetings || []).map((m) => m.title));

// ---- 2. create a meeting ----------------------------------------------------
banner("2. meetings_webex-create-meeting");
// create-meeting was not in the granted scope set; we fall back gracefully.
const createTool = tools.find((t) => t.name === "meetings_webex-create-meeting");
let createdMeetingId = null;
if (!createTool) {
  console.log("create tool not exposed (likely missing meeting:schedules_write — but we have it). Listing tools…");
  console.log(tools.map((t) => t.name));
} else {
  const start = new Date(Date.now() + 10 * 60 * 1000); // +10 min
  const end = new Date(start.getTime() + 30 * 60 * 1000); // +30 min
  const create = await client.callTool({
    name: "meetings_webex-create-meeting",
    arguments: {
      title: "Bridge E2E test meeting",
      start: start.toISOString(),
      end: end.toISOString(),
    },
  });
  console.log("isError:", create.isError === true);
  const createData = create.structuredContent ?? extractFromContent(create);
  console.log(JSON.stringify(createData, null, 2).slice(0, 800));
  createdMeetingId = createData?.data?.id || createData?.data?.meetingId || createData?.id;
  console.log("createdMeetingId:", createdMeetingId);
}

// ---- 3. list meetings (after) -----------------------------------------------
banner("3. meetings_webex-list-meetings — AFTER create");
const after = await client.callTool({
  name: "meetings_webex-list-meetings",
  arguments: { max: 10 },
});
const afterData = after.structuredContent ?? extractFromContent(after);
console.log("count :", afterData?.data?.count);
console.log("titles:", (afterData?.data?.meetings || []).map((m) => m.title));
const ourMeeting = (afterData?.data?.meetings || []).find(
  (m) => m.title === "Bridge E2E test meeting" || m.id === createdMeetingId
);
console.log("found created meeting:", !!ourMeeting, ourMeeting?.id || "");

// ---- 4. get_meeting_status --------------------------------------------------
const targetId = ourMeeting?.id || createdMeetingId;
if (targetId) {
  banner(`4. meetings_webex-get-meeting-status meetingId=${targetId.slice(0, 12)}…`);
  const status = await client.callTool({
    name: "meetings_webex-get-meeting-status",
    arguments: { meetingId: targetId },
  });
  console.log("isError:", status.isError === true);
  const sd = status.structuredContent ?? extractFromContent(status);
  console.log(JSON.stringify(sd, null, 2).slice(0, 1000));
}

// ---- 5. cleanup: delete meeting ---------------------------------------------
if (targetId) {
  banner(`5. cleanup: meetings_webex-delete-meeting meetingId=${targetId.slice(0, 12)}…`);
  const del = await client.callTool({
    name: "meetings_webex-delete-meeting",
    arguments: { meetingId: targetId, sendEmail: false },
  });
  console.log("isError:", del.isError === true);
  const dd = del.structuredContent ?? extractFromContent(del);
  console.log(JSON.stringify(dd, null, 2).slice(0, 600));
}

await client.close();
process.exit(0);

function extractFromContent(res) {
  if (!res || !Array.isArray(res.content)) return null;
  const text = res.content.find((c) => c.type === "text")?.text;
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
