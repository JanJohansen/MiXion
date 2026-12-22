// Call outputs: an object calls what it is linked to, and gets the result (DESIGN 9).

import { afterEach, expect, test } from "bun:test";
import type { BrokerOptions } from "@mixion/core";
import { cleanUp, connect, createBroker, errorCode, settle, until } from "./helpers";

afterEach(cleanUp);

async function setUp(options: BrokerOptions = {}) {
  const broker = createBroker({ removeAfterMs: 5, ...options });
  const asking = connect(broker, "asking");
  const asker = await asking.share(
    await asking.defineType({
      name: "acme.Asker",
      version: 1,
      callers: { run: { args: { text: "string", times: { type: "integer", default: 2 } }, result: { text: { type: "string", default: "nothing" } } } },
    }),
    { key: "asker" },
  );
  const answering = connect(broker, "answering");
  const type = await answering.defineType({
    name: "acme.Answerer",
    version: 1,
    calls: {
      tell: { args: { text: "string", times: { type: "integer", max: 5, default: 1 } }, result: { text: { type: "string", default: "" }, extra: { type: "number", default: 0 } } },
      slow: { seconds: 1, result: { text: { type: "string", default: "" } } },
    },
  });
  const answerer = await answering.share(type, { key: "answerer" });
  const user = connect(broker, "user");
  const links: any[] = [];
  user.links.watch((link) => links.push(link));
  const latest = (id: string) => links.findLast((link) => link.id === id);
  return { broker, asking, asker, answering, answerer, user, latest };
}

test("a call output makes the call that it is linked to, and gets the result", async () => {
  const { asker, answerer, user } = await setUp();
  const causes: any[] = [];
  answerer.calls.tell.handle(({ text, times }, cause) => {
    causes.push([times, cause.by.client, cause.source]);
    return { text: text.repeat(times), extra: 5 };
  });
  expect(await errorCode(asker.callers.run({ text: "a" }))).toBe("not_linked");
  const link = await user.link(asker.callers.run, answerer.calls.tell);
  // Only what the call output has.
  expect(await asker.callers.run({ text: "ab" })).toEqual({ text: "abab" });
  // An argument that does not fit an optional one is left out, as with an event.
  expect(await asker.callers.run({ text: "c", times: 9 })).toEqual({ text: "c" });
  expect(causes).toEqual([
    [2, "user", "asking/asker#callers.run"],
    [1, "user", "asking/asker#callers.run"],
  ]);
  await link.remove();
  expect(await errorCode(asker.callers.run({ text: "a" }))).toBe("not_linked");
});

test("several calls at once each get their own result", async () => {
  const { asker, answerer, user } = await setUp();
  const waiting: Record<string, () => void> = {};
  answerer.calls.tell.handle(({ text }) => new Promise((resolve) => (waiting[text] = () => resolve({ text: `${text}!` }))));
  await user.link(asker.callers.run, answerer.calls.tell);
  const [a, b] = [asker.callers.run({ text: "a" }), asker.callers.run({ text: "b" })];
  await until(() => waiting.a && waiting.b);
  waiting.b!();
  expect(await b).toEqual({ text: "b!" });
  waiting.a!();
  expect(await a).toEqual({ text: "a!" });
});

test("a call output has one link, and a call has any number", async () => {
  const { asking, asker, answerer, user } = await setUp();
  const other = await asking.share("acme.Asker@1", { key: "other" });
  await user.link(asker.callers.run, answerer.calls.tell);
  expect(await errorCode(user.link(asker.callers.run, answerer.calls.slow))).toBe("port_linked");
  await user.link(other.port("callers.run"), answerer.calls.tell);
});

test("a problem is told to the caller and shown at the link, until a call succeeds", async () => {
  const { asker, answering, answerer, user, latest } = await setUp();
  answerer.calls.tell.handle(({ text }) => {
    if (text === "bad") throw new Error("Not that");
    return { text };
  });
  const { id } = await user.link(asker.callers.run, answerer.calls.tell);
  await expect(asker.callers.run({ text: "bad" })).rejects.toThrow("Not that");
  await until(() => latest(id).problem?.message === "Not that");
  expect(await asker.callers.run({ text: "good" })).toEqual({ text: "good" });
  await until(() => latest(id).problem === null);
  expect(await errorCode(asker.callers.run({ text: 5 as never }))).toBe("invalid_value");

  answering.disconnect();
  expect(await errorCode(asker.callers.run({ text: "good" }))).toBe("offline");
  await until(() => answering.status === "online");
  await until(() => user.object(answerer.id) && latest(id).problem?.code === "offline");
  await settle();
  expect(await asker.callers.run({ text: "again" })).toEqual({ text: "again" });
});

test("the owner of an object is the only one that can use its call outputs", async () => {
  const { asker, answerer, user } = await setUp();
  await user.link(asker.callers.run, answerer.calls.tell);
  const request = (message: object) => errorCode(user.request({ op: "call.linked", object: asker.id, caller: "run", args: { text: "a" }, ...message } as never));
  expect(await request({})).toBe("denied");
  expect(await request({ object: "asking/nobody" })).toBe("not_found");
});

test("the type of the callee decides how long a call may take, for every caller", async () => {
  const { asker, answerer, user, latest } = await setUp({ requestTimeoutMs: 40 });
  const slowly = (ms: number) => () => Bun.sleep(ms).then(() => ({ text: "done" }));
  answerer.calls.slow.handle(slowly(120));
  answerer.calls.tell.handle(slowly(120));
  const { id } = await user.link(asker.callers.run, answerer.calls.slow);
  expect(await asker.callers.run({ text: "" })).toEqual({ text: "done" });
  expect(await user.object(answerer.id, "acme.Answerer@1").port("calls.slow")()).toEqual({ text: "done" });
  expect(await errorCode(user.object(answerer.id).port("calls.tell")({ text: "" }))).toBe("timeout");
  answerer.calls.slow.handle(slowly(1200));
  expect(await errorCode(asker.callers.run({ text: "" }))).toBe("timeout");
  await until(() => latest(id).problem?.code === "timeout");
});

test("a value that an older program does not return has its default", async () => {
  const { asker, answerer, user } = await setUp();
  answerer.calls.tell.handle(() => {});
  expect(await user.object(answerer.id).port("calls.tell")({ text: "a" })).toEqual({ text: "", extra: 0 });
  const link = await user.link(asker.callers.run, answerer.calls.tell);
  expect(await asker.callers.run({ text: "a" })).toEqual({ text: "" });
  // A lamp has nothing to return, so the call output fills in its own.
  const lamp = await user.share("Lamp@1", { key: "lamp" });
  lamp.calls.identify.handle(() => {});
  await link.remove();
  await user.link(asker.callers.run, lamp.calls.identify);
  expect(await asker.callers.run({ text: "a" })).toEqual({ text: "nothing" });
});
