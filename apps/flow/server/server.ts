// Runs flows and their nodes, also when no editor is open (DESIGN 11.1).

import { join } from "node:path";
import type { Hub } from "@mixion/sdk";
import { offerNodeTypes, type NodeType } from "@mixion/sdk/node-type";
import { Engine } from "./engine";
import { Flows, type OldFlow } from "./flows";
import { Functions, type Versions } from "./functions";
import { OldFiles } from "./old-files";
import { SharedValues } from "./shared-values";
import { World } from "./world";

export interface FlowServer {
  close(): void;
}

export async function startFlowServer(
  hub: Hub,
  /** `folder` is where an earlier version kept its files. */
  { folder, nodeTypes }: { folder: string; nodeTypes: readonly NodeType[] },
): Promise<FlowServer> {
  const world = new World(hub);
  const engine = new Engine(hub, world);
  // Offered before the flows start, since they need them.
  await offerNodeTypes(hub, nodeTypes);
  await new SharedValues(hub).start();
  const flows = new Flows(hub, world, engine);
  const functions = new Functions(hub, world, engine, flows);
  await functions.start(new OldFiles<Versions>(join(folder, "functions"), hub.onWarning));
  await flows.start(new OldFiles<OldFlow>(join(folder, "flows"), hub.onWarning));
  await functions.prune();
  return { close: () => engine.close() };
}

/** A package of node types is a file whose default export is a list of them. */
export async function loadNodeTypes(
  files: readonly { plugin: string; file: string }[],
  onProblem: (text: string) => void,
): Promise<NodeType[]> {
  const found: NodeType[] = [];
  for (const { plugin, file } of files) {
    try {
      const { default: nodeTypes } = await import(Bun.pathToFileURL(file).href);
      if (!Array.isArray(nodeTypes)) throw new Error("its default export must be a list of node types");
      found.push(...nodeTypes);
    } catch (error) {
      onProblem(`The node types of ${plugin} are not used: ${(error as Error).message}`);
    }
  }
  return found;
}
