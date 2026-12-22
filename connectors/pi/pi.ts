// Works with sessions with Pi (DESIGN 14.9). Pi does the work in this process. This file gives it the
// model, the instructions, the tools and the entries of a session, and tells MiXion what it does.

import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  type AgentSession,
  type AgentSessionEvent,
  createAgentSession,
  createCodemodeExtension,
  createMcpExtension,
  createToolSearchExtension,
  DefaultResourceLoader,
  ModelRuntime,
  SessionManager,
  SettingsManager,
  type ToolDefinition,
} from "@earendil-works/pi-coding-agent";
import { type AgentTool, type Definition, afterRetries, effortOf, type HarnessProgram, type ToolUse, type Turn, type Work } from "@mixion/agent";
import { configState, isInside, problemsIn, skillState } from "./config";
import { dialogs } from "./dialogs";
import { describeUse, guard } from "./guard";
import { PI, readForPi, withNames } from "./log";
import { tellOverflow } from "./overflow";
import { promptFor } from "./prompt";

const PROVIDER = "mixion";
/** Pi makes a long session shorter in time, and must know when. For servers that do not tell. */
const UNKNOWN_CONTEXT = 32_768;
const CHECK = "pi_check_config";

export interface PiOptions {
  /** Where the files of agents are. */
  folder: string;
  /** Pi's own configuration, with its normal files. */
  config: string;
  onWarning?: (text: string) => void;
}

export function pi(options: PiOptions): HarnessProgram {
  mkdirSync(options.config, { recursive: true });
  return {
    open: ({ agent, definition, entries, pictureOf }) =>
      new PiWork(options, join(options.folder, "work", folderName(agent)), definition, entries, pictureOf),
  };
}

/** "plugin-chat/new-1" must be one folder, also on Windows. */
const folderName = (agent: string) => agent.replace(/[^\w.-]+/g, "_").replace(/^\.+/, "_") || "none";

type AssistantMessage = Extract<AgentSession["messages"][number], { role: "assistant" }>;

interface Opened {
  session: AgentSession;
  runtime: ModelRuntime;
  settings: SettingsManager;
  loader: DefaultResourceLoader;
  /** What it was opened with. If that changes, it is opened again. */
  about: string;
  config: string;
  /** How many of Pi's entries are in the session. */
  saved: number;
  /** The turn of each of Pi's entries, by its id. */
  turns: Map<string, string>;
}

class PiWork implements Work {
  #opened: Opened | null = null;
  #turn: Turn | null = null;
  /** What extensions have told during a turn. */
  #notes: string[] = [];

  constructor(
    readonly options: PiOptions,
    readonly ownFolder: string,
    readonly definition: Definition,
    readonly entries: Parameters<HarnessProgram["open"]>[0]["entries"],
    readonly pictureOf: Turn["pictureOf"],
  ) {}

