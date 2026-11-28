/**
 * Alpha Update Manager — retention of side-by-side preview installations.
 *
 * Policy: keep the active installation (the one the shortcuts launch), any installation with a
 * running process, and the newest other installation as the rollback copy. Everything else under
 * the preview root is a removal candidate. Planning is read-only; removal happens only through
 * `applyRetention`, which re-validates every candidate immediately before deleting it.
 *
 * Only real directories that are direct children of the preview root are considered. Links and
 * junctions are never followed or deleted, and user data (agents, chats, credentials, memory,
 * Android keys) lives outside the preview root, in the app's userData folder.
 */
import type { Dirent } from "node:fs";
import { lstat, readdir, realpath, rm } from "node:fs/promises";
import { basename, dirname, join, relative, resolve, sep } from "node:path";

export interface PreviewInstall {
  name: string;
  path: string;
  modifiedMs: number;
  bytes: number;
  files: number;
  /** Relative path → size, for files large enough to matter for duplication. */
  largeFiles: Record<string, number>;
}

export interface RetentionDecision {
  name: string;
  path: string;
  bytes: number;
  action: "keep" | "remove";
  reason: string;
}

export interface RetentionPlan {
  root: string;
  decisions: RetentionDecision[];
  keepBytes: number;
  removeBytes: number;
  /** Large files present with the same relative path and size in more than one kept install. */
  duplicates: Array<{ file: string; bytes: number; installs: string[] }>;
  warnings: string[];
}

export const LARGE_FILE_BYTES = 50 * 1024 * 1024;
const STAGING_PREFIX = ".staging-";

function samePath(a: string, b: string) {
  const left = resolve(a);
  const right = resolve(b);
  return process.platform === "win32" ? left.toLowerCase() === right.toLowerCase() : left === right;
}

function inside(parent: string, child: string) {
  const rel = relative(resolve(parent), resolve(child));
  return rel !== "" && !rel.startsWith("..") && !rel.includes(`..${sep}`) && !rel.startsWith(sep);
}

/** Install folder that contains `exe`, if it is a direct child of `root`. */
export function installOf(root: string, exe: string): string | null {
  const folder = dirname(resolve(exe));
  return samePath(dirname(folder), root) ? basename(folder) : null;
}

async function measure(path: string, largeFiles: Record<string, number>, base = path) {
  let bytes = 0;
  let files = 0;
  let entries: Dirent[];
  try {
    entries = await readdir(path, { withFileTypes: true });
  } catch {
    return { bytes, files };
  }
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue;
    const full = join(path, entry.name);
    if (entry.isDirectory()) {
      const inner = await measure(full, largeFiles, base);
      bytes += inner.bytes;
      files += inner.files;
    } else if (entry.isFile()) {
      const info = await lstat(full);
      bytes += info.size;
      files++;
      if (info.size >= LARGE_FILE_BYTES)
        largeFiles[relative(base, full).split(sep).join("/")] = info.size;
    }
  }
  return { bytes, files };
}

/** Lists installation folders (real directories directly under `root`). */
export async function listInstalls(root: string): Promise<{
  installs: PreviewInstall[];
  skipped: string[];
}> {
  const installs: PreviewInstall[] = [];
  const skipped: string[] = [];
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const path = join(root, entry.name);
    if (entry.isSymbolicLink() || !entry.isDirectory()) {
      skipped.push(`${entry.name} (not a real directory)`);
      continue;
    }
    if (entry.name.startsWith(STAGING_PREFIX)) {
      skipped.push(`${entry.name} (staging)`);
      continue;
    }
    const info = await lstat(path);
    const largeFiles: Record<string, number> = {};
    const size = await measure(path, largeFiles);
    installs.push({ name: entry.name, path, modifiedMs: info.mtimeMs, ...size, largeFiles });
  }
  return { installs, skipped };
}

