// Chord Drill: learn piano chords on the beat.
//
// The loop: the front (72x16) shows a chord's name for one round of beats; you picture it, or play it. Then it
// shows the chord on a two-octave keyboard for the same length, the root orange and the other keys green,
// voiced up from the written bass note. Press OK while the keys show if you had it right; no press counts as a
// miss. Then the next chord. Chords you miss come up more often until you have them.
//
// What it learns is how fast you know each chord: its recognition time, the round length at which you get it
// right half the time, built from parts that related chords share (src/stats.ts has the model). The round is how
// long the name was on screen, so a slower tempo or more beats per chord makes it easier, and the drill picks
// mostly the chords you would get about 70 % of the time at the round length you are using now.
//
// The back (160x80) shows the chord coming next, your typical recognition time for this set, today's score,
// your slowest kind of chord, and the last seven days of recognition time.
//
// (OK is clicking the wheel: the BUSY Bar has no separate OK button.)
//
// Start plays and pauses. OK marks a chord right (and plays, when paused). Hold Start to change the chord set.
// The wheel sets the tempo. Hold OK for the stats pages (src/statsview.ts), where OK or the wheel turns the page,
// Back closes them and Start closes them and plays; the wheel moves along the page's items. Back leaves.
//
// A BUSY Bar app may hold at most 100 elements on its displays at once (refused with "Elements number limit
// exceeded" beyond that; measured on the emulator, 6 Dec 2026). This app uses about 55 for the drill and 29 more
// for the stats: keep a new screen within what is left.
//
// Beats are scheduled against the clock (each beat's time is the first beat's plus n periods), not by
// chaining fixed delays, so a late beat does not push every later one back.

import { device } from "@shared/device";
import { loadValues } from "@shared/settings";
import manifest from "./appmeta/manifest.json";
import { SETS, chordsIn, pick, type Chord } from "./chords";
import * as stats from "./stats";
import * as statsView from "./statsview";

const APP = manifest.id;

const MIN_BPM = 30;
const MAX_BPM = 200;
const BPM_STEP = 2;

const WHITE = "#FFFFFFFF";
const ORANGE = "#FF8A00FF";
const GREEN = "#4DFF7AFF";
/** A chord's keys: a little darker than GREEN, so a lit black key stands apart from the bright white keys beside it. */
const KEY_GREEN = "#22C24EFF";
const DIM = "#FFFFFF60";
const FAINT = "#FFFFFF20";
const GRAY = "#B0B0B0FF";
const KEY_WHITE = "#FFFFFFD0";
const KEY_BLACK = "#000000FF";
const HIDDEN = "#00000000";

type Element = Record<string, unknown> & { id: string };

// ---------- state ----------

const state = {
  playing: false,
  bpm: 60,
  set: 0,
  beatsPerChord: 4,
  click: true,
  beat: 0, // the beat about to sound: 0 to n-1 the name, n to 2n-1 the keys
  chord: null as Chord | null,
  next: null as Chord | null,
  keysShown: false,
  revealed: false, // the keys of this chord have been shown, so it can be scored
  marked: false, // OK was pressed while they showed
  shownAt: 0, // when this chord's name went up
  seen: 0, // seconds its name was up before the keys showed
  page: -1, // the stats page showing, or -1 for none
  selected: 0, // the item chosen on that page, on the front
};

/** The round length the settings give now: how long a chord's name is up. */
const roundSeconds = () => (state.beatsPerChord * 60) / state.bpm;

const choose = (previous: Chord | null) => {
  const round = roundSeconds();
  return pick(state.set, previous, (c) => stats.weight(c, round));
};

let prefsTimer: ReturnType<typeof setTimeout> | null = null;

function savePrefs(): void {
  if (prefsTimer !== null) clearTimeout(prefsTimer);
  prefsTimer = null;
  localStorage.setItem("prefs", JSON.stringify({ bpm: state.bpm, set: state.set }));
}

/** Saves the tempo 3 s after the wheel stops, so a turn of several clicks is one write to flash, not one each. */
function savePrefsSoon(): void {
  if (prefsTimer !== null) clearTimeout(prefsTimer);
  prefsTimer = setTimeout(savePrefs, 3000);
}

