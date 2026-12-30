import type { ColliderShape } from '../../../shared/collision';
import {
  VILLAGE_ALL_PATHS,
  VILLAGE_EXTRA_PALMS,
  VILLAGE_GARDEN_BEDS,
  VILLAGE_HOUSES,
  VILLAGE_POIS,
  VILLAGE_SCENIC_BANK_PALMS,
  HOUSE_DESIGN_DIMS,
  distOutsidePaths,
  getHouseFootprintAabbs,
  getVillageStaticPoiColliders,
} from './villagePlan';

export type DecalKind = 'moss' | 'stain' | 'leaves' | 'crack' | 'poster' | 'chalk';

export const DECAL_KINDS: readonly DecalKind[] = ['moss', 'stain', 'leaves', 'crack', 'poster', 'chalk'];

/** Free 4x4 atlas cells 10..15 (0..8 world materials, 9 solid white). */
export const DECAL_TILE_INDICES: Record<DecalKind, number> = {
  moss: 10,
  stain: 11,
  leaves: 12,
  crack: 13,
  poster: 14,
  chalk: 15,
};

export const DECAL_TILE_ROUGHNESS: Record<DecalKind, number> = {
  moss: 0.92,
  stain: 0.48,
  leaves: 0.8,
  crack: 0.9,
  poster: 0.78,
  chalk: 0.95,
};

export const GROUND_DECAL_LIFT = 0.012;
export const WALL_DECAL_LIFT = 0.008;

export type Pt2 = readonly [number, number];

export interface DecalPlacement {
  zone: string;
  kind: DecalKind;
  orientation: 'ground' | 'wall';
  /** World space (static terrain/buildings) or shop-boat local space (rides the barge transform). */
  space: 'world' | 'boat';
  /**
   * Ground: world decal center with GROUND_DECAL_LIFT already applied.
   * Wall: world point ON the wall face at decal center (mesh builder offsets along normal).
   */
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  /** Ground: yaw around +Y. Wall: outward-facing yaw of wall normal. */
  yaw: number;
  /** Wall only: in-plane rotation in radians (keeps quad parallel to wall). */
  tilt: number;
  tint: string;
  surfaceId: string;
}

type SizeRange = readonly [number, number];

interface ItemRule {
  kind: DecalKind;
  count: number;
  w: SizeRange;
  h: SizeRange;
  alignYaw?: boolean;
  tiltMax?: number;
  tints?: readonly string[];
}

interface RectUV {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
}

interface GroundRegion {
  id: string;
  zone: string;
  space?: 'world' | 'boat';
  cx: number;
  cz: number;
  yaw: number;
  halfU: number;
  halfV: number;
  surfaceY: number;
  useWorldObstacles?: boolean;
  avoidPaths?: boolean;
  obstacles?: readonly RectUV[];
  minGap?: number;
  seed: number;
  items: readonly ItemRule[];
}

interface WallRect {
  u0: number;
  u1: number;
  y0: number;
  y1: number;
}

interface WallRegion {
  id: string;
  zone: string;
  wallId: string;
  x: number;
  z: number;
  yaw: number;
  halfU: number;
  yMin: number;
  yMax: number;
  obstacles?: readonly WallRect[];
  minGap?: number;
  seed: number;
  items: readonly ItemRule[];
}

const PAPER_TINTS = ['#ffffff', '#f4ead6', '#eaf0e4', '#f3e0d6'] as const;
const NATURAL_TINTS = ['#ffffff', '#f2eee6', '#e8ecdf'] as const;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Matches THREE rotation around +Y: local (lx, lz) -> world (dx, dz). */
export function rotXZ(lx: number, lz: number, yaw: number): Pt2 {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return [lx * c + lz * s, -lx * s + lz * c];
}

export function decalGroundCorners(x: number, z: number, w: number, h: number, yaw: number): Pt2[] {
  const out: Pt2[] = [];
  const local: Array<[number, number]> = [
    [-w * 0.5, -h * 0.5],
    [w * 0.5, -h * 0.5],
    [w * 0.5, h * 0.5],
    [-w * 0.5, h * 0.5],
  ];
  for (const [lx, lz] of local) {
    const [dx, dz] = rotXZ(lx, lz, yaw);
    out.push([x + dx, z + dz]);
  }
  return out;
}

export function decalWallLocalCorners(
  uCenter: number,
  yCenter: number,
  w: number,
  h: number,
  tilt: number
): Pt2[] {
  const c = Math.cos(tilt);
  const s = Math.sin(tilt);
  const local: Array<[number, number]> = [
    [-w * 0.5, -h * 0.5],
    [w * 0.5, -h * 0.5],
    [w * 0.5, h * 0.5],
    [-w * 0.5, h * 0.5],
  ];
  return local.map(([lx, ly]) => [uCenter + lx * c - ly * s, yCenter + lx * s + ly * c]);
}

function rectToPoly(cx: number, cz: number, r: RectUV, yaw: number): Pt2[] {
  const out: Pt2[] = [];
  for (const [u, v] of [
    [r.u0, r.v0],
    [r.u1, r.v0],
    [r.u1, r.v1],
    [r.u0, r.v1],
  ] as const) {
    const [dx, dz] = rotXZ(u, v, yaw);
    out.push([cx + dx, cz + dz]);
  }
  return out;
}

function boxToPoly(minX: number, maxX: number, minZ: number, maxZ: number): Pt2[] {
  return [
    [minX, minZ],
    [maxX, minZ],
    [maxX, maxZ],
    [minX, maxZ],
  ];
}

function circleToPoly(cx: number, cz: number, r: number): Pt2[] {
  const out: Pt2[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    out.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]);
  }
  return out;
}

function axesOf(poly: readonly Pt2[]): Pt2[] {
  const axes: Pt2[] = [];
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i];
    const [x2, y2] = poly[(i + 1) % poly.length];
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len > 1e-9) axes.push([-dy / len, dx / len]);
  }
  return axes;
}

export function polygonsOverlap(a: readonly Pt2[], b: readonly Pt2[], minGap = 0): boolean {
  for (const [ax, ay] of [...axesOf(a), ...axesOf(b)]) {
    let minA = Infinity;
    let maxA = -Infinity;
    let minB = Infinity;
    let maxB = -Infinity;
    for (const [x, y] of a) {
      const p = x * ax + y * ay;
      if (p < minA) minA = p;
      if (p > maxA) maxA = p;
    }
    for (const [x, y] of b) {
      const p = x * ax + y * ay;
      if (p < minB) minB = p;
      if (p > maxB) maxB = p;
    }
    if (maxA + minGap <= minB || maxB + minGap <= minA) return false;
  }
  return true;
}

