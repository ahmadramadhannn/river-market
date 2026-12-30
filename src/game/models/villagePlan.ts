import { getCurrentVillageRoute, getVillageVisitPhase } from '../../../shared/calendar';
import type { ColliderShape, WorldCollider } from '../../../shared/collision';

/**
 * Pure layout data for the Village Stop riverside community (Halte Desa Seberang bank, z > 19.2).
 * Kept free of THREE runtime/DOM imports so collision & walkability rules are unit-testable in node.
 */

export type HouseDesign = 0 | 1 | 2;

export interface VillagePathDef {
  id: string;
  label: string;
  width: number;
  kind: 'main' | 'spur';
  points: ReadonlyArray<readonly [number, number]>;
}

export interface AabbRect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export const VILLAGE_WALK_BOUNDS = {
  minX: -30.0,
  maxX: 30.0,
  minZ: 19.5,
  maxZ: 47.0,
  y: 0.14,
} as const;

export const VILLAGE_PLAZA_RECT: AabbRect = {
  minX: -8.0,
  maxX: 8.0,
  minZ: 22.7,
  maxZ: 26.0,
};

export const MAIN_VILLAGE_PATHS: VillagePathDef[] = [
  {
    id: 'path_west',
    label: 'West kampung lane',
    width: 2.4,
    kind: 'main',
    points: [
      [-6, 24.5],
      [-12, 24.0],
      [-18, 25.2],
      [-24, 24.4],
      [-28.0, 28.8],
      [-28.2, 32.0],
    ],
  },
  {
    id: 'path_east',
    label: 'East kampung lane',
    width: 2.4,
    kind: 'main',
    points: [
      [6, 24.5],
      [12, 24.0],
      [18, 25.2],
      [24, 24.4],
      [28.0, 28.6],
      [28.2, 31.8],
    ],
  },
  {
    id: 'path_inland',
    label: 'Inland kampung lane',
    width: 2.4,
    kind: 'main',
    points: [
      [0, 25.2],
      [-1.2, 30.0],
      [1.5, 34.5],
      [-0.8, 39.0],
      [0.5, 43.0],
    ],
  },
];

export const VILLAGE_PATH_SPURS: VillagePathDef[] = [
  {
    id: 'spur_well',
    label: 'Well footpath',
    width: 1.7,
    kind: 'spur',
    points: [
      [1.1, 33.8],
      [-2.6, 34.5],
    ],
  },
  {
    id: 'spur_play',
    label: 'Playground footpath',
    width: 1.7,
    kind: 'spur',
    points: [
      [-12.4, 24.0],
      [-12.4, 22.2],
    ],
  },
];

export const VILLAGE_ALL_PATHS: VillagePathDef[] = [...MAIN_VILLAGE_PATHS, ...VILLAGE_PATH_SPURS];

export interface HouseDesignDims {
  w: number;
  d: number;
  h: number;
  stiltH: number;
  /** Distance from body front face to outermost walkable porch/steps edge */
  frontExt: number;
  sideWing?: { offsetX: number; offsetZ: number; w: number; d: number; h: number };
}

export const HOUSE_DESIGN_DIMS: Record<HouseDesign, HouseDesignDims> = {
  // 0: classic river stilt house with wide front veranda & awning
  0: { w: 4.0, d: 3.4, h: 2.4, stiltH: 0.6, frontExt: 1.2 },
  // 1: grounded brick/plaster family house with L-shaped side wing & porch
  1: {
    w: 4.2,
    d: 3.5,
    h: 2.65,
    stiltH: 0.16,
    frontExt: 0.85,
    sideWing: { offsetX: 2.4, offsetZ: -0.4, w: 1.7, d: 2.5, h: 2.25 },
  },
  // 2: tall two-tier joglo-inspired house with wrap veranda
  2: { w: 3.8, d: 3.5, h: 2.8, stiltH: 0.68, frontExt: 1.05 },
};

export interface VillageHousePlacement {
  id: string;
  design: HouseDesign;
  x: number;
  z: number;
  yaw: number; // local +Z points toward path front
  w: number;
  d: number;
  h: number;
  stiltH: number;
  wallColor: string;
  roofColor?: string;
  roofKind: 'terra' | 'zinc';
  awningColor: string;
}

