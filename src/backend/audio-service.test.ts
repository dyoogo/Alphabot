// @vitest-environment node
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AudioService, normalizeVoiceWav } from "./audio-service";

const roots: string[] = [];
const services: AudioService[] = [];
afterEach(async () => {
  await Promise.all(services.splice(0).map((service) => service.stop()));
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});
function wave() {
  const bytes = Buffer.alloc(32044);
  bytes.write("RIFF");
  bytes.writeUInt32LE(32036, 4);
  bytes.write("WAVEfmt ", 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(16000, 24);
  bytes.writeUInt32LE(32000, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write("data", 36);
  bytes.writeUInt32LE(32000, 40);
  return bytes;
}
async function fixture(delay = 0, timeout = 2000) {
  const root = await mkdtemp(join(tmpdir(), "alpha-voice-test-"));
  roots.push(root);
  const files = [];
  for (const name of ["runner.exe", "model.bin"]) {
    await writeFile(join(root, name), name);
    files.push({ name, sha256: createHash("sha256").update(name).digest("hex") });
  }
  const launch = vi.fn((_exe, args, options) =>
    spawn(
      process.execPath,
      [
        "-e",
        `setTimeout(()=>{require('fs').writeFileSync(process.argv[1]+'.txt','Texto sintético revisável.');},${delay})`,
        args[args.indexOf("--output-file") + 1],
      ],
      options,
    ),
  );
  const service = new AudioService(
    join(root, "work"),
    {
      root,
      files,
      runner: "runner.exe",
      model: "model.bin",
      label: "Synthetic process fixture",
    },
    launch,
    timeout,
  );
  services.push(service);
  return { root, service, launch };
}
describe("local voice transcription boundaries", () => {
  it("rejects compressed, oversized, stereo and truncated recordings before process creation", async () => {
    const { service, launch } = await fixture();
    for (const input of [
      Buffer.from("not audio"),
      Buffer.alloc(2_880_257),
      wave().subarray(0, 200),
    ])
      expect(() => service.transcribe(input)).toThrow();
    const stereo = wave();
    stereo.writeUInt16LE(2, 22);
    expect(() => normalizeVoiceWav(stereo)).toThrow();
    expect(launch).not.toHaveBeenCalled();
  });
  it("returns the local transcript and cleans temporary audio without inherited credentials", async () => {
    const { root, service, launch } = await fixture();
    const result = await service.transcribe(wave());
    expect(result.transcript).toBe("Texto sintético revisável.");
    expect(result.seconds).toBe(1);
    expect(await readdir(join(root, "work"))).toEqual([]);
    const options = launch.mock.calls[0][2];
    expect(options.env?.PATH).toBeUndefined();
    expect(options.env?.OPENAI_API_KEY).toBeUndefined();
    expect(options.windowsHide).toBe(true);
  });
  it("fails closed after runtime replacement without launching a decoder", async () => {
    const { root, service, launch } = await fixture();
    await writeFile(join(root, "model.bin"), "replaced");
    await expect(service.transcribe(wave())).rejects.toThrow("integrity");
    expect(launch).not.toHaveBeenCalled();
  });
  it("serializes CPU use and waits for cancellation before cleaning recording files", async () => {
    const { root, service, launch } = await fixture(10000);
    const controller = new AbortController();
    const pending = service.transcribe(wave(), controller.signal);
    const failure = expect(pending).rejects.toThrow("cancelled");
    expect(() => service.transcribe(wave())).toThrow("already");
    await vi.waitFor(() => expect(launch).toHaveBeenCalled());
    controller.abort();
    await failure;
    expect(await readdir(join(root, "work"))).toEqual([]);
    expect((await service.status()).busy).toBe(false);
  });
  it("times out the process and never returns its unfinished transcript", async () => {
    const { service, root } = await fixture(10000, 50);
    await expect(service.transcribe(wave())).rejects.toThrow("time limit");
    expect(await readdir(join(root, "work"))).toEqual([]);
    expect(await readFile(join(root, "model.bin"), "utf8")).toBe("model.bin");
  });
});
