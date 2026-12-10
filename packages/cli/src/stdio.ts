import { createInterface } from "node:readline";
import { ERR, type McpServer, errorResponse, handleMessage } from "../../../src/api/mcp";

/*
 * MCP over stdio: one JSON-RPC message per line on stdin, one reply per
 * line on stdout. Anything else the process prints goes to stderr so the
 * protocol stream stays clean.
 */
export function serveStdio(server: McpServer): Promise<void> {
  console.log = console.info = console.warn = console.debug = (...args: unknown[]) => process.stderr.write(`${args.map(String).join(" ")}\n`);
  const send = (msg: unknown) => process.stdout.write(`${JSON.stringify(msg)}\n`);
  const pending = new Map<string | number, AbortController>();
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });

  lines.on("line", (line) => {
    if (!line.trim()) return;
    let msg: unknown;
    try {
      msg = JSON.parse(line);
    } catch {
      send(errorResponse(null, ERR.parse, "Each line must be one JSON-RPC message."));
      return;
    }
    const m = msg as { id?: string | number; method?: string; params?: { requestId?: string | number } };
    if (m.method === "notifications/cancelled" && m.params?.requestId !== undefined) {
      pending.get(m.params.requestId)?.abort();
      return;
    }
    const controller = new AbortController();
    if (m.id !== undefined) pending.set(m.id, controller);
    // Requests run concurrently; replies carry their id, so order does not matter.
    void handleMessage(server, msg, controller.signal).then((reply) => {
      if (m.id !== undefined) pending.delete(m.id);
      if (reply && !controller.signal.aborted) send(reply);
    });
  });

  return new Promise((done) => lines.on("close", done));
}
