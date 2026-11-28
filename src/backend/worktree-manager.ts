/**
 * Alpha Worktree Manager: list, create, inspect, conflict-check and remove Git worktrees.
 *
 * Safety rules (enforced here, not by prompts):
 * - Git runs with `-c safe.directory=<repo>` per command; global Git config is never changed.
 * - Never uses --force, reset, clean, checkout of existing work or push.
 * - New worktrees go only under the configured worktree root, on a new branch.
 * - Removal is refused for the main worktree, locked worktrees, worktrees with uncommitted
 *   changes, and branches with commits not contained in the base ref. Removal deletes only the
 *   worktree folder; the branch and its commits are always kept.
 * - Conflict checks use `git merge-tree --write-tree`, which touches no working tree.
 *
 * A worktree is not a security sandbox: agents in it can still reach the rest of the disk.
 */
import { execFile } from "node:child_process";
import { lstat, mkdir, realpath } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import type { WorktreeConflictCheck, WorktreeInfo, WorktreeStatus } from "../shared/worktrees";

const GIT_TIMEOUT_MS = 30_000;
const MAX_OUTPUT = 4 * 1024 * 1024;
const BRANCH_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,99}$/;

export class GitError extends Error {
  constructor(
    message: string,
    readonly exitCode: number | null,
    readonly stderr: string,
  ) {
    super(message);
    this.name = "GitError";
  }
}

export interface GitResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

/** Runs git without a shell. Non-zero exits are returned unless `check` is true. */
export function runGit(
  cwd: string,
  args: string[],
  options: { check?: boolean; git?: string; safeDirectory?: string | string[] } = {},
): Promise<GitResult> {
  // safe.directory is multi-valued; on file systems without ownership (exFAT) every repository
  // and worktree Git touches must be listed. This is per command, never written to global config.
  const safe = [options.safeDirectory ?? cwd].flat();
  return new Promise((resolvePromise, reject) => {
    execFile(
      options.git ?? "git",
      [...safe.flatMap((dir) => ["-c", `safe.directory=${dir.replaceAll("\\", "/")}`]), ...args],
      {
        cwd,
        timeout: GIT_TIMEOUT_MS,
        maxBuffer: MAX_OUTPUT,
        windowsHide: true,
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0" },
      },
      (error, stdout, stderr) => {
        const exitCode =
          error && typeof (error as NodeJS.ErrnoException & { code?: unknown }).code === "number"
            ? ((error as unknown as { code: number }).code as number)
            : error
              ? -1
              : 0;
        if (error && exitCode === -1) {
          reject(new GitError(`git ${args[0]} could not run: ${error.message}`, null, stderr));
          return;
        }
        const result = { stdout: String(stdout), stderr: String(stderr), exitCode };
        if (options.check && exitCode !== 0) {
          reject(new GitError(`git ${args[0]} failed: ${String(stderr).trim()}`, exitCode, stderr));
          return;
        }
        resolvePromise(result);
      },
    );
  });
}

async function git(cwd: string, args: string[], safeDirectory?: string | string[]) {
  return (await runGit(cwd, args, { check: true, safeDirectory })).stdout;
}

export function isValidBranchName(name: string) {
  return (
    BRANCH_PATTERN.test(name) &&
    !name.includes("..") &&
    !name.includes("//") &&
    !name.endsWith("/") &&
    !name.endsWith(".lock") &&
    !name.endsWith(".") &&
    !/(^|\/)\./.test(name)
  );
}

async function real(path: string) {
  try {
    return await realpath(path);
  } catch {
    return resolve(path);
  }
}

function samePath(a: string, b: string) {
  const left = resolve(a).replaceAll("\\", "/");
  const right = resolve(b).replaceAll("\\", "/");
  return process.platform === "win32" ? left.toLowerCase() === right.toLowerCase() : left === right;
}

