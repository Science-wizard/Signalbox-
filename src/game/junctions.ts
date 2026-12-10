// Junction definitions. Each duty location is data: its routes, signals,
// lever frame, foul zones, conflict matrix, track paths and diagram labels.
// The interlocking, simulator and diagram are all driven from these defs,
// so a "new junction" is a new entry here, not new engine code.

import {
  buildAshfordPaths, buildKingswayPaths, buildPortsidePaths,
  nearestS, DIAMOND, MERGE, XW, XE, PT_TOP, PT_BOT,
  type Path, type Pt, type SignalGeo,
} from './track';
import type { TrainClass } from './trains';

export interface LeverMeta {
  n: number; name: string; sub: string;
  grip: 'red' | 'black' | 'blue'; desc: string;
}

export interface RouteDef {
  id: string;
  code: string;
  name: string;
  points: 'N' | 'R';
  entryLever: number;
  entrySignal: string;
  advanceLever: number;
  advanceSignal: string;
  foulZones: string[];
  conflicts: string[];
  fromStation: string;
  toStation: string;
  description: string;
  classes?: TrainClass[]; // restrict randomly generated classes
}

export interface SignalDef {
  id: string;
  lever: number;
  name: string;
  kind: 'entry' | 'advance';
  routes: string[]; // routes this signal serves
  geo: SignalGeo;
}

export interface FoulZone {
  id: string;
  label: string;
  pt?: Pt;
  routes?: string[]; // for point zones: routes whose trains foul it
  half?: number;
  ranges?: { route: string; from: string; to: string }[]; // segment zones (single lines etc.)
}

export interface StandDef {
  x: number; y: number; label: string; branchAngle: number;
  zonePt: Pt;
  straightRoute: string; branchRoute: string;
  straightBefore: number; straightAfter: number;
  branchBefore: number; branchAfter: number;
}

export interface SegmentDef { route: string; from: string; to: string }

export interface JunctionDef {
  id: string;
  name: string;
  subtitle: string;
  blurb: string;
  theme: 'dawn' | 'day' | 'night';
  clockStartSec: number;
  pointsId: string;
  roadNames: { N: string; R: string };
  stations: { west: string; east: string };
  buildPaths: () => Record<string, Path>;
  physicalRoutes: string[];
  routes: RouteDef[];
  signals: SignalDef[];
  leverMeta: LeverMeta[];
  foulZones: FoulZone[];
  pointsZoneIds: string[];
  stands: StandDef[];
  markers: { x: number; y: number; kind: 'diamond' | 'cross'; label: string }[];
  roadStates: {
    normal: { amber: SegmentDef[]; muted: SegmentDef[] };
    reverse: { amber: SegmentDef[]; muted: SegmentDef[] };
  };
  diagramLabels: {
    top: string; bottom: string;
    extras: { text: string; x: number; y: number; rotate?: number; anchor?: string }[];
  };
  unlockHint: string;
}

const geo = (id: string, tx: number, ty: number, gx: number, gy: number, side: 'above' | 'below'): SignalGeo =>
  ({ id, trackPt: { x: tx, y: ty }, glyph: { x: gx, y: gy }, labelSide: side });

const baseLevers = (points: string, names: Partial<Record<number, { name: string; sub: string; desc: string }>>): LeverMeta[] => {
  const base: LeverMeta[] = [
    { n: 1, name: 'Down Home', sub: 'S1 · entry', grip: 'red', desc: `Signal S1 — admits Down trains from the west` },
    { n: 2, name: `Points ${points}`, sub: 'turnout', grip: 'black', desc: `Points ${points} — Normal selects the main road, Reverse the alternative road` },
    { n: 3, name: `FPL ${points}`, sub: 'point lock', grip: 'blue', desc: `Facing point lock — locks ${points} in its selected position` },
    { n: 4, name: 'Down Main', sub: 'S2 · advance', grip: 'red', desc: 'Signal S2 — Down route to the main line east' },
    { n: 5, name: 'Down Branch', sub: 'S3 · advance', grip: 'red', desc: 'Signal S3 — Down route via the alternative road' },
    { n: 6, name: 'Up Home', sub: 'S4 · entry', grip: 'red', desc: 'Signal S4 — admits Up trains from the east' },
    { n: 7, name: 'Branch Up', sub: 'S5 · entry', grip: 'red', desc: 'Signal S5 — Up alternative road entry/advance' },
    { n: 8, name: 'West Exit', sub: 'S6 · advance', grip: 'red', desc: 'Signal S6 — exit from the junction to the west' },
  ];
  return base.map((m) => ({ ...m, ...(names[m.n] ?? {}) }));
};

