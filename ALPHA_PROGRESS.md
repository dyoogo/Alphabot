# Alpha progress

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

Updated: 2026-11-26 (America/Sao_Paulo; command timestamps are UTC).
Branch: alpha/development. Owner: Codex. Task: alpha-studio-ai-phase0.

## Current checkpoint

Phase 0 audit completed with documented findings. The original application was built and its initial screen executed/captured before runtime source changes. Windows/Node 26 portability fixes and a shutdown-persistence fix are implemented and validated. Phase 1 product rebranding has NOT started. The full platform is NOT complete or production ready.

## Provenance and Git

- Authorized base: OpenBot v0.1.11, e9cae2ac7c83936a6e7d22c820e9d7ec0726d880. LICENSE and NOTICE preserved verbatim; package.json and bun.lock unchanged.
- Original remote https://github.com/nightly-labs/openbot.git replaced after recording docs/audit/UPSTREAM_PROVENANCE.md.
- Origin: https://github.com/dyoogo/Alphabot.git. Its HEAD c7ee67fa97e6743b4af0cc81e14b8f217059597e was observed, not imported/merged; no v0.1.11 tag was advertised by the fork.
- Development branch has no upstream tracking. No push, release, remote publication or later-version code import.
- Local checkpoint commit, if present, is discoverable via git log -1; the base tag remains unchanged.

## Verified environment

Windows 11 Home x64, AMD 4700S (8 cores/16 threads), RX 5500 XT, approximately 16 GiB RAM. WMI AdapterRAM cannot prove 8 GB VRAM because it is a 32-bit field. No GPU inference compatibility or benchmark claimed. Node v26.13.0; Git 2.56.0.windows.4; Bun 1.3.11 installed only under .alpha-tools. Codex --version: 0.171.0-alpha.13.2. Claude, OpenCode, Ollama, lms, llama-server, CMake, Ninja, Cargo and Docker were not found in the inspected PATH; this is not an exhaustive installation scan. Python's PATH entry is an app alias, not proof of working Python.

## Changes implemented

- Offline CLI test fixtures are executable on Windows through test-only Node/command wrappers; original protocol/queue scenarios retained.
- Real persistence failure simulated using a directory blocking atomic state-file replacement, rather than POSIX chmod semantics; Windows containment test uses a junction while POSIX retains a file symlink.
- Vitest discovers only src tests, limits workers, disables test HMR, and avoids Node 26 native webstorage overriding jsdom. Biome excludes generated caches/runtime/audit outputs.
- AgentService tracks asynchronous terminal-completion and server-request work, awaits it during stop, preserves turn associations until settled, and reports failures. New regression blocks a terminal write and confirms stop waits and completion survives reload.
- Browser smoke resolves Electron's actual binary through its package for Windows compatibility.
- Added reproducible command recorder, dependency-license inventory and isolated original-screen smoke harness; screenshot visually inspected.
- Created all requested Alpha reports/instructions. README now explains actual status; untouched original saved as docs/UPSTREAM_README.md. Full request saved in docs/MASTER_REQUEST.txt.

## Validation and evidence

Full bun run check: exit 0. Lint; main/backend and renderer typechecks; 15 test files / 132 passed / 0 failed / 0 skipped; real loopback browser smoke; production build. Commands, UTC times and exit codes: docs/audit/commands.jsonl. Reports: ALPHA_BUILD_REPORT.md and ALPHA_TEST_REPORT.md. Original UI: docs/audit/original-startup.png and original-runtime.json. Dependency scan: 547 installed manifests; two Claude SDK license findings.

Initial failures are retained in the reports, not hidden: cache test discovery; original Windows-incompatible fixtures (54 passed / 23 failed and two unloaded suites); Node 26 virtual HMR/storage failures; shutdown writes after cleanup; Electron crash on G:. No test was removed and no Chromium security setting disabled.

Electron 43.4.0 from G: crashed before ready with 0x80000003; moving only the synthetic profile did not fix it. A full same-hash runtime copied to local TEMP opened normally with sandbox/contextIsolation enabled. For this host, use ELECTRON_OVERRIDE_DIST_PATH=TEMP/alpha-studio-electron-43.4.0, prepend local Bun to PATH and unset ELECTRON_RUN_AS_NODE before check. Exact hashes are recorded in docs/audit/electron-local-copy.json. Underlying execution-location cause remains unresolved.

## Security and provider blockers

Inherited Codex danger-full-access/approvalPolicy=never, Claude bypassPermissions, auto-accepted approval requests, shell:true subprocess quoting, and unconditionally probed provider accounts remain unresolved. Electron isolation does not confine CLIs. Original startup attempted Codex App Server before setup and exited code 1; no authenticated success/model turn was observed. The final isolated smoke disables CLI discovery through nonexistent fixture paths and synthetic config homes. No credentials were copied or model turns intentionally initiated; authenticated diagnostics and inference remain unauthorised.

Official Claude SDK terms require integration/authentication review before subscription reuse or redistribution. OpenCode/local tools are not yet adapters. The user explicitly added OpenCode and other providers/models; official current OpenCode API/SDK researched and linked in ALPHA_PROVIDER_INTEGRATION.md. Use version-aware adapters, provider-qualified model IDs and real model discovery. Do not add fake available models or provider buttons that claim working integration.

## Next executable work

1. Phase 1: implement Alpha branding in the existing layout, product metadata and isolated storage; retain legal notices. Disable upstream update feed/contact destinations and unnecessary remote favicon loads. Preserve working features and baseline evidence.
2. Gate account probes and provider execution behind explicit authorization; replace unrestricted/auto-approved behavior with enforceable policy. No Private-mode claims without OS-level evidence.
3. Refactor provider/model contracts with saved-bot migrations and implement OpenCode/local adapters against pinned official interfaces; expose real installation/authentication/connectivity states.
4. Proceed through roadmap incrementally: projects, tasks/worktrees, permission enforcement, Director, Live Network, development adapters, local memory and Windows installer.
5. Real authenticated collaboration requires safe execution policy, provider availability and explicit permission for existing credentials/paid inference. Alpha acceptance matrix remains NOT_RUN.

## Operational notes

Sandbox incorrectly denies G: despite it being declared workspace; project shell operations used elevated tool execution. Use per-command git -c safe.directory=G:/AlphaStudio/Alpha-Studio-AI, not global config. User explicitly approved releasing the stale hardware:heavy reservation; this task's later build reservations were released after completion. Do not release unrelated bridge reservations. Heavy processes started by this audit have exited. Local logs, caches, build outputs and fixture state are ignored; no installer or signature produced.

Checkpoint implementation commit: 85d096f — audit: establish licensed baseline and validate Windows runtime. The full check completed before this commit with exit 0. This is local only; no push was made. Subsequent report-only commits may follow it.

Implementation checkpoint: ec000c2 — feat: configure agent teams and discover provider model catalogs. The local Windows preview and shortcut were verified before this checkpoint. No push was performed.
