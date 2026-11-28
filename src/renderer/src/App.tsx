import { batch, createEffect, createMemo, createSignal, onCleanup, onMount, Show } from "solid-js";
import { createMutable } from "solid-js/store";
import type {
  AccountUsage,
  AgentEvent,
  AgentModelId,
  AgentModelOption,
  AgentProviderId,
  AgentReasoningEffort,
  AgentStatus,
  AppInfo,
  AppSetupState,
  BotSummary,
  BrowserControlState,
  BrowserTab,
  ConversationMessage,
  ConversationSnapshot,
  CreateBotInput,
  ProjectSummary,
  QueueSnapshot,
  UpdateBotInput,
  UpdateStatus,
} from "../../shared/ipc";
import { isAgentProviderReady } from "../../shared/ipc";
import { Conversation } from "./components/Conversation";
import { CreateAgentDialog } from "./components/CreateAgentDialog";
import { DeleteConfirmDialog } from "./components/DeleteConfirmDialog";
import { InitialSetup } from "./components/InitialSetup";
import { MobileAccess } from "./components/MobileAccess";
import { NewProjectDialog } from "./components/NewProjectDialog";
import { PanelResizer, readPanelWidth, savePanelWidth } from "./components/PanelResizer";
import { DemoCaptureBar } from "./components/ProjectTools";
import { Sidebar, type SidebarAgentState } from "./components/Sidebar";
import { accentForAvatarColor, accentForBot, type BotMessage, type BotProfile } from "./data";
import { t } from "./i18n";

const FALLBACK_STATUS: AgentStatus = {
  phase: "starting",
  cliVersion: null,
  auth: { kind: "unknown" },
  providers: [
    { id: "codex", state: "not-started", version: null, message: null },
    { id: "claude", state: "not-started", version: null, message: null },
    { id: "opencode", state: "not-started", version: null, message: null },
  ],
  capabilities: { chat: "unavailable", browser: "unavailable", computerUse: "unavailable" },
  message: "Starting local agent CLIs…",
  fullAccess: true,
};

const FALLBACK_UPDATE_STATUS: UpdateStatus = {
  phase: "unsupported",
  currentVersion: "",
  availableVersion: null,
  progress: null,
  checkedAt: null,
  message: null,
};

type PromptEvent = Extract<AgentEvent, { type: "prompt" }>;

const LEFT_PANEL_STORAGE_KEY = "openbot:left-panel-width";
const LEFT_PANEL_COLLAPSED_STORAGE_KEY = "openbot:left-panel-collapsed";
const LEFT_PANEL_DEFAULT = 275;
const LEFT_PANEL_MIN = 220;
const LEFT_PANEL_MAX = 360;

const ONBOARDING_PROFILES: Record<
  string,
  { role: string; description: string; firstMessage: string }
> = {
  "Work & projects": {
    role: "Work & projects",
    description:
      "Helps plan, organize, and execute ongoing work and projects while keeping priorities, next steps, and deliverables clear.",
    firstMessage:
      "Focus on my work and projects. Help me plan, organize, and execute them proactively.",
  },
  "Research & writing": {
    role: "Research & writing",
    description:
      "Researches topics, synthesizes reliable sources, and helps draft, edit, and refine clear writing.",
    firstMessage:
      "Focus on research and writing. Help me investigate topics and turn the findings into clear, useful writing.",
  },
  "Sales & outreach": {
    role: "Sales & outreach",
    description:
      "Supports prospect research, sales preparation, personalized outreach, and organized follow-up work.",
    firstMessage:
      "Focus on sales and outreach. Help me research prospects, prepare personalized outreach, and manage follow-ups.",
  },
};

