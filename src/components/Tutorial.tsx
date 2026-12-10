import { useEffect, useRef, useState } from 'react';
import {
  buildRoutes, nearestS, DIAMOND, MERGE, SIGNAL_GEO, type RouteId,
} from '../game/track';
import {
  attemptToggle, computeHint, lever, lockedRoute, pointsReverse, fplPulled, routeDef,
  ROUTE_SIGNALS, SIGNAL_LEVER, type InterlockContext, type LeverState,
} from '../game/interlocking';
import { makeRuntime, type TrainDef, type TrainRuntime } from '../game/trains';
import { bell, clearDing, ensureAudio, leverClack, refusalBuzz } from '../game/audio';
import TrackDiagram, { DiagramLegend } from './TrackDiagram';
import LeverFrame from './LeverFrame';

const PATHS = buildRoutes();

const SIGNAL_S: Record<RouteId, Record<string, number>> = (() => {
  const out = {} as Record<RouteId, Record<string, number>>;
  (Object.keys(ROUTE_SIGNALS) as RouteId[]).forEach((r) => {
    out[r] = {};
    for (const sig of ROUTE_SIGNALS[r]) {
      const geo = SIGNAL_GEO.find((g) => g.id === sig)!;
      out[r][sig] = nearestS(PATHS[r], geo.trackPt);
    }
  });
  return out;
})();

const DIAMOND_S: Record<RouteId, number> = {
  DOWN_MAIN: nearestS(PATHS.DOWN_MAIN, DIAMOND),
  DOWN_BRANCH: nearestS(PATHS.DOWN_BRANCH, DIAMOND),
  UP_MAIN: nearestS(PATHS.UP_MAIN, DIAMOND),
  BRANCH_UP: nearestS(PATHS.BRANCH_UP, DIAMOND),
};
const MERGE_S: Partial<Record<RouteId, number>> = {
  UP_MAIN: nearestS(PATHS.UP_MAIN, MERGE),
  BRANCH_UP: nearestS(PATHS.BRANCH_UP, MERGE),
};

const TRAIN_BRANCH_DOWN: TrainDef = {
  headcode: '2TUT', route: 'DOWN_BRANCH', cls: 'Local', from: 'Westford', to: 'Millbrook',
  spawnAt: 0, schedLabel: '--:--', livery: '#2E6B34', units: 3, cruise: 80,
};
const TRAIN_UP_MAIN: TrainDef = {
  headcode: '1TUT', route: 'UP_MAIN', cls: 'Express', from: 'Eastfield', to: 'Westford',
  spawnAt: 0, schedLabel: '--:--', livery: '#7A1E2B', units: 3, cruise: 88,
};
const FREE_CYCLE: TrainDef[] = [
  { headcode: '1A42', route: 'DOWN_MAIN', cls: 'Express', from: 'Westford', to: 'Eastfield', spawnAt: 0, schedLabel: '--:--', livery: '#7A1E2B', units: 3, cruise: 90 },
  { headcode: '2B17', route: 'UP_MAIN', cls: 'Local', from: 'Eastfield', to: 'Westford', spawnAt: 0, schedLabel: '--:--', livery: '#17616B', units: 3, cruise: 76 },
  { headcode: '2C08', route: 'DOWN_BRANCH', cls: 'Local', from: 'Westford', to: 'Millbrook', spawnAt: 0, schedLabel: '--:--', livery: '#2E6B34', units: 3, cruise: 76 },
  { headcode: '1E55', route: 'BRANCH_UP', cls: 'Express', from: 'Millbrook', to: 'Westford', spawnAt: 0, schedLabel: '--:--', livery: '#5B2A6E', units: 3, cruise: 86 },
];

interface StepMeta { title: string; body: string[] }

