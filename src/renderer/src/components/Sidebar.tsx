import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { Portal } from "solid-js/web";
import type {
  AccountUsage,
  AgentStatus,
  AppInfo,
  ProjectAutonomy,
  ProjectSummary,
  QueueSnapshot,
  UpdateStatus,
} from "../../../shared/ipc";
import {
  DEFAULT_PROJECT_AUTONOMY,
  DEFAULT_PROJECT_BUDGET,
  PROJECT_AUTONOMY_MODES,
  type ProjectUsage,
} from "../../../shared/ipc";
import { projectStyle } from "../appearance";
import type { BotProfile } from "../data";
import { hierarchyRows } from "../hierarchy";
import { t } from "../i18n";
import { AgentAvatar } from "./AgentAvatar";
import { ProjectActivity } from "./ProjectActivity";
import { ProjectQueue } from "./ProjectQueue";

interface SidebarProps {
  bots: BotProfile[];
  projects: ProjectSummary[];
  onCreateProject: () => void;
  onAddProjectAgent: (projectId: string) => void;
  queues: Record<string, QueueSnapshot>;
  queueErrors: Record<string, string>;
  attentionBotIds: string[];
  onRefreshQueue: (botId: string) => void;
  onCancelQueuedMessage: (botId: string, deliveryId: string) => void;
  onResumeQueue: (botId: string) => void;
  onDeleteProject: (projectId: string) => Promise<void>;
  activeBotId: string;
  appInfo: AppInfo | null;
  agentStatus: AgentStatus;
  accountUsage: AccountUsage | null;
  updateStatus: UpdateStatus;
  agentStates: Record<string, SidebarAgentState>;
  onSelectBot: (botId: string) => void;
  onCreateBot: () => void;
  onEditBot: (botId: string) => void;
  onDeleteBot: (botId: string) => Promise<void>;
  onRefreshUsage: () => Promise<AccountUsage>;
  onUpdateAction: () => Promise<void>;
  onOpenPermissions: () => void;
  onCollapse: () => void;
}

export type SidebarAgentState =
  | { kind: "working" }
  | { kind: "responded" }
  | { kind: "unread"; count: number };

function sidebarAgentStateLabel(state: SidebarAgentState): string {
  if (state.kind === "working") return t("Thinking");
  if (state.kind === "responded") return t("Responded");
  return state.count === 1 ? t("1 new reply") : t("{count} new replies", { count: state.count });
}

function SidebarAgentIndicator(props: { state: SidebarAgentState }) {
  const unreadCount = () => (props.state.kind === "unread" ? props.state.count : 0);
  return (
    <span
      class={`bot-row-agent-status bot-row-agent-status-${props.state.kind}`}
      aria-hidden="true"
    >
      <Show when={props.state.kind === "working"}>
        <span class="bot-row-thinking-dots">
          <i />
          <i />
          <i />
        </span>
      </Show>
      <Show when={props.state.kind === "responded"}>
        <svg viewBox="0 0 12 12">
          <title>{t("Responded")}</title>
          <path d="m3 6.2 1.8 1.8L9 3.8" />
        </svg>
      </Show>
      <Show when={props.state.kind === "unread"}>
        <span>{unreadCount()}</span>
      </Show>
    </span>
  );
}

interface BotContextMenu {
  botId: string;
  x: number;
  y: number;
}

function SearchIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" class="size-4 fill-none stroke-current">
      <circle cx="8.5" cy="8.5" r="5.5" stroke-width="1.6" />
      <path d="m12.7 12.7 3.6 3.6" stroke-width="1.6" stroke-linecap="round" />
    </svg>
  );
}

const AUTONOMY_LABELS: Record<ProjectAutonomy, { title: string; description: string }> = {
  plan: {
    title: "Plan",
    description: "Agents only read and talk; nothing is changed or run.",
  },
  manual: {
    title: "Manual",
    description: "Always ask before any change or command.",
  },
  "accept-edits": {
    title: "Accept edits",
    description: "Edits in the project folder are automatic; commands ask.",
  },
  auto: {
    title: "Automatic",
    description:
      "Edits and commands in the project run without asking; other folders, secrets and internet still ask.",
  },
  "full-access": {
    title: "Full access",
    description: "Ignore permissions: agents can do anything on this computer.",
  },
};

function FolderPlusIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" class="size-[18px] fill-none stroke-current">
      <path
        d="M3 6.2c0-.9.7-1.7 1.7-1.7h3l1.5 1.8h6.1c.9 0 1.7.7 1.7 1.7v6.6c0 .9-.8 1.7-1.7 1.7H4.7c-1 0-1.7-.8-1.7-1.7V6.2Z"
        stroke-width="1.4"
        stroke-linejoin="round"
      />
      <path d="M10 8.6v4.6M7.7 10.9h4.6" stroke-width="1.4" stroke-linecap="round" />
    </svg>
  );
}

function ChevronIcon(props: { open: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      class="project-chevron"
      classList={{ "project-chevron-open": props.open }}
    >
      <path d="m6 4 4 4-4 4" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" class="size-[18px] fill-none stroke-current">
      <path d="M10 4v12M4 10h12" stroke-width="1.5" stroke-linecap="round" />
    </svg>
  );
}

export function SidebarToggleIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" class="sidebar-toggle-icon">
      <rect x="2.75" y="3.25" width="14.5" height="13.5" rx="2.25" />
      <path d="M7.25 3.75v12.5" />
    </svg>
  );
}

function EditIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      class="bot-context-icon size-4 fill-none stroke-current"
    >
      <path d="m12.6 4.2 3.2 3.2-8.7 8.7-3.8.6.6-3.8 8.7-8.7Z" stroke-width="1.4" />
      <path d="m10.9 5.9 3.2 3.2" stroke-width="1.4" />
    </svg>
  );
}

function DeleteIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      class="bot-context-icon bot-context-danger-icon size-4 fill-none stroke-current"
    >
      <path
        d="M4.5 6.2h11M8 3.8h4M6.2 6.2l.7 9.3h6.2l.7-9.3M8.4 8.7v4.5M11.6 8.7v4.5"
        stroke-width="1.35"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  );
}

function UsageIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" class="account-menu-icon">
      <path d="M4.2 13.9a6.5 6.5 0 1 1 11.6 0" />
      <path d="m10 10 3.1-2.3" />
      <circle cx="10" cy="10" r="1" class="account-menu-icon-fill" />
    </svg>
  );
}

function UpdateIcon(props: { active: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      class="account-menu-icon"
      classList={{ "account-menu-icon-spinning": props.active }}
    >
      <path d="M15.4 6.8A6 6 0 1 0 16 10" />
      <path d="M15.4 3.8v3h-3" />
    </svg>
  );
}

function PermissionsIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" class="account-menu-icon">
      <path d="M10 2.9 15.5 5v4.6c0 3.6-2.2 6.3-5.5 7.5-3.3-1.2-5.5-3.9-5.5-7.5V5L10 2.9Z" />
      <path d="m7.6 9.9 1.5 1.5 3.3-3.4" />
    </svg>
  );
}

