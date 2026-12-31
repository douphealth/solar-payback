// Backup solar estimate for the hours or days when PVGIS cannot be reached. Pure maths, no network.
// Input: NASA POWER monthly climatology (global and diffuse horizontal irradiation, air temperature).
// Output: kWh per kWp for a fixed crystalline-silicon array, using the same loss setting as PVGIS.
//
// Method: monthly-mean day per month (Klein), hourly profile by Collares-Pereira & Rabl, beam geometry for
// any tilt and orientation, sky diffuse with a small circumsolar share, 0.2 ground albedo, then reflection
// and temperature losses. Checked against 17 archived PVGIS answers for 7 places between 48 and 52.5° N:
// 0 to 11% below PVGIS for tilts of 0-40°, about 8% above for the one vertical wall. See backup-yield.test.ts.

export type Climatology = {
  ghi: number[]; // kWh/m² per day, Jan..Dec, horizontal
  dhi: number[]; // kWh/m² per day, Jan..Dec, diffuse horizontal
  t2m: number[]; // °C, Jan..Dec
  period: string; // e.g. "2001–2025"
};

const RAD = Math.PI / 180;
const DAYS = [31, 28.25, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const MEAN_DAY = [17, 47, 75, 105, 135, 162, 198, 228, 258, 288, 318, 344];
const STEPS = 24;
const REFLECTION = 0.967; // PVGIS angle-of-incidence loss is 3-4% for these tilts
const ALBEDO = 0.2;

/** Monthly output and in-plane irradiation for 1 kWp. aspect: 0 south, -90 east, 90 west. */
export function backupYield(
  c: Climatology,
  q: { lat: number; angle: number; aspect: number; loss: number },
): { annual: number; monthly: { month: number; kwh: number; irradiation: number }[] } {
  const phi = q.lat * RAD, beta = q.angle * RAD, gamma = q.aspect * RAD;
  const sinPhi = Math.sin(phi), cosPhi = Math.cos(phi), sinB = Math.sin(beta), cosB = Math.cos(beta), sinG = Math.sin(gamma), cosG = Math.cos(gamma);
  const skyView = (1 + cosB) / 2, groundView = ((1 - cosB) / 2) * ALBEDO;
  const circumsolar = q.angle <= 45 ? 0.5 : (0.5 * (90 - q.angle)) / 45;
  const monthly = MEAN_DAY.map((n, m) => {
    const global = Math.max(0, c.ghi[m] ?? 0), diffuse = Math.min(global, Math.max(0, c.dhi[m] ?? 0));
    const dec = 23.45 * RAD * Math.sin((2 * Math.PI * (284 + n)) / 365), sinD = Math.sin(dec), cosD = Math.cos(dec);
    const sunset = Math.acos(Math.max(-1, Math.min(1, -Math.tan(phi) * Math.tan(dec)))), cosS = Math.cos(sunset);
    const a = 0.409 + 0.5016 * Math.sin(sunset - 60 * RAD), b = 0.6609 - 0.4767 * Math.sin(sunset - 60 * RAD);
    let sumGlobal = 0, sumDiffuse = 0;
    const hours: { cosW: number; sinW: number; g: number; d: number }[] = [];
    for (let k = 0; k < STEPS; k++) {
      const w = -sunset + ((k + 0.5) * 2 * sunset) / STEPS, cosW = Math.cos(w), d = Math.max(0, cosW - cosS), g = (a + b * cosW) * d;
      sumGlobal += g; sumDiffuse += d;
      hours.push({ cosW, sinW: Math.sin(w), g, d });
    }
    let beam = 0;
    if (sumGlobal > 0) for (const h of hours) {
      const beamHorizontal = Math.max(0, (global * h.g) / sumGlobal - (diffuse * h.d) / sumDiffuse);
      const cosZenith = cosPhi * cosD * h.cosW + sinPhi * sinD;
      const cosIncidence = sinD * sinPhi * cosB - sinD * cosPhi * sinB * cosG + cosD * cosPhi * cosB * h.cosW + cosD * sinPhi * sinB * cosG * h.cosW + cosD * sinB * sinG * h.sinW;
      beam += beamHorizontal * Math.min(10, Math.max(0, cosIncidence) / Math.max(cosZenith, 0.05));
    }
    const beamShare = global > 0 ? (global - diffuse) / global : 0;
    const direct = circumsolar * beamShare, ratio = global > diffuse ? beam / (global - diffuse) : 0;
    const inPlane = beam + diffuse * (direct * ratio + (1 - direct) * skyView) + global * groundView;
    const temperature = 1 - 0.025 - 0.004 * ((c.t2m[m] ?? 10) - 6);
    const irradiation = inPlane * DAYS[m]!;
    return { month: m + 1, irradiation, kwh: irradiation * (1 - q.loss / 100) * REFLECTION * temperature };
  });
  return { annual: monthly.reduce((s, x) => s + x.kwh, 0), monthly };
}
