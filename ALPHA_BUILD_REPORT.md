# Alpha build report

## Low-consumption team preview — 2026-11-26

Full check, production build, Windows directory packaging and package verifier passed (exit 0). New Codex discovery supports the current user's Microsoft Store package registration. Unsigned preview: C:\Users\DiogoMoura\AppData\Local\AlphaStudioAI\Preview\0.1.11-low-consumption-20261126-2246\AlphaStudioAI.exe. Desktop shortcut updated; old installation preserved. SHA-256 F80A3F7A93E19891CBBE4EE7CB8614B9C27A5E901FF8CF81FA25BC06F7869244. Metadata, licenses, ASAR integrity, hardened fuses, launch and second instance verified under synthetic provider homes; real bots.json hash preserved.

Offline user setup additionally created eight profiles and an independent local test repository/worktrees. These are local user data, not packaged fake/sample agents. Templates and reproducible setup script are tracked; generated lab/profile manifest ignored. No new dependencies, global configuration, inference or push. Evidence: docs/audit/low-consumption-installation.json, low-consumption-team.json and commands.jsonl.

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

Audit date: 2026-11-26, America/Sao_Paulo. Baseline and corrected production builds passed.

Toolchain: Windows 11 Home x64, Node v26.13.0, project-local Bun 1.3.11, Git 2.56.0.windows.4. Original lockfile preserved: Electron 43.4.0, electron-vite 5.0.0, SolidJS 1.9.14, TypeScript 5.9.3.

| Command / recorded label | Exit | Observed result |
| --- | --- | --- |
| git fetch --depth 1 origin tag v0.1.11 | 0 | Authorized tag obtained |
| git switch -c alpha/development v0.1.11 | 0 | Development branch created |
| npm install --prefix .alpha-tools --no-audit --no-fund --ignore-scripts @oven/bun-windows-x64@1.3.11 | 0 | Local Bun installed |
| Bun frozen install, G: cache | interrupted | EINVAL cache rename; only its process stopped |
| Bun frozen install, TEMP cache, --backend copyfile --ignore-scripts | 0 | 510 packages installed, 287.20 seconds |
| dependency-licenses | 0 | 547 installed manifests audited, two license findings |
| electron-install | 0 | Reviewed official download/extract script; checksum verification preserved |
| original-build / bun run build | 0 | Unchanged original main/preload/renderer built |
| original-runtime, logging, ESM and local-profile attempts | 2147483651 | Electron crash before ready when executable was on G: |
| original-runtime-local-binary | 1 | Original window opened; harness text assertion failed; startup probe failure observed |
| original-runtime-isolated | 0 | Original screen/IPC captured; unavailable fixture providers; no real inference |
| original-browser-smoke | 0 | Real loopback browser actions, persistence, screenshot and download verified |
| final-check / bun run check | 0 | Lint, both typechecks, 132 tests, browser smoke and production build passed |
| Alpha Windows packaging/installer | NOT_RUN | No Alpha executable/installer/signature generated |

## Artifacts

Final build: out/main/index.js (207.98 kB), out/preload/index.cjs (7.56 kB), out/renderer/index.html, renderer CSS (91.40 kB) and JS (247.84 kB). Generated build outputs remain ignored. These are build assets, not an installable release. Evidence: original-startup.png, original-runtime.json, electron-local-copy.json, environment.json, dependency-licenses.json and commands.jsonl in docs/audit.

## Local runtime workaround

Electron's installed distribution was copied verbatim to TEMP/alpha-studio-electron-43.4.0. Both electron.exe files have SHA-256 BAB31519EE1BC5B490CAF7844E2B1DBCD4F7BB49A13039103952AB381C02ADE4. Copying only the synthetic profile to TEMP did not resolve the crash; copying the binary did. This narrows the failure to execution location/environment but does not establish an underlying Windows/volume root cause.

For reproducibility on this host, set ELECTRON_OVERRIDE_DIST_PATH to that existing TEMP runtime, prepend the local Bun directory to this shell's PATH, unset ELECTRON_RUN_AS_NODE and run bun run check. No --no-sandbox flag, disabled web security, GPU benchmark or OS permission change was used. The browser smoke launcher now resolves Electron's actual binary through its official package rather than spawning the extensionless .bin shim on Windows.

The user explicitly authorized releasing the old hardware:heavy reservation. New build reservations were held for this task and released after completion. No heavy compiler process was found during the initial lock investigation. No publishing, global tool installation or destructive Git operation occurred.
