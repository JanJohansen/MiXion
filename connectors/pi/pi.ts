// Runs conversations with Pi (DESIGN 14.9). Pi does the work in this process. This file gives it the
// model, the instructions and the tools of an agent, and tells MiXion what it does.

import { mkdirSync, rmSync } from "node:fs";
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
import { type AgentTool, type Conversation, type Definition, effortOf, type HarnessProgram, type Picture, type Question, type ToolUse } from "@mixion/agent";
import { configState, isInside, problemsIn, skillState } from "./config";
import { dialogs } from "./dialogs";
import { describeUse, guard } from "./guard";
import { promptFor } from "./prompt";

const PROVIDER = "mixion";
/** Pi makes a long conversation shorter in time, and must know when. For servers that do not tell. */
const UNKNOWN_CONTEXT = 32_768;
const CHECK = "pi_check_config";

export interface PiOptions {
  /** Where conversations and the files of agents are. */
  folder: string;
  /** Pi's own configuration, with its normal files. */
  config: string;
  onWarning?: (text: string) => void;
}

export function pi(options: PiOptions): HarnessProgram {
  mkdirSync(options.config, { recursive: true });
  const historyOf = (key: string) => join(options.folder, "conversations", encodeURIComponent(key));
  return {
    open: ({ key, agent, definition }) =>
      new PiConversation(options, historyOf(key), join(options.folder, "work", folderName(agent)), definition),
    forget: (key) => rmSync(historyOf(key), { recursive: true, force: true }),
  };
}

/** "plugin-chat/new-1" must be one folder, also on Windows. */
const folderName = (agent: string) => agent.replace(/[^\w.-]+/g, "_").replace(/^\.+/, "_") || "none";

interface Opened {
  session: AgentSession;
  runtime: ModelRuntime;
  settings: SettingsManager;
  loader: DefaultResourceLoader;
  /** What it was opened with. If that changes, it is opened again. */
  about: string;
  config: string;
}

class PiConversation implements Conversation {
  #opened: Opened | null = null;
  #question: Question | null = null;
  /** What extensions have told while a question is being answered. */
  #notes: string[] = [];

  constructor(
    readonly options: PiOptions,
    readonly history: string,
    readonly ownFolder: string,
    readonly definition: Definition,
  ) {}

  async ask(question: Question): Promise<void> {
    this.#question = question;
    this.#notes = [];
    const { session } = await this.#open(question);
    const { signal, answer, text, pictures } = question;
    signal.throwIfAborted();
    const stop = () => void session.abort();
    signal.addEventListener("abort", stop, { once: true });
    const reporter = new Reporter(answer, question.access.tools);
    const unsubscribe = session.subscribe((event) => reporter.receive(event));
    try {
      if (question.isRetry) await goBack(session, text, pictures);
      const before = session.messages.length;
      const images = pictures.map(({ type, data }) => ({ type: "image" as const, data, mimeType: type }));
      await session.prompt(text, { source: "rpc", ...(images.length > 0 && { images }) });
      const last = session.messages.slice(before).findLast((message) => message.role === "assistant");
      if (last?.stopReason === "error") throw new Error(last.errorMessage || "The model failed");
      if (last?.stopReason === "length") throw new Error("The answer became too long for the model");
      // A command from an extension may do its work without the model.
      if (!last) answer.text(this.#notes.join("\n") || "Done.");
    } finally {
      unsubscribe();
      signal.removeEventListener("abort", stop);
      this.#question = null;
    }
  }

  close(): void {
    this.#opened?.session.dispose();
    this.#opened = null;
  }

  async #open(question: Question): Promise<Opened> {
    const { access, model } = question;
    const cwd = access.folder || this.ownFolder;
    const skills = this.#skillsFor(access);
    const about = JSON.stringify([cwd, access.ownTools === "off", access.tools.map(({ name, description }) => [name, description]), skills]);
    if (this.#opened && this.#opened.about !== about) this.close();
    const opened = (this.#opened ??= await this.#create(cwd, about, question));
    const { session, settings, runtime } = opened;

    if (this.#stateOf(skills) !== opened.config) {
      await session.reload();
      this.#tellProblems(opened, "Read Pi's configuration again");
      opened.config = this.#stateOf(skills); // Pi may have written something itself.
    }
    // The address, the token or the model can be another one each time.
    runtime.registerProvider(PROVIDER, providerFor(question));
    await session.setModel(runtime.getModel(PROVIDER, model.name)!);
    session.setThinkingLevel(levelFor(question.thinking));
    if (model.context > 0) limitCompaction(settings, model.context);
    return opened;
  }

  /** The folders of the skills that were chosen for the agent. Those in the configuration come by themselves. */
  #skillsFor({ skills, ownTools }: Question["access"]): string[] {
    const { config } = this.options;
    return skills.map(({ folder }) => folder).filter((folder) => ownTools === "off" || !isInside(folder, config));
  }

  #stateOf(skills: readonly string[]): string {
    return [configState(this.options.config), ...skills.map(skillState)].join("\n");
  }

