import type { TypeDef } from "@mixion/sdk";

const PRICE = { type: "number", unit: "DKK/kWh" } as const;
const CO2 = { type: "number", unit: "g/kWh" } as const;
const MW = { type: "number", unit: "MW" } as const;

export const PRICE_AREA = {
  name: "energinet.PriceArea",
  version: 1,
  description: "Electricity in Denmark west (DK1) or east (DK2) of the Great Belt. Source: Energinet",
  icon: "currency-circle-dollar",
  tags: ["sensor"],
  outs: {
    price: { ...PRICE, description: "The spot price now, without tariffs, taxes and VAT" },
    co2: { ...CO2, description: "From the electricity that is used now" },
    prices: {
      type: "list",
      description: "All prices that are known, also earlier ones from today. Each is for 15 minutes",
      items: { type: "struct", fields: { time: "time", price: PRICE } },
    },
    co2Forecast: {
      type: "list",
      description: "What is expected from now on, for each 15 minutes",
      items: { type: "struct", fields: { time: "time", co2: CO2 } },
    },
  },
} as const satisfies TypeDef;

export const POWER_SYSTEM = {
  name: "energinet.PowerSystem",
  version: 1,
  description: "How Denmark gets its electricity at the moment. Source: Energinet",
  icon: "windmill",
  tags: ["sensor"],
  outs: {
    solar: { ...MW, description: "From solar panels" },
    onshoreWind: { ...MW, description: "From wind turbines on land" },
    offshoreWind: { ...MW, description: "From wind turbines at sea" },
    powerStations: { ...MW, description: "From large and small power stations" },
    imported: { ...MW, description: "From other countries. Negative if more is exported" },
    co2: { ...CO2, description: "From the electricity that is used now" },
  },
} as const satisfies TypeDef;
