import { useEffect, useRef, useState } from 'react';
import {
  buildRoutes, nearestS, DIAMOND, MERGE, SIGNAL_GEO, type RouteId,
} from './game/track';
import {
  attemptToggle, computeHint, lever, lockedRoute, routeDef,
  ROUTE_SIGNALS, SIGNAL_LEVER,
  type InterlockContext, type LeverState,
} from './game/interlocking';
import {
  TIMETABLE, clockLabel, expectedDuration, makeRuntime,
  type TrainRuntime,
} from './game/trains';
import { alarmBell, bell, clearDing, ensureAudio, leverClack, refusalBuzz, setMuted as setAudioMuted } from './game/audio';
import TrackDiagram, { DiagramLegend } from './components/TrackDiagram';
import Tutorial from './components/Tutorial';
import LeverFrame from './components/LeverFrame';
import { EventLog, RouteLockingTable, Timetable, type LogEvent } from './components/Panels';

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
}

function buildSim(): Sim {
  return {
    started: false,
    finished: false,
    elapsed: 0,
    levers: [false, false, false, false, false, false, false, false],
    trains: TIMETABLE.map((d) => makeRuntime(d, PATHS[d.route].length)),
    score: 0,
    nearMisses: 0,
    onTime: 0,
    late: 0,
    events: [],
    message: 'Box open. Frame free — no route set.',
    messageTone: 'info',
    messageSeq: 0,
  };
}

function pushEvent(sim: Sim, text: string, tone: LogEvent['tone']) {
  sim.events.push({ time: sim.elapsed, text, tone });
  if (sim.events.length > 80) sim.events.splice(0, sim.events.length - 80);
}

function overlapsZone(t: TrainRuntime, zoneS: number, half = 55): boolean {
  const tail = t.s - t.consistLength;
  return t.s > zoneS - half && tail < zoneS + half;
}

function foulAt(t: TrainRuntime, zoneS: number, half = 55): boolean {
  return t.spawned && !t.exited && overlapsZone(t, zoneS, half);
}

function computeContext(sim: Sim, forLever?: number): InterlockContext {
  const active = sim.trains.filter((t) => t.spawned && !t.exited);

  let pointsFouled = false;
  let diamondFouledBy: string | null = null;
  let diamondFouledRoute: RouteId | null = null;
  for (const t of active) {
    if (foulAt(t, DIAMOND_S[t.route])) {
      pointsFouled = true;
      if (!diamondFouledBy) { diamondFouledBy = t.headcode; diamondFouledRoute = t.route; }
    }
    const ms = MERGE_S[t.route];
    if (ms !== undefined && foulAt(t, ms)) pointsFouled = true;
  }

  // Branch single-line occupancy, sighted from the signal being pulled.
  let branchConflict: string | null = null;
  if (forLever === SIGNAL_LEVER.S3) {
    const t = active.find((x) => x.route === 'BRANCH_UP' && x.s < DIAMOND_S.BRANCH_UP + 10);
    if (t) branchConflict = t.headcode;
  } else if (forLever === SIGNAL_LEVER.S5) {
    const t = active.find((x) => x.route === 'DOWN_BRANCH' && x.s > DIAMOND_S.DOWN_BRANCH - 10);
    if (t) branchConflict = t.headcode;
  }

  const approachLocked: Record<string, boolean> = {};
  for (const sig of Object.keys(SIGNAL_LEVER)) {
    const hit = active.some((t) => {
      const ss = SIGNAL_S[t.route][sig];
      if (ss === undefined) return false;
      return t.s < ss && ss - t.s < 240 && t.speed > 12;
    });
    approachLocked[sig] = hit;
  }

  return { pointsFouled, diamondFouledBy, diamondFouledRoute, branchConflict, approachLocked };
}

