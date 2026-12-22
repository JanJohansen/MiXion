// The tools that an agent makes flows with (DESIGN 11.10). It only changes drafts, which do nothing. A
// person is asked each time before one is deployed, and saves the code that an agent has written.

import { isEqual, isPlainObject, type Json, MixionError, own, parseDefinition, type PortType, type ResolvedType } from "@mixion/core";
import type { Asker, DefinitionOf, RemoteObject, ValueOf } from "@mixion/sdk";
import { canBeNode, type Catalog, findNodes, portsText, splitType } from "./flow-catalog";
import { contentOf, type Content, differences, type Link, type Node, splitEnd } from "./flow-content";
import { actingOn, fitValue, type House, type Right, type Rules } from "./house";
import type { AgentTool, Allow, WrittenCode } from "./program";

type FlowObject = RemoteObject<DefinitionOf<"Flow@1">>;
export type FlowMode = NonNullable<ValueOf<DefinitionOf<"Agent@1">["ins"]["flows"]>>;

/** What a model must know to make flows. The skill has examples. */
export const ABOUT_FLOWS = `You can make flows, which run in MiXion by themselves: nodes, and links between them. Make one when somebody wants something to happen later or every time, such as "turn on the lamp when somebody walks by".
1. Look for the devices and the node types with flow_nodes. Use only ids and ports that it has told you.
2. Make a draft with flow_draft, and correct it until there are no errors. A draft does nothing.
3. Tell shortly what the flow will do, and use flow_deploy. A person sees what is new and decides.
To change a flow, read it with flow_read first. Only if no node type fits, write a small one with flow_code.`;

const NODE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const CODE_TYPE = /^(function|script)\.[A-Za-z0-9]+@\d+$/;
/** How long the agent waits for the app Flows. */
const LONGEST_MS = 3000;

const text = (description: string) => ({ type: "string", description });
const schema = (properties: Record<string, object>, required: string[] = []) => ({ type: "object" as const, properties, required });
const LINKS = {
  type: "array",
  items: schema(
    {
      from: text('A node and its output, event or call output, such as "motion.active"'),
      to: text('A node and its input or call, such as "delay.input"'),
    },
    ["from", "to"],
  ),
};
const PORTS = { type: "object", description: 'By name, each a type or { "type": "number", "description": "…" }' };

export class FlowAuthor {
  /** What the session knows about each flow. If somebody has changed it since, it must be read again. */
  readonly #seen = new Map<string, Content>();

  constructor(
    readonly house: House,
    readonly catalog: Catalog,
  ) {}

  /** Somebody who may not change flows gets no tools for that. */
  async modeFor(mode: FlowMode, asker: Asker): Promise<FlowMode> {
    if (mode !== "draft") return mode;
    const maker = await this.catalog.maker().catch(() => null); // The tools tell that Flows is not running.
    return maker && !(await asker.may("edit", [maker.id])).has(maker.id) ? "read" : mode;
  }

