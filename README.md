# Signalbox

A lever-frame interlocking game. You are the signaller at **Ashford Junction**:
trains arrive on a timetable, and you pull levers to set the points and signals.
Real interlocking logic refuses anything that would put two trains on one piece
of road — every lever that says no is the machine keeping you honest.

Cream enamel panel, brass levers, synthesized signal-box bells (no audio files).

## Play

```sh
npm install
npm run dev        # http://localhost:5173
npm run build      # production build into dist/
```

The game opens on the **Lever School tutorial** — a separate training screen
with its own panel and frame. Ten short steps teach you to shift the tracks
(points blades throw at both turnouts), lock the path with the FPL (try moving
the points and feel the refusal), set entry then advance signals, run training
trains through, and clear the road behind them — finishing with an endless
free-practice mode. Skippable at any time; the in-game **Tutorial** button
reopens it (the duty pauses while you learn).

Click a lever, or press keys **1–8**. Sound on for bells, clacks and refusals.

**The frame** (left to right): S1 Down Home · Points 101 · FPL 101 ·
S2 Down Main · S3 Down Branch · S4 Up Home · S5 Branch Up · S6 West Exit

**Setting a route** — one route at a time, because every route fouls the
diamond crossing. Points first, FPL (blue) to lock them, entry signal, then
advance signal. After the train clears: signals off, FPL out, next road.

| Route | Movement | Levers | Points 101 |
|---|---|---|---|
| A | Down Main — Westford → Eastfield | S1 · S2 | MAIN |
| B | Down Branch — Westford → Millbrook | S1 · S3 | BRANCH |
| C | Up Main — Eastfield → Westford | S4 · S6 | MAIN |
| D | Branch Up — Millbrook → Westford | S5 · S6 | BRANCH |

**Scoring** — on time +100 · late trains lose 4 pts/sec · SPAD (passing a
signal at danger) −120 · standing foul of the diamond −40. Eight trains,
800 points, grades C → S.

## How the interlocking works

- Points 101 cannot move with the FPL in, any signal off, or a train fouling.
- Signals stay locked until the FPL is pulled and the points face their route.
- Only one route can be set — everything crosses the diamond.
- Approach locking holds a signal a train is running toward at speed.
- The branch is a single line: opposing movements refuse each other.
- Trains brake for red signals; leave a train standing foul of the diamond
  and it counts as a near-miss.

## Layout

- `src/game/track.ts` — junction geometry: double-track main, branch,
  diamond crossing, coupled points 101A/101B, signal positions.
- `src/game/interlocking.ts` — the route-locking table as code: lever rules,
  refusals, hint engine.
- `src/game/trains.ts` — the 8-train timetable and train physics data.
- `src/game/audio.ts` — WebAudio bells, lever clacks, refusal buzzes.
- `src/components/` — track diagram (SVG), lever frame, timetable,
  route-locking table and box log, plus the tutorial screen.
- The diagram shows the tracks themselves moving: brass turnout blades lie on
  the road 101 is set for, the selected road washes amber while the other road
  dims, semaphore arms drop as signals come off, locked routes flow green,
  and occupied track circuits flood red.

First slice: one double-track junction, 8 trains, full route locking.
