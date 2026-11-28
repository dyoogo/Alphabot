import { StringDecoder } from "node:string_decoder";
import { isRpcMessage, type RpcMessage } from "./protocol";

/**
 * Splits a newline-delimited JSON-RPC stream into messages.
 *
 * Linear in the stream size: each chunk is scanned once for newlines and the pieces of an
 * unfinished line are kept in a list until its newline arrives. (The previous version kept
 * one growing string and rescanned it from the start for every chunk, which made a single
 * multi-megabyte reply, such as a long conversation history, block the app for seconds.)
 */
export class JsonLineDecoder {
  readonly #decoder = new StringDecoder("utf8");
  #pending: string[] = [];

  push(chunk: Uint8Array | string): RpcMessage[] {
    const text = typeof chunk === "string" ? chunk : this.#decoder.write(Buffer.from(chunk));
    return this.#consume(text);
  }

  end(chunk?: Uint8Array | string): RpcMessage[] {
    let text = "";
    if (chunk) text += typeof chunk === "string" ? chunk : this.#decoder.write(Buffer.from(chunk));
    text += this.#decoder.end();
    const messages = this.#consume(text);
    const trailing = this.#pending.join("").trim();
    this.#pending = [];
    if (trailing) messages.push(this.#parseLine(trailing));
    return messages;
  }

  #consume(text: string): RpcMessage[] {
    const messages: RpcMessage[] = [];
    let start = 0;
    let newlineIndex = text.indexOf("\n");
    while (newlineIndex >= 0) {
      const piece = text.slice(start, newlineIndex);
      const line = (this.#pending.length ? this.#pending.join("") + piece : piece).trim();
      this.#pending = [];
      if (line) messages.push(this.#parseLine(line));
      start = newlineIndex + 1;
      newlineIndex = text.indexOf("\n", start);
    }
    if (start < text.length) this.#pending.push(text.slice(start));
    return messages;
  }

  #parseLine(line: string): RpcMessage {
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch (error) {
      throw new Error(`Invalid JSONL from Codex App Server: ${String(error)}`);
    }

    if (!isRpcMessage(parsed)) {
      throw new Error("Invalid JSON-RPC message from Codex App Server.");
    }

    return parsed;
  }
}
