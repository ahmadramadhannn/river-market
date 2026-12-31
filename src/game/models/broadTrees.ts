import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { WorldCollider } from '../../../shared/collision';
import { freezeStaticObject } from '../baking';

/**
 * Procedural low-poly broad trees built with deterministic fractal branching (strictly <= 3 levels).
 * Each design is merged into a single vertex-colored BufferGeometry, then instanced per spatial zone
 * so Three.js frustum culling operates at zone granularity with minimal draw calls.
 * Only tree trunks receive colliders — canopies never block movement or camera.
 */

export type BroadTreeDesignId = 'banyan_wide' | 'mango_round' | 'tamarind_tier';

export type BroadTreeZoneId = 'near_west' | 'near_east' | 'far_west' | 'far_east' | 'far_inland';

export const BROAD_TREE_MAX_BRANCH_LEVELS = 3;
export const BROAD_TREE_BASE_SEED = 20260401;

export interface BroadTreeDesignConfig {
  id: BroadTreeDesignId;
  label: string;
  seed: number;
  trunkRadiusBottom: number;
  trunkRadiusTop: number;
  trunkHeight: number;
  trunkRadialSegments: number;
  primaryBranchCount: number;
  secondaryBranchMin: number;
  secondaryBranchMax: number;
  primaryLengthRatio: number;
  secondaryLengthRatio: number;
  primarySpreadMin: number;
  primarySpreadMax: number;
  secondarySpreadMin: number;
  secondarySpreadMax: number;
  canopyRadiusMin: number;
  canopyRadiusMax: number;
  canopySquashY: number;
  barkColors: readonly [number, number];
  leafPalette: readonly number[];
  colliderRadiusScale: number;
}

export const BROAD_TREE_DESIGNS: readonly BroadTreeDesignConfig[] = [
  {
    id: 'banyan_wide',
    label: 'Broad banyan rain tree',
    seed: BROAD_TREE_BASE_SEED,
    trunkRadiusBottom: 0.46,
    trunkRadiusTop: 0.27,
    trunkHeight: 3.1,
    trunkRadialSegments: 6,
    primaryBranchCount: 4,
    secondaryBranchMin: 2,
    secondaryBranchMax: 3,
    primaryLengthRatio: 0.88,
    secondaryLengthRatio: 0.62,
    primarySpreadMin: 0.58,
    primarySpreadMax: 0.86,
    secondarySpreadMin: 0.46,
    secondarySpreadMax: 0.76,
    canopyRadiusMin: 1.28,
    canopyRadiusMax: 1.68,
    canopySquashY: 0.58,
    barkColors: [0x5c422c, 0x6f5136],
    leafPalette: [0x2f6b2f, 0x3b7d34, 0x4b8f3c, 0x5da045],
    colliderRadiusScale: 0.92,
  },
  {
    id: 'mango_round',
    label: 'Rounded kampung mango tree',
    seed: BROAD_TREE_BASE_SEED + 1,
    trunkRadiusBottom: 0.38,
    trunkRadiusTop: 0.22,
    trunkHeight: 3.25,
    trunkRadialSegments: 6,
    primaryBranchCount: 4,
    secondaryBranchMin: 2,
    secondaryBranchMax: 2,
    primaryLengthRatio: 0.76,
    secondaryLengthRatio: 0.58,
    primarySpreadMin: 0.42,
    primarySpreadMax: 0.66,
    secondarySpreadMin: 0.38,
    secondarySpreadMax: 0.62,
    canopyRadiusMin: 1.18,
    canopyRadiusMax: 1.54,
    canopySquashY: 0.78,
    barkColors: [0x634832, 0x76573b],
    leafPalette: [0x367231, 0x448537, 0x589b3f, 0x6cb04a],
    colliderRadiusScale: 0.92,
  },
  {
    id: 'tamarind_tier',
    label: 'Tiered riverside tamarind tree',
    seed: BROAD_TREE_BASE_SEED + 2,
    trunkRadiusBottom: 0.34,
    trunkRadiusTop: 0.19,
    trunkHeight: 3.9,
    trunkRadialSegments: 5,
    primaryBranchCount: 3,
    secondaryBranchMin: 2,
    secondaryBranchMax: 3,
    primaryLengthRatio: 0.7,
    secondaryLengthRatio: 0.56,
    primarySpreadMin: 0.5,
    primarySpreadMax: 0.76,
    secondarySpreadMin: 0.44,
    secondarySpreadMax: 0.72,
    canopyRadiusMin: 1.12,
    canopyRadiusMax: 1.48,
    canopySquashY: 0.52,
    barkColors: [0x594230, 0x6c523c],
    leafPalette: [0x3e7430, 0x4f8636, 0x63983e, 0x77aa4b],
    colliderRadiusScale: 0.92,
  },
];