const STEPS: StepMeta[] = [
  {
    title: 'Meet the frame',
    body: [
      'This is Ashford Junction, drawn the way a signaller sees it: a cream enamel panel with the track diagram, and a row of brass levers below. Trains enter from Westford (left) and Eastfield (right) on a double-track main line. The Millbrook branch leaves at the top right.',
      'Two things make this junction interesting. The branch crosses the Down Main on a diamond crossing (the white X), then joins the Up Main at a merge. One lever — Points 101 — works both turnouts together, shown as 101A at the diamond and 101B at the merge.',
      'Lever colours are a language: red grips work signals, the black grip works the points, and the blue grip locks them. That is the whole job in one sentence: shift the tracks, lock the path, pull the signals — then clear it all behind the train.',
    ],
  },
  {
    title: 'Shift the tracks — Points 101',
    body: [
      'Pull lever 2 (black) and watch the junction itself change, not just the lever. The bright brass blades throw from one road to the other at both 101A and 101B. The road 101 is set for washes amber; the road it is not set for dims away.',
      'NORMAL (lever back) sets the Main line: Down trains run straight through the diamond to Eastfield. REVERSE (lever pulled) sets the Branch: Down trains diverge at the diamond up to Millbrook, and Branch trains merge into the Up Main.',
      'You are going to set the Branch first, so reverse 101 now.',
    ],
  },
  {
    title: 'Lock the path — FPL 101',
    body: [
      'Points that can wander under a train are a loaded gun, so real frames lock them. Lever 3 (blue) is the facing point lock: pulled, it pins 101 in whichever position it is in — here, set for the Branch.',
      'With the FPL in, most signals over the junction stay locked at DANGER until you throw it. And the points themselves refuse to move. Try it: pull lever 2 again in a moment and feel the interlocking say no. That refusal is the machine doing its job.',
    ],
  },
  {
    title: 'Admit the train — S1',
    body: [
      'Routes are set in two bites: an entry signal lets the train into the junction area, then an advance signal clears it through the part that matters. Entry first, always — the frame insists.',
      'Lever 1 is S1, the Down Home, for trains arriving from Westford. Pull it: the lamp goes green, the semaphore arm drops, and the route begins to lock over the diamond.',
    ],
  },
  {
    title: 'Clear it to the Branch — S3',
    body: [
      'Lever 5 is S3, the advance signal for the Branch road. Pull it and Route B is fully set: the green running-light flows from Westford, over the diamond, and up the branch. A training train, 2TUT, will now arrive from the west and take the branch to Millbrook.',
      'Notice the track circuit flooding red under the train as it moves, and how the train must slow for any signal still at DANGER. It would stop dead at S1 or S3 if you had left them on.',
    ],
  },
  {
    title: 'Watch it run — then clear the road',
    body: [
      'Let 2TUT run its course. As it passes each signal, replace that lever (pull it back to DANGER). The train belongs to the road until it clears, so the frame holds the route — and the points — while it does.',
      'One route at a time is the rule here because every movement fouls the diamond. Until 2TUT is clear and the road is released, no opposing train can be given the junction. Watch the next train wait its turn in real duties.',
    ],
  },
  {
    title: 'Reset 101 for the Main line',
    body: [
      'Clearing a road is the mirror of setting it: advance signal off, entry signal off, FPL out — only then may the points move. Try to jump the queue and the levers refuse, in the correct order, with reasons.',
      'Put 101 back to NORMAL for the Main line. The brass blades will throw back at both turnouts, the amber wash will flood the main lines, and the branch will dim away.',
    ],
  },
  {
    title: 'Set the Up Main road',
    body: [
      'Now the other direction. An Up Main train comes from Eastfield (right) along the bottom line and runs west to Westford, trailing over the merge at 101B and crossing the branch’s path at the diamond.',
      'The recipe is identical, mirrored: FPL in (lever 3), entry S4 (lever 6), advance S6 (lever 8). Points stay NORMAL — the Main road. Set it, and a training express, 1TUT, will run west through the junction.',
    ],
  },
  {
    title: 'Run it home, then release everything',
    body: [
      'Same discipline as before: let the train run, replace each signal as it passes, and only then release the FPL. The frame is free again — no route locked, points free to move.',
      'In the real duty there is no pause between trains: you will release one road while the next train is already approaching its entry signal, listening for the bell.',
    ],
  },
  {
    title: 'You are ready, signaller',
    body: [
      'That is the entire craft: shift the tracks with lever 2, lock the path with the blue FPL, entry signal then advance signal, watch the train through, and clear the road behind it — in that order, every time.',
      'Scoring, for the duty ahead: on time +100 per train, lateness eats 4 points a second, passing a signal at DANGER (a SPAD) −120, and leaving a train standing foul of the diamond −40 as a near-miss. Eight trains, 800 points.',
      'Practise freely below as long as you like — trains will keep coming in rotation — or ring the bell and start the real duty: 06:00, eight booked trains, one diamond to mind.',
    ],
  },
];

