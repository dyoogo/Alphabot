import { createSignal, onCleanup, onMount, Show } from "solid-js";
import { Portal } from "solid-js/web";
import type { ProjectSummary } from "../../../shared/ipc";
import { t } from "../i18n";

interface NewProjectDialogProps {
  onClose: () => void;
  onCreated: (project: ProjectSummary) => void;
}

/** Asks for the project name; the folder is then chosen (or created) in the system dialog. */
export function NewProjectDialog(props: NewProjectDialogProps) {
  const [name, setName] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  let nameInput: HTMLInputElement | undefined;
  const previousFocus = document.activeElement;
  onMount(() => nameInput?.focus());
  onCleanup(() => {
    if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
  });

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy() || !name().trim()) return;
    setBusy(true);
    setError("");
    try {
      const project = await window.openbot.agent.createProject({ name: name().trim() });
      if (project) props.onCreated(project);
    } catch (cause) {
      const text = cause instanceof Error ? cause.message : String(cause);
      setError(text.replace(/^Error invoking remote method '[^']+': (Error: )?/, ""));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Portal>
      <div
        class="alpha-agent-backdrop"
        role="presentation"
        onPointerDown={(event) => {
          if (event.target === event.currentTarget && !busy()) props.onClose();
        }}
      >
        <section
          class="alpha-agent-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="alpha-project-title"
          onKeyDown={(event) => {
            if (event.key === "Escape" && !busy()) props.onClose();
          }}
        >
          <header>
            <p class="initial-setup-eyebrow">Alpha Studio AI</p>
            <h2 id="alpha-project-title">{t("New project")}</h2>
            <p>
              {t(
                "Each project has its own folder, agents and hierarchy. After the name, choose or create the project folder.",
              )}
            </p>
          </header>
          <form onSubmit={(event) => void submit(event)}>
            <fieldset disabled={busy()}>
              <label>
                {t("Project name")}
                <input
                  ref={nameInput}
                  value={name()}
                  maxlength={80}
                  placeholder="Alpha Teste"
                  onInput={(event) => setName(event.currentTarget.value)}
                />
              </label>
            </fieldset>
            <Show when={error()}>
              <p class="initial-setup-error" role="alert">
                {error()}
              </p>
            </Show>
            <footer>
              <button
                type="button"
                class="initial-setup-secondary"
                disabled={busy()}
                onClick={props.onClose}
              >
                {t("Cancel")}
              </button>
              <button type="submit" class="initial-setup-save" disabled={busy() || !name().trim()}>
                {busy() ? t("Choosing folder…") : t("Choose folder and create")}
              </button>
            </footer>
          </form>
        </section>
      </div>
    </Portal>
  );
}