export const BROAD_TREE_DESIGN_MAP: Record<BroadTreeDesignId, BroadTreeDesignConfig> = {
  banyan_wide: BROAD_TREE_DESIGNS[0],
  mango_round: BROAD_TREE_DESIGNS[1],
  tamarind_tier: BROAD_TREE_DESIGNS[2],
};

export interface BroadTreePlacement {
  id: string;
  design: BroadTreeDesignId;
  zone: BroadTreeZoneId;
  x: number;
  z: number;
  yaw: number;
  scale: number;
}

export interface BroadTreeZoneDef {
  id: BroadTreeZoneId;
  skipReflection: boolean;
  placements: readonly BroadTreePlacement[];
}

/**
 * Curated zone-grouped placements keeping roads, buildings, dock, river, village lanes,
 * gardens, laundry yards, lamps, and existing coconut palms clear.
 */
export const BROAD_TREE_ZONES: readonly BroadTreeZoneDef[] = [
  {
    id: 'near_west',
    skipReflection: false,
    placements: [
      { id: 'broad_tree_nw_1', design: 'banyan_wide', zone: 'near_west', x: -26.2, z: -6.2, yaw: 0.4, scale: 1.08 },
      { id: 'broad_tree_nw_2', design: 'mango_round', zone: 'near_west', x: -19.2, z: -6.8, yaw: 1.9, scale: 0.96 },
      { id: 'broad_tree_nw_3', design: 'tamarind_tier', zone: 'near_west', x: -22.8, z: -9.2, yaw: 3.1, scale: 1.05 },
      { id: 'broad_tree_nw_4', design: 'mango_round', zone: 'near_west', x: -14.8, z: -8.2, yaw: 4.5, scale: 0.9 },
    ],
  },
  {
    id: 'near_east',
    skipReflection: false,
    placements: [
      { id: 'broad_tree_ne_1', design: 'banyan_wide', zone: 'near_east', x: 25.8, z: -6.4, yaw: 1.1, scale: 1.1 },
      { id: 'broad_tree_ne_2', design: 'tamarind_tier', zone: 'near_east', x: 30.8, z: -8.8, yaw: 2.7, scale: 1.06 },
      { id: 'broad_tree_ne_3', design: 'mango_round', zone: 'near_east', x: 34.4, z: -5.6, yaw: 4.2, scale: 0.98 },
      { id: 'broad_tree_ne_4', design: 'mango_round', zone: 'near_east', x: 35.6, z: -9.2, yaw: 0.8, scale: 0.92 },
    ],
  },
  {
    id: 'far_west',
    skipReflection: false,
    placements: [
      { id: 'broad_tree_fw_1', design: 'banyan_wide', zone: 'far_west', x: -34.6, z: 28.4, yaw: 0.9, scale: 1.12 },
      { id: 'broad_tree_fw_2', design: 'tamarind_tier', zone: 'far_west', x: -33.2, z: 34.8, yaw: 2.2, scale: 1.05 },
      { id: 'broad_tree_fw_3', design: 'mango_round', zone: 'far_west', x: -34.8, z: 41.2, yaw: 3.8, scale: 1.02 },
      { id: 'broad_tree_fw_4', design: 'mango_round', zone: 'far_west', x: -27.4, z: 44.4, yaw: 5.1, scale: 0.9 },
    ],
  },
  {
    id: 'far_east',
    skipReflection: false,
    placements: [
      { id: 'broad_tree_fe_1', design: 'mango_round', zone: 'far_east', x: 34.2, z: 28.2, yaw: 1.4, scale: 1.02 },
      { id: 'broad_tree_fe_2', design: 'banyan_wide', zone: 'far_east', x: 33.2, z: 34.6, yaw: 2.9, scale: 1.14 },
      { id: 'broad_tree_fe_3', design: 'tamarind_tier', zone: 'far_east', x: 35.2, z: 41.6, yaw: 4.4, scale: 1.06 },
      { id: 'broad_tree_fe_4', design: 'mango_round', zone: 'far_east', x: 27.4, z: 44.4, yaw: 0.5, scale: 0.9 },
    ],
  },
  {
    id: 'far_inland',
    skipReflection: true,
    placements: [
      { id: 'broad_tree_fi_1', design: 'banyan_wide', zone: 'far_inland', x: -21.5, z: 50.8, yaw: 0.6, scale: 1.34 },
      { id: 'broad_tree_fi_2', design: 'tamarind_tier', zone: 'far_inland', x: -13.0, z: 52.6, yaw: 2.1, scale: 1.28 },
      { id: 'broad_tree_fi_3', design: 'mango_round', zone: 'far_inland', x: -5.5, z: 50.4, yaw: 3.4, scale: 1.24 },
      { id: 'broad_tree_fi_4', design: 'banyan_wide', zone: 'far_inland', x: 4.8, z: 51.8, yaw: 4.9, scale: 1.36 },
      { id: 'broad_tree_fi_5', design: 'mango_round', zone: 'far_inland', x: 13.2, z: 50.6, yaw: 1.3, scale: 1.26 },
      { id: 'broad_tree_fi_6', design: 'tamarind_tier', zone: 'far_inland', x: 21.8, z: 52.2, yaw: 2.8, scale: 1.3 },
    ],
  },
];

