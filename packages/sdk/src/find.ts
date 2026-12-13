// Finds hubs on the local network with mDNS: import { findHubs } from "@mixion/sdk/find"
//
// For Bun and Node. A browser cannot search, and asks the Host with `findHub` instead.

import createMdns from "multicast-dns";

const SERVICE = "_mixion._tcp.local";

/** Returns the addresses of the hubs that answer in time, such as "wss://hub.example.com:7421". */
export async function findHubs({ waitMs = 1500 }: { waitMs?: number } = {}): Promise<string[]> {
  const mdns = createMdns();
  const found = new Set<string>();
  mdns.on("error", () => {});
  mdns.on("warning", () => {});
  mdns.on("response", ({ answers, additionals }) => {
    for (const record of [...answers, ...additionals]) {
      if (record.type !== "SRV" || !record.name.endsWith(`.${SERVICE}`) || record.ttl === 0) continue;
      found.add(`wss://${record.data.target}:${record.data.port}`);
    }
  });
  mdns.query([{ name: SERVICE, type: "PTR" }]);
  await new Promise((resolve) => setTimeout(resolve, waitMs));
  await new Promise<void>((resolve) => mdns.destroy(() => resolve()));
  return [...found];
}
