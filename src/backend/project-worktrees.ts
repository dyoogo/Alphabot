/** Project-level access to the Worktree Manager, used by the trusted IPC handlers. */
import { z } from "zod";
import type { ProjectSummary } from "../shared/ipc";
import type { WorktreeCommand, WorktreeSnapshot } from "../shared/worktrees";
import { defaultWorktreeRoot, runGit, WorktreeManager } from "./worktree-manager";

const id = z.string().min(1).max(200);
const commandSchema = z.discriminatedUnion("action", [
  z
    .object({ action: z.literal("create"), projectId: id, branch: z.string().min(1).max(100) })
    .strict(),
  z
    .object({ action: z.literal("diff"), projectId: id, path: z.string().min(1).max(1000) })
    .strict(),
  z
    .object({ action: z.literal("conflicts"), projectId: id, branch: z.string().min(1).max(100) })
    .strict(),
  z
    .object({ action: z.literal("remove"), projectId: id, path: z.string().min(1).max(1000) })
    .strict(),
]);

export function parseWorktreeCommand(input: unknown): WorktreeCommand {
  return commandSchema.parse(input);
}

async function context(project: ProjectSummary) {
  const top = await runGit(project.folder, ["rev-parse", "--show-toplevel"]);
  if (top.exitCode !== 0) return null;
  const repo = top.stdout.trim();
  const head = await runGit(repo, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
  const base = head.exitCode === 0 ? head.stdout.trim() : "HEAD";
  const worktreeRoot = defaultWorktreeRoot(repo);
  return { repo, base, worktreeRoot, manager: new WorktreeManager(repo, worktreeRoot) };
}

export async function projectWorktrees(project: ProjectSummary): Promise<WorktreeSnapshot> {
  const ctx = await context(project).catch(() => null);
  if (!ctx)
    return {
      available: false,
      reason: "The project folder is not a Git repository (or Git is unavailable).",
      worktrees: [],
    };
  return {
    available: true,
    repo: ctx.repo,
    base: ctx.base,
    worktreeRoot: ctx.worktreeRoot,
    worktrees: await ctx.manager.list(ctx.base),
  };
}

export async function projectWorktreeCommand(project: ProjectSummary, input: WorktreeCommand) {
  const command = parseWorktreeCommand(input);
  const ctx = await context(project);
  if (!ctx) throw new Error("The project folder is not a Git repository.");
  const writes = command.action === "create" || command.action === "remove";
  if (writes && project.autonomy === "plan")
    throw new Error("Planning mode does not allow creating or removing worktrees.");
  switch (command.action) {
    case "create":
      return { worktree: await ctx.manager.create({ branch: command.branch, base: ctx.base }) };
    case "diff":
      return { diff: await ctx.manager.diff(command.path, ctx.base) };
    case "conflicts":
      return { conflicts: await ctx.manager.checkConflicts(command.branch, ctx.base) };
    case "remove":
      await ctx.manager.remove(command.path, ctx.base);
      return { removed: command.path };
  }
}
