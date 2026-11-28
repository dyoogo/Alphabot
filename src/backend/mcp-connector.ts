import { createHash } from "node:crypto";
import { lookup } from "node:dns/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest, type RequestOptions } from "node:https";
import { isIP } from "node:net";
import { Readable, Transform } from "node:stream";
import type { ConnectorTool } from "../shared/project-tools";

export function publicAddress(address: string): boolean {
  const value = address.toLowerCase();
  if (isIP(value) === 4) {
    const [a, b, c] = value.split(".").map(Number);
    return !(
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 198 && (b === 18 || b === 19)) ||
      (a === 192 && b === 0 && (c === 0 || c === 2)) ||
      (a === 192 && b === 88 && c === 99) ||
      (a === 198 && b === 51 && c === 100) ||
      (a === 203 && b === 0 && c === 113)
    );
  }
  if (isIP(value) === 6)
    return (
      /^[23]/.test(value) &&
      !value.startsWith("2001:db8:") &&
      !value.startsWith("2002:") &&
      !(value.startsWith("2001:") && Number.parseInt(value.split(":")[1] || "0", 16) <= 0x1ff) &&
      !value.startsWith("3fff:")
    );
  return false;
}
export function connectorEndpoint(value: string, allowLocal: boolean): URL {
  const url = new URL(value);
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const local = host === "127.0.0.1" || host === "::1";
  if (
    url.username ||
    url.password ||
    url.hash ||
    url.search ||
    url.href.length > 500 ||
    !(url.protocol === "https:" || (allowLocal && local && url.protocol === "http:")) ||
    (isIP(host) && !publicAddress(host) && !(allowLocal && local))
  )
    throw Error(
      "Use a public HTTPS MCP endpoint, or an explicitly approved loopback HTTP endpoint. Keep secrets out of URLs.",
    );
  return url;
}
/** Exact origin/path, pinned public DNS, bounded streaming and no redirects. */
export function connectorFetch(endpoint: URL, allowLocal: boolean) {
  return async (input: string | URL, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(String(input));
    if (
      url.origin !== endpoint.origin ||
      url.pathname !== endpoint.pathname ||
      url.search !== endpoint.search ||
      url.username ||
      url.password
    )
      throw Error("MCP request left its approved endpoint.");
    const host = url.hostname.replace(/^\[|\]$/g, "");
    const local = allowLocal && (host === "127.0.0.1" || host === "::1");
    const addresses = await lookup(host, { all: true });
    if (!addresses.length || addresses.some((item) => !publicAddress(item.address) && !local))
      throw Error("MCP endpoint resolved to a private or reserved address.");
    const chosen = addresses.find((item) => item.family === 4) ?? addresses[0];
    const body =
      init.body === undefined || init.body === null
        ? null
        : typeof init.body === "string"
          ? Buffer.from(init.body)
          : null;
    if ((init.body && !body) || (body && body.length > 128 * 1024))
      throw Error("MCP request body exceeds the supported limit.");
    const headers = Object.fromEntries(new Headers(init.headers));
    return new Promise<Response>((resolve, reject) => {
      const options: RequestOptions & { autoSelectFamily: boolean } = {
        method: init.method ?? "GET",
        headers,
        autoSelectFamily: false,
        lookup: (_hostname, _options, callback) => callback(null, chosen.address, chosen.family),
      };
      const request = (url.protocol === "https:" ? httpsRequest : httpRequest)(
        url,
        options,
        (response) => {
          const responseHeaders = new Headers();
          for (const [key, value] of Object.entries(response.headers))
            if (value !== undefined)
              responseHeaders.set(key, Array.isArray(value) ? value.join(", ") : value);
          let received = 0;
          const bounded = new Transform({
            transform(chunk, _encoding, done) {
              received += chunk.length;
              if (received > 1024 * 1024) done(Error("MCP response exceeded one MiB."));
              else done(null, chunk);
            },
          });
          response.pipe(bounded);
          response.on("error", (error) => bounded.destroy(error));
          bounded.on("error", () => request.destroy());
          const status = response.statusCode ?? 500;
          if (status < 200 || status > 599) {
            response.destroy();
            reject(Error("Invalid MCP HTTP response status."));
            return;
          }
          if ([202, 204, 205, 304].includes(status)) {
            response.resume();
            resolve(new Response(null, { status, headers: responseHeaders }));
            return;
          }
          resolve(
            new Response(Readable.toWeb(bounded) as ReadableStream<Uint8Array>, {
              status,
              headers: responseHeaders,
            }),
          );
        },
      );
      request.setTimeout(30000, () =>
        request.destroy(Error("MCP connection timed out. Execution outcome may be unknown.")),
      );
      request.on("error", reject);
      const abort = () => request.destroy(Error("MCP request cancelled."));
      if (init.signal?.aborted) {
        abort();
        return;
      }
      init.signal?.addEventListener("abort", abort, { once: true });
      request.on("close", () => init.signal?.removeEventListener("abort", abort));
      if (body) request.write(body);
      request.end();
    });
  };
}
export const toolFingerprint = (tool: {
  name: string;
  description?: string;
  inputSchema: unknown;
}) =>
  createHash("sha256")
    .update(
      JSON.stringify({
        name: tool.name,
        description: tool.description ?? "",
        inputSchema: tool.inputSchema,
      }),
    )
    .digest("hex");
