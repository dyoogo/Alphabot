import type { TaskCategory } from "./model-router";
import type { ProjectProfile } from "./project-intelligence";
import type {
  ProjectToolsCommand,
  ProjectToolsResult,
  ProjectToolsSnapshot,
} from "./project-tools";
import type { WorktreeCommand, WorktreeSnapshot } from "./worktrees";
export const IPC_CHANNELS = {
  projectInspect: "project:inspect",
  projectWorktrees: "project:worktrees",
  projectWorktreeCommand: "project:worktree-command",
  projectTools: "project:tools",
  projectToolsCommand: "project:tools-command",
  projectWork: "project:work",
  projectWorkCommand: "project:work-command",
  mobileStatus: "mobile:status",
  mobileStart: "mobile:start",
  mobilePair: "mobile:pair",
  mobileStop: "mobile:stop",
  mobileRevoke: "mobile:revoke",
  getAppInfo: "app:get-info",
  getSetupState: "app:get-setup-state",
  saveSetup: "app:save-setup",
  getMacPermissions: "app:get-mac-permissions",
  requestMacPermission: "app:request-mac-permission",
  openExternal: "app:open-external",
  openUrl: "app:open-url",
  updateGetStatus: "update:get-status",
  updateCheck: "update:check",
  updateDownload: "update:download",
  updateInstall: "update:install",
  updateEvent: "update:event",
  maintenanceExportData: "maintenance:export-data",
  maintenanceExportDiagnostics: "maintenance:export-diagnostics",
  agentGetStatus: "agent:get-status",
  agentGetUsage: "agent:get-usage",
  agentListModels: "agent:list-models",
  agentListBots: "agent:list-bots",
  agentCreateBot: "agent:create-bot",
  agentUpdateBot: "agent:update-bot",
  agentListProjects: "agent:list-projects",
  routineInspect: "routine:inspect",
  routineChooseRunner: "routine:choose-runner",
  routineStart: "routine:start",
  routineAuthorize: "routine:authorize-chief",
  routineRevoke: "routine:revoke-chief",
  routineCancel: "routine:cancel",
  routineReadLog: "routine:read-log",
  agentListSkills: "agent:list-skills",
  agentListHiringActivity: "agent:list-hiring-activity",
  agentSaveSkill: "agent:save-skill",
  agentDeleteSkill: "agent:delete-skill",
  agentCreateProject: "agent:create-project",
  agentDeleteProject: "agent:delete-project",
  agentPlaceBot: "agent:place-bot",
  agentSetProjectAutonomy: "agent:set-project-autonomy",
  agentSetProjectBudget: "agent:set-project-budget",
  agentGetProjectUsage: "agent:get-project-usage",
  agentChooseProjectFolder: "agent:choose-project-folder",
  agentRemoveProjectFolder: "agent:remove-project-folder",
  agentDeleteBot: "agent:delete-bot",
  agentReadConversation: "agent:read-conversation",
  agentSendMessage: "agent:send-message",
  agentSetMessageReaction: "agent:set-message-reaction",
  agentChooseAttachments: "agent:choose-attachments",
  agentImportAttachments: "agent:import-attachments",
  agentDiscardDraftAttachment: "agent:discard-draft-attachment",
  agentOpenAttachment: "agent:open-attachment",
  agentListQueue: "agent:list-queue",
  agentCancelQueuedMessage: "agent:cancel-queued-message",
  agentDeleteMessage: "agent:delete-message",
  agentEditQueuedMessage: "agent:edit-queued-message",
  agentSetQueuePaused: "agent:set-queue-paused",
  agentInterrupt: "agent:interrupt",
  agentRespondToPrompt: "agent:respond-to-prompt",
  agentEvent: "agent:event",
  browserOpen: "browser:open",
  browserActivate: "browser:activate",
  browserClose: "browser:close",
  browserListTabs: "browser:list-tabs",
  browserGetControlState: "browser:get-control-state",
  browserSetVisible: "browser:set-visible",
} as const;

export type DesktopPlatform = "darwin" | "win32" | "linux";

export interface AppInfo {
  name: string;
  version: string;
  platform: DesktopPlatform;
}

