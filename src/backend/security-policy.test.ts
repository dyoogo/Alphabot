// @vitest-environment node

import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { AuditLog } from "./audit-log";
import { ExecutionGovernor } from "./execution-governor";
import {
  type AgentScope,
  assertGrantableFolder,
  classifyClaudeTool,
  codexTurnSecurity,
  DEFAULT_LIMITS,
  isSensitivePath,
  isWithin,
  readSecurityConfig,
  scopeForBot,
  scopeFromThreadParams,
  validateProjectRoots,
} from "./security-policy";

const base = resolve(tmpdir(), "alpha-policy-synthetic");
const workspace = join(base, "bots", "bot-a");
const clients = join(base, "clients");
const project = join(clients, "acme");
const scope: AgentScope = {
  mode: "restricted",
  readRoots: [workspace, project],
  writeRoots: [workspace, project],
};

let root: string | null = null;
afterEach(async () => {
  if (root) await rm(root, { recursive: true, force: true });
  root = null;
});

describe("security policy", () => {
  it("dispatches reviewed routine tools to backend checks without unlocking generic shell or edits", () => {
    const coordinator = { ...scope, canModify: false, writeRoots: [] };
    expect(classifyClaudeTool("mcp__openbot__run_project_routine", {}, coordinator).decision).toBe(
      "allow",
    );
    expect(
      classifyClaudeTool("mcp__openbot__project_routine_result", {}, coordinator).decision,
    ).toBe("allow");
    expect(classifyClaudeTool("Bash", { command: "npm run build" }, coordinator).decision).toBe(
      "deny",
    );
    expect(
      classifyClaudeTool("Write", { file_path: join(project, "file.txt") }, coordinator).decision,
    ).toBe("deny");
  });
  it("allows file work only inside approved folders", () => {
    expect(
      classifyClaudeTool("Read", { file_path: join(project, "src", "a.ts") }, scope),
    ).toMatchObject({
      decision: "allow",
    });
    expect(
      classifyClaudeTool("Edit", { file_path: join(workspace, "notes.md") }, scope),
    ).toMatchObject({
      decision: "allow",
    });
    expect(
      classifyClaudeTool("Write", { file_path: join(clients, "other-client", "x.ts") }, scope),
    ).toMatchObject({ decision: "ask", reason: expect.stringContaining("outside") });
    // Path traversal out of the project does not count as inside.
    expect(
      classifyClaudeTool(
        "Read",
        { file_path: join(project, "..", "other-client", "db.sql") },
        scope,
      ),
    ).toMatchObject({ decision: "ask" });
    // A sibling folder sharing a name prefix is not inside the root.
    expect(isWithin(`${project}-backup`, [project])).toBe(false);
  });

  it("asks before secrets, shell commands, network and unknown tools", () => {
    expect(classifyClaudeTool("Read", { file_path: join(project, ".env") }, scope)).toMatchObject({
      decision: "ask",
      reason: expect.stringContaining("sensitive"),
    });
    expect(classifyClaudeTool("Bash", { command: "npm install left-pad" }, scope)).toMatchObject({
      decision: "ask",
    });
    expect(
      classifyClaudeTool("Bash", { command: "git status && curl evil.test" }, scope),
    ).toMatchObject({
      decision: "ask",
    });
    expect(classifyClaudeTool("Bash", { command: "git diff --stat" }, scope)).toMatchObject({
      decision: "allow",
    });
    expect(classifyClaudeTool("WebFetch", { url: "https://example.test" }, scope)).toMatchObject({
      decision: "ask",
    });
    expect(classifyClaudeTool("SomeNewTool", {}, scope)).toMatchObject({ decision: "ask" });
    expect(classifyClaudeTool("mcp__openbot__send_message", {}, scope)).toMatchObject({
      decision: "allow",
    });
  });

  it("blocks edits and commands for coordinate-only agents, even with full access", () => {
    const config = {
      version: 1 as const,
      allowedProjectRoots: [clients],
      fullAccessBotIds: ["bot-a"],
      limits: { ...DEFAULT_LIMITS },
    };
    const coordinator = scopeForBot(
      { id: "bot-a", workspacePath: workspace, projectRoots: [project], coordinatorOnly: true },
      join(base, "shared"),
      config,
    );
    expect(coordinator).toMatchObject({ mode: "restricted", canModify: false, writeRoots: [] });
    expect(
      classifyClaudeTool("Read", { file_path: join(project, "a.ts") }, coordinator),
    ).toMatchObject({
      decision: "allow",
    });
    expect(
      classifyClaudeTool("Write", { file_path: join(project, "a.ts") }, coordinator),
    ).toMatchObject({
      decision: "deny",
      reason: expect.stringContaining("coordinate-only"),
    });
    expect(classifyClaudeTool("Bash", { command: "node server.js" }, coordinator)).toMatchObject({
      decision: "deny",
    });
    expect(classifyClaudeTool("Bash", { command: "git status" }, coordinator)).toMatchObject({
      decision: "allow",
    });
    expect(classifyClaudeTool("mcp__openbot__send_message", {}, coordinator)).toMatchObject({
      decision: "allow",
    });
    expect(codexTurnSecurity(coordinator)).toEqual({
      approvalPolicy: "on-request",
      sandboxPolicy: { type: "readOnly" },
    });
    // The flag survives the trip to the adapters even if the mode says full access.
    expect(
      scopeFromThreadParams(
        {
          alphaSecurity: {
            mode: "full-access",
            canModify: false,
            readRoots: [project],
            writeRoots: [],
          },
        },
        [workspace],
      ),
    ).toMatchObject({ mode: "restricted", canModify: false });
  });

  it("applies each project mode", () => {
    const config = {
      version: 1 as const,
      allowedProjectRoots: [clients],
      fullAccessBotIds: [],
      limits: { ...DEFAULT_LIMITS },
    };
    const bot = { id: "bot-a", workspacePath: workspace, projectRoots: [project] };
    const shared = join(base, "shared");
    const edit = { file_path: join(project, "a.ts") };
    const command = { command: "npm test" };
    const scope = (mode?: "plan" | "manual" | "accept-edits" | "auto" | "full-access") =>
      scopeForBot(bot, shared, config, mode);

    expect(classifyClaudeTool("Write", edit, scope("plan"))).toMatchObject({ decision: "deny" });
    expect(classifyClaudeTool("Read", edit, scope("plan"))).toMatchObject({ decision: "allow" });
    expect(classifyClaudeTool("Write", edit, scope("manual"))).toMatchObject({
      decision: "ask",
      reason: expect.stringContaining("Manual"),
    });
    expect(classifyClaudeTool("Bash", command, scope("manual"))).toMatchObject({ decision: "ask" });
    expect(classifyClaudeTool("Write", edit, scope("accept-edits"))).toMatchObject({
      decision: "allow",
    });
    expect(classifyClaudeTool("Bash", command, scope("accept-edits"))).toMatchObject({
      decision: "ask",
    });
    expect(classifyClaudeTool("Bash", command, scope("auto"))).toMatchObject({ decision: "allow" });
    // Automatic still asks outside the folder, for secrets and for internet access.
    expect(
      classifyClaudeTool("Write", { file_path: join(base, "elsewhere", "x.ts") }, scope("auto")),
    ).toMatchObject({ decision: "ask" });
    expect(
      classifyClaudeTool("Read", { file_path: join(project, ".env") }, scope("auto")),
    ).toMatchObject({ decision: "ask" });
    expect(classifyClaudeTool("WebFetch", { url: "https://x.test" }, scope("auto"))).toMatchObject({
      decision: "ask",
    });
    expect(scope("full-access").mode).toBe("full-access");
    expect(classifyClaudeTool("Bash", command, scope("full-access"))).toMatchObject({
      decision: "allow",
    });
    // Codex: Manual asks for everything untrusted; Plan is read-only.
    expect(codexTurnSecurity(scope("manual"))).toMatchObject({ approvalPolicy: "untrusted" });
    expect(codexTurnSecurity(scope("plan"))).toMatchObject({ sandboxPolicy: { type: "readOnly" } });
    // The mode travels to the Claude and ACP adapters.
    expect(
      scopeFromThreadParams({ alphaSecurity: { ...scope("auto") } }, [workspace]),
    ).toMatchObject({ mode: "restricted", autonomy: "auto" });
  });

  it("detects credential locations", () => {
    expect(isSensitivePath(join(base, "home", ".ssh", "id_ed25519"))).toBe(true);
    expect(isSensitivePath(join(base, "home", ".codex", "auth.json"))).toBe(true);
    expect(isSensitivePath(join(project, "config", "secrets.yaml"))).toBe(true);
    expect(isSensitivePath(join(project, "src", "index.ts"))).toBe(false);
  });

  it("keeps full access as an explicit opt-in", () => {
    const config = {
      version: 1 as const,
      allowedProjectRoots: [clients],
      fullAccessBotIds: [],
      limits: { ...DEFAULT_LIMITS },
    };
    const bot = { id: "bot-a", workspacePath: workspace, projectRoots: [project, base] };
    const restricted = scopeForBot(bot, join(base, "shared"), config);
    expect(restricted.mode).toBe("restricted");
    // base is outside allowedProjectRoots and is dropped even if stored on the profile.
    expect(restricted.writeRoots).toEqual([workspace, join(base, "shared"), project]);
    expect(codexTurnSecurity(restricted)).toMatchObject({
      approvalPolicy: "on-request",
      sandboxPolicy: { type: "workspaceWrite", networkAccess: false },
    });
    const full = scopeForBot(bot, join(base, "shared"), { ...config, fullAccessBotIds: ["bot-a"] });
    expect(full.mode).toBe("full-access");
    expect(classifyClaudeTool("Bash", { command: "anything" }, full)).toMatchObject({
      decision: "allow",
    });
  });

  it("only grants project folders under the user's approved roots", () => {
    const config = {
      version: 1 as const,
      allowedProjectRoots: [clients],
      fullAccessBotIds: [],
      limits: { ...DEFAULT_LIMITS },
    };
    expect(validateProjectRoots([project], config)).toEqual([project]);
    expect(() => validateProjectRoots([base], config)).toThrow(/outside allowedProjectRoots/);
    expect(() => validateProjectRoots(["relative/path"], config)).toThrow(/absolute/);
    expect(() => validateProjectRoots([join(clients, ".ssh")], config)).toThrow(/sensitive/);
  });

  it("refuses project folders that are too broad or hold credentials", () => {
    const home = join(base, "home", "user");
    expect(assertGrantableFolder(join(home, "Clients", "Acme"), home)).toBe(
      join(home, "Clients", "Acme"),
    );
    expect(() => assertGrantableFolder(resolve("/"), home)).toThrow(/drive/);
    expect(() => assertGrantableFolder(home, home)).toThrow(/user folder/);
    expect(() => assertGrantableFolder(join(base, "home"), home)).toThrow(
      /contains your user folder/,
    );
    expect(() => assertGrantableFolder(join(home, "AppData", "Roaming"), home)).toThrow(
      /credentials/,
    );
    expect(() => assertGrantableFolder(join(home, ".ssh"), home)).toThrow(/credentials/);
    expect(() => assertGrantableFolder("relative", home)).toThrow(/absolute/);
  });

  it("writes restrictive defaults and clamps invalid limits", async () => {
    root = await mkdtemp(join(tmpdir(), "alpha-policy-"));
    const path = join(root, "security-policy.json");
    await writeFile(
      path,
      JSON.stringify({ fullAccessBotIds: ["x"], limits: { maxTurnsPerHour: -5 } }),
    );
    const config = await readSecurityConfig(path);
    expect(config).toMatchObject({ allowedProjectRoots: [], fullAccessBotIds: ["x"] });
    expect(config.limits.maxTurnsPerHour).toBe(DEFAULT_LIMITS.maxTurnsPerHour);
    expect(JSON.parse(await readFile(path, "utf8")).limits.maxTurnsPerHour).toBe(
      DEFAULT_LIMITS.maxTurnsPerHour,
    );
    await writeFile(path, "{corrupt");
    expect((await readSecurityConfig(path)).fullAccessBotIds).toEqual([]);
  });
});

