// Signaller's career book — best scores and junction unlocks,
// persisted in localStorage so the frame remembers your previous duties.

import { JUNCTIONS, NEXT_UNLOCK } from './junctions';

const KEY = 'signalbox-career-v1';
const PREF_KEY = 'signalbox-prefs-v1';

export interface Career {
  best: Record<string, number>; // `${junctionId}:${pattern}` → score
  unlocked: string[];
  duties: number; // duties completed all-time
  trainsCleared: number;
}

const freshCareer = (): Career => ({ best: {}, unlocked: ['ashford'], duties: 0, trainsCleared: 0 });

export function loadCareer(): Career {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return freshCareer();
    const parsed = JSON.parse(raw) as Career;
    return { ...freshCareer(), ...parsed, unlocked: Array.from(new Set(['ashford', ...(parsed.unlocked ?? [])])) };
  } catch {
    return freshCareer();
  }
}

function saveCareer(c: Career) {
  try {
    localStorage.setItem(KEY, JSON.stringify(c));
  } catch {
    /* private mode — career book stays in memory only */
  }
}

export interface DutyRecord { isBest: boolean; best: number; newlyUnlocked: string | null; career: Career }

export function recordDuty(junctionId: string, pattern: string, score: number, trainsCleared: number): DutyRecord {
  const career = loadCareer();
  const key = `${junctionId}:${pattern}`;
  const prevBest = career.best[key] ?? 0;
  const isBest = score > prevBest;
  if (isBest) career.best[key] = score;
  career.duties += 1;
  career.trainsCleared += trainsCleared;
  let newlyUnlocked: string | null = null;
  const next = NEXT_UNLOCK[junctionId];
  if (next && !career.unlocked.includes(next)) {
    career.unlocked.push(next);
    newlyUnlocked = next;
  }
  saveCareer(career);
  return { isBest, best: career.best[key], newlyUnlocked, career };
}

export function bestFor(career: Career, junctionId: string): number {
  let best = 0;
  for (const [k, v] of Object.entries(career.best)) {
    if (k.startsWith(`${junctionId}:`)) best = Math.max(best, v);
  }
  return best;
}

export interface Prefs { junctionId: string; pattern: string; signaller: string }

export function loadPrefs(): Prefs {
  const dflt: Prefs = { junctionId: 'ashford', pattern: 'standard', signaller: 'J. Hartley' };
  try {
    const raw = localStorage.getItem(PREF_KEY);
    if (!raw) return dflt;
    return { ...dflt, ...(JSON.parse(raw) as Partial<Prefs>) };
  } catch {
    return dflt;
  }
}

export function savePrefs(p: Prefs) {
  try {
    localStorage.setItem(PREF_KEY, JSON.stringify(p));
  } catch {
    /* ignore */
  }
}

export { JUNCTIONS };
