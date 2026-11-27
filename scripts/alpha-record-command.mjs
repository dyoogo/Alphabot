import { spawn } from "node:child_process";
import { appendFileSync, createWriteStream, mkdirSync } from "node:fs";
import { join } from "node:path";

const [label, executable, ...args] = process.argv.slice(2);
if (!label || !/^[a-z0-9-]+$/u.test(label) || !executable) {
  throw new Error("Usage: node scripts/alpha-record-command.mjs label executable [...args]");
}
const root = join(process.cwd(), "docs", "audit");
mkdirSync(root, { recursive: true });
const log = createWriteStream(join(root, `${label}.log`));
const startedAt = new Date().toISOString();
const started = performance.now();
const child = spawn(executable, args, {
  cwd: process.cwd(),
  env: { ...process.env, FORCE_COLOR: "0" },
  windowsHide: true,
  stdio: ["ignore", "pipe", "pipe"],
});
child.stdout.on("data", (data) => {
  log.write(data);
  process.stdout.write(data);
});
child.stderr.on("data", (data) => {
  log.write(data);
  process.stderr.write(data);
});
let failure = null;
child.on("error", (error) => {
  failure = error.message;
  log.write(`${failure}\n`);
});
child.on("close", (exitCode, signal) => {
  const result = {
    label,
    executable,
    args,
    startedAt,
    endedAt: new Date().toISOString(),
    durationMs: Math.round(performance.now() - started),
    exitCode,
    signal,
    error: failure,
  };
  log.end();
  appendFileSync(join(root, "commands.jsonl"), `${JSON.stringify(result)}\n`);
  console.log(JSON.stringify(result));
  process.exitCode = exitCode ?? 1;
});