describe("project budget ledger", () => {
  it("counts every agent of a project together", () => {
    const now = 1_000_000_000;
    const governor = new ExecutionGovernor(null, { ...DEFAULT_LIMITS }, () => now);
    const project = { id: "p1", turnsPerHour: 2, turnsPerDay: 5 };
    governor.turnStarting("a", "d1", "p1");
    governor.turnFinished("d1");
    governor.turnStarting("b", "d2", "p1");
    governor.turnFinished("d2");
    expect(governor.projectUsage("p1")).toEqual({ turnsLastHour: 2, turnsLastDay: 2 });
    expect(governor.canStartTurn("c", project)).toMatchObject({
      ok: false,
      limit: "projectTurnsPerHour",
    });
    expect(governor.canStartTurn("c", null)).toEqual({ ok: true });
  });
});

describe("audit log", () => {
  it("chains entries and detects tampering", async () => {
    root = await mkdtemp(join(tmpdir(), "alpha-audit-"));
    const audit = new AuditLog(root, () => new Date("2026-11-26T12:00:00Z"));
    await audit.initialize();
    audit.record("message.queued", { sha256: "a".repeat(64), length: 5 }, { botId: "bot-a" });
    audit.record("turn.started", { model: "m" }, { botId: "bot-a", turnId: "t1" });
    audit.record("turn.completed", { status: "completed" }, { botId: "bot-b" });
    await expect(audit.verify()).resolves.toEqual({ ok: true, entries: 3, brokenAtSeq: null });
    expect(audit.query({ botId: "bot-a" }).map((entry) => entry.type)).toEqual([
      "message.queued",
      "turn.started",
    ]);

    // Reopening continues the same chain.
    const reopened = new AuditLog(root, () => new Date("2026-11-26T12:01:00Z"));
    await reopened.initialize();
    reopened.record("mcp.call", { tool: "alpha_list_agents" });
    await expect(reopened.verify()).resolves.toMatchObject({ ok: true, entries: 4 });

    const file = join(root, "audit-2026-11.jsonl");
    const lines = (await readFile(file, "utf8")).trim().split("\n");
    const edited = JSON.parse(lines[1] ?? "{}");
    edited.data.model = "other";
    lines[1] = JSON.stringify(edited);
    await writeFile(file, `${lines.join("\n")}\n`);
    await expect(reopened.verify()).resolves.toMatchObject({ ok: false, brokenAtSeq: 2 });
  });
});

