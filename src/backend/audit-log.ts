import { createHash } from "node:crypto";
import { appendFile, mkdir, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * Append-only, hash-chained audit log (one JSONL file per month). Each entry stores the hash of
 * the previous one, so edits or deletions are detected by verify(). Message contents are not
 * copied here: only metadata, sizes and SHA-256 digests, so client data stays in the chats.
 */

export type AuditEventType =
  | "app.started"
  | "policy.loaded"
  | "policy.updated"
  | "project.created"
  | "project.deleted"
  | "project.updated"
  | "agent.created"
  | "agent.hired"
  | "agent.updated"
  | "agent.deleted"
  | "message.queued"
  | "queue.batched"
  | "message.edited"
  | "message.deleted"
  | "turn.started"
  | "turn.completed"
  | "turn.timeout"
  | "tool.used"
  | "approval.requested"
  | "approval.decided"
  | "command.executed"
  | "file.changed"
  | "budget.blocked"
  | "mcp.call";

export interface AuditEntry {
  seq: number;
  at: string;
  type: AuditEventType;
  botId?: string;
  threadId?: string;
  turnId?: string;
  data: Record<string, unknown>;
  prevHash: string;
  hash: string;
}

const GENESIS = "0".repeat(64);

export class AuditLog {
  readonly #dir: string;
  readonly #now: () => Date;
  #seq = 0;
  #lastHash = GENESIS;
  #writes: Promise<void> = Promise.resolve();
  #recent: AuditEntry[] = [];

  constructor(dir: string, now: () => Date = () => new Date()) {
    this.#dir = dir;
    this.#now = now;
  }

  async initialize(): Promise<void> {
    await mkdir(this.#dir, { recursive: true, mode: 0o700 });
    const entries = await this.#readAll();
    const last = entries.at(-1);
    if (last) {
      this.#seq = last.seq;
      this.#lastHash = last.hash;
    }
    this.#recent = entries.slice(-2_000);
  }

  /** Queues an entry; writes are serialized so the chain order matches seq order. */
  record(
    type: AuditEventType,
    data: Record<string, unknown>,
    context: { botId?: string; threadId?: string; turnId?: string } = {},
  ): void {
    const at = this.#now();
    const body = {
      seq: ++this.#seq,
      at: at.toISOString(),
      type,
      ...(context.botId ? { botId: context.botId } : {}),
      ...(context.threadId ? { threadId: context.threadId } : {}),
      ...(context.turnId ? { turnId: context.turnId } : {}),
      data,
      prevHash: this.#lastHash,
    };
    const entry: AuditEntry = { ...body, hash: hashEntry(body) };
    this.#lastHash = entry.hash;
    this.#recent.push(entry);
    if (this.#recent.length > 2_000) this.#recent.shift();
    const file = join(this.#dir, `audit-${at.toISOString().slice(0, 7)}.jsonl`);
    this.#writes = this.#writes
      .then(() => appendFile(file, `${JSON.stringify(entry)}\n`, { encoding: "utf8", mode: 0o600 }))
      .catch((error) => console.error("Unable to write the audit log:", error));
  }

  async flush(): Promise<void> {
    await this.#writes;
  }

  query(filter: { botId?: string; type?: string; limit?: number } = {}): AuditEntry[] {
    const limit = Math.min(Math.max(filter.limit ?? 50, 1), 500);
    return this.#recent
      .filter(
        (entry) =>
          (!filter.botId || entry.botId === filter.botId) &&
          (!filter.type || entry.type === filter.type),
      )
      .slice(-limit);
  }

  /** Recomputes the whole chain from disk. */
  async verify(): Promise<{ ok: boolean; entries: number; brokenAtSeq: number | null }> {
    await this.flush();
    const entries = await this.#readAll();
    let prev = GENESIS;
    for (const entry of entries) {
      const { hash, ...body } = entry;
      if (entry.prevHash !== prev || hashEntry(body) !== hash) {
        return { ok: false, entries: entries.length, brokenAtSeq: entry.seq };
      }
      prev = hash;
    }
    return { ok: true, entries: entries.length, brokenAtSeq: null };
  }

  async #readAll(): Promise<AuditEntry[]> {
    const files = (await readdir(this.#dir).catch(() => [] as string[]))
      .filter((name) => /^audit-\d{4}-\d{2}\.jsonl$/.test(name))
      .sort();
    const entries: AuditEntry[] = [];
    for (const name of files) {
      const text = await readFile(join(this.#dir, name), "utf8");
      for (const line of text.split("\n")) {
        if (!line.trim()) continue;
        try {
          entries.push(JSON.parse(line) as AuditEntry);
        } catch {
          // A truncated last line (crash during write) is reported by verify() as a break.
          entries.push({ seq: -1, at: "", type: "app.started", data: {}, prevHash: "", hash: "" });
        }
      }
    }
    return entries;
  }
}

export function digest(text: string): { sha256: string; length: number } {
  return { sha256: createHash("sha256").update(text).digest("hex"), length: text.length };
}

function hashEntry(body: Omit<AuditEntry, "hash">): string {
  return createHash("sha256").update(JSON.stringify(body)).digest("hex");
}