/** Pure retention decision. `active` and `running` are install folder names. */
export function planRetention(
  root: string,
  installs: PreviewInstall[],
  options: { active: string[]; running: string[]; rollbackCopies?: number },
): RetentionPlan {
  const rollbackCopies = Math.max(0, options.rollbackCopies ?? 1);
  const warnings: string[] = [];
  const has = (list: string[], name: string) =>
    list.some((item) =>
      process.platform === "win32" ? item.toLowerCase() === name.toLowerCase() : item === name,
    );
  if (!options.active.length)
    warnings.push(
      "No shortcut points to an install here. Nothing is removed without an active install.",
    );
  const newestFirst = [...installs].sort(
    (a, b) => b.modifiedMs - a.modifiedMs || a.name.localeCompare(b.name),
  );
  let rollbacks = 0;
  const decisions = newestFirst.map((install): RetentionDecision => {
    const base = { name: install.name, path: install.path, bytes: install.bytes };
    if (has(options.active, install.name))
      return { ...base, action: "keep", reason: "Active: launched by the shortcuts." };
    if (has(options.running, install.name))
      return { ...base, action: "keep", reason: "A process from this install is running." };
    if (!options.active.length)
      return { ...base, action: "keep", reason: "Kept because no active install was identified." };
    if (rollbacks < rollbackCopies) {
      rollbacks++;
      return { ...base, action: "keep", reason: "Rollback copy: newest previous install." };
    }
    return { ...base, action: "remove", reason: "Older than the rollback copy and not running." };
  });
  const kept = new Set(decisions.filter((d) => d.action === "keep").map((d) => d.name));
  const byFile = new Map<string, { bytes: number; installs: string[] }>();
  for (const install of installs.filter((item) => kept.has(item.name))) {
    for (const [file, bytes] of Object.entries(install.largeFiles)) {
      const key = `${file}\0${bytes}`;
      const entry = byFile.get(key) ?? { bytes, installs: [] };
      entry.installs.push(install.name);
      byFile.set(key, entry);
    }
  }
  const duplicates = [...byFile]
    .filter(([, entry]) => entry.installs.length > 1)
    .map(([key, entry]) => ({
      file: key.split("\0")[0],
      bytes: entry.bytes,
      installs: [...entry.installs].sort(),
    }));
  return {
    root,
    decisions,
    keepBytes: decisions.filter((d) => d.action === "keep").reduce((sum, d) => sum + d.bytes, 0),
    removeBytes: decisions
      .filter((d) => d.action === "remove")
      .reduce((sum, d) => sum + d.bytes, 0),
    duplicates,
    warnings,
  };
}

/**
 * Deletes the plan's removal candidates. Each one is re-checked right before deletion: it must
 * still be a real directory directly under the root (after resolving links), must not have become
 * active or running, and must match the planned name. Returns what was removed and what was refused.
 */
export async function applyRetention(
  plan: RetentionPlan,
  current: { active: string[]; running: string[] },
): Promise<{ removed: string[]; refused: Array<{ name: string; reason: string }> }> {
  const removed: string[] = [];
  const refused: Array<{ name: string; reason: string }> = [];
  const root = await realpath(plan.root);
  for (const decision of plan.decisions.filter((d) => d.action === "remove")) {
    const lower = (s: string) => (process.platform === "win32" ? s.toLowerCase() : s);
    if (
      [...current.active, ...current.running].some((name) => lower(name) === lower(decision.name))
    ) {
      refused.push({ name: decision.name, reason: "Became active or running." });
      continue;
    }
    try {
      const info = await lstat(decision.path);
      if (info.isSymbolicLink() || !info.isDirectory()) throw new Error("Not a real directory.");
      const real = await realpath(decision.path);
      if (!inside(root, real) || !samePath(dirname(real), root) || basename(real) !== decision.name)
        throw new Error("Outside the preview root.");
      await rm(real, { recursive: true, force: false, maxRetries: 2 });
      removed.push(decision.name);
    } catch (error) {
      refused.push({
        name: decision.name,
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return { removed, refused };
}
