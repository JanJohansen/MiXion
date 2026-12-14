// Behaves like `seppia serve`, without a model: bun fake.ts serve <model> --port <port> ...

const args = process.argv.slice(2);
const after = (name: string) => args[args.indexOf(name) + 1];
console.log(`\u001b[32mreading\u001b[0m ${args[1]}`);
if (args.includes("--broken")) {
  console.error("error: not enough memory on the graphics card");
  process.exit(3);
}
await Bun.sleep(Number(args.includes("--slow") ? 400 : 50));
const isFull = args.includes("--full");
const stats = {
  gpu: { vram_used_bytes: isFull ? 24e9 : 20e9, vram_total_bytes: 24e9 },
  last_request: { decode_tok_s: isFull ? 1.517 : 212.34, generated_tokens: 148, finish: "cancelled" },
};
const hasStats = args.includes("--stats");
const isIdle = args.includes("--idle");
const model = { id: "qwen", object: "model", owned_by: "seppia", max_model_len: 256000, input_modalities: ["text"] };
Bun.serve({
  port: Number(after("--port")),
  hostname: "127.0.0.1",
  fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === "/v1/models") return Response.json({ object: "list", data: [model] });
    if (pathname === "/health") return Response.json({ status: "ok", model: "qwen", waiting: isIdle ? 0 : 2, running: !isIdle });
    // An older one does not have this.
    if (pathname === "/v1/stats" && (!isIdle || hasStats)) {
      console.log("GET /v1/stats"); // This must not look as if somebody uses it.
      return Response.json(stats);
    }
    if (pathname === "/v1/chat/completions") {
      if (!hasStats) console.log("start id=1");
      stats.last_request.generated_tokens++;
      return Response.json({});
    }
    if (pathname === "/pid") return Response.json({ pid: process.pid, args, secret: process.env.MIXION_KEY ?? null });
    return new Response(null, { status: 404 });
  },
});
console.log("ready");

export {};
