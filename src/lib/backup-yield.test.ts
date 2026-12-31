import { describe, expect, it } from "vitest";
import { backupYield, type Climatology } from "./backup-yield";

// NASA POWER climatology 2001-2025 as returned on 31 December 2026, and the PVGIS 5.x yearly output of
// archived answers for the same points (1 kWp, 14% losses).
const NUREMBERG: Climatology = { period: "2001–2025", ghi: [0.8832, 1.7162, 2.8584, 4.349, 5.0686, 5.5798, 5.4226, 4.5986, 3.3974, 2.0244, 1.0001, 0.6914], dhi: [0.5479, 0.9626, 1.4818, 2.1367, 2.6904, 2.9503, 2.7566, 2.3489, 1.6896, 1.0858, 0.6084, 0.4284], t2m: [-1.51, -0.53, 3.55, 8.63, 13.12, 17.37, 19.57, 19.13, 14.3, 8.95, 3.58, -0.26] };
const ATHENS: Climatology = { period: "2001–2025", ghi: [2.2106, 3.0019, 4.3634, 5.7082, 6.7682, 7.6627, 7.7635, 6.9545, 5.3645, 3.7238, 2.4938, 1.9013], dhi: [1.0334, 1.3769, 1.7736, 2.2001, 2.4451, 2.0765, 1.7602, 1.6349, 1.6202, 1.405, 1.1242, 0.918], t2m: [9.2, 9.66, 11.79, 14.75, 19.92, 24.87, 27.52, 27.41, 23.74, 19.09, 14.82, 10.85] };
const south30 = { angle: 30, aspect: 0, loss: 14 };

describe("backup yield from NASA climatology", () => {
  it("returns the horizontal irradiation unchanged for a flat array", () => {
    const flat = backupYield(ATHENS, { lat: 37.98, angle: 0, aspect: 0, loss: 14 });
    expect(flat.monthly[6]!.irradiation).toBeCloseTo(7.7635 * 31, 0);
    expect(flat.monthly).toHaveLength(12);
  });
  it("prefers south, treats east and west alike and loses output on a wall", () => {
    const at = (angle: number, aspect: number) => backupYield(ATHENS, { lat: 37.98, angle, aspect, loss: 14 }).annual;
    expect(at(30, 0)).toBeGreaterThan(at(30, 90));
    expect(at(30, 90)).toBeCloseTo(at(30, -90), 3);
    expect(at(90, 0)).toBeLessThan(at(30, 0));
  });
  it("applies system losses in proportion", () => {
    const full = backupYield(NUREMBERG, { lat: 49.45, ...south30, loss: 0 }).annual;
    expect(backupYield(NUREMBERG, { lat: 49.45, ...south30 }).annual).toBeCloseTo(full * 0.86, 6);
  });
  it("keeps a plausible order between north and south", () => {
    const athens = backupYield(ATHENS, { lat: 37.98, ...south30 }).annual, nuremberg = backupYield(NUREMBERG, { lat: 49.45, ...south30 }).annual;
    expect(athens).toBeGreaterThan(1400); expect(athens).toBeLessThan(1700);
    expect(nuremberg).toBeGreaterThan(950); expect(nuremberg).toBeLessThan(1150);
  });
  it("survives months without sun and polar latitudes", () => {
    const dark = { ...NUREMBERG, ghi: NUREMBERG.ghi.map((g, i) => (i === 0 || i === 11 ? 0 : g)), dhi: NUREMBERG.dhi.map((g, i) => (i === 0 || i === 11 ? 0 : g)) };
    const y = backupYield(dark, { lat: 71, ...south30 });
    expect(y.monthly.every((m) => Number.isFinite(m.kwh) && m.kwh >= 0)).toBe(true);
    expect(y.monthly[0]!.kwh).toBe(0);
  });
});