  async run(turn: Turn): Promise<void> {
    this.#turn = turn;
    this.#notes = [];
    // It begins again from the entries, which do not have the first try any more.
    if (turn.isRetry) this.close();
    const opened = await this.#open(turn);
    const { session } = opened;
    const { signal, answer, text, pictures } = turn;
    signal.throwIfAborted();
    answer.systemPrompt(session.systemPrompt);
    const stop = () => void session.abort();
    signal.addEventListener("abort", stop, { once: true });
    const reporter = new Reporter(answer, turn.access.tools);
    // Not found by its place in the messages, since compaction removes some of them during a turn.
    let last: AssistantMessage | undefined;
    const unsubscribe = session.subscribe((event) => {
      reporter.receive(event);
      if (event.type === "message_end" && event.message.role === "assistant") last = event.message;
      if (event.type === "message_end" || event.type === "compaction_end") this.#save(opened, turn);
    });
    try {
      const images = pictures.map(({ type, data }) => ({ type: "image" as const, data, mimeType: type }));
      await session.prompt(text, { source: "rpc", ...(images.length > 0 && { images }) });
      if (last?.stopReason === "error") throw new Error(last.errorMessage || "The model failed");
      if (last?.stopReason === "length") throw new Error("The answer became too long for the model");
      // A command from an extension may do its work without the model.
      if (!last) answer.text(this.#notes.join("\n") || "Done.");
    } finally {
      unsubscribe();
      signal.removeEventListener("abort", stop);
      this.#save(opened, turn);
      if (this.#turn === turn) this.#turn = null;
    }
  }

  /** Adds what Pi has added since to the session. */
  #save(opened: Opened, turn: Turn): void {
    const added = opened.session.sessionManager.getEntries().slice(opened.saved);
    if (added.length === 0) return;
    opened.saved += added.length;
    for (const { id } of added) opened.turns.set(id, turn.id);
    const message = turn.entries.findLast(({ message }) => message)?.message;
    const names = new Map((message?.pictures ?? []).flatMap((name) => [[this.pictureOf(name)?.data ?? "", name] as const]));
    turn.answer.data(PI, added.map((entry) => withNames(entry, names)));
    for (const entry of added) {
      if (entry.type !== "compaction") continue;
      const first = opened.turns.get(entry.firstKeptEntryId) ?? turn.id;
      const kept = afterRetries(this.entries()).find(({ message, turn }) => message && turn === first);
      if (kept) turn.answer.summary(entry.summary, kept.id);
    }
  }

  close(): void {
    this.#opened?.session.dispose();
    this.#opened = null;
  }

  async #open(turn: Turn): Promise<Opened> {
    const { access, model } = turn;
    const cwd = access.folder || this.ownFolder;
    const skills = this.#skillsFor(access);
    const about = JSON.stringify([cwd, access.ownTools === "off", access.tools.map(({ name, description }) => [name, description]), skills]);
    if (this.#opened && this.#opened.about !== about) this.close();
    const opened = (this.#opened ??= await this.#create(cwd, about, turn));
    const { session, settings, runtime } = opened;

    if (this.#stateOf(skills) !== opened.config) {
      await session.reload();
      this.#tellProblems(opened, "Read Pi's configuration again");
      opened.config = this.#stateOf(skills); // Pi may have written something itself.
    }
    // The address, the token or the model can be another one each time.
    runtime.registerProvider(PROVIDER, providerFor(turn));
    await session.setModel(runtime.getModel(PROVIDER, model.name)!);
    session.setThinkingLevel(levelFor(turn.thinking));
    limitCompaction(settings, model.context || UNKNOWN_CONTEXT);
    return opened;
  }

  /** The folders of the skills that were chosen for the agent. Those in the configuration come by themselves. */
  #skillsFor({ skills, ownTools }: Turn["access"]): string[] {
    const { config } = this.options;
    return skills.map(({ folder }) => folder).filter((folder) => ownTools === "off" || !isInside(folder, config));
  }

  #stateOf(skills: readonly string[]): string {
    return [configState(this.options.config), ...skills.map(skillState)].join("\n");
  }

  async #create(cwd: string, about: string, turn: Turn): Promise<Opened> {
    const { options, definition } = this;
    const { access, model } = turn;
    const { config } = options;
    if (cwd === this.ownFolder) mkdirSync(cwd, { recursive: true });
    const hasOwnTools = access.ownTools !== "off";
    const skills = this.#skillsFor(access);
    const isChosen = (file: string) => skills.some((folder) => isInside(file, folder));
    // A folder may contain programs for Pi, which nobody has said yes to.
    const settings = SettingsManager.create(cwd, config, { projectTrusted: false });
    const runtime = await ModelRuntime.create({ authPath: join(config, "auth.json"), modelsPath: join(config, "models.json") });
    runtime.registerProvider(PROVIDER, providerFor(turn));
    // It would tell the model about it in the message, and they are small already.
    settings.applyOverrides({ images: { autoResize: false } });
    const ours = access.tools.map(({ name }) => name);