  async #create(cwd: string, about: string, question: Question): Promise<Opened> {
    const { options, history, definition } = this;
    const { access, model } = question;
    const { config } = options;
    for (const folder of [history, cwd === this.ownFolder ? cwd : ""]) if (folder) mkdirSync(folder, { recursive: true });
    const hasOwnTools = access.ownTools !== "off";
    const skills = this.#skillsFor(access);
    const isChosen = (file: string) => skills.some((folder) => isInside(file, folder));
    // A folder may contain programs for Pi, which nobody has said yes to.
    const settings = SettingsManager.create(cwd, config, { projectTrusted: false });
    const runtime = await ModelRuntime.create({ authPath: join(config, "auth.json"), modelsPath: join(config, "models.json") });
    runtime.registerProvider(PROVIDER, providerFor(question));
    // It would tell the model about it in the question, and they are small already.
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
        guard({ cwd, config, skills, free: [...ours, CHECK], question: () => this.#question }),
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
    const { session } = await createAgentSession({
      cwd,
      agentDir: config,
      modelRuntime: runtime,
      model: runtime.getModel(PROVIDER, model.name)!,
      resourceLoader: loader,
      settingsManager: settings,
      sessionManager: SessionManager.continueRecent(cwd, history),
      customTools,
      // The skills are read with Pi's own tool, and the guard refuses everything else.
      ...(!hasOwnTools && { tools: skills.length > 0 ? [...ours, "read"] : ours }),
    });
    // Without it, Pi looks in folders with commands, and a person must say yes to each.
    if (hasOwnTools) session.setActiveToolsByName([...new Set([...session.getActiveToolNames(), "ls"])]);
    await session.bindExtensions({
      mode: "rpc",
      uiContext: dialogs(() => this.#question, (note) => this.#notes.push(note)),
      onError: ({ extensionPath, error }) => options.onWarning?.(`Pi's extension ${extensionPath} failed: ${error}`),
    });
    const missing = ours.filter((name) => !session.getActiveToolNames().includes(name));
    if (missing.length > 0) {
      session.dispose();
      throw new Error(`Pi did not get the tools ${missing.join(", ")}`);
    }
    const opened = { session, runtime, settings, loader, about, config: this.#stateOf(skills) };
    this.#tellProblems(opened, "Read Pi's configuration");
    return opened;
  }

  /** A mistake in the configuration does not stop a conversation, so that Pi can repair it. */
  #tellProblems({ loader, settings }: Opened, title: string): void {
    const problems = problemsIn(loader, settings);
    if (problems.length > 0) this.#question?.answer.tool(title, {}).failed(problems.join("\n"));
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
        const question = this.#question;
        const tool = question?.access.tools.find((tool) => tool.name === name);
        if (!question || !tool) throw new Error("You may not use this any more");
        return result(await tool.run(args as Record<string, unknown>, question.allow));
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

function providerFor({ model: { url, format, name, context, images, token }, thinking }: Question) {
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

/** Forgets the latest question and what came after it, if Pi has got it. */
async function goBack(session: AgentSession, text: string, pictures: readonly Picture[]): Promise<void> {
  const last = session.sessionManager
    .getBranch()
    .findLast((entry) => entry.type === "message" && entry.message.role === "user");
  if (last?.type !== "message" || last.message.role !== "user") return;
  const { content } = last.message;
  const asked = typeof content === "string" ? content : content.map((part) => (part.type === "text" ? part.text : "")).join("");
  const seen = typeof content === "string" ? [] : content.flatMap((part) => (part.type === "image" ? [part.data] : []));
  const isSame = asked.trim() === text.trim() && seen.join() === pictures.map(({ data }) => data).join();
  if (isSame) await session.navigateTree(last.id, { summarize: false });
}

/** Tells MiXion what happens in Pi. */
class Reporter {
  readonly #uses = new Map<string, ToolUse>();
  #firstAt = 0;

  constructor(
    readonly answer: Question["answer"],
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
