# Alpha Engine 3 — baseline audit

Audit date: 2026-11-28, 11:14–11:20 (São Paulo, UTC-3). Auditor: Claude Code session.
Scope: read-only inspection plus local offline checks. No model turns, no credentials, no builds, no installs, no push, no process termination.

Historical reports (ALPHA_PROGRESS.md, CLAUDE_HANDOFF.md) were read as context only. Every number in the "Measured now" sections was observed in this session; anything else is labelled historical.

## 1. Repository state

| Item | Observed |
| --- | --- |
| Workspace | `G:\AlphaStudio\Alpha-Studio-AI` |
| Branch | `alpha/development`, HEAD `f57a93c` (docs: record agent and model discovery checkpoint) |
| Commits since authorized base `e9cae2a` (OpenBot v0.1.11) | 4 (`85d096f`, `98531c8`, `ec000c2`, `f57a93c`) |
| Uncommitted work | 143 status entries: 46 modified tracked files (+12 405 / −670 lines) and ~97 untracked paths, including most of the Alpha product source (project store, project work, routines, security policy, MCP server/connector, mobile server/tunnel, audio, Android client) |
| Worktrees | 1 (main checkout only) |
| Remote | `origin` = `https://github.com/dyoogo/Alphabot.git` |

**Risk (P0, data loss):** almost every Alpha feature since `f57a93c` exists only as uncommitted work on an exFAT drive. One accidental checkout, reset or disk fault loses days of work. A local checkpoint commit (no push) is recommended once the reserved owner agrees; see §6.

## 2. Coordination state (agent bridge)

- Codex holds active reservations on nearly all core files (`agent-service`, `claude-client`, `mailbox-store`, `project-tools*`, `project-work`, `mobile-*`, `audio-*`, `main/index`, `preload/index`, `shared/ipc`, `App.tsx`, `styles.css`, `i18n`, `ALPHA_PROGRESS.md`, `CLAUDE_HANDOFF.md`, `THIRD_PARTY_NOTICES.md`, and others), plus `hardware:heavy` and the tasks `alpha-studio-ai-chief-mobile`, `alpha-studio-ai-project-tools` and `alpha-studio-ai-voice-transcription`.
- The latest reservation is `2026-11-28 01:20` bridge time; the latest source edit is `2026-11-27 22:26` local. At audit time no Codex, Bun, Node build, Electron, Gradle or Java process was running (only `codex-windows-sandbox-service`).
- The reservations therefore look stale, but the bridge has no expiry and only the owner can release. This audit did **not** edit any Codex-reserved file or take `hardware:heavy`.
- This session reserved `task:alpha-engine-3-audit`, `file:docs/engineering/alpha_engine_3_baseline.md` and `file:src/backend/mcp-server.test.ts`.

## 3. Measured now — offline checks

Environment: local Bun 1.3.11 (`.alpha-tools`), Vitest 4.1.10, Windows 11, `ELECTRON_OVERRIDE_DIST_PATH` set to the TEMP runtime.

| Check | Command | Exit | Result |
| --- | --- | --- | --- |
| Typecheck (node + renderer) | `bun run typecheck` | 0 | Clean |
| Lint | `bun run lint` | **1** | 3 errors: formatter diffs in `src/backend/project-tools.ts`, `src/backend/project-tools.test.ts`, `src/renderer/src/components/ProjectTools.tsx` (all Codex-reserved). Also 5 `useTemplate` infos |
| Unit tests, before fix | `bun run test` | **1** | 33 files; **313 passed, 1 failed** (`mcp-server.test.ts`: tool list missing `alpha_list_skills`, `alpha_save_skill`) |
| Unit tests, after fix (affected file) | `bun x vitest run src/backend/mcp-server.test.ts` | 0 | 10/10 |
| Lint on fixed file | `bun x biome check src/backend/mcp-server.test.ts` | 0 | Clean |
| Browser smoke, build, package, native | — | NOT_RUN | `hardware:heavy` held by Codex |

### After the first fixes (same day, after the operator authorized the reservation transfer)

| Check | Command | Exit | Result |
| --- | --- | --- | --- |
| Full check | `bun run check` | **0** | Lint 150 files (5 infos), both typechecks, **321/321 tests in 34 files**, BrowserHost smoke passed, electron-vite build |
| Mutation check | project-tools tests with call-history pruning disabled | 1 (expected) | The new rotation test fails without the fix |

The first full-check attempt failed in the browser smoke step: `ELECTRON_OVERRIDE_DIST_PATH` must point to `%TEMP%\alpha-studio-electron-43.4.0\dist`, not its parent. The TEMP `electron.exe` hash equals `node_modules/electron/dist/electron.exe` (`bab31519…ade4`).

