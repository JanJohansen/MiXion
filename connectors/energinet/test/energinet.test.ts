import { afterEach, expect, test } from "bun:test";
import { createHub } from "@mixion/sdk";
import { waitFor } from "@mixion/sdk/testing";
import type { Fetch } from "../api";
import { perQuarter, startConnector } from "../connector";

// 20:07 in Denmark, so the prices for the next day are known.
const NOW = Date.parse("2026-12-13T19:07:00Z");
const MINUTE = 60_000;

const at = (time: number) => new Date(time).toISOString().slice(0, 19);
const iso = (minutes: number) => at(NOW + minutes * MINUTE);

/** What Energi Data Service answers, in the form that it had in December 2026. */
const ANSWERS: Record<string, unknown[]> = {
  DayAheadPrices: ["DK1", "DK2"].flatMap((PriceArea, index) =>
    // From 00:00 to 24:00 on the next day.
    Array.from({ length: 192 }, (_, quarter) => ({
      TimeUTC: at(Date.parse("2026-12-12T23:00:00Z") + quarter * 15 * MINUTE),
      PriceArea,
      DayAheadPriceDKK: quarter * 10 + index + 0.123456,
    })),
  ),
  CO2Emis: [
    { Minutes5UTC: iso(-2), PriceArea: "DK1", CO2Emission: 294 },
    { Minutes5UTC: iso(-2), PriceArea: "DK2", CO2Emission: null },
    { Minutes5UTC: iso(-7), PriceArea: "DK1", CO2Emission: 292 },
    { Minutes5UTC: iso(-7), PriceArea: "DK2", CO2Emission: 160 },
  ],
  CO2EmisProg: [
    { Minutes5UTC: "2026-12-13T19:10:00", PriceArea: "DK1", CO2Emission: 300 },
    { Minutes5UTC: "2026-12-13T19:15:00", PriceArea: "DK1", CO2Emission: 310 },
    { Minutes5UTC: "2026-12-13T19:20:00", PriceArea: "DK1", CO2Emission: 321 },
  ],
  PowerSystemRightNow: [
    {
      Minutes1UTC: iso(-1),
      CO2Emission: 241.470001,
      ProductionGe100MW: 1379.089966,
      ProductionLt100MW: 818.890015,
      SolarPower: 2.63,
      OffshoreWindPower: 215.979996,
      OnshoreWindPower: 153.660004,
      Exchange_Sum: 2867.679932,
    },
  ],
};

const cleanUps: (() => void)[] = [];
afterEach(() => {
  for (const cleanUp of cleanUps.splice(0)) cleanUp();
});

async function start(answers = ANSWERS, { startAt = NOW, respond }: { startAt?: number; respond?: Fetch } = {}) {
  const asked: URL[] = [];
  const log: string[] = [];
  const fetch: Fetch = async (url, options) => {
    asked.push(new URL(url));
    if (respond) return respond(url, options);
    return Response.json({ records: answers[new URL(url).pathname.split("/").at(-1)!] });
  };
  const startedAt = Date.now();
  const hub = createHub({ uid: "plugin-energinet" });
  const { stop } = await startConnector(hub, {
    fetch,
    now: () => startAt + Date.now() - startedAt,
    log: (text) => log.push(text),
  });
  cleanUps.push(stop, () => hub.close());
  const out = (name: string) => hub.object(`plugin-energinet/${name.split(".")[0]}`).port(`outs.${name.split(".")[1]}`);
  return { asked, log, out: out as (name: string) => any };
}

test("shares prices in DKK per kWh, and CO₂", async () => {
  const { out, asked } = await start();
  // 20:00 is quarter 80 of the day.
  await waitFor(out("DK1.price"), 0.8001);
  await waitFor(out("DK2.price"), 0.8011);
  const prices = await out("DK1.prices").get();
  expect(prices).toHaveLength(192);
  expect(prices[0]).toEqual({ time: Date.parse("2026-12-12T23:00:00Z"), price: 0.0001 });
  await waitFor(out("DK1.co2"), 294);
  // The newest one is missing.
  await waitFor(out("DK2.co2"), 160);
  expect(await out("DK1.co2Forecast").get()).toEqual([
    { time: Date.parse("2026-12-13T19:00:00Z"), co2: 300 },
    { time: Date.parse("2026-12-13T19:15:00Z"), co2: 316 },
  ]);
  expect(asked.map(({ pathname }) => pathname.split("/").at(-1)).sort()).toEqual(Object.keys(ANSWERS).sort());
});

test("shares where the power comes from", async () => {
  const { out } = await start();
  await waitFor(out("power-system.powerStations"), 2198);
  expect(await out("power-system.solar").get()).toBe(2.6);
  expect(await out("power-system.offshoreWind").get()).toBe(216);
  expect(await out("power-system.onshoreWind").get()).toBe(153.7);
  expect(await out("power-system.imported").get()).toBe(2867.7);
  expect(await out("power-system.co2").get()).toBe(241.5);
});

