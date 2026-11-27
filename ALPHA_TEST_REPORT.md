# Alpha test report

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
