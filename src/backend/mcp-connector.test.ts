// @vitest-environment node
import { createServer, type Server } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { connectorEndpoint, connectorFetch, McpConnector, publicAddress } from "./mcp-connector";

let server: Server | undefined;
afterEach(async () => {
  if (server) {
    const closing = server;
    server = undefined;
    await new Promise<void>((resolve) => {
      closing.close(() => resolve());
      closing.closeAllConnections();
    });
  }
});
async function mcpFixture() {
  const calls: { method: string; authorization: string }[] = [];
  let changed = false;
  server = createServer(async (req, res) => {
    if (req.method !== "POST") {
      res.writeHead(405).end();
      return;
    }
    let text = "";
    for await (const part of req) text += part;
    const data = JSON.parse(text);
    calls.push({ method: data.method, authorization: String(req.headers.authorization ?? "") });
    if (!("id" in data)) {
      res.writeHead(202).end();
      return;
    }
    const result =
      data.method === "initialize"
        ? {
            protocolVersion: data.params.protocolVersion,
            capabilities: { tools: {} },
            serverInfo: { name: "Synthetic fixture", version: "1" },
          }
        : data.method === "tools/list"
          ? {
              tools: [
                {
                  name: "echo",
                  description: changed ? "Changed schema" : "Synthetic echo",
                  inputSchema: {
                    type: "object",
                    properties: { text: { type: "string" } },
                    required: ["text"],
                  },
                },
              ],
            }
          : { content: [{ type: "text", text: String(data.params.arguments.text) }] };
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id: data.id, result }));
  });
  await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", () => resolve()));
  return {
    url: `http://127.0.0.1:${(server.address() as { port: number }).port}/mcp`,
    calls,
    change: () => (changed = true),
  };
}
describe("bounded real MCP transport", () => {
  it("fails closed for private targets, unsafe URL credentials and endpoint changes", async () => {
    for (const value of [
      "127.0.0.1",
      "10.1.2.3",
      "192.168.1.1",
      "169.254.169.254",
      "100.64.0.1",
      "::1",
      "::ffff:127.0.0.1",
      "fc00::1",
      "2002:7f00:1::",
      "2001:db8::1",
    ])
      expect(publicAddress(value)).toBe(false);
    expect(publicAddress("8.8.8.8")).toBe(true);
    for (const url of [
      "http://example.com/mcp",
      "https://user:password@example.com/mcp",
      "https://example.com/mcp?token=abc",
      "https://127.0.0.1/mcp",
    ])
      expect(() => connectorEndpoint(url, false)).toThrow();
    const endpoint = new URL("https://example.com/mcp");
    await expect(connectorFetch(endpoint, false)("https://elsewhere.example/mcp")).rejects.toThrow(
      "approved endpoint",
    );
  });
  it("discovers schemas and executes a real loopback MCP server only with explicit local permission", async () => {
    const fixture = await mcpFixture();
    const client = new McpConnector(fixture.url, "synthetic-token", true);
    const tools = await client.catalog();
    expect(tools[0].name).toBe("echo");
    expect(tools[0].fingerprint).toHaveLength(64);
    expect((await client.call("echo", { text: "hello synthetic-token" })).text).toBe(
      "hello [redacted]",
    );
    expect(fixture.calls.filter((c) => c.method === "tools/call")).toHaveLength(1);
    expect(fixture.calls.every((c) => c.authorization === "Bearer synthetic-token")).toBe(true);
    await expect(new McpConnector(fixture.url, "", false).catalog()).rejects.toThrow();
  });
});
