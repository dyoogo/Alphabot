// @vitest-environment node

import { describe, expect, it } from "vitest";
import { JsonLineDecoder } from "./jsonl";

describe("JsonLineDecoder", () => {
  it("decodes fragmented and coalesced JSONL messages", () => {
    const decoder = new JsonLineDecoder();

    expect(decoder.push('{"id":1,"res')).toEqual([]);
    expect(
      decoder.push('ult":{"ok":true}}\n{"method":"turn/started","params":{"id":"t1"}}\n'),
    ).toEqual([
      { id: 1, result: { ok: true } },
      { method: "turn/started", params: { id: "t1" } },
    ]);
  });

  it("preserves a split multibyte character", () => {
    const decoder = new JsonLineDecoder();
    const payload = Buffer.from('{"method":"message","params":{"text":"cześć"}}\n');
    const splitAt = payload.indexOf(Buffer.from("ś")) + 1;

    expect(decoder.push(payload.subarray(0, splitAt))).toEqual([]);
    expect(decoder.push(payload.subarray(splitAt))).toEqual([
      { method: "message", params: { text: "cześć" } },
    ]);
  });

  it("decodes a very large message in small chunks in linear time", () => {
    // A long conversation history arrives as one multi-megabyte line in thousands of chunks.
    const text = "x".repeat(12 * 1024 * 1024);
    const payload = Buffer.from(`${JSON.stringify({ id: 7, result: { text } })}\n`);
    const decoder = new JsonLineDecoder();
    const started = performance.now();
    const messages = [];
    // Windows pipes deliver small chunks; 8 KB reproduces the startup freeze.
    for (let offset = 0; offset < payload.length; offset += 8 * 1024) {
      messages.push(...decoder.push(payload.subarray(offset, offset + 8 * 1024)));
    }
    const elapsed = performance.now() - started;
    expect(messages).toHaveLength(1);
    expect((messages[0] as { result: { text: string } }).result.text.length).toBe(text.length);
    // Measured: the old quadratic decoder took ~2.9 s here; the linear one takes ~35 ms.
    expect(elapsed).toBeLessThan(1_000);
  });

  it("keeps several lines and a split tail across chunks", () => {
    const decoder = new JsonLineDecoder();
    expect(decoder.push('{"id":1,"result":1}\n{"id":2,')).toEqual([{ id: 1, result: 1 }]);
    expect(decoder.push('"result"')).toEqual([]);
    expect(decoder.push(':2}\n\n{"id":3,"result":3}')).toEqual([{ id: 2, result: 2 }]);
    expect(decoder.end()).toEqual([{ id: 3, result: 3 }]);
  });

  it("rejects malformed lines", () => {
    const decoder = new JsonLineDecoder();
    expect(() => decoder.push("not-json\n")).toThrow("Invalid JSONL");
  });
});
