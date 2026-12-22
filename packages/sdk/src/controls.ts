// For the `controls` part of a plugin, which gives its nodes a look of their own (DESIGN 11.8):
//
//   export default defineControls({
//     "acme.Dial@1": {
//       body: {
//         height: 120,
//         show({ area, node }) {
//           node.watch("ins.level", (level) => (area.textContent = `${level} %`));
//         },
//       },
//     },
//   });
//
// It runs in the page, so it can use any library, or none.

import type { Json } from "@mixion/core";
import type { StreamListener, StreamOptions } from "./typed";

export type { AudioFrame, Picture } from "@mixion/core";
export { whileSeen } from "./seen";
export { apart, Speaker, stereoOf } from "./speaker";
export { showVideo, type VideoView } from "./video";

/** The object that is shown. Everything that a control does goes through its ports. */
export interface ControlNode {
  readonly id: string;
  readonly name: string;
  /** Called with the value of an input or output, such as "ins.level", now and each time it changes. */
  watch<T extends Json = any>(port: string, onValue: (value: T | null) => void): void;
  /**
   * Receives a stream, such as "ins.video", until the result is called or the area goes away. What
   * sends it runs meanwhile, so it should only be used while the area can be seen.
   */
  listen<T = any>(port: string, onData: StreamListener<T>, options?: StreamOptions): () => void;
  /** Called each time an event is sent, such as "events.pressed". */
  on<T extends Json = any>(event: string, onEvent: (data: T) => void): void;
  /** Sets an input. If that fails, the reason is shown, and the answer is false. */
  set(port: string, value: Json): Promise<boolean>;
  /** Makes a call, such as "calls.start". If that fails, the reason is shown, and the answer is null. */
  call<T = any>(call: string, args?: Record<string, Json>): Promise<T | null>;
}

export interface Place {
  /** An empty element. Its size can change, since people can make a node larger, and is wider in the Explorer. */
  area: HTMLElement;
  node: ControlNode;
}

export interface Body {
  /** The least height, in pixels. The editor must know the size of a node before it is drawn. */
  height: number;
  /** The least width of the node, in pixels. */
  width?: number;
  /** Fills the area. What it returns is called when the area goes away. Watching ends by itself. */
  show(place: Place): void | (() => void);
}

/** What a plugin has made for one type. More places than the body may come later. */
export interface Control {
  /** Below the ports and the standard controls. */
  body?: Body;
}
/** By type with its version, such as "acme.Dial@1". */
export type ControlList = Record<string, Control>;

export const defineControls = (controls: ControlList): ControlList => controls;
