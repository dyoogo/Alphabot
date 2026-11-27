// Test harness only. Starts the real built main/preload/renderer with fixture paths.
// Seeds synthetic setup and a Claude agent. Does not authenticate or send inference requests.

import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { app } from "electron";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const fixtures = mkdtempSync(join(process.env.TEMP, "alpha-studio-team-"));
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
    join(evidence, "agent-team-runtime.json"),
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
  window.webContents.setBackgroundThrottling(false);
  window.webContents.on("render-process-gone", (_event, details) => errors.push(details));
  window.webContents.on("did-fail-load", (_event, code, description) =>
    errors.push({ code, description }),
  );
  window.webContents.once("did-finish-load", () => {
    void (async () => {
      await new Promise((resolve) => setTimeout(resolve, 2500));
      const state = await window.webContents.executeJavaScript(
        '(async () => {\n  const waitFor = async (test) => {\n    for (let count = 0; count < 150; count += 1) {\n      const result = test(); if (result) return result;\n      await new Promise((resolve) => setTimeout(resolve, 20));\n    }\n    throw new Error("Team creation UI timed out");\n  };\n  const openForm = async (template, provider) => {\n    document.querySelector(\'button[aria-label="New agent"]\').click();\n    const create = await waitFor(() => Array.from(document.querySelectorAll(\'[role="option"]\')).find((element) => element.textContent.includes("Create new agent")));\n    create.click();\n    const dialog = await waitFor(() => document.querySelector(\'[role="dialog"][aria-labelledby="alpha-create-title"]\'));\n    const selects = dialog.querySelectorAll("select");\n    selects[0].value = template; selects[0].dispatchEvent(new Event("change", { bubbles: true }));\n    selects[1].value = provider; selects[1].dispatchEvent(new Event("change", { bubbles: true }));\n    return dialog;\n  };\n  for (const entry of [{ template: "developer", provider: "codex" }, { template: "reviewer", provider: "claude" }]) {\n    const dialog = await openForm(entry.template, entry.provider);\n    dialog.querySelector(\'button[type="submit"]\').click();\n    await waitFor(() => !document.querySelector(\'[role="dialog"][aria-labelledby="alpha-create-title"]\'));\n  }\n  const bots = await window.openbot.agent.listBots();\n  const specialists = bots.filter((bot) => bot.id !== "fixture-claude");\n  const histories = await Promise.all(specialists.map((bot) => window.openbot.agent.readConversation(bot.id)));\n  await openForm("developer", "claude");\n  return {\n    title: document.title, text: document.body.innerText,\n    setup: await window.openbot.getSetupState(),\n    appInfo: await window.openbot.getAppInfo(), bots, histories,\n    nodeExposed: typeof window.require !== "undefined" || typeof window.process !== "undefined"\n  };\n})()',
      );
      state.persistedBots = JSON.parse(
        readFileSync(join(app.getPath("userData"), "bots.json"), "utf8"),
      ).bots;
      await new Promise((resolve) => setTimeout(resolve, 200));
      state.dialogPaint = await window.webContents.executeJavaScript(
        `(() => { const element = document.querySelector(".alpha-agent-dialog"); const box = element.getBoundingClientRect(); const style = getComputedStyle(element); return { x: box.x, y: box.y, width: box.width, height: box.height, display: style.display, visibility: style.visibility, opacity: style.opacity }; })()`,
      );
      const prefs = window.webContents.getLastWebPreferences();
      const image = await window.webContents.capturePage();
      writeFileSync(join(evidence, "agent-team.png"), image.toPNG());
      const passed =
        state.setup.completed === true &&
        state.bots.length === 3 &&
        !state.nodeExposed &&
        !state.text.includes("Load failed") &&
        state.text.includes("Criar agente") &&
        state.bots.some(
          (bot) => bot.name === "Alpha Developer" && !bot.model.startsWith("claude-"),
        ) &&
        state.bots.some(
          (bot) => bot.name === "Alpha Reviewer" && bot.model.startsWith("claude-"),
        ) &&
        state.persistedBots.length === 3 &&
        new Set(state.bots.map((bot) => bot.workspacePath)).size === 3 &&
        state.histories.length === 2 &&
        prefs.sandbox === true &&
        prefs.contextIsolation === true &&
        prefs.nodeIntegration === false &&
        errors.length === 0;
      finish(passed ? 0 : 1, {
        status: passed ? "PASSED" : "FAILED",
        scope:
          "Real renderer form + IPC created Codex Developer and Claude Reviewer with independent workspaces and persisted instructions; provider paths deliberately point to nonexistent fixture executables; no provider authentication or inference exercised",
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