export function App() {
  const [botList, setBotList] = createSignal<BotProfile[]>([]);
  const [modelOptions, setModelOptions] = createSignal<AgentModelOption[]>([]);
  const [activeBotId, setActiveBotId] = createSignal("");
  const [projects, setProjects] = createSignal<ProjectSummary[]>([]);
  const [deleteTarget, setDeleteTarget] = createSignal<
    | { kind: "project"; id: string; name: string; count: number }
    | { kind: "message"; botId: string; id: string; preview: string }
    | null
  >(null);
  const deletedMessageIds = new Map<string, Set<string>>();
  const [projectDialogOpen, setProjectDialogOpen] = createSignal(false);
  const [liveMessages, setLiveMessages] = createSignal<Record<string, BotMessage[]>>({});
  const [uiErrors, setUiErrors] = createSignal<Record<string, BotMessage[]>>({});
  const [conversationLoaded, setConversationLoaded] = createSignal<Record<string, boolean>>({});
  const [conversationRevisions, setConversationRevisions] = createSignal<Record<string, number>>(
    {},
  );
  const [activeTurns, setActiveTurns] = createSignal<Record<string, string | null>>({});
  const [unreadReplies, setUnreadReplies] = createSignal<Record<string, number>>({});
  const [recentReplies, setRecentReplies] = createSignal<Record<string, boolean>>({});
  const [queues, setQueues] = createSignal<Record<string, QueueSnapshot>>({});
  const [queueErrors, setQueueErrors] = createSignal<Record<string, string>>({});
  const queueRequests = new Map<string, Promise<void>>();
  const queueVersions = new Map<string, number>();
  const requestedQueues = new Set<string>();
  function refreshQueue(botId: string): Promise<void> {
    const existing = queueRequests.get(botId);
    if (existing) return existing;
    requestedQueues.add(botId);
    const version = queueVersions.get(botId) ?? 0;
    setQueueErrors((current) => ({ ...current, [botId]: "" }));
    const request = window.openbot.agent
      .listQueue(botId)
      .then((snapshot) => {
        if ((queueVersions.get(botId) ?? 0) === version) {
          setQueues((current) => ({ ...current, [botId]: snapshot }));
        }
      })
      .catch(() => {
        if ((queueVersions.get(botId) ?? 0) === version)
          setQueueErrors((current) => ({ ...current, [botId]: t("Could not load queue") }));
      })
      .finally(() => queueRequests.delete(botId));
    queueRequests.set(botId, request);
    return request;
  }
  const [browserTabs, setBrowserTabs] = createSignal<BrowserTab[]>([]);
  const [activeBrowserTabId, setActiveBrowserTabId] = createSignal<string | null>(null);
  const [browserControlState, setBrowserControlState] = createSignal<BrowserControlState>({
    sessions: [],
  });
  const [agentPickerOpen, setAgentPickerOpen] = createSignal(false);
  const [creatingAgent, setCreatingAgent] = createSignal(false);
  const [agentCreationOpen, setAgentCreationOpen] = createSignal(false);
  const [creationProjectId, setCreationProjectId] = createSignal<string | null>(null);
  function openAgentCreation(projectId: string | null) {
    setCreationProjectId(projectId);
    setAgentCreationOpen(true);
  }
  const [settingsRequest, setSettingsRequest] = createSignal<{
    botId: string;
    nonce: number;
  } | null>(null);
  const [onboardingRequest, setOnboardingRequest] = createSignal<{
    botId: string;
    nonce: number;
  } | null>(null);
  const [pendingPrompts, setPendingPrompts] = createSignal<Record<string, PromptEvent | undefined>>(
    {},
  );
  const [appInfo, setAppInfo] = createSignal<AppInfo | null>(null);
  const [agentStatus, setAgentStatus] = createSignal<AgentStatus>(FALLBACK_STATUS);
  const [accountUsage, setAccountUsage] = createSignal<AccountUsage | null>(null);
  const [updateStatus, setUpdateStatus] = createSignal<UpdateStatus>(FALLBACK_UPDATE_STATUS);
  const [leftPanelWidth, setLeftPanelWidth] = createSignal(
    readPanelWidth(LEFT_PANEL_STORAGE_KEY, LEFT_PANEL_DEFAULT, LEFT_PANEL_MIN, LEFT_PANEL_MAX),
  );
  const [leftPanelCollapsed, setLeftPanelCollapsed] = createSignal(
    window.localStorage.getItem(LEFT_PANEL_COLLAPSED_STORAGE_KEY) === "true",
  );
  const [setupState, setSetupState] = createSignal<AppSetupState | null>(null);
  const [setupLoaded, setSetupLoaded] = createSignal(false);
  const [permissionsOpen, setPermissionsOpen] = createSignal(false);
  const pendingConversationSnapshots = new Map<string, ConversationSnapshot>();
  const recentReplyTimers = new Map<string, ReturnType<typeof setTimeout>>();
  let conversationFrame: number | undefined;

  const activeBot = createMemo(
    () => botList().find((bot) => bot.id === activeBotId()) ?? botList()[0],
  );
  const activeMessages = createMemo(() => {
    const bot = activeBot();
    return bot ? [...(liveMessages()[bot.id] ?? []), ...(uiErrors()[bot.id] ?? [])] : [];
  });

  onMount(() => {
    const unsubscribe = window.openbot.agent.onEvent(handleAgentEvent);
    const unsubscribeUpdate = window.openbot.update.onEvent(setUpdateStatus);
    onCleanup(() => {
      unsubscribe();
      unsubscribeUpdate();
      if (conversationFrame !== undefined) cancelAnimationFrame(conversationFrame);
      for (const timer of recentReplyTimers.values()) clearTimeout(timer);
      recentReplyTimers.clear();
    });
    void window.openbot.update
      .getStatus()
      .then(setUpdateStatus)
      .catch(() => undefined);
    void window.openbot
      .getSetupState()
      .then(setSetupState)
      .finally(() => setSetupLoaded(true));

    void Promise.all([
      window.openbot
        .getAppInfo()
        .then(setAppInfo)
        .catch(() =>
          setAppInfo({ name: "Alpha Studio AI", version: "unavailable", platform: "darwin" }),
        ),
      window.openbot.agent
        .getStatus()
        .then(setAgentStatus)
        .catch(() => undefined),
      window.openbot.agent
        .listModels()
        .then(setModelOptions)
        .catch(() => undefined),
      window.openbot.agent
        .listProjects()
        .then(setProjects)
        .catch(() => undefined),
      window.openbot.agent
        .listBots()
        .then(applyStoredBots)
        .catch((error) => {
          setAgentStatus((current) => ({ ...current, message: String(error) }));
        }),
    ]);
    void window.openbot.browser
      .listTabs()
      .then((tabs) => {
        setBrowserTabs(tabs);
        setActiveBrowserTabId((current) => current ?? tabs[0]?.id ?? null);
      })
      .catch(() => undefined);
    void window.openbot.browser
      .getControlState()
      .then(setBrowserControlState)
      .catch(() => undefined);
  });

  const providerReadyForHistory = createMemo(() => {
    const bot = activeBot();
    return bot ? isAgentProviderReady(agentStatus(), bot.model) : false;
  });

  createEffect(() => {
    const botId = activeBotId();
    providerReadyForHistory();
    if (!botId) return;
    void Promise.all([window.openbot.agent.readConversation(botId), refreshQueue(botId)])
      .then(([snapshot]) => {
        scheduleConversation(snapshot);
      })
      .catch((error) => {
        batch(() => {
          setConversationLoaded((current) => ({ ...current, [botId]: true }));
          appendUiError(botId, error, "Load failed");
        });
      });
  });

  function handleAgentEvent(event: AgentEvent) {
    switch (event.type) {
      case "status":
        setAgentStatus(event.status);
        if (event.status.phase === "ready") {
          void window.openbot.agent
            .listModels()
            .then(setModelOptions)
            .catch(() => undefined);
        }
        return;
      case "usage-changed":
        setAccountUsage(event.usage);
        return;
      case "bots-changed":
        applyStoredBots(event.bots);
        return;
      case "projects-changed":
        setProjects(event.projects);
        return;
      case "conversation":
        scheduleConversation(event.snapshot);
        return;
      case "conversation-delta":
        applyConversationDelta(event);
        return;
      case "queue-changed":
        queueVersions.set(event.snapshot.botId, (queueVersions.get(event.snapshot.botId) ?? 0) + 1);
        setQueueErrors((current) => ({ ...current, [event.snapshot.botId]: "" }));
        setQueues((current) => ({ ...current, [event.snapshot.botId]: event.snapshot }));
        return;
      case "browser-changed":
        setBrowserTabs(event.tabs);
        setActiveBrowserTabId(event.activeTabId);
        return;
      case "browser-control-changed":
        setBrowserControlState(event.state);
        return;
      case "turn-started":
        clearRecentReply(event.botId);
        setActiveTurns((current) => ({ ...current, [event.botId]: event.turnId }));
        return;
      case "turn-completed":
        setActiveTurns((current) => ({ ...current, [event.botId]: null }));
        if (event.status === "completed") markReplyCompleted(event.botId);
        return;
      case "prompt":
        setPendingPrompts((current) => ({ ...current, [event.botId]: event }));
        return;
      case "error":
        if (event.botId) appendUiError(event.botId, event.message, "Error");
    }
  }

  function applyStoredBots(storedBots: BotSummary[]) {
    let profiles: BotProfile[] = [];
    setBotList((current) => {
      const currentById = new Map(current.map((bot) => [bot.id, bot]));
      profiles = storedBots.map((stored) => {
        const next = toBotProfile(stored);
        const existing = currentById.get(next.id);
        if (!existing) return createMutable(next);
        Object.assign(existing, next);
        return existing;
      });
      return profiles;
    });
    setActiveBotId((current) =>
      profiles.some((bot) => bot.id === current) ? current : (profiles[0]?.id ?? ""),
    );
    for (const profile of profiles) {
      if (profile.projectId && !requestedQueues.has(profile.id)) void refreshQueue(profile.id);
    }
    if (profiles.length === 0) setAgentPickerOpen(true);
  }

  function scheduleConversation(snapshot: ConversationSnapshot) {
    const botId = snapshot.botId;
    const appliedRevision = conversationRevisions()[botId] ?? -1;
    const pendingRevision = pendingConversationSnapshots.get(botId)?.revision ?? -1;
    if (snapshot.revision < Math.max(appliedRevision, pendingRevision)) return;
    pendingConversationSnapshots.set(botId, snapshot);
    if (conversationFrame !== undefined) return;
    conversationFrame = requestAnimationFrame(() => {
      conversationFrame = undefined;
      const snapshots = [...pendingConversationSnapshots.values()];
      pendingConversationSnapshots.clear();
      batch(() => {
        for (const pending of snapshots) applyConversation(pending);
      });
    });
  }

  function applyConversationDelta(event: Extract<AgentEvent, { type: "conversation-delta" }>) {
    if (deletedMessageIds.get(event.botId)?.has(event.messageId)) return;
    if (event.revision <= (conversationRevisions()[event.botId] ?? -1)) return;
    pendingConversationSnapshots.delete(event.botId);
    setConversationRevisions((current) => ({ ...current, [event.botId]: event.revision }));

    const existing = liveMessages()[event.botId]?.find((message) => message.id === event.messageId);
    if (existing) {
      existing.body += event.delta;
      existing.streaming = true;
    } else {
      const message = createMutable<BotMessage>({
        id: event.messageId,
        turnId: event.turnId,
        author: "bot",
        body: event.delta,
        time: formatTime(event.createdAt),
        streaming: true,
        animate: conversationLoaded()[event.botId] === true,
        kind: "text",
      });
      setLiveMessages((current) => ({
        ...current,
        [event.botId]: [...(current[event.botId] ?? []), message],
      }));
    }
    setConversationLoaded((current) => ({ ...current, [event.botId]: true }));
  }

  function applyConversation(snapshot: ConversationSnapshot) {
    const botId = snapshot.botId;
    if (snapshot.revision < (conversationRevisions()[botId] ?? -1)) return;
    if (snapshot.deletedMessageIds)
      deletedMessageIds.set(botId, new Set(snapshot.deletedMessageIds));
    const initialLoad = conversationLoaded()[botId] !== true;
    setConversationRevisions((current) => ({ ...current, [botId]: snapshot.revision }));
    setLiveMessages((current) => {
      const previous = current[botId] ?? [];
      const previousById = new Map(previous.map((message) => [message.id, message]));
      const mappedMessages = retainThinkingMessages(
        previous,
        toBotMessages(snapshot.messages),
      ).filter((message) => !deletedMessageIds.get(botId)?.has(message.id));
      const next = mappedMessages.map((mapped) => {
        const existing = previousById.get(mapped.id);
        if (!existing) return createMutable({ ...mapped, animate: !initialLoad });
        if (!botMessagesEqual(existing, mapped)) Object.assign(existing, mapped);
        return existing;
      });
      if (
        previous.length === next.length &&
        previous.every((message, index) => message === next[index])
      ) {
        return current;
      }
      return { ...current, [botId]: next };
    });
    setConversationLoaded((current) => ({ ...current, [botId]: true }));
    setActiveTurns((current) => ({ ...current, [botId]: snapshot.activeTurnId }));
  }

  async function createAgent(input: CreateBotInput) {
    if (creatingAgent()) return;
    setCreatingAgent(true);
    try {
      const stored = await window.openbot.agent.createBot(input);
      const newAgent = createMutable(toBotProfile(stored));
      setBotList((current) => [newAgent, ...current.filter((item) => item.id !== newAgent.id)]);
      setLiveMessages((current) => ({ ...current, [newAgent.id]: [] }));
      setConversationLoaded((current) => ({ ...current, [newAgent.id]: true }));
      setAgentPickerOpen(false);
      setActiveBotId(newAgent.id);
      setAgentCreationOpen(false);
      if (!stored.profileConfigured)
        setOnboardingRequest({ botId: newAgent.id, nonce: Date.now() });
    } finally {
      setCreatingAgent(false);
    }
  }

  function selectBot(botId: string) {
    setAgentPickerOpen(false);
    clearReplyIndicators(botId);
    setActiveBotId(botId);
  }

  function markReplyCompleted(botId: string) {
    if (activeBotId() !== botId) {
      setUnreadReplies((current) => ({
        ...current,
        [botId]: Math.min(99, (current[botId] ?? 0) + 1),
      }));
      return;
    }
    clearRecentReply(botId);
    setRecentReplies((current) => ({ ...current, [botId]: true }));
    recentReplyTimers.set(
      botId,
      setTimeout(() => {
        recentReplyTimers.delete(botId);
        setRecentReplies((current) => ({ ...current, [botId]: false }));
      }, 4000),
    );
  }

  function clearRecentReply(botId: string) {
    const timer = recentReplyTimers.get(botId);
    if (timer) clearTimeout(timer);
    recentReplyTimers.delete(botId);
    setRecentReplies((current) => (current[botId] ? { ...current, [botId]: false } : current));
  }

  function clearReplyIndicators(botId: string) {
    clearRecentReply(botId);
    setUnreadReplies((current) => (current[botId] ? { ...current, [botId]: 0 } : current));
  }

  function activateBrowserTab(tabId: string) {
    void window.openbot.browser.activate(tabId);
  }

  function closeBrowserTab(tabId: string) {
    void window.openbot.browser.close(tabId);
  }

  async function updateBot(botId: string, updates: Omit<UpdateBotInput, "botId">) {
    try {
      const stored = await window.openbot.agent.updateBot({ botId, ...updates });
      const existing = botList().find((bot) => bot.id === botId);
      if (existing) Object.assign(existing, toBotProfile(stored));
      else setBotList((current) => [...current, createMutable(toBotProfile(stored))]);
    } catch (error) {
      appendUiError(botId, error, "Settings failed");
      throw error;
    }
  }

  function editBot(botId: string) {
    selectBot(botId);
    setSettingsRequest({ botId, nonce: Date.now() });
  }

  function forgetBotUi(botId: string) {
    pendingConversationSnapshots.delete(botId);
    deletedMessageIds.delete(botId);
    queueVersions.set(botId, (queueVersions.get(botId) ?? 0) + 1);
    requestedQueues.delete(botId);
    const remaining = botList().filter((bot) => bot.id !== botId);
    setBotList(remaining);
    setActiveBotId((current) => (current === botId ? (remaining[0]?.id ?? "") : current));
    setSettingsRequest((current) => (current?.botId === botId ? null : current));
    setLiveMessages((current) => withoutBot(current, botId));
    setUiErrors((current) => withoutBot(current, botId));
    setConversationLoaded((current) => withoutBot(current, botId));
    setConversationRevisions((current) => withoutBot(current, botId));
    setActiveTurns((current) => withoutBot(current, botId));
    setUnreadReplies((current) => withoutBot(current, botId));
    setRecentReplies((current) => withoutBot(current, botId));
    setQueues((current) => withoutBot(current, botId));
    setPendingPrompts((current) => withoutBot(current, botId));
    const replyTimer = recentReplyTimers.get(botId);
    if (replyTimer) clearTimeout(replyTimer);
    recentReplyTimers.delete(botId);
    if (!botList().length) setAgentPickerOpen(true);
  }
  async function deleteBot(botId: string) {
    try {
      await window.openbot.agent.deleteBot(botId);
      forgetBotUi(botId);
    } catch (error) {
      appendUiError(botId, error, "Delete failed");
      throw error;
    }
  }
  async function confirmDeleteTarget() {
    const target = deleteTarget();
    if (!target) return;
    if (target.kind === "project") {
      const ids = botList()
        .filter((bot) => bot.projectId === target.id)
        .map((bot) => bot.id);
      await window.openbot.agent.deleteProject(target.id);
      for (const id of ids) forgetBotUi(id);
      setProjects((items) => items.filter((item) => item.id !== target.id));
    } else {
      if (uiErrors()[target.botId]?.some((message) => message.id === target.id))
        setUiErrors((items) => ({
          ...items,
          [target.botId]: items[target.botId].filter((message) => message.id !== target.id),
        }));
      else
        applyConversation(
          await window.openbot.agent.deleteMessage({ botId: target.botId, messageId: target.id }),
        );
      await refreshQueue(target.botId);
    }
  }

  async function sendMessage(
    body: string,
    attachmentDraftIds: string[],
    replyToMessageId: string | null,
  ): Promise<boolean> {
    const bot = activeBot();
    if (!bot || (!body.trim() && attachmentDraftIds.length === 0)) return false;
    return sendMessageToBot(bot.id, body, attachmentDraftIds, replyToMessageId);
  }

  async function sendMessageToBot(
    botId: string,
    body: string,
    attachmentDraftIds: string[],
    replyToMessageId: string | null = null,
  ): Promise<boolean> {
    try {
      await window.openbot.agent.sendMessage({
        botId,
        text: body.trim(),
        attachmentDraftIds,
        ...(replyToMessageId ? { replyToMessageId } : {}),
      });
      setUiErrors((current) => ({ ...current, [botId]: [] }));
      return true;
    } catch (error) {
      appendUiError(botId, error, "Send failed");
      return false;
    }
  }

  async function completeOnboarding(
    answer: string,
    model: AgentModelId,
    reasoningEffort: AgentReasoningEffort,
  ): Promise<boolean> {
    const bot = activeBot();
    const topic = answer.trim();
    if (!bot || !topic) return false;
    const predefined = ONBOARDING_PROFILES[topic];
    const profile = predefined ?? {
      role: topic.length <= 60 ? topic : t("Custom focus"),
      description: `Primary focus: ${topic.slice(0, 1_900)}.`,
      firstMessage: `My main focus for you is: ${topic}. Treat this as your ongoing specialty.`,
    };
    try {
      await updateBot(bot.id, {
        role: profile.role,
        description: profile.description,
        model,
        reasoningEffort,
      });
    } catch {
      return false;
    }
    return sendMessageToBot(bot.id, profile.firstMessage, []);
  }

  async function answerPrompt(answers: Record<string, string[]>): Promise<boolean> {
    const bot = activeBot();
    const prompt = bot ? pendingPrompts()[bot.id] : undefined;
    if (!bot || !prompt) return false;
    try {
      await window.openbot.agent.respondToPrompt({ requestId: prompt.requestId, answers });
      setPendingPrompts((current) => ({ ...current, [bot.id]: undefined }));
      return true;
    } catch (error) {
      appendUiError(bot.id, error, "Answer failed");
      return false;
    }
  }

  function cancelQueuedMessage(deliveryId: string, botId = activeBot()?.id) {
    const bot = botList().find((item) => item.id === botId);
    if (!bot) return;
    void window.openbot.agent
      .cancelQueuedMessage({ botId: bot.id, deliveryId })
      .catch((error) => appendUiError(bot.id, error, "Cancel failed"));
  }

  function resumeQueue(botId = activeBot()?.id) {
    const bot = botList().find((item) => item.id === botId);
    if (!bot) return;
    void window.openbot.agent
      .setQueuePaused({ botId: bot.id, paused: false })
      .catch((error) => appendUiError(bot.id, error, "Resume failed"));
  }

  function stopActiveTurn() {
    const bot = activeBot();
    const turnId = bot ? activeTurns()[bot.id] : null;
    if (!bot || !turnId) return;
    void window.openbot.agent
      .interrupt({ botId: bot.id, turnId })
      .catch((error) => appendUiError(bot.id, error, "Stop failed"));
  }

  async function refreshAccountUsage(): Promise<AccountUsage> {
    const usage = await window.openbot.agent.getUsage();
    setAccountUsage(usage);
    return usage;
  }

  function appendUiError(botId: string, error: unknown, status: string) {
    const body = error instanceof Error ? error.message : String(error);
    setUiErrors((current) => {
      if (current[botId]?.some((message) => message.body === body && message.status === status)) {
        return current;
      }
      return {
        ...current,
        [botId]: [
          ...(current[botId] ?? []),
          {
            id: `ui-${Date.now()}-${Math.random()}`,
            author: "bot",
            body,
            time: formatTime(new Date().toISOString()),
            status,
            completionStatus: "failed",
          },
        ],
      };
    });
  }

  const activeQueue = createMemo(() => {
    const bot = activeBot();
    return bot ? queues()[bot.id] : undefined;
  });
  const sidebarAgentStates = createMemo<Record<string, SidebarAgentState>>(() => {
    const turns = activeTurns();
    const queueSnapshots = queues();
    const unread = unreadReplies();
    const recent = recentReplies();
    const states: Record<string, SidebarAgentState> = {};
    for (const bot of botList()) {
      const isWorking =
        Boolean(turns[bot.id]) ||
        Boolean(
          queueSnapshots[bot.id]?.deliveries.some(
            (delivery) => delivery.status === "starting" || delivery.status === "running",
          ),
        );
      if (isWorking) states[bot.id] = { kind: "working" };
      else if ((unread[bot.id] ?? 0) > 0) {
        states[bot.id] = { kind: "unread", count: unread[bot.id] ?? 1 };
      } else if (recent[bot.id]) states[bot.id] = { kind: "responded" };
    }
    return states;
  });

  function setSidebarCollapsed(collapsed: boolean) {
    setLeftPanelCollapsed(collapsed);
    window.localStorage.setItem(LEFT_PANEL_COLLAPSED_STORAGE_KEY, String(collapsed));
  }

  async function saveSetup(preferredProvider: AgentProviderId): Promise<void> {
    const state = await window.openbot.saveSetup({ preferredProvider });
    setSetupState(state);
    setPermissionsOpen(false);
  }

  async function runUpdateAction(): Promise<void> {
    const phase = updateStatus().phase;
    if (phase === "ready") {
      await window.openbot.update.install();
      return;
    }
    const status =
      phase === "available"
        ? await window.openbot.update.download()
        : await window.openbot.update.check();
    setUpdateStatus(status);
  }

  return (
    <Show
      when={setupLoaded() && appInfo() !== null}
      fallback={
        <div class="initial-setup-screen" role="status" aria-label={t("Loading Alpha Studio AI")} />
      }
    >
      <Show
        when={setupState()?.completed}
        fallback={
          <InitialSetup
            state={setupState() ?? { completed: false, preferredProvider: null }}
            agentStatus={agentStatus()}
            platform={appInfo()?.platform ?? "darwin"}
            onSave={saveSetup}
          />
        }
      >
        <div
          class="app-frame"
          classList={{ "app-frame-sidebar-collapsed": leftPanelCollapsed() }}
          style={`--left-panel-width: ${leftPanelCollapsed() ? 0 : leftPanelWidth()}px`}
        >
          <Show when={!leftPanelCollapsed()}>
            <MobileAccess />
            <DemoCaptureBar />
            <Sidebar
              bots={botList()}
              activeBotId={activeBot()?.id ?? ""}
              projects={projects()}
              onCreateProject={() => setProjectDialogOpen(true)}
              onAddProjectAgent={(projectId) => openAgentCreation(projectId)}
              queues={queues()}
              queueErrors={queueErrors()}
              attentionBotIds={Object.entries(pendingPrompts())
                .filter(([, prompt]) => Boolean(prompt))
                .map(([id]) => id)}
              onRefreshQueue={(botId) => void refreshQueue(botId)}
              onCancelQueuedMessage={(botId, deliveryId) => cancelQueuedMessage(deliveryId, botId)}
              onResumeQueue={(botId) => resumeQueue(botId)}
              onDeleteProject={async (projectId) => {
                const project = projects().find((item) => item.id === projectId);
                if (project)
                  setDeleteTarget({
                    kind: "project",
                    id: projectId,
                    name: project.name,
                    count: botList().filter((bot) => bot.projectId === projectId).length,
                  });
              }}
              appInfo={appInfo()}
              agentStatus={agentStatus()}
              accountUsage={accountUsage()}
              updateStatus={updateStatus()}
              agentStates={sidebarAgentStates()}
              onSelectBot={selectBot}
              onCreateBot={() => setAgentPickerOpen(true)}
              onEditBot={editBot}
              onDeleteBot={deleteBot}
              onRefreshUsage={refreshAccountUsage}
              onUpdateAction={runUpdateAction}
              onOpenPermissions={() => setPermissionsOpen(true)}
              onCollapse={() => setSidebarCollapsed(true)}
            />
            <PanelResizer
              class="left-panel-resizer"
              label="Resize left sidebar"
              controls="bot-sidebar"
              direction="left"
              value={leftPanelWidth()}
              defaultValue={LEFT_PANEL_DEFAULT}
              min={LEFT_PANEL_MIN}
              max={LEFT_PANEL_MAX}
              onResize={setLeftPanelWidth}
              onResizeEnd={(value) => savePanelWidth(LEFT_PANEL_STORAGE_KEY, value)}
            />
          </Show>
          <Conversation
            agentStatus={agentStatus()}
            bot={activeBot()}
            bots={botList()}
            modelOptions={modelOptions()}
            messages={activeMessages()}
            loaded={activeBot() ? conversationLoaded()[activeBot()?.id ?? ""] === true : false}
            queue={activeQueue()}
            browserTabs={browserTabs()}
            activeBrowserTabId={activeBrowserTabId()}
            browserControlState={browserControlState()}
            leftSidebarCollapsed={leftPanelCollapsed()}
            prompt={activeBot() ? pendingPrompts()[activeBot()?.id ?? ""] : undefined}
            activeTurnId={activeBot() ? activeTurns()[activeBot()?.id ?? ""] : null}
            recentReply={Boolean(activeBot() && recentReplies()[activeBot()?.id ?? ""])}
            agentPickerOpen={agentPickerOpen()}
            creatingAgent={creatingAgent()}
            settingsRequest={settingsRequest()}
            onboardingRequest={onboardingRequest()}
            onCloseAgentPicker={() => setAgentPickerOpen(false)}
            onCreateAgent={() => openAgentCreation(activeBot()?.projectId ?? null)}
            onOpenTeam={() => setAgentPickerOpen(true)}
            onSelectAgent={selectBot}
            onUpdateBot={updateBot}
            projects={projects()}
            onSendMessage={sendMessage}
            onCompleteOnboarding={completeOnboarding}
            onAnswerPrompt={answerPrompt}
            onCancelQueuedMessage={cancelQueuedMessage}
            onDeleteMessage={(message) => {
              const botId = activeBotId();
              if (botId)
                setDeleteTarget({
                  kind: "message",
                  botId,
                  id: message.id,
                  preview: (
                    message.body ||
                    message.items?.join("\n") ||
                    t("Attachments only")
                  ).slice(0, 240),
                });
            }}
            onResumeQueue={() => resumeQueue()}
            onActivateBrowserTab={activateBrowserTab}
            onCloseBrowserTab={closeBrowserTab}
            onToggleLeftSidebar={() => setSidebarCollapsed(false)}
            onOpenAgentSetup={() => window.openbot.openExternal("agent-setup")}
            onStop={stopActiveTurn}
          />
          <Show when={agentCreationOpen()}>
            <CreateAgentDialog
              defaultProvider={setupState()?.preferredProvider ?? "codex"}
              projects={projects()}
              bots={botList()}
              defaultProjectId={creationProjectId()}
              modelOptions={modelOptions()}
              status={agentStatus()}
              busy={creatingAgent()}
              onCreate={createAgent}
              onClose={() => setAgentCreationOpen(false)}
            />
          </Show>
          <Show when={deleteTarget()} keyed>
            {(target) => (
              <DeleteConfirmDialog
                title={
                  target.kind === "project" ? t("Delete project and team") : t("Delete message")
                }
                details={
                  target.kind === "project"
                    ? t(
                        "Delete {name}, its {count} agents and their conversations in this app? Active work will be stopped and queued messages cancelled. Files in the project folder are kept.",
                        { name: target.name, count: target.count },
                      )
                    : t(
                        "Remove this message from this conversation? Related pending deliveries will be cancelled. Content already sent may remain with the provider.",
                      )
                }
                preview={target.kind === "message" ? target.preview : undefined}
                confirmLabel={
                  target.kind === "project" ? t("Delete project and team") : t("Delete message")
                }
                onConfirm={confirmDeleteTarget}
                onClose={() => setDeleteTarget(null)}
              />
            )}
          </Show>
          <Show when={projectDialogOpen()}>
            <NewProjectDialog
              onClose={() => setProjectDialogOpen(false)}
              onCreated={(project) => {
                setProjects((current) => [
                  ...current.filter((item) => item.id !== project.id),
                  project,
                ]);
                setProjectDialogOpen(false);
                openAgentCreation(project.id);
              }}
            />
          </Show>
          <Show when={permissionsOpen()}>
            <InitialSetup
              reviewing
              state={setupState() ?? { completed: true, preferredProvider: "codex" }}
              agentStatus={agentStatus()}
              platform={appInfo()?.platform ?? "darwin"}
              onSave={saveSetup}
              onClose={() => setPermissionsOpen(false)}
            />
          </Show>
        </div>
      </Show>
    </Show>
  );
}

