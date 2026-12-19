// The connection of our web apps. All of them share the key of the browser, so an administrator
// sees one device, whichever app it was that connected last.

import { createHub, findHub, type Hub } from "@mixion/sdk";
import "./frame"; // Light or dark, from the start.

export function browserName(): string {
  // In this order, since Android also says that it is Linux, and an iPhone that it is like a Mac.
  const system = ["Android", "iPhone", "iPad", "Windows", "Mac", "Linux"].find((name) => navigator.userAgent.includes(name));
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
