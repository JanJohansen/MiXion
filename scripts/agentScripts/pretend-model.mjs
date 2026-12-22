// A pretended model provider for old-data.mjs and upgrade.mjs. It says how many questions it has seen, and
// fails when somebody asks it to.
import { createServer } from "node:http";

const textOf = (content) => (typeof content === "string" ? content : (content ?? []).map(({ text }) => text ?? "").join(""));

export function pretendModel(port) {
  return createServer(async (request, response) => {
    if (request.url === "/v1/models") return response.end(JSON.stringify({ data: [{ id: "tester", name: "Tester", context_length: 60000 }] }));
    let body = "";
    for await (const part of request) body += part;
    if (request.url !== "/v1/chat/completions") return response.writeHead(404).end("{}");
    const asked = JSON.parse(body).messages.filter(({ role }) => role === "user");
    if (textOf(asked.at(-1)?.content).includes("fail")) return response.writeHead(400).end(JSON.stringify({ error: { message: "It was asked to fail" } }));
    const send = (delta, finish_reason = null) =>
      response.write(`data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 1, model: "tester", choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
    response.writeHead(200, { "content-type": "text/event-stream" });
    send({ content: `I remember ${asked.length} questions.` });
    send({}, "stop");
    response.end("data: [DONE]\n\n");
  }).listen(port, "127.0.0.1");
}