/* ---------------- Ashford Junction (original) ---------------- */

export const ASHFORD: JunctionDef = {
  id: 'ashford',
  name: 'Ashford Junction',
  subtitle: 'Double track · Diamond crossing · Points & FPL 101',
  blurb: 'The classic diamond: the Millbrook branch crosses the Down Main, then joins the Up Main. Every route fouls the diamond — one road at a time, no exceptions.',
  theme: 'dawn',
  clockStartSec: 6 * 3600,
  pointsId: '101',
  roadNames: { N: 'MAIN line', R: 'BRANCH' },
  stations: { west: 'Westford', east: 'Eastfield' },
  buildPaths: buildAshfordPaths,
  physicalRoutes: ['DOWN_MAIN', 'UP_MAIN', 'BRANCH_UP'],
  routes: [
    { id: 'DOWN_MAIN', code: 'A', name: 'Down Main', points: 'N', entryLever: 1, entrySignal: 'S1', advanceLever: 4, advanceSignal: 'S2', foulZones: ['DIAMOND'], conflicts: ['DOWN_BRANCH', 'UP_MAIN', 'BRANCH_UP'], fromStation: 'Westford', toStation: 'Eastfield', description: 'Westford → Eastfield via the main line' },
    { id: 'DOWN_BRANCH', code: 'B', name: 'Down Branch', points: 'R', entryLever: 1, entrySignal: 'S1', advanceLever: 5, advanceSignal: 'S3', foulZones: ['DIAMOND', 'BRANCH'], conflicts: ['DOWN_MAIN', 'UP_MAIN', 'BRANCH_UP'], fromStation: 'Westford', toStation: 'Millbrook', description: 'Westford → Millbrook via the branch' },
    { id: 'UP_MAIN', code: 'C', name: 'Up Main', points: 'N', entryLever: 6, entrySignal: 'S4', advanceLever: 8, advanceSignal: 'S6', foulZones: ['MERGE'], conflicts: ['DOWN_MAIN', 'DOWN_BRANCH', 'BRANCH_UP'], fromStation: 'Eastfield', toStation: 'Westford', description: 'Eastfield → Westford via the main line' },
    { id: 'BRANCH_UP', code: 'D', name: 'Branch Up', points: 'R', entryLever: 7, entrySignal: 'S5', advanceLever: 8, advanceSignal: 'S6', foulZones: ['DIAMOND', 'MERGE', 'BRANCH'], conflicts: ['DOWN_MAIN', 'DOWN_BRANCH', 'UP_MAIN'], fromStation: 'Millbrook', toStation: 'Westford', description: 'Millbrook → Westford via the branch' },
  ],
  signals: [
    { id: 'S1', lever: 1, name: 'S1 Down Home', kind: 'entry', routes: ['DOWN_MAIN', 'DOWN_BRANCH'], geo: geo('S1', 150, 210, 150, 172, 'above') },
    { id: 'S2', lever: 4, name: 'S2 Down Main', kind: 'advance', routes: ['DOWN_MAIN'], geo: geo('S2', 812, 210, 812, 252, 'below') },
    { id: 'S3', lever: 5, name: 'S3 Down Branch', kind: 'advance', routes: ['DOWN_BRANCH'], geo: geo('S3', 852, 192, 846, 148, 'above') },
    { id: 'S4', lever: 6, name: 'S4 Up Home', kind: 'entry', routes: ['UP_MAIN'], geo: geo('S4', 1085, 330, 1085, 370, 'below') },
    { id: 'S5', lever: 7, name: 'S5 Branch Up', kind: 'entry', routes: ['BRANCH_UP'], geo: geo('S5', 1082, 100, 1082, 58, 'above') },
    { id: 'S6', lever: 8, name: 'S6 West Exit', kind: 'advance', routes: ['UP_MAIN', 'BRANCH_UP'], geo: geo('S6', 205, 330, 205, 370, 'below') },
  ],
  leverMeta: baseLevers('101', {}),
  foulZones: [
    { id: 'DIAMOND', label: 'Diamond 101', pt: DIAMOND, routes: ['DOWN_MAIN', 'DOWN_BRANCH', 'UP_MAIN', 'BRANCH_UP'], half: 55 },
    { id: 'MERGE', label: 'Merge 101', pt: MERGE, routes: ['UP_MAIN', 'BRANCH_UP'], half: 55 },
    {
      id: 'BRANCH', label: 'Branch single line',
      ranges: [
        { route: 'DOWN_BRANCH', from: 'DIAMOND', to: 'END' },
        { route: 'BRANCH_UP', from: 'START', to: 'DIAMOND' },
      ],
    },
  ],
  pointsZoneIds: ['DIAMOND', 'MERGE'],
  stands: [
    { x: 613, y: 168, label: '101A', branchAngle: -26, zonePt: DIAMOND, straightRoute: 'DOWN_MAIN', branchRoute: 'DOWN_BRANCH', straightBefore: 38, straightAfter: 78, branchBefore: 38, branchAfter: 78 },
    { x: 512, y: 374, label: '101B', branchAngle: -42, zonePt: MERGE, straightRoute: 'UP_MAIN', branchRoute: 'BRANCH_UP', straightBefore: 38, straightAfter: 38, branchBefore: 78, branchAfter: 38 },
  ],
  markers: [{ x: DIAMOND.x, y: DIAMOND.y, kind: 'diamond', label: 'DIAMOND' }],
  roadStates: {
    normal: {
      amber: [{ route: 'DOWN_MAIN', from: 'START', to: 'END' }, { route: 'UP_MAIN', from: 'START', to: 'END' }],
      muted: [{ route: 'BRANCH_UP', from: 'START', to: 'MERGE' }],
    },
    reverse: {
      amber: [{ route: 'BRANCH_UP', from: 'START', to: 'MERGE' }],
      muted: [
        { route: 'DOWN_MAIN', from: 'DIAMOND', to: 'END' },
        { route: 'UP_MAIN', from: 'START', to: 'MERGE' },
      ],
    },
  },
  diagramLabels: {
    top: 'DOWN MAIN', bottom: 'UP MAIN',
    extras: [{ text: 'MILLBROOK BRANCH ↓', x: 958, y: 52, rotate: -13, anchor: 'middle' }],
  },
  unlockHint: 'Available from the first duty.',
};

