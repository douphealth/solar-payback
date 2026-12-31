import { createServerFn } from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";
import { z } from "zod";
import { fetchClipCurve, fetchDirectoryProfiles, fetchGeocode, fetchSolarProfile, type ClipCurve, type SolarProfile } from "./pvgis.server";

export type { ClipCurve, SolarProfile } from "./pvgis.server";

const profileInput = z.object({
  lat: z.number().min(-60).max(72), lon: z.number().min(-180).max(180),
  angle: z.number().min(0).max(90).default(30), aspect: z.number().min(-180).max(180).default(0), loss: z.number().min(0).max(40).default(14),
});

/**
 * "backup": at least one value is not a current PVGIS answer. "none": no source answered. server.ts reads
 * these headers so that such a page is never kept for long and never replaces a good cached page.
 */
function cacheFor(state: "live" | "backup" | "none", seconds = 86400) {
  if (state === "live") { setResponseHeader("cache-control", `public, s-maxage=${seconds}, stale-while-revalidate=604800`); return; }
  setResponseHeader("cache-control", "public, max-age=0, s-maxage=300");
  setResponseHeader("x-solar-data", "backup");
  if (state === "none") setResponseHeader("x-solar-none", "1");
}
const isLive = (p: SolarProfile | null) => Boolean(p && p.source === "pvgis" && !p.stale);

export const getSolarProfile = createServerFn({ method: "GET" })
  .inputValidator((d: z.input<typeof profileInput>) => profileInput.parse(d))
  .handler(async ({ data }): Promise<SolarProfile> => {
    try {
      const profile = await fetchSolarProfile(data);
      cacheFor(isLive(profile) ? "live" : "backup");
      return profile;
    } catch (error) { cacheFor("none"); throw error; }
  });

const placeInput = z.object({ slug: z.string().regex(/^[a-z0-9-]+$/).max(80), lat: z.number().min(-60).max(72), lon: z.number().min(-180).max(180) });
export const getDirectoryProfiles = createServerFn({ method: "GET" })
  .inputValidator((d: { places: { slug: string; lat: number; lon: number }[] }) => z.object({ places: z.array(placeInput).max(40) }).parse(d))
  .handler(async ({ data }) => {
    const rows = await fetchDirectoryProfiles(data.places);
    cacheFor(rows.every((r) => isLive(r.profile)) ? "live" : "backup");
    return rows;
  });

const geoInput = z.object({ q: z.string().trim().min(2).max(80) });
export const geocode = createServerFn({ method: "GET" })
  .inputValidator((d: z.input<typeof geoInput>) => geoInput.parse(d))
  .handler(async ({ data }) => {
    const places = await fetchGeocode(data.q);
    setResponseHeader("cache-control", "public, s-maxage=86400, stale-while-revalidate=604800");
    return places;
  });

/** Share of yearly energy kept under an inverter cap, from one year of PVGIS hourly output (null if PVGIS fails). */
export const getClipCurve = createServerFn({ method: "GET" })
  .inputValidator((d: z.input<typeof profileInput>) => profileInput.parse(d))
  .handler(async ({ data }): Promise<ClipCurve | null> => {
    const curve = await fetchClipCurve(data);
    if (curve) setResponseHeader("cache-control", "public, s-maxage=2592000, stale-while-revalidate=2592000"); else cacheFor("backup");
    return curve;
  });
