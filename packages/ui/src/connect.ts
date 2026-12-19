// The connection of our web apps. All of them share the key of the browser, so an administrator
// sees one device, whichever app it was that connected last.

import { createHub, findHub, type Hub } from "@mixion/sdk";
import "./frame"; // Light or dark, from the start.

export function browserName(): string {
  const system = /Android|iPhone|iPad|Windows|Mac|Linux/.exec(navigator.userAgent)?.[0];
  return system ? `Browser on ${system}` : "Browser";
}

export async function connectBrowser(): Promise<Hub> {
  return createHub({
    url: await findHub(),
    name: browserName(),
    // The profile User, with its microphone and speaker for the apps Audio and Chat. Whoever approves it
    // can choose another profile.
    wants: { share: ["AudioStation"], read: ["*"], control: ["*"] },
  });
}
