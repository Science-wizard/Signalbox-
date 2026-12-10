import { useEffect, useMemo, useRef, useState } from 'react';
import { nearestS, type Path } from './game/track';
import {
  attemptToggle, computeHint, lever, lockedRoutes, routeById,
  type InterlockContext, type LeverState,
} from './game/interlocking';
import {
  JUNCTIONS, buildZoneIndex, getJunction, getJunctionPaths, zonesOverlappedBy,
  type JunctionDef,
} from './game/junctions';
import {
  clockLabel, expectedDuration, makeRuntime,
  type TrainDef, type TrainRuntime,
} from './game/trains';
import {
  PATTERNS, generateDuty, randomSeed,
  type PatternId, type Possession, type Weather,
} from './game/timetableGen';
import { bestFor, loadCareer, loadPrefs, recordDuty, savePrefs } from './game/career';
import {
  alarmBell, bell, clearDing, ensureAudio, leverClack, refusalBuzz, rumble, setAmbience,
  setMuted as setAudioMuted,
} from './game/audio';
import TrackDiagram, { DiagramLegend } from './components/TrackDiagram';
import LeverFrame from './components/LeverFrame';
import Tutorial from './components/Tutorial';
import { EventLog, RouteLockingTable, Timetable, type LogEvent } from './components/Panels';

