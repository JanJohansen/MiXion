// Makes the `controls` part of a plugin ready for browsers (DESIGN 11.8). It is made into one file
// with everything that it uses, so a plugin needs no build of its own.

import { newestIn, type Plugin } from "./plugins";

type Code = { code: string } | { problem: string };

export class ControlFiles {
  /** The latest for each plugin. */
  readonly #made = new Map<string, { version: number; code: Promise<Code> }>();
  readonly #log: (text: string) => void;

  constructor(log: (text: string) => void) {
    this.#log = log;
  }

  /** For /controls.json. The address changes when something in the plugin has changed. */
  list(plugins: Plugin[]): { id: string; title: string; address: string }[] {
    return plugins
      .filter(({ controls }) => controls)
      .map((plugin) => ({
        id: plugin.id,
        title: plugin.title,
        address: `/plugins/${plugin.id}/controls.js?v=${versionOf(plugin)}`,
      }));
  }

  async answer(plugin: Plugin): Promise<Response> {
    const version = versionOf(plugin);
    let made = this.#made.get(plugin.id);
    if (made?.version !== version) {
      made = { version, code: this.#make(plugin) };
      this.#made.set(plugin.id, made);
    }
    const result = await made.code;
    // A failed answer makes the import in the browser fail, which then says so.
    if ("problem" in result) return new Response(result.problem, { status: 500 });
    return new Response(result.code, {
      headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-cache" },
    });
  }

  async #make({ title, controls }: Plugin): Promise<Code> {
    try {
      const { outputs } = await Bun.build({
        entrypoints: [controls!],
        target: "browser",
        format: "esm",
        minify: true,
        define: { "process.env.NODE_ENV": '"production"' },
      });
      return { code: await outputs[0]!.text() };
    } catch (error) {
      const { message, errors = [] } = error as Error & { errors?: unknown[] };
      const problem = [message, ...errors.map(String)].join("\n");
      this.#log(`The controls of ${title} cannot be used: ${problem}`);
      return { problem };
    }
  }
}

const versionOf = ({ folder, web }: Plugin) => Math.trunc(newestIn(folder, web ?? ""));
