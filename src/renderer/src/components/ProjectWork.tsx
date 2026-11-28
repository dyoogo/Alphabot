import { createEffect, createResource, createSignal, For, onCleanup, Show } from "solid-js";
import { Portal } from "solid-js/web";
import type {
  AgentModelOption,
  ProjectTask,
  ProjectWorkCommand,
  WorkPolicy,
} from "../../../shared/ipc";
import {
  CATEGORY_LABELS,
  CATEGORY_PROFILES,
  TASK_CATEGORIES,
  type TaskCategory,
} from "../../../shared/model-router";
import { pendingDependencies } from "../../../shared/task-graph";
import type { BotProfile } from "../data";
import { t } from "../i18n";

export function ProjectWork(props: { projectId: string; bots: BotProfile[] }) {
  const [open, setOpen] = createSignal(false);
  let trigger: HTMLButtonElement | undefined;
  let panel: HTMLElement | undefined;
  const close = () => {
    if (!busy()) {
      setOpen(false);
      queueMicrotask(() => trigger?.focus());
    }
  };
  function keys(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
    }
    if (event.key !== "Tab" || !panel) return;
    const nodes = [
      ...panel.querySelectorAll<HTMLElement>(
        "button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled),summary",
      ),
    ].filter((node) => node.offsetParent !== null);
    const first = nodes[0],
      last = nodes.at(-1);
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  }
  const [error, setError] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [work, { refetch }] = createResource(
    () => props.projectId,
    async (id) =>
      typeof window.openbot.agent.projectWork === "function"
        ? window.openbot.agent.projectWork(id).catch((error) => {
            setError(error instanceof Error ? error.message : String(error));
            return null;
          })
        : null,
  );
  const unsubscribe =
    typeof window.openbot.agent.projectWork === "function"
      ? window.openbot.agent.onEvent((event) => {
          if (event.type === "work-changed" && event.projectId === props.projectId) void refetch();
        })
      : () => undefined;
  onCleanup(unsubscribe);
  const [models] = createResource(
    async (): Promise<AgentModelOption[]> =>
      typeof window.openbot.agent.listModels === "function"
        ? window.openbot.agent.listModels().catch(() => [])
        : [],
  );
  const [objective, setObjective] = createSignal("");
  const [criteria, setCriteria] = createSignal("");
  const [dependsOn, setDependsOn] = createSignal<string[]>([]);
  const [category, setCategory] = createSignal<TaskCategory | "">("");
  const [assignee, setAssignee] = createSignal("");
  const [reviewer, setReviewer] = createSignal("");
  const [complexity, setComplexity] = createSignal<"low" | "medium" | "high">("medium");
  const [order, setOrder] = createSignal<string[] | null>(null);
  const [hiring, setHiring] = createSignal<WorkPolicy["hiring"] | null>(null);
  const [attempts, setAttempts] = createSignal<number | null>(null);
  createEffect(() => {
    const projectId = props.projectId;
    if (projectId) {
      setOrder(null);
      setHiring(null);
      setAttempts(null);
      setAssignee("");
      setReviewer("");
      setObjective("");
      setCriteria("");
      setError("");
    }
  });
  const chiefs = () => props.bots.filter((bot) => !bot.reportsTo);
  const chief = () => chiefs()[0];
  const members = () => props.bots.filter((bot) => bot.reportsTo === chief()?.id);
  async function command(input: ProjectWorkCommand) {
    if (busy()) return;
    setBusy(true);
    setError("");
    try {
      await window.openbot.agent.projectWorkCommand(input);
      await refetch();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      throw e;
    } finally {
      setBusy(false);
    }
  }
  const safely = (input: ProjectWorkCommand) => void command(input).catch(() => undefined);
  const status = (value: string) =>
    t(
      (
        {
          planned: "Planned",
          queued: "Delegated",
          review: "Awaiting review",
          accepted: "Accepted by reviewer",
          blocked: "Needs revision",
          cancelled: "Cancelled",
        } as Record<string, string>
      )[value] ?? value,
    );
  const policy = () => work()?.policy;
  return (
    <>
      <button
        ref={trigger}
        class="project-work-entry"
        type="button"
        aria-label={t("Tasks and decisions")}
        onClick={() => {
          setOpen(true);
          queueMicrotask(() => panel?.querySelector<HTMLButtonElement>("button")?.focus());
        }}
      >
        {t("Tasks and decisions")} <span>{work()?.tasks.length ?? 0}</span>
      </button>
      <Show when={open()}>
        <Portal>
          <div
            class="project-work-backdrop"
            role="presentation"
            onPointerDown={(event) => {
              if (event.target === event.currentTarget) close();
            }}
          >
            <section
              ref={panel}
              class="project-work project-work-panel"
              role="dialog"
              aria-modal="true"
              aria-labelledby="work-title"
              onKeyDown={keys}
            >
              <header>
                <h2 id="work-title">{t("Tasks and decisions")}</h2>
                <button type="button" disabled={busy()} onClick={close} aria-label={t("Close")}>
                  ×
                </button>
              </header>
              <div class="project-work-content">
                <p class="activity-hint">
                  {t("Objectives, delegation limits and acceptance. Reports need review.")}
                </p>
                <Show when={error()}>
                  <p role="alert" class="activity-error">
                    {error()}
                  </p>
                </Show>
                <Show when={work()} fallback={<p>{t("Project work unavailable")}</p>}>
                  <details class="work-policy">
                    <summary>{t("Model and hiring policy")}</summary>
                    <p>
                      {t(
                        "Order your models from economical to advanced. This is your preference, not measured pricing or quality. Only available catalog models are used.",
                      )}
                    </p>
                    <For each={[0, 1, 2]}>
                      {(index) => (
                        <label>
                          {[t("Economical"), t("Balanced"), t("Advanced")][index]}
                          <select
                            aria-label={[t("Economical"), t("Balanced"), t("Advanced")][index]}
                            value={(order() ?? policy()?.modelOrder ?? [])[index] ?? ""}
                            onChange={(event) => {
                              const next = [...(order() ?? policy()?.modelOrder ?? [])];
                              next[index] = event.currentTarget.value;
                              setOrder(next);
                            }}
                          >
                            <option value="">{t("Keep agent model")}</option>
                            <For each={models() ?? []}>
                              {(model) => <option value={model.id}>{model.name}</option>}
                            </For>
                          </select>
                        </label>
                      )}
                    </For>
                    <label>
                      {t("Hiring")}
                      <select
                        value={hiring() ?? policy()?.hiring ?? "approval"}
                        onChange={(e) => setHiring(e.currentTarget.value as WorkPolicy["hiring"])}
                      >
                        <option value="approval">{t("Ask me before hiring")}</option>
                        <option value="automatic">{t("Chief hires within project limits")}</option>
                      </select>
                    </label>
                    <label>
                      {t("Maximum delegated attempts")}
                      <input
                        type="number"
                        min="1"
                        max="5"
                        value={attempts() ?? policy()?.maxAttempts ?? 2}
                        onInput={(e) => setAttempts(Number(e.currentTarget.value))}
                      />
                    </label>
                    <p>
                      {t(
                        "Each attempt queues one task. Project turn limits still apply. No automatic retry or claimed token savings.",
                      )}
                    </p>
                    <button
                      type="button"
                      disabled={busy()}
                      onClick={() =>
                        safely({
                          action: "configure",
                          projectId: props.projectId,
                          policy: {
                            modelOrder: [
                              ...new Set((order() ?? policy()?.modelOrder ?? []).filter(Boolean)),
                            ],
                            hiring: hiring() ?? policy()?.hiring ?? "approval",
                            maxAttempts: attempts() ?? policy()?.maxAttempts ?? 2,
                          },
                        })
                      }
                    >
                      {t("Save policy")}
                    </button>
                  </details>
                  <details>
                    <summary>{t("New delegated task")}</summary>
                    <Show
                      when={chief() && members().length}
                      fallback={
                        <p>{t("Create a chief and a direct report in this project first.")}</p>
                      }
                    >
                      <form
                        onSubmit={(event) => {
                          event.preventDefault();
                          const boss = chief();
                          if (!boss) return;
                          void command({
                            action: "create",
                            projectId: props.projectId,
                            chiefId: boss.id,
                            assigneeId: assignee() || members()[0]?.id || "",
                            reviewerId: reviewer() || boss.id,
                            objective: objective(),
                            criteria: criteria()
                              .split("\n")
                              .map((line) => line.trim())
                              .filter(Boolean),
                            complexity: complexity(),
                            maxAttempts: policy()?.maxAttempts ?? 2,
                            requestKey: crypto.randomUUID(),
                            ...(dependsOn().length ? { dependsOn: dependsOn() } : {}),
                            ...(category() ? { category: category() as TaskCategory } : {}),
                          })
                            .then(() => {
                              setObjective("");
                              setCriteria("");
                              setDependsOn([]);
                              setCategory("");
                            })
                            .catch(() => undefined);
                        }}
                      >
                        <label>
                          {t("Objective")}
                          <textarea
                            required
                            maxlength="2000"
                            value={objective()}
                            onInput={(e) => setObjective(e.currentTarget.value)}
                          />
                        </label>
                        <label>
                          {t("Acceptance criteria, one per line")}
                          <textarea
                            required
                            maxlength="6000"
                            value={criteria()}
                            onInput={(e) => setCriteria(e.currentTarget.value)}
                          />
                        </label>
                        <label>
                          {t("Assignee")}
                          <select
                            value={assignee() || members()[0]?.id}
                            onChange={(e) => setAssignee(e.currentTarget.value)}
                          >
                            <For each={members()}>
                              {(bot) => <option value={bot.id}>{bot.name}</option>}
                            </For>
                          </select>
                        </label>
                        <label>
                          {t("Reviewer")}
                          <select
                            value={reviewer() || chief()?.id}
                            onChange={(e) => setReviewer(e.currentTarget.value)}
                          >
                            <For
                              each={[...chiefs(), ...members()].filter(
                                (bot) => bot.id !== (assignee() || members()[0]?.id),
                              )}
                            >
                              {(bot) => <option value={bot.id}>{bot.name}</option>}
                            </For>
                          </select>
                        </label>
                        <label>
                          {t("Category")}
                          <select
                            value={category()}
                            onChange={(e) =>
                              setCategory(e.currentTarget.value as TaskCategory | "")
                            }
                          >
                            <option value="">{t("None (use complexity)")}</option>
                            <For each={TASK_CATEGORIES}>
                              {(id) => <option value={id}>{t(CATEGORY_LABELS[id])}</option>}
                            </For>
                          </select>
                          <Show when={category()}>
                            <small>
                              {t(CATEGORY_PROFILES[category() as TaskCategory].guidance)}
                            </small>
                          </Show>
                        </label>
                        <label>
                          {t("Complexity")}
                          <select
                            disabled={Boolean(category())}
                            value={
                              category()
                                ? CATEGORY_PROFILES[category() as TaskCategory].complexity
                                : complexity()
                            }
                            onChange={(e) =>
                              setComplexity(e.currentTarget.value as "low" | "medium" | "high")
                            }
                          >
                            <option value="low">{t("Low")}</option>
                            <option value="medium">{t("Medium")}</option>
                            <option value="high">{t("High")}</option>
                          </select>
                        </label>
                        <Show
                          when={(work()?.tasks ?? []).some((task) => task.status !== "cancelled")}
                        >
                          <label>
                            {t("Depends on (must be accepted first)")}
                            <select
                              multiple
                              size="4"
                              onChange={(e) =>
                                setDependsOn(
                                  [...e.currentTarget.selectedOptions].map(
                                    (option) => option.value,
                                  ),
                                )
                              }
                            >
                              <For
                                each={(work()?.tasks ?? []).filter(
                                  (task) => task.status !== "cancelled",
                                )}
                              >
                                {(task) => (
                                  <option value={task.id} selected={dependsOn().includes(task.id)}>
                                    {task.objective.slice(0, 80)} · {status(task.status)}
                                  </option>
                                )}
                              </For>
                            </select>
                          </label>
                        </Show>
                        <button type="submit" disabled={busy()}>
                          {t("Register task")}
                        </button>
                        <small>{t("Registration does not start a model turn.")}</small>
                      </form>
                    </Show>
                  </details>
                  <For each={work()?.tasks}>
                    {(task) => (
                      <TaskCard
                        task={task}
                        tasks={work()?.tasks ?? []}
                        statusOf={status}
                        bots={props.bots}
                        busy={busy()}
                        status={status(task.status)}
                        command={safely}
                      />
                    )}
                  </For>
                  <button
                    type="button"
                    disabled={busy() || work.loading}
                    onClick={() => void refetch()}
                  >
                    {t("Refresh tasks")}
                  </button>
                </Show>
              </div>
            </section>
          </div>
        </Portal>
      </Show>
    </>
  );
}
function TaskCard(props: {
  task: ProjectTask;
  tasks: ProjectTask[];
  statusOf: (status: ProjectTask["status"]) => string;
  bots: BotProfile[];
  busy: boolean;
  status: string;
  command: (input: ProjectWorkCommand) => void;
}) {
  const [result, setResult] = createSignal("");
  const [evidence, setEvidence] = createSignal<Record<number, string>>({});
  const [review, setReview] = createSignal("");
  const name = (id: string) => props.bots.find((bot) => bot.id === id)?.name ?? t("Removed agent");
  const waiting = () => pendingDependencies(props.task, props.tasks);
  const objectiveOf = (id: string) =>
    props.tasks.find((task) => task.id === id)?.objective.slice(0, 80) ?? t("Removed task");
  return (
    <article class="work-task" data-status={props.task.status}>
      <strong>{props.task.objective}</strong>
      <small>
        {props.status} · {props.task.attempts.length}/{props.task.maxAttempts} {t("attempts")}
        {props.task.category ? ` · ${t(CATEGORY_LABELS[props.task.category])}` : ""}
      </small>
      <p>
        {t("Assignee")}: {name(props.task.assigneeId)}
        <br />
        {t("Reviewer")}: {name(props.task.reviewerId)}
      </p>
      <ol>
        <For each={props.task.criteria}>{(criterion) => <li>{criterion}</li>}</For>
      </ol>
      <Show when={props.task.dependsOn?.length}>
        <p class="work-task-dependencies">
          {waiting().length ? t("Waiting for") : t("Dependencies accepted")}:{" "}
          {(props.task.dependsOn ?? [])
            .map((id) => {
              const pending = waiting().find((dep) => dep.id === id);
              return pending
                ? `${objectiveOf(id)} (${pending.status === "missing" ? t("Removed task") : props.statusOf(pending.status)})`
                : objectiveOf(id);
            })
            .join("; ")}
        </p>
      </Show>
      <For each={props.task.attempts}>
        {(attempt) => (
          <details>
            <summary>
              {attempt.number}. {attempt.model} · {attempt.effort}
            </summary>
            <p>{attempt.reason}</p>
            <time>{new Date(attempt.at).toLocaleString()}</time>
          </details>
        )}
      </For>
      <Show when={props.task.result}>
        <p>
          <strong>{t("Reported result")}</strong>
          <br />
          {props.task.result}
        </p>
        <ol>
          <For each={props.task.evidence}>{(proof) => <li>{proof}</li>}</For>
        </ol>
        <small>{t("Agent evidence is untrusted until reviewed.")}</small>
      </Show>
      <Show when={props.task.review}>
        <p>
          {t("Review")}: {props.task.review}
        </p>
      </Show>
      <Show when={props.task.status === "planned" || props.task.status === "blocked"}>
        <button
          type="button"
          disabled={
            props.busy ||
            props.task.attempts.length >= props.task.maxAttempts ||
            waiting().length > 0 ||
            props.task.category === "deterministic"
          }
          onClick={() => {
            if (
              window.confirm(
                t("Delegate this task now? This can start model turns under the project limits."),
              )
            )
              props.command({
                action: "delegate",
                projectId: props.task.projectId,
                taskId: props.task.id,
              });
          }}
        >
          {props.task.attempts.length ? t("Retry within budget") : t("Delegate task")}
        </button>
      </Show>
      <Show when={props.task.status === "queued"}>
        <details>
          <summary>{t("Record result")}</summary>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              props.command({
                action: "report",
                projectId: props.task.projectId,
                taskId: props.task.id,
                result: result(),
                evidence: props.task.criteria.map((_, i) => evidence()[i] ?? ""),
              });
            }}
          >
            <label>
              {t("Reported result")}
              <textarea
                required
                maxlength="3000"
                value={result()}
                onInput={(e) => setResult(e.currentTarget.value)}
              />
            </label>
            <For each={props.task.criteria}>
              {(criterion, index) => (
                <label>
                  {criterion}
                  <textarea
                    required
                    maxlength="1000"
                    value={evidence()[index()] ?? ""}
                    onInput={(e) =>
                      setEvidence({ ...evidence(), [index()]: e.currentTarget.value })
                    }
                  />
                </label>
              )}
            </For>
            <button type="submit" disabled={props.busy}>
              {t("Submit for review")}
            </button>
          </form>
        </details>
      </Show>
      <Show when={props.task.status === "review"}>
        <label>
          {t("Review reason")}
          <textarea
            maxlength="2000"
            value={review()}
            onInput={(e) => setReview(e.currentTarget.value)}
          />
        </label>
        <div class="work-actions">
          <button
            type="button"
            disabled={props.busy || !review().trim()}
            onClick={() =>
              props.command({
                action: "review",
                projectId: props.task.projectId,
                taskId: props.task.id,
                accepted: true,
                review: review(),
              })
            }
          >
            {t("Accept result")}
          </button>
          <button
            type="button"
            disabled={props.busy || !review().trim()}
            onClick={() =>
              props.command({
                action: "review",
                projectId: props.task.projectId,
                taskId: props.task.id,
                accepted: false,
                review: review(),
              })
            }
          >
            {t("Request revision")}
          </button>
        </div>
      </Show>
      <Show when={props.task.status !== "accepted" && props.task.status !== "cancelled"}>
        <button
          type="button"
          disabled={props.busy}
          onClick={() =>
            props.command({
              action: "cancel",
              projectId: props.task.projectId,
              taskId: props.task.id,
            })
          }
        >
          {t("Cancel task")}
        </button>
      </Show>
    </article>
  );
}
