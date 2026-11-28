/**
 * Alpha Model Router task categories.
 *
 * A category maps to the existing routing inputs (complexity → position in the user's model order
 * and desired effort) plus guidance sent with the task. It never invents model quality or price:
 * the user's explicit model order stays the only ranking. "deterministic" tasks are not routed to
 * any model at all. "readOnly" is an instruction to the agent, not an OS-level restriction.
 */
import type { WorkComplexity } from "./ipc";

export const TASK_CATEGORIES = [
  "deterministic",
  "trivial",
  "standard",
  "complex",
  "research",
  "critical",
  "review",
] as const;
export type TaskCategory = (typeof TASK_CATEGORIES)[number];

export interface CategoryProfile {
  complexity: WorkComplexity;
  /** False for work that conventional tools/routines must do without inference. */
  usesModel: boolean;
  /** Lowest effort requested when the selected model supports it. */
  minEffort?: "medium" | "high";
  /** Guidance only: the agent is told not to modify files. */
  readOnly: boolean;
  guidance: string;
}

export const CATEGORY_PROFILES: Record<TaskCategory, CategoryProfile> = {
  deterministic: {
    complexity: "low",
    usesModel: false,
    readOnly: false,
    guidance: "Deterministic work: run an approved local routine. No model turn is needed.",
  },
  trivial: {
    complexity: "low",
    usesModel: true,
    readOnly: false,
    guidance: "Small, well-defined change. Keep reasoning and output short.",
  },
  standard: {
    complexity: "medium",
    usesModel: true,
    readOnly: false,
    guidance: "Normal implementation task. Run the relevant checks before reporting.",
  },
  complex: {
    complexity: "high",
    usesModel: true,
    readOnly: false,
    guidance: "Complex task. Plan first, change incrementally and verify each step.",
  },
  research: {
    complexity: "high",
    usesModel: true,
    readOnly: true,
    guidance:
      "Research only: do not modify files. Report findings with sources and separate facts from hypotheses.",
  },
  critical: {
    complexity: "high",
    usesModel: true,
    minEffort: "high",
    readOnly: false,
    guidance:
      "Critical change: verify carefully, report exact commands and exit codes; the reviewer must check every criterion.",
  },
  review: {
    complexity: "medium",
    usesModel: true,
    readOnly: true,
    guidance:
      "Independent review only: do not modify files. Report findings with file and line evidence.",
  },
};

export const CATEGORY_LABELS: Record<TaskCategory, string> = {
  deterministic: "Deterministic (no model)",
  trivial: "Trivial",
  standard: "Standard",
  complex: "Complex",
  research: "Research (read-only)",
  critical: "Critical",
  review: "Review (read-only)",
};

export function isTaskCategory(value: unknown): value is TaskCategory {
  return typeof value === "string" && (TASK_CATEGORIES as readonly string[]).includes(value);
}
