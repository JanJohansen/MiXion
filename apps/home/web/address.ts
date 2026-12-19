// The address of the page has the app and what the app shows, so it can be bookmarked:
// #/flow/plugin-flow/hall is /apps/flow/#/plugin-flow/hall in the frame.

export interface Address {
  /** The id of its plugin. Empty if none has been chosen. */
  app: string;
  /** Such as "/plugin-flow/hall", or empty for the start of the app. */
  path: string;
}

/** The administration is a part of this page, and not an app in a frame. */
export const HOME = "home";
/** The path of the settings for this browser, which are a part of this page too. */
export const SETTINGS = "/settings";

export function parseAddress(hash: string): Address {
  const [, app = "", path = ""] = /^#\/([a-z0-9][a-z0-9-]*)(\/.+)?/.exec(hash) ?? [];
  return { app, path };
}

export const hashOf = ({ app, path }: Address): string => `#/${app}${path}`;
export const urlInFrame = ({ app, path }: Address): string => `/apps/${app}/${path && `#${path}`}`;

/** What a frame shows, or where a link leads. Null for anything that is not an app here. */
export function addressIn(url: string, origin: string): Address | null {
  if (!URL.canParse(url, origin)) return null;
  const { origin: site, pathname, hash } = new URL(url, origin);
  // This page itself already has the whole address behind the #.
  if (site === origin && pathname === `/apps/${HOME}/`) return parseAddress(hash);
  const [, app] = /^\/apps\/([a-z0-9][a-z0-9-]*)\//.exec(pathname) ?? [];
  if (site !== origin || !app) return null;
  return { app, path: hash.startsWith("#/") && hash.length > 2 ? hash.slice(1) : "" };
}

export const isSameAddress = (a: Address, b: Address): boolean => a.app === b.app && a.path === b.path;
