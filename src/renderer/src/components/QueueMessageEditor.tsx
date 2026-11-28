import { createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { Portal } from "solid-js/web";
import type { QueueDelivery } from "../../../shared/ipc";
import { t } from "../i18n";

export function QueueMessageEditor(props: {
  delivery: QueueDelivery;
  onClose: () => void;
  onSaved: () => void;
}) {
  let panel: HTMLElement | undefined;
  let field: HTMLTextAreaElement | undefined;
  const previousFocus = document.activeElement;
  onMount(() => field?.focus());
  onCleanup(() => {
    if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
  });
  const [text, setText] = createSignal(props.delivery.text);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (busy()) return;
    setBusy(true);
    setError("");
    try {
      await window.openbot.agent.editQueuedMessage({
        botId: props.delivery.recipientBotId,
        deliveryId: props.delivery.id,
        text: text(),
        expectedText: props.delivery.text,
      });
      props.onSaved();
      props.onClose();
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : String(cause);
      setError(t(detail.replace(/^Error invoking remote method '[^']+': (Error: )?/, "")));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Portal>
      <div class="alpha-agent-backdrop queue-editor-backdrop" role="presentation">
        <section
          class="queue-editor"
          ref={panel}
          role="dialog"
          aria-modal="true"
          aria-labelledby="queue-editor-title"
          onKeyDown={(event) => {
            if (event.key === "Tab" && panel) {
              const controls = [
                ...panel.querySelectorAll<HTMLElement>(
                  "button:not(:disabled),textarea:not(:disabled)",
                ),
              ];
              const first = controls[0],
                last = controls.at(-1);
              if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last?.focus();
              } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first?.focus();
              }
            }
            if (event.key === "Escape" && !busy()) {
              event.stopPropagation();
              props.onClose();
            }
          }}
        >
          <header>
            <div>
              <small>{t("Waiting to be sent")}</small>
              <h2 id="queue-editor-title">{t("Edit queued message")}</h2>
            </div>
            <button
              type="button"
              disabled={busy()}
              aria-label={t("Close editor")}
              onClick={props.onClose}
            >
              ×
            </button>
          </header>
          <p>{t("The edit is saved only if this message has not started yet.")}</p>
          <form onSubmit={(event) => void save(event)}>
            <label>
              {t("Message text")}
              <textarea
                ref={field}
                aria-label={t("Message text")}
                maxlength={100000}
                value={text()}
                disabled={busy()}
                onInput={(event) => setText(event.currentTarget.value)}
                rows={7}
              />
            </label>
            <Show when={props.delivery.attachments.length}>
              <div class="queue-editor-attachments">
                <strong>{t("Message attachments")}</strong>
                <For each={props.delivery.attachments}>
                  {(attachment) => (
                    <button
                      type="button"
                      onClick={() =>
                        void window.openbot.agent
                          .openAttachment({ attachmentId: attachment.id, action: "open" })
                          .catch((cause) => setError(String(cause)))
                      }
                    >
                      {attachment.name}
                    </button>
                  )}
                </For>
              </div>
            </Show>
            <Show when={error()}>
              <p class="queue-editor-error" role="alert">
                {error()}
              </p>
            </Show>
            <footer>
              <button type="button" disabled={busy()} onClick={props.onClose}>
                {t("Cancel")}
              </button>
              <button
                type="submit"
                disabled={busy() || (!text().trim() && !props.delivery.attachments.length)}
              >
                {busy() ? t("Saving…") : t("Save changes")}
              </button>
            </footer>
          </form>
        </section>
      </div>
    </Portal>
  );
}
