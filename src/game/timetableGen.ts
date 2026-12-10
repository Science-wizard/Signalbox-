// Seeded timetable generation — every duty is a fresh, fair puzzle:
// route order, train classes, headcodes, weather and incidents are all
// dealt from the duty seed, so rerolling the seed deals a new duty.

import type { JunctionDef } from './junctions';
import type { TrainClass, TrainDef } from './trains';

export type PatternId = 'standard' | 'busy' | 'marathon';
export type Weather = 'clear' | 'rain' | 'fog';

export interface PatternDef { id: PatternId; label: string; count: number; interval: number; blurb: string }

export const PATTERNS: PatternDef[] = [
  { id: 'standard', label: 'Standard', count: 8, interval: 25, blurb: '8 trains · a fair shift' },
  { id: 'busy', label: 'Rush Hour', count: 12, interval: 19, blurb: '12 trains · tight turns' },
  { id: 'marathon', label: 'Marathon', count: 16, interval: 16, blurb: '16 trains · the long booked duty' },
];

export interface Possession { routeId: string; startAt: number; duration: number }
export interface GeneratedDuty {
  trains: TrainDef[];
  weather: Weather;
  possession: Possession | null;
  relief: { def: TrainDef; at: number } | null;
  durationSec: number;
}

export function hashSeed(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const LIVERIES: Record<TrainClass, string[]> = {
  Express: ['#7A1E2B', '#5B2A6E', '#1F3A5F', '#00695C'],
  Local: ['#17616B', '#2E6B34', '#274E7D', '#8A5A2B'],
  Freight: ['#5C5548', '#746A5C', '#4A5568', '#6B4A2F'],
};

export function randomSeed(): string {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let s = '';
  for (let i = 0; i < 4; i++) s += letters[Math.floor(Math.random() * letters.length)];
  return s + String(Math.floor(10 + Math.random() * 89));
}

function pickClass(rnd: () => number, allowed?: TrainClass[]): TrainClass {
  const pool = allowed ?? ['Express', 'Local', 'Freight'];
  const r = rnd();
  let cls: TrainClass = r < 0.3 ? 'Express' : r < 0.75 ? 'Local' : 'Freight';
  if (!pool.includes(cls)) cls = pool[0];
  return cls;
}

function makeDef(
  rnd: () => number,
  j: JunctionDef,
  routeId: string,
  spawnAt: number,
  usedCodes: Set<string>,
  bonus = false,
): TrainDef {
  const route = j.routes.find((r) => r.id === routeId) ?? j.routes[0];
  const cls = pickClass(rnd, route.classes);
  const prefix = cls === 'Express' ? '1' : cls === 'Local' ? '2' : '6';
  if (bonus) {
    return {
      headcode: '5Z' + Math.floor(10 + rnd() * 89), route: routeId, cls,
      from: route.fromStation, to: route.toStation, spawnAt,
      schedLabel: '--:--',
      livery: LIVERIES[cls][Math.floor(rnd() * LIVERIES[cls].length)],
      units: cls === 'Freight' ? 4 : 3,
      cruise: cls === 'Express' ? 90 : cls === 'Local' ? 76 : 58,
    };
  }
  let code = '';
  do {
    code = `${prefix}${route.code}${Math.floor(10 + rnd() * 89)}`;
  } while (usedCodes.has(code));
  usedCodes.add(code);
  const palette = LIVERIES[cls];
  return {
    headcode: code, route: routeId, cls,
    from: route.fromStation, to: route.toStation, spawnAt,
    schedLabel: '--:--',
    livery: palette[Math.floor(rnd() * palette.length)],
    units: cls === 'Express' ? 3 : cls === 'Local' ? 2 + (rnd() < 0.5 ? 1 : 0) : 3 + Math.floor(rnd() * 3),
    cruise: cls === 'Express' ? 88 + rnd() * 10 : cls === 'Local' ? 72 + rnd() * 10 : 54 + rnd() * 10,
  };
}

export function generateDuty(j: JunctionDef, patternId: PatternId, seed: string): GeneratedDuty {
  const pattern = PATTERNS.find((p) => p.id === patternId) ?? PATTERNS[0];
  const rnd = mulberry32(hashSeed(seed.toUpperCase()));
  const used = new Set<string>();

  // Route order: shuffled cycles so every road works regularly,
  // never three of the same road in a row.
  const order: string[] = [];
  let last = '';
  let runLen = 0;
  while (order.length < pattern.count) {
    const bag = j.routes.map((r) => r.id).sort(() => rnd() - 0.5);
    for (const id of bag) {
      if (order.length >= pattern.count) break;
      if (id === last && runLen >= 2) continue;
      order.push(id);
      runLen = id === last ? runLen + 1 : 1;
      last = id;
    }
    if (bag.every((id) => id === last && runLen >= 2)) {
      const other = j.routes.find((r) => r.id !== last)!.id;
      order.push(other);
      last = other;
      runLen = 1;
    }
  }

  let t = 3;
  const trains = order.map((routeId) => {
    const def = makeDef(rnd, j, routeId, t, used);
    t += pattern.interval * (0.85 + rnd() * 0.3);
    return def;
  });
  const durationSec = t + 30;

  const wr = rnd();
  const weather: Weather = wr < 0.5 ? 'clear' : wr < 0.78 ? 'rain' : 'fog';

  let possession: Possession | null = null;
  if (pattern.count >= 12 && rnd() < 0.7) {
    const route = j.routes[Math.floor(rnd() * j.routes.length)];
    possession = { routeId: route.id, startAt: Math.round(durationSec * 0.42), duration: 45 + Math.round(rnd() * 20) };
  }

  let relief: GeneratedDuty['relief'] = null;
  if (rnd() < 0.65) {
    const route = j.routes[Math.floor(rnd() * j.routes.length)];
    const at = Math.round(durationSec * 0.62);
    relief = { def: makeDef(rnd, j, route.id, at, used, true), at };
  }

  // Scheduled labels from the junction clock (3 game-sec per real-sec).
  for (const def of [...trains, ...(relief ? [relief.def] : [])]) {
    const abs = j.clockStartSec + def.spawnAt * 3;
    const p = (v: number) => String(v).padStart(2, '0');
    def.schedLabel = `${p(Math.floor(abs / 3600) % 24)}:${p(Math.floor((abs % 3600) / 60))}`;
  }

  return { trains, weather, possession, relief, durationSec };
}