/* ---------------- Kingsway Crossing ---------------- */

export const KINGSWAY: JunctionDef = {
  id: 'kingsway',
  name: 'Kingsway Crossing',
  subtitle: 'Scissors crossover · Points & FPL 104',
  blurb: 'A scissors crossover between the mains. With 104 normal, Down and Up trains can run in parallel on the main lines; reversed, either direction can cross to the other line — but never both at once.',
  theme: 'day',
  clockStartSec: 11 * 3600 + 40 * 60,
  pointsId: '104',
  roadNames: { N: 'MAIN lines', R: 'CROSSOVER' },
  stations: { west: 'Westfield', east: 'Eastport' },
  buildPaths: buildKingswayPaths,
  physicalRoutes: ['DOWN_MAIN', 'UP_MAIN', 'DOWN_CROSS'],
  routes: [
    { id: 'DOWN_MAIN', code: 'A', name: 'Down Main', points: 'N', entryLever: 1, entrySignal: 'S1', advanceLever: 4, advanceSignal: 'S2', foulZones: ['XW', 'WESTSEG'], conflicts: ['DOWN_CROSS', 'UP_CROSS'], fromStation: 'Westfield', toStation: 'Eastport', description: 'Westfield → Eastport straight through' },
    { id: 'DOWN_CROSS', code: 'B', name: 'Down Crossover', points: 'R', entryLever: 1, entrySignal: 'S1', advanceLever: 5, advanceSignal: 'S3', foulZones: ['XW', 'XE', 'DIAG', 'EASTSEG', 'WESTSEG'], conflicts: ['DOWN_MAIN', 'UP_MAIN', 'UP_CROSS'], fromStation: 'Westfield', toStation: 'Eastport', description: 'Westfield → Eastport via the crossover (Up line)' },
    { id: 'UP_MAIN', code: 'C', name: 'Up Main', points: 'N', entryLever: 6, entrySignal: 'S4', advanceLever: 8, advanceSignal: 'S6', foulZones: ['XE', 'EASTSEG'], conflicts: ['DOWN_CROSS', 'UP_CROSS'], fromStation: 'Eastport', toStation: 'Westfield', description: 'Eastport → Westfield straight through' },
    { id: 'UP_CROSS', code: 'D', name: 'Up Crossover', points: 'R', entryLever: 6, entrySignal: 'S4', advanceLever: 7, advanceSignal: 'S5', foulZones: ['XW', 'XE', 'DIAG', 'EASTSEG', 'WESTSEG'], conflicts: ['DOWN_MAIN', 'DOWN_CROSS', 'UP_MAIN'], fromStation: 'Eastport', toStation: 'Westfield', description: 'Eastport → Westfield via the crossover (Down line)' },
  ],
  signals: [
    { id: 'S1', lever: 1, name: 'S1 Down Home', kind: 'entry', routes: ['DOWN_MAIN', 'DOWN_CROSS'], geo: geo('S1', 150, 210, 150, 172, 'above') },
    { id: 'S2', lever: 4, name: 'S2 Down Main', kind: 'advance', routes: ['DOWN_MAIN'], geo: geo('S2', 900, 210, 900, 172, 'above') },
    { id: 'S3', lever: 5, name: 'S3 Down Crossover', kind: 'advance', routes: ['DOWN_CROSS'], geo: geo('S3', 900, 330, 900, 370, 'below') },
    { id: 'S4', lever: 6, name: 'S4 Up Home', kind: 'entry', routes: ['UP_MAIN', 'UP_CROSS'], geo: geo('S4', 1085, 330, 1085, 370, 'below') },
    { id: 'S5', lever: 7, name: 'S5 Crossover West', kind: 'advance', routes: ['UP_CROSS'], geo: geo('S5', 420, 210, 420, 172, 'above') },
    { id: 'S6', lever: 8, name: 'S6 West Exit', kind: 'advance', routes: ['UP_MAIN'], geo: geo('S6', 205, 330, 205, 370, 'below') },
  ],
  leverMeta: baseLevers('104', {
    5: { name: 'Down Crossover', sub: 'S3 · advance', desc: 'Signal S3 — Down crossover exit onto the Up line east' },
    7: { name: 'Crossover West', sub: 'S5 · advance', desc: 'Signal S5 — clears an Up crossover train out onto the Down line west' },
  }),
  foulZones: [
    { id: 'XW', label: 'West crossover 104', pt: XW, routes: ['DOWN_MAIN', 'DOWN_CROSS', 'UP_MAIN', 'UP_CROSS'], half: 55 },
    { id: 'XE', label: 'East crossover 104', pt: XE, routes: ['DOWN_MAIN', 'DOWN_CROSS', 'UP_MAIN', 'UP_CROSS'], half: 55 },
    {
      id: 'DIAG', label: 'Crossover diagonal',
      ranges: [
        { route: 'DOWN_CROSS', from: 'XW', to: 'XE' },
        { route: 'UP_CROSS', from: 'XE', to: 'XW' },
      ],
    },
    {
      id: 'EASTSEG', label: 'East single segment',
      ranges: [
        { route: 'DOWN_CROSS', from: 'XE', to: 'END' },
        { route: 'UP_CROSS', from: 'START', to: 'XE' },
        { route: 'UP_MAIN', from: 'START', to: 'XE' },
      ],
    },
    {
      id: 'WESTSEG', label: 'West single segment',
      ranges: [
        { route: 'UP_CROSS', from: 'XW', to: 'END' },
        { route: 'DOWN_MAIN', from: 'START', to: 'XW' },
        { route: 'DOWN_CROSS', from: 'START', to: 'XW' },
      ],
    },
  ],
  pointsZoneIds: ['XW', 'XE'],
  stands: [
    { x: 514, y: 168, label: '104A', branchAngle: 52, zonePt: XW, straightRoute: 'DOWN_MAIN', branchRoute: 'DOWN_CROSS', straightBefore: 38, straightAfter: 38, branchBefore: 10, branchAfter: 85 },
    { x: 760, y: 376, label: '104B', branchAngle: -130, zonePt: XE, straightRoute: 'UP_MAIN', branchRoute: 'UP_CROSS', straightBefore: 38, straightAfter: 38, branchBefore: 10, branchAfter: 85 },
  ],
  markers: [{ x: 660, y: 270, kind: 'cross', label: 'CROSSOVER' }],
  roadStates: {
    normal: {
      amber: [{ route: 'DOWN_MAIN', from: 'START', to: 'END' }, { route: 'UP_MAIN', from: 'START', to: 'END' }],
      muted: [{ route: 'DOWN_CROSS', from: 'XW', to: 'XE' }],
    },
    reverse: {
      amber: [{ route: 'DOWN_CROSS', from: 'START', to: 'END' }],
      muted: [
        { route: 'DOWN_MAIN', from: 'XW', to: 'END' },
        { route: 'UP_MAIN', from: 'START', to: 'XE' },
      ],
    },
  },
  diagramLabels: {
    top: 'DOWN MAIN', bottom: 'UP MAIN',
    extras: [],
  },
  unlockHint: 'Complete Ashford Junction to unlock Kingsway.',
};