interface HouseSiteSpec {
  id: string;
  design: HouseDesign;
  x: number;
  z: number;
  yaw: number;
  wallColor: string;
  roofColor?: string;
  roofKind: 'terra' | 'zinc';
  awningColor: string;
}

const HOUSE_SITE_SPECS: HouseSiteSpec[] = [
  { id: 'kh_w1', design: 0, x: -20.5, z: 31, yaw: Math.PI, wallColor: '#e8d8b0', roofKind: 'terra', awningColor: '#b85c38' },
  { id: 'kh_w2', design: 1, x: -13.2, z: 31, yaw: Math.PI, wallColor: '#b8d0dc', roofColor: '#8a4b32', roofKind: 'zinc', awningColor: '#a63c2d' },
  { id: 'kh_w3', design: 2, x: -6.4, z: 31, yaw: Math.PI, wallColor: '#e5bda8', roofKind: 'terra', awningColor: '#266b63' },
  { id: 'kh_e1', design: 1, x: 6.4, z: 31, yaw: Math.PI, wallColor: '#bfd4c2', roofKind: 'zinc', awningColor: '#c97b25' },
  { id: 'kh_e2', design: 0, x: 13.6, z: 31, yaw: Math.PI, wallColor: '#d99b8c', roofKind: 'zinc', awningColor: '#a63c2d' },
  { id: 'kh_e3', design: 2, x: 21, z: 31, yaw: Math.PI, wallColor: '#eccf9b', roofKind: 'terra', awningColor: '#c97b25' },
  { id: 'kh_w4', design: 1, x: -22, z: 37.2, yaw: Math.PI, wallColor: '#a9cbb8', roofColor: '#8a4b32', roofKind: 'zinc', awningColor: '#a63c2d' },
  { id: 'kh_w5', design: 2, x: -14.8, z: 37.2, yaw: Math.PI, wallColor: '#d9c4e0', roofKind: 'zinc', awningColor: '#266b63' },
  { id: 'kh_w6', design: 0, x: -8, z: 37.2, yaw: Math.PI, wallColor: '#f0e6d2', roofKind: 'terra', awningColor: '#266b63' },
  { id: 'kh_e4', design: 0, x: 13.8, z: 37.2, yaw: Math.PI, wallColor: '#c3d69e', roofKind: 'terra', awningColor: '#a63c2d' },
  { id: 'kh_e5', design: 2, x: 21.2, z: 37.2, yaw: Math.PI, wallColor: '#e8c9a0', roofColor: '#8a4b32', roofKind: 'zinc', awningColor: '#c97b25' },
  { id: 'kh_w7', design: 0, x: -20, z: 42.6, yaw: 0, wallColor: '#b5cbd8', roofKind: 'terra', awningColor: '#c97b25' },
  { id: 'kh_w8', design: 1, x: -12.6, z: 42.6, yaw: 0, wallColor: '#dfaf97', roofColor: '#4a5d6e', roofKind: 'zinc', awningColor: '#b85c38' },
  { id: 'kh_w9', design: 2, x: -5.2, z: 42.6, yaw: 0, wallColor: '#c9d8b6', roofKind: 'zinc', awningColor: '#a63c2d' },
  { id: 'kh_e6', design: 0, x: 12.8, z: 42.6, yaw: 0, wallColor: '#e8d8b0', roofKind: 'terra', awningColor: '#a63c2d' },
  { id: 'kh_e7', design: 1, x: 20.4, z: 42.6, yaw: 0, wallColor: '#b8d0dc', roofColor: '#3c6b58', roofKind: 'zinc', awningColor: '#266b63' },
];

export const VILLAGE_HOUSES: VillageHousePlacement[] = HOUSE_SITE_SPECS.map((s) => {
  const dims = HOUSE_DESIGN_DIMS[s.design];
  return {
    id: s.id,
    design: s.design,
    x: s.x,
    z: s.z,
    yaw: s.yaw,
    w: dims.w,
    d: dims.d,
    h: dims.h,
    stiltH: dims.stiltH,
    wallColor: s.wallColor,
    roofColor: s.roofColor,
    roofKind: s.roofKind,
    awningColor: s.awningColor,
  };
});

