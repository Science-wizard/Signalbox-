import {
  DIAMOND, MERGE, SIGNAL_GEO, nearestS, subPathD,
  type Path, type RoutePaths,
} from '../game/track';
import { SIGNAL_LEVER, lockedRoute, lever, type LeverState } from '../game/interlocking';
import type { TrainRuntime } from '../game/trains';

interface Props {
  paths: RoutePaths;
  trains: TrainRuntime[];
  levers: LeverState;
  diamondFouling: boolean;
}

function fullD(path: Path): string {
  let d = '';
  const steps = Math.ceil(path.length / 24);
  for (let i = 0; i <= steps; i++) {
    const p = path.pointAt((path.length * i) / steps);
    d += `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)} `;
  }
  return d;
}

const FREIGHT_WAGONS = ['#6B6257', '#7A4A2B', '#55604F', '#746A5C'];

function TrainConsist({ train, paths }: { train: TrainRuntime; paths: RoutePaths }) {
  const path = paths[train.route];
  const isFreight = train.cls === 'Freight';
  const unitLens = isFreight
    ? [62, 48, 48, 48]
    : [62, 44, 44];
  const units = unitLens.slice(0, train.units);
  let front = train.s;
  const rendered = units.map((len, i) => {
    const centreS = front - len / 2;
    const p = path.pointAt(centreS);
    const g = (
      <g key={i} transform={`translate(${p.x.toFixed(1)},${p.y.toFixed(1)}) rotate(${p.angle.toFixed(1)})`}>
        {i === 0 ? (
          <>
            <rect x={-len / 2} y={-10.5} width={len} height={21} rx={5} fill={train.livery} stroke="#1C1A16" strokeWidth={1.6} />
            <rect x={-len / 2 + 5} y={-10.5} width={len - 14} height={6} rx={3} fill="#F3EAD0" opacity={0.88} />
            <rect x={len / 2 - 15} y={-8} width={9} height={16} rx={2} fill="#D8E4E8" stroke="#1C1A16" strokeWidth={1} />
            <rect x={-len / 2 + 4} y={3.4} width={len - 8} height={3.4} rx={1.6} fill="#E9C767" />
            <circle cx={len / 2 - 3} cy={0} r={2.6} fill="#FFE9A8" stroke="#1C1A16" strokeWidth={0.8} />
          </>
        ) : isFreight ? (
          <>
            <rect x={-len / 2} y={-9.5} width={len} height={19} rx={3} fill={FREIGHT_WAGONS[i % FREIGHT_WAGONS.length]} stroke="#1C1A16" strokeWidth={1.4} />
            <rect x={-len / 2 + 5} y={-5.5} width={len - 10} height={11} rx={2} fill="#2E2A24" opacity={0.75} />
          </>
        ) : (
          <>
            <rect x={-len / 2} y={-10} width={len} height={20} rx={5} fill={train.livery} stroke="#1C1A16" strokeWidth={1.5} />
            <rect x={-len / 2 + 4} y={-7} width={len - 8} height={5} rx={2} fill="#F3EAD0" opacity={0.9} />
            <rect x={-len / 2 + 4} y={3.6} width={len - 8} height={3} rx={1.4} fill="#E9C767" />
          </>
        )}
      </g>
    );
    front -= len + 6;
    return g;
  });

  const loco = path.pointAt(train.s - 31);
  const plateX = Math.max(34, Math.min(1206, loco.x));
  const plateY = loco.y - 30;
  return (
    <g className="trainGroup">
      {rendered}
      <g transform={`translate(${plateX},${plateY})`}>
        <rect x={-25} y={-9} width={50} height={18} rx={3} fill="#221F1A" stroke="#C9B98A" strokeWidth={1} />
        <rect x={-21} y={-5} width={7} height={10} rx={1.5} fill={train.livery} stroke="#F3EAD0" strokeWidth={0.7} />
        <text x={4} y={4.5} textAnchor="middle" className="svgTrainId">{train.headcode}</text>
      </g>
    </g>
  );
}

function PointsStand({ x, y, reverse, branchAngle, label }: { x: number; y: number; reverse: boolean; branchAngle: number; label: string }) {
  return (
    <g transform={`translate(${x},${y})`}>
      <rect x={-26} y={-15} width={52} height={30} rx={4} fill="#F6EED6" stroke="#3A3428" strokeWidth={1.6} />
      <line x1={-14} y1={0} x2={14} y2={0} stroke="#8A7A52" strokeWidth={2} strokeDasharray="3 3" />
      <g style={{ transform: `rotate(${reverse ? branchAngle : 0}deg)`, transformOrigin: '27% 50%' }} className="pointsNeedle">
        <line x1={-7} y1={0} x2={15} y2={0} stroke="#B98A1F" strokeWidth={4.4} strokeLinecap="round" />
        <path d="M15,0 L8,-4 L8,4 Z" fill="#8A6D1F" />
      </g>
      <circle cx={-17} cy={-8} r={3.4} fill={reverse ? '#5C5548' : '#2E9E5B'} stroke="#3A3428" strokeWidth={1} />
      <circle cx={19} cy={-8} r={3.4} fill={reverse ? '#D98E1B' : '#8A7A52'} stroke="#3A3428" strokeWidth={1} />
      <text x={0} y={12} textAnchor="middle" className="svgTinyPlate">{label}</text>
    </g>
  );
}

