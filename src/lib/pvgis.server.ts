import { z } from "zod";
import { backupYield, type Climatology } from "./backup-yield";

export type SolarSource = "pvgis" | "nasa" | "manual";
export type SolarProfile = {
  lat: number;
  lon: number;
  elevation: number | null;
  source: SolarSource; // "nasa" = labelled backup estimate, used only while PVGIS gives no answer
  radiationDb: string;
  period: string;
  angle: number;
  aspect: number;
  loss: number;
  annualKwhPerKwp: number;
  monthly: { month: number; kwh: number; irradiation: number }[];
  yearToYearSdKwh: number | null;
  fetchedAt: string;
  stale: boolean;
};

export type ProfileQuery = { lat: number; lon: number; angle: number; aspect: number; loss: number };
type CacheEntry = { profile: SolarProfile; storedAt: number };
const profileCache = new Map<string, CacheEntry>();
const pending = new Map<string, Promise<SolarProfile>>();
const geoCache = new Map<string, { at: number; results: GeoPlace[] }>();
const DAY_MS = 24 * 60 * 60 * 1000;
// PVGIS values are multi-year averages: they change when PVGIS changes its dataset, not from day to day.
const FRESH_MS = 7 * DAY_MS;

const pvgisSchema = z.object({
  inputs: z.object({
    location: z.object({ elevation: z.number().nullish() }).optional(),
    meteo_data: z.object({ radiation_db: z.string().optional(), year_min: z.number().optional(), year_max: z.number().optional() }).optional(),
  }).optional(),
  outputs: z.object({
    totals: z.object({ fixed: z.object({ E_y: z.number().positive(), SD_y: z.number().nullish() }) }),
    monthly: z.object({ fixed: z.array(z.object({ month: z.number().int().min(1).max(12), E_m: z.number().nonnegative(), "H(i)_m": z.number().nonnegative() })).length(12) }),
  }),
});

const geoSchema = z.object({ results: z.array(z.object({
  name: z.string(), admin1: z.string().optional(), country: z.string().optional(), latitude: z.number(), longitude: z.number(),
})).optional() });
export type GeoPlace = { name: string; country: string; lat: number; lon: number };

function remember<T>(map: Map<string, T>, key: string, entry: T, limit = 500) {
  if (map.size >= limit) map.delete(map.keys().next().value!);
  map.set(key, entry);
}

// Edge-shared cache (Cloudflare Cache API) so PVGIS results survive across isolates.
const EDGE_CACHE_HOST = "https://pvgis-cache.internal/v2/";
function edgeCache(): Cache | null {
  try { return (globalThis as unknown as { caches?: { default?: Cache } }).caches?.default ?? null; } catch { return null; }
}
async function edgeGet<T>(key: string): Promise<T | null> {
  const c = edgeCache(); if (!c) return null;
  try { const r = await c.match(EDGE_CACHE_HOST + encodeURIComponent(key)); return r ? ((await r.json()) as T) : null; } catch { return null; }
}
async function edgePut(key: string, entry: unknown) {
  const c = edgeCache(); if (!c) return;
  try { await c.put(EDGE_CACHE_HOST + encodeURIComponent(key), new Response(JSON.stringify(entry), { headers: { "content-type": "application/json", "cache-control": "public, max-age=31536000" } })); } catch { /* best effort */ }
}

// ---- PVGIS, with a circuit breaker ----
// PVGIS closes for maintenance (for example 23 Dec 2026 - 3 Jan 2027) and then answers every API call with a
// redirect to an HTML notice. One such answer, or three failures in a row, pauses PVGIS calls for five minutes
// so visitors get the backup at once instead of waiting for a timeout on every request.
const BREAK_MS = 5 * 60 * 1000;
let failures = 0;
let downUntil = 0;
/** Test hook: forget past failures and cached results. */
export function resetSolarSources() { failures = 0; downUntil = 0; profileCache.clear(); climateCache.clear(); batchCache.clear(); pending.clear(); clipCache.clear(); }

