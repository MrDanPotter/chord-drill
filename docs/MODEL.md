# How Chord Drill models your progress

Chord Drill learns how fast you know each chord, uses that to choose which chords to drill, and reports it on
the BUSY Bar's back screen. This is how it works, what follows from it, and where to change it. The code is
`src/stats.ts` (the model and storage) and the chord picking in `src/chords.ts`; `src/main.ts` measures the rounds.

First written 5 Dec 2026. Rebuilt 6 Dec 2026 so that related chords share what is learned and picking aims at
chords you get about 70 % of the time; the earlier model (one number per chord, picking the chords you were most
likely to miss) is described at the end, with why it changed.

## The chords

| Set | Chords | Made of |
|---|---|---|
| Maj & min | 24 | major and minor, 12 keys |
| All triads | 48 | major, minor, diminished, augmented, 12 keys |
| Sevenths | 60 | maj7, 7, m7, m7b5, dim7, 12 keys |
| Inversions | 72 | major and minor, 12 keys, root position and both inversions (written as slash chords, C/E) |

That is 204 across the sets and 156 different chords: the 24 plain major and minor chords are in three sets, and
a chord has one record wherever it appears. A slash chord here is always an inversion, its bass one of the chord's
own notes.

## What is measured

Every chord is a round in two halves: its name is shown for a number of beats (the test), then its keys
for the same number of beats (the reveal). You press OK during the reveal if you had it right. No press is a
miss. A chord paused on without a press is not scored at all; one marked right before a pause still counts.

The **round length** is how long the name was on screen before the keys appeared, measured by the app's clock,
not worked out from the settings. Tempo (the wheel) and beats per chord (a setting) both change it, so the model
needs to know nothing about either. If the tempo is changed during the name, the measured time is still right.

Each result is therefore one fact: *chord X, seen for L seconds, right or wrong*.

## The number each chord gets: its recognition time

A longer round makes any chord easier. Flash F#m7 for half a second and you will usually miss it; leave it up for
ten seconds and you will nearly always get it. Somewhere between is the round length at which you get it right
half the time. That is the chord's **recognition time**, T. It sums up "how fast do I know this chord" in one figure
that does not depend on the tempo you practiced at.

From T, the model predicts your chance of getting the chord right in a round of any length L. It assumes the
chance rises along an S-curve, and that what matters is the ratio of L to T, not the difference:

```
P(right | L) = 1 / (1 + exp(-(ln L - ln T) / 0.35))
```

| Round length | Chance right |
|---|---|
| half of T | 12 % |
| three quarters of T | 31 % |
| T | 50 % |
| one and a half times T | 76 % |
| twice T | 88 % |
| three times T | 96 % |

The 0.35 (`SPREAD` in the code) sets how steep the curve is: smaller makes the step from "usually wrong" to
"usually right" sharper. It is a judgment, not measured from anyone's playing.

## T is built from parts that chords share

If every chord learned alone, practicing F minor would teach the model nothing about F# minor or about minor
chords in general, and with 156 chords needing several tries each, the numbers would take hundreds of chords to
mean anything. So a chord's recognition time is a sum of parts, in log seconds (where adding 0.4 makes a time about
half as long again):

```
ln T  =  you  +  quality  +  key  +  position  +  chord
```

| Part | How many | What it stands for |
|---|---|---|
| you | 1 | your overall level: the time for C major in root position |
| quality | 9 | how much longer (or shorter) that kind of chord takes you: maj, m, dim, +, 7, maj7, m7, m7b5, dim7 |
| key | 12 | the same for its root note, C to B |
| position | 3 | the same for root position, first inversion, second inversion |
| chord | one per chord | a correction for that chord alone, starting at 0 |

So ten minor chords teach the model about every minor chord, and a chord never played starts from what its parts
already say. Ten minor chords right at 2-second rounds take E-flat minor, never played, from 2.7 s to 1.0 s.

The sum is kept between 0.2 s and 30 s.

## Where the parts start

The parts start from a musical ordering of difficulty, so the first chords are already roughly placed
(`START_YOU`, `START_QUALITY`, `START_KEY`, `START_POSITION`):

