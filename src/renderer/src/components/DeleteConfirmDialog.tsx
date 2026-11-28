import { createSignal, onCleanup, onMount } from "solid-js";
import { Portal } from "solid-js/web";
import { t } from "../i18n";
export function DeleteConfirmDialog(props: {
  title: string;
  details: string;
  preview?: string;
  confirmLabel: string;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}) {
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  let panel: HTMLElement | undefined;
  let cancel: HTMLButtonElement | undefined;
  const previous = document.activeElement;
  onMount(() => cancel?.focus());
  onCleanup(() => {
    if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
  });
  const close = () => {
    if (!busy()) props.onClose();
  };
  async function confirm() {
    if (busy()) return;
    setBusy(true);
    setError("");
    try {
      await props.onConfirm();
      props.onClose();
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "")
          : String(error),
      );
    } finally {
      setBusy(false);
    }
  }
  function keys(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
    }
    if (event.key === "Tab" && panel) {
      const items = [...panel.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
      if (event.shiftKey && document.activeElement === items[0]) {
        event.preventDefault();
        items.at(-1)?.focus();
      } else if (!event.shiftKey && document.activeElement === items.at(-1)) {
        event.preventDefault();
        items[0]?.focus();
      }
    }
  }
  return (
    <Portal>
      <div
        class="delete-confirm-backdrop"
        role="presentation"
        onPointerDown={(event) => {
          if (event.target === event.currentTarget) close();
        }}
      >
        <section
          ref={panel}
          class="delete-confirm-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-confirm-title"
          aria-describedby="delete-confirm-details"
          aria-busy={busy()}
          onKeyDown={keys}
        >
          <h2 id="delete-confirm-title">{props.title}</h2>
          <p id="delete-confirm-details">{props.details}</p>
          {props.preview && <blockquote>{props.preview}</blockquote>}
          {error() && (
            <p role="alert" class="delete-confirm-error">
              {error()}
            </p>
          )}
          <div>
            <button ref={cancel} type="button" disabled={busy()} onClick={close}>
              {t("Cancel")}
            </button>
            <button
              type="button"
              class="delete-confirm-action"
              disabled={busy()}
              onClick={() => void confirm()}
            >
              {busy() ? t("Deleting…") : props.confirmLabel}
            </button>
          </div>
        </section>
      </div>
    </Portal>
  );
}
