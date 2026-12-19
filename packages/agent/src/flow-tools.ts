// Flows that agents can use as tools (DESIGN 14.7). Each is an object of the type `Tool`, such as the
// node "Tool for agents", with a name and a description that the model reads.

import type { Asker, DefinitionOf, Discovery, Hub, RemoteObject } from "@mixion/sdk";

type ToolObject = RemoteObject<DefinitionOf<"Tool@1">>;

export interface FlowTool {
  /** What the model calls it, such as "flow_good_night". */
  name: string;
  title: string;
  description: string;
  object: RemoteObject;
}

/** How often it looks whether the flow is still there. */
const CHECK_MS = 500;

export class FlowTools {
  readonly #known = new Map<string, { object: ToolObject; name: string; description: string; stop: () => void }>();
  #found: Discovery | null = null;

  constructor(readonly hub: Hub) {}

  /** Returns when it knows those that are there now. */
  async ready(): Promise<void> {
    this.#found ??= this.hub
      .discover("Tool@1", { internal: true })
      .on("added", (object) => this.#add(object as unknown as ToolObject))
      .on("removed", ({ id }) => {
        this.#known.get(id)?.stop();
        this.#known.delete(id);
      });
    await this.#found.ready;
  }

  #add(object: ToolObject): void {
    const { name, description } = object.ins;
    const about = { object, name: "", description: "", stop: () => {} };
    const stops = [
      name.subscribe((value) => void (about.name = value ?? "")),
      description.subscribe((value) => void (about.description = value ?? "")),
    ];
    about.stop = () => stops.forEach((stop) => stop());
    this.#known.set(object.id, about);
  }

  /** Those that can be used now, in an order that stays the same. */
  list(): FlowTool[] {
    const used = new Set<string>();
    return [...this.#known.values()]
      .filter(({ object }) => object.online)
      .sort((a, b) => (a.object.id < b.object.id ? -1 : 1))
      .map(({ object, name, description }) => {
        const title = name.trim() || object.descriptor.name;
        const first = toolName(title);
        let unique = first;
        for (let number = 2; used.has(unique); number++) unique = `${first}_${number}`;
        used.add(unique);
        return { name: unique, title, description, object: object as unknown as RemoteObject };
      });
  }

  /** Runs the flow, and returns what it answers. The tool itself decides how long it may take. */
  async use(id: string, text: string, asker?: Asker): Promise<string> {
    const object = this.#known.get(id)?.object;
    if (!object) throw new Error("This tool is not there any more");
    const { promise, resolve, reject } = Promise.withResolvers<string>();
    const early = new Map<string, { text: string; problem: string }>();
    let use = "";
    const finish = ({ text, problem }: { text: string; problem: string }) => (problem ? reject(new Error(problem)) : resolve(text));
    const stop = object.events.finished.subscribe(({ use: ended, text = "", problem = "" }) => {
      if (ended === use) finish({ text, problem });
      else if (!use) early.set(ended, { text, problem });
    });
    const timer = setInterval(() => {
      if (!this.#known.get(id)?.object.online) reject(new Error("The flow was stopped before it answered"));
    }, CHECK_MS);
    try {
      ({ use } = await (asker ? object.as(asker) : object).calls.use({ text }));
      const result = early.get(use);
      if (result) finish(result);
      return await promise;
    } finally {
      stop();
      clearInterval(timer);
    }
  }
}

/** Models accept only these characters. The prefix keeps it apart from the tools of the harness. */
function toolName(title: string): string {
  const words = title
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .match(/[a-z0-9]+/g);
  return `flow_${words?.join("_") ?? "tool"}`.slice(0, 50);
}