export const ALL_BROAD_TREE_PLACEMENTS: readonly BroadTreePlacement[] = BROAD_TREE_ZONES.flatMap(
  (z) => z.placements
);

/** Deterministic seeded PRNG (mulberry32). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface BranchSegmentSpec {
  level: 0 | 1 | 2;
  start: [number, number, number];
  end: [number, number, number];
  radiusBottom: number;
  radiusTop: number;
  radialSegments: number;
  colorHex: number;
}

export interface CanopyClusterSpec {
  level: 1 | 2;
  center: [number, number, number];
  radius: number;
  squashY: number;
  scaleX: number;
  scaleZ: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  colorHex: number;
}

export interface FractalBroadTreeSpec {
  designId: BroadTreeDesignId;
  seed: number;
  maxBranchLevelCount: number;
  trunkRadiusBottom: number;
  trunkHeight: number;
  branches: BranchSegmentSpec[];
  clusters: CanopyClusterSpec[];
}

function normalize3(x: number, y: number, z: number): [number, number, number] {
  const len = Math.hypot(x, y, z) || 1;
  return [x / len, y / len, z / len];
}

function buildBranchBasis(dir: readonly [number, number, number]): {
  u: [number, number, number];
  v: [number, number, number];
} {
  const [dx, dy, dz] = dir;
  const ref: [number, number, number] = Math.abs(dy) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  // u = normalize(dir x ref)
  const ux = dy * ref[2] - dz * ref[1];
  const uy = dz * ref[0] - dx * ref[2];
  const uz = dx * ref[1] - dy * ref[0];
  const u = normalize3(ux, uy, uz);
  // v = dir x u
  const v: [number, number, number] = [
    dy * u[2] - dz * u[1],
    dz * u[0] - dx * u[2],
    dx * u[1] - dy * u[0],
  ];
  return { u, v };
}

function offsetDir(
  parentDir: readonly [number, number, number],
  tiltAngle: number,
  azimuth: number
): [number, number, number] {
  const { u, v } = buildBranchBasis(parentDir);
  const sinT = Math.sin(tiltAngle);
  const cosT = Math.cos(tiltAngle);
  const cosA = Math.cos(azimuth);
  const sinA = Math.sin(azimuth);
  return normalize3(
    parentDir[0] * cosT + (u[0] * cosA + v[0] * sinA) * sinT,
    parentDir[1] * cosT + (u[1] * cosA + v[1] * sinA) * sinT,
    parentDir[2] * cosT + (u[2] * cosA + v[2] * sinA) * sinT
  );
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Pure deterministic fractal branching tree generator (no THREE runtime objects).
 * Strictly generates at most BROAD_TREE_MAX_BRANCH_LEVELS (3) levels:
 *   level 0: main trunk
 *   level 1: primary limbs
 *   level 2: secondary twigs terminating in low-poly leaf canopy clusters
 */
