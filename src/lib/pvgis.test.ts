import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchClipCurve, fetchDirectoryProfiles, fetchGeocode, fetchSolarProfile, resetSolarSources } from "./pvgis.server";

const payload = {
  inputs: { location: { elevation: 100 }, meteo_data: { radiation_db: "PVGIS-SARAH3", year_min: 2005, year_max: 2023 } },
  outputs: {
    totals: { fixed: { E_y: 1500, SD_y: 30 } },
    monthly: { fixed: Array.from({ length: 12 }, (_, i) => ({ month: i + 1, E_m: 125, "H(i)_m": 140 })) },
  },
};
const months = (v: number) => Object.fromEntries(["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC", "ANN"].map((m) => [m, v]));
const nasa = { header: { range: "20-year Meteorological and Solar Monthly & Annual Climatologies (January 2001 - December 2025)" }, properties: { parameter: { ALLSKY_SFC_SW_DWN: months(4), ALLSKY_SFC_SW_DIFF: months(1.6), T2M: months(15) } } };
const query = { lat: 12.3456, lon: 23.4567, angle: 30, aspect: 0, loss: 14 };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
// What PVGIS really does during a scheduled shutdown: every API call is redirected to an HTML notice.
const closed = () => new Response(null, { status: 302, headers: { location: "https://joint-research-centre.ec.europa.eu/temporary-unavailability-services_en" } });
const host = (input: unknown) => new URL(String(input)).hostname;

beforeEach(() => resetSolarSources());
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("PVGIS validation and resilience", () => {
  it("validates and returns a complete solar profile", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(payload)));
    const profile = await fetchSolarProfile(query);
    expect(profile).toMatchObject({ annualKwhPerKwp: 1500, source: "pvgis", stale: false, period: "2005–2023" });
    expect(profile.monthly).toHaveLength(12);
  });
  it("serves an older PVGIS copy, marked stale, when a refresh fails", async () => {
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now);
    const fetchMock = vi.fn(async (_: unknown) => json(payload));
    vi.stubGlobal("fetch", fetchMock);
    await fetchSolarProfile(query);
    vi.spyOn(Date, "now").mockReturnValue(now + 8 * 24 * 60 * 60 * 1000);
    fetchMock.mockImplementation(async (url) => (host(url) === "re.jrc.ec.europa.eu" ? closed() : json(nasa)));
    expect(await fetchSolarProfile(query)).toMatchObject({ stale: true, source: "pvgis", annualKwhPerKwp: 1500 });
  });
  it("falls back to a labelled NASA estimate during a PVGIS shutdown and stops asking PVGIS", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: unknown) => { calls.push(host(url)); return host(url) === "re.jrc.ec.europa.eu" ? closed() : json(nasa); }));
    const first = await fetchSolarProfile(query);
    expect(first).toMatchObject({ source: "nasa", stale: false, yearToYearSdKwh: null, period: "2001–2025" });
    expect(first.annualKwhPerKwp).toBeGreaterThan(1000);
    await fetchSolarProfile({ ...query, lat: 13 });
    expect(calls.filter((h) => h === "re.jrc.ec.europa.eu")).toHaveLength(1);
  });
  it("asks once when several parts of a page want the same profile", async () => {
    const fetchMock = vi.fn(async () => json(payload));
    vi.stubGlobal("fetch", fetchMock);
    await Promise.all([fetchSolarProfile(query), fetchSolarProfile(query), fetchSolarProfile(query)]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("rejects malformed data rather than inventing a yield", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ outputs: {} })));
    await expect(fetchSolarProfile(query)).rejects.toThrow("unexpected response");
  });
  it("treats NASA's missing-value code as no data", async () => {
    const empty = { properties: { parameter: { ...nasa.properties.parameter, T2M: months(-999) } } };
    vi.stubGlobal("fetch", vi.fn(async (url: unknown) => (host(url) === "re.jrc.ec.europa.eu" ? closed() : json(empty))));
    await expect(fetchSolarProfile(query)).rejects.toThrow("maintenance");
  });
  it("loads a 24-city list within 50 requests even when PVGIS is down", async () => {
    const fetchMock = vi.fn(async (url: unknown) => (host(url) === "re.jrc.ec.europa.eu" ? closed() : json(nasa)));
    vi.stubGlobal("fetch", fetchMock);
    const places = Array.from({ length: 24 }, (_, i) => ({ slug: `c${i}`, lat: 36 + i / 2, lon: i }));
    const rows = await fetchDirectoryProfiles(places);
    expect(rows.every((r) => r.profile?.source === "nasa")).toBe(true);
    expect(fetchMock.mock.calls.length).toBeLessThanOrEqual(48);
    const before = fetchMock.mock.calls.length;
    await fetchDirectoryProfiles(places);
    expect(fetchMock.mock.calls.length).toBe(before);
  });
  it("returns no clip curve instead of failing when hourly data is unavailable", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => closed()));
    expect(await fetchClipCurve({ ...query, angle: 90 })).toBeNull();
  });
});

describe("place search", () => {
  const greek = { name: "Athens", admin1: "Attica", country: "Greece", latitude: 37.98, longitude: 23.73 }, us = { name: "Athens", admin1: "Georgia", country: "United States", latitude: 33.96, longitude: -83.38 };
  it("understands 'Athens, Greece' although the service only knows town names", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: unknown) => json(new URL(String(url)).searchParams.get("name") === "Athens" ? { results: [us, greek] } : {})));
    expect(await fetchGeocode("Athens, Greece")).toEqual([{ name: "Athens, Attica", country: "Greece", lat: 37.98, lon: 23.73 }]);
  });
});
