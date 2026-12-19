import { expect, test } from "bun:test";
import type { SessionInfo } from "../shared/select";
import {
  aboutModel,
  addPiece,
  addressOf,
  describeAge,
  groupSessions,
  mergeSaved,
  type Message,
  modelChoices,
  nameOfLevel,
  parseAddress,
  readAloudNow,
  rulesFor,
  thingsOf,
  usualLevel,
} from "../web/logic";
import { toHtml } from "../web/markdown";

const answer = (text: string, thinking = ""): Message => ({ role: "assistant", text, thinking, time: 1, isStopped: false });
const info = (part: Partial<SessionInfo>): SessionInfo => ({
  title: "A question",
  agent: "a/1",
  agentName: "Assistant",
  provider: "",
  model: "",
  harness: "plugin-basic",
  node: "",
  state: "idle",
  lastUsed: 0,
  keep: false,
  ...part,
});

test("pieces are added in their place, also when they overlap with what was saved", () => {
  const piece = (at: number, text: string) => ({ message: "m1", part: "text" as const, at, text });
  let shown = { m1: answer("Cop") };
  const add = (at: number, text: string) => (shown = addPiece(shown, piece(at, text)) as typeof shown).m1.text;
  expect(add(3, "en")).toBe("Copen");
  expect(add(3, "en")).toBe("Copen"); // It was there already.
  expect(add(4, "nha")).toBe("Copenha");
  expect(add(9, "!")).toBe("Copenha"); // Something is missing before it.
  expect(addPiece({}, piece(0, "x"))).toEqual({});
});

test("what was saved is used, unless the pieces are ahead of it", () => {
  const shown = { m1: answer("Copenhagen is", "Hm") };
  expect(mergeSaved(shown, { m1: answer("Copen", "Hmm") })).toEqual({ m1: answer("Copenhagen is", "Hmm") });
  expect(mergeSaved(shown, { m1: answer("Aarhus", "Oh") })).toEqual({ m1: answer("Aarhus", "Oh") });
  const retried = { ...answer("Copen"), time: 2 };
  expect(mergeSaved(shown, { m1: retried })).toEqual({ m1: retried });
  expect(mergeSaved(shown, { m2: answer("New") })).toEqual({ m2: answer("New") });
});

test("what a model can do, also when its server tells less", () => {
  const models = { small: { name: "Small" }, eyes: { images: true, thinking: ["off", "high"] } };
  expect(aboutModel(models)).toEqual({ canSee: false, levels: [] });
  expect(aboutModel(models, "eyes")).toEqual({ canSee: true, levels: ["off", "high"] });
  expect(aboutModel(models, "toString")).toEqual({ canSee: false, levels: [] });
  expect(aboutModel(null, "eyes")).toEqual({ canSee: false, levels: [] });
  expect(["off", "low", "xhigh"].map(nameOfLevel)).toEqual(["No thinking", "Low", "Very high"]);
  expect(usualLevel("high", ["off", "high"])).toBe("As the agent: high");
  expect(usualLevel("low", ["off", "high"])).toBe("Usual thinking");
});

test("a conversation decides about its voice before its agent does", () => {
  expect(readAloudNow("agent", "always")).toBe("always");
  expect(readAloudNow("never", "always")).toBe("never");
  expect(readAloudNow("always", "never")).toBe("always");
  expect(readAloudNow(undefined, null)).toBe("spoken");
});

test("conversations from the same node are one group", () => {
  const sessions = {
    "b/1": info({ title: "Heat?", node: "flow/ask", lastUsed: 5 }),
    "b/2": info({ title: "Hello", lastUsed: 4 }),
    "b/3": info({ title: "Heat?", node: "flow/ask", lastUsed: 3 }),
    "b/4": info({ title: "Hi", lastUsed: 9 }),
  };
  const ids = (search = "") => groupSessions(sessions, search).map(({ items }) => items.map(({ id }) => id));
  expect(ids()).toEqual([["b/4"], ["b/1", "b/3"], ["b/2"]]);
  expect(ids("hel ass")).toEqual([["b/2"]]);
});

test("the model that was chosen can be chosen, also when its server is not running", () => {
  const providers = [{ id: "s/1", name: "Seppia", models: {} }];
  const labels = (current: { provider: string; name?: string } | null) =>
    modelChoices(providers, current).map(({ label }) => label);
  expect(labels({ provider: "s/1" })).toEqual(["Seppia: the first model it has"]);
  expect(labels({ provider: "s/1", name: "qwen" })).toEqual(["Seppia: the first model it has", "Seppia: qwen"]);
});

test("addresses can be read back", () => {
  expect(parseAddress(addressOf("session", "plugin-basic/new 1"))).toEqual({ page: "session", id: "plugin-basic/new 1" });
  expect(parseAddress("")).toEqual({ page: "", id: "" });
  expect(parseAddress("#/%")).toEqual({ page: "", id: "" });
  expect(describeAge(0, 3 * 60 * 60_000)).toBe("3 h");
});

test("an answer cannot bring HTML, scripts or pictures", () => {
  expect(toHtml("**Yes** <img src=x onerror=alert(1)>")).not.toContain("<img");
  expect(toHtml("![x](https://example.com/secret.png)")).not.toContain("<img");
  expect(toHtml("[x](javascript:alert(1))")).not.toContain("<a");
  expect(toHtml("[x](https://example.com)")).toContain('rel="noreferrer noopener"');
});

test("what an agent may do is shown as one choice, unless it has rules of its own", () => {
  for (const things of ["none", "read", "ask", "use"] as const) expect(thingsOf(rulesFor(things))).toBe(things);
  expect(thingsOf({ all: { select: {}, access: "ask" } })).toBe("ask");
  expect(thingsOf({ all: { access: "use" }, locks: { select: { type: "DoorLock" }, access: "none" } })).toBe("rules");
  expect(thingsOf({ all: { select: { type: "Lamp" }, access: "use" } })).toBe("rules");
  expect(thingsOf({ lamps: { access: "use" } })).toBe("rules");
});
