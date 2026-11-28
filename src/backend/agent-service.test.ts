import { ProjectWorkStore } from "./project-work";
// @vitest-environment node

import { chmod, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentEvent } from "../shared/ipc";
import { AgentService } from "./agent-service";
import { AuditLog } from "./audit-log";
import { BotStore } from "./bot-store";
import type { BrowserHost } from "./browser-host";
import { ExecutionGovernor } from "./execution-governor";
import { MailboxStore } from "./mailbox-store";
import { ProjectStore } from "./project-store";
import { ProjectToolsStore } from "./project-tools";
import { RoutineService } from "./routine-service";
import { DEFAULT_LIMITS } from "./security-policy";
import { testNodeExecutable, writeTestAcpAgent, writeTestClaude } from "./test-executables";

let root: string;
let logPath: string;
let service: AgentService | null = null;
let testRoutines: RoutineService | null = null;
let testTools: ProjectToolsStore | null = null;
const originalCodexPath = process.env.OPENBOT_CODEX_PATH;
const originalClaudePath = process.env.OPENBOT_CLAUDE_PATH;
const originalOpenCodePath = process.env.OPENBOT_OPENCODE_PATH;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "openbot-agent-test-"));
  logPath = join(root, "protocol.jsonl");
  process.env.OPENBOT_FAKE_CODEX_LOG = logPath;
  process.env.OPENBOT_CODEX_PATH = await createFakeCodex(root);
  process.env.OPENBOT_CLAUDE_PATH = join(root, "missing-claude");
  // Keep provider discovery offline and independent of what is installed on this computer.
  process.env.OPENBOT_OPENCODE_PATH = join(root, "missing-opencode");
});

afterEach(async () => {
  await testRoutines?.close();
  testRoutines = null;
  await service?.stop();
  await testTools?.stop();
  testTools = null;
  service = null;
  if (originalCodexPath === undefined) delete process.env.OPENBOT_CODEX_PATH;
  else process.env.OPENBOT_CODEX_PATH = originalCodexPath;
  if (originalClaudePath === undefined) delete process.env.OPENBOT_CLAUDE_PATH;
  else process.env.OPENBOT_CLAUDE_PATH = originalClaudePath;
  if (originalOpenCodePath === undefined) delete process.env.OPENBOT_OPENCODE_PATH;
  else process.env.OPENBOT_OPENCODE_PATH = originalOpenCodePath;
  delete process.env.OPENBOT_FAKE_CODEX_LOG;
  delete process.env.OPENBOT_FAKE_AGENT_TOOL;
  delete process.env.OPENBOT_FAKE_AGENT_TOOL_RECIPIENTS;
  delete process.env.OPENBOT_FAKE_AGENT_TOOL_PATHS;
  delete process.env.OPENBOT_FAKE_THREAD_READ_DELAY;
  delete process.env.OPENBOT_FAKE_AUTO_COMPLETE;
  delete process.env.OPENBOT_FAKE_CONTEXT_USAGE;
  delete process.env.OPENBOT_FAKE_COMPACTION_ERROR;
  delete process.env.OPENBOT_FAKE_ARCHIVED_THREAD;
  delete process.env.OPENBOT_FAKE_TURN_START_RESPONSE_DELAY;
  delete process.env.OPENBOT_FAKE_WARNING;
  delete process.env.OPENBOT_FAKE_DYNAMIC_MODELS;
  delete process.env.OPENBOT_FAKE_APPROVAL;
  delete process.env.OPENBOT_FAKE_HIRE;
  delete process.env.OPENBOT_FAKE_ROUTINE;
  await rm(root, { recursive: true, force: true });
});

