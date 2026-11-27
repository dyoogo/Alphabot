# Alpha Studio AI

Intelligent Development Center — Alpha Studio's local desktop development workspace, based exclusively on OpenBot v0.1.11 (Apache-2.0).

Development status: Phase 0 audited; original desktop first-launch and browser smoke verified. Windows/Node 26 test portability and shutdown persistence fixes are implemented. The original SolidJS UI is preserved; Alpha rebranding, project management, Director, privacy enforcement and additional provider adapters are not yet implemented. This is not a production-ready Alpha release.

## Verified baseline

- Authorized base: e9cae2ac7c83936a6e7d22c820e9d7ec0726d880, tag v0.1.11.
- Development branch: alpha/development. Origin: https://github.com/dyoogo/Alphabot.git. No push performed.
- Full check passed: lint, main/renderer typechecks, 132 tests, real embedded-browser smoke and production build.
- Original UI evidence: [startup screenshot](docs/audit/original-startup.png), [runtime result](docs/audit/original-runtime.json).
- Baseline Apache license and copyright notices remain unchanged. Third-party provider terms require separate review.

## Development

Required: Windows x64, Node >=22.12.0, Bun 1.3.11. Bun is currently installed project-locally at `.alpha-tools/node_modules/@oven/bun-windows-x64/bin/bun.exe`; no global tools were installed.

```powershell
$alphaBun = (Resolve-Path '.alpha-tools/node_modules/@oven/bun-windows-x64/bin/bun.exe').Path
$env:PATH = (Split-Path $alphaBun) + ';' + $env:PATH
$alphaCache = Join-Path $env:TEMP 'alpha-studio-ai-bun-1.3.11-cache'
& $alphaBun install --frozen-lockfile --ignore-scripts --backend copyfile --cache-dir $alphaCache
# Review required lifecycle scripts before running them; Electron's reviewed downloader:
node node_modules/electron/install.js
```

In the audited environment, Electron crashes when launched from G:. The same runtime copied to local TEMP works with sandbox enabled and matching executable SHA-256. See ALPHA_BUILD_REPORT.md for the local-runtime workaround. After configuring `ELECTRON_OVERRIDE_DIST_PATH` to that existing local runtime:

```powershell
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
& $alphaBun run check
```

`bun run dev` starts the original application, which currently probes providers on startup. Do not run it against real credentials/projects until the documented permission issues are fixed or execution is explicitly authorized. The isolated audit harness uses unavailable CLI paths and synthetic homes instead of real accounts.

## Provider scope

Codex and Claude adapters are inherited; real authenticated collaboration is not validated. OpenCode is requested and researched, but not integrated yet. Ollama, llama.cpp, LM Studio and other compatible providers/models remain planned. Model lists must come from actual provider discovery; no advertised support is inferred from an adapter stub or template.

## Reports and continuation

Read ALPHA_PROGRESS.md and AGENTS.md first. ALPHA_ARCHITECTURE.md, ALPHA_ROADMAP.md, ALPHA_SECURITY.md, ALPHA_PRIVACY.md, ALPHA_PROVIDER_INTEGRATION.md, ALPHA_AGENT_PROTOCOL.md, ALPHA_PROJECT_SYSTEM.md, ALPHA_BUILD_REPORT.md and ALPHA_TEST_REPORT.md record the implementation and its limits. The full user specification is in docs/MASTER_REQUEST.txt.

The inherited provider settings allow unrestricted filesystem/command/network access and auto-accept approvals. Electron sandboxing does not isolate those CLIs. Alpha Private/Hybrid modes, project boundaries and credential protection must be enforced and tested before use. No Alpha installer, signature, OS sandbox guarantee or completed end-to-end collaboration is claimed.

## Attribution

OpenBot copyright 2026 Norbert Bodziony. Preserve LICENSE, NOTICE and THIRD_PARTY_NOTICES.md. Original documentation is retained in docs/UPSTREAM_README.md. No code from later upstream/fork revisions has been merged.
