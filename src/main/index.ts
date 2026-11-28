import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { extname, isAbsolute, join, relative, resolve } from "node:path";
import {
  app,
  BrowserWindow,
  desktopCapturer,
  dialog,
  Menu,
  Notification,
  type OpenDialogOptions,
  protocol,
  safeStorage,
  session,
  shell,
  systemPreferences,
} from "electron";
import electronUpdater from "electron-updater";
import { AgentService } from "../backend/agent-service";
import { AUDIO_FILES } from "../backend/audio-runtime";
import { AudioService } from "../backend/audio-service";
import { AuditLog } from "../backend/audit-log";
import { BotStore } from "../backend/bot-store";
import { BrowserDemoRecorder } from "../backend/browser-demo";
import { BrowserHost } from "../backend/browser-host";
import { ExecutionGovernor } from "../backend/execution-governor";
import { MailboxStore } from "../backend/mailbox-store";
import { AlphaMcpServer, MCP_CONFIG_FILE, readMcpConfig } from "../backend/mcp-server";
import { MobileServer } from "../backend/mobile-server";
import { inspectProject } from "../backend/project-intelligence";
import { ProjectStore } from "../backend/project-store";
import { ProjectToolsStore } from "../backend/project-tools";
import { executeDesktopProjectTools } from "../backend/project-tools-desktop";
import { ProjectWorkStore } from "../backend/project-work";
import {
  parseWorktreeCommand,
  projectWorktreeCommand,
  projectWorktrees,
} from "../backend/project-worktrees";
import { RoutineService } from "../backend/routine-service";
import { readSecurityConfig, SECURITY_CONFIG_FILE } from "../backend/security-policy";
import { SkillStore } from "../backend/skill-store";
import type { ProjectWorkCommand } from "../shared/ipc";
import {
  type AgentEvent,
  type AgentProviderId,
  type AppInfo,
  type AppSetupState,
  type BrowserBounds,
  type BrowserOpenInput,
  type BrowserVisibilityInput,
  type CancelQueuedMessageInput,
  type CreateBotInput,
  type EditQueuedMessageInput,
  type ExternalDestination,
  type ImportAttachmentsInput,
  type InterruptTurnInput,
  IPC_CHANNELS,
  isAgentModel,
  isAvatarColor,
  isAvatarShape,
  isMessageReaction,
  isProjectAutonomy,
  isProjectBudget,
  isProviderId,
  isReasoningEffort,
  type MacPermissionId,
  type MacPermissionsState,
  type OpenAttachmentInput,
  providerOfModel,
  type RespondToPromptInput,
  type RoutineAuthorizeInput,
  type RoutineScriptId,
  type RoutineStartInput,
  type SendMessageInput,
  type SetQueuePausedInput,
  type UpdateBotInput,
} from "../shared/ipc";
import { AgentInitializationGate } from "./agent-initialization";
import { notificationForAgentEvent } from "./agent-notifications";
import { exportDiagnostics, exportOpenBotData } from "./maintenance-service";
import { MobileTunnel } from "./mobile-tunnel";
import { readSetupState, writeSetupState } from "./setup-store";
import { StartupDiagnostics } from "./startup-diagnostics";
import { handleTrusted } from "./trusted-ipc";
import { isTrustedRendererUrl } from "./trusted-renderer";
import { supportsInstalledUpdates, UpdateService } from "./update-service";

if (!app.isPackaged) {
  app.setPath("userData", join(app.getPath("appData"), "Alpha Studio AI Dev"));
}
app.enableSandbox();
if (process.platform === "win32") app.setAppUserModelId("com.alphastudio.ai.preview");
const hasSingleInstanceLock = app.requestSingleInstanceLock();
protocol.registerSchemesAsPrivileged([
  {
    scheme: "openbot-app",
    privileges: { standard: true, secure: true, supportFetchAPI: true },
  },
  {
    scheme: "openbot-attachment",
    privileges: { standard: true, secure: true, supportFetchAPI: true },
  },
]);

let mainWindow: BrowserWindow | null = null;
let browserHost: BrowserHost | null = null;
let agentService: AgentService | null = null;
let routineService: RoutineService | null = null;
let workStore: ProjectWorkStore | null = null;
let mobileServer: MobileServer | null = null;
let audioService: AudioService | null = null;
let projectTools: ProjectToolsStore | null = null;
let mobileTunnel: MobileTunnel | null = null;
let mailboxStore: MailboxStore | null = null;
let updateService: UpdateService | null = null;
let mcpServer: AlphaMcpServer | null = null;
let diagnostics: StartupDiagnostics | null = null;
let isQuitting = false;
let shutdownStarted = false;

const SETUP_FILE = "openbot-setup-v2.json";
const BROWSER_STATE_FILE = "openbot-browser-state-v1.json";

const EXTERNAL_DESTINATIONS: Record<ExternalDestination, string> = {
  "agent-setup": "https://github.com/dyoogo/Alphabot#readme",
};

function configureContentSecurityPolicy(): void {
  const developmentSources = app.isPackaged ? "" : " http://localhost:* ws://localhost:*";
  const policy = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: openbot-attachment: https:",
    "font-src 'self' data:",
    `connect-src 'self'${developmentSources}`,
    "object-src 'none'",
    "frame-src 'self' openbot-attachment:",
    "base-uri 'none'",
  ].join("; ");

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        "Content-Security-Policy": [policy],
      },
    });
  });
}