function loadPrefs(): void {
  try {
    const p = JSON.parse(localStorage.getItem("prefs") ?? "{}") as { bpm?: number; set?: number };
    const bpm = Number(p.bpm);
    if (bpm >= MIN_BPM && bpm <= MAX_BPM) state.bpm = bpm;
    const set = Number(p.set);
    if (set >= 0 && set < SETS.length) state.set = set;
  } catch {
    // Nothing saved yet, or something unreadable: keep the defaults.
  }
}

// ---------- drawing ----------
// One request in flight at a time. Elements asked for meanwhile are merged by id and sent together next,
// so a slow answer never queues up a backlog of frames.

const report = (err: unknown) =>
  console.error(`${APP}: ${err instanceof Error ? err.message : String(err)}`);

let inFlight = false;
let queued: Record<string, Element> = {};

function draw(elements: Element[]): void {
  for (const e of elements) queued[e.id] = e;
  if (!inFlight) void flush();
}

async function flush(): Promise<void> {
  inFlight = true;
  try {
    while (Object.keys(queued).length > 0) {
      const elements = Object.values(queued);
      queued = {};
      await device.DisplayDraw({ application_name: APP, priority: 50, elements } as never);
    }
  } catch (err) {
    report(err);
  } finally {
    inFlight = false;
  }
}

function chordElement(): Element {
  return {
    id: "chord",
    type: "text",
    text: state.keysShown ? "" : (state.chord?.name ?? ""),
    font: "large",
    color: state.playing ? WHITE : GRAY,
    x: 36,
    y: 7,
    align: "center",
  };
}

// The keyboard: white keys of 5 px (4 lit, 1 gap) and black keys of 3 px over the gaps, at a fixed size. It is
// not a fixed stretch of keys: it slides so the chord's keys sit in the middle of the screen, and whatever keys
// fall either side fill the rest, cut at the edges. Positions are worked out on an endless keyboard where white
// key w starts at w * 5 px and key 0 is a C.
//
// Elements cannot be removed and redrawn as another type, so the keyboard is a fixed set of rectangles (enough
// for the most keys that can be on screen at once) and the ones not needed are drawn clear.
const WHITE_PCS = [0, 2, 4, 5, 7, 9, 11];
/** For each pitch class: the white key it is, or for a black key the white key it sits after. */
const WHITE_OF_PC = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6];
const IS_BLACK = [false, true, false, true, false, false, true, false, true, false, true, false];
const WHITE_SLOTS = 16;
const BLACK_SLOTS = 13;
const SCREEN = 72;

const mod = (a: number, b: number) => ((a % b) + b) % b;

/** Left edge and width of a key on the endless keyboard. */
function keySpan(key: number): [number, number] {
  const w = Math.floor(key / 12) * 7 + WHITE_OF_PC[mod(key, 12)];
  return IS_BLACK[mod(key, 12)] ? [(w + 1) * 5 - 2, 3] : [w * 5, 4];
}

function keyRect(id: string, x: number, width: number, height: number, color: string, z: number): Element {
  // Cut at the screen's edges; a key entirely off screen (or an unused slot) is a clear pixel.
  const left = Math.max(0, x);
  const right = Math.min(SCREEN, x + width);
  if (right <= left) return keyRect(id, 0, 1, 1, HIDDEN, z);
  return { id, type: "rectangle", x: left, y: 0, width: right - left, height, fill: "solid", fill_colors: [color], border_width: 0, z_index: z };
}

