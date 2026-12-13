// Runs flows and their operators, also when no editor is open (DESIGN 11.1).

import { join } from "node:path";
import type { Hub } from "@mixion/sdk";
import { offerOperators, type Operator } from "@mixion/sdk/operator";
import { Engine } from "./engine";
import { Flows, type StoredFlow } from "./flows";
import { Functions, type StoredFunction } from "./functions";
import { FileStore } from "./store";
import { World } from "./world";

export interface FlowServer {
  /** Saves what is waiting to be saved. */
  close(): void;
}

export async function startFlowServer(
  hub: Hub,
  { folder, operators }: { folder: string; operators: readonly Operator[] },
): Promise<FlowServer> {
  const world = new World(hub);
  const engine = new Engine(hub, world);
  // Offered before the flows start, since they need them.
  await offerOperators(hub, operators);
  const store = new FileStore<StoredFlow>(join(folder, "flows"));
  const flows = new Flows(hub, world, engine, store);
  const functionStore = new FileStore<StoredFunction>(join(folder, "functions"));
  const functions = new Functions(hub, world, engine, flows, functionStore);
  await functions.start();
  await flows.start();
  await functions.prune();
  return {
    close() {
      engine.close();
      store.flush();
    },
  };
}

/** A package of operators is a file whose default export is a list of them. */
export async function loadOperators(
  files: readonly { plugin: string; file: string }[],
  onProblem: (text: string) => void,
): Promise<Operator[]> {
  const found: Operator[] = [];
  for (const { plugin, file } of files) {
    try {
      const { default: operators } = await import(Bun.pathToFileURL(file).href);
      if (!Array.isArray(operators)) throw new Error("its default export must be a list of operators");
      found.push(...operators);
    } catch (error) {
      onProblem(`The operators of ${plugin} are not used: ${(error as Error).message}`);
    }
  }
  return found;
}
