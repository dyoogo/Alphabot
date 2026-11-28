import { createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { Portal } from "solid-js/web";
import {
  AGENT_DEPARTMENT_LABELS,
  AGENT_DEPARTMENTS,
  AGENT_TEMPLATES,
  type AgentDepartment,
  type AgentTemplate,
} from "../../../shared/agent-templates";
import {
  type AgentModelOption,
  type AgentProviderId,
  type AgentStatus,
  BOT_AVATAR_COLORS,
  BOT_AVATAR_SHAPES,
  type BotAvatarColor,
  type BotAvatarShape,
  type CreateBotInput,
  type ProjectSummary,
  providerOfModel,
} from "../../../shared/ipc";
import type { BotProfile } from "../data";
import { t } from "../i18n";
import { AgentAvatar } from "./AgentAvatar";

interface CreateAgentDialogProps {
  defaultProvider: AgentProviderId;
  projects?: ProjectSummary[];
  bots?: BotProfile[];
  defaultProjectId?: string | null;
  modelOptions?: AgentModelOption[];
  status: AgentStatus;
  busy: boolean;
  onCreate: (input: CreateBotInput) => Promise<void>;
  onClose: () => void;
}

// Each suggestion gets its own look so the team is easy to tell apart.
const TEMPLATE_LOOKS: Record<string, { shape: BotAvatarShape; color: BotAvatarColor }> = {
  director: { shape: "shield", color: "indigo" },
  architect: { shape: "hex", color: "teal" },
  developer: { shape: "squircle", color: "blue" },
  researcher: { shape: "cloud", color: "sky" },
  game: { shape: "diamond", color: "violet" },
  graphics: { shape: "teardrop", color: "magenta" },
  qa: { shape: "pebble", color: "green" },
  reviewer: { shape: "tablet", color: "orange" },
  devops: { shape: "bean", color: "lime" },
  security: { shape: "wedge", color: "red" },
};

// Catalog specialists without their own look share their department's look.
const DEPARTMENT_LOOKS: Record<AgentDepartment, { shape: BotAvatarShape; color: BotAvatarColor }> =
  {
    leadership: { shape: "shield", color: "indigo" },
    software: { shape: "squircle", color: "blue" },
    games: { shape: "diamond", color: "violet" },
    web: { shape: "cloud", color: "sky" },
    ai: { shape: "hex", color: "teal" },
    systems: { shape: "teardrop", color: "magenta" },
    devops: { shape: "bean", color: "lime" },
    security: { shape: "wedge", color: "red" },
  };

function lookFor(item: AgentTemplate) {
  return (
    TEMPLATE_LOOKS[item.id] ??
    (item.department ? DEPARTMENT_LOOKS[item.department] : { shape: "blob", color: "gray" })
  );
}

const PROVIDER_NAMES: Record<AgentProviderId, string> = {
  codex: "OpenAI Codex",
  claude: "Anthropic Claude Code",
  opencode: "OpenCode (ACP)",
};

export function CreateAgentDialog(props: CreateAgentDialogProps) {
  const [name, setName] = createSignal(t("New agent"));
  const [role, setRole] = createSignal(t("New teammate"));
  const [instructions, setInstructions] = createSignal("");
  const [provider, setProvider] = createSignal<AgentProviderId>(props.defaultProvider);
  const [model, setModel] = createSignal("");
  const [shape, setShape] = createSignal<BotAvatarShape>("blob");
  const [color, setColor] = createSignal<BotAvatarColor>("violet");
  const [hop, setHop] = createSignal(0);
  const [projectId, setProjectId] = createSignal<string>(
    props.defaultProjectId &&
      props.projects?.some((project) => project.id === props.defaultProjectId)
      ? props.defaultProjectId
      : "",
  );
  const [reportsTo, setReportsTo] = createSignal("");
  const [error, setError] = createSignal("");
  const [department, setDepartment] = createSignal<AgentDepartment | "all">("all");
  const [templateQuery, setTemplateQuery] = createSignal("");
  const suggestions = createMemo(() => {
    const words = templateQuery().trim().toLowerCase().split(/\s+/).filter(Boolean);
    return AGENT_TEMPLATES.filter((item) => {
      if (item.id === "custom") return false;
      if (department() !== "all" && item.department !== department()) return false;
      const haystack =
        `${item.label} ${t(item.label)} ${item.role} ${item.instructions}`.toLowerCase();
      return words.every((word) => haystack.includes(word));
    });
  });
  let panel: HTMLElement | undefined;
  let nameInput: HTMLInputElement | undefined;
  const previousFocus = document.activeElement;
  onMount(() => {
    nameInput?.focus();
    nameInput?.select();
  });
  onCleanup(() => {
    if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
  });

  const projectBots = createMemo(() =>
    (props.bots ?? []).filter((bot) => projectId() && bot.projectId === projectId()),
  );
  const providerModels = createMemo(() =>
    (props.modelOptions ?? []).filter((option) => providerOfModel(option.id) === provider()),
  );
  const selectedModel = createMemo(() => {
    const models = providerModels();
    return (
      models.find((option) => option.id === model()) ??
      models.find((option) => option.isDefault) ??
      models[0]
    );
  });

  const providerState = createMemo(() => {
    const state = props.status.providers?.find((item) => item.id === provider())?.state;
    if (state === "available") return t("Connected");
    if (state === "not-installed") return t("CLI not installed");
    if (state === "sign-in-required") return t("Sign-in required");
    if (state === "checking") return t("Checking connection");
    if (state === "outdated") return t("CLI outdated");
    if (state === "error") return t("Connection unavailable");
    return t("Not connected");
  });

  function pickLook(next: { shape?: BotAvatarShape; color?: BotAvatarColor }) {
    if (next.shape) setShape(next.shape);
    if (next.color) setColor(next.color);
    setHop((value) => value + 1);
  }

  function applyTemplate(id: string) {
    const selected = AGENT_TEMPLATES.find((item) => item.id === id);
    if (!selected) return;
    setName(selected.name);
    setRole(selected.role);
    setInstructions(selected.instructions);
    pickLook(lookFor(selected));
    nameInput?.focus();
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (props.busy || !name().trim()) return;
    setError("");
    const chosen = selectedModel();
    try {
      await props.onCreate({
        name: name().trim(),
        role: role().trim(),
        description: instructions().trim(),
        provider: provider(),
        ...(chosen ? { model: chosen.id, reasoningEffort: chosen.defaultReasoningEffort } : {}),
        avatarShape: shape(),
        avatarColor: color(),
        projectId: projectId() || null,
        reportsTo: (projectId() && reportsTo()) || null,
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  function handleKeys(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      if (!props.busy) props.onClose();
      return;
    }
    if (event.key !== "Tab" || !panel) return;
    const focusable = [
      ...panel.querySelectorAll<HTMLElement>(
        "button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)",
      ),
    ];
    const first = focusable[0];
    const last = focusable.at(-1);
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  }

  return (
    <Portal>
      <div
        class="alpha-agent-backdrop"
        role="presentation"
        onPointerDown={(event) => {
          if (event.target === event.currentTarget && !props.busy) props.onClose();
        }}
      >
        <section
          ref={panel}
          class="alpha-agent-dialog alpha-agent-creator"
          role="dialog"
          aria-modal="true"
          aria-labelledby="alpha-create-title"
          onKeyDown={handleKeys}
        >
          <h2 id="alpha-create-title" class="sr-only">
            {t("Create agent")}
          </h2>
          <div class="creator-preview">
            {/* Re-keyed on every change so the hop animation replays. */}
            <For each={[hop()]}>
              {() => (
                <AgentAvatar
                  shape={shape()}
                  color={color()}
                  class="creator-avatar bot-avatar-animated bot-avatar-hop"
                />
              )}
            </For>
          </div>
          <section class="creator-swatches" aria-label={t("Character color")}>
            <For each={BOT_AVATAR_COLORS}>
              {(item) => (
                <button
                  type="button"
                  aria-pressed={color() === item}
                  aria-label={t(item.slice(0, 1).toUpperCase() + item.slice(1))}
                  class={`creator-swatch bot-avatar-color-${item}`}
                  classList={{ "creator-swatch-active": color() === item }}
                  onClick={() => pickLook({ color: item })}
                />
              )}
            </For>
          </section>
          <section class="creator-shapes" aria-label={t("Character shape")}>
            <For each={BOT_AVATAR_SHAPES}>
              {(item) => (
                <button
                  type="button"
                  aria-pressed={shape() === item}
                  aria-label={item}
                  class="creator-shape"
                  classList={{ "creator-shape-active": shape() === item }}
                  onClick={() => pickLook({ shape: item })}
                >
                  <AgentAvatar shape={item} color={color()} />
                </button>
              )}
            </For>
          </section>
          <form onSubmit={(event) => void submit(event)}>
            <fieldset disabled={props.busy}>
              <label class="creator-wide">
                <span>
                  {t("Agent name")} <span class="creator-required">*</span>
                </span>
                <input
                  ref={nameInput}
                  aria-label={t("Agent name")}
                  value={name()}
                  required
                  maxlength={80}
                  onInput={(event) => setName(event.currentTarget.value)}
                />
              </label>
              <label class="creator-wide">
                {t("What should this agent help with?")}
                <textarea
                  value={instructions()}
                  maxlength={2000}
                  rows={3}
                  placeholder={t("Plan the store, review code, run the tests…")}
                  onInput={(event) => setInstructions(event.currentTarget.value)}
                />
              </label>
              <label>
                {t("Specialty")}
                <input
                  value={role()}
                  maxlength={120}
                  onInput={(event) => setRole(event.currentTarget.value)}
                />
              </label>
              <label>
                {t("Provider")}
                <select
                  value={provider()}
                  onChange={(event) => {
                    setProvider(event.currentTarget.value as AgentProviderId);
                    setModel("");
                  }}
                >
                  <For each={Object.keys(PROVIDER_NAMES) as AgentProviderId[]}>
                    {(id) => <option value={id}>{PROVIDER_NAMES[id]}</option>}
                  </For>
                </select>
              </label>
              <Show when={providerModels().length > 0}>
                <label class="creator-wide">
                  {t("Model")}
                  <select
                    value={selectedModel()?.id ?? ""}
                    onChange={(event) => setModel(event.currentTarget.value)}
                  >
                    <For each={providerModels()}>
                      {(option) => <option value={option.id}>{option.name}</option>}
                    </For>
                  </select>
                </label>
              </Show>
              <p class="alpha-provider-state" role="status">
                {providerState()}
              </p>
              <Show when={(props.projects ?? []).length > 0}>
                <label>
                  {t("Project")}
                  <select
                    value={projectId()}
                    onChange={(event) => {
                      setProjectId(event.currentTarget.value);
                      setReportsTo("");
                    }}
                  >
                    <option value="">{t("No project")}</option>
                    <For each={props.projects ?? []}>
                      {(project) => <option value={project.id}>{project.name}</option>}
                    </For>
                  </select>
                </label>
                <label>
                  {t("Reports to")}
                  <select
                    value={reportsTo()}
                    disabled={!projectId()}
                    onChange={(event) => setReportsTo(event.currentTarget.value)}
                  >
                    <option value="">{t("Nobody (top of the project)")}</option>
                    <For each={projectBots()}>
                      {(bot) => <option value={bot.id}>{bot.name}</option>}
                    </For>
                  </select>
                </label>
              </Show>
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
                disabled={props.busy}
                onClick={props.onClose}
              >
                {t("Cancel")}
              </button>
              <button
                type="submit"
                class="initial-setup-save"
                disabled={props.busy || !name().trim()}
              >
                {props.busy ? t("Creating…") : t("Create agent")}
              </button>
            </footer>
          </form>
          <section class="creator-suggestions" aria-label={t("Suggestions")}>
            <h3>{t("Suggestions")}</h3>
            <div class="creator-suggestion-filters">
              <select
                aria-label={t("Department")}
                value={department()}
                onChange={(event) =>
                  setDepartment(event.currentTarget.value as AgentDepartment | "all")
                }
              >
                <option value="all">{t("All departments")}</option>
                <For each={AGENT_DEPARTMENTS}>
                  {(id) => <option value={id}>{t(AGENT_DEPARTMENT_LABELS[id])}</option>}
                </For>
              </select>
              <input
                type="search"
                aria-label={t("Search specialists")}
                placeholder={t("Search specialists")}
                value={templateQuery()}
                onInput={(event) => setTemplateQuery(event.currentTarget.value)}
              />
            </div>
            <p class="creator-suggestion-note">
              {t(
                "Templates only fill in the form. They grant no tools or permissions; edit anything before creating.",
              )}
            </p>
            <div class="creator-suggestion-list">
              <For
                each={suggestions()}
                fallback={<p class="creator-suggestion-empty">{t("No specialist matches.")}</p>}
              >
                {(item) => (
                  <button
                    type="button"
                    class="creator-suggestion"
                    aria-label={t(item.label)}
                    disabled={props.busy}
                    onClick={() => applyTemplate(item.id)}
                  >
                    <AgentAvatar shape={lookFor(item).shape} color={lookFor(item).color} />
                    <span>
                      <strong>{t(item.label)}</strong>
                      <small>{item.role}</small>
                    </span>
                  </button>
                )}
              </For>
            </div>
          </section>
        </section>
      </div>
    </Portal>
  );
}
