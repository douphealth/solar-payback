// Dated facts about rules that change a payback calculation. Only countries where an official or public
// consumer source was read; every other country page keeps its "verify the current rules" link and nothing more.
export type RuleFact = { text: string; source: string; url: string };

/** Date on which every source below was read. */
export const RULES_READ = "31 December 2026";

const EEG = { source: "Verbraucherzentrale, EEG 2027 (as of 21 December 2026)", url: "https://www.verbraucherzentrale.de/wissen/energie/erneuerbare-energien/eeg-2027-was-ab-januar-fuer-photovoltaikanlagen-gilt-75401" };
const SALDEREN = { source: "Rijksoverheid, salderingsregeling", url: "https://www.rijksoverheid.nl/onderwerpen/energie-thuis/salderingsregeling" };

export const COUNTRY_RULES: Record<string, RuleFact[]> = {
  germany: [
    { text: "Systems up to 20 kW that start in 2027 or 2028 are due 7 cents per exported kWh for 20 years; the rate is 6.5 cents for a 2029 start and 6 cents for 2030.", ...EEG },
    { text: "Grid operators may pay this only after the European Commission has approved the new law. On 21 December 2026 that approval was still open, so do not treat the 7 cents as certain yet.", ...EEG },
    { text: "New systems above 2 kW and below 20 kW may export at most 50% of their module power until a smart meter and control box are installed and tested.", ...EEG },
    { text: "Systems up to 10 kW that started between 1 August and 31 December 2026 receive 7.70 cents for surplus power.", source: "Bundesnetzagentur, EEG payment rates", url: "https://www.bundesnetzagentur.de/DE/Fachthemen/ElektrizitaetundGas/ErneuerbareEnergien/EEG_Foerderung/start.html" },
  ],
  netherlands: [
    { text: "Net metering (salderen) ends on 1 January 2027. Exported solar power is no longer deducted from the power you buy, so self-use counts for much more than before.", ...SALDEREN },
    { text: "With a fixed or variable contract, suppliers must pay at least 50% of the bare supply tariff (the rate without taxes) for exported power until 2030. Set the export payment in the calculator to what your contract states.", ...SALDEREN },
  ],
  "united-kingdom": [
    { text: "From 1 January to 31 March 2027 the price cap sets an average electricity unit rate of 32.69p per kWh for Direct Debit customers. The daily standing charge of 54.77p is not avoided by solar panels.", source: "Ofgem, price cap January to March 2027", url: "https://www.ofgem.gov.uk/news/changes-energy-price-cap-between-1-january-and-31-march-2027" },
    { text: "Installed solar panels on homes carry 0% VAT until 31 March 2027 and 5% afterwards. Check which rate your quote uses if the work may slip past that date.", source: "HMRC, VAT Notice 708/6", url: "https://www.gov.uk/guidance/vat-on-energy-saving-materials-and-heating-equipment-notice-7086" },
    { text: "The Smart Export Guarantee in Great Britain sets no minimum price, only that the rate must be above zero. Suppliers differ, so compare their export rates.", source: "Ofgem, Smart Export Guarantee", url: "https://www.ofgem.gov.uk/environmental-and-social-schemes/smart-export-guarantee-seg" },
  ],
};
