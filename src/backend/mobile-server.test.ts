// @vitest-environment node
import { request } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BotSummary, ProjectSummary } from "../shared/ipc";
import { type MobileBackend, MobileServer } from "./mobile-server";

let server: MobileServer | null = null;
afterEach(async () => {
  await server?.stop();
  server = null;
});
const origin = "https://alpha.test-tail.ts.net";
function backend() {
  return {
    projects: () =>
      [
        { id: "p", name: "Project", folder: "C:/private" },
        { id: "other", name: "Other", folder: "C:/secret" },
      ] as ProjectSummary[],
    bots: () =>
      [
        {
          id: "worker",
          name: "Worker",
          projectId: "p",
          model: "model",
          threadId: "secret-thread",
          workspacePath: "C:/private",
        },
        { id: "other-bot", name: "Other", projectId: "other" },
      ] as BotSummary[],
    work: () => ({
      policy: { modelOrder: [], hiring: "approval" as const, maxAttempts: 2 },
      tasks: [],
    }),
    queue: () => ({ botId: "worker", paused: false, deliveries: [] }),
    conversation: async () => ({
      botId: "worker",
      threadId: "hidden",
      revision: 1,
      activeTurnId: null,
      messages: [
        {
          id: "m",
          author: "assistant" as const,
          text: "<script>untrusted</script>",
          status: "completed" as const,
          createdAt: "2026-11-27",
        },
      ],
    }),
    send: vi.fn(async (_id: string, _text: string, _key: string, authorized: () => boolean) => {
      if (!authorized()) throw Error("Revoked");
      return { queued: true };
    }),
  } satisfies MobileBackend;
}
async function call(
  path: string,
  options: {
    body?: unknown;
    cookie?: string;
    origin?: string;
    host?: string;
    raw?: Buffer;
    headers?: Record<string, string>;
  } = {},
) {
  const port = server?.status().port;
  return new Promise<{ status: number; body: string; cookie: string }>((resolve, reject) => {
    const req = request(
      {
        hostname: "127.0.0.1",
        port: port ?? 0,
        path,
        method: options.body || options.raw ? "POST" : "GET",
        headers: {
          Host: options.host ?? new URL(origin).host,
          ...(options.body
            ? { "Content-Type": "application/json", Origin: options.origin ?? origin }
            : options.origin
              ? { Origin: options.origin }
              : {}),
          ...(options.cookie ? { Cookie: options.cookie } : {}),
          ...(options.raw ? { "Content-Type": "audio/wav", Origin: options.origin ?? origin } : {}),
          ...options.headers,
        },
      },
      (res) => {
        let body = "";
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () =>
          resolve({
            status: res.statusCode ?? 0,
            body,
            cookie: res.headers["set-cookie"]?.[0] ?? "",
          }),
        );
      },
    );
    req.on("error", reject);
    if (options.body) req.write(JSON.stringify(options.body));
    if (options.raw) req.write(options.raw);
    req.end();
  });
}
async function start(canSend = false) {
  const api = backend();
  server = new MobileServer(api, 0);
  await server.start(origin);
  const pairing = server.pair({ projectIds: ["p"], canSend });
  const code = new URLSearchParams(new URL(pairing.url).hash.slice(1)).get("pair");
  const paired = await call("/pair", { body: { code, name: "Synthetic phone" } });
  expect(paired.status).toBe(200);
  return { api, cookie: paired.cookie.split(";")[0], code, headers: paired.cookie };
}
describe("MobileServer", () => {
  it("routes bounded authenticated webhook payloads separately from phone sessions without widening browser origins", async () => {
    const { api } = await start();
    const webhook = vi.fn(async () => ({ accepted: true }));
    Object.assign(api, { webhook });
    const id = `job-${crypto.randomUUID()}`,
      headers = { authorization: "Bearer synthetic", "x-alpha-event-id": "synthetic-001" };
    expect(
      (await call(`/hooks/${id}`, { body: { event: "synthetic" }, origin: "", headers })).status,
    ).toBe(202);
    expect(webhook).toHaveBeenCalledWith(
      id,
      expect.objectContaining(headers),
      Buffer.from('{"event":"synthetic"}'),
    );
    expect(
      (
        await call(`/hooks/${id}`, {
          body: { event: "synthetic" },
          origin: "https://evil.example",
          headers,
        })
      ).status,
    ).toBe(403);
    expect(
      (await call(`/hooks/${id}`, { raw: Buffer.alloc(64001), origin: "", headers })).status,
    ).toBe(400);
    expect(webhook).toHaveBeenCalledTimes(1);
  });
  it("transcribes only granted project audio, deduplicates it and never sends without review", async () => {
    const { api, cookie } = await start(true);
    const transcribe = vi.fn(async () => ({
      transcript: "Texto para revisar",
      seconds: 1,
      wav: new Uint8Array(),
    }));
    Object.assign(api, { transcribe });
    const headers = { "x-alpha-bot": "worker", "x-alpha-request": crypto.randomUUID() };
    expect((await call("/audio", { raw: Buffer.from("synthetic"), cookie, headers })).status).toBe(
      200,
    );
    expect(
      (await call("/audio", { raw: Buffer.from("synthetic"), cookie, headers })).body,
    ).toContain("Texto para revisar");
    expect(transcribe).toHaveBeenCalledTimes(1);
    expect(api.send).not.toHaveBeenCalled();
    expect((await call("/audio", { raw: Buffer.from("changed"), cookie, headers })).status).toBe(
      409,
    );
    expect(
      (
        await call("/audio", {
          raw: Buffer.from("synthetic"),
          cookie,
          headers: { ...headers, "x-alpha-bot": "other-bot" },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await call("/audio", {
          raw: Buffer.from("synthetic"),
          cookie,
          origin: "https://evil.example",
          headers,
        })
      ).status,
    ).toBe(403);
    expect(transcribe).toHaveBeenCalledTimes(1);
  });
  it("blocks read-only recording and aborts transcription on device revocation", async () => {
    const { api, cookie } = await start();
    const transcribe = vi.fn(
      async (_bytes: Uint8Array, signal: AbortSignal) =>
        new Promise<never>((_, reject) =>
          signal.addEventListener("abort", () => reject(Error("cancelled")), { once: true }),
        ),
    );
    Object.assign(api, { transcribe });
    const headers = { "x-alpha-bot": "worker", "x-alpha-request": crypto.randomUUID() };
    expect((await call("/audio", { raw: Buffer.from("audio"), cookie, headers })).status).toBe(403);
    expect(transcribe).not.toHaveBeenCalled();
    const pair = server?.pair({ projectIds: ["p"], canSend: true });
    const code = new URLSearchParams(new URL(pair?.url ?? "").hash.slice(1)).get("pair");
    const paired = await call("/pair", { body: { code, name: "Voice phone" } });
    const pending = call("/audio", {
      raw: Buffer.from("audio"),
      cookie: paired.cookie.split(";")[0],
      headers,
    });
    await vi.waitFor(() => expect(transcribe).toHaveBeenCalledTimes(1));
    const id = server?.status().devices.find((d) => d.name === "Voice phone")?.id;
    server?.revoke(id ?? "");
    expect((await pending).status).toBe(400);
    expect(transcribe.mock.calls[0][1].aborted).toBe(true);
    expect(api.send).not.toHaveBeenCalled();
  });
  it("starts only on loopback with a private HTTPS address, with no data before pairing", async () => {
    server = new MobileServer(backend(), 0);
    await expect(server.start("http://alpha.ts.net")).rejects.toThrow();
    await expect(server.start("https://public.example.com")).rejects.toThrow();
    await server.start(origin);
    expect((await call("/state")).status).toBe(401);
    expect((await call("/", { host: "evil.example" })).status).toBe(403);
    const shell = await call("/");
    expect(shell.status).toBe(200);
    expect(shell.body).toContain("textContent");
    expect(shell.body).not.toContain("secret-thread");
  });
  it("issues one-use HttpOnly Secure sessions and scopes data to selected projects", async () => {
    const { cookie, code, headers } = await start();
    expect(headers).toContain("HttpOnly; Secure; SameSite=Strict");
    expect((await call("/pair", { body: { code, name: "Replay" } })).status).toBe(401);
    const state = await call("/state", { cookie });
    expect(state.status).toBe(200);
    expect(JSON.parse(state.body).projects).toEqual([{ id: "p", name: "Project" }]);
    expect(state.body).not.toMatch(/private|secret|other-bot|threadId|workspacePath/);
    expect((await call("/conversation?botId=other-bot", { cookie })).status).toBe(403);
    expect((await call("/conversation?botId=worker", { cookie })).body).toContain(
      "<script>untrusted</script>",
    );
  });
  it("blocks cross-origin requests and sending without an explicit device grant", async () => {
    const { cookie, api } = await start();
    const body = { botId: "worker", text: "Hello", requestId: crypto.randomUUID() };
    expect((await call("/send", { body, cookie })).status).toBe(403);
    expect((await call("/send", { body, cookie, origin: "https://evil.example" })).status).toBe(
      403,
    );
    expect(api.send).not.toHaveBeenCalled();
  });
  it("deduplicates simultaneous sends, rejects changed replays and revokes immediately", async () => {
    const { cookie, api } = await start(true);
    const body = { botId: "worker", text: "Hello", requestId: crypto.randomUUID() };
    expect(
      (await Promise.all([call("/send", { body, cookie }), call("/send", { body, cookie })])).map(
        (r) => r.status,
      ),
    ).toEqual([200, 200]);
    expect(api.send).toHaveBeenCalledTimes(1);
    expect((await call("/send", { body: { ...body, text: "Different" }, cookie })).status).toBe(
      409,
    );
    expect(
      (
        await call("/send", {
          body: { ...body, botId: "other-bot", requestId: crypto.randomUUID() },
          cookie,
        })
      ).status,
    ).toBe(403);
    server?.revoke(server.status().devices[0].id);
    expect((await call("/state", { cookie })).status).toBe(401);
  });
  it("rejects malformed bodies and destroys every session when stopped", async () => {
    const { cookie } = await start(true);
    expect(
      (
        await call("/send", {
          body: { botId: "worker", text: "Hello", requestId: "x", shell: "whoami" },
          cookie,
        })
      ).status,
    ).toBe(400);
    await server?.stop();
    expect(server?.status()).toMatchObject({ running: false, devices: [], origin: null });
    await server?.start(origin);
    expect((await call("/state", { cookie })).status).toBe(401);
  });
  it("serves only the fixed public APK without exposing project data", async () => {
    const api = backend();
    server = new MobileServer(
      { ...api, downloadApk: async () => Buffer.from("PKsynthetic-apk") },
      0,
    );
    await server.start(origin);
    const result = await call("/app.apk");
    expect(result.status).toBe(200);
    expect(result.body).toBe("PKsynthetic-apk");
    expect((await call("/state")).status).toBe(401);
  });
  it("rate-limits invalid pairing attempts without starting models", async () => {
    server = new MobileServer(backend(), 0);
    await server.start(origin);
    for (let i = 0; i < 8; i++)
      expect((await call("/pair", { body: { code: "a".repeat(48), name: "Phone" } })).status).toBe(
        401,
      );
    expect((await call("/pair", { body: { code: "a".repeat(48), name: "Phone" } })).status).toBe(
      429,
    );
  });
});