export function rotatedLocalRectAabb(
  cx: number,
  cz: number,
  yaw: number,
  lxMin: number,
  lxMax: number,
  lzMin: number,
  lzMax: number
): AabbRect {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const lx of [lxMin, lxMax]) {
    for (const lz of [lzMin, lzMax]) {
      // THREE rotation.y = yaw maps local (lx, lz) -> (lx*cos + lz*sin, -lx*sin + lz*cos)
      const wx = cx + lx * c + lz * s;
      const wz = cz - lx * s + lz * c;
      if (wx < minX) minX = wx;
      if (wx > maxX) maxX = wx;
      if (wz < minZ) minZ = wz;
      if (wz > maxZ) maxZ = wz;
    }
  }
  return { minX, maxX, minZ, maxZ };
}

/** Tight AABB footprints for each house (main cabin+porch, plus side wing for L-houses). */
export function getHouseFootprintAabbs(h: VillageHousePlacement): AabbRect[] {
  const dims = HOUSE_DESIGN_DIMS[h.design];
  const boxes = [
    rotatedLocalRectAabb(
      h.x,
      h.z,
      h.yaw,
      -h.w * 0.5 - 0.12,
      h.w * 0.5 + 0.12,
      -h.d * 0.5 - 0.12,
      h.d * 0.5 + dims.frontExt
    ),
  ];
  if (dims.sideWing) {
    const wing = dims.sideWing;
    boxes.push(
      rotatedLocalRectAabb(
        h.x,
        h.z,
        h.yaw,
        wing.offsetX - wing.w * 0.5 - 0.05,
        wing.offsetX + wing.w * 0.5 + 0.05,
        wing.offsetZ - wing.d * 0.5 - 0.05,
        wing.offsetZ + wing.d * 0.5 + 0.05
      )
    );
  }
  return boxes;
}

export function distToSegment2(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): number {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz;
  let t = l2 > 0 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}

/** Distance from point to nearest path DIRT EDGE or plaza edge (0 means on path/plaza). */
export function distOutsidePaths(x: number, z: number): number {
  let best = Infinity;
  for (const p of VILLAGE_ALL_PATHS) {
    for (let i = 0; i < p.points.length - 1; i++) {
      const d =
        distToSegment2(x, z, p.points[i][0], p.points[i][1], p.points[i + 1][0], p.points[i + 1][1]) -
        p.width * 0.5;
      if (d < best) best = d;
    }
  }
  const dx = Math.max(0, Math.max(VILLAGE_PLAZA_RECT.minX - x, x - VILLAGE_PLAZA_RECT.maxX));
  const dz = Math.max(0, Math.max(VILLAGE_PLAZA_RECT.minZ - z, z - VILLAGE_PLAZA_RECT.maxZ));
  return Math.min(best, Math.hypot(dx, dz));
}

export interface PathLengths {
  segments: number[];
  cumulative: number[];
  total: number;
}

export function computePathLengths(points: ReadonlyArray<readonly [number, number]>): PathLengths {
  const segments: number[] = [];
  const cumulative: number[] = [0];
  let total = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const len = Math.hypot(points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1]);
    segments.push(len);
    total += len;
    cumulative.push(total);
  }
  return { segments, cumulative, total };
}

/** Sample polyline at arc-length distance -> position + unit tangent in direction of travel. */
export function samplePolylineAtDistance(
  points: ReadonlyArray<readonly [number, number]>,
  lengths: PathLengths,
  distance: number
): { x: number; z: number; tx: number; tz: number } {
  const clamped = Math.max(0, Math.min(lengths.total, distance));
  let seg = lengths.segments.length - 1;
  for (let i = 0; i < lengths.segments.length; i++) {
    if (clamped <= lengths.cumulative[i + 1]) {
      seg = i;
      break;
    }
  }
  const a = points[seg];
  const b = points[seg + 1];
  const segLen = lengths.segments[seg] || 1;
  const t = Math.max(0, Math.min(1, (clamped - lengths.cumulative[seg]) / segLen));
  return {
    x: a[0] + (b[0] - a[0]) * t,
    z: a[1] + (b[1] - a[1]) * t,
    tx: (b[0] - a[0]) / segLen,
    tz: (b[1] - a[1]) / segLen,
  };
}

