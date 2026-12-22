// For tests of node types, without a hub: const { node } = await tryNodeType(Not, { input: true })

import { Broker } from "@mixion/core";
import { createHub, type Hub } from "./hub";
import { offerNodeTypes, type NodeType } from "./node-type";
import type { RemoteObject } from "./typed";

export interface Trial {
  node: RemoteObject;
  hub: Hub;
  /** Another program, whose objects can be linked to the node. */
  source: Hub;
  /** Removes the node, as when its flow stops. */
  stop(): Promise<void>;
}

/**
 * The node types and ports that do not say what they are for, such as "time.Delay ins.seconds". People
 * read this in the flow editor, and it is all that an AI agent has to choose by.
 */
export function withoutDescription(nodeTypes: readonly NodeType[]): string[] {
  return nodeTypes.flatMap(({ type }) => {
    const ports = (["ins", "outs", "events", "calls", "callers"] as const).flatMap((kind) =>
      Object.entries(type[kind] ?? {}).map(([name, port]) => ({ name: `${type.name} ${kind}.${name}`, port })),
    );
    return [{ name: type.name, port: type }, ...ports]
      .filter(({ port }) => typeof port === "string" || !(port as { description?: string }).description)
      .map(({ name }) => name);
  });
}

export async function tryNodeType(nodeType: NodeType, ins: Record<string, unknown> = {}): Promise<Trial> {
  const onWarning = (text: string) => {
    throw new Error(text);
  };
  const broker = new Broker({ onWarning });
  const hub = createHub({ broker, uid: "flow", onWarning });
  const source = createHub({ broker, uid: "source", onWarning });
  await offerNodeTypes(hub, [nodeType]);
  const node = (await source.create(`${nodeType.type.name}@${nodeType.type.version}`, { ins })) as RemoteObject;
  return {
    node,
    hub,
    source,
    stop: async () => {
      await node.remove();
      broker.close();
      hub.close();
      source.close();
    },
  };
}

/** Waits until a port has a value, and fails if that does not happen. */
export async function waitFor(
  port: { ref: string; subscribe(listener: (value: any, info: { stale: boolean }) => void): () => void },
  expected: unknown,
  { stale = false, withinMs = 2000 } = {},
): Promise<void> {
  const isSame = (value: unknown) => JSON.stringify(value) === JSON.stringify(expected);
  let latest = "nothing";
  let stop = (): void => {};
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await new Promise<void>((resolve, reject) => {
      const fail = () =>
        reject(new Error(`${port.ref} should become ${JSON.stringify(expected)}, but has ${latest}`));
      timer = setTimeout(fail, withinMs);
      stop = port.subscribe((value, info) => {
        latest = `${JSON.stringify(value)}${info.stale ? " (stale)" : ""}`;
        if (isSame(value) && info.stale === stale) resolve();
      });
    });
  } finally {
    clearTimeout(timer);
    stop();
  }
}