function registerIpcHandlers(
  service: AgentService,
  mailbox: MailboxStore,
  browser: BrowserHost,
  updater: UpdateService,
  setupFile: string,
  initializeAgent: () => Promise<void>,
  routines: RoutineService,
): void {
  handleTrusted(IPC_CHANNELS.getAppInfo, (): AppInfo => {
    const platform = process.platform;
    if (platform !== "darwin" && platform !== "win32" && platform !== "linux") {
      throw new Error(`Unsupported desktop platform: ${platform}`);
    }
    return { name: app.getName(), version: app.getVersion(), platform };
  });
  handleTrusted(IPC_CHANNELS.getSetupState, () => readSetupState(setupFile));
  handleTrusted(IPC_CHANNELS.saveSetup, async (input: unknown): Promise<AppSetupState> => {
    const preferredProvider = parseProvider(input);
    const state = await writeSetupState(setupFile, preferredProvider);
    await service.setPreferredProvider(preferredProvider);
    await initializeAgent();
    return state;
  });
  handleTrusted(IPC_CHANNELS.getMacPermissions, readMacPermissions);
  handleTrusted(IPC_CHANNELS.requestMacPermission, (permission: unknown) =>
    requestMacPermission(parseMacPermission(permission)),
  );
  handleTrusted(IPC_CHANNELS.openExternal, (destination: unknown) => {
    if (destination !== "agent-setup") {
      throw new Error("Unknown external destination.");
    }
    return shell.openExternal(EXTERNAL_DESTINATIONS[destination]);
  });
  handleTrusted(IPC_CHANNELS.openUrl, (value: unknown) => {
    const url = new URL(requireString(value, "URL"));
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      throw new Error("Only HTTP(S) links can open in the external browser.");
    }
    return shell.openExternal(url.toString());
  });
  handleTrusted(IPC_CHANNELS.updateGetStatus, () => updater.getStatus());
  handleTrusted(IPC_CHANNELS.updateCheck, () => updater.checkForUpdates());
  handleTrusted(IPC_CHANNELS.updateDownload, () => updater.downloadUpdate());
  handleTrusted(IPC_CHANNELS.updateInstall, () => updater.installUpdate());
  handleTrusted(IPC_CHANNELS.maintenanceExportData, () =>
    exportOpenBotData({ service, mailbox, parentWindow: mainWindow }),
  );
  handleTrusted(IPC_CHANNELS.maintenanceExportDiagnostics, () =>
    exportDiagnostics({ service, browser, updater, parentWindow: mainWindow }),
  );

  handleTrusted(IPC_CHANNELS.agentGetStatus, () => service.getStatus());
  handleTrusted(IPC_CHANNELS.agentGetUsage, () => service.getUsage());
  handleTrusted(IPC_CHANNELS.agentListModels, () => service.listModels());
  handleTrusted(IPC_CHANNELS.agentListBots, () => service.listBots());
  handleTrusted(IPC_CHANNELS.agentCreateBot, (input: unknown) =>
    service.createBot(parseCreateBot(input)),
  );
  handleTrusted(IPC_CHANNELS.agentUpdateBot, (input: unknown) =>
    service.updateBot(parseUpdateBot(input)),
  );
  const projectId = (value: unknown): string => {
    if (typeof value !== "string" || !value || value.length > 200)
      throw new Error("Invalid project id.");
    return value;
  };
  handleTrusted(IPC_CHANNELS.routineInspect, (value: unknown) =>
    routines.inspect(projectId(value)),
  );
  handleTrusted(IPC_CHANNELS.routineChooseRunner, async (value: unknown) => {
    const id = projectId(value);
    await routines.inspect(id);
    const result = await dialog.showOpenDialog({
      title: "Selecionar Bun instalado",
      properties: ["openFile"],
      ...(process.platform === "win32" ? { filters: [{ name: "Bun", extensions: ["exe"] }] } : {}),
    });
    if (!result.canceled && result.filePaths[0]) {
      const path = result.filePaths[0];
      if (!/(^|[\\/])bun(?:\.exe)?$/i.test(path))
        throw new Error("Selecione o executável bun ou bun.exe.");
      await routines.setRunner(id, path);
    }
  });
  handleTrusted(IPC_CHANNELS.routineStart, async (value: unknown) => {
    if (
      !isObject(value) ||
      typeof value.fingerprint !== "string" ||
      value.fingerprint.length !== 64 ||
      !Array.isArray(value.scripts) ||
      !value.scripts.length ||
      value.scripts.length > 4 ||
      !value.scripts.every(
        (id) => typeof id === "string" && ["lint", "typecheck", "test", "build"].includes(id),
      ) ||
      new Set(value.scripts).size !== value.scripts.length
    )
      throw new Error("Invalid routine request.");
    const input: RoutineStartInput = {
      projectId: projectId(value.projectId),
      fingerprint: value.fingerprint,
      scripts: value.scripts as RoutineScriptId[],
    };
    const inspection = await routines.inspect(input.projectId);
    if (inspection.blocked) throw new Error("Projeto em planejamento: execução bloqueada.");
    if (!inspection.runner || inspection.fingerprint !== input.fingerprint)
      throw new Error("Revise os scripts e o Bun selecionado novamente.");
    const steps = inspection.scripts.filter((step) => input.scripts.includes(step.id));
    if (steps.length !== input.scripts.length)
      throw new Error("Uma etapa selecionada não está disponível.");
    const choice = await dialog.showMessageBox({
      type: "question",
      title: "Executar rotina local",
      message: "Executar os scripts selecionados neste projeto?",
      detail: [
        inspection.folder,
        inspection.runner,
        ...steps.map((step) =>
          [
            step.before ? `pre: ${step.before}` : "",
            `${step.id}: ${step.command}`,
            step.after ? `post: ${step.after}` : "",
          ]
            .filter(Boolean)
            .join("\n"),
        ),
        "Os scripts executam código do projeto com as permissões da sua conta. O app não consulta modelos, mas os scripts podem chamar serviços externos.",
      ].join("\n\n"),
      buttons: ["Cancelar", "Executar"],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    });
    return choice.response === 1 ? routines.start(input) : null;
  });
  handleTrusted(IPC_CHANNELS.routineAuthorize, async (value: unknown) => {
    if (
      !isObject(value) ||
      typeof value.chiefBotId !== "string" ||
      value.chiefBotId.length > 200 ||
      typeof value.fingerprint !== "string" ||
      !/^[a-f0-9]{64}$/i.test(value.fingerprint) ||
      !Array.isArray(value.scripts) ||
      !value.scripts.length ||
      value.scripts.length > 4 ||
      !value.scripts.every(
        (id) => typeof id === "string" && ["lint", "typecheck", "test", "build"].includes(id),
      ) ||
      new Set(value.scripts).size !== value.scripts.length ||
      !Number.isInteger(value.maxRunsPerHour) ||
      Number(value.maxRunsPerHour) < 1 ||
      Number(value.maxRunsPerHour) > 20
    )
      throw new Error("Invalid chief authorization.");
    const input: RoutineAuthorizeInput = {
      projectId: projectId(value.projectId),
      chiefBotId: value.chiefBotId,
      fingerprint: value.fingerprint,
      scripts: value.scripts as RoutineScriptId[],
      maxRunsPerHour: Number(value.maxRunsPerHour),
    };
    const chief = service
      .listBots()
      .find(
        (bot) =>
          bot.id === input.chiefBotId &&
          bot.projectId === input.projectId &&
          !bot.reportsTo &&
          providerOfModel(bot.model) !== "opencode",
      );
    const inspection = await routines.inspect(input.projectId);
    if (
      !chief ||
      inspection.blocked ||
      !inspection.runner ||
      inspection.fingerprint !== input.fingerprint
    )
      throw new Error("Revise o chefe, o projeto e os scripts novamente.");
    const steps = inspection.scripts.filter((step) => input.scripts.includes(step.id));
    if (steps.length !== input.scripts.length) throw new Error("Etapa indisponível.");
    const result = await dialog.showMessageBox({
      type: "question",
      title: "Autorizar rotina do chefe",
      message: `${chief.name} poderá executar esta rotina sem perguntar novamente.`,
      detail: [
        inspection.folder,
        inspection.runner,
        `Limite: ${input.maxRunsPerHour} execuções por hora`,
        ...steps.map((step) =>
          [
            step.before ? `pre: ${step.before}` : "",
            `${step.id}: ${step.command}`,
            step.after ? `post: ${step.after}` : "",
          ]
            .filter(Boolean)
            .join("\n"),
        ),
        "A autorização vale para este chefe, esta seleção e este executor. Alterar package.json ou o executor exige nova revisão. Você pode revogar em Atividade. Scripts executam código local com as permissões da sua conta e podem usar serviços externos.",
      ].join("\n\n"),
      buttons: ["Cancelar", "Autorizar"],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    });
    if (result.response !== 1) return;
    await routines.authorize(input);
    service.recordExternal("policy.updated", {
      projectId: input.projectId,
      chiefBotId: input.chiefBotId,
      routineAuthorization: "granted",
      fingerprint: input.fingerprint,
      scripts: input.scripts,
      maxRunsPerHour: input.maxRunsPerHour,
    });
  });
  handleTrusted(IPC_CHANNELS.routineRevoke, async (value: unknown) => {
    const id = projectId(value);
    await routines.revoke(id);
    service.recordExternal("policy.updated", { projectId: id, routineAuthorization: "revoked" });
  });
  handleTrusted(IPC_CHANNELS.routineCancel, (value: unknown) => routines.cancel(projectId(value)));
  handleTrusted(IPC_CHANNELS.routineReadLog, (value: unknown) => {
    if (
      !isObject(value) ||
      typeof value.runId !== "string" ||
      value.runId.length > 100 ||
      !["lint", "typecheck", "test", "build"].includes(String(value.stepId))
    )
      throw new Error("Invalid routine log.");
    return routines.readLog(value.runId, value.stepId as RoutineScriptId);
  });
  const projectFor = (projectId: string) => {
    const project = service.listProjects().find((item) => item.id === projectId);
    if (!project) throw new Error("Unknown project.");
    return project;
  };
  handleTrusted(IPC_CHANNELS.projectWorktrees, (projectId: unknown) =>
    projectWorktrees(projectFor(requireString(projectId, "projectId"))),
  );
  // Worktree writes are serialized per project so two clicks cannot race on the same repository.
  const worktreeLocks = new Map<string, Promise<unknown>>();
  handleTrusted(IPC_CHANNELS.projectWorktreeCommand, (value: unknown) => {
    const command = parseWorktreeCommand(value);
    const project = projectFor(command.projectId);
    const previous = worktreeLocks.get(project.id) ?? Promise.resolve();
    const next = previous
      .catch(() => undefined)
      .then(() => projectWorktreeCommand(project, command));
    worktreeLocks.set(project.id, next);
    return next;
  });
  const inspections = new Map<string, Promise<unknown>>();
  handleTrusted(IPC_CHANNELS.projectInspect, (projectId: unknown) => {
    const id = requireString(projectId, "projectId");
    const project = service.listProjects().find((item) => item.id === id);
    if (!project) throw new Error("Unknown project.");
    // One scan per project at a time; repeated clicks share the running scan.
    const running = inspections.get(id);
    if (running) return running;
    const scan = inspectProject(project.folder).finally(() => inspections.delete(id));
    inspections.set(id, scan);
    return scan;
  });
  handleTrusted(IPC_CHANNELS.projectWork, (projectId: unknown) =>
    service.projectWork(requireString(projectId, "projectId")),
  );
  handleTrusted(IPC_CHANNELS.projectTools, (id: unknown) =>
    service.projectTools(requireString(id, "projectId")),
  );
  handleTrusted(IPC_CHANNELS.projectToolsCommand, (value: unknown) => {
    if (!projectTools) throw Error("Project tools unavailable.");
    return executeDesktopProjectTools(service, browser, projectTools, forwardAgentEvent, value);
  });
  handleTrusted(IPC_CHANNELS.projectWorkCommand, (input: unknown) =>
    service.projectWorkCommand(input as ProjectWorkCommand),
  );
  handleTrusted(IPC_CHANNELS.mobileStatus, () => mobileServer?.status());
  handleTrusted(IPC_CHANNELS.mobileStart, async (input: unknown) => {
    if (
      !input ||
      typeof input !== "object" ||
      !mobileServer ||
      !("mode" in input) ||
      (input.mode !== "relay" && input.mode !== "private")
    )
      throw new Error("Invalid mobile connection mode.");
    if (mobileServer.status().running) return mobileServer.status();
    if (input.mode === "relay") {
      if (!mobileTunnel) throw new Error("Mobile relay is unavailable.");
      try {
        const origin = await mobileTunnel.start();
        return await mobileServer.start(origin);
      } catch (error) {
        await mobileTunnel.stop();
        throw error;
      }
    }
    if (
      !("origin" in input) ||
      typeof input.origin !== "string" ||
      input.origin.length > 300 ||
      !new URL(input.origin).hostname.endsWith(".ts.net")
    )
      throw new Error("Enter a private HTTPS address.");
    return mobileServer.start(input.origin);
  });
  handleTrusted(IPC_CHANNELS.mobilePair, (input: unknown) => {
    if (
      !mobileServer ||
      !input ||
      typeof input !== "object" ||
      !("projectIds" in input) ||
      !("canSend" in input)
    )
      throw new Error("Invalid pairing scope.");
    return mobileServer.pair(input as { projectIds: string[]; canSend: boolean });
  });
  handleTrusted(IPC_CHANNELS.mobileRevoke, (id: unknown) =>
    mobileServer?.revoke(requireString(id, "deviceId")),
  );
  handleTrusted(IPC_CHANNELS.mobileStop, async () => {
    const status = await mobileServer?.stop();
    await mobileTunnel?.stop();
    return status;
  });
  handleTrusted(IPC_CHANNELS.agentListProjects, () => service.listProjects());
  handleTrusted(IPC_CHANNELS.agentListSkills, () => service.listSkills());
  handleTrusted(IPC_CHANNELS.agentListHiringActivity, (projectId: unknown) => {
    if (typeof projectId !== "string" || !projectId || projectId.length > 200)
      throw new Error("Invalid project id.");
    return service.listHiringActivity(projectId);
  });
  handleTrusted(IPC_CHANNELS.agentSaveSkill, (input: unknown) => {
    if (!isObject(input)) throw new Error("Invalid skill.");
    const field = (key: string, max: number, required: boolean) => {
      const value = input[key];
      if (value === undefined && !required) return "";
      if (typeof value !== "string" || value.length > max) throw new Error(`Invalid skill ${key}.`);
      return value;
    };
    return service.saveSkill({
      ...(typeof input.id === "string" && input.id ? { id: input.id } : {}),
      name: field("name", 60, true),
      description: field("description", 200, false),
      content: field("content", 20_000, true),
    });
  });
  handleTrusted(IPC_CHANNELS.agentDeleteSkill, (skillId: unknown) =>
    service.deleteSkill(requireString(skillId, "skillId")),
  );
  handleTrusted(IPC_CHANNELS.agentCreateProject, async (input: unknown) => {
    if (!isObject(input)) throw new Error("Invalid project request.");
    const name = requireString(input.name, "name");
    const options: OpenDialogOptions = {
      title: name,
      properties: ["openDirectory", "createDirectory", "promptToCreate"],
    };
    const result = mainWindow
      ? await dialog.showOpenDialog(mainWindow, options)
      : await dialog.showOpenDialog(options);
    const folder = result.canceled ? undefined : result.filePaths[0];
    if (!folder) return null;
    await mkdir(folder, { recursive: true });
    return service.createProject(name, folder);
  });
  handleTrusted(IPC_CHANNELS.agentDeleteProject, async (projectId: unknown) => {
    const id = requireString(projectId, "projectId");
    await browser.stopProjectDemonstration(id);
    forwardAgentEvent({ type: "demo-recording", projectId: id, active: false });
    return service.deleteProject(id);
  });
  handleTrusted(IPC_CHANNELS.agentSetProjectAutonomy, (input: unknown) => {
    if (!isObject(input) || !isProjectAutonomy(input.autonomy)) {
      throw new Error("Invalid project mode.");
    }
    return service.setProjectAutonomy(requireString(input.projectId, "projectId"), input.autonomy);
  });
  handleTrusted(IPC_CHANNELS.agentSetProjectBudget, (input: unknown) => {
    if (!isObject(input) || !isProjectBudget(input.budget))
      throw new Error("Invalid project budget.");
    return service.setProjectBudget(requireString(input.projectId, "projectId"), input.budget);
  });
  handleTrusted(IPC_CHANNELS.agentGetProjectUsage, (projectId: unknown) =>
    service.projectUsage(requireString(projectId, "projectId")),
  );
  handleTrusted(IPC_CHANNELS.agentPlaceBot, (input: unknown) => {
    if (!isObject(input)) throw new Error("Invalid placement request.");
    const optional = (value: unknown, field: string) => {
      if (value === null || value === undefined || value === "") return null;
      return requireString(value, field);
    };
    return service.placeAgent({
      botId: requireString(input.botId, "botId"),
      projectId: optional(input.projectId, "projectId"),
      reportsTo: optional(input.reportsTo, "reportsTo"),
    });
  });
  handleTrusted(IPC_CHANNELS.agentChooseProjectFolder, async (botId: unknown) => {
    const id = requireString(botId, "botId");
    const options: OpenDialogOptions = {
      title: "Alpha Studio AI",
      properties: ["openDirectory", "createDirectory", "promptToCreate"],
    };
    const result = mainWindow
      ? await dialog.showOpenDialog(mainWindow, options)
      : await dialog.showOpenDialog(options);
    const folder = result.canceled ? undefined : result.filePaths[0];
    if (!folder) return null;
    await mkdir(folder, { recursive: true });
    return service.addProjectFolder(id, folder);
  });
  handleTrusted(IPC_CHANNELS.agentRemoveProjectFolder, (input: unknown) => {
    if (!isObject(input)) throw new Error("Invalid project folder request.");
    return service.removeProjectFolder(
      requireString(input.botId, "botId"),
      requireString(input.path, "path"),
    );
  });
  handleTrusted(IPC_CHANNELS.agentDeleteBot, (botId: unknown) =>
    service.deleteBot(requireString(botId, "botId")),
  );
  handleTrusted(IPC_CHANNELS.agentReadConversation, (botId: unknown) =>
    service.readConversation(requireString(botId, "botId")),
  );
  handleTrusted(IPC_CHANNELS.agentSendMessage, (input: unknown) =>
    service.sendMessage(parseSendMessage(input)),
  );
  handleTrusted(IPC_CHANNELS.agentSetMessageReaction, (input: unknown) => {
    const parsed = parseMessageReaction(input);
    return service.setMessageReaction(parsed);
  });
  handleTrusted(IPC_CHANNELS.agentChooseAttachments, async () => {
    const options: OpenDialogOptions = { properties: ["openFile", "multiSelections"] };
    const result = mainWindow
      ? await dialog.showOpenDialog(mainWindow, options)
      : await dialog.showOpenDialog(options);
    return result.canceled ? [] : service.prepareAttachments(result.filePaths);
  });
  handleTrusted(IPC_CHANNELS.agentImportAttachments, (input: unknown) => {
    const parsed = parseImportAttachments(input);
    return service.prepareImportedAttachments(parsed.paths, parsed.data);
  });
  handleTrusted(IPC_CHANNELS.agentDiscardDraftAttachment, (attachmentId: unknown) =>
    service.discardDraftAttachment(requireString(attachmentId, "attachmentId")),
  );
  handleTrusted(IPC_CHANNELS.agentOpenAttachment, async (input: unknown) => {
    const parsed = parseOpenAttachment(input);
    const attachment = await mailbox.resolveAttachment(parsed.attachmentId);
    if (!attachment) throw new Error("Attachment was not found.");
    if (parsed.action === "reveal") {
      shell.showItemInFolder(attachment.path);
      return;
    }
    const error = await shell.openPath(attachment.path);
    if (error) throw new Error(error);
  });
  handleTrusted(IPC_CHANNELS.agentListQueue, (botId: unknown) =>
    service.listQueue(requireString(botId, "botId")),
  );
  handleTrusted(IPC_CHANNELS.agentCancelQueuedMessage, (input: unknown) => {
    const parsed = parseCancelQueuedMessage(input);
    return service.cancelQueuedMessage(parsed.botId, parsed.deliveryId);
  });
  handleTrusted(IPC_CHANNELS.agentDeleteMessage, (input: unknown) => {
    if (
      !isObject(input) ||
      typeof input.botId !== "string" ||
      !input.botId ||
      input.botId.length > 200 ||
      typeof input.messageId !== "string" ||
      !input.messageId ||
      input.messageId.length > 1000
    )
      throw new Error("Invalid message deletion.");
    return service.deleteMessage({ botId: input.botId, messageId: input.messageId });
  });
  handleTrusted(IPC_CHANNELS.agentEditQueuedMessage, (input: unknown) =>
    service.editQueuedMessage(parseEditQueuedMessage(input)),
  );
  handleTrusted(IPC_CHANNELS.agentSetQueuePaused, (input: unknown) => {
    const parsed = parseSetQueuePaused(input);
    return service.setQueuePaused(parsed.botId, parsed.paused);
  });
  handleTrusted(IPC_CHANNELS.agentInterrupt, (input: unknown) => {
    const parsed = parseInterrupt(input);
    return service.interrupt(parsed.botId, parsed.turnId);
  });
  handleTrusted(IPC_CHANNELS.agentRespondToPrompt, (input: unknown) =>
    service.respondToPrompt(parsePromptResponse(input)),
  );

  handleTrusted(IPC_CHANNELS.browserOpen, (input: unknown) => {
    const parsed = parseBrowserOpen(input);
    return browser.open(parsed.url, parsed.ownerThreadId ?? null, parsed.ownerBotId ?? null);
  });
  handleTrusted(IPC_CHANNELS.browserActivate, (tabId: unknown) =>
    browser.activate(requireString(tabId, "tabId")),
  );
  handleTrusted(IPC_CHANNELS.browserClose, (tabId: unknown) =>
    browser.close(requireString(tabId, "tabId")),
  );
  handleTrusted(IPC_CHANNELS.browserListTabs, () => browser.listTabs());
  handleTrusted(IPC_CHANNELS.browserGetControlState, () => browser.getControlState());
  handleTrusted(IPC_CHANNELS.browserSetVisible, async (input: unknown) => {
    const parsed = parseVisibility(input);
    await browser.setVisible(parsed);
  });
}

function createWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1200,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    show: false,
    backgroundColor: "#0b0d0e",
    title: app.getName(),
    ...(process.platform === "darwin"
      ? { titleBarStyle: "hidden" as const, trafficLightPosition: { x: 13, y: 14 } }
      : {}),
    webPreferences: {
      preload: join(__dirname, "../preload/index.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  });

  window.once("ready-to-show", () => window.show());
  window.on("close", (event) => {
    if (process.platform === "darwin" && !isQuitting) {
      event.preventDefault();
      window.hide();
    }
  });
  window.on("closed", () => {
    if (mainWindow === window) mainWindow = null;
  });

  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event, targetUrl) => {
    if (!isTrustedRendererUrl(targetUrl)) event.preventDefault();
  });

  return window;
}

function loadRenderer(window: BrowserWindow): Promise<void> {
  const developmentUrl = process.env.ELECTRON_RENDERER_URL;
  return developmentUrl
    ? window.loadURL(developmentUrl)
    : window.loadURL("openbot-app://app/index.html");
}

function configureApplicationMenu(service: AgentService, updater: UpdateService): void {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        role: "appMenu",
        submenu: [
          {
            label: "Stop all agents",
            accelerator: "CommandOrControl+.",
            click: () => void service.interruptAll(),
          },
          { type: "separator" },
          {
            label: "Check for Updates…",
            click: () => void updater.checkForUpdates(),
          },
          { type: "separator" },
          { role: "hide" },
          { role: "hideOthers" },
          { role: "unhide" },
          { type: "separator" },
          { role: "quit" },
        ],
      },
      { role: "editMenu" },
      { role: "viewMenu" },
      { role: "windowMenu" },
    ]),
  );
}

