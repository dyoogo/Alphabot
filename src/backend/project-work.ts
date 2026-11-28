import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { z } from "zod";
import type {
  AgentModelOption,
  AgentReasoningEffort,
  ProjectTask,
  ProjectWorkCommand,
  ProjectWorkSnapshot,
  WorkComplexity,
  WorkPolicy,
} from "../shared/ipc";
import { CATEGORY_PROFILES, TASK_CATEGORIES, type TaskCategory } from "../shared/model-router";
import { pendingDependencies } from "../shared/task-graph";

export { type PendingDependency, pendingDependencies } from "../shared/task-graph";

export const MAX_DEPENDENCIES = 12;
const policySchema = z
  .object({
    modelOrder: z.array(z.string().min(1).max(200)).max(20),
    hiring: z.enum(["approval", "automatic"]),
    maxAttempts: z.number().int().min(1).max(5),
  })
  .strict();
const attemptSchema = z.object({
  number: z.number().int().min(1),
  model: z.string(),
  effort: z.enum(["low", "medium", "high", "xhigh", "max", "ultra"]),
  reason: z.string(),
  messageId: z.string(),
  deliveryIds: z.array(z.string()),
  at: z.string(),
});
const taskSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  chiefId: z.string(),
  assigneeId: z.string(),
  reviewerId: z.string(),
  objective: z.string().min(1).max(2000),
  criteria: z.array(z.string().min(1).max(500)).min(1).max(12),
  complexity: z.enum(["low", "medium", "high"]),
  maxAttempts: z.number().int().min(1).max(5),
  status: z.enum(["planned", "queued", "review", "accepted", "blocked", "cancelled"]),
  attempts: z.array(attemptSchema).max(5),
  result: z.string().max(3000),
  evidence: z.array(z.string().max(1000)).max(12),
  review: z.string().max(2000),
  updatedAt: z.string(),
  requestKey: z.string().min(1).max(300),
  /** Tasks in the same project that must be accepted first. Missing in older files means none. */
  dependsOn: z.array(z.string().min(1).max(200)).max(MAX_DEPENDENCIES).default([]),
  /** Model Router category; missing in older files means none (complexity is used as given). */
  category: z.enum(TASK_CATEGORIES).optional(),
});
const stateSchema = z.object({
  version: z.literal(1),
  policies: z.record(z.string(), policySchema),
  tasks: z.array(taskSchema).max(2000),
});
export const DEFAULT_WORK_POLICY: WorkPolicy = {
  modelOrder: [],
  hiring: "approval",
  maxAttempts: 2,
};

