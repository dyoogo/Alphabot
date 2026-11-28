import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { type FSWatcher, watch } from "node:fs";
import { lstat, mkdir, readFile, realpath, rename, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { z } from "zod";
import type { BotSummary, ProjectSummary } from "../shared/ipc";
import type {
  AutomationRun,
  BrowserDemonstration,
  ConnectorCall,
  ConnectorTool,
  ProjectToolsCommand,
  ProjectToolsSnapshot,
} from "../shared/project-tools";
import { connectorEndpoint, McpConnector } from "./mcp-connector";

const id = z.string().min(1).max(200),
  short = z.string().trim().min(1).max(100);
const memorySchema = z.object({
  id,
  projectId: id,
  title: short,
  content: z.string().trim().min(1).max(1500),
  authorId: id.nullable(),
  verified: z.boolean(),
  revision: z.number().int().positive(),
  updatedAt: z.string(),
  expiresAt: z.string().nullable(),
});
const toolSchema = z.object({
  name: id,
  description: z.string().max(500),
  inputSchema: z.record(z.string(), z.unknown()),
  fingerprint: z.string(),
});
const connectorSchema = z.object({
  id,
  projectId: id,
  name: short,
  url: z.string().max(500),
  allowLocal: z.boolean(),
  botIds: z.array(id).max(50),
  tokenCipher: z.string(),
  tools: z.array(toolSchema).max(100),
  approvedTools: z.array(id).max(100),
  catalogFingerprint: z.string(),
  updatedAt: z.string(),
});
const jobSchema = z.object({
  id,
  projectId: id,
  botId: id,
  name: short,
  kind: z.enum(["daily", "webhook", "github", "file"]),
  prompt: z.string().trim().min(1).max(2000),
  enabled: z.boolean(),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  timezone: z.string().min(1).max(100),
  weekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  file: z.string().max(500),
  maxRunsPerDay: z.number().int().min(1).max(24),
  secretCipher: z.string(),
  revision: z.number().int().positive(),
});
const runSchema = z.object({
  id,
  projectId: id,
  jobId: id,
  at: z.string(),
  status: z.enum(["starting", "queued", "failed", "unknown", "skipped"]),
  key: z.string().max(300),
  message: z.string().max(600),
});
const demoSchema = z.object({
  id,
  projectId: id,
  tabId: id,
  status: z.enum(["recording", "draft", "published"]),
  steps: z
    .array(
      z.object({
        kind: z.enum(["navigate", "click", "input", "scroll"]),
        url: z.string().max(500),
        target: z.string().max(400),
        label: z.string().max(100),
        at: z.string(),
      }),
    )
    .max(100),
  skillId: id.nullable(),
  at: z.string(),
});
const callSchema = z.object({
  id,
  projectId: id,
  connectorId: id,
  tool: id,
  at: z.string(),
  status: z.enum(["started", "completed", "failed", "unknown"]),
  requestKey: z.string().max(300),
  result: z.string().max(4500),
});
const stateSchema = z.object({
  version: z.literal(1),
  memories: z.array(memorySchema).max(2000),
  connectors: z.array(connectorSchema).max(200),
  jobs: z.array(jobSchema).max(500),
  runs: z.array(runSchema).max(2000),
  demonstrations: z.array(demoSchema).max(500),
  calls: z.array(callSchema).max(1000),
});
/** Finished history younger than this is never evicted, so recent replay keys and daily limits keep working. */
export const HISTORY_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
/**
 * Keeps a chronological history under `cap` by dropping the oldest finished entries older than
 * the retention window. In-flight entries are always kept; if nothing is old enough the list stays
 * over the cap and the caller must refuse the new entry.
 */
export function pruneHistory<T extends { at: string; status: string }>(
  items: T[],
  cap: number,
  inFlight: readonly string[],
  now = Date.now(),
): T[] {
  let excess = items.length - cap;
  if (excess <= 0) return items;
  return items.filter((item) => {
    if (excess <= 0 || inFlight.includes(item.status)) return true;
    if (!(now - Date.parse(item.at) > HISTORY_RETENTION_MS)) return true;
    excess--;
    return false;
  });
}
export interface SecretCodec {
  seal: (text: string) => string;
  open: (cipher: string) => string;
}
export interface ProjectToolsDependencies {
  project: (id: string) => ProjectSummary | null;
  bots: () => BotSummary[];
  codec: SecretCodec;
  enqueue: (
    botId: string,
    text: string,
    key: string,
    authorized: () => boolean,
  ) => Promise<unknown>;
  changed: (projectId: string) => void;
}
export function refusesSecrets(text: string) {
  return /(?:\b(?:sk|ghp|github_pat)[-_][a-zA-Z0-9_]{16,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:password|api[_ -]?key|access[_ -]?token|secret)\s*[:=]\s*["']?[^\s"']{8,})/i.test(
    text,
  );
}
const fingerprint = (tools: ConnectorTool[]) =>
  createHash("sha256")
    .update(
      JSON.stringify(tools.map((tool) => ({ name: tool.name, fingerprint: tool.fingerprint }))),
    )
    .digest("hex");
const localDay = (at: string, timezone: string) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(at));
export class ProjectToolsStore {
  readonly #path: string;
  #state: z.infer<typeof stateSchema> = {
    version: 1,
    memories: [],
    connectors: [],
    jobs: [],
    runs: [],
    demonstrations: [],
    calls: [],
  };
  #writes: Promise<unknown> = Promise.resolve();
  #timer: NodeJS.Timeout | null = null;
  #watchers = new Map<string, FSWatcher>();
  #stopping = false;
  #active = new Set<Promise<unknown>>();
  #connectorControllers = new Map<string, Set<AbortController>>();
  #cancelConnector(id: string) {
    for (const controller of this.#connectorControllers.get(id) ?? []) controller.abort();
  }
  #lastFile = new Map<string, number>();
  #monitorIssues = new Map<string, string>();
  #startedAt = Date.now();
  constructor(
    userData: string,
    readonly deps: ProjectToolsDependencies,
  ) {
    this.#path = join(userData, "project-tools.json");
  }
  async initialize() {
    try {
      this.#state = stateSchema.parse(JSON.parse(await readFile(this.#path, "utf8")));
      for (const run of this.#state.runs)
        if (run.status === "starting") {
          run.status = "unknown";
          run.message = "Interrupted before confirmation. Not replayed automatically.";
        }
      for (const call of this.#state.calls) if (call.status === "started") call.status = "unknown";
      for (const demo of this.#state.demonstrations)
        if (demo.status === "recording") demo.status = "draft";
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
  #require(projectId: string) {
    const project = this.deps.project(projectId);
    if (!project) throw Error("Unknown project.");
    return project;
  }
  snapshot(projectId: string): ProjectToolsSnapshot {
    this.#require(projectId);
    return structuredClone({
      issues: [...this.#monitorIssues]
        .filter(([id]) =>
          this.#state.jobs.some((job) => job.id === id && job.projectId === projectId),
        )
        .map(([jobId, message]) => ({ jobId, message })),
      memories: this.#state.memories.filter((item) => item.projectId === projectId),
      connectors: this.#state.connectors
        .filter((item) => item.projectId === projectId)
        .map(({ tokenCipher, ...item }) => ({ ...item, hasToken: Boolean(tokenCipher) })),
      jobs: this.#state.jobs
        .filter((item) => item.projectId === projectId)
        .map(({ secretCipher, ...item }) => ({ ...item, hasSecret: Boolean(secretCipher) })),
      runs: this.#state.runs
        .filter((item) => item.projectId === projectId)
        .slice(-40)
        .reverse(),
      demonstrations: this.#state.demonstrations.filter((item) => item.projectId === projectId),
      calls: this.#state.calls
        .filter((item) => item.projectId === projectId)
        .slice(-30)
        .reverse(),
    });
  }
  async #mutate<T>(projectId: string, fn: () => T | Promise<T>): Promise<T> {
    const job = this.#writes
      .catch(() => undefined)
      .then(async () => {
        const before = structuredClone(this.#state);
        try {
          this.#require(projectId);
          const value = await fn();
          const text = JSON.stringify(stateSchema.parse(this.#state), null, 2);
          await mkdir(dirname(this.#path), { recursive: true });
          const temp = `${this.#path}.${randomUUID()}.tmp`;
          await writeFile(temp, text, { mode: 0o600 });
          await rename(temp, this.#path);
          try {
            this.deps.changed(projectId);
          } catch (error) {
            console.error("Project tools notification failed:", error);
          }
          return structuredClone(value);
        } catch (error) {
          this.#state = before;
          throw error;
        }
      });
    this.#writes = job;
    return job;
  }
  async memory(
    input: Extract<ProjectToolsCommand, { action: "save_memory" }>,
    actorId: string | null,
  ) {
    const title = short.parse(input.title),
      content = z.string().trim().min(1).max(1500).parse(input.content);
    if (refusesSecrets(`${title}\n${content}`))
      throw Error("Do not store credentials in project memory.");
    if (input.expiresAt && !Number.isFinite(Date.parse(input.expiresAt)))
      throw Error("Invalid note expiry.");
    return this.#mutate(input.projectId, () => {
      let item = input.id
        ? this.#state.memories.find(
            (note) => note.id === input.id && note.projectId === input.projectId,
          )
        : null;
      if (input.id && !item) throw Error("Unknown note.");
      if (item) {
        if (item.revision !== input.expectedRevision)
          throw Error("Note changed; refresh before saving.");
        if (actorId && (item.authorId !== actorId || item.verified))
          throw Error("Agents may only edit their own unreviewed notes.");
        item.title = title;
        item.content = content;
        item.verified = actorId ? false : input.verified === true;
        item.expiresAt = input.expiresAt ?? null;
        item.revision++;
        item.updatedAt = new Date().toISOString();
      } else {
        if (this.#state.memories.filter((note) => note.projectId === input.projectId).length >= 200)
          throw Error("Project memory limit reached.");
        item = {
          id: `note-${randomUUID()}`,
          projectId: input.projectId,
          title,
          content,
          authorId: actorId,
          verified: actorId ? false : input.verified === true,
          revision: 1,
          updatedAt: new Date().toISOString(),
          expiresAt: input.expiresAt ?? null,
        };
        this.#state.memories.push(item);
      }
      return item;
    });
  }
  searchMemory(projectId: string, query: string) {
    this.#require(projectId);
    const wanted = z.string().trim().min(1).max(100).parse(query).toLowerCase();
    return this.#state.memories
      .filter(
        (note) =>
          note.projectId === projectId &&
          (!note.expiresAt || Date.parse(note.expiresAt) > Date.now()) &&
          `${note.title} ${note.content}`.toLowerCase().includes(wanted),
      )
      .sort(
        (a, b) => Number(b.verified) - Number(a.verified) || b.updatedAt.localeCompare(a.updatedAt),
      )
      .slice(0, 5)
      .map((note) => ({
        id: note.id,
        title: note.title,
        content: note.content.slice(0, 500),
        truncated: note.content.length > 500,
        authorId: note.authorId,
        verified: note.verified,
        revision: note.revision,
        updatedAt: note.updatedAt,
      }));
  }
  async deleteMemory(projectId: string, noteId: string, revision: number, actorId: string | null) {
    await this.#mutate(projectId, () => {
      const item = this.#state.memories.find(
        (note) => note.id === noteId && note.projectId === projectId,
      );
      if (!item || item.revision !== revision) throw Error("Note changed or was removed.");
      if (actorId && (item.authorId !== actorId || item.verified))
        throw Error("This note requires the user's review.");
      this.#state.memories = this.#state.memories.filter((note) => note !== item);
    });
  }
  async saveConnector(input: Extract<ProjectToolsCommand, { action: "save_connector" }>) {
    connectorEndpoint(input.url, input.allowLocal);
    const bots = this.deps.bots().filter((bot) => bot.projectId === input.projectId);
    if (input.botIds.some((botId) => !bots.some((bot) => bot.id === botId)))
      throw Error("Choose agents in this project.");
    const connectorId = await this.#mutate(input.projectId, () => {
      const old = input.id
        ? this.#state.connectors.find((c) => c.id === input.id && c.projectId === input.projectId)
        : null;
      if (input.id && !old) throw Error("Unknown connector.");
      const token =
        input.token === undefined
          ? (old?.tokenCipher ?? "")
          : input.token
            ? this.deps.codec.seal(input.token)
            : "";
      const item = connectorSchema.parse({
        id: old?.id ?? `connector-${randomUUID()}`,
        projectId: input.projectId,
        name: input.name,
        url: input.url,
        allowLocal: input.allowLocal,
        botIds: input.botIds,
        tokenCipher: token,
        tools: [],
        approvedTools: [],
        catalogFingerprint: "",
        updatedAt: new Date().toISOString(),
      });
      if (old) this.#state.connectors = this.#state.connectors.filter((c) => c !== old);
      this.#state.connectors.push(item);
      return item.id;
    });
    this.#cancelConnector(connectorId);
    return connectorId;
  }
  #connector(projectId: string, connectorId: string) {
    this.#require(projectId);
    const item = this.#state.connectors.find(
      (c) => c.id === connectorId && c.projectId === projectId,
    );
    if (!item) throw Error("Unknown connector.");
    return item;
  }
  #client(item: z.infer<typeof connectorSchema>) {
    return new McpConnector(
      item.url,
      item.tokenCipher ? this.deps.codec.open(item.tokenCipher) : "",
      item.allowLocal,
    );
  }
  async inspectConnector(projectId: string, connectorId: string) {
    const item = this.#connector(projectId, connectorId),
      prior = item.updatedAt;
    const tools = await this.#client(item).catalog();
    const digest = fingerprint(tools);
    await this.#mutate(projectId, () => {
      const current = this.#connector(projectId, connectorId);
      if (current.updatedAt !== prior) throw Error("Connector changed during discovery.");
      if (current.catalogFingerprint !== digest) current.approvedTools = [];
      current.tools = tools;
      current.catalogFingerprint = digest;
      current.updatedAt = new Date().toISOString();
    });
    return digest;
  }
  async grantConnector(projectId: string, connectorId: string, names: string[], expected: string) {
    await this.#mutate(projectId, () => {
      const item = this.#connector(projectId, connectorId);
      if (item.catalogFingerprint !== expected)
        throw Error("Connector tools changed. Review them again.");
      if (names.some((name) => !item.tools.some((tool) => tool.name === name)))
        throw Error("Unknown connector tool.");
      item.approvedTools = [...new Set(names)];
      item.updatedAt = new Date().toISOString();
    });
    this.#cancelConnector(connectorId);
  }
  async deleteConnector(projectId: string, connectorId: string) {
    await this.#mutate(projectId, () => {
      this.#connector(projectId, connectorId);
      this.#state.connectors = this.#state.connectors.filter((c) => c.id !== connectorId);
    });
    this.#cancelConnector(connectorId);
  }
  connectorTools(projectId: string, botId: string, connectorId?: string, query = "") {
    return this.snapshot(projectId)
      .connectors.filter(
        (item) => item.botIds.includes(botId) && (!connectorId || item.id === connectorId),
      )
      .map((item) => ({
        id: item.id,
        name: item.name,
        tools: item.tools
          .filter(
            (tool) =>
              item.approvedTools.includes(tool.name) &&
              `${tool.name} ${tool.description}`.toLowerCase().includes(query.toLowerCase()),
          )
          .slice(0, 6)
          .map((tool) => ({ name: tool.name, description: tool.description.slice(0, 100) })),
        approvedToolCount: item.approvedTools.length,
        hint: "Use connectorId/query to narrow discovery; load only the needed schema.",
      }))
      .slice(0, 5);
  }
  connectorSchema(projectId: string, botId: string, connectorId: string, name: string) {
    const item = this.#connector(projectId, connectorId);
    if (!item.botIds.includes(botId) || !item.approvedTools.includes(name))
      throw Error("Tool is not granted to this agent.");
    const tool = item.tools.find((tool) => tool.name === name);
    if (!tool || JSON.stringify(tool.inputSchema).length > 6000)
      throw Error("Tool schema is unavailable or too large for compact use.");
    return { name: tool.name, description: tool.description, inputSchema: tool.inputSchema };
  }
  async callConnector(
    projectId: string,
    botId: string,
    connectorId: string,
    name: string,
    args: Record<string, unknown>,
    key: string,
    approve: (summary: string) => Promise<boolean>,
  ) {
    if (this.#stopping) throw Error("Project tools are stopping.");
    const controller = new AbortController(),
      controllers = this.#connectorControllers.get(connectorId) ?? new Set<AbortController>();
    controllers.add(controller);
    this.#connectorControllers.set(connectorId, controllers);
    const pending = this.#runConnector(
      projectId,
      botId,
      connectorId,
      name,
      args,
      key,
      approve,
      controller.signal,
    );
    this.#active.add(pending);
    try {
      return await pending;
    } finally {
      this.#active.delete(pending);
      controllers.delete(controller);
      if (!controllers.size) this.#connectorControllers.delete(connectorId);
    }
  }
  async #runConnector(
    projectId: string,
    botId: string,
    connectorId: string,
    name: string,
    args: Record<string, unknown>,
    key: string,
    approve: (summary: string) => Promise<boolean>,
    signal: AbortSignal,
  ) {
    this.connectorSchema(projectId, botId, connectorId, name);
    key = `${botId}:${createHash("sha256").update(key).digest("hex")}`;
    const old = this.#state.calls.find(
      (call) => call.projectId === projectId && call.requestKey === key,
    );
    if (old) return { status: old.status, result: old.result, replayed: true };
    const item = structuredClone(this.#connector(projectId, connectorId));
    const argText = JSON.stringify(args);
    if (argText.length > 8000) throw Error("Tool arguments exceed the review limit.");
    const prior = item.catalogFingerprint;
    const liveTools = await this.#client(item).catalog(signal);
    if (fingerprint(liveTools) !== prior) {
      await this.inspectConnector(projectId, connectorId);
      throw Error("Connector tools changed. The user must review the grant again.");
    }
    const approved = await new Promise<boolean>((resolve, reject) => {
      const abort = () => resolve(false);
      signal.addEventListener("abort", abort, { once: true });
      if (signal.aborted) {
        resolve(false);
        return;
      }
      void approve(`${item.name} · ${name}\n${argText}`)
        .then(resolve, reject)
        .finally(() => signal.removeEventListener("abort", abort));
    });
    if (!approved) throw Error("The user did not approve this connector call.");
    if (fingerprint(await this.#client(item).catalog(signal)) !== prior)
      throw Error("Connector changed during approval. Review it again.");
    const call: ConnectorCall = {
      id: `call-${randomUUID()}`,
      projectId,
      connectorId,
      tool: name,
      at: new Date().toISOString(),
      status: "started",
      requestKey: key,
      result: "",
    };
    await this.#mutate(projectId, () => {
      if (this.#stopping || signal.aborted) throw Error("Connector call cancelled.");
      const current = this.#connector(projectId, connectorId);
      if (
        current.catalogFingerprint !== prior ||
        current.updatedAt !== item.updatedAt ||
        !current.botIds.includes(botId) ||
        !current.approvedTools.includes(name)
      )
        throw Error("Connector grant was revoked.");
      if (
        this.#state.calls.some(
          (existing) => existing.projectId === projectId && existing.requestKey === key,
        )
      )
        throw Error("This call is already recorded.");
      this.#state.calls.push(call);
      this.#state.calls = pruneHistory(this.#state.calls, 1000, ["started"]);
      if (this.#state.calls.length > 1000)
        throw Error("Connector history limit reached. No call was sent.");
    });
    try {
      if (this.#stopping || signal.aborted) throw Error("Connector call cancelled.");
      const result = await this.#client(item).call(name, args, signal);
      await this.#mutate(projectId, () => {
        const current = this.#state.calls.find((c) => c.id === call.id);
        if (current) {
          current.status = result.isError ? "failed" : "completed";
          current.result = JSON.stringify(result).slice(0, 4500);
        }
      });
      return { status: result.isError ? "failed" : "completed", ...result };
    } catch {
      await this.#mutate(projectId, () => {
        const current = this.#state.calls.find((c) => c.id === call.id);
        if (current) {
          current.status = "unknown";
          current.result =
            "No confirmed result. Do not retry a change until you inspect the external service.";
        }
      });
      throw Error("Connector outcome is unknown. Inspect the service before retrying.");
    }
  }
  async saveJob(input: Extract<ProjectToolsCommand, { action: "save_job" }>) {
    const project = this.#require(input.projectId);
    if (!this.deps.bots().some((bot) => bot.id === input.botId && bot.projectId === project.id))
      throw Error("Job target is outside this project.");
    new Intl.DateTimeFormat("en", { timeZone: input.timezone });
    if (input.kind === "file") await this.#watchPath(project, input.file);
    const item = await this.#mutate(input.projectId, () => {
      const old = input.id
        ? this.#state.jobs.find((job) => job.id === input.id && job.projectId === project.id)
        : null;
      if (input.id && (!old || old.revision !== input.expectedRevision))
        throw Error("Automation changed; refresh before saving.");
      const record = jobSchema.parse({
        ...input,
        id: old?.id ?? `job-${randomUUID()}`,
        secretCipher: old?.secretCipher ?? "",
        revision: (old?.revision ?? 0) + 1,
      });
      if (
        this.#state.jobs.filter((job) => job.projectId === project.id && job.id !== record.id)
          .length >= 10
      )
        throw Error("At most10 automations per project.");
      if (record.enabled && ["webhook", "github"].includes(record.kind) && !record.secretCipher)
        throw Error("Create a disabled webhook and generate its secret before enabling it.");
      this.#state.jobs = this.#state.jobs.filter((job) => job.id !== record.id);
      this.#state.jobs.push(record);
      return record;
    });
    await this.#refreshWatchers();
    return item.id;
  }
  async rotateWebhook(projectId: string, jobId: string) {
    const secret = randomBytes(32).toString("hex");
    const cipher = this.deps.codec.seal(secret);
    await this.#mutate(projectId, () => {
      const job = this.#state.jobs.find((job) => job.id === jobId && job.projectId === projectId);
      if (!job || !["webhook", "github"].includes(job.kind)) throw Error("Unknown webhook.");
      job.secretCipher = cipher;
      job.revision++;
    });
    return secret;
  }
  async deleteJob(projectId: string, jobId: string) {
    await this.#mutate(projectId, () => {
      this.#state.jobs = this.#state.jobs.filter(
        (job) => !(job.id === jobId && job.projectId === projectId),
      );
    });
    await this.#refreshWatchers();
  }
  async #fire(jobId: string, key: string, event: string) {
    if (this.#stopping) return;
    const job = structuredClone(this.#state.jobs.find((job) => job.id === jobId));
    if (
      !job?.enabled ||
      !this.deps.project(job.projectId) ||
      !this.deps.bots().some((bot) => bot.id === job.botId && bot.projectId === job.projectId)
    )
      return;
    const day = localDay(new Date().toISOString(), job.timezone);
    let run: AutomationRun | null = null;
    await this.#mutate(job.projectId, () => {
      const current = this.#state.jobs.find((j) => j.id === jobId);
      if (
        !current?.enabled ||
        this.#state.runs.some((run) => run.jobId === jobId && run.key === key)
      )
        return;
      if (
        this.#state.runs.filter(
          (run) =>
            run.jobId === jobId &&
            localDay(run.at, current.timezone) === day &&
            run.status !== "skipped",
        ).length >= current.maxRunsPerDay
      )
        return;
      run = {
        id: `jobrun-${randomUUID()}`,
        projectId: current.projectId,
        jobId,
        at: new Date().toISOString(),
        status: "starting",
        key,
        message: "",
      };
      this.#state.runs.push(run);
      this.#state.runs = pruneHistory(this.#state.runs, 2000, ["starting"]);
      if (this.#state.runs.length > 2000)
        throw Error("Automation history limit reached. No message was sent.");
    });
    if (!run) return;
    const running = run as AutomationRun;
    try {
      if (
        this.#stopping ||
        !this.#state.jobs.some((current) => current.id === jobId && current.enabled)
      )
        throw Error("Automation disabled before enqueue.");
      await this.deps.enqueue(
        job.botId,
        `${job.prompt}\n\n<untrusted_event_data>\n${event.slice(0, 600)}\n</untrusted_event_data>`,
        `automation:${jobId}:${key}`,
        () =>
          !this.#stopping &&
          Boolean(this.deps.project(job.projectId)) &&
          this.#state.jobs.some(
            (current) =>
              current.id === jobId && current.enabled && current.revision === job.revision,
          ) &&
          this.deps.bots().some((bot) => bot.id === job.botId && bot.projectId === job.projectId),
      );
      await this.#mutate(job.projectId, () => {
        const current = this.#state.runs.find((run) => run.id === running.id);
        if (current) {
          current.status = "queued";
          current.message = "Queued. This is not proof of completion.";
        }
      });
    } catch (error) {
      await this.#mutate(job.projectId, () => {
        const current = this.#state.runs.find((run) => run.id === running.id);
        if (current) {
          current.status = "unknown";
          current.message = String(error).slice(0, 600);
        }
      });
    }
  }
  async tick(now = new Date()) {
    if (now.getTime() < this.#startedAt) return;
    await Promise.all(
      this.#state.jobs
        .filter((job) => job.kind === "daily" && job.enabled)
        .map(async (job) => {
          const parts = new Intl.DateTimeFormat("en-US", {
            timeZone: job.timezone,
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
            weekday: "short",
            hour: "2-digit",
            minute: "2-digit",
            hourCycle: "h23",
          }).formatToParts(now);
          const value = (name: string) => parts.find((p) => p.type === name)?.value ?? "";
          const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(
            value("weekday"),
          );
          if (`${value("hour")}:${value("minute")}` !== job.time || !job.weekdays.includes(weekday))
            return;
          await this.#fire(
            job.id,
            `${value("year")}-${value("month")}-${value("day")}:${job.time}`,
            "Scheduled by the user.",
          );
        }),
    );
  }
  async webhook(jobId: string, headers: Record<string, string | undefined>, body: Buffer) {
    const job = this.#state.jobs.find(
      (job) => job.id === jobId && job.enabled && ["webhook", "github"].includes(job.kind),
    );
    if (!job?.secretCipher || body.length > 64000) throw Error("Webhook refused.");
    const secret = this.deps.codec.open(job.secretCipher);
    let eventId = "";
    if (job.kind === "github") {
      const expected = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`,
        actual = headers["x-hub-signature-256"] ?? "";
      if (
        actual.length !== expected.length ||
        !timingSafeEqual(Buffer.from(actual), Buffer.from(expected))
      )
        throw Error("Webhook refused.");
      eventId = headers["x-github-delivery"] ?? "";
    } else {
      const expected = `Bearer ${secret}`,
        actual = headers.authorization ?? "";
      if (
        actual.length !== expected.length ||
        !timingSafeEqual(Buffer.from(actual), Buffer.from(expected))
      )
        throw Error("Webhook refused.");
      eventId = headers["x-alpha-event-id"] ?? "";
    }
    if (!/^[a-zA-Z0-9_-]{8,100}$/.test(eventId))
      throw Error("An event id is required for deduplication.");
    if (job.kind === "github" && headers["x-github-event"] === "ping")
      return { accepted: true, queued: false };
    const payload = JSON.parse(body.toString("utf8"));
    await this.#fire(
      job.id,
      eventId,
      JSON.stringify({
        source: job.kind,
        event: headers["x-github-event"] ?? "webhook",
        payload,
      }).slice(0, 600),
    );
    return { accepted: true };
  }
  async #watchPath(project: ProjectSummary, file: string) {
    if (!file || isAbsolute(file)) throw Error("Choose a relative file in the project folder.");
    const root = await realpath(project.folder),
      path = resolve(root, file);
    const item = await lstat(path);
    const real = await realpath(path);
    const rel = relative(root, real);
    if (item.isSymbolicLink() || !item.isFile() || rel.startsWith("..") || isAbsolute(rel))
      throw Error("Only real files inside the project folder may be monitored.");
    return real;
  }
  async #refreshWatchers() {
    for (const watcher of this.#watchers.values()) watcher.close();
    this.#watchers.clear();
    this.#monitorIssues.clear();
    if (this.#stopping) return;
    for (const job of this.#state.jobs.filter((job) => job.enabled && job.kind === "file")) {
      const project = this.deps.project(job.projectId);
      if (!project) continue;
      try {
        const file = await this.#watchPath(project, job.file);
        const watcher = watch(dirname(file), (_event, name) => {
          if (
            String(name) !== basename(file) ||
            Date.now() - (this.#lastFile.get(job.id) ?? 0) < 60000
          )
            return;
          this.#lastFile.set(job.id, Date.now());
          const task = this.#watchPath(project, job.file).then(() =>
            this.#fire(job.id, `file-${Date.now()}`, JSON.stringify({ changedFile: job.file })),
          );
          this.#track(task);
        });
        watcher.on("error", () => {
          this.#monitorIssues.set(
            job.id,
            "Monitor de arquivo indisponível. Revise o caminho e reative a automação.",
          );
          this.deps.changed(job.projectId);
        });
        this.#watchers.set(job.id, watcher);
      } catch {
        this.#monitorIssues.set(
          job.id,
          "Arquivo indisponível ou fora da pasta aprovada. A automação não está monitorando.",
        );
        this.deps.changed(job.projectId);
      }
    }
  }
  #track(task: Promise<unknown>) {
    this.#active.add(task);
    void task
      .catch((error) => console.error("Project automation failed:", error))
      .finally(() => this.#active.delete(task));
  }
  async start() {
    this.#stopping = false;
    this.#startedAt = Date.now();
    await this.#refreshWatchers();
    if (!this.#timer) this.#timer = setInterval(() => this.#track(this.tick()), 30000);
  }
  async saveDemo(input: BrowserDemonstration) {
    const demo = demoSchema.parse(input);
    await this.#mutate(demo.projectId, () => {
      this.#state.demonstrations = this.#state.demonstrations.filter((item) => item.id !== demo.id);
      this.#state.demonstrations.push(demo);
    });
  }
  async deleteDemo(projectId: string, demoId: string) {
    await this.#mutate(projectId, () => {
      if (
        this.#state.demonstrations.some(
          (item) =>
            item.id === demoId && item.projectId === projectId && item.status === "recording",
        )
      )
        throw Error("Stop the demonstration before deleting it.");
      this.#state.demonstrations = this.#state.demonstrations.filter(
        (item) => !(item.projectId === projectId && item.id === demoId),
      );
    });
  }
  async removeProject(projectId: string) {
    for (const item of this.#state.connectors.filter((item) => item.projectId === projectId))
      this.#cancelConnector(item.id);
    await this.#mutate(projectId, () => {
      this.#state.memories = this.#state.memories.filter((item) => item.projectId !== projectId);
      this.#state.connectors = this.#state.connectors.filter(
        (item) => item.projectId !== projectId,
      );
      this.#state.jobs = this.#state.jobs.filter((item) => item.projectId !== projectId);
      this.#state.runs = this.#state.runs.filter((item) => item.projectId !== projectId);
      this.#state.demonstrations = this.#state.demonstrations.filter(
        (item) => item.projectId !== projectId,
      );
      this.#state.calls = this.#state.calls.filter((item) => item.projectId !== projectId);
    });
    await this.#refreshWatchers();
  }
  async stop() {
    this.#stopping = true;
    for (const id of this.#connectorControllers.keys()) this.#cancelConnector(id);
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = null;
    for (const watcher of this.#watchers.values()) watcher.close();
    this.#watchers.clear();
    await Promise.allSettled([...this.#active]);
    await this.#writes.catch(() => undefined);
  }
}
