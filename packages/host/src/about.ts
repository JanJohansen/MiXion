// What a plugin tells about itself in the normal fields of its package.json (DESIGN 14.1).
// Anybody can have written it, so it is only text, and links to ordinary web pages.

export interface About {
  description: string;
  version: string;
  author: string;
  license: string;
  homepage: string;
  repository: string;
}

const MAX_LENGTH = 300;

export function aboutOf(manifest: Record<string, unknown>): About {
  const { description, version, author, license, homepage, repository } = manifest;
  return {
    description: text(description),
    version: text(version),
    // "Ann Example <ann@example.com> (https://example.com)"
    author: text(fieldOf(author, "name")).replace(/\s*[<(].*$/, ""),
    license: text(fieldOf(license, "type")),
    homepage: webAddress(text(homepage)),
    repository: webAddress(repositoryAddress(text(fieldOf(repository, "url")))),
  };
}

/** Some fields can be a text or an object. */
function fieldOf(value: unknown, name: string): unknown {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>)[name] : value;
}

/** Without control characters, which could hide something at the terminal. */
export function text(value: unknown): string {
  return typeof value === "string" ? value.replace(/[\s\p{Cc}]+/gu, " ").trim().slice(0, MAX_LENGTH) : "";
}

/** npm also allows "github:user/repository" and "user/repository". */
function repositoryAddress(given: string): string {
  const [, user, name] = /^(?:github:)?([\w-]+)\/([\w.-]+)$/.exec(given) ?? [];
  const address = user ? `https://github.com/${user}/${name}` : given;
  return address.replace(/^git\+/, "").replace(/\.git$/, "");
}

/** Empty for anything that a browser should not open, such as "javascript:…". */
function webAddress(given: string): string {
  return URL.canParse(given) && ["https:", "http:"].includes(new URL(given).protocol) ? given : "";
}
