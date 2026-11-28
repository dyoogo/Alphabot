import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import type {
  AgentProviderId,
  AgentProviderState,
  AgentStatus,
  AppSetupState,
  DesktopPlatform,
  MacPermissionId,
  MacPermissionsState,
} from "../../../shared/ipc";
import { LANGUAGE_OPTIONS, type Language, language, setLanguage, t } from "../i18n";
import { ProviderPicker, type ProviderPickerOption } from "./ProviderPicker";

interface InitialSetupProps {
  reviewing?: boolean;
  state: AppSetupState;
  agentStatus: AgentStatus;
  platform: DesktopPlatform;
  onSave: (provider: AgentProviderId) => Promise<void>;
  onClose?: () => void;
}

const PROVIDERS: Array<{
  id: AgentProviderId;
  name: string;
}> = [
  {
    id: "codex",
    name: "Codex",
  },
  {
    id: "claude",
    name: "Claude",
  },
  {
    id: "opencode",
    name: "OpenCode",
  },
];

const PERMISSIONS: Array<{
  id: MacPermissionId;
  title: string;
  description: string;
}> = [
  {
    id: "screen-recording",
    title: "Screen Recording",
    description: "Let Computer Use see what is on your screen.",
  },
  {
    id: "accessibility",
    title: "Accessibility",
    description: "Let Computer Use control apps on your Mac.",
  },
];

const EMPTY_PERMISSIONS: MacPermissionsState = {
  screenRecording: "unknown",
  accessibility: "unknown",
};