  tools(rules: Rules, mode: FlowMode, asker?: Asker): AgentTool[] {
    const right: Right = { rules, ...(asker && { asker }) };
    if (mode === "off") return [];
    const nodes: AgentTool = {
      name: "flow_nodes",
      description:
        "Find what a flow can consist of: devices in this home, and node types, such as delays and conditions. It tells their ports. " +
        "What fits most of the words comes first.",
      parameters: schema({ words: text('Such as "motion sensor hall" or "wait some time". Leave it out to see all node types') }),
      describe: ({ words }) => `Look for nodes${words ? `: ${words}` : ""}`,
      run: async ({ words }) => findNodes(String(words ?? ""), { house: this.house, catalog: this.catalog, seen: await this.house.seen(right) }),
    };
    const read: AgentTool = {
      name: "flow_read",
      description: "Read a flow: its nodes, links and errors. Without an id, it lists all flows.",
      parameters: schema({ flow: text('Its id, such as "plugin-flow/hall"') }),
      describe: ({ flow }) => (flow ? `Read the flow ${flow}` : "List the flows"),
      run: ({ flow }) => (flow ? this.#read(right, flow) : this.#list()),
    };
    if (mode === "read") return [nodes, read];
    const draft: AgentTool = {
      name: "flow_draft",
      isChange: true,
      description:
        "Make a new flow, or change the draft of one. Only give what is new or different. Nothing runs before flow_deploy. " +
        "It answers with what is wrong, if anything is.",
      parameters: schema({
        flow: text("The id of the flow to change. Leave it out for a new flow"),
        name: text("What a new flow is called"),
        nodes: {
          type: "object",
          description:
            'By a short id. { "object": "<id of a device>" }, or { "create": "time.OffDelay@1", "ins": { "seconds": 120 } } for a node type with its settings. null removes a node',
        },
        links: { ...LINKS, description: "New links" },
        removeLinks: { ...LINKS, description: "Links to remove" },
      }),
      describe: ({ flow, name }) => (flow ? `Change the draft of ${flow}` : `Make a draft of a new flow${name ? `: ${name}` : ""}`),
      run: (args) => this.#draft(right, args),
    };
    const deploy: AgentTool = {
      name: "flow_deploy",
      isChange: true,
      description: "Run the draft of a flow. A person sees what is different, and decides.",
      parameters: schema({ flow: text("Its id") }, ["flow"]),
      describe: ({ flow }) => `Deploy the flow ${flow}`,
      run: ({ flow }, allow) => this.#deploy(right, flow, allow),
    };
    const code: AgentTool = {
      name: "flow_code",
      isChange: true,
      description:
        "Write a new node type in TypeScript, when no other fits. A person reads it and saves it. " +
        "A function computes its outputs each time an input changes: `return { output: ins.a + ins.b };`. " +
        "A script runs once when the node starts, and can wait and remember: `ins.input.onChange((value) => outs.output.set(value));`. " +
        "Its calls return their results: `calls.ask.handle(async ({ text }) => ({ text: (await callers.ask({ text })).text }));`.",
      parameters: schema(
        {
          kind: { type: "string", enum: ["function", "script"] },
          name: text('Letters and digits, beginning with a capital letter, such as "DewPoint"'),
          description: text("What it is for, in one sentence for people"),
          ins: PORTS,
          outs: PORTS,
          events: { type: "object", description: 'Only for a script: { "rang": { "data": { "text": "string" } } }' },
          calls: { type: "object", description: 'Only for a script: { "ask": { "args": { "text": "string" }, "result": { "text": "string" }, "seconds": 60 } }. A call without a result only has "args"' },
          callers: { type: "object", description: 'Only for a script, the calls that it makes itself through a link: { "ask": { "args": { "text": "string" }, "result": { "text": "string" } } }' },
          code: text("The body, without a function around it"),
        },
        ["kind", "name", "description", "outs", "code"],
      ),
      describe: ({ kind, name }) => `Write the ${kind} ${name}`,
      run: (args, allow) => this.#code(args, allow),
    };
    return [nodes, read, draft, deploy, code];
  }

  // --- Reading ---

  async #flows(): Promise<FlowObject[]> {
    const isFlow = ({ descriptor }: RemoteObject) => descriptor.lineage.includes("Flow@1");
    return (await this.house.all()).filter(isFlow) as unknown as FlowObject[];
  }

