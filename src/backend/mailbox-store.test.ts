// @vitest-environment node

import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  rmdir,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MailboxStore } from "./mailbox-store";

let root: string;
let store: MailboxStore;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "openbot-mailbox-test-"));
  store = new MailboxStore(join(root, "user-data"), join(root, "Shared"));
  await store.initialize();
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("MailboxStore", () => {
  it("records notify-only replies without queueing a turn and reports reply batches", async () => {
    const sent = await store.enqueue({
      sender: { kind: "bot", botId: "chief" },
      recipientBotIds: ["a", "b", "c"],
      text: "Report status.",
    });
    const [a, b, c] = sent.deliveries;
    expect(store.replyBatch(sent.messageId)).toEqual({ pending: 3, notified: [], unfinished: [] });
    await store.markStarting(a.id);
    await store.markRunning(a.id, "turn-a");
    await store.markTerminal(a.id, "completed");
    const silent = await store.enqueue({
      sender: { kind: "bot", botId: "a" },
      recipientBotIds: ["chief"],
      text: "A is done.",
      replyToMessageId: sent.messageId,
      notifyOnly: true,
    });
    expect(store.listQueue("chief").deliveries).toEqual([
      expect.objectContaining({ id: silent.deliveries[0].id, status: "completed" }),
    ]);
    await store.cancel("b", b.id);
    expect(store.replyBatch(sent.messageId)).toEqual({
      pending: 1,
      notified: [{ botId: "a", text: "A is done." }],
      unfinished: [{ botId: "b", status: "cancelled" }],
    });
    await store.markStarting(c.id);
    await store.markRunning(c.id, "turn-c");
    await store.markTerminal(c.id, "failed", "synthetic failure");
    expect(store.replyBatch(sent.messageId)).toMatchObject({
      pending: 0,
      unfinished: [
        { botId: "b", status: "cancelled" },
        { botId: "c", status: "failed" },
      ],
    });
    // The notification flag survives a restart.
    const reopened = new MailboxStore(join(root, "user-data"), join(root, "Shared"));
    await reopened.initialize();
    expect(reopened.replyBatch(sent.messageId).notified).toEqual([
      { botId: "a", text: "A is done." },
    ]);
  });
  it("preserves external provenance through agent reply chains for hiring checks", async () => {
    const external = await store.enqueue({
      sender: { kind: "external", clientName: "Synthetic event" },
      recipientBotIds: ["chief"],
      text: "External payload",
    });
    const delegated = await store.enqueue({
      sender: { kind: "bot", botId: "chief" },
      recipientBotIds: ["worker"],
      text: "Work",
      replyToMessageId: external.messageId,
    });
    const reply = await store.enqueue({
      sender: { kind: "bot", botId: "worker" },
      recipientBotIds: ["chief"],
      text: "Result",
      replyToMessageId: delegated.messageId,
    });
    expect(store.chainHasExternal(reply.messageId)).toBe(true);
    const user = await store.enqueue({
      sender: { kind: "user" },
      recipientBotIds: ["chief"],
      text: "Trusted user request",
    });
    expect(store.chainHasExternal(user.messageId)).toBe(false);
  });
  it("deletes a queued user message from chat and FIFO, purges its local payload and persists tombstones", async () => {
    const first = await store.enqueue({
      sender: { kind: "user" },
      recipientBotIds: ["chief"],
      text: "delete this request",
    });
    const next = await store.enqueue({
      sender: { kind: "user" },
      recipientBotIds: ["chief"],
      text: "keep this request",
    });
    await store.deleteConversationMessage("chief", first.deliveries[0].id);
    expect(store.conversationMessages("chief").map((item) => item.text)).toEqual([
      "keep this request",
    ]);
    expect(store.listQueue("chief").deliveries.map((item) => item.id)).toEqual([
      next.deliveries[0].id,
    ]);
    expect(store.nextQueued("chief")?.delivery.id).toBe(next.deliveries[0].id);
    expect(store.nextQueued("chief")?.delivery.position).toBe(1);
    const raw = await readFile(join(root, "user-data", "mailbox.json"), "utf8");
    expect(raw).not.toContain("delete this request");
    const reopened = new MailboxStore(join(root, "user-data"), join(root, "Shared"));
    await reopened.initialize();
    expect(reopened.isMessageDeleted("chief", first.deliveries[0].id)).toBe(true);
    expect(reopened.listQueue("chief").deliveries).toHaveLength(1);
  });
  it("deleting an outgoing card cancels every unsent recipient while keeping delivered conversations", async () => {
    const sent = await store.enqueue({
      sender: { kind: "bot", botId: "chief" },
      recipientBotIds: ["a", "b"],
      text: "shared task",
      idempotencyKey: "thread:turn:call",
    });
    await store.markStarting(sent.deliveries[0].id);
    await store.markRunning(sent.deliveries[0].id, "turn-a");
    await store.markTerminal(sent.deliveries[0].id, "completed");
    await store.deleteConversationMessage("chief", "outbox-" + sent.messageId);
    expect(store.conversationMessages("chief")).toEqual([]);
    expect(store.conversationMessages("a")[0]?.text).toBe("shared task");
    expect(store.listQueue("b").deliveries).toEqual([]);
    expect(store.nextQueued("b")).toBeNull();
    const replay = await store.enqueue({
      sender: { kind: "bot", botId: "chief" },
      recipientBotIds: ["a", "b"],
      text: "shared task",
      idempotencyKey: "thread:turn:call",
    });
    expect(replay.messageId).toBe(sent.messageId);
    expect(store.nextQueued("b")).toBeNull();
  });
  it("deleting one incoming delivery does not delete another recipient or its sender", async () => {
    const sent = await store.enqueue({
      sender: { kind: "bot", botId: "chief" },
      recipientBotIds: ["a", "b"],
      text: "shared",
    });
    await store.deleteConversationMessage("a", sent.deliveries[0].id);
    expect(store.conversationMessages("a")).toEqual([]);
    expect(store.conversationMessages("chief")).toHaveLength(1);
    expect(store.nextQueued("b")).not.toBeNull();
    await store.markStarting(sent.deliveries[1].id);
    await expect(store.deleteConversationMessage("b", sent.deliveries[1].id)).rejects.toThrow(
      "Stop the active task",
    );
  });
  it("restores the message and queue when persisting deletion fails", async () => {
    const sent = await store.enqueue({
      sender: { kind: "user" },
      recipientBotIds: ["chief"],
      text: "keep on failure",
    });
    const file = join(root, "user-data", "mailbox.json");
    const backup = file + ".backup";
    await rename(file, backup);
    await mkdir(file);
    await expect(store.deleteConversationMessage("chief", sent.deliveries[0].id)).rejects.toThrow();
    expect(store.isMessageDeleted("chief", sent.deliveries[0].id)).toBe(false);
    expect(store.nextQueued("chief")?.delivery.text).toBe("keep on failure");
    await rmdir(file);
    await rename(backup, file);
  });
  it("keeps another agent's outgoing history when its recipient is deleted", async () => {
    const sent = await store.enqueue({
      sender: { kind: "bot", botId: "outside" },
      recipientBotIds: ["removed"],
      text: "foreign conversation",
    });
    await store.deleteBotData("removed");
    expect(store.conversationMessages("outside")[0]?.id).toBe("outbox-" + sent.messageId);
    expect(store.conversationMessages("outside")[0]?.text).toBe("foreign conversation");
  });

  it("copies attachments once and fans out independent FIFO deliveries", async () => {
    const original = join(root, "report.csv");
    await writeFile(original, "account,value\nAcme,42\n");
    const drafts = await store.prepareAttachments([original]);
    const receipt = await store.enqueue({
      sender: { kind: "user" },
      recipientBotIds: ["chief", "sales-outbound"],
      text: "Review this data",
      draftIds: drafts.map((draft) => draft.id),
    });
    await rm(original);

    expect(receipt.deliveries).toHaveLength(2);
    expect(receipt.deliveries.map((item) => item.position)).toEqual([1, 1]);
    const first = store.getDelivery(receipt.deliveries[0].id);
    const second = store.getDelivery(receipt.deliveries[1].id);
    expect(first?.delivery.attachments[0]?.id).toBe(second?.delivery.attachments[0]?.id);
    await expect(access(first?.managedAttachments[0]?.path ?? "missing")).resolves.toBeUndefined();
  });

  it("persists external MCP senders across restarts", async () => {
    const receipt = await store.enqueue({
      sender: { kind: "external", clientName: "synthetic-client/1.0" },
      recipientBotIds: ["chief"],
      text: "Synthetic external request",
    });
    const reopened = new MailboxStore(join(root, "user-data"), join(root, "Shared"));
    await reopened.initialize();
    const delivery = reopened.getDelivery(receipt.deliveries[0].id);
    expect(delivery?.delivery.sender).toEqual({
      kind: "external",
      clientName: "synthetic-client/1.0",
    });
    expect(reopened.listQueue("chief").deliveries).toHaveLength(1);
  });

  it("persists cancellation, pause state, and idempotent agent sends", async () => {
    const first = await store.enqueue({
      sender: { kind: "bot", botId: "chief" },
      recipientBotIds: ["sales-outbound"],
      text: "Prepare a report",
      idempotencyKey: "thread:turn:call",
    });
    const duplicate = await store.enqueue({
      sender: { kind: "bot", botId: "chief" },
      recipientBotIds: ["sales-outbound"],
      text: "Prepare a report",
      idempotencyKey: "thread:turn:call",
    });
    expect(duplicate).toEqual(first);

    await store.cancel("sales-outbound", first.deliveries[0].id);
    await store.setPaused("sales-outbound", true);
    const restored = new MailboxStore(join(root, "user-data"), join(root, "Shared"));
    await restored.initialize();
    expect(restored.listQueue("sales-outbound")).toMatchObject({
      paused: true,
      deliveries: [{ status: "cancelled" }],
    });
  });

  it("rolls back a failed enqueue without losing its attachment draft", async () => {
    const original = join(root, "retry.txt");
    const userData = join(root, "user-data");
    await writeFile(original, "retry me\n");
    const [draft] = await store.prepareAttachments([original]);

    const statePath = join(userData, "mailbox.json");
    const backupPath = join(userData, "mailbox.backup.json");
    await rename(statePath, backupPath);
    await mkdir(statePath);
    try {
      await expect(
        store.enqueue({
          sender: { kind: "user" },
          recipientBotIds: ["chief"],
          text: "",
          draftIds: [draft.id],
        }),
      ).rejects.toThrow();
    } finally {
      await rmdir(statePath);
      await rename(backupPath, statePath);
    }

    expect(store.listQueue("chief").deliveries).toEqual([]);
    await expect(
      store.enqueue({
        sender: { kind: "user" },
        recipientBotIds: ["chief"],
        text: "",
        draftIds: [draft.id],
      }),
    ).resolves.toMatchObject({ deliveries: [{ recipientBotId: "chief" }] });
  });

  it("fails closed instead of overwriting an unsupported mailbox state", async () => {
    const statePath = join(root, "user-data", "mailbox.json");
    const unsupported = '{"version":999,"messages":[{"important":true}]}\n';
    await writeFile(statePath, unsupported);

    const restored = new MailboxStore(join(root, "user-data"), join(root, "Shared"));
    await expect(restored.initialize()).rejects.toThrow("refusing to overwrite");
    await expect(readFile(statePath, "utf8")).resolves.toBe(unsupported);
  });

  it("persists reply metadata and one local reaction per conversation message", async () => {
    const receipt = await store.enqueue({
      sender: { kind: "user" },
      recipientBotIds: ["chief"],
      text: "Yes, continue",
      replyToMessageId: "assistant-1",
    });
    const deliveryId = receipt.deliveries[0].id;
    expect(store.conversationMessages("chief")[0]).toMatchObject({
      id: deliveryId,
      replyToMessageId: "assistant-1",
    });

    await store.setReaction("chief", "assistant-1", "❤️");
    const restored = new MailboxStore(join(root, "user-data"), join(root, "Shared"));
    await restored.initialize();
    expect(restored.reactionFor("chief", "assistant-1")).toBe("❤️");
    await restored.setReaction("chief", "assistant-1", null);
    expect(restored.reactionFor("chief", "assistant-1")).toBeNull();
  });

  it("tracks the initiating bot through a reply chain and detects explicit replies", async () => {
    const rootMessage = await store.enqueue({
      sender: { kind: "bot", botId: "researcher" },
      recipientBotIds: ["weather"],
      text: "Check tomorrow's weather.",
    });
    const weatherQuestion = await store.enqueue({
      sender: { kind: "bot", botId: "weather" },
      recipientBotIds: ["researcher"],
      text: "Which city?",
      replyToMessageId: rootMessage.messageId,
    });
    const locationReply = await store.enqueue({
      sender: { kind: "bot", botId: "researcher" },
      recipientBotIds: ["weather"],
      text: "Kraków.",
      replyToMessageId: weatherQuestion.messageId,
    });

    expect(store.chainOriginBotId(locationReply.messageId)).toBe("researcher");
    expect(store.hasReplyFrom("weather", locationReply.messageId)).toBe(false);
    await store.enqueue({
      sender: { kind: "bot", botId: "weather" },
      recipientBotIds: ["researcher"],
      text: "It will be sunny.",
      replyToMessageId: locationReply.messageId,
    });
    expect(store.hasReplyFrom("weather", locationReply.messageId)).toBe(true);
    await store.enqueue({
      sender: { kind: "bot", botId: "weather" },
      recipientBotIds: ["researcher"],
      text: "A second explicit update.",
      idempotencyKey: "thread-weather:turn-weather:call-1",
    });
    expect(store.hasBotMessageFromTurnTo("weather", "turn-weather", "researcher")).toBe(true);
    expect(store.hasBotMessageFromTurnTo("weather", "turn-weather", "other-agent")).toBe(false);
  });

  it("rejects directories and oversized recipient lists", async () => {
    const directory = join(root, "folder");
    await mkdir(directory);
    await expect(store.prepareAttachments([directory])).rejects.toThrow("regular files");
    await expect(
      store.enqueue({
        sender: { kind: "user" },
        recipientBotIds: Array.from({ length: 33 }, (_, index) => `bot-${index}`),
        text: "Too many",
      }),
    ).rejects.toThrow("32 recipients");
  });

  it("imports pathless image bytes and accepts an attachment-only user message", async () => {
    const [draft] = await store.prepareImportedAttachments(
      [],
      [
        {
          name: "clipboard.png",
          mimeType: "image/png",
          bytes: new Uint8Array([137, 80, 78, 71]),
        },
      ],
    );
    expect(draft).toMatchObject({
      kind: "image",
      mimeType: "image/png",
      previewKind: "image",
    });
    const receipt = await store.enqueue({
      sender: { kind: "user" },
      recipientBotIds: ["chief"],
      text: "",
      draftIds: [draft.id],
    });
    expect(store.getDelivery(receipt.deliveries[0].id)?.delivery).toMatchObject({
      text: "",
      attachments: [{ name: "clipboard.png" }],
    });
  });

  it("cleans unrecoverable attachment drafts when a new app session starts", async () => {
    const source = join(root, "abandoned.txt");
    await writeFile(source, "abandoned");
    const [draft] = await store.prepareAttachments([source]);
    expect(draft).toBeDefined();

    const restored = new MailboxStore(join(root, "user-data"), join(root, "Shared"));
    await restored.initialize();

    await expect(restored.resolveAttachment(draft.id)).resolves.toBeNull();
  });

  it("removes deleted bot deliveries while preserving messages visible to other bots", async () => {
    await store.enqueue({
      sender: { kind: "user" },
      recipientBotIds: ["chief"],
      text: "Private to Chief",
    });
    await store.enqueue({
      sender: { kind: "bot", botId: "chief" },
      recipientBotIds: ["sales-outbound"],
      text: "Keep this for Sales",
    });

    await store.deleteBotData("chief");

    expect(store.listQueue("chief").deliveries).toEqual([]);
    expect(store.conversationMessages("chief").map((message) => message.text)).not.toContain(
      "Private to Chief",
    );
    expect(store.conversationMessages("sales-outbound")).toEqual([
      expect.objectContaining({ text: "Keep this for Sales", senderBotId: "chief" }),
    ]);
  });

  it("rejects managed attachments replaced by symlinks outside the transfer root", async () => {
    const source = join(root, "inside.txt");
    const outside = join(root, "outside.txt");
    await writeFile(source, "original");
    await writeFile(outside, "secret");
    const [draft] = await store.prepareAttachments([source]);
    const receipt = await store.enqueue({
      sender: { kind: "user" },
      recipientBotIds: ["chief"],
      text: "Review",
      draftIds: [draft.id],
    });
    const attachment = store.getDelivery(receipt.deliveries[0].id)?.managedAttachments[0];
    expect(attachment).toBeDefined();
    if (!attachment) throw new Error("Test attachment was not created");
    await rm(attachment.path);
    if (process.platform === "win32") {
      const outsideDirectory = join(root, "outside-directory");
      await mkdir(outsideDirectory);
      await writeFile(join(outsideDirectory, "inside.txt"), "secret");
      await rmdir(dirname(attachment.path));
      await symlink(outsideDirectory, dirname(attachment.path), "junction");
    } else {
      await symlink(outside, attachment.path);
    }

    await expect(store.resolveAttachment(attachment?.id ?? "")).resolves.toBeNull();
    await expect(store.listExportAttachments()).resolves.toEqual([]);
  });

  it("keeps the persisted MIME type as the single source for attachment serving", async () => {
    const [draft] = await store.prepareImportedAttachments(
      [],
      [
        {
          name: "clipboard.bin",
          mimeType: "image/png",
          bytes: new Uint8Array([137, 80, 78, 71]),
        },
      ],
    );

    await expect(store.resolveAttachment(draft.id)).resolves.toMatchObject({
      mimeType: "image/png",
    });
  });

  it("reconstructs persistent outgoing and incoming exchanges with live delivery states", async () => {
    const receipt = await store.enqueue({
      sender: { kind: "bot", botId: "chief" },
      recipientBotIds: ["sales-outbound", "inbox-manager"],
      text: "Prepare your reports",
      replyToMessageId: "previous-message",
    });
    await store.markStarting(receipt.deliveries[0].id);
    await store.markRunning(receipt.deliveries[0].id, "turn-sales");

    const outgoing = store.conversationMessages("chief")[0];
    expect(outgoing).toMatchObject({
      id: `outbox-${receipt.messageId}`,
      exchange: {
        direction: "outgoing",
        recipientBotIds: ["sales-outbound", "inbox-manager"],
        replyToMessageId: "previous-message",
        deliveries: [{ status: "running" }, { status: "queued" }],
      },
    });
    expect(store.conversationMessages("sales-outbound")[0]).toMatchObject({
      author: "agent",
      senderBotId: "chief",
      exchange: { direction: "incoming" },
    });

    const restored = new MailboxStore(join(root, "user-data"), join(root, "Shared"));
    await restored.initialize();
    expect(restored.conversationMessages("chief")[0]?.exchange?.deliveries).toEqual(
      expect.arrayContaining([expect.objectContaining({ status: "running" })]),
    );
  });
});

