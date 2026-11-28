import { chmod, writeFile } from "node:fs/promises";

// Offline test fixture only: Windows cannot execute a POSIX shebang directly.
export async function testNodeExecutable(path: string): Promise<string> {
  if (process.platform !== "win32") return path;
  const wrapper = `${path}.cmd`;
  await writeFile(wrapper, `@echo off\r\n"${process.execPath}" "${path}" %*\r\n`);
  return wrapper;
}

export async function writeTestClaude(path: string): Promise<string> {
  await writeFile(
    path,
    `#!/usr/bin/env node
if (process.argv.includes("--version")) console.log("2.1.231 (Claude Code)");
else if (process.argv.includes("auth")) process.stdout.write(JSON.stringify({
  loggedIn: true, email: "claude@example.com", subscriptionType: "max"
}));
else {
  const readline = require("node:readline");
  const models = [
    { value: "default", resolvedModel: "claude-opus-5", displayName: "Claude Opus 5", description: "Offline fixture", supportedEffortLevels: ["low", "medium", "high", "xhigh", "max"] },
    { value: "claude-fable-5", displayName: "Claude Fable 5", description: "Offline fixture", supportedEffortLevels: ["low", "medium", "high"] },
    { value: "claude-sonnet-5", displayName: "Claude Sonnet 5", description: "Offline fixture", supportedEffortLevels: ["low", "medium", "high"] },
  ];
  readline.createInterface({ input: process.stdin }).on("line", (line) => {
    const request = JSON.parse(line);
    if (request.type === "control_request") {
      process.stdout.write(JSON.stringify({ type: "control_response", response: {
        subtype: "success", request_id: request.request_id,
        response: request.request.subtype === "initialize" ? { models, commands: [], agents: [] } : {},
      } }) + String.fromCharCode(10));
    }
  });
}
`,
  );
  await chmod(path, 0o755);
  return testNodeExecutable(path);
}

// Offline synthetic ACP agent: newline-delimited JSON-RPC; logs what it receives to FAKE_ACP_LOG.
export const FAKE_ACP_AGENT = String.raw`
const fs = require("node:fs");
if (process.argv.includes("--version")) { console.log("opencode 1.2.3"); process.exit(0); }
const readline = require("node:readline");
const log = (entry) => fs.appendFileSync(process.env.FAKE_ACP_LOG, JSON.stringify(entry) + "\n");
const send = (message) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n");
const waiting = new Map();
let nextId = 100;
let sessions = 0;
let pendingPrompt = null;
const request = (method, params) => new Promise((resolve) => {
  const id = nextId++;
  waiting.set(id, resolve);
  send({ id, method, params });
});
const update = (sessionId, value) => send({ method: "session/update", params: { sessionId, update: value } });
const models = (current) => [{
  id: "model", name: "Model", category: "model", type: "select", currentValue: current,
  options: [
    { value: "m-fast", name: "Fast" },
    { group: "more", name: "More", options: [{ value: "m-pro", name: "Pro", description: "Bigger" }] },
  ],
}];
async function prompt(message) {
  const { sessionId } = message.params;
  const [scenario, inside, outside] = message.params.prompt[0].text.split("|");
  if (scenario === "hello") {
    update(sessionId, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Hi " } });
    update(sessionId, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "there" } });
    return send({ id: message.id, result: { stopReason: "end_turn" } });
  }
  if (scenario === "edit") {
    const options = [
      { optionId: "yes", name: "Allow", kind: "allow_once" },
      { optionId: "no", name: "Reject", kind: "reject_once" },
    ];
    update(sessionId, { sessionUpdate: "tool_call", toolCallId: "t1", title: "Edit inside", kind: "edit", status: "pending", locations: [{ path: inside }] });
    log({ permission: "inside", answer: await request("session/request_permission", { sessionId, toolCall: { toolCallId: "t1" }, options }) });
    update(sessionId, { sessionUpdate: "tool_call", toolCallId: "t2", title: "Edit outside", kind: "edit", status: "pending", locations: [{ path: outside }] });
    log({ permission: "outside", answer: await request("session/request_permission", { sessionId, toolCall: { toolCallId: "t2" }, options }) });
    update(sessionId, { sessionUpdate: "tool_call", toolCallId: "t3", title: "Run tests", kind: "execute", status: "pending", rawInput: { command: "npm test" } });
    log({ permission: "execute", answer: await request("session/request_permission", { sessionId, toolCall: { toolCallId: "t3" }, options }) });
    log({ write: "outside", answer: await request("fs/write_text_file", { sessionId, path: outside, content: "nope" }) });
    log({ write: "inside", answer: await request("fs/write_text_file", { sessionId, path: inside, content: "ok" }) });
    update(sessionId, { sessionUpdate: "tool_call_update", toolCallId: "t1", status: "completed" });
    return send({ id: message.id, result: { stopReason: "end_turn" } });
  }
  if (scenario === "wait") pendingPrompt = message.id;
}
readline.createInterface({ input: process.stdin }).on("line", (line) => {
  const message = JSON.parse(line);
  log({ received: message });
  if (!message.method) {
    const resolve = waiting.get(message.id);
    waiting.delete(message.id);
    if (resolve) resolve(message.error ? { error: message.error.message } : message.result);
    return;
  }
  if (message.method === "initialize") {
    return send({ id: message.id, result: {
      protocolVersion: Number(process.env.FAKE_ACP_VERSION || 1),
      agentCapabilities: { loadSession: false }, authMethods: [],
    } });
  }
  if (message.method === "session/new") {
    sessions += 1;
    return send({ id: message.id, result: { sessionId: "sess-" + sessions, configOptions: models("m-fast") } });
  }
  if (message.method === "session/set_config_option") {
    return send({ id: message.id, result: { configOptions: models(message.params.value) } });
  }
  if (message.method === "session/prompt") return void prompt(message);
  if (message.method === "session/cancel" && pendingPrompt !== null) {
    send({ id: pendingPrompt, result: { stopReason: "cancelled" } });
    pendingPrompt = null;
  }
});
`;

export async function writeTestAcpAgent(path: string): Promise<string> {
  await writeFile(path, `#!/usr/bin/env node\n${FAKE_ACP_AGENT}`);
  await chmod(path, 0o755);
  return testNodeExecutable(path);
}
