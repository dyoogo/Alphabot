# Alpha test report

## Low-consumption laboratory — 2026-11-26

Full application check exit 0: 15 files / 146 tests passed, lint, both typechecks, real browser smoke and build. New regression proves an explicit missing Codex override does not fall through to the real Store installation. Real Store discovery was separately checked with --version only (0.171.0). Initial lint failed on generated worktrees; .alpha-lab exclusion fixed the scope, no application test was removed.

Independent .alpha-lab/project: node --test exit 0, 6 passed, including validation, immutable completion, idempotence, missing IDs and mixed/empty summaries. Eight distinct Git worktrees/branches verified. Offline setup rerun preserved all nine records without duplicating the eight new profiles; all new thread IDs null, mailbox empty. Package verifier exit 0; real profile hash unchanged. No inference, measured token reduction or automatic delegation test. Evidence: docs/audit/low-consumption-team.json and commands.jsonl.

## Agent teams and dynamic model discovery — 2026-11-26

Implemented the user's requested per-agent setup: plus → Create new agent → template/name/specialty/instructions → Codex or Claude → Criar agente. Ten editable specialist templates plus Custom create inactive, real persisted profiles; saving does not start a provider or send a message. Repeated providers are allowed. New CreateBotInput is validated through trusted IPC/preload and stored with independent IDs/workspaces. Optional profileConfigured preserves older JSON records and avoids overwriting configured template instructions with generic onboarding. The global default provider is not changed by individual selections.

Availability is now evaluated per selected agent/provider: missing Claude login cannot disable a connected Codex agent, and Claude history refreshes when Claude becomes ready even if Codex was already ready. Model switching can reach an available provider from an unavailable one.

Fixed the model/version restriction: AgentModelId is a validated dynamic string instead of a six-value allowlist; old persisted IDs remain readable. Codex model/list pages are bounded/deduplicated and all visible valid rows retained. Claude's fixed CLAUDE_MODELS array was removed in favor of the official Query.supportedModels interface using an empty async input, tools/MCP/plugins disabled, default permissions and persistSession:false, always closed after metadata retrieval. Connected providers do not silently fall back to fabricated old lists on discovery failure. CLI aliases without canonical IDs use an internal claude: prefix and are unwrapped only at the adapter boundary. The picker preserves provider defaults, shows exact IDs and derives visible Claude versions from returned canonical IDs. Codex ultra effort is preserved because the real catalog advertises it. A saved model missing from the current catalog is blocked before enqueue/execution until the user selects an advertised model.

The user explicitly authorized authenticated catalog queries for both providers, without inference. Official CLI state checks confirmed Codex authType=chatgpt (CLI 0.171.0) and Claude authType=claude (CLI 2.1.326). Codex announced gpt-6.2-sol/astra, gpt-6.1-sol/terra, gpt-6-sol/astra/luna and the 5.6 family. Claude announced claude-opus-5-5, claude-sonnet-5-5, claude-haiku-5-5, claude-fable-5-2 and other entries. Native SDK aliases can duplicate a canonical row; app discovery deduplicates IDs and preserves default markers. The catalog is metadata, not proof of a successful inference with every model or future availability. No prompts, turn/start calls, project uploads, credential extraction or paid inference tests were performed. This metadata authorization persists; it does not authorize model tasks.

Validation: full check exit 0, 15 files / 145 passed / 0 failed / 0 skipped, main and renderer typechecks, lint, real browser smoke and production build. Extra live-diagnostic script type issue (optional models in its failure union) was found and fixed; targeted typecheck then passed. After a CSS-only composition simplification, production build passed again. Real Electron form + IPC smoke created Codex Developer and Claude Reviewer with separate workspaces and persisted instruction fields; old fixture agent retained. Reopening the store preserves models/profiles in regression tests. Native capture can lag rapid modal transitions on this Windows environment; screenshot is a diagnostic artifact, while DOM geometry/visibility, form actions, IPC and stored records were asserted. No authenticated two-agent inference or actual inter-provider message exchange was validated.

New unsigned preview: C:\Users\DiogoMoura\AppData\Local\AlphaStudioAI\Preview\0.1.11-agents-models-20261126-220519\AlphaStudioAI.exe. Existing desktop shortcut now points to this verified package; previous preview and user data/running window were preserved. Package verifier exit 0: x64 PE, metadata, bundled licenses, ASAR integrity, hardened fuses, first launch and second-instance behavior. Executable SHA-256 339E7930F82324B0CEAAD53FED8A16FA7689278B821145E23D77D2B3CB8E3310. Close the old window and reopen the desktop shortcut; an older saved model can be changed to a newly advertised version in its model picker.

