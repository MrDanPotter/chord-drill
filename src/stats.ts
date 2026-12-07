// Progress, kept on the BUSY Bar in localStorage. docs/MODEL.md explains the model in full: why it is built this
// way, worked examples, what follows from it, and how to check a change with tools/simulate-model.mjs.
//
// The model. Each chord has a recognition time T: the round length at which you get it right half the time.
// The chance of getting it right in a round of length L follows an S-curve in log time:
//
//     P(right | L) = 1 / (1 + exp(-(ln L - ln T) / SPREAD))
//
// ln T is not one number per chord but a sum of parts that chords share:
//
//     ln T = you + quality + key + position + chord
//
// "you" is your overall level, "quality" how much harder (or easier) that kind of chord is for you (m7b5, maj),
// "key" the same for its root note, "position" for root position or an inversion, and "chord" a correction for
// that chord alone. After each result every part moves by how surprising the result was (the Elo update), each
// by its own step, which shrinks as that part collects tries. So ten minor chords teach the model about every
// minor chord, and a chord never played starts from what its parts already say.
//
// The parts start from a musical ordering of difficulty (START_* below), so the first chords are already roughly
// placed: C major easiest, keys with many black keys harder, dim7 and m7b5 hardest, inversions harder than root
// position.
//
// Every localStorage.setItem rewrites the app's whole store to flash, so results are gathered in memory and
// written by save(), which the app calls about once a minute while playing and when it pauses or leaves.

import type { Chord } from "./chords";

const SPREAD = 0.35;

/** You, to begin with: C major in root position takes 2 s. */
const START_YOU = Math.log(2);

/** How much longer each quality takes than major, to begin with, in ln seconds (0.4 is about half as long again). */
const START_QUALITY: Record<string, number> = {
  maj: 0, m: 0.1, dim: 0.4, "+": 0.45, "7": 0.35, maj7: 0.4, m7: 0.4, m7b5: 0.65, dim7: 0.6,
};

/** The same for each root note, by pitch class from C: the keys with more black keys take longer. */
const START_KEY = [0, 0.3, 0.1, 0.2, 0.15, 0.05, 0.3, 0.05, 0.25, 0.1, 0.15, 0.25];

/** The same for root position, first inversion and second inversion. */
const START_POSITION = [0, 0.25, 0.3];

/**
 * Each part's step: the first number is its step at its first try, which shrinks by the square root of the tries
 * down to the second. The shared parts settle low, so one chord does not shake its whole family; the chord's own
 * part keeps the largest floor, so a chord still answers to its own results.
 */
const STEP = {
  you: [0.3, 0.025],
  quality: [0.2, 0.025],
  key: [0.15, 0.015],
  position: [0.15, 0.015],
  chord: [0.3, 0.06],
} as const;

const MIN_LN_T = Math.log(0.2);
const MAX_LN_T = Math.log(30);

/** A part: its value in ln seconds, in thousandths, and how many results have moved it. */
type Part = [number, number];

/** One chord: times right, times tried, its own correction in thousandths of ln seconds. */
type Entry = [number, number, number];

/** One day: chords right, chords tried, seconds practiced, and each set's typical ln T (thousandths) that day. */
type Day = { d: string; h: number; t: number; s: number; r: (number | null)[] };

type Store = {
  you: Part;
  quality: Record<string, Part>;
  key: Part[];
  position: Part[];
  chords: Record<string, Entry>;
  days: Day[];
  streak: number;
  last: string;
};

const KEY = "progress.v3";
const DAYS_KEPT = 14;
const DAY_MS = 86_400_000;

const milli = (x: number) => Math.round(x * 1000);

function fresh(): Store {
  const quality: Record<string, Part> = {};
  for (const q in START_QUALITY) quality[q] = [milli(START_QUALITY[q]), 0];
  return {
    you: [milli(START_YOU), 0],
    quality,
    key: START_KEY.map((v): Part => [milli(v), 0]),
    position: START_POSITION.map((v): Part => [milli(v), 0]),
    chords: {},
    days: [],
    streak: 0,
    last: "",
  };
}

function load(): Store {
  const empty = fresh();
  try {
    const raw = localStorage.getItem(KEY);
    if (raw === null) return empty;
    const s = JSON.parse(raw) as Store;
    return { ...empty, ...s, quality: { ...empty.quality, ...s.quality } };
  } catch {
    return empty;
  }
}

const store = load();
let dirty = false;

