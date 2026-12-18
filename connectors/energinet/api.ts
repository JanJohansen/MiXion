// Energi Data Service: https://www.energidataservice.dk/guides/api-guides

const ADDRESS = "https://api.energidataservice.dk/dataset/";
const TIMEOUT_MS = 30_000;
const MINUTE = 60_000;

export const AREAS = ["DK1", "DK2"] as const;
export type Area = (typeof AREAS)[number];

export type Fetch = (url: string, options: { signal: AbortSignal }) => Promise<Response>;

/** Asked too often, or something else that it helps to wait for. */
export class TryLater extends Error {
  constructor(
    message: string,
    readonly afterMs: number,
  ) {
    super(message);
  }
}

export interface AreaValue {
  area: Area;
  time: number;
  value: number;
}

export interface PowerNow {
  time: number;
  solar: number;
  onshoreWind: number;
  offshoreWind: number;
  powerStations: number;
  imported: number;
  co2: number;
}

type Row = Record<string, unknown>;

/** In DKK per kWh, from the start of yesterday in Denmark, since graphs show the last day. */
export async function readPrices(fetch: Fetch): Promise<AreaValue[]> {
  const rows = await read(fetch, "DayAheadPrices", {
    start: "StartOfDay-P1D",
    limit: "0",
    sort: "TimeUTC",
    filter: JSON.stringify({ PriceArea: AREAS }),
  });
  return inKwh(areaValues(rows, "TimeUTC", "DayAheadPriceDKK"));
}

/** They are in DKK per MWh. */
const inKwh = (rows: AreaValue[]) => rows.map((row) => ({ ...row, value: round(row.value / 1000, 4) }));

/** The last minutes, with the newest first. */
export async function readCo2(fetch: Fetch, minutes: number): Promise<AreaValue[]> {
  return areaValues(await read(fetch, "CO2Emis", latest(minutes, "Minutes5UTC")), "Minutes5UTC", "CO2Emission");
}

const latest = (minutes: number, column: string) => ({
  ...{ start: "now", startOffset: `-PT${minutes}M`, limit: "0", sort: `${column} desc` },
});

export async function readCo2Forecast(fetch: Fetch): Promise<AreaValue[]> {
  const rows = await read(fetch, "CO2EmisProg", { start: "now", limit: "0", sort: "Minutes5UTC" });
  return areaValues(rows, "Minutes5UTC", "CO2Emission");
}

/** The last minutes, with the newest first. Those where something is missing are left out. */
export async function readPower(fetch: Fetch, minutes: number): Promise<PowerNow[]> {
  return powerIn(await read(fetch, "PowerSystemRightNow", { ...latest(minutes, "Minutes1UTC"), columns: COLUMNS }));
}

const POWER_COLUMNS = [
  ...["CO2Emission", "ProductionGe100MW", "ProductionLt100MW", "SolarPower"],
  ...["OffshoreWindPower", "OnshoreWindPower", "Exchange_Sum"],
];

const COLUMNS = ["Minutes1UTC", ...POWER_COLUMNS].join();

const powerIn = (rows: Row[]) =>
  rows.filter((row) => POWER_COLUMNS.every((column) => typeof row[column] === "number")).map(powerOf);

function powerOf(row: Row): PowerNow {
  const mw = (...columns: string[]) => round(columns.reduce((sum, column) => sum + numberIn(row, column), 0), 1);
  return {
    time: timeIn(row, "Minutes1UTC"),
    solar: mw("SolarPower"),
    onshoreWind: mw("OnshoreWindPower"),
    offshoreWind: mw("OffshoreWindPower"),
    powerStations: mw("ProductionGe100MW", "ProductionLt100MW"),
    imported: mw("Exchange_Sum"),
    co2: round(numberIn(row, "CO2Emission"), 1),
  };
}

// --- Earlier ---

const period = (from: number, to: number, column: string) => {
  // Whole minutes are all that it understands.
  const text = (time: number) => new Date(time).toISOString().slice(0, 16);
  return { start: text(from), end: text(to + MINUTE), timezone: "UTC", limit: "0", sort: column };
};

export async function readEarlierPrices(fetch: Fetch, from: number, to: number): Promise<AreaValue[]> {
  const query = { ...period(from, to, "TimeUTC"), filter: JSON.stringify({ PriceArea: AREAS }) };
  return inKwh(areaValues(await read(fetch, "DayAheadPrices", query), "TimeUTC", "DayAheadPriceDKK"));
}

export async function readEarlierCo2(fetch: Fetch, from: number, to: number): Promise<AreaValue[]> {
  return areaValues(await read(fetch, "CO2Emis", period(from, to, "Minutes5UTC")), "Minutes5UTC", "CO2Emission");
}

export async function readEarlierPower(fetch: Fetch, from: number, to: number): Promise<PowerNow[]> {
  return powerIn(await read(fetch, "PowerSystemRightNow", { ...period(from, to, "Minutes1UTC"), columns: COLUMNS }));
}

async function read(fetch: Fetch, dataset: string, query: Record<string, string>): Promise<Row[]> {
  const url = `${ADDRESS}${dataset}?${new URLSearchParams(query)}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  const text = await response.text();
  if (response.status === 429) {
    // "Rate limit is exceeded. Try again in X seconds"
    const seconds = Number(/(\d+) seconds/.exec(text)?.[1] ?? 60);
    throw new TryLater(`${dataset} was asked for too often`, seconds * 1000);
  }
  if (!response.ok) throw new Error(`${dataset} answered ${response.status}: ${text.slice(0, 200)}`);
  const { records } = JSON.parse(text) as { records?: unknown };
  if (!Array.isArray(records)) throw new Error(`${dataset} has no records`);
  return records as Row[];
}

/** Rows without a value are left out, since some are missing now and then. */
function areaValues(rows: Row[], time: string, column: string): AreaValue[] {
  return rows
    .filter((row) => AREAS.includes(row.PriceArea as Area) && typeof row[column] === "number")
    .map((row) => ({ area: row.PriceArea as Area, time: timeIn(row, time), value: row[column] as number }));
}

function timeIn(row: Row, column: string): number {
  // UTC, but without saying so: "2026-12-13T20:00:00"
  const time = Date.parse(`${row[column]}Z`);
  if (Number.isNaN(time)) throw new Error(`${column} is not a time: ${row[column]}`);
  return time;
}

function numberIn(row: Row, column: string): number {
  const value = row[column];
  if (typeof value !== "number") throw new Error(`${column} is not a number: ${value}`);
  return value;
}

export function round(value: number, decimals: number): number {
  return Number(value.toFixed(decimals));
}