export function cornersInsideLocal(
  worldCorners: readonly Pt2[],
  region: { cx: number; cz: number; yaw: number; halfU: number; halfV: number }
): boolean {
  const c = Math.cos(region.yaw);
  const s = Math.sin(region.yaw);
  for (const [wx, wz] of worldCorners) {
    const dx = wx - region.cx;
    const dz = wz - region.cz;
    const u = dx * c - dz * s;
    const v = dx * s + dz * c;
    if (Math.abs(u) > region.halfU + 1e-9 || Math.abs(v) > region.halfV + 1e-9) return false;
  }
  return true;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function pick<T>(arr: readonly T[], rnd: () => number): T {
  return arr[Math.min(arr.length - 1, Math.floor(rnd() * arr.length))];
}

function colliderObstaclePoly(shape: ColliderShape): Pt2[] | null {
  if (shape.kind === 'aabb') return boxToPoly(shape.minX, shape.maxX, shape.minZ, shape.maxZ);
  if (shape.kind === 'circle') return circleToPoly(shape.cx, shape.cz, shape.radius);
  return null;
}

/** World-space solid footprints on both banks for ground decal avoidance. */
export function getGroundObstaclePolygons(): Array<{ id: string; poly: Pt2[] }> {
  const list: Array<{ id: string; poly: Pt2[] }> = [];
  const addPoly = (id: string, poly: Pt2[]) => list.push({ id, poly });
  const addBox = (id: string, minX: number, maxX: number, minZ: number, maxZ: number) =>
    addPoly(id, boxToPoly(minX, maxX, minZ, maxZ));

  for (const h of VILLAGE_HOUSES) {
    getHouseFootprintAabbs(h).forEach((b, i) => addBox(`${h.id}_${i}`, b.minX, b.maxX, b.minZ, b.maxZ));
  }
  for (const c of getVillageStaticPoiColliders()) {
    if ((c.shape.minY ?? 0) > 0.25) continue;
    const poly = colliderObstaclePoly(c.shape);
    if (poly) addPoly(c.id, poly);
  }
  for (const p of [...VILLAGE_EXTRA_PALMS, ...VILLAGE_SCENIC_BANK_PALMS.map(([x, z]) => ({ x, z }))]) {
    addPoly(`palm_far_${p.x}_${p.z}`, circleToPoly(p.x, p.z, 0.42));
  }
  VILLAGE_GARDEN_BEDS.forEach((b, i) => {
    addBox(`garden_${i}`, b.x - b.w * 0.5 - 0.12, b.x + b.w * 0.5 + 0.12, b.z - b.d * 0.5 - 0.12, b.z + b.d * 0.5 + 0.12);
  });

  // Wooden piers & landing stage (raised decks above surrounding grass)
  addBox('dock_home', -8.3, 8.3, -2.45, 1.89);
  addBox('pier_east', 12.9, 16.3, -0.6, 2.2);
  addBox('pier_far_w', -7.7, -2.55, 19.6, 22.8);
  addBox('pier_far_e', 2.55, 7.7, 19.6, 22.8);
  addBox('landing_stage', -2.49, 2.49, 19.6, 22.8);

  // Near-bank buildings, slabs & props
  addBox('house_player', -11.8, -5.2, -8.85, -2.8);
  addBox('warehouse', 3.8, 11.2, -9.05, -3.3);
  addBox('wholesaler', 14.8, 22.2, -8.45, -3.15);
  const nearHouseRects: Array<[number, number, number, number]> = [
    [-18.2, -6.4, 5.2, 4.2],
    [-25.4, -7.0, 4.8, 4.0],
    [26.8, -6.2, 5.2, 4.2],
    [33.8, -6.8, 4.8, 4.0],
  ];
  nearHouseRects.forEach(([x, z, w, d], i) => {
    addBox(`near_house_${i}`, x - w * 0.5 - 0.35, x + w * 0.5 + 0.35, z - d * 0.5 - 0.2, z + d * 0.5 + 1.3);
  });
  addBox('balai', -18.75, -14.85, -2.55, 0.75);
  addBox('kopi', -12.7, -10.1, -1.85, -0.1);
  addBox('motorbike', -1.5, -0.1, -10.4, -8.8);
  addBox('crate_dock_w', -4.7, -3.9, -0.78, 0.84);
  addBox('crate_dock_e', 4.0, 4.8, -0.72, 0.86);
  addBox('crate_wh_out', 11.0, 11.8, -5.0, -4.2);
  for (const fx of [-22, -13.5, 13.8, 22.8, 30.2]) {
    addBox(`fence_${fx}`, fx - 1.5, fx + 1.5, -10.45, -10.15);
  }
  for (const [lx, lz] of [
    [-14.2, -2.8],
    [-6.6, -1.6],
    [6.6, -1.6],
    [13.8, -2.8],
    [22.5, -2.8],
    [-21.2, -2.8],
  ]) {
    addPoly(`lamp_near_${lx}`, circleToPoly(lx, lz, 0.24));
  }
  for (const [px, pz] of [
    [-29, -2.5],
    [-22.2, -1.5],
    [-14.2, -1.2],
    [-20.5, -16.8],
    [-11.5, -17.0],
    [-3.8, -17.2],
    [4.6, -16.9],
    [13.8, -16.5],
    [22.5, -2.0],
    [30.5, -1.6],
    [24.5, -16.6],
  ]) {
    addPoly(`palm_near_${px}`, circleToPoly(px, pz, 0.42));
  }
  addPoly('bell_post', circleToPoly(-2.6, 1.4, 0.24));

  return list;
}

function clearOfPaths(worldCorners: readonly Pt2[], margin: number): boolean {
  const sample: Pt2[] = [...worldCorners];
  for (let i = 0; i < 4; i++) {
    const [x1, z1] = worldCorners[i];
    const [x2, z2] = worldCorners[(i + 1) % 4];
    sample.push([(x1 + x2) * 0.5, (z1 + z2) * 0.5]);
  }
  let cx = 0;
  let cz = 0;
  for (const [x, z] of worldCorners) {
    cx += x * 0.25;
    cz += z * 0.25;
  }
  sample.push([cx, cz]);
  for (const [x, z] of sample) {
    if (distOutsidePaths(x, z) <= margin) return false;
  }
  return true;
}

function pathSegmentRegion(
  id: string,
  zone: string,
  pathId: string,
  segIndex: number,
  seed: number,
  items: readonly ItemRule[],
  endMargin = 1.45
): GroundRegion {
  const path = VILLAGE_ALL_PATHS.find((p) => p.id === pathId)!;
  const a = path.points[segIndex];
  const b = path.points[segIndex + 1];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const tx = (b[0] - a[0]) / len;
  const tz = (b[1] - a[1]) / len;
  return {
    id,
    zone,
    cx: (a[0] + b[0]) * 0.5,
    cz: (a[1] + b[1]) * 0.5,
    yaw: Math.atan2(-tz, tx),
    halfU: Math.max(0.3, len * 0.5 - endMargin),
    halfV: path.width * 0.5 - 0.32,
    surfaceY: 0.14 + 0.024 + (path.kind === 'spur' ? -0.001 : 0),
    useWorldObstacles: true,
    minGap: 0.22,
    seed,
    items,
  };
}

function houseSideWallRegion(
  h: (typeof VILLAGE_HOUSES)[number],
  side: 1 | -1,
  zone: string,
  seed: number,
  withMoss: boolean
): WallRegion {
  const dims = HOUSE_DESIGN_DIMS[h.design];
  if (dims.sideWing && Math.sign(dims.sideWing.offsetX) === side) {
    throw new Error(`Side ${side} of ${h.id} is covered by a side wing`);
  }
  const c = Math.cos(h.yaw);
  const s = Math.sin(h.yaw);
  const lx = side * h.w * 0.5;
  const wx = h.x + lx * c;
  const wz = h.z - lx * s;
  const nx = side * c;
  const nz = -side * s;
  const baseY = 0.14;
  const items: ItemRule[] = [
    { kind: 'poster', count: 1, w: [0.48, 0.58], h: [0.62, 0.78], tiltMax: 0.03, tints: PAPER_TINTS },
  ];
  if (withMoss) {
    items.push({ kind: 'moss', count: 1, w: [0.5, 0.68], h: [0.32, 0.44], tiltMax: 0.06, tints: NATURAL_TINTS });
  }
  return {
    id: `${h.id}_side_${side}`,
    zone,
    wallId: `${h.id}_side_${side}`,
    x: wx,
    z: wz,
    yaw: Math.atan2(nx, nz),
    halfU: h.d * 0.5 - 0.14,
    yMin: baseY + h.stiltH + 0.18,
    yMax: baseY + h.stiltH + h.h - 0.22,
    obstacles: [{ u0: -0.56, u1: 0.56, y0: baseY + h.stiltH + 0.93, y1: baseY + h.stiltH + 1.88 }],
    minGap: 0.14,
    seed,
    items,
  };
}

const GROUND_REGIONS: readonly GroundRegion[] = [
  {
    id: 'dock_home_deck',
    zone: 'decal_dock',
    cx: 0,
    cz: -0.35,
    yaw: 0,
    halfU: 7.85,
    halfV: 1.9,
    surfaceY: 0.14,
    obstacles: [
      { u0: -4.74, u1: -3.86, v0: -1.2, v1: 1.26 },
      { u0: 3.96, u1: 4.84, v0: -0.48, v1: 1.28 },
      { u0: -2.9, u1: -2.3, v0: 1.35, v1: 2.1 },
    ],
    minGap: 0.32,
    seed: 101,
    items: [
      { kind: 'moss', count: 3, w: [0.65, 1.0], h: [0.5, 0.75], tints: NATURAL_TINTS },
      { kind: 'stain', count: 4, w: [0.7, 1.15], h: [0.55, 0.9], tints: NATURAL_TINTS },
      { kind: 'crack', count: 3, w: [1.0, 1.45], h: [0.3, 0.44], alignYaw: true, tiltMax: 0.05, tints: NATURAL_TINTS },
      { kind: 'leaves', count: 2, w: [0.55, 0.75], h: [0.55, 0.75], tints: NATURAL_TINTS },
    ],
  },
  {
    id: 'near_dock_road_path',
    zone: 'decal_near_core',
    cx: -0.8,
    cz: -6.2,
    yaw: 0,
    halfU: 1.55,
    halfV: 4.3,
    surfaceY: 0.05,
    obstacles: [
      { u0: -1.6, u1: 1.6, v0: -4.4, v1: -2.35 },
      { u0: -1.6, u1: 1.6, v0: 2.45, v1: 4.4 },
    ],
    minGap: 0.3,
    seed: 102,
    items: [
      { kind: 'stain', count: 2, w: [0.65, 0.95], h: [0.7, 1.05], tints: NATURAL_TINTS },
      { kind: 'crack', count: 1, w: [0.8, 1.05], h: [0.28, 0.38], tiltMax: 0.6, tints: NATURAL_TINTS },
      { kind: 'chalk', count: 1, w: [0.95, 1.05], h: [1.5, 1.62], tiltMax: 0.06, tints: ['#ffffff'] },
    ],
  },
  {
    id: 'house_east_grass',
    zone: 'decal_near_core',
    cx: -4.15,
    cz: -5.0,
    yaw: 0,
    halfU: 1.15,
    halfV: 1.0,
    surfaceY: 0.0,
    useWorldObstacles: true,
    seed: 103,
    items: [
      { kind: 'moss', count: 1, w: [0.6, 0.85], h: [0.5, 0.7], tints: NATURAL_TINTS },
      { kind: 'leaves', count: 1, w: [0.55, 0.7], h: [0.55, 0.7], tints: NATURAL_TINTS },
    ],
  },
  {
    id: 'near_west_lane',
    zone: 'decal_near_west',
    cx: -14,
    cz: -2.5,
    yaw: 0,
    halfU: 10.6,
    halfV: 0.88,
    surfaceY: 0.05,
    obstacles: [
      { u0: -0.5, u1: 0.1, v0: -0.6, v1: 0.05 },
      { u0: -7.5, u1: -6.9, v0: -0.6, v1: 0.05 },
      { u0: 7.05, u1: 7.75, v0: 0.6, v1: 1.0 },
      { u0: -4.75, u1: -0.85, v0: -0.02, v1: 1.0 },
      { u0: 1.35, u1: 3.85, v0: 0.78, v1: 1.0 },
    ],
    minGap: 0.3,
    seed: 104,
    items: [
      { kind: 'stain', count: 2, w: [0.7, 1.05], h: [0.5, 0.75], tints: NATURAL_TINTS },
      { kind: 'moss', count: 1, w: [0.65, 0.9], h: [0.45, 0.65], tints: NATURAL_TINTS },
      { kind: 'crack', count: 1, w: [0.85, 1.15], h: [0.3, 0.4], tiltMax: 0.3, tints: NATURAL_TINTS },
      { kind: 'leaves', count: 2, w: [0.5, 0.7], h: [0.5, 0.7], tints: NATURAL_TINTS },
    ],
  },
  {
    id: 'road_north_w',
    zone: 'decal_near_west',
    cx: -18,
    cz: -15.1,
    yaw: 0,
    halfU: 10.5,
    halfV: 0.34,
    surfaceY: 0.06,
    minGap: 0.5,
    seed: 105,
    items: [{ kind: 'crack', count: 2, w: [0.95, 1.3], h: [0.24, 0.32], alignYaw: true, tiltMax: 0.05, tints: NATURAL_TINTS }],
  },
  {
    id: 'balai_floor',
    zone: 'decal_near_west',
    cx: -16.8,
    cz: -0.9,
    yaw: 0,
    halfU: 1.5,
    halfV: 1.2,
    surfaceY: 0.3,
    obstacles: [{ u0: -1.28, u1: 1.28, v0: -1.12, v1: -0.48 }],
    minGap: 0.22,
    seed: 106,
    items: [
      { kind: 'moss', count: 1, w: [0.5, 0.7], h: [0.4, 0.55], tints: NATURAL_TINTS },
      { kind: 'crack', count: 1, w: [0.75, 1.0], h: [0.28, 0.38], alignYaw: true, tiltMax: 0.1, tints: NATURAL_TINTS },
    ],
  },
  {
    id: 'near_west_river_grass',
    zone: 'decal_near_west',
    cx: -25.5,
    cz: -0.85,
    yaw: 0,
    halfU: 2.8,
    halfV: 0.28,
    surfaceY: 0.0,
    useWorldObstacles: true,
    seed: 107,
    items: [
      { kind: 'moss', count: 2, w: [0.6, 0.85], h: [0.36, 0.46], tints: NATURAL_TINTS },
      { kind: 'leaves', count: 1, w: [0.42, 0.5], h: [0.36, 0.46], tints: NATURAL_TINTS },
    ],
  },
  {
    id: 'near_east_lane',
    zone: 'decal_near_east',
    cx: 14,
    cz: -2.5,
    yaw: 0,
    halfU: 10.5,
    halfV: 0.88,
    surfaceY: 0.05,
    obstacles: [
      { u0: -7.75, u1: -7.05, v0: 0.6, v1: 1.0 },
      { u0: -0.5, u1: 0.1, v0: -0.6, v1: 0.05 },
      { u0: 8.2, u1: 8.8, v0: -0.6, v1: 0.05 },
    ],
    minGap: 0.3,
    seed: 108,
    items: [
      { kind: 'stain', count: 2, w: [0.7, 1.05], h: [0.5, 0.75], tints: NATURAL_TINTS },
      { kind: 'moss', count: 1, w: [0.65, 0.9], h: [0.45, 0.65], tints: NATURAL_TINTS },
      { kind: 'crack', count: 1, w: [0.85, 1.15], h: [0.3, 0.4], tiltMax: 0.3, tints: NATURAL_TINTS },
      { kind: 'leaves', count: 2, w: [0.5, 0.7], h: [0.5, 0.7], tints: NATURAL_TINTS },
    ],
  },
  {
    id: 'road_north_e',
    zone: 'decal_near_east',
    cx: 19,
    cz: -15.1,
    yaw: 0,
    halfU: 11,
    halfV: 0.34,
    surfaceY: 0.06,
    minGap: 0.5,
    seed: 109,
    items: [{ kind: 'crack', count: 2, w: [0.95, 1.3], h: [0.24, 0.32], alignYaw: true, tiltMax: 0.05, tints: NATURAL_TINTS }],
  },
  {
    id: 'east_pier_deck',
    zone: 'decal_near_east',
    cx: 14.6,
    cz: 0.8,
    yaw: 0,
    halfU: 1.38,
    halfV: 1.12,
    surfaceY: 0.12,
    obstacles: [
      { u0: -1.55, u1: -1.24, v0: 1.04, v1: 1.35 },
      { u0: 1.24, u1: 1.55, v0: 1.04, v1: 1.35 },
    ],
    minGap: 0.2,
    seed: 110,
    items: [
      { kind: 'moss', count: 2, w: [0.5, 0.72], h: [0.4, 0.55], tints: NATURAL_TINTS },
      { kind: 'stain', count: 2, w: [0.5, 0.75], h: [0.4, 0.6], tints: NATURAL_TINTS },
      { kind: 'crack', count: 1, w: [0.75, 1.0], h: [0.28, 0.36], alignYaw: true, tiltMax: 0.05, tints: NATURAL_TINTS },
    ],
  },
  {
    id: 'near_east_river_grass',
    zone: 'decal_near_east',
    cx: 26.2,
    cz: -0.85,
    yaw: 0,
    halfU: 2.8,
    halfV: 0.28,
    surfaceY: 0.0,
    useWorldObstacles: true,
    seed: 111,
    items: [
      { kind: 'moss', count: 2, w: [0.6, 0.85], h: [0.36, 0.46], tints: NATURAL_TINTS },
      { kind: 'leaves', count: 1, w: [0.42, 0.5], h: [0.36, 0.46], tints: NATURAL_TINTS },
    ],
  },
  {
    id: 'warehouse_interior_floor',
    zone: 'decal_warehouse_interior',
    cx: 7.5,
    cz: -6.2,
    yaw: 0,
    halfU: 2.95,
    halfV: 2.2,
    surfaceY: 0.2,
    obstacles: [
      { u0: -3.2, u1: -1.82, v0: -2.3, v1: 1.62 },
      { u0: -3.2, u1: 3.2, v0: -2.5, v1: -1.46 },
      { u0: 1.1, u1: 3.2, v0: -0.9, v1: 0.2 },
      { u0: -3.2, u1: -1.05, v0: 2.1, v1: 2.6 },
      { u0: 1.05, u1: 3.2, v0: 2.1, v1: 2.6 },
    ],
    minGap: 0.24,
    seed: 112,
    items: [
      { kind: 'stain', count: 4, w: [0.5, 0.85], h: [0.38, 0.62], tints: NATURAL_TINTS },
      { kind: 'crack', count: 3, w: [0.7, 1.05], h: [0.24, 0.34], tiltMax: 0.9, tints: NATURAL_TINTS },
      { kind: 'moss', count: 1, w: [0.42, 0.58], h: [0.3, 0.42], tiltMax: 0.5, tints: NATURAL_TINTS },
    ],
  },
  {
    id: 'wholesaler_floor',
    zone: 'decal_near_storage',
    cx: 18.5,
    cz: -5.8,
    yaw: 0,
    halfU: 3.3,
    halfV: 2.3,
    surfaceY: 0.24,
    obstacles: [
      { u0: -3.4, u1: -3.18, v0: -2.6, v1: 2.6 },
      { u0: -3.4, u1: 3.4, v0: -2.6, v1: -2.24 },
      { u0: 1.45, u1: 3.4, v0: -0.45, v1: 1.65 },
      { u0: 3.0, u1: 3.4, v0: -2.4, v1: -1.98 },
      { u0: 3.0, u1: 3.4, v0: 2.0, v1: 2.4 },
    ],
    minGap: 0.3,
    seed: 113,
    items: [
      { kind: 'crack', count: 1, w: [0.85, 1.2], h: [0.3, 0.42], tiltMax: 0.5, tints: NATURAL_TINTS },
      { kind: 'stain', count: 2, w: [0.65, 0.9], h: [0.5, 0.7], tints: NATURAL_TINTS },
    ],
  },

  // ── Far bank (Halte Desa Seberang) ──
  {
    id: 'far_pier_wing_w',
    zone: 'decal_far_pier',
    cx: -5.1,
    cz: 21.2,
    yaw: 0,
    halfU: 2.32,
    halfV: 1.28,
    surfaceY: 0.14,
    obstacles: [
      { u0: -1.22, u1: -0.78, v0: -0.22, v1: 0.22 },
      { u0: 1.18, u1: 1.62, v0: -0.22, v1: 0.22 },
      { u0: -1.24, u1: -0.76, v0: 1.1, v1: 1.5 },
      { u0: 1.16, u1: 1.64, v0: 1.1, v1: 1.5 },
      { u0: -1.02, u1: 1.42, v0: 0.68, v1: 1.3 },
    ],
    minGap: 0.2,
    seed: 201,
    items: [
      { kind: 'moss', count: 2, w: [0.55, 0.85], h: [0.42, 0.62], tints: NATURAL_TINTS },
      { kind: 'stain', count: 2, w: [0.6, 0.9], h: [0.45, 0.68], tints: NATURAL_TINTS },
      { kind: 'crack', count: 1, w: [0.85, 1.2], h: [0.3, 0.4], alignYaw: true, tiltMax: 0.05, tints: NATURAL_TINTS },
      { kind: 'leaves', count: 1, w: [0.5, 0.65], h: [0.5, 0.65], tints: NATURAL_TINTS },
    ],
  },
  {
    id: 'far_pier_wing_e',
    zone: 'decal_far_pier',
    cx: 5.1,
    cz: 21.2,
    yaw: 0,
    halfU: 2.32,
    halfV: 1.28,
    surfaceY: 0.14,
    obstacles: [{ u0: -1.68, u1: 0.88, v0: -0.28, v1: 1.3 }],
    minGap: 0.2,
    seed: 202,
    items: [
      { kind: 'moss', count: 1, w: [0.5, 0.7], h: [0.4, 0.55], tints: NATURAL_TINTS },
      { kind: 'stain', count: 1, w: [0.55, 0.8], h: [0.4, 0.6], tints: NATURAL_TINTS },
      { kind: 'crack', count: 1, w: [0.75, 1.0], h: [0.28, 0.38], alignYaw: true, tiltMax: 0.05, tints: NATURAL_TINTS },
    ],
  },
  {
    id: 'landing_stage_deck',
    zone: 'decal_far_pier',
    cx: 0,
    cz: 21.2,
    yaw: 0,
    halfU: 2.05,
    halfV: 1.38,
    surfaceY: 0.16,
    obstacles: [
      { u0: -2.2, u1: 2.2, v0: -1.0, v1: -0.78 },
      { u0: -2.2, u1: 2.2, v0: 0.78, v1: 1.0 },
    ],
    minGap: 0.2,
    seed: 203,
    items: [
      { kind: 'stain', count: 2, w: [0.6, 0.9], h: [0.45, 0.65], tints: NATURAL_TINTS },
      { kind: 'moss', count: 1, w: [0.55, 0.8], h: [0.4, 0.58], tints: NATURAL_TINTS },
      { kind: 'crack', count: 1, w: [0.85, 1.15], h: [0.28, 0.38], alignYaw: true, tiltMax: 0.05, tints: NATURAL_TINTS },
      { kind: 'leaves', count: 1, w: [0.48, 0.62], h: [0.48, 0.62], tints: NATURAL_TINTS },
    ],
  },
  {
    id: 'far_plaza_pad',
    zone: 'decal_far_plaza_play',
    cx: 0,
    cz: 24.35,
    yaw: 0,
    halfU: 7.2,
    halfV: 1.32,
    surfaceY: 0.165,
    minGap: 0.35,
    seed: 204,
    items: [
      { kind: 'stain', count: 3, w: [0.8, 1.25], h: [0.65, 1.0], tints: NATURAL_TINTS },
      { kind: 'moss', count: 2, w: [0.7, 1.05], h: [0.5, 0.8], tints: NATURAL_TINTS },
      { kind: 'leaves', count: 2, w: [0.55, 0.8], h: [0.55, 0.8], tints: NATURAL_TINTS },
      { kind: 'chalk', count: 1, w: [1.05, 1.15], h: [1.65, 1.8], tiltMax: 0.08, tints: ['#ffffff'] },
    ],
  },
  {
    id: 'playground_grass',
    zone: 'decal_far_plaza_play',
    cx: -12.5,
    cz: 21.55,
    yaw: 0,
    halfU: 4.1,
    halfV: 0.95,
    surfaceY: 0.15,
    useWorldObstacles: true,
    avoidPaths: true,
    seed: 205,
    items: [
      { kind: 'moss', count: 2, w: [0.6, 0.9], h: [0.5, 0.7], tints: NATURAL_TINTS },
      { kind: 'leaves', count: 3, w: [0.5, 0.72], h: [0.5, 0.72], tints: NATURAL_TINTS },
    ],
  },
  {
    id: 'surau_courtyard',
    zone: 'decal_far_ground_e',
    cx: 4.2,
    cz: 37.2,
    yaw: 0,
    halfU: 1.02,
    halfV: 0.82,
    surfaceY: 0.18,
    useWorldObstacles: true,
    avoidPaths: true,
    minGap: 0.14,
    seed: 206,
    items: [
      { kind: 'moss', count: 2, w: [0.45, 0.62], h: [0.35, 0.48], tints: NATURAL_TINTS },
      { kind: 'stain', count: 1, w: [0.42, 0.56], h: [0.35, 0.48], tints: NATURAL_TINTS },
    ],
  },
  {
    id: 'grass_far_front_w',
    zone: 'decal_far_ground_w',
    cx: -20,
    cz: 22.05,
    yaw: 0,
    halfU: 4.4,
    halfV: 0.3,
    surfaceY: 0.15,
    useWorldObstacles: true,
    avoidPaths: true,
    seed: 207,
    items: [
      { kind: 'moss', count: 2, w: [0.6, 0.85], h: [0.36, 0.48], tints: NATURAL_TINTS },
      { kind: 'leaves', count: 2, w: [0.45, 0.56], h: [0.36, 0.48], tints: NATURAL_TINTS },
    ],
  },
  {
    id: 'grass_far_front_e',
    zone: 'decal_far_ground_e',
    cx: 20.5,
    cz: 22.05,
    yaw: 0,
    halfU: 4.4,
    halfV: 0.3,
    surfaceY: 0.15,
    useWorldObstacles: true,
    avoidPaths: true,
    seed: 208,
    items: [
      { kind: 'moss', count: 2, w: [0.6, 0.85], h: [0.36, 0.48], tints: NATURAL_TINTS },
      { kind: 'leaves', count: 2, w: [0.45, 0.56], h: [0.36, 0.48], tints: NATURAL_TINTS },
    ],
  },
  {
    id: 'grass_far_w1',
    zone: 'decal_far_ground_w',
    cx: -17.0,
    cz: 30.0,
    yaw: 0,
    halfU: 2.4,
    halfV: 2.2,
    surfaceY: 0.15,
    useWorldObstacles: true,
    avoidPaths: true,
    seed: 209,
    items: [
      { kind: 'moss', count: 1, w: [0.7, 1.0], h: [0.55, 0.8], tints: NATURAL_TINTS },
      { kind: 'leaves', count: 2, w: [0.55, 0.75], h: [0.55, 0.75], tints: NATURAL_TINTS },
    ],
  },
  {
    id: 'grass_far_w2',
    zone: 'decal_far_ground_w',
    cx: -10.0,
    cz: 34.5,
    yaw: 0,
    halfU: 3.0,
    halfV: 1.8,
    surfaceY: 0.15,
    useWorldObstacles: true,
    avoidPaths: true,
    seed: 210,
    items: [
      { kind: 'moss', count: 1, w: [0.7, 1.0], h: [0.55, 0.8], tints: NATURAL_TINTS },
      { kind: 'leaves', count: 2, w: [0.55, 0.75], h: [0.55, 0.75], tints: NATURAL_TINTS },
    ],
  },
  {
    id: 'grass_far_e1',
    zone: 'decal_far_ground_e',
    cx: 16.8,
    cz: 29.8,
    yaw: 0,
    halfU: 2.6,
    halfV: 2.2,
    surfaceY: 0.15,
    useWorldObstacles: true,
    avoidPaths: true,
    seed: 211,
    items: [
      { kind: 'moss', count: 1, w: [0.7, 1.0], h: [0.55, 0.8], tints: NATURAL_TINTS },
      { kind: 'leaves', count: 2, w: [0.55, 0.75], h: [0.55, 0.75], tints: NATURAL_TINTS },
    ],
  },
  {
    id: 'grass_far_e2',
    zone: 'decal_far_ground_e',
    cx: 17.0,
    cz: 39.8,
    yaw: 0,
    halfU: 3.0,
    halfV: 2.2,
    surfaceY: 0.15,
    useWorldObstacles: true,
    avoidPaths: true,
    seed: 212,
    items: [
      { kind: 'moss', count: 1, w: [0.7, 1.0], h: [0.55, 0.8], tints: NATURAL_TINTS },
      { kind: 'leaves', count: 2, w: [0.55, 0.75], h: [0.55, 0.75], tints: NATURAL_TINTS },
    ],
  },
  {
    id: 'grass_far_well',
    zone: 'decal_far_ground_w',
    cx: -4.0,
    cz: 33.0,
    yaw: 0,
    halfU: 2.8,
    halfV: 1.2,
    surfaceY: 0.15,
    useWorldObstacles: true,
    avoidPaths: true,
    seed: 213,
    items: [
      { kind: 'moss', count: 2, w: [0.6, 0.85], h: [0.5, 0.7], tints: NATURAL_TINTS },
      { kind: 'leaves', count: 1, w: [0.5, 0.7], h: [0.5, 0.7], tints: NATURAL_TINTS },
    ],
  },
  {
    id: 'grass_far_south',
    zone: 'decal_far_ground_w',
    cx: -6.0,
    cz: 40.5,
    yaw: 0,
    halfU: 3.8,
    halfV: 1.3,
    surfaceY: 0.15,
    useWorldObstacles: true,
    avoidPaths: true,
    seed: 214,
    items: [
      { kind: 'moss', count: 1, w: [0.65, 0.9], h: [0.5, 0.7], tints: NATURAL_TINTS },
      { kind: 'leaves', count: 2, w: [0.5, 0.7], h: [0.5, 0.7], tints: NATURAL_TINTS },
    ],
  },
];

/** Interior tiled floor of the floating minimarket barge, in boat-local coordinates (floor top local Y = 0.54). */
export const SHOP_FLOOR_LOCAL_Y = 0.54;

function buildShopInteriorRegion(): GroundRegion {
  // Mirrors furniture/prop AABBs from buildShopBoatColliders(0, 0, ...) (+0.05m pad, cross-checked in tests)
  const obstacles: RectUV[] = [
    { u0: 2.25, u1: 4.65, v0: -1.67, v1: -0.83 },
    { u0: -3.33, u1: -2.37, v0: -1.5, v1: 1.1 },
    { u0: 0.17, u1: 1.13, v0: -1.5, v1: 1.1 },
    { u0: -6.07, u1: -4.97, v0: -2.1, v1: 1.7 },
    { u0: 5.03, u1: 6.07, v0: 0.01, v1: 2.57 },
    { u0: -2.97, u1: -2.23, v0: 1.89, v1: 2.53 },
    { u0: -4.47, u1: -3.73, v0: -2.7, v1: -2.0 },
  ];
  return {
    id: 'shop_interior_floor',
    zone: 'decal_shop_interior',
    space: 'boat',
    cx: 0,
    cz: 0,
    yaw: 0,
    halfU: 5.85,
    halfV: 2.45,
    surfaceY: SHOP_FLOOR_LOCAL_Y,
    obstacles,
    minGap: 0.24,
    seed: 601,
    items: [
      { kind: 'stain', count: 9, w: [0.38, 0.68], h: [0.3, 0.52], tints: NATURAL_TINTS },
      { kind: 'crack', count: 3, w: [0.5, 0.78], h: [0.2, 0.3], tiltMax: 1.2, tints: NATURAL_TINTS },
    ],
  };
}

function allGroundRegions(): GroundRegion[] {
  return [...GROUND_REGIONS, ...buildPathRegions(), buildShopInteriorRegion()];
}

function buildPathRegions(): GroundRegion[] {
  const out: GroundRegion[] = [];
  const laneSets: Record<string, ItemRule[]> = {
    path_west: [
      { kind: 'stain', count: 1, w: [0.8, 1.15], h: [0.55, 0.8], tints: NATURAL_TINTS },
      { kind: 'leaves', count: 1, w: [0.5, 0.7], h: [0.5, 0.7], tints: NATURAL_TINTS },
    ],
    path_east: [
      { kind: 'stain', count: 1, w: [0.8, 1.15], h: [0.55, 0.8], tints: NATURAL_TINTS },
      { kind: 'moss', count: 1, w: [0.6, 0.85], h: [0.45, 0.62], tints: NATURAL_TINTS },
    ],
    path_inland: [
      { kind: 'stain', count: 1, w: [0.8, 1.15], h: [0.55, 0.8], tints: NATURAL_TINTS },
      { kind: 'leaves', count: 1, w: [0.5, 0.7], h: [0.5, 0.7], tints: NATURAL_TINTS },
    ],
  };
  const zoneByPath: Record<string, string> = {
    path_west: 'decal_far_lane_w',
    path_east: 'decal_far_lane_e',
    path_inland: 'decal_far_lane_inland',
  };
  for (const [pi, pathId] of ['path_west', 'path_east', 'path_inland'].entries()) {
    for (const seg of [0, 1, 2]) {
      // Keep the inland/well spur junction sparse with a single stain
      const items = pathId === 'path_inland' && seg === 2 ? [laneSets[pathId][0]] : laneSets[pathId];
      out.push(
        pathSegmentRegion(`lane_${pathId}_${seg}`, zoneByPath[pathId], pathId, seg, 300 + pi * 10 + seg, items)
      );
    }
    out.push(
      pathSegmentRegion(
        `lane_${pathId}_end`,
        zoneByPath[pathId],
        pathId,
        3,
        340 + pi,
        [laneSets[pathId][1]],
        1.55
      )
    );
  }
  return out;
}

function buildWallRegions(): WallRegion[] {
  const regions: WallRegion[] = [
    {
      id: 'house_right_wall',
      zone: 'decal_near_core',
      wallId: 'house_right_wall',
      x: -5.48,
      z: -6.2,
      yaw: Math.PI * 0.5,
      halfU: 1.95,
      yMin: 1.08,
      yMax: 3.3,
      seed: 401,
      items: [
        { kind: 'poster', count: 2, w: [0.5, 0.62], h: [0.66, 0.82], tiltMax: 0.025, tints: PAPER_TINTS },
        { kind: 'moss', count: 1, w: [0.6, 0.85], h: [0.36, 0.48], tiltMax: 0.06, tints: NATURAL_TINTS },
      ],
    },
    {
      id: 'warehouse_front_wall',
      zone: 'decal_near_storage',
      wallId: 'warehouse_front_wall',
      x: 5.22,
      z: -3.51,
      yaw: 0,
      halfU: 0.96,
      yMin: 0.55,
      yMax: 2.38,
      seed: 402,
      items: [
        { kind: 'poster', count: 1, w: [0.52, 0.62], h: [0.68, 0.84], tiltMax: 0.02, tints: PAPER_TINTS },
        { kind: 'stain', count: 1, w: [0.5, 0.68], h: [0.36, 0.48], tiltMax: 0.05, tints: NATURAL_TINTS },
      ],
    },
    {
      id: 'wholesaler_left_wall',
      zone: 'decal_near_storage',
      wallId: 'wholesaler_left_wall',
      x: 14.96,
      z: -5.8,
      yaw: -Math.PI * 0.5,
      halfU: 2.1,
      yMin: 0.55,
      yMax: 3.6,
      seed: 403,
      items: [
        { kind: 'poster', count: 2, w: [0.5, 0.62], h: [0.68, 0.85], tiltMax: 0.025, tints: PAPER_TINTS },
        { kind: 'moss', count: 1, w: [0.65, 0.9], h: [0.36, 0.48], tiltMax: 0.05, tints: NATURAL_TINTS },
      ],
    },
  ];

  const nearHousesSide: Array<[string, number, number, number, number, string, number, boolean]> = [
    ['near_h0_e', -15.6, -6.4, Math.PI * 0.5, 1.75, 'decal_near_west', 404, true],
    ['near_h1_e', -23.0, -7.0, Math.PI * 0.5, 1.65, 'decal_near_west', 405, false],
    ['near_h2_w', 24.2, -6.2, -Math.PI * 0.5, 1.75, 'decal_near_east', 406, true],
    ['near_h3_w', 31.4, -6.8, -Math.PI * 0.5, 1.65, 'decal_near_east', 407, false],
  ];
  for (const [id, x, z, yaw, halfU, zone, seed, moss] of nearHousesSide) {
    const items: ItemRule[] = [
      { kind: 'poster', count: 1, w: [0.5, 0.62], h: [0.66, 0.82], tiltMax: 0.03, tints: PAPER_TINTS },
    ];
    if (moss) items.push({ kind: 'moss', count: 1, w: [0.6, 0.85], h: [0.36, 0.48], tiltMax: 0.06, tints: NATURAL_TINTS });
    regions.push({
      id,
      zone,
      wallId: id,
      x,
      z,
      yaw,
      halfU,
      yMin: 1.08,
      yMax: 2.85,
      minGap: 0.18,
      seed,
      items,
    });
  }

  const kampungSidePicks: Array<[string, 1 | -1, string, number, boolean]> = [
    ['kh_w1', 1, 'decal_far_walls_w', 501, true],
    ['kh_w2', -1, 'decal_far_walls_w', 502, false],
    ['kh_w4', -1, 'decal_far_walls_w', 503, false],
    ['kh_w6', 1, 'decal_far_walls_w', 504, true],
    ['kh_w8', -1, 'decal_far_walls_w', 505, false],
    ['kh_e1', -1, 'decal_far_walls_e', 506, true],
    ['kh_e2', -1, 'decal_far_walls_e', 507, false],
    ['kh_e4', 1, 'decal_far_walls_e', 508, false],
    ['kh_e6', 1, 'decal_far_walls_e', 509, true],
    ['kh_e7', -1, 'decal_far_walls_e', 510, false],
  ];
  for (const [id, side, zone, seed, moss] of kampungSidePicks) {
    const h = VILLAGE_HOUSES.find((x) => x.id === id)!;
    regions.push(houseSideWallRegion(h, side, zone, seed, moss));
  }

  for (const side of [1, -1] as const) {
    const c = Math.cos(VILLAGE_POIS.surau.yaw);
    const s = Math.sin(VILLAGE_POIS.surau.yaw);
    const lx = side * 1.6;
    const lz = -0.1;
    const wx = VILLAGE_POIS.surau.x + lx * c + lz * s;
    const wz = VILLAGE_POIS.surau.z - lx * s + lz * c;
    const nx = side * c;
    const nz = -side * s;
    regions.push({
      id: `surau_side_${side}`,
      zone: 'decal_far_ground_e',
      wallId: `surau_side_${side}`,
      x: wx,
      z: wz,
      yaw: Math.atan2(nx, nz),
      halfU: 1.15,
      yMin: 0.44,
      yMax: 1.15,
      minGap: 0.2,
      seed: side > 0 ? 511 : 512,
      items: [{ kind: 'moss', count: 1, w: [0.7, 0.95], h: [0.36, 0.46], tiltMax: 0.04, tints: NATURAL_TINTS }],
    });
  }

  return regions;
}

let cachedPlacements: DecalPlacement[] | null = null;

/** Deterministic sparse decal placement across village and docks (pure). */
export function generateDecalPlacements(): DecalPlacement[] {
  if (cachedPlacements) return cachedPlacements.map((p) => ({ ...p }));
  const worldObstacles = getGroundObstaclePolygons().map((o) => o.poly);
  const placedWorldGroundPolys: Pt2[][] = [];
  const placedBoatGroundPolys: Pt2[][] = [];
  const result: DecalPlacement[] = [];

  for (const region of allGroundRegions()) {
    const rnd = mulberry32(region.seed);
    const space = region.space ?? 'world';
    const groundPolys = space === 'boat' ? placedBoatGroundPolys : placedWorldGroundPolys;
    const minGap = region.minGap ?? 0.28;
    const localObstacles = (region.obstacles ?? []).map((r) => rectToPoly(region.cx, region.cz, r, region.yaw));
    const obstacles = region.useWorldObstacles ? [...worldObstacles, ...localObstacles] : localObstacles;

    for (const item of region.items) {
      let placedForItem = 0;
      for (let attempt = 0; attempt < 120 && placedForItem < item.count; attempt++) {
        const w = lerp(item.w[0], item.w[1], rnd());
        const h = lerp(item.h[0], item.h[1], rnd());
        const tilt = (rnd() - 0.5) * 2 * (item.tiltMax ?? 0.45);
        const decalYaw = region.yaw + tilt;
        const uSpan = Math.max(0, region.halfU - w * 0.58);
        const vSpan = Math.max(0, region.halfV - h * 0.58);
        const u = (rnd() * 2 - 1) * uSpan;
        const v = (rnd() * 2 - 1) * vSpan;
        const [dx, dz] = rotXZ(u, v, region.yaw);
        const x = region.cx + dx;
        const z = region.cz + dz;
        const corners = decalGroundCorners(x, z, w, h, decalYaw);

        if (!cornersInsideLocal(corners, region)) continue;
        if (region.avoidPaths && !clearOfPaths(corners, 0.05)) continue;
        if (obstacles.some((obs) => polygonsOverlap(corners, obs, 0.06))) continue;
        if (groundPolys.some((p) => polygonsOverlap(corners, p, minGap))) continue;

        groundPolys.push(corners);
        placedForItem++;
        result.push({
          zone: region.zone,
          kind: item.kind,
          orientation: 'ground',
          space,
          x,
          y: region.surfaceY + GROUND_DECAL_LIFT,
          z,
          w,
          h,
          yaw: decalYaw,
          tilt: 0,
          tint: item.tints ? pick(item.tints, rnd) : '#ffffff',
          surfaceId: region.id,
        });
      }
    }
  }

  const wallRegions = buildWallRegions();
  const placedWallPolys = new Map<string, Pt2[][]>();
  for (const region of wallRegions) {
    const rnd = mulberry32(region.seed);
    const minGap = region.minGap ?? 0.15;
    const list = placedWallPolys.get(region.wallId) ?? [];
    placedWallPolys.set(region.wallId, list);
    const obsPolys: Pt2[][] = (region.obstacles ?? []).map((o) => [
      [o.u0, o.y0],
      [o.u1, o.y0],
      [o.u1, o.y1],
      [o.u0, o.y1],
    ]);

    for (const item of region.items) {
      let placedForItem = 0;
      for (let attempt = 0; attempt < 120 && placedForItem < item.count; attempt++) {
        const w = lerp(item.w[0], item.w[1], rnd());
        const h = lerp(item.h[0], item.h[1], rnd());
        const tilt = (rnd() - 0.5) * 2 * (item.tiltMax ?? 0.025);
        const uSpan = Math.max(0, region.halfU - w * 0.58);
        const u = (rnd() * 2 - 1) * uSpan;
        const y = lerp(region.yMin + h * 0.5, region.yMax - h * 0.5, rnd());
        const localCorners = decalWallLocalCorners(u, y, w, h, tilt);

        if (!localCorners.every(([cu, cy]) => Math.abs(cu) <= region.halfU && cy >= region.yMin && cy <= region.yMax)) {
          continue;
        }
        if (obsPolys.some((obs) => polygonsOverlap(localCorners, obs, 0.05))) continue;
        if (list.some((p) => polygonsOverlap(localCorners, p, minGap))) continue;

        list.push(localCorners);
        placedForItem++;
        result.push({
          zone: region.zone,
          kind: item.kind,
          orientation: 'wall',
          space: 'world',
          x: region.x + u * Math.cos(region.yaw),
          y,
          z: region.z - u * Math.sin(region.yaw),
          w,
          h,
          yaw: region.yaw,
          tilt,
          tint: item.tints ? pick(item.tints, rnd) : '#ffffff',
          surfaceId: region.id,
        });
      }
    }
  }

  cachedPlacements = result.map((p) => ({ ...p }));
  return result;
}

/** Expected total items across all regions (for starvation checks). */
export function getExpectedDecalCount(): number {
  const sumItems = (items: readonly ItemRule[]) => items.reduce((acc, it) => acc + it.count, 0);
  let total = 0;
  for (const r of GROUND_REGIONS) total += sumItems(r.items);
  for (const r of buildPathRegions()) total += sumItems(r.items);
  for (const r of buildWallRegions()) total += sumItems(r.items);
  total += sumItems(buildShopInteriorRegion().items);
  return total;
}

export interface DecalRegionBoundsInfo {
  id: string;
  orientation: 'ground' | 'wall';
  space: 'world' | 'boat';
  zone: string;
  cx: number;
  cz: number;
  yaw: number;
  surfaceY?: number;
  halfU: number;
  halfV?: number;
  yMin?: number;
  yMax?: number;
  avoidPaths?: boolean;
  minGap: number;
  obstaclePolys: Pt2[][];
}

/** Descriptors + obstacle sets for invariant verification in tests. */
export function getDecalRegionBoundsInfo(): DecalRegionBoundsInfo[] {
  const worldObstacles = getGroundObstaclePolygons().map((o) => o.poly);
  const out: DecalRegionBoundsInfo[] = [];
  for (const region of allGroundRegions()) {
    const local = (region.obstacles ?? []).map((r) => rectToPoly(region.cx, region.cz, r, region.yaw));
    out.push({
      id: region.id,
      orientation: 'ground',
      space: region.space ?? 'world',
      zone: region.zone,
      cx: region.cx,
      cz: region.cz,
      yaw: region.yaw,
      surfaceY: region.surfaceY,
      halfU: region.halfU,
      halfV: region.halfV,
      avoidPaths: region.avoidPaths,
      minGap: region.minGap ?? 0.28,
      obstaclePolys: [...(region.useWorldObstacles ? worldObstacles : []), ...local],
    });
  }
  for (const region of buildWallRegions()) {
    out.push({
      id: region.id,
      orientation: 'wall',
      space: 'world',
      zone: region.zone,
      cx: region.x,
      cz: region.z,
      yaw: region.yaw,
      halfU: region.halfU,
      yMin: region.yMin,
      yMax: region.yMax,
      minGap: region.minGap ?? 0.15,
      obstaclePolys: (region.obstacles ?? []).map((o) => [
        [o.u0, o.y0],
        [o.u1, o.y0],
        [o.u1, o.y1],
        [o.u0, o.y1],
      ]),
    });
  }
  return out;
}
