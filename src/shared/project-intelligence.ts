/** Technical profile detected deterministically from a project's files (no model involved). */

export interface ProjectStackItem {
  id: string;
  name: string;
  /** Relative path of the file this was extracted from. */
  evidence: string;
  version?: string;
  detail?: string;
}

export interface ProjectCommandSuggestion {
  kind: "build" | "test" | "lint" | "run";
  /** Suggested command extracted from a manifest. Not authorized or executed by detection. */
  command: string;
  source: string;
}

export interface ProjectProfile {
  root: string;
  scannedAt: string;
  entriesScanned: number;
  truncated: boolean;
  languages: Array<{ name: string; files: number }>;
  stacks: ProjectStackItem[];
  commands: ProjectCommandSuggestion[];
  git: boolean;
  ci: string[];
  docs: string[];
  /** Relative paths of files that look sensitive. Their content is never read. */
  sensitive: string[];
  skippedDirectories: string[];
  warnings: string[];
}