Evidence: docs/audit/live-model-catalogs.json (checked 2026-11-27T01:04:38.345Z), agent-team-runtime.json, agent-team.png, agents-models-installation.json, agents-models-shortcut.json and commands.jsonl. Main files: shared/ipc.ts and agent-templates.ts; backend agent-service.ts, claude-client.ts and bot-store.ts; main/index.ts and preload/index.ts; renderer CreateAgentDialog.tsx, App.tsx, Conversation.tsx, ProviderModelPicker.tsx, data.ts and styles.css; relevant tests and scripts. No package/lockfile/license changes or external push. OpenCode, project/worktree management, enforced Privacy Guard and Director automation remain pending; inherited unrestricted provider execution has not been certified safe.

## Provider-error correction and Claude CLI — 2026-11-26

User reported repeated Load failed bubbles and clarified only Claude Desktop was installed. Fixed AgentService.readConversation so reading local history never starts/retries a missing provider. The renderer now refreshes history on readiness changes rather than every transient provider status, deduplicates identical UI errors and finishes initial loading on rejection. Native Codex/Claude executables run without shell:true; Windows command shims retain their needed shell handling. Window title follows app.getName; document title, fallback account name and setup labels now use Alpha Studio AI. No user conversation files were edited.

Added three regressions (offline saved-Claude history, repeated unavailable status changes, repeated error events). Full check: exit 0, 135 tests passed, 0 failed/skipped, both typechecks, browser smoke and build passed. Final label edits were rebuilt; final lint passed (76 files). Real Electron unavailable-provider scenario passed with a saved synthetic Claude agent and three successful read-history IPC requests: no Load failed loop, one setup card, sandbox/context isolation intact. Screenshot docs/audit/provider-screen.png inspected. The first screen-smoke attempt used an invalid synthetic purple avatar; the real store rejected it safely. Changed fixture to supported violet and reran successfully; user data were never involved.

New unsigned package built and verified (PE x64, metadata, licenses, ASAR/fuses, launch/second-instance): C:\Users\DiogoMoura\AppData\Local\AlphaStudioAI\Preview\0.1.11-provider-fix-20261126-212950\AlphaStudioAI.exe. Existing desktop Alpha Studio AI shortcut now targets this path; previous build/data and running user window were preserved. Close the old window and reopen the shortcut to load the new build. Evidence: provider-fix-installation.json, provider-fix-shortcut.json, provider-screen-runtime.json and commands.jsonl.

The user explicitly approved installing the official Claude Code CLI in the Windows profile. Downloaded/reviewed https://claude.ai/install.ps1, then ran stable; official installer verified its bootstrap checksum and exited 0. Installed 2.1.326 (Claude Code) at C:\Users\DiogoMoura\.local\bin\claude.exe. --version and auth login --help succeeded; resolveClaudeCli detected it through the existing .local/bin fallback, so no PATH/OS policy edit was needed. Authentication/account inspection/inference were NOT performed. User must complete the official Claude Code login; Desktop login has not been extracted or reused. Subscription eligibility and Agent SDK authentication terms remain distinct from successful installation.

## Windows desktop preview — 2026-11-26

User requested a build and desktop shortcut. Created an unsigned Windows x64 unpacked preview named AlphaStudioAI.exe, installed locally at C:\Users\DiogoMoura\AppData\Local\AlphaStudioAI\Preview\0.1.11-98531c8. Desktop shortcut: C:\Users\DiogoMoura\Desktop\Alpha Studio AI.lnk; verified target: C:\Users\DiogoMoura\AppData\Local\AlphaStudioAI\Preview\0.1.11-98531c8\AlphaStudioAI.exe. No existing different shortcut was overwritten.

Production build exit 0; local packaging exit 0; package verifier exit 0 (x64 PE, Alpha product metadata, licenses, ASAR integrity, hardened fuses, successful launch, second-instance exit). Typecheck and targeted Biome checks passed. No inference turn or authenticated provider session was run by verification; provider/config homes were synthetic and CLI paths unavailable. No NSIS installer was generated.

