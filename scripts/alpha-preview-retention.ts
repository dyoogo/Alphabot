/**
 * Preview retention for Windows side-by-side installs.
 *
 *   bun scripts/alpha-preview-retention.ts                 # dry run: prints the plan, deletes nothing
 *   bun scripts/alpha-preview-retention.ts --apply --confirm=<N>
 *
 * --apply deletes exactly the planned candidates and only when <N> equals their count, so a plan
 * that changed since it was reviewed is refused. Shortcut targets and running processes are read
 * live from Windows; user data (%APPDATA%\Alpha Studio AI) is outside the preview root and never
 * touched.
 */
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import {
  applyRetention,
  installOf,
  listInstalls,
  planRetention,
} from "../src/backend/preview-retention";

if (process.platform !== "win32") {
  console.error("Preview retention is only implemented for Windows installs.");
  process.exit(2);
}

const root =
  process.argv.find((arg) => arg.startsWith("--root="))?.slice("--root=".length) ??
  join(process.env.LOCALAPPDATA ?? "", "AlphaStudioAI", "Preview");
const apply = process.argv.includes("--apply");
const confirm = Number(process.argv.find((arg) => arg.startsWith("--confirm="))?.split("=")[1]);

function powershell(script: string): string {
  return execFileSync(
    join(
      process.env.SystemRoot ?? "C:\\Windows",
      "System32",
      "WindowsPowerShell",
      "v1.0",
      "powershell.exe",
    ),
    ["-NoProfile", "-NonInteractive", "-Command", script],
    { encoding: "utf8", windowsHide: true },
  );
}

function live() {
  const shortcuts = powershell(
    // Each element is parenthesized: in PowerShell the comma binds tighter than "+".
    "$s=New-Object -ComObject WScript.Shell; foreach($l in @(([Environment]::GetFolderPath('Desktop')+'\\Alpha Studio AI.lnk'), ($env:APPDATA+'\\Microsoft\\Windows\\Start Menu\\Programs\\Alpha Studio AI.lnk'))){ if(Test-Path -LiteralPath $l){ $s.CreateShortcut($l).TargetPath } }",
  )
    .split(/\r?\n/)
    .filter(Boolean);
  const processes = powershell(
    "Get-Process | Where-Object { $_.Path } | ForEach-Object { $_.Path }",
  )
    .split(/\r?\n/)
    .filter(Boolean);
  const names = (paths: string[]) => [
    ...new Set(paths.map((path) => installOf(root, path)).filter((name): name is string => !!name)),
  ];
  return { active: names(shortcuts), running: names(processes), shortcuts };
}

const gb = (bytes: number) => `${(bytes / 1024 ** 3).toFixed(2)} GB`;
const state = live();
const { installs, skipped } = await listInstalls(root);
const plan = planRetention(root, installs, state);

console.log(`Preview root: ${root}`);
console.log(`Shortcut targets: ${state.shortcuts.join(" | ") || "(none)"}`);
console.log(`Running installs: ${state.running.join(", ") || "(none)"}`);
for (const decision of plan.decisions)
  console.log(
    `  ${decision.action.toUpperCase().padEnd(6)} ${decision.name.padEnd(48)} ${gb(decision.bytes).padStart(9)}  ${decision.reason}`,
  );
for (const item of skipped) console.log(`  SKIP   ${item}`);
for (const duplicate of plan.duplicates)
  console.log(
    `  DUPLICATE ${duplicate.file} (${gb(duplicate.bytes)}) in ${duplicate.installs.join(", ")}`,
  );
for (const warning of plan.warnings) console.log(`  WARNING ${warning}`);
const candidates = plan.decisions.filter((d) => d.action === "remove");
console.log(
  `Keep ${gb(plan.keepBytes)}; removable ${gb(plan.removeBytes)} in ${candidates.length} install(s).`,
);

if (!apply) {
  console.log(
    candidates.length
      ? `Dry run only. To delete: --apply --confirm=${candidates.length}`
      : "Dry run only. Nothing to remove.",
  );
  process.exit(0);
}
if (confirm !== candidates.length) {
  console.error(
    `Refused: --confirm must equal the current number of candidates (${candidates.length}).`,
  );
  process.exit(3);
}
const result = await applyRetention(plan, live());
console.log(`Removed: ${result.removed.join(", ") || "(none)"}`);
for (const refusal of result.refused) console.log(`Refused ${refusal.name}: ${refusal.reason}`);
process.exit(result.refused.length ? 1 : 0);