export function save(): void {
  if (!dirty) return;
  localStorage.setItem(KEY, JSON.stringify(store));
  dirty = false;
}

function dayKey(t: number): string {
  const d = new Date(t);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

/** Today's line, made when the day is first used. Also counts the streak of days practiced in a row. */
function today(): Day {
  const now = Date.now();
  const key = dayKey(now);
  let day = store.days[store.days.length - 1];
  if (day === undefined || day.d !== key) {
    day = { d: key, h: 0, t: 0, s: 0, r: [] };
    store.days.push(day);
    if (store.days.length > DAYS_KEPT) store.days.shift();
  }
  if (store.last !== key) {
    store.streak = store.last === dayKey(now - DAY_MS) ? store.streak + 1 : 1;
    store.last = key;
  }
  return day;
}

export function addPractice(ms: number): void {
  today().s += ms / 1000;
  dirty = true;
}

/** The parts a chord is made of, in the order of the sum. */
function partsOf(c: Chord): Part[] {
  const q = store.quality[c.quality] ?? (store.quality[c.quality] = [milli(0.4), 0]);
  return [store.you, q, store.key[c.rootPc], store.position[Math.min(c.position, 2)]];
}

/** A chord's ln T: the sum of its parts and its own correction, kept between 0.2 s and 30 s. */
function lnT(c: Chord): number {
  let sum = (store.chords[c.name]?.[2] ?? 0) / 1000;
  for (const p of partsOf(c)) sum += p[0] / 1000;
  return Math.min(MAX_LN_T, Math.max(MIN_LN_T, sum));
}

/** A chord's recognition time in seconds. */
export function seconds(c: Chord): number {
  return Math.exp(lnT(c));
}

/** The model's chance of getting a chord right in a round of `roundSeconds`. */
export function chanceRight(c: Chord, roundSeconds: number): number {
  return 1 / (1 + Math.exp(-(Math.log(roundSeconds) - lnT(c)) / SPREAD));
}

const stepOf = ([first, floor]: readonly [number, number], tries: number) => Math.max(floor, first / Math.sqrt(tries + 1));

/** Records one chord, seen for `roundSeconds` before its keys showed: every part moves by the surprise. */
export function record(c: Chord, hit: boolean, roundSeconds: number): void {
  const surprise = (hit ? 1 : 0) - chanceRight(c, roundSeconds);
  const [you, quality, key, position] = partsOf(c);
  const shared: [Part, readonly [number, number]][] = [
    [you, STEP.you],
    [quality, STEP.quality],
    [key, STEP.key],
    [position, STEP.position],
  ];
  for (const [part, step] of shared) {
    part[0] -= milli(stepOf(step, part[1]) * surprise);
    part[1] += 1;
  }
  const e: Entry = store.chords[c.name] ?? [0, 0, 0];
  e[2] -= milli(stepOf(STEP.chord, e[1]) * surprise);
  e[0] += hit ? 1 : 0;
  e[1] += 1;
  store.chords[c.name] = e;
  const day = today();
  day.t += 1;
  if (hit) day.h += 1;
  dirty = true;
}

/**
 * How often a chord should come up at the current round length, compared with the others in its set. Most of the
 * weight goes to chords you would get about 70 % of the time, where practice teaches most: hard enough to stretch
 * you, easy enough to get often. Chords far harder or far easier still come up, less often; chords with few tries
 * get a little more, so the model learns about them.
 */
export function weight(c: Chord, roundSeconds: number): number {
  const p = chanceRight(c, roundSeconds);
  const zone = Math.exp(-(((p - 0.7) / 0.25) ** 2));
  const tries = store.chords[c.name]?.[1] ?? 0;
  return 0.1 + 6 * zone + 0.3 * (1 - p) + 0.5 / (tries + 1);
}

/** Whether any chord of these has been tried: until then the model has only its starting guesses to show. */
export function anyTried(chords: Chord[]): boolean {
  for (const c of chords) if (store.chords[c.name] !== undefined) return true;
  return false;
}

/** The typical recognition time, in seconds, of these chords: the geometric mean, so one slow chord does not swamp it. */
export function typicalSeconds(chords: Chord[]): number {
  let sum = 0;
  for (const c of chords) sum += lnT(c);
  return Math.exp(sum / chords.length);
}

/** Notes today's typical recognition time for a set, for the week chart. */
export function snapshot(set: number, chords: Chord[]): void {
  const day = today();
  while (day.r.length <= set) day.r.push(null);
  day.r[set] = milli(Math.log(typicalSeconds(chords)));
  dirty = true;
}

export type Today = { right: number; tried: number; minutes: number; streak: number };

export function todayTotals(): Today {
  const now = Date.now();
  const last = store.days[store.days.length - 1];
  const isToday = last !== undefined && last.d === dayKey(now);
  const live = store.last === dayKey(now) || store.last === dayKey(now - DAY_MS);
  return {
    right: isToday ? last.h : 0,
    tried: isToday ? last.t : 0,
    minutes: isToday ? Math.floor(last.s / 60) : 0,
    streak: live ? store.streak : 0,
  };
}

/** A set's typical recognition time on each of the last seven days, oldest first, in seconds; null if not drilled. */
export function lastWeek(set: number): (number | null)[] {
  return history(set, 7);
}

const KEY_NAMES = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
const POSITION_NAMES = ["root pos", "1st inv", "2nd inv"];

/**
 * What is slowest for you among these chords: the quality, key or position (whichever group of chords sharing one
 * takes longest on average), once that group has eight tries. "m7b5", "F#" or "2nd inv".
 */
export function slowest(chords: Chord[]): { what: string; seconds: number } | null {
  const groups: Record<string, [number, number, number]> = {}; // sum of ln T, chords, tries
  const add = (label: string, c: Chord) => {
    const g = groups[label] ?? [0, 0, 0];
    g[0] += lnT(c);
    g[1] += 1;
    g[2] += store.chords[c.name]?.[1] ?? 0;
    groups[label] = g;
  };
  const positions = new Set(chords.map((c) => c.position)).size > 1;
  for (const c of chords) {
    add(c.quality, c);
    add(KEY_NAMES[c.rootPc], c);
    if (positions) add(POSITION_NAMES[c.position], c);
  }
  let worst: { what: string; seconds: number } | null = null;
  for (const what in groups) {
    const [sum, n, tries] = groups[what];
    if (tries < 8) continue;
    const s = Math.exp(sum / n);
    if (worst === null || s > worst.seconds) worst = { what, seconds: s };
  }
  return worst;
}

// ---------- for the stats pages ----------

/** One group of chords on a stats page: its label, expected share right now, typical time, and tries. */
export type Group = { label: string; chance: number; seconds: number; tries: number };

function group(label: string, chords: Chord[], roundSeconds: number): Group {
  let chance = 0;
  let ln = 0;
  let tries = 0;
  for (const c of chords) {
    chance += chanceRight(c, roundSeconds);
    ln += lnT(c);
    tries += store.chords[c.name]?.[1] ?? 0;
  }
  return { label, chance: chance / chords.length, seconds: Math.exp(ln / chords.length), tries };
}

/** The set's chord qualities, easiest first by the starting order, then its positions if it has more than one. */
export function typeGroups(chords: Chord[], roundSeconds: number): Group[] {
  const out: Group[] = [];
  for (const q in START_QUALITY) {
    const of = chords.filter((c) => c.quality === q);
    if (of.length > 0) out.push(group(q, of, roundSeconds));
  }
  if (new Set(chords.map((c) => c.position)).size > 1) {
    for (let p = 0; p < 3; p++) {
      const of = chords.filter((c) => c.position === p);
      if (of.length > 0) out.push(group(POSITION_NAMES[p], of, roundSeconds));
    }
  }
  return out;
}

/** The set's chords by root note, C to B. */
export function keyGroups(chords: Chord[], roundSeconds: number): Group[] {
  const out: Group[] = [];
  for (let k = 0; k < 12; k++) {
    const of = chords.filter((c) => c.rootPc === k);
    if (of.length > 0) out.push(group(KEY_NAMES[k], of, roundSeconds));
  }
  return out;
}

/** A set's typical recognition time on each of the last `days` days, oldest first, in seconds; null if not drilled. */
export function history(set: number, days: number): (number | null)[] {
  const byDay: Record<string, Day> = {};
  for (const d of store.days) byDay[d.d] = d;
  const now = Date.now();
  const out: (number | null)[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const v = byDay[dayKey(now - i * DAY_MS)]?.r?.[set];
    out.push(v === undefined || v === null ? null : Math.exp(v / 1000));
  }
  return out;
}

/** The model's chance of a right answer in a round of `roundSeconds` for a recognition time of `seconds`. */
export function chanceAt(seconds: number, roundSeconds: number): number {
  return 1 / (1 + Math.exp(-(Math.log(roundSeconds) - Math.log(seconds)) / SPREAD));
}