/** A model order is an explicit user preference; catalog membership is not a benchmark. */
export function routeWork(
  policy: WorkPolicy,
  catalog: AgentModelOption[],
  currentModel: string,
  complexity: WorkComplexity,
  attempt: number,
  minEffort?: "medium" | "high",
) {
  const candidates = (policy.modelOrder.length ? policy.modelOrder : [currentModel])
    .map((id) => catalog.find((model) => model.id === id))
    .filter((model): model is AgentModelOption => Boolean(model));
  if (!candidates.length)
    throw new Error("No configured model is currently available. Review the project model order.");
  const level = { low: 0, medium: 1, high: 2 }[complexity];
  const selected = candidates[Math.min(level + attempt - 1, candidates.length - 1)];
  const floor = minEffort === "high" ? 2 : minEffort === "medium" ? 1 : 0;
  const desired: AgentReasoningEffort = (["low", "medium", "high"] as const)[
    Math.max(floor, Math.min(level + attempt - 1, 2))
  ];
  const effort = selected.supportedReasoningEfforts.includes(desired)
    ? desired
    : selected.defaultReasoningEffort;
  return {
    model: selected.id,
    effort,
    reason: `User model order; complexity=${complexity}; attempt=${attempt}; supported effort=${effort}. No price or quality estimate.`,
  };
}
export class ProjectWorkStore {
  readonly #path: string;
  #state: z.infer<typeof stateSchema> = { version: 1, policies: {}, tasks: [] };
  #writes: Promise<unknown> = Promise.resolve();
  constructor(
    userData: string,
    readonly changed: (projectId: string) => void = () => {},
  ) {
    this.#path = join(userData, "project-work.json");
  }
  async initialize() {
    try {
      this.#state = stateSchema.parse(JSON.parse(await readFile(this.#path, "utf8")));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
  snapshot(projectId: string): ProjectWorkSnapshot {
    return structuredClone({
      policy: this.#state.policies[projectId] ?? DEFAULT_WORK_POLICY,
      tasks: this.#state.tasks
        .filter((task) => task.projectId === projectId)
        .slice()
        .reverse(),
    });
  }
  get(id: string): ProjectTask {
    const task = this.#state.tasks.find((t) => t.id === id);
    if (!task) throw Error("Unknown task.");
    return structuredClone(task);
  }
  async #mutate<T>(projectId: string, fn: () => T | Promise<T>): Promise<T> {
    const job = this.#writes
      .catch(() => undefined)
      .then(async () => {
        const before = structuredClone(this.#state);
        try {
          const result = await fn();
          const text = JSON.stringify(stateSchema.parse(this.#state), null, 2);
          await mkdir(dirname(this.#path), { recursive: true });
          const temp = `${this.#path}.${randomUUID()}.tmp`;
          await writeFile(temp, text, { mode: 0o600 });
          await rename(temp, this.#path);
          try {
            this.changed(projectId);
          } catch (error) {
            console.error("Project work notification failed:", error);
          }
          return structuredClone(result);
        } catch (error) {
          this.#state = before;
          throw error;
        }
      });
    this.#writes = job;
    return job;
  }
  async configure(projectId: string, input: unknown) {
    const policy = policySchema.parse(input);
    if (new Set(policy.modelOrder).size !== policy.modelOrder.length)
      throw Error("Duplicate model preference.");
    return this.#mutate(projectId, () => {
      this.#state.policies[projectId] = policy;
      return this.snapshot(projectId);
    });
  }
  async create(
    input: Omit<
      ProjectTask,
      "id" | "status" | "attempts" | "result" | "evidence" | "review" | "updatedAt" | "dependsOn"
    > & { dependsOn?: string[]; category?: TaskCategory },
  ) {
    const dependsOn = [...new Set(input.dependsOn ?? [])];
    // A category decides the complexity, so routing cannot disagree with the declared category.
    const complexity = input.category
      ? CATEGORY_PROFILES[input.category].complexity
      : input.complexity;
    return this.#mutate(input.projectId, () => {
      const old = this.#state.tasks.find(
        (t) => t.projectId === input.projectId && t.requestKey === input.requestKey,
      );
      if (old) {
        if (old.objective !== input.objective || old.assigneeId !== input.assigneeId)
          throw Error("Request key already used for another task.");
        return old;
      }
      // Dependencies must already exist, so the graph stays acyclic by construction.
      for (const id of dependsOn) {
        const dep = this.#state.tasks.find((t) => t.id === id);
        if (!dep || dep.projectId !== input.projectId)
          throw Error(`Dependency ${id} is not a task of this project.`);
        if (dep.status === "cancelled") throw Error(`Dependency ${id} was cancelled.`);
      }
      if (this.#state.tasks.length >= 2000)
        throw Error("Task history limit reached. Archive project tasks before creating more.");
      const task = taskSchema.parse({
        ...input,
        complexity,
        dependsOn,
        id: `task-${randomUUID()}`,
        status: "planned",
        attempts: [],
        result: "",
        evidence: [],
        review: "",
        updatedAt: new Date().toISOString(),
      });
      this.#state.tasks.push(task);
      return task;
    });
  }
  async delegate(
    id: string,
    prepare: (
      task: ProjectTask,
      attempt: number,
    ) => Promise<Omit<ProjectTask["attempts"][number], "number" | "at">>,
  ) {
    const projectId = this.get(id).projectId;
    return this.#mutate(projectId, async () => {
      const task = this.#state.tasks.find((t) => t.id === id);
      if (!task) throw Error("Unknown task.");
      if (task.status !== "planned" && task.status !== "blocked")
        throw Error("Only planned or blocked tasks can be delegated.");
      if (task.attempts.length >= task.maxAttempts)
        throw Error("Task attempt budget exhausted. Create a reviewed follow-up instead.");
      if (task.category && !CATEGORY_PROFILES[task.category].usesModel)
        throw Error(
          "Deterministic task: run an approved local routine instead. No model turn is started.",
        );
      const waiting = pendingDependencies(task, this.#state.tasks);
      if (waiting.length) {
        if (waiting.some((dep) => dep.status === "cancelled" || dep.status === "missing"))
          throw Error(
            "A dependency was cancelled or removed. Cancel this task or create a new plan.",
          );
        throw Error(
          `Waiting for dependencies to be accepted: ${waiting
            .map((dep) => `${dep.id} (${dep.status})`)
            .join(", ")}.`,
        );
      }
      const attempt = await prepare(structuredClone(task), task.attempts.length + 1);
      task.attempts.push({
        ...attempt,
        number: task.attempts.length + 1,
        at: new Date().toISOString(),
      });
      task.status = "queued";
      task.result = "";
      task.evidence = [];
      task.review = "";
      task.updatedAt = new Date().toISOString();
      return task;
    });
  }
  async report(id: string, result: string, evidence: string[]) {
    return this.#change(id, (task) => {
      if (task.status !== "queued") throw Error("This task is not awaiting a result.");
      if (!result.trim() || !evidence.length || evidence.some((item) => !item.trim()))
        throw Error("A result and evidence for the acceptance criteria are required.");
      task.result = result;
      task.evidence = evidence;
      task.status = "review";
    });
  }
  async review(id: string, accepted: boolean, review: string) {
    return this.#change(id, (task) => {
      if (task.status !== "review") throw Error("A reported result is required before review.");
      if (!review.trim()) throw Error("A review reason is required.");
      task.review = review;
      task.status = accepted ? "accepted" : "blocked";
    });
  }
  async cancel(id: string) {
    return this.#change(id, (task) => {
      if (task.status === "accepted") throw Error("Accepted task cannot be cancelled.");
      task.status = "cancelled";
    });
  }
  async #change(id: string, fn: (task: ProjectTask) => void) {
    const projectId = this.get(id).projectId;
    return this.#mutate(projectId, () => {
      const task = this.#state.tasks.find((t) => t.id === id);
      if (!task) throw Error("Unknown task.");
      fn(task);
      task.updatedAt = new Date().toISOString();
      taskSchema.parse(task);
      return task;
    });
  }
  async removeProject(projectId: string) {
    await this.#mutate(projectId, () => {
      delete this.#state.policies[projectId];
      this.#state.tasks = this.#state.tasks.filter((t) => t.projectId !== projectId);
    });
  }
  async flush() {
    await this.#writes;
  }
}