export type UpdatePhase =
  | "idle"
  | "checking"
  | "available"
  | "downloading"
  | "ready"
  | "installing"
  | "up-to-date"
  | "error"
  | "unsupported";

export interface UpdateStatus {
  phase: UpdatePhase;
  currentVersion: string;
  availableVersion: string | null;
  progress: number | null;
  checkedAt: string | null;
  message: string | null;
}

export interface ExportResult {
  saved: boolean;
}

export type AgentPhase = "idle" | "starting" | "ready" | "restarting" | "blocked" | "stopped";

export type CapabilityState = "ready" | "setup-required" | "unavailable";

export type AgentProviderId = "codex" | "claude" | "opencode";

export const AGENT_PROVIDERS: AgentProviderId[] = ["codex", "claude", "opencode"];

export const PROVIDER_LABELS: Record<AgentProviderId, string> = {
  codex: "Codex",
  claude: "Claude",
  opencode: "OpenCode",
};

/** ACP providers keep their model ids distinct with a "<provider>:" prefix. */
export const OPENCODE_MODEL_PREFIX = "opencode:";
export type AgentProviderState =
  | "not-started"
  | "checking"
  | "available"
  | "sign-in-required"
  | "not-installed"
  | "outdated"
  | "error";

export interface AgentProviderStatus {
  id: AgentProviderId;
  state: AgentProviderState;
  version: string | null;
  message: string | null;
  email?: string | null;
}

export interface AppSetupState {
  completed: boolean;
  preferredProvider: AgentProviderId | null;
}

export interface SaveSetupInput {
  preferredProvider: AgentProviderId;
}

export type MacPermissionId = "screen-recording" | "accessibility";
export type MacPermissionState = "not-determined" | "granted" | "denied" | "restricted" | "unknown";

export interface MacPermissionsState {
  screenRecording: MacPermissionState;
  accessibility: MacPermissionState;
}

export type AgentAuthState =
  | { kind: "unknown" }
  | { kind: "signed-out" }
  | { kind: "unsupported"; accountType: string }
  | { kind: "chatgpt"; email: string | null }
  | { kind: "claude"; email: string | null };

export interface AccountUsageWindow {
  usedPercent: number;
  windowDurationMins: number | null;
  resetsAt: number | null;
}

export interface AccountUsageLimit {
  id: string;
  primary: AccountUsageWindow | null;
  secondary: AccountUsageWindow | null;
}

export interface AccountUsage {
  limits: AccountUsageLimit[];
}

export type ExternalDestination = "agent-setup";

export interface AgentStatus {
  phase: AgentPhase;
  cliVersion: string | null;
  auth: AgentAuthState;
  providers?: AgentProviderStatus[];
  capabilities: {
    chat: CapabilityState;
    browser: CapabilityState;
    computerUse: CapabilityState;
  };
  message: string | null;
  fullAccess: true;
}

export interface BotSummary {
  id: string;
  profileConfigured?: boolean;
  name: string;
  role: string;
  description: string;
  notifications: boolean;
  model: AgentModelId;
  reasoningEffort: AgentReasoningEffort;
  threadId: string | null;
  workspacePath: string;
  preview: string;
  updatedAt: string | null;
  avatarShape: BotAvatarShape;
  avatarColor: BotAvatarColor;
  /** Approved project folders this agent may read and change (validated against security-policy.json). */
  projectRoots?: string[];
  /** Coordinate-only agents can read and message teammates but the app blocks edits and commands. */
  coordinatorOnly?: boolean;
  /** Project this agent belongs to; null or missing means "No project". */
  projectId?: string | null;
  /** Agent this one reports to inside the same project (its boss); null for the top. */
  reportsTo?: string | null;
  /** Skills from the library this agent can load with openbot.read_skill. */
  skillIds?: string[];
}

export interface SkillSummary {
  id: string;
  name: string;
  description: string;
  content: string;
  /** Who wrote it: the user in the app, an MCP client, or an agent. */
  source: "user" | "mcp" | "agent";
  updatedAt: string;
}

export interface SaveSkillInput {
  id?: string;
  name: string;
  description: string;
  content: string;
}