  async #flow(id: unknown): Promise<FlowObject> {
    const flows = await this.#flows();
    const flow = flows.find((flow) => flow.id === id) ?? flows.find(({ descriptor }) => descriptor.name === id);
    if (!flow) throw new Error(`There is no flow "${id}". Use flow_read without an id to see them`);
    if (!flow.online) throw new Error("The app Flows is not running");
    return flow;
  }

  async #list(): Promise<string> {
    const flows = await this.#flows();
    const list = flows.map(async ({ id, descriptor, outs, online }) => ({
      flow: id,
      name: descriptor.name,
      status: online ? await outs.status.get() : "offline",
    }));
    return flows.length === 0 ? "There are no flows yet." : JSON.stringify(await Promise.all(list));
  }

  async #read(right: Right, id: unknown): Promise<string> {
    const flow = await this.#flow(id);
    const [draft, active, status, errors] = await Promise.all([
      flow.ins.draft.get(),
      flow.outs.active.get(),
      flow.outs.status.get(),
      this.#problemsOf(flow),
    ]);
    const content = contentOf(draft);
    this.#seen.set(flow.id, content);
    const names = new Map((await this.house.seen(right)).map(({ object }) => [object.id, object.name]));
    const nodes = Object.entries(content.nodes).map(([id, node]) => {
      if (!node.object) return [id, node];
      const name = names.get(node.object);
      return [id, name === undefined ? { object: "a device that you may not use" } : { object: node.object, name: node.name || name }];
    });
    return JSON.stringify({
      flow: flow.id,
      name: flow.descriptor.name,
      status,
      isDeployed: active !== null && isEqual(content as unknown as Json, contentOf(active) as unknown as Json),
      nodes: Object.fromEntries(nodes),
      links: Object.values(content.links).map(({ from, to }) => ({ from, to })),
      ...(errors && { errors }),
    });
  }

  /** In what runs, and in the draft if the place begins with "draft.". Undefined if there are none. */
  async #problemsOf(flow: FlowObject, isWanted = (_place: string) => true): Promise<Record<string, string> | undefined> {
    const all = Object.entries((await flow.outs.errors.get()) ?? {}).filter(([place]) => isWanted(place));
    return all.length > 0 ? Object.fromEntries(all) : undefined;
  }

  // --- Drafts ---

  async #draft(right: Right, args: Record<string, unknown>): Promise<string> {
    const flow = args.flow ? await this.#flow(args.flow) : null;
    const before = flow ? this.#seen.get(flow.id) : { nodes: {}, links: {} };
    if (!before) throw new Error("Read the flow with flow_read first");
    const after = await this.#changed(right, before, args);
    if (isEqual(after as unknown as Json, before as unknown as Json)) throw new Error("This changes nothing. Give nodes or links");
    if (flow) return this.#save(right, flow, before, after);

    const name = String(args.name ?? "").trim() || "New flow";
    const made = await actingOn(await this.catalog.maker(), right).calls.make({ name, draft: after });
    return this.#saved(made.flow, after, made.errors);
  }

  async #save(right: Right, flow: FlowObject, from: Content, to: Content): Promise<string> {
    const { errors } = await actingOn(flow, right).calls.changeDraft({ from, to }).catch((error: Error) => {
      this.#seen.delete(flow.id);
      throw new Error(`${error.message}. Read the flow again`);
    });
    return this.#saved(flow.id, to, errors);
  }

  #saved(flow: string, content: Content, errors: Record<string, string>): string {
    this.#seen.set(flow, content);
    const hasErrors = Object.keys(errors).length > 0;
    return JSON.stringify({
      flow,
      ...(hasErrors && { errors }),
      next: hasErrors ? "Correct the errors with flow_draft, with this id" : "The draft has no errors. Nothing runs before flow_deploy",
    });
  }

  /** The flow with what the agent wants. What it may not do is refused here, whatever the model says. */
  async #changed(right: Right, before: Content, given: Record<string, unknown>): Promise<Content> {
    const nodes = { ...before.nodes };
    let links = { ...before.links };
    for (const [id, value] of Object.entries(byId(parsed(given.nodes)))) {
      if (!NODE_ID.test(id)) throw new Error(`The id "${id}" must be letters, digits, _ and -`);
      if (value === null) {
        delete nodes[id];
        links = Object.fromEntries(Object.entries(links).filter(([, { from, to }]) => splitEnd(from).node !== id && splitEnd(to).node !== id));
      } else nodes[id] = await this.#node(right, id, before.nodes[id], value);
    }
    const isLink = (a: Link) => (b: Link) => a.from === b.from && a.to === b.to;
    for (const link of linksOf(given.removeLinks)) {
      if (!Object.values(before.links).some(isLink(link))) throw new Error(`There is no link from ${link.from} to ${link.to}`);
      links = Object.fromEntries(Object.entries(links).filter(([, other]) => !isLink(link)(other)));
    }
    let number = 1;
    for (const link of linksOf(given.links)) {
      if (Object.values(links).some(isLink(link))) continue;
      while (Object.hasOwn(links, `l${number}`) || Object.hasOwn(before.links, `l${number}`)) number++;
      links[`l${number}`] = link;
    }
    const after = { nodes, links };
    await this.#checkLinks(right, before, after);
    return after;
  }

  async #node(right: Right, id: string, before: Node | undefined, value: unknown): Promise<Node> {
    if (!isPlainObject(value)) throw new Error(`The node "${id}" must be an object with "object" or "create"`);
    const { object, create, ins, name } = value;
    const title = typeof name === "string" && name.trim() ? name.trim() : before?.name;
    const named = title ? { name: title } : {};
    if (object || (!create && before?.object)) {
      const wanted = String(object || before!.object);
      if (wanted !== before?.object && !(await this.house.seen(right)).some(({ object }) => object.id === wanted)) {
        throw new Error(`There is no object "${wanted}". Use flow_nodes to get the ids`);
      }
      if (isPlainObject(ins) && Object.keys(ins).length > 0) {
        throw new Error(`"${id}" is a device, so it has no settings here. Link a value to it, such as from a Constant`);
      }
      return { object: wanted, ...named };
    }
    const kind = create ?? before?.create;
    if (!kind) throw new Error(`The node "${id}" needs "object" or "create"`);
    const type = await this.#typeOf(String(kind), before?.create);
    const settings: Record<string, Json> = type.id === before?.create ? { ...(before.ins as Record<string, Json>) } : {};
    for (const [port, setting] of Object.entries(isPlainObject(ins) ? ins : {})) {
      const wanted = own(type.ins, port);
      if (!wanted) throw new Error(`${type.id} has no input "${port}". It has: ${Object.keys(type.ins).join(", ") || "none"}`);
      if (setting === null) delete settings[port];
      else settings[port] = await this.#setting(right, `${id}.${port}`, wanted, setting);
    }
    return { create: type.id, ...named, ...(Object.keys(settings).length > 0 && { ins: settings }) };
  }

  async #setting(right: Right, place: string, type: PortType, value: unknown): Promise<Json> {
    // What a type variable stands for is decided by the links, and checked together with them.
    if (type.type.startsWith("$")) return value as Json;
    let fitting: Json;
    try {
      fitting = fitValue(type, value);
    } catch (error) {
      throw new Error(`${place}: ${(error as Error).message}`);
    }
    const refs = [...refsIn(type, fitting)];
    const seen = refs.length > 0 ? await this.house.seen(right) : [];
    for (const ref of refs) {
      if (!seen.some(({ object, canChange }) => object.id === ref && canChange)) throw new Error(`${place}: you may not use "${ref}"`);
    }
    return fitting;
  }

  /** "time.OffDelay@1", but models also leave out the version or the package. */
  async #typeOf(wanted: string, before: string | undefined): Promise<ResolvedType> {
    if (wanted === before) return this.house.describe(wanted);
    const name = splitType(wanted).name.toLowerCase();
    const offers = (await this.catalog.list()).map(({ type }) => ({ type, name: splitType(type).name.toLowerCase() }));
    const ends = offers.filter((other) => other.name.endsWith(`.${name}`));
    const found = offers.find((other) => other.name === name) ?? (ends.length === 1 ? ends[0] : undefined);
    const type = found && (await this.house.describe(found.type));
    if (!type || !canBeNode(type)) throw new Error(`There is no node type "${wanted}". Use flow_nodes to find one`);
    return type;
  }

  /** What people have linked stays as it is. Everything else must be allowed for the agent itself. */
  async #checkLinks(right: Right, before: Content, after: Content): Promise<void> {
    // With the devices, since a node can have been given another one.
    const keyOf = ({ nodes }: Content, { from, to }: Link) =>
      JSON.stringify([from, to, ...[from, to].map((end) => nodes[splitEnd(end).node]?.object ?? "")]);
    const known = new Set(Object.values(before.links).map((link) => keyOf(before, link)));
    const added = Object.values(after.links).filter((link) => !known.has(keyOf(after, link)));
    if (added.length === 0) return;
    const seen = new Map((await this.house.seen(right)).map(({ object, canChange }) => [object.id, { name: object.name, canChange }]));
    for (const link of added) {
      for (const side of ["from", "to"] as const) {
        const { node } = splitEnd(link[side]);
        const found = own(after.nodes, node);
        if (!found) throw new Error(`There is no node "${node || link[side]}" for the link from ${link.from} to ${link.to}`);
        if (!found.object) continue;
        const about = seen.get(found.object);
        if (!about) throw new Error(`You may not use the device of the node "${node}"`);
        if (side === "to" && !about.canChange) throw new Error(`You may only read ${about.name}, so nothing can be linked to it`);
      }
    }
  }

  // --- Deploying ---

  async #deploy(right: Right, id: unknown, allow: Allow): Promise<string> {
    const flow = actingOn(await this.#flow(id), right);
    const { name } = flow.descriptor;
    const [draft, active] = [contentOf(await flow.ins.draft.get()), await flow.outs.active.get()];
    const { errors } = await flow.calls.changeDraft({ from: draft, to: draft });
    if (Object.keys(errors).length > 0) {
      throw new Error(`The draft has errors, so it cannot be deployed: ${JSON.stringify(errors)}`);
    }
    const before = active && contentOf(active);
    const isSame = before !== null && isEqual(before as unknown as Json, draft as unknown as Json);
    if (isSame && (await flow.outs.status.get()) !== "stopped") return "It runs like this already.";
    const text = await this.#differences(before ?? { nodes: {}, links: {} }, draft);
    const title = before ? `Deploy the changed flow "${name}"?` : `Deploy the new flow "${name}"?`;
    await allow({ title, text, kind: `flow ${flow.id}`, needsSystem: false, isOnce: true });
    try {
      // What was agreed to is what is deployed.
      await flow.calls.deployDraft({ draft });
    } catch (error) {
      throw new Error(`It was not deployed: ${(error as Error).message}`);
    }
    const status = await settled(flow);
    if (status === "running") return "Done. The flow runs now.";
    const wrong = await this.#problemsOf(flow, (place) => !place.startsWith("draft."));
    return `It was deployed, and its status is "${status}". ${wrong ? JSON.stringify(wrong) : ""}`.trim();
  }

  /** For the person who decides, so this also names devices that the agent may not know about. */
  async #differences(before: Content, after: Content): Promise<string> {
    const names = new Map((await this.house.all()).map(({ id, descriptor }) => [id, descriptor.name]));
    const labels = new Map((await this.catalog.list()).map(({ type, label }) => [splitType(type).name, label]));
    return differences(before, after, ({ name, object, create = "" }) => {
      return name || (object ? (names.get(object) ?? object) : labels.get(splitType(create).name)) || create;
    });
  }

  // --- Code ---

  async #code(args: Record<string, unknown>, allow: Allow): Promise<string> {
    const kind = args.kind === "script" ? "script" : "function";
    const name = String(args.name ?? "").trim();
    if (!/^[A-Z][A-Za-z0-9]{0,63}$/.test(name)) throw new Error("The name must begin with a capital letter, and have only letters and digits");
    const ports = (given: unknown): Record<string, Json> => {
      const value = parsed(given) ?? {};
      if (!isPlainObject(value)) throw new Error('The ports must be an object, such as { "input": "number" }');
      return value as Record<string, Json>;
    };
    const isScript = kind === "script";
    const written: WrittenCode = {
      kind,
      name,
      ins: ports(args.ins),
      outs: ports(args.outs),
      events: isScript ? ports(args.events) : {},
      calls: isScript ? ports(args.calls) : {},
      callers: isScript ? ports(args.callers) : {},
      code: String(args.code ?? ""),
    };
    const { ins, outs, events, calls, callers } = written;
    if (!isScript && Object.keys(outs).length === 0) throw new Error("A function needs at least one output");
    try {
      parseDefinition({ name: `${kind}.${name}`, version: 1, ins, outs, events, calls, callers });
    } catch (error) {
      throw new Error(`The ports are not right: ${explain(error)}`);
    }
    checkSyntax(written.code);

    const isKnown = (await this.catalog.list()).some(({ type }) => splitType(type).name === `${kind}.${name}`);
    const title = isKnown ? `Save a new version of the ${kind} ${name}?` : `Save the new ${kind} ${name}?`;
    const text = String(args.description ?? "").trim();
    const type = await allow({ title, text, kind: `code ${name}`, needsSystem: false, isOnce: true, code: written });
    if (!type || !CODE_TYPE.test(type)) throw new Error("It was not saved");
    const known = await this.house.describe(type);
    // The app Flows tells about new node types after a moment.
    await soonTrue(async () => (await this.catalog.list()).some((offered) => offered.type === type));
    return `Done. A person saved it. Use it in flow_draft with "create": "${type}". Its ports: ${JSON.stringify(portsText(known, true))}`;
  }
}

