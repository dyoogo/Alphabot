import { createResource, createSignal, For, Show } from "solid-js";
import type { WorktreeConflictCheck, WorktreeInfo } from "../../../shared/worktrees";
import { t } from "../i18n";

/** Git worktrees of the project. Creation and removal follow the Worktree Manager safety rules. */
export function ProjectWorktrees(props: { projectId: string }) {
  const [open, setOpen] = createSignal(false);
  const [snapshot, { refetch }] = createResource(
    () => (open() ? props.projectId : null),
    (projectId) => window.openbot.agent.projectWorktrees(projectId),
  );
  const [branch, setBranch] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  const [details, setDetails] = createSignal<Record<string, string>>({});

  async function run<T>(action: () => Promise<T>) {
    setBusy(true);
    setError("");
    try {
      return await action();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      return undefined;
    } finally {
      setBusy(false);
    }
  }
  const note = (path: string, text: string) => setDetails({ ...details(), [path]: text });

  async function create(event: SubmitEvent) {
    event.preventDefault();
    const name = branch().trim();
    if (!name) return;
    const done = await run(() =>
      window.openbot.agent.projectWorktreeCommand({
        action: "create",
        projectId: props.projectId,
        branch: name,
      }),
    );
    if (done) {
      setBranch("");
      void refetch();
    }
  }
  async function diff(item: WorktreeInfo) {
    const result = (await run(() =>
      window.openbot.agent.projectWorktreeCommand({
        action: "diff",
        projectId: props.projectId,
        path: item.path,
      }),
    )) as { diff: { committed: string; working: string } } | undefined;
    if (result)
      note(
        item.path,
        `${t("Committed vs base")}:\n${result.diff.committed || t("(none)")}\n\n${t("Uncommitted")}:\n${result.diff.working || t("(none)")}`,
      );
  }
  async function conflicts(item: WorktreeInfo) {
    if (!item.branch) return;
    const branchName = item.branch;
    const result = (await run(() =>
      window.openbot.agent.projectWorktreeCommand({
        action: "conflicts",
        projectId: props.projectId,
        branch: branchName,
      }),
    )) as { conflicts: WorktreeConflictCheck } | undefined;
    if (result)
      note(
        item.path,
        result.conflicts.clean
          ? t("Merges into the base without conflicts.")
          : `${t("Conflicts with the base")}: ${result.conflicts.conflicts.join(", ")}`,
      );
  }
  async function remove(item: WorktreeInfo) {
    if (
      !window.confirm(
        t(
          "Remove this worktree folder? Its branch and commits are kept. Removal is refused if it has uncommitted or unintegrated work.",
        ),
      )
    )
      return;
    const done = await run(() =>
      window.openbot.agent.projectWorktreeCommand({
        action: "remove",
        projectId: props.projectId,
        path: item.path,
      }),
    );
    if (done) void refetch();
  }

  return (
    <section class="project-routines project-worktrees" aria-label={t("Worktrees")}>
      <h4>{t("Worktrees")}</h4>
      <p class="activity-hint">
        {t(
          "Separate folders per branch so agents do not edit the same files. A worktree is not a security sandbox.",
        )}
      </p>
      <Show
        when={open()}
        fallback={
          <button type="button" onClick={() => setOpen(true)}>
            {t("Show worktrees")}
          </button>
        }
      >
        <Show when={error()}>
          <p class="activity-hint project-profile-error" role="alert">
            {error()}
          </p>
        </Show>
        <Show when={snapshot()} fallback={<p class="activity-hint">{t("Loading…")}</p>}>
          {(current) => (
            <Show
              when={current().available}
              fallback={<p class="activity-hint">{t(current().reason ?? "Unavailable.")}</p>}
            >
              <p class="activity-hint">
                {t("Base")}: <code>{current().base}</code> · {t("Folder")}:{" "}
                <code>{current().worktreeRoot}</code>
              </p>
              <ul class="worktree-list">
                <For each={current().worktrees}>
                  {(item) => (
                    <li>
                      <strong>{item.branch ?? t("detached")}</strong>
                      {item.main ? ` · ${t("main")}` : ""}
                      <small>
                        {" "}
                        ·{" "}
                        {item.status
                          ? t("{count} changed", { count: item.status.changedFiles })
                          : "—"}
                        {item.status?.ahead != null
                          ? ` · ${t("{ahead} ahead, {behind} behind", { ahead: item.status.ahead, behind: item.status.behind ?? 0 })}`
                          : ""}
                      </small>
                      <br />
                      <code>{item.path}</code>
                      <div class="worktree-actions">
                        <button type="button" disabled={busy()} onClick={() => void diff(item)}>
                          {t("Diff")}
                        </button>
                        <Show when={!item.main && item.branch}>
                          <button
                            type="button"
                            disabled={busy()}
                            onClick={() => void conflicts(item)}
                          >
                            {t("Check conflicts")}
                          </button>
                          <button type="button" disabled={busy()} onClick={() => void remove(item)}>
                            {t("Remove folder")}
                          </button>
                        </Show>
                      </div>
                      <Show when={details()[item.path]}>
                        <pre class="worktree-detail">{details()[item.path]}</pre>
                      </Show>
                    </li>
                  )}
                </For>
              </ul>
              <form class="worktree-create" onSubmit={(event) => void create(event)}>
                <label>
                  {t("New branch")}
                  <input
                    value={branch()}
                    maxlength="100"
                    placeholder="agent/dev"
                    onInput={(event) => setBranch(event.currentTarget.value)}
                  />
                </label>
                <button type="submit" disabled={busy() || !branch().trim()}>
                  {t("Create worktree")}
                </button>
              </form>
              <button type="button" disabled={busy()} onClick={() => void refetch()}>
                {t("Refresh")}
              </button>
            </Show>
          )}
        </Show>
      </Show>
    </section>
  );
}