function forwardAgentEvent(event: AgentEvent): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send(IPC_CHANNELS.agentEvent, event);
  if (mainWindow.isFocused() || !Notification.isSupported()) return;

  const content = notificationForAgentEvent(event, agentService?.listBots() ?? []);
  if (!content) return;
  const notification = new Notification(content);
  notification.on("click", () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });
  notification.show();
}

function forwardUpdateStatus(status: import("../shared/ipc").UpdateStatus): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send(IPC_CHANNELS.updateEvent, status);
}

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  void app
    .whenReady()
    .then(async () => {
      diagnostics = new StartupDiagnostics(app.getPath("userData"));
      diagnostics.start();
      await diagnostics.startProfilerIfRequested();
      const phase = (name: string) => diagnostics?.phase(name);
      configureContentSecurityPolicy();
      phase("create-window");
      mainWindow = createWindow();
      phase("bot-store");
      const store = new BotStore(app.getPath("userData"), homedir());
      await store.initialize();
      phase("mailbox");
      mailboxStore = new MailboxStore(app.getPath("userData"), store.sharedRoot);
      await mailboxStore.initialize();
      configureApplicationProtocol();
      configureAttachmentProtocol(mailboxStore);
      browserHost = new BrowserHost(
        mainWindow,
        store.downloadsRoot,
        join(app.getPath("userData"), BROWSER_STATE_FILE),
      );
      phase("browser-restore");
      await browserHost.restore();
      phase("security-audit-ledger");
      const setupFile = join(app.getPath("userData"), SETUP_FILE);
      const setupState = await readSetupState(setupFile);
      const userData = app.getPath("userData");
      // Agents are restricted unless security-policy.json opts a specific agent into full access.
      const securityConfig = await readSecurityConfig(join(userData, SECURITY_CONFIG_FILE));
      const audit = new AuditLog(join(userData, "audit"));
      await audit.initialize();
      const governor = new ExecutionGovernor(
        join(userData, "usage-ledger.json"),
        securityConfig.limits,
      );
      await governor.initialize();
      const projects = new ProjectStore(userData);
      await projects.initialize();
      routineService = new RoutineService(
        userData,
        (id) => projects.get(id),
        (projectId) => forwardAgentEvent({ type: "routine-changed", projectId }),
        undefined,
        (projectId, botId) =>
          store
            .list()
            .some(
              (bot) =>
                bot.id === botId &&
                bot.projectId === projectId &&
                !bot.reportsTo &&
                providerOfModel(bot.model) !== "opencode",
            ),
      );
      await routineService.initialize();
      workStore = new ProjectWorkStore(userData, (projectId) =>
        forwardAgentEvent({ type: "work-changed", projectId }),
      );
      await workStore.initialize();
      const skills = new SkillStore(userData);
      await skills.initialize();
      projectTools = new ProjectToolsStore(userData, {
        project: (id) => projects.get(id),
        bots: () => store.list(),
        codec: {
          seal: (text) => {
            if (!safeStorage.isEncryptionAvailable())
              throw Error("Secure OS credential storage unavailable.");
            return safeStorage.encryptString(text).toString("base64");
          },
          open: (cipher) => {
            if (!safeStorage.isEncryptionAvailable())
              throw Error("Secure OS credential storage unavailable.");
            return safeStorage.decryptString(Buffer.from(cipher, "base64"));
          },
        },
        enqueue: (botId, text, key, authorized) => {
          if (!agentService) throw Error("Agents unavailable.");
          return agentService.sendExternalMessage({
            botId,
            text,
            clientName: "User-configured project automation",
            idempotencyKey: key,
            authorized,
          });
        },
        changed: (projectId) => forwardAgentEvent({ type: "tools-changed", projectId }),
      });
      await projectTools.initialize();
      const tools = projectTools;
      browserHost.setDemoRecorder(
        new BrowserDemoRecorder(async (demo) => {
          await tools.saveDemo(demo);
          forwardAgentEvent({
            type: "demo-recording",
            projectId: demo.projectId,
            active: demo.status === "recording",
          });
        }),
      );
      audit.record("app.started", { version: app.getVersion() });
      audit.record("policy.loaded", {
        allowedProjectRoots: securityConfig.allowedProjectRoots,
        fullAccessBotIds: securityConfig.fullAccessBotIds,
        limits: securityConfig.limits,
      });
      agentService = new AgentService(
        store,
        mailboxStore,
        browserHost,
        readComputerUsePrerequisites,
        30_000,
        setupState.preferredProvider ?? "codex",
        {
          config: securityConfig,
          configPath: join(userData, SECURITY_CONFIG_FILE),
          homePath: homedir(),
          audit,
          governor,
          projects,
          skills,
          routines: routineService,
          work: workStore,
          tools,
          onPhase: phase,
        },
      );
      const service = agentService;
      await tools.start();
      audioService = new AudioService(join(userData, "voice-temporary"), {
        root: app.isPackaged
          ? join(process.resourcesPath, "audio")
          : join(app.getAppPath(), ".alpha-tools", "audio"),
        files: AUDIO_FILES,
        runner: "whisper-cli.exe",
        model: "ggml-base.bin",
        label: "Whisper base · CPU local",
      });
      const voice = audioService;
      mobileServer = new MobileServer({
        webhook: (id, headers, body) => tools.webhook(id, headers, body),
        audioStatus: () => voice.status(),
        transcribe: (bytes, signal) => voice.transcribe(bytes, signal),
        downloadApk: () =>
          readFile(
            app.isPackaged
              ? join(process.resourcesPath, "mobile", "AlphaStudio-Mobile-preview.apk")
              : join(app.getAppPath(), ".alpha-tools", "mobile", "AlphaStudio-Mobile-preview.apk"),
          ),
        projects: () => service.listProjects(),
        bots: () => service.listBots(),
        work: (id) => service.projectWork(id),
        queue: (id) => service.listQueue(id),
        conversation: (id) => service.readConversation(id),
        send: (id, text, key, authorized) => service.sendMobileMessage(id, text, key, authorized),
      });
      mobileTunnel = new MobileTunnel(
        app.isPackaged
          ? join(process.resourcesPath, "mobile", "cloudflared.exe")
          : join(app.getAppPath(), ".alpha-tools", "mobile", "cloudflared.exe"),
        join(userData, "mobile-relay-home"),
        () => {
          void mobileServer?.stop();
        },
      );
      const { autoUpdater } = electronUpdater;
      updateService = new UpdateService(autoUpdater, {
        currentVersion: app.getVersion(),
        enabled:
          app.isPackaged &&
          supportsInstalledUpdates(process.platform) &&
          existsSync(join(process.resourcesPath, "app-update.yml")),
        beforeInstall: prepareForShutdown,
      });
      service.on("event", forwardAgentEvent);
      updateService.on("status", forwardUpdateStatus);
      updateService.start();
      const agentInitialization = new AgentInitializationGate(() => service.initialize());
      registerIpcHandlers(
        service,
        mailboxStore,
        browserHost,
        updateService,
        setupFile,
        () => agentInitialization.start(),
        routineService,
      );
      configureApplicationMenu(service, updateService);
      phase("load-renderer");
      await loadRenderer(mainWindow);
      phase("agents-initialize");
      void agentInitialization
        .start()
        .then(() => diagnostics?.ready())
        .catch(() => undefined);
      void agentInitialization.start().catch((error) => {
        console.error("Unable to initialize the local agent backend:", error);
      });
      void startMcpServer(service, () => agentInitialization.start()).catch((error) => {
        console.error("Unable to start the local MCP server:", error);
      });

      app.on("activate", () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.show();
          return;
        }
        mainWindow = createWindow();
        void loadRenderer(mainWindow);
      });
    })
    .catch((error) => {
      const message = error instanceof Error ? error.message : String(error);
      console.error("Alpha Studio AI failed to start:", error);
      dialog.showErrorBox(
        "Alpha Studio AI couldn’t start",
        `${message}\n\nYour local data was not reset or overwritten. See the troubleshooting guide for recovery steps.`,
      );
      app.quit();
    });
}