/** Only finds mistakes in how it is written. The code never runs here. */
function checkSyntax(code: string): void {
  try {
    new Bun.Transpiler({ loader: "ts" }).transformSync(`async function run() {\n${code}\n}`);
  } catch (error) {
    const [first] = error instanceof AggregateError ? error.errors : [error];
    const line = first?.position?.line ? ` in line ${first.position.line - 1}` : "";
    throw new Error(`The code has a mistake${line}: ${first?.message ?? error}`);
  }
}

function explain(error: unknown): string {
  const problems = error instanceof MixionError ? (error.problems ?? []) : [];
  return problems.length > 0 ? problems.map(({ path, message }) => `${path} ${message}`.trim()).join("; ") : (error as Error).message;
}

/** The ids of all objects in a value, such as a setting that chooses a device. */
function* refsIn(type: PortType, value: Json): Generator<string> {
  if (type.type === "ref" && typeof value === "string" && value) yield value;
  if (type.type === "list" && Array.isArray(value)) for (const item of value) yield* refsIn(type.items, item);
  if (!isPlainObject(value)) return;
  if (type.type === "map") for (const item of Object.values(value)) yield* refsIn(type.items, item as Json);
  if (type.type === "struct") {
    for (const [name, field] of Object.entries(type.fields)) if (Object.hasOwn(value, name)) yield* refsIn(field, value[name] as Json);
  }
}

