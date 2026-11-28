import { contextBridge, ipcRenderer, webUtils } from "electron";
import {
  type AgentEvent,
  type AttachmentImportEvent,
  type ImportAttachmentsInput,
  IPC_CHANNELS,
  type OpenBotDesktopApi,
  type UpdateStatus,
} from "../shared/ipc";

const attachmentImportListeners = new Set<(event: AttachmentImportEvent) => void>();

function emitAttachmentImport(event: AttachmentImportEvent): void {
  for (const listener of attachmentImportListeners) listener(event);
}

async function importFiles(files: File[]): Promise<void> {
  if (files.length === 0) return;
  const requestId = crypto.randomUUID();
  emitAttachmentImport({ type: "started", requestId });
  try {
    const input: ImportAttachmentsInput = { paths: [], data: [] };
    for (const file of files) {
      const path = webUtils.getPathForFile(file);
      if (path) input.paths.push(path);
      else {
        input.data.push({
          name: file.name || `pasted-${Date.now()}.png`,
          mimeType: file.type,
          bytes: new Uint8Array(await file.arrayBuffer()),
        });
      }
    }
    const attachments = await ipcRenderer.invoke(IPC_CHANNELS.agentImportAttachments, input);
    emitAttachmentImport({ type: "completed", requestId, attachments });
  } catch (error) {
    emitAttachmentImport({
      type: "error",
      requestId,
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

window.addEventListener("dragover", (event) => {
  if ([...(event.dataTransfer?.items ?? [])].some((item) => item.kind === "file")) {
    event.preventDefault();
  }
});
window.addEventListener("drop", (event) => {
  const files = [...(event.dataTransfer?.files ?? [])];
  if (!files.length) return;
  event.preventDefault();
  void importFiles(files);
});
window.addEventListener("paste", (event) => {
  const files = [...(event.clipboardData?.files ?? [])];
  if (files.length) {
    event.preventDefault();
    void importFiles(files);
  }
});

const openbotApi: OpenBotDesktopApi = {
  getAppInfo: () => ipcRenderer.invoke(IPC_CHANNELS.getAppInfo),
  getSetupState: () => ipcRenderer.invoke(IPC_CHANNELS.getSetupState),
  saveSetup: (input) => ipcRenderer.invoke(IPC_CHANNELS.saveSetup, input),
  getMacPermissions: () => ipcRenderer.invoke(IPC_CHANNELS.getMacPermissions),
  requestMacPermission: (permission) =>
    ipcRenderer.invoke(IPC_CHANNELS.requestMacPermission, permission),
  openExternal: (destination) => ipcRenderer.invoke(IPC_CHANNELS.openExternal, destination),
  openUrl: (url) => ipcRenderer.invoke(IPC_CHANNELS.openUrl, url),
  agent: {
    projectInspect: (id) => ipcRenderer.invoke(IPC_CHANNELS.projectInspect, id),
    projectWorktrees: (id) => ipcRenderer.invoke(IPC_CHANNELS.projectWorktrees, id),
    projectWorktreeCommand: (input) =>
      ipcRenderer.invoke(IPC_CHANNELS.projectWorktreeCommand, input),
    projectTools: (id) => ipcRenderer.invoke(IPC_CHANNELS.projectTools, id),
    projectToolsCommand: (input) => ipcRenderer.invoke(IPC_CHANNELS.projectToolsCommand, input),
    projectWork: (id) => ipcRenderer.invoke(IPC_CHANNELS.projectWork, id),
    projectWorkCommand: (input) => ipcRenderer.invoke(IPC_CHANNELS.projectWorkCommand, input),
    mobileStatus: () => ipcRenderer.invoke(IPC_CHANNELS.mobileStatus),
    mobileStart: (input) => ipcRenderer.invoke(IPC_CHANNELS.mobileStart, input),
    mobilePair: (input) => ipcRenderer.invoke(IPC_CHANNELS.mobilePair, input),
    mobileStop: () => ipcRenderer.invoke(IPC_CHANNELS.mobileStop),
    mobileRevoke: (id) => ipcRenderer.invoke(IPC_CHANNELS.mobileRevoke, id),
    getStatus: () => ipcRenderer.invoke(IPC_CHANNELS.agentGetStatus),
    getUsage: () => ipcRenderer.invoke(IPC_CHANNELS.agentGetUsage),
    listModels: () => ipcRenderer.invoke(IPC_CHANNELS.agentListModels),
    listBots: () => ipcRenderer.invoke(IPC_CHANNELS.agentListBots),
    createBot: (input) => ipcRenderer.invoke(IPC_CHANNELS.agentCreateBot, input),
    updateBot: (input) => ipcRenderer.invoke(IPC_CHANNELS.agentUpdateBot, input),
    listProjects: () => ipcRenderer.invoke(IPC_CHANNELS.agentListProjects),
    inspectRoutines: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.routineInspect, projectId),
    chooseRoutineRunner: (projectId) =>
      ipcRenderer.invoke(IPC_CHANNELS.routineChooseRunner, projectId),
    startRoutine: (input) => ipcRenderer.invoke(IPC_CHANNELS.routineStart, input),
    authorizeRoutine: (input) => ipcRenderer.invoke(IPC_CHANNELS.routineAuthorize, input),
    revokeRoutineAuthorization: (projectId) =>
      ipcRenderer.invoke(IPC_CHANNELS.routineRevoke, projectId),
    cancelRoutine: (runId) => ipcRenderer.invoke(IPC_CHANNELS.routineCancel, runId),
    readRoutineLog: (input) => ipcRenderer.invoke(IPC_CHANNELS.routineReadLog, input),
    listSkills: () => ipcRenderer.invoke(IPC_CHANNELS.agentListSkills),
    listHiringActivity: (projectId) =>
      ipcRenderer.invoke(IPC_CHANNELS.agentListHiringActivity, projectId),
    saveSkill: (input) => ipcRenderer.invoke(IPC_CHANNELS.agentSaveSkill, input),
    deleteSkill: (skillId) => ipcRenderer.invoke(IPC_CHANNELS.agentDeleteSkill, skillId),
    createProject: (input) => ipcRenderer.invoke(IPC_CHANNELS.agentCreateProject, input),
    deleteProject: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.agentDeleteProject, projectId),
    placeBot: (input) => ipcRenderer.invoke(IPC_CHANNELS.agentPlaceBot, input),
    setProjectAutonomy: (input) => ipcRenderer.invoke(IPC_CHANNELS.agentSetProjectAutonomy, input),
    setProjectBudget: (input) => ipcRenderer.invoke(IPC_CHANNELS.agentSetProjectBudget, input),
    getProjectUsage: (projectId) =>
      ipcRenderer.invoke(IPC_CHANNELS.agentGetProjectUsage, projectId),
    chooseProjectFolder: (botId) =>
      ipcRenderer.invoke(IPC_CHANNELS.agentChooseProjectFolder, botId),
    removeProjectFolder: (input) =>
      ipcRenderer.invoke(IPC_CHANNELS.agentRemoveProjectFolder, input),
    deleteBot: (botId) => ipcRenderer.invoke(IPC_CHANNELS.agentDeleteBot, botId),
    readConversation: (botId) => ipcRenderer.invoke(IPC_CHANNELS.agentReadConversation, botId),
    chooseAttachments: () => ipcRenderer.invoke(IPC_CHANNELS.agentChooseAttachments),
    onAttachmentImport: (listener) => {
      attachmentImportListeners.add(listener);
      return () => attachmentImportListeners.delete(listener);
    },
    discardDraftAttachment: (attachmentId) =>
      ipcRenderer.invoke(IPC_CHANNELS.agentDiscardDraftAttachment, attachmentId),
    openAttachment: (input) => ipcRenderer.invoke(IPC_CHANNELS.agentOpenAttachment, input),
    sendMessage: (input) => ipcRenderer.invoke(IPC_CHANNELS.agentSendMessage, input),
    setMessageReaction: (input) => ipcRenderer.invoke(IPC_CHANNELS.agentSetMessageReaction, input),
    listQueue: (botId) => ipcRenderer.invoke(IPC_CHANNELS.agentListQueue, botId),
    cancelQueuedMessage: (input) =>
      ipcRenderer.invoke(IPC_CHANNELS.agentCancelQueuedMessage, input),
    deleteMessage: (input) => ipcRenderer.invoke(IPC_CHANNELS.agentDeleteMessage, input),
    editQueuedMessage: (input) => ipcRenderer.invoke(IPC_CHANNELS.agentEditQueuedMessage, input),
    setQueuePaused: (input) => ipcRenderer.invoke(IPC_CHANNELS.agentSetQueuePaused, input),
    interrupt: (input) => ipcRenderer.invoke(IPC_CHANNELS.agentInterrupt, input),
    respondToPrompt: (input) => ipcRenderer.invoke(IPC_CHANNELS.agentRespondToPrompt, input),
    onEvent: (listener) => {
      const handler = (_event: Electron.IpcRendererEvent, payload: AgentEvent) => listener(payload);
      ipcRenderer.on(IPC_CHANNELS.agentEvent, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.agentEvent, handler);
    },
  },
  browser: {
    open: (input) => ipcRenderer.invoke(IPC_CHANNELS.browserOpen, input),
    activate: (tabId) => ipcRenderer.invoke(IPC_CHANNELS.browserActivate, tabId),
    close: (tabId) => ipcRenderer.invoke(IPC_CHANNELS.browserClose, tabId),
    listTabs: () => ipcRenderer.invoke(IPC_CHANNELS.browserListTabs),
    getControlState: () => ipcRenderer.invoke(IPC_CHANNELS.browserGetControlState),
    setVisible: (input) => ipcRenderer.invoke(IPC_CHANNELS.browserSetVisible, input),
  },
  update: {
    getStatus: () => ipcRenderer.invoke(IPC_CHANNELS.updateGetStatus),
    check: () => ipcRenderer.invoke(IPC_CHANNELS.updateCheck),
    download: () => ipcRenderer.invoke(IPC_CHANNELS.updateDownload),
    install: () => ipcRenderer.invoke(IPC_CHANNELS.updateInstall),
    onEvent: (listener) => {
      const handler = (_event: Electron.IpcRendererEvent, status: UpdateStatus) => listener(status);
      ipcRenderer.on(IPC_CHANNELS.updateEvent, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.updateEvent, handler);
    },
  },
  maintenance: {
    exportData: () => ipcRenderer.invoke(IPC_CHANNELS.maintenanceExportData),
    exportDiagnostics: () => ipcRenderer.invoke(IPC_CHANNELS.maintenanceExportDiagnostics),
  },
};

contextBridge.exposeInMainWorld("openbot", openbotApi);