export function InitialSetup(props: InitialSetupProps) {
  const [selectedProvider, setSelectedProvider] = createSignal<AgentProviderId | null>(
    props.state.preferredProvider,
  );
  const [permissions, setPermissions] = createSignal(EMPTY_PERMISSIONS);
  const [saving, setSaving] = createSignal(false);
  const [permissionBusy, setPermissionBusy] = createSignal<MacPermissionId | null>(null);
  const [error, setError] = createSignal("");
  const providerOptions = createMemo<ProviderPickerOption[]>(() =>
    PROVIDERS.map((provider) => {
      const status = props.agentStatus.providers?.find((candidate) => candidate.id === provider.id);
      return {
        ...provider,
        state: status?.state ?? fallbackProviderState(props.agentStatus),
        message: status?.message,
        email: status?.email,
      };
    }),
  );
  const availableProviders = createMemo(() =>
    providerOptions().filter((provider) => provider.state === "available"),
  );

  createEffect(() => {
    const options = providerOptions();
    const available = availableProviders();
    const selected = selectedProvider();
    if (selected && options.some((provider) => provider.id === selected)) return;
    const preferred = options.find((provider) => provider.id === props.state.preferredProvider);
    setSelectedProvider(preferred?.id ?? available[0]?.id ?? null);
  });

  async function refreshPermissions(): Promise<void> {
    if (props.platform !== "darwin") return;
    try {
      setPermissions(await window.openbot.getMacPermissions());
    } catch (cause) {
      setError(errorMessage(cause, t("Could not read macOS permissions.")));
    }
  }

  onMount(() => {
    void refreshPermissions();
    const handleFocus = () => void refreshPermissions();
    window.addEventListener("focus", handleFocus);
    onCleanup(() => window.removeEventListener("focus", handleFocus));
  });

  async function requestPermission(permission: MacPermissionId): Promise<void> {
    if (permissionBusy()) return;
    setPermissionBusy(permission);
    setError("");
    try {
      setPermissions(await window.openbot.requestMacPermission(permission));
    } catch (cause) {
      setError(errorMessage(cause, t("Could not open this macOS permission.")));
    } finally {
      setPermissionBusy(null);
    }
  }

  async function save(): Promise<void> {
    const provider = selectedProvider();
    if (!provider || saving()) return;
    setSaving(true);
    setError("");
    try {
      await props.onSave(provider);
    } catch (cause) {
      setError(errorMessage(cause, t("Could not save your provider.")));
      setSaving(false);
    }
  }

  return (
    <main class="initial-setup-screen">
      <section
        class="initial-setup"
        role="dialog"
        aria-modal="true"
        aria-labelledby="initial-setup-title"
        aria-describedby="initial-setup-description"
      >
        <header class="initial-setup-header">
          <p class="initial-setup-eyebrow">{t("Alpha Studio AI setup")}</p>
          <h1 id="initial-setup-title">
            {props.reviewing ? t("Providers & permissions") : t("Choose your provider")}
          </h1>
          <p id="initial-setup-description" class="initial-setup-intro">
            {props.reviewing
              ? t(
                  props.platform === "darwin"
                    ? "Choose the default provider for new agents and review macOS permissions."
                    : "Choose the default provider for new agents and the interface language.",
                )
              : t(
                  "New agents will use this provider by default. Each agent can use a different provider later.",
                )}
          </p>
        </header>

        <ProviderPicker
          value={selectedProvider()}
          options={providerOptions()}
          ariaLabel={t("Default provider")}
          label={t("Default provider")}
          hint={t("Used for new agents. You can change it for each agent later.")}
          disabled={saving()}
          allowUnavailableSelection
          focusFirst
          onChange={setSelectedProvider}
        />
        <p class="provider-picker-hint">
          {t(
            "OpenCode connects through ACP. Other providers (Gemini, Ollama, LM Studio) need adapters that are not built yet.",
          )}
        </p>

        <section class="language-setting" aria-labelledby="language-setting-title">
          <label class="provider-picker-label" id="language-setting-title" for="language-setting">
            {t("Language")}
          </label>
          <select
            id="language-setting"
            class="language-select"
            value={language()}
            disabled={saving()}
            onChange={(event) => setLanguage(event.currentTarget.value as Language)}
          >
            <For each={LANGUAGE_OPTIONS}>
              {(option) => <option value={option.id}>{option.label}</option>}
            </For>
          </select>
          <p class="provider-picker-hint">
            {t("Changing the language reloads the window. Agents and chats are kept.")}
          </p>
        </section>

        <Show when={props.platform === "darwin"}>
          <section class="mac-permissions" aria-labelledby="mac-permissions-title">
            <div class="mac-permissions-heading">
              <div>
                <h2 id="mac-permissions-title">{t("Mac permissions")}</h2>
                <p>{t("Optional. Computer Use needs both permissions.")}</p>
              </div>
            </div>
            <div class="mac-permission-list">
              <For each={PERMISSIONS}>
                {(permission) => {
                  const state = () => permissionState(permissions(), permission.id);
                  return (
                    <div class="mac-permission-row">
                      <span class="mac-permission-copy">
                        <strong>{permission.title}</strong>
                        <small>{permission.description}</small>
                      </span>
                      <button
                        type="button"
                        class="mac-permission-action"
                        classList={{ "mac-permission-allowed": state() === "granted" }}
                        disabled={
                          permissionBusy() !== null ||
                          state() === "granted" ||
                          state() === "restricted"
                        }
                        onClick={() => void requestPermission(permission.id)}
                      >
                        {permissionBusy() === permission.id
                          ? t("Checking…")
                          : permissionLabel(state())}
                      </button>
                    </div>
                  );
                }}
              </For>
            </div>
          </section>
        </Show>

        <Show when={error()}>
          <p class="initial-setup-error" role="alert">
            {error()}
          </p>
        </Show>

        <div class="initial-setup-actions">
          <Show when={props.reviewing}>
            <button type="button" class="initial-setup-secondary" onClick={props.onClose}>
              {t("Cancel")}
            </button>
          </Show>
          <button
            type="button"
            class="initial-setup-save"
            disabled={saving() || !selectedProvider()}
            onClick={() => void save()}
          >
            {saving()
              ? t("Saving…")
              : props.reviewing
                ? t("Save changes")
                : selectedProvider()
                  ? t("Continue with {name}", { name: providerName(selectedProvider()) })
                  : t("Choose a provider")}
          </button>
        </div>
      </section>
    </main>
  );
}

function permissionState(
  permissions: MacPermissionsState,
  permission: MacPermissionId,
): MacPermissionsState["screenRecording"] {
  return permission === "screen-recording"
    ? permissions.screenRecording
    : permissions.accessibility;
}

function permissionLabel(state: MacPermissionsState["screenRecording"]): string {
  if (state === "granted") return t("Allowed");
  if (state === "denied" || state === "unknown") return t("Open Settings");
  if (state === "restricted") return t("Restricted");
  return t("Allow");
}

function providerName(provider: AgentProviderId | null): string {
  return PROVIDERS.find((item) => item.id === provider)?.name ?? "Codex";
}

function fallbackProviderState(status: AgentStatus): AgentProviderState {
  return status.phase === "starting" || status.phase === "restarting" ? "checking" : "error";
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}