export function Sidebar(props: SidebarProps) {
  const [query, setQuery] = createSignal("");
  const [contextMenu, setContextMenu] = createSignal<BotContextMenu | null>(null);
  const [deleteTargetId, setDeleteTargetId] = createSignal<string | null>(null);
  const [deleting, setDeleting] = createSignal(false);
  const [deleteError, setDeleteError] = createSignal<string | null>(null);
  const [fadeAtTop, setFadeAtTop] = createSignal(false);
  const [fadeAtBottom, setFadeAtBottom] = createSignal(false);
  const [accountMenuOpen, setAccountMenuOpen] = createSignal(false);
  const [usageLoading, setUsageLoading] = createSignal(false);
  const [accountError, setAccountError] = createSignal<string | null>(null);
  let firstMenuItem: HTMLButtonElement | undefined;
  let botList: HTMLElement | undefined;
  const filteredBots = createMemo(() => {
    const normalizedQuery = query().trim().toLowerCase();
    return normalizedQuery
      ? props.bots.filter((bot) =>
          `${bot.name} ${bot.role} ${bot.preview}`.toLowerCase().includes(normalizedQuery),
        )
      : props.bots;
  });
  type ProjectView = "agents" | "queue" | "activity";
  const [projectViews, setProjectViews] = createSignal<Record<string, ProjectView>>({});
  const viewFor = (id: string): ProjectView => projectViews()[id] ?? "agents";
  function pendingForProject(id: string): string | number {
    const members = props.bots.filter((bot) => bot.projectId === id);
    if (members.some((bot) => !props.queues[bot.id])) return "…";
    return members.reduce(
      (count, bot) =>
        count +
        (props.queues[bot.id]?.deliveries.filter((item) => item.status === "queued").length ?? 0),
      0,
    );
  }
  function selectView(id: string, view: ProjectView) {
    setProjectViews((current) => ({ ...current, [id]: view }));
  }
  function tabKeys(event: KeyboardEvent, id: string) {
    const views: ProjectView[] = ["agents", "queue", "activity"];
    const current = views.indexOf(viewFor(id));
    const next =
      event.key === "ArrowRight"
        ? (current + 1) % 3
        : event.key === "ArrowLeft"
          ? (current + 2) % 3
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? 2
              : -1;
    if (next < 0) return;
    event.preventDefault();
    selectView(id, views[next] ?? "agents");
    (event.currentTarget as HTMLElement).parentElement
      ?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
      [next]?.focus();
  }
  const COLLAPSED_KEY = "alpha.collapsedProjects";
  const [collapsedProjects, setCollapsedProjects] = createSignal<string[]>(
    (() => {
      try {
        const stored = JSON.parse(window.localStorage.getItem(COLLAPSED_KEY) ?? "[]");
        return Array.isArray(stored) ? stored.filter((item) => typeof item === "string") : [];
      } catch {
        return [];
      }
    })(),
  );
  function toggleProject(key: string) {
    const next = collapsedProjects().includes(key)
      ? collapsedProjects().filter((item) => item !== key)
      : [...collapsedProjects(), key];
    setCollapsedProjects(next);
    try {
      window.localStorage.setItem(COLLAPSED_KEY, JSON.stringify(next));
    } catch {
      // Only a display preference.
    }
  }
  const [modeMenuProject, setModeMenuProject] = createSignal<string | null>(null);
  const [modeError, setModeError] = createSignal<string | null>(null);
  const [projectUsage, setProjectUsage] = createSignal<ProjectUsage | null>(null);
  const [budgetHour, setBudgetHour] = createSignal("");
  const [budgetDay, setBudgetDay] = createSignal("");
  const [budgetAgents, setBudgetAgents] = createSignal("");
  function openProjectMenu(project: ProjectSummary) {
    if (modeMenuProject() === project.id) {
      setModeMenuProject(null);
      return;
    }
    setModeMenuProject(project.id);
    setModeError(null);
    const budget = project.budget ?? DEFAULT_PROJECT_BUDGET;
    setBudgetHour(String(budget.turnsPerHour));
    setBudgetDay(String(budget.turnsPerDay));
    setBudgetAgents(String(budget.maxAgents ?? DEFAULT_PROJECT_BUDGET.maxAgents ?? 8));
    setProjectUsage(null);
    void window.openbot.agent
      .getProjectUsage(project.id)
      .then(setProjectUsage)
      .catch(() => setProjectUsage(null));
  }
  async function saveBudget(project: ProjectSummary) {
    setModeError(null);
    try {
      await window.openbot.agent.setProjectBudget({
        projectId: project.id,
        budget: {
          turnsPerHour: Number(budgetHour()),
          turnsPerDay: Number(budgetDay()),
          maxAgents: Number(budgetAgents()),
        },
      });
      setModeMenuProject(null);
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      setModeError(text.replace(/^Error invoking remote method '[^']+': (Error: )?/, ""));
    }
  }
  async function chooseAutonomy(project: ProjectSummary, autonomy: ProjectAutonomy) {
    setModeError(null);
    if (
      autonomy === "full-access" &&
      !window.confirm(
        t(
          "Full access lets this project's agents change any file, run any command and use the internet without asking. Turn it on?",
        ),
      )
    ) {
      return;
    }
    try {
      await window.openbot.agent.setProjectAutonomy({ projectId: project.id, autonomy });
      setModeMenuProject(null);
    } catch (error) {
      setModeError(error instanceof Error ? error.message : String(error));
    }
  }
  /** Agents grouped by project, each group ordered as its reporting hierarchy. */
  const sidebarSections = createMemo(() => {
    const bots = filteredBots();
    const searching = query().trim() !== "";
    const known = new Set(props.projects.map((project) => project.id));
    const sections = props.projects
      .map((project) => ({
        key: project.id,
        project: project as ProjectSummary | null,
        label: project.name,
        showHeader: true,
        rows: hierarchyRows(bots.filter((bot) => bot.projectId === project.id)),
      }))
      .filter((section) => !searching || section.rows.length > 0);
    const loose = bots.filter((bot) => !bot.projectId || !known.has(bot.projectId));
    if (loose.length > 0) {
      sections.push({
        key: "__no-project__",
        project: null,
        label: t("No project"),
        showHeader: props.projects.length > 0,
        rows: hierarchyRows(loose),
      });
    }
    return sections;
  });
  const accountEmail = createMemo(() => {
    const auth = props.agentStatus.auth;
    return auth.kind === "chatgpt" || auth.kind === "claude" ? auth.email : null;
  });
  const accountName = createMemo(() => accountEmail() ?? props.appInfo?.name ?? "Alpha Studio AI");
  const accountInitials = createMemo(() => {
    const localPart = accountEmail()?.split("@")[0] ?? props.appInfo?.name ?? "Alpha Studio AI";
    const parts = localPart.split(/[._\-\s]+/).filter(Boolean);
    return (
      parts.length > 1 ? `${parts[0]?.[0]}${parts[1]?.[0]}` : localPart.slice(0, 2)
    ).toUpperCase();
  });
  const weeklyUsage = createMemo(() => {
    const limit =
      props.accountUsage?.limits.find((candidate) => candidate.id === "codex") ??
      props.accountUsage?.limits[0];
    if (!limit) return null;
    return (
      [limit.primary, limit.secondary].find((window) => window?.windowDurationMins === 10_080) ??
      limit.secondary ??
      limit.primary
    );
  });
  const weeklyUsageRemaining = createMemo(() => {
    const usage = weeklyUsage();
    return usage ? Math.max(0, Math.round(100 - usage.usedPercent)) : null;
  });
  const deleteTarget = createMemo(() => props.bots.find((bot) => bot.id === deleteTargetId()));
  const updateAvailable = createMemo(() =>
    ["available", "downloading", "ready", "installing"].includes(props.updateStatus.phase),
  );
  const updateBusy = createMemo(() =>
    ["checking", "downloading", "installing"].includes(props.updateStatus.phase),
  );
  const updateLabel = createMemo(() => {
    switch (props.updateStatus.phase) {
      case "checking":
        return t("Checking for updates…");
      case "available":
        return t("Download update");
      case "downloading":
        return t("Downloading update…");
      case "ready":
        return t("Restart to update");
      case "installing":
        return t("Restarting…");
      case "up-to-date":
        return t("Check for updates");
      case "error":
        return t("Check for updates");
      default:
        return t("Check for updates");
    }
  });
  const updateDetail = createMemo(() => {
    const status = props.updateStatus;
    if (status.phase === "downloading" && status.progress !== null) {
      return `${Math.round(status.progress)}%`;
    }
    if (status.availableVersion) return `v${status.availableVersion}`;
    if (status.phase === "up-to-date") return t("Up to date");
    return status.currentVersion ? `v${status.currentVersion}` : "";
  });
  const popoverError = createMemo(
    () =>
      accountError() ?? (props.updateStatus.phase === "error" ? props.updateStatus.message : null),
  );

  function updateScrollFade() {
    if (!botList) return;
    const remaining = botList.scrollHeight - botList.scrollTop - botList.clientHeight;
    setFadeAtTop(botList.scrollTop > 2);
    setFadeAtBottom(remaining > 2);
  }

  createEffect(() => {
    filteredBots();
    requestAnimationFrame(updateScrollFade);
  });

  onMount(() => {
    const closeMenu = () => {
      setContextMenu(null);
      setAccountMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (deleteTargetId()) setDeleteTargetId(null);
      else if (accountMenuOpen()) setAccountMenuOpen(false);
      else closeMenu();
    };
    window.addEventListener("pointerdown", closeMenu);
    window.addEventListener("blur", closeMenu);
    window.addEventListener("resize", closeMenu);
    window.addEventListener("keydown", closeOnEscape);
    const resizeObserver = new ResizeObserver(updateScrollFade);
    if (botList) resizeObserver.observe(botList);
    requestAnimationFrame(updateScrollFade);
    onCleanup(() => {
      resizeObserver.disconnect();
      window.removeEventListener("pointerdown", closeMenu);
      window.removeEventListener("blur", closeMenu);
      window.removeEventListener("resize", closeMenu);
      window.removeEventListener("keydown", closeOnEscape);
    });
  });

  function openContextMenu(botId: string, x: number, y: number) {
    setDeleteError(null);
    setContextMenu({
      botId,
      x: Math.max(8, Math.min(x, window.innerWidth - 190)),
      y: Math.max(8, Math.min(y, window.innerHeight - 116)),
    });
    requestAnimationFrame(() => firstMenuItem?.focus());
  }

  async function confirmDelete() {
    const botId = deleteTargetId();
    if (!botId || deleting()) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await props.onDeleteBot(botId);
      setDeleteTargetId(null);
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : String(error));
    } finally {
      setDeleting(false);
    }
  }

  async function refreshUsage() {
    if (usageLoading() || props.agentStatus.phase !== "ready") return;
    setUsageLoading(true);
    setAccountError(null);
    try {
      await props.onRefreshUsage();
    } catch (error) {
      setAccountError(error instanceof Error ? error.message : t("Usage is unavailable."));
    } finally {
      setUsageLoading(false);
    }
  }

  function toggleAccountMenu() {
    const opening = !accountMenuOpen();
    setAccountMenuOpen(opening);
    setAccountError(null);
    if (opening) void refreshUsage();
  }

  function runUpdateAction() {
    setAccountError(null);
    void props
      .onUpdateAction()
      .catch((error) =>
        setAccountError(
          error instanceof Error ? error.message : t("Could not update Alpha Studio AI."),
        ),
      );
  }

  return (
    <aside id="bot-sidebar" aria-label={t("Bot navigation")} class="sidebar panel-edge">
      <div class="window-drag sidebar-topbar">
        <button
          type="button"
          class="sidebar-icon-button sidebar-toggle-button no-drag"
          onClick={props.onCollapse}
          aria-label={t("Hide sidebar")}
          aria-controls="bot-sidebar"
          aria-expanded="true"
          title={t("Hide sidebar")}
        >
          <SidebarToggleIcon />
        </button>
        <button
          type="button"
          class="sidebar-icon-button no-drag"
          onClick={props.onCreateProject}
          aria-label={t("New project")}
          title={t("New project")}
        >
          <FolderPlusIcon />
        </button>
        <button
          type="button"
          class="sidebar-icon-button sidebar-new-button no-drag"
          onClick={props.onCreateBot}
          aria-label={t("New agent")}
        >
          <PlusIcon />
        </button>
      </div>

      <div class="sidebar-search-wrap">
        <label class="search-field">
          <span class="sr-only">{t("Search chats")}</span>
          <SearchIcon />
          <input
            type="search"
            value={query()}
            onInput={(event) => setQuery(event.currentTarget.value)}
            placeholder={t("Search")}
            aria-label={t("Search chats")}
          />
        </label>
      </div>

      <nav
        ref={(element) => (botList = element)}
        aria-label={t("Bot list")}
        class="bot-list"
        classList={{
          "scroll-fade-top": fadeAtTop(),
          "scroll-fade-bottom": fadeAtBottom(),
        }}
        onScroll={() => updateScrollFade()}
      >
        <Show
          when={sidebarSections().length > 0}
          fallback={
            <p class="empty-search">{props.bots.length ? t("No matches") : t("No agents yet")}</p>
          }
        >
          <For each={sidebarSections()}>
            {(section) => (
              <section
                class="project-group"
                classList={{
                  "project-group-active": props.bots.some(
                    (bot) => bot.id === props.activeBotId && bot.projectId === section.key,
                  ),
                }}
                style={projectStyle(section.key)}
                aria-label={section.label}
              >
                <Show when={section.showHeader}>
                  <div class="project-header">
                    <button
                      type="button"
                      class="project-header-toggle"
                      aria-expanded={!collapsedProjects().includes(section.key)}
                      title={section.project?.folder}
                      onClick={() => toggleProject(section.key)}
                    >
                      <ChevronIcon open={!collapsedProjects().includes(section.key)} />
                      <span class="project-emblem" aria-hidden="true">
                        {section.label.slice(0, 2).toUpperCase()}
                      </span>
                      <strong>{section.label}</strong>
                      <span class="project-count">{section.rows.length}</span>
                    </button>
                    <Show when={section.project}>
                      {(project) => {
                        const current = () => project().autonomy ?? DEFAULT_PROJECT_AUTONOMY;
                        return (
                          <div class="project-mode-wrap">
                            <button
                              type="button"
                              class="project-mode"
                              classList={{ [`project-mode-${current()}`]: true }}
                              aria-haspopup="menu"
                              aria-expanded={modeMenuProject() === project().id}
                              aria-label={t("Mode of {name}: {mode}", {
                                name: project().name,
                                mode: t(AUTONOMY_LABELS[current()].title),
                              })}
                              onClick={() => openProjectMenu(project())}
                            >
                              {t(AUTONOMY_LABELS[current()].title)}
                            </button>
                            <Show when={modeMenuProject() === project().id}>
                              <div
                                class="project-mode-menu"
                                role="menu"
                                aria-label={t("Mode")}
                                onKeyDown={(event) => {
                                  if (event.key === "Escape") setModeMenuProject(null);
                                }}
                              >
                                <p class="project-mode-menu-title">{t("Mode")}</p>
                                <For each={PROJECT_AUTONOMY_MODES}>
                                  {(mode) => (
                                    <button
                                      type="button"
                                      role="menuitemradio"
                                      aria-checked={current() === mode}
                                      class="project-mode-option"
                                      classList={{
                                        "project-mode-option-danger": mode === "full-access",
                                      }}
                                      onClick={() => void chooseAutonomy(project(), mode)}
                                    >
                                      <span>
                                        <strong>{t(AUTONOMY_LABELS[mode].title)}</strong>
                                        <small>{t(AUTONOMY_LABELS[mode].description)}</small>
                                      </span>
                                      <Show when={current() === mode}>
                                        <span class="project-mode-check" aria-hidden="true">
                                          ✓
                                        </span>
                                      </Show>
                                    </button>
                                  )}
                                </For>
                                <div class="project-budget">
                                  <p class="project-mode-menu-title">{t("Budget")}</p>
                                  <Show when={projectUsage()}>
                                    {(usage) => (
                                      <p class="project-budget-usage">
                                        {t("{hour} turns in the last hour · {day} today", {
                                          hour: `${usage().turnsLastHour}/${usage().budget.turnsPerHour}`,
                                          day: `${usage().turnsLastDay}/${usage().budget.turnsPerDay}`,
                                        })}
                                      </p>
                                    )}
                                  </Show>
                                  <div class="project-budget-fields">
                                    <label>
                                      {t("Turns per hour")}
                                      <input
                                        type="number"
                                        min="1"
                                        max="1000"
                                        value={budgetHour()}
                                        onInput={(event) =>
                                          setBudgetHour(event.currentTarget.value)
                                        }
                                      />
                                    </label>
                                    <label>
                                      {t("Max agents")}
                                      <input
                                        type="number"
                                        min="1"
                                        max="50"
                                        value={budgetAgents()}
                                        onInput={(event) =>
                                          setBudgetAgents(event.currentTarget.value)
                                        }
                                      />
                                    </label>
                                    <label>
                                      {t("Turns per day")}
                                      <input
                                        type="number"
                                        min="1"
                                        max="10000"
                                        value={budgetDay()}
                                        onInput={(event) => setBudgetDay(event.currentTarget.value)}
                                      />
                                    </label>
                                  </div>
                                  <button
                                    type="button"
                                    class="project-budget-save"
                                    onClick={() => void saveBudget(project())}
                                  >
                                    {t("Save budget")}
                                  </button>
                                </div>
                                <Show when={modeError()}>
                                  {(message) => <p class="project-mode-error">{message()}</p>}
                                </Show>
                              </div>
                            </Show>
                          </div>
                        );
                      }}
                    </Show>
                    <Show when={section.project}>
                      {(project) => (
                        <button
                          type="button"
                          class="project-add-agent"
                          aria-label={t("Add agent to {name}", { name: section.label })}
                          title={t("Add agent to {name}", { name: section.label })}
                          onClick={() => props.onAddProjectAgent(project().id)}
                        >
                          + <span class="project-add-label">{t("Add agent")}</span>
                        </button>
                      )}
                    </Show>
                    <Show when={section.project}>
                      <button
                        type="button"
                        class="project-delete"
                        aria-label={t("Delete project {name}", { name: section.label })}
                        title={t("Delete project {name}", { name: section.label })}
                        onClick={() => {
                          if (section.project) void props.onDeleteProject(section.project.id);
                        }}
                      >
                        ×
                      </button>
                    </Show>
                  </div>
                </Show>
                <Show when={section.project && !collapsedProjects().includes(section.key)}>
                  <div
                    class="project-tabs"
                    role="tablist"
                    aria-label={t("Views of {name}", { name: section.label })}
                  >
                    <For
                      each={[
                        { id: "agents" as const, label: "Agents" },
                        { id: "queue" as const, label: "Queue" },
                        { id: "activity" as const, label: "Activity" },
                      ]}
                    >
                      {(tab) => (
                        <button
                          type="button"
                          role="tab"
                          id={`project-tab-${section.key}-${tab.id}`}
                          aria-controls={`project-panel-${section.key}-${tab.id}`}
                          aria-selected={viewFor(section.key) === tab.id}
                          tabIndex={viewFor(section.key) === tab.id ? 0 : -1}
                          onClick={() => selectView(section.key, tab.id)}
                          onKeyDown={(event) => tabKeys(event, section.key)}
                        >
                          {t(tab.label)}
                          <Show when={tab.id === "queue"}>
                            <span aria-hidden="true">{pendingForProject(section.key)}</span>
                          </Show>
                        </button>
                      )}
                    </For>
                  </div>
                  <Show when={viewFor(section.key) === "queue"}>
                    <div
                      role="tabpanel"
                      id={`project-panel-${section.key}-queue`}
                      aria-labelledby={`project-tab-${section.key}-queue`}
                    >
                      <ProjectQueue
                        projectId={section.key}
                        embedded
                        open={true}
                        onOpenChange={() => undefined}
                        name={section.label}
                        bots={props.bots.filter((bot) => bot.projectId === section.key)}
                        allBots={props.bots}
                        queues={props.queues}
                        errors={props.queueErrors}
                        onRefresh={props.onRefreshQueue}
                        onSelectAgent={props.onSelectBot}
                        onCancel={props.onCancelQueuedMessage}
                        onResume={props.onResumeQueue}
                      />
                    </div>
                  </Show>
                  <Show when={viewFor(section.key) === "activity"}>
                    <div
                      role="tabpanel"
                      id={`project-panel-${section.key}-activity`}
                      aria-labelledby={`project-tab-${section.key}-activity`}
                    >
                      <ProjectActivity
                        projectId={section.key}
                        bots={props.bots.filter((bot) => bot.projectId === section.key)}
                        queues={props.queues}
                        attentionBotIds={props.attentionBotIds}
                        workingBotIds={Object.entries(props.agentStates)
                          .filter(([, state]) => state.kind === "working")
                          .map(([id]) => id)}
                        onSelect={props.onSelectBot}
                      />
                    </div>
                  </Show>
                </Show>
                <Show
                  when={
                    !collapsedProjects().includes(section.key) &&
                    (!section.project || viewFor(section.key) === "agents")
                  }
                >
                  <section
                    class="project-agent-list"
                    role={section.project ? "tabpanel" : undefined}
                    id={section.project ? `project-panel-${section.key}-agents` : undefined}
                    aria-labelledby={
                      section.project ? `project-tab-${section.key}-agents` : undefined
                    }
                  >
                    <For each={section.rows}>
                      {({ bot, depth }) => (
                        <button
                          type="button"
                          class="bot-row"
                          style={{ "--tree-depth": String(depth) }}
                          classList={{
                            "bot-row-child": depth > 0,
                            "bot-row-active": props.activeBotId === bot.id,
                            "bot-row-menu-open": contextMenu()?.botId === bot.id,
                          }}
                          aria-pressed={props.activeBotId === bot.id}
                          onClick={() => props.onSelectBot(bot.id)}
                          onContextMenu={(event) => {
                            event.preventDefault();
                            openContextMenu(bot.id, event.clientX, event.clientY);
                          }}
                          onKeyDown={(event) => {
                            if (
                              event.key !== "ContextMenu" &&
                              !(event.shiftKey && event.key === "F10")
                            ) {
                              return;
                            }
                            event.preventDefault();
                            const bounds = event.currentTarget.getBoundingClientRect();
                            openContextMenu(bot.id, bounds.left + 28, bounds.top + 32);
                          }}
                        >
                          <span class="bot-row-avatar">
                            <AgentAvatar
                              bot={bot}
                              class={
                                props.agentStates[bot.id]?.kind === "working"
                                  ? "bot-avatar-working"
                                  : props.agentStates[bot.id]?.kind === "responded"
                                    ? "bot-avatar-responded"
                                    : ""
                              }
                            />
                            <Show when={props.agentStates[bot.id]}>
                              {(state) => <SidebarAgentIndicator state={state()} />}
                            </Show>
                          </span>
                          <span class="bot-row-copy">
                            <span class="bot-row-heading">
                              <strong>{bot.name}</strong>
                              <span>{bot.time}</span>
                            </span>
                            <span class="bot-row-preview">{bot.preview}</span>
                          </span>
                          <Show when={props.agentStates[bot.id]}>
                            {(state) => (
                              <span class="sr-only">{sidebarAgentStateLabel(state())}</span>
                            )}
                          </Show>
                        </button>
                      )}
                    </For>
                  </section>
                </Show>
              </section>
            )}
          </For>
        </Show>
      </nav>

      <div class="sidebar-account">
        <Show when={accountMenuOpen()}>
          <div
            class="account-popover"
            role="menu"
            aria-label={t("Account menu")}
            onPointerDown={(event) => event.stopPropagation()}
          >
            <Show when={props.updateStatus.phase !== "unsupported"}>
              <button
                type="button"
                role="menuitem"
                class="account-menu-row account-update-row"
                onClick={runUpdateAction}
                disabled={updateBusy()}
              >
                <UpdateIcon active={updateBusy()} />
                <span>{updateLabel()}</span>
                <small>{updateDetail()}</small>
              </button>
              <div class="account-menu-separator" />
            </Show>
            <button
              type="button"
              role="menuitem"
              class="account-menu-row"
              onClick={() => void refreshUsage()}
              disabled={usageLoading() || props.agentStatus.phase !== "ready"}
            >
              <UsageIcon />
              <span>{usageLoading() ? t("Updating usage…") : t("Weekly usage")}</span>
              <small>{weeklyUsageRemaining() === null ? "—" : `${weeklyUsageRemaining()}%`}</small>
            </button>
            <div class="account-menu-separator" />
            <button
              type="button"
              role="menuitem"
              class="account-menu-row"
              onClick={() => {
                setAccountMenuOpen(false);
                props.onOpenPermissions();
              }}
            >
              <PermissionsIcon />
              <span>{t("Providers & permissions")}</span>
            </button>
            <Show when={popoverError()}>
              {(message) => <p class="account-popover-error">{message()}</p>}
            </Show>
          </div>
        </Show>

        <button
          type="button"
          class="sidebar-footer"
          aria-label={t("Open account menu")}
          aria-expanded={accountMenuOpen()}
          onClick={toggleAccountMenu}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <span class="profile-dot">{accountInitials()}</span>
          <span class="profile-copy">
            <strong>{accountName()}</strong>
            <Show when={props.appInfo}>
              {(info) => (
                <span class="sr-only" data-testid="app-version">
                  Version {info().version} · {info().platform}
                </span>
              )}
            </Show>
          </span>
          <Show when={updateAvailable()}>
            <span class="sidebar-update-pill">{t("Update")}</span>
            <span class="sr-only">{t("Update available")}</span>
          </Show>
        </button>
      </div>

      <Show when={contextMenu()}>
        {(menu) => (
          <Portal>
            <div
              class="bot-context-menu"
              role="menu"
              aria-label={t("Agent actions")}
              style={{ left: `${menu().x}px`, top: `${menu().y}px` }}
              onPointerDown={(event) => event.stopPropagation()}
            >
              <button
                ref={(element) => (firstMenuItem = element)}
                type="button"
                role="menuitem"
                onClick={() => {
                  const botId = menu().botId;
                  setContextMenu(null);
                  props.onEditBot(botId);
                }}
              >
                <EditIcon />
                <span>{t("Edit agent")}</span>
              </button>
              <div class="bot-context-separator" />
              <button
                type="button"
                role="menuitem"
                class="bot-context-danger"
                onClick={() => {
                  const botId = menu().botId;
                  setContextMenu(null);
                  setDeleteTargetId(botId);
                }}
              >
                <DeleteIcon />
                <span>{t("Delete agent")}</span>
              </button>
            </div>
          </Portal>
        )}
      </Show>

      <Show when={deleteTarget()}>
        {(bot) => (
          <Portal>
            <div
              class="bot-delete-backdrop"
              role="presentation"
              onPointerDown={(event) => {
                if (event.currentTarget === event.target && !deleting()) setDeleteTargetId(null);
              }}
            >
              <section
                class="bot-delete-dialog"
                role="alertdialog"
                aria-modal="true"
                aria-labelledby="bot-delete-title"
                aria-describedby="bot-delete-description"
              >
                <AgentAvatar
                  bot={bot()}
                  style={{ width: "44px", height: "44px", "margin-bottom": "15px" }}
                />
                <h2 id="bot-delete-title">Delete {bot().name}?</h2>
                <p id="bot-delete-description">
                  This removes the agent, its message queue, and managed files used only by that
                  conversation. Its workspace and CLI history stay on your Mac.
                </p>
                <Show when={deleteError()}>
                  {(message) => <p class="bot-delete-error">{message()}</p>}
                </Show>
                <div class="bot-delete-actions">
                  <button
                    type="button"
                    disabled={deleting()}
                    onClick={() => setDeleteTargetId(null)}
                  >
                    {t("Cancel")}
                  </button>
                  <button
                    type="button"
                    class="bot-delete-confirm"
                    disabled={deleting()}
                    onClick={() => void confirmDelete()}
                  >
                    {deleting() ? t("Deleting…") : t("Delete")}
                  </button>
                </div>
              </section>
            </div>
          </Portal>
        )}
      </Show>
    </aside>
  );
}
