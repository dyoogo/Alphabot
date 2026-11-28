/** Git worktree data shown to the interface. A worktree is not a security sandbox. */

export interface WorktreeStatus {
  changedFiles: number;
  /** First porcelain status lines, e.g. " M src/a.ts". */
  changes: string[];
  /** Commits on the worktree's HEAD that are not in the base, when a base was given. */
  ahead: number | null;
  behind: number | null;
}

export interface WorktreeInfo {
  path: string;
  head: string | null;
  branch: string | null;
  detached: boolean;
  bare: boolean;
  locked: boolean;
  prunable: boolean;
  /** The repository's main working tree. */
  main: boolean;
  status: WorktreeStatus | null;
}

export interface WorktreeConflictCheck {
  clean: boolean;
  conflicts: string[];
}

export interface WorktreeSnapshot {
  available: boolean;
  /** Why the project has no worktree view (e.g. not a Git repository). */
  reason?: string;
  repo?: string;
  base?: string;
  worktreeRoot?: string;
  worktrees: WorktreeInfo[];
}

export type WorktreeCommand =
  | { action: "create"; projectId: string; branch: string }
  | { action: "diff"; projectId: string; path: string }
  | { action: "conflicts"; projectId: string; branch: string }
  | { action: "remove"; projectId: string; path: string };
