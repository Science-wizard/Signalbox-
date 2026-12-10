// Lever-frame interlocking, driven by a JunctionDef (see junctions.ts).
//
// Frame (left to right) on every junction:
//   1  S1          Down Home signal          (entry, Down direction)
//   2  POINTS      Junction turnout(s)       (Normal vs Reverse road)
//   3  FPL         Facing point lock         (locks the points)
//   4  S2          Down Main signal          (advance)
//   5  S3          Down alternative signal   (advance)
//   6  S4          Up Home signal            (entry, Up direction)
//   7  S5          Up alternative signal     (entry or advance, per junction)
//   8  S6          West Exit signal          (advance)
//
// Rules (the route-locking table, as code):
//   - Points cannot move with the FPL in, any signal off, or a train fouling.
//   - The FPL cannot be released while signals are off over it.
//   - A signal cannot be pulled without the FPL in and points facing its road.
//   - Advance signals need their route's entry signal off first.
//   - A signal is refused if its route conflicts with a locked route,
//     fouls a zone a train is standing in, or is under possession.
//   - Approach locking holds a signal a train is approaching at speed.

import type { JunctionDef, RouteDef, SignalDef } from './junctions';

export type { RouteDef, SignalDef, LeverMeta } from './junctions';
export type LeverState = boolean[]; // index 0..7 → levers 1..8, true = pulled (Reverse)

export const lever = (s: LeverState, n: number) => s[n - 1];
export const pointsReverse = (s: LeverState) => lever(s, 2);
export const fplPulled = (s: LeverState) => lever(s, 3);

export function routeById(j: JunctionDef, id: string): RouteDef {
  return j.routes.find((r) => r.id === id) ?? j.routes[0];
}
export function signalById(j: JunctionDef, id: string): SignalDef {
  return j.signals.find((s) => s.id === id) ?? j.signals[0];
}
export function signalByLever(j: JunctionDef, n: number): SignalDef {
  return j.signals.find((s) => s.lever === n) ?? j.signals[0];
}

export const anySignalPulled = (s: LeverState, j: JunctionDef) =>
  j.signals.some((sig) => lever(s, sig.lever));

function routesForSignal(sig: SignalDef, s: LeverState, j: JunctionDef): string[] {
  if (sig.routes.length === 1) return sig.routes;
  const rev = pointsReverse(s);
  if (sig.kind === 'advance') {
    const byEntry = sig.routes.filter((r) => lever(s, routeById(j, r).entryLever));
    if (byEntry.length) return byEntry;
  }
  const byPoints = sig.routes.filter((r) => (routeById(j, r).points === 'R') === rev);
  return byPoints.length ? byPoints : sig.routes;
}

/** All routes currently locked by pulled signals (can be >1 on parallel-compatible junctions). */
export function lockedRoutes(s: LeverState, j: JunctionDef): string[] {
  const out = new Set<string>();
  for (const sig of j.signals) {
    if (!lever(s, sig.lever)) continue;
    for (const r of routesForSignal(sig, s, j)) out.add(r);
  }
  return [...out];
}

export interface FoulingTrain { headcode: string; route: string; zones: string[] }

export interface InterlockContext {
  foulingTrains: FoulingTrain[];
  approachLocked: Record<string, boolean>;
  possessionRoutes: Set<string>;
  possessionLabels?: Record<string, string>;
}

export interface ToggleResult { ok: boolean; message: string }

const ok = (message: string): ToggleResult => ({ ok: true, message });
const no = (message: string): ToggleResult => ({ ok: false, message });

function pointsFouled(ctx: InterlockContext, j: JunctionDef): boolean {
  return ctx.foulingTrains.some((t) => t.zones.some((z) => j.pointsZoneIds.includes(z)));
}

function desiredRouteForSignal(sig: SignalDef, s: LeverState, j: JunctionDef): string {
  return routesForSignal(sig, s, j)[0];
}

