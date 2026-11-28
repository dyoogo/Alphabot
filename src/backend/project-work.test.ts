// @vitest-environment node
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AgentModelOption } from "../shared/ipc";
import { ProjectWorkStore, parseWorkCommand, pendingDependencies, routeWork } from "./project-work";

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "alpha-work-test-"));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});
const input = {
  projectId: "p",
  chiefId: "chief",
  assigneeId: "worker",
  reviewerId: "qa",
  objective: "Implement the change",
  criteria: ["Actual command exits zero"],
  complexity: "low" as const,
  maxAttempts: 2,
  requestKey: "one",
};
const model = (
  id: string,
  efforts: AgentModelOption["supportedReasoningEfforts"] = ["low", "medium", "high"],
): AgentModelOption => ({
  id,
  name: id,
  description: "Synthetic catalog",
  defaultReasoningEffort: efforts[0],
  supportedReasoningEfforts: efforts,
});
describe("ProjectWorkStore", () => {
  it("routes only through configured available models, complexity and supported effort", () => {
    const policy = {
      modelOrder: ["cheap", "normal", "strong"],
      hiring: "approval" as const,
      maxAttempts: 2,
    };
    expect(
      routeWork(policy, [model("cheap"), model("normal"), model("strong")], "other", "low", 1),
    ).toMatchObject({ model: "cheap", effort: "low" });
    expect(
      routeWork(policy, [model("cheap"), model("normal"), model("strong")], "other", "low", 2),
    ).toMatchObject({ model: "normal", effort: "medium" });
    expect(
      routeWork(
        policy,
        [model("cheap"), model("normal"), model("strong", ["max"])],
        "other",
        "high",
        1,
      ),
    ).toMatchObject({ model: "strong", effort: "max" });
    expect(() => routeWork(policy, [], "other", "low", 1)).toThrow("No configured model");
    expect(
      routeWork({ ...policy, modelOrder: [] }, [model("current")], "current", "medium", 1).model,
    ).toBe("current");
  });
  it("persists the full task lifecycle, review reason and bounded attempts across restart", async () => {
    const store = new ProjectWorkStore(root);
    await store.initialize();
    await store.configure("p", { modelOrder: ["cheap"], hiring: "automatic", maxAttempts: 2 });
    const task = await store.create(input);
    expect((await store.create(input)).id).toBe(task.id);
    const prepare = async () => ({
      model: "cheap",
      effort: "low" as const,
      reason: "configured order",
      messageId: "m",
      deliveryIds: ["d"],
    });
    await store.delegate(task.id, prepare);
    await expect(store.delegate(task.id, prepare)).rejects.toThrow("planned or blocked");
    await expect(store.review(task.id, true, "unchecked")).rejects.toThrow("reported result");
    await store.report(task.id, "Synthetic exit 7", ["Recorded command exit7"]);
    await store.review(task.id, false, "Criterion failed");
    await store.delegate(task.id, prepare);
    await store.report(task.id, "Synthetic exit0", ["Recorded command exit0"]);
    await store.review(task.id, false, "Need independent review");
    await expect(store.delegate(task.id, prepare)).rejects.toThrow("budget exhausted");
    const reopened = new ProjectWorkStore(root);
    await reopened.initialize();
    expect(reopened.get(task.id)).toMatchObject({
      status: "blocked",
      review: "Need independent review",
      attempts: [{ number: 1 }, { number: 2 }],
    });
    expect(reopened.snapshot("p").policy.hiring).toBe("automatic");
  });
  it("restores memory after an actual failed save and permits a retry", async () => {
    const store = new ProjectWorkStore(root);
    await store.initialize();
    const task = await store.create(input);
    const file = join(root, "project-work.json");
    await rename(file, `${file}.backup`);
    await mkdir(file);
    await expect(store.cancel(task.id)).rejects.toThrow();
    expect(store.get(task.id).status).toBe("planned");
    await rm(file, { recursive: true });
    await store.cancel(task.id);
    const next = new ProjectWorkStore(root);
    await next.initialize();
    expect(next.get(task.id).status).toBe("cancelled");
  });
  it("serializes simultaneous delegation and does not double-send", async () => {
    const store = new ProjectWorkStore(root);
    await store.initialize();
    const task = await store.create(input);
    let calls = 0;
    const prepare = async () => {
      calls++;
      await new Promise((r) => setTimeout(r, 15));
      return {
        model: "cheap",
        effort: "low" as const,
        reason: "configured",
        messageId: "m",
        deliveryIds: ["d"],
      };
    };
    const results = await Promise.allSettled([
      store.delegate(task.id, prepare),
      store.delegate(task.id, prepare),
    ]);
    expect(results.map((r) => r.status)).toEqual(["fulfilled", "rejected"]);
    expect(calls).toBe(1);
  });
  it("removes only the deleted project's tasks and policy", async () => {
    const store = new ProjectWorkStore(root);
    await store.initialize();
    await store.create(input);
    await store.create({ ...input, projectId: "other" });
    await store.removeProject("p");
    expect(store.snapshot("p").tasks).toEqual([]);
    expect(store.snapshot("other").tasks).toHaveLength(1);
  });
  it("refuses malformed commands, forged flags, missing criteria and excessive budgets", () => {
    expect(() =>
      parseWorkCommand({
        action: "review",
        projectId: "p",
        taskId: "t",
        accepted: "yes",
        review: "okay",
      }),
    ).toThrow();
    expect(() => parseWorkCommand({ action: "create", ...input, maxAttempts: 50 })).toThrow();
    expect(() =>
      parseWorkCommand({
        action: "configure",
        projectId: "p",
        policy: { modelOrder: [], hiring: "automatic", maxAttempts: 2 },
        allowShell: true,
      }),
    ).toThrow();
  });

  describe("task graph", () => {
    const prepare = async () => ({
      model: "cheap",
      effort: "low" as const,
      reason: "configured order",
      messageId: "m",
      deliveryIds: ["d"],
    });
    async function accept(store: ProjectWorkStore, id: string) {
      await store.delegate(id, prepare);
      await store.report(id, "Synthetic result", ["Synthetic evidence"]);
      await store.review(id, true, "Checked synthetic evidence");
    }

    it("delegates a task only after all its dependencies are accepted; independent tasks run in parallel", async () => {
      const store = new ProjectWorkStore(root);
      await store.initialize();
      const api = await store.create({ ...input, requestKey: "api", objective: "API" });
      const ui = await store.create({ ...input, requestKey: "ui", objective: "UI" });
      const e2e = await store.create({
        ...input,
        requestKey: "e2e",
        objective: "End-to-end test",
        dependsOn: [api.id, ui.id, api.id],
      });
      expect(e2e.dependsOn).toEqual([api.id, ui.id]);
      // Both roots can start without waiting for each other.
      await store.delegate(api.id, prepare);
      await store.delegate(ui.id, prepare);
      await expect(store.delegate(e2e.id, prepare)).rejects.toThrow(
        `Waiting for dependencies to be accepted: ${api.id} (queued), ${ui.id} (queued).`,
      );
      await store.report(api.id, "done", ["evidence"]);
      await store.review(api.id, true, "ok");
      await expect(store.delegate(e2e.id, prepare)).rejects.toThrow(`${ui.id} (queued)`);
      await store.report(ui.id, "done", ["evidence"]);
      await store.review(ui.id, false, "Fails a criterion");
      await expect(store.delegate(e2e.id, prepare)).rejects.toThrow(`${ui.id} (blocked)`);
      await store.delegate(ui.id, prepare);
      await store.report(ui.id, "fixed", ["evidence"]);
      await store.review(ui.id, true, "ok now");
      await store.delegate(e2e.id, prepare);
      expect(store.get(e2e.id).status).toBe("queued");
      expect(store.get(e2e.id).attempts).toHaveLength(1);
    });

    it("rejects unknown, foreign, cancelled and self-created dependencies", async () => {
      const store = new ProjectWorkStore(root);
      await store.initialize();
      const foreign = await store.create({ ...input, projectId: "other", requestKey: "f" });
      const cancelled = await store.create({ ...input, requestKey: "c" });
      await store.cancel(cancelled.id);
      await expect(
        store.create({ ...input, requestKey: "x1", dependsOn: ["task-missing"] }),
      ).rejects.toThrow("not a task of this project");
      await expect(
        store.create({ ...input, requestKey: "x2", dependsOn: [foreign.id] }),
      ).rejects.toThrow("not a task of this project");
      await expect(
        store.create({ ...input, requestKey: "x3", dependsOn: [cancelled.id] }),
      ).rejects.toThrow("was cancelled");
      expect(store.snapshot("p").tasks.map((task) => task.requestKey)).toEqual(["c"]);
    });

    it("blocks a dependent when its dependency is cancelled later", async () => {
      const store = new ProjectWorkStore(root);
      await store.initialize();
      const first = await store.create({ ...input, requestKey: "first" });
      const second = await store.create({ ...input, requestKey: "second", dependsOn: [first.id] });
      await store.cancel(first.id);
      await expect(store.delegate(second.id, prepare)).rejects.toThrow("cancelled or removed");
      expect(pendingDependencies(store.get(second.id), store.snapshot("p").tasks)).toEqual([
        { id: first.id, status: "cancelled" },
      ]);
    });

    it("loads task files written before dependencies existed", async () => {
      const store = new ProjectWorkStore(root);
      await store.initialize();
      const legacy = await store.create(input);
      await store.flush();
      const file = join(root, "project-work.json");
      const state = JSON.parse(await readFile(file, "utf8"));
      delete state.tasks[0].dependsOn;
      await writeFile(file, JSON.stringify(state));
      const reopened = new ProjectWorkStore(root);
      await reopened.initialize();
      expect(reopened.get(legacy.id).dependsOn).toEqual([]);
      await accept(reopened, legacy.id);
      expect(reopened.get(legacy.id).status).toBe("accepted");
    });

    it("accepts dependsOn in commands and bounds its size", () => {
      const command = {
        action: "create",
        projectId: "p",
        chiefId: "chief",
        assigneeId: "worker",
        reviewerId: "qa",
        objective: "Integrate",
        criteria: ["Tests pass"],
        complexity: "low",
        maxAttempts: 1,
        requestKey: "k",
      };
      expect(parseWorkCommand({ ...command, dependsOn: ["task-a"] })).toMatchObject({
        dependsOn: ["task-a"],
      });
      expect(() =>
        parseWorkCommand({
          ...command,
          dependsOn: Array.from({ length: 13 }, (_, i) => `task-${i}`),
        }),
      ).toThrow();
    });
  });
  describe("model router categories", () => {
    const prepare = async () => ({
      model: "cheap",
      effort: "low" as const,
      reason: "configured order",
      messageId: "m",
      deliveryIds: ["d"],
    });
    it("lets the category decide complexity and raises effort for critical work", () => {
      const policy = {
        modelOrder: ["cheap", "normal", "strong"],
        hiring: "approval" as const,
        maxAttempts: 2,
      };
      const catalog = [model("cheap"), model("normal"), model("strong")];
      expect(routeWork(policy, catalog, "x", "low", 1, "high")).toMatchObject({
        model: "cheap",
        effort: "high",
      });
      // A model that does not support the floor keeps its own default instead of an invented one.
      expect(routeWork(policy, [model("cheap", ["low"])], "x", "low", 1, "high")).toMatchObject({
        effort: "low",
      });
    });
    it("stores the category, derives complexity and never delegates deterministic tasks", async () => {
      const store = new ProjectWorkStore(root);
      await store.initialize();
      const research = await store.create({
        ...input,
        requestKey: "r",
        complexity: "low",
        category: "research",
      });
      expect(research).toMatchObject({ category: "research", complexity: "high" });
      const routine = await store.create({ ...input, requestKey: "d", category: "deterministic" });
      let prepared = 0;
      await expect(
        store.delegate(routine.id, async () => {
          prepared++;
          return prepare();
        }),
      ).rejects.toThrow("Deterministic task");
      expect(prepared).toBe(0);
      expect(store.get(routine.id).status).toBe("planned");
      await store.delegate(research.id, prepare);
      expect(store.get(research.id).status).toBe("queued");
      expect(() =>
        parseWorkCommand({
          action: "create",
          projectId: "p",
          chiefId: "c",
          assigneeId: "a",
          reviewerId: "r",
          objective: "o",
          criteria: ["c"],
          complexity: "low",
          maxAttempts: 1,
          requestKey: "k",
          category: "magic",
        }),
      ).toThrow();
    });
  });
});
