// Works out dashboards for agents, which know the objects but not how tiles look (DESIGN 14.16).

import type { ResolvedType } from "@mixion/core";
import type { Hub } from "@mixion/sdk";
import { arrange } from "../shared/arrange";
import type { Content } from "../shared/tiles";

export async function shareArranger(hub: Hub): Promise<void> {
  const { calls } = await hub.share("Dashboards@1", { key: "Dashboards", name: "What dashboards can show" });
  const found = hub.discover("*");
  calls.arrange.handle(async ({ content, tiles, remove }) => {
    await found.ready;
    const shown = Object.values(tiles).flatMap(({ object, graph = [] }) => [object, ...graph.map((line) => line.split("#")[0])]);
    const before = Object.values((content as Content).tiles ?? {}).map(({ object }) => object);
    const wanted = new Set([...shown, ...before]);
    const types = new Map<string, ResolvedType>();
    const learn = async ({ id, type }: { id: string; type: string }) => void types.set(id, await hub.describe(type));
    await Promise.all(found.objects.filter(({ id }) => wanted.has(id)).map(learn));
    return { content: arrange(content as Content, tiles, remove ?? [], (id) => types.get(id)) as never };
  });
}
