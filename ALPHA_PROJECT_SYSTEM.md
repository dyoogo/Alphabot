# Alpha project system

Status: planned, NOT implemented. Baseline has per-bot workspaces under the user's OpenBot folder, not the requested universal project registry.

Projects must accept existing local folders without requiring Git and detect technology from actual project files. Canonicalize and authorize root paths, evaluate junction/symlink escapes, isolate project memory and detect unavailable external/SMB volumes. A path check alone is not a sandbox.

For Git projects, preserve user changes and use independent worktrees with recorded base commits, task branches, controlled reviewed merges and explicit rollback. Never reset --hard, clean -fd or force push. Non-Git projects need recoverable snapshots with exclusions for secrets. User-provided sample project paths must not be assumed to exist.

Future UI should extend existing layout and conversations with real registry/task data, retaining typed IPC validation and persistent migrations.
