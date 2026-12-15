// A page can make nodes for itself, and has no chance to remove them when it is closed.

import type { Hub, OwnedObject } from "@mixion/sdk";

/** A page that only lost its connection is back before this. */
const AWAY_MS = 60_000;

/**
 * Removes a node when the station that it was made for is gone. Nodes in flows have no parent.
 * The station has links to the node, so the hub itself would keep both.
 */
export function leaveWithParent(hub: Hub, node: Pick<OwnedObject, "descriptor" | "remove">, awayMs = AWAY_MS): () => void {
  const { parent } = node.descriptor;
  if (!parent) return () => {};
  // This program may have been away when the page was closed, and then it is never found.
  let timer = setTimeout(() => leave(), awayMs);
  const found = hub.discover("AudioStation@1", { id: parent, internal: true });
  const stop = () => {
    clearTimeout(timer);
    found.stop();
  };
  const leave = () => {
    stop();
    void node.remove().catch((error: Error) => hub.onWarning(error.message));
  };
  const look = ({ descriptor }: { descriptor: { online: boolean } }) => {
    clearTimeout(timer);
    if (!descriptor.online) timer = setTimeout(leave, awayMs);
  };
  found.on("added", look).on("changed", look).on("removed", leave);
  return stop;
}
