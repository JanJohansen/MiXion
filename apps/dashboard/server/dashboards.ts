// The dashboards, which the hub saves (DESIGN 14.16). What is in them is only used by the page.

import type { Hub } from "@mixion/sdk";

export async function offerDashboards(hub: Hub): Promise<void> {
  await hub.offer("Dashboard@1", { label: "Dashboard", category: "Show", persist: true }, (node) => {
    node.calls.rename.handle(({ name }) => node.rename({ name: name.trim() || node.name }));
  });
}
