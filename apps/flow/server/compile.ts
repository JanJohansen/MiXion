// Turns the code that a user has written into a function. It runs in this process, and can do
// everything that the flow server can (DESIGN 11.5).

import { MixionError } from "@mixion/core";

/** The code is the body of a function with these parameters. The types are removed, not checked. */
export function compile(code: string, parameters: readonly string[], kind: "" | "async" = ""): Function {
  const source = `${kind} function run(${parameters.join(", ")}) {\n${code}\n}`;
  try {
    const js = new Bun.Transpiler({ loader: "ts", target: "bun" }).transformSync(source);
    return new Function(`"use strict";\n${js}\nreturn run;`)();
  } catch (error) {
    // Bun gives one mistake as it is, and several in a list.
    const mistakes = error instanceof AggregateError ? error.errors : [error];
    const list = mistakes.map(({ message, position }) => {
      const line = position?.line ? `line ${position.line - 1}: ` : "";
      return { path: "code", message: `${line}${message}` };
    });
    throw new MixionError("invalid_value", "The code has mistakes", list);
  }
}

/** What to show for a failure in the code. */
export function failureText(error: unknown): string {
  const message = (error as Error)?.message ?? String(error);
  return `The code failed: ${message}`;
}