/* ---------------- Portside ---------------- */

export const PORTSIDE: JunctionDef = {
  id: 'portside',
  name: 'Portside Junction',
  subtitle: 'Twin turnouts · Branch & freight sidings · Points & FPL 107',
  blurb: 'Two turnouts, one lever. Normal gives you both main lines at once; reversed, the Down takes the branch and the Up drops into the freight sidings — a full parallel move, if your timing is brave.',
  theme: 'night',
  clockStartSec: 22 * 3600 + 10 * 60,
  pointsId: '107',
  roadNames: { N: 'MAIN lines', R: 'BRANCH + SIDINGS' },
  stations: { west: 'Westfield', east: 'Eastport' },
  buildPaths: buildPortsidePaths,
  physicalRoutes: ['DOWN_MAIN', 'UP_MAIN', 'DOWN_BRANCH', 'UP_SIDING'],
  routes: [
    { id: 'DOWN_MAIN', code: 'A', name: 'Down Main', points: 'N', entryLever: 1, entrySignal: 'S1', advanceLever: 4, advanceSignal: 'S2', foulZones: ['TOP'], conflicts: ['DOWN_BRANCH', 'UP_SIDING'], fromStation: 'Westfield', toStation: 'Eastport', description: 'Westfield → Eastport straight through' },
    { id: 'DOWN_BRANCH', code: 'B', name: 'Down Branch', points: 'R', entryLever: 1, entrySignal: 'S1', advanceLever: 5, advanceSignal: 'S3', foulZones: ['TOP'], conflicts: ['DOWN_MAIN', 'UP_MAIN'], fromStation: 'Westfield', toStation: 'Millbrook', description: 'Westfield → Millbrook via the branch' },
    { id: 'UP_MAIN', code: 'C', name: 'Up Main', points: 'N', entryLever: 6, entrySignal: 'S4', advanceLever: 8, advanceSignal: 'S6', foulZones: ['BOT'], conflicts: ['DOWN_BRANCH', 'UP_SIDING'], fromStation: 'Eastport', toStation: 'Westfield', description: 'Eastport → Westfield straight through' },
    { id: 'UP_SIDING', code: 'D', name: 'Up Sidings', points: 'R', entryLever: 6, entrySignal: 'S4', advanceLever: 7, advanceSignal: 'S5', foulZones: ['BOT'], conflicts: ['DOWN_MAIN', 'UP_MAIN'], fromStation: 'Eastport', toStation: 'Portside Sidings', description: 'Eastport → Portside freight sidings', classes: ['Local', 'Freight'] },
  ],
  signals: [
    { id: 'S1', lever: 1, name: 'S1 Down Home', kind: 'entry', routes: ['DOWN_MAIN', 'DOWN_BRANCH'], geo: geo('S1', 150, 210, 150, 172, 'above') },
    { id: 'S2', lever: 4, name: 'S2 Down Main', kind: 'advance', routes: ['DOWN_MAIN'], geo: geo('S2', 900, 210, 900, 172, 'above') },
    { id: 'S3', lever: 5, name: 'S3 Down Branch', kind: 'advance', routes: ['DOWN_BRANCH'], geo: geo('S3', 873, 137, 867, 98, 'above') },
    { id: 'S4', lever: 6, name: 'S4 Up Home', kind: 'entry', routes: ['UP_MAIN', 'UP_SIDING'], geo: geo('S4', 1085, 330, 1085, 370, 'below') },
    { id: 'S5', lever: 7, name: 'S5 Up Sidings', kind: 'advance', routes: ['UP_SIDING'], geo: geo('S5', 656, 360, 656, 398, 'below') },
    { id: 'S6', lever: 8, name: 'S6 West Exit', kind: 'advance', routes: ['UP_MAIN'], geo: geo('S6', 205, 330, 205, 370, 'below') },
  ],
  leverMeta: baseLevers('107', {
    5: { name: 'Down Branch', sub: 'S3 · advance', desc: 'Signal S3 — Down route to Millbrook branch' },
    7: { name: 'Up Sidings', sub: 'S5 · advance', desc: 'Signal S5 — clears an Up train into the Portside freight sidings' },
  }),
  foulZones: [
    { id: 'TOP', label: 'Branch turnout 107', pt: PT_TOP, routes: ['DOWN_MAIN', 'DOWN_BRANCH'], half: 55 },
    { id: 'BOT', label: 'Siding turnout 107', pt: PT_BOT, routes: ['UP_MAIN', 'UP_SIDING'], half: 55 },
  ],
  pointsZoneIds: ['TOP', 'BOT'],
  stands: [
    { x: 574, y: 168, label: '107A', branchAngle: -18, zonePt: PT_TOP, straightRoute: 'DOWN_MAIN', branchRoute: 'DOWN_BRANCH', straightBefore: 38, straightAfter: 38, branchBefore: 10, branchAfter: 85 },
    { x: 760, y: 376, label: '107B', branchAngle: 155, zonePt: PT_BOT, straightRoute: 'UP_MAIN', branchRoute: 'UP_SIDING', straightBefore: 38, straightAfter: 38, branchBefore: 10, branchAfter: 85 },
  ],
  markers: [],
  roadStates: {
    normal: {
      amber: [{ route: 'DOWN_MAIN', from: 'START', to: 'END' }, { route: 'UP_MAIN', from: 'START', to: 'END' }],
      muted: [
        { route: 'DOWN_BRANCH', from: 'TOP', to: 'END' },
        { route: 'UP_SIDING', from: 'BOT', to: 'END' },
      ],
    },
    reverse: {
      amber: [
        { route: 'DOWN_BRANCH', from: 'START', to: 'END' },
        { route: 'UP_SIDING', from: 'START', to: 'END' },
      ],
      muted: [
        { route: 'DOWN_MAIN', from: 'TOP', to: 'END' },
        { route: 'UP_MAIN', from: 'START', to: 'BOT' },
      ],
    },
  },
  diagramLabels: {
    top: 'DOWN MAIN', bottom: 'UP MAIN',
    extras: [
      { text: 'MILLBROOK BRANCH ↓', x: 958, y: 52, rotate: -13, anchor: 'middle' },
      { text: 'PORTSIDE SIDINGS', x: 345, y: 398, rotate: 7, anchor: 'middle' },
    ],
  },
  unlockHint: 'Complete Kingsway Crossing to unlock Portside.',
};

