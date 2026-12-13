import { finish } from "./fake.ts"; import { log, url, headers } from "./mcp.ts";
import { query, tool, createSdkMcpServer } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
const lamp = createSdkMcpServer({ name: "mixion", version: "1.0.0", tools: [tool("lamp_set", "Turn the lamp on or off", { on: z.boolean() }, async a => { log("TOOL RUN", a); return { content: [{ type: "text", text: "lamp is on" }] }; })] });
const env = Object.fromEntries(["PATH", "SystemRoot", "TEMP", "TMP", "ComSpec", "PATHEXT"].map(k => [k, process.env[k]]));
for await (const m of query({ prompt: "Turn on the lamp", options: { model: "claude-sonnet-5-5", tools: [], settingSources: [], mcpServers: { mixion: { type: "http", url, headers, timeout: 3600000 } as any }, includePartialMessages: true, cwd: `${import.meta.dir}/work`,
  systemPrompt: "You control a house.",
  env: { ...env, USERPROFILE: `${import.meta.dir}/home`, HOME: `${import.meta.dir}/home`, CLAUDE_CONFIG_DIR: `${import.meta.dir}/home/claude`, ANTHROPIC_BASE_URL: "http://127.0.0.1:7496", ANTHROPIC_AUTH_TOKEN: "session-token", ANTHROPIC_API_KEY: "", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" },
  canUseTool: async (name, input) => { log("PERMISSION", name, input); await Bun.sleep(300); return { behavior: "allow", updatedInput: input }; } } }) as any)
  log("event", m.type, m.subtype ?? m.event?.type ?? "", m.event?.delta?.text ?? m.result ?? "");
finish();