function keyboardElements(): Element[] {
  const chord = state.keysShown ? state.chord : null;
  const whites: Element[] = [];
  const blacks: Element[] = [];

  if (chord !== null) {
    // Slide the keyboard so the middle of the chord, from its lowest key's left edge to its highest key's right
    // edge, lands on the middle of the screen.
    const [lowX] = keySpan(chord.keys[0]);
    const [highX, highW] = keySpan(chord.keys[chord.keys.length - 1]);
    const shift = Math.round(SCREEN / 2 - (lowX + highX + highW) / 2);
    const colorOf = (key: number, idle: string): string => {
      if (key === chord.root) return ORANGE;
      return chord.keys.includes(key) ? KEY_GREEN : idle;
    };
    // Every white key touching the screen, and the black keys after them (and after the one just off the left).
    const first = Math.floor(-shift / 5);
    const last = Math.floor((SCREEN - 1 - shift) / 5);
    for (let w = first - 1; w <= last; w++) {
      const key = Math.floor(w / 7) * 12 + WHITE_PCS[mod(w, 7)];
      if (w >= first) whites.push(keyRect(`w${whites.length}`, w * 5 + shift, 4, 13, colorOf(key, KEY_WHITE), 0));
      const bx = (w + 1) * 5 - 2 + shift;
      if (IS_BLACK[mod(key + 1, 12)] && bx + 3 > 0 && bx < SCREEN && blacks.length < BLACK_SLOTS) {
        blacks.push(keyRect(`k${blacks.length}`, bx, 3, 8, colorOf(key + 1, KEY_BLACK), 1));
      }
    }
  }
  while (whites.length < WHITE_SLOTS) whites.push(keyRect(`w${whites.length}`, 0, 0, 0, HIDDEN, 0));
  while (blacks.length < BLACK_SLOTS) blacks.push(keyRect(`k${blacks.length}`, 0, 0, 0, HIDDEN, 1));
  return [...whites, ...blacks];
}

/**
 * The beat bar: one segment per beat of the current half. Beats gone by stay lit, the current one is bright,
 * beat one is orange. Once a chord is marked right the bar turns green for the rest of its keys.
 */
function segmentElements(current: number): Element[] {
  const n = state.beatsPerChord;
  const gap = 2;
  const width = Math.floor((72 - gap * (n - 1)) / n);
  const left = Math.floor((72 - (width * n + gap * (n - 1))) / 2);
  const out: Element[] = [];
  for (let i = 0; i < n; i++) {
    let color = FAINT;
    if (state.playing && i <= current) {
      if (state.marked && state.keysShown) color = GREEN;
      else color = i === current ? (i === 0 ? ORANGE : WHITE) : DIM;
    }
    out.push({
      id: `seg${i}`,
      type: "rectangle",
      x: left + i * (width + gap),
      y: 14,
      width,
      height: 2,
      fill: "solid",
      fill_colors: [color],
      border_width: 0,
    });
  }
  return out;
}

function backText(id: string, text: string, font: string, y: number, color = WHITE): Element {
  return { id, type: "text", text, font, color, x: 6, y, align: "top_left", display: "back" };
}

/**
 * The last seven days of this set's typical recognition time, as bars: shorter is faster, the full height is
 * 6 s. A day the set was not drilled is a dot.
 */
function chartElements(): Element[] {
  const week = stats.lastWeek(state.set);
  const out: Element[] = [];
  const bottom = 48;
  const full = 18;
  for (let i = 0; i < 7; i++) {
    const share = week[i] === null ? null : Math.min(1, (week[i] as number) / 6);
    const h = share === null ? 1 : Math.max(2, Math.round(share * full));
    out.push({
      id: `day${i}`,
      type: "rectangle",
      x: 106 + i * 6,
      y: bottom - h,
      width: 4,
      height: h,
      fill: "solid",
      fill_colors: [i === 6 ? WHITE : share === null ? DIM : GRAY],
      border_width: 0,
      display: "back",
    });
  }
  out.push({ id: "b_week", type: "text", text: "SECS 7D", font: "tiny", color: GRAY, x: 106, y: 50, align: "top_left", display: "back" });
  return out;
}

const secs = (s: number) => `${s.toFixed(1)} s`;

function setLine(): Element {
  return backText("b_set", `${SETS[state.set].name}   ${state.bpm} bpm   ${secs(roundSeconds())} rounds`, "tiny", 58, GRAY);
}

function backElements(): Element[] {
  const chords = chordsIn(state.set);
  const t = stats.todayTotals();
  const ready = stats.anyTried(chords) ? stats.typicalSeconds(chords) : null;
  const slow = stats.slowest(chords);
  const label = state.playing ? "NEXT" : "PAUSED - START TO PLAY";
  const score = t.tried === 0 ? "Today: no chords yet" : `Today ${t.right}/${t.tried}  ${Math.round((100 * t.right) / t.tried)}%`;
  return [
    backText("b_label", label, "small", 3, GRAY),
    backText("b_next", (state.playing ? state.next : state.chord)?.name ?? "", "large", 13),
    backText("b_ready", ready === null ? "Ready in: not yet" : `Ready in ${secs(ready)}`, "small", 30),
    backText("b_score", score, "small", 39, GRAY),
    backText("b_slow", slow === null ? "Slowest: not yet" : `Slowest ${slow.what} ${secs(slow.seconds)}`, "small", 48, GRAY),
    setLine(),
    backText("b_help", "Start play/pause   Click wheel: got it", "tiny", 65, GRAY),
    backText("b_help2", "Hold Start: set   Hold wheel: stats", "tiny", 72, GRAY),
    ...chartElements(),
  ];
}

