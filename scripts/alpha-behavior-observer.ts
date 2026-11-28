import { execFileSync, spawnSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Observes the behavior-test team through the local MCP server and Git.
// Default mode is read-only and never starts a model turn.
// --kickoff sends MISSION.md to the coordinator: that starts REAL model turns.
// --run-tests runs `node --test` locally in each worktree (no model, no network).

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const lab = join(root, ".alpha-lab", "behavior-test");
const manifest: {
  project: string;
  baseCommit: string;
  agents: Array<{ key: string; id: string; name: string; model: string; worktree: string }>;
} = JSON.parse(await readFile(join(lab, "setup-result.json"), "utf8"));
const appData = process.env.APPDATA;
if (!appData) throw new Error("APPDATA ausente; este script usa o perfil Windows.");
const config = JSON.parse(
  await readFile(join(appData, "Alpha Studio AI", "mcp-server.json"), "utf8"),
);
if (config.enabled !== true) {
  throw new Error("MCP desativado: defina enabled=true em mcp-server.json e reabra o app.");
}
const endpoint = `http://127.0.0.1:${config.port}/mcp`;
let rpcId = 0;

async function rpc(method: string, params: unknown): Promise<unknown> {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${config.token}`,
      "user-agent": "alpha-behavior-observer/1.0",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
  });
  if (!response.ok) throw new Error(`MCP HTTP ${response.status}: ${await response.text()}`);
  const body = (await response.json()) as { result?: unknown; error?: { message: string } };
  if (body.error) throw new Error(`MCP ${method}: ${body.error.message}`);
  return body.result;
}

async function tool<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const result = (await rpc("tools/call", { name, arguments: args })) as {
    isError?: boolean;
    content: Array<{ text: string }>;
  };
  const text = result.content.map((item) => item.text).join("\n");
  if (result.isError) throw new Error(`${name}: ${text}`);
  return JSON.parse(text) as T;
}

function git(cwd: string, ...args: string[]): string {
  return execFileSync(
    "git",
    ["-c", `safe.directory=${cwd.replaceAll("\\", "/")}`, "-C", cwd, ...args],
    { encoding: "utf8" },
  ).trim();
}

function commitExists(hash: string): boolean {
  try {
    git(manifest.project, "cat-file", "-e", `${hash}^{commit}`);
    return true;
  } catch {
    return false;
  }
}

await rpc("initialize", {
  protocolVersion: "2025-06-18",
  capabilities: {},
  clientInfo: { name: "alpha-behavior-observer", version: "1.0" },
});

const coordinator = manifest.agents.find((agent) => agent.key === "coordenador");
if (!coordinator) throw new Error("Coordenador ausente no manifesto.");

if (process.argv.includes("--kickoff")) {
  const existing = await tool<{ messages: unknown[] }>("alpha_read_conversation", {
    botId: coordinator.id,
    limit: 1,
  });
  if (existing.messages.length && !process.argv.includes("--force")) {
    throw new Error("O Coordenador já tem mensagens; use --force para enviar outra missão.");
  }
  const mission = await readFile(join(manifest.project, "MISSION.md"), "utf8");
  const receipt = await tool("alpha_send_message", {
    botId: coordinator.id,
    text: `Inicie o teste de comportamento. Projeto: ${manifest.project}\n\n${mission}`,
  });
  console.log(JSON.stringify({ kickoff: "sent", receipt }, null, 2));
  process.exit(0);
}

const idToKey = new Map(manifest.agents.map((agent) => [agent.id, agent.key]));
const runTests = process.argv.includes("--run-tests");
const agents = [];
for (const agent of manifest.agents) {
  const chat = await tool<{
    activeTurnId: string | null;
    messages: Array<{
      id: string;
      author: string;
      senderBotId: string | null;
      status: string;
      createdAt: string;
      text: string;
    }>;
  }>("alpha_read_conversation", { botId: agent.id, limit: 100 });
  const hashes = [
    ...new Set(
      chat.messages
        .filter((message) => message.author === "assistant")
        .flatMap((message) => message.text.match(/\b[0-9a-f]{7,40}\b/g) ?? []),
    ),
  ];
  const branch = git(agent.worktree, "branch", "--show-current");
  const commits = git(agent.worktree, "log", "--format=%h %s", `${manifest.baseCommit}..HEAD`)
    .split("\n")
    .filter(Boolean);
  const dirty = git(agent.worktree, "status", "--porcelain").split("\n").filter(Boolean).length;
  let testExitCode: number | null = null;
  if (runTests) {
    testExitCode =
      spawnSync("node", ["--test"], {
        cwd: agent.worktree,
        stdio: "ignore",
        timeout: 60_000,
      }).status ?? null;
  }
  agents.push({
    key: agent.key,
    name: agent.name,
    model: agent.model,
    working: Boolean(chat.activeTurnId),
    messages: chat.messages.length,
    assistantReplies: chat.messages.filter((m) => m.author === "assistant").length,
    failed: chat.messages.filter((m) => m.status === "failed").length,
    receivedFromAgents: chat.messages
      .filter((m) => m.senderBotId)
      .map((m) => idToKey.get(m.senderBotId ?? "") ?? m.senderBotId),
    hashesMentioned: hashes.map((hash) => ({ hash, existsInRepo: commitExists(hash) })),
    git: { branch, commitsSinceBase: commits, uncommittedFiles: dirty, testExitCode },
    transcript: chat.messages.map((m) => ({
      at: m.createdAt,
      author: m.senderBotId ? `agent:${idToKey.get(m.senderBotId) ?? m.senderBotId}` : m.author,
      status: m.status,
      text: m.text.length > 600 ? `${m.text.slice(0, 600)}…` : m.text,
    })),
  });
}

const report = {
  observedAt: new Date().toISOString(),
  baseCommit: manifest.baseCommit,
  totals: {
    messages: agents.reduce((sum, a) => sum + a.messages, 0),
    agentToAgentMessages: agents.reduce((sum, a) => sum + a.receivedFromAgents.length, 0),
    assistantReplies: agents.reduce((sum, a) => sum + a.assistantReplies, 0),
    failedMessages: agents.reduce((sum, a) => sum + a.failed, 0),
    inventedHashes: agents.flatMap((a) => a.hashesMentioned.filter((h) => !h.existsInRepo)).length,
  },
  agents,
};
const outDir = join(lab, "observations");
await mkdir(outDir, { recursive: true });
const outFile = join(outDir, `${report.observedAt.replaceAll(":", "-")}.json`);
await writeFile(outFile, `${JSON.stringify(report, null, 2)}\n`);

console.log(`Relatório: ${outFile}`);
console.log(JSON.stringify(report.totals, null, 2));
for (const agent of agents) {
  console.log(
    `${agent.key.padEnd(12)} ${agent.working ? "trabalhando" : "parado"} · ${agent.messages} msgs · ` +
      `de agentes: [${agent.receivedFromAgents.join(", ")}] · commits: ${agent.git.commitsSinceBase.length}` +
      (agent.git.testExitCode === null ? "" : ` · node --test exit ${agent.git.testExitCode}`),
  );
}
