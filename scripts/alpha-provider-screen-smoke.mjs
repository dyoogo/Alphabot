// Test harness only. Starts the real built main/preload/renderer with fixture paths.
// Seeds synthetic setup and a Claude agent. Does not authenticate or send inference requests.

import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { app } from "electron";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const fixtures = mkdtempSync(join(process.env.TEMP, "alpha-studio-provider-screen-"));
const evidence = join(root, "docs", "audit");
for (const dir of [fixtures, evidence, join(fixtures, "appData"), join(fixtures, "home")])
  mkdirSync(dir, { recursive: true });
process.env.USERPROFILE = join(fixtures, "home");
process.env.APPDATA = join(fixtures, "appData");
process.env.CODEX_HOME = join(fixtures, ".codex");
process.env.CLAUDE_CONFIG_DIR = join(fixtures, ".claude");
process.env.OPENBOT_CODEX_PATH = join(fixtures, "unavailable-codex.exe");
process.env.OPENBOT_CLAUDE_PATH = join(fixtures, "unavailable-claude.exe");
app.setName("Alpha Studio AI");
const syntheticData = join(process.env.APPDATA, "OpenBot Dev");
mkdirSync(syntheticData, { recursive: true });
const syntheticBot = {
  id: "fixture-claude",
  name: "Claude test agent",
  role: "Offline provider regression",
  description: "Synthetic test data only",
  notifications: false,
  model: "claude-opus-5",
  reasoningEffort: "medium",
  avatarShape: "blob",
  avatarColor: "violet",
  threadId: null,
  workspacePath: join(fixtures, "home", "OpenBot", "Bots", "fixture-claude"),
  preview: "No messages yet",
  updatedAt: null,
};
writeFileSync(
  join(syntheticData, "bots.json"),
  JSON.stringify({ version: 1, examplesInitialized: true, bots: [syntheticBot] }),
);
writeFileSync(
  join(syntheticData, "openbot-setup-v2.json"),
  JSON.stringify({
    version: 2,
    preferredProvider: "claude",
    completedAt: new Date().toISOString(),
  }),
);
app.setPath("appData", process.env.APPDATA);
app.setPath("userData", join(fixtures, "userData"));
app.setPath("sessionData", join(fixtures, "sessionData"));
const requests = [];
const errors = [];
let finished = false;
function finish(code, result) {
  if (finished) return;
  finished = true;
  clearTimeout(timeout);
  writeFileSync(
    join(evidence, "provider-screen-runtime.json"),
    `${JSON.stringify({ ...result, requests, errors }, null, 2)}\n`,
  );
  console.log(JSON.stringify(result));
  app.exit(code);
}
const timeout = setTimeout(
  () => finish(1, { status: "FAILED", reason: "Original startup exceeded 45 seconds" }),
  45000,
);
app.on("session-created", (session) => {
  session.webRequest.onBeforeRequest(
    { urls: ["http://*/*", "https://*/*", "ws://*/*", "wss://*/*"] },
    (details, callback) => {
      requests.push({ url: details.url, method: details.method, blocked: true });
      callback({ cancel: true });
    },
  );
});
app.on("browser-window-created", (_event, window) => {
  window.webContents.on("render-process-gone", (_event, details) => errors.push(details));
  window.webContents.on("did-fail-load", (_event, code, description) =>
    errors.push({ code, description }),
  );
  window.webContents.once("did-finish-load", () => {
    void (async () => {
      await new Promise((resolve) => setTimeout(resolve, 2500));
      const state = await window.webContents.executeJavaScript(`(async () => ({
        title: document.title, text: document.body.innerText,
        setup: await window.openbot.getSetupState(),
        appInfo: await window.openbot.getAppInfo(),
        bots: await window.openbot.agent.listBots(),
        histories: await Promise.all(Array.from({length: 3}, () => window.openbot.agent.readConversation("fixture-claude"))),
        providerStatus: await window.openbot.agent.getStatus(),
        nodeExposed: typeof window.require !== 'undefined' || typeof window.process !== 'undefined'
      }))()`);
      const prefs = window.webContents.getLastWebPreferences();
      const image = await window.webContents.capturePage();
      writeFileSync(join(evidence, "provider-screen.png"), image.toPNG());
      const passed =
        state.setup.completed === true &&
        state.bots.length === 1 &&
        !state.nodeExposed &&
        !state.text.includes("Load failed") &&
        state.text.includes("Claude Code CLI was not found") &&
        state.histories.every((history) => history.botId === "fixture-claude") &&
        prefs.sandbox === true &&
        prefs.contextIsolation === true &&
        prefs.nodeIntegration === false &&
        errors.length === 0;
      finish(passed ? 0 : 1, {
        status: passed ? "PASSED" : "FAILED",
        scope:
          "Saved Claude agent with unavailable CLI: no history reconnect loop or repeated load errors; provider paths deliberately point to nonexistent fixture executables; no provider authentication or inference exercised",
        state,
        preferences: {
          sandbox: prefs.sandbox,
          contextIsolation: prefs.contextIsolation,
          nodeIntegration: prefs.nodeIntegration,
        },
        userData: app.getPath("userData"),
      });
    })().catch((error) => finish(1, { status: "FAILED", reason: error.stack }));
  });
});
await import(pathToFileURL(join(root, "out", "main", "index.js")).href).catch((error) =>
  finish(1, { status: "FAILED", reason: error.stack }),
);