/** How much the project's agents may do without asking the user. */
export type ProjectAutonomy = "plan" | "manual" | "accept-edits" | "auto" | "full-access";

export const PROJECT_AUTONOMY_MODES: ProjectAutonomy[] = [
  "plan",
  "manual",
  "accept-edits",
  "auto",
  "full-access",
];

export const DEFAULT_PROJECT_AUTONOMY: ProjectAutonomy = "accept-edits";

export function isProjectAutonomy(value: unknown): value is ProjectAutonomy {
  return typeof value === "string" && (PROJECT_AUTONOMY_MODES as string[]).includes(value);
}

export interface ProjectSummary {
  id: string;
  name: string;
  /** Approved folder every agent of the project may work in. */
  folder: string;
  createdAt: string;
  /** Missing in older files means the default ("accept-edits"). */
  autonomy?: ProjectAutonomy;
  /** Turns all agents of the project may start; missing means DEFAULT_PROJECT_BUDGET. */
  budget?: ProjectBudget;
}

/** App-generated hiring metadata; never queued as a provider message. */
export type RoutineScriptId = "lint" | "typecheck" | "test" | "build";
export type RoutineStatus =
  | "running"
  | "passed"
  | "failed"
  | "cancelled"
  | "timed-out"
  | "interrupted";
export interface RoutineStep {
  id: RoutineScriptId;
  command: string;
  status: RoutineStatus | "pending" | "skipped";
  exitCode: number | null;
  output: string;
  truncated: boolean;
  error?: string;
}
export interface RoutineRun {
  id: string;
  projectId: string;
  folder: string;
  startedAt: string;
  finishedAt: string | null;
  status: RoutineStatus;
  steps: RoutineStep[];
  actorBotId?: string;
  requestKey?: string;
}
export interface RoutineAuthorization {
  id: string;
  runnerHash: string;
  chiefBotId: string;
  fingerprint: string;
  scripts: RoutineScriptId[];
  approvedAt: string;
  maxRunsPerHour: number;
}
export interface RoutineAuthorizeInput extends RoutineStartInput {
  chiefBotId: string;
  maxRunsPerHour: number;
}
export interface RoutineInspection {
  projectId: string;
  folder: string;
  runner: string | null;
  fingerprint: string;
  blocked: boolean;
  scripts: Array<{ id: RoutineScriptId; command: string; before?: string; after?: string }>;
  runs: RoutineRun[];
  authorization?: RoutineAuthorization | null;
  authorizationValid?: boolean;
}
export interface RoutineStartInput {
  projectId: string;
  fingerprint: string;
  scripts: RoutineScriptId[];
}

export interface HiringNotice {
  id: string;
  at: string;
  projectId: string;
  leaderId: string;
  leaderName: string;
  agentId: string;
  agentName: string;
  role: string;
  bossName: string;
  modelId: string;
  modelName: string;
  reasoningEffort: AgentReasoningEffort;
  skills: string[];
  reason: string;
}

export interface HiringActivity {
  available: boolean;
  notices: HiringNotice[];
}

export interface ProjectBudget {
  turnsPerHour: number;
  turnsPerDay: number;
  /** Most agents the project may have; hires beyond it are refused. */
  maxAgents?: number;
}

export const DEFAULT_PROJECT_BUDGET: ProjectBudget = {
  turnsPerHour: 60,
  turnsPerDay: 300,
  maxAgents: 8,
};

export interface ProjectUsage {
  projectId: string;
  turnsLastHour: number;
  turnsLastDay: number;
  budget: ProjectBudget;
}

export function isProjectBudget(value: unknown): value is ProjectBudget {
  if (typeof value !== "object" || value === null) return false;
  const budget = value as Record<string, unknown>;
  return (
    Number.isInteger(budget.turnsPerHour) &&
    Number(budget.turnsPerHour) >= 1 &&
    Number(budget.turnsPerHour) <= 1_000 &&
    Number.isInteger(budget.turnsPerDay) &&
    Number(budget.turnsPerDay) >= 1 &&
    Number(budget.turnsPerDay) <= 10_000 &&
    (budget.maxAgents === undefined ||
      (Number.isInteger(budget.maxAgents) &&
        Number(budget.maxAgents) >= 1 &&
        Number(budget.maxAgents) <= 50))
  );
}

