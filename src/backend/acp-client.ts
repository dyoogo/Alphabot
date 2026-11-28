import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute } from "node:path";
import type { AgentProvider } from "./agent-client";
import { CodexAppServerClient } from "./app-server-client";
import {
  type AppServerNotification,
  type AppServerRequest,
  getRecord,
  getString,
  isRecord,
  type RequestId,
  type RpcError,
  type ThreadResponse,
  type TurnRecord,
} from "./protocol";
import { type AgentScope, classifyClaudeTool, scopeFromThreadParams } from "./security-policy";

/**
 * Adapter for agents that speak the open Agent Client Protocol (ACP, protocol version 1) over
 * stdio. It translates ACP into the App Server contract AgentService already uses, and routes
 * every permission request and file access through the Alpha Studio security policy.
 *
 * Limits: an ACP agent can still run tools internally without asking the client when its own
 * configuration allows it. Definitions mark whether that routing has been verified; AgentService
 * refuses unverified agents unless the user opted them into full access.
 */

export interface AcpAgentDefinition {
  provider: AgentProvider;
  label: string;
  executable: string;
  args: string[];
  version: string;
  /** Prefix that keeps this agent's model ids distinct, e.g. "opencode:". */
  modelPrefix: string;
  env?: NodeJS.ProcessEnv;
  /** True only after verifying the agent asks the client before every tool action. */
  clientPermissionsVerified: boolean;
}

interface ClientEvents {
  notification: [notification: AppServerNotification];
  request: [request: AppServerRequest];
  exit: [error: Error];
  diagnostic: [message: string];
}

interface ToolCallInfo {
  title: string;
  kind: string;
  locations: string[];
  rawInput: unknown;
  status: string;
  reported: boolean;
}

interface ActiveTurn {
  id: string;
  itemId: string;
  text: string;
}

interface SessionRuntime {
  id: string;
  cwd: string;
  security: AgentScope;
  model: string | null;
  modelConfigId: string | null;
  activeTurn: ActiveTurn | null;
  turns: TurnRecord[];
  toolCalls: Map<string, ToolCallInfo>;
  sessionApprovals: Set<string>;
  pendingPermissions: Set<RequestId>;
  replaying: boolean;
}

const TURN_TIMEOUT_MS = 24 * 60 * 60 * 1_000;
const ACP_PROTOCOL_VERSION = 1;

export class AcpAgentClient extends EventEmitter<ClientEvents> {
  readonly provider: AgentProvider;
  readonly #definition: AcpAgentDefinition;
  readonly #transport: CodexAppServerClient;
  readonly #sessions = new Map<string, SessionRuntime>();
  readonly #pendingUpstream = new Map<
    RequestId,
    { resolve: (value: unknown) => void; reject: (error: Error) => void }
  >();
  #agentCapabilities: Record<string, unknown> = {};
  #models: Array<{ id: string; name: string; description: string; isDefault: boolean }> | null =
    null;

