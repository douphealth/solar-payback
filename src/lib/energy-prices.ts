// Official household electricity prices used as starting values, one per country, each with its source and period.
// They are national averages for the calculator's first number, never a claim about a visitor's own tariff.
// To update: Eurostat publishes the next half-year around April and October; Ofgem every quarter.
import { COUNTRY_GUIDES, currencyForCountry, type Currency } from "./cities";
import { DEFAULTS, type Inputs } from "./solar";

export type OfficialPrice = { perKwh: number; currency: Currency; period: string; source: string; url: string; note: string };

/** Date on which the sources below were read. */
export const PRICES_READ = "2026-12-31";

const EUROSTAT = {
  source: "Eurostat nrg_pc_204",
  url: "https://ec.europa.eu/eurostat/databrowser/view/nrg_pc_204/default/table?lang=en",
  period: "first half of 2026",
  note: "average for homes using 2,500–5,000 kWh a year, all taxes and fixed charges included",
};
const eurostat = (perKwh: number, currency: Currency = "EUR"): OfficialPrice => ({ perKwh, currency, ...EUROSTAT });

// Eurostat dataset last updated 19 October 2026. Poland in national currency.
export const OFFICIAL_PRICES: Record<string, OfficialPrice> = {
  greece: eurostat(0.2401), spain: eurostat(0.2509), portugal: eurostat(0.2367), italy: eurostat(0.3142),
  france: eurostat(0.2485), germany: eurostat(0.3618), austria: eurostat(0.326), netherlands: eurostat(0.244),
  belgium: eurostat(0.3575), ireland: eurostat(0.3871), cyprus: eurostat(0.2688), malta: eurostat(0.1268),
  poland: eurostat(1.2724, "PLN"),
  "united-kingdom": {
    perKwh: 0.3269, currency: "GBP", period: "January to March 2027", source: "Ofgem price cap",
    url: "https://www.ofgem.gov.uk/news/changes-energy-price-cap-between-1-january-and-31-march-2027",
    note: "average unit rate for Direct Debit customers in Great Britain, standing charge not included",
  },
};

/** European Central Bank reference rates of 31 December 2026: units of currency for one euro. */
export const ECB_RATES: Record<Currency, number> = { EUR: 1, GBP: 0.833, PLN: 4.4463 };

/** The illustrative euro figures in another currency, rounded to a sensible step. */
function convert(eur: number, currency: Currency, step: number) {
  return currency === "EUR" ? eur : Math.round((eur * ECB_RATES[currency]) / step) * step;
}
const cents = (n: number) => Math.round(n * 100) / 100;

export type StartValues = Omit<Inputs, "annualKwhPerKwp">;

/** Illustrative system and the country's official average electricity price, in the currency asked for. */
export function startValues(country: string, wanted?: Currency): { currency: Currency; values: StartValues; price: OfficialPrice | null } {
  const guide = COUNTRY_GUIDES.find((c) => c.name === country);
  const currency = wanted ?? currencyForCountry(country);
  const price = (guide && OFFICIAL_PRICES[guide.slug]) ?? null;
  const importPrice = price ? (price.perKwh / ECB_RATES[price.currency]) * ECB_RATES[currency] : DEFAULTS.importPrice * ECB_RATES[currency];
  return {
    currency, price,
    values: {
      ...DEFAULTS,
      costPerKw: convert(DEFAULTS.costPerKw, currency, 50),
      omPerKwYear: convert(DEFAULTS.omPerKwYear, currency, 1),
      inverterReplacementCost: convert(DEFAULTS.inverterReplacementCost, currency, 100),
      exportPrice: cents(DEFAULTS.exportPrice * ECB_RATES[currency]),
      importPrice: cents(importPrice),
    },
  };
}

/** Moves untouched starting values to a new country or currency and leaves every number the user changed alone. */
export function carryOver(values: StartValues, from: StartValues, to: StartValues): StartValues {
  const next = { ...values };
  for (const key of Object.keys(to) as (keyof StartValues)[]) if (values[key] === from[key]) next[key] = to[key];
  return next;
}