function drawAll(): void {
  const current = (state.beat + 2 * state.beatsPerChord - 1) % state.beatsPerChord;
  draw([chordElement(), ...keyboardElements(), ...segmentElements(current), ...backElements()]);
}

// ---------- the stats pages (src/statsview.ts) ----------

function itemsOf(page: number) {
  return statsView.items(page, state.set, chordsIn(state.set), roundSeconds());
}

/**
 * Opens or turns to a stats page on the front: one item and a small bar for every item (the trend starts on
 * today, the others on their first item). The back keeps its usual lines.
 */
function showStats(page: number): void {
  const opening = state.page < 0;
  state.page = page;
  const list = itemsOf(page);
  state.selected = page === 2 ? list.length - 1 : 0;
  const hide = opening ? [{ ...chordElement(), text: "" }, ...segmentElements(-1).map(statsView.blank)] : [];
  draw([...hide, ...statsView.elements(list, state.selected)]);
}

/** The wheel on a stats page: the next or previous item. */
function selectItem(by: number): void {
  const list = itemsOf(state.page);
  state.selected = (state.selected + by + list.length) % list.length;
  draw(statsView.elements(list, state.selected));
}

function closeStats(): void {
  if (state.page < 0) return;
  const shown = statsView.elements(itemsOf(state.page), 0).map(statsView.blank);
  state.page = -1;
  draw(shown);
  drawAll();
}

// ---------- sound ----------

let soundInFlight = false;

function sound(file: string, always = false): void {
  if (soundInFlight && !always) return;
  soundInFlight = true;
  device
    .AudioPlay({ application_name: APP, path: `sounds/${file}` })
    .catch(report)
    .finally(() => {
      soundInFlight = false;
    });
}

// ---------- the loop ----------

let timer: ReturnType<typeof setTimeout> | null = null;
let nextAt = 0;
let lastTick = 0;
let lateSum = 0;
let lateMax = 0;
let lateCount = 0;
let sinceSave = 0;

/** Scores the chord just finished, if its keys were shown, and clears the marks for the next one. */
function score(): void {
  if (state.revealed && state.chord !== null) {
    stats.record(state.chord, state.marked, state.seen);
    stats.snapshot(state.set, chordsIn(state.set));
  }
  state.revealed = false;
  state.marked = false;
}

function tick(): void {
  const now = Date.now();
  const late = now - nextAt;
  lateSum += late;
  lateMax = Math.max(lateMax, late);
  if (++lateCount === 32) {
    console.log(`${APP}: 32 beats at ${state.bpm} bpm, late by ${Math.round(lateSum / 32)} ms on average, ${Math.round(lateMax)} ms at most`);
    lateSum = 0;
    lateMax = 0;
    lateCount = 0;
  }

  const elapsed = now - lastTick;
  lastTick = now;
  stats.addPractice(elapsed);
  sinceSave += elapsed;

  const n = state.beatsPerChord;
  if (state.beat >= 2 * n) state.beat = 0;
  if (state.click) sound(state.beat % n === 0 ? "accent.snd" : "tick.snd");

  if (state.beat === 0) {
    // A new chord: score the one before, show this one's name.
    score();
    state.chord = state.next ?? choose(null);
    state.next = choose(state.chord);
    state.keysShown = false;
    state.shownAt = now;
    draw([chordElement(), ...keyboardElements(), ...segmentElements(0), ...backElements()]);
  } else if (state.beat === n) {
    // The reveal: the keys replace the name, and the beat bar starts over.
    state.keysShown = true;
    state.revealed = true;
    state.seen = (now - state.shownAt) / 1000;
    draw([chordElement(), ...keyboardElements(), ...segmentElements(0)]);
  } else {
    draw(segmentElements(state.beat % n));
  }

  if (sinceSave >= 60_000) {
    sinceSave = 0;
    stats.save();
  }

  state.beat += 1;
  const period = 60_000 / state.bpm;
  nextAt += period;
  // Far behind (the bar was busy, or the computer slept): start counting again from now, don't race to catch up.
  if (nextAt < now) nextAt = now + period;
  timer = setTimeout(tick, Math.max(0, nextAt - Date.now()));
}

