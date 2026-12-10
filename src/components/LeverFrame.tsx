import { LEVER_META, lever, type LeverState } from '../game/interlocking';
import type { RouteId } from '../game/track';
import { routeDef } from '../game/interlocking';

interface Props {
  levers: LeverState;
  onLever: (n: number) => void;
  hintLever: number | null;
  shakingLever: number | null;
  locked: RouteId | null;
}

function stateLabel(n: number, pulled: boolean): string {
  if (n === 2) return pulled ? 'BRANCH' : 'MAIN';
  if (n === 3) return pulled ? 'LOCKED' : 'FREE';
  return pulled ? 'OFF · GREEN' : 'ON · DANGER';
}

export default function LeverFrame({ levers, onLever, hintLever, shakingLever, locked }: Props) {
  return (
    <div className="leverFrameWrap">
      <div className="leverFrameHead">
        <span className="frameTitle">SKINNER &amp; Co. · LEVER FRAME No. 2 · 8 LEVERS</span>
        <span className={locked ? 'lockLamp on' : 'lockLamp'}>
          {locked ? `ROUTE ${routeDef(locked).code} LOCKED — ${routeDef(locked).name.toUpperCase()}` : 'FRAME FREE — NO ROUTE SET'}
        </span>
      </div>
      <div className="leverFrame">
        {LEVER_META.map((m) => {
          const pulled = lever(levers, m.n);
          const isHint = hintLever === m.n;
          const isShaking = shakingLever === m.n;
          return (
            <button
              key={m.n}
              type="button"
              className={`leverCol${isHint ? ' hintNext' : ''}${isShaking ? ' shaking' : ''}${pulled ? ' isPulled' : ''}`}
              onClick={() => onLever(m.n)}
              title={`${m.desc} — click or press ${m.n}`}
              aria-label={`Lever ${m.n}: ${m.name}. ${stateLabel(m.n, pulled)}. Activate to ${pulled ? 'replace' : 'pull'}.`}
            >
              {isHint && <span className="nextTag">NEXT ▼</span>}
              <span className="numPlate">{m.n}</span>
              <span className="leverStage">
                <span className="quadrantArc" />
                <span className={`leverPivot${pulled ? ' pulled' : ''}`}>
                  <span className="leverRod">
                    <span className={`leverGrip grip-${m.grip}`} />
                    <span className="leverCollar" />
                  </span>
                </span>
                <span className="leverBase" />
              </span>
              <span className="leverName">{m.name}</span>
              <span className="leverSub">{m.sub}</span>
              <span className={`leverState${pulled ? ' rev' : ''}`}>{stateLabel(m.n, pulled)}</span>
            </button>
          );
        })}
      </div>
      <div className="frameFoot">Click a lever — or press keys 1–8. Levers refuse when the interlocking says no. Listen for the bell.</div>
    </div>
  );
}
