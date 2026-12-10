import { useEffect, useRef, useState } from 'react';
import { nearestS } from '../game/track';
import {
  attemptToggle, computeHint, lever, lockedRoutes, pointsReverse, fplPulled, routeById,
  type InterlockContext, type LeverState,
} from '../game/interlocking';
import { ASHFORD, buildZoneIndex, getJunction, getJunctionPaths, zonesOverlappedBy, type JunctionDef } from '../game/junctions';
import { makeRuntime, type TrainDef, type TrainRuntime } from '../game/trains';
import { bell, clearDing, ensureAudio, leverClack, refusalBuzz } from '../game/audio';
import TrackDiagram, { DiagramLegend } from './TrackDiagram';
import LeverFrame from './LeverFrame';

const signalSCache = new Map<string, Record<string, Record<string, number>>>();
function signalSFor(j: JunctionDef): Record<string, Record<string, number>> {
  let cached = signalSCache.get(j.id);
  if (cached) return cached;
  const paths = getJunctionPaths(j);
  const out: Record<string, Record<string, number>> = {};
  for (const route of j.routes) {
    out[route.id] = {};
    for (const sig of j.signals) {
      if (sig.routes.includes(route.id)) out[route.id][sig.id] = nearestS(paths[route.id], sig.geo.trackPt);
    }
  }
  signalSCache.set(j.id, out);
  return out;
}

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

const TRAIN_KINGS_CROSS: TrainDef = {
  headcode: '2K01', route: 'DOWN_CROSS', cls: 'Local', from: 'Westfield', to: 'Eastport',
  spawnAt: 0, schedLabel: '--:--', livery: '#17616B', units: 3, cruise: 76,
};
const TRAIN_KINGS_DOWN: TrainDef = {
  headcode: '1K02', route: 'DOWN_MAIN', cls: 'Express', from: 'Westfield', to: 'Eastport',
  spawnAt: 0, schedLabel: '--:--', livery: '#7A1E2B', units: 3, cruise: 88,
};
const TRAIN_KINGS_UP: TrainDef = {
  headcode: '2K03', route: 'UP_MAIN', cls: 'Local', from: 'Eastport', to: 'Westfield',
  spawnAt: 0, schedLabel: '--:--', livery: '#274E7D', units: 3, cruise: 76,
};
const TRAIN_PORT_BRANCH: TrainDef = {
  headcode: '2P01', route: 'DOWN_BRANCH', cls: 'Local', from: 'Westfield', to: 'Millbrook',
  spawnAt: 0, schedLabel: '--:--', livery: '#2E6B34', units: 3, cruise: 76,
};
const TRAIN_PORT_SIDING: TrainDef = {
  headcode: '6P02', route: 'UP_SIDING', cls: 'Freight', from: 'Eastport', to: 'Portside Sidings',
  spawnAt: 0, schedLabel: '--:--', livery: '#5C5548', units: 4, cruise: 58,
};