export const VILLAGE_POIS = {
  warung: { x: 11.0, z: 21.3, yaw: 0 },
  surau: { x: 7.1, z: 37.2, yaw: -Math.PI / 2 },
  well: { x: -4.25, z: 34.6 },
  play: { x: -12.15, z: 21.4 },
} as const;

/** Playground equipment footprints relative to VILLAGE_POIS.play, plus collider specs. */
export const VILLAGE_PLAY_COLLIDERS: Array<{
  id: string;
  label: string;
  shape: ColliderShape;
}> = [
  { id: 'play_swing_leg_1', label: 'Swing leg', shape: { kind: 'circle', cx: -16.05, cz: 21.15, radius: 0.14, minY: 0, maxY: 2.2 } },
  { id: 'play_swing_leg_2', label: 'Swing leg', shape: { kind: 'circle', cx: -16.05, cz: 21.65, radius: 0.14, minY: 0, maxY: 2.2 } },
  { id: 'play_swing_leg_3', label: 'Swing leg', shape: { kind: 'circle', cx: -14.15, cz: 21.15, radius: 0.14, minY: 0, maxY: 2.2 } },
  { id: 'play_swing_leg_4', label: 'Swing leg', shape: { kind: 'circle', cx: -14.15, cz: 21.65, radius: 0.14, minY: 0, maxY: 2.2 } },
  { id: 'play_seesaw_col', label: 'Seesaw', shape: { kind: 'aabb', minX: -11.2, maxX: -9.6, minZ: 21.05, maxZ: 21.65, minY: 0, maxY: 0.65 } },
  { id: 'play_slide_col', label: 'Playground slide', shape: { kind: 'aabb', minX: -9.05, maxX: -8.35, minZ: 20.7, maxZ: 21.4, minY: 0, maxY: 0.85 } },
];

export interface GardenBedSite {
  x: number;
  z: number;
  w: number;
  d: number;
}

export const VILLAGE_GARDEN_BEDS: GardenBedSite[] = [
  { x: -26.9, z: 22.2, w: 2.6, d: 1.7 },
  { x: -26.1, z: 34.2, w: 2.6, d: 1.7 },
  { x: 25.1, z: 35.0, w: 2.6, d: 1.7 },
  { x: -28.5, z: 36.6, w: 2.6, d: 1.7 },
  { x: 28.3, z: 36.6, w: 2.6, d: 1.7 },
  { x: -3.7, z: 37.0, w: 2.6, d: 1.7 },
  { x: 25.1, z: 37.4, w: 2.6, d: 1.7 },
  { x: -28.5, z: 39.0, w: 2.6, d: 1.7 },
  { x: 2.7, z: 39.0, w: 2.6, d: 1.7 },
  { x: 28.3, z: 39.0, w: 2.6, d: 1.7 },
];

export interface LaundryLineSite {
  x: number;
  z: number;
  span: number;
}

export const VILLAGE_LAUNDRY_YARDS: LaundryLineSite[] = [
  { x: -22.8, z: 21.2, span: 3.6 },
  { x: 17.7, z: 21.2, span: 3.2 },
  { x: 6.4, z: 41.2, span: 3.6 },
  { x: -28.0, z: 41.6, span: 3.2 },
];

export const VILLAGE_LAMP_SITES: Array<readonly [number, number]> = [
  [-8.6, 22.65],
  [8.5, 22.65],
  [-14.2, 22.7],
  [14.2, 22.75],
  [-19.8, 23.1],
  [19.8, 23.2],
  [-27.2, 26.2],
  [27.2, 26.0],
  [-2.6, 28.2],
  [2.6, 32.4],
  [-2.4, 37.2],
  [2.2, 41.4],
];

export interface PalmSite {
  x: number;
  z: number;
}

