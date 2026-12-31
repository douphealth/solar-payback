// One place that names where a yield came from, so pages, exports and the quote audit never call a backup "PVGIS".
import type { SolarProfile } from "./pvgis.functions";

type P = Pick<SolarProfile, "source" | "radiationDb" | "period">;

/** Profiles saved before the backup existed have no source field; they all came from PVGIS. */
export const isBackup = (p: Partial<P> | null | undefined) => p?.source === "nasa";
export const isManual = (p: Partial<P> | null | undefined) => p?.source === "manual";
export const sourceName = (p: Partial<P> | null | undefined) => (isBackup(p) ? "backup estimate" : isManual(p) ? "your own figure" : "PVGIS");
export const sourceDetail = (p: P) =>
  isBackup(p) ? `NASA POWER climatology${p.period ? ` (${p.period})` : ""}, backup estimate while PVGIS is unavailable`
    : isManual(p) ? "Annual output entered by the user"
      : `EU JRC PVGIS 5.3, ${p.radiationDb}${p.period ? ` (${p.period})` : ""}`;

/** Uses the visitor's own annual output (for example from an installer's simulation); months keep the modelled shape. */
export function withOwnYield(p: SolarProfile, kwhPerKwp: number): SolarProfile {
  const factor = kwhPerKwp / p.annualKwhPerKwp;
  return { ...p, source: "manual", radiationDb: "User input", period: "", annualKwhPerKwp: kwhPerKwp, yearToYearSdKwh: null, monthly: p.monthly.map((m) => ({ ...m, kwh: m.kwh * factor })) };
}
