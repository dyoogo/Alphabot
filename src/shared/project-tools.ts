export interface TeamMemory {
  id: string;
  projectId: string;
  title: string;
  content: string;
  authorId: string | null;
  verified: boolean;
  revision: number;
  updatedAt: string;
  expiresAt: string | null;
}
export interface ConnectorTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  fingerprint: string;
}
export interface ProjectConnector {
  id: string;
  projectId: string;
  name: string;
  url: string;
  allowLocal: boolean;
  botIds: string[];
  hasToken: boolean;
  tools: ConnectorTool[];
  approvedTools: string[];
  catalogFingerprint: string;
  updatedAt: string;
}
export interface ProjectAutomation {
  id: string;
  projectId: string;
  botId: string;
  name: string;
  kind: "daily" | "webhook" | "github" | "file";
  prompt: string;
  enabled: boolean;
  time: string;
  timezone: string;
  weekdays: number[];
  file: string;
  maxRunsPerDay: number;
  hasSecret: boolean;
  revision: number;
}
export interface AutomationRun {
  id: string;
  projectId: string;
  jobId: string;
  at: string;
  status: "starting" | "queued" | "failed" | "unknown" | "skipped";
  key: string;
  message: string;
}
export interface DemonstrationStep {
  kind: "navigate" | "click" | "input" | "scroll";
  url: string;
  target: string;
  label: string;
  at: string;
}
export interface BrowserDemonstration {
  id: string;
  projectId: string;
  tabId: string;
  status: "recording" | "draft" | "published";
  steps: DemonstrationStep[];
  skillId: string | null;
  at: string;
}
export interface ConnectorCall {
  id: string;
  projectId: string;
  connectorId: string;
  tool: string;
  at: string;
  status: "started" | "completed" | "failed" | "unknown";
  requestKey: string;
  result: string;
}
export interface ProjectToolsSnapshot {
  issues?: Array<{ jobId: string; message: string }>;
  memories: TeamMemory[];
  connectors: ProjectConnector[];
  jobs: ProjectAutomation[];
  runs: AutomationRun[];
  demonstrations: BrowserDemonstration[];
  calls: ConnectorCall[];
}
export type ProjectToolsCommand =
  | {
      action: "save_memory";
      projectId: string;
      id?: string;
      expectedRevision?: number;
      title: string;
      content: string;
      verified?: boolean;
      expiresAt?: string | null;
    }
  | { action: "delete_memory"; projectId: string; id: string; expectedRevision: number }
  | {
      action: "save_connector";
      projectId: string;
      id?: string;
      name: string;
      url: string;
      token?: string;
      allowLocal: boolean;
      botIds: string[];
    }
  | { action: "inspect_connector"; projectId: string; id: string }
  | {
      action: "grant_connector";
      projectId: string;
      id: string;
      toolNames: string[];
      catalogFingerprint: string;
    }
  | { action: "delete_connector"; projectId: string; id: string }
  | {
      action: "save_job";
      projectId: string;
      id?: string;
      expectedRevision?: number;
      botId: string;
      name: string;
      kind: ProjectAutomation["kind"];
      prompt: string;
      enabled: boolean;
      time: string;
      timezone: string;
      weekdays: number[];
      file: string;
      maxRunsPerDay: number;
    }
  | { action: "delete_job"; projectId: string; id: string }
  | { action: "rotate_webhook"; projectId: string; id: string }
  | { action: "start_demo"; projectId: string; tabId: string }
  | { action: "stop_demo"; projectId: string }
  | {
      action: "publish_demo";
      projectId: string;
      id: string;
      name: string;
      description: string;
      content: string;
      botIds: string[];
    }
  | { action: "delete_demo"; projectId: string; id: string };
export interface ProjectToolsResult {
  snapshot: ProjectToolsSnapshot;
  secret?: string;
}
