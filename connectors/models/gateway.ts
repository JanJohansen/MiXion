// Puts the key into requests, so that only this program has it (DESIGN 14.8). Programs on the
// same machine use it with a token, which is of no use anywhere else.

export interface Target {
  base: string;
  key: string;
}

/** What a harness needs. A key can often do more, such as showing an account. */
const ALLOWED = ["chat/completions", "completions", "responses", "embeddings", "models"];
const HOUR = 60 * 60 * 1000;

export function startGateway(targets: ReadonlyMap<string, Target>, { tokenMs = HOUR } = {}) {
  /** When each was last used. */
  const tokens = new Map<string, number>();
  const isValid = (header: string | null) => {
    const token = /^Bearer (.+)$/.exec(header ?? "")?.[1] ?? "";
    const usedAt = tokens.get(token);
    if (usedAt === undefined) return false;
    if (Date.now() - usedAt > tokenMs) {
      tokens.delete(token);
      return false;
    }
    tokens.set(token, Date.now());
    return true;
  };
  const fail = (status: number, message: string) => Response.json({ error: { message } }, { status });

  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request, server) {
      // A model can think for a long time before it answers.
      server.timeout(request, 0);
      if (!isValid(request.headers.get("authorization"))) return fail(401, "The token is not valid any more");
      const [, id = "", path = ""] = /^\/([^/]+)\/(.+)$/.exec(new URL(request.url).pathname) ?? [];
      const target = targets.get(id);
      if (!target || !ALLOWED.includes(path)) return fail(404, "There is nothing here");
      try {
        const answer = await fetch(`${target.base}/${path}`, {
          method: request.method,
          headers: { "content-type": "application/json", authorization: `Bearer ${target.key}` },
          ...(request.method === "POST" && { body: await request.arrayBuffer() }),
          redirect: "error",
          signal: request.signal,
        });
        const type = answer.headers.get("content-type") ?? "application/json";
        return new Response(answer.body, { status: answer.status, headers: { "content-type": type } });
      } catch (error) {
        return fail(502, `The model provider does not answer: ${(error as Error).message}`);
      }
    },
  });

  return {
    urlOf: (id: string) => `http://127.0.0.1:${server.port}/${id}`,
    newToken(): string {
      for (const [token, usedAt] of tokens) if (Date.now() - usedAt > tokenMs) tokens.delete(token);
      const token = crypto.randomUUID();
      tokens.set(token, Date.now());
      return token;
    },
    stop: () => server.stop(true),
  };
}
