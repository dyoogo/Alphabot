import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { access } from "node:fs/promises";
import { homedir } from "node:os";
import { extname, join, win32 } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const MINIMUM_CODEX_VERSION = [0, 144, 1] as const;

export interface CodexCliInfo {
  executable: string;
  version: string;
}

export interface ClaudeCliInfo {
  executable: string;
  version: string;
}

export class CodexCliError extends Error {
  constructor(
    message: string,
    readonly code: "missing" | "invalid" | "outdated",
  ) {
    super(message);
    this.name = "CodexCliError";
  }
}

export async function resolveCodexCli(): Promise<CodexCliInfo> {
  const candidates = await collectCandidates("codex", process.env.OPENBOT_CODEX_PATH);
  const failures: CodexCliError[] = [];

  for (const candidate of candidates) {
    if (!(await isExecutable(candidate))) continue;

    try {
      const stdout = await readCliVersion(candidate);
      const version = parseCodexVersion(stdout);
      if (!isMinimumVersion(version)) {
        throw new CodexCliError(
          `Codex CLI ${version} is too old. Alpha Studio AI requires 0.144.1 or newer.`,
          "outdated",
        );
      }

      return { executable: candidate, version };
    } catch (error) {
      failures.push(
        error instanceof CodexCliError
          ? error
          : new CodexCliError("Codex CLI was found but could not be started.", "invalid"),
      );
    }
  }

  const outdated = failures.find((failure) => failure.code === "outdated");
  if (outdated) throw outdated;
  if (failures.length > 0) {
    throw new CodexCliError(
      "Codex CLI was found but could not be started. Run `codex --version` in a new terminal.",
      "invalid",
    );
  }

  throw new CodexCliError(
    "Codex CLI was not found. Install Codex, run `codex login`, then restart Alpha Studio AI.",
    "missing",
  );
}

async function windowsStoreCodexPath(): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "Get-AppxPackage -Name OpenAI.Codex | Select-Object -ExpandProperty InstallLocation",
      ],
      { timeout: 5_000, maxBuffer: 64 * 1024, windowsHide: true },
    );
    const locations = stdout
      .split(/\r?\n/u)
      .map((line) => line.trim())
      .filter(Boolean);
    // One active registration is expected. Ambiguous registrations fail closed.
    if (locations.length !== 1 || !win32.isAbsolute(locations[0])) return null;
    return win32.join(locations[0], "app", "resources", "codex.exe");
  } catch {
    return null;
  }
}

export interface OpenCodeCliInfo {
  executable: string;
  version: string;
}

/** Finds the OpenCode CLI (used through its ACP server, `opencode acp`). */
export async function resolveOpenCodeCli(): Promise<OpenCodeCliInfo> {
  const candidates = await collectCandidates("opencode", process.env.OPENBOT_OPENCODE_PATH);
  if (process.platform === "win32" && !process.env.OPENBOT_OPENCODE_PATH?.trim()) {
    candidates.push(win32.join(homedir(), ".opencode", "bin", "opencode.exe"));
  }
  let foundCandidate = false;
  for (const candidate of [...new Set(candidates)]) {
    if (!(await isExecutable(candidate))) continue;
    foundCandidate = true;
    try {
      const stdout = await readCliVersion(candidate);
      const match = stdout.match(/(\d+)\.(\d+)\.(\d+)/);
      if (!match) throw new Error("Unreadable version.");
      return { executable: candidate, version: `${match[1]}.${match[2]}.${match[3]}` };
    } catch {
      // Try the next executable candidate.
    }
  }
  if (foundCandidate) {
    throw new CodexCliError(
      "OpenCode CLI was found but could not be started. Run `opencode --version` in a new terminal.",
      "invalid",
    );
  }
  throw new CodexCliError(
    "OpenCode CLI was not found. Install OpenCode, then restart Alpha Studio AI.",
    "missing",
  );
}

export async function resolveClaudeCli(): Promise<ClaudeCliInfo> {
  const candidates = await collectCandidates("claude", process.env.OPENBOT_CLAUDE_PATH);
  let foundCandidate = false;

  for (const candidate of candidates) {
    if (!(await isExecutable(candidate))) continue;
    foundCandidate = true;

    try {
      const stdout = await readCliVersion(candidate);
      return { executable: candidate, version: parseClaudeVersion(stdout) };
    } catch {
      // Try the next executable candidate.
    }
  }

  if (foundCandidate) {
    throw new CodexCliError(
      "Claude CLI was found but could not be started. Run `claude --version` in a new terminal.",
      "invalid",
    );
  }

  throw new CodexCliError(
    "Claude Code CLI was not found. This integration requires the CLI, even if Claude Desktop is installed. Install Claude Code, run `claude auth login`, then restart Alpha Studio AI.",
    "missing",
  );
}

