/**
 * fetch-horizons.ts
 *
 * Replaces the old "hand-typed NASA baseline + client-side linear
 * extrapolation" data source with a real, daily-refreshed baseline pulled
 * straight from the NASA JPL Horizons System (the same tool JPL itself
 * uses for precision ephemerides).
 *
 * What this does NOT change: the frontend (js/astronomy.js /
 * js/tracker.js) still does a short linear extrapolation between runs of
 * this script using `escapeRateAUyr`, so the on-page "live" number keeps
 * ticking between daily updates. What changes is that the anchor point
 * (`baseline`) it extrapolates from is now real, current Horizons data
 * instead of a stale, manually-entered figure (see the "→→→ baseline
 * drift" bug: Voyager 2's baseline had been stuck on 2017-11-05 while
 * Voyager 1's was 2026-04-17).
 *
 * ---- API notes (worth reading before touching this file) -------------
 * Endpoint: https://ssd.jpl.nasa.gov/api/horizons.api
 *   NOT https://ssd-api.jpl.nasa.gov/... — that host 404s. The `ssd-api.`
 *   subdomain is used by JPL's *other* SBDB/CAD/etc. APIs, but Horizons
 *   itself lives under plain `ssd.jpl.nasa.gov`. Verified by hand against
 *   the live API before writing this file.
 * No API key required.
 * Body codes: Voyager 1 = '-31', Voyager 2 = '-32'.
 *
 * VECTORS vs OBSERVER — why this script uses VECTORS:
 *   OBSERVER mode answers "what would an observer at CENTER see", and
 *   applies light-time / stellar-aberration corrections by default. That
 *   is the right tool if you want "what does the Deep Space Network see
 *   right now", but it's the wrong tool for "distance from the Sun" (the
 *   Sun isn't an observing station, and the site's own Methodology
 *   section already deliberately separates "distance" from "signal
 *   delay" as two different numbers derived from one geometric position).
 *   VECTORS mode with VEC_CORR='NONE' returns the raw geometric state
 *   vector (position + velocity) with no such correction, which is
 *   exactly the "true right-now position" the site's existing model
 *   already assumes. Distance and speed then fall out as simple vector
 *   magnitudes — no extra geometry needed, unlike OBSERVER's derived
 *   range/range-rate quantities which still need light-time reasoning
 *   to interpret correctly for this use case.
 * ------------------------------------------------------------------------
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const HORIZONS_ENDPOINT = 'https://ssd.jpl.nasa.gov/api/horizons.api';
const AU_KM = 149597870.7;
const C_KM_S = 299792.458;
const SEC_PER_YEAR = 365.25 * 86400;

// Kept in sync by hand with DATA_CLASSIFICATION in js/astronomy.js — both
// sides of the pipeline (this ingestion script and the browser frontend)
// must agree on the same four-way vocabulary for tagging data provenance.
type DataClassification = 'official' | 'calculated' | 'estimated' | 'historical';
const DATA_CLASSIFICATION = {
  OFFICIAL: 'official',
  CALCULATED: 'calculated',
  ESTIMATED: 'estimated',
  HISTORICAL: 'historical'
} satisfies Record<string, DataClassification>;

interface SpacecraftTarget {
  id: 'voyager1' | 'voyager2';
  horizonsCommand: '-31' | '-32';
  jsonFileName: string;
}

const TARGETS: SpacecraftTarget[] = [
  { id: 'voyager1', horizonsCommand: '-31', jsonFileName: 'voyager1.json' },
  { id: 'voyager2', horizonsCommand: '-32', jsonFileName: 'voyager2.json' }
];

// The kids edition (kid/) has no data/ of its own — it fetches this same
// directory directly (see data-repo-root on kid/**/index.html), so there
// is exactly one copy to write.
const DATA_DIR = resolve('data');

interface StateVector {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
}

interface DerivedState {
  distanceKm: number;
  distanceAU: number;
  speedKmS: number;
  radialKmS: number;
  radialAUyr: number;
}

