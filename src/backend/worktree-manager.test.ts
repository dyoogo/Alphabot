// @vitest-environment node
import { mkdir, mkdtemp, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  defaultWorktreeRoot,
  isValidBranchName,
  runGit,
  WorktreeManager,
} from "./worktree-manager";

let base: string;
let repo: string;
let root: string;

async function git(cwd: string, ...args: string[]) {
  return (await runGit(cwd, args, { check: true })).stdout.trim();
}
async function commit(cwd: string, file: string, content: string, message: string) {
  await writeFile(join(cwd, file), content);
  await git(cwd, "add", file);
  await git(
    cwd,
    "-c",
    "user.name=Synthetic",
    "-c",
    "user.email=synthetic@example.invalid",
    "commit",
    "-q",
    "-m",
    message,
  );
}

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), "alpha-worktrees-"));
  repo = join(base, "project");
  root = join(base, "project.worktrees");
  await mkdir(repo);
  await git(repo, "init", "-q", "-b", "main");
  await commit(repo, "app.txt", "line one\n", "initial");
});
afterEach(async () => {
  await rm(base, { recursive: true, force: true });
});

// Each case spawns dozens of git processes, which take ~0.1-0.5 s each on Windows.
describe("WorktreeManager", { timeout: 30_000 }, () => {
  it("creates a worktree on a new branch, reports status and diff, and lists it", async () => {
    const manager = new WorktreeManager(repo, root);
    const created = await manager.create({ branch: "agent/dev", base: "main" });
    expect(created).toMatchObject({ branch: "agent/dev", main: false });
    expect(created.path).toBe(join(await realpath(root), "agent-dev"));
    expect(created.status).toMatchObject({ changedFiles: 0, ahead: 0, behind: 0 });

    await commit(created.path, "app.txt", "line one\nline two\n", "feature");
    await writeFile(join(created.path, "draft.txt"), "uncommitted");
    const listed = await manager.list("main");
    expect(listed.map((item) => item.branch)).toEqual(["main", "agent/dev"]);
    const dev = listed.find((item) => item.branch === "agent/dev");
    expect(dev?.status).toMatchObject({ changedFiles: 1, ahead: 1, behind: 0 });
    expect(dev?.status?.changes).toEqual(["?? draft.txt"]);

    const diff = await manager.diff(created.path, "main");
    expect(diff.committed).toContain("app.txt");
    expect(diff.committed).toContain("1 insertion");
  });

  it("refuses invalid names, existing branches, existing folders and folders inside the repo", async () => {
    const manager = new WorktreeManager(repo, root);
    for (const name of ["", "-x", "a..b", "a/", ".hidden", "x.lock", "a b", "a;rm"]) {
      await expect(manager.create({ branch: name, base: "main" })).rejects.toThrow(
        "Invalid branch",
      );
    }
    await git(repo, "branch", "taken");
    await expect(manager.create({ branch: "taken", base: "main" })).rejects.toThrow(
      "already exists",
    );
    await mkdir(join(root, "busy"), { recursive: true });
    await expect(manager.create({ branch: "busy", base: "main" })).rejects.toThrow(
      "folder already exists",
    );
    await expect(
      new WorktreeManager(repo, join(repo, "inner")).create({ branch: "inside", base: "main" }),
    ).rejects.toThrow("outside the repository");
    await expect(manager.create({ branch: "nobase", base: "does-not-exist" })).rejects.toThrow();
  });

  it("detects merge conflicts without touching any working tree", async () => {
    const manager = new WorktreeManager(repo, root);
    const a = await manager.create({ branch: "agent/a", base: "main" });
    const b = await manager.create({ branch: "agent/b", base: "main" });
    await commit(a.path, "app.txt", "from a\n", "a");
    await commit(b.path, "app.txt", "from b\n", "b");
    await commit(b.path, "other.txt", "x\n", "other");
    expect(await manager.checkConflicts("agent/a", "main")).toEqual({ clean: true, conflicts: [] });
    await git(
      repo,
      "-c",
      "user.name=S",
      "-c",
      "user.email=s@example.invalid",
      "merge",
      "-q",
      "--ff-only",
      "agent/a",
    );
    expect(await manager.checkConflicts("agent/b", "main")).toEqual({
      clean: false,
      conflicts: ["app.txt"],
    });
    // Nothing changed in any working tree.
    expect((await manager.list("main")).every((item) => item.status?.changedFiles === 0)).toBe(
      true,
    );
  });

  it("removes only clean, integrated, managed worktrees and always keeps the branch", async () => {
    const manager = new WorktreeManager(repo, root);
    const wt = await manager.create({ branch: "agent/qa", base: "main" });
    await expect(manager.remove(repo, "main")).rejects.toThrow("main worktree");

    await writeFile(join(wt.path, "draft.txt"), "work");
    await expect(manager.remove(wt.path, "main")).rejects.toThrow("uncommitted");
    await git(wt.path, "add", "draft.txt");
    await git(
      wt.path,
      "-c",
      "user.name=S",
      "-c",
      "user.email=s@example.invalid",
      "commit",
      "-q",
      "-m",
      "qa",
    );
    await expect(manager.remove(wt.path, "main")).rejects.toThrow("1 commit(s) not in main");
    expect((await readdir(root)).includes("agent-qa")).toBe(true);

    await git(repo, "merge", "-q", "--ff-only", "agent/qa");
    await manager.remove(wt.path, "main");
    expect((await readdir(root)).includes("agent-qa")).toBe(false);
    expect(await git(repo, "branch", "--list", "agent/qa")).toContain("agent/qa");
    expect((await manager.list()).map((item) => item.branch)).toEqual(["main"]);
  });

  it("refuses to remove a worktree that is not under the managed folder", async () => {
    const outside = join(base, "manual");
    await git(repo, "worktree", "add", "-q", "-b", "manual", outside, "main");
    const manager = new WorktreeManager(repo, root);
    await expect(manager.remove(outside, "main")).rejects.toThrow("managed folder");
  });
});

describe("helpers", () => {
  it("validates branch names conservatively", () => {
    expect(isValidBranchName("agent/dev-codex")).toBe(true);
    expect(isValidBranchName("feature/x_1.2")).toBe(true);
    expect(isValidBranchName("a/.b")).toBe(false);
    expect(isValidBranchName("a//b")).toBe(false);
  });
  it("places managed worktrees next to the repository", () => {
    expect(defaultWorktreeRoot(join("C:", "work", "game"))).toBe(
      join("C:", "work", "game.worktrees"),
    );
  });
});