async function pvgisRequest(url: URL, timeoutMs: number, retry: boolean): Promise<unknown> {
  if (Date.now() < downUntil) throw new Error("PVGIS is temporarily unavailable");
  const fail = (message: string, outage = false): never => {
    failures++;
    if (outage || failures >= 3) downUntil = Date.now() + BREAK_MS;
    throw new Error(message);
  };
  let res: Response;
  try {
    const call = () => fetch(url, { signal: AbortSignal.timeout(timeoutMs), redirect: "manual", headers: { accept: "application/json" } });
    res = await call();
    if (retry && (res.status === 429 || res.status >= 500)) { await new Promise((r) => setTimeout(r, 600)); res = await call(); }
  } catch { return fail("PVGIS did not answer in time"); }
  if (res.status >= 300 && res.status < 400) return fail("PVGIS is closed for maintenance", true);
  if (res.status === 400) { failures = 0; throw new Error("PVGIS has no data for this point"); }
  if (!res.ok) return fail(`PVGIS responded ${res.status}`);
  try { const body = await res.json(); failures = 0; return body; } catch { return fail("PVGIS sent no data", true); }
}

async function loadPvgis(q: ProfileQuery, retry: boolean): Promise<SolarProfile> {
  const u = new URL("https://re.jrc.ec.europa.eu/api/v5_3/PVcalc");
  u.search = new URLSearchParams({ lat: q.lat.toFixed(4), lon: q.lon.toFixed(4), peakpower: "1", loss: String(q.loss), angle: String(q.angle), aspect: String(q.aspect), outputformat: "json" }).toString();
  const parsed = pvgisSchema.safeParse(await pvgisRequest(u, 6000, retry));
  if (!parsed.success) throw new Error("PVGIS returned an unexpected response");
  const j = parsed.data;
  const md = j.inputs?.meteo_data ?? {};
  return {
    lat: q.lat, lon: q.lon, elevation: j.inputs?.location?.elevation ?? null, source: "pvgis",
    radiationDb: md.radiation_db ?? "PVGIS", period: md.year_min ? `${md.year_min}–${md.year_max}` : "",
    angle: q.angle, aspect: q.aspect, loss: q.loss, annualKwhPerKwp: j.outputs.totals.fixed.E_y,
    yearToYearSdKwh: j.outputs.totals.fixed.SD_y ?? null,
    monthly: j.outputs.monthly.fixed.map((m) => ({ month: m.month, kwh: m.E_m, irradiation: m["H(i)_m"] })),
    fetchedAt: new Date().toISOString(), stale: false,
  };
}

// ---- Backup: NASA POWER climatology ----
const climateCache = new Map<string, Climatology>();
const MONTH_KEYS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const monthlyValues = z.record(z.number()).transform((r) => MONTH_KEYS.map((k) => r[k] ?? -999));
const nasaSchema = z.object({
  properties: z.object({ parameter: z.object({ ALLSKY_SFC_SW_DWN: monthlyValues, ALLSKY_SFC_SW_DIFF: monthlyValues, T2M: monthlyValues }) }),
  header: z.object({ range: z.string().optional() }).optional(),
});

