import { describe, expect, it } from "vitest";
import { DEFAULTS, calculate, irr } from "./solar";

const base = { ...DEFAULTS, annualKwhPerKwp: 1500, degradationPct: 0, priceEscalationPct: 0, exportEscalationPct: 0, omPerKwYear: 0, omEscalationPct: 0, inverterReplacementYear: 0 };

describe("solar engine", () => {
  it("upfront subtracts grant from system cost", () => { expect(calculate({ ...base, systemKw: 5, costPerKw: 1000, grant: 1000 }).upfront).toBe(4000); });
  it("payback equals upfront / flat annual saving", () => {
    const r = calculate({ ...base, costPerKw: 1300 });
    expect(r.year1Savings).toBeCloseTo(1020, 6);
    expect(r.payback).toBeCloseTo(6500 / 1020, 6);
  });
  it("self-use never exceeds household consumption", () => { expect(calculate({ ...base, selfUsePct: 90, annualUsageKwh: 2000 }).years[0]!.selfUsed).toBe(2000); });
  it("returns null payback when savings never cover cost", () => { expect(calculate({ ...base, importPrice: 0.01, exportPrice: 0 }).payback).toBeNull(); });
  it("IRR of -100 then 110 is 10%", () => { expect(irr(100, [110])).toBeCloseTo(10, 4); });
  it("rejects invalid inputs", () => { expect(() => calculate({ ...base, systemKw: -1 })).toThrow(RangeError); });
  it("deducts inverter replacement in its selected year and in LCOE", () => {
    const without = calculate({ ...base, inverterReplacementYear: 0 });
    const withReplacement = calculate({ ...base, inverterReplacementYear: 12, inverterReplacementCost: 1200 });
    expect(withReplacement.years[11]!.replacement).toBe(1200);
    expect(withReplacement.totalNet).toBeCloseTo(without.totalNet - 1200, 6);
    expect(withReplacement.lcoe).toBeGreaterThan(without.lcoe);
  });
  it("counts payback from the year the balance stays positive, not from a first crossing undone by a replacement", () => {
    // 5,000 cost, 500 a year: balance is 0 in year 10, then -1,000 in year 12 after a 2,000 replacement, positive again in year 14
    const r = calculate({ ...base, systemKw: 5, costPerKw: 1000, annualKwhPerKwp: 1000, selfUsePct: 100, annualUsageKwh: 5000, importPrice: 0.1, inverterReplacementYear: 12, inverterReplacementCost: 2000 });
    expect(r.firstBreakEven).toBeCloseTo(10, 6);
    expect(r.payback).toBeCloseTo(14, 6);
  });
  it("ignores a replacement planned after the end of the analysis instead of failing", () => {
    const r = calculate({ ...base, lifetime: 10, inverterReplacementYear: 12, inverterReplacementCost: 1200 });
    expect(r.years.every((y) => y.replacement === 0)).toBe(true);
  });
  it("finds a return above 100% a year", () => { expect(irr(100, [300])).toBeCloseTo(200, 3); });
  it("escalates maintenance independently", () => {
    const r = calculate({ ...base, omPerKwYear: 20, omEscalationPct: 5 });
    expect(r.years[0]!.om).toBe(100);
    expect(r.years[1]!.om).toBeCloseTo(105, 6);
  });
  it("escalates export revenue independently from import prices", () => {
    const flat = calculate({ ...base, selfUsePct: 0, exportEscalationPct: 0 });
    const rising = calculate({ ...base, selfUsePct: 0, exportEscalationPct: 10 });
    expect(rising.years[1]!.savings).toBeCloseTo(flat.years[1]!.savings * 1.1, 6);
  });
});