function toBotProfile(stored: BotSummary): BotProfile {
  return {
    id: stored.id,
    name: stored.name,
    role: stored.role,
    description: stored.description,
    profileConfigured: stored.profileConfigured,
    notifications: stored.notifications,
    model: stored.model,
    reasoningEffort: stored.reasoningEffort,
    threadId: stored.threadId,
    accent:
      stored.name.toLowerCase() === "new agent"
        ? "neutral"
        : stored.avatarColor
          ? accentForAvatarColor(stored.avatarColor)
          : accentForBot(stored.id),
    avatarShape: stored.avatarShape ?? "blob",
    avatarColor: stored.avatarColor ?? "orange",
    time: stored.updatedAt ? formatTime(stored.updatedAt) : t("now"),
    preview: cleanPreview(stored.preview),
    projectRoots: stored.projectRoots ?? [],
    coordinatorOnly: stored.coordinatorOnly === true,
    projectId: stored.projectId ?? null,
    reportsTo: stored.reportsTo ?? null,
  };
}

function toBotMessage(message: ConversationMessage): BotMessage {
  const exchangeSenderId = message.senderBotId ?? message.exchange?.senderBotId;
  return {
    id: message.id,
    turnId: message.turnId,
    author: message.author === "user" ? "you" : "bot",
    body: message.text,
    time: formatTime(message.createdAt),
    streaming: message.status === "streaming",
    completionStatus: message.status,
    itemType: message.itemType,
    kind: message.exchange ? "exchange" : "text",
    senderBotId: exchangeSenderId,
    replyToMessageId: message.replyToMessageId,
    attachments: message.attachments,
    exchange: message.exchange,
    reaction: message.reaction,
    status: message.exchange
      ? undefined
      : message.delivery?.status === "queued"
        ? t("Queued #{position}", { position: message.delivery.position ?? "" })
        : message.delivery?.status === "cancelled"
          ? t("Cancelled")
          : message.status === "failed"
            ? t("Failed")
            : message.status === "interrupted"
              ? t("Stopped")
              : undefined,
  };
}

