// The tools that an agent makes dashboards with (DESIGN 14.16). It says what the tiles show, and the app
// Dashboards works out how they look and where they are. A person is asked before anything is changed.

import { isEqual, isPlainObject, type Json, own } from "@mixion/core";
import type { DefinitionOf, RemoteObject, ValueOf } from "@mixion/sdk";
import { parsed } from "./flow-author";
import { accessTo, actingOn, type House, type Right } from "./house";
import type { AgentTool, Allow } from "./program";

type DashboardObject = RemoteObject<DefinitionOf<"Dashboard@1">>;
type Maker = RemoteObject<DefinitionOf<"Dashboards@1">>;
type Content = ValueOf<DefinitionOf<"Dashboard@1">["ins"]["content"]>;
type Tile = NonNullable<Content["tiles"]>[string];
type Wishes = Parameters<Maker["calls"]["arrange"]>[0]["tiles"];

const TYPE = "Dashboard@1";
const HIDDEN = "something that you may not use";

const text = (description: string) => ({ type: "string", description });
const pair = (description: string) => ({ type: "array", items: { type: "integer" }, description });
const DASHBOARD = text('Its id, such as "plugin-dashboard/kitchen"');

export class DashboardAuthor {
  /** What the session knows about each. If somebody has changed one since, it must be read again. */
  readonly #seen = new Map<string, Content>();

  constructor(readonly house: House) {}

  /** None for somebody who may not change dashboards, or an agent that may only read. */
  async tools(right: Right): Promise<AgentTool[]> {
    const canChange = Object.values(right.rules).some(({ access }) => access === "ask" || access === "use");
    const maker = canChange ? await this.#maker() : null;
    if (!maker || (right.asker && !(await right.asker.may("edit", [maker.id])).has(maker.id))) return [];
    const read: AgentTool = {
      name: "dashboard_read",
      description: "Read the tiles of a dashboard, which is a page for people. Without an id, it lists all dashboards.",
      parameters: { type: "object", properties: { dashboard: DASHBOARD }, required: [] },
      describe: ({ dashboard }) => (dashboard ? `Read the dashboard ${dashboard}` : "List the dashboards"),
      run: ({ dashboard }) => (dashboard ? this.#read(right, dashboard) : this.#list(right)),
    };
    const change: AgentTool = {
      name: "dashboard_change",
      isChange: true,
      description:
        "Make a dashboard, or change the tiles of one. A person sees what is different, and decides. Use mixion_find first, for the ids of objects. " +
        "Only give tiles that are new or different. To change a dashboard, read it with dashboard_read first.",
      parameters: {
        type: "object",
        properties: {
          dashboard: { ...DASHBOARD, description: "The id of the one to change. Leave it out for a new dashboard" },
          name: text("What a new dashboard is called"),
          tiles: {
            type: "object",
            description:
              "By a short id of your own. null removes a tile. Each has one of these: " +
              '{ "object": "<id>" } for a device or a group with scenes, with the controls that fit it; ' +
              '{ "object": "<id>", "port": "temperature" } for one value; ' +
              '{ "graph": ["<id>#temperature", "<id>#humidity"], "hours": 24 }; ' +
              '{ "button": "Good night" } or { "text": "Message" }, which do nothing until a flow uses them',
            additionalProperties: {
              type: ["object", "null"],
              properties: {
                object: text("The id of what it shows"),
                port: text("Only this output of it"),
                graph: { type: "array", items: { type: "string" }, description: "Outs that are numbers" },
                hours: { type: "number", description: "How far back the graph begins" },
                button: text("What is written on a button for flows"),
                text: text("The name of a text that a flow sets"),
                name: text("Only if it should not have the name of the object"),
                at: pair("Column 0 to 11 and row. Leave it out for the first place with room"),
                size: pair("Columns and rows. The page has 12 columns. Leave it out for the usual size"),
              },
            },
          },
        },
        required: ["tiles"],
      },
      describe: ({ dashboard, name }) => (dashboard ? `Change the dashboard ${dashboard}` : `Make the dashboard ${name ?? ""}`.trim()),
      run: (args, allow) => this.#change(right, args, allow),
    };
    return [read, change];
  }

  async #maker(): Promise<Maker | null> {
    const found = (await this.house.all()).find(({ descriptor }) => descriptor.lineage.includes("Dashboards@1") && descriptor.online);
    return (found as unknown as Maker | undefined) ?? null;
  }

