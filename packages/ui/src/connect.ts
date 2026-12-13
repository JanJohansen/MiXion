// The connection of our web apps. All of them share the key of the browser, so an administrator
// sees one device, whichever app it was that connected last.

import { createHub, findHub, type Hub } from "@mixion/sdk";

export async function connectBrowser(): Promise<Hub> {
  const system = /Android|iPhone|iPad|Windows|Mac|Linux/.exec(navigator.userAgent)?.[0];
  return createHub({
    url: await findHub(),
    name: system ? `Browser on ${system}` : "Browser",
    wants: { read: ["*"], control: ["*"], create: ["*"] },
  });
}
