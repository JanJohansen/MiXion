// What kind a port is, and why two ports cannot be linked. `LinkTypes` in core decides what fits, as it does
// for the hub. The texts are here, with what to do instead, for both the flow server and the editor (DESIGN 11.3).

import { isStream, own, type Port, type PortRef, type PortType, type Problem, type ResolvedType } from "@mixion/core";

export type PortKind = "state" | "stream" | "event" | "call";

/** The kind of a port such as "outs.on". Undefined for a port of a device that is not known. */
export function portKind(port: string, type: PortType | undefined): PortKind | undefined {
  if (port.startsWith("events.")) return "event";
  if (port.startsWith("calls.") || port.startsWith("callers.")) return "call";
  return type && (isStream(type) ? "stream" : "state");
}

/** The definition of an input or an output. Undefined for events, calls and call outputs. */
export function valuePort({ type, port }: PortRef): Port | undefined {
  const [kind, name = ""] = port.split(".") as [keyof ResolvedType, string?];
  return kind === "ins" || kind === "outs" ? own(type[kind], name) : undefined;
}

export const SAME_SIDE = "A link goes from an output to an input. Choose a port on the other side of a node";
export const FOLLOWS_ALREADY =
  "The input follows another output already, and two outputs could disagree. Remove one of the links, or combine the outputs, such as with the node Or";
export const CALLS_ALREADY =
  "The call output has a link already, and two calls would give two results. Remove the other link, or put a script between, which makes both calls and returns one result";
const USE_SEND = "Put the node Send between them, which holds the value that the input should get";

/** Why `LinkTypes` has refused a link, and what to do instead. */
export function explainRefusal(from: PortRef, to: PortRef, { path, message }: Problem): string {
  const [output, input] = [valuePort(from), valuePort(to)];
  const [source, target] = [portKind(from.port, output), portKind(to.port, input)];

  if (source === "call") {
    if (target !== "call") {
      return "A call output makes a call and waits for its result, and an input cannot return a result. Link the call output to a call, if the object has one";
    }
    const isResult = path.split(".")[0] === "result";
    const advice = isResult ? "returns the values that the call output needs" : "makes the other call with the arguments that it needs";
    return `The types do not fit: ${[path, message].filter(Boolean).join(" ")}. Put a script between them, which ${advice}`;
  }
  if (target === "call" && source === "state") {
    return "A call happens at a certain moment, and a state has no such moment. Put the node On change between them, which sends an event each time the state gets a new value";
  }
  if (target === "call" && source === "stream") {
    return "A call happens at a certain moment, and a stream goes on. Use an event of the same object, if there is one";
  }
  if (target === "state" && source === "stream") {
    return "A stream has no current value that the input could hold. Use a state or an event of the same object, if there is one";
  }
  if (target === "stream" && source !== "stream") {
    return "The input expects a continuous sequence of values, and gets a single value. Use a call, if there is one";
  }
  if (target === "state" && source === "event") {
    if (input?.multi) {
      return "The input combines states that all hold at the same time, and an event is already over. Use an output that holds the state, such as the output of Timer, or a call, if there is one";
    }
    const count = Object.keys(own(from.type.events, from.port.slice("events.".length))?.data ?? {}).length;
    if (count !== 1) return `The input needs exactly one value to hold, and the event has ${count === 0 ? "none" : "several"}. ${USE_SEND}`;
  }

  // The kinds fit, and the types do not.
  const advice = () => {
    if (target === "stream") return "Use an output with the same stream type";
    // The event of the node Text has exactly this value.
    if (target === "call" && path === "text") return "Put the node Text between them, which sends an event with a text";
    if (target === "call") return "Put a script between them, which sends an event with the values that the call needs";
    if (source === "event") return USE_SEND;
    if (unitOf(output) && unitOf(input) && unitOf(output) !== unitOf(input)) return "Put the node Scale between them";
    if (input?.type === "boolean") return "Put the node Compare or Convert between them";
    if (input?.type === "number" || input?.type === "string") return "Put the node Convert between them";
    return "Put a function between them, which computes a value of the right type";
  };
  return `The types do not fit: ${[path, message].filter(Boolean).join(" ")}. ${advice()}`;
}

const unitOf = (port: Port | undefined) => (port && "unit" in port ? port.unit : undefined);