interface Msg { text: string; tone: 'info' | 'ok' | 'bad'; seq: number }

export default function Tutorial({ onStartDuty }: { onStartDuty: () => void }) {
  const leversRef = useRef<LeverState>([false, false, false, false, false, false, false, false]);
  const trainRef = useRef<TrainRuntime | null>(null);
  const stepRef = useRef(0);
  const elapsedRef = useRef(0);
  const freeRef = useRef({ active: false, spawned: 0, nextAt: 0 });
  const flagsRef = useRef({ triedPointsLocked: false, spawnedBranch: false, spawnedUp: false });
  const msgRef = useRef<Msg>({ text: 'Training panel live. Follow the steps on the right — the frame is real, and so are its refusals.', tone: 'info', seq: 0 });

  const [, setTick] = useState(0);
  const [step, setStepState] = useState(0);
  const [maxStep, setMaxStep] = useState(0);
  const [freeMode, setFreeMode] = useState(false);
  const [shakingLever, setShakingLever] = useState<number | null>(null);

  const setStep = (i: number) => {
    stepRef.current = i;
    setStepState(i);
    setMaxStep((m) => Math.max(m, i));
  };

  const spawnTrain = (def: TrainDef) => {
    const t = makeRuntime(def, PATHS[def.route].length);
    t.spawned = true;
    trainRef.current = t;
    bell(2);
  };

  const maybeSpawn = () => {
    const s = stepRef.current;
    const lv = leversRef.current;
    if (s === 4 && lever(lv, 5) && !flagsRef.current.spawnedBranch) { spawnTrain(TRAIN_BRANCH_DOWN); flagsRef.current.spawnedBranch = true; }
    if (s === 7 && lever(lv, 8) && !flagsRef.current.spawnedUp) { spawnTrain(TRAIN_UP_MAIN); flagsRef.current.spawnedUp = true; }
    const fr = freeRef.current;
    if (fr.active) {
      const tr = trainRef.current;
      if (!tr || (tr.exited && elapsedRef.current >= fr.nextAt)) {
        spawnTrain(FREE_CYCLE[fr.spawned % FREE_CYCLE.length]);
        fr.spawned += 1;
      }
    }
  };

  const tickSim = (dt: number) => {
    elapsedRef.current += dt;
    maybeSpawn();
    const tr = trainRef.current;
    if (!tr || tr.exited) return;
    const lv = leversRef.current;
    let stopS = Infinity;
    for (const sig of ROUTE_SIGNALS[tr.route]) {
      const sigS = SIGNAL_S[tr.route][sig];
      if (tr.s < sigS && !lever(lv, SIGNAL_LEVER[sig])) stopS = Math.min(stopS, sigS - 42);
    }
    let desired = tr.cruise;
    if (Number.isFinite(stopS)) {
      const dist = Math.max(0, stopS - tr.s);
      desired = Math.min(desired, Math.sqrt(2 * 30 * dist));
      if (dist < 1.5) desired = 0;
    }
    if (desired > tr.speed) tr.speed = Math.min(desired, tr.speed + 36 * dt);
    else tr.speed = Math.max(desired, tr.speed - 115 * dt);
    const prevS = tr.s;
    tr.s += tr.speed * dt;
    for (const sig of ROUTE_SIGNALS[tr.route]) {
      const sigS = SIGNAL_S[tr.route][sig];
      if (prevS < sigS && tr.s >= sigS) tr.passedSigs.add(sig);
    }
    if (tr.s > PATHS[tr.route].length + 90) {
      tr.exited = true;
      clearDing();
      if (freeRef.current.active) freeRef.current.nextAt = elapsedRef.current + 2.5;
    }
  };

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      tickSim(dt);
      setTick((x) => x + 1);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const buildContext = (forLever?: number): InterlockContext => {
    const tr = trainRef.current;
    const active = tr && tr.spawned && !tr.exited ? tr : null;
    let pointsFouled = false;
    let diamondFouledBy: string | null = null;
    let diamondFouledRoute: RouteId | null = null;
    if (active) {
      const tail = active.s - active.consistLength;
      const dS = DIAMOND_S[active.route];
      if (active.s > dS - 55 && tail < dS + 55) {
        pointsFouled = true;
        diamondFouledBy = active.headcode;
        diamondFouledRoute = active.route;
      }
      const ms = MERGE_S[active.route];
      if (ms !== undefined && active.s > ms - 55 && tail < ms + 55) pointsFouled = true;
    }
    let branchConflict: string | null = null;
    if (active) {
      if (forLever === SIGNAL_LEVER.S3 && active.route === 'BRANCH_UP' && active.s < DIAMOND_S.BRANCH_UP + 10) branchConflict = active.headcode;
      if (forLever === SIGNAL_LEVER.S5 && active.route === 'DOWN_BRANCH' && active.s > DIAMOND_S.DOWN_BRANCH - 10) branchConflict = active.headcode;
    }
    const approachLocked: Record<string, boolean> = {};
    for (const sig of Object.keys(SIGNAL_LEVER)) {
      const ss = active ? SIGNAL_S[active.route][sig] : undefined;
      approachLocked[sig] = !!active && ss !== undefined && active.s < ss && ss - active.s < 240 && active.speed > 12;
    }
    return { pointsFouled, diamondFouledBy, diamondFouledRoute, branchConflict, approachLocked };
  };

  const handleLever = (n: number) => {
    ensureAudio();
    const lv = leversRef.current;
    const result = attemptToggle(n, lv, buildContext(n));
    if (result.ok) {
      const next = [...lv];
      next[n - 1] = !next[n - 1];
      leversRef.current = next;
      leverClack(next[n - 1]);
      msgRef.current = { text: result.message, tone: 'ok', seq: msgRef.current.seq + 1 };
      maybeSpawn();
    } else {
      refusalBuzz();
      msgRef.current = { text: result.message, tone: 'bad', seq: msgRef.current.seq + 1 };
      if (n === 2 && fplPulled(lv)) flagsRef.current.triedPointsLocked = true;
      setShakingLever(n);
      window.setTimeout(() => setShakingLever((cur) => (cur === n ? null : cur)), 480);
    }
    setTick((x) => x + 1);
  };

  const levers = leversRef.current;
  const train = trainRef.current;
  const trainLive = train && !train.exited ? train : null;

  const isComplete = (s: number): boolean => {
    switch (s) {
      case 0: return true;
      case 1: return pointsReverse(levers);
      case 2: return fplPulled(levers);
      case 3: return lever(levers, 1);
      case 4: return lever(levers, 5);
      case 5: return !!train && train.route === 'DOWN_BRANCH' && train.exited;
      case 6: return !pointsReverse(levers) && !fplPulled(levers) && !lever(levers, 1) && !lever(levers, 5);
      case 7: return lever(levers, 8);
      case 8: return !!train && train.route === 'UP_MAIN' && train.exited && !lever(levers, 8) && !lever(levers, 6) && !lever(levers, 3);
      default: return true;
    }
  };

  const freeTargetDef = (): TrainDef => {
    const fr = freeRef.current;
    if (trainLive && !trainLive.passedSigs.has(ROUTE_SIGNALS[trainLive.route][1])) {
      return { headcode: trainLive.headcode, route: trainLive.route, cls: trainLive.cls, from: trainLive.from, to: trainLive.to, spawnAt: 0, schedLabel: '--:--', livery: trainLive.livery, units: trainLive.units, cruise: trainLive.cruise };
    }
    return FREE_CYCLE[fr.spawned % FREE_CYCLE.length];
  };

  const hintFor = (s: number): number | null => {
    if (freeMode) {
      const def = freeTargetDef();
      return computeHint(levers, def.route, def.headcode)?.lever ?? null;
    }
    switch (s) {
      case 1: return pointsReverse(levers) ? null : 2;
      case 2: return fplPulled(levers) ? null : 3;
      case 3: return lever(levers, 1) ? null : 1;
      case 4: return lever(levers, 5) ? null : 5;
      case 5: {
        if (!trainLive) return null;
        if (trainLive.passedSigs.has('S3') && lever(levers, 5)) return 5;
        if (trainLive.passedSigs.has('S1') && lever(levers, 1)) return 1;
        return null;
      }
      case 6: {
        for (const n of [5, 1, 3]) if (lever(levers, n)) return n;
        return pointsReverse(levers) ? 2 : null;
      }
      case 7: {
        for (const n of [3, 6, 8]) if (!lever(levers, n)) return n;
        return null;
      }
      case 8: {
        if (!trainLive) {
          for (const n of [8, 6, 3]) if (lever(levers, n)) return n;
          return null;
        }
        if (trainLive.passedSigs.has('S6') && lever(levers, 8)) return 8;
        if (trainLive.passedSigs.has('S4') && lever(levers, 6)) return 6;
        return null;
      }
      default: return null;
    }
  };

  const checklist = (s: number): { label: string; done: boolean }[] => {
    const L = (n: number) => lever(levers, n);
    const passed = (sig: string) => !!train && train.passedSigs.has(sig);
    switch (s) {
      case 0: return [
        { label: 'Find the diamond (white X) and Points 101A on the panel', done: true },
        { label: 'Find Points 101B at the merge into the Up Main', done: true },
        { label: 'Learn the grip colours: red = signals · black = points · blue = lock', done: true },
      ];
      case 1: return [{ label: 'Lever 2 pulled — Points 101 REVERSE (Branch). Watch the brass blades throw', done: pointsReverse(levers) }];
      case 2: return [
        { label: 'Lever 3 pulled — FPL 101 locks the points', done: fplPulled(levers) },
        { label: 'Try lever 2 now — it should refuse (that is the lock working)', done: flagsRef.current.triedPointsLocked },
      ];
      case 3: return [{ label: 'Lever 1 pulled — S1 OFF, arm down, lamp green', done: L(1) }];
      case 4: return [
        { label: 'Lever 5 pulled — S3 OFF, Route B (Down Branch) locked', done: L(5) },
        { label: 'Training train 2TUT arrives from Westford', done: !!train && train.route === 'DOWN_BRANCH' },
      ];
      case 5: return [
        { label: '2TUT passes S1', done: passed('S1') },
        { label: '2TUT passes S3 onto the branch', done: passed('S3') },
        { label: '2TUT clears the panel to Millbrook', done: !!train?.exited },
        { label: 'S3 (5) and S1 (1) replaced as the train passed them', done: !L(5) && !L(1) },
      ];
      case 6: return [
        { label: 'Replace S3 — lever 5', done: !L(5) },
        { label: 'Replace S1 — lever 1', done: !L(1) },
        { label: 'Release the FPL — lever 3', done: !L(3) },
        { label: 'Lever 2 back — Points 101 NORMAL (Main)', done: !pointsReverse(levers) },
      ];
      case 7: return [
        { label: 'Lever 3 — FPL in', done: L(3) },
        { label: 'Lever 6 — S4 Up Home OFF', done: L(6) },
        { label: 'Lever 8 — S6 West Exit OFF (Route C set)', done: L(8) },
      ];
      case 8: return [
        { label: '1TUT passes S4 (entry from Eastfield)', done: passed('S4') },
        { label: '1TUT passes S6 out to Westford', done: passed('S6') },
        { label: '1TUT clears the panel', done: !!train?.exited },
        { label: 'Replace 8 → 6 → 3 to leave the frame free', done: !L(8) && !L(6) && !L(3) },
      ];
      default: return [
        { label: 'Shift the tracks — lever 2', done: true },
        { label: 'Lock the path — lever 3 (blue FPL)', done: true },
        { label: 'Entry signal, then advance signal', done: true },
        { label: 'Clear behind every train: signals → FPL → points', done: true },
      ];
    }
  };

  const objectiveText = (s: number): string => {
    if (freeMode) {
      const def = freeTargetDef();
      const rd = routeDef(def.route);
      return `Free practice — next: ${def.headcode}, ${rd.name}. Recipe: 101 ${rd.points === 'N' ? 'NORMAL' : 'REVERSE'} → FPL (3) → ${rd.entrySignal} (${rd.entryLever}) → ${rd.advanceSignal} (${rd.advanceLever}). Follow the NEXT tag.`;
    }
    switch (s) {
      case 0: return 'Nothing to pull yet — press Next to throw the points.';
      case 1: return pointsReverse(levers) ? 'Done — blades thrown to the Branch. Press Next.' : 'Pull lever 2 (black) to reverse Points 101. Watch the brass blades at the diamond and the merge.';
      case 2: return fplPulled(levers) ? 'Locked. Now try lever 2 — feel it refuse.' : 'Pull lever 3 (blue) to lock 101 for the Branch.';
      case 3: return lever(levers, 1) ? 'S1 is off. Press Next.' : 'Pull lever 1 (red) — S1 Down Home goes OFF.';
      case 4: return lever(levers, 5) ? 'Route B set — 2TUT is on its way. Press Next and watch it run.' : 'Pull lever 5 (red) — S3 Down Branch goes OFF and Route B locks.';
      case 5: return trainLive ? 'Watch 2TUT run. Replace S3 (5) after it passes, then S1 (1).' : '2TUT is clear to Millbrook. Press Next to release the road.';
      case 6: return isComplete(6) ? 'Road released, points NORMAL. Press Next.' : 'Release in order: 5 → 1 → 3, then lever 2 back to NORMAL (Main).';
      case 7: return lever(levers, 8) ? 'Route C set — 1TUT is coming from Eastfield. Press Next.' : 'Mirror image: FPL (3) → S4 (6) → S6 (8). Points stay NORMAL.';
      case 8: return trainLive ? 'Watch 1TUT run west. Replace 8 after S6, 6 after S4, then 3.' : 'Frame free again. Press Next to finish.';
      default: return 'Start the real duty — or keep practising below.';
    }
  };

  const hintLever = freeMode || step === 9 ? hintFor(step) : hintFor(step);
  const meta = STEPS[step];
  const items = checklist(step);
  const msg = msgRef.current;

  const toggleFree = () => {
    ensureAudio();
    const next = !freeMode;
    setFreeMode(next);
    freeRef.current.active = next;
    if (next) {
      trainRef.current = null;
      freeRef.current.spawned = 0;
      freeRef.current.nextAt = elapsedRef.current;
      msgRef.current = { text: 'Free practice — trains will keep coming. Set each road with the full recipe.', tone: 'info', seq: msgRef.current.seq + 1 };
    } else {
      trainRef.current = null;
      msgRef.current = { text: 'Free practice off. Back to the steps.', tone: 'info', seq: msgRef.current.seq + 1 };
    }
    setTick((x) => x + 1);
  };

  const resetTutorial = () => {
    leversRef.current = [false, false, false, false, false, false, false, false];
    trainRef.current = null;
    elapsedRef.current = 0;
    flagsRef.current = { triedPointsLocked: false, spawnedBranch: false, spawnedUp: false };
    freeRef.current = { active: false, spawned: 0, nextAt: 0 };
    setFreeMode(false);
    msgRef.current = { text: 'Training panel reset. Frame free — no route set.', tone: 'info', seq: msgRef.current.seq + 1 };
    setStep(0);
    setMaxStep(0);
    setTick((x) => x + 1);
  };

  return (
    <div className="appShell tutorialPage">
      <header className="topBar">
        <div className="brand">
          <span className="brandSignals" aria-hidden="true"><i className="dot r" /><i className="dot g" /></span>
          <div>
            <h1>SIGNALBOX</h1>
            <p>Lever School · Ashford Junction training panel</p>
          </div>
        </div>
        <div className="hud">
          <div className="hudPlate"><span className="hudLabel">Lesson</span><strong className="mono">{Math.min(step + 1, 10)}/10</strong></div>
          <button type="button" className="hudBtn" onClick={resetTutorial} title="Restart the tutorial">Restart lesson</button>
          <button type="button" className="hudBtn active" onClick={onStartDuty} title="Skip the tutorial and go to the real duty">Skip to duty →</button>
        </div>
      </header>

      <main className="tutorialGrid">
        <section className="enamelPanel">
          <span className="screw tl" /><span className="screw tr" /><span className="screw bl" /><span className="screw br" />
          <div className="panelHeader tutHeader">
            <div className="enamelSign">
              <h2>TRAINING PANEL</h2>
              <p>Ashford Jcn · exercise road · real interlocking</p>
            </div>
            <div className={`messageLamp tone-${msg.tone}`} key={msg.seq} role="status" aria-live="polite">
              <span className="lampDot" />
              <span>{msg.tone === 'bad' ? `INTERLOCKING REFUSES — ${msg.text}` : msg.text}</span>
            </div>
          </div>
          <div className="diagramWrap">
            <TrackDiagram paths={PATHS} trains={trainRef.current ? [trainRef.current] : []} levers={levers} diamondFouling={false} />
          </div>
          <DiagramLegend />
          <LeverFrame levers={levers} onLever={handleLever} hintLever={hintLever} shakingLever={shakingLever} locked={lockedRoute(levers)} />
        </section>

        <aside className="tutorialCard">
          <div className="tutProgress" aria-label="Tutorial steps">
            {STEPS.map((s, i) => (
              <button
                key={s.title}
                type="button"
                className={`tutStepItem${i === step ? ' current' : ''}${i < maxStep || isComplete(i) ? ' done' : ''}`}
                disabled={i > maxStep}
                onClick={() => setStep(i)}
              >
                <span className="tutStepNo">{i + 1}</span>
                <span>{s.title}</span>
              </button>
            ))}
          </div>

          <div className="tutBody">
            <p className="overlayEyebrow">Step {step + 1} of 10</p>
            <h3>{meta.title}</h3>
            {meta.body.map((p, i) => <p key={i}>{p}</p>)}

            <div className="tutObjective">
              <span className="hudLabel">Your move</span>
              <strong>{objectiveText(step)}</strong>
            </div>

            <ul className="tutChecks">
              {items.map((c, i) => (
                <li key={i} className={c.done ? 'done' : ''}>
                  <span className="tutCheckBox">{c.done ? '✓' : ''}</span>
                  <span>{c.label}</span>
                </li>
              ))}
            </ul>

            {freeMode && (
              <div className="tutFreeBox">
                <span className="hudLabel">Free practice running</span>
                <p>
                  {trainLive
                    ? `${trainLive.headcode} is on the panel (${routeDef(trainLive.route).name}) — set its road if you haven't, then clear behind it.`
                    : 'Next practice train is due in a breath — pre-set its road.'}
                </p>
                <button type="button" className="hudBtn tutSmallBtn" onClick={toggleFree}>Stop free practice</button>
              </div>
            )}

            <div className="tutNav">
              <button type="button" className="hudBtn tutNavBtn" disabled={step === 0} onClick={() => setStep(Math.max(0, step - 1))}>← Back</button>
              {step < 9 ? (
                <button
                  type="button"
                  className="brassBtn tutNextBtn"
                  disabled={!isComplete(step) || freeMode}
                  onClick={() => setStep(Math.min(9, step + 1))}
                >
                  {step === 4 ? 'Next — watch it run →' : step === 7 ? 'Next — run it home →' : 'Next step →'}
                </button>
              ) : (
                <button type="button" className="brassBtn tutNextBtn" onClick={onStartDuty}>Ring the bell — begin duty</button>
              )}
            </div>
            {step === 9 && !freeMode && (
              <button type="button" className="hudBtn tutFreeBtn" onClick={toggleFree}>Practise freely first — endless training trains</button>
            )}
            <p className="tutFine">Complete each “Your move” with the levers below the panel. Wrong order? The frame refuses and tells you why — that is learning, not failure. Keys 1–8 also work.</p>
          </div>
        </aside>
      </main>
    </div>
  );
}
