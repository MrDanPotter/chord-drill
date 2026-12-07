# Chord Drill

Piano chord flashcards on the beat, for the [BUSY Bar](https://busy.app). See a chord's name, picture it, see the
keys. It learns which chords are slow for you and drills those.

![A chord's keys revealed on the BUSY Bar: Fm/C, with C in the bass, F the root in orange, A-flat green](screenshots/front-2@8x.png)

## How it plays

1. The front display shows a chord's name for a bar (the test). Picture it, or play it.
2. Then it shows the chord on a keyboard for the same length (the reveal): the root in orange, the other notes in
   green, voiced as written, so an inversion starts from its bass note. The keyboard slides so the chord sits in
   the middle.
3. Click the wheel while the keys show if you had it right. No click counts as a miss.
4. The next chord comes in on the downbeat. A metronome click keeps time, with an accent on beat one.

![The chord's name, Fm/C, before the reveal](screenshots/front-1@8x.png)
![A reveal marked right: the beat bar turns green](screenshots/front-3@8x.png)

## Controls

| Control | Does |
|---|---|
| Start | play and pause |
| Wheel click | "I got it", while the keys show (plays, when paused) |
| Wheel turn | tempo, 30 to 200 bpm |
| Hold Start | change the chord set |
| Hold the wheel | the stats pages; the wheel moves through a page, a click turns it, Back closes |
| Back | leave |

Settings, on the BUSY Bar's settings screen for the app: beats per chord (2, 4 or 8) and the click on or off.

## Chord sets

| Set | Chords |
|---|---|
| Maj & min | major and minor in every key: 24 |
| All triads | major, minor, diminished, augmented: 48 |
| Sevenths | maj7, 7, m7, m7b5, dim7: 60 |
| Inversions | major and minor in root position and both inversions, written as slash chords (C/E, C/G): 72 |

Notes are spelled from letters, so D-flat major's first inversion is Db/F, not Db/E#.

## How it tracks progress

It learns how fast you know each chord: the **recognition time**, the round length at which you get it right
half the time. A longer round makes any chord easier, so this number means the same at any tempo; practice shows
up as it falling.

- A chord's time is built from parts that related chords share (you, its quality, its key, its position, and a
  correction for that chord alone), so getting minor chords right teaches it about every minor chord, and it finds
  your level in a few dozen chords.
- The parts start from a musical ordering of difficulty: C major easiest, keys with more black keys and inversions
  harder, m7b5 and dim7 hardest.
- Each result moves the numbers by how surprising it was, as a chess rating moves after a game.
- It picks mostly chords you would get about 70 % of the time at your tempo, where practice teaches most.

[docs/MODEL.md](docs/MODEL.md) has the whole model: the formulas, worked examples, what follows from them, and
its limits. Everything is kept on the BUSY Bar in the app's own storage; nothing is sent anywhere.

## What it shows

On the front, holding the wheel opens three stats pages, each one line over a row of small bars: your expected
share right at your tempo for each chord type, for each key, and over the last 14 days.

![Stats by chord type](screenshots/front-4@8x.png)
![Stats by key](screenshots/front-5@8x.png)

On the back: the chord coming next, **Ready in** (your typical recognition time for the set), today's score, your
slowest chord type, key or position, and a 7-day chart.

![The back display](screenshots/back-1@8x.png)

## Building

Built and tested on [BUSY Bar Emulator](https://github.com/busy-app/busybar-emulator), firmware 1.5.1. From this
folder, with the emulator running:

```sh
busy-emulator dev          # build, install and start the app, again on every save
busy-emulator typecheck
```

Or with the BUSY Bar's own tools and Node 24: `npm install`, `npm run build`, `npm run app:install`,
`npm run app:run`. [docs/TEMPLATE.md](docs/TEMPLATE.md) is the template's full build reference.

| File | Holds |
|---|---|
| `src/main.ts` | the drill: the beat, the screens, the controls |
| `src/chords.ts` | the chord sets, their spelling and voicing, and the weighted pick |
| `src/stats.ts` | the progress model and its storage |
| `src/statsview.ts` | the stats pages |
| `src/sounds/` | the click, the accent and the "got it" chime, made by `tools/make-sounds.mjs` |
| `tools/simulate-model.mjs` | checks the progress model against simulated players: `node tools/simulate-model.mjs` |
| `tools/make-icons.py` | draws the app's icons |

## License

MIT. See [LICENSE](LICENSE).
