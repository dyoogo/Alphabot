import { createEffect, createResource, createSignal, For, onCleanup, Show } from "solid-js";
import { Portal } from "solid-js/web";
import type {
  BrowserDemonstration,
  ProjectAutomation,
  ProjectConnector,
  ProjectToolsCommand,
  TeamMemory,
} from "../../../shared/project-tools";
import type { BotProfile } from "../data";

const statusLabel = (status: string) =>
  (
    ({
      started: "Em execução",
      completed: "Concluída",
      failed: "Falhou",
      unknown: "Resultado não confirmado",
      queued: "Na fila",
      starting: "Preparando",
      skipped: "Ignorado",
    }) as Record<string, string>
  )[status] ?? status;
const kindLabel = (kind: string) =>
  (
    ({
      daily: "Horário programado",
      webhook: "Webhook",
      github: "GitHub",
      file: "Alteração de arquivo",
    }) as Record<string, string>
  )[kind] ?? kind;

export function ProjectTools(props: { projectId: string; bots: BotProfile[] }) {
  const [open, setOpen] = createSignal(false),
    [tab, setTab] = createSignal("memory"),
    [busy, setBusy] = createSignal(false),
    [error, setError] = createSignal("");
  let panel: HTMLElement | undefined, trigger: HTMLButtonElement | undefined;
  const [data, { refetch }] = createResource(
    () => (open() ? props.projectId : null),
    (id) => window.openbot.agent.projectTools?.(id),
  );
  const [mobile] = createResource(
    () => open(),
    (enabled) => (enabled ? window.openbot.agent.mobileStatus?.() : null),
  );
  const [tabs, { refetch: refreshTabs }] = createResource(
    () => open(),
    (enabled) => (enabled ? window.openbot.browser.listTabs() : []),
  );
  const unsubscribe =
    typeof window.openbot.agent.projectTools === "function"
      ? window.openbot.agent.onEvent?.((event) => {
          if (event.type === "tools-changed" && event.projectId === props.projectId && open())
            void refetch();
          if (event.type === "browser-changed" && open()) void refreshTabs();
        })
      : undefined;
  onCleanup(() => unsubscribe?.());
  async function command(input: ProjectToolsCommand) {
    setBusy(true);
    setError("");
    try {
      const result = await window.openbot.agent.projectToolsCommand(input);
      await refetch();
      return result;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      throw e;
    } finally {
      setBusy(false);
    }
  }
  const safely = (input: ProjectToolsCommand) => void command(input).catch(() => undefined);
  const [noteId, setNoteId] = createSignal<string | undefined>(),
    [noteRevision, setNoteRevision] = createSignal<number | undefined>(),
    [title, setTitle] = createSignal(""),
    [content, setContent] = createSignal(""),
    [verified, setVerified] = createSignal(false);
  const editNote = (note: TeamMemory) => {
    setNoteId(note.id);
    setNoteRevision(note.revision);
    setTitle(note.title);
    setContent(note.content);
    setVerified(note.verified);
  };
  const clearNote = () => {
    setNoteId(undefined);
    setNoteRevision(undefined);
    setTitle("");
    setContent("");
    setVerified(false);
  };
  const [connectorId, setConnectorId] = createSignal<string | undefined>(),
    [connectorName, setConnectorName] = createSignal(""),
    [url, setUrl] = createSignal(""),
    [token, setToken] = createSignal(""),
    [local, setLocal] = createSignal(false),
    [agents, setAgents] = createSignal<string[]>([]);
  function editConnector(item: ProjectConnector) {
    setConnectorId(item.id);
    setConnectorName(item.name);
    setUrl(item.url);
    setToken("");
    setLocal(item.allowLocal);
    setAgents([...item.botIds]);
  }
  function clearConnector() {
    setConnectorId(undefined);
    setConnectorName("");
    setUrl("");
    setToken("");
    setLocal(false);
    setAgents([]);
  }
  const toggle = (list: string[], id: string) =>
    list.includes(id) ? list.filter((v) => v !== id) : [...list, id];
  const [jobName, setJobName] = createSignal(""),
    [jobBot, setJobBot] = createSignal(""),
    [kind, setKind] = createSignal<ProjectAutomation["kind"]>("daily"),
    [prompt, setPrompt] = createSignal(""),
    [time, setTime] = createSignal("09:00"),
    [timezone, setTimezone] = createSignal(Intl.DateTimeFormat().resolvedOptions().timeZone),
    [weekdays, setWeekdays] = createSignal(false),
    [file, setFile] = createSignal(""),
    [maxRuns, setMaxRuns] = createSignal(3),
    [secret, setSecret] = createSignal("");
  const jobInput = (job: ProjectAutomation, enabled: boolean): ProjectToolsCommand => ({
    action: "save_job",
    projectId: props.projectId,
    id: job.id,
    expectedRevision: job.revision,
    botId: job.botId,
    name: job.name,
    kind: job.kind,
    prompt: job.prompt,
    enabled,
    time: job.time,
    timezone: job.timezone,
    weekdays: job.weekdays,
    file: job.file,
    maxRunsPerDay: job.maxRunsPerDay,
  });
  const [demoTab, setDemoTab] = createSignal(""),
    [draftId, setDraftId] = createSignal(""),
    [skillName, setSkillName] = createSignal(""),
    [skillDescription, setSkillDescription] = createSignal(""),
    [skillContent, setSkillContent] = createSignal(""),
    [skillAgents, setSkillAgents] = createSignal<string[]>([]);
  function reviewDemo(demo: BrowserDemonstration) {
    setDraftId(demo.id);
    setSkillName("Fluxo do projeto");
    setSkillDescription("Procedimento demonstrado e revisado pelo usuário.");
    setSkillContent(
      demo.steps
        .map(
          (step, index) =>
            `${index + 1}. ${step.kind} · ${step.url} · ${step.target} · ${step.label}`,
        )
        .join("\n"),
    );
    setSkillAgents([]);
  }
  const close = () => {
    if (!busy()) {
      setOpen(false);
      setToken("");
      setSecret("");
      queueMicrotask(() => trigger?.focus());
    }
  };
  function keys(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    }
    if (e.key !== "Tab" || !panel) return;
    const nodes = [
      ...panel.querySelectorAll<HTMLElement>(
        "button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),summary,a[href]",
      ),
    ].filter((n) => n.offsetParent !== null);
    const first = nodes[0],
      last = nodes.at(-1);
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last?.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first?.focus();
    }
  }
  createEffect(() => {
    if (open()) queueMicrotask(() => panel?.querySelector<HTMLButtonElement>("button")?.focus());
  });
  return (
    <>
      <button
        type="button"
        ref={trigger}
        class="project-activity-toggle"
        onClick={() => setOpen(true)}
      >
        Memória e ferramentas
      </button>
      <Show when={open()}>
        <Portal>
          <div class="project-tools-backdrop">
            <section
              ref={panel}
              class="project-tools-dialog"
              role="dialog"
              aria-modal="true"
              aria-label="Memória e ferramentas do projeto"
              onKeyDown={keys}
            >
              <header>
                <div>
                  <h2>O projeto trabalha com você</h2>
                  <p>Conhecimento da equipe, aplicativos, automações e habilidades.</p>
                </div>
                <button
                  type="button"
                  onClick={close}
                  disabled={busy()}
                  aria-label="Fechar ferramentas do projeto"
                >
                  Fechar
                </button>
              </header>
              <nav aria-label="Seções das ferramentas do projeto">
                <For
                  each={[
                    ["memory", "Memória"],
                    ["connectors", "Aplicativos"],
                    ["jobs", "Automações"],
                    ["demos", "Aprender fazendo"],
                  ]}
                >
                  {(item) => (
                    <button
                      type="button"
                      aria-pressed={tab() === item[0]}
                      onClick={() => setTab(item[0])}
                    >
                      {item[1]}
                    </button>
                  )}
                </For>
              </nav>
              <Show when={error() || data.error}>
                <p role="alert" class="project-tools-error">
                  {error() || String(data.error)}
                </p>
              </Show>
              <Show when={data.loading}>
                <p role="status">Carregando projeto…</p>
              </Show>
              <Show when={tab() === "memory"}>
                <p>
                  Guarde decisões e preferências úteis. Agentes buscam só as notas relevantes; você
                  pode verificar ou corrigir o que aprenderam. Não salve senhas.
                </p>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void command({
                      action: "save_memory",
                      projectId: props.projectId,
                      id: noteId(),
                      expectedRevision: noteRevision(),
                      title: title(),
                      content: content(),
                      verified: verified(),
                    })
                      .then(clearNote)
                      .catch(() => undefined);
                  }}
                >
                  <label>
                    Título
                    <input
                      required
                      maxlength="100"
                      value={title()}
                      onInput={(e) => setTitle(e.currentTarget.value)}
                    />
                  </label>
                  <label>
                    Conhecimento
                    <textarea
                      required
                      maxlength="1500"
                      value={content()}
                      onInput={(e) => setContent(e.currentTarget.value)}
                    />
                  </label>
                  <label class="project-tools-check">
                    <input
                      type="checkbox"
                      checked={verified()}
                      onChange={(e) => setVerified(e.currentTarget.checked)}
                    />
                    Verificado por mim
                  </label>
                  <button type="submit" disabled={busy()}>
                    {noteId() ? "Salvar correção" : "Adicionar memória"}
                  </button>
                  <Show when={noteId()}>
                    <button type="button" onClick={clearNote}>
                      Cancelar edição
                    </button>
                  </Show>
                </form>
                <div class="project-tools-list">
                  <For each={data()?.memories}>
                    {(note) => (
                      <article>
                        <h3>{note.title}</h3>
                        <small>
                          {note.verified ? "✓ Verificado por você" : "Aguardando sua revisão"} ·{" "}
                          {props.bots.find((b) => b.id === note.authorId)?.name ?? "Você"}
                        </small>
                        <p>{note.content}</p>
                        <button type="button" disabled={busy()} onClick={() => editNote(note)}>
                          Revisar
                        </button>
                        <button
                          type="button"
                          disabled={busy()}
                          onClick={() =>
                            safely({
                              action: "delete_memory",
                              projectId: props.projectId,
                              id: note.id,
                              expectedRevision: note.revision,
                            })
                          }
                        >
                          Excluir nota
                        </button>
                      </article>
                    )}
                  </For>
                  <Show when={!data()?.memories.length}>
                    <p>Nenhuma memória neste projeto.</p>
                  </Show>
                </div>
              </Show>
              <Show when={tab() === "connectors"}>
                <p>
                  Conecte um servidor MCP real do aplicativo que você usa. Gmail, GitHub e Notion
                  precisam de um servidor e autenticação próprios. Esta versão aceita token Bearer;
                  OAuth interativo ainda não está disponível.
                </p>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void command({
                      action: "save_connector",
                      projectId: props.projectId,
                      id: connectorId(),
                      name: connectorName(),
                      url: url(),
                      ...(token() ? { token: token() } : {}),
                      allowLocal: local(),
                      botIds: agents(),
                    })
                      .then(clearConnector)
                      .catch(() => undefined);
                  }}
                >
                  <label>
                    Nome da conexão
                    <input
                      required
                      maxlength="100"
                      value={connectorName()}
                      onInput={(e) => setConnectorName(e.currentTarget.value)}
                    />
                  </label>
                  <label>
                    Endereço MCP
                    <input
                      type="url"
                      required
                      maxlength="500"
                      placeholder="https://seu-servidor/mcp"
                      value={url()}
                      onInput={(e) => setUrl(e.currentTarget.value)}
                    />
                  </label>
                  <label>
                    Token Bearer
                    <input
                      type="password"
                      autocomplete="off"
                      maxlength="4000"
                      placeholder={
                        connectorId()
                          ? "Vazio mantém o token atual"
                          : "Opcional, se o servidor exigir"
                      }
                      value={token()}
                      onInput={(e) => setToken(e.currentTarget.value)}
                    />
                  </label>
                  <label class="project-tools-check">
                    <input
                      type="checkbox"
                      checked={local()}
                      onChange={(e) => setLocal(e.currentTarget.checked)}
                    />
                    Permitir servidor local em 127.0.0.1 ou ::1
                  </label>
                  <fieldset>
                    <legend>Agentes que poderão solicitar ferramentas</legend>
                    <For each={props.bots}>
                      {(bot) => (
                        <label class="project-tools-check">
                          <input
                            type="checkbox"
                            checked={agents().includes(bot.id)}
                            onChange={() => setAgents(toggle(agents(), bot.id))}
                          />
                          {bot.name}
                        </label>
                      )}
                    </For>
                  </fieldset>
                  <p>
                    Salvar uma configuração exige revisar as ferramentas novamente. Cada execução
                    terá aprovação única no desktop.
                  </p>
                  <button type="submit" disabled={busy()}>
                    {connectorId() ? "Salvar configuração" : "Adicionar conexão"}
                  </button>
                  <Show when={connectorId()}>
                    <button type="button" onClick={clearConnector}>
                      Cancelar edição
                    </button>
                  </Show>
                </form>
                <div class="project-tools-list">
                  <For each={data()?.connectors}>
                    {(item) => (
                      <article>
                        <h3>{item.name}</h3>
                        <small>
                          {item.url} · {item.hasToken ? "Token protegido no PC" : "Sem token"}
                        </small>
                        <p>
                          {item.tools.length} ferramentas descobertas · {item.approvedTools.length}{" "}
                          selecionadas
                        </p>
                        <button
                          type="button"
                          disabled={busy()}
                          onClick={() =>
                            safely({
                              action: "inspect_connector",
                              projectId: props.projectId,
                              id: item.id,
                            })
                          }
                        >
                          Consultar ferramentas
                        </button>
                        <button type="button" disabled={busy()} onClick={() => editConnector(item)}>
                          Configurar
                        </button>
                        <button
                          type="button"
                          disabled={busy()}
                          onClick={() =>
                            safely({
                              action: "delete_connector",
                              projectId: props.projectId,
                              id: item.id,
                            })
                          }
                        >
                          Excluir conexão
                        </button>
                        <Show when={item.tools.length}>
                          <ToolGrant
                            item={item}
                            busy={busy()}
                            save={(names) =>
                              safely({
                                action: "grant_connector",
                                projectId: props.projectId,
                                id: item.id,
                                toolNames: names,
                                catalogFingerprint: item.catalogFingerprint,
                              })
                            }
                          />
                        </Show>
                      </article>
                    )}
                  </For>
                </div>
                <details>
                  <summary>Histórico de operações</summary>
                  <For each={data()?.calls}>
                    {(call) => (
                      <article>
                        <strong>
                          {call.tool} · {statusLabel(call.status)}
                        </strong>
                        <p>{call.result}</p>
                        <small>{call.at}</small>
                      </article>
                    )}
                  </For>
                </details>
              </Show>
              <Show when={tab() === "jobs"}>
                <p>
                  O PC deve ficar aberto. Uma automação enfileira uma tarefa com os limites normais
                  do projeto e pode iniciar uso de modelos. Ela nasce desativada; você escolhe
                  quando ativar. Eventos externos continuam sendo dados não confiáveis.
                </p>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void command({
                      action: "save_job",
                      projectId: props.projectId,
                      name: jobName(),
                      botId: jobBot(),
                      kind: kind(),
                      prompt: prompt(),
                      enabled: false,
                      time: time(),
                      timezone: timezone(),
                      weekdays: weekdays() ? [1, 2, 3, 4, 5] : [0, 1, 2, 3, 4, 5, 6],
                      file: file(),
                      maxRunsPerDay: maxRuns(),
                    })
                      .then(() => {
                        setJobName("");
                        setPrompt("");
                      })
                      .catch(() => undefined);
                  }}
                >
                  <label>
                    Nome da automação
                    <input
                      required
                      maxlength="100"
                      value={jobName()}
                      onInput={(e) => setJobName(e.currentTarget.value)}
                    />
                  </label>
                  <label>
                    Responsável
                    <select
                      required
                      value={jobBot()}
                      onChange={(e) => setJobBot(e.currentTarget.value)}
                    >
                      <option value="">Escolha um agente</option>
                      <For each={props.bots}>
                        {(bot) => <option value={bot.id}>{bot.name}</option>}
                      </For>
                    </select>
                  </label>
                  <label>
                    Quando executar
                    <select
                      value={kind()}
                      onChange={(e) => setKind(e.currentTarget.value as ProjectAutomation["kind"])}
                    >
                      <option value="daily">Horário programado</option>
                      <option value="file">Arquivo do projeto mudou</option>
                      <option value="github">Evento do GitHub</option>
                      <option value="webhook">Webhook autenticado</option>
                    </select>
                  </label>
                  <label>
                    O que fazer
                    <textarea
                      required
                      maxlength="2000"
                      value={prompt()}
                      onInput={(e) => setPrompt(e.currentTarget.value)}
                      placeholder="Objetivo e critério de conclusão…"
                    />
                  </label>
                  <Show when={kind() === "daily"}>
                    <label>
                      Horário
                      <input
                        type="time"
                        required
                        value={time()}
                        onInput={(e) => setTime(e.currentTarget.value)}
                      />
                    </label>
                    <label>
                      Fuso horário
                      <input
                        required
                        maxlength="100"
                        value={timezone()}
                        onInput={(e) => setTimezone(e.currentTarget.value)}
                      />
                    </label>
                    <label class="project-tools-check">
                      <input
                        type="checkbox"
                        checked={weekdays()}
                        onChange={(e) => setWeekdays(e.currentTarget.checked)}
                      />
                      Somente dias úteis
                    </label>
                  </Show>
                  <Show when={kind() === "file"}>
                    <label>
                      Arquivo dentro da pasta do projeto
                      <input
                        required
                        maxlength="500"
                        value={file()}
                        onInput={(e) => setFile(e.currentTarget.value)}
                        placeholder="src/config.json"
                      />
                    </label>
                    <p>
                      Monitoramento com intervalo mínimo de um minuto. Não lê o conteúdo do arquivo.
                    </p>
                  </Show>
                  <label>
                    Máximo de tarefas por dia
                    <input
                      type="number"
                      required
                      min="1"
                      max="24"
                      value={maxRuns()}
                      onInput={(e) => setMaxRuns(Number(e.currentTarget.value))}
                    />
                  </label>
                  <button type="submit" disabled={busy()}>
                    Criar desativada
                  </button>
                </form>
                <Show when={secret()}>
                  <aside class="project-tools-secret">
                    <strong>Copie o segredo agora; ele será ocultado ao fechar.</strong>
                    <code>{secret()}</code>
                    <button type="button" onClick={() => setSecret("")}>
                      Ocultar segredo
                    </button>
                  </aside>
                </Show>
                <div class="project-tools-list">
                  <For each={data()?.jobs}>
                    {(job) => (
                      <article>
                        <h3>{job.name}</h3>
                        <Show when={data()?.issues?.find((item) => item.jobId === job.id)}>
                          {(issue) => (
                            <p role="alert" class="project-tools-error">
                              {issue().message}
                            </p>
                          )}
                        </Show>
                        <small>
                          {job.enabled ? "Ativa" : "Desativada"} · {kindLabel(job.kind)} · até{" "}
                          {job.maxRunsPerDay}/dia
                        </small>
                        <p>{job.prompt}</p>
                        <Show when={job.kind === "daily"}>
                          <p>
                            {job.time} · {job.timezone}
                          </p>
                        </Show>
                        <Show when={job.kind === "file"}>
                          <p>{job.file}</p>
                        </Show>
                        <button
                          type="button"
                          disabled={
                            busy() || (!job.hasSecret && ["github", "webhook"].includes(job.kind))
                          }
                          onClick={() => safely(jobInput(job, !job.enabled))}
                        >
                          {job.enabled ? "Desativar" : "Ativar tarefas automáticas"}
                        </button>
                        <button
                          type="button"
                          disabled={busy()}
                          onClick={() =>
                            safely({ action: "delete_job", projectId: props.projectId, id: job.id })
                          }
                        >
                          Excluir automação
                        </button>
                        <Show when={["github", "webhook"].includes(job.kind)}>
                          <p>
                            Ative Conectar celular para disponibilizar o endpoint HTTPS. O segredo
                            protege este gatilho, sem acesso ao pareamento.
                          </p>
                          <code>
                            {mobile()?.origin
                              ? `${mobile()?.origin}/hooks/${job.id}`
                              : "Conexão HTTPS ainda desativada"}
                          </code>
                          <button
                            type="button"
                            disabled={busy()}
                            onClick={() =>
                              void command({
                                action: "rotate_webhook",
                                projectId: props.projectId,
                                id: job.id,
                              })
                                .then((result) => setSecret(result.secret ?? ""))
                                .catch(() => undefined)
                            }
                          >
                            {job.hasSecret ? "Trocar segredo" : "Gerar segredo"}
                          </button>
                          <p>
                            {job.kind === "github"
                              ? "No GitHub, configure Content type application/json e este segredo para HMAC SHA-256."
                              : "Envie JSON com Authorization: Bearer SEGREDO e X-Alpha-Event-Id único."}
                          </p>
                        </Show>
                      </article>
                    )}
                  </For>
                </div>
                <details>
                  <summary>Disparos recentes</summary>
                  <For each={data()?.runs}>
                    {(run) => (
                      <article>
                        <strong>{statusLabel(run.status)}</strong>
                        <p>{run.message}</p>
                        <small>{run.at}</small>
                      </article>
                    )}
                  </For>
                </details>
              </Show>
              <Show when={tab() === "demos"}>
                <p>
                  Demonstre no navegador interno uma tarefa que você repete. São registrados
                  cliques, rolagens e tipos de campos, com até 100 passos. Senhas, texto da página,
                  endereços completos e valores digitados ficam fora do registro. Você acrescenta os
                  detalhes na revisão. A skill orienta o agente; ele precisa ler a página atual e
                  respeitar suas permissões.
                </p>
                <label>
                  Aba aberta por você
                  <select value={demoTab()} onChange={(e) => setDemoTab(e.currentTarget.value)}>
                    <option value="">Escolha uma aba do navegador</option>
                    <For each={tabs()?.filter((item) => !item.ownerThreadId && !item.ownerBotId)}>
                      {(item) => <option value={item.id}>{item.title || item.url}</option>}
                    </For>
                  </select>
                </label>
                <button
                  type="button"
                  disabled={busy() || !demoTab()}
                  onClick={() =>
                    void command({
                      action: "start_demo",
                      projectId: props.projectId,
                      tabId: demoTab(),
                    })
                      .then(() => close())
                      .catch(() => undefined)
                  }
                >
                  Começar demonstração
                </button>
                <p>
                  Após iniciar, abra a aba escolhida. Use “Finalizar demonstração” para revisar os
                  passos.
                </p>
                <For each={data()?.demonstrations}>
                  {(demo) => (
                    <article>
                      <h3>
                        {demo.status === "recording"
                          ? "Gravando demonstração"
                          : demo.status === "published"
                            ? "Skill salva"
                            : "Pronta para revisar"}
                      </h3>
                      <p>
                        {demo.steps.length} passos · {demo.at}
                      </p>
                      <Show
                        when={demo.status === "recording"}
                        fallback={
                          <button type="button" disabled={busy()} onClick={() => reviewDemo(demo)}>
                            Revisar e salvar skill
                          </button>
                        }
                      >
                        <button
                          type="button"
                          disabled={busy()}
                          onClick={() =>
                            safely({ action: "stop_demo", projectId: props.projectId })
                          }
                        >
                          Finalizar demonstração
                        </button>
                      </Show>
                      <button
                        type="button"
                        disabled={busy() || demo.status === "recording"}
                        onClick={() =>
                          safely({ action: "delete_demo", projectId: props.projectId, id: demo.id })
                        }
                      >
                        Excluir registro
                      </button>
                    </article>
                  )}
                </For>
                <Show when={draftId()}>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void command({
                        action: "publish_demo",
                        projectId: props.projectId,
                        id: draftId(),
                        name: skillName(),
                        description: skillDescription(),
                        content: skillContent(),
                        botIds: skillAgents(),
                      })
                        .then(() => setDraftId(""))
                        .catch(() => undefined);
                    }}
                  >
                    <h3>Revisar habilidade</h3>
                    <label>
                      Nome
                      <input
                        required
                        maxlength="60"
                        value={skillName()}
                        onInput={(e) => setSkillName(e.currentTarget.value)}
                      />
                    </label>
                    <label>
                      Quando usar
                      <input
                        maxlength="200"
                        value={skillDescription()}
                        onInput={(e) => setSkillDescription(e.currentTarget.value)}
                      />
                    </label>
                    <label>
                      Passos revisados
                      <textarea
                        required
                        rows="10"
                        maxlength="19000"
                        value={skillContent()}
                        onInput={(e) => setSkillContent(e.currentTarget.value)}
                      />
                    </label>
                    <fieldset>
                      <legend>Atribuir à equipe</legend>
                      <For each={props.bots}>
                        {(bot) => (
                          <label class="project-tools-check">
                            <input
                              type="checkbox"
                              checked={skillAgents().includes(bot.id)}
                              onChange={() => setSkillAgents(toggle(skillAgents(), bot.id))}
                            />
                            {bot.name}
                          </label>
                        )}
                      </For>
                    </fieldset>
                    <button type="submit" disabled={busy()}>
                      Salvar skill revisada
                    </button>
                  </form>
                </Show>
              </Show>
            </section>
          </div>
        </Portal>
      </Show>
    </>
  );
}
function ToolGrant(props: {
  item: ProjectConnector;
  busy: boolean;
  save: (names: string[]) => void;
}) {
  const [names, setNames] = createSignal<string[]>([]);
  createEffect(() => setNames([...props.item.approvedTools]));
  return (
    <details>
      <summary>Revisar ferramentas e selecionar acesso</summary>
      <For each={props.item.tools}>
        {(tool) => (
          <label class="project-tools-tool">
            <input
              type="checkbox"
              checked={names().includes(tool.name)}
              onChange={(e) =>
                setNames(
                  e.currentTarget.checked
                    ? [...names(), tool.name]
                    : names().filter((name) => name !== tool.name),
                )
              }
            />
            <span>
              <strong>{tool.name}</strong>
              <small>{tool.description}</small>
              <details>
                <summary>Parâmetros da ferramenta</summary>
                <pre>{JSON.stringify(tool.inputSchema, null, 2)}</pre>
              </details>
            </span>
          </label>
        )}
      </For>
      <button type="button" disabled={props.busy} onClick={() => props.save(names())}>
        Salvar seleção de ferramentas
      </button>
    </details>
  );
}
export function DemoCaptureBar() {
  const [project, setProject] = createSignal<string | null>(null),
    [busy, setBusy] = createSignal(false),
    [error, setError] = createSignal("");
  const unsubscribe =
    typeof window.openbot.agent.projectTools === "function"
      ? window.openbot.agent.onEvent?.((event) => {
          if (event.type === "demo-recording") setProject(event.active ? event.projectId : null);
        })
      : undefined;
  onCleanup(() => unsubscribe?.());
  return (
    <Show when={project()}>
      <Portal>
        <aside class="demo-capture-bar" role="status">
          <strong>Demonstração em gravação</strong>
          <button
            type="button"
            disabled={busy()}
            onClick={() => {
              setBusy(true);
              void window.openbot.agent
                .projectToolsCommand({ action: "stop_demo", projectId: project() ?? "" })
                .then(() => setProject(null))
                .catch((e) => setError(String(e)))
                .finally(() => setBusy(false));
            }}
          >
            Finalizar demonstração
          </button>
          <Show when={error()}>
            <p role="alert">{error()}</p>
          </Show>
        </aside>
      </Portal>
    </Show>
  );
}
