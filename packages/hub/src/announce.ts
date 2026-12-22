// Announces the hub on the local network with mDNS, as `_mixion._tcp` (DESIGN 13.1). The other
// side is `findHubs` in @mixion/sdk/find.

import { isIPv4 } from "node:net";
import { PROTOCOL_VERSION } from "@mixion/core";
import createMdns from "multicast-dns";

const SERVICE = "_mixion._tcp.local";
const TTL = 120; // seconds

export interface Announcement {
  stop(): Promise<void>;
}

export function announce(options: {
  hostnames: string[];
  port: number;
  onWarning: (text: string) => void;
}): Announcement {
  const { hostnames, port, onWarning } = options;
  // Others expect a name here, and only `findHubs` understands an address.
  const hostname = hostnames.find((name) => !isIPv4(name)) ?? hostnames[0]!;
  const name = `mixion-${isIPv4(hostname) ? hostname.replaceAll(".", "-") : hostname.split(".", 1)[0]}.${SERVICE}`;
  const answers = (ttl: number) => [
    { name: SERVICE, type: "PTR" as const, ttl, data: name },
    { name, type: "SRV" as const, ttl, data: { target: hostname, port } },
    { name, type: "TXT" as const, ttl, data: [`protocol=${PROTOCOL_VERSION}`] },
  ];
  const mdns = createMdns();
  // The hub works without this, with a fixed address.
  mdns.on("error", (error: Error) => onWarning(`The hub is not announced with mDNS: ${error.message}`));
  mdns.on("warning", () => {}); // Packets from others that cannot be read.
  mdns.on("query", ({ questions }) => {
    if (questions.some((question) => question.name === SERVICE || question.name === name)) {
      mdns.respond(answers(TTL));
    }
  });
  mdns.on("ready", () => mdns.respond(answers(TTL)));
  return {
    stop: () =>
      new Promise((resolve) => {
        const finish = () => mdns.destroy(() => resolve());
        mdns.respond(answers(0), finish); // 0 means that it is gone.
      }),
  };
}
