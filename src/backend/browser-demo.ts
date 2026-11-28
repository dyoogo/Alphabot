import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { BrowserDemonstration } from "../shared/project-tools";

const eventSchema = z
  .object({
    kind: z.enum(["click", "input", "scroll", "navigate"]),
    url: z.string().max(2000),
    target: z.string().max(400),
    label: z.string().max(100),
  })
  .strict();
export function demonstrationStep(value: unknown) {
  const input = eventSchema.parse(value);
  const url = new URL(input.url);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password)
    throw Error("Unsafe demonstration URL.");
  // Keep the origin only: paths, query strings and fragments may contain private values.
  return {
    ...input,
    url: url.origin,
    label: input.kind === "input" ? "Preencher manualmente (valor não gravado)" : input.label,
    at: new Date().toISOString(),
  };
}
export class BrowserDemoRecorder {
  #demo: BrowserDemonstration | null = null;
  #writes: Promise<unknown> = Promise.resolve();
  #stopping: Promise<BrowserDemonstration> | null = null;
  constructor(readonly persist: (demo: BrowserDemonstration) => Promise<void>) {}
  current() {
    return this.#demo ? structuredClone(this.#demo) : null;
  }
  async start(projectId: string, tabId: string, url: string) {
    if (this.#demo) throw Error("Stop the current demonstration first.");
    const demo: BrowserDemonstration = {
      id: `demo-${randomUUID()}`,
      projectId,
      tabId,
      status: "recording",
      steps: [demonstrationStep({ kind: "navigate", url, target: "", label: "Abrir página" })],
      skillId: null,
      at: new Date().toISOString(),
    };
    await this.persist(demo);
    this.#demo = demo;
    return this.current();
  }
  record(tabId: string, value: unknown) {
    if (!this.#demo || this.#demo.tabId !== tabId || this.#demo.status !== "recording") return;
    const step = demonstrationStep(value);
    this.#demo.steps.push(step);
    if (this.#demo.steps.length >= 100) this.#demo.status = "draft";
    const snapshot = structuredClone(this.#demo);
    this.#writes = this.#writes.catch(() => undefined).then(() => this.persist(snapshot));
    void this.#writes.catch(() => console.error("Unable to persist browser demonstration."));
  }
  async stop(projectId: string) {
    if (!this.#demo || this.#demo.projectId !== projectId)
      throw Error("No demonstration for this project.");
    if (this.#stopping) return this.#stopping;
    const demo = this.#demo;
    demo.status = "draft";
    const pending = (async () => {
      await this.#writes.catch(() => undefined);
      await this.persist(structuredClone(demo));
      if (this.#demo === demo) this.#demo = null;
      return structuredClone(demo);
    })().finally(() => {
      if (this.#stopping === pending) this.#stopping = null;
    });
    this.#stopping = pending;
    return pending;
  }
}
