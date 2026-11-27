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
else {
  const readline = require("node:readline");
  const models = [
    { value: "default", resolvedModel: "claude-opus-5", displayName: "Claude Opus 5", description: "Offline fixture", supportedEffortLevels: ["low", "medium", "high", "xhigh", "max"] },
    { value: "claude-fable-5", displayName: "Claude Fable 5", description: "Offline fixture", supportedEffortLevels: ["low", "medium", "high"] },
    { value: "claude-sonnet-5", displayName: "Claude Sonnet 5", description: "Offline fixture", supportedEffortLevels: ["low", "medium", "high"] },
  ];
  readline.createInterface({ input: process.stdin }).on("line", (line) => {
    const request = JSON.parse(line);
    if (request.type === "control_request") {
      process.stdout.write(JSON.stringify({ type: "control_response", response: {
        subtype: "success", request_id: request.request_id,
        response: request.request.subtype === "initialize" ? { models, commands: [], agents: [] } : {},
      } }) + String.fromCharCode(10));
    }
  });
}
`,
  );
  await chmod(path, 0o755);
  return testNodeExecutable(path);
}