export interface PlaceAgentInput {
  botId: string;
  projectId: string | null;
  reportsTo: string | null;
}

export const AGENT_MODELS = [
  "gpt-5.6-luna",
  "gpt-5.6-terra",
  "gpt-5.6-sol",
  "claude-fable-5",
  "claude-opus-5",
  "claude-sonnet-5",
] as const;
// Model IDs are discovered from the provider; AGENT_MODELS only documents legacy saved values.
export type AgentModelId = string;

export const AGENT_REASONING_EFFORTS = ["low", "medium", "high", "xhigh", "max", "ultra"] as const;
export type AgentReasoningEffort = (typeof AGENT_REASONING_EFFORTS)[number];

export interface AgentModelOption {
  id: AgentModelId;
  isDefault?: boolean;
  name: string;
  description: string;
  defaultReasoningEffort: AgentReasoningEffort;
  supportedReasoningEfforts: AgentReasoningEffort[];
}

export const BOT_AVATAR_SHAPES = [
  "blob",
  "pebble",
  "squircle",
  "tablet",
  "wedge",
  "hex",
  "cloud",
  "teardrop",
  "diamond",
  "bean",
  "shield",
] as const;
export type BotAvatarShape = (typeof BOT_AVATAR_SHAPES)[number];

export const BOT_AVATAR_COLORS = [
  "black",
  "brown",
  "red",
  "orange",
  "yellow",
  "green",
  "cyan",
  "blue",
  "violet",
  "magenta",
  "gray",
  "pink",
  "rose",
  "lime",
  "teal",
  "indigo",
  "sky",
  "sand",
] as const;
export type BotAvatarColor = (typeof BOT_AVATAR_COLORS)[number];

export function isAgentModel(value: unknown): value is AgentModelId {
  return typeof value === "string" && /^[a-zA-Z0-9][a-zA-Z0-9._:/@+[\]-]{0,199}$/.test(value);
}

export function isClaudeModel(model: AgentModelId): boolean {
  return model.startsWith("claude-") || model.startsWith("claude:");
}

export function providerOfModel(model: AgentModelId): AgentProviderId {
  if (model.startsWith(OPENCODE_MODEL_PREFIX)) return "opencode";
  return isClaudeModel(model) ? "claude" : "codex";
}

export function isProviderId(value: unknown): value is AgentProviderId {
  return typeof value === "string" && (AGENT_PROVIDERS as string[]).includes(value);
}

export function isReasoningEffort(value: unknown): value is AgentReasoningEffort {
  return (
    typeof value === "string" && AGENT_REASONING_EFFORTS.includes(value as AgentReasoningEffort)
  );
}

export function isAvatarShape(value: unknown): value is BotAvatarShape {
  return typeof value === "string" && BOT_AVATAR_SHAPES.includes(value as BotAvatarShape);
}

export function isAvatarColor(value: unknown): value is BotAvatarColor {
  return typeof value === "string" && BOT_AVATAR_COLORS.includes(value as BotAvatarColor);
}

export interface UpdateBotInput {
  botId: string;
  name?: string;
  role?: string;
  description?: string;
  notifications?: boolean;
  model?: AgentModelId;
  reasoningEffort?: AgentReasoningEffort;
  avatarShape?: BotAvatarShape;
  avatarColor?: BotAvatarColor;
  projectRoots?: string[];
  coordinatorOnly?: boolean;
  projectId?: string | null;
  reportsTo?: string | null;
  skillIds?: string[];
}

export type ConversationMessageAuthor = "user" | "assistant" | "agent" | "system";

export type AttachmentKind = "image" | "file";
export type AttachmentPreviewKind = "image" | "pdf" | "text" | "none";

export interface AttachmentSummary {
  id: string;
  name: string;
  size: number;
  kind: AttachmentKind;
  mimeType: string;
  previewKind: AttachmentPreviewKind;
  previewUrl: string | null;
}

