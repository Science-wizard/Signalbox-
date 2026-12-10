// Track geometry for Ashford Junction — a double-track main line with a
// branch that crosses the Down Main on a diamond and joins the Up Main.

export type Pt = { x: number; y: number };

export interface Path {
  pts: Pt[];
  cum: number[];
  length: number;
  pointAt: (s: number) => { x: number; y: number; angle: number };
}

const DOWN_Y = 210;
const UP_Y = 330;
export const DIAMOND: Pt = { x: 705, y: DOWN_Y };
export const MERGE: Pt = { x: 520, y: UP_Y };

function quad(p0: Pt, pc: Pt, p1: Pt, n = 28): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    out.push({
      x: u * u * p0.x + 2 * u * t * pc.x + t * t * p1.x,
      y: u * u * p0.y + 2 * u * t * pc.y + t * t * p1.y,
    });
  }
  return out;
}

function buildPath(pts: Pt[]): Path {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  }
  const length = cum[cum.length - 1];
  const pointAt = (sRaw: number) => {
    // Extrapolate straight beyond either end so trains enter/leave smoothly.
    if (sRaw < 0) {
      const a = pts[0];
      const b = pts[1];
      const segLen = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      return {
        x: a.x + ((b.x - a.x) / segLen) * sRaw,
        y: a.y + ((b.y - a.y) / segLen) * sRaw,
        angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI,
      };
    }
    if (sRaw > length) {
      const a = pts[pts.length - 2];
      const b = pts[pts.length - 1];
      const segLen = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const over = sRaw - length;
      return {
        x: b.x + ((b.x - a.x) / segLen) * over,
        y: b.y + ((b.y - a.y) / segLen) * over,
        angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI,
      };
    }
    const s = sRaw;
    let i = 1;
    while (i < cum.length - 1 && cum[i] < s) i++;
    const segLen = Math.max(0.0001, cum[i] - cum[i - 1]);
    const t = (s - cum[i - 1]) / segLen;
    const a = pts[i - 1];
    const b = pts[i];
    return {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI,
    };
  };
  return { pts, cum, length, pointAt };
}

/** Branch track between diamond (D) and the north-east panel edge. */
export function branchNE(): Pt[] {
  const curve = quad(DIAMOND, { x: 885, y: 198 }, { x: 1015, y: 116 });
  return [...curve, { x: 1155, y: 87 }, { x: 1310, y: 62 }];
}

/** Branch track between diamond (D) and the Up Main merge (M). */
export function branchSW(): Pt[] {
  return quad(DIAMOND, { x: 612, y: 274 }, MERGE);
}

export type RouteId = string;

export type RoutePaths = Record<RouteId, Path>;

/** Ashford Junction — diamond crossing + branch. */
export function buildAshfordPaths(): RoutePaths {
  const ne = branchNE();
  const sw = branchSW();
  return {
    DOWN_MAIN: buildPath([{ x: -80, y: DOWN_Y }, { x: 1320, y: DOWN_Y }]),
    DOWN_BRANCH: buildPath([{ x: -80, y: DOWN_Y }, DIAMOND, ...ne.slice(1)]),
    UP_MAIN: buildPath([{ x: 1320, y: UP_Y }, { x: -80, y: UP_Y }]),
    BRANCH_UP: buildPath([
      { x: 1310, y: 62 },
      ...[...ne].reverse().slice(1),
      ...sw.slice(1),
      { x: -80, y: UP_Y },
    ]),
  };
}

/** Backwards-compatible alias. */
export const buildRoutes = buildAshfordPaths;

export const XW: Pt = { x: 560, y: DOWN_Y };
export const XE: Pt = { x: 760, y: UP_Y };

