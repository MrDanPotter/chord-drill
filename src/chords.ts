// Chord sets and correctly spelled chord names.
//
// Spelling matters for a reading drill: Db major's first inversion is Db/F, not Db/E#, and an F# minor
// triad's fifth is C#. Notes are spelled from letters, not from semitones alone.

const LETTERS = ["C", "D", "E", "F", "G", "A", "B"];
/** Semitones from C of each natural letter. */
const NATURAL = [0, 2, 4, 5, 7, 9, 11];

type Note = { letter: number; acc: number }; // acc: -1 flat, 0 natural, 1 sharp

function parse(name: string): Note {
  const letter = LETTERS.indexOf(name[0]);
  const acc = name.length > 1 ? (name[1] === "#" ? 1 : -1) : 0;
  return { letter, acc };
}

function pitch(n: Note): number {
  return (NATURAL[n.letter] + n.acc + 120) % 12;
}

function spell(n: Note): string {
  const acc = n.acc > 0 ? "#".repeat(n.acc) : "b".repeat(-n.acc);
  return LETTERS[n.letter] + acc;
}

/** The note `steps` letters above `root` and `semis` semitones above it, spelled from the letter. */
function above(root: Note, steps: number, semis: number): Note {
  const letter = (root.letter + steps) % 7;
  const target = (pitch(root) + semis) % 12;
  let acc = target - NATURAL[letter];
  if (acc > 6) acc -= 12;
  if (acc < -6) acc += 12;
  return { letter, acc };
}

/** Roots spelled the way they are usually written for each kind of chord. */
const MAJOR_ROOTS = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
const MINOR_ROOTS = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "G#", "A", "Bb", "B"];

type Quality = { suffix: string; roots: string[]; third: number; fifth: number; seventh?: number };

const MAJ: Quality = { suffix: "", roots: MAJOR_ROOTS, third: 4, fifth: 7 };
const MIN: Quality = { suffix: "m", roots: MINOR_ROOTS, third: 3, fifth: 7 };
const DIM: Quality = { suffix: "dim", roots: MINOR_ROOTS, third: 3, fifth: 6 };
const AUG: Quality = { suffix: "+", roots: MAJOR_ROOTS, third: 4, fifth: 8 };

const SEVENTHS: Quality[] = [
  { suffix: "maj7", roots: MAJOR_ROOTS, third: 4, fifth: 7, seventh: 11 },
  { suffix: "7", roots: MAJOR_ROOTS, third: 4, fifth: 7, seventh: 10 },
  { suffix: "m7", roots: MINOR_ROOTS, third: 3, fifth: 7, seventh: 10 },
  { suffix: "m7b5", roots: MINOR_ROOTS, third: 3, fifth: 6, seventh: 10 },
  { suffix: "dim7", roots: MINOR_ROOTS, third: 3, fifth: 6, seventh: 9 },
];

/**
 * A chord as it is read and as it is played. `keys` are the notes to press, as semitones up from the lowest C
 * of a two-octave keyboard (0 to 23), lowest first; `root` is the key of the root among them. `quality` ("maj",
 * "m", "m7b5" ...), `rootPc` (the root's pitch class, 0 for C to 11 for B) and `position` (0 root position,
 * 1 first inversion, 2 second) are what the progress model shares between chords.
 */
export type Chord = { name: string; keys: number[]; root: number; quality: string; rootPc: number; position: number };

/** Voices the chord from its bass note upward, each tone on the next key above the last. */
function voice(tones: number[], bassIndex: number): { keys: number[]; root: number } {
  const keys: number[] = [];
  let root = 0;
  for (let i = 0; i < tones.length; i++) {
    const t = tones[(bassIndex + i) % tones.length];
    let k = t;
    if (keys.length > 0) while (k <= keys[keys.length - 1]) k += 12;
    keys.push(k);
    if ((bassIndex + i) % tones.length === 0) root = k;
  }
  return { keys, root };
}

function chords(qualities: Quality[], inversions: boolean): Chord[] {
  const list: Chord[] = [];
  for (const q of qualities) {
    for (const r of q.roots) {
      const root = parse(r);
      const name = spell(root) + q.suffix;
      const p = pitch(root);
      const tones = [p, (p + q.third) % 12, (p + q.fifth) % 12];
      if (q.seventh !== undefined) tones.push((p + q.seventh) % 12);
      const about = { quality: q.suffix === "" ? "maj" : q.suffix, rootPc: p };
      list.push({ name, ...voice(tones, 0), ...about, position: 0 });
      if (!inversions) continue;
      list.push({ name: `${name}/${spell(above(root, 2, q.third))}`, ...voice(tones, 1), ...about, position: 1 });
      list.push({ name: `${name}/${spell(above(root, 4, q.fifth))}`, ...voice(tones, 2), ...about, position: 2 });
    }
  }
  return list;
}

export type ChordSet = { name: string; build: () => Chord[] };

export const SETS: ChordSet[] = [
  { name: "Maj & min", build: () => chords([MAJ, MIN], false) },
  { name: "All triads", build: () => chords([MAJ, MIN, DIM, AUG], false) },
  { name: "Sevenths", build: () => chords(SEVENTHS, false) },
  { name: "Inversions", build: () => chords([MAJ, MIN], true) },
];

// Only the set in use is kept in memory: the app's whole heap is 128 KiB.
let builtIndex = -1;
let built: Chord[] = [];

function chordsOf(set: number): Chord[] {
  if (set !== builtIndex) {
    built = SETS[set].build();
    builtIndex = set;
  }
  return built;
}

/** A set's chords. */
export function chordsIn(set: number): Chord[] {
  return chordsOf(set);
}

/**
 * A chord from the set, drawn at random in proportion to `weight` (higher comes up more often), never on the
 * same root as the one before.
 */
export function pick(set: number, previous: Chord | null, weight: (chord: Chord) => number): Chord {
  const list = chordsOf(set);
  const avoid = previous === null ? -1 : previous.rootPc;
  let total = 0;
  for (const c of list) if (c.rootPc !== avoid) total += weight(c);
  let r = Math.random() * total;
  for (const c of list) {
    if (c.rootPc === avoid) continue;
    r -= weight(c);
    if (r <= 0) return c;
  }
  return list[0];
}
