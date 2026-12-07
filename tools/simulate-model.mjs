// Checks the progress model (src/stats.ts) against simulated players, away from the BUSY Bar.
//
// Each player has a true recognition time for every chord, built the way real difficulty might be: their own
// level, plus a cost for each quality, key and position that is NOT the same as the model's starting guesses
// (this player finds m7 easy and E major awkward), plus a little noise per chord. They answer at random by the
// S-curve the app assumes.
//
// It reports two things:
//  1. Calibration: how far the model's times are from the truth after 25, 50, 100, 200 and 400 chords, for the
//     app's model and for the earlier model that learned each chord alone from a 3 s start. Picks are uniform
//     here, so the two see the same kind of practice.
//  2. Picking: with the app's own weights, how many picks land where the player gets 50 to 90 % right, against
//     uniform picking.
//
// docs/MODEL.md quotes its results; re-run it after changing a constant in src/stats.ts.
//
// Run from the project folder:  node tools/simulate-model.mjs   (add --picking for part 2 only)
// Node runs the TypeScript sources directly; results vary a little from run to run, being random.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const chordsUrl = pathToFileURL(join(root, "src", "chords.ts")).href;
const statsSource = readFileSync(join(root, "src", "stats.ts"), "utf8");
mkdirSync(join(root, ".scratch"), { recursive: true });

// A fresh copy of the model for each run: each import of a new file starts with empty progress. (The app's
// stats.ts imports only a type from ./chords, which Node drops, so the copy runs as it is.)
let copies = 0;
async function freshModel() {
  const mem = {};
  globalThis.localStorage = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => (mem[k] = v) };
  const file = join(root, ".scratch", `stats.sim.${copies++}.ts`);
  writeFileSync(file, statsSource);
  return import(pathToFileURL(file).href);
}

/** The earlier model: one number per chord, starting at 3 s, step 0.6 shrinking to 0.15. */
function perChordModel() {
  const t = {};
  const n = {};
  const p = (c, L) => 1 / (1 + Math.exp(-(Math.log(L) - (t[c.name] ?? Math.log(3))) / 0.35));
  return {
    seconds: (c) => Math.exp(t[c.name] ?? Math.log(3)),
    record: (c, hit, L) => {
      const k = n[c.name] ?? 0;
      t[c.name] = (t[c.name] ?? Math.log(3)) - Math.max(0.15, 0.6 / Math.sqrt(k + 1)) * ((hit ? 1 : 0) - p(c, L));
      n[c.name] = k + 1;
    },
  };
}

const { SETS, chordsIn, pick } = await import(chordsUrl);

// The simulated player's true costs, in ln seconds. Different from the model's starting guesses on purpose.
const TRUE_QUALITY = { maj: 0, m: 0.05, dim: 0.6, "+": 0.3, "7": 0.25, maj7: 0.5, m7: 0.15, m7b5: 0.8, dim7: 0.45 };
const TRUE_KEY = [0, 0.05, 0.1, 0.3, 0.35, 0.05, 0.25, 0.05, 0.4, 0.1, 0.2, 0.3];
const TRUE_POSITION = [0, 0.15, 0.45];

function player(level, seed) {
  let s = seed;
  const rand = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  const noise = {};
  const lnT = (c) => {
    if (noise[c.name] === undefined) noise[c.name] = (rand() + rand() + rand() - 1.5) * 0.3;
    return Math.log(level) + TRUE_QUALITY[c.quality] + TRUE_KEY[c.rootPc] + TRUE_POSITION[c.position] + noise[c.name];
  };
  const chance = (c, L) => 1 / (1 + Math.exp(-(Math.log(L) - lnT(c)) / 0.35));
  return { seconds: (c) => Math.exp(lnT(c)), chance, answers: (c, L) => Math.random() < chance(c, L) };
}

/** Typical error: the geometric mean of how far off each chord's time is, as a percentage. */
function error(model, truth, chords) {
  let sum = 0;
  for (const c of chords) sum += Math.abs(Math.log(model.seconds(c)) - Math.log(truth.seconds(c)));
  return Math.round((Math.exp(sum / chords.length) - 1) * 100);
}

async function calibration(set, level, L, runs) {
  const checkpoints = [25, 50, 100, 200, 400];
  const totals = { shared: checkpoints.map(() => 0), alone: checkpoints.map(() => 0) };
  const chords = chordsIn(set);
  for (let r = 0; r < runs; r++) {
    const truth = player(level, 1 + r);
    const shared = await freshModel();
    const alone = perChordModel();
    let done = 0;
    for (let i = 0; i < checkpoints.length; i++) {
      while (done < checkpoints[i]) {
        const c = chords[Math.floor(Math.random() * chords.length)];
        const hit = truth.answers(c, L);
        shared.record(c, hit, L);
        alone.record(c, hit, L);
        done++;
      }
      totals.shared[i] += error(shared, truth, chords);
      totals.alone[i] += error(alone, truth, chords);
    }
  }
  const row = (xs) => xs.map((x, i) => `${checkpoints[i]}: ${Math.round(x / runs)}%`).join("   ");
  console.log(`${SETS[set].name} (${chords.length} chords), a player ${level} s on C major, ${L} s rounds, ${runs} runs`);
  console.log(`  shared parts (the app):  ${row(totals.shared)}`);
  console.log(`  each chord alone:        ${row(totals.alone)}`);
}

async function picking(set, level, L, chordsPlayed) {
  const chords = chordsIn(set);
  const truth = player(level, 99);
  const model = await freshModel();
  let prev = null;
  let inZone = 0;
  let hits = 0;
  let uniformZone = 0;
  for (let i = 0; i < chordsPlayed; i++) {
    const c = pick(set, prev, (x) => model.weight(x, L));
    prev = c;
    const p = truth.chance(c, L);
    if (i >= 100 && p >= 0.5 && p <= 0.9) inZone++;
    const hit = Math.random() < p;
    if (i >= 100) hits += hit ? 1 : 0;
    model.record(c, hit, L);
    const u = truth.chance(chords[Math.floor(Math.random() * chords.length)], L);
    if (i >= 100 && u >= 0.5 && u <= 0.9) uniformZone++;
  }
  const n = chordsPlayed - 100;
  const pct = (x) => `${Math.round((100 * x) / n)}%`;
  console.log(`${SETS[set].name}, ${L} s rounds, chords 100 to ${chordsPlayed}: ${pct(inZone)} of picks in the 50-90 % zone (uniform picking: ${pct(uniformZone)}), ${pct(hits)} right`);
  const slow = model.slowest(chords);
  console.log(`  ready in ${model.typicalSeconds(chords).toFixed(2)} s (true ${Math.exp(chords.reduce((s, c) => s + Math.log(truth.seconds(c)), 0) / chords.length).toFixed(2)} s), slowest ${slow?.what} ${slow?.seconds.toFixed(2)} s`);
}

// --picking skips the calibration runs, which take the longest.
if (!process.argv.includes("--picking")) {
  console.log("1. Calibration: typical error in each chord's time after this many chords\n");
  await calibration(3, 1.2, 2.5, 20);
  await calibration(2, 1.2, 2.5, 20);
  await calibration(3, 2.5, 4.0, 20);
}
console.log("\n2. Picking\n");
await picking(3, 1.2, 1.6, 600);
await picking(2, 1.2, 1.8, 600);
