import { AlertTriangle } from "lucide-react";
import { isBackup } from "@/lib/solar-source";
import type { SolarProfile } from "@/lib/pvgis.functions";

/** Says plainly when a figure is not a current PVGIS answer. Renders nothing in the normal case. */
export function SourceNotice({ profiles, className = "mt-5" }: { profiles: (SolarProfile | null)[]; className?: string }) {
  const backup = profiles.some((p) => isBackup(p)), stale = profiles.find((p) => p?.stale), missing = profiles.length > 0 && profiles.every((p) => !p);
  if (!backup && !stale && !missing) return null;
  return <p role="status" className={`${className} flex gap-3 rounded-xl bg-accent p-4 text-sm leading-relaxed text-accent-foreground`}>
    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
    <span>{missing
      ? "No solar data source is answering right now, so no yields can be shown. Please try again later; the calculator also accepts the annual output written in your quote."
      : backup
        ? <>PVGIS, the EU solar data service, is not answering right now. {profiles.length > 1 ? "Figures without a current PVGIS answer are" : "This figure is"} our <strong>backup estimate</strong> from NASA POWER satellite data. Where we could compare the two, the backup was up to 10% below PVGIS for sloped roofs. PVGIS values return automatically.</>
        : <>PVGIS is not answering right now. This page uses its own PVGIS copy of {stale!.fetchedAt.slice(0, 10)}. PVGIS values are multi-year averages, so an older copy is still valid.</>}</span>
  </p>;
}
