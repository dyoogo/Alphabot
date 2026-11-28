/**
 * Environment for provider CLI child processes (Codex App Server, Claude Code).
 *
 * The children run agent tools (shell, builds, toolchains), so a strict allowlist would break real
 * development work (JAVA_HOME, VULKAN_SDK, ANDROID_HOME, proxies, CA bundles...). Instead, names that
 * look like credentials are removed, except the variables the provider itself documents for its own
 * authentication. This limits accidental leakage of unrelated secrets from the app's environment;
 * it is not a sandbox, and credentials stored in files remain readable by the child.
 */

export type ChildProvider = "codex" | "claude";

const SECRET_NAME =
  /(?:TOKEN|SECRET|PASSWORD|PASSWD|PASSPHRASE|API_?KEY|PRIVATE_?KEY|CREDENTIAL|ACCESS_?KEY|SESSION_?KEY|COOKIE|AUTH)/i;

/** Variables that must never reach a provider child, regardless of name. */
const ALWAYS_REMOVED = new Set(["ELECTRON_RUN_AS_NODE", "NODE_OPTIONS"]);

/** Provider-owned authentication variables that are kept even though their names look secret. */
const PROVIDER_AUTH: Record<ChildProvider, ReadonlySet<string>> = {
  codex: new Set(["OPENAI_API_KEY", "CODEX_API_KEY"]),
  claude: new Set(["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_OAUTH_TOKEN"]),
};

export function providerChildEnv(
  provider: ChildProvider,
  source: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  const keep = PROVIDER_AUTH[provider];
  const env: NodeJS.ProcessEnv = {};
  for (const [name, value] of Object.entries(source)) {
    if (value === undefined) continue;
    const upper = name.toUpperCase();
    if (ALWAYS_REMOVED.has(upper)) continue;
    if (SECRET_NAME.test(upper) && !keep.has(upper)) continue;
    env[name] = value;
  }
  return env;
}