test("the last day is kept, so nobody is asked again for a graph of it", async () => {
  const power = (ANSWERS.PowerSystemRightNow as Record<string, unknown>[])[0]!;
  const minute = (ago: number, SolarPower: number | null) => ({ ...power, Minutes1UTC: iso(-ago), SolarPower });
  const answers = { ...ANSWERS, PowerSystemRightNow: [minute(38, null), minute(39, 2), minute(40, 2), minute(50, 1), minute(70, 0)] };
  const { out, asked } = await start(answers);
  // Asked at once, when nothing has been read yet.
  const [from, to] = [NOW - 60 * MINUTE, NOW];
  const [solar, wind, atStart] = await Promise.all([
    out("power-system.solar").history({ from, to }),
    out("power-system.onshoreWind").history({ from: from + 5, to }),
    out("power-system.solar").history({ last: 1, to: from }),
  ]);
  expect(solar.entries).toMatchObject([
    { time: NOW - 50 * MINUTE, value: 1 },
    { time: NOW - 40 * MINUTE, value: 2 },
  ]);
  expect(wind.entries).toEqual([]);
  expect(atStart.entries).toMatchObject([{ value: 0 }]);
  const price = await out("DK2.price").history({ from: NOW - 20 * MINUTE, to: NOW });
  expect(price.entries).toMatchObject([{ time: NOW - 7 * MINUTE, value: 0.8011 }]);
  await expect(out("DK2.prices").history({ last: 1 })).rejects.toMatchObject({ code: "no_history" });
  // Only the regular questions.
  expect(asked).toHaveLength(4);
  // 26 hours, or a minute more if the clock has moved since the question was made.
  expect(asked.find(({ pathname }) => pathname.endsWith("CO2Emis"))!.searchParams.get("startOffset")).toMatch(/^-PT156[01]M$/);

  // Those who look further back cause one more, also if several ask for nearly the same.
  const days = { from: NOW - 3 * 24 * 60 * MINUTE, to: NOW };
  await Promise.all(["solar", "imported"].map((name) => out(`power-system.${name}`).history(days)));
  await out("power-system.solar").history({ last: 1, to: days.from });
  expect(asked).toHaveLength(5);
  expect(Object.fromEntries(asked[4]!.searchParams)).toMatchObject({ timezone: "UTC", start: "2026-12-10T18:07" });
});

test("the price of yesterday is not among those of today", async () => {
  const yesterday = { TimeUTC: "2026-12-12T22:45:00", PriceArea: "DK1", DayAheadPriceDKK: 500 };
  const { out } = await start({ ...ANSWERS, DayAheadPrices: [yesterday, ...ANSWERS.DayAheadPrices!] });
  await waitFor(out("DK1.price"), 0.8001);
  expect(await out("DK1.prices").get()).toHaveLength(192);
  const before = Date.parse("2026-12-12T23:00:00Z");
  expect((await out("DK1.price").history({ last: 1, to: before })).entries).toMatchObject([{ value: 0.5 }]);
});

test("the price follows the clock, and is null when it is not known", async () => {
  const next = await start(ANSWERS, { startAt: Date.parse("2026-12-13T19:15:00Z") - 300 });
  await waitFor(next.out("DK1.price"), 0.8001);
  await waitFor(next.out("DK1.price"), 0.8101);
  const last = await start(ANSWERS, { startAt: Date.parse("2026-12-14T23:00:00Z") - 300 });
  await waitFor(last.out("DK1.price"), 1.9101);
  await waitFor(last.out("DK1.price"), null);
});

test("old data is stale", async () => {
  const { out } = await start(ANSWERS, { startAt: NOW + 30 * MINUTE });
  const seen: unknown[] = [];
  out("DK1.co2").subscribe((value: unknown, { stale }: { stale: boolean }) => seen.push([value, stale]));
  await waitFor(out("DK1.co2"), 294);
  await Bun.sleep(50);
  expect(seen.at(-1)).toEqual([294, true]);
});

test("a problem is told once for each kind of data, and nothing is shared", async () => {
  const replies = [new Response("Rate limit is exceeded. Try again in 90 seconds", { status: 429 })];
  const { out, log } = await start(ANSWERS, {
    respond: async () => replies.pop() ?? new Response("<html>", { status: 503 }),
  });
  await Bun.sleep(50);
  expect(log).toHaveLength(4);
  expect(log[0]).toBe("The prices cannot be read: DayAheadPrices was asked for too often");
  expect(log[1]).toContain("CO2Emis answered 503");
  expect(await out("DK1.price").get()).toBeNull();
});

test("a forecast becomes one value for each quarter", () => {
  const rows = [1, 2, 6].map((value, index) => ({ area: "DK1" as const, time: index * 5 * MINUTE, value }));
  expect(perQuarter([...rows, { area: "DK1", time: 15 * MINUTE, value: 8 }])).toEqual([
    { time: 0, co2: 3 },
    { time: 15 * MINUTE, co2: 8 },
  ]);
});
