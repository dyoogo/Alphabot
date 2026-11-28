import { fireEvent, render, screen, waitFor, within } from "@solidjs/testing-library";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AgentEvent,
  AttachmentImportEvent,
  BotSummary,
  ConversationSnapshot,
  UpdateStatus,
} from "../../shared/ipc";
import { App } from "./App";

let emitAgentEvent: ((event: AgentEvent) => void) | undefined;
let emitAttachmentImport: ((event: AttachmentImportEvent) => void) | undefined;
let emitUpdateStatus: ((status: UpdateStatus) => void) | undefined;

const BOTS: BotSummary[] = [
  {
    id: "chief",
    name: "Chief",
    role: "Chief of staff",
    description: "Coordinates work",
    notifications: true,
    model: "gpt-5.6-luna",
    reasoningEffort: "medium",
    avatarShape: "blob",
    avatarColor: "orange",
    threadId: "thread-chief",
    workspacePath: "/tmp/OpenBot/Bots/chief",
    preview: "No messages yet",
    updatedAt: null,
  },
  {
    id: "sales-outbound",
    name: "Sales Outbound",
    role: "Outbound specialist",
    description: "",
    notifications: true,
    model: "gpt-5.6-luna",
    reasoningEffort: "medium",
    avatarShape: "cloud",
    avatarColor: "violet",
    threadId: null,
    workspacePath: "/tmp/OpenBot/Bots/sales-outbound",
    preview: "No messages yet",
    updatedAt: null,
  },
];

async function confirmOnboardingModel(): Promise<void> {
  const trigger = await screen.findByRole("button", { name: "Onboarding model: Luna" });
  await fireEvent.click(trigger);
  const picker = screen.getByRole("dialog", { name: "Choose agent model" });
  await fireEvent.click(within(picker).getByRole("option", { name: "Luna, default" }));
  await screen.findByRole("listbox", { name: "What do you want me helping with most?" });
}