export function buildFractalBroadTreeSpec(config: BroadTreeDesignConfig): FractalBroadTreeSpec {
  const rand = mulberry32(config.seed);
  const branches: BranchSegmentSpec[] = [];
  const clusters: CanopyClusterSpec[] = [];

  const pickLeaf = (heightBias: number): number => {
    const idx = Math.max(
      0,
      Math.min(config.leafPalette.length - 1, Math.floor((heightBias * 0.65 + rand() * 0.55) * config.leafPalette.length))
    );
    return config.leafPalette[idx];
  };

  // Level 0: main trunk with subtle natural lean
  const leanX = (rand() - 0.5) * 0.14;
  const leanZ = (rand() - 0.5) * 0.14;
  const trunkDir = normalize3(leanX, 1, leanZ);
  const trunkStart: [number, number, number] = [0, 0, 0];
  const trunkEnd: [number, number, number] = [
    trunkDir[0] * config.trunkHeight,
    trunkDir[1] * config.trunkHeight,
    trunkDir[2] * config.trunkHeight,
  ];
  branches.push({
    level: 0,
    start: trunkStart,
    end: trunkEnd,
    radiusBottom: config.trunkRadiusBottom,
    radiusTop: config.trunkRadiusTop,
    radialSegments: config.trunkRadialSegments,
    colorHex: config.barkColors[0],
  });

  // Level 1: primary limbs radiating outward/upward
  const baseAzimuth = rand() * Math.PI * 2;
  const primaryLenBase = config.trunkHeight * config.primaryLengthRatio;

  for (let i = 0; i < config.primaryBranchCount; i++) {
    const attachT = lerp(0.76, 0.98, i / Math.max(1, config.primaryBranchCount - 1));
    const start: [number, number, number] = [
      trunkEnd[0] * attachT,
      trunkEnd[1] * attachT,
      trunkEnd[2] * attachT,
    ];
    const az = baseAzimuth + (i / config.primaryBranchCount) * Math.PI * 2 + (rand() - 0.5) * 0.48;
    const spread = lerp(config.primarySpreadMin, config.primarySpreadMax, rand());
    const pDir = offsetDir(trunkDir, spread, az);
    // Keep limbs rising gently upward
    const pDirUp = normalize3(pDir[0], Math.max(0.42, pDir[1]), pDir[2]);
    const pLen = primaryLenBase * lerp(0.84, 1.16, rand());
    const end: [number, number, number] = [
      start[0] + pDirUp[0] * pLen,
      start[1] + pDirUp[1] * pLen,
      start[2] + pDirUp[2] * pLen,
    ];
    const pRadBottom = config.trunkRadiusTop * lerp(0.72, 0.88, rand());
    const pRadTop = pRadBottom * 0.56;

    branches.push({
      level: 1,
      start,
      end,
      radiusBottom: pRadBottom,
      radiusTop: pRadTop,
      radialSegments: 5,
      colorHex: config.barkColors[i % 2],
    });

    // Level 2: secondary twigs branching off each primary limb (no level 3+!)
    const secCount =
      config.secondaryBranchMin +
      Math.floor(rand() * (config.secondaryBranchMax - config.secondaryBranchMin + 1));
    const secBaseAz = rand() * Math.PI * 2;

    for (let j = 0; j < secCount; j++) {
      const sAttach = lerp(0.68, 0.97, j / Math.max(1, secCount - 1));
      const sStart: [number, number, number] = [
        lerp(start[0], end[0], sAttach),
        lerp(start[1], end[1], sAttach),
        lerp(start[2], end[2], sAttach),
      ];
      const sAz = secBaseAz + (j / secCount) * Math.PI * 2 + (rand() - 0.5) * 0.6;
      const sSpread = lerp(config.secondarySpreadMin, config.secondarySpreadMax, rand());
      const sDirRaw = offsetDir(pDirUp, sSpread, sAz);
      const sDir = normalize3(sDirRaw[0], Math.max(0.32, sDirRaw[1]), sDirRaw[2]);
      const sLen = pLen * config.secondaryLengthRatio * lerp(0.8, 1.18, rand());
      const sEnd: [number, number, number] = [
        sStart[0] + sDir[0] * sLen,
        sStart[1] + sDir[1] * sLen,
        sStart[2] + sDir[2] * sLen,
      ];

      branches.push({
        level: 2,
        start: sStart,
        end: sEnd,
        radiusBottom: pRadTop * 0.85,
        radiusTop: pRadTop * 0.36,
        radialSegments: 4,
        colorHex: config.barkColors[1],
      });

      const radius = lerp(config.canopyRadiusMin, config.canopyRadiusMax, rand());
      clusters.push({
        level: 2,
        center: [sEnd[0], sEnd[1] + radius * config.canopySquashY * 0.28, sEnd[2]],
        radius,
        squashY: config.canopySquashY * lerp(0.88, 1.12, rand()),
        scaleX: lerp(0.92, 1.16, rand()),
        scaleZ: lerp(0.92, 1.16, rand()),
        rotX: (rand() - 0.5) * 0.36,
        rotY: rand() * Math.PI * 2,
        rotZ: (rand() - 0.5) * 0.36,
        colorHex: pickLeaf(0.45 + (sEnd[1] - config.trunkHeight) * 0.14),
      });
    }

    // Small mid-crown canopy tuft perched on the primary limb fork to avoid hollow center
    if (config.id === 'mango_round' || i % 2 === 0) {
      const midRad = lerp(config.canopyRadiusMin, config.canopyRadiusMax, rand()) * 0.88;
      clusters.push({
        level: 1,
        center: [end[0], end[1] + midRad * config.canopySquashY * 0.42, end[2]],
        radius: midRad,
        squashY: config.canopySquashY * 1.05,
        scaleX: lerp(0.95, 1.12, rand()),
        scaleZ: lerp(0.95, 1.12, rand()),
        rotX: (rand() - 0.5) * 0.28,
        rotY: rand() * Math.PI * 2,
        rotZ: (rand() - 0.5) * 0.28,
        colorHex: pickLeaf(0.75),
      });
    }
  }

  // Track exact branch level count (must stay <= BROAD_TREE_MAX_BRANCH_LEVELS)
  const seenLevels = new Set(branches.map((b) => b.level));

  return {
    designId: config.id,
    seed: config.seed,
    maxBranchLevelCount: seenLevels.size,
    trunkRadiusBottom: config.trunkRadiusBottom,
    trunkHeight: config.trunkHeight,
    branches,
    clusters,
  };
}

