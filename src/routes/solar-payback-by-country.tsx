import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { SiteFooter, SiteHeader } from "@/components/SiteChrome";
import { SourceNotice } from "@/components/SourceNotice";
import { Button } from "@/components/ui/button";
import { CITIES, inText, SITE_URL } from "@/lib/cities";
import { countryPaybacks, HIGH_SELF_USE, type CountryPayback } from "@/lib/country-payback";
import { ECB_RATES, OFFICIAL_PRICES, PRICES_READ } from "@/lib/energy-prices";
import { getDirectoryProfiles } from "@/lib/pvgis.functions";
import { DEFAULTS, money, num } from "@/lib/solar";

const T = "Solar payback time by country in Europe | SolarPayback";
const D = "How many years solar panels take to pay for themselves in 14 European countries, at official average electricity prices and with the same example system.";
const URL_PATH = "/solar-payback-by-country";

export const Route = createFileRoute("/solar-payback-by-country")({
  loader: async () => {
    const profiles = await getDirectoryProfiles({ data: { places: CITIES } });
    return { profiles };
  },
  staleTime: 24 * 60 * 60 * 1000,
  head: () => ({
    meta: [{ title: T }, { name: "description", content: D }, { property: "og:title", content: T }, { property: "og:description", content: D }, { property: "og:type", content: "article" }, { property: "og:url", content: `${SITE_URL}${URL_PATH}` }, { name: "twitter:card", content: "summary_large_image" }],
    links: [{ rel: "canonical", href: `${SITE_URL}${URL_PATH}` }],
    scripts: [{ type: "application/ld+json", children: JSON.stringify({ "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Home", item: `${SITE_URL}/` }, { "@type": "ListItem", position: 2, name: "Payback by country", item: `${SITE_URL}${URL_PATH}` }] }) }],
  }),
  errorComponent: () => <div className="min-h-screen"><SiteHeader /><main className="mx-auto max-w-2xl px-5 py-24"><h1 className="text-4xl font-semibold">The country table is temporarily unavailable</h1><p className="mt-3 text-muted-foreground">Please try again shortly. The calculator still works with your own figures.</p><Button asChild className="mt-6"><Link to="/calculator">Open the calculator</Link></Button></main><SiteFooter /></div>,
  component: PaybackByCountry,
});

const years = (n: number | null) => (n == null ? `over ${DEFAULTS.lifetime} years` : `${n.toFixed(1)} years`);
const start = (text: string) => text[0]!.toUpperCase() + text.slice(1);

