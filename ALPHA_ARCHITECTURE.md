# Alpha architecture

Status: Phase 0 audit completed with findings. Baseline UI preserved; Windows validation and asynchronous shutdown persistence fixed. Alpha product features remain pending.

The authorized application is Electron + TypeScript + SolidJS, built by electron-vite with Bun. src/main owns application lifecycle, protocol registration, trusted IPC, notifications, setup and updates. src/preload exposes a typed bridge. src/renderer/src preserves sidebar, agent editing, conversations, composer, model picker and embedded browser controls. src/backend owns Codex App Server over stdio JSONL, Claude Agent SDK, bot persistence, mailbox, queues, browser host and conversation snapshots. src/shared/ipc.ts contains shared contracts.

Persistence is currently JSON files and local workspaces, not SQLite. Retain the existing working modules; introduce projects, tasks, permission policy and structured orchestration contracts incrementally rather than duplicating the messaging infrastructure. Project separation and safe migrations need implementation and validation.

Electron main renderer: contextIsolation=true, sandbox=true, nodeIntegration=false, webSecurity=true. app.enableSandbox() is present. Browser pages are separate WebContentsView instances with permission denial. These Chromium controls do not isolate provider subprocesses from the host filesystem or network.

Baseline execution and validation evidence will be recorded in ALPHA_BUILD_REPORT.md and ALPHA_TEST_REPORT.md.

AgentService now owns tracked background completion/server-request tasks and waits for them plus drain/turn-association work during shutdown. This fixes observed writes after store cleanup and is covered by a delayed-persistence regression. It does not add OS sandboxing or provider permissions.
