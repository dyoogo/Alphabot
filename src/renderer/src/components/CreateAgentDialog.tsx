import { createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { Portal } from "solid-js/web";
import { AGENT_TEMPLATES } from "../../../shared/agent-templates";
import type { AgentProviderId, AgentStatus, CreateBotInput } from "../../../shared/ipc";

interface CreateAgentDialogProps {
  defaultProvider: AgentProviderId;
  status: AgentStatus;
  busy: boolean;
  onCreate: (input: CreateBotInput) => Promise<void>;
  onClose: () => void;
}

export function CreateAgentDialog(props: CreateAgentDialogProps) {
  const [template, setTemplate] = createSignal("custom");
  const [name, setName] = createSignal("New agent");
  const [role, setRole] = createSignal("New teammate");
  const [instructions, setInstructions] = createSignal("");
  const [provider, setProvider] = createSignal<AgentProviderId>(props.defaultProvider);
  const [error, setError] = createSignal("");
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

  const providerState = createMemo(() => {
    const state = props.status.providers?.find((item) => item.id === provider())?.state;
    if (state === "available") return "Conectado";
    if (state === "not-installed") return "CLI não instalado";
    if (state === "sign-in-required") return "Login necessário";
    if (state === "checking") return "Verificando conexão";
    if (state === "outdated") return "CLI desatualizado";
    if (state === "error") return "Conexão indisponível";
    return "Não conectado";
  });

  function applyTemplate(id: string) {
    const selected = AGENT_TEMPLATES.find((item) => item.id === id);
    if (!selected) return;
    setTemplate(id);
    setName(selected.name);
    setRole(selected.role);
    setInstructions(selected.instructions);
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (props.busy || !name().trim()) return;
    setError("");
    try {
      await props.onCreate({
        name: name().trim(),
        role: role().trim(),
        description: instructions().trim(),
        provider: provider(),
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  function handleKeys(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.stopPropagation();
      if (!props.busy) props.onClose();
    }
    if (event.key !== "Tab" || !panel) return;
    const controls = Array.from(
      panel.querySelectorAll<HTMLElement>(
        "button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled)",
      ),
    );
    const first = controls[0];
    const last = controls.at(-1);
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
          class="alpha-agent-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="alpha-create-title"
          onKeyDown={handleKeys}
        >
          <header>
            <p class="initial-setup-eyebrow">Alpha Studio AI</p>
            <h2 id="alpha-create-title">Criar agente</h2>
            <p>
              Escolha a especialidade e o provedor deste agente. Cada agente mantém sua própria
              conversa e workspace.
            </p>
          </header>
          <form onSubmit={(event) => void submit(event)}>
            <fieldset disabled={props.busy}>
              <label>
                Template
                <select
                  value={template()}
                  onChange={(event) => applyTemplate(event.currentTarget.value)}
                >
                  <For each={AGENT_TEMPLATES}>
                    {(item) => <option value={item.id}>{item.label}</option>}
                  </For>
                </select>
              </label>
              <label>
                Nome do agente
                <input
                  ref={nameInput}
                  value={name()}
                  required
                  maxlength={80}
                  onInput={(event) => setName(event.currentTarget.value)}
                />
              </label>
              <label>
                Especialidade
                <input
                  value={role()}
                  maxlength={120}
                  onInput={(event) => setRole(event.currentTarget.value)}
                />
              </label>
              <label>
                Provedor
                <select
                  value={provider()}
                  onChange={(event) => setProvider(event.currentTarget.value as AgentProviderId)}
                >
                  <option value="codex">OpenAI Codex</option>
                  <option value="claude">Anthropic Claude Code</option>
                </select>
              </label>
              <p class="alpha-provider-state" role="status">
                {providerState()}
              </p>
              <label>
                Instruções permanentes
                <textarea
                  value={instructions()}
                  maxlength={2000}
                  rows={4}
                  onInput={(event) => setInstructions(event.currentTarget.value)}
                />
              </label>
            </fieldset>
            <p class="alpha-agent-hint">
              Você pode criar vários agentes com o mesmo provedor. Escolha o modelo nas
              configurações após conectar. Salvar este perfil não envia mensagens nem inicia uma
              sessão.
            </p>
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
                Cancelar
              </button>
              <button
                type="submit"
                class="initial-setup-save"
                disabled={props.busy || !name().trim()}
              >
                {props.busy ? "Criando…" : "Criar agente"}
              </button>
            </footer>
          </form>
        </section>
      </div>
    </Portal>
  );
}