function PaybackByCountry() {
  const { profiles } = Route.useLoaderData();
  const rows = countryPaybacks(profiles);
  const reached = rows.filter((r) => r.payback != null), first = reached[0], last = rows[rows.length - 1];
  const sunniest = [...rows].sort((a, b) => b.yield - a.yield)[0], dearest = [...rows].sort((a, b) => b.priceEur - a.priceEur)[0];
  return <div className="min-h-screen"><SiteHeader /><main className="mx-auto max-w-6xl px-5 py-12">
    <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground"><Link to="/" className="hover:text-foreground">Home</Link> / <span className="text-foreground">Payback by country</span></nav>
    <p className="mt-8 text-sm font-semibold uppercase tracking-[0.2em] text-primary">Official prices, one example system</p>
    <h1 className="mt-3 max-w-4xl text-4xl font-semibold sm:text-6xl">How long solar panels take to pay for themselves, by country</h1>
    {first && last && first !== last && <p className="mt-5 max-w-3xl text-lg leading-relaxed text-muted-foreground">With the same {DEFAULTS.systemKw} kWp system, payback takes about <strong className="text-foreground">{years(first.payback)} in {inText(first.country.name)}</strong> and <strong className="text-foreground">{years(last.payback)} in {inText(last.country.name)}</strong>. Sunshine alone does not decide it: the price of the electricity you stop buying matters too.</p>}
    <SourceNotice profiles={profiles.map((p) => p.profile)} />

    {rows.length > 0 && <section className="mt-10" aria-labelledby="table-title">
      <h2 id="table-title" className="text-3xl font-semibold">Payback time in {rows.length} countries</h2>
      <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted-foreground">Example system: {DEFAULTS.systemKw} kWp for {money(DEFAULTS.costPerKw, "EUR")} per kWp, home using {num(DEFAULTS.annualUsageKwh)} kWh a year, {money(DEFAULTS.exportPrice, "EUR", 2)} for each exported kWh, electricity price rising {DEFAULTS.priceEscalationPct}% a year, one inverter replacement in year {DEFAULTS.inverterReplacementYear}. No grants.</p>
      <div className="mt-5 hidden overflow-hidden rounded-3xl border border-border bg-card shadow-soft md:block"><table className="w-full text-sm">
        <thead className="bg-secondary text-left text-xs text-muted-foreground"><tr><th scope="col" className="p-4">Country</th><th scope="col" className="p-4">Electricity price per kWh</th><th scope="col" className="p-4">Solar output per kWp</th><th scope="col" className="p-4">Payback, {DEFAULTS.selfUsePct}% used at home</th><th scope="col" className="p-4">Payback, {HIGH_SELF_USE}% used at home</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.country.slug} className="border-t border-border"><th scope="row" className="p-4 text-left font-display text-lg font-semibold"><Link to="/countries/$slug" params={{ slug: r.country.slug }} className="hover:text-primary">{r.country.name}</Link></th><td className="p-4 tabular"><Price r={r} /></td><td className="p-4 tabular">{num(r.yield)} kWh</td><td className="p-4 font-semibold tabular">{years(r.payback)}</td><td className="p-4 tabular">{years(r.paybackHighUse)}</td></tr>)}</tbody>
      </table></div>
      <ul className="mt-5 space-y-3 md:hidden">{rows.map((r) => <li key={r.country.slug} className="rounded-2xl border border-border bg-card p-4 shadow-soft"><div className="flex items-baseline justify-between gap-3"><Link to="/countries/$slug" params={{ slug: r.country.slug }} className="font-display text-xl font-semibold hover:text-primary">{r.country.name}</Link><strong className="tabular">{years(r.payback)}</strong></div><dl className="mt-3 grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-sm"><dt className="text-muted-foreground">With {HIGH_SELF_USE}% used at home</dt><dd className="text-right tabular">{years(r.paybackHighUse)}</dd><dt className="text-muted-foreground">Electricity price per kWh</dt><dd className="text-right tabular"><Price r={r} /></dd><dt className="text-muted-foreground">Solar output per kWp</dt><dd className="text-right tabular">{num(r.yield)} kWh</dd></dl></li>)}</ul>
      <p className="mt-4 text-xs leading-relaxed text-muted-foreground">Prices: <a className="underline" href={OFFICIAL_PRICES["greece"]!.url} target="_blank" rel="noreferrer">Eurostat nrg_pc_204</a>, households using 2,500–5,000 kWh a year, all taxes included, first half of 2026. United Kingdom: <a className="underline" href={OFFICIAL_PRICES["united-kingdom"]!.url} target="_blank" rel="noreferrer">Ofgem price cap</a>, January to March 2027, without the standing charge. Sources read on {PRICES_READ}. Converted at the European Central Bank rates of that day (€1 = £{ECB_RATES.GBP} = PLN {ECB_RATES.PLN}). Solar output is the average of the {CITIES.length} cities we track, at 30° tilt, facing south, with 14% losses.</p>
    </section>}

    <section className="mt-14 grid gap-6 md:grid-cols-3">
      <Note title="Sunshine is only half of it">{sunniest && dearest && sunniest !== dearest ? `${start(inText(sunniest.country.name))} has the highest output in this table (${num(sunniest.yield)} kWh per kWp), but takes ${years(sunniest.payback)} at ${money(sunniest.priceEur, "EUR", 2)} per kWh. ${start(inText(dearest.country.name))} gets ${num(dearest.yield)} kWh and takes ${years(dearest.payback)}, because each kWh it replaces costs ${money(dearest.priceEur, "EUR", 2)}.` : "Each solar kWh used at home replaces one you would have bought, so a high price shortens payback even where there is less sun."}</Note>
      <Note title="Use more of it yourself">{`A kWh used at home saves the full electricity price. An exported one earns ${money(DEFAULTS.exportPrice, "EUR", 2)} in this example. That is why the last column, with ${HIGH_SELF_USE}% used at home, is shorter everywhere. Where payback comes close to year ${DEFAULTS.inverterReplacementYear}, the inverter replacement pushes it back by a year or more.`}</Note>
      <Note title="What the table leaves out">Installation prices differ between and within countries, and we found no official series that covers all of them, so the system cost is the same example everywhere. Eurostat prices include fixed charges that panels do not avoid. Your own quote and unit rate decide the real result.</Note>
    </section>
    <div className="mt-12 flex flex-wrap gap-3"><Button asChild variant="sun" size="xl"><Link to="/calculator">Calculate with my own quote<ArrowRight /></Link></Button><Button asChild variant="outline" size="xl"><Link to="/methodology">See every formula</Link></Button></div>
  </main><SiteFooter /></div>;
}

function Price({ r }: { r: CountryPayback }) { return <>{money(r.priceEur, "EUR", 2)}{r.price.currency !== "EUR" && <span className="text-muted-foreground"> ({money(r.price.perKwh, r.price.currency, 2)})</span>}</>; }
function Note({ title, children }: { title: string; children: string }) { return <article className="rounded-2xl border border-border bg-secondary p-5"><h2 className="font-display text-xl font-semibold">{title}</h2><p className="mt-2 text-sm leading-relaxed text-muted-foreground">{children}</p></article>; }