function addDays(dateStr: string, days: number): string {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** fetch with a few retries — Horizons occasionally drops connections. */
async function fetchWithRetry(url: string, attempts = 3): Promise<Response> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fetch(url, { signal: AbortSignal.timeout(30_000) });
    } catch (err) {
      lastErr = err;
      if (i < attempts - 1) {
        await new Promise((resolvePromise) => setTimeout(resolvePromise, 2000 * (i + 1)));
      }
    }
  }
  throw lastErr;
}

async function queryVectors(
  command: string,
  center: string,
  date: string,
  refPlane: 'ECLIPTIC' | 'FRAME' = 'ECLIPTIC'
): Promise<StateVector> {
  const params = new URLSearchParams({
    format: 'text',
    COMMAND: `'${command}'`,
    OBJ_DATA: `'NO'`,
    MAKE_EPHEM: `'YES'`,
    EPHEM_TYPE: `'VECTORS'`,
    CENTER: `'${center}'`,
    REF_PLANE: `'${refPlane}'`,
    REF_SYSTEM: `'ICRF'`,
    VEC_CORR: `'NONE'`,
    OUT_UNITS: `'KM-S'`,
    START_TIME: `'${date}'`,
    STOP_TIME: `'${addDays(date, 1)}'`,
    STEP_SIZE: `'1d'`,
    VEC_TABLE: `'2'`
  });

  const url = `${HORIZONS_ENDPOINT}?${params.toString()}`;
  const res = await fetchWithRetry(url);
  if (!res.ok) {
    throw new Error(`Horizons HTTP ${res.status} for COMMAND=${command} CENTER=${center}`);
  }
  const text = await res.text();
  return parseVectorsBlock(text, command, center);
}

/**
 * Horizons' plain-text output wraps the data table between literal
 * `$$SOE` / `$$EOE` markers. Inside, each requested timestamp produces a
 * date line followed by an "X = ... Y = ... Z = ..." line and a
 * "VX= ... VY= ... VZ= ..." line. We only asked for one real instant
 * (START_TIME), so we take the first entry and ignore the STOP_TIME echo.
 */
function parseVectorsBlock(text: string, command: string, center: string): StateVector {
  const soe = text.match(/\$\$SOE([\s\S]*?)\$\$EOE/);
  if (!soe) {
    throw new Error(
      `Horizons response for COMMAND=${command} CENTER=${center} has no $$SOE/$$EOE block ` +
      `(API output format may have changed). First 300 chars: ${text.slice(0, 300)}`
    );
  }
  const block = soe[1];
  const m = block.match(
    /X\s*=\s*([-+0-9.Ee]+)\s*Y\s*=\s*([-+0-9.Ee]+)\s*Z\s*=\s*([-+0-9.Ee]+)[\s\S]*?VX\s*=\s*([-+0-9.Ee]+)\s*VY\s*=\s*([-+0-9.Ee]+)\s*VZ\s*=\s*([-+0-9.Ee]+)/
  );
  if (!m) {
    throw new Error(
      `Could not parse X/Y/Z/VX/VY/VZ out of Horizons vectors block for COMMAND=${command} CENTER=${center}. ` +
      `Block was: ${block.slice(0, 300)}`
    );
  }
  const [x, y, z, vx, vy, vz] = m.slice(1).map(Number);
  if ([x, y, z, vx, vy, vz].some((n) => !Number.isFinite(n))) {
    throw new Error(`Parsed non-finite vector component for COMMAND=${command} CENTER=${center}`);
  }
  return { x, y, z, vx, vy, vz };
}

function derive(v: StateVector): DerivedState {
  const distanceKm = Math.sqrt(v.x ** 2 + v.y ** 2 + v.z ** 2);
  const speedKmS = Math.sqrt(v.vx ** 2 + v.vy ** 2 + v.vz ** 2);
  const radialKmS = (v.x * v.vx + v.y * v.vy + v.z * v.vz) / distanceKm;
  const radialAUyr = (radialKmS * SEC_PER_YEAR) / AU_KM;
  return { distanceKm, distanceAU: distanceKm / AU_KM, speedKmS, radialKmS, radialAUyr };
}