/**
 * Pure trunk-only collider builder (never generates canopy colliders).
 */
export function buildBroadTreeTrunkColliders(
  placements: readonly BroadTreePlacement[] = ALL_BROAD_TREE_PLACEMENTS
): WorldCollider[] {
  return placements.map((p) => {
    const cfg = BROAD_TREE_DESIGN_MAP[p.design];
    return {
      id: p.id,
      label: cfg.label,
      solid: true,
      tag: 'prop',
      shape: {
        kind: 'circle',
        cx: p.x,
        cz: p.z,
        radius: Number((cfg.trunkRadiusBottom * p.scale * cfg.colliderRadiusScale).toFixed(3)),
        minY: 0,
        maxY: Number((cfg.trunkHeight * p.scale).toFixed(2)),
      },
    };
  });
}

function paintGeometryVertexColors(
  rawGeo: THREE.BufferGeometry,
  baseHex: number,
  shadeFn?: (y: number) => number
): THREE.BufferGeometry {
  const geo = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo.clone();
  // Remove UV so every merged sub-geometry has the exact same attribute set: position, normal, color
  if (geo.getAttribute('uv')) geo.deleteAttribute('uv');
  geo.computeVertexNormals();

  const pos = geo.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);
  const baseColor = new THREE.Color(baseHex);
  const tmpColor = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const shade = shadeFn ? shadeFn(pos.getY(i)) : 1;
    tmpColor.copy(baseColor).multiplyScalar(shade);
    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  rawGeo.dispose();
  return geo;
}

