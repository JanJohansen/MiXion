// Lets programs outside MiXion use its objects over MCP (DESIGN 14.10). Each of them is an object,
// with a token of its own and rules for what it may do.

import { House } from "@mixion/agent";
import type { Hub } from "@mixion/sdk";
import { Outsider } from "./outsider";
import { Tokens } from "./tokens";

export interface ConnectorOptions {
  /** Where the hashes of the tokens are kept. */
  folder: string;
  /** 0 for any that is free. */
  port: number;
  /** How often a program that waits for a person hears that it still does. */
  progressMs?: number;
}

/** Programs on this machine only. A web page on the internet must not be able to try, also not through a name that leads here. */
const isHere = (host: string) => /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host);
const isFromHere = (origin: string | null) => {
  if (origin === null) return true;
  try {
    return isHere(new URL(origin).host);
  } catch {
    return false;
  }
};
const refuse = (status: number, error: string, headers = {}) => Response.json({ error }, { status, headers });

export async function startConnector(hub: Hub, { folder, port, progressMs = 15_000 }: ConnectorOptions) {
  const tokens = new Tokens(folder);
  const outsiders = new Map<string, Outsider>();
  const house = new House(hub);
  await house.ready();

  const server = Bun.serve({
    hostname: "127.0.0.1",
    port,
    maxRequestBodySize: 4 * 1024 * 1024,
    async fetch(request, server) {
      // A person may need a long time to answer.
      server.timeout(request, 0);
      const { headers, method } = request;
      if (!isHere(headers.get("host") ?? "") || !isFromHere(headers.get("origin"))) return refuse(403, "Only programs on this machine can connect");
      if (new URL(request.url).pathname !== "/mcp") return refuse(404, "There is nothing here. The address ends with /mcp");
      const token = /^Bearer (.+)$/i.exec(headers.get("authorization") ?? "")?.[1]?.trim() ?? "";
      const outsider = outsiders.get(tokens.find(token) ?? "");
      if (!outsider) {
        const help = "The token is missing or not valid. Make a new one in MiXion, in Chat, under Outside agents";
        return refuse(401, help, { "www-authenticate": "Bearer" });
      }
      let body: unknown;
      if (method === "POST") {
        try {
          body = await request.json();
        } catch {
          return refuse(400, "This is not JSON");
        }
      }
      return outsider.handle(request, body);
    },
  });
  const url = `http://127.0.0.1:${server.port}/mcp`;

  // The earlier ones have come back when this is done.
  await hub.offer("OutsideAgent@1", { label: "Outside agent", category: "AI", persist: true }, (node) => {
    const key = node.id.slice(node.id.indexOf("/") + 1);
    const outsider = new Outsider({ hub, node, house, progressMs });
    outsiders.set(key, outsider);
    node.outs.url.set(url);
    // A new one with the name of one that was removed must not get its token.
    if (!node.outs.hasToken.value) tokens.remove(key);
    node.outs.hasToken.set(tokens.has(key));
    node.calls.newToken.handle(() => {
      const token = tokens.make(key);
      outsider.stop(); // What began with the old one.
      node.outs.hasToken.set(true);
      return { token };
    });
    return () => {
      outsiders.delete(key);
      tokens.remove(key);
      outsider.close();
    };
  });
  tokens.keepOnly([...outsiders.keys()]);

  return {
    url,
    stop() {
      for (const outsider of outsiders.values()) outsider.close();
      return server.stop(true);
    },
  };
}
