// Makes a model ready for a question (DESIGN 14.6).

import type { Hub } from "@mixion/sdk";
import type { Definition, ReadyModel } from "./program";

const PAUSE_MS = 200;

/** Starts the model provider if that is needed, which can take minutes. */
export async function prepareModel(hub: Hub, { provider, name }: Definition["model"], signal: AbortSignal): Promise<ReadyModel> {
  const server = hub.object(provider, "ModelProvider@1");
  while (!(await unlessStopped(server.calls.prepare(), signal)).isReady) {
    // Most wait before they say that they are not ready, but not all.
    await unlessStopped(new Promise((resolve) => setTimeout(resolve, PAUSE_MS)), signal);
  }
  const [url, format, models] = await unlessStopped(
    Promise.all([server.outs.url.get(), server.outs.format.get(), server.outs.models.get()]),
    signal,
  );
  const all = models ?? {};
  const chosen = name || Object.keys(all)[0];
  if (!url || !chosen) throw new Error("The model provider has no model");
  if (!Object.hasOwn(all, chosen)) {
    throw new Error(`The model provider does not have ${chosen}. It has ${Object.keys(all).join(", ") || "no models"}`);
  }
  const needsToken = await unlessStopped(server.outs.needsToken.get(), signal);
  const { token } = needsToken ? await unlessStopped(server.calls.token(), signal) : { token: "" };
  const { context = 0, images = false, thinking = [] } = all[chosen]!;
  return { url, format: format ?? "openai", name: chosen, context, images, thinking, token };
}

/** How a level is written in a request in the format of OpenAI. Some models can only think or not, and take any level as a yes. */
export const effortOf = (level: string): string => (({ off: "none", on: "medium" }) as Record<string, string>)[level] ?? level;

/** Gives up at once when somebody stops the answer, also if the other side does not. */
export function unlessStopped<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const stop = () => reject(new Error("It was stopped"));
    if (signal.aborted) stop();
    signal.addEventListener("abort", stop, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", stop));
  });
}
