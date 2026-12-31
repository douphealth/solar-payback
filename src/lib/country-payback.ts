import { CITIES, COUNTRY_GUIDES, type CountryGuide } from "./cities";
import { ECB_RATES, startValues, type OfficialPrice } from "./energy-prices";
import { calculate } from "./solar";
import type { SolarProfile } from "./pvgis.functions";

export type CountryPayback = {
  country: CountryGuide;
  price: OfficialPrice;
  priceEur: number;
  cities: number;
  yield: number; // average of the tracked cities, kWh per kWp and year
  payback: number | null; // example system, 40% used at home
  paybackHighUse: number | null; // the same with 70% used at home
};

export const HIGH_SELF_USE = 70;

/** One row per country with solar data and an official price, shortest payback first. */
export function countryPaybacks(profiles: { slug: string; profile: SolarProfile | null }[]): CountryPayback[] {
  return COUNTRY_GUIDES.flatMap((country): CountryPayback[] => {
    const { values, price } = startValues(country.name);
    const yields = CITIES.filter((c) => c.countrySlug === country.slug).flatMap((c) => profiles.find((p) => p.slug === c.slug)?.profile?.annualKwhPerKwp ?? []);
    if (!price || !yields.length) return [];
    const annualKwhPerKwp = yields.reduce((s, y) => s + y, 0) / yields.length;
    return [{
      country, price, priceEur: price.perKwh / ECB_RATES[price.currency], cities: yields.length, yield: annualKwhPerKwp,
      payback: calculate({ ...values, annualKwhPerKwp }).payback,
      paybackHighUse: calculate({ ...values, annualKwhPerKwp, selfUsePct: HIGH_SELF_USE }).payback,
    }];
  }).sort((a, b) => (a.payback ?? Infinity) - (b.payback ?? Infinity) || a.country.name.localeCompare(b.country.name));
}