export const JUNCTIONS: JunctionDef[] = [ASHFORD, KINGSWAY, PORTSIDE];

export function getJunction(id: string): JunctionDef {
  return JUNCTIONS.find((j) => j.id === id) ?? ASHFORD;
}

export const NEXT_UNLOCK: Record<string, string | undefined> = {
  ashford: 'kingsway',
  kingsway: 'portside',
};

/* ---------------- path / zone resolution helpers ---------------- */

const pathsCache = new Map<string, Record<string, Path>>();
export function getJunctionPaths(j: JunctionDef): Record<string, Path> {
  let p = pathsCache.get(j.id);
  if (!p) {
    p = j.buildPaths();
    pathsCache.set(j.id, p);
  }
  return p;
}

export interface ZoneIndex {
  ptS: Record<string, Record<string, number>>;
  ranges: Record<string, { route: string; lo: number; hi: number }[]>;
}

const zoneIndexCache = new Map<string, ZoneIndex>();

function bound(ref: string, route: string, paths: Record<string, Path>, byId: Record<string, FoulZone>): number {
  const path = paths[route];
  if (ref === 'START') return 0;
  if (ref === 'END') return path.length;
  const zone = byId[ref];
  if (!zone?.pt) return 0;
  return nearestS(path, zone.pt);
}

