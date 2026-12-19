// The smallest harness there can be: it sends the conversation, and shows the answer.

import { effortOf, type HarnessProgram, type Message, type Question } from "@mixion/agent";

/** The latest ones. Each question sends all of the conversation again, and servers only take some. */
const MOST_PICTURES = 8;

export const basic: HarnessProgram = {
  open: ({ definition: { instructions } }) => ({
    async ask(question) {
      const { model, answer, signal, thinking } = question;
      if (model.format !== "openai") throw new Error(`Basic cannot use a model server with the format ${model.format}`);
      const response = await fetch(`${model.url}/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json", ...(model.token && { authorization: `Bearer ${model.token}` }) },
        body: JSON.stringify({
          model: model.name,
          messages: [...(instructions ? [{ role: "system", content: instructions }] : []), ...messagesFor(question)],
          ...(thinking && { reasoning_effort: effortOf(thinking) }),
          stream: true,
          stream_options: { include_usage: true },
        }),
        signal,
      });
      if (!response.ok) throw new Error(problemIn(await response.text()) || `The model server answered ${response.status}`);
      let isCut = false;
      let firstAt = 0;
      for await (const data of eventsIn(response.body!)) {
        if (data.error) throw new Error(textOf(data.error.message) || "The model server failed");
        const { delta, finish_reason: reason } = data.choices?.[0] ?? {};
        // Servers do not agree on the name.
        const thinking = textOf(delta?.reasoning_content ?? delta?.reasoning);
        const text = textOf(delta?.content);
        if (thinking || text) firstAt ||= performance.now();
        answer.thinking(thinking);
        answer.text(text);
        if (reason === "length") isCut = true;
        const { prompt_tokens: input = 0, completion_tokens: output = 0 } = data.usage ?? {};
        if (data.usage) answer.usage({ input, output, seconds: firstAt && (performance.now() - firstAt) / 1000 });
      }
      if (isCut) throw new Error("The answer became too long for the model");
    },
  }),
};

function messagesFor({ messages, model, pictureOf }: Question): object[] {
  const sent = new Set(model.images ? messages.flatMap(({ pictures = [] }, at) => pictures.map((_, index) => `${at} ${index}`)).slice(-MOST_PICTURES) : []);
  return messages.flatMap(({ role, text = "", pictures = [] }: Message, at): object[] => {
    if (role === "tool") return [];
    if (pictures.length === 0) return text ? [{ role, content: text }] : [];
    const seen = pictures.flatMap((name, index) => (sent.has(`${at} ${index}`) ? (pictureOf(name) ?? []) : []));
    const missing = pictures.length - seen.length;
    const words = [text, missing > 0 && `(${missing} of the pictures sent with this cannot be seen any more)`].filter(Boolean).join("\n");
    if (seen.length === 0) return [{ role, content: words }];
    const urls = seen.map(({ type, data }) => ({ type: "image_url", image_url: { url: `data:${type};base64,${data}` } }));
    return [{ role, content: [...(words ? [{ type: "text", text: words }] : []), ...urls] }];
  });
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