function toBotMessages(messages: ConversationMessage[]): BotMessage[] {
  const result: BotMessage[] = [];
  const thinkingByTurn = new Map<string, BotMessage>();
  for (const message of messages) {
    if (message.author !== "assistant" || message.itemType !== "commentary") {
      result.push(toBotMessage(message));
      continue;
    }

    const key = message.turnId ?? message.id;
    const existing = thinkingByTurn.get(key);
    if (existing) {
      if (message.text.trim()) existing.items = [...(existing.items ?? []), message.text];
      existing.streaming = existing.streaming || message.status === "streaming";
      continue;
    }

    const thinking: BotMessage = {
      id: `thinking:${key}`,
      turnId: message.turnId,
      author: "bot",
      body: "",
      time: formatTime(message.createdAt),
      streaming: message.status === "streaming",
      itemType: "commentary",
      kind: "thinking",
      items: message.text.trim() ? [message.text] : [],
    };
    thinkingByTurn.set(key, thinking);
    result.push(thinking);
  }
  return result;
}

function cleanPreview(preview: string): string {
  const cleaned = preview
    .replace(/\binbox\s+at\s+zero\b[:,]?\s*/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  return !cleaned || cleaned === "No messages yet" ? t("No messages yet") : cleaned;
}

function botMessagesEqual(left: BotMessage, right: BotMessage): boolean {
  return (
    left.id === right.id &&
    left.turnId === right.turnId &&
    left.author === right.author &&
    left.body === right.body &&
    left.time === right.time &&
    left.kind === right.kind &&
    left.streaming === right.streaming &&
    left.itemType === right.itemType &&
    left.status === right.status &&
    left.completionStatus === right.completionStatus &&
    left.senderBotId === right.senderBotId &&
    left.replyToMessageId === right.replyToMessageId &&
    left.reaction === right.reaction &&
    JSON.stringify(left.attachments) === JSON.stringify(right.attachments) &&
    JSON.stringify(left.exchange) === JSON.stringify(right.exchange) &&
    JSON.stringify(left.items) === JSON.stringify(right.items)
  );
}

function retainThinkingMessages(previous: BotMessage[], next: BotMessage[]): BotMessage[] {
  const result = [...next];
  const nextIds = new Set(result.map((message) => message.id));
  for (const thinking of previous) {
    if (thinking.kind !== "thinking" || nextIds.has(thinking.id) || !thinking.turnId) continue;
    const sameTurnIndexes = result.flatMap((message, index) =>
      message.turnId === thinking.turnId ? [index] : [],
    );
    if (sameTurnIndexes.length === 0) continue;
    const finalAnswerIndex = result.findIndex(
      (message) =>
        message.turnId === thinking.turnId &&
        message.author === "bot" &&
        message.kind !== "thinking",
    );
    const insertionIndex =
      finalAnswerIndex >= 0 ? finalAnswerIndex : (sameTurnIndexes.at(-1) ?? result.length - 1) + 1;
    result.splice(insertionIndex, 0, { ...thinking, streaming: false });
    nextIds.add(thinking.id);
  }
  return result;
}

function formatTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "now";
  return new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" }).format(date);
}

function withoutBot<T>(values: Record<string, T>, botId: string): Record<string, T> {
  const next = { ...values };
  delete next[botId];
  return next;
}
