import { expect, test } from "bun:test";
import type { SessionInfo } from "../shared/select";
import {
  aboutModel,
  addressOf,
  describeAge,
  groupSessions,
  keepChoiceOf,
  keepFrom,
  modelChoices,
  nameOfLevel,
  nameOfSender,
  parseAddress,
  rulesFor,
  accessOf,
  usualLevel,
} from "../web/logic";
import { toHtml } from "../web/markdown";

const info = (part: Partial<SessionInfo>): SessionInfo => ({
  title: "A message",
  agent: "a/1",
  agentName: "Assistant",
  provider: "",
  model: "",
  harness: "",
  harnessType: "basic.Harness",
  node: "",
  status: "idle",
  lastUsed: 0,
  keep: false,
  keepDays: -1,
  ...part,
});

test("how long a session is kept is one choice", () => {
  const choices = [[false, null], [true, null], [true, 7], [false, 0], [false, 7]] as const;
  expect(choices.map(([keep, days]) => keepChoiceOf(keep, days))).toEqual(["usual", "always", "always", "always", "7"]);
  expect(["usual", "always", "30"].map(keepFrom)).toEqual([
    { keep: false, keepDays: null },
    { keep: true, keepDays: null },
    { keep: false, keepDays: 30 },
  ]);
});

test("a message tells who sent it, unless it was this browser", () => {
  const nameOf = (id: string) => ({ "flow/ask": "Ask", "chat/a": "Helper" })[id] ?? id;
  const name = (by: object) => nameOfSender(by, "here", nameOf);
  expect([{ client: "here", user: "ada" }, { client: "phone", user: "ada" }, { client: "phone" }, { client: "flow", node: "flow/ask" }, { client: "pi", agent: "chat/a" }].map(name)).toEqual([
    "", "ada", "phone", "Ask", "Helper",
  ]);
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

test("sessions from the same node are one group", () => {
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
  for (const access of ["none", "read", "ask", "use"] as const) expect(accessOf(rulesFor(access))).toBe(access);
  expect(accessOf({ all: { select: {}, access: "ask" } })).toBe("ask");
  expect(accessOf({ all: { access: "use" }, locks: { select: { type: "DoorLock" }, access: "none" } })).toBe("rules");
  expect(accessOf({ all: { select: { type: "Lamp" }, access: "use" } })).toBe("rules");
  expect(accessOf({ lamps: { access: "use" } })).toBe("rules");
});
