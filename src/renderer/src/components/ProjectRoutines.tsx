import {
  createEffect,
  createMemo,
  createResource,
  createSignal,
  For,
  onCleanup,
  Show,
} from "solid-js";
import { Portal } from "solid-js/web";
import { providerOfModel, type RoutineRun, type RoutineScriptId } from "../../../shared/ipc";
import { t } from "../i18n";

const labels: Record<string, string> = {
  lint: "Code style",
  typecheck: "Type checking",
  test: "Tests",
  build: "Build",
};
const statuses: Record<string, string> = {
  running: "Running",
  passed: "Passed",
  failed: "Failed",
  cancelled: "Cancelled",
  "timed-out": "Timed out",
  interrupted: "Interrupted",
  pending: "Pending",
  skipped: "Not executed",
};
export function ProjectRoutines(props: { projectId: string }) {
  const [open, setOpen] = createSignal(false);
  let panel: HTMLElement | undefined;
  let trigger: HTMLButtonElement | undefined;
  const close = () => {
    setOpen(false);
    if (trigger?.isConnected) trigger.focus();
  };
  function keys(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
      return;
    }
    if (event.key !== "Tab" || !panel) return;
    const items = [
      ...panel.querySelectorAll<HTMLElement>(
        "button:not(:disabled), input:not(:disabled), textarea:not(:disabled), summary",
      ),
    ];
    const first = items[0],
      last = items.at(-1);
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  }
  return (
    <section class="project-routines-entry" aria-label={t("Local routines")}>
      <h4>{t("Local routines")}</h4>
      <p class="activity-hint">{t("Run known checks without consulting a model.")}</p>
      <button
        ref={trigger}
        type="button"
        onClick={() => {
          setOpen(true);
          queueMicrotask(() => panel?.querySelector<HTMLButtonElement>("button")?.focus());
        }}
      >
        {t("Open local routines")}
      </button>
      <Show when={open()}>
        <Portal>
          <div
            class="routine-backdrop"
            role="presentation"
            onPointerDown={(event) => {
              if (event.target === event.currentTarget) close();
            }}
          >
            <section
              ref={panel}
              class="routine-dialog"
              role="dialog"
              aria-modal="true"
              aria-label={t("Project checks")}
              onKeyDown={keys}
            >
              <header>
                <h3>{t("Project checks")}</h3>
                <button type="button" onClick={close}>
                  {t("Close panel")}
                </button>
              </header>
              <RoutineControls projectId={props.projectId} />
            </section>
          </div>
        </Portal>
      </Show>
    </section>
  );
}