function freeCycleFor(j: JunctionDef): TrainDef[] {
  if (j.id === 'ashford') return FREE_CYCLE;
  return j.routes.map((r) => ({
    headcode: `2${r.code}99`, route: r.id, cls: 'Local',
    from: r.fromStation, to: r.toStation, spawnAt: 0, schedLabel: '--:--',
    livery: '#17616B', units: 3, cruise: 78,
  }));
}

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
    title: 'One recipe, three boxes',
    body: [
      'You have learned the whole craft on Ashford: shift the tracks, lock the path, entry then advance, watch it through, clear behind it. Every junction in Signalbox works exactly that way — what changes is the track layout, which roads conflict, and how the points are coupled.',
      'There are three boxes on the road now. Ashford (the diamond, where everything fouls everything). Kingsway Crossing (a scissors crossover between the mains — next lesson). And Portside (twin turnouts — one lever sets the branch and the sidings together). Complete each junction in the real duty to unlock the next in your career book.',
      'Press Next and the training panel becomes Kingsway. Watch how the same eight levers mean a crossover here: lever 5 is the Down Crossover signal, lever 7 clears Up trains out of the crossover to the west.',
    ],
  },
  {
    title: 'Kingsway — cross over with 104',
    body: [
      'At Kingsway the points (104) sit between the two main lines. NORMAL gives you both mains straight through — and both can run at once. REVERSE connects the lines with the diagonal crossover: a Down train can cross to the Up line heading east, or an Up train cross to the Down line heading west. Never both — the diagonal is one piece of road.',
      'Set the crossover road for a Down train: reverse 104 (lever 2), lock it (lever 3), S1 in (lever 1), then S3 (lever 5) — the Down Crossover advance. A training train will cross from the Down line to the Up line in front of you. Watch the brass blades at both crossover ends throw together.',
    ],
  },
  {
    title: 'Kingsway — run the mains in parallel',
    body: [
      'Here is the crossover box’s party trick. With 104 NORMAL, a Down train on the top line and an Up train on the bottom line do not conflict at all — the frame will happily lock Route A and Route C at the same time. Release the crossover road first (signals off in order, FPL out, points back to NORMAL), then set BOTH main roads: S1+S2 for the Down, S4+S6 for the Up.',
      'Two training trains will run through together in opposite directions. This is where Kingsway earns its keep on a busy duty: parallel moves double your throughput — if you set them up before the trains arrive.',
    ],
  },
  {
    title: 'Portside — one lever, two turnouts',
    body: [
      'Portside is a night box with two separate turnouts worked by one coupled lever (107): at the top, the Millbrook branch leaves the Down line; at the bottom, the freight sidings leave the Up line. REVERSE 107 sets both alternative roads at once — branch for Down trains, sidings for Up trains — and they do not conflict with each other.',
      'Set the full parallel move: FPL in, then S1+S3 for a branch train AND S4+S5 for a siding train. Both training trains will run at once, one to Millbrook, one into the sidings under the lights. In the real duty, siding moves are where your freight trains hide while the mains stay clear.',
    ],
  },
  {
    title: 'The busy box — traffic, weather, possessions',
    body: [
      'Real duties are not eight tidy trains. At the briefing desk you will choose the junction and the length of duty — Standard (8 trains), Rush Hour (12), or Marathon (16) — dealt fresh from a timetable seed every duty, so no two shifts are quite alike. Reroll the seed at the desk if you fancy a different hand.',
      'Three more things arrive with the busy box. Weather: rain lengthens braking distances and fog slows approaches, so signal early. Engineering possessions: a road can be closed for part of the duty — its signals will refuse at the frame until the work clears, so plan around it. And relief trains: an extra mid-duty service worth a +50 bonus if you keep it to time.',
      'Try it now: start free practice below. Trains will keep coming in rotation on this junction — set each road with the full recipe, clear behind each train, and watch for the weather and possession notices in the log when they appear in real duties.',
    ],
  },
  {
    title: 'You are ready, signaller',
    body: [
      'That is the complete craft across all three boxes: shift the tracks with lever 2, lock the path with the blue FPL, entry signal then advance signal, watch the train through, and clear the road behind it — in that order, every time. The junctions differ in layout and conflicts; the discipline never does.',
      'Your career book remembers: complete Ashford to unlock Kingsway, complete Kingsway to unlock Portside, and your best score on every duty is kept. Put your name on the frame at the briefing desk — it signs your handback certificate. Scoring per train: on time +100 (relief +50), lateness −4/sec, a SPAD −120, standing foul −40.',
      'Ring the bell and take a real duty: choose your junction, your pattern, read the forecast — and mind the junction.',
    ],
  },
];

interface Msg { text: string; tone: 'info' | 'ok' | 'bad'; seq: number }