- **you**: 2 s for C major.
- **quality**, added to that: major 0, minor 0.1, 7th 0.35, dim 0.4, maj7 0.4, m7 0.4, aug 0.45, dim7 0.6, m7b5 0.65.
- **key**: C 0; F and G 0.05; D and A 0.1; E and Bb 0.15; Eb 0.2; Ab and B 0.25; Db and F# 0.3. Roughly, more
  black keys take longer.
- **position**: root 0, first inversion 0.25, second inversion 0.3.

Some chords' starting times as a result: C 2.0 s, Am 2.4 s, F# 2.7 s, C/G 2.7 s, Cmaj7 3.0 s, F#m/C# 4.0 s,
Bdim7 4.7 s, F#m7b5 5.2 s.

These are judgments, a reasonable shape to start from. They are not facts about you: every part moves to fit
your results, starting with the first chord.

## How it is updated: a running estimate, not a recalculation

The app does not keep every result and recalculate from them. Each result nudges the stored numbers, the way a chess
rating (Elo) moves after each game. Every part of the chord moves:

```
part  ←  part − step × (result − expected)
```

where *result* is 1 for right and 0 for a miss, and *expected* is the model's chance of a right answer for that
round length, from the table above. Two things set the size of the move:

1. **Surprise.** The move is proportional to how wrong the prediction was. Right when the model gave you 20 %
   (a short round for that chord) is a big move down. Right when it gave you 95 % barely moves it. A miss when it
   gave you 95 % is a big move up.
2. **Each part's step**, which shrinks with the square root of the results that have moved that part, down to a
   floor (`STEP` in the code):

| Part | Step at its first result | Floor |
|---|---|---|
| you | 0.3 | 0.025 |
| quality | 0.2 | 0.025 |
| key | 0.15 | 0.015 |
| position | 0.15 | 0.015 |
| chord | 0.3 | 0.06 |

The shared parts start big, so a new player is placed within a few chords, and settle low, so one chord does not
shake its whole family. The chord's own part keeps the largest floor, so each chord still answers to its own results.

A new player's first answer, right on C at 2-second rounds, moves C from 2.0 to 1.15 s, G from 2.1 to 1.5 s,
Am from 2.4 to 2.0 s and F#m/C# from 4.0 to 3.5 s: most of that first answer is "you are quicker than the guess".

**Why not store every result and fit to all of them?** That would be more thorough, and on a computer it would be
the natural choice. On the BUSY Bar the app has 160 KiB of memory, and every save rewrites its whole store to
flash. A running estimate needs a few numbers per chord plus 25 shared ones, and is updated in an instant. The
running numbers *are* a summary of your whole history, weighted toward recent results.

## What follows from it

### Calibration is much faster

In simulation (below), after 25 chords the typical chord's time is about 25 to 30 % off the truth, against 40 to
60 % when each chord learned alone; the old model needed about 400 chords to get that close. Both settle near 20 %,
about as close as right-or-wrong answers allow.

### One miss on a chord you know well

A realistic player who knows C major well (true time 1.0 s), after 600 chords at 2-second rounds including C
sixty times. The model has C at about 0.8 s and expects you to get it 93 % of the time at 2 seconds.

- One miss raises C's time by 14 %.
- It also raises related chords a little, because the shared parts take some of the blame: G (same quality and
  position) and Cm (same key and position) each about 6 %.
- C's weight rises from about 2.7 to 3.3, so it comes up a little more often.
- It takes 11 to 16 right answers in a row to undo, because when the model already expects you to get it right,
  each right answer tells it little.

So a miss is not a disaster, but it counts, and more on a chord whose number is low for the round length, because
that is when the miss is most surprising.

### Old history fades rather than adding up

Once a part's step reaches its floor, the app treats 200 clean tries much like 50: the record still counts, but its
oldest part fades. This is deliberate. You are meant to be improving, and the number should follow how you play
now, not three weeks ago, for example after a break.

**This is the open choice in the model.** Lower floors would make a long record count for more and a single miss
cost less, at the price of following real change more slowly. On 5 Dec 2026, with the earlier model, the author heard
that lowering its one floor from 0.15 to 0.08 would halve the cost of a miss; he left it. The floors are `STEP` in
`src/stats.ts`.

### Accuracy moves toward 100 % at long rounds, and practice shows at short ones

Long rounds make every chord easy, so your percentage right climbs whatever your skill: in simulation with the
earlier model, 96 % right at 8-second rounds and 44 % at 2-second rounds, with the same player. That is why the
percentage is not the headline number. Recognition time is: it is worked out from the round length of each result,
so it means the same thing at any tempo. Practice shows up as it falling.