function play(): void {
  state.playing = true;
  state.beat = 0;
  if (state.next === null) state.next = state.chord;
  nextAt = Date.now() + 100;
  lastTick = nextAt;
  timer = setTimeout(tick, 100);
}

function pause(): void {
  state.playing = false;
  if (timer !== null) clearTimeout(timer);
  timer = null;
  stats.addPractice(Date.now() - lastTick);
  // A chord marked right before the pause still counts; one paused on without a mark is left unscored.
  if (state.marked) score();
  state.revealed = false;
  state.marked = false;
  stats.save();
  savePrefs();
  // Start again on the chord that was showing.
  state.next = state.chord;
  state.beat = 0;
  state.keysShown = false;
  drawAll();
}

/** OK while the keys show: the chord was right. Once per chord. */
function markRight(): void {
  if (!state.keysShown || state.marked) return;
  state.marked = true;
  sound("got.snd", true);
  draw(segmentElements((state.beat - 1) % state.beatsPerChord));
}

function nextSet(): void {
  state.set = (state.set + 1) % SETS.length;
  if (state.page >= 0) {
    // In the stats: show the same page for the new set.
    state.chord = choose(null);
    state.next = state.chord;
    savePrefs();
    showStats(state.page);
    return;
  }
  if (state.playing) {
    // The new set starts with the next chord.
    state.next = choose(state.chord);
  } else {
    state.chord = choose(null);
    state.next = state.chord;
    drawAll();
  }
  savePrefs();
  draw(backElements());
}

// ---------- start-up and input ----------

async function start(): Promise<void> {
  loadPrefs();
  const values = (await loadValues()) ?? {};
  const beats = Number(values.beats_per_chord);
  state.beatsPerChord = beats === 2 || beats === 8 ? beats : 4;
  state.click = values.click !== false;

  state.chord = choose(null);
  drawAll();
  console.log(`${APP}: ready, ${SETS[state.set].name} at ${state.bpm} bpm, ${state.beatsPerChord} beats a chord`);
}

function main(): void {
  void start().catch(report);

  let stopped = false;
  const unbind = listen("input", (event) => {
    if (stopped) return;

    if (state.page >= 0) {
      // The stats pages: OK turns the page, the wheel moves along its items, hold OK or Back closes them, Start
      // closes them and plays.
      const turn = (by: number) => showStats((state.page + by + statsView.PAGES.length) % statsView.PAGES.length);
      if (event.key === "encoder") selectItem(event.delta);
      else if (event.key === "start" && event.action === "long") nextSet();
      else if (event.key === "ok" && event.action === "short") turn(1);
      else if ((event.key === "ok" && event.action === "long") || (event.key === "back" && event.action === "short")) closeStats();
      else if (event.key === "start" && event.action === "short") {
        closeStats();
        play();
      }
      return;
    }

    if (event.key === "encoder") {
      state.bpm = Math.min(MAX_BPM, Math.max(MIN_BPM, state.bpm + event.delta * BPM_STEP));
      draw([setLine()]);
      savePrefsSoon();
      return;
    }
    if (event.key === "start" && event.action === "long") {
      nextSet();
      return;
    }
    if (event.key === "ok" && event.action === "long") {
      if (state.playing) pause();
      showStats(0);
      return;
    }
    if (event.action !== "short") return;

    if (event.key === "start") {
      if (state.playing) pause();
      else play();
    } else if (event.key === "ok") {
      if (state.playing) markRight();
      else play();
    } else if (event.key === "back") {
      stopped = true;
      if (state.playing) pause();
      else savePrefs();
      // Not from inside the handler: with nothing else left, unbinding stops the app while this callback runs.
      setTimeout(unbind, 0);
    }
  });
}

main();