const signalSCache = new Map<string, Record<string, Record<string, number>>>();
function getSignalS(j: JunctionDef, paths: Record<string, Path>): Record<string, Record<string, number>> {
  let cached = signalSCache.get(j.id);
  if (cached) return cached;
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

interface SimConfig { junctionId: string; pattern: PatternId; seed: string; signaller: string }

interface Sim {
  started: boolean;
  finished: boolean;
  elapsed: number;
  levers: LeverState;
  trains: TrainRuntime[];
  score: number;
  nearMisses: number;
  onTime: number;
  late: number;
  events: LogEvent[];
  message: string;
  messageTone: 'info' | 'ok' | 'bad';
  messageSeq: number;
  junctionId: string;
  pattern: PatternId;
  seed: string;
  signaller: string;
  weather: Weather;
  possession: Possession | null;
  possessionWarned: boolean;
  possessionStarted: boolean;
  possessionEnded: boolean;
  reliefDef: TrainDef | null;
  reliefAt: number | null;
  reliefSpawned: boolean;
  maxScore: number;
  flavorAt: number;
  recordNote: string | null;
}

function buildSim(cfg: SimConfig): Sim {
  const j = getJunction(cfg.junctionId);
  const paths = getJunctionPaths(j);
  const gen = generateDuty(j, cfg.pattern, cfg.seed);
  return {
    started: false,
    finished: false,
    elapsed: 0,
    levers: [false, false, false, false, false, false, false, false],
    trains: gen.trains.map((d) => makeRuntime(d, paths[d.route].length)),
    score: 0,
    nearMisses: 0,
    onTime: 0,
    late: 0,
    events: [],
    message: 'Box closed. Take the duty briefing, then ring the bell.',
    messageTone: 'info',
    messageSeq: 0,
    junctionId: j.id,
    pattern: cfg.pattern,
    seed: cfg.seed.toUpperCase(),
    signaller: cfg.signaller,
    weather: gen.weather,
    possession: gen.possession,
    possessionWarned: false,
    possessionStarted: false,
    possessionEnded: false,
    reliefDef: gen.relief?.def ?? null,
    reliefAt: gen.relief?.at ?? null,
    reliefSpawned: false,
    maxScore: (gen.trains.length + (gen.relief ? 1 : 0)) * 100 + (gen.relief ? 50 : 0),
    flavorAt: 14,
    recordNote: null,
  };
}

function pushEvent(sim: Sim, text: string, tone: LogEvent['tone']) {
  sim.events.push({ time: sim.elapsed, text, tone });
  if (sim.events.length > 90) sim.events.splice(0, sim.events.length - 90);
}

function computeContext(sim: Sim): InterlockContext {
  const j = getJunction(sim.junctionId);
  const paths = getJunctionPaths(j);
  const zoneIndex = buildZoneIndex(j, paths);
  const sigS = getSignalS(j, paths);
  const active = sim.trains.filter((t) => t.spawned && !t.exited);

  const foulingTrains = active
    .map((t) => ({ headcode: t.headcode, route: t.route, zones: zonesOverlappedBy(t, j, zoneIndex) }))
    .filter((t) => t.zones.length > 0);

  const approachRange = sim.weather === 'fog' ? 300 : 240;
  const approachLocked: Record<string, boolean> = {};
  for (const sig of j.signals) {
    approachLocked[sig.id] = active.some((t) => {
      const ss = sigS[t.route]?.[sig.id];
      return ss !== undefined && t.s < ss && ss - t.s < approachRange && t.speed > 12;
    });
  }

  const possessionRoutes = new Set<string>();
  const possessionLabels: Record<string, string> = {};
  if (sim.possession && sim.elapsed >= sim.possession.startAt && sim.elapsed < sim.possession.startAt + sim.possession.duration) {
    possessionRoutes.add(sim.possession.routeId);
    possessionLabels[sim.possession.routeId] =
      `${clockLabel(sim.possession.startAt, j.clockStartSec).slice(0, 5)}–${clockLabel(sim.possession.startAt + sim.possession.duration, j.clockStartSec).slice(0, 5)}`;
  }

  return { foulingTrains, approachLocked, possessionRoutes, possessionLabels };
}

const FLAVOR_LINES: Record<string, string[]> = {
  clear: ['A clear one out there. The brass on the frame is gleaming.'],
  rain: ['Rain on the box roof. Braking distances lengthen — early signals, please.'],
  fog: ['Fog in the cutting. Drivers are whistling for their signals.'],
};

function flavorLine(sim: Sim, j: JunctionDef): string {
  const name = sim.signaller.split(' ')[0] || 'Signaller';
  const pool = [
    `${j.stations.east} calling: "Ready when you are, ${name}."`,
    `${j.stations.west} box: "Train ready — road is yours when set."`,
    `Control: "Keep the loops honest, ${name}."`,
    'The kettle is on. The trains will not wait for it.',
    `A guard rings through: "All correct at the rear, ${name}."`,
    ...FLAVOR_LINES[sim.weather],
  ];
  return pool[Math.floor(Math.random() * pool.length)];
}

function bellForClass(cls: TrainRuntime['cls']) {
  if (cls === 'Express') bell(3, 1568);
  else if (cls === 'Freight') bell(1, 1175);
  else bell(2, 1568);
}

function stepSim(sim: Sim, dt: number) {
  if (!sim.started || sim.finished) return;
  const j = getJunction(sim.junctionId);
  const paths = getJunctionPaths(j);
  const zoneIndex = buildZoneIndex(j, paths);
  const sigS = getSignalS(j, paths);
  sim.elapsed += dt;
  const elapsed = sim.elapsed;

  const cruiseF = sim.weather === 'fog' ? 0.85 : sim.weather === 'rain' ? 0.95 : 1;
  const brakeBase = sim.weather === 'fog' ? 24 : sim.weather === 'rain' ? 20 : 30;
  const accelBase = sim.weather === 'fog' ? 27 : 36;

  // Engineering possession announcements.
  if (sim.possession) {
    const p = sim.possession;
    const route = routeById(j, p.routeId);
    if (!sim.possessionWarned && elapsed >= p.startAt - 20) {
      sim.possessionWarned = true;
      bell(2, 1175);
      pushEvent(sim, `Engineering possession booked: ${route.name} blocked ${clockLabel(p.startAt, j.clockStartSec).slice(0, 5)}–${clockLabel(p.startAt + p.duration, j.clockStartSec).slice(0, 5)}. Plan your roads around it.`, 'warn');
    }
    if (!sim.possessionStarted && elapsed >= p.startAt) {
      sim.possessionStarted = true;
      pushEvent(sim, `Possession now in force on ${route.name} — its signals will refuse at the frame.`, 'bad');
    }
    if (!sim.possessionEnded && elapsed >= p.startAt + p.duration) {
      sim.possessionEnded = true;
      bell(2, 1319);
      pushEvent(sim, `Possession lifted: ${route.name} is open again.`, 'ok');
    }
  }

  // Station / control chatter.
  if (elapsed >= sim.flavorAt) {
    sim.flavorAt = elapsed + 20 + Math.random() * 16;
    pushEvent(sim, flavorLine(sim, j), 'info');
  }

  // Relief service joins the duty.
  if (sim.reliefDef && !sim.reliefSpawned && sim.reliefAt !== null && elapsed >= sim.reliefAt) {
    sim.reliefSpawned = true;
    const rt = makeRuntime(sim.reliefDef, paths[sim.reliefDef.route].length);
    rt.spawned = true;
    rt.bonus = true;
    const at = sim.trains.findIndex((t) => t.spawnAt > rt.spawnAt);
    if (at === -1) sim.trains.push(rt);
    else sim.trains.splice(at, 0, rt);
    bellForClass(rt.cls);
    pushEvent(sim, `Relief service ${rt.headcode} booked through (${routeById(j, rt.route).name}) — +50 bonus if kept to time.`, 'warn');
  }

  for (const t of sim.trains) {
    if (!t.spawned && elapsed >= t.spawnAt) {
      t.spawned = true;
      bellForClass(t.cls);
      pushEvent(sim, `${t.headcode} approaching — ${t.cls.toLowerCase()} for ${routeById(j, t.route).name}.`, 'info');
    }
  }

  for (const t of sim.trains) {
    if (!t.spawned || t.exited) continue;
    const path = paths[t.route];
    const route = routeById(j, t.route);
    let stopS = Infinity;

    for (const sig of j.signals.filter((x) => x.routes.includes(t.route))) {
      const ss = sigS[t.route][sig.id];
      if (t.s < ss && !lever(sim.levers, sig.lever)) stopS = Math.min(stopS, ss - 42);
    }

    const leader = sim.trains
      .filter((x) => x !== t && x.route === t.route && x.spawned && !x.exited && x.s > t.s)
      .sort((a, b) => a.s - b.s)[0];
    if (leader) stopS = Math.min(stopS, leader.s - leader.consistLength - 30);

    let desired = t.cruise * cruiseF;
    if (Number.isFinite(stopS)) {
      const dist = Math.max(0, stopS - t.s);
      desired = Math.min(desired, Math.sqrt(2 * brakeBase * dist));
      if (dist < 1.5) desired = 0;
    }
    if (desired > t.speed) t.speed = Math.min(desired, t.speed + accelBase * dt);
    else t.speed = Math.max(desired, t.speed - (sim.weather === 'rain' ? 95 : 115) * dt);

    const prevS = t.s;
    t.s += t.speed * dt;

    for (const sig of j.signals.filter((x) => x.routes.includes(t.route))) {
      const ss = sigS[t.route][sig.id];
      if (prevS < ss && t.s >= ss && !t.passedSigs.has(sig.id) && !t.spadSigs.has(sig.id)) {
        if (lever(sim.levers, sig.lever)) {
          t.passedSigs.add(sig.id);
        } else {
          t.spadSigs.add(sig.id);
          sim.score -= 120;
          sim.nearMisses += 1;
          alarmBell();
          pushEvent(sim, `SPAD — ${t.headcode} passed ${sig.id} at DANGER. Near-miss logged (−120).`, 'bad');
        }
      }
    }

    // Rumble as the train crosses the junction centre.
    if (!t.rumbled) {
      for (const zoneId of route.foulZones) {
        const zs = zoneIndex.ptS[t.route]?.[zoneId];
        if (zs !== undefined && prevS < zs && t.s >= zs) {
          t.rumbled = true;
          rumble();
          break;
        }
      }
    }

    const zones = zonesOverlappedBy(t, j, zoneIndex);
    const foulHit = zones.find((z) => route.foulZones.includes(z));
    if (foulHit && t.speed < 4) {
      t.foulTime += dt;
      if (t.foulTime > 10 && !t.foulPenalised) {
        t.foulPenalised = true;
        sim.score -= 40;
        sim.nearMisses += 1;
        alarmBell();
        const zone = j.foulZones.find((z) => z.id === foulHit);
        pushEvent(sim, `${t.headcode} standing foul of ${zone?.label ?? foulHit} — near-miss risk (−40). Clear the advance signal.`, 'warn');
      }
    } else if (!foulHit) {
      t.foulTime = 0;
      t.foulPenalised = false;
    }

    if (t.s > path.length + 90) {
      t.exited = true;
      const expected = expectedDuration(t, path.length) / cruiseF;
      const delay = Math.max(0, elapsed - t.spawnAt - expected);
      t.delaySec = delay;
      const base = delay <= 6 ? 100 : Math.max(10, Math.round(100 - (delay - 6) * 4));
      const bonusPts = t.bonus && delay <= 6 ? 50 : 0;
      t.points = base + bonusPts;
      sim.score += t.points;
      if (delay <= 6) {
        sim.onTime += 1;
        clearDing();
        pushEvent(sim, `${t.headcode} clear — on time (+${t.points})${bonusPts ? ' incl. relief bonus' : ''}.`, 'ok');
      } else {
        sim.late += 1;
        pushEvent(sim, `${t.headcode} clear — ${Math.round(delay)}s late (+${t.points}).`, delay > 22 ? 'bad' : 'warn');
      }
    }
  }

  const reliefDone = !sim.reliefDef || sim.reliefSpawned;
  if (reliefDone && sim.trains.every((t) => t.exited || !t.spawned) && sim.trains.filter((t) => t.spawned).every((t) => t.exited) && sim.trains.some((t) => t.exited) && sim.trains.every((t) => t.exited)) {
    sim.finished = true;
    setAmbience('none');
    bell(3, 1319);
    const cleared = sim.trains.filter((t) => t.exited).length;
    const rec = recordDuty(sim.junctionId, sim.pattern, Math.max(0, sim.score), cleared);
    const notes: string[] = [];
    if (rec.isBest) notes.push(`New best for ${j.name} on ${sim.pattern} — ${rec.best} points entered in the book.`);
    if (rec.newlyUnlocked) {
      const nu = getJunction(rec.newlyUnlocked);
      notes.push(`${nu.name} is now unlocked at the briefing desk.`);
    }
    sim.recordNote = notes.join(' ');
    pushEvent(sim, 'Last train clear — duty complete. Box handback.', 'ok');
  }
}

export default function App() {
  const initialPrefs = useMemo(loadPrefs, []);
  const initialCareer = useMemo(loadCareer, []);
  const initialJunction = initialCareer.unlocked.includes(initialPrefs.junctionId) ? initialPrefs.junctionId : 'ashford';
  const initialPattern = (PATTERNS.some((p) => p.id === initialPrefs.pattern) ? initialPrefs.pattern : 'standard') as PatternId;

  const simRef = useRef<Sim | null>(null);
  if (simRef.current === null) {
    simRef.current = buildSim({
      junctionId: initialJunction,
      pattern: initialPattern,
      seed: randomSeed(),
      signaller: initialPrefs.signaller || 'J. Hartley',
    });
  }

  const [, setTick] = useState(0);
  const [muted, setMuted] = useState(false);
  const [assist, setAssist] = useState(true);
  const [shakingLever, setShakingLever] = useState<number | null>(null);
  const [view, setViewState] = useState<'tutorial' | 'game'>('tutorial');
  const viewRef = useRef<'tutorial' | 'game'>('tutorial');
  const [signallerName, setSignallerName] = useState(initialPrefs.signaller || 'J. Hartley');

  const setView = (v: 'tutorial' | 'game') => {
    viewRef.current = v;
    setViewState(v);
    window.scrollTo({ top: 0 });
  };

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (viewRef.current === 'game') stepSim(simRef.current!, dt);
      setTick((x) => x + 1);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  const rebuild = (cfg: SimConfig) => {
    simRef.current = buildSim(cfg);
    setAmbience('none');
    setTick((x) => x + 1);
  };

  const handleLever = (n: number) => {
    const sim = simRef.current!;
    if (!sim.started || sim.finished) return;
    ensureAudio();
    const j = getJunction(sim.junctionId);
    const ctx = computeContext(sim);
    const result = attemptToggle(n, sim.levers, ctx, j);
    if (result.ok) {
      const next = [...sim.levers];
      next[n - 1] = !next[n - 1];
      sim.levers = next;
      leverClack(next[n - 1]);
      sim.message = result.message;
      sim.messageTone = 'ok';
      sim.messageSeq += 1;
      pushEvent(sim, result.message, 'ok');
    } else {
      refusalBuzz();
      sim.message = result.message;
      sim.messageTone = 'bad';
      sim.messageSeq += 1;
      pushEvent(sim, `Refused — ${result.message}`, 'warn');
      setShakingLever(n);
      window.setTimeout(() => setShakingLever((cur) => (cur === n ? null : cur)), 480);
    }
    setTick((x) => x + 1);
  };
  const handleLeverRef = useRef(handleLever);
  handleLeverRef.current = handleLever;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (viewRef.current !== 'game') return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      const n = parseInt(e.key, 10);
      if (n >= 1 && n <= 8) handleLeverRef.current(n);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const startDuty = () => {
    const sim = simRef.current!;
    ensureAudio();
    sim.started = true;
    setAmbience(sim.weather === 'rain' ? 'rain' : 'none');
    bell(2);
    const j = getJunction(sim.junctionId);
    pushEvent(sim, `Duty started — ${sim.signaller} on the frame at ${j.name}. Weather: ${sim.weather}. Mind the junction.`, 'info');
    sim.message = `Duty started at ${j.name}. First train due — watch for the bell.`;
    sim.messageTone = 'info';
    sim.messageSeq += 1;
    setTick((x) => x + 1);
  };

  const restartToBriefing = () => {
    const sim = simRef.current!;
    rebuild({ junctionId: sim.junctionId, pattern: sim.pattern, seed: sim.seed, signaller: sim.signaller });
  };

  const toggleMute = () => {
    ensureAudio();
    const next = !muted;
    setMuted(next);
    setAudioMuted(next);
  };

  const sim = simRef.current!;
  const junction = getJunction(sim.junctionId);
  const paths = getJunctionPaths(junction);
  const levers = sim.levers;
  const lockedList = lockedRoutes(levers, junction);
  const lockedCodes = lockedList.map((id) => routeById(junction, id).code).join('+') || null;
  const cleared = sim.trains.filter((t) => t.exited).length;
  const spadTotal = sim.trains.reduce((a, t) => a + t.spadSigs.size, 0);
  const careerSnap = useMemo(loadCareer, [sim.started, sim.finished]); // eslint-disable-line react-hooks/exhaustive-deps

  const targetTrain = sim.trains.find(
    (t) => !t.exited && !t.passedSigs.has(routeById(junction, t.route).advanceSignal),
  );
  const hint = targetTrain && sim.started && !sim.finished
    ? computeHint(levers, targetTrain.route, targetTrain.headcode, junction)
    : null;
  const hintLever = assist ? (hint?.lever ?? null) : null;

  const zoneIndex = buildZoneIndex(junction, paths);
  const foulActive = sim.trains.some((t) => {
    if (!t.spawned || t.exited || t.speed >= 6) return false;
    return zonesOverlappedBy(t, junction, zoneIndex).length > 0;
  });

  const possessionActive = !!sim.possession && sim.elapsed >= sim.possession.startAt && sim.elapsed < sim.possession.startAt + sim.possession.duration;
  const scorePct = sim.maxScore > 0 ? Math.max(0, sim.score) / sim.maxScore : 0;
  const grade = scorePct >= 0.95 ? 'S' : scorePct >= 0.8 ? 'A' : scorePct >= 0.62 ? 'B' : scorePct >= 0.45 ? 'C' : 'D';
  const gradeTitle = grade === 'S' ? 'Master Signaller' : grade === 'A' ? 'Signaller, First Class' : grade === 'B' ? 'Competent Signaller' : grade === 'C' ? 'Passed — With Promises' : 'Back to the frame school';

  // --- briefing selection helpers (used by the pre-duty overlay) ---
  const selectJunction = (id: string) => {
    if (!careerSnap.unlocked.includes(id)) return;
    savePrefs({ junctionId: id, pattern: sim.pattern, signaller: signallerName });
    rebuild({ junctionId: id, pattern: sim.pattern, seed: sim.seed, signaller: signallerName });
  };
  const selectPattern = (p: PatternId) => {
    savePrefs({ junctionId: sim.junctionId, pattern: p, signaller: signallerName });
    rebuild({ junctionId: sim.junctionId, pattern: p, seed: sim.seed, signaller: signallerName });
  };
  const rerollSeed = () => {
    rebuild({ junctionId: sim.junctionId, pattern: sim.pattern, seed: randomSeed(), signaller: signallerName });
  };
  const onNameChange = (v: string) => {
    setSignallerName(v);
    savePrefs({ junctionId: sim.junctionId, pattern: sim.pattern, signaller: v });
    simRef.current!.signaller = v;
  };

  if (view === 'tutorial') {
    return <Tutorial onStartDuty={() => setView('game')} />;
  }

  const weatherLabel = sim.weather === 'rain' ? 'Rain' : sim.weather === 'fog' ? 'Fog' : 'Clear';

  return (
    <div className="appShell">
      <header className="topBar">
        <div className="brand">
          <span className="brandSignals" aria-hidden="true"><i className="dot r" /><i className="dot g" /></span>
          <div>
            <h1>SIGNALBOX</h1>
            <p>{junction.name} · Lever Frame No. 2 · Est. 1911</p>
          </div>
        </div>
        <div className="hud">
          <div className="hudPlate"><span className="hudLabel">Clock</span><strong className="mono">{clockLabel(sim.elapsed, junction.clockStartSec)}</strong></div>
          <div className="hudPlate scorePlate"><span className="hudLabel">Score</span><strong className="mono">{Math.max(0, sim.score)}</strong></div>
          <div className="hudPlate"><span className="hudLabel">Trains clear</span><strong className="mono">{cleared}/{sim.trains.length}</strong></div>
          <div className={`hudPlate${sim.nearMisses ? ' danger' : ''}`}><span className="hudLabel">Near misses</span><strong className="mono">{sim.nearMisses}</strong></div>
          <div className={`hudPlate${possessionActive ? ' danger' : ''}`}><span className="hudLabel">Weather</span><strong className="mono">{possessionActive ? 'Possession' : weatherLabel}</strong></div>
          <button type="button" className="hudBtn" onClick={() => setView('tutorial')} title="Open the training screen — the duty pauses while you learn">Tutorial</button>
          <button type="button" className={`hudBtn${assist ? ' active' : ''}`} onClick={() => setAssist((v) => !v)} title="Highlight the next lever you should move">
            Assist {assist ? 'on' : 'off'}
          </button>
          <button type="button" className="hudBtn" onClick={toggleMute} title="Toggle the signal-box bell">
            {muted ? 'Bell muted' : 'Bell on'}
          </button>
          <button type="button" className="hudBtn" onClick={restartToBriefing} title="Back to the duty briefing">Briefing</button>
        </div>
      </header>

      <main className="stage">
        <section className={`enamelPanel theme-${junction.theme}`}>
          <span className="screw tl" /><span className="screw tr" /><span className="screw bl" /><span className="screw br" />
          <div className="panelHeader">
            <div className="enamelSign">
              <h2>{junction.name.toUpperCase()}</h2>
              <p>{junction.subtitle}</p>
            </div>
            <div className={`messageLamp tone-${sim.messageTone}`} key={sim.messageSeq} role="status" aria-live="polite">
              <span className="lampDot" />
              <span>{sim.messageTone === 'bad' ? `INTERLOCKING REFUSES — ${sim.message}` : hint && sim.messageTone !== 'bad' ? hint.text : sim.message}</span>
            </div>
            <div className="nextPlate">
              <span className="hudLabel">Next movement</span>
              {targetTrain ? (
                <strong>{targetTrain.headcode} · {routeById(junction, targetTrain.route).name}</strong>
              ) : (
                <strong>{sim.finished ? 'Duty complete' : 'Junction clear'}</strong>
              )}
              <small>{targetTrain ? `${targetTrain.from} → ${targetTrain.to} · ${targetTrain.cls}${targetTrain.bonus ? ' · relief +50' : ''}` : 'All trains through'}</small>
            </div>
          </div>

          <div className={`diagramWrap theme-${junction.theme}${foulActive ? ' fouling' : ''}`}>
            <TrackDiagram junction={junction} paths={paths} trains={sim.trains} levers={levers} foulActive={foulActive} />
          </div>
          <DiagramLegend />

          <div className="panelGrid">
            <Timetable trains={sim.trains} elapsed={sim.elapsed} junction={junction} />
            <RouteLockingTable levers={levers} junction={junction} />
            <EventLog events={sim.events} clockStartSec={junction.clockStartSec} />
          </div>

          {!sim.started && (
            <div className="overlayScrim">
              <div className="overlayCard briefingCard">
                <p className="overlayEyebrow">Duty briefing · Signaller’s desk</p>
                <h3>{junction.name} — your booked duty</h3>

                <label className="nameRow">
                  <span className="hudLabel">Signaller on the frame</span>
                  <input
                    className="nameInput"
                    value={signallerName}
                    onChange={(e) => onNameChange(e.target.value.slice(0, 24))}
                    placeholder="Your name for the book"
                    aria-label="Signaller name"
                  />
                </label>

                <div className="junctionGrid" role="group" aria-label="Choose junction">
                  {JUNCTIONS.map((j) => {
                    const unlocked = careerSnap.unlocked.includes(j.id);
                    const best = bestFor(careerSnap, j.id);
                    return (
                      <button
                        key={j.id}
                        type="button"
                        disabled={!unlocked}
                        className={`junctionCard${j.id === sim.junctionId ? ' selected' : ''}${unlocked ? '' : ' locked'}`}
                        onClick={() => selectJunction(j.id)}
                      >
                        <strong>{j.name}</strong>
                        <span className="jcSub">{j.subtitle}</span>
                        <span className="jcBlurb">{unlocked ? j.blurb : j.unlockHint}</span>
                        <span className="jcMeta">
                          {unlocked
                            ? `${j.theme === 'night' ? 'Night duty' : j.theme === 'dawn' ? 'Dawn duty' : 'Day duty'} · from ${clockLabel(0, j.clockStartSec).slice(0, 5)}${best > 0 ? ` · Best ${best}` : ' · No duty in the book yet'}`
                            : 'Locked — complete the previous junction'}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="patternRow" role="group" aria-label="Choose service pattern">
                  {PATTERNS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className={`patternBtn${p.id === sim.pattern ? ' selected' : ''}`}
                      onClick={() => selectPattern(p.id)}
                    >
                      <strong>{p.label}</strong>
                      <span>{p.blurb}</span>
                    </button>
                  ))}
                </div>

                <div className="forecastBox">
                  <div><span className="hudLabel">Forecast</span><strong>{weatherLabel}</strong>
                    <small>{sim.weather === 'rain' ? 'Braking distances lengthen — signal early, and listen to the rain on the roof.' : sim.weather === 'fog' ? 'Approach trains run slower and signals are sighted late. Approach locking bites earlier.' : 'Standard braking, good sighting all round.'}</small>
                  </div>
                  <div><span className="hudLabel">Engineering</span><strong>{sim.possession ? `${routeById(junction, sim.possession.routeId).name} possession` : 'None booked'}</strong>
                    <small>{sim.possession ? `Blocked ${clockLabel(sim.possession.startAt, junction.clockStartSec).slice(0, 5)}–${clockLabel(sim.possession.startAt + sim.possession.duration, junction.clockStartSec).slice(0, 5)} — that road’s signals will refuse.` : 'All roads open to traffic.'}</small>
                  </div>
                  <div><span className="hudLabel">Relief</span><strong>{sim.reliefDef ? `${sim.reliefDef.headcode} relief booked` : 'None booked'}</strong>
                    <small>{sim.reliefDef ? 'A mid-duty relief service — +50 bonus points if kept to time.' : 'Just the booked trains today.'}</small>
                  </div>
                </div>

                <div className="dutySummary">
                  <span className="hudLabel">Duty card — first movements</span>
                  {sim.trains.slice(0, 3).map((t) => (
                    <span key={t.headcode} className="dutyLine">
                      <b className="mono">{t.schedLabel}</b> {t.headcode} · {routeById(junction, t.route).name} · {t.from} → {t.to} · {t.cls}
                    </span>
                  ))}
                  <span className="dutyLine muted">…and {Math.max(0, sim.trains.length - 3)} more ({sim.trains.length} booked{sim.reliefDef ? ' + relief' : ''})</span>
                </div>

                <div className="seedRow">
                  <span className="mono">Timetable {sim.seed}</span>
                  <button type="button" className="hudBtn seedBtn" onClick={rerollSeed} title="Deal a brand-new timetable for this duty">New timetable</button>
                </div>

                <button type="button" className="brassBtn briefingBegin" onClick={startDuty}>Ring the bell — begin duty</button>
                <p className="overlayFine">Keys 1–8 work the levers. Sound on for bells, coded rings, rumble and rain. New to the frame? The Tutorial button (top right, in game) runs a full lesson first.</p>
              </div>
            </div>
          )}

          {sim.finished && (
            <div className="overlayScrim">
              <div className="overlayCard endCard">
                <p className="overlayEyebrow">Duty complete · Handback certificate</p>
                <div className="gradeRow">
                  <span className="gradeBadge">{grade}</span>
                  <div>
                    <h3>{gradeTitle}</h3>
                    <p className="gradeScore">Final score <b className="mono">{Math.max(0, sim.score)}</b> of {sim.maxScore}</p>
                  </div>
                </div>
                <div className="endStats">
                  <div><span>On time</span><strong>{sim.onTime}</strong></div>
                  <div><span>Delayed</span><strong>{sim.late}</strong></div>
                  <div><span>Near misses</span><strong className={sim.nearMisses ? 'badText' : ''}>{sim.nearMisses}</strong></div>
                  <div><span>SPADs</span><strong className={spadTotal ? 'badText' : ''}>{spadTotal}</strong></div>
                </div>
                <p>{spadTotal === 0 && sim.nearMisses === 0 ? 'Not one train was endangered. The junction sends its regards.' : 'The interlocking kept you honest — most boxes would have traded warnings. Review the log, then take the frame again.'}</p>
                {sim.recordNote && <p className="recordNote">{sim.recordNote}</p>}
                <p className="signatureLine">Signed, {sim.signaller} · {junction.name} · {PATTERNS.find((p) => p.id === sim.pattern)?.label} duty · Timetable {sim.seed}</p>
                <button type="button" className="brassBtn" onClick={restartToBriefing}>Back to the briefing desk</button>
              </div>
            </div>
          )}
        </section>

        <LeverFrame levers={levers} meta={junction.leverMeta} onLever={handleLever} hintLever={hintLever} shakingLever={shakingLever} lockedCodes={lockedCodes} />

        <footer className="dutyFoot">
          <span><b>Scoring</b> — on time +100 · relief bonus +50 · late trains lose 4 pts/sec · SPAD −120 · standing foul −40</span>
          <span><b>Routes</b> — {junction.routes.map((r) => `${r.code}: ${r.entrySignal}·${r.advanceSignal} ${r.name}`).join(' · ')} — points {junction.pointsId}, lock with lever 3.</span>
        </footer>
      </main>
    </div>
  );
}
