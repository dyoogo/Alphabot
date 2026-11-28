# Alpha Update Manager — preview retention

Status: retention planner **VERIFIED_OFFLINE**, CLI dry run **verified on the real Preview folder** (2026-11-28). `--apply` has **not** been run on real data. Staged installation (copy, hash verification, atomic switch, shortcut update) is **NOT_STARTED**.

## Policy

`src/backend/preview-retention.ts`, for `%LOCALAPPDATA%\AlphaStudioAI\Preview`:

- **Keep** the active install (the one the Desktop and Start Menu shortcuts launch), every install with a running process, and the newest other install as the **rollback copy**.
- **Remove candidates:** everything older than the rollback copy that is not running.
- With no active install identified, **nothing** is a removal candidate.
- Only real directories directly under the root are considered. Links/junctions and `.staging-*` folders are skipped.
- Also reports large files (≥ 50 MB, e.g. `resources/audio/ggml-base.bin`) duplicated across kept installs, as input for a future shared-runtime layout.

`applyRetention` re-validates each candidate immediately before deleting it: it must still be a real directory directly under the root (after resolving links), with the planned name, not active and not running. A junction inside an old install does not let deletion reach its target (tested). User data (`%APPDATA%\Alpha Studio AI`: agents, chats, sessions, skills, memory, credentials, Android keys) is outside the preview root.

## CLI

```bash
bun scripts/alpha-preview-retention.ts
```

The dry run prints KEEP/REMOVE with reasons, sizes, duplicates and warnings. Deleting requires `--apply --confirm=<N>`, where `<N>` must equal the current number of candidates, so a plan that changed since review is refused. Shortcut targets and running processes are read live from Windows.

## Evidence

- `preview-retention.test.ts`: 6 tests (policy, no-active safety, duplicates, path mapping, on-disk deletion with a candidate that starts running before apply, and a candidate replaced by a junction after planning).
- **Real dry run, 2026-11-28:** 1 install, `0.1.11-voice-20261127`, 0.85 GB; both shortcuts point to it; KEEP (active); 0 candidates. The previously reported ~22 GB is no longer present.
- **Bug found by that real run and fixed:** the first version reported no shortcut targets because PowerShell's comma binds tighter than `+` in `@(a+'x', b+'y')`.

## Not done

- Staged install/update flow with hash manifest, atomic switch and shortcut update.
- Shared runtimes (Whisper model, tools) across installs.
- Log rotation and cache limits.
- An in-app view of the plan.
