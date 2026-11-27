# Alpha security

Status: audit findings, not security certification.

## Critical baseline findings

- src/backend/agent-service.ts creates/resumes Codex threads with approvalPolicy=never and sandbox=danger-full-access.
- src/backend/claude-client.ts uses permissionMode=bypassPermissions and allowDangerouslySkipPermissions=true.
- Provider subprocesses inherit host capabilities. Electron renderer sandboxing does not restrict these processes.
- Protected paths, junction/symlink escapes, subprocess/network restrictions and per-project isolation have not been validated.

Do not activate original agents against real projects during the baseline audit. Future restrictive modes must fail closed for providers without proven isolation. Windows 11 Home capabilities must be detected rather than assuming enterprise sandbox or Hyper-V features. Network filtering at Electron request hooks does not cover provider child processes.

## Existing controls to preserve

Sandboxed and isolated renderer, no Node integration, trusted sender IPC validation, typed preload, custom app protocol path traversal checks, HTTP(S)-only external links, denied new renderer windows, denied browser permission requests, Electron fuses configured in packaging.

## Required synthetic tests

Unauthorized project access; protected credential access; unauthorized destination; junction/symlink escape; unauthorized subprocess; offline mode; crash recovery; cancellation; duplicate messages; concurrency. These remain NOT_RUN for Alpha policy enforcement.

## Additional baseline findings

src/main/index.ts starts agentInitialization unconditionally after loading the renderer, before setup completion. One isolated initial-screen run attempted to start Codex App Server and received exit code 1; no successful authenticated handshake or model turn was observed. Final baseline smoke sets both CLI override paths to nonexistent executables and points provider configuration homes at synthetic directories. This is a test constraint, not a production security fix. Initialization must be changed to require explicit authorization before account/CLI probes.

AgentService also auto-accepts command/file/permission approval requests. This is distinct from Chromium sandboxing and must be replaced with real policy enforcement. Node 26 emits DEP0190 for upstream shell:true subprocess invocation: native executable paths with spaces and command quoting require dedicated fixes and tests. Do not count the passing mock-based provider suite as verification of installed CLI interoperability.