  constructor(definition: AcpAgentDefinition, requestTimeoutMs = 30_000) {
    super();
    this.provider = definition.provider;
    this.#definition = definition;
    this.#transport = new CodexAppServerClient(definition.executable, requestTimeoutMs, {
      provider: definition.provider,
      label: definition.label,
      requestLabel: definition.label,
      args: definition.args,
      jsonrpc: true,
      env: definition.env,
    });
    this.#transport.on("notification", (notification) => this.#onAgentNotification(notification));
    this.#transport.on("request", (request) => {
      void this.#onAgentRequest(request).catch((error) => {
        this.#safeRespondError(request.id, -32603, String(error));
      });
    });
    this.#transport.on("diagnostic", (message) => this.emit("diagnostic", message));
    this.#transport.once("exit", (error) => this.#fail(error));
  }

  get running(): boolean {
    return this.#transport.running;
  }

  get definition(): AcpAgentDefinition {
    return this.#definition;
  }

  start(): void {
    this.#transport.start();
  }

  async stop(): Promise<void> {
    for (const pending of this.#pendingUpstream.values()) {
      pending.reject(new Error(`${this.#definition.label} stopped.`));
    }
    this.#pendingUpstream.clear();
    this.#sessions.clear();
    await this.#transport.stop();
  }

  notify(): void {
    // App Server "initialized" has no ACP equivalent.
  }

  respond(id: RequestId, result: unknown): void {
    const pending = this.#pendingUpstream.get(id);
    if (!pending) return;
    this.#pendingUpstream.delete(id);
    pending.resolve(result);
  }

  respondError(id: RequestId, error: RpcError): void {
    const pending = this.#pendingUpstream.get(id);
    if (!pending) return;
    this.#pendingUpstream.delete(id);
    pending.reject(new Error(error.message));
  }

  async request<T>(method: string, params: unknown): Promise<T> {
    switch (method) {
      case "initialize":
        return (await this.#initialize()) as T;
      case "account/read":
        // ACP has no account query; sign-in problems surface when a session starts.
        return {
          account: { type: this.#definition.provider, email: null },
          requiresOpenaiAuth: false,
        } as T;
      case "account/rateLimits/read":
        return { rateLimits: null, rateLimitsByLimitId: null } as T;
      case "plugin/list":
        return { marketplaces: [] } as T;
      case "model/list":
        return { data: await this.#listModels() } as T;
      case "thread/start": {
        const runtime = await this.#newSession(params);
        return { thread: { id: runtime.id } } as T;
      }
      case "thread/resume": {
        const threadId = requiredString(params, "threadId");
        const existing = this.#sessions.get(threadId);
        if (existing) existing.security = scopeFromThreadParams(params, [existing.cwd]);
        else await this.#loadSession(threadId, params);
        return { thread: { id: threadId } } as T;
      }
      case "thread/read":
        return (await this.#readThread(requiredString(params, "threadId"))) as T;
      case "turn/start":
        return (await this.#startTurn(params)) as T;
      case "turn/interrupt": {
        const runtime = this.#requireSession(requiredString(params, "threadId"));
        this.#transport.notify("session/cancel", { sessionId: runtime.id });
        // ACP: the client must answer pending permission requests with "cancelled".
        for (const id of runtime.pendingPermissions) {
          this.#transport.respond(id, { outcome: { outcome: "cancelled" } });
        }
        runtime.pendingPermissions.clear();
        return {} as T;
      }
      case "thread/compact/start":
        return {} as T;
      default:
        throw new Error(`${this.#definition.label} adapter does not implement ${method}.`);
    }
  }

  async #initialize(): Promise<unknown> {
    const result = await this.#transport.request<unknown>("initialize", {
      protocolVersion: ACP_PROTOCOL_VERSION,
      clientCapabilities: {
        fs: { readTextFile: true, writeTextFile: true },
        terminal: false,
      },
      clientInfo: { name: "alpha-studio-ai", title: "Alpha Studio AI", version: "0.1.11" },
    });
    if (!isRecord(result) || result.protocolVersion !== ACP_PROTOCOL_VERSION) {
      throw new Error(
        `${this.#definition.label} does not support ACP protocol version ${ACP_PROTOCOL_VERSION}.`,
      );
    }
    this.#agentCapabilities = getRecord(result, "agentCapabilities") ?? {};
    return {};
  }

  async #newSession(params: unknown, discovery = false): Promise<SessionRuntime> {
    const cwd = discovery ? tmpdir() : requiredString(params, "cwd");
    const result = await this.#transport.request<unknown>("session/new", { cwd, mcpServers: [] });
    const sessionId = getString(result, "sessionId");
    if (!sessionId) throw new Error(`${this.#definition.label} did not return a session id.`);
    const runtime = this.#register(sessionId, cwd, params, result);
    const requested = getString(params, "model");
    if (!discovery && requested) await this.#setModel(runtime, requested);
    return runtime;
  }

  async #loadSession(sessionId: string, params: unknown): Promise<SessionRuntime> {
    if (this.#agentCapabilities.loadSession !== true) {
      throw new Error(
        `${this.#definition.label} cannot reopen earlier conversations. Start a new conversation for this agent.`,
      );
    }
    const cwd = requiredString(params, "cwd");
    const runtime = this.#register(sessionId, cwd, params, null);
    runtime.replaying = true;
    try {
      const result = await this.#transport.request<unknown>(
        "session/load",
        { sessionId, cwd, mcpServers: [] },
        TURN_TIMEOUT_MS,
      );
      this.#readModelOption(runtime, result);
    } finally {
      runtime.replaying = false;
    }
    return runtime;
  }

  #register(sessionId: string, cwd: string, params: unknown, result: unknown): SessionRuntime {
    const runtime: SessionRuntime = {
      id: sessionId,
      cwd,
      security: scopeFromThreadParams(params, [cwd]),
      model: null,
      modelConfigId: null,
      activeTurn: null,
      turns: [],
      toolCalls: new Map(),
      sessionApprovals: new Set(),
      pendingPermissions: new Set(),
      replaying: false,
    };
    this.#readModelOption(runtime, result);
    this.#sessions.set(sessionId, runtime);
    return runtime;
  }

  /** Reads the model selector from ACP session config options (category "model"). */
  #readModelOption(runtime: SessionRuntime, result: unknown): void {
    const options =
      isRecord(result) && Array.isArray(result.configOptions) ? result.configOptions : [];
    const model = options.filter(isRecord).find((option) => option.category === "model");
    if (!model) return;
    runtime.modelConfigId = typeof model.id === "string" ? model.id : null;
    runtime.model = typeof model.currentValue === "string" ? model.currentValue : runtime.model;
  }

  async #listModels() {
    if (!this.#models) {
      // Opening a session reads metadata only; no prompt is sent.
      const result = await this.#transport.request<unknown>("session/new", {
        cwd: tmpdir(),
        mcpServers: [],
      });
      const options =
        isRecord(result) && Array.isArray(result.configOptions) ? result.configOptions : [];
      const model = options.filter(isRecord).find((option) => option.category === "model");
      const current = model && typeof model.currentValue === "string" ? model.currentValue : null;
      const values = flattenSelectOptions(model?.options);
      this.#models = values.map((value) => ({
        id: value.value,
        name: value.name,
        description: value.description,
        isDefault: value.value === current,
      }));
    }
    return this.#models.map((model) => ({
      model: `${this.#definition.modelPrefix}${model.id}`,
      displayName: model.name,
      description: model.description,
      isDefault: model.isDefault,
      defaultReasoningEffort: "medium",
      supportedReasoningEfforts: [],
    }));
  }

  async #setModel(runtime: SessionRuntime, requested: string): Promise<void> {
    const value = requested.startsWith(this.#definition.modelPrefix)
      ? requested.slice(this.#definition.modelPrefix.length)
      : requested;
    if (!runtime.modelConfigId || value === runtime.model) return;
    const result = await this.#transport.request<unknown>("session/set_config_option", {
      sessionId: runtime.id,
      configId: runtime.modelConfigId,
      value,
    });
    runtime.model = value;
    this.#readModelOption(runtime, result);
  }

  async #readThread(sessionId: string): Promise<ThreadResponse> {
    let runtime = this.#sessions.get(sessionId);
    if (!runtime) {
      if (this.#agentCapabilities.loadSession !== true) {
        return { thread: { id: sessionId, turns: [] } };
      }
      runtime = await this.#loadSession(sessionId, { cwd: tmpdir() });
    }
    return { thread: { id: sessionId, turns: structuredClone(runtime.turns) } };
  }

  async #startTurn(params: unknown): Promise<unknown> {
    const runtime = this.#requireSession(requiredString(params, "threadId"));
    if (runtime.activeTurn)
      throw new Error(`${this.#definition.label} already has an active turn.`);
    const requested = getString(params, "model");
    if (requested) await this.#setModel(runtime, requested);
    const clientId = getString(params, "clientUserMessageId");
    const turnId = clientId ?? randomUUID();
    const text = readInputText(params);
    const turn: ActiveTurn = { id: turnId, itemId: `${turnId}:assistant`, text: "" };
    runtime.activeTurn = turn;
    runtime.turns.push({
      id: turnId,
      status: "inProgress",
      items: [
        { id: turnId, type: "userMessage", clientId: turnId, content: [{ type: "text", text }] },
      ],
    });
    this.emit("notification", {
      method: "turn/started",
      params: { threadId: runtime.id, turn: { id: turnId, status: "inProgress" } },
    });
    void this.#transport
      .request<unknown>(
        "session/prompt",
        { sessionId: runtime.id, prompt: [{ type: "text", text }] },
        TURN_TIMEOUT_MS,
      )
      .then((result) => {
        const stopReason = getString(result, "stopReason") ?? "end_turn";
        const status =
          stopReason === "cancelled"
            ? "interrupted"
            : stopReason === "refusal"
              ? "failed"
              : "completed";
        this.#completeTurn(
          runtime,
          turn,
          status,
          status === "failed" ? `Agent stopped: ${stopReason}` : null,
        );
      })
      .catch((error) => this.#completeTurn(runtime, turn, "failed", String(error)));
    return { turn: { id: turnId, status: "inProgress" } };
  }

  #completeTurn(
    runtime: SessionRuntime,
    turn: ActiveTurn,
    status: string,
    error: string | null,
  ): void {
    if (runtime.activeTurn !== turn) return;
    runtime.activeTurn = null;
    const record = runtime.turns.find((candidate) => candidate.id === turn.id);
    if (record) {
      record.status = status;
      if (turn.text) record.items?.push({ id: turn.itemId, type: "agentMessage", text: turn.text });
    }
    this.emit("notification", {
      method: "item/completed",
      params: {
        threadId: runtime.id,
        turnId: turn.id,
        item: { id: turn.itemId, type: "agentMessage", text: turn.text },
      },
    });
    if (error) {
      this.emit("notification", {
        method: "error",
        params: { threadId: runtime.id, turnId: turn.id, message: error },
      });
    }
    this.emit("notification", {
      method: "turn/completed",
      params: { threadId: runtime.id, turn: { id: turn.id, status } },
    });
  }

  #onAgentNotification(notification: AppServerNotification): void {
    if (notification.method !== "session/update") return;
    const sessionId = getString(notification.params, "sessionId");
    const runtime = sessionId ? this.#sessions.get(sessionId) : undefined;
    const update = getRecord(notification.params, "update");
    if (!runtime || !update) return;
    const kind = getString(update, "sessionUpdate");
    const text = contentText(update.content);

    if (kind === "agent_message_chunk" && text) {
      const turn = runtime.activeTurn;
      if (turn && !runtime.replaying) {
        turn.text += text;
        this.emit("notification", {
          method: "item/agentMessage/delta",
          params: { threadId: runtime.id, turnId: turn.id, itemId: turn.itemId, delta: text },
        });
      } else {
        appendReplay(runtime, "agent", text);
      }
      return;
    }
    if (kind === "user_message_chunk" && text && runtime.replaying) {
      appendReplay(runtime, "user", text);
      return;
    }
    if (kind === "tool_call" || kind === "tool_call_update") {
      this.#trackToolCall(runtime, update);
    }
  }

  #trackToolCall(runtime: SessionRuntime, update: Record<string, unknown>): ToolCallInfo | null {
    const id = getString(update, "toolCallId");
    if (!id) return null;
    const info = runtime.toolCalls.get(id) ?? {
      title: "",
      kind: "other",
      locations: [],
      rawInput: null,
      status: "pending",
      reported: false,
    };
    if (typeof update.title === "string") info.title = update.title;
    if (typeof update.kind === "string") info.kind = update.kind;
    if (typeof update.status === "string") info.status = update.status;
    if (update.rawInput !== undefined && update.rawInput !== null) info.rawInput = update.rawInput;
    if (Array.isArray(update.locations)) {
      info.locations = update.locations
        .filter(isRecord)
        .map((location) => location.path)
        .filter((path): path is string => typeof path === "string");
    }
    runtime.toolCalls.set(id, info);

    // Report finished commands and file changes to the audit log, like Codex items.
    if (
      !info.reported &&
      (info.status === "completed" || info.status === "failed") &&
      runtime.activeTurn
    ) {
      info.reported = true;
      const item =
        info.kind === "execute"
          ? {
              id,
              type: "commandExecution",
              command: commandOf(info) ?? info.title,
              status: info.status,
            }
          : ["edit", "delete", "move"].includes(info.kind)
            ? {
                id,
                type: "fileChange",
                changes: info.locations.map((path) => ({ path })),
                status: info.status,
              }
            : null;
      if (item) {
        this.emit("notification", {
          method: "item/completed",
          params: { threadId: runtime.id, turnId: runtime.activeTurn.id, item },
        });
      }
    }
    return info;
  }

  async #onAgentRequest(request: AppServerRequest): Promise<void> {
    const sessionId = getString(request.params, "sessionId");
    const runtime = sessionId ? this.#sessions.get(sessionId) : undefined;
    if (!runtime) {
      this.#safeRespondError(request.id, -32602, "Unknown session.");
      return;
    }
    switch (request.method) {
      case "session/request_permission":
        await this.#handlePermission(runtime, request);
        return;
      case "fs/read_text_file": {
        const path = requiredString(request.params, "path");
        if (!(await this.#decide(runtime, "Read", { file_path: path })).allow) {
          this.#safeRespondError(request.id, -32000, "The user did not approve reading this file.");
          return;
        }
        let content = await readFile(path, "utf8");
        const line = request.params && isRecord(request.params) ? request.params.line : undefined;
        const limit = request.params && isRecord(request.params) ? request.params.limit : undefined;
        if (typeof line === "number" || typeof limit === "number") {
          const lines = content.split("\n");
          const start = typeof line === "number" ? Math.max(line - 1, 0) : 0;
          content = lines
            .slice(start, typeof limit === "number" ? start + limit : undefined)
            .join("\n");
        }
        this.#transport.respond(request.id, { content });
        return;
      }
      case "fs/write_text_file": {
        const path = requiredString(request.params, "path");
        const content =
          isRecord(request.params) && typeof request.params.content === "string"
            ? request.params.content
            : null;
        if (content === null || !isAbsolute(path)) {
          this.#safeRespondError(
            request.id,
            -32602,
            "An absolute path and text content are required.",
          );
          return;
        }
        if (!(await this.#decide(runtime, "Write", { file_path: path })).allow) {
          this.#safeRespondError(request.id, -32000, "The user did not approve writing this file.");
          return;
        }
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, content, "utf8");
        this.#transport.respond(request.id, null);
        return;
      }
      default:
        this.#safeRespondError(
          request.id,
          -32601,
          `Alpha Studio does not implement ${request.method}.`,
        );
    }
  }

  async #handlePermission(runtime: SessionRuntime, request: AppServerRequest): Promise<void> {
    const toolCall = getRecord(request.params, "toolCall") ?? {};
    const info = this.#trackToolCall(runtime, toolCall) ?? {
      title: "",
      kind: "other",
      locations: [],
      rawInput: null,
      status: "pending",
      reported: false,
    };
    const options = (
      isRecord(request.params) && Array.isArray(request.params.options)
        ? request.params.options
        : []
    )
      .filter(isRecord)
      .map((option) => ({
        optionId: typeof option.optionId === "string" ? option.optionId : "",
        kind: typeof option.kind === "string" ? option.kind : "",
      }))
      .filter((option) => option.optionId);
    runtime.pendingPermissions.add(request.id);
    const { tool, input } = policyInputFor(info);
    const decision = await this.#decide(runtime, tool, input, info.title);
    if (!runtime.pendingPermissions.delete(request.id)) return; // Cancelled meanwhile.
    const pick = (kinds: string[]) => options.find((option) => kinds.includes(option.kind));
    const chosen = decision.allow
      ? decision.always
        ? (pick(["allow_always"]) ?? pick(["allow_once"]))
        : pick(["allow_once"])
      : (pick(["reject_once"]) ?? pick(["reject_always"]));
    this.#transport.respond(
      request.id,
      chosen
        ? { outcome: { outcome: "selected", optionId: chosen.optionId } }
        : { outcome: { outcome: "cancelled" } },
    );
  }

  /** Applies the Alpha Studio policy; asks the user through AgentService when required. */
  async #decide(
    runtime: SessionRuntime,
    tool: string,
    input: Record<string, unknown>,
    title = "",
  ): Promise<{ allow: boolean; always: boolean }> {
    const decision = classifyClaudeTool(tool, input, runtime.security);
    const summary = title ? `${title} — ${decision.summary}` : decision.summary;
    const report = (outcome: string, by: string) =>
      this.emit("notification", {
        method: "alpha/tool/used",
        params: {
          threadId: runtime.id,
          turnId: runtime.activeTurn?.id ?? null,
          tool: `${this.#definition.provider}:${tool}`,
          summary,
          outcome,
          by,
        },
      });
    if (decision.decision === "allow") {
      report("allowed", "policy");
      return { allow: true, always: false };
    }
    if (decision.decision === "deny") {
      report("denied", "policy");
      return { allow: false, always: false };
    }
    if (runtime.sessionApprovals.has(decision.key)) {
      report("allowed", "session-approval");
      return { allow: true, always: false };
    }
    let answer: unknown = null;
    try {
      answer = await this.#askUpstream({
        threadId: runtime.id,
        turnId: runtime.activeTurn?.id ?? null,
        tool: `${this.#definition.label} ${tool}`,
        summary,
        reason: decision.reason,
      });
    } catch {
      answer = null;
    }
    const verdict = isRecord(answer) ? answer.decision : null;
    if (verdict === "session") runtime.sessionApprovals.add(decision.key);
    return {
      allow: verdict === "once" || verdict === "session",
      always: false,
    };
  }

  #askUpstream(params: Record<string, unknown>): Promise<unknown> {
    const id = `acp-approval:${randomUUID()}`;
    return new Promise((resolve, reject) => {
      this.#pendingUpstream.set(id, { resolve, reject });
      this.emit("request", { id, method: "alpha/approval/request", params });
    });
  }

  #safeRespondError(id: RequestId, code: number, message: string): void {
    try {
      this.#transport.respondError(id, { code, message });
    } catch {
      // The agent process may already be gone.
    }
  }

  #requireSession(sessionId: string): SessionRuntime {
    const runtime = this.#sessions.get(sessionId);
    if (!runtime) throw new Error(`Unknown ${this.#definition.label} session: ${sessionId}`);
    return runtime;
  }

  #fail(error: Error): void {
    for (const runtime of this.#sessions.values()) {
      if (runtime.activeTurn)
        this.#completeTurn(runtime, runtime.activeTurn, "failed", error.message);
    }
    this.emit("exit", error);
  }
}

