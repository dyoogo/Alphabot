// @vitest-environment node

import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { BotSummary, ConversationSnapshot, QueueSnapshot } from "../shared/ipc";
import {
  AlphaMcpServer,
  DEFAULT_MCP_PORT,
  type McpBackend,
  type McpServerConfig,
  readMcpConfig,
} from "./mcp-server";

const TOKEN = "synthetic-token-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

function bot(id: string, name: string): BotSummary {
  return {
    id,
    name,
    role: "QA",
    description: "Synthetic instructions",
    notifications: false,
    model: "claude-haiku-5-5",
    reasoningEffort: "low",
    threadId: null,
    workspacePath: join(tmpdir(), id),
    preview: "",
    updatedAt: null,
    avatarShape: "blob",
    avatarColor: "blue",
  } as BotSummary;
}

function fakeBackend() {
  const bots: BotSummary[] = [bot("bot-qa", "QA")];
  const sent: Array<{ botId: string; text: string; clientName: string }> = [];
  const backend: McpBackend = {
    listBots: () => bots,
    listModels: () => [
      {
        id: "claude-haiku-5-5",
        name: "Haiku 5.5",
        description: "",
        defaultReasoningEffort: "low",
        supportedReasoningEfforts: ["low"],
      },
    ],
    createBot: async (input) => {
      const created = bot(`bot-${bots.length + 1}`, input.name ?? "New agent");
      created.description = input.description ?? "";
      bots.push(created);
      return created;
    },
    updateBot: async (input) => {
      const found = bots.find((item) => item.id === input.botId);
      if (!found) throw new Error("missing");
      if (input.description !== undefined) found.description = input.description;
      return found;
    },
    readConversation: async (botId): Promise<ConversationSnapshot> => ({
      botId,
      threadId: null,
      activeTurnId: null,
      revision: 1,
      messages: [
        { id: "m1", author: "user", text: "one", createdAt: "2026-01-01", status: "completed" },
        {
          id: "m2",
          author: "assistant",
          text: "two",
          createdAt: "2026-01-01",
          status: "completed",
        },
      ],
    }),
    listQueue: (botId): QueueSnapshot => ({ botId, paused: false, deliveries: [] }),
    sendExternalMessage: async (input) => {
      sent.push(input);
      return { messageId: `msg-${sent.length}`, deliveries: [] };
    },
  };
  return { backend, bots, sent };
}

let server: AlphaMcpServer | null = null;
let root: string | null = null;

afterEach(async () => {
  await server?.stop();
  server = null;
  if (root) await rm(root, { recursive: true, force: true });
  root = null;
});

async function startServer(overrides: Partial<McpServerConfig> = {}, now?: () => number) {
  const fake = fakeBackend();
  server = new AlphaMcpServer(
    fake.backend,
    {
      version: 1,
      enabled: true,
      port: 0,
      allowMessages: false,
      messagesPerMinute: 2,
      token: TOKEN,
      ...overrides,
    },
    now,
  );
  await server.start();
  return fake;
}

