// Writes the app's sounds into src/sounds/ as .snd files: the metronome's two clicks and the "got it" chime.
//
// A BUSY Bar .snd is raw audio with no header: mono, signed 16-bit little-endian, 44100 samples a second
// (read from the emulator's player, which decodes it exactly that way).
//
// Run from the project folder:  node tools/make-sounds.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const RATE = 44100;
const out = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "sounds");
mkdirSync(out, { recursive: true });

/** A short woodblock-like click: a sine burst with a fast attack and an exponential decay. */
function click({ freq, ms, gain }) {
  const n = Math.round((RATE * ms) / 1000);
  const buf = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const attack = Math.min(1, i / 40);
    const decay = Math.exp(-t * 90);
    // A little of the octave above gives it a wooden edge.
    const wave = Math.sin(2 * Math.PI * freq * t) * 0.8 + Math.sin(2 * Math.PI * freq * 2 * t) * 0.2;
    const v = Math.round(wave * attack * decay * gain * 32767);
    buf.writeInt16LE(Math.max(-32768, Math.min(32767, v)), i * 2);
  }
  return buf;
}

/** Two soft rising notes, a fifth apart: the sound of marking a chord right. */
function chime() {
  const note = (freq) => {
    const n = Math.round(RATE * 0.11);
    const buf = Buffer.alloc(n * 2);
    for (let i = 0; i < n; i++) {
      const t = i / RATE;
      const env = Math.min(1, i / 200) * Math.exp(-t * 18);
      const v = Math.round(Math.sin(2 * Math.PI * freq * t) * env * 0.5 * 32767);
      buf.writeInt16LE(v, i * 2);
    }
    return buf;
  };
  return Buffer.concat([note(880), note(1320)]);
}

writeFileSync(join(out, "tick.snd"), click({ freq: 1000, ms: 45, gain: 0.6 }));
writeFileSync(join(out, "accent.snd"), click({ freq: 1500, ms: 50, gain: 0.85 }));
writeFileSync(join(out, "got.snd"), chime());
console.log(`wrote tick.snd, accent.snd and got.snd to ${out}`);