async function startMcpServer(
  service: AgentService,
  ensureInitialized: () => Promise<void>,
): Promise<void> {
  const config = await readMcpConfig(join(app.getPath("userData"), MCP_CONFIG_FILE));
  // Disabled by default: the user opts in by editing mcp-server.json in the data folder.
  if (!config.enabled || shutdownStarted) return;
  const server = new AlphaMcpServer(
    {
      listBots: () => service.listBots(),
      listModels: () => service.listModels(),
      createBot: (input) => service.createBot(input),
      updateBot: (input) => service.updateBot(input),
      readConversation: (botId) => service.readConversation(botId),
      listQueue: (botId) => service.listQueue(botId),
      readAudit: (filter) => service.readAudit(filter),
      verifyAudit: () => service.verifyAudit(),
      usageFor: (botId) => service.usageFor(botId),
      listProjects: () => service.listProjects(),
      listSkills: () => service.listSkills(),
      saveSkill: (input) => service.saveSkill(input, "mcp"),
      projectUsage: (projectId) => service.projectUsage(projectId),
      placeAgent: (input) => service.placeAgent(input),
      recordMcpCall: (tool, clientName, ok, botId) =>
        service.recordExternal("mcp.call", { tool, client: clientName, ok }, botId),
      sendExternalMessage: async (input) => {
        await ensureInitialized();
        return service.sendExternalMessage(input);
      },
    },
    config,
  );
  await server.start();
  mcpServer = server;
  console.info(`Alpha Studio MCP server listening on http://127.0.0.1:${server.port}/mcp`);
}