interface FetchedSpacecraft {
  target: SpacecraftTarget;
  earth: DerivedState;
  sun: DerivedState;
  earthVec: StateVector;
}

/**
 * Sanity checks (per project requirements): reject anything that looks
 * like a parsing/unit mistake rather than real physics, and NEVER let a
 * bad fetch overwrite good existing data.
 *   - distances must be positive, finite, and in a plausible range for
 *     an interstellar spacecraft (60–400 AU — generous on both sides so
 *     this script keeps working for years without being re-tuned).
 *   - heliocentric speed must be in a plausible range for Voyager
 *     (5–30 km/s — real values are ~15–17 km/s; wide margin on purpose).
 *   - distance from the Sun must not have DECREASED since the last
 *     stored baseline (both spacecraft are on a one-way hyperbolic
 *     escape trajectory) beyond a tiny floating-point tolerance.
 *   - the day-over-day change must roughly match the previously stored
 *     escape rate — catches unit errors (e.g. km vs AU) that would
 *     otherwise still "look" like a plausible standalone number.
 */
function sanityCheck(
  id: string,
  fresh: FetchedSpacecraft,
  previousBaselineAU: number,
  previousEscapeRateAUyr: number,
  elapsedDays: number
): void {
  const { earth, sun } = fresh;
  for (const [label, s] of [['earth', earth], ['sun', sun]] as const) {
    if (!Number.isFinite(s.distanceAU) || s.distanceAU <= 0) {
      throw new Error(`[${id}] non-positive/non-finite distance from ${label}: ${s.distanceAU}`);
    }
    if (s.distanceAU < 60 || s.distanceAU > 400) {
      throw new Error(`[${id}] distance from ${label} (${s.distanceAU.toFixed(1)} AU) is outside the plausible 60-400 AU range`);
    }
  }
  if (sun.speedKmS < 5 || sun.speedKmS > 30) {
    throw new Error(`[${id}] heliocentric speed (${sun.speedKmS.toFixed(2)} km/s) is outside the plausible 5-30 km/s range`);
  }
  const floorTolerance = 0.02; // AU — absorbs same-day re-runs / tiny numerical noise
  if (sun.distanceAU < previousBaselineAU - floorTolerance) {
    throw new Error(
      `[${id}] new heliocentric distance (${sun.distanceAU.toFixed(3)} AU) is LESS than the previous baseline ` +
      `(${previousBaselineAU.toFixed(3)} AU) — Voyager cannot move closer to the Sun on its escape trajectory`
    );
  }
  const expectedChangeAU = previousEscapeRateAUyr * (Math.max(elapsedDays, 0) / 365.25);
  const actualChangeAU = sun.distanceAU - previousBaselineAU;
  const toleranceAU = Math.max(expectedChangeAU * 5, 0.05);
  if (Math.abs(actualChangeAU - expectedChangeAU) > toleranceAU) {
    throw new Error(
      `[${id}] day-over-day distance change (${actualChangeAU.toFixed(4)} AU over ${elapsedDays.toFixed(1)} days) ` +
      `is wildly out of line with the expected ~${expectedChangeAU.toFixed(4)} AU from the stored escape rate ` +
      `— refusing to write (possible unit/parsing bug)`
    );
  }
}

function loadJson(dir: string, fileName: string): any {
  return JSON.parse(readFileSync(resolve(dir, fileName), 'utf8'));
}

interface BaselineFields {
  date: string;
  distanceFromEarthKm: number;
  distanceFromEarthAU: number;
  distanceFromSunAU: number;
  signalDelayOneWayHours: number;
  source: string;
  sourceUrl: string;
  note_en: string;
  note_zh: string;
  note_es: string;
  note_ja: string;
}