  async #dashboards(right: Right): Promise<DashboardObject[]> {
    const seen = (await this.house.seen(right)).filter(({ object }) => object.descriptor.lineage.includes(TYPE));
    return seen.map(({ object }) => object as unknown as DashboardObject);
  }

  async #dashboard(right: Right, id: unknown): Promise<DashboardObject> {
    const all = await this.#dashboards(right);
    const found = all.find((object) => object.id === id) ?? all.find(({ name }) => name === id);
    if (!found) throw new Error(`There is no dashboard "${id}". Use dashboard_read without an id to see them`);
    return found;
  }

  async #list(right: Right): Promise<string> {
    const all = await this.#dashboards(right);
    return all.length === 0 ? "There are no dashboards yet." : JSON.stringify(all.map(({ id, name, descriptor: { description } }) => ({ dashboard: id, name, ...(description && { description }) })));
  }

  async #read(right: Right, id: unknown): Promise<string> {
    const dashboard = await this.#dashboard(right, id);
    const content = (await dashboard.ins.content.get()) ?? {};
    this.#seen.set(dashboard.id, content);
    return JSON.stringify({ dashboard: dashboard.id, name: dashboard.name, ...(await this.#tell(right, content)) });
  }

  /** As the agent gives them itself. What it may not see has no id. */
  async #tell(right: Right, { look, tiles = {}, grid = {} }: Content): Promise<object> {
    const names = new Map((await this.house.seen(right)).map(({ object }) => [object.id, object.name]));
    const about = ({ kind, object = "", port = "", ports = [], hours, name = "" }: Tile): object => {
      const named = name ? { name } : {};
      if (kind === "panel") return { panel: name };
      if (kind === "button" || kind === "text") return { [kind]: name, port };
      if (kind === "graph") return { graph: ports.map((line) => (names.has(splitLine(line).object) ? line.replace("#outs.", "#") : HIDDEN)), hours, ...named };
      if (!names.has(object)) return { object: HIDDEN };
      return { object, name: name || names.get(object), ...(kind === "value" && { port: port.replace(/^outs\./, "") }) };
    };
    const list = Object.entries(tiles).map(([id, tile]) => {
      const [x, y, w, h] = own(grid, id) ?? [];
      const isInside = tile.kind !== "panel" && tile.panel && own(tiles, tile.panel)?.kind === "panel";
      return [id, { ...about(tile), ...(isInside && { in: tile.panel }), ...(look !== "free" && h !== undefined && { at: [x, y], size: [w, h] }) }];
    });
    const notes = [
      ...(look === "free" ? ["Its tiles are placed freely by people, so leave out at and size"] : []),
      ...(Object.values(tiles).some(({ kind }) => kind === "panel")
        ? ['A panel holds the tiles that are "in" it, and their places are counted from its corner. Only people make panels, and move tiles in and out']
        : []),
    ];
    return { ...(notes.length > 0 && { note: notes.join(". ") }), tiles: Object.fromEntries(list) };
  }

  async #change(right: Right, args: Record<string, unknown>, allow: Allow): Promise<string> {
    const { asker } = right;
    const dashboard = args.dashboard ? await this.#dashboard(right, args.dashboard) : null;
    const name = dashboard?.name ?? (String(args.name ?? "").trim() || "Dashboard");
    const access = accessTo(dashboard?.descriptor ?? { id: "", lineage: [TYPE], labels: {} }, right.rules);
    if (access !== "ask" && access !== "use") throw new Error(dashboard ? `You may only read ${name}` : "You may not make dashboards");
    const [action, what] = dashboard ? (["edit", dashboard.id] as const) : (["create", TYPE] as const);
    if (asker && !(await asker.may(action, [what])).has(what)) {
      throw new Error(`Whoever asks you may not ${dashboard ? `change ${name}` : "make dashboards"}, so you may not do it for them`);
    }
    const before = dashboard ? this.#seen.get(dashboard.id) : {};
    if (!before) throw new Error("Read the dashboard with dashboard_read first");

    const { wishes, remove } = wishesIn(args.tiles);
    await this.#checkObjects(right, wishes);
    const maker = await this.#maker();
    if (!maker) throw new Error("The app Dashboards is not running");
    const { content } = await actingOn(maker, right).calls.arrange({ content: before, tiles: wishes, remove });
    if (isSame(content.tiles, before.tiles) && isSame(content.grid, before.grid)) throw new Error("This changes nothing. Give tiles that are new or different");

    const title = dashboard ? `Change the dashboard "${name}"?` : `Make the dashboard "${name}"?`;
    const text = await this.#differences(before, content);
    await allow({ title, text, kind: dashboard ? `edit ${dashboard.id}` : "make a dashboard", needsSystem: false, isOnce: !dashboard });

    // What was agreed to is what is saved.
    let id: string;
    if (dashboard) {
      id = dashboard.id;
      if (!isSame(await dashboard.ins.content.get(), before)) {
        this.#seen.delete(id);
        throw new Error("Somebody has changed the dashboard since you read it. Read it again");
      }
      await actingOn(dashboard, right).ins.content.set(content);
    } else {
      const options = { name, ins: { content: content as Json } };
      id = asker ? await asker.create(TYPE, options) : (await this.house.hub.create(TYPE, options)).id;
    }
    this.#seen.set(id, content);
    return `Done. People find it in the app Dashboards. ${JSON.stringify({ dashboard: id, ...(await this.#tell(right, content)) })}`;
  }

  /** A page shows everybody only what they may see. This is so that an agent does not learn about the rest. */
  async #checkObjects(right: Right, wishes: Wishes): Promise<void> {
    const seen = new Set((await this.house.seen(right)).map(({ object }) => object.id));
    for (const { object, graph = [] } of Object.values(wishes)) {
      for (const id of [...(object ? [object] : []), ...graph.map((line) => splitLine(line).object)]) {
        if (!seen.has(id)) throw new Error(`There is no object "${id}". Use mixion_find to get the ids`);
      }
    }
  }

  /** For the person who decides, so this also names what the agent may not know about. */
  async #differences(before: Content, after: Content): Promise<string> {
    const names = new Map((await this.house.all()).map(({ id, name }) => [id, name]));
    const line = (line: string) => `${names.get(splitLine(line).object) ?? splitLine(line).object}: ${splitLine(line).port}`;
    const about = ({ kind, object = "", port = "", ports = [], name = "" }: Tile): string => {
      if (kind === "button" || kind === "text") return `${name} (a ${kind} for flows)`;
      if (kind === "panel") return `${name} (a panel)`;
      if (kind === "graph") return `${name ? `${name}, a` : "A"} graph of ${ports.map(line).join(", ")}`;
      const title = names.get(object) ?? object;
      const shows = kind === "value" && port ? `: ${port.replace(/^outs\./, "")}` : "";
      return name && name !== title ? `${name} (${title}${shows})` : title + shows;
    };
    const [old, now] = [before.tiles ?? {}, after.tiles ?? {}];
    const isAt = (id: string) => isSame(before.grid?.[id], after.grid?.[id]);
    const changed = Object.entries(now).filter(([id, tile]) => own(old, id) && !isSame(old[id], tile));
    const moved = Object.keys(now).filter((id) => own(old, id) && !isAt(id)).length;
    const part = (title: string, lines: string[]) => (lines.length > 0 ? [`${title}:\n${lines.map((line) => `  ${line}`).join("\n")}`] : []);
    return [
      ...part("New", Object.entries(now).filter(([id]) => !own(old, id)).map(([, tile]) => about(tile))),
      ...part("Changed", changed.map(([id, tile]) => (about(old[id]!) === about(tile) ? about(tile) : `${about(old[id]!)} → ${about(tile)}`))),
      ...part("Removed", Object.entries(old).filter(([id]) => !own(now, id)).map(([, tile]) => about(tile))),
      ...(moved > 0 ? [`${moved === 1 ? "1 tile gets" : `${moved} tiles get`} another place or size`] : []),
    ].join("\n\n");
  }
}

