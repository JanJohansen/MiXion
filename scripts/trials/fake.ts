// A model provider that answers every first request with a tool call, then with text. Speaks both formats.
export const seen: string[] = [];
const sse = (parts: string[]) => new Response(new ReadableStream({ async start(c) {
  const e = new TextEncoder(); for (const p of parts) { c.enqueue(e.encode(p)); await Bun.sleep(15); } c.close(); } }),
  { headers: { "content-type": "text/event-stream" } });
export const server = Bun.serve({ port: 7496, hostname: "127.0.0.1", idleTimeout: 60, async fetch(req) {
  const path = new URL(req.url).pathname;
  const auth = req.headers.get("authorization") ?? req.headers.get("x-api-key");
  const body: any = req.method === "POST" ? await req.json().catch(() => ({})) : {};
  const tools = (body.tools ?? []).map((t: any) => t.name ?? t.function?.name);
  seen.push(`${req.method} ${path} model=${body.model} auth=${auth} tools=[${tools}] bytes=${JSON.stringify(body).length}`);
  const text = JSON.stringify(body.messages ?? []);
  const tool = tools.find((t: string) => t?.includes("lamp_set"));
  const call = tool && !text.toLowerCase().includes("the lamp is on");
  if (path.endsWith("/messages")) {
    const ev = (d: any) => `event: ${d.type}\ndata: ${JSON.stringify(d)}\n\n`;
    const block = call ? { type: "tool_use", id: "toolu_1", name: tool, input: {} } : { type: "text", text: "" };
    const deltas = call ? [{ type: "input_json_delta", partial_json: '{"on":true}' }]
      : ["Done: ", "the lamp ", "is lit."].map(text => ({ type: "text_delta", text }));
    return sse([ev({ type: "message_start", message: { id: "msg_1", type: "message", role: "assistant", model: body.model, content: [], stop_reason: null, usage: { input_tokens: 10, output_tokens: 1 } } }),
      ev({ type: "content_block_start", index: 0, content_block: block }), ...deltas.map(delta => ev({ type: "content_block_delta", index: 0, delta })),
      ev({ type: "content_block_stop", index: 0 }), ev({ type: "message_delta", delta: { stop_reason: call ? "tool_use" : "end_turn" }, usage: { output_tokens: 5 } }), ev({ type: "message_stop" })]);
  }
  if (path.endsWith("/chat/completions")) {
    const ev = (delta: any, finish: any = null) => `data: ${JSON.stringify({ id: "c1", object: "chat.completion.chunk", created: 1, model: body.model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
    return sse([...(call ? [ev({ role: "assistant", tool_calls: [{ index: 0, id: "call_1", type: "function", function: { name: tool, arguments: '{"on":true}' } }] }), ev({}, "tool_calls")]
      : [ev({ role: "assistant", content: "Done: " }), ev({ content: "the lamp " }), ev({ content: "is lit." }), ev({}, "stop")]), "data: [DONE]\n\n"]);
  }
  if (path.endsWith("/models")) return Response.json({ object: "list", data: [{ id: "fake-model", object: "model" }] });
  return new Response("", { status: 404 });
} });
export const log = (...a: any[]) => console.log(...a);
export const finish = (code = 0) => { log("-- requests"); for (const s of seen) log("  " + s); server.stop(true); process.exit(code); };
setTimeout(() => { log("TIMEOUT"); finish(1); }, 270_000);