function renderBaselineBlock(b: BaselineFields): string {
  return [
    '  "baseline": {',
    `    "date": "${b.date}",`,
    `    "distanceFromEarthKm": ${b.distanceFromEarthKm},`,
    `    "distanceFromEarthAU": ${b.distanceFromEarthAU},`,
    `    "distanceFromSunAU": ${b.distanceFromSunAU},`,
    `    "signalDelayOneWayHours": ${b.signalDelayOneWayHours},`,
    `    "source": "${b.source}",`,
    `    "sourceUrl": "${b.sourceUrl}",`,
    `    "note_en": "${b.note_en}",`,
    `    "note_zh": "${b.note_zh}",`,
    `    "note_es": "${b.note_es}",`,
    `    "note_ja": "${b.note_ja}"`,
    '  },'
  ].join('\n');
}

/**
 * Rewrites only the `escapeRateAUyr` / `speedKmS` scalar lines and the
 * whole `baseline` object in place, byte-for-byte preserving every other
 * line in the file (name/launch/instruments/etc.) — a JSON.parse +
 * JSON.stringify round-trip would "work" but reformats the entire file
 * (JSON.stringify has no memory of the original whitespace), producing a
 * huge, noisy diff for what is conceptually a 3-field update.
 */
function updateDataFile(dir: string, fileName: string, escapeRateAUyr: number, speedKmS: number, baseline: BaselineFields, sky: SkyPosition): void {
  const filePath = resolve(dir, fileName);
  const original = readFileSync(filePath, 'utf8');

  let updated = original
    .replace(/"escapeRateAUyr":\s*-?[\d.]+,/, `"escapeRateAUyr": ${escapeRateAUyr},`)
    .replace(/"speedKmS":\s*-?[\d.]+,/, `"speedKmS": ${speedKmS},`);

  const baselineBlockRegex = /  "baseline": \{[\s\S]*?\n  \},/;
  if (!baselineBlockRegex.test(updated)) {
    throw new Error(`Could not locate a "baseline": { ... }, block to replace in ${filePath}`);
  }
  updated = updated.replace(baselineBlockRegex, renderBaselineBlock(baseline));

  const skyBlockRegex = /  "skyPosition": \{[\s\S]*?\n  \},/;
  if (skyBlockRegex.test(updated)) {
    updated = updated.replace(skyBlockRegex, renderSkyPositionBlock(sky));
  } else {
    updated = updated.replace(
      renderBaselineBlock(baseline),
      renderBaselineBlock(baseline) + '\n' + renderSkyPositionBlock(sky)
    );
  }

  writeFileSync(filePath, updated, 'utf8');
}

async function fetchSpacecraft(target: SpacecraftTarget, date: string): Promise<FetchedSpacecraft> {
  // Earth-centered vector in the ICRF equatorial frame (REF_PLANE=FRAME)
  // so RA/Dec fall out directly; magnitudes are frame-independent, so the
  // baseline distance/speed are unaffected. Sun vector stays ecliptic.
  const [earthVec, sunVec] = await Promise.all([
    queryVectors(target.horizonsCommand, '500@399', date, 'FRAME'),
    queryVectors(target.horizonsCommand, '500@10', date)
  ]);
  return { target, earth: derive(earthVec), sun: derive(sunVec), earthVec };
}

/* ---------- Sky position (RA/Dec, constellation, ecliptic coords) ---- */

interface SkyPosition {
  date: string;
  raDeg: number;
  decDeg: number;
  constellation: string | null;
  eclipticLonDeg: number;
  eclipticLatDeg: number;
  radialVelocityEarthKmS: number;
  speedEarthKmS: number;
  speedSunKmS: number;
  source: string;
  sourceUrl: string;
}

const OBLIQUITY_DEG = 23.4392911; // J2000 mean obliquity

