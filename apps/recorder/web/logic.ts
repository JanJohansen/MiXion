import type { PortType, ResolvedType } from "@mixion/core";
import type { ObjectItem } from "@mixion/ui/lists";
import { isRecordable } from "@mixion/ui/recording";
import { matchesText, portTypeOf } from "@mixion/ui/text";

export interface RecordedPort {
  /** "object#port" */
  ref: string;
  item: ObjectItem;
  type: ResolvedType;
  port: string;
  portType: PortType;
}

/** Every port with history, by the name of its object. */
export function recordedPorts(
  objects: Iterable<ObjectItem>,
  typeOf: (id: string) => ResolvedType | undefined,
  search: string,
): RecordedPort[] {
  return [...objects]
    .flatMap((item) => {
      const { id, name, type: typeId, labels, recorded } = item.descriptor;
      const type = typeOf(typeId);
      return recorded.flatMap((port) => {
        const portType = type && portTypeOf(type, port);
        if (!portType || !matchesText(search, id, name, typeId, port, ...Object.values(labels))) return [];
        return [{ ref: `${id}#${port}`, item, type, port, portType }];
      });
    })
    .sort((a, b) => a.item.descriptor.name.localeCompare(b.item.descriptor.name) || a.ref.localeCompare(b.ref));
}

/** The ports of a type that can be recorded, outputs first. */
export function recordablePorts(type: ResolvedType): string[] {
  return (["outs", "events", "ins"] as const)
    .flatMap((kind) => Object.keys(type[kind]).map((name) => `${kind}.${name}`))
    .filter((port) => isRecordable(portTypeOf(type, port)!));
}

/** "room: hall, floor: 2" as labels. */
export function parseLabels(text: string): Record<string, string> {
  const parts = text.split(",").map((part) => part.trim()).filter(Boolean);
  return Object.fromEntries(
    parts.map((part) => {
      const at = part.search(/[:=]/);
      if (at < 1) throw new Error(`Write a label as "room: hall", and not as "${part}"`);
      return [part.slice(0, at).trim(), part.slice(at + 1).trim()];
    }),
  );
}