function readComputerUsePrerequisites(): {
  screenRecording: boolean;
  accessibility: boolean;
} {
  if (process.platform !== "darwin") {
    return { screenRecording: false, accessibility: false };
  }
  return {
    screenRecording: systemPreferences.getMediaAccessStatus("screen") === "granted",
    accessibility: systemPreferences.isTrustedAccessibilityClient(false),
  };
}

function readMacPermissions(): MacPermissionsState {
  if (process.platform !== "darwin") {
    return { screenRecording: "unknown", accessibility: "unknown" };
  }
  return {
    screenRecording: systemPreferences.getMediaAccessStatus("screen"),
    accessibility: systemPreferences.isTrustedAccessibilityClient(false)
      ? "granted"
      : "not-determined",
  };
}

async function requestMacPermission(permission: MacPermissionId): Promise<MacPermissionsState> {
  if (process.platform !== "darwin") return readMacPermissions();
  if (permission === "accessibility") {
    systemPreferences.isTrustedAccessibilityClient(true);
    return readMacPermissions();
  }

  const state = systemPreferences.getMediaAccessStatus("screen");
  if (state === "not-determined") {
    await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 0, height: 0 } });
  } else if (state === "denied" || state === "unknown") {
    await shell.openExternal(
      "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture",
    );
  }
  return readMacPermissions();
}

