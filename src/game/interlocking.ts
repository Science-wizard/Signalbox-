// Lever-frame interlocking for Ashford Junction.
//
// Frame (left to right):
//   1  S1          Down Home signal          (entry, Down direction)
//   2  POINTS 101  Junction turnout          (Normal = Main, Reverse = Branch)
//   3  FPL 101     Facing point lock         (locks 101 in its normal/reverse setting)
//   4  S2          Down Main signal          (Junction → East Main)
//   5  S3          Down Branch signal        (Junction → Branch)
//   6  S4          Up Home signal            (entry, Up Main)
//   7  S5          Branch Up signal          (entry, Branch → West)
//   8  S6          West Exit signal          (Junction → Westford)
//
// Routes and their locking:
//   A DOWN MAIN    S1 + S2   points Normal    fouls: diamond
//   B DOWN BRANCH  S1 + S3   points Reverse   fouls: diamond, branch single line
//   C UP MAIN      S4 + S6   points Normal    fouls: merge, diamond
//   D BRANCH UP    S5 + S6   points Reverse   fouls: diamond, merge, branch single line
// Every route fouls the diamond crossing, so only one route can be set at a time.

import type { RouteId } from './track';

export type LeverState = boolean[]; // index 0..7 → levers 1..8, true = pulled (Reverse)

export const lever = (s: LeverState, n: number) => s[n - 1];
export const pointsReverse = (s: LeverState) => lever(s, 2);
export const fplPulled = (s: LeverState) => lever(s, 3);

export interface RouteDef {
  id: RouteId;
  code: string;
  name: string;
  points: 'N' | 'R';
  entryLever: number;
  entrySignal: string;
  advanceLever: number;
  advanceSignal: string;
  fouls: string;
  description: string;
}

export const ROUTES: RouteDef[] = [
  {
    id: 'DOWN_MAIN', code: 'A', name: 'Down Main',
    points: 'N', entryLever: 1, entrySignal: 'S1', advanceLever: 4, advanceSignal: 'S2',
    fouls: 'Diamond 101',
    description: 'Westford → Eastfield via the main line',
  },
  {
    id: 'DOWN_BRANCH', code: 'B', name: 'Down Branch',
    points: 'R', entryLever: 1, entrySignal: 'S1', advanceLever: 5, advanceSignal: 'S3',
    fouls: 'Diamond 101 · Branch single line',
    description: 'Westford → Millbrook via the branch',
  },
  {
    id: 'UP_MAIN', code: 'C', name: 'Up Main',
    points: 'N', entryLever: 6, entrySignal: 'S4', advanceLever: 8, advanceSignal: 'S6',
    fouls: 'Merge 101 · Diamond 101',
    description: 'Eastfield → Westford via the main line',
  },
  {
    id: 'BRANCH_UP', code: 'D', name: 'Branch Up',
    points: 'R', entryLever: 7, entrySignal: 'S5', advanceLever: 8, advanceSignal: 'S6',
    fouls: 'Branch single line · Diamond 101 · Merge 101',
    description: 'Millbrook → Westford via the branch',
  },
];

export const routeDef = (id: RouteId) => ROUTES.find((r) => r.id === id)!;

export interface SignalDef {
  id: string;
  lever: number;
  name: string;
  kind: 'entry' | 'advance';
}

/** Which signals protect each route, in running order. */
export const ROUTE_SIGNALS: Record<RouteId, [string, string]> = {
  DOWN_MAIN: ['S1', 'S2'],
  DOWN_BRANCH: ['S1', 'S3'],
  UP_MAIN: ['S4', 'S6'],
  BRANCH_UP: ['S5', 'S6'],
};

export const SIGNAL_LEVER: Record<string, number> = {
  S1: 1, S2: 4, S3: 5, S4: 6, S5: 7, S6: 8,
};

export const LEVER_META: { n: number; name: string; sub: string; grip: 'red' | 'black' | 'blue'; desc: string }[] = [
  { n: 1, name: 'Down Home', sub: 'S1 · entry', grip: 'red', desc: 'Signal S1 — admits Down trains from Westford' },
  { n: 2, name: 'Points 101', sub: 'turnout', grip: 'black', desc: 'Points 101 — Normal = Main line · Reverse = Branch' },
  { n: 3, name: 'FPL 101', sub: 'point lock', grip: 'blue', desc: 'Facing point lock — locks 101 in its selected position' },
  { n: 4, name: 'Down Main', sub: 'S2 · advance', grip: 'red', desc: 'Signal S2 — Down route to Eastfield (Main)' },
  { n: 5, name: 'Down Branch', sub: 'S3 · advance', grip: 'red', desc: 'Signal S3 — Down route to Millbrook (Branch)' },
  { n: 6, name: 'Up Home', sub: 'S4 · entry', grip: 'red', desc: 'Signal S4 — admits Up Main trains from Eastfield' },
  { n: 7, name: 'Branch Up', sub: 'S5 · entry', grip: 'red', desc: 'Signal S5 — admits Branch trains toward Westford' },
  { n: 8, name: 'West Exit', sub: 'S6 · advance', grip: 'red', desc: 'Signal S6 — exit from the junction to Westford' },
];

