import { expect, test } from "bun:test";
import { type Descriptor, EVERYTHING, NOTHING, type Offer } from "@mixion/core";
import { addressIn, hashOf, HOME, parseAddress, SETTINGS, urlInFrame } from "../web/address";
import { changesOf, choicesFor, contentsOf, describePermissions, entriesToAdd, profileOf, temporaryId, withProfile } from "../web/logic";

test("the address of the page leads to what an app shows, and back", () => {
  const origin = "http://localhost:7400";
  for (const [hash, url] of [
    ["#/flow/plugin-flow/hall", "/apps/flow/#/plugin-flow/hall"],
    ["#/explorer/type/Lamp@1", "/apps/explorer/#/type/Lamp@1"],
    ["#/my-app2", "/apps/my-app2/"],
  ] as const) {
    const address = parseAddress(hash);
    expect(urlInFrame(address)).toBe(url);
    expect(addressIn(url, origin)).toEqual(address);
    expect(addressIn(origin + url, origin)).toEqual(address);
    expect(hashOf(address)).toBe(hash);
  }
  // A link from an app to Settings.
  expect(addressIn("/apps/home/#/home/settings", origin)).toEqual({ app: HOME, path: SETTINGS });
  expect(parseAddress("")).toEqual({ app: "", path: "" });
  expect(parseAddress("#/../evil")).toEqual({ app: "", path: "" });
  // Somewhere in an app that it has no address for.
  expect(addressIn("/apps/radio/#top", origin)).toEqual({ app: "radio", path: "" });
  for (const url of ["https://example.com/apps/flow/", "/plugins/flow/icon", "about:blank", "javascript:alert(1)"]) {
    expect(addressIn(url, origin)).toBeNull();
  }
});

test("permissions are described in words", () => {
  expect(describePermissions(NOTHING)).toBe("nothing");
  expect(describePermissions({ ...NOTHING, share: ["Lamp", "x.*"], read: ["*"], control: ["*"] })).toBe(
    "share Lamp, x.*; read and control everything",
  );
  expect(describePermissions(EVERYTHING)).toBe(
    "share, read, control, edit and create everything; act for others with everything; record history; approve clients and plugins",
  );
});

test("a profile is recognised by its permissions, and keeps what a client shares", () => {
  const wants = { ...NOTHING, share: ["AudioStation"], read: ["*"], control: ["*"], create: ["SpeechToText", "TextToSpeech"] };
  expect(profileOf(wants)).toBe("user"); // What a browser asks for.
  for (const name of ["user", "developer"] as const) {
    expect(withProfile(name, wants)).toMatchObject({ share: ["AudioStation"], admin: false });
    expect(profileOf(withProfile(name, wants))).toBe(name);
  }
  expect(withProfile("user", wants).edit).toEqual([]);
  expect(profileOf(withProfile("administrator", wants))).toBe("administrator");
  expect(profileOf({ ...wants, read: ["Lamp"] })).toBe("");
});

test("only settings that have been changed are sent", () => {
  const settings = { values: { url: "http://house", every: 60, list: [1] } };
  expect(changesOf(settings, {})).toEqual({ values: {}, clear: [], isChanged: false });
  expect(changesOf(settings, { url: "http://house", list: [1] }).isChanged).toBeFalse();
  expect(changesOf(settings, { url: "http://other", token: "secret", every: null })).toEqual({
    values: { url: "http://other", token: "secret" },
    clear: ["every"],
    isChanged: true,
  });
});

test("entries that are added get an id from their name when they are saved", () => {
  const before = { openrouter: { name: "OpenRouter" }, gone: { name: "Gone" } };
  expect(temporaryId({})).toBe("+1");
  expect(temporaryId({ "+1": {}, "+3": {} })).toBe("+2");
  const servers = { openrouter: before.openrouter, "+1": { name: "Big box" }, "+2": { name: "Gone" }, "+3": { name: "" } };
  expect(changesOf({ values: { servers: before } }, { servers }).values.servers).toEqual({
    openrouter: { name: "OpenRouter" },
    bigBox: { name: "Big box" },
    gone2: { name: "Gone" }, // Another one than before, so it must not get its key.
    entry: { name: "" },
  });
  const choice = (id: string) => ({ value: { [id]: {} }, label: id, detail: "", warning: "" });
  const found = { choices: { servers: [choice("ollama"), choice("openrouter")] } };
  expect(entriesToAdd(found, "servers", before).map(({ label }) => label)).toEqual(["ollama"]);
  expect(entriesToAdd(found, "other", before)).toEqual([]);
});

test("what was found is only shown if there is something to choose", () => {
  const choice = (value: string) => ({ value, label: value, detail: "", warning: "" });
  const choices = { program: [choice("seppia")], model: [choice("a"), choice("b")], none: [] };
  expect(choicesFor({ choices }, "program", "seppia")).toEqual([]);
  expect(choicesFor({ choices }, "program", "other")).toHaveLength(1);
  expect(choicesFor({ choices }, "model", "a")).toHaveLength(2);
  expect(choicesFor({ choices }, "none", undefined)).toEqual([]);
  expect(choicesFor({ choices }, "constructor", undefined)).toEqual([]);
});

test("the contents of a plugin are found by its name", () => {
  const plugins = { time: { parts: ["operators"] }, flow: { parts: ["server", "web"] }, radio: { parts: ["server"] } };
  const types = ["time.Delay@1", "timer.Other@1", "Flow@1", "function.Sum@1"];
  const all = {
    offers: types.map((type) => ({ id: `plugin-flow/${type}`, type }) as Offer),
    objects: [
      { id: "plugin-radio/one" },
      { id: "plugin-radio/two", internal: true },
      { id: "plugin-radio2/one" },
    ] as Descriptor[],
  };
  const namesOf = (id: string) => {
    const { nodes, offers, objects } = contentsOf(id, plugins as never, all);
    return [nodes.map(({ type }) => type), offers.map(({ type }) => type), objects.map(({ id }) => id)];
  };
  expect(namesOf("time")).toEqual([["time.Delay@1"], [], []]);
  expect(namesOf("flow")).toEqual([[], ["timer.Other@1", "Flow@1", "function.Sum@1"], []]);
  expect(namesOf("radio")).toEqual([[], [], ["plugin-radio/one"]]);
});