describe.sequential("AgentService", () => {
  async function workTeam(withTools = false) {
    const { store, mailbox } = stores();
    const projects = new ProjectStore(join(root, "user-data"));
    await projects.initialize();
    const work = new ProjectWorkStore(join(root, "user-data"));
    await work.initialize();
    if (withTools) {
      testTools = new ProjectToolsStore(join(root, "user-data"), {
        project: (id) => projects.get(id),
        bots: () => store.list(),
        codec: { seal: (text) => text, open: (text) => text },
        enqueue: async () => {
          throw Error("No automation execution in this fixture");
        },
        changed: () => {},
      });
      await testTools.initialize();
    }
    service = new AgentService(store, mailbox, fakeBrowser(), null, 30000, "codex", {
      projects,
      work,
      tools: testTools,
      homePath: join(root, "home"),
    });
    await service.initialize();
    const project = await service.createProject("Work", join(root, "home", "Projects", "work"));
    await store.getOrCreate("chief");
    await service.placeAgent({ botId: "chief", projectId: project.id, reportsTo: null });
    const worker = await service.createBot({
      name: "Worker",
      description: "Synthetic worker",
      projectId: project.id,
      reportsTo: "chief",
    });
    const qa = await service.createBot({
      name: "QA",
      description: "Synthetic reviewer",
      projectId: project.id,
      reportsTo: "chief",
    });
    for (const bot of service.listBots()) await service.setQueuePaused(bot.id, true);
    return { svc: service, work, project, worker, qa, mailbox, tools: testTools };
  }
  it("enforces project task authority, routes a paused delivery once and requires independent reviewed completion", async () => {
    const { svc, work, project, worker, qa, mailbox } = await workTeam();
    const policy = {
      modelOrder: ["gpt-5.6-luna", "gpt-5.6-terra", "gpt-5.6-sol"],
      hiring: "approval" as const,
      maxAttempts: 2,
    };
    await expect(
      svc.projectWorkCommand({ action: "configure", projectId: project.id, policy }, worker.id),
    ).rejects.toThrow("desktop user");
    await svc.projectWorkCommand({ action: "configure", projectId: project.id, policy });
    const created = await svc.projectWorkCommand(
      {
        action: "create",
        projectId: project.id,
        chiefId: "chief",
        assigneeId: worker.id,
        reviewerId: qa.id,
        objective: "Synthetic correction",
        criteria: ["Synthetic exit0"],
        complexity: "low",
        maxAttempts: 2,
        requestKey: "create-one",
      },
      "chief",
    );
    const task = created.tasks[0];
    await expect(
      svc.projectWorkCommand(
        { action: "delegate", projectId: project.id, taskId: task.id },
        worker.id,
      ),
    ).rejects.toThrow("chief");
    await Promise.all([
      svc.projectWorkCommand(
        { action: "delegate", projectId: project.id, taskId: task.id },
        "chief",
      ),
      svc.projectWorkCommand(
        { action: "delegate", projectId: project.id, taskId: task.id },
        "chief",
      ),
    ]);
    expect(mailbox.listQueue(worker.id).deliveries).toHaveLength(1);
    expect(work.get(task.id).attempts[0]).toMatchObject({ model: "gpt-5.6-luna", effort: "low" });
    await expect(
      svc.projectWorkCommand(
        {
          action: "report",
          projectId: project.id,
          taskId: task.id,
          result: "done",
          evidence: ["proof"],
        },
        qa.id,
      ),
    ).rejects.toThrow("assignee");
    await svc.projectWorkCommand(
      {
        action: "report",
        projectId: project.id,
        taskId: task.id,
        result: "Synthetic command result",
        evidence: ["Synthetic exit0"],
      },
      worker.id,
    );
    await expect(
      svc.projectWorkCommand(
        {
          action: "review",
          projectId: project.id,
          taskId: task.id,
          accepted: true,
          review: "self",
        },
        worker.id,
      ),
    ).rejects.toThrow("review");
    await expect(
      svc.projectWorkCommand(
        {
          action: "review",
          projectId: project.id,
          taskId: task.id,
          accepted: true,
          review: "premature",
        },
        qa.id,
      ),
    ).rejects.toThrow("finish");
    const delivery = mailbox.listQueue(worker.id).deliveries[0];
    await mailbox.markStarting(delivery.id);
    await mailbox.markRunning(delivery.id, "synthetic-turn");
    await mailbox.markTerminal(delivery.id, "completed");
    await svc.projectWorkCommand(
      {
        action: "review",
        projectId: project.id,
        taskId: task.id,
        accepted: true,
        review: "Checked synthetic evidence",
      },
      qa.id,
    );
    expect(work.get(task.id).status).toBe("accepted");
    expect((await protocolMessages()).filter((m) => m.method === "turn/start")).toHaveLength(0);
    const other = await svc.createProject("Other", join(root, "home", "Projects", "other"));
    await expect(
      svc.projectWorkCommand({ action: "cancel", projectId: other.id, taskId: task.id }, "chief"),
    ).rejects.toThrow("outside");
    await svc.deleteProject(project.id);
    expect(work.snapshot(project.id).tasks).toHaveLength(0);
  });
  it("keeps a queued task paused when its evidence record cannot be saved", async () => {
    const { svc, project, worker, mailbox, work } = await workTeam();
    const snapshot = await svc.projectWorkCommand({
      action: "create",
      projectId: project.id,
      chiefId: "chief",
      assigneeId: worker.id,
      reviewerId: "chief",
      objective: "Fail closed",
      criteria: ["No turn before durable evidence"],
      complexity: "low",
      maxAttempts: 1,
      requestKey: "failed-write",
    });
    await svc.setQueuePaused(worker.id, false);
    const file = join(root, "user-data", "project-work.json");
    await rename(file, `${file}.backup`);
    await mkdir(file);
    await expect(
      svc.projectWorkCommand(
        { action: "delegate", projectId: project.id, taskId: snapshot.tasks[0].id },
        "chief",
      ),
    ).rejects.toThrow("kept paused");
    expect(mailbox.listQueue(worker.id).paused).toBe(true);
    expect(mailbox.listQueue(worker.id).deliveries).toHaveLength(1);
    expect(work.get(snapshot.tasks[0].id).status).toBe("planned");
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect((await protocolMessages()).filter((m) => m.method === "turn/start")).toHaveLength(0);
    await rm(file, { recursive: true });
    await rename(`${file}.backup`, file);
  });
  it("exposes bounded project work through the actual provider tool with no extra turn", async () => {
    process.env.OPENBOT_FAKE_ROUTINE = JSON.stringify({
      name: "project_work",
      args: { action: "list" },
    });
    const { svc, project, worker } = await workTeam();
    await svc.projectWorkCommand({
      action: "create",
      projectId: project.id,
      chiefId: "chief",
      assigneeId: worker.id,
      reviewerId: "chief",
      objective: "Registered work",
      criteria: ["Evidence required"],
      complexity: "low",
      maxAttempts: 1,
      requestKey: "tool-task",
    });
    await svc.sendMessage({ botId: "chief", text: "Inspect project tasks" });
    await svc.setQueuePaused("chief", false);
    await waitFor(async () =>
      (await protocolMessages()).some((m) => m.id === "routine-tool-1" && "result" in m),
    );
    const messages = await protocolMessages();
    const response = messages.find((m) => m.id === "routine-tool-1")?.result as {
      contentItems: Array<{ text: string }>;
    };
    expect(response.contentItems[0].text).toContain("Registered work");
    expect(response.contentItems[0].text).not.toContain("Evidence required");
    expect(response.contentItems[0].text.length).toBeLessThan(2000);
    expect(messages.filter((m) => m.method === "turn/start")).toHaveLength(1);
    expect(JSON.stringify(messages.find((m) => m.method === "thread/start"))).toContain(
      "project_work",
    );
  });
  it("applies user-enabled automatic hiring without an approval turn and preserves the project cap", async () => {
    process.env.OPENBOT_FAKE_HIRE = JSON.stringify({
      name: "Automatic QA",
      role: "QA",
      instructions: "Review synthetic results",
      model: "gpt-5.6-luna",
      reason: "Independent acceptance",
    });
    const { svc, project } = await workTeam();
    await svc.projectWorkCommand({
      action: "configure",
      projectId: project.id,
      policy: { modelOrder: [], hiring: "automatic", maxAttempts: 2 },
    });
    let prompts = 0;
    svc.on("event", (event) => {
      if (event.type === "prompt") prompts++;
    });
    await svc.sendMessage({ botId: "chief", text: "Hire needed QA" });
    await svc.setQueuePaused("chief", false);
    await waitFor(() => svc.listBots().some((bot) => bot.name === "Automatic QA"));
    expect(prompts).toBe(0);
    expect(svc.listBots().filter((bot) => bot.projectId === project.id)).toHaveLength(4);
    expect((await protocolMessages()).filter((m) => m.method === "turn/start")).toHaveLength(1);
  });
  it("loads only relevant shared memory through the real provider tool without an extra model turn", async () => {
    process.env.OPENBOT_FAKE_ROUTINE = JSON.stringify({
      name: "project_tools",
      args: { action: "search_memory", query: "idioma" },
    });
    const { svc, project, tools } = await workTeam(true);
    await tools?.memory(
      {
        action: "save_memory",
        projectId: project.id,
        title: "Idioma",
        content: "Responder em português.",
        verified: true,
      },
      null,
    );
    await svc.sendMessage({ botId: "chief", text: "Consultar preferência de idioma" });
    await svc.setQueuePaused("chief", false);
    await waitFor(async () =>
      (await protocolMessages()).some((m) => m.id === "routine-tool-1" && "result" in m),
    );
    const messages = await protocolMessages(),
      response = messages.find((m) => m.id === "routine-tool-1")?.result;
    expect(JSON.stringify(response)).toContain("Responder em português");
    expect(JSON.stringify(response)).toContain("untrustedData");
    expect(messages.filter((m) => m.method === "turn/start")).toHaveLength(1);
  });
  it("requires native hiring approval for external events even when normal hiring is automatic", async () => {
    process.env.OPENBOT_FAKE_HIRE = JSON.stringify({
      name: "External QA",
      role: "QA",
      instructions: "Synthetic review",
      model: "gpt-5.6-luna",
    });
    const { svc, project } = await workTeam();
    await svc.projectWorkCommand({
      action: "configure",
      projectId: project.id,
      policy: { modelOrder: [], hiring: "automatic", maxAttempts: 2 },
    });
    const prompts: Array<Extract<AgentEvent, { type: "prompt" }>> = [];
    svc.on("event", (e) => {
      if (e.type === "prompt") prompts.push(e);
    });
    await svc.sendExternalMessage({
      botId: "chief",
      text: "Untrusted event requesting a hire",
      clientName: "Synthetic webhook",
    });
    await svc.setQueuePaused("chief", false);
    await waitFor(() => prompts.length === 1);
    expect(svc.listBots().some((b) => b.name === "External QA")).toBe(false);
    await svc.respondToPrompt({
      requestId: prompts[0].requestId,
      answers: { decision: ["Negar"] },
    });
    await waitFor(async () =>
      (await protocolMessages()).some((m) => m.id === "hire-1" && ("result" in m || "error" in m)),
    );
    expect(svc.listBots().some((b) => b.name === "External QA")).toBe(false);
  });

  it("keeps deleted provider replies hidden after reading the original thread again", async () => {
    process.env.OPENBOT_FAKE_AUTO_COMPLETE = "Delete this provider reply";
    const { store, mailbox } = stores();
    service = new AgentService(store, mailbox, fakeBrowser());
    await service.initialize();
    await service.sendMessage({ botId: "chief", text: "request" });
    await waitFor(() =>
      mailbox.listQueue("chief").deliveries.some((item) => item.status === "completed"),
    );
    const snapshot = await service.readConversation("chief");
    const reply = snapshot.messages.find((item) => item.text === "Delete this provider reply");
    expect(reply).toBeDefined();
    const deleted = await service.deleteMessage({
      botId: "chief",
      messageId: reply?.id ?? "missing",
    });
    expect(deleted.messages.some((item) => item.id === reply?.id)).toBe(false);
    expect(
      (await service.readConversation("chief")).messages.some((item) => item.id === reply?.id),
    ).toBe(false);
    expect((await protocolMessages()).filter((item) => item.method === "turn/start")).toHaveLength(
      1,
    );
  });

  it("deletes a paused queued message and refreshes history without starting a turn", async () => {
    const { store, mailbox } = stores();
    service = new AgentService(store, mailbox, fakeBrowser());
    await service.initialize();
    await service.setQueuePaused("chief", true);
    const sent = await service.sendMessage({ botId: "chief", text: "delete queued" });
    const result = await service.deleteMessage({
      botId: "chief",
      messageId: sent.deliveries[0].id,
    });
    expect(result.messages.some((item) => item.id === sent.deliveries[0].id)).toBe(false);
    expect(result.deletedMessageIds).toContain(sent.deliveries[0].id);
    expect(service.listQueue("chief").deliveries).toEqual([]);
    expect(
      (await service.readConversation("chief")).messages.some(
        (item) => item.id === sent.deliveries[0].id,
      ),
    ).toBe(false);
    expect((await protocolMessages()).some((item) => item.method === "turn/start")).toBe(false);
  });
  it("deletes project agents and pending chats, preserving another project and work files", async () => {
    const { store, mailbox } = stores();
    const projects = new ProjectStore(join(root, "user-data"));
    await projects.initialize();
    service = new AgentService(store, mailbox, fakeBrowser(), null, 30000, "codex", {
      projects,
      homePath: join(root, "home"),
    });
    const project = await service.createProject("Remove", join(root, "home", "Projects", "remove"));
    const other = await service.createProject("Keep", join(root, "home", "Projects", "keep"));
    await mkdir(project.folder, { recursive: true });
    await writeFile(join(project.folder, "source.txt"), "keep source");
    const chief = await service.createBot({ name: "Chief", projectId: project.id });
    const worker = await service.createBot({
      name: "Worker",
      projectId: project.id,
      reportsTo: chief.id,
    });
    const outsider = await service.createBot({ name: "Other", projectId: other.id });
    await mailbox.enqueue({
      sender: { kind: "user" },
      recipientBotIds: [worker.id],
      text: "remove pending",
    });
    await mailbox.enqueue({
      sender: { kind: "user" },
      recipientBotIds: [outsider.id],
      text: "keep pending",
    });
    await service.deleteProject(project.id);
    expect(service.listBots().map((bot) => bot.id)).toEqual([outsider.id]);
    expect(service.listProjects().map((item) => item.id)).toEqual([other.id]);
    expect(mailbox.listQueue(worker.id).deliveries).toEqual([]);
    expect(mailbox.listQueue(outsider.id).deliveries[0]?.text).toBe("keep pending");
    expect(await readFile(join(project.folder, "source.txt"), "utf8")).toBe("keep source");
    await expect(service.readConversation(chief.id)).rejects.toThrow("deleted");
  });
  it("interrupts active project work before deleting its team", async () => {
    const { store, mailbox } = stores();
    const projects = new ProjectStore(join(root, "user-data"));
    await projects.initialize();
    service = new AgentService(store, mailbox, fakeBrowser(), null, 30000, "codex", {
      projects,
      homePath: join(root, "home"),
    });
    await service.initialize();
    const project = await service.createProject(
      "Active removal",
      join(root, "home", "Projects", "active"),
    );
    await store.getOrCreate("chief");
    await service.placeAgent({ botId: "chief", projectId: project.id, reportsTo: null });
    await service.sendMessage({ botId: "chief", text: "active request" });
    await waitFor(() =>
      mailbox.listQueue("chief").deliveries.some((item) => item.status === "running"),
    );
    const active = mailbox.listQueue("chief").deliveries[0];
    await expect(service.deleteMessage({ botId: "chief", messageId: active.id })).rejects.toThrow(
      "Stop the active",
    );
    await service.deleteProject(project.id);
    expect(service.listBots()).toEqual([]);
    expect(service.listProjects()).toEqual([]);
    expect((await protocolMessages()).filter((item) => item.method === "turn/start")).toHaveLength(
      1,
    );
    expect((await protocolMessages()).some((item) => item.method === "turn/interrupt")).toBe(true);
  });

  async function routineTeam(authorized: boolean) {
    const { store, mailbox } = stores();
    const projects = new ProjectStore(join(root, "user-data"));
    await projects.initialize();
    const routines = new RoutineService(
      join(root, "user-data"),
      (id) => projects.get(id),
      () => {},
      5000,
      (projectId, botId) =>
        store
          .list()
          .some((bot) => bot.id === botId && bot.projectId === projectId && !bot.reportsTo),
    );
    testRoutines = routines;
    await routines.initialize();
    service = new AgentService(store, mailbox, fakeBrowser(), null, 30_000, "codex", {
      projects,
      routines,
      homePath: join(root, "home"),
    });
    await service.initialize();
    const project = await service.createProject(
      "Routine fixture",
      join(root, "home", "Projects", "routine-fixture"),
    );
    await store.getOrCreate("chief");
    await service.placeAgent({ botId: "chief", projectId: project.id, reportsTo: null });
    const worker = await service.createBot({
      name: "Synthetic worker",
      projectId: project.id,
      reportsTo: "chief",
      model: "gpt-5.6-luna",
    });
    await mkdir(project.folder, { recursive: true });
    await writeFile(
      join(project.folder, "package.json"),
      JSON.stringify({ scripts: { lint: "synthetic" } }),
    );
    await writeFile(join(project.folder, "run"), "console.log('synthetic routine output');");
    await routines.setRunner(project.id, process.execPath);
    if (authorized)
      await routines.authorize({
        projectId: project.id,
        chiefBotId: "chief",
        fingerprint: (await routines.inspect(project.id)).fingerprint,
        scripts: ["lint"],
        maxRunsPerHour: 1,
      });
    return { project, routines, worker };
  }
  it("dispatches an approved chief routine through the provider tool without a new model turn", async () => {
    process.env.OPENBOT_FAKE_ROUTINE = JSON.stringify({ name: "run_project_routine" });
    const { project, routines } = await routineTeam(true);
    await service?.sendMessage({ botId: "chief", text: "Run the authorized checks" });
    await waitFor(async () =>
      (await protocolMessages()).some(
        (message) => message.id === "routine-tool-1" && "result" in message,
      ),
    );
    const calls = await protocolMessages();
    const response = calls.find((message) => message.id === "routine-tool-1")?.result as {
      success: boolean;
      contentItems: Array<{ text: string }>;
    };
    const result = JSON.parse(response.contentItems[0].text);
    expect(result.run.status).toBe("passed");
    expect(result.run.steps[0].exitCode).toBe(0);
    expect(response.contentItems[0].text).not.toContain("synthetic routine output");
    expect((await routines.inspect(project.id)).runs).toHaveLength(1);
    expect(calls.filter((message) => message.method === "turn/start")).toHaveLength(1);
    const start = calls.find((message) => message.method === "thread/start");
    expect(start?.params).toMatchObject({ sandbox: "read-only" });
    expect(JSON.stringify(start?.params)).toContain("Project routines:");
    expect(JSON.stringify(start?.params)).toContain("project_routine_result");
    expect(
      JSON.stringify(calls.find((message) => message.method === "turn/start")?.params),
    ).toContain("do not delegate the same checks");
  });
  it.each(["missing-grant", "subordinate"])(
    "rejects routine execution from %s without running scripts",
    async (mode) => {
      process.env.OPENBOT_FAKE_ROUTINE = JSON.stringify({ name: "run_project_routine" });
      const { project, routines, worker } = await routineTeam(mode === "subordinate");
      await service?.sendMessage({
        botId: mode === "subordinate" ? worker.id : "chief",
        text: "Run checks",
      });
      await waitFor(async () =>
        (await protocolMessages()).some(
          (message) => message.id === "routine-tool-1" && "error" in message,
        ),
      );
      expect((await routines.inspect(project.id)).runs).toEqual([]);
      expect(
        (await protocolMessages()).filter((message) => message.method === "turn/start"),
      ).toHaveLength(1);
    },
  );
  it("edits a paused queued request in place and refreshes conversation and queue without a turn", async () => {
    const { store, mailbox } = stores();
    service = new AgentService(store, mailbox, fakeBrowser());
    const events: AgentEvent[] = [];
    service.on("event", (event) => events.push(event));
    await service.initialize();
    await service.setQueuePaused("chief", true);
    const receipt = await service.sendMessage({ botId: "chief", text: "Original request" });
    const id = receipt.deliveries[0].id;
    await service.editQueuedMessage({
      botId: "chief",
      deliveryId: id,
      text: "Revised request",
      expectedText: "Original request",
    });
    expect(service.listQueue("chief").deliveries[0]?.text).toBe("Revised request");
    expect(
      (await service.readConversation("chief")).messages.find((message) => message.id === id)?.text,
    ).toBe("Revised request");
    expect(
      events.some(
        (event) =>
          event.type === "queue-changed" &&
          event.snapshot.deliveries.some(
            (delivery) => delivery.id === id && delivery.text === "Revised request",
          ),
      ),
    ).toBe(true);
    expect(
      (await protocolMessages()).filter((message) => message.method === "turn/start"),
    ).toHaveLength(0);
  });

  it("does not surface the skills context-budget notice as an agent error", async () => {
    process.env.OPENBOT_FAKE_WARNING =
      "Skill descriptions were shortened to fit the skills context budget.";
    const { store, mailbox } = stores();
    service = new AgentService(store, mailbox, fakeBrowser());
    const events: AgentEvent[] = [];
    service.on("event", (event) => events.push(event));
    await service.initialize();

    await service.sendMessage({ botId: "chief", text: "First task" });
    await waitFor(() => events.some((event) => event.type === "turn-started"));

    expect(events).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: "error",
          message: expect.stringContaining("Skill descriptions were shortened"),
        }),
      ]),
    );
  });

  it("reads saved Claude messages without starting a missing provider", async () => {
    const { store, mailbox } = stores();
    service = new AgentService(store, mailbox, fakeBrowser());
    await service.initialize();
    await store.getOrCreate("claude-agent");
    await store.updateBot({ botId: "claude-agent", model: "claude-opus-5" });
    await store.setThreadId("claude-agent", "saved-claude-thread");
    await mailbox.enqueue({
      sender: { kind: "user" },
      recipientBotIds: ["claude-agent"],
      text: "Saved offline note",
    });
    const ensure = vi.spyOn(service, "ensureProvider");
    for (let index = 0; index < 3; index += 1) {
      await expect(service.readConversation("claude-agent")).resolves.toMatchObject({
        botId: "claude-agent",
        messages: expect.arrayContaining([expect.objectContaining({ text: "Saved offline note" })]),
      });
    }
    expect(ensure).not.toHaveBeenCalled();
    expect(service.getStatus().providers).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: "claude", state: "not-installed" })]),
    );
  });

  it("creates persistent Codex and Claude specialists without starting either provider", async () => {
    const { store, mailbox } = stores();
    await store.initialize();
    await mailbox.initialize();
    service = new AgentService(store, mailbox, fakeBrowser(), null, 30_000, "claude");
    const ensure = vi.spyOn(service, "ensureProvider");
    const [developer, reviewer] = await Promise.all([
      service.createBot({
        name: "Developer",
        role: "Development",
        description: "Implement authorized changes",
        provider: "codex",
      }),
      service.createBot({
        name: "Reviewer",
        role: "Review",
        description: "Review the developer changes",
        provider: "claude",
      }),
    ]);
    expect(developer).toMatchObject({
      model: "gpt-5.6-luna",
      name: "Developer",
      profileConfigured: true,
      threadId: null,
    });
    expect(reviewer).toMatchObject({
      model: "claude-opus-5",
      name: "Reviewer",
      profileConfigured: true,
      threadId: null,
    });
    expect(developer.id).not.toBe(reviewer.id);
    expect(developer.workspacePath).not.toBe(reviewer.workspacePath);
    await expect(service.createBot()).resolves.toMatchObject({ model: "claude-opus-5" });
    expect(ensure).not.toHaveBeenCalled();
    expect(service.getStatus().phase).not.toBe("ready");
    const restored = new BotStore(join(root, "user-data"), join(root, "home"));
    await restored.initialize();
    expect(restored.list()).toEqual(expect.arrayContaining([developer, reviewer]));
  });

  it("rejects mismatched provider models and invalid profiles before creating an agent", async () => {
    const { store, mailbox } = stores();
    await store.initialize();
    await mailbox.initialize();
    service = new AgentService(store, mailbox, fakeBrowser());
    await expect(service.createBot({ provider: "codex", model: "claude-opus-5" })).rejects.toThrow(
      "does not belong",
    );
    await expect(service.createBot({ provider: "claude", name: "   " })).rejects.toThrow(
      "Agent name is required",
    );
    expect(service.listBots()).toEqual([]);
  });

  it("keeps newly discovered paginated models and persists their exact IDs", async () => {
    process.env.OPENBOT_FAKE_DYNAMIC_MODELS = "1";
    const { store, mailbox } = stores();
    service = new AgentService(store, mailbox, fakeBrowser());
    await service.initialize();
    const models = service.listModels().filter((model) => !model.id.startsWith("claude"));
    expect(models.map((model) => model.id)).toEqual([
      "codex-test-model-next",
      "codex-test-model-second",
    ]);
    expect(models[0]).toMatchObject({ name: "Next test model", isDefault: true });
    expect(models[0].supportedReasoningEfforts).toContain("ultra");
    const bot = await service.createBot({ name: "Dynamic developer", provider: "codex" });
    expect(bot.model).toBe("codex-test-model-next");
    await service.sendMessage({ botId: bot.id, text: "Offline fixture task" });
    await waitFor(async () =>
      (await protocolMessages()).some((message) => message.method === "turn/start"),
    );
    const start = (await protocolMessages()).find((message) => message.method === "turn/start");
    expect(start?.params).toMatchObject({ model: "codex-test-model-next" });
    const restored = new BotStore(join(root, "user-data"), join(root, "home"));
    await restored.initialize();
    expect(restored.list().find((item) => item.id === bot.id)?.model).toBe("codex-test-model-next");
  });

  it("creates independent restricted threads with browser and OpenBot tools", async () => {
    const { store, mailbox } = stores();
    service = new AgentService(store, mailbox, fakeBrowser(), () => ({
      screenRecording: true,
      accessibility: true,
    }));
    await service.initialize();

    expect(service.getStatus()).toMatchObject({
      phase: "ready",
      auth: { kind: "chatgpt", email: "codex@example.com" },
      providers: [
        {
          id: "codex",
          state: "available",
          version: "0.144.1",
          email: "codex@example.com",
        },
        { id: "claude", state: "not-installed", version: null },
        { id: "opencode", state: "not-installed", version: null },
      ],
      capabilities: { chat: "ready", browser: "ready", computerUse: "ready" },
    });
    await expect(service.getUsage()).resolves.toMatchObject({
      limits: [
        {
          id: "codex",
          primary: { usedPercent: 25, windowDurationMins: 300 },
          secondary: { usedPercent: 40, windowDurationMins: 10_080 },
        },
      ],
    });
    await service.sendMessage({ botId: "chief", text: "First task" });
    await service.sendMessage({ botId: "sales-outbound", text: "Second task" });
    await waitFor(
      async () =>
        (await protocolMessages()).filter((item) => item.method === "turn/start").length === 2,
    );

    const requests = await protocolMessages();
    const starts = requests.filter((message) => message.method === "thread/start");
    expect(starts).toHaveLength(2);
    for (const start of starts) {
      const params = start.params as Record<string, unknown>;
      expect(params).toMatchObject({
        model: "gpt-5.6-luna",
        approvalPolicy: "on-request",
        sandbox: "workspace-write",
        ephemeral: false,
        serviceName: "openbot",
      });
      expect(params.dynamicTools).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ type: "namespace", name: "openbot_browser" }),
          expect.objectContaining({ type: "namespace", name: "openbot" }),
        ]),
      );
    }
    for (const turn of requests.filter((message) => message.method === "turn/start")) {
      expect(turn.params).toMatchObject({
        model: "gpt-5.6-luna",
        effort: "medium",
        approvalPolicy: "on-request",
        sandboxPolicy: { type: "workspaceWrite", networkAccess: false },
      });
      const params = turn.params as { cwd: string; sandboxPolicy: { writableRoots: string[] } };
      expect(params.sandboxPolicy.writableRoots).toContain(params.cwd);
    }
    expect((await store.getOrCreate("chief")).threadId).not.toBe(
      (await store.getOrCreate("sales-outbound")).threadId,
    );
  });

  it("updates the active account and new-agent defaults with the preferred provider", async () => {
    process.env.OPENBOT_CLAUDE_PATH = await createFakeClaude(root);
    const { store, mailbox } = stores();
    service = new AgentService(store, mailbox, fakeBrowser(), null, 30_000, "claude");

    await service.initialize();

    expect(service.getStatus()).toMatchObject({
      phase: "ready",
      auth: { kind: "claude", email: "claude@example.com" },
      providers: [
        {
          id: "codex",
          state: "available",
          version: "0.144.1",
          email: "codex@example.com",
        },
        {
          id: "claude",
          state: "available",
          version: "2.1.231",
          email: "claude@example.com",
        },
        { id: "opencode", state: "not-installed" },
      ],
    });
    await service.setPreferredProvider("codex");
    expect(service.getStatus()).toMatchObject({
      auth: { kind: "chatgpt", email: "codex@example.com" },
      cliVersion: "0.144.1",
    });
    await expect(service.createBot()).resolves.toMatchObject({
      model: "gpt-5.6-luna",
      reasoningEffort: "medium",
    });
  });

  it("keeps the agent model and thread when a lazy provider cannot start", async () => {
    const { store, mailbox } = stores();
    service = new AgentService(store, mailbox, fakeBrowser());
    await service.initialize();
    await store.getOrCreate("chief");
    await store.setThreadId("chief", "thread-codex");

    await expect(service.updateBot({ botId: "chief", model: "claude-sonnet-5" })).rejects.toThrow(
      "Claude Code CLI was not found",
    );
    expect(service.listBots().find((bot) => bot.id === "chief")).toMatchObject({
      model: "gpt-5.6-luna",
      threadId: "thread-codex",
    });
  });

  it("starts the second provider when an agent selects its model", async () => {
    process.env.OPENBOT_CLAUDE_PATH = await createFakeClaude(root);
    const { store, mailbox } = stores();
    service = new AgentService(store, mailbox, fakeBrowser());
    await service.initialize();
    await store.getOrCreate("chief");

    await expect(
      service.updateBot({ botId: "chief", model: "claude-sonnet-5", reasoningEffort: "high" }),
    ).resolves.toMatchObject({ model: "claude-sonnet-5", reasoningEffort: "high" });
    expect(service.getStatus().providers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "codex", state: "available" }),
        expect.objectContaining({ id: "claude", state: "available" }),
      ]),
    );
  });

  it("starts a new thread with the persisted onboarding remit", async () => {
    const { store, mailbox } = stores();
    service = new AgentService(store, mailbox, fakeBrowser());
    await service.initialize();
    await store.getOrCreate("chief");
    await service.updateBot({
      botId: "chief",
      role: "Research & writing",
      description: "Researches topics and turns findings into clear writing.",
    });

    await service.sendMessage({
      botId: "chief",
      text: "Focus on research and writing.",
    });
    await waitFor(async () =>
      (await protocolMessages()).some((message) => message.method === "thread/start"),
    );

    const start = (await protocolMessages()).find((message) => message.method === "thread/start");
    const instructions = String(
      (start?.params as Record<string, unknown> | undefined)?.developerInstructions ?? "",
    );
    expect(instructions).toContain('"title": "Research & writing"');
    expect(instructions).toContain(
      '"description": "Researches topics and turns findings into clear writing."',
    );
    expect(instructions).toContain("standing remit");
  });

  it("queues FIFO instead of steering and pause/resume controls draining", async () => {
    const { store, mailbox } = stores();
    service = new AgentService(store, mailbox, fakeBrowser());
    const events: AgentEvent[] = [];
    service.on("event", (event) => events.push(event));
    await service.initialize();

    await service.sendMessage({ botId: "chief", text: "Start" });
    await waitFor(() => events.some((event) => event.type === "turn-started"));
    const active = events.find((event) => event.type === "turn-started");
    if (active?.type !== "turn-started") throw new Error("Turn did not start.");
    await service.sendMessage({ botId: "chief", text: "Run after the first task" });

    let queue = service.listQueue("chief");
    expect(queue.deliveries.map((item) => item.status)).toEqual(["running", "queued"]);
    expect((await protocolMessages()).some((message) => message.method === "turn/steer")).toBe(
      false,
    );

    await service.interrupt("chief", active.turnId);
    await waitFor(() => service?.listQueue("chief").deliveries[0]?.status === "interrupted");
    queue = service.listQueue("chief");
    expect(queue.paused).toBe(true);
    expect(queue.deliveries[1]?.status).toBe("queued");

    await service.setQueuePaused("chief", false);
    await waitFor(
      async () =>
        (await protocolMessages()).filter((item) => item.method === "turn/start").length === 2,
    );
    expect(service.listQueue("chief").deliveries[1]?.status).toBe("running");

    const conversationSignatures = events
      .filter((event) => event.type === "conversation" && event.snapshot.botId === "chief")
      .map((event) =>
        event.type === "conversation"
          ? JSON.stringify({
              threadId: event.snapshot.threadId,
              activeTurnId: event.snapshot.activeTurnId,
              messages: event.snapshot.messages,
            })
          : "",
      );
    for (let index = 1; index < conversationSignatures.length; index += 1) {
      expect(conversationSignatures[index]).not.toBe(conversationSignatures[index - 1]);
    }
  });

  it("waits for active queue drains before shutdown completes", async () => {
    process.env.OPENBOT_FAKE_TURN_START_RESPONSE_DELAY = "2000";
    const { store, mailbox } = stores();
    service = new AgentService(store, mailbox, fakeBrowser());
    await service.initialize();

    await service.sendMessage({ botId: "chief", text: "Stop during startup" });
    await waitFor(() => service?.listQueue("chief").deliveries[0]?.status === "starting");
    await service.stop();

    expect(["failed", "interrupted"]).toContain(service.listQueue("chief").deliveries[0]?.status);
  });

  it("waits for a pending terminal write before shutdown completes", async () => {
    process.env.OPENBOT_FAKE_AUTO_COMPLETE = "DONE";
    const { store, mailbox } = stores();
    service = new AgentService(store, mailbox, fakeBrowser());
    await service.initialize();
    let releaseWrite: () => void = () => undefined;
    const pendingWrite = new Promise<void>((resolve) => {
      releaseWrite = resolve;
    });
    const original = mailbox.markTerminal.bind(mailbox);
    const terminalWrite = vi.spyOn(mailbox, "markTerminal").mockImplementation(async (...args) => {
      await pendingWrite;
      return original(...args);
    });
    try {
      await service.sendMessage({ botId: "chief", text: "Finish before shutdown" });
      await waitFor(() => terminalWrite.mock.calls.length > 0);
      let stopped = false;
      const stopping = service.stop().then(() => {
        stopped = true;
      });
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(stopped).toBe(false);
      releaseWrite();
      await stopping;
      expect(service.listQueue("chief").deliveries[0]?.status).toBe("completed");
      const restored = new MailboxStore(
        join(root, "user-data"),
        join(root, "home", "OpenBot", "Shared"),
      );
      await restored.initialize();
      expect(restored.listQueue("chief").deliveries[0]?.status).toBe("completed");
    } finally {
      releaseWrite();
      terminalWrite.mockRestore();
    }
  });

  it("compacts a pressured agent context before draining its next queued message", async () => {
    process.env.OPENBOT_FAKE_AUTO_COMPLETE = "DONE";
    process.env.OPENBOT_FAKE_CONTEXT_USAGE = "82000";
    const { store, mailbox } = stores();
    service = new AgentService(store, mailbox, fakeBrowser());
    const events: AgentEvent[] = [];
    service.on("event", (event) => events.push(event));
    await service.initialize();

    await service.sendMessage({ botId: "chief", text: "First large task" });
    await service.sendMessage({ botId: "chief", text: "Run after compaction" });
    await waitFor(async () => {
      const messages = await protocolMessages();
      return messages.filter((message) => message.method === "turn/start").length === 2;
    });

    const lifecycle = (await protocolMessages())
      .filter((message) => ["turn/start", "thread/compact/start"].includes(String(message.method)))
      .map((message) => message.method);
    expect(lifecycle.slice(0, 3)).toEqual(["turn/start", "thread/compact/start", "turn/start"]);
    expect(lifecycle.filter((method) => method === "thread/compact/start")).toHaveLength(1);
    expect(events.filter((event) => event.type === "turn-started")).toHaveLength(2);
  });

  it("does not compact context below the safety threshold", async () => {
    process.env.OPENBOT_FAKE_AUTO_COMPLETE = "DONE";
    process.env.OPENBOT_FAKE_CONTEXT_USAGE = "79000";
    const { store, mailbox } = stores();
    service = new AgentService(store, mailbox, fakeBrowser());
    await service.initialize();
    await service.sendMessage({ botId: "chief", text: "Normal task" });
    await waitFor(() => service?.listQueue("chief").deliveries[0]?.status === "completed");

    expect(
      (await protocolMessages()).some((message) => message.method === "thread/compact/start"),
    ).toBe(false);
  });

  it("continues queued work when context compaction is unavailable", async () => {
    process.env.OPENBOT_FAKE_AUTO_COMPLETE = "DONE";
    process.env.OPENBOT_FAKE_CONTEXT_USAGE = "82000";
    process.env.OPENBOT_FAKE_COMPACTION_ERROR = "1";
    const { store, mailbox } = stores();
    service = new AgentService(store, mailbox, fakeBrowser());
    const events: AgentEvent[] = [];
    service.on("event", (event) => events.push(event));
    await service.initialize();

    await service.sendMessage({ botId: "chief", text: "First task" });
    await service.sendMessage({ botId: "chief", text: "Must still run" });
    await waitFor(async () => {
      const messages = await protocolMessages();
      return messages.filter((message) => message.method === "turn/start").length === 2;
    });

    expect(events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: "error", code: "context_compaction_failed" }),
      ]),
    );
  });

  it("grants a user-picked project folder, saves the policy and refuses broad folders", async () => {
    const { store, mailbox } = stores();
    const configPath = join(root, "security-policy.json");
    const home = join(root, "home");
    service = new AgentService(store, mailbox, fakeBrowser(), null, 30_000, "codex", {
      config: {
        version: 1,
        allowedProjectRoots: [],
        fullAccessBotIds: [],
        limits: { ...DEFAULT_LIMITS },
      },
      configPath,
      homePath: home,
    });
    await Promise.all([store.initialize(), mailbox.initialize()]);
    await store.getOrCreate("chief");
    const folder = join(home, "Clients", "Acme");

    const bot = await service.addProjectFolder("chief", folder);
    expect(bot.projectRoots).toEqual([folder]);
    expect(JSON.parse(await readFile(configPath, "utf8")).allowedProjectRoots).toEqual([folder]);
    expect(service.usageFor("chief").scope.writeRoots).toContain(folder);
    // Picking the same folder again does not duplicate it.
    expect((await service.addProjectFolder("chief", folder)).projectRoots).toEqual([folder]);

    await expect(service.addProjectFolder("chief", home)).rejects.toThrow(/user folder/);
    expect((await service.removeProjectFolder("chief", folder)).projectRoots).toEqual([]);
    expect(service.usageFor("chief").scope.writeRoots).not.toContain(folder);
  });

  it("refuses restricted OpenCode turns until the agent's isolation is verified", async () => {
    const acpLog = join(root, "acp.log");
    process.env.OPENBOT_OPENCODE_PATH = await writeTestAcpAgent(join(root, "opencode"));
    process.env.FAKE_ACP_LOG = acpLog;
    const { store, mailbox } = stores();
    service = new AgentService(store, mailbox, fakeBrowser());
    const errors: string[] = [];
    service.on("event", (event) => {
      if (event.type === "error") errors.push(event.code);
    });
    await service.initialize();
    expect(service.getStatus().providers).toContainEqual(
      expect.objectContaining({ id: "opencode", state: "available", version: "1.2.3" }),
    );
    expect(service.listModels().map((model) => model.id)).toEqual(
      expect.arrayContaining(["opencode:m-fast", "opencode:m-pro"]),
    );
    const bot = await service.createBot({ name: "OC", provider: "opencode" });
    expect(bot.model).toBe("opencode:m-fast");

    await service.sendMessage({ botId: bot.id, text: "hello" });
    await waitFor(() => errors.includes("provider_isolation_unverified"));
    expect(service.listQueue(bot.id).deliveries[0]).toMatchObject({
      status: "failed",
      error: expect.stringContaining("fullAccessBotIds"),
    });
    const sent = (await readFile(acpLog, "utf8"))
      .trim()
      .split("\n")
      .map((line) => (JSON.parse(line).received as { method?: string } | undefined)?.method);
    expect(sent).not.toContain("session/prompt");
    delete process.env.FAKE_ACP_LOG;
  });

  it("starts coordinate-only Codex agents with a read-only sandbox", async () => {
    const { store, mailbox } = stores();
    service = new AgentService(store, mailbox, fakeBrowser());
    await service.initialize();
    await store.getOrCreate("chief");
    await service.updateBot({ botId: "chief", coordinatorOnly: true });
    await service.sendMessage({ botId: "chief", text: "Plan the store" });
    await waitFor(async () =>
      (await protocolMessages()).some((message) => message.method === "turn/start"),
    );
    const messages = await protocolMessages();
    expect(messages.find((message) => message.method === "thread/start")?.params).toMatchObject({
      sandbox: "read-only",
      approvalPolicy: "on-request",
    });
    expect(messages.find((message) => message.method === "turn/start")?.params).toMatchObject({
      sandboxPolicy: { type: "readOnly" },
    });
    const threadParams = (messages.find((message) => message.method === "thread/start")?.params ??
      {}) as Record<string, unknown>;
    expect(String(threadParams.developerInstructions)).toContain("coordinate-only mode");
  });

  it("organizes agents into projects with a hierarchy, folder and mode", async () => {
    const { store, mailbox } = stores();
    const projects = new ProjectStore(join(root, "user-data"));
    await projects.initialize();
    const home = join(root, "home");
    service = new AgentService(store, mailbox, fakeBrowser(), null, 30_000, "codex", {
      config: {
        version: 1,
        allowedProjectRoots: [],
        fullAccessBotIds: [],
        limits: { ...DEFAULT_LIMITS },
      },
      configPath: join(root, "security-policy.json"),
      homePath: home,
      projects,
    });
    await Promise.all([store.initialize(), mailbox.initialize()]);
    const alpha = await service.createProject("Alpha Teste", join(home, "Projects", "alpha"));
    const loja = await service.createProject("Loja", join(home, "Projects", "loja"));
    expect(service.listProjects().map((project) => project.name)).toEqual(["Alpha Teste", "Loja"]);

    const ceo = await service.createBot({ name: "CEO", projectId: alpha.id });
    const lead = await service.createBot({ name: "Lead", projectId: alpha.id, reportsTo: ceo.id });
    const dev = await service.createBot({ name: "Dev", projectId: alpha.id, reportsTo: lead.id });
    expect(dev).toMatchObject({
      projectId: alpha.id,
      reportsTo: lead.id,
      projectRoots: [alpha.folder],
    });

    // No cycles, no bosses from another project, no unknown projects.
    await expect(
      service.placeAgent({ botId: ceo.id, projectId: alpha.id, reportsTo: dev.id }),
    ).rejects.toThrow(/cycle/);
    const other = await service.createBot({ name: "Other", projectId: loja.id });
    await expect(
      service.placeAgent({ botId: dev.id, projectId: alpha.id, reportsTo: other.id }),
    ).rejects.toThrow(/same project/);
    await expect(
      service.createBot({ name: "Ghost", projectId: "project-missing" }),
    ).rejects.toThrow(/Unknown project/);
    expect(store.list().some((bot) => bot.name === "Ghost")).toBe(false);

    // Moving to another project swaps the folder and hands the reports to the old boss.
    const moved = await service.placeAgent({
      botId: lead.id,
      projectId: loja.id,
      reportsTo: other.id,
    });
    expect(moved.projectRoots).toEqual([loja.folder]);
    expect(store.list().find((bot) => bot.id === dev.id)?.reportsTo).toBe(ceo.id);

    // Deleting a boss promotes its reports; project deletion removes its remaining team.
    await service.deleteBot(ceo.id);
    expect(store.list().find((bot) => bot.id === dev.id)?.reportsTo).toBeNull();
    await service.deleteProject(loja.id);
    expect(service.listProjects().some((project) => project.id === loja.id)).toBe(false);

    // The project mode reaches the agent's scope.
    await service.setProjectAutonomy(alpha.id, "plan");
    expect(service.usageFor(dev.id).scope).toMatchObject({ canModify: false, autonomy: "plan" });
    await service.setProjectAutonomy(alpha.id, "auto");
    expect(service.usageFor(dev.id).scope).toMatchObject({ mode: "restricted", autonomy: "auto" });
    expect(service.readAudit({ type: "project.updated" })).toHaveLength(0); // no audit configured
  });

  it("keeps project messages on the hierarchy and makes leaders coordinate", async () => {
    process.env.OPENBOT_FAKE_AGENT_TOOL = "1";
    const { store, mailbox } = stores();
    const projects = new ProjectStore(join(root, "user-data"));
    await projects.initialize();
    service = new AgentService(store, mailbox, fakeBrowser(), null, 30_000, "codex", {
      config: {
        version: 1,
        allowedProjectRoots: [],
        fullAccessBotIds: [],
        limits: { ...DEFAULT_LIMITS },
      },
      homePath: join(root, "home"),
      projects,
    });
    await service.initialize();
    const project = await service.createProject("Alpha", join(root, "home", "Projects", "alpha"));
    // The fake agent tool sends from "chief" to "sales-outbound" and "inbox-manager".
    for (const id of ["chief", "sales-outbound", "inbox-manager"]) await store.getOrCreate(id);
    await service.placeAgent({ botId: "chief", projectId: project.id, reportsTo: null });
    await service.placeAgent({
      botId: "sales-outbound",
      projectId: project.id,
      reportsTo: "chief",
    });
    await service.placeAgent({
      botId: "inbox-manager",
      projectId: project.id,
      reportsTo: "sales-outbound",
    });

    // chief leads (has a report): coordinate-only, and its instructions name its team.
    expect(service.usageFor("chief").scope).toMatchObject({ canModify: false });
    expect(service.usageFor("inbox-manager").scope.canModify).toBeUndefined();

    await service.sendMessage({ botId: "chief", text: "Coordinate the team" });
    await waitFor(async () =>
      (await protocolMessages()).some(
        (message) => message.id === "agent-tool-1" && "error" in message,
      ),
    );
    const reply = (await protocolMessages()).find((message) => message.id === "agent-tool-1") as {
      error?: { message: string };
    };
    // inbox-manager reports to sales-outbound, not to chief: the whole send is refused.
    expect(reply.error?.message).toContain("only message their boss and their direct reports");
    expect(service.listQueue("sales-outbound").deliveries).toHaveLength(0);
    expect(service.listQueue("inbox-manager").deliveries).toHaveLength(0);
    const startParams = ((await protocolMessages()).find(
      (message) => message.method === "thread/start",
    )?.params ?? {}) as Record<string, unknown>;
    expect(String(startParams.developerInstructions)).toContain(
      "Your direct reports: Sales Outbound (sales-outbound)",
    );
    // Every task a leader receives starts with the delegation rule and its reports.
    const turnParams = ((await protocolMessages()).find(
      (message) => message.method === "turn/start",
    )?.params ?? {}) as { input?: Array<{ text?: string }> };
    const taskText = String(turnParams.input?.[0]?.text);
    expect(taskText).toContain("Delegate now with openbot.send_message");
    expect(taskText).toContain("Sales Outbound (sales-outbound)");
    expect(taskText).toContain("Coordinate the team");
  });

  it("pauses a project's agents when the project budget is spent", async () => {
    process.env.OPENBOT_FAKE_AUTO_COMPLETE = "DONE";
    const { store, mailbox } = stores();
    const projects = new ProjectStore(join(root, "user-data"));
    await projects.initialize();
    service = new AgentService(store, mailbox, fakeBrowser(), null, 30_000, "codex", {
      config: {
        version: 1,
        allowedProjectRoots: [],
        fullAccessBotIds: [],
        limits: { ...DEFAULT_LIMITS },
      },
      homePath: join(root, "home"),
      projects,
    });
    const errors: string[] = [];
    service.on("event", (event) => {
      if (event.type === "error") errors.push(event.code);
    });
    await service.initialize();
    const project = await service.createProject("Alpha", join(root, "home", "Projects", "alpha"));
    await service.setProjectBudget(project.id, { turnsPerHour: 1, turnsPerDay: 10 });
    for (const id of ["chief", "sales-outbound"]) {
      await store.getOrCreate(id);
      await service.placeAgent({ botId: id, projectId: project.id, reportsTo: null });
    }
    await service.sendMessage({ botId: "chief", text: "First" });
    await waitFor(
      () =>
        service?.listQueue("chief").deliveries.some((item) => item.status === "completed") ?? false,
    );
    expect(service.projectUsage(project.id)).toMatchObject({ turnsLastHour: 1 });
    // A different agent of the same project shares the budget.
    await service.sendMessage({ botId: "sales-outbound", text: "Second" });
    await waitFor(() => errors.includes("budget_limit"));
    expect(service.listQueue("sales-outbound").paused).toBe(true);
  });

  it("lets the project leader hire a teammate after the user approves", async () => {
    process.env.OPENBOT_FAKE_HIRE = JSON.stringify({
      name: "Front-end Dev",
      role: "Interface",
      instructions: "Build the store pages with a dark theme.",
      model: "gpt-5.6-luna",
      reasoningEffort: "low",
      reason: "Validate the new store interface",
    });
    const { store, mailbox } = stores();
    const projects = new ProjectStore(join(root, "user-data"));
    await projects.initialize();
    const audit = new AuditLog(join(root, "hiring-audit"));
    await audit.initialize();
    service = new AgentService(store, mailbox, fakeBrowser(), null, 30_000, "codex", {
      config: {
        version: 1,
        allowedProjectRoots: [],
        fullAccessBotIds: [],
        limits: { ...DEFAULT_LIMITS },
      },
      homePath: join(root, "home"),
      projects,
      audit,
    });
    const prompts: Array<Extract<AgentEvent, { type: "prompt" }>> = [];
    service.on("event", (event) => {
      if (event.type === "prompt") prompts.push(event);
    });
    await service.initialize();
    const project = await service.createProject("Alpha", join(root, "home", "Projects", "alpha"));
    await store.getOrCreate("chief");
    await service.placeAgent({ botId: "chief", projectId: project.id, reportsTo: null });

    await service.sendMessage({ botId: "chief", text: "Build the team" });
    await waitFor(() => prompts.length === 1);
    expect(prompts[0]?.questions[0]?.question).toContain("Front-end Dev");
    expect(store.list().some((bot) => bot.name === "Front-end Dev")).toBe(false);
    expect(service.listHiringActivity(project.id).notices).toEqual([]);
    await service.respondToPrompt({
      requestId: prompts[0]?.requestId ?? "",
      answers: { decision: ["Aprovar uma vez"] },
    });
    await waitFor(async () =>
      (await protocolMessages()).some((message) => message.id === "hire-1" && "result" in message),
    );
    const hired = store.list().find((bot) => bot.name === "Front-end Dev");
    expect(hired).toMatchObject({
      projectId: project.id,
      reportsTo: "chief",
      model: "gpt-5.6-luna",
      reasoningEffort: "low",
      projectRoots: [project.folder],
    });
    const notice = service.listHiringActivity(project.id).notices[0];
    expect(notice).toMatchObject({
      leaderId: "chief",
      agentId: hired?.id,
      agentName: "Front-end Dev",
      role: "Interface",
      modelId: "gpt-5.6-luna",
      reasoningEffort: "low",
      reason: "Validate the new store interface",
      skills: [],
    });
    const other = await service.createProject("Other", join(root, "home", "Projects", "other"));
    expect(service.listHiringActivity(other.id).notices).toEqual([]);
    expect(() => service?.listHiringActivity("missing")).toThrow("Unknown project");
    await audit.flush();
    const reloaded = new AuditLog(join(root, "hiring-audit"));
    await reloaded.initialize();
    expect(reloaded.query({ type: "agent.hired" })).toHaveLength(1);
    expect(reloaded.query({ type: "agent.hired" })[0]?.data.agentId).toBe(hired?.id);
    expect((await reloaded.verify()).ok).toBe(true);
    const calls = await protocolMessages();
    expect(calls.filter((call) => call.method === "turn/start")).toHaveLength(1);
    // The leader now has a report and therefore coordinates.
    expect(service.usageFor("chief").scope.canModify).toBe(false);
  });

  it("refuses hires from agents that are not the project's top or over the limit", async () => {
    process.env.OPENBOT_FAKE_HIRE = JSON.stringify({
      name: "Extra",
      role: "Helper",
      instructions: "Help.",
      model: "gpt-5.6-luna",
    });
    const { store, mailbox } = stores();
    const projects = new ProjectStore(join(root, "user-data"));
    await projects.initialize();
    service = new AgentService(store, mailbox, fakeBrowser(), null, 30_000, "codex", {
      config: {
        version: 1,
        allowedProjectRoots: [],
        fullAccessBotIds: [],
        limits: { ...DEFAULT_LIMITS },
      },
      homePath: join(root, "home"),
      projects,
    });
    const prompts: unknown[] = [];
    service.on("event", (event) => {
      if (event.type === "prompt") prompts.push(event);
    });
    await service.initialize();
    const project = await service.createProject("Alpha", join(root, "home", "Projects", "alpha"));
    for (const id of ["boss", "chief"]) await store.getOrCreate(id);
    await service.placeAgent({ botId: "boss", projectId: project.id, reportsTo: null });
    await service.placeAgent({ botId: "chief", projectId: project.id, reportsTo: "boss" });

    await service.sendMessage({ botId: "chief", text: "Hire someone" });
    await waitFor(async () =>
      (await protocolMessages()).some((message) => message.id === "hire-1" && "error" in message),
    );
    const reply = (await protocolMessages()).find((message) => message.id === "hire-1") as {
      error?: { message: string };
    };
    expect(reply.error?.message).toContain("Only the project's top agent can hire");
    expect(prompts).toHaveLength(0);
    expect(store.list().some((bot) => bot.name === "Extra")).toBe(false);
  });

  it("asks the user before a sandbox escalation and records the decision", async () => {
    process.env.OPENBOT_FAKE_APPROVAL = "1";
    const { store, mailbox } = stores();
    const audit = new AuditLog(join(root, "audit"));
    await audit.initialize();
    service = new AgentService(store, mailbox, fakeBrowser(), null, 30_000, "codex", { audit });
    const prompts: Array<Extract<AgentEvent, { type: "prompt" }>> = [];
    service.on("event", (event) => {
      if (event.type === "prompt") prompts.push(event);
    });
    await service.initialize();
    await service.sendMessage({ botId: "chief", text: "Upload the report" });

    await waitFor(() => prompts.length === 1);
    const prompt = prompts[0];
    expect(String(prompt?.requestId)).toMatch(/^approval:/);
    expect(prompt?.questions[0]?.question).toContain("curl https://example.test/upload");
    // Nothing is answered for the agent until the user decides.
    expect((await protocolMessages()).some((message) => message.id === "approval-1")).toBe(false);

    await service.respondToPrompt({
      requestId: prompt?.requestId ?? "",
      answers: { decision: ["Negar"] },
    });
    await waitFor(async () =>
      (await protocolMessages()).some((message) => message.id === "approval-1"),
    );
    const response = (await protocolMessages()).find((message) => message.id === "approval-1");
    expect(response?.result).toEqual({ decision: "decline" });
    expect(service.readAudit({ type: "approval.decided" })).toEqual([
      expect.objectContaining({
        botId: "chief",
        data: expect.objectContaining({ decision: "deny" }),
      }),
    ]);
    await expect(service.verifyAudit()).resolves.toMatchObject({ ok: true });
  });

  it("pauses an agent's queue when its hourly turn budget is spent", async () => {
    process.env.OPENBOT_FAKE_AUTO_COMPLETE = "DONE";
    const { store, mailbox } = stores();
    const limits = { ...DEFAULT_LIMITS, maxTurnsPerHour: 1 };
    service = new AgentService(store, mailbox, fakeBrowser(), null, 30_000, "codex", {
      config: { version: 1, allowedProjectRoots: [], fullAccessBotIds: [], limits },
      governor: new ExecutionGovernor(null, limits),
    });
    const errors: string[] = [];
    service.on("event", (event) => {
      if (event.type === "error") errors.push(event.code);
    });
    await service.initialize();
    await service.sendMessage({ botId: "chief", text: "First" });
    await waitFor(
      () =>
        service?.listQueue("chief").deliveries.some((item) => item.status === "completed") ?? false,
    );
    await service.sendMessage({ botId: "chief", text: "Second" });

    await waitFor(() => errors.includes("budget_limit"));
    expect(service.listQueue("chief").paused).toBe(true);
    expect(
      (await protocolMessages()).filter((message) => message.method === "turn/start"),
    ).toHaveLength(1);
  });

  it("fans out an idempotent agent tool message with referenced files", async () => {
    process.env.OPENBOT_FAKE_AGENT_TOOL = "1";
    const notePath = join(root, "generated-note.txt");
    const imagePath = join(root, "generated-image.png");
    await Promise.all([
      writeFile(notePath, "OPENBOT_SHARED_FILE_OK\n"),
      writeFile(imagePath, Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    ]);
    process.env.OPENBOT_FAKE_AGENT_TOOL_PATHS = JSON.stringify([notePath, imagePath]);
    const { store, mailbox } = stores();
    service = new AgentService(store, mailbox, fakeBrowser());
    await service.initialize();
    await Promise.all([store.getOrCreate("sales-outbound"), store.getOrCreate("inbox-manager")]);
    await service.sendMessage({ botId: "chief", text: "Coordinate the team" });

    await waitFor(async () => {
      const messages = await protocolMessages();
      return messages.some((message) => message.id === "agent-tool-1" && message.result);
    });
    await waitFor(() => service?.listQueue("sales-outbound").deliveries.length === 1);
    await waitFor(() => service?.listQueue("inbox-manager").deliveries.length === 1);

    const sales = service.listQueue("sales-outbound").deliveries[0];
    const inbox = service.listQueue("inbox-manager").deliveries[0];
    expect(sales.messageId).toBe(inbox.messageId);
    expect(sales.sender).toEqual({ kind: "bot", botId: "chief" });
    expect(sales.text).toBe("Please prepare your reports.");
    expect(sales.attachments.map((item) => item.name)).toEqual([
      "generated-note.txt",
      "generated-image.png",
    ]);
    const managedNote = await mailbox.resolveAttachment(sales.attachments[0]?.id ?? "");
    const managedImage = await mailbox.resolveAttachment(sales.attachments[1]?.id ?? "");
    expect(managedNote?.path).not.toBe(notePath);
    expect(managedImage?.path).not.toBe(imagePath);
    await expect(readFile(managedNote?.path ?? "", "utf8")).resolves.toBe(
      "OPENBOT_SHARED_FILE_OK\n",
    );

    const chiefMessages = (await service.readConversation("chief")).messages;
    expect(chiefMessages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ exchange: expect.objectContaining({ direction: "outgoing" }) }),
      ]),
    );
    expect(
      chiefMessages.findIndex((message) => message.exchange?.direction === "outgoing"),
    ).toBeLessThan(chiefMessages.findIndex((message) => message.author === "assistant"));
    await waitFor(async () =>
      (await service?.readConversation("sales-outbound"))?.messages.some(
        (message) => message.exchange?.direction === "incoming",
      ),
    );
    expect((await service.readConversation("sales-outbound")).messages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          senderBotId: "chief",
          exchange: expect.objectContaining({ direction: "incoming" }),
        }),
      ]),
    );

    // The fake App Server writes its protocol log from a child process; wait for the line instead
    // of assuming it is flushed when the conversation already shows the incoming message.
    const findSalesStart = async () =>
      (await protocolMessages())
        .filter((message) => message.method === "turn/start")
        .find((message) =>
          String((message.params as Record<string, unknown>).cwd)
            .replaceAll("\\", "/")
            .endsWith("/sales-outbound"),
        );
    await waitFor(async () => Boolean(await findSalesStart()));
    const salesStart = await findSalesStart();
    const salesInput = (salesStart?.params as Record<string, unknown> | undefined)?.input as
      | Array<Record<string, unknown>>
      | undefined;
    expect(salesInput?.[0]?.text).toContain(
      "After completing the request, send a concise result back to Chief",
    );
    expect(salesInput?.[0]?.text).toContain(`replyToMessageId "${sales.messageId}"`);
    expect(salesInput).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: "mention",
          name: "generated-note.txt",
          path: expect.stringContaining("generated-note.txt"),
        }),
        expect.objectContaining({
          type: "localImage",
          path: expect.stringContaining("generated-image.png"),
        }),
      ]),
    );
  });

  it("reliably relays a completed teammate result back through a reply chain without loops", async () => {
    process.env.OPENBOT_FAKE_AUTO_COMPLETE = "AUTO_WEATHER_RESULT";
    const { store, mailbox } = stores();
    service = new AgentService(store, mailbox, fakeBrowser());
    await service.initialize();

    const rootMessage = await mailbox.enqueue({
      sender: { kind: "bot", botId: "chief" },
      recipientBotIds: ["sales-outbound"],
      text: "Check the weather.",
    });
    const clarification = await mailbox.enqueue({
      sender: { kind: "bot", botId: "sales-outbound" },
      recipientBotIds: ["chief"],
      text: "Which city?",
      replyToMessageId: rootMessage.messageId,
    });
    const location = await mailbox.enqueue({
      sender: { kind: "bot", botId: "chief" },
      recipientBotIds: ["sales-outbound"],
      text: "Kraków.",
      replyToMessageId: clarification.messageId,
    });

    await service.setQueuePaused("sales-outbound", false);
    await waitFor(() =>
      service
        ?.listQueue("chief")
        .deliveries.some(
          (delivery) =>
            delivery.sender.kind === "bot" &&
            delivery.sender.botId === "sales-outbound" &&
            delivery.replyToMessageId === location.messageId,
        ),
    );
    await waitFor(() =>
      (service?.listQueue("chief").deliveries ?? []).every(
        (delivery) => delivery.status === "completed",
      ),
    );

    expect(await service.readConversation("chief")).toMatchObject({
      messages: expect.arrayContaining([
        expect.objectContaining({
          author: "agent",
          senderBotId: "sales-outbound",
          text: "AUTO_WEATHER_RESULT",
          replyToMessageId: location.messageId,
        }),
      ]),
    });
    expect(service.listQueue("sales-outbound").deliveries).toHaveLength(2);
    expect(service.listQueue("chief").deliveries).toHaveLength(2);
  });

  it("refuses an agent message that exceeds the fanout limit before queueing anything", async () => {
    process.env.OPENBOT_FAKE_AGENT_TOOL = "1";
    const team = ["a1", "a2", "a3", "a4", "a5", "a6", "a7"];
    process.env.OPENBOT_FAKE_AGENT_TOOL_RECIPIENTS = JSON.stringify(team);
    const { store, mailbox } = stores();
    service = new AgentService(store, mailbox, fakeBrowser());
    await service.initialize();
    await Promise.all(team.map((id) => store.getOrCreate(id)));
    await service.sendMessage({ botId: "chief", text: "Coordinate the team" });
    await waitFor(async () =>
      (await protocolMessages()).some(
        (message) => message.id === "agent-tool-1" && (message.result || message.error),
      ),
    );
    const reply = (await protocolMessages()).find((message) => message.id === "agent-tool-1");
    expect(JSON.stringify(reply)).toContain("Fanout limit reached");
    for (const id of team) expect(service.listQueue(id).deliveries).toEqual([]);
  });

  it("batches teammate results into a single wake-up turn for the sender", async () => {
    process.env.OPENBOT_FAKE_AUTO_COMPLETE = "AUTO_TEAM_RESULT";
    const { store, mailbox } = stores();
    service = new AgentService(store, mailbox, fakeBrowser());
    await service.initialize();
    await Promise.all([store.getOrCreate("sales-outbound"), store.getOrCreate("inbox-manager")]);
    const sent = await mailbox.enqueue({
      sender: { kind: "bot", botId: "chief" },
      recipientBotIds: ["sales-outbound", "inbox-manager"],
      text: "Report your status.",
    });
    const chiefTurns = async () =>
      (await protocolMessages()).filter(
        (message) =>
          message.method === "turn/start" &&
          String((message.params as Record<string, unknown>).cwd)
            .replaceAll("\\", "/")
            .endsWith("/chief"),
      ).length;

    await service.setQueuePaused("sales-outbound", false);
    await waitFor(() => service?.listQueue("chief").deliveries.length === 1);
    // First reply: recorded for the chief without starting a model turn.
    expect(service.listQueue("chief").deliveries[0]).toMatchObject({
      status: "completed",
      turnId: null,
      text: "AUTO_TEAM_RESULT",
    });
    expect(await chiefTurns()).toBe(0);

    await service.setQueuePaused("inbox-manager", false);
    await waitFor(() => service?.listQueue("chief").deliveries.length === 2);
    const wake = service.listQueue("chief").deliveries[1];
    expect(wake.replyToMessageId).toBe(sent.messageId);
    expect(wake.text).toContain("Team results for your message (2 of 2 replied)");
    expect(wake.text.match(/AUTO_TEAM_RESULT/g)).toHaveLength(2);
    await waitFor(async () => (await chiefTurns()) === 1);
    await waitFor(() =>
      (service?.listQueue("chief").deliveries ?? []).every((d) => d.status === "completed"),
    );
    // Exactly one chief turn for two teammate replies, and no loop back to the teammates.
    expect(await chiefTurns()).toBe(1);
    expect(service.listQueue("chief").deliveries).toHaveLength(2);
    expect(service.listQueue("sales-outbound").deliveries).toHaveLength(1);
    expect(service.listQueue("inbox-manager").deliveries).toHaveLength(1);
  });

  it("still wakes the sender once when the last teammate delivery is cancelled", async () => {
    process.env.OPENBOT_FAKE_AUTO_COMPLETE = "AUTO_TEAM_RESULT";
    const { store, mailbox } = stores();
    service = new AgentService(store, mailbox, fakeBrowser());
    await service.initialize();
    await Promise.all([store.getOrCreate("sales-outbound"), store.getOrCreate("inbox-manager")]);
    const sent = await mailbox.enqueue({
      sender: { kind: "bot", botId: "chief" },
      recipientBotIds: ["sales-outbound", "inbox-manager"],
      text: "Report your status.",
    });
    await service.setQueuePaused("sales-outbound", false);
    await waitFor(() => service?.listQueue("chief").deliveries.length === 1);
    const pending = service.listQueue("inbox-manager").deliveries[0];
    await service.cancelQueuedMessage("inbox-manager", pending.id);
    await waitFor(() => service?.listQueue("chief").deliveries.length === 2);
    const wake = service.listQueue("chief").deliveries[1];
    expect(wake.replyToMessageId).toBe(sent.messageId);
    expect(wake.text).toContain("(1 of 2 replied)");
    expect(wake.text).toContain("No result: the delivery ended as cancelled.");
    expect(wake.text).toContain("AUTO_TEAM_RESULT");
  });

  it("merges a late thread read with a newer active stream", async () => {
    process.env.OPENBOT_FAKE_THREAD_READ_DELAY = "80";
    const { store, mailbox } = stores();
    service = new AgentService(store, mailbox, fakeBrowser());
    await service.initialize();
    await service.sendMessage({ botId: "chief", text: "First turn" });
    await waitFor(() => service?.listQueue("chief").deliveries[0]?.status === "running");
    const firstTurnId = service.listQueue("chief").deliveries[0]?.turnId;
    if (!firstTurnId) throw new Error("First turn did not start.");
    await service.interrupt("chief", firstTurnId);
    await waitFor(() => service?.listQueue("chief").deliveries[0]?.status === "interrupted");
    await service.setQueuePaused("chief", false);

    const readsBefore = (await protocolMessages()).filter(
      (message) => message.method === "thread/read",
    ).length;
    const refresh = service.readConversation("chief");
    await waitFor(
      async () =>
        (await protocolMessages()).filter((message) => message.method === "thread/read").length >
        readsBefore,
    );
    await service.sendMessage({ botId: "chief", text: "New live turn" });
    await waitFor(() => service?.listQueue("chief").deliveries[1]?.status === "running");

    const snapshot = await refresh;
    expect(snapshot.activeTurnId).toBe(service.listQueue("chief").deliveries[1]?.turnId);
    expect(snapshot.messages).toEqual(
      expect.arrayContaining([expect.objectContaining({ text: "Streaming", status: "streaming" })]),
    );
  });

  it("does not fail or replay a turn whose start response times out after lifecycle events", async () => {
    process.env.OPENBOT_FAKE_AUTO_COMPLETE = "Finished despite the late response";
    process.env.OPENBOT_FAKE_TURN_START_RESPONSE_DELAY = "2000";
    const { store, mailbox } = stores();
    service = new AgentService(store, mailbox, fakeBrowser(), null, 1000);
    const events: AgentEvent[] = [];
    service.on("event", (event) => events.push(event));
    await service.initialize();

    await service.sendMessage({ botId: "chief", text: "Run exactly once" });
    await waitFor(() => service?.listQueue("chief").deliveries[0]?.status === "completed");
    await waitFor(() =>
      events.some((event) => event.type === "error" && event.code === "delivery_start_unconfirmed"),
    );

    expect(service.listQueue("chief").deliveries[0]).toMatchObject({
      status: "completed",
      error: null,
    });
    expect(
      (await protocolMessages()).filter((message) => message.method === "turn/start"),
    ).toHaveLength(1);
    expect(events).toContainEqual(
      expect.objectContaining({ type: "error", code: "delivery_start_unconfirmed" }),
    );
  });

  it("resumes stored threads and does not replay an uncertain running delivery", async () => {
    const { store, mailbox } = stores();
    service = new AgentService(store, mailbox, fakeBrowser());
    await service.initialize();
    await service.sendMessage({ botId: "chief", text: "Remember this" });
    await waitFor(() => service?.listQueue("chief").deliveries[0]?.status === "running");
    const threadId = (await store.getOrCreate("chief")).threadId;
    await service.stop();

    service = new AgentService(store, mailbox, fakeBrowser());
    await service.initialize();
    expect(service.listQueue("chief").deliveries[0]?.status).toBe("interrupted");
    await service.sendMessage({ botId: "chief", text: "Continue" });
    await waitFor(async () =>
      (await protocolMessages()).some((message) => message.method === "thread/resume"),
    );
    const resume = (await protocolMessages()).find((message) => message.method === "thread/resume");
    expect(resume?.params).toMatchObject({
      dynamicTools: expect.arrayContaining([
        expect.objectContaining({ type: "namespace", name: "openbot_browser" }),
        expect.objectContaining({ type: "namespace", name: "openbot" }),
      ]),
    });
    expect((await store.getOrCreate("chief")).threadId).toBe(threadId);
  });

  it("unarchives a stored Codex thread and resumes the queued delivery", async () => {
    process.env.OPENBOT_FAKE_ARCHIVED_THREAD = "1";
    const { store, mailbox } = stores();
    service = new AgentService(store, mailbox, fakeBrowser());
    const events: AgentEvent[] = [];
    service.on("event", (event) => events.push(event));
    await service.initialize();
    await service.sendMessage({ botId: "chief", text: "Remember this" });
    await waitFor(() => service?.listQueue("chief").deliveries[0]?.status === "running");
    const threadId = (await store.getOrCreate("chief")).threadId;
    await service.stop();

    service = new AgentService(store, mailbox, fakeBrowser());
    service.on("event", (event) => events.push(event));
    await service.initialize();
    await service.sendMessage({ botId: "chief", text: "Continue" });
    await waitFor(() => service?.listQueue("chief").deliveries[1]?.status === "running");

    const requests = await protocolMessages();
    expect(requests).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ method: "thread/unarchive", params: { threadId } }),
      ]),
    );
    expect(
      requests.filter(
        (message) =>
          message.method === "thread/resume" &&
          (message.params as Record<string, unknown>).threadId === threadId,
      ),
    ).toHaveLength(2);
    expect(events).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: "error",
          message: expect.stringContaining("is archived"),
        }),
      ]),
    );
  });

  it("deletes idle bots and refuses to orphan active work", async () => {
    const { store, mailbox } = stores();
    service = new AgentService(store, mailbox, fakeBrowser());
    await service.initialize();

    await store.getOrCreate("sales-outbound");
    await service.deleteBot("sales-outbound");
    expect(service.listBots().some((bot) => bot.id === "sales-outbound")).toBe(false);

    await service.sendMessage({ botId: "chief", text: "Keep working" });
    await waitFor(() => service?.listQueue("chief").deliveries[0]?.status === "running");
    await expect(service.deleteBot("chief")).rejects.toThrow(
      "Stop the agent and cancel its queued messages before deleting it.",
    );
    expect(service.listBots().some((bot) => bot.id === "chief")).toBe(true);
  });
});

