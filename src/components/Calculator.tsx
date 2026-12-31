import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, ArrowRight, Check, ChevronDown, Download, FileText, Loader2, MapPin, Save, Search, Share2 } from "lucide-react";
import { Slider } from "@/components/ui/slider";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { geocode, getSolarProfile, type SolarProfile } from "@/lib/pvgis.functions";
import { calculate, MAX_COST_PER_KW, money, num, type Inputs } from "@/lib/solar";
import { inText, type Currency } from "@/lib/cities";
import { carryOver, startValues } from "@/lib/energy-prices";
import { isBackup, sourceDetail, sourceName, withOwnYield } from "@/lib/solar-source";
import { createScenario, DEFAULT_ROOF, encodeScenario, type RoofOptions, type Scenario, type ScenarioPlace, type ScenarioValues } from "@/lib/scenarios";
import { saveScenario } from "@/lib/storage";
import { exportScenarioCsv, exportScenarioPdf } from "@/lib/export";
import { QuoteAudit } from "@/components/QuoteAudit";
import { CashChart } from "@/components/charts";
import { NumberInput } from "@/components/NumberInput";
import { SourceNotice } from "@/components/SourceNotice";

type FieldKey = keyof ScenarioValues;
// min/max/step: slider range in euro or pounds. money: the range is five times wider in zloty.
type Field = { key: FieldKey; label: string; min: number; max: number; step: number; money?: boolean; hint?: string; fmt: (n: number, c: Currency) => string };
/** What the model accepts. Wider than the sliders, so unusual quotes can still be typed. */
const LIMITS: Record<FieldKey, [number, number]> = {
  systemKw: [0.5, 1000], costPerKw: [100, MAX_COST_PER_KW], grant: [0, 1e7], annualUsageKwh: [0, 1e8], importPrice: [0, 5], exportPrice: [0, 5],
  selfUsePct: [0, 100], priceEscalationPct: [-10, 20], exportEscalationPct: [-10, 20], degradationPct: [0, 5], discountPct: [0, 30], omPerKwYear: [0, 500],
  omEscalationPct: [-10, 20], inverterReplacementYear: [0, 50], inverterReplacementCost: [0, 1e7], lifetime: [1, 50],
};
const WHOLE: FieldKey[] = ["inverterReplacementYear", "lifetime"];
const ATHENS: ScenarioPlace = { name: "Athens, Attica", country: "Greece", lat: 37.9838, lon: 23.7275 };
const BASIC_FIELDS: Field[] = [
  { key: "systemKw", label: "System size", min: 1, max: 20, step: 0.5, fmt: (n) => `${num(n, 1)} kWp` },
  { key: "costPerKw", label: "Installed cost", min: 600, max: 3000, step: 50, money: true, hint: "Use the complete figure from your quote.", fmt: (n, c) => `${money(n, c)}/kWp` },
  { key: "grant", label: "Confirmed grant", min: 0, max: 10000, step: 250, money: true, hint: "Enter only support you have verified.", fmt: (n, c) => money(n, c) },
  { key: "annualUsageKwh", label: "Annual electricity use", min: 1000, max: 15000, step: 250, hint: "Sum the last 12 months on your bills.", fmt: (n) => `${num(n)} kWh` },
  { key: "importPrice", label: "Avoidable electricity price", min: 0, max: 1, step: 0.01, money: true, hint: "The unit charges you avoid by using less grid electricity.", fmt: (n, c) => `${money(n, c, 2)}/kWh` },
  { key: "exportPrice", label: "Export payment", min: 0, max: 0.5, step: 0.01, money: true, hint: "The starting value is an example. Use the rate in your supplier's contract.", fmt: (n, c) => `${money(n, c, 2)}/kWh` },
  { key: "selfUsePct", label: "Solar used at home", min: 0, max: 100, step: 5, hint: "An annual assumption, not a battery dispatch simulation.", fmt: (n) => `${n}%` },
  { key: "priceEscalationPct", label: "Yearly import price rise", min: -5, max: 10, step: 0.5, fmt: (n) => `${num(n, 1)}%` },
];
const ADVANCED_FIELDS: Field[] = [
  { key: "exportEscalationPct", label: "Yearly export price rise", min: -5, max: 10, step: 0.5, fmt: (n) => `${num(n, 1)}%` },
  { key: "degradationPct", label: "Panel degradation / year", min: 0, max: 2, step: 0.1, fmt: (n) => `${num(n, 1)}%` },
  { key: "discountPct", label: "Discount rate", min: 0, max: 15, step: 0.5, fmt: (n) => `${num(n, 1)}%` },
  { key: "omPerKwYear", label: "Maintenance / kWp / year", min: 0, max: 100, step: 5, fmt: (n, c) => money(n, c) },
  { key: "omEscalationPct", label: "Yearly maintenance rise", min: -5, max: 10, step: 0.5, fmt: (n) => `${num(n, 1)}%` },
  { key: "inverterReplacementYear", label: "Inverter replacement year", min: 0, max: 40, step: 1, hint: "Set to 0 to exclude replacement.", fmt: (n) => n === 0 ? "Not modelled" : `Year ${n}` },
  { key: "inverterReplacementCost", label: "Replacement cost", min: 0, max: 10000, step: 100, fmt: (n, c) => money(n, c) },
  { key: "lifetime", label: "Analysis lifetime", min: 10, max: 40, step: 5, fmt: (n) => `${n} years` },
];

