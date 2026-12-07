// The stats pages, on the front display, where you look while you play. Opened by holding OK.
//
//   1. Types: each chord quality in the set (and each position, in the Inversions set).
//   2. Keys: each root note, C to B.
//   3. Trend: the set's last 14 days.
//
// The front is 72x16, so a page is one line and a row of bars: the top line names the selected item in the
// readable font ("m7b5 62% 3.4s"), and the bottom six rows hold a small bar for every item of the page, so the
// whole spread shows at a glance. The wheel moves the selection; OK turns the page.
//
// Every bar is how often you would get those chords right at the round length you are using now: expected share
// right, not the raw share, because the raw share mixes easy long rounds with hard short ones and so cannot be
// compared from one session to the next. For the trend, each day's bar is the same thing worked out from that
// day's typical recognition time. So taller is always better; turning the tempo up shortens every bar, practice
// lengthens them at any tempo. The selected bar is colored by how well you do (green from 70 %, yellow from 40 %,
// orange below), the others gray, darker for items with fewer than 8 tries (still mostly the model's guesses).
//
// The page always draws the same fixed set of elements, unused ones blank, because an element's type cannot
// change once drawn. And it stays small (29 elements): a BUSY Bar app may hold at most 100 elements on its
// displays at once (measured on the emulator, 6 Dec 2026), and the drill's own screens use about 55.

import type { Chord } from "./chords";
import * as stats from "./stats";

type Element = Record<string, unknown> & { id: string };

export const PAGES = ["TYPES", "KEYS", "TREND"];

const SLOTS = 14; // bars: up to 6 types, 12 keys, 14 days
const MIN_TRIES = 8;

const WHITE = "#FFFFFFFF";
const GREEN = "#4DFF7AFF";
const YELLOW = "#FFD84DFF";
const ORANGE = "#FF8A00FF";
const BAR_GRAY = "#8A8A8AFF";
const BAR_DIM = "#4A4A4AFF";
const TRACK = "#FFFFFF18";
const HIDDEN = "#00000000";
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const pct = (x: number) => `${Math.round(x * 100)}%`;
const secs = (s: number) => `${s.toFixed(1)}s`;

function rect(id: string, x: number, y: number, width: number, height: number, color: string, z: number): Element {
  return {
    id, type: "rectangle", x, y, width: Math.max(1, width), height: Math.max(1, height),
    fill: "solid", fill_colors: [color], border_width: 0, z_index: z,
  };
}

/** The same element, emptied: a text with no text, a rectangle drawn clear. */
export function blank(e: Element): Element {
  return e.type === "text" ? { ...e, text: "" } : { ...e, fill_colors: [HIDDEN] };
}

export type Item = { text: string; chance: number | null; tries: number };

/** The items of a page, in the order their bars are drawn. */
export function items(page: number, set: number, chords: Chord[], roundSeconds: number): Item[] {
  const fromGroup = (g: stats.Group): Item => ({
    text: `${g.label} ${pct(g.chance)} ${secs(g.seconds)}`,
    chance: g.chance,
    tries: g.tries,
  });
  if (page === 0) return stats.typeGroups(chords, roundSeconds).map(fromGroup);
  if (page === 1) return stats.keyGroups(chords, roundSeconds).map(fromGroup);
  const days = stats.history(set, 14);
  const now = Date.now();
  return days.map((s, i) => {
    const back = days.length - 1 - i;
    const name = back === 0 ? "Today" : DAY_NAMES[new Date(now - back * 86_400_000).getDay()];
    if (s === null) return { text: `${name}: not drilled`, chance: null, tries: 0 };
    const chance = stats.chanceAt(s, roundSeconds);
    return { text: `${name} ${pct(chance)} ${secs(s)}`, chance, tries: MIN_TRIES };
  });
}

/** Every element of a stats page, for these items with `selected` chosen. */
export function elements(list: Item[], selected: number): Element[] {
  const n = list.length;
  const gap = n > 8 ? 1 : 2;
  const width = Math.max(1, Math.floor((72 - gap * (n - 1)) / n));
  const left = Math.floor((72 - (width * n + gap * (n - 1))) / 2);
  const out: Element[] = [
    { id: "fs_text", type: "text", text: list[selected]?.text ?? "", font: "small", color: WHITE, x: 36, y: 0, align: "top_mid" },
  ];
  for (let i = 0; i < SLOTS; i++) {
    const it = list[i];
    if (it === undefined) {
      out.push(rect(`fs_t${i}`, 0, 0, 1, 1, HIDDEN, 0), rect(`fs_b${i}`, 0, 0, 1, 1, HIDDEN, 1));
      continue;
    }
    const x = left + i * (width + gap);
    let color = it.tries >= MIN_TRIES ? BAR_GRAY : BAR_DIM;
    if (i === selected && it.chance !== null) color = it.chance >= 0.7 ? GREEN : it.chance >= 0.4 ? YELLOW : ORANGE;
    const h = it.chance === null ? 1 : Math.max(1, Math.round(it.chance * 6));
    out.push(
      rect(`fs_t${i}`, x, 10, width, 6, TRACK, 0), // the track: the bar's full height is 100 %
      rect(`fs_b${i}`, x, 16 - h, width, h, it.chance === null ? TRACK : color, 1),
    );
  }
  return out;
}
