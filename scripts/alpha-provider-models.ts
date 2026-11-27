import { writeFile } from "node:fs/promises";
import type { AgentClient } from "../src/backend/agent-client";
import { CodexAppServerClient } from "../src/backend/app-server-client";
import { ClaudeAgentClient } from "../src/backend/claude-client";
import { resolveClaudeCli, resolveCodexCli } from "../src/backend/cli";
import { isRecord } from "../src/backend/protocol";

// Explicit user authorization: authenticated catalog metadata only. No prompt or turn/start.
async function inspect(provider: "codex" | "claude") {
  let client: AgentClient | undefined;
  try {
    const cli = provider === "codex" ? await resolveCodexCli() : await resolveClaudeCli();
    client =
      provider === "codex"
        ? new CodexAppServerClient(cli.executable, 15_000)
        : new ClaudeAgentClient(cli);
    client.start();
    await client.request("initialize", {
      clientInfo: { name: "alpha_catalog_audit", title: "Alpha Model Catalog", version: "0.1.0" },
      capabilities: { experimentalApi: true },
    });
    client.notify("initialized");
    const account = await client.request<unknown>("account/read", { refreshToken: false });
    const authenticated = isRecord(account) && isRecord(account.account);
    const authType =
      authenticated && isRecord(account) && isRecord(account.account) ? account.account.type : null;
    const models: Array<Record<string, unknown>> = [];
    let cursor: string | undefined;
    const seen = new Set<string>();
    for (let page = 0; page < 10; page += 1) {
      const result = await client.request<unknown>("model/list", {
        limit: 100,
        includeHidden: false,
        ...(cursor ? { cursor } : {}),
      });
      if (!isRecord(result) || !Array.isArray(result.data))
        throw new Error("Invalid model catalog response");
      for (const row of result.data) {
        if (!isRecord(row) || row.hidden || typeof row.model !== "string") continue;
        models.push({
          id: row.model,
          name: row.displayName,
          isDefault: row.isDefault,
          defaultReasoningEffort: row.defaultReasoningEffort,
          supportedReasoningEfforts: row.supportedReasoningEfforts,
        });
      }
      if (typeof result.nextCursor !== "string" || !result.nextCursor) break;
      if (seen.has(result.nextCursor)) throw new Error("Repeated model catalog cursor");
      seen.add(result.nextCursor);
      cursor = result.nextCursor;
    }
    return { provider, status: "PASSED", version: cli.version, authenticated, authType, models };
  } catch (error) {
    process.exitCode = 1;
    return {
      provider,
      status: "FAILED",
      error: error instanceof Error ? error.message : String(error),
    };
  } finally {
    await client?.stop();
  }
}
const providers = await Promise.all([inspect("codex"), inspect("claude")]);
const report = {
  checkedAt: new Date().toISOString(),
  scope:
    "Explicitly authorized authenticated model catalogs only; no prompts, turns, tools or inference requests",
  providers,
};
await writeFile("docs/audit/live-model-catalogs.json", `${JSON.stringify(report, null, 2)}\n`);
console.log(
  JSON.stringify(
    {
      checkedAt: report.checkedAt,
      providers: providers.map((provider) => ({
        ...provider,
        models: provider.models?.map((model) => model.id),
      })),
    },
    null,
    2,
  ),
);