export default function TrackDiagram({ paths, trains, levers, diamondFouling }: Props) {
  const locked = lockedRoute(levers);
  const reverse = lever(levers, 2);
  const active = trains.filter((t) => t.spawned && !t.exited);
  const dDown = nearestS(paths.DOWN_MAIN, DIAMOND);
  const dBranch = nearestS(paths.DOWN_BRANCH, DIAMOND);
  const mUp = nearestS(paths.UP_MAIN, MERGE);
  const mBranchUp = nearestS(paths.BRANCH_UP, MERGE);

  return (
    <svg viewBox="0 0 1240 430" className="trackSvg" role="img" aria-label="Ashford Junction track diagram">
      {/* compass */}
      <g transform="translate(38,40)" opacity={0.75}>
        <circle r={19} fill="none" stroke="#6E5F3E" strokeWidth={1.4} />
        <path d="M0,-15 L5,2 L0,-3 L-5,2 Z" fill="#6E5F3E" />
        <text x={0} y={-24} textAnchor="middle" className="svgTinyPlate">N</text>
      </g>
      <text x={18} y={414} className="svgPanelRef">PANEL 101 · ASHFORD JCN</text>

      {/* physical tracks: ballast, black band, cream centre */}
      {[paths.DOWN_MAIN, paths.UP_MAIN, paths.BRANCH_UP].map((p, i) => (
        <g key={i} fill="none">
          <path d={fullD(p)} stroke="#C3B28A" strokeWidth={17} strokeLinecap="round" />
          <path d={fullD(p)} stroke="#2B2820" strokeWidth={12} strokeLinecap="round" />
          <path d={fullD(p)} stroke="#F4EAD0" strokeWidth={3.4} strokeLinecap="round" />
        </g>
      ))}

      {/* points-set road state: selected road glows amber, the road not set dims away */}
      <g key={reverse ? 'rev' : 'nor'} className="roadFade">
        {reverse ? (
          <>
            <path d={subPathD(paths.BRANCH_UP, 0, mBranchUp)} className="roadAmber" />
            <path d={subPathD(paths.DOWN_MAIN, dDown, paths.DOWN_MAIN.length)} className="roadMuted" />
            <path d={subPathD(paths.UP_MAIN, 0, mUp)} className="roadMuted" />
          </>
        ) : (
          <>
            <path d={fullD(paths.DOWN_MAIN)} className="roadAmber" />
            <path d={fullD(paths.UP_MAIN)} className="roadAmber" />
            <path d={subPathD(paths.BRANCH_UP, 0, mBranchUp)} className="roadMuted" />
          </>
        )}
      </g>

      {/* locked route illumination over the track bed */}
      {locked && (
        <path d={fullD(paths[locked])} className="routeGlow" strokeLinecap="round" fill="none" />
      )}

      {/* occupied track circuits flood the section the train stands in */}
      {active.map((t) => {
        const d = subPathD(paths[t.route], t.s - t.consistLength, t.s);
        return d ? <path key={t.headcode} d={d} stroke="#C1272D" strokeWidth={23} strokeLinecap="round" fill="none" opacity={0.42} /> : null;
      })}

      {/* track circuit boundary ticks */}
      {[150, 420, 520, 705, 900].map((x) => (
        <g key={`t${x}`} stroke="#F6EED6" strokeWidth={3}>
          <line x1={x} y1={198} x2={x} y2={222} />
          <line x1={x} y1={318} x2={x} y2={342} />
        </g>
      ))}

      {/* diamond crossing */}
      <g transform={`translate(${DIAMOND.x},${DIAMOND.y})`}>
        <rect x={-14} y={-14} width={28} height={28} transform="rotate(45)" fill="#F6EED6" stroke="#2B2820" strokeWidth={3} />
        <line x1={-8} y1={-8} x2={8} y2={8} stroke="#2B2820" strokeWidth={2.4} />
        <line x1={8} y1={-8} x2={-8} y2={8} stroke="#2B2820" strokeWidth={2.4} />
        {diamondFouling && <circle r={34} className="foulRing" fill="none" stroke="#C1272D" strokeWidth={3} />}
      </g>
      <text x={DIAMOND.x} y={DIAMOND.y - 34} textAnchor="middle" className="svgPlate">DIAMOND</text>

      {/* points stands */}
      <PointsStand x={DIAMOND.x - 92} y={DIAMOND.y - 42} reverse={reverse} branchAngle={-26} label="101A" />
      <PointsStand x={MERGE.x - 8} y={MERGE.y + 44} reverse={reverse} branchAngle={-42} label="101B" />

      {/* turnout blades — bright brass lies on the road 101 is set for */}
      <g fill="none" strokeLinecap="round">
        <path d={subPathD(paths.DOWN_MAIN, dDown - 38, dDown + 78)} className={reverse ? 'bladeIdle' : 'bladeActive'} />
        <path d={subPathD(paths.DOWN_BRANCH, dBranch - 38, dBranch + 78)} className={reverse ? 'bladeActive' : 'bladeIdle'} />
        <path d={subPathD(paths.UP_MAIN, mUp - 38, mUp + 38)} className={reverse ? 'bladeIdle' : 'bladeActive'} />
        <path d={subPathD(paths.BRANCH_UP, mBranchUp - 78, mBranchUp + 38)} className={reverse ? 'bladeActive' : 'bladeIdle'} />
      </g>

      {/* signals */}
      {SIGNAL_GEO.map((sg) => {
        const on = lever(levers, SIGNAL_LEVER[sg.id]);
        const above = sg.labelSide === 'above';
        const stemTo = above ? sg.glyph.y + 16 : sg.glyph.y - 16;
        return (
          <g key={sg.id} transform={`translate(${sg.glyph.x},${sg.glyph.y})`}>
            <line x1={0} y1={above ? 14 : -14} x2={0} y2={stemTo - sg.glyph.y + (above ? 26 : -26)} stroke="#2B2820" strokeWidth={3} />
            <rect x={-9} y={-17} width={18} height={34} rx={5} fill="#221F1A" stroke="#0F0E0C" strokeWidth={1.4} />
            <g className="sigArm" style={{ transform: `rotate(${on ? 48 : 0}deg)` }}>
              <rect x={0} y={-16.5} width={34} height={7} rx={2.5} fill={on ? '#2E9E5B' : '#C1272D'} stroke="#1C1A16" strokeWidth={1.2} />
              {!on && <rect x={20} y={-16.5} width={6} height={7} fill="#F6EED6" />}
            </g>
            <circle cx={0} cy={-8} r={5.2} fill={on ? '#5C2A26' : '#E03A30'} stroke="#0F0E0C" strokeWidth={1} className={on ? '' : 'lampRedGlow'} />
            <circle cx={0} cy={8} r={5.2} fill={on ? '#35E08A' : '#1E4030'} stroke="#0F0E0C" strokeWidth={1} className={on ? 'lampGreenGlow' : ''} />
            <g transform={above ? 'translate(16,10)' : 'translate(-44,8)'}>
              <rect x={0} y={-8} width={26} height={16} rx={3} fill="#F6EED6" stroke="#3A3428" strokeWidth={1.3} />
              <text x={13} y={4} textAnchor="middle" className="svgTinyPlate">{sg.id}</text>
            </g>
          </g>
        );
      })}

      {/* location plates */}
      <g className="svgLocPlate">
        <text x={16} y={168}>← WESTFORD</text>
        <text x={1224} y={168} textAnchor="end">EASTFIELD →</text>
        <text x={1224} y={352} textAnchor="end" className="svgLocPlateDim">UP MAIN · EASTFIELD</text>
        <text x={16} y={352} className="svgLocPlateDim">← UP MAIN · WESTFORD</text>
      </g>
      <text x={958} y={52} textAnchor="middle" className="svgLocPlate" transform="rotate(-13 958 52)">MILLBROOK BRANCH ↓</text>
      <text x={330} y={194} className="svgTrackName">DOWN MAIN</text>
      <text x={330} y={318} className="svgTrackName">UP MAIN</text>

      {/* scale bar */}
      <g transform="translate(1080,404)">
        <rect x={0} y={0} width={70} height={7} fill="#2B2820" />
        <rect x={70} y={0} width={70} height={7} fill="#F6EED6" stroke="#2B2820" strokeWidth={1.2} />
        <text x={70} y={20} textAnchor="middle" className="svgTinyPlate">1 MILE</text>
      </g>

      {/* trains on top */}
      {active.map((t) => (
        <TrainConsist key={t.headcode} train={t} paths={paths} />
      ))}
    </svg>
  );
}

export function DiagramLegend() {
  return (
    <div className="diagramLegend" aria-label="Track diagram legend">
      <span><i className="lg lg-blade" />Brass blades = road 101 is set for</span>
      <span><i className="lg lg-amber" />Amber wash = points selected</span>
      <span><i className="lg lg-green" />Green dash = route locked, signals off</span>
      <span><i className="lg lg-red" />Red flood = track circuit occupied</span>
      <span><i className="lg lg-dim" />Dimmed track = road not set</span>
    </div>
  );
}
