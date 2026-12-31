# SolarPayback

Independent, account-free solar payback estimates using EU JRC PVGIS production data and Open-Meteo geocoding. No installer lead selling, sponsored rankings, accounts, database, analytics service, or hosted AI service is required. Some pages carry labelled partner links, configured in `src/monetize.config.ts`.

## Product

- Searchable and sortable directory of 24 European cities across 14 countries.
- City production profiles, country guides, three-city comparisons, and payback by country at official electricity prices.
- German balcony solar calculator (`/balkonkraftwerk-rechner`) with the 800 W inverter cap.
- Location-based calculator with exact inputs, accessible sliders, roof settings, multi-currency support, degradation, maintenance, inverter replacement, escalation, NPV, IRR, LCOE, and annual cash flow.
- Private browser-only scenario saving and installer-quote comparison.
- Versioned, validated share links; shared scenario pages are `noindex`.
- Device-generated CSV and PDF reports with assumptions and source dates.
- Methodology, ownership, privacy, terms, and corrections pages.
- Unique route metadata, structured data, sitemap, self-hosted fonts, responsive layouts, and reduced-motion support.

Solar yields are never hard-coded per city. Starting electricity prices are official national averages; all other financial defaults are illustrative and clearly labelled. Users must enter their own quotes, tariffs, grants, and consumption.

## Local development

Requires Bun.

```sh
bun install
bun run dev
```

The development server listens on port 8080. Run the test suite with:

```sh
bunx vitest run
```

Create a production build with `bun run build`.

## Independent deployment

The app needs no application secrets. Deploy the production build to a Cloudflare-compatible TanStack Start host. Server functions must remain enabled: they proxy and cache PVGIS and Open-Meteo requests and avoid exposing a browser directly to upstream failures.

Before deploying to another domain, update the canonical site URL in `src/lib/cities.ts` (`SITE_URL`) and `src/seo.config.ts`, the sitemap URL in `public/robots.txt`, and the homepage social-image URL in `src/routes/index.tsx`. Verify `sitemap.xml`, robots directives, share links, and live PVGIS responses on the deployed host.

## When PVGIS is down

PVGIS closes for maintenance now and then (for example 23 December 2026 to 3 January 2027). `src/lib/pvgis.server.ts` then works down this list:

1. a PVGIS copy younger than 7 days (memory, then Cloudflare's edge cache);
2. a live PVGIS request, 6 second timeout; after a shutdown notice or three failures PVGIS is left alone for 5 minutes;
3. an older PVGIS copy, marked as such;
4. a backup estimate from the NASA POWER climatology (`src/lib/backup-yield.ts`), marked as such;
5. no value. City pages then answer with status 503 so search engines come back later.

A long list of cities uses one cache entry, which keeps a page within the 50 sub-requests of Cloudflare's free plan.

## Figures that need updating

| File | What | When |
| --- | --- | --- |
| `src/lib/energy-prices.ts` | Eurostat household prices, Ofgem price cap, ECB rates | Eurostat about April and October, Ofgem every quarter |
| `src/lib/country-rules.ts` | Dated rules for Germany, the Netherlands and the United Kingdom | When a rule changes; Germany once the EU has decided on the EEG 2027 |
| `src/routes/balkonkraftwerk-rechner.tsx` | "Was in Deutschland gilt" | When a rule changes |

External runtime data providers: PVGIS, NASA POWER (backup only) and Open-Meteo. None needs a key. Open-Meteo's free service is meant for non-commercial use; check its terms if the site earns money.

## Privacy and storage

Saved scenarios use browser `localStorage`, capped at 30 entries. They do not synchronize between devices. Sharing deliberately puts scenario assumptions in the URL. PDF and CSV generation happens in the browser.

Payments, hosted analytics, customer accounts, cloud storage, and bill uploads are intentionally not included. Adding them requires separate user-approved providers and a new privacy/security review.

## Data credits

- Solar production: European Union, Joint Research Centre, PVGIS 5.3.
- Backup solar data: NASA Langley Research Center (LaRC) POWER Project, monthly climatology.
- Electricity prices: Eurostat (nrg_pc_204) and Ofgem.
- Geocoding: Open-Meteo.
- Illustrative financial assumptions: SolarPayback defaults, not market quotations.