function RoutineControls(props: { projectId: string }) {
  const [selected, setSelected] = createSignal<RoutineScriptId[]>([]);
  const [busy, setBusy] = createSignal(false);
  const [chiefId, setChiefId] = createSignal("");
  const [hourlyLimit, setHourlyLimit] = createSignal<number | null>(null);
  const [chiefs, { refetch: refetchChiefs }] = createResource(
    () => props.projectId,
    async (id) => {
      try {
        return (await window.openbot.agent.listBots()).filter(
          (bot) =>
            bot.projectId === id && !bot.reportsTo && providerOfModel(bot.model) !== "opencode",
        );
      } catch {
        return [];
      }
    },
  );
  const [error, setError] = createSignal("");
  const [log, setLog] = createSignal<string | null>(null);
  const [inspection, { refetch }] = createResource(
    () => props.projectId,
    async (id) => {
      try {
        return { value: await window.openbot.agent.inspectRoutines(id), error: "" };
      } catch (error) {
        return { value: null, error: error instanceof Error ? error.message : String(error) };
      }
    },
  );
  const data = createMemo(() => inspection()?.value);
  const running = createMemo(() => data()?.runs.find((run) => run.status === "running"));
  const chosenChief = createMemo(
    () =>
      chiefs()?.find((bot) => bot.id === chiefId())?.id ||
      chiefs()?.find((bot) => bot.id === data()?.authorization?.chiefBotId)?.id ||
      chiefs()?.[0]?.id ||
      "",
  );
  const chosenLimit = () => hourlyLimit() ?? data()?.authorization?.maxRunsPerHour ?? 3;
  createEffect(() => {
    void props.projectId;
    setSelected([]);
    setChiefId("");
    setHourlyLimit(null);
    setLog(null);
    setError("");
  });
  const unsubscribe = window.openbot.agent.onEvent((event) => {
    if (event.type === "routine-changed" && event.projectId === props.projectId) void refetch();
    if (event.type === "bots-changed") {
      void refetchChiefs();
      void refetch();
    }
  });
  onCleanup(unsubscribe);
  async function act(action: () => Promise<unknown>) {
    if (busy()) return;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      await refetch();
      setBusy(false);
    }
  }
  const run = async () => {
    const current = data();
    if (!current) return;
    await act(() =>
      window.openbot.agent.startRoutine({
        projectId: props.projectId,
        fingerprint: current.fingerprint,
        scripts: selected(),
      }),
    );
  };
  const authorize = async () => {
    const current = data();
    if (!current || !chosenChief()) return;
    await act(() =>
      window.openbot.agent.authorizeRoutine({
        projectId: props.projectId,
        chiefBotId: chosenChief(),
        fingerprint: current.fingerprint,
        scripts: selected(),
        maxRunsPerHour: chosenLimit(),
      }),
    );
  };
  const status = (value: string) => t(statuses[value] ?? value);
  const readLog = (run: RoutineRun, id: RoutineScriptId) =>
    act(async () =>
      setLog(await window.openbot.agent.readRoutineLog({ runId: run.id, stepId: id })),
    );
  return (
    <section class="project-routines" aria-label={t("Checks and history")}>
      <h4>{t("Local routines")}</h4>
      <p class="activity-hint">{t("Run known checks without consulting a model.")}</p>
      <p class="activity-hint">
        {t("Each step has a 5-minute limit. Stops at the first failure.")}
      </p>
      <Show
        when={!inspection.loading || data()}
        fallback={<p class="activity-hint">{t("Loading routines…")}</p>}
      >
        <Show
          when={data()}
          fallback={
            <p class="activity-hint">
              {t("Routines unavailable. This version requires a project with package.json.")}
            </p>
          }
        >
          {(current) => (
            <>
              <Show when={current().blocked}>
                <p class="activity-hint">{t("Planning mode blocks local commands.")}</p>
              </Show>
              <Show when={current().runner}>
                <p class="routine-runner" title={current().runner ?? ""}>
                  {t("Runner")}: {current().runner}
                </p>
              </Show>
              <button
                type="button"
                disabled={busy() || Boolean(running())}
                onClick={() =>
                  void act(() => window.openbot.agent.chooseRoutineRunner(props.projectId))
                }
              >
                {t("Choose installed Bun")}
              </button>
              <p class="activity-hint">
                {t("Review project scripts before running. Scripts may use external services.")}
              </p>
              <For each={current().scripts}>
                {(script) => (
                  <label class="routine-choice">
                    <input
                      type="checkbox"
                      checked={selected().includes(script.id)}
                      disabled={busy() || Boolean(running()) || current().blocked}
                      onChange={(event) =>
                        setSelected((ids) =>
                          event.currentTarget.checked
                            ? [...ids, script.id]
                            : ids.filter((id) => id !== script.id),
                        )
                      }
                    />
                    <span>
                      <strong>{t(labels[script.id])}</strong>
                      <code>{script.command}</code>
                      <Show when={script.before}>
                        <code>pre: {script.before}</code>
                      </Show>
                      <Show when={script.after}>
                        <code>post: {script.after}</code>
                      </Show>
                    </span>
                  </label>
                )}
              </For>
              <Show when={!current().scripts.length}>
                <p class="activity-hint">{t("No lint, typecheck, test or build scripts found.")}</p>
              </Show>
              <div class="routine-actions">
                <button
                  type="button"
                  disabled={
                    busy() ||
                    Boolean(running()) ||
                    current().blocked ||
                    !current().runner ||
                    !selected().length
                  }
                  onClick={() => void run()}
                >
                  {t("Review and run")}
                </button>
                <Show when={running()}>
                  {(active) => (
                    <button
                      type="button"
                      disabled={busy()}
                      onClick={() =>
                        void act(() => window.openbot.agent.cancelRoutine(active().id))
                      }
                    >
                      {t("Cancel routine")}
                    </button>
                  )}
                </Show>
              </div>
              <section class="routine-authorization" aria-label={t("Chief authorization")}>
                <h4>{t("Chief authorization")}</h4>
                <p class="activity-hint">
                  {t("Routine tools currently support Codex and Claude chiefs.")}
                </p>
                <p class="activity-hint">
                  {t(
                    "Authorize this chief to run the selected steps without asking each time. Changes require a new review.",
                  )}
                </p>
                <Show when={current().authorization}>
                  {(grant) => (
                    <p
                      class="routine-grant-status"
                      data-valid={current().authorizationValid === true}
                    >
                      <strong>
                        {current().authorizationValid
                          ? t("Authorized workflow")
                          : t("Authorization needs review")}
                      </strong>
                      <span>
                        {chiefs()?.find((bot) => bot.id === grant().chiefBotId)?.name ??
                          grant().chiefBotId}{" "}
                        · {grant().scripts.join(" → ")} · {grant().maxRunsPerHour}{" "}
                        {t("runs per hour")}
                      </span>
                    </p>
                  )}
                </Show>
                <label>
                  {t("Authorized chief")}
                  <select
                    aria-label={t("Authorized chief")}
                    value={chosenChief()}
                    disabled={busy() || Boolean(running())}
                    onChange={(event) => setChiefId(event.currentTarget.value)}
                  >
                    <Show when={!chiefs()?.length}>
                      <option value="">{t("No project chief available")}</option>
                    </Show>
                    <For each={chiefs()}>{(bot) => <option value={bot.id}>{bot.name}</option>}</For>
                  </select>
                </label>
                <label>
                  {t("Maximum runs per hour")}
                  <select
                    aria-label={t("Maximum runs per hour")}
                    value={chosenLimit()}
                    disabled={busy() || Boolean(running())}
                    onChange={(event) => setHourlyLimit(Number(event.currentTarget.value))}
                  >
                    <For each={[1, 3, 5, 10, 20]}>
                      {(limit) => <option value={limit}>{limit}</option>}
                    </For>
                  </select>
                </label>
                <div class="routine-actions">
                  <button
                    type="button"
                    disabled={
                      busy() ||
                      Boolean(running()) ||
                      current().blocked ||
                      !current().runner ||
                      !selected().length ||
                      !chosenChief()
                    }
                    onClick={() => void authorize()}
                  >
                    {t("Review and authorize chief")}
                  </button>
                  <Show when={current().authorization}>
                    <button
                      type="button"
                      disabled={busy()}
                      onClick={() =>
                        void act(() =>
                          window.openbot.agent.revokeRoutineAuthorization(props.projectId),
                        )
                      }
                    >
                      {t("Revoke authorization")}
                    </button>
                  </Show>
                </div>
                <p class="activity-hint">
                  {t(
                    "Revoking stops the chief's active routine and blocks new runs. Completion never starts a model turn automatically.",
                  )}
                </p>
              </section>
              <For each={current().runs}>
                {(run) => (
                  <article class="routine-run" data-status={run.status}>
                    <strong>{status(run.status)}</strong>
                    <Show when={run.actorBotId}>
                      <small class="routine-actor">
                        {t("Started by chief")}:{" "}
                        {chiefs()?.find((bot) => bot.id === run.actorBotId)?.name ?? run.actorBotId}
                      </small>
                    </Show>
                    <time dateTime={run.startedAt}>{new Date(run.startedAt).toLocaleString()}</time>
                    <For each={run.steps}>
                      {(step) => (
                        <div class="routine-step">
                          <span>
                            {t(labels[step.id])}: {status(step.status)}
                            <Show when={step.exitCode !== null}> · exit {step.exitCode}</Show>
                          </span>
                          <Show when={step.error}>
                            <p class="routine-error">{step.error}</p>
                          </Show>
                          <Show when={step.output}>
                            <details>
                              <summary>{t("Result excerpt")}</summary>
                              <pre>{step.output}</pre>
                            </details>
                          </Show>
                          <Show when={step.truncated}>
                            <small>{t("Log capture limited to 2 MiB.")}</small>
                          </Show>
                          <Show when={!["pending", "skipped", "running"].includes(step.status)}>
                            <button
                              type="button"
                              disabled={busy()}
                              onClick={() => void readLog(run, step.id)}
                            >
                              {t("Read captured log")}
                            </button>
                          </Show>
                        </div>
                      )}
                    </For>
                  </article>
                )}
              </For>
            </>
          )}
        </Show>
      </Show>
      <Show when={error()}>
        <p role="alert" class="routine-error">
          {error()}
        </p>
      </Show>
      <Show when={log() !== null}>
        <div class="routine-log">
          <button type="button" onClick={() => setLog(null)}>
            {t("Close log")}
          </button>
          <textarea readOnly aria-label={t("Captured log")} value={log() ?? ""} />
        </div>
      </Show>
    </section>
  );
}
