// The smallest harness there can be: it sends the conversation, and shows the answer.

import type { HarnessProgram, Message } from "@mixion/agent";

export const basic: HarnessProgram = {
  open: ({ definition: { instructions } }) => ({
    async ask({ messages, model, answer, signal }) {
      if (model.format !== "openai") throw new Error(`Basic cannot use a model server with the format ${model.format}`);
      const response = await fetch(`${model.url}/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model: model.name,
          messages: [...(instructions ? [{ role: "system", content: instructions }] : []), ...messages.flatMap(forModel)],
          stream: true,
          stream_options: { include_usage: true },
        }),
        signal,
      });
      if (!response.ok) throw new Error(problemIn(await response.text()) || `The model server answered ${response.status}`);
      let isCut = false;
      for await (const data of eventsIn(response.body!)) {
        if (data.error) throw new Error(textOf(data.error.message) || "The model server failed");
        const { delta, finish_reason: reason } = data.choices?.[0] ?? {};
        // Servers do not agree on the name.
        answer.thinking(textOf(delta?.reasoning_content ?? delta?.reasoning));
        answer.text(textOf(delta?.content));
        if (reason === "length") isCut = true;
        const { prompt_tokens: input = 0, completion_tokens: output = 0 } = data.usage ?? {};
        if (data.usage) answer.usage({ input, output });
      }
      if (isCut) throw new Error("The answer became too long for the model");
    },
  }),
};

function forModel({ role, text = "" }: Message) {
  return role === "tool" || !text ? [] : [{ role, content: text }];
}

const textOf = (value: unknown) => (typeof value === "string" ? value : "");

function problemIn(body: string): string {
  try {
    const { error } = JSON.parse(body);
    return textOf(error?.message ?? error);
  } catch {
    return body.slice(0, 300);
  }
}

/** Reads "data: {...}" line by line, until "data: [DONE]". */
export async function* eventsIn(body: ReadableStream<Uint8Array>): AsyncGenerator<any> {
  const decoder = new TextDecoder();
  let rest = "";
  for await (const bytes of body) {
    rest += decoder.decode(bytes, { stream: true });
    const lines = rest.split("\n");
    rest = lines.pop()!;
    for (const line of lines) {
      const data = /^data:\s*(.*?)\s*$/.exec(line)?.[1];
      if (data === "[DONE]") return;
      if (data) yield JSON.parse(data);
    }
  }
  // A complete answer ends with [DONE].
  throw new Error("The connection to the model server was lost");
}