function stepSim(sim: Sim, dt: number) {
  if (!sim.started || sim.finished) return;
  sim.elapsed += dt;

  for (const t of sim.trains) {
    if (!t.spawned && sim.elapsed >= t.spawnAt) {
      t.spawned = true;
      bell(2);
      pushEvent(sim, `${t.headcode} approaching — ${t.cls.toLowerCase()} for ${routeDef(t.route).name}.`, 'info');
    }
  }

  for (const t of sim.trains) {
    if (!t.spawned || t.exited) continue;
    const path = PATHS[t.route];
    let stopS = Infinity;

    for (const sig of ROUTE_SIGNALS[t.route]) {
      const sigS = SIGNAL_S[t.route][sig];
      const sigLeverN = SIGNAL_LEVER[sig];
      if (t.s < sigS && !lever(sim.levers, sigLeverN)) {
        stopS = Math.min(stopS, sigS - 42);
      }
    }

    const leader = sim.trains
      .filter((x) => x !== t && x.route === t.route && x.spawned && !x.exited && x.s > t.s)
      .sort((a, b) => a.s - b.s)[0];
    if (leader) stopS = Math.min(stopS, leader.s - leader.consistLength - 30);

    let desired = t.cruise;
    if (Number.isFinite(stopS)) {
      const dist = Math.max(0, stopS - t.s);
      desired = Math.min(desired, Math.sqrt(2 * 30 * dist));
      if (dist < 1.5) desired = 0;
    }
    if (desired > t.speed) t.speed = Math.min(desired, t.speed + 36 * dt);
    else t.speed = Math.max(desired, t.speed - 115 * dt);

    const prevS = t.s;
    t.s += t.speed * dt;

    for (const sig of ROUTE_SIGNALS[t.route]) {
      const sigS = SIGNAL_S[t.route][sig];
      if (prevS < sigS && t.s >= sigS && !t.passedSigs.has(sig) && !t.spadSigs.has(sig)) {
        if (lever(sim.levers, SIGNAL_LEVER[sig])) {
          t.passedSigs.add(sig);
        } else {
          t.spadSigs.add(sig);
          sim.score -= 120;
          sim.nearMisses += 1;
          alarmBell();
          pushEvent(sim, `SPAD — ${t.headcode} passed ${sig} at DANGER. Near-miss logged (−120).`, 'bad');
        }
      }
    }

    const dS = DIAMOND_S[t.route];
    if (foulAt(t, dS) && t.speed < 4) {
      t.foulTime += dt;
      if (t.foulTime > 10 && !t.foulPenalised) {
        t.foulPenalised = true;
        sim.score -= 40;
        sim.nearMisses += 1;
        alarmBell();
        pushEvent(sim, `${t.headcode} standing foul of the diamond — near-miss risk (−40). Clear the advance signal.`, 'warn');
      }
    } else if (!foulAt(t, dS)) {
      t.foulTime = 0;
      t.foulPenalised = false;
    }

    if (t.s > path.length + 90) {
      t.exited = true;
      const delay = Math.max(0, sim.elapsed - t.spawnAt - expectedDuration(t, path.length));
      t.delaySec = delay;
      const pts = delay <= 6 ? 100 : Math.max(10, Math.round(100 - (delay - 6) * 4));
      t.points = pts;
      sim.score += pts;
      if (delay <= 6) {
        sim.onTime += 1;
        clearDing();
        pushEvent(sim, `${t.headcode} clear — on time (+100).`, 'ok');
      } else {
        sim.late += 1;
        pushEvent(sim, `${t.headcode} clear — ${Math.round(delay)}s late (+${pts}).`, delay > 22 ? 'bad' : 'warn');
      }
    }
  }

  if (sim.trains.every((t) => t.exited)) {
    sim.finished = true;
    bell(3, 1319);
    pushEvent(sim, 'Last train clear — duty complete. Box handback.', 'ok');
  }
}