export const VILLAGE_EXTRA_PALMS: PalmSite[] = [
  { x: -29.2, z: 20.8 },
  { x: -24.4, z: 20.8 },
  { x: -19.2, z: 20.8 },
  { x: -6.4, z: 20.9 },
  { x: 2.8, z: 20.9 },
  { x: 21.2, z: 20.8 },
  { x: 25.2, z: 20.8 },
  { x: 29.2, z: 20.8 },
  { x: -27.6, z: 24.4 },
  { x: 27.6, z: 24.4 },
  { x: -12.8, z: 26.8 },
  { x: 9.2, z: 26.8 },
  { x: -16.8, z: 27.6 },
  { x: 3.2, z: 27.6 },
  { x: 17.2, z: 28 },
  { x: -23.8, z: 28.4 },
  { x: -9.4, z: 27.6 },
  { x: -3.3, z: 28.4 },
  { x: 24.4, z: 28.8 },
  { x: -23.8, z: 32.2 },
  { x: -9.6, z: 30.8 },
  { x: 10, z: 30.8 },
  { x: -26.4, z: 33.8 },
  { x: -3.3, z: 32.4 },
  { x: 17.2, z: 32 },
  { x: 24.4, z: 32.8 },
  { x: -29, z: 35.4 },
  { x: -18.4, z: 34.4 },
  { x: -11.7, z: 34.4 },
  { x: 28, z: 34.4 },
];

/**
 * Pure POI & perimeter collider list (excludes palms, which come from foliage instancing,
 * and houses, which come from getHouseFootprintAabbs). Shared verbatim with village.ts and tests.
 */
export function getVillageStaticPoiColliders(): WorldCollider[] {
  const list: WorldCollider[] = [];
  // Warung counter body + front benches (low maxY on benches so camera never yanks)
  list.push(
    {
      id: 'poi_warung_counter',
      label: 'Warung counter',
      solid: true,
      tag: 'prop',
      shape: { kind: 'aabb', minX: 9.0, maxX: 13.0, minZ: 20.45, maxZ: 21.45, minY: 0, maxY: 2.4 },
    },
    {
      id: 'poi_warung_bench_1',
      label: 'Warung bench',
      solid: true,
      tag: 'prop',
      shape: { kind: 'aabb', minX: 9.2, maxX: 10.6, minZ: 21.68, maxZ: 22.06, minY: 0, maxY: 0.55 },
    },
    {
      id: 'poi_warung_bench_2',
      label: 'Warung bench',
      solid: true,
      tag: 'prop',
      shape: { kind: 'aabb', minX: 11.4, maxX: 12.8, minZ: 21.68, maxZ: 22.06, minY: 0, maxY: 0.55 },
    }
  );
  // Surau prayer hall body (courtyard around it stays walkable; world X = cx - lz, world Z = cz + lx)
  list.push({
    id: 'poi_surau_hall',
    label: 'Surau prayer house',
    solid: true,
    tag: 'wall',
    shape: { kind: 'aabb', minX: 5.6, maxX: 8.8, minZ: 35.6, maxZ: 38.8, minY: 0, maxY: 4.2 },
  });
  // Well ring
  list.push({
    id: 'poi_well_ring',
    label: 'Village well',
    solid: true,
    tag: 'prop',
    shape: { kind: 'circle', cx: VILLAGE_POIS.well.x, cz: VILLAGE_POIS.well.z, radius: 0.78, minY: 0, maxY: 2.2 },
  });
  // Playground legs & low equipment
  for (const p of VILLAGE_PLAY_COLLIDERS) {
    list.push({ id: p.id, label: p.label, solid: true, tag: 'prop', shape: p.shape });
  }
  // Laundry line poles (cloth itself is non-blocking overhead)
  for (let i = 0; i < VILLAGE_LAUNDRY_YARDS.length; i++) {
    const y = VILLAGE_LAUNDRY_YARDS[i];
    for (const side of [-1, 1]) {
      list.push({
        id: `laundry_pole_${i}_${side}`,
        label: 'Laundry pole',
        solid: true,
        tag: 'prop',
        shape: { kind: 'circle', cx: y.x + side * y.span * 0.5, cz: y.z, radius: 0.12, minY: 0, maxY: 2.1 },
      });
    }
  }
  // Lamp posts
  for (let i = 0; i < VILLAGE_LAMP_SITES.length; i++) {
    const [lx, lz] = VILLAGE_LAMP_SITES[i];
    list.push({
      id: `kampung_lamp_${i}`,
      label: 'Kampung lamp post',
      solid: true,
      tag: 'prop',
      shape: { kind: 'circle', cx: lx, cz: lz, radius: 0.14, minY: 0, maxY: 2.8 },
    });
  }
  // Perimeter bamboo fences (tagged prop with low maxY so camera is unaffected; bound_ prefix skips baked shadow rects)
  list.push(
    {
      id: 'bound_village_w',
      label: 'Village west fence',
      solid: true,
      tag: 'prop',
      shape: { kind: 'aabb', minX: -30.8, maxX: -29.8, minZ: 19.4, maxZ: 47.4, minY: 0, maxY: 1.05 },
    },
    {
      id: 'bound_village_e',
      label: 'Village east fence',
      solid: true,
      tag: 'prop',
      shape: { kind: 'aabb', minX: 29.8, maxX: 30.8, minZ: 19.4, maxZ: 47.4, minY: 0, maxY: 1.05 },
    },
    {
      id: 'bound_village_n',
      label: 'Village inland fence',
      solid: true,
      tag: 'prop',
      shape: { kind: 'aabb', minX: -30.8, maxX: 30.8, minZ: 46.5, maxZ: 47.4, minY: 0, maxY: 1.05 },
    }
  );
  return list;
}