Configuration electron-builder.alpha.yml inherits the audited baseline, names the product/executable, includes third-party notices and sets publish:null, so no upstream update feed is bundled. The initial packaging attempt on G: was stopped after 112.69 seconds; retry used the already verified Electron distribution and TEMP output, then copied the result to a fresh persistent LocalAppData directory. Source and branding UI are still the development preview; OpenCode and additional providers are not implemented by this packaging step.

Executable SHA-256: 62377D2AAC566AAC688ED9842B3DE02DCF04087B9135C99687C3903A78B27A52. Signature status: NotSigned. Evidence: docs/audit/desktop-installation.json, desktop-shortcut.json and commands.jsonl. New verifier arguments --product-name and --executable-name retain original OpenBot defaults and isolate test homes.

Audit date: 2026-11-26, America/Sao_Paulo. Final check exit code: **0**.

| Check | Status | Evidence |
| --- | --- | --- |
| Authorized tag/commit/license | PASSED | v0.1.11, e9cae2a; unchanged LICENSE/NOTICE |
| Environment inventory | PASSED | docs/audit/environment.json; PATH-scoped discovery |
| Dependency license inventory | COMPLETED_WITH_FINDINGS | 547 manifests; two Claude SDK packages require terms review |
| Lint | PASSED | final-check, 75 files checked |
| Main/backend typecheck | PASSED | final-check and final-typecheck-node |
| Renderer typecheck | PASSED | final-check |
| Unit/integration suite | PASSED | 15 files, 132 tests; 0 failed, 0 skipped; final-check |
| Shutdown regression | PASSED | pending terminal write blocks shutdown; persisted completion survives store reload |
| Original desktop first launch | PASSED | original-runtime-isolated, exit 0; original-startup.png and original-runtime.json |
| Original embedded-browser smoke | PASSED | original-browser-smoke exit 0; repeated by final-check after launcher fix |
| Production build | PASSED | original-build exit 0; repeated after fixes in final-check |
| Authenticated Codex handshake | NOT_VALIDATED | Original startup attempted a CLI probe and exited code 1; no authenticated success observed |
| Real Claude/Codex collaboration | BLOCKED | Installed/authenticated providers, credential/inference authorization and safe policy pending |
| OpenCode / local models | NOT_IMPLEMENTED | Scope recorded and official docs researched; no live integration claimed |
| Alpha isolation/egress/credential/junction/subprocess acceptance | NOT_RUN | Alpha policy not implemented; passing mailbox fixture is not an OS sandbox proof |
| Windows installer | NOT_RUN | No Alpha installer generated |

## Failures retained and resolved

Initial unscoped Vitest discovered downloaded third-party tests under .alpha-tools/bun-cache; run stopped (exit 1). Scoped original baseline then reported 54 passed, 23 failed, and two renderer suites failing to load. Windows could not execute POSIX test fixtures; chmod did not simulate write denial; file symlink creation returned EPERM; a path comparison assumed forward slashes; Solid refresh virtual-file loading failed under Node 26.

Portability fixes preserve all original test scenarios: Node-based CLI fixtures get Windows command wrappers; rollback is tested with a real directory blocking atomic state-file replacement; Windows containment attack uses a directory junction while POSIX retains its file symlink; paths are normalized for assertion; HMR is disabled only in test config and Node webstorage is disabled only for test workers when supported. Discovery is restricted to application tests. No production mock, deleted test or weakened security assertion was introduced.

Running newly enabled scenarios exposed unhandled writes after shutdown. AgentService now tracks terminal-completion/server-request tasks and awaits persistence before finishing stop. A new regression covers this behavior. The final suite contains 132 tests versus the original 131.

Electron on G: returned 2147483651 (0x80000003) before app ready. A same-hash copy in local TEMP opened the app with Chromium sandbox intact. The first successful window capture failed a harness case-sensitive text assertion (OPENBOT vs OpenBot); the harness was corrected and passed. An unintended original startup provider probe was observed and documented; final smoke overrides both CLI paths to unavailable fixture paths and isolates provider configuration homes.

Original first-launch verification covers its screen, typed read-only IPC, incomplete setup, empty bots, no exposed Node and enabled sandbox/contextIsolation. It does not validate providers, main product metadata under packaging, all application flows, or OS-wide network isolation. Its Electron request log was empty during the final isolated run; no subprocess-wide egress claim follows.

Raw local logs are ignored. docs/audit/commands.jsonl records exact commands, start/end UTC timestamps, durations and exit codes. Original warnings DEP0190 and the intentional /abort ERR_EMPTY_RESPONSE browser fixture remain visible; neither is hidden or treated as product security validation.