const isSame = (a: unknown, b: unknown) => isEqual((a ?? {}) as Json, (b ?? {}) as Json);

/** "garden/sensor#outs.temperature", but models also write "garden/sensor.temperature". */
function splitLine(line: string): { object: string; port: string } {
  const at = line.includes("#") ? line.indexOf("#") : line.lastIndexOf(".");
  return at < 0 ? { object: line, port: "" } : { object: line.slice(0, at).replace(/\.outs$/, ""), port: line.slice(at + 1).replace(/^outs\./, "") };
}

/** A model can give what it likes, so everything is looked at. */
function wishesIn(given: unknown): { wishes: Wishes; remove: string[] } {
  const value = parsed(given);
  const byId = Array.isArray(value) ? Object.fromEntries(value.map((tile, index) => [String(tile?.id ?? `tile${index + 1}`), tile])) : value;
  if (!isPlainObject(byId)) throw new Error('"tiles" must be an object, with a short id for each tile');
  const wishes: Wishes = {};
  const remove: string[] = [];
  for (const [id, tile] of Object.entries(byId)) {
    if (tile === null) {
      remove.push(id);
      continue;
    }
    if (!isPlainObject(tile)) throw new Error(`The tile "${id}" must be an object, such as { "object": "<id>" }`);
    const words = (name: string) => (typeof tile[name] === "string" ? (tile[name] as string).trim() : "");
    const cells = (name: "at" | "size"): number[] => {
      const pair = parsed(tile[name]);
      if (pair === undefined || pair === null) return [];
      if (Array.isArray(pair) && pair.length === 2 && pair.every(Number.isInteger)) return pair as number[];
      throw new Error(`The tile "${id}": "${name}" must be two whole numbers, such as ${name === "at" ? "[0, 2]" : "[6, 4]"}`);
    };
    const lines = parsed(tile.graph) ?? [];
    const graph = (Array.isArray(lines) ? lines : [lines]).map((line) => {
      const { object, port } = splitLine(String(line));
      return `${object}#outs.${port}`;
    });
    const [button, text] = [words("button"), words("text")];
    wishes[id] = {
      object: words("object"),
      port: words("port"),
      graph,
      hours: Number(tile.hours) || 0,
      forFlows: button ? "button" : text ? "text" : "none",
      name: button || text || words("name"),
      at: cells("at"),
      size: cells("size"),
    };
  }
  return { wishes, remove };
}