/** Fixed scenic opposite-bank palms outside the walkable fence (in addition to VILLAGE_EXTRA_PALMS). */
export const VILLAGE_SCENIC_BANK_PALMS: ReadonlyArray<readonly [number, number]> = [
  [-32.2, 23.2],
  [33, 23.8],
];

/** Opposite-bank river water-edge colliders (shared by village.ts and node walkability tests). */
export function getVillageWaterEdgeColliders(): WorldCollider[] {
  return [
    { id: 'village_water_far_l', label: 'Opposite bank water edge', solid: true, tag: 'water', shape: { kind: 'aabb', minX: -50, maxX: -7.65, minZ: 19.2, maxZ: 20.3, minY: 0, maxY: 1.5 } },
    { id: 'village_water_far_r', label: 'Opposite bank water edge', solid: true, tag: 'water', shape: { kind: 'aabb', minX: 7.65, maxX: 50, minZ: 19.2, maxZ: 20.3, minY: 0, maxY: 1.5 } },
    { id: 'village_pier_edge_l', label: 'Village pier water edge', solid: true, tag: 'water', shape: { kind: 'aabb', minX: -7.65, maxX: -1.96, minZ: 19.2, maxZ: 19.85, minY: 0, maxY: 1.5 } },
    { id: 'village_pier_edge_r', label: 'Village pier water edge', solid: true, tag: 'water', shape: { kind: 'aabb', minX: 1.96, maxX: 7.65, minZ: 19.2, maxZ: 19.85, minY: 0, maxY: 1.5 } },
  ];
}

export interface VillagerRouteSpot {
  x: number;
  z: number;
  yaw: number;
  shirt: string;
  skin: string;
  hat: boolean;
  pants: string;
  scale?: number;
  /** Index into MAIN_VILLAGE_PATHS when this NPC walks community paths */
  pathIndex?: number;
  /** Starting position along route [0..1] */
  startT?: number;
  /** Lateral offset from path centerline in meters */
  lateral?: number;
  speed?: number;
  /** Minimum active tier: 0 = always few, 1 = daytime, 2 = near-visit crowd */
  activityTier: 0 | 1 | 2;
}