export class McpConnector {
  constructor(
    readonly url: string,
    readonly token: string,
    readonly allowLocal: boolean,
  ) {}
  async #withClient<T>(
    run: (client: import("@modelcontextprotocol/sdk/client/index.js").Client) => Promise<T>,
    signal?: AbortSignal,
  ): Promise<T> {
    const endpoint = connectorEndpoint(this.url, this.allowLocal);
    const [{ Client }, { StreamableHTTPClientTransport }] = await Promise.all([
      import("@modelcontextprotocol/sdk/client/index.js"),
      import("@modelcontextprotocol/sdk/client/streamableHttp.js"),
    ]);
    const client = new Client({ name: "alpha-studio", version: "0.1.11" }, { capabilities: {} });
    const transport = new StreamableHTTPClientTransport(endpoint, {
      fetch: connectorFetch(endpoint, this.allowLocal),
      requestInit: { headers: this.token ? { Authorization: `Bearer ${this.token}` } : {} },
    });
    try {
      if (signal?.aborted) throw Error("Connector call cancelled.");
      await client.connect(transport, { timeout: 15000, signal });
      return await run(client);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw Error(this.token ? message.split(this.token).join("[redacted]") : message);
    } finally {
      await client.close();
    }
  }
  async catalog(signal?: AbortSignal): Promise<ConnectorTool[]> {
    return this.#withClient(async (client) => {
      const result = await client.listTools(undefined, { timeout: 15000, signal });
      if (result.nextCursor)
        throw Error("This connector has a paginated catalog. Use a smaller scoped MCP endpoint.");
      if (result.tools.length > 100) throw Error("Limit this MCP endpoint to at most100 tools.");
      return result.tools.map((tool) => ({
        name: tool.name,
        description: (tool.description ?? "").slice(0, 500),
        inputSchema: tool.inputSchema,
        fingerprint: toolFingerprint(tool),
      }));
    }, signal);
  }
  async call(name: string, args: Record<string, unknown>, signal?: AbortSignal) {
    return this.#withClient(async (client) => {
      const result = await client.callTool({ name, arguments: args }, undefined, {
        timeout: 30000,
        signal,
      });
      const text = Array.isArray(result.content)
        ? result.content
            .filter((item) => item.type === "text" && typeof item.text === "string")
            .map((item) => item.text)
            .join("\n")
        : "";
      const safe = this.token ? text.split(this.token).join("[redacted]") : text;
      return {
        isError: Boolean(result.isError),
        text: safe.slice(0, 4000),
        truncated: safe.length > 4000,
        nonTextOmitted: Array.isArray(result.content)
          ? result.content.filter((item) => item.type !== "text").length
          : 0,
      };
    }, signal);
  }
}
