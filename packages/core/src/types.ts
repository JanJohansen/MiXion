// The shapes of type definitions (DESIGN 4 and 5).
//
// "Input" shapes are what people write: sections can be left out, and "boolean" is short
// for { type: "boolean" }. Parsing turns them into the full shapes, which the rest of the
// core uses. Full shapes are shared between callers and must be treated as read-only.

/** A type name with its version, such as "Lamp@1". */
export type TypeId = string;

/** Any JSON value. */
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export interface Texts {
  label?: string;
  description?: string;
}

/** How to treat a port. They do not decide what fits. */
export interface Hints {
  /** It changes what the object is, and needs the permission `edit` (DESIGN 12.3). Not a hint: to add it is no compatible change. */
  edit?: true;
  /** Usually typed in and not linked, such as the time of a Delay. */
  setting?: true;
  /** Not worth saving when the object is persistent (DESIGN 7.3). */
  persist?: false;
  /** A node in a flow has a control for it (DESIGN 11.7). */
  control?: true;
  /** Left out of a node in a flow until somebody asks for it. */
  detail?: true;
}

interface NumberOptions {
  min?: number;
  max?: number;
  /** A hint for controls. Values between steps are accepted, since 0.1 + 0.2 is not 0.3. */
  step?: number;
  unit?: string;
}

// --- Full shapes ---

/** A type variable such as "$T" (DESIGN 5.3). */
export type Variable = { type: `$${string}` };

export type ValueType =
  | { type: "boolean" | "time" | "color" | "any" }
  | ({ type: "integer" | "number" } & NumberOptions)
  | { type: "string"; maxLength?: number }
  | { type: "enum"; options: readonly string[] }
  | { type: "ref"; of?: TypeId }
  | { type: "struct"; fields: Record<string, Field> }
  | { type: "list" | "map"; items: ValueType }
  | Variable;

export type StreamType =
  | { type: "audio"; formats?: readonly string[]; sampleRate?: number; channels?: number }
  | {
      type: "video";
      formats?: readonly string[];
      maxWidth?: number;
      maxHeight?: number;
      maxFrameRate?: number;
    }
  | { type: "text" }
  | { type: "records"; items: ValueType }
  | { type: "bytes"; mime?: string };

export type PortType = ValueType | StreamType;

/** A named value inside a struct, an event, a call or a call output. It may be left out if it has a default. */
export type Field = ValueType & Texts & { default?: Json };

/** An input or an output. `multi` and `setting` are for inputs only, and `detail` is not for inputs. */
export type Port = PortType & Texts & Hints & { default?: Json; multi?: true };
export type EventPort = Texts & Pick<Hints, "detail"> & { data: Record<string, Field> };
export type CallPort = Texts &
  Pick<Hints, "control" | "detail" | "edit"> & {
    /** How long the call may take. Without it, `CALL_SECONDS`. */
    seconds?: number;
    args: Record<string, Field>;
    result: Record<string, Field>;
  };
/** A call output: the object makes the call, and a link decides which one it is. */
export type CallerPort = Texts & Pick<Hints, "detail"> & { args: Record<string, Field>; result: Record<string, Field> };

export const CALL_SECONDS = 30;
export const MOST_CALL_SECONDS = 3600;

export interface Ports {
  ins: Record<string, Port>;
  outs: Record<string, Port>;
  events: Record<string, EventPort>;
  calls: Record<string, CallPort>;
  callers: Record<string, CallerPort>;
}

export type PortKind = keyof Ports;
export const PORT_KINDS: readonly PortKind[] = ["ins", "outs", "events", "calls", "callers"];

/** One parsed definition, without what it inherits. */
export interface Definition extends Ports {
  name: string;
  version: number;
  description?: string;
  icon?: string;
  extends: TypeId[];
  tags: string[];
}

/** A registered type with everything it inherits. */
export interface ResolvedType extends Ports {
  id: TypeId;
  name: string;
  version: number;
  description?: string;
  /** Its own, or that of its first parent with one. */
  icon?: string;
  /** The type itself first, then all its ancestors. */
  lineage: TypeId[];
  /** Includes the tags of all ancestors. */
  tags: string[];
}

// --- Input shapes ---

type SimpleName =
  | "boolean"
  | "integer"
  | "number"
  | "string"
  | "time"
  | "color"
  | "ref"
  | "any"
  | `$${string}`;

export type ValueTypeInput =
  | SimpleName
  | Exclude<ValueType, { type: "struct" | "list" | "map" }>
  | { type: "struct"; fields: Record<string, FieldInput> }
  | { type: "list" | "map"; items: ValueTypeInput };

type StreamTypeInput =
  | "audio"
  | "video"
  | "text"
  | "bytes"
  | Exclude<StreamType, { type: "records" }>
  | { type: "records"; items: ValueTypeInput };

type Options<T> = T extends string ? T : T & Texts & { default?: unknown };

export type FieldInput = Options<ValueTypeInput>;
export type PortInput =
  | Extract<ValueTypeInput | StreamTypeInput, string>
  | (Exclude<Options<ValueTypeInput | StreamTypeInput>, string> & { multi?: boolean; setting?: boolean; persist?: boolean; control?: boolean; detail?: boolean; edit?: boolean });

export interface TypeDef {
  /** "Lamp" or "acme.Lamp" */
  name: string;
  /** Whole number, raised only for breaking changes (DESIGN 4.4). */
  version: number;
  extends?: TypeId | readonly TypeId[];
  description?: string;
  /** The name of an icon in Phosphor, such as "timer" (DESIGN 14.2). */
  icon?: string;
  tags?: readonly string[];
  ins?: Record<string, PortInput>;
  outs?: Record<string, PortInput>;
  events?: Record<string, Texts & { detail?: boolean; data?: Record<string, FieldInput> }>;
  calls?: Record<
    string,
    Texts & { control?: boolean; detail?: boolean; edit?: boolean; seconds?: number; args?: Record<string, FieldInput>; result?: Record<string, FieldInput> }
  >;
  callers?: Record<string, Texts & { detail?: boolean; args?: Record<string, FieldInput>; result?: Record<string, FieldInput> }>;
}

// --- Helpers ---

const STREAMS: ReadonlySet<string> = new Set(["audio", "video", "text", "records", "bytes"]);

export function isStream(type: PortType): type is StreamType {
  return STREAMS.has(type.type);
}

export function isVariable(type: PortType): type is Variable {
  return type.type.startsWith("$");
}