async function loadClimate(lat: number, lon: number): Promise<Climatology> {
  const u = new URL("https://power.larc.nasa.gov/api/temporal/climatology/point");
  u.search = new URLSearchParams({ parameters: "ALLSKY_SFC_SW_DWN,ALLSKY_SFC_SW_DIFF,T2M", community: "RE", latitude: lat.toFixed(2), longitude: lon.toFixed(2), format: "JSON" }).toString();
  const res = await fetch(u, { signal: AbortSignal.timeout(8000), headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`NASA POWER responded ${res.status}`);
  const parsed = nasaSchema.safeParse(await res.json());
  if (!parsed.success) throw new Error("NASA POWER returned an unexpected response");
  const p = parsed.data.properties.parameter;
  if ([...p.ALLSKY_SFC_SW_DWN, ...p.ALLSKY_SFC_SW_DIFF, ...p.T2M].some((v) => v <= -900)) throw new Error("NASA POWER has no data for this point");
  const years = parsed.data.header?.range?.match(/\b(19|20)\d{2}\b/g);
  return { ghi: p.ALLSKY_SFC_SW_DWN, dhi: p.ALLSKY_SFC_SW_DIFF, t2m: p.T2M, period: years && years.length > 1 ? `${years[0]}–${years[years.length - 1]}` : "" };
}

async function cachedClimate(lat: number, lon: number): Promise<Climatology> {
  const key = `nasa:${lat.toFixed(2)}:${lon.toFixed(2)}`;
  const known = climateCache.get(key) ?? (await edgeGet<Climatology>(key));
  if (known) { remember(climateCache, key, known); return known; }
  const climate = await loadClimate(lat, lon);
  remember(climateCache, key, climate);
  await edgePut(key, climate);
  return climate;
}

function backupProfile(q: ProfileQuery, climate: Climatology): SolarProfile {
  const y = backupYield(climate, q);
  return {
    lat: q.lat, lon: q.lon, elevation: null, source: "nasa", radiationDb: "NASA POWER", period: climate.period,
    angle: q.angle, aspect: q.aspect, loss: q.loss, annualKwhPerKwp: y.annual, monthly: y.monthly, yearToYearSdKwh: null,
    fetchedAt: new Date().toISOString(), stale: false,
  };
}

const profileKey = (q: ProfileQuery) => [q.lat.toFixed(4), q.lon.toFixed(4), q.angle, q.aspect, q.loss].join(":");
const isFresh = (e: CacheEntry | null | undefined) => Boolean(e && Date.now() - e.storedAt < FRESH_MS);

/** Order: recent PVGIS copy, live PVGIS, older PVGIS copy (marked stale), NASA POWER backup (marked), error. */
export async function fetchSolarProfile(q: ProfileQuery): Promise<SolarProfile> {
  const key = profileKey(q);
  const memory = profileCache.get(key);
  if (memory && isFresh(memory)) return { ...memory.profile, stale: false };
  const running = pending.get(key);
  if (running) return running;
  const job = (async () => {
    const cached = memory ?? (await edgeGet<CacheEntry>(key));
    if (cached && isFresh(cached)) { remember(profileCache, key, cached); return { ...cached.profile, stale: false }; }
    try {
      const profile = await loadPvgis(q, true);
      const entry = { profile, storedAt: Date.now() };
      remember(profileCache, key, entry);
      await edgePut(key, entry);
      return profile;
    } catch (error) {
      if (cached) return { ...cached.profile, stale: true };
      try { return backupProfile(q, await cachedClimate(q.lat, q.lon)); } catch { throw error; }
    }
  })().finally(() => pending.delete(key));
  pending.set(key, job);
  return job;
}

export async function fetchGeocode(query: string): Promise<GeoPlace[]> {
  const key = query.trim().toLowerCase();
  const cached = geoCache.get(key);
  if (cached && Date.now() - cached.at < DAY_MS) return cached.results;
  const search = async (name: string) => {
    const res = await fetch(`https://geocoding-api.open-meteo.com/v1/search?count=6&format=json&language=en&name=${encodeURIComponent(name)}`, { signal: AbortSignal.timeout(8000), headers: { accept: "application/json" } });
    if (!res.ok) throw new Error("Geocoding unavailable");
    const parsed = geoSchema.safeParse(await res.json());
    if (!parsed.success) throw new Error("Unexpected geocoding response");
    return (parsed.data.results ?? []).map((r) => ({ name: [r.name, r.admin1].filter(Boolean).join(", "), country: r.country ?? "", lat: r.latitude, lon: r.longitude }));
  };
  try {
    let results = await search(query.trim());
    // The service matches place names only, so "Athens, Greece" finds nothing. Search the town, then prefer the region or country that was typed.
    const [town = "", ...rest] = query.split(",").map((s) => s.trim());
    if (!results.length && rest.length && town.length > 1) {
      const all = await search(town), hint = rest.join(" ").toLowerCase();
      const match = all.filter((r) => `${r.name} ${r.country}`.toLowerCase().includes(hint));
      results = match.length ? match : all;
    }
    remember(geoCache, key, { at: Date.now(), results }, 200);
    return results;
  } catch (error) {
    if (cached) return cached.results;
    throw error;
  }
}

// ---- Several cities at once ----
// A Worker request may only make a limited number of sub-requests (50 on the free plan), counting every cache
// read and write. A long list therefore keeps all its cities in one cache entry instead of one entry per city.
type Place = { slug: string; lat: number; lon: number };
type Batch = { profiles: Record<string, CacheEntry>; climate: Record<string, Climatology> };
const batchCache = new Map<string, Batch>();

async function eachPlace(places: Place[], limit: number, run: (p: Place) => Promise<void>) {
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(limit, places.length) }, async () => { while (cursor < places.length) await run(places[cursor++]!); }));
}