Not done: Windows package, verifier, native fixture, install. The installed preview does not contain these fixes.

Historical claims superseded by this measurement: "163 tests / 11 files" (voice checkpoint) and "168 tests / 6 files" (message delete) were **affected-suite** counts, not the whole repository. The whole repository now has 314 tests in 33 files.

## 4. Measured now — host and installation

| Item | Observed |
| --- | --- |
| CPU / RAM / GPU | AMD 4700S 8-core, 16 GB, AMD Radeon RX 5500 XT |
| Free space | C: 25.8 GB, D: 109.2 GB, G: 18.6 GB, Z: 158.1 GB |
| G: filesystem | **exFAT** (label `SSD_128GB`). `icacls G:\` reports no permissions: every user has full control |
| Preview installs | `%LOCALAPPDATA%\AlphaStudioAI\Preview` holds **1 install**, `0.1.11-voice-20261127`, **0.85 GB** |
| Shortcuts | Desktop and Start Menu both point to `Preview\0.1.11-voice-20261127\AlphaStudioAI.exe` |
| Running Alpha processes | None from Preview at audit time |

The previously reported ~22 GB accumulation is **no longer present**: the directory has already been reduced to the single active install. No record of who cleaned it or when was found in this audit, and there is no rollback copy. The retention policy (one active + one rollback + staging) is still **NOT_STARTED** as code.

## 5. Feature status matrix

States: `IMPLEMENTED_UNVERIFIED`, `VERIFIED_OFFLINE`, `VERIFIED_LIVE`, `PACKAGED`, `INSTALLED`, `BLOCKED`, `NOT_STARTED`. "Hist." means the evidence is from earlier reports and was not re-run here.

| Area | State | Evidence and limits |
| --- | --- | --- |
| Codex App Server adapter | VERIFIED_OFFLINE; catalog VERIFIED_LIVE (hist.) | Unit tests pass now. Live: only `model/list` metadata (2026-11-27). No authorized inference turn ever run |
| Claude Agent SDK adapter | VERIFIED_OFFLINE; catalog VERIFIED_LIVE (hist.) | Same as Codex. `supportedModels()` only |
| OpenCode via ACP | IMPLEMENTED_UNVERIFIED | `acp-client.ts` + tests pass offline; no `project_work` tools; not validated with a real OpenCode |
| Ollama / llama.cpp / LM Studio | NOT_STARTED | No adapter in `src/backend` |
| Agent profiles, templates, per-agent provider/model | VERIFIED_OFFLINE, INSTALLED (hist.) | Profiles installed earlier. **IT specialist catalog (93 templates, 8 departments): VERIFIED_OFFLINE 2026-11-28, not installed** — see ALPHA_AGENT_CATALOG.md |
| Mailbox, queues, delete, dedup | VERIFIED_OFFLINE, INSTALLED (hist.) | Idempotency keys exist (`threadId:turnId:callId`). No structured `AlphaEvent` protocol, no dead-letter queue |
| Delegation limits | VERIFIED_OFFLINE | `maxChainDepth`, governor rate limit on agent messages, boss-only effort override |
| Project tasks / chief routing | VERIFIED_OFFLINE, INSTALLED (hist.) | `project-work.ts`. **Task Graph dependencies: VERIFIED_OFFLINE 2026-11-28, not installed** — see ALPHA_TASK_GRAPH.md |
| Smart Queue reply batching + fanout limit | VERIFIED_OFFLINE (2026-11-28), not installed | See ALPHA_EVENT_PROTOCOL.md |
| Model Router categories | VERIFIED_OFFLINE (2026-11-28), not installed | See ALPHA_MODEL_ROUTER.md |
| Project Intelligence | VERIFIED_OFFLINE (2026-11-28), not installed | Deterministic scan + Project profile panel; real run on this repository only — see ALPHA_PROJECT_INTELLIGENCE.md |
| Security policy (restricted default, approvals, budget, hash-chained audit) | VERIFIED_OFFLINE, INSTALLED (hist.) | See §7 for the limits that matter |
| Project tools: memory, connectors (MCP client), automations, demos | IMPLEMENTED_UNVERIFIED (wired) | `ProjectToolsStore` is now constructed in `main/index.ts:799` and has tests, but lint fails on these files and nothing was validated live |
| Skills | IMPLEMENTED_UNVERIFIED | `skill-store.ts`, IPC and MCP tools exist; no validation state, versioning or permission declaration per skill |
| MCP server (external AIs control Alpha) | VERIFIED_OFFLINE | Off by default, `allowMessages` gate. 10/10 tests after this audit's fix |
| Mobile server, QR pairing, Android APK | VERIFIED_OFFLINE, PACKAGED (hist.) | Not tested on a physical Android device |
| Audio upload + local Whisper.cpp | VERIFIED_OFFLINE, INSTALLED (hist.) | Synthetic audio only; no real microphone test |
| Worktree Manager | VERIFIED_OFFLINE (2026-11-28), not installed | Real read-only run on the lab repo — see ALPHA_WORKTREE_MANAGER.md |
| Update Manager retention | VERIFIED_OFFLINE + real dry run (2026-11-28) | `--apply` never run on real data; staged installer NOT_STARTED — see ALPHA_UPDATE_MANAGER.md |
| Project Map, Native Runner, Unity/Unreal, Benchmark Lab, Live Network/Office, AlphaEvent envelope/dead-letter, Context Optimizer | NOT_STARTED | The lab worktrees in `.alpha-lab` were created by a script, not by a product feature |

## 5b. Installation update (2026-11-28)

Preview `0.1.11-engine3-20261128` is installed (shortcuts updated, hashes verified, previous install kept for rollback). The modules marked VERIFIED_OFFLINE above are therefore also **INSTALLED**, but none is VERIFIED_LIVE: no real provider turn has exercised them.

## 6. Known issues: findings in code

| # | Issue from the 3.0 prompt | Finding |
| --- | --- | --- |
| 1 | Failing check | **Fixed.** Formatter applied, stale test updated; full check exit 0 |
| 2 | "enqueue with 3 args / history slices" (handoff note) | **Stale note.** `ProjectToolsDependencies.enqueue` now takes `(botId, text, key, authorized)`, and the automation path re-checks `enabled`, `revision`, project and agent membership before queuing |
| 3 | History growth | **Fixed** with `pruneHistory` (finished entries older than 7 days are evicted at the cap; in-flight never; still fails closed). Original finding: `ProjectToolsStore` caps connector calls at 1000 and automation runs at 2000 by throwing, with no rotation (`project-tools.ts:545`, `:659`). The count is **global across all projects** (`this.#state.calls.length`, `this.#state.runs.length`), so once the store reaches the cap, connectors and automations stop permanently for every project. The push before the check is safe: `#mutate` restores a `structuredClone` snapshot on throw (`project-tools.ts:225`, `:241`) |
| 4 | `reasoningEffort` shown as text | Not reproduced. Both adapters expose `reasoningEffort` as a typed `send_message` argument (enum low–xhigh) and the service validates it. The catalog can also advertise `max`/`ultra`, which `send_message` rejects. A reproduction transcript is needed to go further |
| 5 | "Connection required" / paused queues / old sessions without tools | Not reproducible offline; needs the installed app's logs. Not investigated live (no turns authorized) |
| 6 | Uncommitted work | See §1: P0 data-loss risk |

