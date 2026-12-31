import { describe, expect, it } from "vitest";
import { CITIES, COUNTRY_GUIDES } from "./cities";
import { countryPaybacks } from "./country-payback";
import { COUNTRY_RULES } from "./country-rules";
import type { SolarProfile } from "./pvgis.functions";

const profile = (annualKwhPerKwp: number) => ({ annualKwhPerKwp }) as SolarProfile;

describe("payback by country", () => {
  it("lists every country once, shortest payback first", () => {
    const rows = countryPaybacks(CITIES.map((c) => ({ slug: c.slug, profile: profile(1200) })));
    expect(rows).toHaveLength(COUNTRY_GUIDES.length);
    const known = rows.map((r) => r.payback ?? Infinity);
    expect([...known].sort((a, b) => a - b)).toEqual(known);
    // Same sun and same system everywhere: the dearest electricity must win.
    expect(rows[0]!.country.slug).toBe([...rows].sort((a, b) => b.priceEur - a.priceEur)[0]!.country.slug);
  });
  it("leaves a country out when it has no solar data", () => {
    const rows = countryPaybacks(CITIES.map((c) => ({ slug: c.slug, profile: c.countrySlug === "malta" ? null : profile(1200) })));
    expect(rows.some((r) => r.country.slug === "malta")).toBe(false);
  });
  it("gives every rule an https source", () => {
    for (const facts of Object.values(COUNTRY_RULES)) for (const f of facts) expect(f.url).toMatch(/^https:\/\//);
  });
});