/** Kingsway Crossing — scissors crossover between the mains. */
export function buildKingswayPaths(): RoutePaths {
  const diagDown = quad(XW, { x: 648, y: 252 }, XE);
  const diagUp = quad(XE, { x: 672, y: 258 }, XW);
  return {
    DOWN_MAIN: buildPath([{ x: -80, y: DOWN_Y }, { x: 1320, y: DOWN_Y }]),
    DOWN_CROSS: buildPath([{ x: -80, y: DOWN_Y }, XW, ...diagDown.slice(1), { x: 1320, y: UP_Y }]),
    UP_MAIN: buildPath([{ x: 1320, y: UP_Y }, { x: -80, y: UP_Y }]),
    UP_CROSS: buildPath([{ x: 1320, y: UP_Y }, XE, ...diagUp.slice(1), { x: -80, y: DOWN_Y }]),
  };
}

export const PT_TOP: Pt = { x: 620, y: DOWN_Y };
export const PT_BOT: Pt = { x: 760, y: UP_Y };

/** Portside — twin turnouts: branch off the Down, freight siding off the Up. */
export function buildPortsidePaths(): RoutePaths {
  const branchCurve = quad(PT_TOP, { x: 765, y: 202 }, { x: 905, y: 118 });
  const sidingCurve = quad(PT_BOT, { x: 655, y: 352 }, { x: 555, y: 404 });
  return {
    DOWN_MAIN: buildPath([{ x: -80, y: DOWN_Y }, { x: 1320, y: DOWN_Y }]),
    DOWN_BRANCH: buildPath([{ x: -80, y: DOWN_Y }, PT_TOP, ...branchCurve.slice(1), { x: 1155, y: 87 }, { x: 1320, y: 62 }]),
    UP_MAIN: buildPath([{ x: 1320, y: UP_Y }, { x: -80, y: UP_Y }]),
    UP_SIDING: buildPath([{ x: 1320, y: UP_Y }, PT_BOT, ...sidingCurve.slice(1), { x: 420, y: 426 }, { x: 250, y: 438 }]),
  };
}

/** Distance along a path closest to a point (projection search). */
export function nearestS(path: Path, target: Pt): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 1; i < path.pts.length; i++) {
    const a = path.pts[i - 1];
    const b = path.pts[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((target.x - a.x) * dx + (target.y - a.y) * dy) / len2));
    const px = a.x + dx * t;
    const py = a.y + dy * t;
    const d = (px - target.x) ** 2 + (py - target.y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = path.cum[i - 1] + Math.sqrt(len2) * t;
    }
  }
  return best;
}

/** SVG path string for a sub-range of a route (for occupancy overlay). */
export function subPathD(path: Path, fromS: number, toS: number): string {
  const from = Math.max(0, fromS);
  const to = Math.min(path.length, toS);
  if (to <= from) return '';
  const steps = Math.max(2, Math.ceil((to - from) / 14));
  let d = '';
  for (let i = 0; i <= steps; i++) {
    const p = path.pointAt(from + ((to - from) * i) / steps);
    d += `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)} `;
  }
  return d;
}

/** Signal trackside positions + glyph offsets on the panel. */
export interface SignalGeo {
  id: string;
  trackPt: Pt;
  glyph: Pt;
  labelSide: 'above' | 'below';
}

export const SIGNAL_GEO: SignalGeo[] = [
  { id: 'S1', trackPt: { x: 150, y: DOWN_Y }, glyph: { x: 150, y: 172 }, labelSide: 'above' },
  { id: 'S2', trackPt: { x: 812, y: DOWN_Y }, glyph: { x: 812, y: 252 }, labelSide: 'below' },
  { id: 'S3', trackPt: { x: 852, y: 192 }, glyph: { x: 846, y: 148 }, labelSide: 'above' },
  { id: 'S4', trackPt: { x: 1085, y: UP_Y }, glyph: { x: 1085, y: 370 }, labelSide: 'below' },
  { id: 'S5', trackPt: { x: 1082, y: 100 }, glyph: { x: 1082, y: 58 }, labelSide: 'above' },
  { id: 'S6', trackPt: { x: 205, y: UP_Y }, glyph: { x: 205, y: 370 }, labelSide: 'below' },
];