## 7. Security baseline (P0)

- **G: is exFAT.** NTFS ACLs, junction controls and per-user isolation are impossible on it. Codex `workspace-write` and the UI path filters cannot stop a child process from writing anywhere on G:. Real projects that need OS-level confinement must live on an NTFS volume (C: or D:).
- **Full-access mode remains reachable** when an agent's scope is `full-access`: Codex gets `approvalPolicy: never` + `danger-full-access` (`security-policy.ts:253`, `:266`) and Claude gets `bypassPermissions` + user/project settings sources (`claude-client.ts:305–311`). The restricted mode is the default. Full access must stay an explicit, per-agent user choice.
- **Provider child environment.** Claude and Codex used to receive the full `process.env`. **Fixed:** `src/backend/child-env.ts` now removes secret-shaped variables (plus `ELECTRON_RUN_AS_NODE`, `NODE_OPTIONS`) and keeps toolchain/proxy settings and each provider's own auth variables. It is deliberately not a strict allowlist, because agent tools need `JAVA_HOME`, `VULKAN_SDK` and similar. Remaining gap: OpenCode via ACP still gets the full environment, because it reads many providers' keys.
- **MCP server skill tools.** `alpha_save_skill` lets an enabled external MCP client write instructions that agents load. It is the same privilege class as `alpha_update_agent` (which already edits instructions), and the server is off by default. Its annotation is correctly `readOnlyHint: false`, now covered by a test.
- Electron sandbox/context isolation does not confine the CLI processes; Private mode with enforced egress blocking is NOT_STARTED.

## 8. Recommended next actions, in order

1. ~~Resolve stale reservations, formatter fixes, full check~~ — done.
2. Make a local checkpoint commit of the existing work (no push), with the operator's approval.
3. ~~History cap~~ — done. 4. ~~Child environment~~ — done (OpenCode gap remains).
5. Package and verify a new preview with these fixes, then follow the 3.0 priorities: provider stabilization with logs from the installed app, Smart Queue event protocol, task graph, IT specialist catalog.