function computeSkyPosition(
  date: string,
  earthVec: StateVector,
  earth: DerivedState,
  sun: DerivedState,
  constellation: string | null
): SkyPosition {
  const r = Math.sqrt(earthVec.x ** 2 + earthVec.y ** 2 + earthVec.z ** 2);
  const raDeg = ((Math.atan2(earthVec.y, earthVec.x) * 180) / Math.PI + 360) % 360;
  const decDeg = (Math.asin(earthVec.z / r) * 180) / Math.PI;
  // Rotate equatorial (ICRF) to ecliptic coordinates about the x-axis.
  const eps = (OBLIQUITY_DEG * Math.PI) / 180;
  const yEcl = Math.cos(eps) * earthVec.y + Math.sin(eps) * earthVec.z;
  const zEcl = -Math.sin(eps) * earthVec.y + Math.cos(eps) * earthVec.z;
  const eclipticLonDeg = ((Math.atan2(yEcl, earthVec.x) * 180) / Math.PI + 360) % 360;
  const eclipticLatDeg = (Math.asin(zEcl / r) * 180) / Math.PI;
  const round = (n: number, dp: number) => Number(n.toFixed(dp));
  return {
    date,
    raDeg: round(raDeg, 3),
    decDeg: round(decDeg, 3),
    constellation,
    eclipticLonDeg: round(eclipticLonDeg, 3),
    eclipticLatDeg: round(eclipticLatDeg, 3),
    radialVelocityEarthKmS: round(earth.radialKmS, 3),
    speedEarthKmS: round(earth.speedKmS, 3),
    speedSunKmS: round(sun.speedKmS, 3),
    source: 'NASA JPL Horizons API',
    sourceUrl: 'https://ssd.jpl.nasa.gov/horizons/'
  };
}

/**
 * Constellation (IAU abbreviation, e.g. "Oph") from Horizons OBSERVER
 * quantity 29, geocentric. Best-effort: returns null on any failure so a
 * constellation lookup problem never blocks the baseline update; the
 * caller then keeps the previously stored value.
 */