function post(
  body: unknown,
  headers: Record<string, string> = {},
): Promise<{ status: number; json: unknown }> {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body);
    const req = httpRequest(
      {
        host: "127.0.0.1",
        port: server?.port ?? 0,
        path: "/mcp",
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${TOKEN}`,
          "user-agent": "synthetic-client/1.0",
          ...headers,
        },
      },
      (res) => {
        let text = "";
        res.on("data", (chunk) => {
          text += chunk;
        });
        res.on("end", () => {
          let json: unknown = null;
          try {
            json = text ? JSON.parse(text) : null;
          } catch {
            json = text;
          }
          resolve({ status: res.statusCode ?? 0, json });
        });
      },
    );
    req.on("error", reject);
    req.end(payload);
  });
}

async function callTool(name: string, args: unknown) {
  const response = await post({
    jsonrpc: "2.0",
    id: 7,
    method: "tools/call",
    params: { name, arguments: args },
  });
  expect(response.status).toBe(200);
  return (response.json as { result: { isError?: boolean; content: Array<{ text: string }> } })
    .result;
}

describe("AlphaMcpServer", () => {
  it("rejects missing tokens, browser origins and foreign hosts", async () => {
    await startServer();
    const ping = { jsonrpc: "2.0", id: 1, method: "ping" };
    expect((await post(ping, { authorization: "Bearer wrong" })).status).toBe(401);
    expect((await post(ping, { origin: "https://example.test" })).status).toBe(403);
    expect((await post(ping, { host: "attacker.test" })).status).toBe(403);
    expect((await post(ping)).status).toBe(200);
  });

  it("negotiates initialize and lists tools with JSON schemas", async () => {
    await startServer();
    const init = await post({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t" } },
    });
    expect(init.json).toMatchObject({
      result: { protocolVersion: "2025-06-18", capabilities: { tools: {} } },
    });
    expect((await post({ jsonrpc: "2.0", method: "notifications/initialized" })).status).toBe(202);
    const list = await post({ jsonrpc: "2.0", id: 2, method: "tools/list" });
    const tools = (
      list.json as { result: { tools: Array<{ name: string; inputSchema: unknown }> } }
    ).result.tools;
    expect(tools.map((tool) => tool.name)).toEqual([
      "alpha_list_agents",
      "alpha_list_projects",
      "alpha_list_skills",
      "alpha_save_skill",
      "alpha_list_models",
      "alpha_create_agent",
      "alpha_update_agent",
      "alpha_read_conversation",
      "alpha_read_audit",
      "alpha_get_usage",
      "alpha_send_message",
    ]);
    // Writing a skill changes what agents load, so it must never be advertised as read-only.
    const annotated = tools as Array<{ name: string; annotations?: { readOnlyHint?: boolean } }>;
    expect(annotated.find((tool) => tool.name === "alpha_list_skills")?.annotations).toMatchObject({
      readOnlyHint: true,
    });
    expect(annotated.find((tool) => tool.name === "alpha_save_skill")?.annotations).toMatchObject({
      readOnlyHint: false,
    });
    expect(tools.find((tool) => tool.name === "alpha_create_agent")?.inputSchema).toMatchObject({
      type: "object",
      required: ["name"],
    });
  });

  it("creates and edits agents without starting turns", async () => {
    const fake = await startServer();
    const created = await callTool("alpha_create_agent", {
      name: "Docs writer",
      instructions: "Write concise docs.",
    });
    expect(created.isError).toBeUndefined();
    expect(fake.bots.map((item) => item.name)).toContain("Docs writer");
    const updated = await callTool("alpha_update_agent", {
      botId: "bot-qa",
      instructions: "Run the regression suite.",
    });
    expect(updated.isError).toBeUndefined();
    expect(fake.bots[0]?.description).toBe("Run the regression suite.");
    expect((await callTool("alpha_update_agent", { botId: "nope" })).isError).toBe(true);
    expect((await callTool("alpha_create_agent", { name: "" })).isError).toBe(true);
    expect(fake.sent).toHaveLength(0);
  });

  it("exposes audit and usage read-only and records each call", async () => {
    const fake = fakeBackend();
    const calls: string[] = [];
    fake.backend.readAudit = (filter) => [{ seq: 1, type: "turn.started", botId: filter.botId }];
    fake.backend.verifyAudit = async () => ({ ok: true, entries: 1, brokenAtSeq: null });
    fake.backend.usageFor = (id) => ({ botId: id, turnsLastHour: 0 });
    fake.backend.recordMcpCall = (tool, _client, ok) => calls.push(`${tool}:${ok}`);
    server = new AlphaMcpServer(fake.backend, {
      version: 1,
      enabled: true,
      port: 0,
      allowMessages: false,
      messagesPerMinute: 2,
      token: TOKEN,
    });
    await server.start();
    const audit = await callTool("alpha_read_audit", { botId: "bot-qa", verify: true });
    expect(JSON.parse(audit.content[0]?.text ?? "{}")).toMatchObject({
      entries: [{ type: "turn.started", botId: "bot-qa" }],
      integrity: { ok: true },
    });
    const usage = await callTool("alpha_get_usage", { botId: "bot-qa" });
    expect(JSON.parse(usage.content[0]?.text ?? "{}").usage).toMatchObject({ botId: "bot-qa" });
    expect((await callTool("alpha_get_usage", { botId: "missing" })).isError).toBe(true);
    expect(calls).toEqual([
      "alpha_read_audit:true",
      "alpha_get_usage:true",
      "alpha_get_usage:false",
    ]);
  });

  it("lets MCP clients turn coordinate-only on but never off", async () => {
    const fake = await startServer();
    let received: unknown = null;
    fake.backend.updateBot = async (input) => {
      received = input;
      return fake.bots[0] as BotSummary;
    };
    expect(
      (await callTool("alpha_update_agent", { botId: "bot-qa", coordinatorOnly: true })).isError,
    ).toBeUndefined();
    expect(received).toMatchObject({ botId: "bot-qa", coordinatorOnly: true });
    expect(
      (await callTool("alpha_update_agent", { botId: "bot-qa", coordinatorOnly: false })).isError,
    ).toBe(true);
  });

  it("lists projects with their mode and hierarchy", async () => {
    const fake = await startServer();
    fake.bots.push({
      ...fake.bots[0],
      id: "bot-dev",
      name: "Dev",
      projectId: "p1",
      reportsTo: "bot-qa",
    } as BotSummary);
    (fake.bots[0] as BotSummary).projectId = "p1";
    fake.backend.listProjects = () => [
      {
        id: "p1",
        name: "Alpha Teste",
        folder: "C:/x",
        createdAt: "2026-11-27",
        autonomy: "manual",
      },
    ];
    const result = await callTool("alpha_list_projects", {});
    expect(JSON.parse(result.content[0]?.text ?? "{}")).toMatchObject({
      projects: [
        {
          name: "Alpha Teste",
          autonomy: "manual",
          agents: [
            { id: "bot-qa", reportsTo: null },
            { id: "bot-dev", reportsTo: "bot-qa" },
          ],
        },
      ],
      unassignedAgents: [],
    });
  });

  it("reads a limited slice of one agent's chat", async () => {
    await startServer();
    const result = await callTool("alpha_read_conversation", { botId: "bot-qa", limit: 1 });
    expect(JSON.parse(result.content[0]?.text ?? "{}").messages).toEqual([
      expect.objectContaining({ id: "m2", text: "two" }),
    ]);
  });

  it("refuses to send messages unless explicitly allowed", async () => {
    const fake = await startServer();
    const result = await callTool("alpha_send_message", { botId: "bot-qa", text: "hello" });
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toContain("allowMessages");
    expect(fake.sent).toHaveLength(0);
  });

  it("sends with external provenance and enforces the rate limit", async () => {
    let clock = 1_000_000;
    const fake = await startServer({ allowMessages: true }, () => clock);
    expect((await callTool("alpha_send_message", { botId: "bot-qa", text: "a" })).isError).toBe(
      undefined,
    );
    await callTool("alpha_send_message", { botId: "bot-qa", text: "b" });
    const limited = await callTool("alpha_send_message", { botId: "bot-qa", text: "c" });
    expect(limited.isError).toBe(true);
    clock += 60_000;
    await callTool("alpha_send_message", { botId: "bot-qa", text: "d" });
    expect(fake.sent).toEqual([
      { botId: "bot-qa", text: "a", clientName: "synthetic-client/1.0" },
      { botId: "bot-qa", text: "b", clientName: "synthetic-client/1.0" },
      { botId: "bot-qa", text: "d", clientName: "synthetic-client/1.0" },
    ]);
  });
});

describe("readMcpConfig", () => {
  it("creates a disabled config with a stable generated token", async () => {
    root = await mkdtemp(join(tmpdir(), "alpha-mcp-config-"));
    const path = join(root, "mcp-server.json");
    const first = await readMcpConfig(path);
    expect(first).toMatchObject({
      enabled: false,
      allowMessages: false,
      port: DEFAULT_MCP_PORT,
    });
    expect(first.token.length).toBeGreaterThanOrEqual(32);
    const second = await readMcpConfig(path);
    expect(second.token).toBe(first.token);
    expect(JSON.parse(await readFile(path, "utf8")).token).toBe(first.token);
    expect((await stat(path)).isFile()).toBe(true);
  });
});