export const VILLAGE_COMMUNITY_VILLAGERS: VillagerRouteSpot[] = [
  { x: 0, z: 24.4, yaw: 0, shirt: '#4d7c42', skin: '#c68d5e', hat: true, pants: '#3a4a54', pathIndex: 0, startT: 0.08, lateral: -0.35, speed: 0.92, activityTier: 0 },
  { x: 0, z: 24.4, yaw: 0, shirt: '#c98a2c', skin: '#d29c6e', hat: false, pants: '#4a3b32', pathIndex: 2, startT: 0.25, lateral: 0.38, speed: 0.85, activityTier: 0 },
  { x: 0, z: 24.4, yaw: 0, shirt: '#3d5a80', skin: '#b97f53', hat: true, pants: '#2e3d4c', pathIndex: 1, startT: 0.12, lateral: -0.32, speed: 1.02, activityTier: 0 },
  { x: 0, z: 24.4, yaw: 0, shirt: '#b85c38', skin: '#c68d5e', hat: false, pants: '#3a4a54', pathIndex: 0, startT: 0.52, lateral: 0.4, speed: 0.78, activityTier: 0 },

  // Daytime walkers (active during normal daytime)
  { x: 0, z: 24.4, yaw: 0, shirt: '#7a4d8b', skin: '#d4a276', hat: true, pants: '#3a4a54', pathIndex: 1, startT: 0.55, lateral: 0.36, speed: 0.88, activityTier: 1 },
  { x: 0, z: 24.4, yaw: 0, shirt: '#2f6f73', skin: '#b97f53', hat: false, pants: '#4a3b32', pathIndex: 2, startT: 0.68, lateral: -0.4, speed: 0.95, activityTier: 1 },
  { x: 0, z: 24.4, yaw: 0, shirt: '#a63c2d', skin: '#c68d5e', hat: true, pants: '#2e3d4c', pathIndex: 0, startT: 0.82, lateral: -0.3, speed: 0.8, activityTier: 1 },
  { x: 0, z: 24.4, yaw: 0, shirt: '#d8b46d', skin: '#d29c6e', hat: false, pants: '#4a3b32', pathIndex: 1, startT: 0.85, lateral: -0.36, speed: 0.9, activityTier: 1 },

  // Extra visit-time crowd (morning visit & afternoon family windows)
  { x: 0, z: 24.4, yaw: 0, shirt: '#e07a5f', skin: '#c68d5e', hat: false, pants: '#3a4a54', scale: 0.86, pathIndex: 2, startT: 0.45, lateral: 0.42, speed: 1.05, activityTier: 2 },
  { x: 0, z: 24.4, yaw: 0, shirt: '#81b29a', skin: '#b97f53', hat: true, pants: '#4a3b32', pathIndex: 0, startT: 0.32, lateral: 0.42, speed: 0.96, activityTier: 2 },
  { x: 0, z: 24.4, yaw: 0, shirt: '#f2cc8f', skin: '#d4a276', hat: false, pants: '#3a4a54', scale: 0.82, pathIndex: 1, startT: 0.35, lateral: 0.38, speed: 1.12, activityTier: 2 },
  { x: 0, z: 24.4, yaw: 0, shirt: '#5f797b', skin: '#c68d5e', hat: true, pants: '#2e3d4c', pathIndex: 1, startT: 0.72, lateral: -0.4, speed: 0.84, activityTier: 2 },
];

/**
 * Villager crowd activity level:
 * - 2: near village visit windows (morning reminder 06:00 through close 08:30, afternoon family run 15:00–19:00)
 * - 1: ordinary daytime (06:00–18:30 outside visit windows)
 * - 0: night / late evening (18:30–06:00)
 */
export function getVillagerActivityLevel(minuteOfDay: number, day: number): 0 | 1 | 2 {
  const m = ((minuteOfDay % 1440) + 1440) % 1440;
  const phase = getVillageVisitPhase(day, m);
  const nearVisit =
    getCurrentVillageRoute(day, m) !== null ||
    phase === 'upcoming' ||
    phase === 'active' ||
    phase === 'closing';
  if (nearVisit) return 2;
  if (m >= 360 && m < 1110) return 1;
  return 0;
}

/** Whether a community path-walker (indexed among community walkers) is active at a crowd level. */
export function isCommunityVillagerActive(
  tier: 0 | 1 | 2,
  crowdLevel: 0 | 1 | 2,
  communityIndex: number
): boolean {
  if (crowdLevel >= 2) return true;
  if (tier === 2) return false;
  if (crowdLevel === 1) return true;
  return tier === 0 && communityIndex % 2 === 0;
}