export function Calculator({ initial, noticeShown = false }: { initial?: { place: ScenarioPlace; profile: SolarProfile | null; scenario?: Scenario } | undefined; noticeShown?: boolean }) {
  const geo = useServerFn(geocode);
  const pv = useServerFn(getSolarProfile);
  const initialScenario = initial?.scenario;
  const [place, setPlace] = useState<ScenarioPlace | null>(initial?.place ?? null);
  const [profile, setProfile] = useState<SolarProfile | null>(initial?.profile ?? null);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<ScenarioPlace[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const firstPlace = initial?.place ?? ATHENS;
  const [v, setV] = useState<ScenarioValues>({ ...(initialScenario?.values ?? startValues(firstPlace.country).values) });
  const [ownYield, setOwnYield] = useState<number | undefined>(initialScenario?.ownYield);
  const [roof, setRoof] = useState<RoofOptions>({ ...(initialScenario?.roof ?? (initial?.profile ? { angle: initial.profile.angle, aspect: initial.profile.aspect, loss: initial.profile.loss } : DEFAULT_ROOF)) });
  const [currency, setCurrency] = useState<Currency>(initialScenario?.currency ?? startValues(firstPlace.country).currency);
  const [advanced, setAdvanced] = useState(false);
  const autoName = (p: ScenarioPlace) => `${p.name.split(",")[0]} solar`;
  const [name, setName] = useState(initialScenario?.name ?? autoName(firstPlace));
  const [savedId, setSavedId] = useState<string | undefined>();
  const [notice, setNotice] = useState<string | null>(null);
  const [shareUrl, setShareUrl] = useState("");
  const [exporting, setExporting] = useState(false);
  const mounted = useRef(false);

  useEffect(() => {
    if (mounted.current || profile) { mounted.current = true; return; }
    mounted.current = true;
    void choose(firstPlace, roof, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function search(e: React.FormEvent) {
    e.preventDefault();
    if (q.trim().length < 2) return;
    setBusy(true); setErr(null);
    try {
      const r = await geo({ data: { q } });
      setHits(r);
      if (!r.length) setErr("No places found — try a city or town name.");
    } catch { setErr("Location search is unavailable right now. Please try again."); }
    finally { setBusy(false); }
  }

  async function choose(p: ScenarioPlace, nextRoof = roof, keepValues = false) {
    setHits([]); setQ(""); setPlace(p); setBusy(true); setErr(null); setNotice(null);
    if (!keepValues && p.country !== (place ?? firstPlace).country) {
      const to = startValues(p.country);
      setV((s) => carryOver(s, startValues((place ?? firstPlace).country, currency).values, to.values));
      setCurrency(to.currency);
    }
    try {
      const next = await pv({ data: { lat: p.lat, lon: p.lon, ...nextRoof } });
      setProfile(next);
      setName((n) => (!n.trim() || n === "My solar scenario" || n === autoName(place ?? firstPlace) ? autoName(p) : n));
    } catch { setProfile(null); setErr("No solar data arrived for this place. The service may be down, or the point lies at sea. You can try again, or enter the annual output written in your quote below."); }
    finally { setBusy(false); }
  }
  function changeCurrency(next: Currency) {
    const country = (place ?? firstPlace).country;
    setV((s) => carryOver(s, startValues(country, currency).values, startValues(country, next).values));
    setCurrency(next); setNotice(null);
  }

  // The visitor's own yield, when given, replaces the modelled one everywhere except in the quote audit,
  // which has to test that claim against independent data.
  const used = useMemo(() => (profile && ownYield ? withOwnYield(profile, ownYield) : profile), [profile, ownYield]);
  const yieldPerKwp = ownYield ?? profile?.annualKwhPerKwp;
  const price = startValues((place ?? firstPlace).country, currency).price;
  const res = useMemo(() => {
    if (!yieldPerKwp) return null;
    try { return calculate({ ...v, annualKwhPerKwp: yieldPerKwp } as Inputs); } catch { return null; }
  }, [v, yieldPerKwp]);
  const scenario = useMemo<Scenario | null>(() => place ? createScenario(place, v, roof, currency, name.trim() || "My solar scenario", ownYield) : null, [place, v, roof, currency, name, ownYield]);
  const sensitivity = useMemo(() => {
    if (!yieldPerKwp) return [];
    const run = (label: string, change: Partial<Inputs>) => { try { return { label, payback: calculate({ ...v, annualKwhPerKwp: yieldPerKwp, ...change }).payback }; } catch { return null; } };
    return [
      run("Installed cost −15%", { costPerKw: v.costPerKw * 0.85 }), run("Installed cost +15%", { costPerKw: v.costPerKw * 1.15 }),
      run("Electricity price never rises", { priceEscalationPct: 0, exportEscalationPct: 0 }), run("10 points less solar used at home", { selfUsePct: Math.max(0, v.selfUsePct - 10) }),
    ].filter((s) => s !== null);
  }, [v, yieldPerKwp]);

  function update(key: FieldKey, value: number) { setV((s) => ({ ...s, [key]: value })); setNotice(null); }
  function save(asNew = false) {
    if (!scenario || !used) return;
    const saved = saveScenario(scenario, asNew ? undefined : savedId, used); setSavedId(saved.id); setName(saved.name); setNotice("Saved in this browser. Open Saved scenarios to compare quotes.");
  }
  function updateRoof(patch: Partial<RoofOptions>) {
    setRoof((r) => ({ ...r, ...patch }));
    setProfile(null);
    setNotice("Roof settings changed. Select Update solar profile to calculate with the new assumptions.");
  }
  async function share() {
    if (!scenario) return;
    const url = `${window.location.origin}/calculator?scenario=${encodeScenario(scenario)}`;
    setShareUrl(url);
    try { await navigator.clipboard.writeText(url); setNotice("Share link copied. It contains your assumptions, not an account or upload."); }
    catch { setNotice("Your share link is ready below."); }
  }
  async function pdf() {
    if (!scenario || !used) return;
    setExporting(true);
    try { await exportScenarioPdf(scenario, used); setNotice("PDF report downloaded."); }
    catch { setErr("The PDF could not be created. CSV export is still available."); }
    finally { setExporting(false); }
  }

  return (
    <div className="space-y-6">
      <section className="rounded-3xl border border-border bg-card p-5 shadow-soft sm:p-6" aria-label="Location and scenario name">
        <div className="grid gap-4 md:grid-cols-[1fr_1fr_auto] md:items-end">
          <form onSubmit={search} className="relative">
            <label htmlFor="location-search" className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">Location</label>
            <div className="mt-2 flex gap-2">
              <Input id="location-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={place ? place.name : "Search a city or town"} className="h-11 rounded-full bg-background px-4" />
              <Button type="submit" variant="sun" size="icon" className="h-11 w-11 shrink-0" aria-label="Search location" disabled={busy}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
              </Button>
            </div>
            {hits.length > 0 && (
              <ul className="absolute z-30 mt-2 w-full overflow-hidden rounded-2xl border border-border bg-popover shadow-soft" aria-label="Location results">
                {hits.map((h) => <li key={`${h.lat},${h.lon}`}><button type="button" onClick={() => choose(h)} className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm hover:bg-muted"><MapPin className="h-3.5 w-3.5 text-primary" /> {h.name} <span className="text-muted-foreground">· {h.country}</span></button></li>)}
              </ul>
            )}
          </form>
          <div>
            <label htmlFor="scenario-name" className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">Scenario name</label>
            <Input id="scenario-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} className="mt-2 h-11 rounded-full bg-background px-4" />
          </div>
          <div>
            <label htmlFor="currency" className="block text-xs font-semibold uppercase tracking-widest text-muted-foreground">Currency</label>
            <select id="currency" value={currency} onChange={(e) => changeCurrency(e.target.value as Currency)} className="mt-2 h-11 w-full rounded-full border border-input bg-background px-4 text-sm md:w-28">
              <option value="EUR">EUR €</option><option value="GBP">GBP £</option><option value="PLN">PLN zł</option>
            </select>
          </div>
        </div>
        {place && <p className="mt-4 flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground"><MapPin className="h-3.5 w-3.5 text-primary" /> {place.name}, {place.country}{yieldPerKwp && <span className="ml-auto text-right font-semibold text-foreground tabular">{num(yieldPerKwp)} kWh/kWp <span className="font-normal text-muted-foreground">· {ownYield ? "your own figure" : sourceName(profile)}</span></span>}</p>}
        {err && <div role="alert" className="mt-3 flex flex-wrap items-center gap-3 rounded-xl bg-destructive/10 p-3 text-sm text-destructive"><AlertTriangle className="h-4 w-4 shrink-0" /><span className="min-w-0 flex-1 basis-56">{err}</span>{place && !profile && <Button type="button" variant="outline" className="h-11 text-foreground" disabled={busy} onClick={() => void choose(place, roof, true)}>Try again</Button>}</div>}
        {profile && !ownYield && !(noticeShown && profile === initial?.profile) && <SourceNotice profiles={[profile]} className="mt-3" />}
      </section>

      <div className="grid gap-6 grid-cols-[minmax(0,1fr)] lg:grid-cols-[400px_minmax(0,1fr)] lg:items-start">
        <div className="order-2 rounded-3xl border border-border bg-card p-6 shadow-soft lg:order-1">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-xl font-semibold">Your quote & bill</h2>
            <Button type="button" variant="ghost" size="sm" onClick={() => setAdvanced((a) => !a)} aria-expanded={advanced}>Advanced <ChevronDown className={`transition-transform ${advanced ? "rotate-180" : ""}`} /></Button>
          </div>
          <div className="mt-6 space-y-6">
            {BASIC_FIELDS.map((f) => <CalculatorField key={f.key} field={f} value={v[f.key]} currency={currency} onChange={update} slider note={f.key === "importPrice" && price ? <>Starts at the average household price in {inText((place ?? firstPlace).country)}: {money(price.perKwh, price.currency, 2)} ({price.period}, <a href={price.url} target="_blank" rel="noreferrer" className="underline">{price.source}</a>; {price.note}).</> : undefined} />)}
            <OwnYield value={ownYield} onChange={(n) => { setOwnYield(n); setNotice(null); }} modelled={profile ? `${num(profile.annualKwhPerKwp)} kWh/kWp from ${isBackup(profile) ? "the backup estimate" : "PVGIS"}` : null} />
          </div>
          {advanced && (
            <div className="mt-8 border-t border-border pt-7">
              <h3 className="font-semibold">Roof & solar data</h3>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">Aspect: 0° south, −90° east, 90° west. Then select Update solar profile.</p>
              <div className="mt-5 grid grid-cols-3 gap-3">
                <RoofInput label="Tilt °" value={roof.angle} min={0} max={90} onChange={(n) => updateRoof({ angle: n })} />
                <RoofInput label="Aspect °" value={roof.aspect} min={-180} max={180} onChange={(n) => updateRoof({ aspect: n })} />
                <RoofInput label="Losses %" value={roof.loss} min={0} max={40} onChange={(n) => updateRoof({ loss: n })} />
              </div>
              <Button type="button" variant="outline" className="mt-4 w-full" disabled={!place || busy} onClick={() => place && choose(place, roof)}>{busy ? <Loader2 className="animate-spin" /> : <ArrowRight />} Update solar profile</Button>
              <h3 className="mt-8 font-semibold">Long-term assumptions</h3>
              <div className="mt-5 space-y-5">{ADVANCED_FIELDS.map((f) => <CalculatorField key={f.key} field={f} value={v[f.key]} currency={currency} onChange={update} />)}</div>
            </div>
          )}
        </div>

        <div className="order-1 space-y-6 lg:order-2">
          <section className="relative overflow-hidden rounded-3xl bg-night p-7 text-night-foreground shadow-soft sm:p-9" aria-live="polite">
            <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-sun opacity-20 blur-3xl" />
            <p className="text-xs font-semibold uppercase tracking-widest text-night-muted">Estimated simple payback</p>
            <p className="mt-2 font-display text-6xl font-semibold tabular sm:text-7xl">{!res ? "—" : res.payback === null ? <span className="text-5xl sm:text-6xl">Not within {v.lifetime} years</span> : <>{num(res.payback, 1)}<span className="ml-2 text-2xl text-night-muted">years</span></>}</p>
            {!res && <p className="mt-3 text-sm text-night-muted">{busy ? "Loading the solar data for this place." : "Waiting for solar data. Enter your quote's annual output to calculate without it."}</p>}
            {res && res.firstBreakEven !== null && res.firstBreakEven !== res.payback && <p className="mt-3 max-w-lg text-sm leading-relaxed text-night-muted">The balance first reaches zero after {num(res.firstBreakEven, 1)} years. The inverter replacement then takes it below zero again{res.payback === null ? ", and it does not recover in time." : "; from the year shown it stays positive."}</p>}
            <div className="mt-8 grid grid-cols-2 gap-5 sm:grid-cols-4">
              <Stat label="Upfront cost" value={res ? money(res.upfront, currency) : "—"} />
              <Stat label="Year-1 savings" value={res ? money(res.year1Savings, currency) : "—"} />
              <Stat label={`${v.lifetime}-yr net gain`} value={res ? money(res.totalNet, currency) : "—"} />
              <Stat label="Return (IRR)" value={res?.irr != null ? `${num(res.irr, 1)}%` : "—"} />
            </div>
          </section>

          <div className="flex flex-wrap gap-2" role="group" aria-label="Scenario actions">
            <Button type="button" variant="sun" className="h-11" onClick={() => save()} disabled={!scenario || !used}><Save />{savedId ? "Update saved" : "Save"}</Button>
            {savedId && <Button type="button" variant="outline" className="h-11" onClick={() => save(true)} disabled={!scenario || !used}>Save as new</Button>}
            <Button type="button" variant="outline" className="h-11" onClick={share} disabled={!scenario}><Share2 />Share</Button>
            <Button type="button" variant="outline" className="h-11" onClick={() => scenario && used && exportScenarioCsv(scenario, used)} disabled={!scenario || !used}><Download />CSV</Button>
            <Button type="button" variant="outline" className="h-11" onClick={pdf} disabled={!scenario || !used || exporting}>{exporting ? <Loader2 className="animate-spin" /> : <FileText />}PDF report</Button>
            <Button asChild type="button" variant="ghost" className="h-11"><Link to="/scenarios">Compare saved <ArrowRight /></Link></Button>
          </div>
          {notice && <p role="status" className="flex items-start gap-2 rounded-xl bg-accent p-3 text-sm text-accent-foreground"><Check className="mt-0.5 h-4 w-4 shrink-0" />{notice}</p>}
          {shareUrl && <div><label htmlFor="share-url" className="text-xs font-medium text-muted-foreground">Shareable scenario URL</label><Input id="share-url" readOnly value={shareUrl} onFocus={(e) => e.target.select()} className="mt-1 text-xs" /></div>}

          <div className="grid gap-4 sm:grid-cols-3">
            <Tile label="Year-1 production" value={res ? `${num(res.year1Generation)} kWh` : "—"} />
            <Tile label="Bill covered by solar" value={res ? `${num(res.coveragePct)}%` : "—"} />
            <Tile label="Discounted cost / solar kWh" value={res ? money(res.lcoe, currency, 3) : "—"} />
          </div>

          <section className="rounded-3xl border border-border bg-card p-6 shadow-soft">
            <div className="flex flex-wrap items-baseline justify-between gap-2"><h2 className="text-xl font-semibold">Cumulative cash position</h2><span className="text-xs text-muted-foreground">NPV @{num(v.discountPct, 1)}%: {res ? money(res.npv, currency) : "—"}</span></div>
            <div className="mt-4 min-h-64">
              {res && <CashChart points={[{ year: 0, value: -res.upfront }, ...res.years.map((y) => ({ year: y.year, value: y.cumulative }))]} format={(n) => money(n, currency)} axis={(n) => (n ? `${n < 0 ? "−" : ""}${currency === "GBP" ? "£" : currency === "PLN" ? "zł" : "€"}${num(Math.abs(n) / 1000, 1)}k` : "0")} />}
            </div>
            {used && <p className="mt-4 text-xs leading-relaxed text-muted-foreground">{sourceDetail(used)}{ownYield ? "." : `, ${used.angle}° tilt, ${used.aspect}° aspect, ${used.loss}% losses. Retrieved ${used.fetchedAt.slice(0, 10)}.`} {v.degradationPct}%/yr degradation, {money(v.omPerKwYear, currency)}/kWp/yr maintenance.</p>}
            {res && <details className="mt-4 text-sm"><summary className="cursor-pointer font-medium">View annual cash-flow table</summary><div className="mt-3 overflow-x-auto"><table className="w-full min-w-[540px] text-xs"><thead><tr className="text-left text-muted-foreground"><th className="py-2">Year</th><th>Generation</th><th>Savings</th><th>Costs</th><th>Cumulative</th></tr></thead><tbody>{res.years.map((r) => <tr key={r.year} className="border-t border-border"><td className="py-2">{r.year}</td><td>{num(r.generation)} kWh</td><td>{money(r.savings, currency)}</td><td>{money(r.om + r.replacement, currency)}</td><td>{money(r.cumulative, currency)}</td></tr>)}</tbody></table></div></details>}
          </section>

          {res && <section className="rounded-2xl border border-border bg-secondary p-5"><h2 className="font-semibold">Quote sensitivity</h2><p className="mt-1 text-sm text-muted-foreground">If every other assumption stayed the same:</p><div className="mt-3 grid gap-3 sm:grid-cols-2">{sensitivity.map((s) => <p key={s.label} className="rounded-xl bg-card p-3 text-sm">{s.label} → <strong>{s.payback == null ? `>${v.lifetime} years` : `${num(s.payback, 1)} years`}</strong></p>)}</div></section>}
          {res && profile && <QuoteAudit base={{ ...v, annualKwhPerKwp: profile.annualKwhPerKwp }} profile={profile} scenario={scenario} currency={currency} ownYield={ownYield} />}
        </div>
      </div>
    </div>
  );
}

function CalculatorField({ field: f, value, currency, onChange, slider = false, note }: { field: Field; value: number; currency: Currency; onChange: (key: FieldKey, n: number) => void; slider?: boolean; note?: React.ReactNode }) {
  const id = `field-${f.key}`, scale = f.money && currency === "PLN" ? 5 : 1, [lo, hi] = LIMITS[f.key];
  const min = f.min * scale, max = f.max * scale, step = f.step * (scale > 1 && f.step >= 1 ? 2 : 1);
  return <div>
    <div className="flex items-center justify-between gap-3 text-sm"><label htmlFor={id} className="font-medium">{f.label}</label><span className="font-semibold text-primary tabular">{f.fmt(value, currency)}</span></div>
    <div className={`mt-2 grid items-center gap-3 ${slider ? "grid-cols-[1fr_92px]" : ""}`}>
      {slider && <Slider min={min} max={max} step={step} value={[Math.min(max, Math.max(min, value))]} onValueChange={([n]) => n !== undefined && onChange(f.key, n)} aria-label={`${f.label} slider`} className="h-11" />}
      <NumberInput id={id} value={value} min={lo} max={hi} step={step} integer={WHOLE.includes(f.key)} onValue={(n) => onChange(f.key, n)} describedBy={f.hint || note ? `${id}-hint` : undefined} className={slider ? "h-11 px-2 text-right" : "h-11"} />
    </div>
    {(f.hint || note) && <p id={`${id}-hint`} className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{f.hint} {note}</p>}
  </div>;
}
/** Optional yield from the installer's own simulation. Works even when no solar service answers. */
function OwnYield({ value, onChange, modelled }: { value: number | undefined; onChange: (n: number | undefined) => void; modelled: string | null }) {
  const [text, setText] = useState(value ? String(value) : "");
  const n = Number(text), valid = text === "" || (n >= 100 && n <= 3000);
  return <div className="border-t border-border pt-6">
    <label htmlFor="own-yield" className="text-sm font-medium">Annual output in your quote, kWh per kWp (optional)</label>
    <Input id="own-yield" type="number" inputMode="decimal" min={100} max={3000} value={text} placeholder="Leave empty to use the solar data" aria-invalid={!valid} aria-describedby="own-yield-hint" className="mt-2 h-11" onChange={(e) => { setText(e.target.value); const x = e.target.valueAsNumber; onChange(x >= 100 && x <= 3000 ? x : undefined); }} />
    <p id="own-yield-hint" className={`mt-1.5 text-xs leading-relaxed ${valid ? "text-muted-foreground" : "font-medium text-destructive"}`}>{valid ? <>Divide the yearly kWh in the quote by the system size. {modelled ? `Without it the result uses ${modelled}.` : "Useful when the solar service is down."}</> : "Enter a value from 100 to 3,000, or leave the field empty."}</p>
  </div>;
}
function RoofInput({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  const id = `roof-${label.split(" ")[0]!.toLowerCase()}`;
  return <div><label htmlFor={id} className="text-xs text-muted-foreground">{label}</label><NumberInput id={id} value={value} min={min} max={max} onValue={onChange} className="mt-1 h-11 px-2" /></div>;
}
function Stat({ label, value }: { label: string; value: string }) { return <div><p className="text-xs text-night-muted">{label}</p><p className="mt-1 text-lg font-semibold tabular">{value}</p></div>; }
function Tile({ label, value }: { label: string; value: string }) { return <div className="rounded-2xl border border-border bg-card p-5 shadow-soft"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 font-display text-2xl font-semibold tabular">{value}</p></div>; }