/** Route currently locked by pulled signals, or null. */
export function lockedRoute(s: LeverState): RouteId | null {
  if (lever(s, 4)) return 'DOWN_MAIN';
  if (lever(s, 5)) return 'DOWN_BRANCH';
  if (lever(s, 6)) return 'UP_MAIN';
  if (lever(s, 7)) return 'BRANCH_UP';
  if (lever(s, 1)) return pointsReverse(s) ? 'DOWN_BRANCH' : 'DOWN_MAIN';
  if (lever(s, 8)) return pointsReverse(s) ? 'BRANCH_UP' : 'UP_MAIN';
  return null;
}

export const anySignalPulled = (s: LeverState) =>
  lever(s, 1) || lever(s, 4) || lever(s, 5) || lever(s, 6) || lever(s, 7) || lever(s, 8);

export interface InterlockContext {
  pointsFouled: boolean;
  diamondFouledBy: string | null; // headcode of a train fouling the diamond, and its route
  diamondFouledRoute: RouteId | null;
  branchConflict: string | null; // opposing train on the branch single line (for S3/S5)
  approachLocked: Record<string, boolean>; // signal id → true
}

export interface ToggleResult {
  ok: boolean;
  message: string;
}

const ok = (message: string): ToggleResult => ({ ok: true, message });
const no = (message: string): ToggleResult => ({ ok: false, message });

function desiredRouteForSignal(signalId: string, s: LeverState): RouteId {
  switch (signalId) {
    case 'S1': return pointsReverse(s) ? 'DOWN_BRANCH' : 'DOWN_MAIN';
    case 'S2': return 'DOWN_MAIN';
    case 'S3': return 'DOWN_BRANCH';
    case 'S4': return 'UP_MAIN';
    case 'S5': return 'BRANCH_UP';
    case 'S6':
      if (lever(s, 6)) return 'UP_MAIN';
      if (lever(s, 7)) return 'BRANCH_UP';
      return pointsReverse(s) ? 'BRANCH_UP' : 'UP_MAIN';
    default: return 'DOWN_MAIN';
  }
}

const SIGNAL_NAME: Record<string, string> = {
  S1: 'S1 Down Home', S2: 'S2 Down Main', S3: 'S3 Down Branch',
  S4: 'S4 Up Home', S5: 'S5 Branch Up', S6: 'S6 West Exit',
};

/** Attempt to move a lever. Returns acceptance + the interlocking message. */
export function attemptToggle(n: number, s: LeverState, ctx: InterlockContext): ToggleResult {
  const pulling = !lever(s, n);

  // ---- Points 101 ----
  if (n === 2) {
    if (fplPulled(s)) return no('FPL 101 is pulled — the points are locked. Replace lever 3 first.');
    if (anySignalPulled(s)) return no('Route is locked over 101. Replace the signals first.');
    if (ctx.pointsFouled) return no('Train fouling points 101 — cannot move the turnout.');
    return ok(pulling ? '101 reversed — points set for the BRANCH.' : '101 normal — points set for the MAIN line.');
  }

  // ---- FPL 101 ----
  if (n === 3) {
    if (pulling) {
      if (ctx.pointsFouled) return no('Train fouling 101 — the lock cannot be thrown under a train.');
      return ok('FPL 101 pulled — points locked.');
    }
    if (anySignalPulled(s)) return no('Signals are off over 101. Replace them before releasing the FPL.');
    return ok('FPL 101 replaced — points free.');
  }

  // ---- Signals ----
  const signalId = Object.keys(SIGNAL_LEVER).find((k) => SIGNAL_LEVER[k] === n)!;
  const name = SIGNAL_NAME[signalId];
  const want = desiredRouteForSignal(signalId, s);
  const def = routeDef(want);

  if (pulling) {
    if (!fplPulled(s)) return no(`${name} is locked by 101 FPL — pull lever 3 (blue) first.`);
    // Points must face the route.
    if (signalId === 'S2' && pointsReverse(s)) return no('S2 needs the MAIN line — 101 is set for BRANCH. Replace lever 2 (points) — FPL first.');
    if (signalId === 'S3' && !pointsReverse(s)) return no('S3 needs the BRANCH — 101 is set for MAIN. Reverse lever 2 (points) — FPL first.');
    if (signalId === 'S4' && pointsReverse(s)) return no('S4 needs the MAIN line — 101 is set for BRANCH.');
    if (signalId === 'S5' && !pointsReverse(s)) return no('S5 needs the BRANCH — 101 is set for MAIN.');
    // Advance signals need their entry signal off first.
    if ((signalId === 'S2' || signalId === 'S3') && !lever(s, 1)) {
      return no(`${name} is approach-locked to ${def.entrySignal} — pull lever 1 (S1) first.`);
    }
    if (signalId === 'S6' && !lever(s, 6) && !lever(s, 7)) {
      return no('S6 needs an entry signal first — pull S4 (lever 6) or S5 (lever 7).');
    }
    // One route at a time: everything fouls the diamond.
    const locked = lockedRoute(s);
    if (locked && locked !== want) {
      return no(`Route ${routeDef(locked).code} (${routeDef(locked).name}) is locked over the diamond. ${name} conflicts — replace its signals first.`);
    }
    if (ctx.diamondFouledBy && ctx.diamondFouledRoute !== want) {
      return no(`Diamond crossing fouled by ${ctx.diamondFouledBy} — ${name} refused until it clears.`);
    }
    if ((signalId === 'S3' || signalId === 'S5') && ctx.branchConflict) {
      return no(`Branch single line occupied by ${ctx.branchConflict} — ${name} refused.`);
    }
    return ok(`${name} OFF — Route ${def.code} (${def.name})${signalId === def.entrySignal ? ' entry' : ''} set.`);
  }

  // Replacing a signal.
  if (ctx.approachLocked[signalId]) {
    return no(`Approach locking holds ${name} — train approaching at speed. Let it pass or stop first.`);
  }
  return ok(`${name} replaced — signal to DANGER.`);
}