export default function Tutorial({ onStartDuty }: { onStartDuty: () => void }) {
  const leversRef = useRef<LeverState>([false, false, false, false, false, false, false, false]);
  const trainsRef = useRef<TrainRuntime[]>([]);
  const junctionRef = useRef<JunctionDef>(ASHFORD);
  const stepRef = useRef(0);
  const elapsedRef = useRef(0);
  const freeRef = useRef<{ active: boolean; spawned: number; nextAt: number; cycle: TrainDef[]; exitedCount: number }>(
    { active: false, spawned: 0, nextAt: 0, cycle: FREE_CYCLE, exitedCount: 0 },
  );
  const flagsRef = useRef({
    triedPointsLocked: false, spawnedBranch: false, spawnedUp: false,
    kingsCross: false, kingsDown: false, kingsUp: false, portBranch: false, portSiding: false,
  });
  const msgRef = useRef<Msg>({ text: 'Training panel live. Follow the steps on the right — the frame is real, and so are its refusals.', tone: 'info', seq: 0 });

  const [, setTick] = useState(0);
  const [step, setStepState] = useState(0);
  const [maxStep, setMaxStep] = useState(0);
  const [freeMode, setFreeMode] = useState(false);
  const [shakingLever, setShakingLever] = useState<number | null>(null);
  const [junctionId, setJunctionIdState] = useState('ashford');

  const switchJunction = (id: string) => {
    const j = getJunction(id);
    junctionRef.current = j;
    setJunctionIdState(j.id);
    leversRef.current = [false, false, false, false, false, false, false, false];
    trainsRef.current = [];
    flagsRef.current = {
      triedPointsLocked: false, spawnedBranch: false, spawnedUp: false,
      kingsCross: false, kingsDown: false, kingsUp: false, portBranch: false, portSiding: false,
    };
    freeRef.current = { active: false, spawned: 0, nextAt: 0, cycle: freeCycleFor(j), exitedCount: 0 };
    setFreeMode(false);
    msgRef.current = { text: `Panel changed to ${j.name} — ${j.subtitle}. Frame free, no route set.`, tone: 'info', seq: msgRef.current.seq + 1 };
    setTick((x) => x + 1);
  };

  const setStep = (i: number) => {
    const desired = i <= 8 ? 'ashford' : i <= 11 ? 'kingsway' : 'portside';
    if (junctionRef.current.id !== desired) switchJunction(desired);
    stepRef.current = i;
    setStepState(i);
    setMaxStep((m) => Math.max(m, i));
    setTick((x) => x + 1);
  };

  const spawnTrain = (def: TrainDef) => {
    const j = junctionRef.current;
    const t = makeRuntime(def, getJunctionPaths(j)[def.route].length);
    t.spawned = true;
    trainsRef.current.push(t);
    if (def.cls === 'Freight') bell(1, 1175);
    else if (def.cls === 'Express') bell(3, 1568);
    else bell(2, 1568);
  };

  const maybeSpawn = () => {
    const s = stepRef.current;
    const lv = leversRef.current;
    const has = (route: string) => trainsRef.current.some((t) => t.route === route);
    if (s === 4 && lever(lv, 5) && !has('DOWN_BRANCH')) spawnTrain(TRAIN_BRANCH_DOWN);
    if (s === 7 && lever(lv, 8) && !has('UP_MAIN')) spawnTrain(TRAIN_UP_MAIN);
    if (s === 10 && lever(lv, 5) && !has('DOWN_CROSS')) spawnTrain(TRAIN_KINGS_CROSS);
    if (s === 11 && lever(lv, 1) && lever(lv, 4) && lever(lv, 6) && lever(lv, 8)) {
      if (!has('DOWN_MAIN')) spawnTrain(TRAIN_KINGS_DOWN);
      if (!has('UP_MAIN')) spawnTrain(TRAIN_KINGS_UP);
    }
    if (s === 12 && lever(lv, 1) && lever(lv, 5) && lever(lv, 6) && lever(lv, 7)) {
      if (!has('DOWN_BRANCH')) spawnTrain(TRAIN_PORT_BRANCH);
      if (!has('UP_SIDING')) spawnTrain(TRAIN_PORT_SIDING);
    }
    const fr = freeRef.current;
    if (fr.active) {
      const anyLive = trainsRef.current.some((t) => !t.exited);
      if (!anyLive && elapsedRef.current >= fr.nextAt) {
        trainsRef.current = trainsRef.current.filter((t) => !t.exited);
        spawnTrain(fr.cycle[fr.spawned % fr.cycle.length]);
        fr.spawned += 1;
      }
    }
  };

  const tickSim = (dt: number) => {
    elapsedRef.current += dt;
    maybeSpawn();
    const j = junctionRef.current;
    const paths = getJunctionPaths(j);
    const sigSAll = signalSFor(j);
    const lv = leversRef.current;
    for (const tr of trainsRef.current) {
      if (tr.exited) continue;
      let stopS = Infinity;
      for (const sig of j.signals.filter((x) => x.routes.includes(tr.route))) {
        const sigS = sigSAll[tr.route][sig.id];
        if (tr.s < sigS && !lever(lv, sig.lever)) stopS = Math.min(stopS, sigS - 42);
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
      for (const sig of j.signals.filter((x) => x.routes.includes(tr.route))) {
        const sigS = sigSAll[tr.route][sig.id];
        if (prevS < sigS && tr.s >= sigS) tr.passedSigs.add(sig.id);
      }
      if (tr.s > paths[tr.route].length + 90) {
        tr.exited = true;
        clearDing();
        if (freeRef.current.active) {
          freeRef.current.exitedCount += 1;
          if (!trainsRef.current.some((x) => !x.exited)) freeRef.current.nextAt = elapsedRef.current + 2.5;
        }
      }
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

  const buildContext = (): InterlockContext => {
    const j = junctionRef.current;
    const paths = getJunctionPaths(j);
    const zoneIndex = buildZoneIndex(j, paths);
    const sigSAll = signalSFor(j);
    const activeTrains = trainsRef.current.filter((t) => t.spawned && !t.exited);
    const foulingTrains = activeTrains
      .map((t) => ({ headcode: t.headcode, route: t.route, zones: zonesOverlappedBy(t, j, zoneIndex) }))
      .filter((t) => t.zones.length > 0);
    const approachLocked: Record<string, boolean> = {};
    for (const sig of j.signals) {
      approachLocked[sig.id] = activeTrains.some((t) => {
        const ss = sigSAll[t.route]?.[sig.id];
        return ss !== undefined && t.s < ss && ss - t.s < 240 && t.speed > 12;
      });
    }
    return { foulingTrains, approachLocked, possessionRoutes: new Set() };
  };

  const handleLever = (n: number) => {
    ensureAudio();
    const lv = leversRef.current;
    const result = attemptToggle(n, lv, buildContext(), junctionRef.current);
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
  const junction = getJunction(junctionId);
  const trainsNow = trainsRef.current;
  const train = trainsNow.find((t) => !t.exited) ?? trainsNow[trainsNow.length - 1] ?? null;
  const trainLive = train && !train.exited ? train : null;
  const byRoute = (id: string) => trainsNow.find((t) => t.route === id);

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
      case 9: return true;
      case 10: return !!byRoute('DOWN_CROSS')?.exited;
      case 11: return !!byRoute('DOWN_MAIN')?.exited && !!byRoute('UP_MAIN')?.exited
        && !lever(levers, 1) && !lever(levers, 4) && !lever(levers, 6) && !lever(levers, 8) && !lever(levers, 3);
      case 12: return !!byRoute('DOWN_BRANCH')?.exited && !!byRoute('UP_SIDING')?.exited
        && !lever(levers, 1) && !lever(levers, 5) && !lever(levers, 6) && !lever(levers, 7) && !lever(levers, 3);
      case 13: return freeRef.current.exitedCount >= 1;
      default: return true;
    }
  };

  const freeTargetDef = (): TrainDef => {
    const fr = freeRef.current;
    if (trainLive && !trainLive.passedSigs.has(routeById(junction, trainLive.route).advanceSignal)) {
      return { headcode: trainLive.headcode, route: trainLive.route, cls: trainLive.cls, from: trainLive.from, to: trainLive.to, spawnAt: 0, schedLabel: '--:--', livery: trainLive.livery, units: trainLive.units, cruise: trainLive.cruise };
    }
    return fr.cycle[fr.spawned % fr.cycle.length];
  };

  const hintFor = (s: number): number | null => {
    if (freeMode) {
      const def = freeTargetDef();
      return computeHint(levers, def.route, def.headcode, junction)?.lever ?? null;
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
      case 10: {
        for (const [n, to] of [[2, true], [3, true], [1, true], [5, true]] as const) if (lever(levers, n) !== to) return n;
        return null;
      }
      case 11: {
        const d0 = byRoute('DOWN_MAIN');
        const u0 = byRoute('UP_MAIN');
        if (d0 || u0) {
          const d = d0;
          const u = u0;
          // After the trains: replace signals (advance first), FPL last.
          if ((!d || d.exited) && (!u || u.exited)) {
            for (const n of [8, 6, 4, 1, 3]) if (lever(levers, n)) return n;
            return null;
          }
          if (d && !d.exited) {
            if (d.passedSigs.has('S2') && lever(levers, 4)) return 4;
            if (d.passedSigs.has('S1') && lever(levers, 1)) return 1;
          }
          if (u && !u.exited) {
            if (u.passedSigs.has('S6') && lever(levers, 8)) return 8;
            if (u.passedSigs.has('S4') && lever(levers, 6)) return 6;
          }
          return null;
        }
        // Setup is two phases (release crossover, then set both mains) —
        // levers 1 and 3 appear in both, so hint by phase, not by list scan.
        if (pointsReverse(levers)) {
          if (lever(levers, 5)) return 5;
          if (lever(levers, 1)) return 1;
          if (lever(levers, 3)) return 3;
          return 2;
        }
        if (!lever(levers, 3)) return 3;
        if (!lever(levers, 1)) return 1;
        if (!lever(levers, 4)) return 4;
        if (!lever(levers, 6)) return 6;
        if (!lever(levers, 8)) return 8;
        return null;
      }
      case 12: {
        const b0 = byRoute('DOWN_BRANCH');
        const s0 = byRoute('UP_SIDING');
        if (b0 || s0) {
          const b = b0;
          const s = s0;
          if ((!b || b.exited) && (!s || s.exited)) {
            for (const n of [5, 7, 1, 6, 3]) if (lever(levers, n)) return n;
            return null;
          }
          if (b && !b.exited) {
            if (b.passedSigs.has('S3') && lever(levers, 5)) return 5;
            if (b.passedSigs.has('S1') && lever(levers, 1)) return 1;
          }
          if (s && !s.exited) {
            if (s.passedSigs.has('S5') && lever(levers, 7)) return 7;
            if (s.passedSigs.has('S4') && lever(levers, 6)) return 6;
          }
          return null;
        }
        const seq: [number, boolean][] = [[2, true], [3, true], [1, true], [5, true], [6, true], [7, true]];
        for (const [n, to] of seq) if (lever(levers, n) !== to) return n;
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
      case 9: return [
        { label: 'Ashford — diamond crossing: every route conflicts', done: true },
        { label: 'Kingsway — crossover: mains can run in parallel', done: true },
        { label: 'Portside — twin turnouts, parallel branch + sidings', done: true },
      ];
      case 10: return [
        { label: 'Lever 2 — Points 104 REVERSE (crossover)', done: L(2) },
        { label: 'Lever 3 — FPL 104 in', done: L(3) },
        { label: 'Lever 1 — S1 Down Home OFF', done: L(1) },
        { label: 'Lever 5 — S3 Down Crossover OFF', done: L(5) },
        { label: 'Training train crosses Down → Up line through the diagonal', done: !!byRoute('DOWN_CROSS')?.passedSigs.has('S3') },
        { label: 'Train clears eastbound on the Up line', done: !!byRoute('DOWN_CROSS')?.exited },
      ];
      case 11: return [
        { label: 'Release crossover road: 5 → 1 → 3, points 2 NORMAL', done: !L(5) && !L(1) && !L(3) && !L(2) },
        { label: 'Route A set: FPL (3) · S1 (1) · S2 (4)', done: L(3) && L(1) && L(4) },
        { label: 'Route C set alongside: S4 (6) · S6 (8)', done: L(6) && L(8) },
        { label: 'Both trains pass their advance signals', done: !!byRoute('DOWN_MAIN')?.passedSigs.has('S2') && !!byRoute('UP_MAIN')?.passedSigs.has('S6') },
        { label: 'Both trains clear at the same time', done: !!byRoute('DOWN_MAIN')?.exited && !!byRoute('UP_MAIN')?.exited },
        { label: 'Replace 8 → 6 → 4 → 1 → 3 to free the frame', done: !L(8) && !L(6) && !L(4) && !L(1) && !L(3) },
      ];
      case 12: return [
        { label: 'Lever 2 — Points 107 REVERSE (branch + sidings)', done: L(2) },
        { label: 'Lever 3 — FPL 107 in', done: L(3) },
        { label: 'Branch road: S1 (1) · S3 (5)', done: L(1) && L(5) },
        { label: 'Sidings road alongside: S4 (6) · S5 (7)', done: L(6) && L(7) },
        { label: 'Branch train clears to Millbrook', done: !!byRoute('DOWN_BRANCH')?.exited },
        { label: 'Siding train clears into the sidings', done: !!byRoute('UP_SIDING')?.exited },
        { label: 'Replace all signals (5·7·1·6) then FPL (3)', done: !L(5) && !L(7) && !L(1) && !L(6) && !L(3) },
      ];
      case 13: return [
        { label: 'Duties come in Standard (8), Rush Hour (12), Marathon (16) — dealt fresh each seed', done: true },
        { label: 'Weather and possessions change the road — read the forecast at the desk', done: true },
        { label: 'Free practice: clear one full training train', done: freeRef.current.exitedCount >= 1 },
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
      const rd = routeById(junction, def.route);
      return `Free practice — next: ${def.headcode}, ${rd.name}. Recipe: ${junction.pointsId} ${rd.points === 'N' ? 'NORMAL' : 'REVERSE'} → FPL (3) → ${rd.entrySignal} (${rd.entryLever}) → ${rd.advanceSignal} (${rd.advanceLever}). Follow the NEXT tag.`;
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
      case 8: return trainLive ? 'Watch 1TUT run west. Replace 8 after S6, 6 after S4, then 3.' : 'Frame free again. Press Next to tour the other junctions.';
      case 9: return 'Press Next — the panel becomes Kingsway Crossing.';
      case 10: {
        const cross = byRoute('DOWN_CROSS');
        if (cross && !cross.exited) return 'Watch 2K01 cross from the Down line to the Up line through the diagonal.';
        return 'Crossover recipe: 104 REVERSE (2) → FPL (3) → S1 (1) → S3 (5). Follow the NEXT tag.';
      }
      case 11: {
        const d = byRoute('DOWN_MAIN');
        const u = byRoute('UP_MAIN');
        if (d && u && !d.exited && !u.exited) return 'Both main roads are locked together — watch the trains pass each other.';
        if (d?.exited && u?.exited) return 'Both clear. Replace 8 → 6 → 4 → 1 → 3 to free the frame, then Next to Portside.';
        return 'Release the crossover (5→1→3), points NORMAL (2), then set BOTH mains: 3→1→4 and 6→8.';
      }
      case 12: {
        const b = byRoute('DOWN_BRANCH');
        const s = byRoute('UP_SIDING');
        if (b && s && !b.exited && !s.exited) return 'Branch and sidings roads locked together — two trains, opposite ends of the box.';
        if (b?.exited && s?.exited) return 'Both clear. Replace the signals, then the FPL, then Next.';
        return 'Parallel recipe: 107 REVERSE (2) → FPL (3) → branch 1+5 and sidings 6+7. Follow the NEXT tag.';
      }
      case 13: return freeMode
        ? 'Free practice is running — clear one full train with the recipe, then Next.'
        : 'Start free practice with the button below, then clear one train end to end.';
      default: return 'Start the real duty — or keep practising below.';
    }
  };

  const hintLever = freeMode || step === 9 ? hintFor(step) : hintFor(step);
  const tutFoulActive = trainsNow.some(
    (t) => !t.exited && t.speed < 6 && zonesOverlappedBy(t, junction, buildZoneIndex(junction, getJunctionPaths(junction))).length > 0,
  );
  const meta = STEPS[step];
  const items = checklist(step);
  const msg = msgRef.current;

  const toggleFree = () => {
    ensureAudio();
    const next = !freeMode;
    setFreeMode(next);
    freeRef.current.active = next;
    if (next) {
      trainsRef.current = trainsRef.current.filter((t) => !t.exited);
      freeRef.current.cycle = freeCycleFor(junctionRef.current);
      freeRef.current.spawned = 0;
      freeRef.current.exitedCount = 0;
      freeRef.current.nextAt = elapsedRef.current;
      msgRef.current = { text: `Free practice at ${junctionRef.current.name} — trains will keep coming. Set each road with the full recipe.`, tone: 'info', seq: msgRef.current.seq + 1 };
    } else {
      trainsRef.current = [];
      msgRef.current = { text: 'Free practice off. Back to the steps.', tone: 'info', seq: msgRef.current.seq + 1 };
    }
    setTick((x) => x + 1);
  };

  const resetTutorial = () => {
    switchJunction('ashford');
    elapsedRef.current = 0;
    msgRef.current = { text: 'Training panel reset to Ashford. Frame free — no route set.', tone: 'info', seq: msgRef.current.seq + 1 };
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
            <p>Lever School · {junction.name} training panel</p>
          </div>
        </div>
        <div className="hud">
          <div className="hudPlate"><span className="hudLabel">Lesson</span><strong className="mono">{step + 1}/{STEPS.length}</strong></div>
          <button type="button" className="hudBtn" onClick={resetTutorial} title="Restart the tutorial">Restart lesson</button>
          <button type="button" className="hudBtn active" onClick={onStartDuty} title="Skip the tutorial and go to the real duty">Skip to duty →</button>
        </div>
      </header>

      <main className="tutorialGrid">
        <section className={`enamelPanel theme-${junction.theme}`}>
          <span className="screw tl" /><span className="screw tr" /><span className="screw bl" /><span className="screw br" />
          <div className="panelHeader tutHeader">
            <div className="enamelSign">
              <h2>TRAINING PANEL</h2>
              <p>{junction.name} · exercise road · real interlocking</p>
            </div>
            <div className={`messageLamp tone-${msg.tone}`} key={msg.seq} role="status" aria-live="polite">
              <span className="lampDot" />
              <span>{msg.tone === 'bad' ? `INTERLOCKING REFUSES — ${msg.text}` : msg.text}</span>
            </div>
          </div>
          <div className={`diagramWrap theme-${junction.theme}`}>
            <TrackDiagram junction={junction} paths={getJunctionPaths(junction)} trains={trainsNow} levers={levers} foulActive={tutFoulActive} />
          </div>
          <DiagramLegend />
          <LeverFrame levers={levers} meta={junction.leverMeta} onLever={handleLever} hintLever={hintLever} shakingLever={shakingLever} lockedCodes={lockedRoutes(levers, junction).map((id) => routeById(junction, id).code).join('+') || null} />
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
            <p className="overlayEyebrow">Step {step + 1} of {STEPS.length}</p>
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
                    ? `${trainLive.headcode} is on the panel (${routeById(junction, trainLive.route).name}) — set its road if you haven't, then clear behind it.`
                    : 'Next practice train is due in a breath — pre-set its road.'}
                </p>
                <button type="button" className="hudBtn tutSmallBtn" onClick={toggleFree}>Stop free practice</button>
              </div>
            )}

            <div className="tutNav">
              <button type="button" className="hudBtn tutNavBtn" disabled={step === 0} onClick={() => setStep(Math.max(0, step - 1))}>← Back</button>
              {step < 14 ? (
                <button
                  type="button"
                  className="brassBtn tutNextBtn"
                  disabled={!isComplete(step) || freeMode}
                  onClick={() => setStep(Math.min(14, step + 1))}
                >
                  {step === 4 ? 'Next — watch it run →'
                    : step === 7 ? 'Next — run it home →'
                    : step === 9 ? 'Travel to Kingsway →'
                    : step === 11 ? 'Travel to Portside →'
                    : 'Next step →'}
                </button>
              ) : (
                <button type="button" className="brassBtn tutNextBtn" onClick={onStartDuty}>Ring the bell — begin duty</button>
              )}
            </div>
            {(step === 13 || step === 14) && !freeMode && (
              <button type="button" className="hudBtn tutFreeBtn" onClick={toggleFree}>
                {step === 13 ? 'Start free practice — clear one train' : 'Practise freely first — endless training trains'}
              </button>
            )}
            <p className="tutFine">Complete each “Your move” with the levers below the panel. Wrong order? The frame refuses and tells you why — that is learning, not failure. Keys 1–8 also work.</p>
          </div>
        </aside>
      </main>
    </div>
  );
}
