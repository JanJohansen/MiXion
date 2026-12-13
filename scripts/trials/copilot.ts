import { log, url, headers, MODEL, MODEL_URL, PROMPT } from "./mcp.ts";
import { CopilotClient, ToolSet } from "@github/copilot-sdk";
const client = new CopilotClient({ baseDirectory: `${import.meta.dir}/home/copilot`, useLoggedInUser: false, workingDirectory: `${import.meta.dir}/work` } as any);
await client.start();
const config: any = { model: MODEL, streaming: true, provider: { type: "openai", baseUrl: MODEL_URL }, skillDirectories: [`${import.meta.dir}/skills`],
  mcpServers: { mixion: { type: "http", url, headers, tools: ["*"], timeout: 3_600_000 } }, onPermissionRequest: async (r: any) => { log("PERMISSION", r.kind, r.toolName ?? ""); return { kind: "approve-once" }; } };
const session = await client.createSession(config);
session.on((e: any) => { if (e.type === "tool.execution_start") log("tool", e.data.toolName, JSON.stringify(e.data.arguments ?? {}).slice(0, 120)); if (e.type === "session.error") log("ERROR", e.data.message); });
const a: any = await session.sendAndWait({ prompt: PROMPT }, 270_000); log("ANSWER", a?.data?.content);
await client.stop();
const again = new CopilotClient({ baseDirectory: `${import.meta.dir}/home/copilot`, useLoggedInUser: false, workingDirectory: `${import.meta.dir}/work` } as any);
await again.start(); const s2 = await again.resumeSession(session.sessionId, config); const b: any = await s2.sendAndWait({ prompt: "Which lamp did I ask about? One word." }, 60_000); log("AFTER RESTART", b?.data?.content);
await again.stop(); process.exit(0);
