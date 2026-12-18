// For packages of operators, the nodes that compute something in a flow (DESIGN 11.4):
//
//   export default [
//     defineOperator(
//       { name: "acme.Not", version: 1, ins: { input: "boolean" }, outs: { output: "boolean" } },
//       { label: "Not", category: "Logic", compute: ({ input }) => ({ output: !input }) },
//     ),
//   ];

import type { Json, TypeDef } from "@mixion/core";
import type { Hub } from "./hub";
import type { ValuePort } from "./owned";
import type { OwnedObject, PortValues } from "./typed";

interface Labels {
  /** The name in the palette. */
  label: string;
  /** The group in the palette. */
  category: string;
  /** How many entries of history to keep, by port: { "ins.input": 1000 }. */
  keep?: Record<string, number>;
}

export interface Operator extends Labels {
  type: TypeDef;
  /** Called for each new node. It may return a function that cleans up. */
  run(node: OwnedObject<any>, around: Around): void | (() => void);
}

/** What a node can use besides its own ports. */
export interface Around {
  /** For what the ports cannot tell, such as the history of what is linked to the node. */
  hub: Hub;
}

/** An in with `multi` gives a list with the value of each link. */
type Inputs<D> = {
  readonly [K in keyof PortValues<D, "ins">]: D extends { ins: { [key in K]: { multi: true } } }
    ? PortValues<D, "ins">[K][]
    : PortValues<D, "ins">[K];
};

/** `null` means that it cannot be computed. */
type Outputs<D> = { [K in keyof PortValues<D, "outs">]: PortValues<D, "outs">[K] | null };

/**
 * Most operators only need `compute`. It is called each time an in has changed, and returns the
 * outs. If it reads an in that is `null`, all outs become `null`, and if it reads one that is
 * stale, they are stale. Operators that wait or remember something use `run` instead.
 */
export function defineOperator<const D extends TypeDef>(
  type: D,
  options: Labels & ({ compute(ins: Inputs<D>): Outputs<D> } | { run(node: OwnedObject<D>, around: Around): void | (() => void) }),
): Operator {
  const { label, category, keep } = options;
  const run =
    "run" in options
      ? options.run
      : (node: OwnedObject<D>) => computeOuts(node as OwnedObject<any>, options.compute as Compute);
  return { type, label, category, ...(keep && { keep }), run: run as Operator["run"] };
}

type Compute = (ins: any) => Record<string, unknown>;
/** Thrown when an in is read that is `null`. */
export const NOT_SET = Symbol("an in is not set");

/** Computes the outs now, and again each time an in has changed. */
export function computeOuts(node: OwnedObject<any>, compute: Compute): void {
  const names = Object.keys((node as unknown as { definition: { ins: object } }).definition.ins);
  const outs = Object.keys((node as unknown as { definition: { outs: object } }).definition.outs);

  const update = () => {
    let stale = false;
    const ins = {};
    for (const name of names) {
      const port = node.port(`ins.${name}`) as unknown as ValuePort;
      const read = (item: { value: Json; stale: boolean }) => {
        if (item.value === null) throw NOT_SET;
        stale ||= item.stale;
        return item.value;
      };
      const get = () =>
        port.type.multi && port.sources.size > 0
          ? [...port.sources.values()].map(read)
          : port.type.multi
            ? [read(port)]
            : read(port);
      Object.defineProperty(ins, name, { get, enumerable: true });
    }
    let result: Record<string, unknown> = {};
    try {
      result = compute(ins);
    } catch (error) {
      if (error !== NOT_SET) throw error;
    }
    for (const name of outs) node.port(`outs.${name}`).set(result[name] ?? null, { stale });
  };
  for (const name of names) node.port(`ins.${name}`).onUpdate(update);
  update();
}

/** Makes the operators available to flows. Those with mistakes are reported, and left out. */
export async function offerOperators(hub: Hub, operators: readonly Operator[]): Promise<void> {
  const offerOne = async ({ type, label, category, keep, run }: Operator) => {
    try {
      await hub.offer(await hub.defineType(type), { label, category, ...(keep && { keep }) }, (node) => run(node, { hub }));
    } catch (error) {
      hub.onWarning(`The operator ${type?.name ?? "without a name"} is not used: ${(error as Error).message}`);
    }
  };
  await Promise.all(operators.map(offerOne));
}