/** Attempt to move a lever. Returns acceptance + the interlocking message. */
export function attemptToggle(n: number, s: LeverState, ctx: InterlockContext, j: JunctionDef): ToggleResult {
  const pulling = !lever(s, n);
  const pid = j.pointsId;
  const fouled = pointsFouled(ctx, j);
  const fouledBy = ctx.foulingTrains.find((t) => t.zones.some((z) => j.pointsZoneIds.includes(z)));

  // ---- Points ----
  if (n === 2) {
    if (fplPulled(s)) return no(`FPL ${pid} is pulled — the points are locked. Replace lever 3 first.`);
    if (anySignalPulled(s, j)) return no('A route is locked over the points. Replace the signals first.');
    if (fouled) return no(`Train fouling points ${pid}${fouledBy ? ` (${fouledBy.headcode})` : ''} — cannot move the turnout.`);
    return ok(pulling
      ? `Points ${pid} reversed — set for the ${j.roadNames.R} road. Watch the blades throw.`
      : `Points ${pid} normal — set for the ${j.roadNames.N} road.`);
  }

  // ---- FPL ----
  if (n === 3) {
    if (pulling) {
      if (fouled) return no(`Train fouling ${pid} — the lock cannot be thrown under a train.`);
      return ok(`FPL ${pid} pulled — points locked.`);
    }
    if (anySignalPulled(s, j)) return no('Signals are off over the points. Replace them before releasing the FPL.');
    return ok(`FPL ${pid} replaced — points free.`);
  }

  // ---- Signals ----
  const sig = signalByLever(j, n);
  const want = desiredRouteForSignal(sig, s, j);
  const route = routeById(j, want);

  if (pulling) {
    if (ctx.possessionRoutes.has(want)) {
      const when = ctx.possessionLabels?.[want];
      return no(`${sig.name} refused — ${route.name} is under engineering possession${when ? ` (${when})` : ''}. Route another road or wait for clear advice.`);
    }
    if (!fplPulled(s)) return no(`${sig.name} is locked by FPL ${pid} — pull lever 3 (blue) first.`);
    const wantRev = route.points === 'R';
    if (pointsReverse(s) !== wantRev) {
      return no(`${sig.name} needs the ${j.roadNames[route.points]} road — points ${pid} are set ${pointsReverse(s) ? 'REVERSE' : 'NORMAL'}. Replace lever 3, move points with lever 2, then lock again.`);
    }
    if (sig.kind === 'advance' && !sig.routes.some((r) => r === want && lever(s, routeById(j, r).entryLever))) {
      // Advance needs this route's entry signal pulled (unless this signal IS the entry via another route).
      const needsEntry = routeById(j, want).entryLever !== sig.lever;
      if (needsEntry && !lever(s, routeById(j, want).entryLever)) {
        return no(`${sig.name} is locked to ${route.entrySignal} — pull lever ${route.entryLever} (${route.entrySignal}) first.`);
      }
    }
    for (const lockedId of lockedRoutes(s, j)) {
      if (lockedId === want) continue;
      const lockedRoute = routeById(j, lockedId);
      if (route.conflicts.includes(lockedId) || lockedRoute.conflicts.includes(want)) {
        return no(`Route ${lockedRoute.code} (${lockedRoute.name}) is locked — ${sig.name} conflicts with it. Replace its signals first.`);
      }
    }
    for (const t of ctx.foulingTrains) {
      if (t.route === want) continue;
      const hit = t.zones.find((z) => route.foulZones.includes(z));
      if (hit) {
        const zone = j.foulZones.find((z) => z.id === hit);
        return no(`${zone?.label ?? hit} fouled by ${t.headcode} — ${sig.name} refused until it clears.`);
      }
    }
    return ok(`${sig.name} OFF — Route ${route.code} (${route.name})${sig.kind === 'entry' ? ' entry' : ''} set.`);
  }

  // Replacing a signal.
  if (ctx.approachLocked[sig.id]) {
    return no(`Approach locking holds ${sig.name} — train approaching at speed. Let it pass or stop first.`);
  }
  return ok(`${sig.name} replaced — signal to DANGER.`);
}

/** Desired lever sequence for a route, e.g. for the hint engine. */
export function desiredSequence(routeId: string, j: JunctionDef): { lever: number; to: boolean }[] {
  const route = routeById(j, routeId);
  return [
    { lever: 2, to: route.points === 'R' },
    { lever: 3, to: true },
    { lever: route.entryLever, to: true },
    { lever: route.advanceLever, to: true },
  ];
}

export interface Hint { lever: number; pulling: boolean; text: string }

/** Work out the next lever the signaller should move for the target train. */
export function computeHint(s: LeverState, routeId: string, headcode: string, j: JunctionDef): Hint | null {
  const route = routeById(j, routeId);
  const seq = desiredSequence(routeId, j);
  const mySignalLevers = new Set([route.entryLever, route.advanceLever]);

  const pulledSignalLevers = (kindFirst: 'advance' | 'entry') =>
    j.signals
      .filter((sig) => lever(s, sig.lever))
      .sort((a, b) => (a.kind === kindFirst ? -1 : b.kind === kindFirst ? 1 : a.lever - b.lever))
      .map((sig) => sig.lever);

  // 1. Another route's signals are pulled — clear them (advance first).
  const foreign = pulledSignalLevers('advance').filter((n) => !mySignalLevers.has(n));
  if (foreign.length) {
    const sig = signalByLever(j, foreign[0]);
    return { lever: foreign[0], pulling: false, text: `Replace ${sig.id} — its route conflicts with ${headcode}.` };
  }

  // 2. Walk the desired sequence.
  for (const step of seq) {
    if (lever(s, step.lever) === step.to) continue;
    if (step.lever === 2) {
      const blocking = pulledSignalLevers('advance')[0];
      if (blocking !== undefined) {
        const sig = signalByLever(j, blocking);
        return { lever: blocking, pulling: false, text: `Replace ${sig.id} — fully release the old route before moving points ${j.pointsId}.` };
      }
      if (fplPulled(s)) return { lever: 3, pulling: false, text: `Release FPL ${j.pointsId} (lever 3) to move the points for ${headcode}.` };
      return {
        lever: 2, pulling: step.to,
        text: step.to
          ? `Reverse points ${j.pointsId} (lever 2) — set for the ${j.roadNames.R} road.`
          : `Replace points ${j.pointsId} (lever 2) — set for the ${j.roadNames.N} road.`,
      };
    }
    if (step.lever === 3) {
      return { lever: 3, pulling: true, text: `Pull FPL ${j.pointsId} (lever 3, blue) to lock the points.` };
    }
    const sig = signalByLever(j, step.lever);
    const isEntry = step.lever === route.entryLever;
    return {
      lever: step.lever, pulling: true,
      text: isEntry
        ? `Pull ${sig.id} (lever ${step.lever}, red) — admit ${headcode}.`
        : `Pull ${sig.id} (lever ${step.lever}, red) — clear ${headcode} through the junction.`,
    };
  }
  return null;
}
