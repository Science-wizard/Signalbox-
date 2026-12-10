import { ROUTES, routeDef, lockedRoute, type LeverState } from '../game/interlocking';
import type { RouteId } from '../game/track';
import type { TrainRuntime, TrainStatus } from '../game/trains';
import { clockLabel } from '../game/trains';

export function trainStatus(t: TrainRuntime): TrainStatus {
  if (t.spadSigs.size > 0 && !t.exited) return 'SPAD';
  if (t.exited) return (t.delaySec ?? 0) <= 6 ? 'On time' : 'Delayed';
  if (!t.spawned) return 'Booked';
  if (t.speed < 4 && t.s > 60) return 'Held';
  if (t.s < 320) return 'Approaching';
  return 'Running';
}

export function Timetable({ trains, elapsed }: { trains: TrainRuntime[]; elapsed: number }) {
  const nextIdx = trains.findIndex((t) => !t.exited);
  return (
    <section className="panelCard timetableCard">
      <header className="cardHead">
        <h2>Train Describers</h2>
        <span className="cardHeadClock">{clockLabel(elapsed)}</span>
      </header>
      <div className="ttRows">
        {trains.map((t, i) => {
          const st = trainStatus(t);
          const isNext = i === nextIdx && !t.exited;
          return (
            <div key={t.headcode} className={`ttRow${isNext ? ' isNext' : ''}${t.exited ? ' isDone' : ''}`}>
              <span className="ttSched">{t.schedLabel}</span>
              <span className="ttHead" style={{ borderLeftColor: t.livery }}>{t.headcode}</span>
              <span className="ttRoute">{routeDef(t.route).name}</span>
              <span className="ttFrom">{t.from} → {t.to}</span>
              <span className="ttCls">{t.cls}</span>
              <span className={`ttStatus st-${st.replace(' ', '')}`}>
                {t.exited
                  ? (t.delaySec ?? 0) <= 6 ? `+${t.points}` : `−${Math.round(t.delaySec ?? 0)}s`
                  : st === 'Booked' ? `due in ${Math.max(0, Math.round(t.spawnAt - elapsed))}s`
                  : st}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function RouteLockingTable({ levers }: { levers: LeverState }) {
  const locked: RouteId | null = lockedRoute(levers);
  return (
    <section className="panelCard lockingCard">
      <header className="cardHead">
        <h2>Route-Locking Table</h2>
        <span className={`lockPill${locked ? ' on' : ''}`}>{locked ? `ROUTE ${routeDef(locked).code} SET` : 'NO ROUTE'}</span>
      </header>
      <table className="lockTable">
        <thead>
          <tr><th>Rte</th><th>Route</th><th>Signals</th><th>101</th><th>FPL</th><th>Fouls / conflicts</th></tr>
        </thead>
        <tbody>
          {ROUTES.map((r) => (
            <tr key={r.id} className={locked === r.id ? 'rowLocked' : ''}>
              <td className="lockCode">{r.code}</td>
              <td>{r.name}</td>
              <td className="mono">{r.entrySignal}·{r.advanceSignal}</td>
              <td>{r.points === 'N' ? 'MAIN' : 'BRANCH'}</td>
              <td>3</td>
              <td className="foulsCell">{r.fouls}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="rulesList">
        <li>Points 101 cannot move with FPL in, signals off, or a train fouling.</li>
        <li>Every route fouls the diamond — one route at a time, no exceptions.</li>
        <li>Entry signal first, advance signal second. Approach locking holds signals a train is running toward.</li>
      </ul>
    </section>
  );
}

export interface LogEvent { time: number; text: string; tone: 'info' | 'ok' | 'warn' | 'bad' }

export function EventLog({ events }: { events: LogEvent[] }) {
  const last = events.slice(-6).reverse();
  return (
    <section className="panelCard logCard">
      <header className="cardHead"><h2>Signal Box Log</h2></header>
      <ul className="logList">
        {last.length === 0 && <li className="logEmpty">Frame silent. Awaiting the bell…</li>}
        {last.map((e, i) => (
          <li key={i} className={`log-${e.tone}`}>
            <span className="logTime">{clockLabel(e.time)}</span>
            <span>{e.text}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
