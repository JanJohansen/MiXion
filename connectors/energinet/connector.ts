// Keeps the objects up to date with Energi Data Service (DESIGN 14.4).

import type { Hub, Moment, Period } from "@mixion/sdk";
import {
  AREAS,
  type Area,
  type AreaValue,
  type Fetch,
  readCo2,
  readCo2Forecast,
  readEarlierCo2,
  readEarlierPower,
  readEarlierPrices,
  readPower,
  readPrices,
  round,
  TryLater,
} from "./api";
import { Earlier } from "./earlier";
import { POWER_SYSTEM, PRICE_AREA } from "./types";

const MINUTE = 60_000;
const QUARTER = 15 * MINUTE;
const HOUR = 60 * MINUTE;
/** Prices for the next day come at about 13, when 11 hours are left of those for today. */
const PRICES_LEFT = 11 * HOUR;
/** Data is some minutes old when it is published, so it is stale only when several are missing. */
const CO2_STALE = 25 * MINUTE;
const POWER_STALE = 10 * MINUTE;
const LONGEST_WAIT = 30 * MINUTE;
/** The newest data is a few minutes old. */
const CO2_LEAST = 15 * MINUTE;
const POWER_LEAST = 5 * MINUTE;

const NAMES: Record<Area, string> = {
  DK1: "Electricity west (DK1)",
  DK2: "Electricity east (DK2)",
};

export interface ConnectorOptions {
  fetch?: Fetch;
  now?: () => number;
  log?: (text: string) => void;
}

