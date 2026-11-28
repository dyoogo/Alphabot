import { randomBytes, timingSafeEqual } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { z } from "zod";
import type {
  AgentModelOption,
  BotSummary,
  ConversationSnapshot,
  CreateBotInput,
  ProjectSummary,
  QueuedMessageReceipt,
  QueueSnapshot,
  SkillSummary,
  UpdateBotInput,
} from "../shared/ipc";
import { isAgentModel, isReasoningEffort } from "../shared/ipc";
import { isRecord } from "./protocol";

/**
 * Local MCP server (Streamable HTTP, JSON responses only) that lets an external AI client
 * such as Claude Code or Codex manage Alpha Studio agents. It binds to loopback, requires a
 * bearer token, rejects browser origins and is disabled until the user enables it in
 * mcp-server.json. Sending messages starts real model turns, so it has its own switch.
 */

export const MCP_CONFIG_FILE = "mcp-server.json";
export const DEFAULT_MCP_PORT = 47_821;
const SUPPORTED_PROTOCOLS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const MAX_BODY_BYTES = 1024 * 1024;
const DEFAULT_MESSAGE_LIMIT_PER_MINUTE = 6;

export interface McpServerConfig {
  version: 1;
  enabled: boolean;
  port: number;
  /** Allows alpha_send_message, which queues real (possibly paid) model turns. */
  allowMessages: boolean;
  messagesPerMinute: number;
  token: string;
}

export interface McpBackend {
  listBots(): BotSummary[];
  listModels(): AgentModelOption[];
  createBot(input: CreateBotInput): Promise<BotSummary>;
  updateBot(input: UpdateBotInput): Promise<BotSummary>;
  readConversation(botId: string): Promise<ConversationSnapshot>;
  listQueue(botId: string): QueueSnapshot;
  sendExternalMessage(input: {
    botId: string;
    text: string;
    clientName: string;
  }): Promise<QueuedMessageReceipt>;
  /** Optional so older embedders keep working; the app always provides them. */
  readAudit?(filter: { botId?: string; type?: string; limit?: number }): unknown[];
  verifyAudit?(): Promise<{ ok: boolean; entries: number; brokenAtSeq: number | null }>;
  usageFor?(botId: string): unknown;
  recordMcpCall?(tool: string, clientName: string, ok: boolean, botId?: string): void;
  listProjects?(): ProjectSummary[];
  listSkills?(): SkillSummary[];
  saveSkill?(input: {
    id?: string;
    name: string;
    description: string;
    content: string;
  }): Promise<SkillSummary>;
  projectUsage?(projectId: string): unknown;
  placeAgent?(input: {
    botId: string;
    projectId: string | null;
    reportsTo: string | null;
  }): Promise<BotSummary>;
}

export async function readMcpConfig(path: string): Promise<McpServerConfig> {
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    if (!(isMissing(error) || error instanceof SyntaxError)) throw error;
  }
  const stored = isRecord(parsed) ? parsed : {};
  const token =
    typeof stored.token === "string" && /^[A-Za-z0-9_-]{32,}$/.test(stored.token)
      ? stored.token
      : randomBytes(32).toString("base64url");
  const port =
    Number.isInteger(stored.port) && Number(stored.port) >= 1024 && Number(stored.port) <= 65_535
      ? Number(stored.port)
      : DEFAULT_MCP_PORT;
  const rate =
    Number.isInteger(stored.messagesPerMinute) &&
    Number(stored.messagesPerMinute) >= 1 &&
    Number(stored.messagesPerMinute) <= 60
      ? Number(stored.messagesPerMinute)
      : DEFAULT_MESSAGE_LIMIT_PER_MINUTE;
  const config: McpServerConfig = {
    version: 1,
    enabled: stored.enabled === true,
    port,
    allowMessages: stored.allowMessages === true,
    messagesPerMinute: rate,
    token,
  };
  if (JSON.stringify(stored) !== JSON.stringify(config)) {
    // Persist defaults and a generated token so the client configuration stays stable.
    await writeFile(path, `${JSON.stringify(config, null, 2)}\n`, {
      encoding: "utf8",
      mode: 0o600,
    });
  }
  return config;
}

interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: unknown;
}

interface ToolDefinition {
  name: string;
  description: string;
  schema: z.ZodType;
  readOnly: boolean;
  run: (args: unknown, client: string) => Promise<unknown>;
}

class ToolError extends Error {}

const botId = z.string().min(1).max(200);
const effort = z
  .string()
  .refine(isReasoningEffort, "Unsupported reasoning effort.")
  .describe("Reasoning effort supported by the model, e.g. low, medium, high.");
const model = z
  .string()
  .refine(isAgentModel, "Invalid model id.")
  .describe("Model id from alpha_list_models.");

export class AlphaMcpServer {
  readonly #backend: McpBackend;
  readonly #config: McpServerConfig;
  readonly #tools: ToolDefinition[];
  readonly #sentAt: number[] = [];
  readonly #now: () => number;
  #server: Server | null = null;

  constructor(backend: McpBackend, config: McpServerConfig, now: () => number = Date.now) {
    this.#backend = backend;
    this.#config = config;
    this.#now = now;
    this.#tools = this.#defineTools();
  }

  get port(): number | null {
    const address = this.#server?.address();
    return address && typeof address === "object" ? (address as AddressInfo).port : null;
  }

  async start(): Promise<void> {
    if (this.#server) return;
    const server = createServer((request, response) => {
      void this.#handleHttp(request, response).catch(() => {
        if (!response.headersSent)
          sendJson(response, 500, rpcError(null, -32603, "Internal error"));
        else response.end();
      });
    });
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(this.#config.port, "127.0.0.1", () => {
        server.off("error", reject);
        resolve();
      });
    });
    this.#server = server;
  }

  async stop(): Promise<void> {
    const server = this.#server;
    this.#server = null;
    if (!server) return;
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  async #handleHttp(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    if (url.pathname !== "/mcp") return sendText(response, 404, "Not found");
    // Browsers always send Origin; CLI MCP clients do not. Refusing it blocks DNS rebinding.
    if (request.headers.origin !== undefined) return sendText(response, 403, "Forbidden origin");
    const host = (request.headers.host ?? "").toLowerCase();
    if (!/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(host)) {
      return sendText(response, 403, "Forbidden host");
    }
    if (!this.#authorized(request.headers.authorization)) {
      response.setHeader("WWW-Authenticate", 'Bearer realm="alpha-studio"');
      return sendText(response, 401, "Unauthorized");
    }
    if (request.method === "DELETE") return sendText(response, 204, "");
    if (request.method !== "POST") {
      response.setHeader("Allow", "POST, DELETE");
      return sendText(response, 405, "Method not allowed");
    }
    const contentType = request.headers["content-type"] ?? "";
    if (!contentType.toLowerCase().startsWith("application/json")) {
      return sendText(response, 415, "Expected application/json");
    }

    let body: unknown;
    try {
      body = JSON.parse(await readBody(request));
    } catch (error) {
      if (error instanceof BodyTooLargeError) return sendText(response, 413, "Body too large");
      return sendJson(response, 400, rpcError(null, -32700, "Parse error"));
    }

    const clientName = clientLabel(request.headers["user-agent"]);
    const batch = Array.isArray(body);
    const messages: unknown[] = Array.isArray(body) ? body : [body];
    if (messages.length === 0 || messages.length > 32) {
      return sendJson(response, 400, rpcError(null, -32600, "Invalid request"));
    }
    const replies: unknown[] = [];
    for (const message of messages) {
      const reply = await this.#dispatch(message, clientName);
      if (reply) replies.push(reply);
    }
    if (replies.length === 0) return sendText(response, 202, "");
    sendJson(response, 200, batch ? replies : replies[0]);
  }

  #authorized(header: string | undefined): boolean {
    if (!header?.startsWith("Bearer ")) return false;
    const given = Buffer.from(header.slice(7).trim());
    const expected = Buffer.from(this.#config.token);
    return given.length === expected.length && timingSafeEqual(given, expected);
  }

  async #dispatch(message: unknown, clientName: string): Promise<unknown | null> {
    if (!isRecord(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string") {
      // Responses from the client (we never send requests) and malformed input.
      if (isRecord(message) && ("result" in message || "error" in message)) return null;
      return rpcError(null, -32600, "Invalid request");
    }
    const request = message as unknown as JsonRpcRequest;
    const isNotification = !("id" in message) || request.id === undefined;
    const id = isNotification ? null : (request.id ?? null);
    if (isNotification) return null;

    switch (request.method) {
      case "initialize": {
        const requested = isRecord(request.params) ? request.params.protocolVersion : undefined;
        const protocolVersion =
          typeof requested === "string" && SUPPORTED_PROTOCOLS.includes(requested)
            ? requested
            : SUPPORTED_PROTOCOLS[0];
        return rpcResult(id, {
          protocolVersion,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: "alpha-studio", title: "Alpha Studio AI", version: "0.1.0" },
          instructions: [
            "Manage Alpha Studio AI agents. Each agent has its own private chat and workspace.",
            "Agents can message each other with their built-in openbot.send_message tool.",
            "Creating or editing agents never starts a model turn. alpha_send_message does,",
            "and is only available when the user enabled allowMessages in mcp-server.json.",
          ].join(" "),
        });
      }
      case "ping":
        return rpcResult(id, {});
      case "tools/list":
        return rpcResult(id, {
          tools: this.#tools.map((tool) => ({
            name: tool.name,
            description: tool.description,
            inputSchema: z.toJSONSchema(tool.schema, { io: "input" }),
            annotations: { readOnlyHint: tool.readOnly, destructiveHint: false },
          })),
        });
      case "tools/call":
        return rpcResult(id, await this.#callTool(request.params, clientName));
      default:
        return rpcError(id, -32601, `Method not found: ${request.method}`);
    }
  }

  async #callTool(params: unknown, clientName: string): Promise<unknown> {
    const name = isRecord(params) ? params.name : undefined;
    const tool = this.#tools.find((candidate) => candidate.name === name);
    if (!tool) return toolFailure(`Unknown tool: ${String(name)}`);
    const parsed = tool.schema.safeParse(isRecord(params) ? (params.arguments ?? {}) : {});
    if (!parsed.success) {
      return toolFailure(
        `Invalid arguments: ${parsed.error.issues.map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`).join("; ")}`,
      );
    }
    const botIdArg =
      isRecord(parsed.data) && typeof parsed.data.botId === "string"
        ? parsed.data.botId
        : undefined;
    try {
      const result = await tool.run(parsed.data, clientName);
      this.#backend.recordMcpCall?.(tool.name, clientName, true, botIdArg);
      return {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        structuredContent: isRecord(result) ? result : { result },
      };
    } catch (error) {
      this.#backend.recordMcpCall?.(tool.name, clientName, false, botIdArg);
      return toolFailure(error instanceof Error ? error.message : String(error));
    }
  }

  #defineTools(): ToolDefinition[] {
    const backend = this.#backend;
    const requireBot = (id: string) => {
      const bot = backend.listBots().find((candidate) => candidate.id === id);
      if (!bot) throw new ToolError(`Unknown agent: ${id}`);
      return bot;
    };
    return [
      {
        name: "alpha_list_agents",
        description: "List Alpha Studio agents with their role, model and queue state.",
        schema: z.object({}),
        readOnly: true,
        run: async () => ({ agents: backend.listBots().map((bot) => publicBot(bot, backend)) }),
      },
      {
        name: "alpha_list_projects",
        description:
          "List projects and each project's agent hierarchy (who reports to whom). Projects are created by the user in the app.",
        schema: z.object({}),
        readOnly: true,
        run: async () => {
          const bots = backend.listBots();
          const projects = backend.listProjects?.() ?? [];
          return {
            projects: projects.map((project) => ({
              ...project,
              autonomy: project.autonomy ?? "accept-edits",
              usage: backend.projectUsage?.(project.id) ?? null,
              agents: bots
                .filter((bot) => bot.projectId === project.id)
                .map((bot) => ({
                  id: bot.id,
                  name: bot.name,
                  role: bot.role,
                  reportsTo: bot.reportsTo ?? null,
                })),
            })),
            unassignedAgents: bots
              .filter((bot) => !bot.projectId)
              .map((bot) => ({ id: bot.id, name: bot.name })),
          };
        },
      },
      {
        name: "alpha_list_skills",
        description:
          "List the skill library (name, description, size) and which agents hold each skill.",
        schema: z.object({}),
        readOnly: true,
        run: async () => ({
          skills: (backend.listSkills?.() ?? []).map((skill) => ({
            id: skill.id,
            name: skill.name,
            description: skill.description,
            source: skill.source,
            characters: skill.content.length,
            agents: backend
              .listBots()
              .filter((bot) => bot.skillIds?.includes(skill.id))
              .map((bot) => bot.name),
          })),
        }),
      },
      {
        name: "alpha_save_skill",
        description:
          "Create a skill (or update one by id): reusable instructions agents load on demand. Assign it with alpha_update_agent skillIds.",
        schema: z.object({
          id: z.string().max(200).optional(),
          name: z.string().trim().min(1).max(60),
          description: z.string().max(200).optional(),
          content: z.string().trim().min(1).max(20_000),
        }),
        readOnly: false,
        run: async (args) => {
          const input = args as {
            id?: string;
            name: string;
            description?: string;
            content: string;
          };
          if (!backend.saveSkill) throw new ToolError("Skills are not available.");
          const skill = await backend.saveSkill({
            ...(input.id ? { id: input.id } : {}),
            name: input.name,
            description: input.description ?? "",
            content: input.content,
          });
          return { skill: { id: skill.id, name: skill.name, description: skill.description } };
        },
      },
      {
        name: "alpha_list_models",
        description: "List the models discovered from the connected Codex and Claude accounts.",
        schema: z.object({}),
        readOnly: true,
        run: async () => ({
          models: backend.listModels().map((option) => ({
            id: option.id,
            name: option.name,
            description: option.description,
            isDefault: option.isDefault ?? false,
            supportedReasoningEfforts: option.supportedReasoningEfforts,
            defaultReasoningEffort: option.defaultReasoningEffort,
          })),
        }),
      },
      {
        name: "alpha_create_agent",
        description:
          "Create a new agent with its own chat and workspace. Does not start a model turn.",
        schema: z.object({
          name: z.string().trim().min(1).max(80),
          role: z.string().max(120).optional().describe("Short specialty, e.g. QA or Tech Lead."),
          instructions: z
            .string()
            .max(2_000)
            .optional()
            .describe("Standing instructions for the agent."),
          provider: z.enum(["codex", "claude"]).optional(),
          model: model.optional(),
          reasoningEffort: effort.optional(),
          projectId: z
            .string()
            .max(200)
            .nullable()
            .optional()
            .describe(
              "Project id from alpha_list_projects; null removes the agent from its project.",
            ),
          reportsTo: z
            .string()
            .max(200)
            .nullable()
            .optional()
            .describe(
              "Id of the agent's boss in the same project; null makes it a top-level agent.",
            ),
        }),
        readOnly: false,
        run: async (args) => {
          const input = args as {
            name: string;
            role?: string;
            instructions?: string;
            provider?: "codex" | "claude";
            model?: string;
            reasoningEffort?: string;
            projectId?: string | null;
            reportsTo?: string | null;
          };
          const bot = await backend.createBot({
            projectId: input.projectId ?? null,
            reportsTo: input.reportsTo ?? null,
            name: input.name,
            role: input.role,
            description: input.instructions,
            provider: input.provider,
            model: input.model,
            reasoningEffort: input.reasoningEffort as CreateBotInput["reasoningEffort"],
          });
          return { agent: publicBot(bot, backend) };
        },
      },
      {
        name: "alpha_update_agent",
        description:
          "Edit an agent's name, role, standing instructions, model, effort or project folders. " +
          "Project folders must be inside allowedProjectRoots chosen by the user in security-policy.json. Does not start a turn.",
        schema: z.object({
          botId,
          name: z.string().trim().min(1).max(80).optional(),
          role: z.string().max(120).optional(),
          instructions: z.string().max(2_000).optional(),
          model: model.optional(),
          reasoningEffort: effort.optional(),
          projectRoots: z
            .array(z.string().min(1).max(1_000))
            .max(16)
            .optional()
            .describe(
              "Absolute folders the agent may read and change, replacing the current list.",
            ),
          skillIds: z
            .array(z.string().max(200))
            .max(50)
            .optional()
            .describe("Skill ids from alpha_list_skills, replacing the agent's current list."),
          coordinatorOnly: z
            .literal(true)
            .optional()
            .describe(
              "Set true to block edits and commands so the agent must delegate. Only the user can turn it off in the app.",
            ),
          projectId: z
            .string()
            .max(200)
            .nullable()
            .optional()
            .describe(
              "Project id from alpha_list_projects; null removes the agent from its project.",
            ),
          reportsTo: z
            .string()
            .max(200)
            .nullable()
            .optional()
            .describe(
              "Id of the agent's boss in the same project; null makes it a top-level agent.",
            ),
        }),
        readOnly: false,
        run: async (args) => {
          const input = args as {
            botId: string;
            name?: string;
            role?: string;
            instructions?: string;
            model?: string;
            reasoningEffort?: string;
            projectRoots?: string[];
            coordinatorOnly?: true;
            skillIds?: string[];
            projectId?: string | null;
            reportsTo?: string | null;
          };
          requireBot(input.botId);
          const bot = await backend.updateBot({
            botId: input.botId,
            name: input.name,
            role: input.role,
            description: input.instructions,
            model: input.model,
            reasoningEffort: input.reasoningEffort as UpdateBotInput["reasoningEffort"],
            projectRoots: input.projectRoots,
            coordinatorOnly: input.coordinatorOnly,
            skillIds: input.skillIds,
          });
          if (input.projectId !== undefined || input.reportsTo !== undefined) {
            if (!backend.placeAgent) throw new ToolError("Projects are not available.");
            const placed = await backend.placeAgent({
              botId: input.botId,
              projectId: input.projectId === undefined ? (bot.projectId ?? null) : input.projectId,
              reportsTo: input.reportsTo === undefined ? (bot.reportsTo ?? null) : input.reportsTo,
            });
            return { agent: publicBot(placed, backend) };
          }
          return { agent: publicBot(bot, backend) };
        },
      },
      {
        name: "alpha_read_conversation",
        description: "Read the latest messages of one agent's individual chat.",
        schema: z.object({
          botId,
          limit: z.number().int().min(1).max(100).optional().describe("Default 20."),
        }),
        readOnly: true,
        run: async (args) => {
          const input = args as { botId: string; limit?: number };
          requireBot(input.botId);
          const snapshot = await backend.readConversation(input.botId);
          return {
            botId: snapshot.botId,
            activeTurnId: snapshot.activeTurnId,
            messages: snapshot.messages.slice(-(input.limit ?? 20)).map((message) => ({
              id: message.id,
              author: message.author,
              senderBotId: message.senderBotId ?? null,
              status: message.status,
              createdAt: message.createdAt,
              text: message.text,
            })),
          };
        },
      },
      {
        name: "alpha_read_audit",
        description:
          "Read the tamper-evident audit log: messages, turns, tools, approvals, commands, file changes and budget stops. " +
          "Entries hold metadata and hashes, not message contents.",
        schema: z.object({
          botId: botId.optional(),
          type: z.string().max(40).optional().describe("e.g. command.executed, approval.decided"),
          limit: z.number().int().min(1).max(500).optional().describe("Default 50."),
          verify: z.boolean().optional().describe("Also recompute the hash chain."),
        }),
        readOnly: true,
        run: async (args) => {
          const input = args as { botId?: string; type?: string; limit?: number; verify?: boolean };
          if (!backend.readAudit) throw new ToolError("The audit log is not available.");
          return {
            entries: backend.readAudit({
              botId: input.botId,
              type: input.type,
              limit: input.limit,
            }),
            ...(input.verify && backend.verifyAudit
              ? { integrity: await backend.verifyAudit() }
              : {}),
          };
        },
      },
      {
        name: "alpha_get_usage",
        description:
          "Show one agent's budget use (turns, teammate messages, reported tokens), the limits and its security scope.",
        schema: z.object({ botId }),
        readOnly: true,
        run: async (args) => {
          const input = args as { botId: string };
          requireBot(input.botId);
          if (!backend.usageFor) throw new ToolError("Usage tracking is not available.");
          return { usage: backend.usageFor(input.botId) };
        },
      },
      {
        name: "alpha_send_message",
        description:
          "Queue a message in one agent's chat. This starts a real model turn on the user's account. " +
          "To make agents talk, ask one agent to contact another; agents use openbot.send_message.",
        schema: z.object({ botId, text: z.string().trim().min(1).max(20_000) }),
        readOnly: false,
        run: async (args, clientName) => {
          const input = args as { botId: string; text: string };
          if (!this.#config.allowMessages) {
            throw new ToolError(
              "Sending messages is disabled. The user must set allowMessages to true in mcp-server.json and restart Alpha Studio AI.",
            );
          }
          requireBot(input.botId);
          const now = this.#now();
          while (this.#sentAt.length && now - (this.#sentAt[0] ?? 0) >= 60_000)
            this.#sentAt.shift();
          if (this.#sentAt.length >= this.#config.messagesPerMinute) {
            throw new ToolError(
              `Rate limit reached: at most ${this.#config.messagesPerMinute} messages per minute.`,
            );
          }
          this.#sentAt.push(now);
          const receipt = await backend.sendExternalMessage({
            botId: input.botId,
            text: input.text,
            clientName,
          });
          return { receipt };
        },
      },
    ];
  }
}

