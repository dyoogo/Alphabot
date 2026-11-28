import { readFile, writeFile } from "node:fs/promises";
import { isRecord } from "./protocol";
import type { ExecutionLimits } from "./security-policy";

/**
 * Enforces execution budgets: turns per agent per hour/day, concurrent turns, agent-to-agent
 * message rate and token totals when the provider reports them. Counters survive restarts so
 * reopening the app does not reset a budget.
 */

const HOUR = 60 * 60 * 1_000;
const DAY = 24 * HOUR;

interface Ledger {
  version: 1;
  turns: Record<string, number[]>;
  agentMessages: Record<string, number[]>;
  tokens: Record<string, { total: number; updatedAt: string }>;
}

export type BudgetCheck =
  | { ok: true }
  | { ok: false; reason: string; retryable: boolean; limit: keyof ExecutionLimits | ProjectLimit };

type ProjectLimit = "projectTurnsPerHour" | "projectTurnsPerDay";

/** Turns of all agents in one project share this ledger key. */
const projectKey = (projectId: string) => `project:${projectId}`;

export class ExecutionGovernor {
  /** null keeps counters in memory only (tests and services without a data folder). */
  readonly #path: string | null;
  readonly #limits: ExecutionLimits;
  readonly #now: () => number;
  readonly #active = new Map<string, string>();
  #ledger: Ledger = { version: 1, turns: {}, agentMessages: {}, tokens: {} };
  #writes: Promise<void> = Promise.resolve();

  constructor(path: string | null, limits: ExecutionLimits, now: () => number = Date.now) {
    this.#path = path;
    this.#limits = limits;
    this.#now = now;
  }

