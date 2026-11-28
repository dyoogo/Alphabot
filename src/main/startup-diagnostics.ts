import { appendFile, mkdir, rm, stat, writeFile } from "node:fs/promises";
import { Session } from "node:inspector";
import { join } from "node:path";

/**
 * Measures how long the main process stays blocked. Whenever a timer fires much later than
 * scheduled, the delay and the startup step that was running are appended to
 * diagnostics/startup.jsonl, so a "freezes for a few seconds" report can be traced to a step.
 * No message contents, paths of user files or credentials are written.
 */

const INTERVAL_MS = 100;
const REPORT_THRESHOLD_MS = 250;
const MAX_LOG_BYTES = 512 * 1024;

export class StartupDiagnostics {
  readonly #file: string;
  readonly #started = Date.now();
  #phase = "boot";
  #timer: NodeJS.Timeout | null = null;
  #expected = 0;
  #writes: Promise<void> = Promise.resolve();
  readonly #phases: Array<{ phase: string; atMs: number }> = [];
  #profiler: Session | null = null;

  constructor(userDataPath: string) {
    this.#file = join(userDataPath, "diagnostics", "startup.jsonl");
  }

  /** Marks the step now running; also records when each step began. */
  phase(name: string): void {
    this.#phase = name;
    this.#phases.push({ phase: name, atMs: Date.now() - this.#started });
  }

  /**
   * When diagnostics/profile-next-start exists, records a CPU profile of this startup
   * (until a few seconds after ready) to diagnostics/startup.cpuprofile, then removes the flag.
   */
  async startProfilerIfRequested(): Promise<void> {
    const flag = join(this.#file, "..", "profile-next-start");
    const requested = await stat(flag).then(
      () => true,
      () => false,
    );
    if (!requested) return;
    await rm(flag, { force: true });
    try {
      const session = new Session();
      session.connect();
      const post = (method: string, params?: Record<string, unknown>) =>
        new Promise<unknown>((resolve, reject) =>
          session.post(method, params ?? {}, (error, result) =>
            error ? reject(error) : resolve(result),
          ),
        );
      await post("Profiler.enable");
      await post("Profiler.setSamplingInterval", { interval: 1_000 });
      await post("Profiler.start");
      this.#profiler = session;
      this.#write({ event: "profiler-started" });
    } catch (error) {
      this.#write({ event: "profiler-failed", message: String(error).slice(0, 200) });
    }
  }

  async #stopProfiler(): Promise<void> {
    const session = this.#profiler;
    if (!session) return;
    this.#profiler = null;
    try {
      const result = await new Promise<unknown>((resolve, reject) =>
        session.post("Profiler.stop", (error, value) => (error ? reject(error) : resolve(value))),
      );
      const profile = (result as { profile?: unknown }).profile;
      await writeFile(join(this.#file, "..", "startup.cpuprofile"), JSON.stringify(profile));
      this.#write({ event: "profiler-saved" });
    } catch (error) {
      this.#write({ event: "profiler-failed", message: String(error).slice(0, 200) });
    } finally {
      session.disconnect();
    }
  }

  start(): void {
    this.#writes = this.#writes.then(async () => {
      await mkdir(join(this.#file, ".."), { recursive: true });
      // Keep the log small: start over when it grows too much.
      const size = await stat(this.#file).then(
        (info) => info.size,
        () => 0,
      );
      if (size > MAX_LOG_BYTES) await writeFile(this.#file, "");
    });
    this.#write({ event: "start", version: process.versions.electron });
    this.#expected = Date.now() + INTERVAL_MS;
    this.#timer = setInterval(() => {
      const now = Date.now();
      const lag = now - this.#expected;
      this.#expected = now + INTERVAL_MS;
      if (lag >= REPORT_THRESHOLD_MS) {
        this.#write({ event: "blocked", lagMs: lag, phase: this.#phase });
      }
    }, INTERVAL_MS);
    this.#timer.unref();
  }

  /** Writes the step timeline once startup is done; the lag monitor keeps running. */
  ready(): void {
    this.phase("ready");
    this.#write({ event: "ready", phases: this.#phases });
    if (this.#profiler) setTimeout(() => void this.#stopProfiler(), 5_000).unref();
  }

  async stop(): Promise<void> {
    await this.#stopProfiler();
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = null;
    await this.#writes;
  }

  #write(entry: Record<string, unknown>): void {
    const line = `${JSON.stringify({ at: new Date().toISOString(), sinceStartMs: Date.now() - this.#started, ...entry })}\n`;
    this.#writes = this.#writes
      .then(() => appendFile(this.#file, line, { encoding: "utf8", mode: 0o600 }))
      .catch(() => undefined);
  }
}