function parseProvider(input: unknown): AgentProviderId {
  if (!input || typeof input !== "object") throw new Error("Setup input is required.");
  const provider = Reflect.get(input, "preferredProvider");
  if (provider !== "codex" && provider !== "claude") throw new Error("Unknown provider.");
  return provider;
}

function parseMacPermission(input: unknown): MacPermissionId {
  if (input !== "screen-recording" && input !== "accessibility") {
    throw new Error("Unknown macOS permission.");
  }
  return input;
}

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("before-quit", (event) => {
  isQuitting = true;
  if (shutdownStarted) return;
  event.preventDefault();
  void prepareForShutdown().finally(() => app.quit());
});

async function prepareForShutdown(): Promise<void> {
  if (shutdownStarted) return;
  shutdownStarted = true;
  isQuitting = true;
  updateService?.stop();
  await mobileServer?.stop();
  await audioService?.stop();
  await projectTools?.stop();
  await mobileTunnel?.stop();
  await (routineService?.close() ?? Promise.resolve()).catch((error) =>
    console.error("Unable to close local routines:", error),
  );
  await (mcpServer?.stop() ?? Promise.resolve());
  await (browserHost?.destroy() ?? Promise.resolve());
  await (agentService?.stop() ?? Promise.resolve());
  await workStore?.flush().catch(() => undefined);
  await (diagnostics?.stop() ?? Promise.resolve());
}