export function parseCodexVersion(output: string): string {
  const match = output.match(/(?:codex-cli\s+)?(\d+)\.(\d+)\.(\d+)/i);
  if (!match) throw new CodexCliError("Unable to read the Codex CLI version.", "invalid");
  return `${Number(match[1])}.${Number(match[2])}.${Number(match[3])}`;
}

export function parseClaudeVersion(output: string): string {
  const match = output.match(/(\d+)\.(\d+)\.(\d+)(?:\s+\(Claude Code\))?/i);
  if (!match) throw new CodexCliError("Unable to read the Claude CLI version.", "invalid");
  return `${Number(match[1])}.${Number(match[2])}.${Number(match[3])}`;
}

function isMinimumVersion(version: string): boolean {
  const parts = version.split(".").map(Number);
  for (let index = 0; index < MINIMUM_CODEX_VERSION.length; index += 1) {
    if (parts[index] > MINIMUM_CODEX_VERSION[index]) return true;
    if (parts[index] < MINIMUM_CODEX_VERSION[index]) return false;
  }
  return true;
}

async function collectCandidates(
  command: "codex" | "claude" | "opencode",
  configuredPath: string | undefined,
): Promise<string[]> {
  const candidates: string[] = [];
  const override = configuredPath?.trim();
  if (override) return [override];

  if (process.platform === "win32") {
    try {
      const { stdout } = await execFileAsync("where.exe", [command], {
        timeout: 5_000,
        maxBuffer: 64 * 1024,
      });
      candidates.push(
        ...stdout
          .split(/\r?\n/u)
          .map((path) => path.trim())
          .filter(Boolean),
      );
    } catch {
      // Known Windows install locations are checked next.
    }
    candidates.push(...windowsFallbackPaths(command));
    // Store installs may have a missing or broken PATH alias. Try the registered
    // package as another candidate even when an earlier candidate cannot start.
    if (command === "codex") {
      const storePath = await windowsStoreCodexPath();
      if (storePath) candidates.push(storePath);
    }
  } else {
    try {
      const { stdout } = await execFileAsync("/bin/zsh", ["-lic", `command -v ${command}`], {
        timeout: 5_000,
        maxBuffer: 64 * 1024,
      });
      if (stdout.trim()) candidates.push(stdout.trim());
    } catch {
      // Packaged macOS apps often have a restricted PATH; known locations are checked next.
    }
    candidates.push(...posixFallbackPaths(command));
  }

  return [...new Set(candidates)];
}

export function windowsFallbackPaths(
  command: "codex" | "claude" | "opencode",
  userHome = homedir(),
  environment: NodeJS.ProcessEnv = process.env,
): string[] {
  const paths: string[] = [];
  const appData = environment.APPDATA?.trim();
  const localAppData = environment.LOCALAPPDATA?.trim();

  if (command === "codex" && localAppData) {
    paths.push(win32.join(localAppData, "Programs", "OpenAI", "Codex", "bin", "codex.exe"));
  }
  if (command === "claude" && localAppData) {
    paths.push(win32.join(localAppData, "Microsoft", "WinGet", "Links", "claude.exe"));
  }
  if (appData) paths.push(win32.join(appData, "npm", `${command}.cmd`));
  paths.push(
    win32.join(userHome, ".local", "bin", `${command}.exe`),
    win32.join(userHome, ".bun", "bin", `${command}.exe`),
    win32.join(userHome, ".bun", "bin", `${command}.cmd`),
  );
  if (localAppData) {
    paths.push(
      win32.join(localAppData, "pnpm", `${command}.exe`),
      win32.join(localAppData, "pnpm", `${command}.cmd`),
    );
  }

  return paths;
}

function posixFallbackPaths(command: "codex" | "claude" | "opencode"): string[] {
  const paths = [join(homedir(), ".local", "bin", command)];
  if (command === "claude") paths.push(join(homedir(), ".claude", "local", "claude"));
  paths.push(`/opt/homebrew/bin/${command}`, `/usr/local/bin/${command}`);
  return paths;
}

async function readCliVersion(candidate: string): Promise<string> {
  if (process.platform === "win32" && [".bat", ".cmd"].includes(extname(candidate).toLowerCase())) {
    const commandProcessor = process.env.ComSpec?.trim() || "cmd.exe";
    const escapedCandidate = candidate.replaceAll("%", "%%");
    const { stdout } = await execFileAsync(
      commandProcessor,
      ["/d", "/s", "/c", `""${escapedCandidate}" --version"`],
      {
        timeout: 5_000,
        maxBuffer: 64 * 1024,
        windowsHide: true,
        windowsVerbatimArguments: true,
      },
    );
    return stdout;
  }

  const { stdout } = await execFileAsync(candidate, ["--version"], {
    timeout: 5_000,
    maxBuffer: 64 * 1024,
    windowsHide: process.platform === "win32",
  });
  return stdout;
}

async function isExecutable(path: string): Promise<boolean> {
  try {
    await access(path, process.platform === "win32" ? constants.F_OK : constants.X_OK);
    return true;
  } catch {
    return false;
  }
}