/** Maps an ACP tool kind to the policy's tool vocabulary. */
export function policyInputFor(info: {
  kind: string;
  locations: string[];
  rawInput: unknown;
  title: string;
}): {
  tool: string;
  input: Record<string, unknown>;
} {
  const raw = isRecord(info.rawInput) ? info.rawInput : {};
  const path =
    info.locations[0] ??
    [raw.filePath, raw.file_path, raw.path, raw.filepath].find(
      (value) => typeof value === "string",
    );
  switch (info.kind) {
    case "read":
      return { tool: "Read", input: path ? { file_path: path } : {} };
    case "search":
      return { tool: "Grep", input: path ? { path } : {} };
    case "edit":
    case "delete":
    case "move":
      return { tool: "Write", input: path ? { file_path: path } : {} };
    case "execute":
      return { tool: "Bash", input: { command: commandOf(info) ?? info.title } };
    case "fetch":
      return { tool: "WebFetch", input: { url: raw.url ?? raw.query ?? info.title } };
    case "think":
      return { tool: "TodoWrite", input: {} };
    default:
      return { tool: `acp:${info.title || "other"}`, input: {} };
  }
}

function commandOf(info: { rawInput: unknown }): string | null {
  const raw = isRecord(info.rawInput) ? info.rawInput : {};
  const command = raw.command ?? raw.cmd;
  if (typeof command === "string") return command;
  if (Array.isArray(command)) return command.filter((part) => typeof part === "string").join(" ");
  return null;
}

