import { readFile, writeFile } from "node:fs/promises";
import { isAbsolute, parse, relative, resolve, sep } from "node:path";
import { isProjectAutonomy, type ProjectAutonomy } from "../shared/ipc";
import { isRecord } from "./protocol";

/**
 * Per-agent execution policy. Agents are "restricted" by default: they read and write only inside
 * their own workspace plus project folders the user approved, and anything else (shell commands for
 * Claude, network, writes elsewhere, secrets) needs an explicit human approval. "full-access" is the
 * inherited OpenBot behavior and must be opted into per agent in security-policy.json.
 */

export const SECURITY_CONFIG_FILE = "security-policy.json";

export type SecurityMode = "restricted" | "full-access";

export interface ExecutionLimits {
  /** Turns one agent may start in a rolling hour. */
  maxTurnsPerHour: number;
  /** Turns one agent may start in a rolling day. */
  maxTurnsPerDay: number;
  /** Turns running at the same time across all agents. */
  maxConcurrentTurns: number;
  /** A running turn is interrupted after this many minutes. */
  maxTurnMinutes: number;
  /** Messages one agent may send to teammates in a rolling hour. */
  maxAgentMessagesPerHour: number;
  /** Longest reply chain between agents before delegation stops. */
  maxChainDepth: number;
  /** Teammates one agent message may address at once (Smart Queue fanout limit). */
  maxFanout: number;
}

export interface SecurityConfig {
  version: 1;
  /** Folders under which agents may be granted project access (e.g. a clients folder). */
  allowedProjectRoots: string[];
  /** Agents that keep the unrestricted inherited behavior. Empty by default. */
  fullAccessBotIds: string[];
  limits: ExecutionLimits;
}

export const DEFAULT_LIMITS: ExecutionLimits = {
  maxTurnsPerHour: 20,
  maxTurnsPerDay: 100,
  maxConcurrentTurns: 3,
  maxTurnMinutes: 30,
  maxAgentMessagesPerHour: 30,
  maxChainDepth: 8,
  maxFanout: 6,
};

const LIMIT_BOUNDS: Record<keyof ExecutionLimits, [number, number]> = {
  maxTurnsPerHour: [1, 1_000],
  maxTurnsPerDay: [1, 10_000],
  maxConcurrentTurns: [1, 32],
  maxTurnMinutes: [1, 24 * 60],
  maxAgentMessagesPerHour: [1, 1_000],
  maxChainDepth: [1, 64],
  maxFanout: [1, 32],
};

export async function readSecurityConfig(path: string): Promise<SecurityConfig> {
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    const missing = error instanceof Error && "code" in error && error.code === "ENOENT";
    if (!missing && !(error instanceof SyntaxError)) throw error;
    // A corrupt file falls back to the restrictive defaults instead of granting anything.
  }
  const stored = isRecord(parsed) ? parsed : {};
  const storedLimits = isRecord(stored.limits) ? stored.limits : {};
  const limits = { ...DEFAULT_LIMITS };
  for (const key of Object.keys(LIMIT_BOUNDS) as Array<keyof ExecutionLimits>) {
    const value = storedLimits[key];
    const [min, max] = LIMIT_BOUNDS[key];
    if (Number.isInteger(value) && Number(value) >= min && Number(value) <= max) {
      limits[key] = Number(value);
    }
  }
  const config: SecurityConfig = {
    version: 1,
    allowedProjectRoots: stringList(stored.allowedProjectRoots).filter((root) => isAbsolute(root)),
    fullAccessBotIds: stringList(stored.fullAccessBotIds),
    limits,
  };
  if (JSON.stringify(stored) !== JSON.stringify(config)) {
    await writeFile(path, `${JSON.stringify(config, null, 2)}\n`, {
      encoding: "utf8",
      mode: 0o600,
    });
  }
  return config;
}

