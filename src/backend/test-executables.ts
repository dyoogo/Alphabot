import { chmod, writeFile } from "node:fs/promises";

// Offline test fixture only: Windows cannot execute a POSIX shebang directly.
export async function testNodeExecutable(path: string): Promise<string> {
  if (process.platform !== "win32") return path;
  const wrapper = `${path}.cmd`;
  await writeFile(wrapper, `@echo off\r\n"${process.execPath}" "${path}" %*\r\n`);
  return wrapper;
}

export async function writeTestClaude(path: string): Promise<string> {
  await writeFile(
    path,
    `#!/usr/bin/env node
if (process.argv.includes("--version")) console.log("2.1.231 (Claude Code)");
else if (process.argv.includes("auth")) process.stdout.write(JSON.stringify({
  loggedIn: true, email: "claude@example.com", subscriptionType: "max"
}));
`,
  );
  await chmod(path, 0o755);
  return testNodeExecutable(path);
}
