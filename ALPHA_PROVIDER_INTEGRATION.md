# Alpha provider integration

Status: original adapters inspected; real authenticated sessions NOT_RUN.

Codex: src/backend/app-server-client.ts spawns the official CLI with app-server --listen stdio://. src/backend/cli.ts checks CLI version >=0.144.1. Found codex-cli 0.171.0-alpha.13.2; version detection alone does not prove protocol compatibility. scripts/codex-doctor.ts performs initialize, account/read and plugin/list; it accesses existing authentication and has NOT been run without user authorization.

Claude: src/backend/claude-client.ts uses @anthropic-ai/claude-agent-sdk 0.3.228. No standalone Claude CLI was found in the current PATH. SDK availability is distinct from installed/authenticated Claude Code. SDK and native binary license terms must be reviewed separately from Apache-2.0 of the app. Do not assume upstream's license relicenses providers.

No cookies or CLI credential files have been read/copied. Do not fabricate models. Query official supported interfaces after authorization; no paid turns during baseline validation.

Ollama, llama.cpp, LM Studio and OpenAI-compatible endpoints are future adapters, NOT implemented. GPU inference compatibility and performance are NOT validated. Templates must remain inactive until selected.

## Scope update — 2026-11-26

The user requested OpenCode and additional providers/models. Extend the provider architecture beyond Codex/Claude, including OpenCode through its officially supported server/SDK interfaces after verification. Keep local Ollama, llama.cpp, LM Studio and OpenAI-compatible endpoints in scope. Distinguish coding runtimes (Codex/Claude Code/OpenCode) from inference providers and discovered models; do not imply these are interchangeable. Discover installed CLIs and query configured providers instead of inventing availability. No new authorization for credentials, subscriptions or paid model turns was given by this scope update.

## Terms and integration review (2026-11-26)

Installed SDK packages are not Apache-2.0: @anthropic-ai/claude-agent-sdk and @anthropic-ai/claude-agent-sdk-win32-x64 declare SEE LICENSE terms. Official source: https://code.claude.com/docs/en/legal-and-compliance. Its current guidance differentiates an end user signing into the unmodified official binary from developers building an Agent SDK integration, for which API-key or supported cloud authentication is the stated path. Review the selected integration and license terms before enabling subscription authentication or distributing the bundled binary. No permission to intermediate credentials is implied.

OpenCode official references inspected: https://opencode.ai/docs/api and https://opencode.ai/docs/build/sdk/; provider/model documentation: https://opencode.ai/docs/providers and https://opencode.ai/docs/models. The currently published API/SDK describes a different generation from older OpenCode server examples. Select and pin a supported version and negotiate its protocol instead of hardcoding older routes. CLI detection on this host found no opencode, ollama, lms or llama-server in PATH; this is not proof that none exist elsewhere. OpenCode and local adapters remain NOT_IMPLEMENTED, not connected.

The existing application's model catalog is an enum/allowlist plus fallback entries (src/shared/ipc.ts and src/backend/agent-service.ts). That must evolve to provider-qualified model IDs backed by actual discovery, preserving saved bots through migration. Do not add hardcoded model names to represent the requested extra providers.
