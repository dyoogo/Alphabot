import { createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { appearance, type ConversationBackground, updateAppearance } from "../appearance";
import { t } from "../i18n";

export function AppearanceMenu() {
  const [open, setOpen] = createSignal(false);
  let root: HTMLDivElement | undefined;
  let trigger: HTMLButtonElement | undefined;
  const choices: Array<{ id: ConversationBackground; label: string }> = [
    { id: "studio", label: "Cozy studio" },
    { id: "aurora", label: "Soft aurora" },
    { id: "plain", label: "Plain graphite" },
  ];
  onMount(() => {
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    onCleanup(() => document.removeEventListener("pointerdown", outside));
  });
  return (
    <div class="appearance-menu-wrap" ref={root}>
      <button
        type="button"
        ref={trigger}
        class="header-panel-toggle appearance-trigger"
        aria-label={t("Conversation appearance")}
        title={t("Conversation appearance")}
        aria-expanded={open()}
        onClick={() => setOpen(!open())}
      >
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <path d="M10 2a8 8 0 1 0 0 16h1a2 2 0 0 0 1-3.7c-.8-.5-.5-1.8.5-1.8H15a3 3 0 0 0 3-3C18 5.4 14.4 2 10 2Z" />
          <circle cx="6" cy="7" r=".8" />
          <circle cx="10" cy="5.5" r=".8" />
          <circle cx="14" cy="7.5" r=".8" />
          <circle cx="5.5" cy="11" r=".8" />
        </svg>
      </button>
      <Show when={open()}>
        <section
          class="appearance-menu"
          role="dialog"
          aria-label={t("Conversation appearance")}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              setOpen(false);
              trigger?.focus();
            }
          }}
        >
          <header>
            <strong>{t("Make yourself at home")}</strong>
            <button
              type="button"
              aria-label={t("Close appearance")}
              onClick={() => {
                setOpen(false);
                trigger?.focus();
              }}
            >
              ×
            </button>
          </header>
          <p>{t("Conversation background")}</p>
          <div class="appearance-backgrounds">
            <For each={choices}>
              {(choice) => (
                <button
                  type="button"
                  class="appearance-background-choice"
                  data-background={choice.id}
                  aria-pressed={appearance().background === choice.id}
                  onClick={() => updateAppearance({ background: choice.id })}
                >
                  <span aria-hidden="true" />
                  <small>{t(choice.label)}</small>
                </button>
              )}
            </For>
          </div>
          <label class="appearance-reading">
            <span>{t("Text size")}</span>
            <select
              aria-label={t("Text size")}
              value={appearance().fontSize}
              onChange={(event) =>
                updateAppearance({ fontSize: Number(event.currentTarget.value) })
              }
            >
              <option value="14">{t("Compact")}</option>
              <option value="15">{t("Comfortable")}</option>
              <option value="17">{t("Large")}</option>
            </select>
          </label>
          <label class="appearance-intensity">
            <span>
              {t("Background intensity")}{" "}
              <output>{Math.round(appearance().wallpaperIntensity * 100)}%</output>
            </span>
            <input
              type="range"
              aria-label={t("Background intensity")}
              min="0"
              max="100"
              step="5"
              value={appearance().wallpaperIntensity * 100}
              onInput={(event) =>
                updateAppearance({ wallpaperIntensity: Number(event.currentTarget.value) / 100 })
              }
            />
          </label>
          <label class="appearance-motion">
            <span>
              <strong>{t("Text animation")}</strong>
              <small>{t("Smooth arrivals, without slowing down reading.")}</small>
            </span>
            <input
              type="checkbox"
              checked={appearance().textMotion}
              onChange={(event) => updateAppearance({ textMotion: event.currentTarget.checked })}
            />
          </label>
          <label class="appearance-motion">
            <span>
              <strong>{t("Character reactions")}</strong>
              <small>{t("Greetings, blinks and celebrations. Respects reduced motion.")}</small>
            </span>
            <input
              type="checkbox"
              checked={appearance().reactions}
              onChange={(event) => updateAppearance({ reactions: event.currentTarget.checked })}
            />
          </label>
          <small class="appearance-local">{t("Appearance is saved on this device.")}</small>
        </section>
      </Show>
    </div>
  );
}
