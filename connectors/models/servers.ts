// Asks a model server which models it has. Most have the format of OpenAI, and some tell more.

export interface Model {
  name: string;
  context: number;
  images: boolean;
}
export type Models = Record<string, Model>;

/** Kinds of models that guess ahead for another one, and cannot answer by themselves. */
const HELPERS = ["dflash"];
const NEAR_MS = 5000;
const FAR_MS = 20_000;

/** "http://127.0.0.1:1234/" becomes "http://127.0.0.1:1234/v1", which all requests begin with. */
export function baseOf(address: string): string {
  const url = new URL(address.trim());
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("The address must begin with http:// or https://");
  if (url.username || url.password) throw new Error("The address must not have a password in it. Use the key instead");
  const path = url.pathname.replace(/\/+$/, "");
  return `${url.origin}${/\/v\d+[a-z]*$/.test(path) ? path : `${path}/v1`}`;
}

export const isOnThisMachine = (base: string): boolean =>
  /^(localhost|127(\.\d+){3}|\[::1\])$/.test(new URL(base).hostname);

async function ask(url: string, key: string, body?: object): Promise<any> {
  const response = await fetch(url, {
    method: body ? "POST" : "GET",
    headers: { ...(key && { authorization: `Bearer ${key}` }), ...(body && { "content-type": "application/json" }) },
    ...(body && { body: JSON.stringify(body) }),
    redirect: "error", // The key is only for this address.
    signal: AbortSignal.timeout(isOnThisMachine(url) ? NEAR_MS : FAR_MS),
  });
  if (response.status === 401 || response.status === 403) {
    throw new Error(key ? "It does not accept the key" : "It needs a key");
  }
  if (!response.ok) throw new Error(`It answered ${response.status}`);
  return response.json();
}

/** All that can answer questions, by the name that is used in requests. */
export async function readModels(base: string, key: string): Promise<Models> {
  // OpenRouter shows its list to all, also with a wrong key. This tells whether the key can be used.
  if (new URL(base).hostname === "openrouter.ai") await ask(`${base}/key`, key);
  const { data } = await ask(`${base}/models`, key);
  if (!Array.isArray(data)) throw new Error("It does not have the format of OpenAI");
  const all: Models = {};
  for (const { id, name, context_length, architecture } of data) {
    if (typeof id !== "string" || !id) continue;
    // OpenRouter tells what each can read and write.
    const { input_modalities: reads, output_modalities: writes } = architecture ?? {};
    if (Array.isArray(writes) && !writes.includes("text")) continue;
    all[id] = {
      name: typeof name === "string" && name ? name : id,
      context: Math.max(0, Math.trunc(Number(context_length) || 0)),
      images: Array.isArray(reads) && reads.includes("image"),
    };
  }
  if (!isOnThisMachine(base)) return all;
  return (await fromLmStudio(base, all)) ?? (await fromOllama(base, all)) ?? all;
}

async function fromLmStudio(base: string, all: Models): Promise<Models | null> {
  const { data } = await ask(`${new URL(base).origin}/api/v0/models`, "").catch(() => ({ data: null }));
  if (!Array.isArray(data)) return null;
  const models: Models = {};
  for (const { id, type, arch, loaded_context_length: loaded } of data) {
    if (!Object.hasOwn(all, id) || !["llm", "vlm"].includes(type) || HELPERS.includes(arch)) continue;
    // It can load a model with less than the model's own limit, so that limit says nothing before.
    models[id] = { ...all[id]!, context: Number(loaded) || 0, images: type === "vlm" };
  }
  return models;
}

/** What Ollama has told about each model. They do not change without another digest. */
const known = new Map<string, string[]>();

async function fromOllama(base: string, all: Models): Promise<Models | null> {
  const { origin } = new URL(base);
  const { models: list } = await ask(`${origin}/api/tags`, "").catch(() => ({ models: null }));
  if (!Array.isArray(list)) return null;
  const models: Models = {};
  for (const { name, digest } of list) {
    if (!Object.hasOwn(all, name)) continue;
    if (!known.has(digest)) {
      const { capabilities } = await ask(`${origin}/api/show`, "", { model: name }).catch(() => ({ capabilities: null }));
      if (Array.isArray(capabilities)) known.set(digest, capabilities);
    }
    const can = known.get(digest) ?? ["completion"];
    if (!can.includes("completion")) continue; // For searching, not for answers.
    // It is not told how long a conversation can be, since Ollama uses less than the model can.
    models[name] = { ...all[name]!, images: can.includes("vision") };
  }
  return models;
}

/** Those that somebody has chosen, by a part of their names. */
export function onlyThese(models: Models, only: readonly string[]): Models {
  const parts = only.map((part) => part.trim().toLowerCase()).filter(Boolean);
  if (parts.length === 0) return models;
  const isChosen = (id: string, { name }: Model) => parts.some((part) => `${id}\n${name}`.toLowerCase().includes(part));
  return Object.fromEntries(Object.entries(models).filter(([id, model]) => isChosen(id, model)));
}
