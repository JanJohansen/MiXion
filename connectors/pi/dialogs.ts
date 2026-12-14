// Lets Pi's extensions ask people in the chat, instead of in a terminal.

import type { ExtensionUIContext } from "@earendil-works/pi-coding-agent";
import type { PersonRequest, Question } from "@mixion/agent";

/** Texts without colours, since there is no terminal. */
const theme = new Proxy({}, { get: () => (...args: unknown[]) => String(args.at(-1) ?? "") });

export function dialogs(question: () => Question | null, note: (text: string) => void): ExtensionUIContext {
  /** Extensions run on the machine, so an answer can let them do anything. */
  const request = async (about: PersonRequest): Promise<string | undefined> =>
    (await question()?.request({ ...about, needsSystem: true })) || undefined;
  const nothing = () => {};
  const context: Partial<ExtensionUIContext> = {
    select: (title, options) => request({ title, options }),
    confirm: async (title, text) => (await request({ title, text, options: ["Yes", "No"] })) === "Yes",
    input: (title, text = "") => request({ title, text }),
    editor: (title, suggestion = "") => request({ title, suggestion }),
    notify: (text) => note(text),
    onTerminalInput: () => nothing,
    custom: async () => undefined as never,
    getEditorText: () => "",
    getEditorComponent: () => undefined,
    getAllThemes: () => [],
    getTheme: () => undefined,
    setTheme: () => ({ success: false, error: "There is no terminal" }),
    getToolsExpanded: () => false,
    theme: theme as never,
  };
  // The rest is only about how a terminal looks.
  return new Proxy(context, { get: (known, name) => Reflect.get(known, name) ?? nothing }) as ExtensionUIContext;
}