export type DraftAttachment = AttachmentSummary;

export interface AttachmentDataInput {
  name: string;
  mimeType: string;
  bytes: Uint8Array;
}

export interface ImportAttachmentsInput {
  paths: string[];
  data: AttachmentDataInput[];
}

export type AttachmentImportEvent =
  | { type: "started"; requestId: string }
  | { type: "completed"; requestId: string; attachments: DraftAttachment[] }
  | { type: "error"; requestId: string; message: string };

export interface OpenAttachmentInput {
  attachmentId: string;
  action: "open" | "reveal";
}

/** External senders reach an agent through the local MCP server; their text is untrusted input. */
export type MessageSender =
  | { kind: "user" }
  | { kind: "bot"; botId: string }
  | { kind: "external"; clientName: string };

export type QueueDeliveryStatus =
  | "queued"
  | "starting"
  | "running"
  | "completed"
  | "failed"
  | "interrupted"
  | "cancelled";

export interface QueueDelivery {
  id: string;
  messageId: string;
  recipientBotId: string;
  sender: MessageSender;
  text: string;
  attachments: AttachmentSummary[];
  replyToMessageId: string | null;
  /** Effort the sender's boss chose for this task; overrides the agent default once. */
  reasoningEffort?: AgentReasoningEffort;
  status: QueueDeliveryStatus;
  position: number | null;
  turnId: string | null;
  error: string | null;
  createdAt: string;
}

export interface QueueSnapshot {
  botId: string;
  paused: boolean;
  deliveries: QueueDelivery[];
}

export interface ConversationMessage {
  id: string;
  turnId?: string;
  author: ConversationMessageAuthor;
  text: string;
  createdAt: string;
  status: "streaming" | "completed" | "failed" | "interrupted";
  itemType?: string;
  source?: "user" | "assistant" | "agent" | "system";
  senderBotId?: string;
  replyToMessageId?: string | null;
  attachments?: AttachmentSummary[];
  delivery?: Pick<QueueDelivery, "id" | "status" | "position">;
  exchange?: AgentExchangeSummary;
  reaction?: MessageReaction | null;
}

export const MESSAGE_REACTIONS = ["👍", "👎", "❤️", "😂", "🎉", "😮"] as const;
export const MORE_MESSAGE_REACTIONS = ["🔥", "👏", "🙏", "🤔", "👀", "✅", "🚀", "💯"] as const;
export const ALL_MESSAGE_REACTIONS = [...MESSAGE_REACTIONS, ...MORE_MESSAGE_REACTIONS] as const;
export type MessageReaction =
  | (typeof MESSAGE_REACTIONS)[number]
  | (typeof MORE_MESSAGE_REACTIONS)[number];

export function isMessageReaction(value: unknown): value is MessageReaction {
  return typeof value === "string" && ALL_MESSAGE_REACTIONS.includes(value as MessageReaction);
}

export interface AgentExchangeSummary {
  direction: "incoming" | "outgoing";
  messageId: string;
  senderBotId: string;
  recipientBotIds: string[];
  replyToMessageId: string | null;
  deliveries: Array<Pick<QueueDelivery, "id" | "recipientBotId" | "status" | "position" | "error">>;
}

export interface ConversationSnapshot {
  deletedMessageIds?: string[];
  botId: string;
  threadId: string | null;
  activeTurnId: string | null;
  revision: number;
  messages: ConversationMessage[];
}

export interface SendMessageInput {
  botId: string;
  text: string;
  attachmentDraftIds?: string[];
  replyToMessageId?: string | null;
}

export interface SetMessageReactionInput {
  botId: string;
  messageId: string;
  emoji: MessageReaction | null;
}

export interface QueuedMessageReceipt {
  messageId: string;
  deliveries: Array<{
    id: string;
    recipientBotId: string;
    status: QueueDeliveryStatus;
    position: number | null;
  }>;
}

export interface CancelQueuedMessageInput {
  botId: string;
  deliveryId: string;
}

export interface DeleteMessageInput {
  botId: string;
  messageId: string;
}

export interface EditQueuedMessageInput {
  botId: string;
  deliveryId: string;
  text: string;
  expectedText: string;
}

