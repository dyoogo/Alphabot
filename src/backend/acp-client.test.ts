// @vitest-environment node

import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { AcpAgentClient } from "./acp-client";
import type { AppServerNotification, AppServerRequest } from "./protocol";
import { FAKE_ACP_AGENT as FAKE_AGENT } from "./test-executables";

let root: string | null = null;
let client: AcpAgentClient | null = null;

afterEach(async () => {
  await client?.stop();
  client = null;
  if (root) await rm(root, { recursive: true, force: true });
  root = null;
});

async function startAgent(env: Record<string, string> = {}) {
  root = await mkdtemp(join(tmpdir(), "alpha-acp-"));
  const script = join(root, "fake-acp.cjs");
  const log = join(root, "acp.log");
  await writeFile(script, FAKE_AGENT);
  client = new AcpAgentClient({
    provider: "opencode",
    label: "Fake ACP",
    executable: process.execPath,
    args: [script],
    version: "1.0.0",
    modelPrefix: "opencode:",
    env: { ...process.env, FAKE_ACP_LOG: log, ...env },
    clientPermissionsVerified: true,
  });
  const notifications: AppServerNotification[] = [];
  const approvals: AppServerRequest[] = [];
  client.on("notification", (notification) => notifications.push(notification));
  client.on("request", (request) => {
    approvals.push(request);
    client?.respond(request.id, { decision: "deny" });
  });
  client.start();
  await client.request("initialize", {});
  const readLog = async () =>
    (await readFile(log, "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as Record<string, unknown>);
  return { root, notifications, approvals, readLog };
}

async function waitFor(check: () => boolean | Promise<boolean>, timeoutMs = 5_000) {
  const started = Date.now();
  while (!(await check())) {
    if (Date.now() - started > timeoutMs) throw new Error("Timed out waiting for condition.");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

describe("AcpAgentClient", () => {
  it("lists models and streams a prompt turn through the App Server contract", async () => {
    const { notifications, readLog } = await startAgent();
    const models = await client?.request<{ data: Array<{ model: string; isDefault: boolean }> }>(
      "model/list",
      {},
    );
    expect(models?.data).toEqual([
      expect.objectContaining({ model: "opencode:m-fast", isDefault: true }),
      expect.objectContaining({ model: "opencode:m-pro", isDefault: false }),
    ]);

    const thread = await client?.request<{ thread: { id: string } }>("thread/start", {
      cwd: tmpdir(),
      model: "opencode:m-pro",
    });
    await client?.request("turn/start", {
      threadId: thread?.thread.id,
      clientUserMessageId: "turn-1",
      input: [{ type: "text", text: "hello" }],
    });
    await waitFor(() => notifications.some((item) => item.method === "turn/completed"));
    expect(notifications.filter((item) => item.method === "item/agentMessage/delta")).toHaveLength(
      2,
    );
    expect(notifications).toContainEqual({
      method: "turn/completed",
      params: { threadId: thread?.thread.id, turn: { id: "turn-1", status: "completed" } },
    });
    const sent = (await readLog()).map((entry) => entry.received as Record<string, unknown>);
    // ACP framing and the model selection were sent to the agent.
    expect(sent.every((message) => !message || message.jsonrpc === "2.0")).toBe(true);
    expect(sent).toContainEqual(
      expect.objectContaining({
        method: "session/set_config_option",
        params: expect.objectContaining({ configId: "model", value: "m-pro" }),
      }),
    );
    const history = await client?.request<{ thread: { turns: unknown[] } }>("thread/read", {
      threadId: thread?.thread.id,
    });
    expect(history?.thread.turns).toHaveLength(1);
  });

  it("enforces the agent's folders on permission requests and file writes", async () => {
    const { root: base, approvals, readLog, notifications } = await startAgent();
    const workspace = join(base, "workspace");
    const inside = join(workspace, "notes.txt");
    const outside = join(base, "elsewhere", "secret.txt");
    const thread = await client?.request<{ thread: { id: string } }>("thread/start", {
      cwd: workspace,
      alphaSecurity: { mode: "restricted", readRoots: [workspace], writeRoots: [workspace] },
    });
    await client?.request("turn/start", {
      threadId: thread?.thread.id,
      clientUserMessageId: "turn-2",
      input: [{ type: "text", text: `edit|${inside}|${outside}` }],
    });
    await waitFor(() => notifications.some((item) => item.method === "turn/completed"));
    const log = await readLog();
    const answer = (key: string, value: string) =>
      log.find((entry) => entry[key] === value)?.answer as Record<string, unknown>;

    // Inside the approved folder: allowed by policy without asking the user.
    expect(answer("permission", "inside")).toEqual({
      outcome: { outcome: "selected", optionId: "yes" },
    });
    // Outside the folder and shell commands: the user is asked (and refuses here).
    expect(answer("permission", "outside")).toEqual({
      outcome: { outcome: "selected", optionId: "no" },
    });
    expect(answer("permission", "execute")).toEqual({
      outcome: { outcome: "selected", optionId: "no" },
    });
    expect(approvals.map((item) => item.method)).toEqual([
      "alpha/approval/request",
      "alpha/approval/request",
      "alpha/approval/request",
    ]);
    // The app performs file writes itself, only after the policy allows them.
    expect(answer("write", "outside")).toEqual({
      error: expect.stringContaining("did not approve"),
    });
    expect(answer("write", "inside")).toBeNull();
    await expect(readFile(inside, "utf8")).resolves.toBe("ok");
    await expect(readFile(outside, "utf8")).rejects.toThrow();
    // Allowed tool use is reported for the audit log.
    expect(notifications.filter((item) => item.method === "alpha/tool/used")).not.toHaveLength(0);
    expect(notifications).toContainEqual(
      expect.objectContaining({
        method: "item/completed",
        params: expect.objectContaining({
          item: expect.objectContaining({ type: "fileChange", changes: [{ path: inside }] }),
        }),
      }),
    );
  });

  it("cancels a running turn with session/cancel", async () => {
    const { notifications, readLog } = await startAgent();
    const thread = await client?.request<{ thread: { id: string } }>("thread/start", {
      cwd: tmpdir(),
    });
    await client?.request("turn/start", {
      threadId: thread?.thread.id,
      clientUserMessageId: "turn-3",
      input: [{ type: "text", text: "wait" }],
    });
    await client?.request("turn/interrupt", { threadId: thread?.thread.id, turnId: "turn-3" });
    await waitFor(() => notifications.some((item) => item.method === "turn/completed"));
    expect(notifications).toContainEqual({
      method: "turn/completed",
      params: { threadId: thread?.thread.id, turn: { id: "turn-3", status: "interrupted" } },
    });
    expect(
      (await readLog()).map((entry) => (entry.received as { method?: string })?.method),
    ).toContain("session/cancel");
  });

  it("refuses agents that speak a different ACP version", async () => {
    root = await mkdtemp(join(tmpdir(), "alpha-acp-"));
    const script = join(root, "fake-acp.cjs");
    await writeFile(script, FAKE_AGENT);
    client = new AcpAgentClient({
      provider: "opencode",
      label: "Fake ACP",
      executable: process.execPath,
      args: [script],
      version: "1.0.0",
      modelPrefix: "opencode:",
      env: { ...process.env, FAKE_ACP_LOG: join(root, "acp.log"), FAKE_ACP_VERSION: "2" },
      clientPermissionsVerified: true,
    });
    client.start();
    await expect(client.request("initialize", {})).rejects.toThrow(/protocol version 1/);
  });
});