    const loader = new DefaultResourceLoader({
      cwd,
      agentDir: config,
      settingsManager: settings,
      packageCommandOutput: "capture",
      noExtensions: !hasOwnTools,
      additionalSkillPaths: skills,
      extensionFactories: [
        ...(hasOwnTools ? [createCodemodeExtension({ mode: "on" }), createToolSearchExtension(), createMcpExtension()] : []),
        guard({ cwd, config, skills, free: [...ours, CHECK], turn: () => this.#turn }),
        tellOverflow,
      ],
      ...promptFor({ definition, config, cwd, hasOwnTools, hasHouse: ours.some((name) => name.startsWith("mixion_")), makesFlows: ours.includes("flow_draft") }),
      // Those that another Pi on this machine uses are not for the house.
      // Without files, an agent has only those that were chosen for it.
      skillsOverride: ({ skills, diagnostics }) => {
        const others = join(homedir(), ".agents");
        const isOurs = (file: string) => isChosen(file) || (hasOwnTools && !isInside(file, others));
        return { skills: skills.filter(({ filePath }) => isOurs(filePath)), diagnostics };
      },
      // Pi also looks in the folders above, which are MiXion's own when an agent has its own folder.
      agentsFilesOverride: ({ agentsFiles }) => ({
        agentsFiles: agentsFiles.filter(({ path }) => access.folder || isInside(path, config) || isInside(path, cwd)),
      }),
    });
    await loader.reload();

    const customTools = access.tools.map((tool) => this.#forPi(tool));
    if (hasOwnTools) customTools.push(checkTool(() => this.#checkConfig(cwd)));
    const { entries, turns } = readForPi(this.entries(), turn.id, this.pictureOf);
    const manager = SessionManager.inMemory(cwd, undefined, entries);
    const { session } = await createAgentSession({
      cwd,
      agentDir: config,
      modelRuntime: runtime,
      model: runtime.getModel(PROVIDER, model.name)!,
      resourceLoader: loader,
      settingsManager: settings,
      sessionManager: manager,
      customTools,
      // The skills are read with Pi's own tool, and the guard refuses everything else.
      ...(!hasOwnTools && { tools: skills.length > 0 ? [...ours, "read"] : ours }),
    });
    // Without it, Pi looks in folders with commands, and a person must say yes to each.
    if (hasOwnTools) session.setActiveToolsByName([...new Set([...session.getActiveToolNames(), "ls"])]);
    await session.bindExtensions({
      mode: "rpc",
      uiContext: dialogs(() => this.#turn, (note) => this.#notes.push(note)),
      onError: ({ extensionPath, error }) => options.onWarning?.(`Pi's extension ${extensionPath} failed: ${error}`),
    });
    const missing = ours.filter((name) => !session.getActiveToolNames().includes(name));
    if (missing.length > 0) {
      session.dispose();
      throw new Error(`Pi did not get the tools ${missing.join(", ")}`);
    }
    const opened = { session, runtime, settings, loader, about, config: this.#stateOf(skills), saved: entries.length, turns };
    this.#tellProblems(opened, "Read Pi's configuration");
    return opened;
  }

  /** A mistake in the configuration does not stop a session, so that Pi can repair it. */
  #tellProblems({ loader, settings }: Opened, title: string): void {
    const problems = problemsIn(loader, settings);
    if (problems.length > 0) this.#turn?.answer.tool(title, {}).failed(problems.join("\n"));
  }

  async #checkConfig(cwd: string): Promise<string> {
    const { config } = this.options;
    const settings = SettingsManager.create(cwd, config, { projectTrusted: false });
    const loader = new DefaultResourceLoader({ cwd, agentDir: config, settingsManager: settings, packageCommandOutput: "capture" });
    await loader.reload();
    const problems = problemsIn(loader, settings);
    if (problems.length > 0) throw new Error(problems.join("\n"));
    const { extensions } = loader.getExtensions();
    const { skills } = loader.getSkills();
    return (
      `Everything can be read: ${extensions.length} extensions and ${skills.length} skills. ` +
      "It is used from the next message, so tell the person that they can try it now."
    );
  }

  /** The rules may have changed since Pi got the tool, so it is looked up each time. */
  #forPi({ name, description, parameters }: AgentTool): ToolDefinition {
    return {
      name,
      label: name,
      description,
      parameters: parameters as never,
      execute: async (_id, args) => {
        const turn = this.#turn;
        await turn?.saved();
        const tool = turn?.access.tools.find((tool) => tool.name === name);
        if (!turn || !tool) throw new Error("You may not use this any more");
        return result(await tool.run(args as Record<string, unknown>, turn.allow));
      },
    };
  }
}

const result = (text: string) => ({ content: [{ type: "text" as const, text }], details: undefined });

const checkTool = (check: () => Promise<string>): ToolDefinition => ({
  name: CHECK,
  label: "Check Pi's configuration",
  description: "Use this after you have changed Pi's own configuration, extensions or skills. It finds mistakes in them.",
  parameters: { type: "object", properties: {}, required: [] } as never,
  execute: async () => result(await check()),
});

type Level = Parameters<AgentSession["setThinkingLevel"]>[0];
/** Pi has no name for a model that can only think or not. Without a level, nothing is sent about it. */
const levelFor = (thinking: string) => (thinking === "on" ? "medium" : thinking || "off") as Level;

function providerFor({ model: { url, format, name, context, images, token }, thinking }: Turn) {
  const contextWindow = context || UNKNOWN_CONTEXT;
  return {
    baseUrl: format === "anthropic" ? url.replace(/\/v1\/?$/, "") : url,
    apiKey: token || "none",
    api: format === "anthropic" ? ("anthropic-messages" as const) : ("openai-completions" as const),
    models: [
      {
        id: name,
        name,
        reasoning: thinking !== "",
        ...(thinking && {
          thinkingLevelMap: { [levelFor(thinking)]: effortOf(thinking) },
          ...(format === "openai" && {
            compat: { supportsDeveloperRole: false, supportsReasoningEffort: true, thinkingFormat: "openai" as const },
          }),
        }),
        input: images ? ["text" as const, "image" as const] : ["text" as const],
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        contextWindow,
        maxTokens: Math.min(16_384, Math.floor(contextWindow / 4)),
      },
    ],
  };
}

/** What Pi keeps free is meant for large models, and would be all that a small one has. */
function limitCompaction(settings: SettingsManager, context: number): void {
  const { reserveTokens = 16_384, keepRecentTokens = 20_000 } = settings.getGlobalSettings().compaction ?? {};
  settings.applyOverrides({
    compaction: {
      reserveTokens: Math.min(reserveTokens, Math.floor(context / 4)),
      keepRecentTokens: Math.min(keepRecentTokens, Math.floor(context / 4)),
    },
  });
}

/** Tells MiXion what happens in Pi. */
class Reporter {
  readonly #uses = new Map<string, ToolUse>();
  #firstAt = 0;

  constructor(
    readonly answer: Turn["answer"],
    readonly tools: readonly AgentTool[],
  ) {}

  receive(event: AgentSessionEvent): void {
    const { answer } = this;
    switch (event.type) {
      case "message_update": {
        const update = event.assistantMessageEvent;
        if (update.type !== "text_delta" && update.type !== "thinking_delta") return;
        this.#firstAt ||= performance.now();
        if (update.type === "text_delta") answer.text(update.delta);
        else answer.thinking(update.delta);
        return;
      }
      case "message_end": {
        if (event.message.role !== "assistant") return;
        const { input, output, cacheRead, cacheWrite } = event.message.usage;
        const seconds = this.#firstAt && (performance.now() - this.#firstAt) / 1000;
        this.#firstAt = 0;
        if (input + output > 0) answer.usage({ input: input + cacheRead + cacheWrite, output, seconds });
        return;
      }
      case "tool_execution_start": {
        const { toolName, toolCallId, args } = event;
        const isOurs = this.tools.some(({ name }) => name === toolName);
        this.#uses.set(toolCallId, answer.tool(isOurs ? toolName : describeUse(toolName, args), args));
        return;
      }
      case "tool_execution_end": {
        const parts = (event.result?.content ?? []) as { type: string; text?: string }[];
        const output = parts.map(({ type, text }) => (type === "text" ? text : `(${type})`)).join("\n");
        const use = this.#uses.get(event.toolCallId);
        if (event.isError) use?.failed(output);
        else use?.done(output);
      }
    }
  }
}
