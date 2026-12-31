import { describe, expect, it } from "vitest";
import { COUNTRY_GUIDES } from "./cities";
import { carryOver, OFFICIAL_PRICES, startValues } from "./energy-prices";
import { calculate } from "./solar";

describe("official starting prices", () => {
  it("has a sourced price in the calculator currency for every country guide", () => {
    for (const c of COUNTRY_GUIDES) {
      const p = OFFICIAL_PRICES[c.slug]!;
      expect(p.currency).toBe(c.currency);
      expect(p.url).toMatch(/^https:\/\/(ec\.europa\.eu|www\.ofgem\.gov\.uk)\//);
      expect(p.perKwh).toBeGreaterThan(0.05);
    }
  });
  it("converts the illustrative euro figures instead of reusing them as zloty or pounds", () => {
    const pl = startValues("Poland");
    expect(pl.currency).toBe("PLN");
    expect(pl.values.costPerKw).toBe(5800); // 1,300 EUR x 4.4463 = 5,780
    expect(pl.values.importPrice).toBe(1.27);
    const uk = startValues("United Kingdom");
    expect(uk.values.costPerKw).toBe(1100); // 1,300 EUR x 0.833 = 1,083
    expect(uk.values.importPrice).toBe(0.33);
  });
  it("changes only untouched values when the country or currency changes", () => {
    const gr = startValues("Greece").values, pl = startValues("Poland").values;
    const next = carryOver({ ...gr, costPerKw: 1450 }, gr, pl);
    expect(next.costPerKw).toBe(1450);
    expect(next.importPrice).toBe(pl.importPrice);
    expect(startValues("Poland", "EUR").values.importPrice).toBeCloseTo(0.29, 2); // 1.2724 PLN / 4.4463
  });
  it("gives valid model inputs everywhere, also outside the guide countries", () => {
    for (const name of [...COUNTRY_GUIDES.map((c) => c.name), "Morocco"]) expect(calculate({ ...startValues(name).values, annualKwhPerKwp: 1200 }).payback).not.toBeUndefined();
    expect(startValues("Morocco").price).toBeNull();
  });
});