const _up = new THREE.Vector3(0, 1, 0);

/**
 * Build one merged non-indexed BufferGeometry (position, normal, color) for a broad tree design.
 */
export function buildMergedBroadTreeGeometry(config: BroadTreeDesignConfig): {
  spec: FractalBroadTreeSpec;
  geometry: THREE.BufferGeometry;
  triangleCount: number;
} {
  const spec = buildFractalBroadTreeSpec(config);
  const parts: THREE.BufferGeometry[] = [];

  for (const b of spec.branches) {
    const start = new THREE.Vector3(...b.start);
    const end = new THREE.Vector3(...b.end);
    const delta = end.clone().sub(start);
    const len = delta.length();
    if (len < 0.01) continue;

    // Slight base overlap into parent limb prevents visual cracks
    const overlap = b.level === 0 ? 0.04 : 0.06;
    const rawCyl = new THREE.CylinderGeometry(
      b.radiusTop,
      b.radiusBottom,
      len + overlap,
      b.radialSegments,
      1,
      false
    );
    const quat = new THREE.Quaternion().setFromUnitVectors(_up, delta.normalize());
    const mid = start.clone().lerp(end, 0.5);
    const mat4 = new THREE.Matrix4().compose(mid, quat, new THREE.Vector3(1, 1, 1));
    rawCyl.applyMatrix4(mat4);

    // Subtle grounded AO darkening right at root flare of level-0 trunk
    const isRoot = b.level === 0;
    parts.push(
      paintGeometryVertexColors(rawCyl, b.colorHex, (y) => {
        if (!isRoot) return 0.94 + Math.min(0.1, Math.max(0, y * 0.02));
        return Math.min(1.02, 0.72 + Math.max(0, y) * 0.14);
      })
    );
  }

  for (const c of spec.clusters) {
    const rawIco = new THREE.IcosahedronGeometry(c.radius, 0);
    const euler = new THREE.Euler(c.rotX, c.rotY, c.rotZ);
    const quat = new THREE.Quaternion().setFromEuler(euler);
    const scale = new THREE.Vector3(c.scaleX, c.squashY, c.scaleZ);
    const pos = new THREE.Vector3(...c.center);
    const mat4 = new THREE.Matrix4().compose(pos, quat, scale);
    rawIco.applyMatrix4(mat4);

    // Sunlit top vs shaded underside per cluster for crisp low-poly volume
    const minY = c.center[1] - c.radius * c.squashY;
    const spanY = Math.max(0.2, c.radius * c.squashY * 2);
    parts.push(
      paintGeometryVertexColors(rawIco, c.colorHex, (y) => {
        const t = Math.max(0, Math.min(1, (y - minY) / spanY));
        return 0.74 + t * 0.34;
      })
    );
  }

  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!merged) {
    throw new Error(`Failed to merge broad tree geometry for design "${config.id}"`);
  }
  merged.computeBoundingBox();
  merged.computeBoundingSphere();

  const triangleCount = Math.floor(merged.getAttribute('position').count / 3);
  return { spec, geometry: merged, triangleCount };
}

export interface BroadTreeDesignStats {
  designId: BroadTreeDesignId;
  seed: number;
  maxBranchLevelCount: number;
  branchCount: number;
  clusterCount: number;
  trianglesPerTree: number;
  instanceCount: number;
}

export interface BroadTreeZoneStats {
  zoneId: BroadTreeZoneId;
  instanceCount: number;
  drawCalls: number;
  triangles: number;
}

export interface BroadTreesBuild {
  group: THREE.Group;
  colliders: WorldCollider[];
  designStats: BroadTreeDesignStats[];
  zoneStats: BroadTreeZoneStats[];
  dispose: () => void;
}

