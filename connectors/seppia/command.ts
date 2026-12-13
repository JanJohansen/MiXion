// The command that starts Seppia.

export interface Settings {
  model: string;
  program: string;
  context: number;
  port: number;
  options: string;
}

/** Divides text into arguments as a command line does, with quotes around those that have spaces. */
export function splitOptions(text: string): string[] {
  const found = text.match(/(?:"[^"]*"|'[^']*'|[^\s"'])+/g) ?? [];
  return found.map((part) => part.replace(/"([^"]*)"|'([^']*)'/g, (_, double, single) => double ?? single));
}

export function argumentsFor({ model, context, port, options }: Omit<Settings, "program">): string[] {
  const others = splitOptions(options);
  const has = (name: string) => others.some((option) => option === name || option.startsWith(`${name}=`));
  // These would make it start somewhere else than where the connector looks for it.
  for (const name of ["--port", "--host"]) {
    if (has(name)) throw new Error(`${name} cannot be one of the other options`);
  }
  return [
    "serve",
    model,
    "--port",
    String(port),
    ...(context > 0 && !has("--ctx") ? ["--ctx", String(context)] : []),
    // Otherwise any page that is open in a browser on this machine could use it.
    ...(has("--cors-origin") ? [] : ["--cors-origin", "off"]),
    "--no-banner",
    ...others,
  ];
}