function requireString(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${field} is required.`);
  return value;
}

function parseSendMessage(value: unknown): SendMessageInput {
  if (!isObject(value)) throw new Error("Invalid send message request.");
  const attachmentDraftIds = value.attachmentDraftIds ?? [];
  if (
    !Array.isArray(attachmentDraftIds) ||
    !attachmentDraftIds.every((item) => typeof item === "string")
  ) {
    throw new Error("Invalid attachment drafts.");
  }
  if (typeof value.text !== "string") throw new Error("text is required.");
  if (!value.text.trim() && attachmentDraftIds.length === 0) {
    throw new Error("A message or attachment is required.");
  }
  const replyToMessageId = value.replyToMessageId ?? null;
  if (replyToMessageId !== null && typeof replyToMessageId !== "string") {
    throw new Error("Invalid reply target.");
  }
  return {
    botId: requireString(value.botId, "botId"),
    text: value.text,
    attachmentDraftIds,
    replyToMessageId: replyToMessageId?.trim() || null,
  };
}

function parseMessageReaction(value: unknown) {
  if (!isObject(value)) throw new Error("Invalid message reaction request.");
  const emoji = value.emoji;
  if (emoji !== null && !isMessageReaction(emoji)) {
    throw new Error("Invalid message reaction.");
  }
  return {
    botId: requireString(value.botId, "botId"),
    messageId: requireString(value.messageId, "messageId"),
    emoji,
  };
}

function parseCreateBot(value: unknown): CreateBotInput {
  if (value === undefined) return {};
  if (!isObject(value)) throw new Error("Invalid agent creation request.");
  const result: CreateBotInput = {};
  for (const field of ["name", "role", "description"] as const) {
    if (value[field] !== undefined && typeof value[field] !== "string")
      throw new Error(`Invalid ${field}.`);
    if (typeof value[field] === "string") result[field] = value[field];
  }
  if (value.provider !== undefined) {
    if (!isProviderId(value.provider)) throw new Error("Unknown provider.");
    result.provider = value.provider;
  }
  if (value.avatarShape !== undefined) {
    if (!isAvatarShape(value.avatarShape)) throw new Error("Invalid avatar shape.");
    result.avatarShape = value.avatarShape;
  }
  if (value.avatarColor !== undefined) {
    if (!isAvatarColor(value.avatarColor)) throw new Error("Invalid avatar color.");
    result.avatarColor = value.avatarColor;
  }
  if (value.skillIds !== undefined) result.skillIds = parseSkillIds(value.skillIds);
  for (const field of ["projectId", "reportsTo"] as const) {
    const raw = value[field];
    if (raw === undefined || raw === null || raw === "") continue;
    if (typeof raw !== "string") throw new Error(`Invalid ${field}.`);
    result[field] = raw;
  }
  if (value.model !== undefined) {
    if (!isAgentModel(value.model)) throw new Error("Invalid agent model.");
    result.model = value.model;
  }
  if (value.reasoningEffort !== undefined) {
    if (!isReasoningEffort(value.reasoningEffort)) throw new Error("Invalid reasoning effort.");
    result.reasoningEffort = value.reasoningEffort;
  }
  return result;
}

function parseUpdateBot(value: unknown): UpdateBotInput {
  if (!isObject(value)) throw new Error("Invalid bot update request.");
  const result: UpdateBotInput = { botId: requireString(value.botId, "botId") };
  for (const field of ["name", "role", "description"] as const) {
    if (value[field] !== undefined && typeof value[field] !== "string") {
      throw new Error(`Invalid ${field}.`);
    }
    if (typeof value[field] === "string") result[field] = value[field];
  }
  if (value.notifications !== undefined) {
    if (typeof value.notifications !== "boolean") throw new Error("Invalid notifications value.");
    result.notifications = value.notifications;
  }
  if (value.model !== undefined) {
    if (!isAgentModel(value.model)) throw new Error("Invalid agent model.");
    result.model = value.model;
  }
  if (value.reasoningEffort !== undefined) {
    if (!isReasoningEffort(value.reasoningEffort)) throw new Error("Invalid reasoning effort.");
    result.reasoningEffort = value.reasoningEffort;
  }
  if (value.avatarShape !== undefined) {
    if (!isAvatarShape(value.avatarShape)) throw new Error("Invalid avatar shape.");
    result.avatarShape = value.avatarShape;
  }
  if (value.avatarColor !== undefined) {
    if (!isAvatarColor(value.avatarColor)) throw new Error("Invalid avatar color.");
    result.avatarColor = value.avatarColor;
  }
  if (value.coordinatorOnly !== undefined) {
    if (typeof value.coordinatorOnly !== "boolean")
      throw new Error("Invalid coordinate-only value.");
    result.coordinatorOnly = value.coordinatorOnly;
  }
  if (value.skillIds !== undefined) result.skillIds = parseSkillIds(value.skillIds);
  return result;
}

function parseSkillIds(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 50 || !value.every((id) => typeof id === "string")) {
    throw new Error("Invalid skill list.");
  }
  return value;
}

function parseImportAttachments(value: unknown): ImportAttachmentsInput {
  if (!isObject(value) || !Array.isArray(value.paths) || !Array.isArray(value.data)) {
    throw new Error("Invalid attachment import.");
  }
  if (!value.paths.every((path) => typeof path === "string" && path.length > 0)) {
    throw new Error("Invalid attachment path.");
  }
  const data = value.data.map((item) => {
    if (
      !isObject(item) ||
      typeof item.name !== "string" ||
      typeof item.mimeType !== "string" ||
      !(item.bytes instanceof Uint8Array)
    ) {
      throw new Error("Invalid attachment data.");
    }
    return { name: item.name, mimeType: item.mimeType, bytes: item.bytes };
  });
  return { paths: value.paths, data };
}

function parseOpenAttachment(value: unknown): OpenAttachmentInput {
  if (!isObject(value) || (value.action !== "open" && value.action !== "reveal")) {
    throw new Error("Invalid attachment action.");
  }
  return {
    attachmentId: requireString(value.attachmentId, "attachmentId"),
    action: value.action,
  };
}

function parseCancelQueuedMessage(value: unknown): CancelQueuedMessageInput {
  if (!isObject(value)) throw new Error("Invalid queue cancellation request.");
  return {
    botId: requireString(value.botId, "botId"),
    deliveryId: requireString(value.deliveryId, "deliveryId"),
  };
}

function parseEditQueuedMessage(value: unknown): EditQueuedMessageInput {
  if (
    !isObject(value) ||
    typeof value.text !== "string" ||
    typeof value.expectedText !== "string" ||
    value.text.length > 100_000 ||
    value.expectedText.length > 100_000
  )
    throw new Error("Invalid queued message edit.");
  return {
    botId: requireString(value.botId, "botId"),
    deliveryId: requireString(value.deliveryId, "deliveryId"),
    text: value.text,
    expectedText: value.expectedText,
  };
}

function parseSetQueuePaused(value: unknown): SetQueuePausedInput {
  if (!isObject(value) || typeof value.paused !== "boolean") {
    throw new Error("Invalid queue pause request.");
  }
  return { botId: requireString(value.botId, "botId"), paused: value.paused };
}

function configureAttachmentProtocol(mailbox: MailboxStore): void {
  session.defaultSession.protocol.handle("openbot-attachment", async (request) => {
    try {
      const url = new URL(request.url);
      const id = url.pathname.split("/").filter(Boolean).at(-1);
      const attachment = id ? await mailbox.resolveAttachment(id) : null;
      if (!attachment) return new Response("Not found", { status: 404 });
      return new Response(await readFile(attachment.path), {
        headers: {
          "Content-Type": attachment.mimeType,
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
          "Content-Disposition": "inline",
        },
      });
    } catch {
      return new Response("Not found", { status: 404 });
    }
  });
}

function configureApplicationProtocol(): void {
  const rendererRoot = resolve(__dirname, "../renderer");
  session.defaultSession.protocol.handle("openbot-app", async (request) => {
    try {
      const url = new URL(request.url);
      if (url.host !== "app") return new Response("Not found", { status: 404 });
      const pathname = decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname);
      const filePath = resolve(rendererRoot, `.${pathname}`);
      const candidate = relative(rendererRoot, filePath);
      if (candidate.startsWith("..") || isAbsolute(candidate)) {
        return new Response("Not found", { status: 404 });
      }
      return new Response(await readFile(filePath), {
        headers: {
          "Content-Type": applicationContentType(filePath),
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    } catch {
      return new Response("Not found", { status: 404 });
    }
  });
}

function applicationContentType(path: string): string {
  switch (extname(path).toLowerCase()) {
    case ".html":
      return "text/html; charset=utf-8";
    case ".js":
      return "text/javascript; charset=utf-8";
    case ".css":
      return "text/css; charset=utf-8";
    case ".svg":
      return "image/svg+xml";
    case ".png":
      return "image/png";
    case ".woff2":
      return "font/woff2";
    default:
      return "application/octet-stream";
  }
}

function parseInterrupt(value: unknown): InterruptTurnInput {
  if (!isObject(value)) throw new Error("Invalid interrupt request.");
  return {
    botId: requireString(value.botId, "botId"),
    turnId: requireString(value.turnId, "turnId"),
  };
}

function parsePromptResponse(value: unknown): RespondToPromptInput {
  if (
    !isObject(value) ||
    (typeof value.requestId !== "string" && typeof value.requestId !== "number")
  ) {
    throw new Error("Invalid prompt response.");
  }
  if (!isObject(value.answers)) throw new Error("Prompt answers are required.");
  const answers: Record<string, string[]> = {};
  for (const [key, answer] of Object.entries(value.answers)) {
    if (!Array.isArray(answer) || !answer.every((item) => typeof item === "string")) {
      throw new Error("Invalid prompt answer.");
    }
    answers[key] = answer;
  }
  return { requestId: value.requestId, answers };
}

function parseBrowserOpen(value: unknown): BrowserOpenInput {
  if (!isObject(value)) throw new Error("Invalid browser open request.");
  return {
    url: requireString(value.url, "url"),
    ownerThreadId:
      value.ownerThreadId === null || value.ownerThreadId === undefined
        ? null
        : requireString(value.ownerThreadId, "ownerThreadId"),
    ownerBotId:
      value.ownerBotId === null || value.ownerBotId === undefined
        ? null
        : requireString(value.ownerBotId, "ownerBotId"),
  };
}

function parseVisibility(value: unknown): BrowserVisibilityInput {
  if (!isObject(value) || typeof value.visible !== "boolean") {
    throw new Error("Invalid browser visibility request.");
  }
  return {
    visible: value.visible,
    bounds: value.bounds === undefined ? undefined : parseBounds(value.bounds),
  };
}

function parseBounds(value: unknown): BrowserBounds {
  if (!isObject(value)) throw new Error("Invalid browser bounds.");
  const fields = ["x", "y", "width", "height"] as const;
  for (const field of fields) {
    if (typeof value[field] !== "number" || !Number.isFinite(value[field])) {
      throw new Error(`Invalid browser bound: ${field}.`);
    }
  }
  return {
    x: value.x as number,
    y: value.y as number,
    width: value.width as number,
    height: value.height as number,
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