function isInside(parent: string, child: string) {
  const rel = relative(resolve(parent), resolve(child));
  return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
}

function parsePorcelain(text: string): Array<Omit<WorktreeInfo, "status">> {
  const items: Array<Omit<WorktreeInfo, "status">> = [];
  for (const block of text.split(/\r?\n\r?\n/)) {
    const lines = block.split(/\r?\n/).filter(Boolean);
    const path = lines.find((line) => line.startsWith("worktree "))?.slice(9);
    if (!path) continue;
    const head = lines.find((line) => line.startsWith("HEAD "))?.slice(5) ?? null;
    const branchRef = lines.find((line) => line.startsWith("branch "))?.slice(7) ?? null;
    items.push({
      path: resolve(path),
      head,
      branch: branchRef?.replace(/^refs\/heads\//, "") ?? null,
      detached: lines.includes("detached"),
      bare: lines.includes("bare"),
      locked: lines.some((line) => line === "locked" || line.startsWith("locked ")),
      prunable: lines.some((line) => line === "prunable" || line.startsWith("prunable ")),
      main: items.length === 0,
    });
  }
  return items;
}

/** Status of one worktree: changed files and commits ahead/behind `base`. */
export async function worktreeStatus(path: string, base: string | null): Promise<WorktreeStatus> {
  const porcelain = await git(path, ["status", "--porcelain=v1", "--untracked-files=normal"], path);
  const changes = porcelain.split(/\r?\n/).filter(Boolean);
  let ahead: number | null = null;
  let behind: number | null = null;
  if (base) {
    const counts = await runGit(path, ["rev-list", "--left-right", "--count", `${base}...HEAD`], {
      safeDirectory: path,
    });
    if (counts.exitCode === 0) {
      const [left, right] = counts.stdout.trim().split(/\s+/).map(Number);
      behind = Number.isFinite(left) ? left : null;
      ahead = Number.isFinite(right) ? right : null;
    }
  }
  return {
    changedFiles: changes.length,
    changes: changes.slice(0, 50),
    ahead,
    behind,
  };
}

export class WorktreeManager {
  constructor(
    readonly repo: string,
    /** Folder that holds managed worktrees. Created on demand; must not be inside the repo. */
    readonly worktreeRoot: string,
  ) {}

  async #repoRoot() {
    const top = (await git(this.repo, ["rev-parse", "--show-toplevel"])).trim();
    return real(top);
  }

  /** Managed folder with its existing ancestors resolved (handles 8.3 names and links). */
  async #root() {
    const wanted = resolve(this.worktreeRoot);
    return join(await real(dirname(wanted)), basename(wanted));
  }

  async list(base: string | null = null): Promise<WorktreeInfo[]> {
    const repo = await this.#repoRoot();
    const items = await Promise.all(
      parsePorcelain(await git(repo, ["worktree", "list", "--porcelain"], repo)).map(
        async (item) => ({ ...item, path: await real(item.path) }),
      ),
    );
    return Promise.all(
      items.map(async (item) => ({
        ...item,
        status:
          item.bare || item.prunable
            ? null
            : await worktreeStatus(item.path, base).catch(() => null),
      })),
    );
  }

  /** Creates `<worktreeRoot>/<folder>` on a new branch `branch` starting at `base`. */
  async create(input: { branch: string; base: string; folder?: string }): Promise<WorktreeInfo> {
    if (!isValidBranchName(input.branch)) throw new Error("Invalid branch name.");
    const repo = await this.#repoRoot();
    const root = await this.#root();
    if (samePath(root, repo) || isInside(repo, root))
      throw new Error("The worktree folder must be outside the repository.");
    const folder = (input.folder ?? input.branch).replaceAll("/", "-");
    if (!/^[A-Za-z0-9._-]{1,100}$/.test(folder) || folder.startsWith("."))
      throw new Error("Invalid worktree folder name.");
    const target = join(root, folder);
    try {
      await lstat(target);
      throw new Error("The worktree folder already exists.");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    const existing = await runGit(repo, [
      "show-ref",
      "--verify",
      "--quiet",
      `refs/heads/${input.branch}`,
    ]);
    if (existing.exitCode === 0) throw new Error("The branch already exists.");
    const baseCommit = (
      await git(repo, ["rev-parse", "--verify", `${input.base}^{commit}`], repo)
    ).trim();
    await mkdir(root, { recursive: true });
    if ((await lstat(root)).isSymbolicLink() || !samePath(await real(root), root))
      throw new Error("The worktree folder resolves through a link.");
    await git(repo, ["worktree", "add", "-b", input.branch, target, baseCommit], repo);
    const created = (await this.list(baseCommit)).find((item) => samePath(item.path, target));
    if (!created) throw new Error("Git did not register the new worktree.");
    return created;
  }

  /** Diff summary of a worktree against `base` (committed and uncommitted changes). */
  async diff(path: string, base: string) {
    const item = await this.#managed(path, { allowMain: true });
    const committed = await git(
      item.path,
      ["diff", "--stat", "--no-color", `${base}...HEAD`],
      item.path,
    );
    const working = await git(item.path, ["diff", "--stat", "--no-color", "HEAD"], item.path);
    return { committed: committed.trimEnd(), working: working.trimEnd() };
  }

  /** Whether `branch` merges into `into` without conflicts. Touches no working tree. */
  async checkConflicts(branch: string, into: string): Promise<WorktreeConflictCheck> {
    const repo = await this.#repoRoot();
    const result = await runGit(
      repo,
      ["merge-tree", "--write-tree", "--name-only", "--no-messages", into, branch],
      {
        safeDirectory: repo,
      },
    );
    if (result.exitCode === 0) return { clean: true, conflicts: [] };
    if (result.exitCode === 1) {
      const [, ...files] = result.stdout.split(/\r?\n/).filter(Boolean);
      return { clean: false, conflicts: files.slice(0, 100) };
    }
    throw new GitError(
      `git merge-tree failed: ${result.stderr.trim()}`,
      result.exitCode,
      result.stderr,
    );
  }

  /**
   * Removes a managed worktree folder. The branch and its commits are kept. Refused for the main
   * worktree, locked worktrees, uncommitted changes, and (unless `base` contains HEAD) unmerged work.
   */
  async remove(path: string, base: string): Promise<void> {
    const item = await this.#managed(path, { allowMain: false });
    if (item.locked) throw new Error("The worktree is locked.");
    const repo = await this.#repoRoot();
    const status = await worktreeStatus(item.path, base);
    if (status.changedFiles > 0)
      throw new Error(
        "The worktree has uncommitted changes. Commit or discard them yourself first.",
      );
    if (status.ahead === null) throw new Error("Could not compare the worktree with the base.");
    if (status.ahead > 0)
      throw new Error(
        `The branch has ${status.ahead} commit(s) not in ${base}. Integrate or review them first; nothing was removed.`,
      );
    await git(repo, ["worktree", "remove", item.path], [repo, item.path]);
  }

  async #managed(path: string, options: { allowMain: boolean }) {
    const wanted = await real(path);
    const item = (await this.list()).find((entry) => samePath(entry.path, wanted));
    if (!item) throw new Error("Unknown worktree.");
    if (item.main && !options.allowMain) throw new Error("The main worktree cannot be removed.");
    if (!item.main && !isInside(await this.#root(), item.path) && !options.allowMain)
      throw new Error("Only worktrees created under the managed folder can be removed.");
    return item;
  }
}

/** Default managed folder: a sibling of the repository, never inside it. */
export function defaultWorktreeRoot(repo: string) {
  const parent = dirname(resolve(repo));
  const name = resolve(repo).split(/[\\/]/).pop() ?? "project";
  return join(parent, `${name}.worktrees`);
}