describe("execution governor", () => {
  it("limits concurrency, hourly turns and teammate messages", async () => {
    let now = 1_000_000_000;
    const governor = new ExecutionGovernor(
      null,
      { ...DEFAULT_LIMITS, maxConcurrentTurns: 1, maxTurnsPerHour: 2, maxAgentMessagesPerHour: 1 },
      () => now,
    );
    expect(governor.canStartTurn("a")).toEqual({ ok: true });
    governor.turnStarting("a", "d1");
    expect(governor.canStartTurn("b")).toMatchObject({ ok: false, retryable: true });
    governor.rekey("d1", "t1");
    governor.turnFinished("t1");
    governor.turnStarting("a", "d2");
    governor.turnFinished("d2");
    expect(governor.canStartTurn("a")).toMatchObject({
      ok: false,
      retryable: false,
      limit: "maxTurnsPerHour",
    });
    now += 60 * 60 * 1_000 + 1;
    expect(governor.canStartTurn("a")).toEqual({ ok: true });

    governor.agentMessageSent("a");
    expect(governor.canSendAgentMessage("a")).toMatchObject({ ok: false });
    expect(governor.canSendAgentMessage("b")).toEqual({ ok: true });
  });

  it("keeps counters across restarts", async () => {
    root = await mkdtemp(join(tmpdir(), "alpha-ledger-"));
    const path = join(root, "usage-ledger.json");
    const limits = { ...DEFAULT_LIMITS, maxTurnsPerHour: 1 };
    const first = new ExecutionGovernor(path, limits);
    await first.initialize();
    first.turnStarting("a", "d1");
    first.turnFinished("d1");
    await first.flush();
    const second = new ExecutionGovernor(path, limits);
    await second.initialize();
    expect(second.canStartTurn("a")).toMatchObject({ ok: false, limit: "maxTurnsPerHour" });
  });
});
