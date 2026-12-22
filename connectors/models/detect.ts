// Finds the servers with models that run on this machine, at their usual ports (DESIGN 14.8).

import { readModels } from "./servers";

interface Choice {
  value: Record<string, { name: string; address: string }>;
  label: string;
  detail?: string;
  warning?: string;
}

const USUAL = [
  { id: "lmstudio", name: "LM Studio", address: "http://127.0.0.1:1234" },
  { id: "ollama", name: "Ollama", address: "http://127.0.0.1:11434" },
];

export default async function detect(_settings: unknown, usual = USUAL): Promise<{ servers: Choice[] }> {
  const found = await Promise.all(
    usual.map(async ({ id, name, address }): Promise<Choice[]> => {
      try {
        const count = Object.keys(await readModels(`${address}/v1`, "")).length;
        return [{ value: { [id]: { name, address } }, label: name, detail: count === 1 ? "1 model" : `${count} models` }];
      } catch {
        return []; // It does not run.
      }
    }),
  );
  return {
    servers: [
      ...found.flat(),
      {
        value: { openrouter: { name: "OpenRouter", address: "https://openrouter.ai/api/v1" } },
        label: "OpenRouter",
        detail: "Hundreds of models on the internet",
        warning: "It needs a key from openrouter.ai, and most of its models cost money",
      },
    ],
  };
}