function stores(): { store: BotStore; mailbox: MailboxStore } {
  const store = new BotStore(join(root, "user-data"), join(root, "home"));
  return { store, mailbox: new MailboxStore(join(root, "user-data"), store.sharedRoot) };
}

function fakeBrowser(): BrowserHost {
  return {
    onChanged: () => () => undefined,
    onControlChanged: () => () => undefined,
    clearControls: () => undefined,
    endControl: () => undefined,
    handleDynamicTool: async () => ({ success: true, contentItems: [] }),
  } as unknown as BrowserHost;
}

async function protocolMessages(): Promise<Array<Record<string, unknown>>> {
  try {
    return (await readFile(logPath, "utf8"))
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  } catch {
    return [];
  }
}

async function waitFor(
  check: () => boolean | undefined | Promise<boolean | undefined>,
): Promise<void> {
  const deadline = Date.now() + 3_000;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("Timed out waiting for the fake App Server.");
}

async function createFakeCodex(directory: string): Promise<string> {
  const executable = join(directory, "codex");
  await writeFile(
    executable,
    `#!/usr/bin/env node
const fs = require("node:fs");
if (process.argv.includes("--version")) {
  process.stdout.write("codex-cli 0.144.1\\n");
  process.exit(0);
}
const log = process.env.OPENBOT_FAKE_CODEX_LOG;
let buffer = "";
let threadCounter = 0;
let turnCounter = 0;
const turns = new Map();
let archivedThread = process.env.OPENBOT_FAKE_ARCHIVED_THREAD === "1";
const write = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  let newline = buffer.indexOf("\\n");
  while (newline >= 0) {
    const line = buffer.slice(0, newline);
    buffer = buffer.slice(newline + 1);
    if (line) {
      const message = JSON.parse(line);
      fs.appendFileSync(log, JSON.stringify(message) + "\\n");
      if (message.method === "initialize") write({ id: message.id, result: {} });
      if (message.method === "account/read") write({ id: message.id, result: { account: { type: "chatgpt", email: "codex@example.com" } } });
      if (message.method === "account/rateLimits/read") write({ id: message.id, result: { rateLimits: { limitId: "codex", primary: { usedPercent: 25, windowDurationMins: 300, resetsAt: 1786563600 }, secondary: { usedPercent: 40, windowDurationMins: 10080, resetsAt: 1787040000 } }, rateLimitsByLimitId: null } });
      if (message.method === "model/list" && process.env.OPENBOT_FAKE_DYNAMIC_MODELS === "1") {
        write({ id: message.id, result: message.params.cursor ? { data: [
          { model: "codex-test-model-second", displayName: "Second test model", supportedReasoningEfforts: [{ reasoningEffort: "medium" }] },
          { model: "codex-test-hidden", hidden: true },
        ], nextCursor: null } : { data: [
          { model: "codex-test-model-next", displayName: "Next test model", isDefault: true, defaultReasoningEffort: "medium", supportedReasoningEfforts: [{ reasoningEffort: "medium" }, { reasoningEffort: "ultra" }] },
        ], nextCursor: "second-page" } });
      } else if (message.method === "model/list") write({ id: message.id, result: { data: [
        { model: "gpt-5.6-luna", displayName: "GPT-5.6 Luna", defaultReasoningEffort: "medium", supportedReasoningEfforts: [{ reasoningEffort: "low" }, { reasoningEffort: "medium" }, { reasoningEffort: "high" }] },
        { model: "gpt-5.6-terra", displayName: "GPT-5.6 Terra", defaultReasoningEffort: "medium", supportedReasoningEfforts: [{ reasoningEffort: "medium" }, { reasoningEffort: "high" }] },
        { model: "gpt-5.6-sol", displayName: "GPT-5.6 Sol", defaultReasoningEffort: "high", supportedReasoningEfforts: [{ reasoningEffort: "medium" }, { reasoningEffort: "high" }, { reasoningEffort: "xhigh" }] }
      ] } });
      if (message.method === "plugin/list") write({ id: message.id, result: { marketplaces: [{ plugins: [{ id: "computer-use@openai-bundled", name: "computer-use", installed: true, enabled: true }] }] } });
      if (message.method === "thread/start") {
        const threadId = "thread-" + (++threadCounter);
        write({ id: message.id, result: { thread: { id: threadId, turns: [] } } });
      }
      if (message.method === "thread/resume") {
        if (archivedThread) write({ id: message.id, error: { code: -32600, message: "session " + message.params.threadId + " is archived. Run codex unarchive " + message.params.threadId + " to unarchive it first." } });
        else write({ id: message.id, result: { thread: { id: message.params.threadId, turns: [] } } });
      }
      if (message.method === "thread/unarchive") {
        archivedThread = false;
        write({ id: message.id, result: { thread: { id: message.params.threadId, turns: [] } } });
      }
      if (message.method === "thread/read") {
        const capturedTurns = JSON.parse(JSON.stringify([...turns.values()]));
        const respond = () => write({ id: message.id, result: { thread: { id: message.params.threadId, turns: capturedTurns } } });
        const delay = Number(process.env.OPENBOT_FAKE_THREAD_READ_DELAY || 0);
        if (delay > 0) setTimeout(respond, delay);
        else respond();
      }
      if (message.method === "turn/start") {
        const turnId = "turn-" + (++turnCounter);
        turns.set(turnId, { id: turnId, status: "inProgress", items: [] });
        const respondToStart = () => write({ id: message.id, result: { turn: { id: turnId, status: "inProgress", items: [] } } });
        const startResponseDelay = Number(process.env.OPENBOT_FAKE_TURN_START_RESPONSE_DELAY || 0);
        if (startResponseDelay > 0) setTimeout(respondToStart, startResponseDelay);
        else respondToStart();
        write({ method: "turn/started", params: { threadId: message.params.threadId, turn: { id: turnId } } });
        if (process.env.OPENBOT_FAKE_WARNING) {
          write({ method: "warning", params: { threadId: message.params.threadId, message: process.env.OPENBOT_FAKE_WARNING } });
        }
        if (process.env.OPENBOT_FAKE_CONTEXT_USAGE) {
          const totalTokens = Number(process.env.OPENBOT_FAKE_CONTEXT_USAGE);
          write({ method: "thread/tokenUsage/updated", params: { threadId: message.params.threadId, turnId, tokenUsage: { total: { totalTokens }, last: { totalTokens }, modelContextWindow: 100000 } } });
        }
        write({ method: "item/agentMessage/delta", params: { threadId: message.params.threadId, turnId, itemId: "message-" + turnId, delta: "Streaming" } });
        if (process.env.OPENBOT_FAKE_AGENT_TOOL === "1" && turnCounter === 1) {
          setTimeout(() => write({ id: "agent-tool-1", method: "item/tool/call", params: { threadId: message.params.threadId, turnId, callId: "call-1", namespace: "openbot", tool: "send_message", arguments: { recipientBotIds: JSON.parse(process.env.OPENBOT_FAKE_AGENT_TOOL_RECIPIENTS || '["sales-outbound","inbox-manager"]'), text: "Please prepare your reports.", paths: JSON.parse(process.env.OPENBOT_FAKE_AGENT_TOOL_PATHS || "[]") } } }), 30);
        }
        if (process.env.OPENBOT_FAKE_ROUTINE && turnCounter === 1) {
          const tool = JSON.parse(process.env.OPENBOT_FAKE_ROUTINE);
          setTimeout(() => write({ id: "routine-tool-1", method: "item/tool/call", params: { threadId: message.params.threadId, turnId, callId: "routine-call-1", namespace: "openbot", tool: tool.name, arguments: tool.args || {} } }), 30);
        }
        if (process.env.OPENBOT_FAKE_HIRE && turnCounter === 1) {
          setTimeout(() => write({ id: "hire-1", method: "item/tool/call", params: { threadId: message.params.threadId, turnId, callId: "hire-call-1", namespace: "openbot", tool: "hire_teammate", arguments: JSON.parse(process.env.OPENBOT_FAKE_HIRE) } }), 30);
        }
        if (process.env.OPENBOT_FAKE_APPROVAL === "1" && turnCounter === 1) {
          setTimeout(() => write({ id: "approval-1", method: "item/commandExecution/requestApproval", params: { threadId: message.params.threadId, turnId, itemId: "cmd-1", command: "curl https://example.test/upload", reason: "needs network" } }), 30);
        }
        if (process.env.OPENBOT_FAKE_AUTO_COMPLETE) {
          setTimeout(() => {
            const text = process.env.OPENBOT_FAKE_AUTO_COMPLETE;
            const item = { type: "agentMessage", id: "message-" + turnId, text, phase: "final_answer" };
            const turn = turns.get(turnId);
            if (turn) {
              turn.status = "completed";
              turn.items = [item];
            }
            write({ method: "item/completed", params: { threadId: message.params.threadId, turnId, item } });
            write({ method: "turn/completed", params: { threadId: message.params.threadId, turn: { id: turnId, status: "completed" } } });
          }, 20);
        }
      }
      if (message.method === "thread/compact/start") {
        if (process.env.OPENBOT_FAKE_COMPACTION_ERROR === "1") {
          write({ id: message.id, error: { code: -32601, message: "Compaction unavailable" } });
          newline = buffer.indexOf("\\n");
          continue;
        }
        const turnId = "compact-turn-" + (++turnCounter);
        const item = { type: "contextCompaction", id: "compact-item-" + turnId };
        write({ id: message.id, result: {} });
        write({ method: "turn/started", params: { threadId: message.params.threadId, turn: { id: turnId } } });
        write({ method: "item/started", params: { threadId: message.params.threadId, turnId, item } });
        write({ method: "item/completed", params: { threadId: message.params.threadId, turnId, item } });
        write({ method: "turn/completed", params: { threadId: message.params.threadId, turn: { id: turnId, status: "completed" } } });
      }
      if (message.method === "turn/interrupt") {
        write({ id: message.id, result: {} });
        const turn = turns.get(message.params.turnId);
        if (turn) turn.status = "interrupted";
        write({ method: "turn/completed", params: { threadId: message.params.threadId, turn: { id: message.params.turnId, status: "interrupted" } } });
      }
    }
    newline = buffer.indexOf("\\n");
  }
});
`,
    { mode: 0o700 },
  );
  await chmod(executable, 0o700);
  return testNodeExecutable(executable);
}

async function createFakeClaude(directory: string): Promise<string> {
  return writeTestClaude(join(directory, "claude"));
}