async function queryConstellation(command: string, date: string): Promise<string | null> {
  try {
    const params = new URLSearchParams({
      format: 'text',
      COMMAND: `'${command}'`,
      OBJ_DATA: `'NO'`,
      MAKE_EPHEM: `'YES'`,
      EPHEM_TYPE: `'OBSERVER'`,
      CENTER: `'500@399'`,
      START_TIME: `'${date}'`,
      STOP_TIME: `'${addDays(date, 1)}'`,
      STEP_SIZE: `'1d'`,
      QUANTITIES: `'29'`,
      CSV_FORMAT: `'YES'`
    });
    const res = await fetchWithRetry(`${HORIZONS_ENDPOINT}?${params.toString()}`);
    if (!res.ok) return null;
    const text = await res.text();
    const soe = text.match(/\$\$SOE([\s\S]*?)\$\$EOE/);
    if (!soe) return null;
    const months = new Set(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']);
    const tokens = soe[1].match(/\b[A-Z][a-z]{2}\b/g) ?? [];
    const codes = tokens.filter((tok) => !months.has(tok));
    return codes.length ? codes[codes.length - 1] : null;
  } catch {
    return null;
  }
}

function renderSkyPositionBlock(sky: SkyPosition): string {
  return [
    '  "skyPosition": {',
    `    "date": "${sky.date}",`,
    `    "raDeg": ${sky.raDeg},`,
    `    "decDeg": ${sky.decDeg},`,
    `    "constellation": ${sky.constellation ? `"${sky.constellation}"` : 'null'},`,
    `    "eclipticLonDeg": ${sky.eclipticLonDeg},`,
    `    "eclipticLatDeg": ${sky.eclipticLatDeg},`,
    `    "radialVelocityEarthKmS": ${sky.radialVelocityEarthKmS},`,
    `    "speedEarthKmS": ${sky.speedEarthKmS},`,
    `    "speedSunKmS": ${sky.speedSunKmS},`,
    `    "source": "${sky.source}",`,
    `    "sourceUrl": "${sky.sourceUrl}"`,
    '  },'
  ].join('\n');
}

/* ---------- Five escaping spacecraft (data/escaping.json) ------------ */

interface EscapingTarget {
  id: string;
  horizonsCommand: string;
  name: { en: string; zh: string; es: string; ja: string };
  status: 'active' | 'lost';
  lastContactYear: number | null;
}

const ESCAPING_TARGETS: EscapingTarget[] = [
  { id: 'voyager1', horizonsCommand: '-31', status: 'active', lastContactYear: null,
    name: { en: 'Voyager 1', zh: '航海家1號', es: 'Voyager 1', ja: 'ボイジャー1号' } },
  { id: 'voyager2', horizonsCommand: '-32', status: 'active', lastContactYear: null,
    name: { en: 'Voyager 2', zh: '航海家2號', es: 'Voyager 2', ja: 'ボイジャー2号' } },
  { id: 'pioneer10', horizonsCommand: '-23', status: 'lost', lastContactYear: 2003,
    name: { en: 'Pioneer 10', zh: '先鋒10號', es: 'Pioneer 10', ja: 'パイオニア10号' } },
  { id: 'pioneer11', horizonsCommand: '-24', status: 'lost', lastContactYear: 1995,
    name: { en: 'Pioneer 11', zh: '先鋒11號', es: 'Pioneer 11', ja: 'パイオニア11号' } },
  { id: 'newhorizons', horizonsCommand: '-98', status: 'active', lastContactYear: null,
    name: { en: 'New Horizons', zh: '新視野號', es: 'New Horizons', ja: 'ニューホライズンズ' } }
];

/**
 * Refresh data/escaping.json for all five solar-system escapees.
 * Voyager rows reuse the already-fetched vectors. Best-effort: on any
 * failure the previous file is kept and a warning is logged, so the
 * baseline update (the primary job) still succeeds.
 */
async function updateEscapingFile(date: string, voyagers: FetchedSpacecraft[]): Promise<void> {
  try {
    const rows = [];
    for (const target of ESCAPING_TARGETS) {
      const known = voyagers.find((v) => v.target.id === target.id);
      let earth: DerivedState;
      let sun: DerivedState;
      if (known) {
        earth = known.earth;
        sun = known.sun;
      } else {
        const [earthVec, sunVec] = await Promise.all([
          queryVectors(target.horizonsCommand, '500@399', date),
          queryVectors(target.horizonsCommand, '500@10', date)
        ]);
        earth = derive(earthVec);
        sun = derive(sunVec);
      }
      if (!(sun.distanceAU > 30 && sun.distanceAU < 250) || !(sun.speedKmS > 5 && sun.speedKmS < 30)) {
        throw new Error(
          `[${target.id}] implausible escaping-spacecraft state: ` +
          `${sun.distanceAU.toFixed(1)} AU from Sun at ${sun.speedKmS.toFixed(2)} km/s`
        );
      }
      rows.push({
        id: target.id,
        name: target.name,
        horizonsCommand: target.horizonsCommand,
        distanceFromSunAU: Number(sun.distanceAU.toFixed(3)),
        distanceFromEarthAU: Number(earth.distanceAU.toFixed(3)),
        oneWaySignalHours: Number((earth.distanceKm / C_KM_S / 3600).toFixed(2)),
        escapeRateAUyr: Number(sun.radialAUyr.toFixed(3)),
        status: target.status,
        lastContactYear: target.lastContactYear
      });
      console.log(`  ✓ escaping ${target.id}: ${sun.distanceAU.toFixed(1)} AU from Sun (${target.status})`);
    }
    rows.sort((a, b) => b.distanceFromSunAU - a.distanceFromSunAU);
    const payload = {
      date,
      source: 'NASA JPL Horizons API',
      sourceUrl: 'https://ssd.jpl.nasa.gov/horizons/',
      note_en: 'Geometric state vectors from JPL Horizons. Pioneer 10/11 positions are projections along their escape trajectories; no signal has been received from them since the last-contact year shown.',
      note_zh: '取自 JPL Horizons 之幾何狀態向量。先鋒10/11號位置為沿逃逸軌道的推算值；自所示失聯年份起未再收到其訊號。',
      note_es: 'Vectores de estado geométricos de JPL Horizons. Las posiciones de Pioneer 10/11 son proyecciones a lo largo de sus trayectorias de escape; no se recibe señal de ellas desde el año de último contacto indicado.',
      note_ja: 'JPL Horizonsによる幾何学的状態ベクトル。パイオニア10/11号の位置は脱出軌道に沿った推算であり、表示された音信途絶年以降、信号は受信されていない。',
      spacecraft: rows
    };
    writeFileSync(resolve(DATA_DIR, 'escaping.json'), JSON.stringify(payload, null, 2) + '\n', 'utf8');
  } catch (err) {
    console.warn('Escaping-spacecraft update failed — keeping previous data/escaping.json.');
    console.warn(err instanceof Error ? err.message : err);
  }
}

function buildBaselineNote(date: string, command: string) {
  return {
    note_en: `Geometric state vector from JPL Horizons (no light-time correction), target ${command}, epoch ${date} 00:00 TDB.`,
    note_zh: `取自 NASA JPL Horizons 之幾何狀態向量（未做光行時間修正），目標代號 ${command}，時間點為 ${date} 00:00 TDB。`,
    note_es: `Vector de estado geométrico de JPL Horizons (sin corrección por tiempo de luz), objetivo ${command}, época ${date} 00:00 TDB.`,
    note_ja: `JPL Horizonsによる幾何学的状態ベクトル（光行時間補正なし）、ターゲット ${command}、時刻 ${date} 00:00 TDB。`
  };
}

async function main(): Promise<void> {
  const dateArg = process.argv.find((a) => a.startsWith('--date='));
  const date = dateArg ? dateArg.split('=')[1] : new Date().toISOString().slice(0, 10);

  console.log(`Fetching JPL Horizons vectors for epoch ${date} 00:00 TDB…`);

  const results: FetchedSpacecraft[] = [];
  for (const target of TARGETS) {
    const primaryDir = 'data';
    const existing = loadJson(primaryDir, target.jsonFileName);
    const previousBaselineAU: number = existing.baseline.distanceFromSunAU;
    const previousEscapeRateAUyr: number = existing.escapeRateAUyr;
    const previousDate: string = existing.baseline.date;
    const elapsedDays = (new Date(date + 'T00:00:00Z').getTime() - new Date(previousDate + 'T00:00:00Z').getTime()) / 86_400_000;

    const fresh = await fetchSpacecraft(target, date);
    sanityCheck(target.id, fresh, previousBaselineAU, previousEscapeRateAUyr, elapsedDays);
    const constellation =
      (await queryConstellation(target.horizonsCommand, date)) ??
      existing.skyPosition?.constellation ??
      null;
    (fresh as FetchedSpacecraft & { sky: SkyPosition }).sky = computeSkyPosition(
      date, fresh.earthVec, fresh.earth, fresh.sun, constellation
    );
    results.push(fresh);
    console.log(
      `  ✓ ${target.id}: ${fresh.earth.distanceAU.toFixed(3)} AU from Earth, ` +
      `${fresh.sun.distanceAU.toFixed(3)} AU from Sun, ${fresh.sun.speedKmS.toFixed(3)} km/s heliocentric`
    );
  }

  // All fetches + sanity checks passed — now (and only now) write files.
  for (const result of results) {
    const { target, earth, sun } = result;
    const sky = (result as FetchedSpacecraft & { sky: SkyPosition }).sky;
    const baseline: BaselineFields = {
      date,
      distanceFromEarthKm: Math.round(earth.distanceKm),
      distanceFromEarthAU: Number(earth.distanceAU.toFixed(3)),
      distanceFromSunAU: Number(sun.distanceAU.toFixed(3)),
      signalDelayOneWayHours: Number((earth.distanceKm / C_KM_S / 3600).toFixed(2)),
      source: 'NASA JPL Horizons API',
      sourceUrl: 'https://ssd.jpl.nasa.gov/horizons/',
      ...buildBaselineNote(date, target.horizonsCommand)
    };
    updateDataFile(DATA_DIR, target.jsonFileName, Number(sun.radialAUyr.toFixed(3)), Number(sun.speedKmS.toFixed(1)), baseline, sky);
  }

  await updateEscapingFile(date, results);

  console.log(`Done. Updated baseline (${DATA_CLASSIFICATION.OFFICIAL}) for ${date} in: ${DATA_DIR}`);
}

main().catch((err) => {
  console.error('Horizons fetch failed — leaving existing data/*.json untouched.');
  console.error(err instanceof Error ? (err.stack ?? err.message) : err);
  process.exitCode = 1;
});