const projectIdSchema = z.string().min(1).max(200);
const base = { projectId: projectIdSchema };
const commandSchema = z.discriminatedUnion("action", [
  z.object({ ...base, action: z.literal("configure"), policy: policySchema }).strict(),
  z
    .object({
      ...base,
      action: z.literal("create"),
      chiefId: projectIdSchema,
      assigneeId: projectIdSchema,
      reviewerId: projectIdSchema,
      objective: z.string().trim().min(1).max(2000),
      criteria: z.array(z.string().trim().min(1).max(500)).min(1).max(12),
      complexity: z.enum(["low", "medium", "high"]),
      maxAttempts: z.number().int().min(1).max(5),
      requestKey: z.string().min(1).max(300),
      dependsOn: z.array(projectIdSchema).max(MAX_DEPENDENCIES).optional(),
      category: z.enum(TASK_CATEGORIES).optional(),
    })
    .strict(),
  z.object({ ...base, action: z.literal("delegate"), taskId: projectIdSchema }).strict(),
  z.object({ ...base, action: z.literal("cancel"), taskId: projectIdSchema }).strict(),
  z
    .object({
      ...base,
      action: z.literal("report"),
      taskId: projectIdSchema,
      result: z.string().trim().min(1).max(3000),
      evidence: z.array(z.string().trim().min(1).max(1000)).min(1).max(12),
    })
    .strict(),
  z
    .object({
      ...base,
      action: z.literal("review"),
      taskId: projectIdSchema,
      accepted: z.boolean(),
      review: z.string().trim().min(1).max(2000),
    })
    .strict(),
]);
export function parseWorkCommand(input: unknown): ProjectWorkCommand {
  return commandSchema.parse(input);
}
