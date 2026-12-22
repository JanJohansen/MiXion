import { isStream, type ResolvedType } from "@mixion/core";

export const isLamp = (type: ResolvedType | undefined): boolean => type?.lineage.includes("Lamp@1") ?? false;

/** The inputs that a scene has: those that can also be read, so that it can be made from how things are. */
export const sceneIns = ({ ins, outs }: ResolvedType): string[] =>
  Object.entries(ins)
    .filter(([name, port]) => !isStream(port) && !port.setting && outs[name]?.type === port.type)
    .map(([name]) => name);
