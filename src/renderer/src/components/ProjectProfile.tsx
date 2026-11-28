import { createSignal, For, Show } from "solid-js";
import type { ProjectProfile as Profile } from "../../../shared/project-intelligence";
import { t } from "../i18n";

const KIND_LABELS: Record<string, string> = {
  build: "Build",
  test: "Test",
  lint: "Lint",
  run: "Run",
};

/** Detected technical profile of the project folder. The scan is local and deterministic. */
export function ProjectProfile(props: { projectId: string }) {
  const [profile, setProfile] = createSignal<Profile | null>(null);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");

  async function analyze() {
    setBusy(true);
    setError("");
    try {
      setProfile(await window.openbot.agent.projectInspect(props.projectId));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section class="project-routines project-profile" aria-label={t("Project profile")}>
      <h4>{t("Project profile")}</h4>
      <p class="activity-hint">
        {t(
          "Detects languages, engines, build systems and test commands from the project files. No model is used and nothing leaves this computer.",
        )}
      </p>
      <button type="button" disabled={busy()} onClick={() => void analyze()}>
        {busy() ? t("Analyzing…") : profile() ? t("Analyze again") : t("Analyze project")}
      </button>
      <Show when={error()}>
        <p class="activity-hint project-profile-error" role="alert">
          {error()}
        </p>
      </Show>
      <Show when={profile()}>
        {(current) => (
          <div class="project-profile-result">
            <p class="activity-hint">
              {t("{count} entries scanned", { count: current().entriesScanned })}
              {current().truncated ? ` · ${t("incomplete scan")}` : ""}
              {current().git ? " · Git" : ""}
            </p>
            <Show
              when={current().stacks.length}
              fallback={<p class="activity-hint">{t("No known technology was detected.")}</p>}
            >
              <h5>{t("Detected stack")}</h5>
              <ul>
                <For each={current().stacks}>
                  {(item) => (
                    <li title={item.evidence}>
                      <strong>{item.name}</strong>
                      {item.version ? ` ${item.version}` : ""}
                      {item.detail ? ` · ${item.detail}` : ""}
                      <small> — {item.evidence}</small>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
            <Show when={current().languages.length}>
              <h5>{t("Languages")}</h5>
              <p class="activity-hint">
                {current()
                  .languages.slice(0, 8)
                  .map((item) => `${item.name} (${item.files})`)
                  .join(", ")}
              </p>
            </Show>
            <Show when={current().commands.length}>
              <h5>{t("Suggested commands")}</h5>
              <p class="activity-hint">
                {t("Extracted from manifests. They are not authorized or run automatically.")}
              </p>
              <ul>
                <For each={current().commands}>
                  {(item) => (
                    <li>
                      <span class="project-profile-kind">
                        {t(KIND_LABELS[item.kind] ?? item.kind)}
                      </span>{" "}
                      <code>{item.command}</code>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
            <Show when={current().sensitive.length}>
              <h5>{t("Sensitive files")}</h5>
              <p class="activity-hint">{t("Listed by name only; their contents were not read.")}</p>
              <ul>
                <For each={current().sensitive.slice(0, 12)}>
                  {(path) => (
                    <li>
                      <code>{path}</code>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
            <For each={current().warnings}>
              {(warning) => <p class="activity-hint">⚠ {warning}</p>}
            </For>
          </div>
        )}
      </Show>
    </section>
  );
}