describe("OpenBot connected desktop shell", () => {
  beforeEach(() => {
    emitAgentEvent = undefined;
    emitAttachmentImport = undefined;
    emitUpdateStatus = undefined;
    window.localStorage.clear();
    Object.defineProperty(window, "openbot", {
      configurable: true,
      value: {
        getAppInfo: vi
          .fn()
          .mockResolvedValue({ name: "OpenBot", version: "0.1.0", platform: "darwin" }),
        getSetupState: vi.fn().mockResolvedValue({ completed: true, preferredProvider: "codex" }),
        saveSetup: vi.fn().mockImplementation(async ({ preferredProvider }) => ({
          completed: true,
          preferredProvider,
        })),
        getMacPermissions: vi.fn().mockResolvedValue({
          screenRecording: "granted",
          accessibility: "granted",
        }),
        requestMacPermission: vi.fn().mockResolvedValue({
          screenRecording: "granted",
          accessibility: "granted",
        }),
        openExternal: vi.fn().mockResolvedValue(undefined),
        openUrl: vi.fn().mockResolvedValue(undefined),
        agent: {
          getStatus: vi.fn().mockResolvedValue({
            phase: "ready",
            cliVersion: "0.144.1",
            auth: { kind: "chatgpt", email: "norbert@example.com" },
            providers: [
              {
                id: "codex",
                state: "available",
                version: "0.144.1",
                message: null,
                email: "norbert@example.com",
              },
              {
                id: "claude",
                state: "available",
                version: "2.1.231",
                message: null,
                email: "claude@example.com",
              },
            ],
            capabilities: { chat: "ready", browser: "ready", computerUse: "ready" },
            message: null,
            fullAccess: true,
          }),
          getUsage: vi.fn().mockResolvedValue({
            limits: [
              {
                id: "codex",
                primary: { usedPercent: 28, windowDurationMins: 300, resetsAt: 1_786_563_600 },
                secondary: {
                  usedPercent: 41,
                  windowDurationMins: 10_080,
                  resetsAt: 1_787_040_000,
                },
              },
            ],
          }),
          listModels: vi.fn().mockResolvedValue([
            {
              id: "gpt-5.6-luna",
              name: "Luna",
              description: "Fast and efficient for everyday agent work.",
              defaultReasoningEffort: "medium",
              supportedReasoningEfforts: ["low", "medium", "high"],
            },
            {
              id: "gpt-5.6-terra",
              name: "Terra",
              description: "Balanced speed and capability for involved tasks.",
              defaultReasoningEffort: "medium",
              supportedReasoningEfforts: ["medium", "high"],
            },
            {
              id: "gpt-5.6-sol",
              name: "Sol",
              description: "Most capable for complex, long-running work.",
              defaultReasoningEffort: "high",
              supportedReasoningEfforts: ["medium", "high", "xhigh"],
            },
            {
              id: "claude-opus-5",
              name: "Claude Opus 5",
              description: "Most capable Claude model for complex work.",
              defaultReasoningEffort: "high",
              supportedReasoningEfforts: ["low", "medium", "high"],
            },
            {
              id: "claude-sonnet-5",
              name: "Claude Sonnet 5",
              description: "Balanced Claude model for general agent work.",
              defaultReasoningEffort: "high",
              supportedReasoningEfforts: ["low", "medium", "high"],
            },
          ]),
          listBots: vi.fn().mockResolvedValue(BOTS),
          createBot: vi.fn().mockResolvedValue({ ...BOTS[0], id: "bot-new", name: "New agent" }),
          updateBot: vi.fn().mockImplementation(async (input) => ({
            ...BOTS.find((bot) => bot.id === input.botId),
            ...input,
          })),
          listProjects: vi.fn().mockResolvedValue([]),
          createProject: vi.fn().mockResolvedValue(null),
          deleteProject: vi.fn().mockResolvedValue(undefined),
          deleteMessage: vi.fn(),
          setProjectAutonomy: vi.fn().mockResolvedValue({}),
          setProjectBudget: vi.fn().mockResolvedValue({}),
          getProjectUsage: vi.fn().mockImplementation(async (projectId) => ({
            projectId,
            turnsLastHour: 3,
            turnsLastDay: 12,
            budget: { turnsPerHour: 60, turnsPerDay: 300 },
          })),
          placeBot: vi.fn().mockImplementation(async (input) => ({
            ...BOTS.find((bot) => bot.id === input.botId),
            projectId: input.projectId,
            reportsTo: input.reportsTo,
          })),
          chooseProjectFolder: vi.fn().mockResolvedValue(null),
          removeProjectFolder: vi.fn().mockImplementation(async (input) => ({
            ...BOTS.find((bot) => bot.id === input.botId),
            projectRoots: [],
          })),
          deleteBot: vi.fn().mockResolvedValue(undefined),
          readConversation: vi.fn().mockImplementation(async (botId) => ({
            botId,
            threadId: null,
            activeTurnId: null,
            revision: 0,
            messages: [],
          })),
          chooseAttachments: vi.fn().mockResolvedValue([]),
          onAttachmentImport: vi.fn((listener) => {
            emitAttachmentImport = listener;
            return () => undefined;
          }),
          discardDraftAttachment: vi.fn().mockResolvedValue(undefined),
          openAttachment: vi.fn().mockResolvedValue(undefined),
          sendMessage: vi.fn().mockResolvedValue({
            messageId: "message-1",
            deliveries: [
              { id: "delivery-1", recipientBotId: "chief", status: "queued", position: 1 },
            ],
          }),
          setMessageReaction: vi.fn().mockResolvedValue(undefined),
          listQueue: vi
            .fn()
            .mockImplementation(async (botId) => ({ botId, paused: false, deliveries: [] })),
          cancelQueuedMessage: vi.fn().mockResolvedValue(undefined),
          editQueuedMessage: vi.fn().mockResolvedValue(undefined),
          setQueuePaused: vi.fn().mockResolvedValue(undefined),
          interrupt: vi.fn().mockResolvedValue(undefined),
          respondToPrompt: vi.fn().mockResolvedValue(undefined),
          onEvent: vi.fn((listener) => {
            emitAgentEvent = listener;
            return () => undefined;
          }),
        },
        browser: {
          open: vi.fn().mockResolvedValue(undefined),
          activate: vi.fn().mockResolvedValue(undefined),
          close: vi.fn().mockResolvedValue(undefined),
          listTabs: vi.fn().mockResolvedValue([]),
          getControlState: vi.fn().mockResolvedValue({ sessions: [] }),
          setVisible: vi.fn().mockResolvedValue(undefined),
        },
        update: {
          getStatus: vi.fn().mockResolvedValue({
            phase: "idle",
            currentVersion: "0.1.0",
            availableVersion: null,
            progress: null,
            checkedAt: null,
            message: null,
          }),
          check: vi.fn().mockResolvedValue({
            phase: "up-to-date",
            currentVersion: "0.1.0",
            availableVersion: null,
            progress: null,
            checkedAt: "2026-08-12T22:00:00.000Z",
            message: null,
          }),
          download: vi.fn().mockResolvedValue({
            phase: "downloading",
            currentVersion: "0.1.0",
            availableVersion: "0.2.0",
            progress: 0,
            checkedAt: "2026-08-12T22:00:00.000Z",
            message: null,
          }),
          install: vi.fn().mockResolvedValue(undefined),
          onEvent: vi.fn((listener) => {
            emitUpdateStatus = listener;
            return () => undefined;
          }),
        },
        maintenance: {
          exportData: vi.fn().mockResolvedValue({ saved: true }),
          exportDiagnostics: vi.fn().mockResolvedValue({ saved: true }),
        },
      },
    });
  });

  it("deletes a queued message only after confirmation and removes it from the queue", async () => {
    let queued = true;
    vi.mocked(window.openbot.agent.readConversation).mockImplementation(async (botId) => ({
      botId,
      threadId: "thread-chief",
      activeTurnId: null,
      revision: 1,
      messages:
        botId === "chief"
          ? [
              {
                id: "delete-me",
                author: "user",
                text: "Remove this queued request",
                createdAt: "2026-11-27T12:00:00Z",
                status: "completed",
              },
            ]
          : [],
    }));
    vi.mocked(window.openbot.agent.listQueue).mockImplementation(async (botId) => ({
      botId,
      paused: true,
      deliveries:
        botId === "chief" && queued
          ? [
              {
                id: "delete-me",
                messageId: "m-delete",
                recipientBotId: "chief",
                sender: { kind: "user" },
                text: "Remove this queued request",
                attachments: [],
                replyToMessageId: null,
                status: "queued",
                turnId: null,
                error: null,
                createdAt: "2026-11-27T12:00:00Z",
                position: 1,
              },
            ]
          : [],
    }));
    vi.mocked(window.openbot.agent.deleteMessage).mockImplementation(async ({ botId }) => {
      queued = false;
      return {
        botId,
        threadId: "thread-chief",
        activeTurnId: null,
        revision: 2,
        deletedMessageIds: ["delete-me"],
        messages: [],
      };
    });
    render(() => <App />);
    const entry = await waitFor(() => {
      const node = document.querySelector('[data-message-id="delete-me"]');
      expect(node).not.toBeNull();
      return node as HTMLElement;
    });
    await fireEvent.click(within(entry).getByRole("button", { name: "More message actions" }));
    await fireEvent.click(screen.getByRole("menuitem", { name: "Delete message" }));
    let dialog = screen.getByRole("dialog", { name: "Delete message" });
    expect(window.openbot.agent.deleteMessage).not.toHaveBeenCalled();
    await fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(within(entry).getByText("Remove this queued request")).toBeInTheDocument();
    await fireEvent.click(within(entry).getByRole("button", { name: "More message actions" }));
    await fireEvent.click(screen.getByRole("menuitem", { name: "Delete message" }));
    dialog = screen.getByRole("dialog", { name: "Delete message" });
    await fireEvent.click(within(dialog).getByRole("button", { name: "Delete message" }));
    await waitFor(() =>
      expect(screen.queryByText("Remove this queued request")).not.toBeInTheDocument(),
    );
    expect(window.openbot.agent.deleteMessage).toHaveBeenCalledExactlyOnceWith({
      botId: "chief",
      messageId: "delete-me",
    });
    expect(window.openbot.agent.sendMessage).not.toHaveBeenCalled();
  });
  it("offers deletion for a nonempty project and removes its team only after confirmation", async () => {
    vi.mocked(window.openbot.agent.listProjects).mockResolvedValue([
      { id: "p-delete", name: "Remove studio", folder: "C:/KeepFiles", createdAt: "2026-11-27" },
    ]);
    vi.mocked(window.openbot.agent.listBots).mockResolvedValue(
      BOTS.map((bot) => ({ ...bot, projectId: "p-delete" })),
    );
    render(() => <App />);
    const button = await screen.findByRole("button", { name: "Delete project Remove studio" });
    await fireEvent.click(button);
    const dialog = screen.getByRole("dialog", { name: "Delete project and team" });
    expect(dialog).toHaveTextContent("2 agents");
    expect(dialog).toHaveTextContent("Files in the project folder are kept");
    expect(window.openbot.agent.deleteProject).not.toHaveBeenCalled();
    await fireEvent.click(within(dialog).getByRole("button", { name: "Delete project and team" }));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Delete project Remove studio" })).toBeNull(),
    );
    expect(window.openbot.agent.deleteProject).toHaveBeenCalledExactlyOnceWith("p-delete");
    expect(window.openbot.agent.deleteBot).not.toHaveBeenCalled();
  });
  it("keeps the project and confirmation visible if stopping or deletion fails", async () => {
    vi.mocked(window.openbot.agent.listProjects).mockResolvedValue([
      { id: "p-fail", name: "Keep studio", folder: "C:/KeepFiles", createdAt: "2026-11-27" },
    ]);
    vi.mocked(window.openbot.agent.listBots).mockResolvedValue(
      BOTS.map((bot) => ({ ...bot, projectId: "p-fail" })),
    );
    vi.mocked(window.openbot.agent.deleteProject).mockRejectedValue(
      new Error("Could not confirm stop"),
    );
    render(() => <App />);
    await fireEvent.click(
      await screen.findByRole("button", { name: "Delete project Keep studio" }),
    );
    const dialog = screen.getByRole("dialog", { name: "Delete project and team" });
    await fireEvent.click(within(dialog).getByRole("button", { name: "Delete project and team" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Could not confirm stop");
    expect(screen.getByRole("button", { name: "Delete project Keep studio" })).toBeInTheDocument();
  });

  it("requires a provider choice before starting agents", async () => {
    vi.mocked(window.openbot.getSetupState).mockResolvedValueOnce({
      completed: false,
      preferredProvider: null,
    });
    render(() => <App />);

    expect(await screen.findByRole("dialog", { name: "Choose your provider" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Chief" })).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();

    const providers = screen.getByRole("radiogroup", { name: "Default provider" });
    const codex = within(providers).getByRole("radio", { name: /Codex.*Available/ });
    expect(codex).toHaveFocus();
    await fireEvent.click(within(providers).getByRole("radio", { name: /Claude.*Available/ }));
    await fireEvent.click(screen.getByRole("button", { name: "Continue with Claude" }));
    expect(window.openbot.saveSetup).toHaveBeenCalledWith({ preferredProvider: "claude" });
    expect(await screen.findByRole("heading", { name: "Chief" })).toBeInTheDocument();
  });

  it("lets the user choose a provider while provider checks are running", async () => {
    vi.mocked(window.openbot.getSetupState).mockResolvedValueOnce({
      completed: false,
      preferredProvider: null,
    });
    vi.mocked(window.openbot.agent.getStatus).mockResolvedValueOnce({
      phase: "starting",
      cliVersion: null,
      auth: { kind: "unknown" },
      providers: [
        {
          id: "codex",
          state: "checking",
          version: null,
          message: null,
          email: null,
        },
        {
          id: "claude",
          state: "checking",
          version: null,
          message: null,
          email: null,
        },
      ],
      capabilities: { chat: "unavailable", browser: "ready", computerUse: "unavailable" },
      message: null,
      fullAccess: true,
    });
    render(() => <App />);

    const providers = await screen.findByRole("radiogroup", { name: "Default provider" });
    const codex = within(providers).getByRole("radio", { name: /Codex.*Checking/ });
    const claude = within(providers).getByRole("radio", { name: /Claude.*Checking/ });

    expect(codex).toBeEnabled();
    expect(claude).toBeEnabled();
    expect(codex).toHaveFocus();

    await fireEvent.click(claude);
    expect(claude).toBeChecked();
    expect(screen.getByRole("button", { name: "Continue with Claude" })).toBeEnabled();

    emitAgentEvent?.({
      type: "status",
      status: {
        phase: "blocked",
        cliVersion: null,
        auth: { kind: "unknown" },
        providers: [
          {
            id: "codex",
            state: "not-installed",
            version: null,
            message: "Codex CLI is not installed.",
            email: null,
          },
          {
            id: "claude",
            state: "sign-in-required",
            version: "2.1.231",
            message: "Sign in to Claude.",
            email: null,
          },
        ],
        capabilities: {
          chat: "setup-required",
          browser: "ready",
          computerUse: "setup-required",
        },
        message: "Choose and configure a provider.",
        fullAccess: true,
      },
    });

    expect(claude).toBeChecked();
    await fireEvent.click(screen.getByRole("button", { name: "Continue with Claude" }));
    expect(window.openbot.saveSetup).toHaveBeenCalledWith({ preferredProvider: "claude" });
  });

  it("lets the user review providers and permissions from the account menu", async () => {
    render(() => <App />);
    await screen.findByRole("heading", { name: "Chief" });

    await fireEvent.click(screen.getByRole("button", { name: "Open account menu" }));
    await fireEvent.click(screen.getByRole("menuitem", { name: "Providers & permissions" }));

    expect(screen.getByRole("dialog", { name: "Providers & permissions" })).toBeInTheDocument();
    const providers = screen.getByRole("radiogroup", { name: "Default provider" });
    expect(within(providers).getByRole("radio", { name: /Codex.*Available/ })).toBeChecked();
    expect(within(providers).getByText("norbert@example.com")).toBeInTheDocument();
    expect(within(providers).getByText("claude@example.com")).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    await fireEvent.click(within(providers).getByRole("radio", { name: /Claude.*Available/ }));
    await fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(window.openbot.saveSetup).toHaveBeenLastCalledWith({ preferredProvider: "claude" });
    expect(
      screen.queryByRole("dialog", { name: "Providers & permissions" }),
    ).not.toBeInTheDocument();
  });

  it("opens the create-agent picker for a new user with no agents", async () => {
    vi.mocked(window.openbot.agent.listBots).mockResolvedValueOnce([]);
    render(() => <App />);

    expect(await screen.findByRole("option", { name: "Create new agent" })).toBeInTheDocument();
    expect(screen.getByText("No agents yet")).toBeInTheDocument();
  });

  it("keeps agents disabled when setup persistence fails", async () => {
    vi.mocked(window.openbot.getSetupState).mockResolvedValueOnce({
      completed: false,
      preferredProvider: null,
    });
    vi.mocked(window.openbot.saveSetup).mockRejectedValueOnce(new Error("Could not save setup."));
    render(() => <App />);

    expect(
      within(await screen.findByRole("radiogroup", { name: "Default provider" })).getByRole(
        "radio",
        { name: /Codex.*Available/ },
      ),
    ).toBeChecked();
    await fireEvent.click(screen.getByRole("button", { name: "Continue with Codex" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not save setup.");
    expect(screen.queryByRole("heading", { name: "Chief" })).not.toBeInTheDocument();
  });

  it("requests optional macOS permissions and shows the new state", async () => {
    vi.mocked(window.openbot.getSetupState).mockResolvedValueOnce({
      completed: false,
      preferredProvider: null,
    });
    vi.mocked(window.openbot.getMacPermissions).mockResolvedValueOnce({
      screenRecording: "not-determined",
      accessibility: "not-determined",
    });
    vi.mocked(window.openbot.requestMacPermission).mockResolvedValueOnce({
      screenRecording: "granted",
      accessibility: "not-determined",
    });
    render(() => <App />);

    const row = (await screen.findByText("Screen Recording")).closest(".mac-permission-row");
    const action = row?.querySelector("button");
    expect(action).not.toBeNull();
    await fireEvent.click(action as HTMLButtonElement);
    expect(window.openbot.requestMacPermission).toHaveBeenCalledWith("screen-recording");
    expect(action).toHaveTextContent("Allowed");

    vi.mocked(window.openbot.getMacPermissions).mockResolvedValueOnce({
      screenRecording: "granted",
      accessibility: "granted",
    });
    window.dispatchEvent(new Event("focus"));
    const accessibilityRow = screen.getByText("Accessibility").closest(".mac-permission-row");
    await waitFor(() =>
      expect(accessibilityRow?.querySelector("button")).toHaveTextContent("Allowed"),
    );
  });

  it("hides macOS permissions on other platforms", async () => {
    vi.mocked(window.openbot.getSetupState).mockResolvedValueOnce({
      completed: false,
      preferredProvider: null,
    });
    vi.mocked(window.openbot.getAppInfo).mockResolvedValueOnce({
      name: "OpenBot",
      version: "0.1.0",
      platform: "win32",
    });
    render(() => <App />);

    expect(await screen.findByRole("dialog", { name: "Choose your provider" })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("Mac permissions")).not.toBeInTheDocument());
    expect(window.openbot.getMacPermissions).not.toHaveBeenCalled();
  });

  it("uses the backend bot list and shows local onboarding for a real empty snapshot", async () => {
    render(() => <App />);
    expect(await screen.findByRole("heading", { name: "Chief" })).toBeInTheDocument();
    expect(await screen.findByText("Choose a model to get started.")).toBeInTheDocument();
    expect(
      screen.queryByRole("listbox", { name: "What do you want me helping with most?" }),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText("Message Chief")).toHaveAttribute("contenteditable", "false");
    expect(screen.getByRole("button", { name: "Attach a file" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Send message" })).toBeDisabled();

    await confirmOnboardingModel();
    expect(
      screen.getByRole("listbox", { name: "What do you want me helping with most?" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Message Chief")).toHaveAttribute("contenteditable", "true");
    expect(screen.getByRole("button", { name: "Attach a file" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Send message" })).toBeEnabled();
    expect(screen.queryByText(/Salesforce account queue/i)).not.toBeInTheDocument();
  });

  it("guides signed-out users before enabling chat", async () => {
    vi.mocked(window.openbot.agent.getStatus).mockResolvedValueOnce({
      phase: "blocked",
      cliVersion: "0.144.1",
      auth: { kind: "signed-out" },
      capabilities: { chat: "unavailable", browser: "ready", computerUse: "unavailable" },
      message: "Run `codex login`, then restart Alpha Studio AI.",
      fullAccess: true,
    });
    render(() => <App />);

    expect(await screen.findByText("Agent CLI setup required")).toBeInTheDocument();
    expect(screen.queryByRole("listbox", { name: /helping with most/i })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Message Chief")).toHaveAttribute("contenteditable", "false");
    fireEvent.click(screen.getByRole("button", { name: "Setup guide" }));
    await waitFor(() => expect(window.openbot.openExternal).toHaveBeenCalledWith("agent-setup"));
  });

  it("shows a compact account menu with weekly usage and contact actions", async () => {
    render(() => <App />);
    const accountButton = await screen.findByRole("button", { name: "Open account menu" });
    expect(accountButton).toHaveTextContent("norbert@example.com");

    fireEvent.click(accountButton);
    await waitFor(() => expect(window.openbot.agent.getUsage).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("Weekly usage")).toBeInTheDocument();
    expect(screen.getByText("59%")).toBeInTheDocument();
    expect(screen.queryByText(/ChatGPT Pro/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Developer preview/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Lifetime/i)).not.toBeInTheDocument();

    expect(screen.queryByRole("menuitem", { name: "Export data" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Export diagnostics" })).not.toBeInTheDocument();

    // No links to third-party sites or the upstream author remain in the account menu.
    expect(screen.queryByRole("menuitem", { name: "Send feedback" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Message" })).not.toBeInTheDocument();
  });

  it("shows an available update, downloads it, and exposes restart to install", async () => {
    vi.mocked(window.openbot.update.getStatus).mockResolvedValueOnce({
      phase: "available",
      currentVersion: "0.1.0",
      availableVersion: "0.2.0",
      progress: null,
      checkedAt: "2026-08-12T22:00:00.000Z",
      message: null,
    });
    render(() => <App />);

    expect(await screen.findByText("Update")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Open account menu" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /Download update/ }));
    await waitFor(() => expect(window.openbot.update.download).toHaveBeenCalledOnce());

    emitUpdateStatus?.({
      phase: "ready",
      currentVersion: "0.1.0",
      availableVersion: "0.2.0",
      progress: 100,
      checkedAt: "2026-08-12T22:00:00.000Z",
      message: null,
    });
    fireEvent.click(await screen.findByRole("menuitem", { name: /Restart to update/ }));
    await waitFor(() => expect(window.openbot.update.install).toHaveBeenCalledOnce());
  });

  it("renders loaded history without replaying entrance animations", async () => {
    vi.mocked(window.openbot.agent.readConversation).mockResolvedValueOnce({
      botId: "chief",
      threadId: "thread-chief",
      activeTurnId: null,
      revision: 1,
      messages: [
        {
          id: "stored-message",
          author: "assistant",
          text: "Already in history",
          createdAt: "2026-08-12T09:00:00.000Z",
          status: "completed",
        },
      ],
    });
    render(() => <App />);
    const stored = await screen.findByText("Already in history");
    expect(stored.closest(".message-entry")).not.toHaveClass("message-entry-animated");
  });

  it("renders message links and opens them in the embedded browser", async () => {
    vi.mocked(window.openbot.agent.readConversation).mockResolvedValueOnce({
      botId: "chief",
      threadId: "thread-chief",
      activeTurnId: null,
      revision: 1,
      messages: [
        {
          id: "linked-message",
          author: "assistant",
          text: "Read [Meta](https://about.fb.com/news/) or https://example.com/report.",
          createdAt: "2026-08-12T09:00:00.000Z",
          status: "completed",
        },
      ],
    });
    render(() => <App />);
    const metaLink = await screen.findByRole("link", { name: "Meta" });
    expect(metaLink).toHaveAttribute("href", "https://about.fb.com/news/");
    expect(metaLink.querySelector("img")).toHaveAttribute(
      "src",
      "https://about.fb.com/favicon.ico",
    );
    expect(screen.getByRole("link", { name: "https://example.com/report" })).toHaveAttribute(
      "href",
      "https://example.com/report",
    );
    expect(screen.queryByText("https://about.fb.com/news/")).not.toBeInTheDocument();

    await fireEvent.click(metaLink);
    expect(window.openbot.openUrl).toHaveBeenCalledWith("https://about.fb.com/news/");
    expect(window.openbot.browser.open).not.toHaveBeenCalled();
  });

  it("does not reload unavailable history on repeated provider status changes", async () => {
    const status = {
      phase: "blocked",
      cliVersion: null,
      auth: { kind: "unknown" },
      capabilities: { chat: "unavailable", browser: "ready", computerUse: "unavailable" },
      message: "Claude Code CLI is not installed",
      fullAccess: true,
    } as const;
    vi.mocked(window.openbot.agent.getStatus).mockResolvedValue(status);
    vi.mocked(window.openbot.agent.readConversation).mockRejectedValue(
      new Error("Unavailable provider history"),
    );
    render(() => <App />);
    await screen.findByText("Unavailable provider history");
    const reads = vi.mocked(window.openbot.agent.readConversation).mock.calls.length;
    for (let index = 0; index < 5; index += 1) {
      emitAgentEvent?.({
        type: "status",
        status: { ...status, phase: index % 2 ? "blocked" : "starting" },
      });
    }
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(window.openbot.agent.readConversation).toHaveBeenCalledTimes(reads);
    expect(screen.getAllByText("Unavailable provider history")).toHaveLength(1);
  });

  it("shows identical provider error events only once per conversation", async () => {
    render(() => <App />);
    await screen.findByRole("heading", { name: "Chief" });
    for (let index = 0; index < 3; index += 1) {
      emitAgentEvent?.({
        type: "error",
        code: "provider_missing",
        botId: "chief",
        message: "Claude Code CLI is not installed",
      });
    }
    expect(await screen.findAllByText("Claude Code CLI is not installed")).toHaveLength(1);
  });

  it("refreshes stored history when Codex becomes ready after the window opens", async () => {
    vi.mocked(window.openbot.agent.getStatus).mockResolvedValue({
      phase: "starting",
      cliVersion: "0.144.1",
      auth: { kind: "unknown" },
      capabilities: { chat: "unavailable", browser: "ready", computerUse: "unavailable" },
      message: "Starting local Codex…",
      fullAccess: true,
    });
    vi.mocked(window.openbot.agent.readConversation)
      .mockResolvedValueOnce({
        botId: "chief",
        threadId: "thread-chief",
        activeTurnId: null,
        revision: 0,
        messages: [],
      })
      .mockResolvedValueOnce({
        botId: "chief",
        threadId: "thread-chief",
        activeTurnId: null,
        revision: 1,
        messages: [
          {
            id: "restored-answer",
            author: "assistant",
            text: "Restored after Codex became ready",
            createdAt: "2026-08-12T10:00:00.000Z",
            status: "completed",
          },
        ],
      });

    render(() => <App />);
    await screen.findByText("Connecting to agent CLIs…");
    emitAgentEvent?.({
      type: "status",
      status: {
        phase: "ready",
        cliVersion: "0.144.1",
        auth: { kind: "chatgpt", email: "norbert@example.com" },
        capabilities: { chat: "ready", browser: "ready", computerUse: "ready" },
        message: null,
        fullAccess: true,
      },
    });

    expect(await screen.findByText("Restored after Codex became ready")).toBeInTheDocument();
    expect(window.openbot.agent.readConversation).toHaveBeenCalledTimes(2);
  });

  it("filters and switches backend bots", async () => {
    render(() => <App />);
    await screen.findByRole("heading", { name: "Chief" });
    await screen.findByRole("button", { name: "Onboarding model: Luna" });
    const search = screen.getByRole("searchbox", { name: "Search chats" });
    await fireEvent.input(search, { target: { value: "Sales" } });
    await fireEvent.click(screen.getByRole("button", { name: /Sales Outbound/ }));
    expect(screen.getByRole("heading", { name: "Sales Outbound" })).toBeInTheDocument();
  });

  it("shows the specialty question immediately after creating a new agent", async () => {
    render(() => <App />);
    await screen.findByRole("heading", { name: "Chief" });

    await fireEvent.click(screen.getByRole("button", { name: "New agent" }));
    await fireEvent.click(screen.getByRole("option", { name: "Create new agent" }));
    await fireEvent.click(await screen.findByRole("button", { name: "Create agent" }));

    expect(await screen.findByRole("heading", { name: "New agent" })).toBeInTheDocument();
    expect(screen.queryByRole("complementary", { name: "Agent settings" })).not.toBeInTheDocument();
    expect(
      await screen.findByRole("listbox", { name: "What do you want me helping with most?" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Message New agent")).toHaveAttribute("contenteditable", "true");
  });

  it("creates a Codex developer and Claude reviewer with independent editable profiles", async () => {
    let created = 0;
    vi.mocked(window.openbot.agent.createBot).mockImplementation(async (input) => ({
      ...BOTS[0],
      id: `created-${++created}`,
      name: input?.name ?? "New agent",
      role: input?.role ?? "",
      description: input?.description ?? "",
      profileConfigured: Boolean(input?.description),
      threadId: null,
      model: input?.provider === "claude" ? "claude-opus-5" : "gpt-5.6-luna",
    }));
    render(() => <App />);
    await screen.findByRole("heading", { name: "Chief" });
    for (const selection of [
      { template: "Developer", provider: "codex", name: "Alpha Developer" },
      { template: "Reviewer", provider: "claude", name: "Alpha Reviewer" },
    ]) {
      fireEvent.click(screen.getByRole("button", { name: "New agent" }));
      fireEvent.click(screen.getByRole("option", { name: "Create new agent" }));
      const dialog = await screen.findByRole("dialog", { name: "Create agent" });
      fireEvent.click(within(dialog).getByRole("button", { name: selection.template }));
      fireEvent.change(within(dialog).getByLabelText("Provider"), {
        target: { value: selection.provider },
      });
      expect(within(dialog).getByLabelText("Agent name")).toHaveValue(selection.name);
      fireEvent.click(within(dialog).getByRole("button", { name: "Create agent" }));
      await screen.findByRole("heading", { name: selection.name });
      expect(screen.queryByRole("dialog", { name: "Create agent" })).not.toBeInTheDocument();
    }
    expect(window.openbot.agent.createBot).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        name: "Alpha Developer",
        provider: "codex",
        role: "Desenvolvimento",
        description: expect.stringContaining("Implemente"),
      }),
    );
    expect(window.openbot.agent.createBot).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        name: "Alpha Reviewer",
        provider: "claude",
        role: "Revisão de código",
        description: expect.stringContaining("Revise"),
      }),
    );
    expect(window.openbot.agent.sendMessage).not.toHaveBeenCalled();
    expect(window.openbot.agent.updateBot).not.toHaveBeenCalled();
    expect(
      screen.queryByRole("listbox", { name: "What do you want me helping with most?" }),
    ).not.toBeInTheDocument();
  });

  it("retains the configured agent form when saving fails", async () => {
    vi.mocked(window.openbot.agent.createBot).mockRejectedValue(
      new Error("Profile could not be saved"),
    );
    render(() => <App />);
    await screen.findByRole("heading", { name: "Chief" });
    fireEvent.click(screen.getByRole("button", { name: "New agent" }));
    fireEvent.click(screen.getByRole("option", { name: "Create new agent" }));
    const dialog = await screen.findByRole("dialog", { name: "Create agent" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Developer" }));
    fireEvent.change(within(dialog).getByLabelText("Provider"), { target: { value: "claude" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create agent" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Profile could not be saved",
    );
    expect(within(dialog).getByLabelText("Agent name")).toHaveValue("Alpha Developer");
    expect(within(dialog).getByLabelText("Provider")).toHaveValue("claude");
    expect(window.openbot.agent.sendMessage).not.toHaveBeenCalled();
  });

  it("groups agents by project, shows the hierarchy and changes the project mode", async () => {
    vi.mocked(window.openbot.agent.listProjects).mockResolvedValue([
      { id: "p1", name: "Alpha Teste", folder: "C:\\Projects\\alpha", createdAt: "2026-11-27" },
    ]);
    vi.mocked(window.openbot.agent.listBots).mockResolvedValue(
      BOTS.map((bot, index) =>
        index === 0
          ? { ...bot, projectId: "p1", reportsTo: null }
          : index === 1
            ? { ...bot, projectId: "p1", reportsTo: BOTS[0]?.id ?? null }
            : bot,
      ),
    );
    vi.mocked(window.openbot.agent).setProjectAutonomy = vi.fn().mockResolvedValue({});
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(() => <App />);
    const group = await screen.findByRole("region", { name: "Alpha Teste" });
    const rows = within(group)
      .getAllByRole("button", { pressed: false })
      .concat(within(group).queryAllByRole("button", { pressed: true }));
    expect(rows.length).toBeGreaterThanOrEqual(2);
    expect(group.querySelector(".bot-row-child")).not.toBeNull();

    await fireEvent.click(within(group).getByRole("button", { name: /Mode of Alpha Teste/ }));
    expect(
      await screen.findByText("3/60 turns in the last hour · 12/300 today"),
    ).toBeInTheDocument();
    await fireEvent.input(screen.getByLabelText("Turns per hour"), { target: { value: "20" } });
    await fireEvent.click(screen.getByRole("button", { name: "Save budget" }));
    await waitFor(() =>
      expect(window.openbot.agent.setProjectBudget).toHaveBeenCalledWith({
        projectId: "p1",
        budget: { turnsPerHour: 20, turnsPerDay: 300, maxAgents: 8 },
      }),
    );
    await fireEvent.click(within(group).getByRole("button", { name: /Mode of Alpha Teste/ }));
    // Full access needs an explicit confirmation; cancelling changes nothing.
    await fireEvent.click(screen.getByRole("menuitemradio", { name: /Full access/ }));
    expect(confirm).toHaveBeenCalled();
    expect(window.openbot.agent.setProjectAutonomy).not.toHaveBeenCalled();
    await fireEvent.click(screen.getByRole("menuitemradio", { name: /^Manual/ }));
    await waitFor(() =>
      expect(window.openbot.agent.setProjectAutonomy).toHaveBeenCalledWith({
        projectId: "p1",
        autonomy: "manual",
      }),
    );
    confirm.mockRestore();
  });

  it("creates a new project's first agent in that project while another team's chat is selected", async () => {
    vi.mocked(window.openbot.agent.listProjects).mockResolvedValue([
      { id: "p1", name: "Leonidas", folder: "C:/Projects/leonidas", createdAt: "2026-11-27" },
    ]);
    vi.mocked(window.openbot.agent.listBots).mockResolvedValue(
      BOTS.map((bot) => ({ ...bot, projectId: "p1" })),
    );
    vi.mocked(window.openbot.agent.createProject).mockResolvedValue({
      id: "p2",
      name: "Loja",
      folder: "C:/Projects/loja",
      createdAt: "2026-11-27",
    });
    render(() => <App />);
    await screen.findByRole("heading", { name: "Chief" });
    await fireEvent.click(screen.getByRole("button", { name: "New project" }));
    const projectDialog = await screen.findByRole("dialog", { name: "New project" });
    await fireEvent.input(within(projectDialog).getByLabelText("Project name"), {
      target: { value: "Loja" },
    });
    await fireEvent.click(
      within(projectDialog).getByRole("button", { name: "Choose folder and create" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "Create agent" });
    expect(within(dialog).getByLabelText("Project")).toHaveValue("p2");
    expect(within(dialog).queryByRole("option", { name: "Chief" })).not.toBeInTheDocument();
    await fireEvent.click(within(dialog).getByRole("button", { name: "Create agent" }));
    await waitFor(() =>
      expect(window.openbot.agent.createBot).toHaveBeenCalledWith(
        expect.objectContaining({ projectId: "p2", reportsTo: null }),
      ),
    );
    expect(window.openbot.agent.sendMessage).not.toHaveBeenCalled();
  });

  it("adds an agent to the chosen project without inheriting the active chat's project", async () => {
    vi.mocked(window.openbot.agent.listProjects).mockResolvedValue([
      { id: "p1", name: "Leonidas", folder: "C:/Projects/leonidas", createdAt: "2026-11-27" },
      { id: "p2", name: "Loja", folder: "C:/Projects/loja", createdAt: "2026-11-27" },
    ]);
    vi.mocked(window.openbot.agent.listBots).mockResolvedValue(
      BOTS.map((bot, index) => ({ ...bot, projectId: index === 0 ? "p1" : "p2" })),
    );
    render(() => <App />);
    await screen.findByRole("heading", { name: "Chief" });
    await fireEvent.click(screen.getByRole("button", { name: "Add agent to Loja" }));
    const dialog = await screen.findByRole("dialog", { name: "Create agent" });
    expect(within(dialog).getByLabelText("Project")).toHaveValue("p2");
    expect(within(dialog).getByRole("option", { name: "Sales Outbound" })).toBeInTheDocument();
    expect(within(dialog).queryByRole("option", { name: "Chief" })).not.toBeInTheDocument();
    await fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await fireEvent.click(screen.getByRole("button", { name: "Team of Leonidas" }));
    const picker = screen.getByRole("listbox");
    expect(within(picker).getByRole("option", { name: "Chief" })).toBeInTheDocument();
    expect(
      within(picker).queryByRole("option", { name: "Sales Outbound" }),
    ).not.toBeInTheDocument();
  });

  it("turns coordinate-only mode on from the agent settings", async () => {
    render(() => <App />);
    await screen.findByRole("heading", { name: "Chief" });
    await fireEvent.click(screen.getByRole("button", { name: "View agent settings" }));
    const settings = screen.getByRole("complementary", { name: "Agent settings" });
    const toggle = within(settings).getByRole("switch", { name: "Coordinate only" });
    expect(toggle).toHaveAttribute("aria-checked", "false");
    await fireEvent.click(toggle);
    await waitFor(() =>
      expect(window.openbot.agent.updateBot).toHaveBeenCalledWith({
        botId: "chief",
        coordinatorOnly: true,
      }),
    );
  });

  it("lets the user pick a project folder through the system dialog", async () => {
    vi.mocked(window.openbot.agent.listBots).mockResolvedValue(
      BOTS.map((bot) => (bot.id === "chief" ? { ...bot, projectRoots: ["C:ClientsAcme"] } : bot)),
    );
    render(() => <App />);
    await screen.findByRole("heading", { name: "Chief" });
    await fireEvent.click(screen.getByRole("button", { name: "View agent settings" }));
    const settings = screen.getByRole("complementary", { name: "Agent settings" });
    expect(within(settings).getByText("C:ClientsAcme")).toBeInTheDocument();

    await fireEvent.click(
      within(settings).getByRole("button", { name: "Choose or create folder…" }),
    );
    await waitFor(() =>
      expect(window.openbot.agent.chooseProjectFolder).toHaveBeenCalledWith("chief"),
    );
    // The renderer never sends a folder path to grant; only the main-process dialog chooses it.
    expect(window.openbot.agent.updateBot).not.toHaveBeenCalledWith(
      expect.objectContaining({ projectRoots: expect.anything() }),
    );

    await fireEvent.click(
      within(settings).getByRole("button", { name: "Remove folder C:ClientsAcme" }),
    );
    await waitFor(() =>
      expect(window.openbot.agent.removeProjectFolder).toHaveBeenCalledWith({
        botId: "chief",
        path: "C:ClientsAcme",
      }),
    );
  });

  it("resizes and persists the left and right side panels", async () => {
    render(() => <App />);
    await screen.findByRole("heading", { name: "Chief" });

    const leftResizer = screen.getByRole("separator", { name: "Resize left sidebar" });
    await fireEvent.keyDown(leftResizer, { key: "ArrowRight" });
    expect(leftResizer).toHaveAttribute("aria-valuenow", "287");
    expect(leftResizer.closest(".app-frame")).toHaveStyle("--left-panel-width: 287px");
    expect(window.localStorage.getItem("openbot:left-panel-width")).toBe("287");

    await fireEvent.click(screen.getByRole("button", { name: "View agent settings" }));
    const rightResizer = screen.getByRole("separator", { name: "Resize right panel" });
    await fireEvent.keyDown(rightResizer, { key: "ArrowLeft" });
    expect(rightResizer).toHaveAttribute("aria-valuenow", "308");
    expect(screen.getByRole("main", { name: "Conversation" })).toHaveStyle(
      "--settings-panel-width: 308px",
    );
    expect(window.localStorage.getItem("openbot:settings-panel-width")).toBe("308");

    await fireEvent.dblClick(rightResizer);
    expect(rightResizer).toHaveAttribute("aria-valuenow", "296");

    await fireEvent.keyDown(rightResizer, { key: "Home" });
    expect(rightResizer).toHaveAttribute("aria-valuenow", "180");
    await fireEvent.keyDown(rightResizer, { key: "End" });
    expect(rightResizer).toHaveAttribute(
      "aria-valuenow",
      String(Math.min(1600, window.innerWidth - 96)),
    );
  });

  it("selects a provider and model from the conversation header", async () => {
    render(() => <App />);
    await screen.findByRole("heading", { name: "Chief" });

    const trigger = screen.getByRole("button", { name: "Agent model: Luna" });
    expect(trigger.querySelector(".provider-model-mark-codex")).toBeInTheDocument();
    await fireEvent.click(trigger);
    const picker = screen.getByRole("dialog", { name: "Choose agent model" });
    expect(within(picker).getByText("0.144.1 (Codex CLI)")).toBeInTheDocument();
    expect(within(picker).getByRole("option", { name: "Luna, default" })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    await fireEvent.click(within(picker).getByRole("tab", { name: /^Claude:/ }));
    expect(window.openbot.agent.updateBot).not.toHaveBeenCalled();
    expect(within(picker).getByText("2.1.231 (Claude Code)")).toBeInTheDocument();
    await fireEvent.click(within(picker).getByRole("option", { name: "Claude Opus 5, default" }));

    await waitFor(() =>
      expect(window.openbot.agent.updateBot).toHaveBeenCalledWith({
        botId: "chief",
        model: "claude-opus-5",
        reasoningEffort: "medium",
      }),
    );
    expect(screen.queryByRole("dialog", { name: "Choose agent model" })).not.toBeInTheDocument();
    const claudeTrigger = await screen.findByRole("button", {
      name: "Agent model: Claude Opus 5",
    });
    expect(claudeTrigger).toBeEnabled();
    expect(claudeTrigger.querySelector(".provider-model-mark-claude")).toBeInTheDocument();
    expect(claudeTrigger.querySelector(".provider-model-mark-codex")).not.toBeInTheDocument();
  });

  it("keeps a connected Codex agent usable while a Claude agent requires login", async () => {
    vi.mocked(window.openbot.agent.listBots).mockResolvedValue([
      { ...BOTS[0], model: "claude-opus-5", profileConfigured: true },
      { ...BOTS[1], profileConfigured: true },
    ]);
    const status = await window.openbot.agent.getStatus();
    vi.mocked(window.openbot.agent.getStatus).mockResolvedValue({
      ...status,
      providers: [
        { id: "codex", state: "available", version: "0.144.1", message: null },
        {
          id: "claude",
          state: "sign-in-required",
          version: "2.1.326",
          message: "Claude needs its own login",
        },
      ],
    });
    render(() => <App />);
    await screen.findByText("Claude needs its own login");
    expect(screen.getByLabelText("Message Chief")).toHaveAttribute("contenteditable", "false");
    expect(screen.getByRole("button", { name: "Agent model: Claude Opus 5" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: /Sales Outbound/ }));
    await screen.findByRole("heading", { name: "Sales Outbound" });
    await waitFor(() =>
      expect(screen.getByLabelText("Message Sales Outbound")).toHaveAttribute(
        "contenteditable",
        "true",
      ),
    );
    expect(screen.queryByText("Claude needs its own login")).not.toBeInTheDocument();
    expect(window.openbot.agent.sendMessage).not.toHaveBeenCalled();
  });

  it("refreshes a Claude agent when it connects while Codex was already ready", async () => {
    vi.mocked(window.openbot.agent.listBots).mockResolvedValue([
      { ...BOTS[0], model: "claude-opus-5", profileConfigured: true },
    ]);
    const status = await window.openbot.agent.getStatus();
    vi.mocked(window.openbot.agent.getStatus).mockResolvedValue({
      ...status,
      providers: [
        { id: "codex", state: "available", version: "0.144.1", message: null },
        {
          id: "claude",
          state: "sign-in-required",
          version: "2.1.326",
          message: "Awaiting Claude login",
        },
      ],
    });
    render(() => <App />);
    await screen.findByText("Awaiting Claude login");
    const previousReads = vi.mocked(window.openbot.agent.readConversation).mock.calls.length;
    vi.mocked(window.openbot.agent.readConversation).mockResolvedValue({
      botId: "chief",
      threadId: "claude-thread",
      activeTurnId: null,
      revision: 1,
      messages: [
        {
          id: "claude-history",
          author: "assistant",
          text: "Claude history recovered independently",
          createdAt: "2026-11-26T20:00:00Z",
          status: "completed",
        },
      ],
    });
    emitAgentEvent?.({
      type: "status",
      status: {
        ...status,
        providers: [
          { id: "codex", state: "available", version: "0.144.1", message: null },
          { id: "claude", state: "available", version: "2.1.326", message: null },
        ],
      },
    });
    expect(await screen.findByText("Claude history recovered independently")).toBeInTheDocument();
    expect(window.openbot.agent.readConversation).toHaveBeenCalledTimes(previousReads + 1);
    expect(screen.getByLabelText("Message Chief")).toHaveAttribute("contenteditable", "true");
  });

  it("shows and selects newly discovered model IDs without the legacy allowlist", async () => {
    vi.mocked(window.openbot.agent.listBots).mockResolvedValue([
      { ...BOTS[0], profileConfigured: true },
    ]);
    vi.mocked(window.openbot.agent.listModels).mockResolvedValue([
      {
        id: "codex-test-model-next",
        name: "Codex next test model",
        description: "Synthetic catalog",
        isDefault: true,
        defaultReasoningEffort: "medium",
        supportedReasoningEfforts: ["medium"],
      },
      {
        id: "claude-opus-5-5",
        name: "Opus",
        description: "Synthetic catalog",
        isDefault: true,
        defaultReasoningEffort: "high",
        supportedReasoningEfforts: ["high"],
      },
    ]);
    render(() => <App />);
    await screen.findByRole("heading", { name: "Chief" });
    fireEvent.click(screen.getByRole("button", { name: /^Agent model:/ }));
    let picker = screen.getByRole("dialog", { name: "Choose agent model" });
    expect(within(picker).queryByRole("option", { name: "Luna, default" })).not.toBeInTheDocument();
    fireEvent.click(within(picker).getByRole("option", { name: "Codex next test model, default" }));
    await waitFor(() =>
      expect(window.openbot.agent.updateBot).toHaveBeenLastCalledWith({
        botId: "chief",
        model: "codex-test-model-next",
        reasoningEffort: "medium",
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: /^Agent model:/ }));
    picker = screen.getByRole("dialog", { name: "Choose agent model" });
    fireEvent.click(within(picker).getByRole("tab", { name: /^Claude:/ }));
    fireEvent.click(within(picker).getByRole("option", { name: "Opus 5.5, default" }));
    await waitFor(() =>
      expect(window.openbot.agent.updateBot).toHaveBeenLastCalledWith({
        botId: "chief",
        model: "claude-opus-5-5",
        reasoningEffort: "high",
      }),
    );
    expect(window.openbot.agent.sendMessage).not.toHaveBeenCalled();
  });

  it("shows unavailable providers without allowing their models", async () => {
    vi.mocked(window.openbot.agent.getStatus).mockResolvedValueOnce({
      phase: "ready",
      cliVersion: "0.144.1",
      auth: { kind: "chatgpt", email: "norbert@example.com" },
      providers: [
        { id: "codex", state: "available", version: "0.144.1", message: null },
        {
          id: "claude",
          state: "not-installed",
          version: null,
          message: "Claude CLI was not found.",
        },
      ],
      capabilities: { chat: "ready", browser: "ready", computerUse: "ready" },
      message: null,
      fullAccess: true,
    });
    render(() => <App />);
    await screen.findByRole("heading", { name: "Chief" });

    await fireEvent.click(screen.getByRole("button", { name: "Agent model: Luna" }));
    const picker = screen.getByRole("dialog", { name: "Choose agent model" });
    await fireEvent.click(
      within(picker).getByRole("tab", { name: /Claude: Claude CLI was not found/ }),
    );
    expect(within(picker).getByText("Claude CLI was not found.")).toBeInTheDocument();
    expect(within(picker).getByRole("option", { name: "Claude Opus 5, default" })).toBeDisabled();
    expect(window.openbot.agent.updateBot).not.toHaveBeenCalled();
  });

  it("rolls back a failed header model change and reports the error", async () => {
    vi.mocked(window.openbot.agent.updateBot).mockRejectedValueOnce(new Error("Provider failed"));
    render(() => <App />);
    await screen.findByRole("heading", { name: "Chief" });
    await screen.findByRole("button", { name: "Onboarding model: Luna" });

    await fireEvent.click(screen.getByRole("button", { name: "Agent model: Luna" }));
    await fireEvent.click(screen.getByRole("option", { name: "Sol" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not change model. Try again.",
    );
    expect(screen.getByRole("button", { name: "Agent model: Luna" })).toBeEnabled();
    expect(
      screen.queryByRole("listbox", { name: "What do you want me helping with most?" }),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText("Message Chief")).toHaveAttribute("contenteditable", "false");
  });

  it("locks the header model picker during active work", async () => {
    render(() => <App />);
    await screen.findByRole("heading", { name: "Chief" });
    const trigger = screen.getByRole("button", { name: "Agent model: Luna" });

    emitAgentEvent?.({
      type: "turn-started",
      botId: "chief",
      threadId: "thread-chief",
      turnId: "turn-1",
    });
    await waitFor(() => expect(trigger).toBeDisabled());
    expect(trigger).toHaveAttribute(
      "title",
      "Wait for the current work to finish before changing models.",
    );

    emitAgentEvent?.({
      type: "turn-completed",
      botId: "chief",
      threadId: "thread-chief",
      turnId: "turn-1",
      status: "completed",
    });
    await waitFor(() => expect(trigger).toBeEnabled());
  });

  it("supports picker keyboard navigation and outside dismissal", async () => {
    render(() => <App />);
    await screen.findByRole("heading", { name: "Chief" });
    const trigger = screen.getByRole("button", { name: "Agent model: Luna" });

    await fireEvent.click(trigger);
    const picker = screen.getByRole("dialog", { name: "Choose agent model" });
    const codex = within(picker).getByRole("tab", { name: /^Codex:/ });
    await fireEvent.keyDown(codex, { key: "ArrowUp" });
    const claude = within(picker).getByRole("tab", { name: /^Claude:/ });
    expect(claude).toHaveFocus();
    expect(claude).toHaveAttribute("aria-selected", "true");

    await fireEvent.keyDown(picker, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Choose agent model" })).not.toBeInTheDocument();
    await fireEvent.click(trigger);
    expect(screen.getByRole("dialog", { name: "Choose agent model" })).toBeInTheDocument();
    await fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("dialog", { name: "Choose agent model" })).not.toBeInTheDocument();
  });

  it("edits the persisted model and thinking level in agent settings", async () => {
    render(() => <App />);
    await screen.findByRole("heading", { name: "Chief" });
    await fireEvent.click(screen.getByRole("button", { name: "View agent settings" }));

    const settings = screen.getByRole("complementary", { name: "Agent settings" });
    const thinking = within(settings).getByRole("combobox", { name: "Agent reasoning level" });
    expect(within(settings).getByRole("button", { name: "Agent model: Luna" })).toBeEnabled();
    expect(thinking).toHaveValue("medium");

    await fireEvent.click(within(settings).getByRole("button", { name: "Agent model: Luna" }));
    let picker = within(settings).getByRole("dialog", { name: "Choose agent model" });
    await fireEvent.click(within(picker).getByRole("tab", { name: /^Claude:/ }));
    await fireEvent.click(within(picker).getByRole("option", { name: "Claude Opus 5, default" }));
    await waitFor(() =>
      expect(window.openbot.agent.updateBot).toHaveBeenCalledWith({
        botId: "chief",
        model: "claude-opus-5",
        reasoningEffort: "medium",
      }),
    );
    expect(
      within(settings).getByRole("button", { name: "Agent model: Claude Opus 5" }),
    ).toBeEnabled();

    await fireEvent.click(
      within(settings).getByRole("button", { name: "Agent model: Claude Opus 5" }),
    );
    picker = within(settings).getByRole("dialog", { name: "Choose agent model" });
    await fireEvent.click(within(picker).getByRole("tab", { name: /^Codex:/ }));
    await fireEvent.click(within(picker).getByRole("option", { name: "Sol" }));
    await fireEvent.change(thinking, { target: { value: "xhigh" } });
    await waitFor(() =>
      expect(window.openbot.agent.updateBot).toHaveBeenLastCalledWith({
        botId: "chief",
        reasoningEffort: "xhigh",
      }),
    );
  });

  it("keeps provider choices separate for each agent profile", async () => {
    render(() => <App />);
    await screen.findByRole("heading", { name: "Chief" });
    await fireEvent.click(screen.getByRole("button", { name: "View agent settings" }));
    let settings = screen.getByRole("complementary", { name: "Agent settings" });
    await fireEvent.click(within(settings).getByRole("button", { name: "Agent model: Luna" }));
    let picker = within(settings).getByRole("dialog", { name: "Choose agent model" });
    await fireEvent.click(within(picker).getByRole("tab", { name: /^Claude:/ }));
    await fireEvent.click(within(picker).getByRole("option", { name: "Claude Opus 5, default" }));

    await fireEvent.click(screen.getByRole("button", { name: /Sales Outbound/ }));
    await fireEvent.click(screen.getByRole("button", { name: "View agent settings" }));
    settings = screen.getByRole("complementary", { name: "Agent settings" });
    expect(within(settings).getByRole("button", { name: "Agent model: Luna" })).toBeEnabled();

    await fireEvent.click(within(settings).getByRole("button", { name: "Agent model: Luna" }));
    picker = within(settings).getByRole("dialog", { name: "Choose agent model" });
    await fireEvent.click(within(picker).getByRole("tab", { name: /^Claude:/ }));
    await fireEvent.click(within(picker).getByRole("option", { name: "Claude Opus 5, default" }));
    await waitFor(() =>
      expect(window.openbot.agent.updateBot).toHaveBeenCalledWith({
        botId: "sales-outbound",
        model: "claude-opus-5",
        reasoningEffort: "medium",
      }),
    );
  });

  it("shows provider availability during onboarding", async () => {
    vi.mocked(window.openbot.agent.getStatus).mockResolvedValueOnce({
      phase: "ready",
      cliVersion: "0.144.1",
      auth: { kind: "chatgpt", email: "norbert@example.com" },
      providers: [
        { id: "codex", state: "available", version: "0.144.1", message: null },
        {
          id: "claude",
          state: "not-installed",
          version: null,
          message: "Claude CLI was not found.",
        },
      ],
      capabilities: { chat: "ready", browser: "ready", computerUse: "ready" },
      message: null,
      fullAccess: true,
    });
    render(() => <App />);

    const trigger = await screen.findByRole("button", { name: "Onboarding model: Luna" });
    await fireEvent.click(trigger);
    const picker = screen.getByRole("dialog", { name: "Choose agent model" });
    expect(within(picker).getByRole("tab", { name: /^Codex: 0.144.1/ })).toBeEnabled();
    const claude = within(picker).getByRole("tab", {
      name: "Claude: Claude CLI was not found.",
    });
    expect(claude).toBeEnabled();

    await fireEvent.click(claude);
    expect(within(picker).getByText("Claude CLI was not found.")).toBeInTheDocument();
    expect(within(picker).getByRole("option", { name: "Claude Opus 5, default" })).toBeDisabled();
  });

  it("does not remount settings or discard an in-progress edit on bot list refresh", async () => {
    render(() => <App />);
    await screen.findByRole("heading", { name: "Chief" });
    await fireEvent.click(screen.getByRole("button", { name: "View agent settings" }));
    const name = screen.getByRole("textbox", { name: "Agent name" });
    await fireEvent.input(name, { target: { value: "Draft coordinator name" } });

    emitAgentEvent?.({
      type: "bots-changed",
      bots: BOTS.map((bot) =>
        bot.id === "chief" ? { ...bot, preview: "A new backend preview" } : bot,
      ),
    });

    expect(screen.getByRole("textbox", { name: "Agent name" })).toHaveValue(
      "Draft coordinator name",
    );
  });

  it("fully hides and restores the left sidebar without losing its width", async () => {
    render(() => <App />);
    await screen.findByRole("heading", { name: "Chief" });

    const frame = screen.getByRole("main", { name: "Conversation" }).closest(".app-frame");
    const sidebarToggle = screen.getByRole("button", { name: "Hide sidebar" });
    expect(sidebarToggle).toHaveClass("sidebar-icon-button");
    expect(sidebarToggle).toHaveAttribute("aria-expanded", "true");
    await fireEvent.click(sidebarToggle);

    expect(screen.queryByRole("complementary", { name: "Bot navigation" })).not.toBeInTheDocument();
    expect(
      screen.queryByRole("separator", { name: "Resize left sidebar" }),
    ).not.toBeInTheDocument();
    expect(frame).toHaveClass("app-frame-sidebar-collapsed");
    expect(frame).toHaveStyle("--left-panel-width: 0px");
    expect(window.localStorage.getItem("openbot:left-panel-collapsed")).toBe("true");
    const restoreSidebar = screen.getByRole("button", { name: "Show sidebar" });
    expect(restoreSidebar).toHaveClass("sidebar-icon-button");
    expect(restoreSidebar).toHaveAttribute("aria-expanded", "false");

    await fireEvent.click(restoreSidebar);

    expect(screen.getByRole("complementary", { name: "Bot navigation" })).toBeInTheDocument();
    expect(screen.getByRole("separator", { name: "Resize left sidebar" })).toHaveAttribute(
      "aria-valuenow",
      "275",
    );
    expect(frame).not.toHaveClass("app-frame-sidebar-collapsed");
    expect(window.localStorage.getItem("openbot:left-panel-collapsed")).toBe("false");
    expect(screen.getByRole("button", { name: "Hide sidebar" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  });

  it("shows a stable indicator while an agent controls the embedded browser", async () => {
    render(() => <App />);
    await screen.findByRole("heading", { name: "Chief" });
    emitAgentEvent?.({
      type: "browser-changed",
      tabs: [
        {
          id: "tab-1",
          title: "Local smoke page",
          url: "http://127.0.0.1:4321",
          loading: false,
          ownerThreadId: "thread-chief",
          ownerBotId: "chief",
        },
        {
          id: "tab-2",
          title: "Second page",
          url: "https://example.com/second",
          loading: false,
          ownerThreadId: "thread-chief",
          ownerBotId: "chief",
        },
        {
          id: "tab-3",
          title: "Third page",
          url: "https://example.com/third",
          loading: false,
          ownerThreadId: "thread-chief",
          ownerBotId: "chief",
        },
      ],
      activeTabId: "tab-1",
    });
    emitAgentEvent?.({
      type: "browser-control-changed",
      state: {
        sessions: [
          {
            id: "thread-chief:turn-1",
            threadId: "thread-chief",
            turnId: "turn-1",
            callId: "call-1",
            tabId: null,
            action: "type",
            phase: "acting",
            startedAt: "2026-08-12T10:00:00.000Z",
          },
        ],
      },
    });

    const controlledTab = await screen.findByRole("tab", {
      name: "Local smoke page, controlled by Chief",
    });
    expect(controlledTab.closest(".browser-tab-wrap")).toHaveClass("browser-tab-controlled");
    expect(screen.getByRole("complementary", { name: "Browser" })).toHaveClass(
      "browser-panel-controlled",
    );
    const browserTabStrip = document.querySelector(".browser-tab-strip");
    expect(browserTabStrip?.querySelectorAll(".browser-tab-wrap")).toHaveLength(3);
    expect(browserTabStrip?.lastElementChild).toBe(
      screen.getByRole("button", { name: "New browser tab" }),
    );
    expect(screen.queryByRole("button", { name: "Hide browser panel" })).not.toBeInTheDocument();
    await fireEvent.click(screen.getByRole("button", { name: "New browser tab" }));
    expect(window.openbot.browser.open).toHaveBeenCalledWith({
      url: "https://www.google.com",
      ownerThreadId: "thread-chief",
      ownerBotId: "chief",
    });
    expect(screen.queryByText("Typing…")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Chief is controlling the browser" }),
    ).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("button", { name: "Chief is controlling the browser" })).toHaveClass(
      "header-panel-toggle",
    );

    emitAgentEvent?.({
      type: "browser-control-changed",
      state: {
        sessions: [
          {
            id: "thread-chief:turn-1",
            threadId: "thread-chief",
            turnId: "turn-1",
            callId: "call-1",
            tabId: "tab-1",
            action: "type",
            phase: "waiting",
            startedAt: "2026-08-12T10:00:00.000Z",
          },
        ],
      },
    });
    expect(screen.getByRole("tab", { name: "Local smoke page, controlled by Chief" })).toBe(
      controlledTab,
    );

    emitAgentEvent?.({ type: "browser-control-changed", state: { sessions: [] } });
    await waitFor(() =>
      expect(
        screen.queryByRole("tab", { name: "Local smoke page, controlled by Chief" }),
      ).not.toBeInTheDocument(),
    );
    expect(screen.getByRole("tab", { name: "Local smoke page" })).toBe(controlledTab);
    expect(controlledTab.closest(".browser-tab-wrap")).not.toHaveClass("browser-tab-controlled");
    expect(screen.getByRole("complementary", { name: "Browser" })).not.toHaveClass(
      "browser-panel-controlled",
    );
  });

  it("updates embedded browser bounds when the window moves browser surface", async () => {
    render(() => <App />);
    await screen.findByRole("heading", { name: "Chief" });
    emitAgentEvent?.({
      type: "browser-changed",
      tabs: [
        {
          id: "tab-resize",
          title: "Resize test",
          url: "https://example.com",
          loading: false,
          ownerThreadId: "thread-chief",
          ownerBotId: "chief",
        },
      ],
      activeTabId: "tab-resize",
    });
    await fireEvent.click(screen.getByRole("button", { name: "Open computer" }));
    const surface = document.querySelector(".browser-surface");
    if (!(surface instanceof HTMLElement)) throw new Error("Browser surface was not rendered.");
    await waitFor(() =>
      expect(window.openbot.browser.setVisible).toHaveBeenCalledWith(
        expect.objectContaining({ visible: true }),
      ),
    );
    vi.mocked(window.openbot.browser.setVisible).mockClear();
    vi.spyOn(surface, "getBoundingClientRect").mockReturnValue({
      x: 640,
      y: 73,
      width: 380,
      height: 600,
      top: 73,
      right: 1020,
      bottom: 673,
      left: 640,
      toJSON: () => ({}),
    });

    window.dispatchEvent(new Event("resize"));

    await waitFor(() =>
      expect(window.openbot.browser.setVisible).toHaveBeenLastCalledWith({
        visible: true,
        bounds: { x: 640, y: 73, width: 380, height: 600 },
      }),
    );
  });

  it("closes settings on agent switch but restores browser panels", async () => {
    render(() => <App />);
    await screen.findByRole("heading", { name: "Chief" });

    await fireEvent.click(screen.getByRole("button", { name: "View agent settings" }));
    expect(screen.getByRole("complementary", { name: "Agent settings" })).toBeInTheDocument();

    await fireEvent.click(screen.getByRole("button", { name: /Sales Outbound/ }));
    expect(screen.queryByRole("complementary", { name: "Agent settings" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open computer" })).toBeInTheDocument();

    await fireEvent.click(screen.getByRole("button", { name: "Open computer" }));
    expect(screen.getByRole("complementary", { name: "Browser" })).toBeInTheDocument();

    await fireEvent.click(screen.getByRole("button", { name: /Chief/ }));
    expect(screen.queryByRole("complementary", { name: "Agent settings" })).not.toBeInTheDocument();
    expect(screen.queryByRole("complementary", { name: "Browser" })).not.toBeInTheDocument();

    await fireEvent.click(screen.getByRole("button", { name: /Sales Outbound/ }));
    expect(screen.getByRole("complementary", { name: "Browser" })).toBeInTheDocument();
  });

  it("queues from the composer and clears only after success", async () => {
    render(() => <App />);
    await confirmOnboardingModel();
    const composer = await screen.findByRole("textbox", { name: "Message Chief" });
    composer.textContent = "Run this Monday";
    await fireEvent.input(composer);
    await fireEvent.keyDown(composer, { key: "Enter" });
    await waitFor(() =>
      expect(window.openbot.agent.sendMessage).toHaveBeenCalledWith({
        botId: "chief",
        text: "Run this Monday",
        attachmentDraftIds: [],
      }),
    );
    await waitFor(() => expect(composer).toHaveTextContent(""));
  });

  it("shows the first queued message and closes onboarding when the send event arrives", async () => {
    vi.mocked(window.openbot.agent.sendMessage).mockImplementationOnce(async (input) => {
      emitAgentEvent?.({
        type: "conversation",
        snapshot: {
          botId: input.botId,
          threadId: "thread-chief",
          activeTurnId: null,
          revision: 1,
          messages: [
            {
              id: "delivery-visible",
              author: "user",
              text: input.text,
              createdAt: "2026-08-14T12:00:00.000Z",
              status: "completed",
              delivery: { id: "delivery-visible", status: "queued", position: 1 },
            },
          ],
        },
      });
      return {
        messageId: "message-visible",
        deliveries: [
          { id: "delivery-visible", recipientBotId: input.botId, status: "queued", position: 1 },
        ],
      };
    });

    render(() => <App />);
    await confirmOnboardingModel();
    const composer = await screen.findByRole("textbox", { name: "Message Chief" });
    composer.textContent = "Show this message";
    await fireEvent.input(composer);
    await fireEvent.keyDown(composer, { key: "Enter" });

    expect(
      await screen.findByText("Show this message", { selector: ".message-copy" }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByText("Choose a model to get started.")).not.toBeInTheDocument();
      expect(
        screen.queryByRole("listbox", { name: "What do you want me helping with most?" }),
      ).not.toBeInTheDocument();
    });
  });

  it("replies to a message through the composer and keeps the reference in the queued input", async () => {
    render(() => <App />);
    await screen.findByRole("heading", { name: "Chief" });
    emitAgentEvent?.({
      type: "conversation",
      snapshot: {
        botId: "chief",
        threadId: "thread-chief",
        activeTurnId: null,
        revision: 1,
        messages: [
          {
            id: "assistant-1",
            author: "assistant",
            text: "Should I prepare the report?",
            createdAt: "2026-08-12T10:00:00.000Z",
            status: "completed",
          },
        ],
      },
    });

    await screen.findByText("Should I prepare the report?");
    await fireEvent.click(screen.getByRole("button", { name: "Reply to Agent message" }));
    expect(screen.getByText("Replying to Agent")).toBeInTheDocument();

    const composer = screen.getByRole("textbox", { name: "Message Chief" });
    composer.textContent = "Yes, today please";
    await fireEvent.input(composer);
    await fireEvent.keyDown(composer, { key: "Enter" });
    await waitFor(() =>
      expect(window.openbot.agent.sendMessage).toHaveBeenCalledWith({
        botId: "chief",
        text: "Yes, today please",
        attachmentDraftIds: [],
        replyToMessageId: "assistant-1",
      }),
    );
    await waitFor(() => expect(screen.queryByText("Replying to Agent")).not.toBeInTheDocument());
  });

  it("reacts and copies from agent hover actions", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    render(() => <App />);
    await screen.findByRole("heading", { name: "Chief" });
    emitAgentEvent?.({
      type: "conversation",
      snapshot: {
        botId: "chief",
        threadId: "thread-chief",
        activeTurnId: null,
        revision: 1,
        messages: [
          {
            id: "assistant-actions",
            author: "assistant",
            text: "Ready to ship.",
            createdAt: "2026-08-12T10:00:00.000Z",
            status: "completed",
          },
        ],
      },
    });

    await screen.findByText("Ready to ship.");
    await fireEvent.click(screen.getByRole("button", { name: "Add reaction" }));
    await fireEvent.click(screen.getByRole("menuitemradio", { name: "React with ❤️" }));
    expect(window.openbot.agent.setMessageReaction).toHaveBeenCalledWith({
      botId: "chief",
      messageId: "assistant-actions",
      emoji: "❤️",
    });

    await fireEvent.click(screen.getByRole("button", { name: "More message actions" }));
    await fireEvent.click(screen.getByRole("menuitem", { name: "Copy" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("Ready to ship."));
  });

  it("shows agent activity without replaying existing message entrances", async () => {
    render(() => <App />);
    await screen.findByRole("heading", { name: "Chief" });
    const createdAt = "2026-08-12T10:00:00.000Z";
    emitAgentEvent?.({
      type: "conversation",
      snapshot: {
        botId: "chief",
        threadId: "thread-chief",
        activeTurnId: null,
        revision: 1,
        messages: [
          {
            id: "delivery-live",
            author: "user",
            text: "Do the work",
            createdAt,
            status: "completed",
            delivery: { id: "delivery-live", status: "queued", position: 1 },
          },
        ],
      },
    });
    const firstMessage = await screen.findByText("Do the work");
    const firstMessageEntry = firstMessage.closest(".message-entry");
    expect(firstMessageEntry).not.toHaveClass("message-entry-animated");

    emitAgentEvent?.({
      type: "turn-started",
      botId: "chief",
      threadId: "thread-chief",
      turnId: "turn-live",
    });
    const workingIndicator = await screen.findByRole("status", { name: "Chief is working" });

    emitAgentEvent?.({
      type: "conversation",
      snapshot: {
        botId: "chief",
        threadId: "thread-chief",
        activeTurnId: "turn-live",
        revision: 2,
        messages: [
          {
            id: "delivery-live",
            author: "user",
            text: "Do the work",
            createdAt,
            status: "completed",
            delivery: { id: "delivery-live", status: "running", position: null },
          },
        ],
      },
    });
    expect(screen.getByText("Do the work").closest(".message-entry")).toBe(firstMessageEntry);
    expect(screen.getByText("Do the work").closest(".user-bubble")).not.toHaveTextContent(
      "Working",
    );

    emitAgentEvent?.({
      type: "conversation",
      snapshot: {
        botId: "chief",
        threadId: "thread-chief",
        activeTurnId: "turn-live",
        revision: 3,
        messages: [
          {
            id: "delivery-live",
            author: "user",
            text: "Do the work",
            createdAt,
            status: "completed",
            delivery: { id: "delivery-live", status: "running", position: null },
          },
          {
            id: "assistant-live",
            author: "assistant",
            text: "I am on it",
            createdAt: "2026-08-12T10:00:01.000Z",
            status: "streaming",
          },
        ],
      },
    });
    const streamingAnswer = await screen.findByText("I am on it");
    const streamingBubble = streamingAnswer.closest(".bot-bubble");
    expect(streamingAnswer.closest(".message-entry")).toHaveClass("message-entry-animated");
    expect(streamingBubble).toHaveClass("bot-bubble-streaming");
    expect(screen.queryByText("Typing…")).not.toBeInTheDocument();
    expect(screen.getByRole("status", { name: "Chief is working" })).toBe(workingIndicator);

    emitAgentEvent?.({
      type: "conversation-delta",
      botId: "chief",
      threadId: "thread-chief",
      turnId: "turn-live",
      messageId: "assistant-live",
      delta: " now",
      createdAt: "2026-08-12T10:00:01.000Z",
      revision: 4,
    });
    const updatedStreamingAnswer = await screen.findByText("I am on it now");
    expect(updatedStreamingAnswer.closest(".bot-bubble")).toBe(streamingBubble);
    expect(screen.getByText("Do the work").closest(".message-entry")).toBe(firstMessageEntry);
    expect(screen.getByRole("status", { name: "Chief is working" })).toBe(workingIndicator);

    for (const [revision, text] of [
      [5, "I am on it now, first buffered delta"],
      [6, "I am on it now, final buffered delta"],
    ] as const) {
      emitAgentEvent?.({
        type: "conversation",
        snapshot: {
          botId: "chief",
          threadId: "thread-chief",
          activeTurnId: "turn-live",
          revision,
          messages: [
            {
              id: "delivery-live",
              author: "user",
              text: "Do the work",
              createdAt,
              status: "completed",
              delivery: { id: "delivery-live", status: "running", position: null },
            },
            {
              id: "assistant-live",
              author: "assistant",
              text,
              createdAt: "2026-08-12T10:00:01.000Z",
              status: "streaming",
            },
          ],
        },
      });
    }
    const bufferedAnswer = await screen.findByText("I am on it now, final buffered delta");
    expect(bufferedAnswer.closest(".bot-bubble")).toBe(streamingBubble);
    expect(screen.queryByText("I am on it now, first buffered delta")).not.toBeInTheDocument();

    emitAgentEvent?.({
      type: "turn-completed",
      botId: "chief",
      threadId: "thread-chief",
      turnId: "turn-live",
      status: "completed",
    });
    await waitFor(() =>
      expect(screen.queryByRole("status", { name: "Chief is working" })).not.toBeInTheDocument(),
    );
    expect(document.querySelector(".agent-activity-entry")).toBe(workingIndicator);
    expect(workingIndicator).toHaveAttribute("aria-hidden", "true");
  });

  it("groups commentary into a collapsed thinking disclosure", async () => {
    render(() => <App />);
    await screen.findByRole("heading", { name: "Chief" });
    emitAgentEvent?.({
      type: "conversation",
      snapshot: {
        botId: "chief",
        threadId: "thread-chief",
        activeTurnId: null,
        revision: 1,
        messages: [
          {
            id: "user-open",
            turnId: "turn-open",
            author: "user",
            text: "Open x.com",
            createdAt: "2026-08-12T10:00:00.000Z",
            status: "completed",
          },
          {
            id: "commentary-open",
            turnId: "turn-open",
            author: "assistant",
            text: "I’ll open x.com in the OpenBot browser.",
            createdAt: "2026-08-12T10:00:01.000Z",
            status: "completed",
            itemType: "commentary",
          },
          {
            id: "commentary-check",
            turnId: "turn-open",
            author: "assistant",
            text: "Checking that the page loaded.",
            createdAt: "2026-08-12T10:00:02.000Z",
            status: "completed",
            itemType: "commentary",
          },
          {
            id: "answer-open",
            turnId: "turn-open",
            author: "assistant",
            text: "Opened x.com.",
            createdAt: "2026-08-12T10:00:03.000Z",
            status: "completed",
            itemType: "final_answer",
          },
        ],
      },
    });

    const thinkingLabel = await screen.findByText("Thinking");
    const details = thinkingLabel.closest("details");
    expect(screen.getByText("I’ll open x.com in the OpenBot browser.")).not.toBeVisible();
    expect(screen.getByText("Checking that the page loaded.")).not.toBeVisible();
    expect(screen.getByText("Opened x.com.")).toBeVisible();
    expect(screen.getAllByText("Thinking")).toHaveLength(1);

    await fireEvent.click(thinkingLabel);
    expect(details).toHaveAttribute("open");
    expect(screen.getByText("I’ll open x.com in the OpenBot browser.")).toBeVisible();

    emitAgentEvent?.({
      type: "conversation",
      snapshot: {
        botId: "chief",
        threadId: "thread-chief",
        activeTurnId: null,
        revision: 2,
        messages: [
          {
            id: "user-open",
            turnId: "turn-open",
            author: "user",
            text: "Open x.com",
            createdAt: "2026-08-12T10:00:00.000Z",
            status: "completed",
          },
          {
            id: "answer-open",
            turnId: "turn-open",
            author: "assistant",
            text: "Opened x.com.",
            createdAt: "2026-08-12T10:00:03.000Z",
            status: "completed",
            itemType: "final_answer",
          },
        ],
      },
    });
    await waitFor(() => expect(screen.getByText("Thinking").closest("details")).toBe(details));
    expect(screen.getByText("I’ll open x.com in the OpenBot browser.")).toBeVisible();
  });

  it("keeps text and attachments when enqueue fails", async () => {
    vi.mocked(window.openbot.agent.sendMessage).mockRejectedValueOnce(
      new Error("Mailbox unavailable"),
    );
    render(() => <App />);
    await confirmOnboardingModel();
    const composer = await screen.findByRole("textbox", { name: "Message Chief" });
    composer.textContent = "Retry me";
    await fireEvent.input(composer);
    await fireEvent.keyDown(composer, { key: "Enter" });
    expect(await screen.findByText("Mailbox unavailable")).toBeInTheDocument();
    expect(composer).toHaveTextContent("Retry me");
  });

  it("supports picker and attachment-only messages", async () => {
    vi.mocked(window.openbot.agent.chooseAttachments).mockResolvedValueOnce([
      attachment("draft-1", "brief.pdf", "pdf"),
    ]);
    render(() => <App />);
    await screen.findByRole("heading", { name: "Chief" });
    await confirmOnboardingModel();
    await fireEvent.click(screen.getByRole("button", { name: "Attach a file" }));
    await fireEvent.click(screen.getByRole("button", { name: "Attach files" }));
    expect(await screen.findByText("brief.pdf")).toBeInTheDocument();
    await fireEvent.click(screen.getByRole("button", { name: "Send message" }));
    await waitFor(() =>
      expect(window.openbot.agent.sendMessage).toHaveBeenCalledWith({
        botId: "chief",
        text: "",
        attachmentDraftIds: ["draft-1"],
      }),
    );
  });

  it("adds pathless pasted images reported by preload", async () => {
    render(() => <App />);
    await screen.findByRole("heading", { name: "Chief" });
    emitAttachmentImport?.({ type: "started", requestId: "paste-1" });
    emitAttachmentImport?.({
      type: "completed",
      requestId: "paste-1",
      attachments: [attachment("pasted-1", "pasted.png", "image")],
    });
    expect(await screen.findByText("pasted.png")).toBeInTheDocument();
  });

  it("keeps an asynchronous pasted attachment with the bot that received the paste", async () => {
    render(() => <App />);
    await screen.findByRole("heading", { name: "Chief" });
    emitAttachmentImport?.({ type: "started", requestId: "paste-switch" });
    await fireEvent.click(screen.getByRole("button", { name: /Sales Outbound/ }));
    emitAttachmentImport?.({
      type: "completed",
      requestId: "paste-switch",
      attachments: [attachment("pasted-switch", "for-chief.png", "image")],
    });

    expect(screen.queryByText("for-chief.png")).not.toBeInTheDocument();
    await fireEvent.click(screen.getByRole("button", { name: /Chief/ }));
    expect(await screen.findByText("for-chief.png")).toBeInTheDocument();
  });

  it("keeps each team's queue inside its project and controls the unvisited recipient's queue", async () => {
    vi.mocked(window.openbot.agent.listProjects).mockResolvedValue([
      { id: "p1", name: "Leonidas", folder: "C:/Projects/leonidas", createdAt: "2026-11-27" },
      { id: "p2", name: "Loja", folder: "C:/Projects/loja", createdAt: "2026-11-27" },
    ]);
    vi.mocked(window.openbot.agent.listBots).mockResolvedValue([
      { ...BOTS[0], projectId: "p1" },
      { ...BOTS[1], projectId: "p1" },
      { ...BOTS[1], id: "store-worker", name: "Store worker", projectId: "p2" },
    ]);
    vi.mocked(window.openbot.agent.listQueue).mockImplementation(async (botId) => ({
      botId,
      paused: botId === "sales-outbound",
      deliveries:
        botId === "chief"
          ? []
          : [
              {
                id: `delivery-${botId}`,
                messageId: `message-${botId}`,
                recipientBotId: botId,
                sender: { kind: "user" },
                text: botId === "sales-outbound" ? "Review the GPU queue" : "Review store checkout",
                attachments: [],
                replyToMessageId: null,
                status: "queued",
                position: 1,
                turnId: null,
                error: null,
                createdAt: "2026-11-27T10:00:00Z",
              },
            ],
    }));
    render(() => <App />);
    await screen.findByRole("heading", { name: "Chief" });
    const project = screen.getByRole("region", { name: "Leonidas" });
    await fireEvent.click(within(project).getByRole("tab", { name: "Queue" }));
    let queue = within(project).getByLabelText("Queue of Leonidas");
    await waitFor(() => expect(queue.querySelector(".project-queue-count")).toHaveTextContent("1"));
    const summary = queue.querySelector("summary");
    if (!summary) throw Error("Missing project queue");
    await fireEvent.click(summary);
    expect(queue).toHaveAttribute("open");
    emitAgentEvent?.({ type: "bots-changed", bots: await window.openbot.agent.listBots() });
    queue = screen.getByLabelText("Queue of Leonidas");
    expect(queue).toHaveAttribute("open");
    expect(queue.querySelector(".project-queue-preview")).toHaveTextContent("Review the GPU queue");
    expect(within(queue).queryByText("Review store checkout")).not.toBeInTheDocument();
    expect(document.querySelector(".composer-wrap .agent-queue-bar")).toBeNull();
    await fireEvent.click(
      within(queue).getByRole("button", { name: "Cancel queued message 1 for Sales Outbound" }),
    );
    expect(window.openbot.agent.cancelQueuedMessage).toHaveBeenCalledWith({
      botId: "sales-outbound",
      deliveryId: "delivery-sales-outbound",
    });
    await fireEvent.click(within(queue).getByRole("button", { name: "Resume queue" }));
    expect(window.openbot.agent.setQueuePaused).toHaveBeenCalledWith({
      botId: "sales-outbound",
      paused: false,
    });
    emitAgentEvent?.({
      type: "queue-changed",
      snapshot: { botId: "sales-outbound", paused: false, deliveries: [] },
    });
    expect(queue.querySelector(".project-queue-count")).toHaveTextContent("0");
    expect(within(queue).getByText("No pending messages")).toBeInTheDocument();
    expect(window.openbot.agent.sendMessage).not.toHaveBeenCalled();
  });

  it("lets the user choose a conversation background and pause character reactions without sending a message", async () => {
    render(() => <App />);
    await screen.findByRole("heading", { name: "Chief" });
    await fireEvent.click(screen.getByRole("button", { name: "Conversation appearance" }));
    const menu = screen.getByRole("dialog", { name: "Conversation appearance" });
    await fireEvent.click(within(menu).getByRole("button", { name: "Soft aurora" }));
    expect(screen.getByRole("main", { name: "Conversation" })).toHaveAttribute(
      "data-wallpaper",
      "aurora",
    );
    expect(
      JSON.parse(localStorage.getItem("alpha.conversationAppearance") ?? "{}").background,
    ).toBe("aurora");
    const motion = within(menu).getByRole("checkbox", { name: /Character reactions/ });
    await fireEvent.click(motion);
    expect(document.querySelector(".bot-avatar-motion-off")).not.toBeNull();
    expect(JSON.parse(localStorage.getItem("alpha.conversationAppearance") ?? "{}").reactions).toBe(
      false,
    );
    await fireEvent.click(within(menu).getByRole("button", { name: "Plain graphite" }));
    expect(screen.getByRole("main", { name: "Conversation" })).toHaveAttribute(
      "data-wallpaper",
      "plain",
    );
    await fireEvent.click(within(menu).getByRole("button", { name: "Cozy studio" }));
    await fireEvent.click(motion);
    await fireEvent.keyDown(menu, { key: "Escape" });
    expect(
      screen.queryByRole("dialog", { name: "Conversation appearance" }),
    ).not.toBeInTheDocument();
    expect(window.openbot.agent.sendMessage).not.toHaveBeenCalled();
  });

  it("shows actual work and input states in the conversation header", async () => {
    render(() => <App />);
    await screen.findByRole("heading", { name: "Chief" });
    const title = screen.getByRole("button", { name: "View agent settings" });
    expect(title).toHaveTextContent("Ready");
    emitAgentEvent?.({
      type: "turn-started",
      botId: "chief",
      threadId: "thread-chief",
      turnId: "actual-turn",
    });
    expect(title).toHaveTextContent("Working");
    emitAgentEvent?.({
      type: "turn-completed",
      botId: "chief",
      threadId: "thread-chief",
      turnId: "actual-turn",
      status: "completed",
    });
    expect(title).toHaveTextContent("Completed");
    expect(title.querySelector(".bot-avatar-responded")).not.toBeNull();
    emitAgentEvent?.({
      type: "prompt",
      botId: "chief",
      requestId: "input-request",
      threadId: "thread-chief",
      turnId: "actual-turn",
      questions: [
        {
          id: "choice",
          isSecret: false,
          header: "Choice",
          question: "Choose a direction",
          options: [{ label: "Continue", description: "Continue the task" }],
        },
      ],
    });
    expect(title).toHaveTextContent("Needs your input");
  });

  it("keeps project views independent and shows real work, waiting and attention counts", async () => {
    vi.mocked(window.openbot.agent.listProjects).mockResolvedValue([
      { id: "p1", name: "Studio", folder: "C:/Studio", createdAt: "2026-11-27" },
    ]);
    vi.mocked(window.openbot.agent.listBots).mockResolvedValue(
      BOTS.map((bot) => ({ ...bot, projectId: "p1" })),
    );
    vi.mocked(window.openbot.agent.listQueue).mockImplementation(async (botId) => ({
      botId,
      paused: botId === "sales-outbound",
      deliveries: [
        {
          id: `d-${botId}`,
          messageId: `m-${botId}`,
          recipientBotId: botId,
          sender: { kind: "user" },
          text: "Actual queued work",
          attachments: [],
          replyToMessageId: null,
          status: botId === "chief" ? "running" : "queued",
          position: botId === "chief" ? null : 1,
          turnId: null,
          error: null,
          createdAt: "2026-11-27T10:00:00Z",
        },
      ],
    }));
    render(() => <App />);
    const project = await screen.findByRole("region", { name: "Studio" });
    await fireEvent.click(within(project).getByRole("tab", { name: "Activity" }));
    const summary = await within(project).findByRole("region", { name: "Project summary" });
    await waitFor(() => expect(within(summary).getAllByText("1")).toHaveLength(3));
    expect(within(project).getByText("Recent messages")).toBeInTheDocument();
    await fireEvent.keyDown(within(project).getByRole("tab", { name: "Activity" }), {
      key: "ArrowLeft",
    });
    expect(within(project).getByRole("tab", { name: "Queue" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(within(project).getByLabelText("Queue of Studio")).toBeInTheDocument();
    await fireEvent.keyDown(within(project).getByRole("tab", { name: "Queue" }), { key: "Home" });
    expect(within(project).getByRole("tab", { name: "Agents" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("edits its own waiting message, retains the draft on refusal and saves without a new send", async () => {
    let currentText = "Original queued request";
    vi.mocked(window.openbot.agent.listProjects).mockResolvedValue([
      { id: "p1", name: "Studio", folder: "C:/Studio", createdAt: "2026-11-27" },
    ]);
    vi.mocked(window.openbot.agent.listBots).mockResolvedValue([{ ...BOTS[0], projectId: "p1" }]);
    vi.mocked(window.openbot.agent.listQueue).mockImplementation(async (botId) => ({
      botId,
      paused: true,
      deliveries: [
        {
          id: "edit-delivery",
          messageId: "edit-message",
          recipientBotId: botId,
          sender: { kind: "user" },
          text: currentText,
          attachments: [],
          replyToMessageId: null,
          status: "queued",
          position: 1,
          turnId: null,
          error: null,
          createdAt: "2026-11-27T10:00:00Z",
        },
      ],
    }));
    vi.mocked(window.openbot.agent.editQueuedMessage)
      .mockRejectedValueOnce(new Error("Only messages still waiting in the queue can be edited."))
      .mockImplementationOnce(async (input) => {
        currentText = input.text;
      });
    render(() => <App />);
    const project = await screen.findByRole("region", { name: "Studio" });
    await fireEvent.click(within(project).getByRole("tab", { name: "Queue" }));
    await fireEvent.click(
      await within(project).findByRole("button", { name: "Edit queued message 1 for Chief" }),
    );
    const editor = screen.getByRole("dialog", { name: "Edit queued message" });
    await fireEvent.input(within(editor).getByLabelText("Message text"), {
      target: { value: "Revised queued request" },
    });
    await fireEvent.click(within(editor).getByRole("button", { name: "Save changes" }));
    expect(await within(editor).findByRole("alert")).toHaveTextContent(
      "Only messages still waiting",
    );
    expect(within(editor).getByLabelText("Message text")).toHaveValue("Revised queued request");
    await fireEvent.click(within(editor).getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Edit queued message" })).not.toBeInTheDocument(),
    );
    expect(window.openbot.agent.editQueuedMessage).toHaveBeenLastCalledWith({
      botId: "chief",
      deliveryId: "edit-delivery",
      text: "Revised queued request",
      expectedText: "Original queued request",
    });
    await waitFor(() =>
      expect(project.querySelector(".project-queue-preview")).toHaveTextContent(
        "Revised queued request",
      ),
    );
    expect(window.openbot.agent.sendMessage).not.toHaveBeenCalled();
  });

  it("searches text and filenames, filters errors and jumps from a result to the real request", async () => {
    vi.mocked(window.openbot.agent.readConversation).mockImplementation(async (botId) => ({
      botId,
      threadId: "thread-chief",
      activeTurnId: null,
      revision: 1,
      messages: [
        {
          id: "request",
          author: "user",
          turnId: "t1",
          text: "Implement checkout",
          createdAt: "2026-11-27T10:00:00Z",
          status: "completed",
        },
        {
          id: "result",
          author: "assistant",
          turnId: "t1",
          text: "Checkout verified",
          createdAt: "2026-11-27T10:01:00Z",
          status: "completed",
        },
        {
          id: "report",
          author: "assistant",
          text: "Attached report",
          createdAt: "2026-11-27T10:02:00Z",
          status: "completed",
          attachments: [attachment("report", "report.pdf", "pdf")],
        },
        {
          id: "failure",
          author: "assistant",
          text: "Validation failed",
          createdAt: "2026-11-27T10:03:00Z",
          status: "failed",
        },
      ],
    }));
    render(() => <App />);
    await screen.findByRole("heading", { name: "Chief" });
    const search = screen.getByRole("searchbox", { name: "Search messages and files" });
    await fireEvent.keyDown(window, { key: "f", ctrlKey: true });
    expect(search).toHaveFocus();
    await fireEvent.input(search, { target: { value: "report.pdf" } });
    await waitFor(() => expect(document.querySelectorAll("[data-message-id]")).toHaveLength(1));
    expect(document.querySelector('[data-message-id="report"]')).not.toBeNull();
    await fireEvent.click(screen.getByRole("button", { name: "Clear search and filters" }));
    await fireEvent.change(screen.getByLabelText("Filter messages"), {
      target: { value: "errors" },
    });
    expect(document.querySelectorAll("[data-message-id]")).toHaveLength(1);
    expect(document.querySelector('[data-message-id="failure"]')).not.toBeNull();
    await fireEvent.change(screen.getByLabelText("Filter messages"), {
      target: { value: "results" },
    });
    const result = document.querySelector('[data-message-id="result"]');
    if (!result) throw Error("Missing result");
    await fireEvent.click(
      within(result as HTMLElement).getByRole("button", { name: "Go to original request" }),
    );
    expect(screen.getByLabelText("Filter messages")).toHaveValue("all");
    expect(document.querySelector('[data-message-id="request"]')).toHaveAttribute(
      "data-highlighted",
      "true",
    );
  });

  it("shows and controls queued work", async () => {
    render(() => <App />);
    await screen.findByRole("heading", { name: "Chief" });
    emitAgentEvent?.({
      type: "queue-changed",
      snapshot: {
        botId: "chief",
        paused: true,
        deliveries: [
          {
            id: "delivery-1",
            messageId: "message-1",
            recipientBotId: "chief",
            sender: { kind: "user" },
            text: "Later",
            attachments: [],
            replyToMessageId: null,
            status: "queued",
            position: 1,
            turnId: null,
            error: null,
            createdAt: new Date().toISOString(),
          },
        ],
      },
    });
    const queue = screen.getByRole("region", { name: "Message queue" });
    expect(queue).toHaveTextContent("Queue paused");
    const pending = queue.querySelector("details");
    expect(pending).not.toHaveAttribute("open");
    const summary = queue.querySelector("summary");
    if (!summary) throw new Error("Missing queue disclosure");
    await fireEvent.click(summary);
    expect(pending).toHaveAttribute("open");
    expect(pending?.querySelector(".agent-queue-message-body")).toHaveTextContent("Later");
    await fireEvent.click(screen.getByRole("button", { name: "Resume queue" }));
    emitAgentEvent?.({
      type: "queue-changed",
      snapshot: {
        botId: "chief",
        paused: true,
        deliveries: [
          {
            id: "delivery-1",
            messageId: "message-1",
            recipientBotId: "chief",
            sender: { kind: "user" },
            text: "Later",
            attachments: [],
            replyToMessageId: null,
            status: "queued",
            position: 1,
            turnId: null,
            error: null,
            createdAt: new Date().toISOString(),
          },
        ],
      },
    });
    await fireEvent.click(screen.getByRole("button", { name: "Cancel queued message 1" }));
    expect(window.openbot.agent.cancelQueuedMessage).toHaveBeenCalled();
    expect(window.openbot.agent.setQueuePaused).toHaveBeenCalledWith({
      botId: "chief",
      paused: false,
    });
  });

  it("persists the onboarding focus before queuing the first user message", async () => {
    render(() => <App />);
    await screen.findByRole("heading", { name: "Chief" });
    await confirmOnboardingModel();
    await fireEvent.click(screen.getByRole("option", { name: /Work & projects/ }));
    await waitFor(() =>
      expect(window.openbot.agent.updateBot).toHaveBeenCalledWith({
        botId: "chief",
        role: "Work & projects",
        description:
          "Helps plan, organize, and execute ongoing work and projects while keeping priorities, next steps, and deliverables clear.",
        model: "gpt-5.6-luna",
        reasoningEffort: "medium",
      }),
    );
    await waitFor(() =>
      expect(window.openbot.agent.sendMessage).toHaveBeenCalledWith({
        botId: "chief",
        text: "Focus on my work and projects. Help me plan, organize, and execute them proactively.",
        attachmentDraftIds: [],
      }),
    );
    expect(vi.mocked(window.openbot.agent.updateBot).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(window.openbot.agent.sendMessage).mock.invocationCallOrder[0] ?? Number.MAX_VALUE,
    );
  });

  it("uses a custom onboarding answer as the persistent agent remit", async () => {
    render(() => <App />);
    await screen.findByRole("heading", { name: "Chief" });
    await confirmOnboardingModel();
    await fireEvent.click(await screen.findByRole("option", { name: /Something else/ }));
    expect(window.openbot.agent.sendMessage).not.toHaveBeenCalled();

    const customAnswer = screen.getByRole("textbox", { name: "Custom answer" });
    expect(customAnswer).toHaveFocus();
    await fireEvent.input(customAnswer, { target: { value: "Plan product launches" } });
    await fireEvent.keyDown(customAnswer, { key: "Enter" });

    await waitFor(() =>
      expect(window.openbot.agent.updateBot).toHaveBeenCalledWith({
        botId: "chief",
        role: "Plan product launches",
        description: "Primary focus: Plan product launches.",
        model: "gpt-5.6-luna",
        reasoningEffort: "medium",
      }),
    );
    expect(window.openbot.agent.sendMessage).toHaveBeenCalledWith({
      botId: "chief",
      text: "My main focus for you is: Plan product launches. Treat this as your ongoing specialty.",
      attachmentDraftIds: [],
    });
  });

  it("answers model prompts from a separate card while composer remains a queue", async () => {
    render(() => <App />);
    await screen.findByRole("heading", { name: "Chief" });
    await confirmOnboardingModel();
    emitAgentEvent?.({
      type: "prompt",
      requestId: "prompt-1",
      botId: "chief",
      threadId: "thread-1",
      turnId: "turn-1",
      questions: [
        {
          id: "account",
          header: "Account",
          question: "Which account?",
          isSecret: false,
          options: null,
        },
      ],
    });
    const answer = await screen.findByRole("textbox", { name: "Account" });
    await fireEvent.input(answer, { target: { value: "Acme" } });
    await fireEvent.click(screen.getByRole("button", { name: "Send answer" }));
    await waitFor(() =>
      expect(window.openbot.agent.respondToPrompt).toHaveBeenCalledWith({
        requestId: "prompt-1",
        answers: { account: ["Acme"] },
      }),
    );
  });

  it("renders persistent outgoing and incoming agent exchanges", async () => {
    vi.mocked(window.openbot.agent.readConversation).mockImplementation(async (botId) => ({
      botId,
      threadId: "thread-1",
      activeTurnId: null,
      revision: 1,
      messages:
        botId === "chief"
          ? [
              {
                id: "outbox-message-1",
                author: "system",
                source: "system",
                text: "Prepare report",
                createdAt: new Date().toISOString(),
                status: "completed",
                exchange: {
                  direction: "outgoing",
                  messageId: "message-1",
                  senderBotId: "chief",
                  recipientBotIds: ["sales-outbound"],
                  replyToMessageId: null,
                  deliveries: [
                    {
                      id: "delivery-1",
                      recipientBotId: "sales-outbound",
                      status: "queued",
                      position: 1,
                      error: null,
                    },
                  ],
                },
              },
            ]
          : [],
    }));
    render(() => <App />);
    await screen.findByRole("heading", { name: "Chief" });
    expect(await screen.findByText("Messaged")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Open exchange with Sales Outbound" }),
    ).toBeInTheDocument();
  });

  it("lets the user inspect incoming agent messages without leaving the conversation", async () => {
    vi.mocked(window.openbot.agent.readConversation).mockImplementation(async (botId) => ({
      botId,
      threadId: "thread-chief",
      activeTurnId: null,
      revision: 1,
      messages:
        botId === "chief"
          ? [
              {
                id: "delivery-reply-1",
                author: "agent",
                source: "agent",
                senderBotId: "sales-outbound",
                text: "RAW_COLLABORATOR_RESULT",
                createdAt: "2026-08-12T10:00:00.000Z",
                status: "completed",
                exchange: {
                  direction: "incoming",
                  messageId: "reply-1",
                  senderBotId: "sales-outbound",
                  recipientBotIds: ["chief"],
                  replyToMessageId: "request-1",
                  deliveries: [
                    {
                      id: "delivery-reply-1",
                      recipientBotId: "chief",
                      status: "completed",
                      position: null,
                      error: null,
                    },
                  ],
                },
              },
              {
                id: "assistant-summary-1",
                author: "assistant",
                text: "Sales Outbound reports that the pipeline is ready.",
                createdAt: "2026-08-12T10:00:01.000Z",
                status: "completed",
              },
            ]
          : [],
    }));

    render(() => <App />);
    expect(
      await screen.findByRole("button", { name: "Open exchange with Sales Outbound" }),
    ).toBeInTheDocument();
    const details = screen.getByText("View message").closest("details");
    expect(details).not.toHaveAttribute("open");
    await fireEvent.click(screen.getByText("View message"));
    expect(details).toHaveAttribute("open");
    expect(details?.querySelector(".exchange-message-text")).toHaveTextContent(
      "RAW_COLLABORATOR_RESULT",
    );
    expect(details?.querySelector(".exchange-route")).toHaveTextContent("Sales Outbound → Chief");
    expect(details?.querySelector(".exchange-deliveries")).toHaveTextContent("Completed");
    expect(window.openbot.agent.sendMessage).not.toHaveBeenCalled();
    await fireEvent.click(screen.getByText("View message"));
    expect(details).not.toHaveAttribute("open");
    expect(
      screen.getByText("Sales Outbound reports that the pipeline is ready."),
    ).toBeInTheDocument();
  });

  it("does not let a late history refresh overwrite a newer streamed snapshot", async () => {
    let resolveHistory: ((snapshot: ConversationSnapshot) => void) | undefined;
    vi.mocked(window.openbot.agent.readConversation).mockImplementation(
      (botId) =>
        new Promise<ConversationSnapshot>((resolve) => {
          resolveHistory = resolve;
          expect(botId).toBe("chief");
        }),
    );

    render(() => <App />);
    await screen.findByRole("heading", { name: "Chief" });
    emitAgentEvent?.({
      type: "conversation",
      snapshot: {
        botId: "chief",
        threadId: "thread-chief",
        activeTurnId: "turn-live",
        revision: 2,
        messages: [
          {
            id: "live-message",
            author: "assistant",
            text: "Newest streamed answer",
            createdAt: "2026-08-12T10:00:01.000Z",
            status: "streaming",
          },
        ],
      },
    });
    expect(await screen.findByText("Newest streamed answer")).toBeInTheDocument();

    resolveHistory?.({
      botId: "chief",
      threadId: "thread-chief",
      activeTurnId: null,
      revision: 1,
      messages: [
        {
          id: "old-message",
          author: "assistant",
          text: "Stale history answer",
          createdAt: "2026-08-12T09:59:59.000Z",
          status: "completed",
        },
      ],
    });

    await waitFor(() => {
      expect(screen.getByText("Newest streamed answer")).toBeInTheDocument();
      expect(screen.queryByText("Stale history answer")).not.toBeInTheDocument();
    });
  });

  it("persists settings and opens managed attachment actions", async () => {
    render(() => <App />);
    await fireEvent.click(await screen.findByRole("button", { name: "View agent settings" }));
    await screen.findByRole("button", { name: "Onboarding model: Luna" });
    const name = screen.getByRole("textbox", { name: "Agent name" });
    await fireEvent.input(name, { target: { value: "Coordinator" } });
    await fireEvent.blur(name);
    await waitFor(() =>
      expect(window.openbot.agent.updateBot).toHaveBeenCalledWith({
        botId: "chief",
        name: "Coordinator",
      }),
    );
    await fireEvent.click(screen.getByRole("button", { name: "Close details" }));

    emitAgentEvent?.({
      type: "conversation",
      snapshot: {
        botId: "chief",
        threadId: null,
        activeTurnId: null,
        revision: 1,
        messages: [
          {
            id: "file-message",
            author: "user",
            text: "",
            createdAt: new Date().toISOString(),
            status: "completed",
            attachments: [attachment("file-1", "brief.pdf", "pdf")],
          },
        ],
      },
    });
    await fireEvent.click(await screen.findByRole("button", { name: "Preview brief.pdf" }));
    expect(screen.getByRole("dialog", { name: "brief.pdf" })).toBeInTheDocument();
    await fireEvent.click(screen.getByRole("button", { name: "Show in Finder" }));
    expect(window.openbot.agent.openAttachment).toHaveBeenCalledWith({
      attachmentId: "file-1",
      action: "reveal",
    });
  });

  it("opens bot actions on right click and edits the selected agent", async () => {
    render(() => <App />);
    await screen.findByRole("heading", { name: "Chief" });
    await fireEvent.contextMenu(screen.getByRole("button", { name: /Sales Outbound/ }), {
      clientX: 120,
      clientY: 90,
    });
    await fireEvent.click(screen.getByRole("menuitem", { name: "Edit agent" }));
    expect(await screen.findByRole("heading", { name: "Sales Outbound" })).toBeInTheDocument();
    expect(screen.getByRole("complementary", { name: "Agent settings" })).toBeInTheDocument();
  });

  it("confirms and persistently deletes a bot from its context menu", async () => {
    render(() => <App />);
    await screen.findByRole("heading", { name: "Chief" });
    const sales = screen.getByRole("button", { name: /Sales Outbound/ });
    await fireEvent.contextMenu(sales, { clientX: 120, clientY: 90 });
    await fireEvent.click(screen.getByRole("menuitem", { name: "Delete agent" }));
    expect(screen.getByRole("alertdialog", { name: "Delete Sales Outbound?" })).toBeInTheDocument();
    await fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() =>
      expect(window.openbot.agent.deleteBot).toHaveBeenCalledWith("sales-outbound"),
    );
    await waitFor(() => expect(sales).not.toBeInTheDocument());
  });
});

function attachment(id: string, name: string, kind: "image" | "pdf") {
  return {
    id,
    name,
    size: 2048,
    kind: kind === "image" ? ("image" as const) : ("file" as const),
    mimeType: kind === "image" ? "image/png" : "application/pdf",
    previewKind: kind,
    previewUrl: `openbot-attachment://file/${id}`,
  };
}