export default function App() {
  const simRef = useRef<Sim>(buildSim());
  const [, setTick] = useState(0);
  const [muted, setMuted] = useState(false);
  const [assist, setAssist] = useState(true);
  const [shakingLever, setShakingLever] = useState<number | null>(null);
  const [view, setViewState] = useState<'tutorial' | 'game'>('tutorial');
  const viewRef = useRef<'tutorial' | 'game'>('tutorial');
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
      if (viewRef.current === 'game') stepSim(simRef.current, dt);
      setTick((x) => x + 1);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  const handleLever = (n: number) => {
    const sim = simRef.current;
    if (!sim.started || sim.finished) return;
    ensureAudio();
    const ctx = computeContext(sim, n);
    const result = attemptToggle(n, sim.levers, ctx);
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
      const n = parseInt(e.key, 10);
      if (n >= 1 && n <= 8) handleLeverRef.current(n);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const startDuty = () => {
    const sim = simRef.current;
    ensureAudio();
    sim.started = true;
    bell(2);
    pushEvent(sim, 'Duty started — Ashford Junction box open. Mind the diamond.', 'info');
    sim.message = 'Duty started. First train due — watch for the bell.';
    sim.messageTone = 'info';
    sim.messageSeq += 1;
    setTick((x) => x + 1);
  };

  const restart = (autoStart: boolean) => {
    const fresh = buildSim();
    fresh.started = autoStart;
    simRef.current = fresh;
    if (autoStart) { ensureAudio(); bell(2); pushEvent(fresh, 'Duty started — Ashford Junction box open.', 'info'); }
    setTick((x) => x + 1);
  };

  const toggleMute = () => {
    ensureAudio();
    const next = !muted;
    setMuted(next);
    setAudioMuted(next);
  };

  const sim = simRef.current;
  const levers = sim.levers;
  const locked = lockedRoute(levers);
  const cleared = sim.trains.filter((t) => t.exited).length;
  const spadTotal = sim.trains.reduce((a, t) => a + t.spadSigs.size, 0);

  const targetTrain = sim.trains.find(
    (t) => !t.exited && !t.passedSigs.has(ROUTE_SIGNALS[t.route][1]),
  );
  const hint = targetTrain && sim.started && !sim.finished
    ? computeHint(levers, targetTrain.route, targetTrain.headcode)
    : null;
  const hintLever = assist ? (hint?.lever ?? null) : null;
  const diamondFouling = sim.trains.some((t) => foulAt(t, DIAMOND_S[t.route]) && t.speed < 6);

  const grade = sim.score >= 720 ? 'S' : sim.score >= 600 ? 'A' : sim.score >= 450 ? 'B' : sim.score >= 300 ? 'C' : 'D';
  const gradeTitle = grade === 'S' ? 'Master Signaller' : grade === 'A' ? 'Signaller, First Class' : grade === 'B' ? 'Competent Signaller' : grade === 'C' ? 'Passed — With Promises' : 'Back to the frame school';

  if (view === 'tutorial') {
    return (
      <Tutorial
        onStartDuty={() => {
          setView('game');
          if (!simRef.current.started) startDuty();
        }}
      />
    );
  }

  return (
    <div className="appShell">
      <header className="topBar">
        <div className="brand">
          <span className="brandSignals" aria-hidden="true"><i className="dot r" /><i className="dot g" /></span>
          <div>
            <h1>SIGNALBOX</h1>
            <p>Ashford Junction · Lever Frame No. 2 · Est. 1911</p>
          </div>
        </div>
        <div className="hud">
          <div className="hudPlate"><span className="hudLabel">Clock</span><strong className="mono">{clockLabel(sim.elapsed)}</strong></div>
          <div className="hudPlate scorePlate"><span className="hudLabel">Score</span><strong className="mono">{Math.max(0, sim.score)}</strong></div>
          <div className="hudPlate"><span className="hudLabel">Trains clear</span><strong className="mono">{cleared}/8</strong></div>
          <div className={`hudPlate${sim.nearMisses ? ' danger' : ''}`}><span className="hudLabel">Near misses</span><strong className="mono">{sim.nearMisses}</strong></div>
          <button type="button" className="hudBtn" onClick={() => setView('tutorial')} title="Open the training screen — the duty pauses while you learn">Tutorial</button>
          <button type="button" className={`hudBtn${assist ? ' active' : ''}`} onClick={() => setAssist((v) => !v)} title="Highlight the next lever you should move">
            Assist {assist ? 'on' : 'off'}
          </button>
          <button type="button" className="hudBtn" onClick={toggleMute} title="Toggle the signal-box bell">
            {muted ? 'Bell muted' : 'Bell on'}
          </button>
          <button type="button" className="hudBtn" onClick={() => restart(false)} title="Restart the duty">Restart</button>
        </div>
      </header>

      <main className="stage">
        <section className="enamelPanel">
          <span className="screw tl" /><span className="screw tr" /><span className="screw bl" /><span className="screw br" />
          <div className="panelHeader">
            <div className="enamelSign">
              <h2>ASHFORD JUNCTION</h2>
              <p>Double track · Diamond crossing · Points &amp; FPL 101</p>
            </div>
            <div className={`messageLamp tone-${sim.messageTone}`} key={sim.messageSeq} role="status" aria-live="polite">
              <span className="lampDot" />
              <span>{sim.messageTone === 'bad' ? `INTERLOCKING REFUSES — ${sim.message}` : hint && sim.messageTone !== 'bad' ? hint.text : sim.message}</span>
            </div>
            <div className="nextPlate">
              <span className="hudLabel">Next movement</span>
              {targetTrain ? (
                <strong>{targetTrain.headcode} · {routeDef(targetTrain.route).name}</strong>
              ) : (
                <strong>{sim.finished ? 'Duty complete' : 'Junction clear'}</strong>
              )}
              <small>{targetTrain ? `${targetTrain.from} → ${targetTrain.to} · ${targetTrain.cls}` : 'All trains through'}</small>
            </div>
          </div>

          <div className={`diagramWrap${diamondFouling ? ' fouling' : ''}`}>
            <TrackDiagram paths={PATHS} trains={sim.trains} levers={levers} diamondFouling={diamondFouling} />
          </div>
          <DiagramLegend />

          <div className="panelGrid">
            <Timetable trains={sim.trains} elapsed={sim.elapsed} />
            <RouteLockingTable levers={levers} />
            <EventLog events={sim.events} />
          </div>

          {!sim.started && (
            <div className="overlayScrim">
              <div className="overlayCard introCard">
                <p className="overlayEyebrow">Lever frame No. 2 · Night duty</p>
                <h3>Take the frame, signaller.</h3>
                <p>
                  Eight trains are booked through Ashford Junction. You work the levers;
                  the interlocking works you. No lever moves if it would jail two trains
                  onto one piece of road — pull one and feel it refuse.
                </p>
                <div className="introSteps">
                  <div><b>1</b><span>Set points <b>101</b> — Main line (Normal) or Branch (Reverse).</span></div>
                  <div><b>2</b><span>Pull the blue <b>FPL</b> to lock them. Signals stay locked until you do.</span></div>
                  <div><b>3</b><span>Pull the <b>entry</b> signal, then the <b>advance</b> signal. Watch the route light up green.</span></div>
                  <div><b>4</b><span>After the train clears, replace signals → FPL → set the next road.</span></div>
                </div>
                <p className="introRoute">First train 1A42 (Down Main) wants: <b>101 Normal · FPL in · S1 off · S2 off</b></p>
                <button type="button" className="brassBtn" onClick={startDuty}>Ring the bell — begin duty</button>
                <p className="overlayFine">Keys 1–8 work the levers. Sound on for bells, clacks &amp; refusals.</p>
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
                    <p className="gradeScore">Final score <b className="mono">{Math.max(0, sim.score)}</b> of 800</p>
                  </div>
                </div>
                <div className="endStats">
                  <div><span>On time</span><strong>{sim.onTime}</strong></div>
                  <div><span>Delayed</span><strong>{sim.late}</strong></div>
                  <div><span>Near misses</span><strong className={sim.nearMisses ? 'badText' : ''}>{sim.nearMisses}</strong></div>
                  <div><span>SPADs</span><strong className={spadTotal ? 'badText' : ''}>{spadTotal}</strong></div>
                </div>
                <p>{spadTotal === 0 && sim.nearMisses === 0 ? 'Not one train was endangered. The diamond sends its regards.' : 'The interlocking kept you honest — most boxes would have traded warnings. Review the log, then take the frame again.'}</p>
                <button type="button" className="brassBtn" onClick={() => restart(true)}>Take the frame again</button>
              </div>
            </div>
          )}
        </section>

        <LeverFrame levers={levers} onLever={handleLever} hintLever={hintLever} shakingLever={shakingLever} locked={locked} />

        <footer className="dutyFoot">
          <span><b>Scoring</b> — on time +100 · late trains lose 4 pts/sec · SPAD −120 · standing foul of the diamond −40</span>
          <span><b>Routes</b> — A: 1·4 Main · B: 1·5 Branch · C: 6·8 Main · D: 7·8 Branch — every route fouls the diamond, so one at a time.</span>
        </footer>
      </main>
    </div>
  );
}
