// @vitest-environment node
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { beforeEach, describe, expect, it, vi } from "vitest";

const hooks = vi.hoisted(() => ({
  spawn: vi.fn(),
  read: vi.fn(),
  mkdir: vi.fn(),
  write: vi.fn(),
  hash: vi.fn(),
}));
vi.mock("node:child_process", () => ({ spawn: hooks.spawn }));
vi.mock("node:fs/promises", () => ({
  readFile: hooks.read,
  mkdir: hooks.mkdir,
  writeFile: hooks.write,
}));
vi.mock("node:crypto", () => ({ createHash: hooks.hash }));

import { MobileTunnel } from "./mobile-tunnel";

function child() {
  const process = Object.assign(new EventEmitter(), {
    stderr: new PassThrough(),
    exitCode: null,
    kill: vi.fn(),
  });
  process.kill.mockImplementation(() => {
    queueMicrotask(() => process.emit("exit", 0));
    return true;
  });
  return process;
}
beforeEach(() => {
  vi.resetAllMocks();
  hooks.read.mockResolvedValue(Buffer.from("synthetic"));
  hooks.mkdir.mockResolvedValue(undefined);
  hooks.write.mockResolvedValue(undefined);
  hooks.hash.mockReturnValue({
    update: () => ({
      digest: () => "555b46c85582461d189cac30d14ad05480d612613801be9f110b8ce08c5b2113",
    }),
  });
});
describe("MobileTunnel lifecycle", () => {
  it("refuses a binary whose digest differs before spawning anything", async () => {
    hooks.hash.mockReturnValue({ update: () => ({ digest: () => "different" }) });
    const tunnel = new MobileTunnel("fixture.exe", "fixture-home", vi.fn());
    await expect(tunnel.start()).rejects.toThrow("integrity");
    expect(hooks.spawn).not.toHaveBeenCalled();
  });
  it("waits for both a URL and registered connection, isolates config and stops its child", async () => {
    const process = child();
    hooks.spawn.mockReturnValue(process);
    const exited = vi.fn();
    const tunnel = new MobileTunnel("fixture.exe", "fixture-home", exited);
    let settled = false;
    const first = tunnel.start().then((url) => {
        settled = true;
        return url;
      }),
      second = tunnel.start();
    await vi.waitFor(() => expect(hooks.spawn).toHaveBeenCalledOnce());
    process.stderr.write("https://synthetic-relay.trycloudflare.com\n");
    await Promise.resolve();
    expect(settled).toBe(false);
    process.stderr.write("Registered tunnel connection connIndex=0\n");
    await expect(first).resolves.toBe("https://synthetic-relay.trycloudflare.com");
    await expect(second).resolves.toBe("https://synthetic-relay.trycloudflare.com");
    const options = hooks.spawn.mock.calls[0][2];
    expect(options).toMatchObject({
      windowsHide: true,
      env: { USERPROFILE: "fixture-home", HOME: "fixture-home", XDG_CONFIG_HOME: "fixture-home" },
    });
    expect(options.env).not.toHaveProperty("OPENAI_API_KEY");
    expect(options.env).not.toHaveProperty("CODEX_HOME");
    expect(hooks.write).toHaveBeenCalledWith(expect.stringContaining("config.yml"), "{}\n", {
      mode: 0o600,
    });
    await tunnel.stop();
    expect(process.kill).toHaveBeenCalledOnce();
    expect(exited).not.toHaveBeenCalled();
  });
  it("never starts a late child when stopped during integrity verification", async () => {
    let finish: ((value: Buffer) => void) | undefined;
    hooks.read.mockImplementation(
      () =>
        new Promise<Buffer>((resolve) => {
          finish = resolve;
        }),
    );
    const tunnel = new MobileTunnel("fixture.exe", "fixture-home", vi.fn());
    const job = tunnel.start();
    await tunnel.stop();
    finish?.(Buffer.from("synthetic"));
    await expect(job).rejects.toThrow("cancelled");
    expect(hooks.spawn).not.toHaveBeenCalled();
  });
  it("notifies the local server when a connected relay exits unexpectedly", async () => {
    const process = child();
    hooks.spawn.mockReturnValue(process);
    const exited = vi.fn();
    const tunnel = new MobileTunnel("fixture.exe", "fixture-home", exited);
    const job = tunnel.start();
    await vi.waitFor(() => expect(hooks.spawn).toHaveBeenCalledOnce());
    process.stderr.write(
      "https://synthetic-relay.trycloudflare.com\nRegistered tunnel connection\n",
    );
    await job;
    process.emit("exit", 1);
    expect(exited).toHaveBeenCalledOnce();
    await tunnel.stop();
    expect(process.kill).not.toHaveBeenCalled();
  });
});