## How chords are picked: aimed at about 70 %

You learn most from chords at the edge of what you can do: hard enough to stretch you, easy enough to get often.
Chords you would almost always miss at this tempo teach little and discourage; chords you always get teach
nothing new. So a chord's chance of coming up is in proportion to (`weight()` in `src/stats.ts`):

```
weight = 0.1 + 6 × zone + 0.3 × (chance of missing it) + 0.5 / (tries + 1)
zone   = exp(-((chance right - 0.7) / 0.25)²)
```

`zone` is 1 for a chord you would get 70 % of the time at the current round length, about 0.5 at 50 % and 90 %,
and near 0 at 20 % or 100 %.

- **Most of the weight goes to the zone.** At the starting guesses and 2.5-second rounds: C (65 % right) weighs
  6.5, Am (52 %) 4.3, Bb/F (34 %) 1.6, F#m/C# (20 %) 1.0.
- **The 0.3 × chance of missing** keeps hard chords coming up now and then, so they can move into the zone.
- **The 0.1** keeps chords you have mastered coming up now and then, so they are not forgotten.
- **The 0.5 / (tries + 1)** gives chords with few tries a little more, so the model learns about them.
- **Never the same root twice in a row**, whatever the weights (C# and Db count as the same root).

In simulation, at round lengths where only a third of chords are in the 50 to 90 % range, about half the picks land
there, against a third for random picking.

The zone is aimed at by choosing chords, not by changing the tempo: if the round is so short that nothing is in
the zone, picking spreads out nearly evenly, and it is the tempo that needs to come down. An automatic tempo, which
would slow down below about 60 % right and speed up above about 80 %, is planned for after the contest.

## What is reported

On the back screen:

| Line | What it is |
|---|---|
| **Ready in 2.1 s** | the typical recognition time of the set's chords: the geometric mean of all their T, so one very slow chord does not swamp it. Shown once any chord of the set has been tried; because of the shared parts it covers chords not yet played too. Lower is better. The headline |
| **Today 7/12 58%** | today's chords right and tried, at whatever round lengths they were |
| **Slowest m7b5 3.4 s** | the quality, key or position (whichever group of chords sharing one takes longest on average) that is slowest for you in this set, once that group has 8 tries: "m7b5", "F#" or "2nd inv" |
| **Inversions 60 bpm 4.0 s rounds** | the set, the tempo, and the round length they give |
| **SECS 7D** chart | the set's typical recognition time on each of the last seven days: shorter bars are faster, the full height is 6 s; a dot is a day the set was not drilled |

### The stats pages

Holding OK opens three pages on the **front** display, where you look while you play (`src/statsview.ts`). OK
turns the page, the wheel moves along its items, Back closes them, Start closes them and plays, and holding Start
changes the set while they are open. All three are for the current set; the back display keeps its usual lines.

The front is 72x16, so a page is one line and a row of small bars: the top line names the selected item, and the
bars below show every item of the page at once.

| Page | Items | The top line reads |
|---|---|---|
| **Types** | each chord quality in the set, and each position in Inversions | `m7b5 62% 3.4s`: you would get m7b5 chords right 62 % of the time at your current round length; their typical recognition time is 3.4 s |
| **Keys** | each root note, C to B | `F# 66% 2.6s` |
| **Trend** | the last 14 days, starting on today | `Today 60% 2.9s`, `Sat: not drilled` |

Every bar is expected share right at the current round length, the trend's days included (worked out from that
day's typical recognition time), so taller is always better. It is not the raw share right, because that mixes easy
long rounds with hard short ones and so cannot be compared from one session to the next. Turn the tempo up and every
bar shortens; practice lengthens them at any tempo. The selected bar is green from 70 %, yellow from 40 %, orange
below; the rest are gray, darker for a group with fewer than 8 tries, whose numbers are still mostly the starting
guesses.

The first version (6 Dec 2026) drew these pages on the back display; the author pointed out that you have to turn the bar
round to see it, so they moved to the front. The back-display version was dropped rather than kept beside it,
because a BUSY Bar app may hold at most 100 elements on its displays at once (beyond that a draw is refused with
"Elements number limit exceeded", measured on the emulator): the drill's screens use about 55, the front stats 29,
and the back pages another 45.

## What is stored

In `localStorage` under the key `progress.v3`, saved about once a minute while playing and on every pause and exit:

- the shared parts: you, the 9 qualities, the 12 keys, the 3 positions, each with the number of results that
  have moved it;
- per chord, by name (`"F#m7"`, `"Am/C"`): times right, times tried, and its own correction;
- per day, the last 14: chords right, chords tried, seconds practiced, and each set's typical ln T that day
  (the chart);
- the streak of days practiced in a row.

Numbers are kept in thousandths as whole numbers. With every chord tried it is a few kilobytes. In testing on the
emulator the app's memory peaked at 114 of its 160 KiB, with the stats pages open.

The earlier model's data (`progress.v2`, and `progress` before it) is not read: those keys held only test play.

## Limits worth knowing

- **It is only as honest as the presses.** The app cannot hear the piano; a press is a claim.
- **"Right" is all or nothing.** Getting three of four notes counts as a miss.
- **Difficulty is assumed to add up.** The model says a chord's cost is its quality's plus its key's plus its
  position's. If F# is hard for you only in minor chords, the chord's own correction has to learn that alone.
- **The parts overlap.** "You" and the qualities can trade a constant between them (every quality a bit higher,
  "you" a bit lower) without changing any chord's time. Nothing depends on the parts' absolute values, only on
  their sums, so this is harmless, but don't read a quality's number on its own as meaningful.
- **Fast chords are estimated less precisely**, because the model drills them less: in testing a 1.0 s chord read
  0.7 to 0.8 s.
- **The constants are judgments** (`SPREAD`, the starting parts, the steps, the weights), chosen to behave
  sensibly in simulation, not fitted to real playing. Real use may show they want tuning.
- **No forgetting with time off.** A chord's number does not drift while you are away; it changes only when you
  play it.

## Checking it

`tools/simulate-model.mjs` runs the real `src/stats.ts` and chord picker against simulated players. Each player has
a true recognition time for every chord, built from their own level and costs per quality, key and position that
deliberately differ from the model's starting guesses (this player finds m7 easy and E awkward), plus noise per
chord, and answers at random by the same S-curve. It reports:

1. **Calibration**: how far the model's times are from the truth after 25, 50, 100, 200 and 400 chords, for the
   app's model and for the earlier one-number-per-chord model, over 20 runs each.
2. **Picking**: with the app's weights, how many picks land where the player gets 50 to 90 % right, against
   random picking.

Run it after changing any constant (add `--picking` for part 2 alone, which is quicker):

```powershell
node tools/simulate-model.mjs
```

On 6 Dec 2026:

| Typical error after | 25 | 50 | 100 | 200 | 400 chords |
|---|---|---|---|---|---|
| Inversions, shared parts | 25–30 % | 24–26 % | 24 % | 21–22 % | 18–22 % |
| Inversions, each chord alone | 61–62 % | 55–56 % | 45–46 % | 35–36 % | 25–26 % |
| Sevenths, shared parts | 29–30 % | 27 % | 24–26 % | 22–24 % | 19–20 % |
| Sevenths, each chord alone | 41–42 % | 39 % | 34–35 % | 28–29 % | 22–23 % |

(Inversions and Sevenths for a player at 1.2 s on C major, 2.5-second rounds; two runs each. A slower player at
4-second rounds showed the same pattern, less sharply.)

Picking, chords 100 to 600: Inversions at 1.6-second rounds, 55 % of picks in the 50 to 90 % range against 37 % for
random picking; Sevenths at 1.8-second rounds, 47 % against 20 %. "Ready in" came out at 1.78 s against a true 1.78 s
and 2.37 s against 2.20 s.

Results vary a little from run to run: the players are random.

## The earlier model, and why it changed

From 5 to 6 Dec 2026 each chord had one recognition time of its own, starting at 3 s with a step of 0.6 shrinking
to 0.15, and a chord's weight was about its chance of being missed (`0.25 + 4 × chance of missing + 1 / (tries + 1)`).
The author pointed out two problems: chords are not equally hard, so a C major and an F#m7b5 should not start in the same
place, and 156 chords each learning alone would take too long to calibrate. Picking by chance of missing also
hammered chords that were hopeless at the current tempo. Shared parts with musical starting points answer the
first two; aiming at the 70 % zone answers the third.