describe("queued user message editing", () => {
  it("preserves identity, references and attachments, blocks starting during save and survives restart", async () => {
    const source = join(root, "draft-note.txt");
    await writeFile(source, "synthetic attachment");
    const drafts = await store.prepareAttachments([source]);
    const receipt = await store.enqueue({
      sender: { kind: "user" },
      recipientBotIds: ["chief"],
      text: "Original request",
      draftIds: drafts.map((item) => item.id),
      replyToMessageId: "parent-reference",
    });
    const id = receipt.deliveries[0].id;
    const before = store.getDelivery(id)?.delivery;
    const saving = store.editQueued("chief", id, " Revised request ", "Original request");
    expect(store.nextQueued("chief")).toBeNull();
    await expect(store.markStarting(id)).rejects.toThrow(/being edited/);
    await saving;
    const after = store.getDelivery(id)?.delivery;
    expect(after).toEqual({ ...before, text: "Revised request" });
    expect(store.nextQueued("chief")?.delivery.id).toBe(id);
    const reloaded = new MailboxStore(join(root, "user-data"), join(root, "Shared"));
    await reloaded.initialize();
    expect(reloaded.getDelivery(id)?.delivery).toEqual(after);
    expect(reloaded.conversationMessages("chief").find((item) => item.id === id)?.text).toBe(
      "Revised request",
    );
  });

  it("refuses wrong recipients, stale edits, running work, agent messages and multicast", async () => {
    const own = await store.enqueue({
      sender: { kind: "user" },
      recipientBotIds: ["chief"],
      text: "Original",
    });
    const id = own.deliveries[0].id;
    await expect(store.editQueued("other", id, "Change", "Original")).rejects.toThrow(/waiting/);
    await expect(store.editQueued("chief", id, "Change", "stale")).rejects.toThrow(/changed/);
    await expect(store.editQueued("chief", id, " ", "Original")).rejects.toThrow(/Write a message/);
    await store.markStarting(id);
    await expect(store.editQueued("chief", id, "Change", "Original")).rejects.toThrow(/waiting/);
    const agent = await store.enqueue({
      sender: { kind: "bot", botId: "worker" },
      recipientBotIds: ["chief"],
      text: "Agent result",
    });
    await expect(
      store.editQueued("chief", agent.deliveries[0].id, "Change", "Agent result"),
    ).rejects.toThrow(/your own/);
    const multicast = await store.enqueue({
      sender: { kind: "user" },
      recipientBotIds: ["chief", "worker"],
      text: "Shared",
    });
    await expect(
      store.editQueued("chief", multicast.deliveries[0].id, "Change", "Shared"),
    ).rejects.toThrow(/multiple recipients/);
    expect(store.getDelivery(id)?.delivery.text).toBe("Original");
  });

  it("restores the original text after a real atomic-write failure", async () => {
    const receipt = await store.enqueue({
      sender: { kind: "user" },
      recipientBotIds: ["chief"],
      text: "Original",
    });
    const id = receipt.deliveries[0].id;
    const statePath = join(root, "user-data", "mailbox.json");
    await rename(statePath, `${statePath}.backup`);
    await mkdir(statePath);
    await expect(store.editQueued("chief", id, "Revised", "Original")).rejects.toThrow();
    expect(store.nextQueued("chief")?.delivery.text).toBe("Original");
    await rmdir(statePath);
    await rename(`${statePath}.backup`, statePath);
    const reloaded = new MailboxStore(join(root, "user-data"), join(root, "Shared"));
    await reloaded.initialize();
    expect(reloaded.getDelivery(id)?.delivery.text).toBe("Original");
  });
});