function publicBot(bot: BotSummary, backend: McpBackend) {
  const queue = backend.listQueue(bot.id);
  return {
    id: bot.id,
    name: bot.name,
    role: bot.role,
    instructions: bot.description,
    model: bot.model,
    reasoningEffort: bot.reasoningEffort,
    projectRoots: bot.projectRoots ?? [],
    coordinatorOnly: bot.coordinatorOnly === true,
    projectId: bot.projectId ?? null,
    reportsTo: bot.reportsTo ?? null,
    queuePaused: queue.paused,
    pendingMessages: queue.deliveries.filter((delivery) =>
      ["queued", "starting", "running"].includes(delivery.status),
    ).length,
  };
}

function clientLabel(userAgent: string | undefined): string {
  const label = (userAgent ?? "").replace(/[^\w .:/()@+-]/g, "").trim();
  return label.slice(0, 80) || "MCP client";
}

function toolFailure(message: string) {
  return { content: [{ type: "text", text: message }], isError: true };
}

function rpcResult(id: unknown, result: unknown) {
  return { jsonrpc: "2.0", id, result };
}

function rpcError(id: unknown, code: number, message: string) {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  response.end(JSON.stringify(body));
}

function sendText(response: ServerResponse, status: number, body: string): void {
  response.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
  response.end(body);
}

class BodyTooLargeError extends Error {}

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > MAX_BODY_BYTES) throw new BodyTooLargeError();
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}