  get limits(): ExecutionLimits {
    return { ...this.#limits };
  }

  async initialize(): Promise<void> {
    if (!this.#path) return;
    try {
      const parsed: unknown = JSON.parse(await readFile(this.#path, "utf8"));
      if (isRecord(parsed) && parsed.version === 1) {
        this.#ledger = {
          version: 1,
          turns: timestampMap(parsed.turns),
          agentMessages: timestampMap(parsed.agentMessages),
          tokens: isRecord(parsed.tokens) ? (parsed.tokens as Ledger["tokens"]) : {},
        };
      }
    } catch (error) {
      const missing = error instanceof Error && "code" in error && error.code === "ENOENT";
      if (!missing && !(error instanceof SyntaxError)) throw error;
    }
    this.#prune();
  }

  canStartTurn(
    botId: string,
    project?: { id: string; turnsPerHour: number; turnsPerDay: number } | null,
  ): BudgetCheck {
    if (this.#active.size >= this.#limits.maxConcurrentTurns) {
      return {
        ok: false,
        retryable: true,
        limit: "maxConcurrentTurns",
        reason: `${this.#limits.maxConcurrentTurns} turns are already running; waiting for one to finish.`,
      };
    }
    const turns = this.#recent(this.#ledger.turns[botId], DAY);
    if (this.#count(turns, HOUR) >= this.#limits.maxTurnsPerHour) {
      return {
        ok: false,
        retryable: false,
        limit: "maxTurnsPerHour",
        reason: `Hourly limit reached (${this.#limits.maxTurnsPerHour} turns). The queue was paused for your decision.`,
      };
    }
    if (turns.length >= this.#limits.maxTurnsPerDay) {
      return {
        ok: false,
        retryable: false,
        limit: "maxTurnsPerDay",
        reason: `Daily limit reached (${this.#limits.maxTurnsPerDay} turns). The queue was paused for your decision.`,
      };
    }
    if (project) {
      const projectTurns = this.#recent(this.#ledger.turns[projectKey(project.id)], DAY);
      if (this.#count(projectTurns, HOUR) >= project.turnsPerHour) {
        return {
          ok: false,
          retryable: false,
          limit: "projectTurnsPerHour",
          reason: `The project's hourly budget is spent (${project.turnsPerHour} turns). The queue was paused for your decision.`,
        };
      }
      if (projectTurns.length >= project.turnsPerDay) {
        return {
          ok: false,
          retryable: false,
          limit: "projectTurnsPerDay",
          reason: `The project's daily budget is spent (${project.turnsPerDay} turns). The queue was paused for your decision.`,
        };
      }
    }
    return { ok: true };
  }

  projectUsage(projectId: string): { turnsLastHour: number; turnsLastDay: number } {
    const turns = this.#ledger.turns[projectKey(projectId)];
    return { turnsLastHour: this.#count(turns, HOUR), turnsLastDay: this.#count(turns, DAY) };
  }

  /** Reserves a concurrency slot before turn/start; the key is replaced by the turn id later. */
  turnStarting(botId: string, key: string, projectId?: string | null): void {
    this.#active.set(key, botId);
    const now = this.#now();
    for (const ledgerKey of projectId ? [botId, projectKey(projectId)] : [botId]) {
      const list = this.#ledger.turns[ledgerKey] ?? [];
      list.push(now);
      this.#ledger.turns[ledgerKey] = list;
    }
    this.#persist();
  }

  rekey(oldKey: string, newKey: string): void {
    const botId = this.#active.get(oldKey);
    if (!botId) return;
    this.#active.delete(oldKey);
    this.#active.set(newKey, botId);
  }

  turnFinished(key: string): void {
    this.#active.delete(key);
  }

  get activeTurns(): number {
    return this.#active.size;
  }

  canSendAgentMessage(botId: string): BudgetCheck {
    if (
      this.#count(this.#ledger.agentMessages[botId], HOUR) >= this.#limits.maxAgentMessagesPerHour
    ) {
      return {
        ok: false,
        retryable: false,
        limit: "maxAgentMessagesPerHour",
        reason: `This agent reached ${this.#limits.maxAgentMessagesPerHour} teammate messages in the last hour.`,
      };
    }
    return { ok: true };
  }

  agentMessageSent(botId: string): void {
    const list = this.#ledger.agentMessages[botId] ?? [];
    list.push(this.#now());
    this.#ledger.agentMessages[botId] = list;
    this.#persist();
  }

  recordTokens(botId: string, total: number): void {
    if (!Number.isFinite(total) || total < 0) return;
    this.#ledger.tokens[botId] = { total, updatedAt: new Date(this.#now()).toISOString() };
    this.#persist();
  }

  usage(botId: string) {
    const turns = this.#ledger.turns[botId];
    return {
      turnsLastHour: this.#count(turns, HOUR),
      turnsLastDay: this.#count(turns, DAY),
      agentMessagesLastHour: this.#count(this.#ledger.agentMessages[botId], HOUR),
      running: [...this.#active.values()].filter((id) => id === botId).length,
      lastReportedTokens: this.#ledger.tokens[botId] ?? null,
    };
  }

  async flush(): Promise<void> {
    await this.#writes;
  }

  #count(values: number[] | undefined, window: number): number {
    return this.#recent(values, window).length;
  }

  #recent(values: number[] | undefined, window: number): number[] {
    const since = this.#now() - window;
    return (values ?? []).filter((value) => value > since);
  }

  #prune(): void {
    for (const map of [this.#ledger.turns, this.#ledger.agentMessages]) {
      for (const [key, values] of Object.entries(map)) {
        const kept = this.#recent(values, DAY);
        if (kept.length) map[key] = kept;
        else delete map[key];
      }
    }
  }

  #persist(): void {
    this.#prune();
    const path = this.#path;
    if (!path) return;
    const text = `${JSON.stringify(this.#ledger)}\n`;
    this.#writes = this.#writes
      .then(() => writeFile(path, text, { encoding: "utf8", mode: 0o600 }))
      .catch((error) => console.error("Unable to persist the usage ledger:", error));
  }
}

function timestampMap(value: unknown): Record<string, number[]> {
  if (!isRecord(value)) return {};
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, list]) => Array.isArray(list))
      .map(([key, list]) => [
        key,
        (list as unknown[]).filter((item): item is number => typeof item === "number"),
      ]),
  );
}
