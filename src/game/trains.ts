import type { RouteId } from './track';

export type TrainClass = 'Express' | 'Local' | 'Freight';

export interface TrainDef {
  headcode: string;
  route: RouteId;
  cls: TrainClass;
  from: string;
  to: string;
  /** Seconds after duty start when the train enters the panel. */
  spawnAt: number;
  schedLabel: string;
  /** Locomotive + coaching stock / wagons. */
  livery: string; // loco colour
  units: number; // total vehicles incl. loco
  cruise: number; // px/s
}

export const CLOCK_START = 6 * 3600; // 06:00:00
export const CLOCK_RATE = 3; // game seconds per real second

export function clockLabel(elapsedReal: number, startSec: number = CLOCK_START): string {
  const t = startSec + elapsedReal * CLOCK_RATE;
  const hh = Math.floor(t / 3600) % 24;
  const mm = Math.floor((t % 3600) / 60);
  const ss = Math.floor(t % 60);
  const p = (v: number) => String(v).padStart(2, '0');
  return `${p(hh)}:${p(mm)}:${p(ss)}`;
}

const sched = (spawnAt: number) => {
  const t = CLOCK_START + spawnAt * CLOCK_RATE;
  const p = (v: number) => String(v).padStart(2, '0');
  return `${p(Math.floor(t / 3600) % 24)}:${p(Math.floor((t % 3600) / 60))}`;
};

export const TIMETABLE: TrainDef[] = [
  { headcode: '1A42', route: 'DOWN_MAIN', cls: 'Express', from: 'Westford', to: 'Eastfield', spawnAt: 3, schedLabel: sched(3), livery: '#7A1E2B', units: 3, cruise: 92 },
  { headcode: '2B17', route: 'UP_MAIN', cls: 'Local', from: 'Eastfield', to: 'Westford', spawnAt: 28, schedLabel: sched(28), livery: '#17616B', units: 3, cruise: 74 },
  { headcode: '2C08', route: 'DOWN_BRANCH', cls: 'Local', from: 'Westford', to: 'Millbrook', spawnAt: 53, schedLabel: sched(53), livery: '#2E6B34', units: 3, cruise: 74 },
  { headcode: '6D66', route: 'DOWN_MAIN', cls: 'Freight', from: 'Westford', to: 'Eastfield', spawnAt: 79, schedLabel: sched(79), livery: '#5C5548', units: 4, cruise: 58 },
  { headcode: '1E55', route: 'BRANCH_UP', cls: 'Express', from: 'Millbrook', to: 'Westford', spawnAt: 105, schedLabel: sched(105), livery: '#5B2A6E', units: 3, cruise: 88 },
  { headcode: '1A48', route: 'UP_MAIN', cls: 'Express', from: 'Eastfield', to: 'Westford', spawnAt: 131, schedLabel: sched(131), livery: '#7A1E2B', units: 3, cruise: 92 },
  { headcode: '6F31', route: 'DOWN_BRANCH', cls: 'Freight', from: 'Westford', to: 'Millbrook', spawnAt: 157, schedLabel: sched(157), livery: '#8A5A2B', units: 4, cruise: 58 },
  { headcode: '2A90', route: 'DOWN_MAIN', cls: 'Local', from: 'Westford', to: 'Eastfield', spawnAt: 183, schedLabel: sched(183), livery: '#274E7D', units: 3, cruise: 74 },
];

export type TrainStatus =
  | 'Booked' | 'Approaching' | 'Running' | 'Held' | 'On time' | 'Delayed' | 'SPAD';

export interface TrainRuntime extends TrainDef {
  s: number; // front of loco, distance along path
  speed: number;
  spawned: boolean;
  exited: boolean;
  passedSigs: Set<string>;
  spadSigs: Set<string>;
  foulTime: number;
  foulPenalised: boolean;
  delaySec: number | null;
  points: number; // score contribution once exited
  consistLength: number;
  bonus?: boolean; // relief service: +50 bonus points when on time
  rumbled?: boolean; // passed the junction centre (for the rumble sound)
}

export function makeRuntime(def: TrainDef, pathLength: number): TrainRuntime {
  const unitLen = def.cls === 'Freight' ? 50 : 44;
  const gap = 6;
  const exist = 62 + (def.units - 1) * (unitLen + gap);
  return {
    ...def,
    s: 0,
    speed: 0,
    spawned: false,
    exited: false,
    passedSigs: new Set(),
    spadSigs: new Set(),
    foulTime: 0,
    foulPenalised: false,
    delaySec: null,
    points: 0,
    consistLength: exist,
  };
}

/** Expected transit time for delay scoring. */
export function expectedDuration(def: TrainDef, pathLength: number): number {
  return pathLength / def.cruise + 5;
}
