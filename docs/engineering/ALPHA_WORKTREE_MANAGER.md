# Alpha Worktree Manager

Status: **VERIFIED_OFFLINE** (2026-11-28), plus a read-only real run on the lab repository. Not packaged or installed. **A worktree is not a security sandbox.**

## What it does

`src/backend/worktree-manager.ts` with project glue in `src/backend/project-worktrees.ts`:

- **list** worktrees with branch, HEAD, lock/prunable state, changed files, and commits ahead/behind the base (the repository's current branch);
- **create** `<repo>.worktrees/<branch>` on a **new** branch from the base;
- **diff**: `--stat` of committed changes vs the base and of uncommitted changes;
- **conflict check** with `git merge-tree --write-tree`, which touches no working tree;
- **remove** a managed worktree folder.

## Safety rules (enforced in code)

- Git runs without a shell, with per-command `-c safe.directory=…` for every repository/worktree it touches. Global Git config is never changed. On G: (exFAT, no file ownership) each worktree must be listed by its own path; this was found on the real lab repository and fixed.
- Never uses `--force`, `reset`, `clean`, `push`, or a checkout of existing work.
- Branch names are validated conservatively. Existing branches and folders are refused, and the managed folder must be outside the repository and not reached through a link.
- **Removal is refused for:** the main worktree, worktrees outside the managed folder, locked worktrees, worktrees with uncommitted changes, and branches with commits not in the base. Removal deletes only the folder; **the branch and its commits are always kept**.
- In Planning mode, create/remove are refused.
- Write commands are serialized per project in the main process.

## Interface

Project Activity → **Worktrees** (loads only when opened): list with state, *Diff*, *Check conflicts*, *Remove folder* (with confirmation), and *Create worktree*.

## Evidence

- `worktree-manager.test.ts`: 7 tests with real Git in temporary repositories (create/list/status/diff, invalid inputs, conflict detection with no working-tree changes, removal rules with the branch kept, unmanaged worktree refused, helpers).
- `ProjectWorktrees.test.tsx`: 3 UI tests.
- **Real read-only run** on `.alpha-lab/project`: 9 worktrees listed with status in about 1.2 s; `agent/dev-codex` and `agent/dev-claude` merge cleanly into `main`. Nothing was created or removed on real data.

## Not done

- Automatic worktree assignment per task or agent (Task Graph integration).
- Integration (merge) of approved branches from the UI.
- Snapshots for projects without Git.
- Agent tools for worktrees.