export function buildZoneIndex(j: JunctionDef, paths: Record<string, Path>): ZoneIndex {
  const cached = zoneIndexCache.get(j.id);
  if (cached) return cached;
  const byId: Record<string, FoulZone> = {};
  j.foulZones.forEach((z) => { byId[z.id] = z; });
  const ptS: Record<string, Record<string, number>> = {};
  for (const routeId of Object.keys(paths)) {
    ptS[routeId] = {};
    for (const z of j.foulZones) {
      if (z.pt) ptS[routeId][z.id] = nearestS(paths[routeId], z.pt);
    }
  }
  const ranges: ZoneIndex['ranges'] = {};
  for (const z of j.foulZones) {
    if (!z.ranges) continue;
    ranges[z.id] = z.ranges.map((r) => {
      const a = bound(r.from, r.route, paths, byId);
      const b = bound(r.to, r.route, paths, byId);
      return { route: r.route, lo: Math.min(a, b), hi: Math.max(a, b) };
    });
  }
  const index = { ptS, ranges };
  zoneIndexCache.set(j.id, index);
  return index;
}

export function resolveSegmentBounds(
  j: JunctionDef,
  seg: SegmentDef,
  paths: Record<string, Path>,
  index: ZoneIndex,
): [number, number] {
  const byId: Record<string, FoulZone> = {};
  j.foulZones.forEach((z) => { byId[z.id] = z; });
  const a = bound(seg.from, seg.route, paths, byId);
  const b = bound(seg.to, seg.route, paths, byId);
  void index;
  return [Math.min(a, b), Math.max(a, b)];
}

export interface FoulTrainLike { route: string; s: number; consistLength: number }

export function zonesOverlappedBy(
  train: FoulTrainLike,
  j: JunctionDef,
  index: ZoneIndex,
): string[] {
  const front = train.s;
  const tail = train.s - train.consistLength;
  const out: string[] = [];
  for (const z of j.foulZones) {
    if (z.pt && z.routes?.includes(train.route)) {
      const zs = index.ptS[train.route]?.[z.id];
      const half = z.half ?? 55;
      if (zs !== undefined && front > zs - half && tail < zs + half) out.push(z.id);
    } else if (z.ranges) {
      const entry = index.ranges[z.id]?.find((r) => r.route === train.route);
      if (entry && front > entry.lo - 5 && tail < entry.hi + 5) out.push(z.id);
    }
  }
  return out;
}
