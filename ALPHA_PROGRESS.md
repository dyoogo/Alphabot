# Alpha progress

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