export interface SetQueuePausedInput {
  botId: string;
  paused: boolean;
}

export interface InterruptTurnInput {
  botId: string;
  turnId: string;
}

export interface AgentPromptQuestion {
  id: string;
  header: string;
  question: string;
  isSecret: boolean;
  options: Array<{ label: string; description: string }> | null;
}

export interface RespondToPromptInput {
  requestId: string | number;
  answers: Record<string, string[]>;
}

export type AgentEvent =
  | { type: "demo-recording"; projectId: string; active: boolean }
  | { type: "tools-changed"; projectId: string }
  | { type: "work-changed"; projectId: string }
  | { type: "status"; status: AgentStatus }
  | { type: "usage-changed"; usage: AccountUsage }
  | { type: "bots-changed"; bots: BotSummary[] }
  | { type: "projects-changed"; projects: ProjectSummary[] }
  | { type: "skills-changed"; skills: SkillSummary[] }
  | { type: "hiring-changed"; projectId: string }
  | { type: "routine-changed"; projectId: string }
  | { type: "conversation"; snapshot: ConversationSnapshot }
  | {
      type: "conversation-delta";
      botId: string;
      threadId: string;
      turnId: string;
      messageId: string;
      delta: string;
      createdAt: string;
      revision: number;
    }
  | { type: "queue-changed"; snapshot: QueueSnapshot }
  | { type: "turn-started"; botId: string; threadId: string; turnId: string }
  | {
      type: "turn-completed";
      botId: string;
      threadId: string;
      turnId: string;
      status: string;
    }
  | {
      type: "prompt";
      requestId: string | number;
      botId: string;
      threadId: string;
      turnId: string;
      questions: AgentPromptQuestion[];
    }
  | { type: "browser-changed"; tabs: BrowserTab[]; activeTabId: string | null }
  | { type: "browser-control-changed"; state: BrowserControlState }
  | { type: "error"; botId?: string; code: string; message: string };

export interface BrowserTab {
  id: string;
  title: string;
  url: string;
  loading: boolean;
  ownerThreadId: string | null;
  ownerBotId: string | null;
}

export type BrowserControlPhase = "acting" | "waiting";

export type BrowserControlAction =
  | "open"
  | "list-tabs"
  | "snapshot"
  | "click"
  | "type"
  | "key"
  | "scroll"
  | "back"
  | "forward"
  | "reload"
  | "screenshot"
  | "close-tab";

export interface BrowserControlSession {
  id: string;
  threadId: string;
  turnId: string;
  callId: string;
  tabId: string | null;
  action: BrowserControlAction;
  phase: BrowserControlPhase;
  startedAt: string;
}

export interface BrowserControlState {
  sessions: BrowserControlSession[];
}

export interface BrowserBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface BrowserOpenInput {
  url: string;
  ownerThreadId?: string | null;
  ownerBotId?: string | null;
}

export interface BrowserVisibilityInput {
  visible: boolean;
  bounds?: BrowserBounds;
}

export interface CreateBotInput {
  name?: string;
  role?: string;
  description?: string;
  provider?: AgentProviderId;
  model?: AgentModelId;
  reasoningEffort?: AgentReasoningEffort;
  projectId?: string | null;
  reportsTo?: string | null;
  avatarShape?: BotAvatarShape;
  avatarColor?: BotAvatarColor;
  skillIds?: string[];
}

