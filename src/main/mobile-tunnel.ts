import { type ChildProcess, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
/** Fixed official binary; never a caller-provided executable or shell command. */
export class MobileTunnel {
  #child: ChildProcess | null = null;
  #starting: Promise<string> | null = null;
  #generation = 0;
  #output = "";
  diagnostics() {
    return this.#output;
  }
  constructor(
    readonly executable: string,
    readonly home: string,
    readonly onExit: () => void,
  ) {}
  async start(): Promise<string> {
    if (this.#starting) return this.#starting;
    if (this.#child) throw Error("Stop the existing relay before starting another.");
    const job = this.#start();
    this.#starting = job;
    try {
      return await job;
    } finally {
      if (this.#starting === job) this.#starting = null;
    }
  }
  async #start() {
    const generation = this.#generation;
    const contents = await readFile(this.executable);
    if (
      createHash("sha256").update(contents).digest("hex") !==
      "555b46c85582461d189cac30d14ad05480d612613801be9f110b8ce08c5b2113"
    )
      throw Error("Mobile relay binary failed integrity validation.");
    await mkdir(this.home, { recursive: true });
    const config = join(this.home, "config.yml");
    await writeFile(config, "{}\n", { mode: 0o600 });
    if (generation !== this.#generation) throw Error("Mobile connection was cancelled.");
    const child = spawn(
      this.executable,
      [
        "tunnel",
        "--config",
        config,
        "--no-autoupdate",
        "--url",
        "http://127.0.0.1:32145",
        "--protocol",
        "http2",
      ],
      {
        windowsHide: true,
        stdio: ["ignore", "ignore", "pipe"],
        env: {
          SystemRoot: process.env.SystemRoot,
          PATH: process.env.PATH,
          TEMP: process.env.TEMP,
          USERPROFILE: this.home,
          HOME: this.home,
          XDG_CONFIG_HOME: this.home,
        },
      },
    );
    this.#child = child;
    this.#output = "";
    child.stderr?.on("data", (chunk) => {
      this.#output = (this.#output + chunk.toString()).slice(-8000);
    });
    child.once("exit", () => {
      if (this.#child === child) {
        this.#child = null;
        this.onExit();
      }
    });
    try {
      return await new Promise<string>((resolve, reject) => {
        let output = "";
        let origin: string | null = null;
        let registered = false;
        const timer = setTimeout(
          () =>
            reject(
              Error(
                "The HTTPS relay did not connect in 40 seconds. Check your network or use the private connection.",
              ),
            ),
          40000,
        );
        const finish = (error?: Error, origin?: string) => {
          clearTimeout(timer);
          child.stderr?.off("data", data);
          child.stderr?.resume();
          child.off("error", failed);
          child.off("exit", exited);
          if (error) reject(error);
          else resolve(origin as string);
        };
        const data = (chunk: Buffer) => {
          output = (output + chunk.toString()).slice(-8000);
          const match = /https:\/\/[a-z0-9]+(?:-[a-z0-9]+)*\.trycloudflare\.com\b/.exec(output);
          if (match) origin = match[0];
          if (output.includes("Registered tunnel connection")) registered = true;
          if (origin && registered) finish(undefined, origin);
        };
        const failed = () => finish(Error("Could not start the HTTPS relay."));
        const exited = () => finish(Error("The HTTPS relay stopped before connecting."));
        child.stderr?.on("data", data);
        child.once("error", failed);
        child.once("exit", exited);
      });
    } catch (error) {
      await this.stop();
      throw error;
    }
  }
  async stop() {
    this.#generation++;
    const child = this.#child;
    this.#child = null;
    if (!child) return;
    if (child.exitCode !== null) return;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        child.kill();
        resolve();
      }, 3000);
      child.once("exit", () => {
        clearTimeout(timer);
        resolve();
      });
      child.kill();
    });
  }
}
