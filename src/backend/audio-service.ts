import { type ChildProcess, type SpawnOptions, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import type { AudioStatus, AudioTranscription } from "../shared/audio";
export interface AudioAsset {
  name: string;
  sha256: string;
}
export interface AudioRuntime {
  root: string;
  files: AudioAsset[];
  runner: string;
  model: string;
  label: string;
}

/** Only bounded, uncompressed mono16kHz PCM reaches the native decoder. */
export function normalizeVoiceWav(bytes: Uint8Array) {
  const source = Buffer.from(bytes);
  if (
    source.length < 44 ||
    source.length > 2_880_256 ||
    source.toString("ascii", 0, 4) !== "RIFF" ||
    source.toString("ascii", 8, 12) !== "WAVE" ||
    source.readUInt32LE(4) + 8 !== source.length
  )
    throw Error("Use a WAV recording up to90 seconds.");
  let offset = 12,
    pcm: Buffer | null = null,
    format = false;
  while (offset + 8 <= source.length) {
    const kind = source.toString("ascii", offset, offset + 4),
      length = source.readUInt32LE(offset + 4),
      start = offset + 8;
    if (start + length > source.length) throw Error("Audio is truncated.");
    if (kind === "fmt ") {
      if (
        format ||
        length < 16 ||
        source.readUInt16LE(start) !== 1 ||
        source.readUInt16LE(start + 2) !== 1 ||
        source.readUInt32LE(start + 4) !== 16000 ||
        source.readUInt32LE(start + 8) !== 32000 ||
        source.readUInt16LE(start + 12) !== 2 ||
        source.readUInt16LE(start + 14) !== 16
      )
        throw Error("Use mono16kHz16-bit PCM audio.");
      format = true;
    }
    if (kind === "data") {
      if (pcm) throw Error("Ambiguous audio data.");
      pcm = source.subarray(start, start + length);
    }
    offset = start + length + (length % 2);
  }
  if (!format || !pcm || pcm.length < 3200 || pcm.length > 2_880_000 || pcm.length % 2)
    throw Error("Record between0.1 and90 seconds of audio.");
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(pcm.length + 36, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(16000, 24);
  header.writeUInt32LE(32000, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return { wav: Buffer.concat([header, pcm]), seconds: pcm.length / 32000 };
}
type AudioSpawn = (executable: string, args: string[], options: SpawnOptions) => ChildProcess;
export class AudioService {
  #pending: Promise<AudioTranscription> | null = null;
  #controller: AbortController | null = null;
  #stopping = false;
  constructor(
    readonly workRoot: string,
    readonly runtime: AudioRuntime,
    readonly createProcess: AudioSpawn = spawn,
    readonly timeoutMs = 120000,
  ) {}
  async status(): Promise<AudioStatus> {
    try {
      if (
        !this.runtime.files.some((file) => file.name === this.runtime.runner) ||
        !this.runtime.files.some((file) => file.name === this.runtime.model)
      )
        throw Error("Local audio model is not installed.");
      for (const name of [this.runtime.runner, this.runtime.model]) {
        const item = await stat(join(this.runtime.root, name));
        if (!item.isFile() || item.size < 1) throw Error("Local audio model is unavailable.");
      }
      return {
        available: !this.#stopping,
        busy: Boolean(this.#pending),
        engine: this.runtime.label,
        maxSeconds: 90,
        message: null,
      };
    } catch {
      return {
        available: false,
        busy: Boolean(this.#pending),
        engine: this.runtime.label,
        maxSeconds: 90,
        message: "Local transcription is unavailable. Repair the PC installation.",
      };
    }
  }
  transcribe(bytes: Uint8Array, signal?: AbortSignal): Promise<AudioTranscription> {
    if (this.#stopping || this.#pending)
      throw Error("The PC is already transcribing another recording. Try again shortly.");
    const normalized = normalizeVoiceWav(bytes);
    this.#controller = new AbortController();
    const combined = signal
      ? AbortSignal.any([signal, this.#controller.signal])
      : this.#controller.signal;
    const task = this.#run(normalized, combined).finally(() => {
      if (this.#pending === task) {
        this.#pending = null;
        this.#controller = null;
      }
    });
    this.#pending = task;
    return task;
  }
  async #verify(signal: AbortSignal) {
    if (
      !this.runtime.files.some((file) => file.name === this.runtime.runner) ||
      !this.runtime.files.some((file) => file.name === this.runtime.model)
    )
      throw Error("Local transcription is not installed.");
    for (const file of this.runtime.files) {
      if (signal.aborted) throw Error("Transcription cancelled.");
      if (basename(file.name) !== file.name || file.name === "." || file.name === "..")
        throw Error("Invalid audio runtime manifest.");
      const path = join(this.runtime.root, file.name);
      const entry = await lstat(path);
      if (!entry.isFile() || entry.isSymbolicLink()) throw Error("Audio runtime was replaced.");
      const hash = createHash("sha256");
      for await (const chunk of createReadStream(path)) {
        if (signal.aborted) throw Error("Transcription cancelled.");
        hash.update(chunk);
      }
      if (hash.digest("hex") !== file.sha256) throw Error("Audio runtime integrity check failed.");
    }
  }
  async #run(
    input: { wav: Buffer; seconds: number },
    signal: AbortSignal,
  ): Promise<AudioTranscription> {
    await this.#verify(signal);
    if (signal.aborted) throw Error("Transcription cancelled.");
    await mkdir(this.workRoot, { recursive: true });
    const folder = await mkdtemp(join(this.workRoot, "clip-"));
    try {
      const wave = join(folder, "recording.wav"),
        output = join(folder, "transcript");
      await writeFile(wave, input.wav, { mode: 0o600 });
      if (signal.aborted) throw Error("Transcription cancelled.");
      const child = this.createProcess(
        join(this.runtime.root, this.runtime.runner),
        [
          "-m",
          join(this.runtime.root, this.runtime.model),
          "-f",
          wave,
          "-l",
          "auto",
          "--no-gpu",
          "--no-prints",
          "--no-timestamps",
          "--output-txt",
          "--output-file",
          output,
          "-t",
          "4",
        ],
        {
          windowsHide: true,
          cwd: this.runtime.root,
          stdio: ["ignore", "pipe", "pipe"],
          env: {
            SystemRoot: process.env.SystemRoot,
            TEMP: folder,
            TMP: folder,
            USERPROFILE: folder,
            HOME: folder,
          },
        },
      );
      await new Promise<void>((accept, reject) => {
        let settled = false,
          count = 0;
        let cancellation: Error | undefined;
        const finish = (error?: Error) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          signal.removeEventListener("abort", cancel);
          if (error) reject(error);
          else accept();
        };
        const terminate = (error: Error) => {
          if (cancellation || settled) return;
          cancellation = error;
          child.kill();
        };
        const cancel = () => terminate(Error("Transcription cancelled."));
        const timer = setTimeout(() => {
          terminate(Error("Transcription exceeded the time limit."));
        }, this.timeoutMs);
        child.once("error", () =>
          finish(Error("The local transcription process could not start.")),
        );
        child.once("close", (code) =>
          finish(
            cancellation ??
              (code === 0
                ? undefined
                : Error(`Local transcription failed (exit ${String(code)}).`)),
          ),
        );
        const limit = (chunk: Buffer) => {
          count += chunk.length;
          if (count > 2 * 1024 * 1024) {
            terminate(Error("Transcription output limit exceeded."));
          }
        };
        child.stdout?.on("data", limit);
        child.stderr?.on("data", limit);
        signal.addEventListener("abort", cancel, { once: true });
        if (signal.aborted) cancel();
      });
      if (signal.aborted) throw Error("Transcription cancelled.");
      const metadata = await stat(`${output}.txt`);
      if (metadata.size > 32000) throw Error("Transcript exceeds the supported limit.");
      const transcript = (await readFile(`${output}.txt`, "utf8")).trim();
      if (!transcript) throw Error("No speech was identified. Try recording again.");
      return { transcript, seconds: input.seconds, wav: input.wav };
    } finally {
      await this.#cleanup(folder).catch(() =>
        console.error("Unable to clean temporary audio files."),
      );
    }
  }
  async #cleanup(folder: string) {
    const root = resolve(this.workRoot),
      target = resolve(folder),
      entry = await lstat(target);
    if (dirname(target) !== root || !entry.isDirectory() || entry.isSymbolicLink())
      throw Error("Refusing audio cleanup outside the managed folder.");
    await rm(target, { recursive: true, force: true });
  }

  async stop() {
    this.#stopping = true;
    this.#controller?.abort();
    await this.#pending?.catch(() => undefined);
  }
}