export interface AgentDesktopApi {
  /** Deterministic local scan of the project's folder; nothing is sent to a model. */
  projectInspect: (projectId: string) => Promise<ProjectProfile>;
  /** Git worktrees of the project repository. A worktree is not a security sandbox. */
  projectWorktrees: (projectId: string) => Promise<WorktreeSnapshot>;
  projectWorktreeCommand: (input: WorktreeCommand) => Promise<unknown>;
  projectTools: (projectId: string) => Promise<ProjectToolsSnapshot>;
  projectToolsCommand: (input: ProjectToolsCommand) => Promise<ProjectToolsResult>;
  projectWork: (projectId: string) => Promise<ProjectWorkSnapshot>;
  projectWorkCommand: (input: ProjectWorkCommand) => Promise<ProjectWorkSnapshot>;
  mobileStatus: () => Promise<MobileStatus>;
  mobileStart: (input: MobileStartInput) => Promise<MobileStatus>;
  mobilePair: (input: MobilePairInput) => Promise<{ url: string; expiresAt: string }>;
  mobileStop: () => Promise<MobileStatus>;
  mobileRevoke: (deviceId: string) => Promise<MobileStatus>;
  getStatus: () => Promise<AgentStatus>;
  getUsage: () => Promise<AccountUsage>;
  listModels: () => Promise<AgentModelOption[]>;
  listBots: () => Promise<BotSummary[]>;
  createBot: (input?: CreateBotInput) => Promise<BotSummary>;
  updateBot: (input: UpdateBotInput) => Promise<BotSummary>;
  listProjects: () => Promise<ProjectSummary[]>;
  listSkills: () => Promise<SkillSummary[]>;
  listHiringActivity: (projectId: string) => Promise<HiringActivity>;
  inspectRoutines: (projectId: string) => Promise<RoutineInspection>;
  chooseRoutineRunner: (projectId: string) => Promise<void>;
  startRoutine: (input: RoutineStartInput) => Promise<RoutineRun | null>;
  authorizeRoutine: (input: RoutineAuthorizeInput) => Promise<void>;
  revokeRoutineAuthorization: (projectId: string) => Promise<void>;
  cancelRoutine: (runId: string) => Promise<void>;
  readRoutineLog: (input: { runId: string; stepId: RoutineScriptId }) => Promise<string>;
  saveSkill: (input: SaveSkillInput) => Promise<SkillSummary>;
  deleteSkill: (skillId: string) => Promise<void>;
  /** Asks for the project's folder in the system dialog; null when the user cancels. */
  createProject: (input: { name: string }) => Promise<ProjectSummary | null>;
  deleteProject: (projectId: string) => Promise<void>;
  placeBot: (input: PlaceAgentInput) => Promise<BotSummary>;
  setProjectAutonomy: (input: {
    projectId: string;
    autonomy: ProjectAutonomy;
  }) => Promise<ProjectSummary>;
  setProjectBudget: (input: {
    projectId: string;
    budget: ProjectBudget;
  }) => Promise<ProjectSummary>;
  getProjectUsage: (projectId: string) => Promise<ProjectUsage>;
  /** Opens the system folder picker (which can create folders) and grants the choice to the agent. */
  chooseProjectFolder: (botId: string) => Promise<BotSummary | null>;
  removeProjectFolder: (input: { botId: string; path: string }) => Promise<BotSummary>;
  deleteBot: (botId: string) => Promise<void>;
  readConversation: (botId: string) => Promise<ConversationSnapshot>;
  chooseAttachments: () => Promise<DraftAttachment[]>;
  onAttachmentImport: (listener: (event: AttachmentImportEvent) => void) => () => void;
  discardDraftAttachment: (attachmentId: string) => Promise<void>;
  openAttachment: (input: OpenAttachmentInput) => Promise<void>;
  sendMessage: (input: SendMessageInput) => Promise<QueuedMessageReceipt>;
  setMessageReaction: (input: SetMessageReactionInput) => Promise<void>;
  listQueue: (botId: string) => Promise<QueueSnapshot>;
  cancelQueuedMessage: (input: CancelQueuedMessageInput) => Promise<void>;
  editQueuedMessage: (input: EditQueuedMessageInput) => Promise<void>;
  deleteMessage: (input: DeleteMessageInput) => Promise<ConversationSnapshot>;
  setQueuePaused: (input: SetQueuePausedInput) => Promise<void>;
  interrupt: (input: InterruptTurnInput) => Promise<void>;
  respondToPrompt: (input: RespondToPromptInput) => Promise<void>;
  onEvent: (listener: (event: AgentEvent) => void) => () => void;
}

export interface BrowserDesktopApi {
  open: (input: BrowserOpenInput) => Promise<BrowserTab>;
  activate: (tabId: string) => Promise<void>;
  close: (tabId: string) => Promise<void>;
  listTabs: () => Promise<BrowserTab[]>;
  getControlState: () => Promise<BrowserControlState>;
  setVisible: (input: BrowserVisibilityInput) => Promise<void>;
}