/** Models sometimes send JSON as a text. */
export function parsed(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

/** A list of nodes, each with an id, is also understood. */
function byId(value: unknown): Record<string, unknown> {
  if (Array.isArray(value)) return Object.fromEntries(value.filter(isPlainObject).map(({ id, ...node }) => [String(id), node]));
  if (value === undefined || value === null) return {};
  if (!isPlainObject(value)) throw new Error('"nodes" must be an object, with a short id for each node');
  return value;
}

function linksOf(given: unknown): Link[] {
  const value = parsed(given) ?? [];
  if (!Array.isArray(value)) throw new Error('Links must be a list, such as [{ "from": "motion.active", "to": "lamp.on" }]');
  return value.map((item) => {
    const [from, to] = typeof item === "string" ? item.split(/\s*(?:->|→)\s*/) : [item?.from, item?.to];
    if (typeof from !== "string" || typeof to !== "string") throw new Error('Each link needs "from" and "to", such as "motion.active" and "lamp.on"');
    // "motion.outs.active" is how ports are written elsewhere.
    const plain = (end: string) => end.trim().replace(/\.(ins|outs|events|calls)\./, ".");
    return { from: plain(from), to: plain(to) };
  });
}

async function settled(flow: FlowObject): Promise<string> {
  let status = "starting";
  await soonTrue(async () => {
    status = (await flow.outs.status.get()) ?? "starting";
    return !["starting", "stopped"].includes(status);
  });
  return status;
}

/** Returns when it is true, or when it has taken too long. */
async function soonTrue(condition: () => Promise<boolean>): Promise<void> {
  const end = Date.now() + LONGEST_MS;
  while (!(await condition()) && Date.now() < end) await new Promise((resolve) => setTimeout(resolve, 50));
}