export async function fetchDirectoryProfiles(places: Place[]): Promise<{ slug: string; profile: SolarProfile | null }[]> {
  const query = (p: Place): ProfileQuery => ({ lat: p.lat, lon: p.lon, angle: 30, aspect: 0, loss: 14 });
  if (places.length <= 4) return Promise.all(places.map(async (p) => ({ slug: p.slug, profile: await fetchSolarProfile(query(p)).catch(() => null) })));

  const key = `list:${places.map((p) => p.slug).join(",")}`;
  const batch: Batch = batchCache.get(key) ?? (await edgeGet<Batch>(key)) ?? { profiles: {}, climate: {} };
  let changed = false;
  await eachPlace(places.filter((p) => !isFresh(batch.profiles[p.slug])), 6, async (p) => {
    try { batch.profiles[p.slug] = { profile: await loadPvgis(query(p), false), storedAt: Date.now() }; changed = true; } catch { /* backup below */ }
  });
  await eachPlace(places.filter((p) => !batch.profiles[p.slug] && !batch.climate[p.slug]), 5, async (p) => {
    try { batch.climate[p.slug] = await loadClimate(p.lat, p.lon); changed = true; } catch { /* stays unavailable */ }
  });
  remember(batchCache, key, batch, 20);
  if (changed) await edgePut(key, batch);
  return places.map((p) => {
    const entry = batch.profiles[p.slug], climate = batch.climate[p.slug];
    return { slug: p.slug, profile: entry ? { ...entry.profile, stale: !isFresh(entry) } : climate ? backupProfile(query(p), climate) : null };
  });
}

// ---- Inverter clipping (balcony solar) ----
// Plug-in systems in Germany are capped at 800 W inverter output while panels may total up to 2,000 Wp,
// so annual yield depends on how often hourly output exceeds the cap. PVGIS seriescalc gives one year of
// hourly output for 1 kWp; from it we store the share of energy kept at each cap/panel ratio.
export type ClipCurve = { year: number; ratios: number[]; retained: number[]; fetchedAt: string };
export const CLIP_YEAR = 2023;
export const CLIP_RATIOS = Array.from({ length: 19 }, (_, i) => Math.round((0.1 + i * 0.05) * 100) / 100);
const clipCache = new Map<string, { curve: ClipCurve; storedAt: number }>();

export function clipCurveFromHourly(watts: number[]): Omit<ClipCurve, "fetchedAt"> {
  const kw = watts.map((w) => Math.max(0, w) / 1000);
  const total = kw.reduce((s, p) => s + p, 0) || 1;
  return { year: CLIP_YEAR, ratios: CLIP_RATIOS, retained: CLIP_RATIOS.map((r) => Math.round((kw.reduce((s, p) => s + Math.min(p, r), 0) / total) * 10000) / 10000) };
}

/** Hourly watts from a seriescalc answer, or null when it is not a full year. Checked by hand: a schema run over 8,760 rows costs too much Worker time. */
function hourlyWatts(body: unknown): number[] | null {
  const rows = (body as { outputs?: { hourly?: unknown } } | null)?.outputs?.hourly;
  if (!Array.isArray(rows) || rows.length < 8000) return null;
  const watts = rows.map((r) => (r as { P?: unknown } | null)?.P);
  return watts.every((p): p is number => typeof p === "number" && Number.isFinite(p)) ? watts : null;
}

export async function fetchClipCurve(q: ProfileQuery): Promise<ClipCurve | null> {
  const key = "clip:" + [q.lat.toFixed(3), q.lon.toFixed(3), q.angle, q.aspect, q.loss].join(":");
  const known = clipCache.get(key) ?? (await edgeGet<{ curve: ClipCurve; storedAt: number }>(key));
  if (known) { remember(clipCache, key, known, 300); return known.curve; }
  const u = new URL("https://re.jrc.ec.europa.eu/api/v5_3/seriescalc");
  u.search = new URLSearchParams({ lat: q.lat.toFixed(3), lon: q.lon.toFixed(3), peakpower: "1", loss: String(q.loss), angle: String(q.angle), aspect: String(q.aspect), pvcalculation: "1", startyear: String(CLIP_YEAR), endyear: String(CLIP_YEAR), outputformat: "json" }).toString();
  try {
    const watts = hourlyWatts(await pvgisRequest(u, 15000, true));
    if (!watts) return null;
    const entry = { curve: { ...clipCurveFromHourly(watts), fetchedAt: new Date().toISOString() }, storedAt: Date.now() };
    remember(clipCache, key, entry, 300);
    await edgePut(key, entry);
    return entry.curve;
  } catch { return null; }
}
