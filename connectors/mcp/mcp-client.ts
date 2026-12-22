// One program outside MiXion: what it may do, what it has done, and what it asks people.

import { ABOUT_TOOLS, type AgentTool, type House, People, type Rules } from "@mixion/agent";
import type { DefinitionOf, Hub, OwnedObject } from "@mixion/sdk";
import { createMcpHandler, type McpHttpHandler, Server } from "@modelcontextprotocol/server";

const MOST_CALLS = 100;
/** All tools are always listed, since many programs ask for the list only once. The rules decide what they do. Flows can come and go. */
const EVERYTHING: Rules = { all: { select: {}, access: "use" } };
const CLIENT_INFO = "io.modelcontextprotocol/clientInfo";

interface McpClientOptions {
  hub: Hub;
  node: OwnedObject<DefinitionOf<"McpClient@1">>;
  house: House;
  progressMs: number;
}

interface Call {
  name: string;
  args: Record<string, unknown>;
  /** The program has given up. */
  signal: AbortSignal;
  /** Tells the program that it must wait longer. */
  progress(step: number): void;
}

export class McpClient {
  readonly #people: People;
  readonly #handler: McpHttpHandler;
  /** Ends everything that is being done. */
  #stopping = new AbortController();
  /** What is being done, with the number that the program gave it. */
  readonly #running = new Map<AbortController, unknown>();
  #isClosed = false;