/** Desired lever sequence for a route, e.g. for the hint engine. */
export function desiredSequence(route: RouteId): { lever: number; to: boolean }[] {
  const def = routeDef(route);
  return [
    { lever: 2, to: def.points === 'R' },
    { lever: 3, to: true },
    { lever: def.entryLever, to: true },
    { lever: def.advanceLever, to: true },
  ];
}

export interface Hint {
  lever: number;
  pulling: boolean;
  text: string;
}

/** Work out the next lever the signaller should move for the target train. */
export function computeHint(s: LeverState, route: RouteId, headcode: string): Hint | null {
  const def = routeDef(route);
  const seq = desiredSequence(route);
  const mySignals = [SIGNAL_LEVER[def.entrySignal], SIGNAL_LEVER[def.advanceSignal]];

  // 1. Another route's signals are pulled — clear them (advance first).
  const foreign = [4, 5, 6, 7, 8, 1].filter((n) => lever(s, n) && !mySignals.includes(n));
  if (foreign.length) {
    const n = foreign[0];
    const sig = Object.keys(SIGNAL_LEVER).find((k) => SIGNAL_LEVER[k] === n);
    return { lever: n, pulling: false, text: `Replace ${sig} — its route conflicts with ${headcode}.` };
  }

  // 2. Walk the desired sequence.
  for (const step of seq) {
    if (lever(s, step.lever) === step.to) continue;
    if (step.lever === 2) {
      // Points cannot move until every signal is replaced and the FPL is out —
      // including this route's own entry signal left pulled by the last train.
      const blocking = [4, 5, 8, 1, 6, 7].find((n) => lever(s, n));
      if (blocking !== undefined) {
        const sig = Object.keys(SIGNAL_LEVER).find((k) => SIGNAL_LEVER[k] === blocking);
        return { lever: blocking, pulling: false, text: `Replace ${sig} — fully release the old route before moving points 101.` };
      }
      if (fplPulled(s)) return { lever: 3, pulling: false, text: `Release FPL 101 (lever 3) to move the points for ${headcode}.` };
      return {
        lever: 2, pulling: step.to,
        text: step.to ? `Reverse points 101 (lever 2) — set for the BRANCH.` : `Replace points 101 (lever 2) — set for the MAIN line.`,
      };
    }
    if (step.lever === 3) {
      return { lever: 3, pulling: true, text: `Pull FPL 101 (lever 3, blue) to lock the points.` };
    }
    const sig = Object.keys(SIGNAL_LEVER).find((k) => SIGNAL_LEVER[k] === step.lever);
    const isEntry = step.lever === def.entryLever;
    return {
      lever: step.lever, pulling: true,
      text: isEntry
        ? `Pull ${sig} (lever ${step.lever}, red) — admit ${headcode}.`
        : `Pull ${sig} (lever ${step.lever}, red) — clear ${headcode} through the junction.`,
    };
  }
  return null; // route fully set
}
