import { afterEach, expect, test } from "bun:test";
import { OtherVoices } from "../src/one-voice";

const closing: OtherVoices[] = [];
afterEach(() => {
  for (const voices of closing.splice(0)) voices.close();
});

/** The voice of one page. */
function open(session: string | null = null, isSpeaking = false) {
  const done: string[] = [];
  const now = { session, isSpeaking };
  const others = new OtherVoices({
    isSpeaking: () => now.isSpeaking,
    reads: () => now.session,
    hush: () => void done.push("hush"),
    leave: () => void done.push("leave"),
  });
  closing.push(others);
  return { others, done, now };
}
async function until(isTrue: () => boolean) {
  for (const end = Date.now() + 2000; !isTrue(); ) {
    if (Date.now() > end) throw new Error("It did not happen");
    await new Promise((done) => setTimeout(done, 1));
  }
}

test("when one voice is used, the others read nothing more", async () => {
  const [corner, chat, tile] = [open("pi/1"), open("pi/2"), open()];
  chat.others.leave();
  await until(() => corner.done.length > 0 && tile.done.length > 0);
  expect([corner.done, chat.done, tile.done]).toEqual([["leave"], [], ["leave"]]);
});

test("a conversation can be left alone, while others are still read", async () => {
  const [corner, tile, chat] = [open("pi/1"), open("pi/2"), open()];
  chat.others.leaveSession("pi/1");
  chat.others.hush(); // It comes after, so the first has arrived when this has.
  await until(() => tile.done.length > 0 && corner.done.length > 1);
  expect([corner.done, tile.done]).toEqual([["leave", "hush"], ["hush"]]);
});

test("a page knows that another one speaks, also if it was opened later", async () => {
  const corner = open("pi/1", true);
  const chat = open();
  await until(() => chat.others.isSpeaking.value);
  expect(corner.others.isSpeaking.value).toBeFalse();
  corner.now.isSpeaking = false;
  corner.others.tell();
  await until(() => !chat.others.isSpeaking.value);
});

test("a page that is closed while it speaks is forgotten", async () => {
  const [corner, chat] = [open("pi/1", true), open()];
  corner.others.tell();
  await until(() => chat.others.isSpeaking.value);
  corner.others.close();
  closing.splice(closing.indexOf(corner.others), 1);
  await until(() => !chat.others.isSpeaking.value);
});