  constructor(readonly options: McpClientOptions) {
    const { hub, node } = options;
    const { outs, calls } = node;
    this.#people = new People({
      patch: (change) => outs.requests.patch(change),
      now: () => hub.now(),
      always: "Always, until MiXion restarts",
    });
    this.#handler = createMcpHandler(() => this.#newServer(), {
      onerror: (error) => hub.onWarning(`${node.id}: ${error.message}`),
    });
    calls.reply.handle((given, caller) => this.#people.reply(given, caller));
    calls.rename.handle(({ name }) => node.rename({ name: name.trim() || "MCP client" }));
    // What was being done when this program ended.
    for (const [id, { status }] of Object.entries(outs.toolCalls.value ?? {})) {
      if (status === "running") outs.toolCalls.patch({ [id]: { status: "error", output: "MiXion was restarted" } });
    }
  }

  handle(request: Request, body: unknown): Promise<Response> {
    this.#learnName(body);
    this.#giveUp(body);
    return this.#handler.fetch(request, { parsedBody: body });
  }

  stop(): void {
    this.#stopping.abort();
    this.#stopping = new AbortController();
  }

  close(): void {
    this.#isClosed = true;
    this.#people.close();
    this.#stopping.abort();
    void this.#handler.close();
  }

  /** There is one for each request, so that nothing must be remembered between them. */
  #newServer(): Server {
    const server = new Server(
      { name: "mixion", title: "MiXion", version: "1" },
      { capabilities: { tools: {} }, instructions: ABOUT_TOOLS },
    );
    server.setRequestHandler("tools/list", () => ({
      tools: this.options.house.tools(EVERYTHING).map(({ name, description, parameters, isChange = false }) => ({
        name,
        description,
        inputSchema: parameters as { type: "object" },
        annotations: { readOnlyHint: !isChange, openWorldHint: false },
      })),
    }));
    server.setRequestHandler("tools/call", async ({ params }, { mcpReq }) => {
      const progressToken = mcpReq._meta?.progressToken;
      const progress = (step: number) => {
        if (progressToken === undefined) return;
        const message = "Waits for a person to answer in MiXion";
        mcpReq.notify({ method: "notifications/progress", params: { progressToken, progress: step, message } }).catch(() => {});
      };
      const stop = new AbortController();
      this.#running.set(stop, mcpReq.id);
      const signal = AbortSignal.any([mcpReq.signal, stop.signal]);
      try {
        const text = await this.#use({ name: params.name, args: params.arguments ?? {}, signal, progress });
        return { content: [{ type: "text", text }] };
      } catch (error) {
        return { content: [{ type: "text", text: (error as Error).message }], isError: true };
      } finally {
        this.#running.delete(stop);
      }
    });
    return server;
  }

  async #use({ name, args, signal, progress }: Call): Promise<string> {
    const { hub, node, house, progressMs } = this.options;
    const { ins, outs } = node;
    const about = house.tools(EVERYTHING).find((tool) => tool.name === name);
    if (!about) throw new Error(`There is no tool ${name}`);
    outs.lastUsed.set(hub.now());
    const isStopped = AbortSignal.any([signal, this.#stopping.signal]);
    const end = this.#remember(about, args);
    const allow = this.#people.allowWith(async (request) => {
      let step = 0;
      const timer = setInterval(() => progress(++step), progressMs);
      try {
        return await this.#people.ask(request, isStopped);
      } finally {
        clearInterval(timer);
      }
    });
    try {
      // The rules may have been changed since the last time.
      const tool = house.tools((ins.accessRules.value ?? {}) as Rules).find((tool) => tool.name === name);
      if (!tool) {
        const may = about.isChange ? "You may not change anything" : "You may not use anything";
        throw new Error(`${may}. A person can allow it in MiXion, in Chat, under MCP clients`);
      }
      const text = await tool.run(args, allow);
      end("done", text);
      return text;
    } catch (error) {
      end("error", (error as Error).message);
      throw error;
    }
  }

  /** Shows what is done, so that nobody has to trust what the program says about it. */
  #remember(tool: AgentTool, args: Record<string, unknown>): (status: "done" | "error", output: string) => void {
    const { hub, node } = this.options;
    const { toolCalls } = node.outs;
    const before = Object.entries(toolCalls.value ?? {});
    // With zeros, since a name that is a number would not keep its place.
    const id = `u${String(Number(before.at(-1)?.[0].slice(1) ?? 0) + 1).padStart(8, "0")}`;
    // What was only read is forgotten first, so that it does not hide what was changed.
    const [oldest] = before.length < MOST_CALLS ? [] : (before.find(([, { isChange }]) => !isChange) ?? before[0]!);
    const call = {
      title: shorten(tool.describe(args)),
      time: hub.now(),
      isChange: tool.isChange ?? false,
      input: shorten(JSON.stringify(args, null, 1)),
      output: "",
      status: "running" as const,
    };
    toolCalls.patch({ ...(oldest && { [oldest]: null }), [id]: call });
    return (status, output) => {
      if (!this.#isClosed && toolCalls.value?.[id]) toolCalls.patch({ [id]: { status, output: shorten(output) } });
    };
  }

  /**
   * In the older versions of MCP a program gives up with a request of its own, which the library cannot connect
   * to the first one. Two programs with the same token may use the same number: then both are stopped, since
   * doing something that nobody wants any more is worse.
   */
  #giveUp(body: unknown): void {
    const { method, params } = (body ?? {}) as { method?: string; params?: { requestId?: unknown } };
    if (method !== "notifications/cancelled") return;
    for (const [stop, id] of this.#running) if (id === params?.requestId) stop.abort();
  }

  /** Programs tell it when they connect, or with each request in the newer version of MCP. */
  #learnName(body: unknown): void {
    const { method, params } = (body ?? {}) as { method?: string; params?: { clientInfo?: unknown; _meta?: Record<string, unknown> } };
    const about = (method === "initialize" ? params?.clientInfo : params?._meta?.[CLIENT_INFO]) as Record<string, unknown> | undefined;
    if (typeof about?.name !== "string") return;
    const name = [about.title ?? about.name, about.version].filter((part) => typeof part === "string").join(" ").slice(0, 100);
    if (name !== this.options.node.outs.program.value) this.options.node.outs.program.set(name);
  }
}

/** What people see of what a tool was given and what it returned. */
const LONGEST_DETAIL = 1000;
const shorten = (text: string) => (text.length > LONGEST_DETAIL ? `${text.slice(0, LONGEST_DETAIL)}…` : text);