export async function startConnector(
  hub: Hub,
  { fetch = globalThis.fetch, now = Date.now, log = console.log }: ConnectorOptions = {},
): Promise<{ stop(): void }> {
  const earlier = {
    price: new Earlier(now, (from, to) => readEarlierPrices(fetch, from, to)),
    co2: new Earlier(now, (from, to) => readEarlierCo2(fetch, from, to)),
    power: new Earlier(now, (from, to) => readEarlierPower(fetch, from, to)),
  };
  const areaHistory = (area: Area) => async (port: string, period: Period) => {
    const known = { "outs.price": earlier.price, "outs.co2": earlier.co2 }[port];
    if (!known) return undefined;
    const rows = await known.get(period);
    return momentsOf(rows.filter((row) => row.area === area).map(({ time, value }) => ({ time, value })));
  };
  const powerHistory = async (port: string, period: Period) => {
    const name = port.slice("outs.".length) as "solar";
    if (!port.startsWith("outs.")) return undefined;
    return momentsOf((await earlier.power.get(period)).map((row) => ({ time: row.time, value: row[name] })));
  };

  const areaType = await hub.defineType(PRICE_AREA);
  const areas = await Promise.all(
    AREAS.map(async (area) => {
      const { outs } = await hub.share(areaType, { key: area, name: NAMES[area], labels: { area }, history: areaHistory(area) });
      return { area, outs };
    }),
  );
  const power = await hub.share(await hub.defineType(POWER_SYSTEM), {
    key: "power-system",
    name: "Danish power system",
    history: powerHistory,
  });

  let prices: AreaValue[] = [];
  const co2Times = new Map<Area, number>();
  let powerTime = 0;

  function showPrice(): void {
    const quarter = Math.floor(now() / QUARTER) * QUARTER;
    for (const { area, outs } of areas) {
      const found = prices.find((row) => row.area === area && row.time === quarter);
      outs.price.set(found?.value ?? null);
    }
  }

  function showStale(): void {
    for (const { area, outs } of areas) {
      if (now() - (co2Times.get(area) ?? 0) > CO2_STALE) outs.co2.set(outs.co2.value, { stale: true });
    }
    if (now() - powerTime > POWER_STALE) {
      for (const out of Object.values(power.outs)) out.set(out.value, { stale: true });
    }
  }

  const minutesSince = (from: number) => Math.ceil((now() - from) / MINUTE);

  const tasks = [
    repeat("prices", 15 * MINUTE, async () => {
      // All that can be known is known already, so there is no reason to ask.
      if (AREAS.every((area) => lastTime(prices, area) + QUARTER - now() > PRICES_LEFT)) return;
      prices = await readPrices(fetch);
      earlier.price.add(prices, Math.min(...prices.map(({ time }) => time)));
      const today = dayOf(now());
      for (const { area, outs } of areas) {
        outs.prices.set(prices.filter((row) => row.area === area && dayOf(row.time) >= today).map(({ time, value }) => ({ time, price: value })));
      }
      showPrice();
    }, earlier.price),
    repeat("CO₂", 5 * MINUTE, async () => {
      const from = earlier.co2.nextFrom(CO2_LEAST);
      const rows = await readCo2(fetch, minutesSince(from));
      earlier.co2.add(rows, from);
      for (const { area, outs } of areas) {
        const newest = rows.find((row) => row.area === area);
        if (!newest) continue;
        outs.co2.set(newest.value);
        co2Times.set(area, newest.time);
      }
    }, earlier.co2),
    repeat("CO₂ forecast", 30 * MINUTE, async () => {
      const rows = await readCo2Forecast(fetch);
      for (const { area, outs } of areas) {
        outs.co2Forecast.set(perQuarter(rows.filter((row) => row.area === area)));
      }
    }),
    repeat("power system", MINUTE, async () => {
      const from = earlier.power.nextFrom(POWER_LEAST);
      const rows = await readPower(fetch, minutesSince(from));
      earlier.power.add(rows, from);
      const found = rows[0];
      if (!found) return;
      const { time, ...values } = found;
      for (const [name, value] of Object.entries(values)) power.outs[name as keyof typeof values].set(value);
      powerTime = time;
    }, earlier.power),
  ];

  // Set by a clock and not by the answers, so it also changes without a connection.
  let quarterTimer: ReturnType<typeof setTimeout>;
  const waitForQuarter = () => {
    quarterTimer = setTimeout(() => {
      showPrice();
      waitForQuarter();
    }, QUARTER - (now() % QUARTER));
  };
  waitForQuarter();
  const staleTimer = setInterval(showStale, MINUTE);

  /** Does it now and then again. After a failure it waits longer each time, but tells only once. */
  function repeat(what: string, everyMs: number, task: () => Promise<void>, kept?: { start(): void }): { stop(): void } {
    let timer: ReturnType<typeof setTimeout>;
    let isStopped = false;
    let failures = 0;
    const run = async () => {
      let wait = everyMs;
      try {
        await task();
        if (failures > 0) log(`The ${what} can be read again`);
        failures = 0;
      } catch (error) {
        if (failures === 0) log(`The ${what} cannot be read: ${(error as Error).message}`);
        wait = Math.min(LONGEST_WAIT, MINUTE * 2 ** failures++);
        if (error instanceof TryLater) wait = Math.max(wait, error.afterMs);
      }
      kept?.start();
      showStale();
      if (!isStopped) timer = setTimeout(run, wait);
    };
    void run();
    return {
      stop: () => {
        isStopped = true;
        clearTimeout(timer);
      },
    };
  }

  return {
    stop() {
      for (const task of tasks) task.stop();
      clearTimeout(quarterTimer);
      clearInterval(staleTimer);
    },
  };
}

/** The same value again is nothing new. */
const momentsOf = (rows: { time: number; value: number }[]): Moment[] =>
  rows.filter(({ value }, index) => value !== rows[index - 1]?.value);

/** The day in Denmark, such as "2026-12-18". */
const dayOf = (time: number) => new Date(time).toLocaleDateString("sv", { timeZone: "Europe/Copenhagen" });

const lastTime = (rows: AreaValue[], area: Area) =>
  rows.reduce((last, row) => (row.area === area ? Math.max(last, row.time) : last), -Infinity);

/** The average of each 15 minutes, as for the prices. */
export function perQuarter(rows: AreaValue[]): { time: number; co2: number }[] {
  const quarters = new Map<number, number[]>();
  for (const { time, value } of rows) {
    const quarter = Math.floor(time / QUARTER) * QUARTER;
    quarters.set(quarter, [...(quarters.get(quarter) ?? []), value]);
  }
  return [...quarters].map(([time, values]) => ({
    time,
    co2: round(values.reduce((sum, value) => sum + value, 0) / values.length, 0),
  }));
}
