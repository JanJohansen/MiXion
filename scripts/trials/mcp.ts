// The smallest possible MCP server over HTTP. The tool waits, like a person who must approve.
export const WAIT = Number(process.env.WAIT ?? 100) * 1000;
const started = Date.now(); export const log = (...a: any[]) => console.log(`${((Date.now() - started) / 1000).toFixed(1)}s`, ...a);
export const mcp = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 0, async fetch(req) {
  if (req.method !== "POST") return new Response(null, { status: 405 });
  if (req.headers.get("authorization") !== "Bearer mcp-token") { log("MCP refused"); return new Response(null, { status: 401 }); }
  const m: any = await req.json(); if (m.id === undefined) return new Response(null, { status: 202 });
  const ok = (result: any) => Response.json({ jsonrpc: "2.0", id: m.id, result });
  if (m.method === "initialize") return ok({ protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "mixion", version: "1" } });
  if (m.method === "tools/list") return ok({ tools: [{ name: "lamp_set", description: "Turn the lamp in the office on or off", inputSchema: { type: "object", properties: { on: { type: "boolean" } }, required: ["on"] } }] });
  if (m.method === "tools/call") { log("MCP call", JSON.stringify(m.params.arguments), "waits"); req.signal.addEventListener("abort", () => log("MCP call was given up"));
    await Bun.sleep(WAIT); log("MCP call answered"); return ok({ content: [{ type: "text", text: "The lamp is on" }] }); }
  return Response.json({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "unknown" } });
} });
export const url = `http://127.0.0.1:${mcp.port}/mcp`; export const headers = { Authorization: "Bearer mcp-token" };
/** Where the model is. The default is the port of the plugin for Seppia. */
export const MODEL_URL = process.env.MODEL_URL ?? "http://127.0.0.1:8003/v1";
export const MODEL = process.env.MODEL ?? "qwen4-35b-a3b";
export const PROMPT = "Turn on the lamp in the office. Follow the skill house-rules.";
setTimeout(() => { log("TIMEOUT"); process.exit(1); }, 280_000);