export async function writeSecurityConfig(path: string, config: SecurityConfig): Promise<void> {
  await writeFile(path, `${JSON.stringify(config, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
}

/**
 * Checks a folder the user picked in the native dialog before it becomes an approved project
 * root. Drive roots, the whole home folder and credential locations are too broad to grant.
 */
export function assertGrantableFolder(folder: string, homePath: string): string {
  if (!isAbsolute(folder)) throw new Error("Choose an absolute folder.");
  const resolved = resolve(folder);
  if (parse(resolved).root === resolved) {
    throw new Error(
      "A whole drive cannot be a project folder. Choose or create a folder inside it.",
    );
  }
  if (comparable(resolved) === comparable(resolve(homePath))) {
    throw new Error(
      "Your whole user folder cannot be a project folder. Choose a folder inside it.",
    );
  }
  if (isWithin(homePath, [resolved])) {
    throw new Error("This folder contains your user folder; choose a more specific folder.");
  }
  if (isSensitivePath(resolved) || isWithin(resolved, [resolve(homePath, "AppData")])) {
    throw new Error("This folder holds credentials or app data and cannot be a project folder.");
  }
  return resolved;
}

export interface AgentScope {
  mode: SecurityMode;
  /** False for coordinate-only agents: edits and commands are blocked, not just asked. */
  canModify?: boolean;
  /** Project mode; missing means "accept-edits". */
  autonomy?: ProjectAutonomy;
  /** Folders the agent may read without asking. */
  readRoots: string[];
  /** Folders the agent may change without asking. */
  writeRoots: string[];
}

export function scopeForBot(
  bot: { id: string; workspacePath: string; projectRoots?: string[]; coordinatorOnly?: boolean },
  sharedRoot: string,
  config: SecurityConfig,
  autonomy?: ProjectAutonomy,
): AgentScope {
  const projectRoots = (bot.projectRoots ?? []).filter((root) =>
    isWithin(root, config.allowedProjectRoots),
  );
  const writeRoots = unique([bot.workspacePath, sharedRoot, ...projectRoots]);
  if (bot.coordinatorOnly || autonomy === "plan") {
    // Coordination and planning are enforced even when the agent was opted into full access.
    return {
      mode: "restricted",
      canModify: false,
      ...(autonomy ? { autonomy } : {}),
      readRoots: writeRoots,
      writeRoots: [],
    };
  }
  if (autonomy === "full-access" || config.fullAccessBotIds.includes(bot.id)) {
    return {
      mode: "full-access",
      ...(autonomy ? { autonomy } : {}),
      readRoots: writeRoots,
      writeRoots,
    };
  }
  return {
    mode: "restricted",
    ...(autonomy ? { autonomy } : {}),
    readRoots: writeRoots,
    writeRoots,
  };
}

/** Rejects project folders outside the user-approved roots, so content cannot widen access. */
export function validateProjectRoots(roots: string[], config: SecurityConfig): string[] {
  if (roots.length > 16) throw new Error("At most 16 project folders per agent.");
  return unique(
    roots.map((root) => {
      if (!isAbsolute(root)) throw new Error(`Project folder must be an absolute path: ${root}`);
      if (!isWithin(root, config.allowedProjectRoots)) {
        throw new Error(
          `Project folder is outside allowedProjectRoots in security-policy.json: ${root}`,
        );
      }
      if (isSensitivePath(root)) throw new Error(`Project folder is sensitive: ${root}`);
      return resolve(root);
    }),
  );
}

export function isWithin(target: string, roots: string[]): boolean {
  if (!isAbsolute(target)) return false;
  const normalized = comparable(resolve(target));
  return roots.some((root) => {
    const base = comparable(resolve(root));
    if (normalized === base) return true;
    const rel = relative(base, normalized);
    return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
  });
}

const SENSITIVE_SEGMENTS = [
  `${sep}.ssh${sep}`,
  `${sep}.aws${sep}`,
  `${sep}.azure${sep}`,
  `${sep}.gnupg${sep}`,
  `${sep}.kube${sep}`,
  `${sep}.docker${sep}`,
  `${sep}.codex${sep}`,
  `${sep}.claude${sep}`,
  `${sep}.config${sep}gcloud${sep}`,
  `${sep}microsoft${sep}credentials${sep}`,
  `${sep}microsoft${sep}protect${sep}`,
];
const SENSITIVE_NAMES =
  /(^|[\\/])(\.env(\..*)?|\.npmrc|\.pypirc|\.netrc|\.git-credentials|id_(rsa|dsa|ecdsa|ed25519)(\.pub)?|.*\.(pem|key|pfx|p12|kdbx)|credentials(\.json)?|auth\.json|secrets?\.(json|ya?ml|toml))$/i;

export function isSensitivePath(path: string): boolean {
  const normalized = comparable(`${resolve(path)}${sep}`);
  if (SENSITIVE_SEGMENTS.some((segment) => normalized.includes(comparable(segment)))) return true;
  return SENSITIVE_NAMES.test(resolve(path));
}

/**
 * Reads the scope AgentService passes to non-Codex adapters (params.alphaSecurity).
 * Missing or malformed input fails closed to the restricted scope of the given roots.
 */
export function scopeFromThreadParams(params: unknown, roots: string[]): AgentScope {
  const raw = isRecord(params) && isRecord(params.alphaSecurity) ? params.alphaSecurity : null;
  const list = (value: unknown) =>
    Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
  const autonomy = raw && isProjectAutonomy(raw.autonomy) ? raw.autonomy : undefined;
  if (raw?.mode === "full-access" && raw.canModify !== false) {
    return {
      mode: "full-access",
      ...(autonomy ? { autonomy } : {}),
      readRoots: list(raw.readRoots),
      writeRoots: list(raw.writeRoots),
    };
  }
  return {
    mode: "restricted",
    ...(raw?.canModify === false ? { canModify: false } : {}),
    ...(autonomy && autonomy !== "full-access" ? { autonomy } : {}),
    readRoots: raw ? list(raw.readRoots) : roots,
    writeRoots: raw ? list(raw.writeRoots) : roots,
  };
}

export const COORDINATOR_ONLY_MESSAGE =
  "This agent is in coordinate-only mode: Alpha Studio blocks editing files and running commands. Delegate the implementation to a teammate with openbot.send_message and report back.";

export function codexThreadSecurity(scope: AgentScope) {
  if (scope.canModify === false) return { approvalPolicy: "on-request", sandbox: "read-only" };
  return scope.mode === "full-access"
    ? { approvalPolicy: "never", sandbox: "danger-full-access" }
    : {
        // Manual mode: Codex asks before anything it does not consider read-only.
        approvalPolicy: scope.autonomy === "manual" ? "untrusted" : "on-request",
        sandbox: "workspace-write",
      };
}

export function codexTurnSecurity(scope: AgentScope) {
  if (scope.canModify === false) {
    return { approvalPolicy: "on-request", sandboxPolicy: { type: "readOnly" } };
  }
  return scope.mode === "full-access"
    ? { approvalPolicy: "never", sandboxPolicy: { type: "dangerFullAccess" } }
    : {
        approvalPolicy: scope.autonomy === "manual" ? "untrusted" : "on-request",
        sandboxPolicy: {
          type: "workspaceWrite",
          writableRoots: scope.writeRoots,
          networkAccess: false,
        },
      };
}

export type ToolDecision =
  | { decision: "allow"; summary: string }
  | { decision: "ask"; summary: string; reason: string; key: string }
  | { decision: "deny"; summary: string; reason: string };

const ALWAYS_ALLOWED = new Set([
  "TodoWrite",
  "Task",
  "Agent",
  "ExitPlanMode",
  "BashOutput",
  "KillShell",
  "KillBash",
  "ListMcpResourcesTool",
  "mcp__openbot__list_agents",
  "mcp__openbot__send_message",
  "mcp__openbot__hire_teammate",
  "mcp__openbot__read_skill",
  // Transport dispatch only: RoutineService enforces the persisted, project-scoped chief grant.
  "mcp__openbot__run_project_routine",
  "mcp__openbot__project_routine_result",
  "mcp__openbot_browser__list_tabs",
  "mcp__openbot_browser__snapshot",
  "mcp__openbot_browser__screenshot",
  "mcp__openbot_browser__close_tab",
]);
const READ_TOOLS = new Set(["Read", "NotebookRead", "Glob", "Grep", "LS"]);
const WRITE_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
const SHELL_TOOLS = new Set(["Bash", "PowerShell"]);
// Read-only git inspection without shell metacharacters runs without asking.
const SAFE_COMMAND =
  /^git(\s+-C\s+"?[^"&|;<>`$]+"?)?\s+(status|diff|log|show|rev-parse|branch|ls-files)(\s+[^&|;<>`$\n\r]*)?$/;

/** Classifies a Claude tool call for an agent scope. Unknown tools fail closed to "ask". */
export function classifyClaudeTool(tool: string, input: unknown, scope: AgentScope): ToolDecision {
  const args = isRecord(input) ? input : {};
  const summary = summarizeTool(tool, args);
  if (scope.mode === "full-access") return { decision: "allow", summary };
  if (ALWAYS_ALLOWED.has(tool)) return { decision: "allow", summary };
  if (scope.canModify === false) {
    const command = typeof args.command === "string" ? args.command.trim() : "";
    const readOnlyShell = SHELL_TOOLS.has(tool) && SAFE_COMMAND.test(command);
    if (WRITE_TOOLS.has(tool) || (SHELL_TOOLS.has(tool) && !readOnlyShell)) {
      return { decision: "deny", summary, reason: COORDINATOR_ONLY_MESSAGE };
    }
  }

  if (READ_TOOLS.has(tool) || WRITE_TOOLS.has(tool)) {
    const target = toolPath(args, scope);
    const roots = WRITE_TOOLS.has(tool) ? scope.writeRoots : scope.readRoots;
    const verb = WRITE_TOOLS.has(tool) ? "write" : "read";
    if (!target) return ask(summary, `${tool} without a resolvable path`, `${tool}:?`);
    if (isSensitivePath(target)) {
      return ask(summary, `${verb} a sensitive file (credentials or keys)`, `${tool}:${target}`);
    }
    if (!isWithin(target, roots)) {
      return ask(summary, `${verb} outside the agent's approved folders`, `${tool}:${target}`);
    }
    if (WRITE_TOOLS.has(tool) && scope.autonomy === "manual") {
      return ask(
        summary,
        "change a file (Manual mode asks before every change)",
        `${tool}:${target}`,
      );
    }
    return { decision: "allow", summary };
  }

  if (SHELL_TOOLS.has(tool)) {
    const command = typeof args.command === "string" ? args.command.trim() : "";
    if (SAFE_COMMAND.test(command)) return { decision: "allow", summary };
    // Automatic mode runs commands without asking; files outside the folder, secrets and
    // internet tools still go through the checks above and below.
    if (scope.autonomy === "auto") return { decision: "allow", summary };
    return ask(
      summary,
      "run a shell command (not sandboxed by Claude on Windows)",
      `shell:${command}`,
    );
  }

  if (tool === "WebFetch" || tool === "WebSearch") {
    return ask(summary, "access the internet", `${tool}:${String(args.url ?? args.query ?? "")}`);
  }
  if (tool === "mcp__openbot_browser__open" || tool === "mcp__openbot_browser__act") {
    return ask(summary, "use the browser (network access)", `${tool}:${String(args.url ?? "")}`);
  }
  return ask(summary, `use the tool ${tool}`, `tool:${tool}`);
}

/** Decides Codex dynamic browser tools with the same network rule as Claude. */
export function classifyBrowserTool(tool: string, input: unknown, scope: AgentScope): ToolDecision {
  return classifyClaudeTool(`mcp__openbot_browser__${tool}`, input, scope);
}

function ask(summary: string, reason: string, key: string): ToolDecision {
  return { decision: "ask", summary, reason, key: key.slice(0, 500) };
}

function toolPath(args: Record<string, unknown>, scope: AgentScope): string | null {
  const raw = args.file_path ?? args.notebook_path ?? args.path;
  if (raw === undefined || raw === null || raw === "") return scope.readRoots[0] ?? null;
  if (typeof raw !== "string") return null;
  return isAbsolute(raw) ? resolve(raw) : resolve(scope.readRoots[0] ?? ".", raw);
}

export function summarizeTool(tool: string, args: Record<string, unknown>): string {
  const detail =
    args.command ?? args.file_path ?? args.notebook_path ?? args.path ?? args.url ?? args.query;
  const text = typeof detail === "string" ? detail : "";
  return `${tool}${text ? `: ${text}` : ""}`.slice(0, 500);
}

function comparable(path: string): string {
  return process.platform === "win32" ? path.toLowerCase() : path;
}

function unique(values: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const key = comparable(resolve(value));
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(resolve(value));
  }
  return result;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string" && item.trim() !== "")
    : [];
}