/**
 * Build all 3 merged broad tree designs and instance them grouped by spatial zone.
 * Uses a single shared matte vertex-colored MeshStandardMaterial across all designs & zones.
 */
export function buildInstancedBroadTrees(): BroadTreesBuild {
  const root = new THREE.Group();
  root.name = 'instanced_broad_trees';

  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.9,
    metalness: 0,
    flatShading: true,
  });

  const designGeos = new Map<BroadTreeDesignId, { spec: FractalBroadTreeSpec; geometry: THREE.BufferGeometry; triangleCount: number }>();
  const instanceCountsByDesign = new Map<BroadTreeDesignId, number>();

  for (const cfg of BROAD_TREE_DESIGNS) {
    designGeos.set(cfg.id, buildMergedBroadTreeGeometry(cfg));
    instanceCountsByDesign.set(cfg.id, 0);
  }

  const dummy = new THREE.Object3D();
  dummy.rotation.order = 'YXZ';
  const color = new THREE.Color();
  const zoneStats: BroadTreeZoneStats[] = [];

  for (const zone of BROAD_TREE_ZONES) {
    const zoneGroup = new THREE.Group();
    zoneGroup.name = `broad_trees_zone_${zone.id}`;

    // Bucket placements by design inside this zone so each (zone, design) is 1 frustum-culled InstancedMesh
    const byDesign = new Map<BroadTreeDesignId, BroadTreePlacement[]>();
    for (const p of zone.placements) {
      let arr = byDesign.get(p.design);
      if (!arr) {
        arr = [];
        byDesign.set(p.design, arr);
      }
      arr.push(p);
    }

    let zoneDrawCalls = 0;
    let zoneTriangles = 0;

    for (const [designId, placements] of byDesign.entries()) {
      const built = designGeos.get(designId)!;
      const im = new THREE.InstancedMesh(built.geometry, material, placements.length);
      im.name = `broad_trees_${zone.id}_${designId}`;
      im.userData.skipReflection = zone.skipReflection;

      placements.forEach((p, idx) => {
        dummy.position.set(p.x, 0, p.z);
        dummy.rotation.set(0, p.yaw, 0);
        dummy.scale.setScalar(p.scale);
        dummy.updateMatrix();
        im.setMatrixAt(idx, dummy.matrix);

        // Subtle per-instance warmth/coolness variation so repeats look organic
        const tint = 0.92 + ((idx * 17 + p.id.length * 7) % 15) * 0.012;
        color.setRGB(tint, Math.min(1.06, tint * 1.01), tint * 0.97);
        im.setColorAt(idx, color);
      });

      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.computeBoundingBox();
      im.computeBoundingSphere();
      freezeStaticObject(im);
      zoneGroup.add(im);

      zoneDrawCalls += 1;
      zoneTriangles += built.triangleCount * placements.length;
      instanceCountsByDesign.set(designId, (instanceCountsByDesign.get(designId) ?? 0) + placements.length);
    }

    freezeStaticObject(zoneGroup);
    root.add(zoneGroup);

    zoneStats.push({
      zoneId: zone.id,
      instanceCount: zone.placements.length,
      drawCalls: zoneDrawCalls,
      triangles: zoneTriangles,
    });
  }

  freezeStaticObject(root);

  const designStats: BroadTreeDesignStats[] = BROAD_TREE_DESIGNS.map((cfg) => {
    const built = designGeos.get(cfg.id)!;
    return {
      designId: cfg.id,
      seed: cfg.seed,
      maxBranchLevelCount: built.spec.maxBranchLevelCount,
      branchCount: built.spec.branches.length,
      clusterCount: built.spec.clusters.length,
      trianglesPerTree: built.triangleCount,
      instanceCount: instanceCountsByDesign.get(cfg.id) ?? 0,
    };
  });

  const colliders = buildBroadTreeTrunkColliders(ALL_BROAD_TREE_PLACEMENTS);

  return {
    group: root,
    colliders,
    designStats,
    zoneStats,
    dispose: () => {
      for (const built of designGeos.values()) {
        built.geometry.dispose();
      }
      material.dispose();
    },
  };
}