function flattenSelectOptions(
  value: unknown,
): Array<{ value: string; name: string; description: string }> {
  if (!Array.isArray(value)) return [];
  const result: Array<{ value: string; name: string; description: string }> = [];
  for (const entry of value.filter(isRecord)) {
    if (Array.isArray(entry.options)) {
      result.push(...flattenSelectOptions(entry.options));
    } else if (typeof entry.value === "string") {
      result.push({
        value: entry.value,
        name: typeof entry.name === "string" ? entry.name : entry.value,
        description: typeof entry.description === "string" ? entry.description : "",
      });
    }
  }
  return result;
}

function contentText(content: unknown): string {
  if (isRecord(content) && content.type === "text" && typeof content.text === "string") {
    return content.text;
  }
  return "";
}

function appendReplay(runtime: SessionRuntime, author: "user" | "agent", text: string): void {
  const last = runtime.turns.at(-1);
  if (author === "user" || !last) {
    const id = randomUUID();
    runtime.turns.push({
      id,
      status: "completed",
      items:
        author === "user"
          ? [{ id, type: "userMessage", clientId: id, content: [{ type: "text", text }] }]
          : [{ id: `${id}:assistant`, type: "agentMessage", text }],
    });
    return;
  }
  const items = last.items ?? [];
  const agent = items.find((item) => item.type === "agentMessage");
  if (agent) agent.text = `${agent.text ?? ""}${text}`;
  else items.push({ id: `${last.id}:assistant`, type: "agentMessage", text });
  last.items = items;
}

function requiredString(value: unknown, key: string): string {
  const result = getString(value, key);
  if (!result) throw new Error(`${key} is required.`);
  return result;
}

function readInputText(params: unknown): string {
  if (!isRecord(params) || !Array.isArray(params.input)) return "";
  return params.input
    .filter(isRecord)
    .map((item) => (item.type === "text" && typeof item.text === "string" ? item.text : ""))
    .filter(Boolean)
    .join("\n");
}