export interface UpdateDesktopApi {
  getStatus: () => Promise<UpdateStatus>;
  check: () => Promise<UpdateStatus>;
  download: () => Promise<UpdateStatus>;
  install: () => Promise<void>;
  onEvent: (listener: (status: UpdateStatus) => void) => () => void;
}

export interface MaintenanceDesktopApi {
  exportData: () => Promise<ExportResult>;
  exportDiagnostics: () => Promise<ExportResult>;
}

export interface OpenBotDesktopApi {
  getAppInfo: () => Promise<AppInfo>;
  getSetupState: () => Promise<AppSetupState>;
  saveSetup: (input: SaveSetupInput) => Promise<AppSetupState>;
  getMacPermissions: () => Promise<MacPermissionsState>;
  requestMacPermission: (permission: MacPermissionId) => Promise<MacPermissionsState>;
  openExternal: (destination: ExternalDestination) => Promise<void>;
  openUrl: (url: string) => Promise<void>;
  agent: AgentDesktopApi;
  browser: BrowserDesktopApi;
  update: UpdateDesktopApi;
  maintenance: MaintenanceDesktopApi;
}

export function getAgentProviderStatus(
  status: AgentStatus,
  model: AgentModelId,
): AgentProviderStatus | undefined {
  const provider = isClaudeModel(model) ? "claude" : "codex";
  return status.providers?.find((candidate) => candidate.id === provider);
}

export function isAgentProviderReady(status: AgentStatus, model: AgentModelId): boolean {
  const provider = getAgentProviderStatus(status, model);
  return provider ? provider.state === "available" : status.phase === "ready";
}

/** Explicit preferences, not inferred prices or model-quality claims. */
export interface WorkPolicy {
  modelOrder: string[];
  hiring: "approval" | "automatic";
  maxAttempts: number;
}
export type WorkComplexity = "low" | "medium" | "high";
export interface WorkAttempt {
  number: number;
  model: string;
  effort: AgentReasoningEffort;
  reason: string;
  messageId: string;
  deliveryIds: string[];
  at: string;
}
export interface ProjectTask {
  id: string;
  projectId: string;
  chiefId: string;
  assigneeId: string;
  reviewerId: string;
  objective: string;
  criteria: string[];
  complexity: WorkComplexity;
  maxAttempts: number;
  status: "planned" | "queued" | "review" | "accepted" | "blocked" | "cancelled";
  attempts: WorkAttempt[];
  result: string;
  evidence: string[];
  review: string;
  updatedAt: string;
  requestKey: string;
  /** Task graph: tasks of the same project that must be accepted before this one is delegated. */
  dependsOn?: string[];
  /** Model Router category; sets complexity and guidance. */
  category?: TaskCategory;
}
export interface ProjectWorkSnapshot {
  policy: WorkPolicy;
  tasks: ProjectTask[];
}
export type ProjectWorkCommand =
  | { action: "configure"; projectId: string; policy: WorkPolicy }
  | {
      action: "create";
      projectId: string;
      chiefId: string;
      assigneeId: string;
      reviewerId: string;
      objective: string;
      criteria: string[];
      complexity: WorkComplexity;
      maxAttempts: number;
      requestKey: string;
      dependsOn?: string[];
      category?: TaskCategory;
    }
  | { action: "delegate" | "cancel"; projectId: string; taskId: string }
  | { action: "report"; projectId: string; taskId: string; result: string; evidence: string[] }
  | { action: "review"; projectId: string; taskId: string; accepted: boolean; review: string };
export interface MobileStatus {
  running: boolean;
  port: number | null;
  origin: string | null;
  devices: Array<{
    id: string;
    name: string;
    pairedAt: string;
    canSend: boolean;
    projectIds: string[];
  }>;
}
export interface MobileStartInput {
  mode?: "relay" | "private";
  origin?: string;
}
export interface MobilePairInput {
  projectIds: string[];
  canSend: boolean;
}
