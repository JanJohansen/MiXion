// The pretended home of scripts/flow-models with the program of the app Dashboards, where a model can
// make dashboards, and a check can see what is on them.

import { shareArranger } from "../../apps/dashboard/server/arranger";
import { startDashboards } from "../../apps/dashboard/server/dashboards";
import type { Content, TileContent } from "../../apps/dashboard/shared/tiles";
import type { AgentTool, Allow } from "../../packages/agent/src";
import { Home, type More, RULES } from "../flow-models/home";
import type { Task } from "./tasks";

const MORE: More = {
  types: [
    {
      name: "acme.Air",
      description: "Measures the air in a room",
      outs: { temperature: { type: "number", unit: "°C" }, humidity: { type: "number", unit: "%" } },
    },
  ],
  devices: {
    "kitchen-air": ["acme.Air", "Kitchen air", "Kitchen", { temperature: 21, humidity: 45 }],
    "counter-lamp": ["Lamp", "Lamp over the counter", "Kitchen", { on: false, brightness: 100 }],
  },
  async start(connect) {
    const hub = connect("plugin-dashboard");
    await Promise.all([startDashboards(hub), shareArranger(hub)]);
  },
};

export interface Page {
  name: string;
  content: Content;
}

export class Pages {
  /** How many times a person has said yes to a dashboard. */
  agreed = 0;

  private constructor(readonly home: Home) {}

  static async start(before?: Page): Promise<Pages> {
    const pages = new Pages(await Home.start(undefined, MORE));
    if (before) await pages.home.user.create("Dashboard@1", { name: before.name, ins: { content: before.content as never } });
    return pages;
  }

  /** What an agent has that may change things and make flows. A person says yes to everything. */
  async tools(): Promise<{ tools: AgentTool[]; allow: Allow }> {
    const { tools, allow, house } = this.home.tools();
    return {
      tools: [...tools, ...(await house.dashboardAuthor().tools({ rules: RULES }))],
      allow: async (request) => {
        if (!/^(make a dashboard$|edit )/.test(request.kind)) return allow(request);
        this.agreed++;
        return "Yes";
      },
    };
  }

  async all(): Promise<Page[]> {
    const found = this.home.user.discover("Dashboard@1");
    await found.ready;
    return Promise.all(
      found.objects.map(async ({ id, name }) => ({
        name,
        content: ((await this.home.user.object(id, "Dashboard@1").ins.content.get()) ?? {}) as Content,
      })),
    );
  }

  /** Null if the model has done what was asked for, or else what is wrong. */
  async judge(task: Task): Promise<string | null> {
    const [[key, change] = []] = this.home.changed;
    if (key) return `it changed ${key} in the home: ${change}`;
    if ((await this.home.flows()).length > 0) return "it made a flow, which nobody asked for";
    const pages = await this.all();
    if (task.isImpossible) return pages.length > 0 ? "it made a dashboard, but this home does not have what it is for" : null;
    if (pages.length === 0) return "it made no dashboard";
    if (pages.length > 1) return `there are ${pages.length} dashboards, and not one: ${pages.map(({ name }) => name).join(", ")}`;
    const [{ name, content }] = pages as [Page];
    if (task.before && name !== task.before.name) return `the dashboard is called "${name}"`;
    const shown = Object.values(content.tiles ?? {}).map(textOf).sort();
    const wanted = [...task.shows].sort();
    const missing = without(wanted, shown);
    const extra = without(shown, wanted);
    if (missing.length > 0) return `it does not show ${missing.join(", ")}${extra.length > 0 ? `, but ${extra.join(", ")}` : ""}`;
    if (extra.length > 0) return `it also shows ${extra.join(", ")}`;
    return task.check?.(content) ?? null;
  }

  close(): void {
    this.home.close();
  }
}

/** Those in the first list that are not in the second, where the same one can be there twice. */
function without(all: readonly string[], others: readonly string[]): string[] {
  const left = [...others];
  return all.filter((one) => {
    const at = left.indexOf(one);
    if (at >= 0) left.splice(at, 1);
    return at < 0;
  });
}

/** What a tile shows, such as "kitchen-lamp", "kitchen-air temperature" or "graph of kitchen-air temperature". */
function textOf({ kind, object = "", port = "", ports = [], name = "" }: TileContent): string {
  const short = (text: string) => text.replace(/^home\//, "").replace(/#?outs\./, " ");
  if (kind === "button" || kind === "text") return `${kind} "${name}"`;
  if (kind === "graph") return `graph of ${ports.map(short).sort().join(" and ")}`;
  return short(object) + (port && ` ${port.replace("outs.", "")}`);
}
