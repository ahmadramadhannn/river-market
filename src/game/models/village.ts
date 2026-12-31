import * as THREE from 'three';
import type { WorldCollider } from '../../../shared/collision';
import type { InstancedBoxSpec } from '../baking';
import { buildMergedStaticGroup, createBox, type StaticPartSpec } from '../geometryMerge';
import { buildCustomerBoatLod } from './customerBoat';
import {
  buildInteriorWindowsMesh,
  computeInteriorWindowMatrix,
  type InteriorWindowSpec,
} from '../interiorMapping';
import { createSignTexture, type MaterialPalette } from '../textures';
import {
  HOUSE_DESIGN_DIMS,
  VILLAGE_ALL_PATHS,
  VILLAGE_COMMUNITY_VILLAGERS,
  VILLAGE_GARDEN_BEDS,
  VILLAGE_HOUSES,
  VILLAGE_LAMP_SITES,
  VILLAGE_LAUNDRY_YARDS,
  VILLAGE_PLAZA_RECT,
  VILLAGE_POIS,
  VILLAGE_WALK_BOUNDS,
  getHouseFootprintAabbs,
  getVillageStaticPoiColliders,
  getVillageWaterEdgeColliders,
  type VillagerRouteSpot,
  type VillageHousePlacement,
} from './villagePlan';

export interface VillageBuild {
  group: THREE.Group;
  staticZoneNames: string[];
  /** Small-detail baked zones hidden at distance by worldLayout.updateLod. */
  detailZoneNames: string[];
  /** Cloth parts built into dedicated wind-shader zone meshes (1 draw call per zone). */
  laundryZoneParts: Array<{ zoneName: string; parts: StaticPartSpec[] }>;
  /** Single instanced garden-crop mesh (also distance-culled in updateLod). */
  cropMesh: THREE.InstancedMesh | null;
  postBoxes: InstancedBoxSpec[];
  colliders: WorldCollider[];
  villageStopColliders: WorldCollider[];
  villagerSpots: VillagerRouteSpot[];
  setNightGlow: (glow: number) => void;
  dispose: () => void;
}

const GROUND_Y = VILLAGE_WALK_BOUNDS.y;

function addStiltHouse(
  parts: StaticPartSpec[],
  interiorWindows: InteriorWindowSpec[],
  postBoxes: InstancedBoxSpec[],
  prefix: string,
  cx: number,
  cz: number,
  w: number,
  d: number,
  h: number,
  wallMat: THREE.Material,
  roofMat: THREE.Material,
  awningMat: THREE.Material,
  mat: MaterialPalette,
  faceNorth: boolean // true = opposite bank facing river (-Z), false = near bank facing river (+Z)
): void {
  const dir = faceNorth ? -1 : 1;
  const stiltH = 0.85;
  const deckY = stiltH;
  const wallY = deckY + h * 0.5;
  const roofY = deckY + h + 0.35;

  for (const sx of [-w * 0.42, w * 0.42]) {
    for (const sz of [-d * 0.42, d * 0.42]) {
      postBoxes.push({
        x: cx + sx,
        y: (stiltH - 0.5) * 0.5,
        z: cz + sz,
        w: 0.24,
        h: stiltH + 0.7,
        d: 0.24,
      });
    }
  }
  parts.push({
    name: `${prefix}_deck`,
    geometry: createBox(w + 0.6, 0.14, d + 1.15),
    material: mat.teakMid,
    position: [cx, deckY, cz + dir * 0.38],
  });
  parts.push({
    name: `${prefix}_walls`,
    geometry: createBox(w, h, d),
    material: wallMat,
    position: [cx, wallY, cz],
  });
  parts.push({
    name: `${prefix}_door`,
    geometry: createBox(0.95, 1.85, 0.08),
    material: mat.teakDark,
    position: [cx - w * 0.15, deckY + 0.96, cz + dir * (d * 0.5 + 0.02)],
  });
  for (const wx of [w * 0.22, -w * 0.36]) {
    parts.push({
      name: `${prefix}_win_frame_${wx}`,
      geometry: createBox(0.98, 0.86, 0.05),
      material: mat.teakDark,
      position: [cx + wx, deckY + 1.38, cz + dir * (d * 0.5 + 0.008)],
    });
    interiorWindows.push({
      id: `${prefix}_win_${wx}`,
      matrix: computeInteriorWindowMatrix(
        null,
        cx + wx,
        deckY + 1.38,
        cz + dir * (d * 0.5 + 0.042),
        dir === 1 ? 0 : Math.PI,
        0.84,
        0.72
      ),
      width: 0.84,
      height: 0.72,
    });
  }
  parts.push({
    name: `${prefix}_awning`,
    geometry: createBox(w + 0.4, 0.1, 1.25),
    material: awningMat,
    position: [cx, deckY + h - 0.22, cz + dir * (d * 0.5 + 0.48)],
    rotation: [dir * 0.24, 0, 0],
  });
  parts.push({
    name: `${prefix}_roof_n`,
    geometry: createBox(w + 1.0, 0.14, d * 0.68),
    material: roofMat,
    position: [cx, roofY + 0.28, cz - d * 0.28],
    rotation: [-0.34, 0, 0],
  });
  parts.push({
    name: `${prefix}_roof_s`,
    geometry: createBox(w + 1.0, 0.14, d * 0.68),
    material: roofMat,
    position: [cx, roofY + 0.28, cz + d * 0.28],
    rotation: [0.34, 0, 0],
  });
  parts.push({
    name: `${prefix}_ridge`,
    geometry: createBox(w + 1.05, 0.16, 0.24),
    material: mat.teakDark,
    position: [cx, roofY + 0.76, cz],
  });
}

function createStiltHouseCollider(
  id: string,
  label: string,
  cx: number,
  cz: number,
  w: number,
  d: number,
  h: number,
  faceNorth: boolean
): WorldCollider {
  const dir = faceNorth ? -1 : 1;
  const halfW = w * 0.5 + 0.22;
  const frontZ = cz + dir * (d * 0.5 + 0.65);
  const backZ = cz - dir * (d * 0.5 + 0.14);
  return {
    id,
    label,
    solid: true,
    tag: 'wall',
    shape: {
      kind: 'aabb',
      minX: cx - halfW,
      maxX: cx + halfW,
      minZ: Math.min(frontZ, backZ),
      maxZ: Math.max(frontZ, backZ),
      minY: 0,
      maxY: 0.85 + h + 1.2,
    },
  };
}

function addLampPost(
  parts: StaticPartSpec[],
  postBoxes: InstancedBoxSpec[],
  prefix: string,
  x: number,
  z: number,
  mat: MaterialPalette
): void {
  postBoxes.push(
    { x, y: GROUND_Y + 1.38, z, w: 0.12, h: 2.75, d: 0.12 },
    { x: x + 0.22, y: GROUND_Y + 2.68, z, w: 0.5, h: 0.1, d: 0.1 }
  );
  parts.push({
    name: `${prefix}_bulb`,
    geometry: createBox(0.28, 0.34, 0.28),
    material: mat.lanternGlow,
    position: [x + 0.4, GROUND_Y + 2.45, z],
  });
}

/** Builds a flat non-overlapping dirt ribbon along a polyline at ground level + offset. */
function buildPathRibbonGeometry(
  points: ReadonlyArray<readonly [number, number]>,
  width: number,
  y: number
): THREE.BufferGeometry {
  const half = width * 0.5;
  const normals: Array<[number, number]> = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[Math.max(0, i - 1)];
    const b = points[Math.min(points.length - 1, i + 1)];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz) || 1;
    normals.push([-dz / len, dx / len]);
  }
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let vDist = 0;
  for (let i = 0; i < points.length; i++) {
    if (i > 0) {
      vDist += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    }
    const [px, pz] = points[i];
    const [nx, nz] = normals[i];
    positions.push(px + nx * half, y, pz + nz * half, px - nx * half, y, pz - nz * half);
    uvs.push(0, vDist * 0.35, 1, vDist * 0.35);
    if (i < points.length - 1) {
      const base = i * 2;
      indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

const KAMPUNG_ZONE_FOR_HOUSE: Record<string, string> = {
  kh_w1: 'village_kampung_r1_w',
  kh_w2: 'village_kampung_r1_w',
  kh_w3: 'village_kampung_r1_w',
  kh_e1: 'village_kampung_r1_e',
  kh_e2: 'village_kampung_r1_e',
  kh_e3: 'village_kampung_r1_e',
  kh_w4: 'village_kampung_r2_w',
  kh_w5: 'village_kampung_r2_w',
  kh_w6: 'village_kampung_r2_w',
  kh_e4: 'village_kampung_r2_e',
  kh_e5: 'village_kampung_r2_e',
  kh_w7: 'village_kampung_r3_w',
  kh_w8: 'village_kampung_r3_w',
  kh_w9: 'village_kampung_r3_w',
  kh_e6: 'village_kampung_r3_e',
  kh_e7: 'village_kampung_r3_e',
};

interface LocalPartOpts {
  rx?: number;
  ry?: number;
  rz?: number;
}

/** Pushes a box authored in local house coordinates into a static zone with exact world matrix. */
function pushLocalBox(
  parts: StaticPartSpec[],
  name: string,
  w: number,
  h: number,
  d: number,
  material: THREE.Material,
  base: THREE.Matrix4,
  lx: number,
  ly: number,
  lz: number,
  opts: LocalPartOpts = {}
): void {
  const local = new THREE.Matrix4().compose(
    new THREE.Vector3(lx, ly, lz),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(opts.rx ?? 0, opts.ry ?? 0, opts.rz ?? 0, 'XYZ')),
    new THREE.Vector3(1, 1, 1)
  );
  const world = new THREE.Matrix4().multiplyMatrices(base, local);
  parts.push({ name, geometry: createBox(w, h, d), material, matrix: world });
}

function localToWorldPos(base: THREE.Matrix4, lx: number, ly: number, lz: number): [number, number, number] {
  const v = new THREE.Vector3(lx, ly, lz).applyMatrix4(base);
  return [v.x, v.y, v.z];
}

function pushLocalPost(
  postBoxes: InstancedBoxSpec[],
  base: THREE.Matrix4,
  lx: number,
  ly: number,
  lz: number,
  w: number,
  h: number,
  d: number
): void {
  const [wx, wy, wz] = localToWorldPos(base, lx, ly, lz);
  postBoxes.push({ x: wx, y: wy, z: wz, w, h, d });
}

function addMappedWindow(
  interiorWindows: InteriorWindowSpec[],
  id: string,
  base: THREE.Matrix4,
  lx: number,
  ly: number,
  lz: number,
  yaw: number,
  width: number,
  height: number,
  styleIndex?: number
): void {
  interiorWindows.push({
    id,
    matrix: computeInteriorWindowMatrix(base, lx, ly, lz, yaw, width, height),
    width,
    height,
    styleIndex,
  });
}

/** Builds one of the three kampung house designs (local +Z = front porch side). */
function addKampungHouse(
  h: VillageHousePlacement,
  parts: StaticPartSpec[],
  interiorWindows: InteriorWindowSpec[],
  postBoxes: InstancedBoxSpec[],
  mat: MaterialPalette,
  wallMat: THREE.Material,
  roofMat: THREE.Material,
  awningMat: THREE.Material
): void {
  const dims = HOUSE_DESIGN_DIMS[h.design];
  const base = new THREE.Matrix4().compose(
    new THREE.Vector3(h.x, GROUND_Y, h.z),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), h.yaw),
    new THREE.Vector3(1, 1, 1)
  );
  const { w, d, stiltH } = h;
  const frontExt = dims.frontExt;
  const prefix = h.id;

  // Veranda deck from back edge of house to outer front porch edge (matches collider AABB)
  const deckZMin = -d * 0.5 - 0.08;
  const deckZMax = d * 0.5 + frontExt;
  const deckDepth = deckZMax - deckZMin;
  const deckCenterZ = (deckZMin + deckZMax) * 0.5;

  if (h.design === 0 || h.design === 2) {
    // Raised timber stilts (instanced in worldPosts)
    for (const sx of [-w * 0.43, 0, w * 0.43]) {
      for (const sz of [-d * 0.44, d * 0.44]) {
        pushLocalPost(postBoxes, base, sx, stiltH * 0.5 - 0.05, sz, 0.2, stiltH + 0.1, 0.2);
      }
    }
    for (const sx of [-w * 0.43, w * 0.43]) {
      pushLocalPost(postBoxes, base, sx, stiltH * 0.5, deckZMax - 0.18, 0.2, stiltH, 0.2);
    }
    pushLocalBox(parts, `${prefix}_deck`, w + 0.2, 0.14, deckDepth, mat.teakMid, base, 0, stiltH - 0.07, deckCenterZ);
    pushLocalBox(parts, `${prefix}_deck_fascia`, w + 0.22, 0.12, 0.06, mat.teakDark, base, 0, stiltH - 0.06, deckZMax - 0.03);
  } else {
    pushLocalBox(parts, `${prefix}_plinth`, w + 0.14, stiltH + 0.04, d + 0.14, mat.concrete, base, 0, stiltH * 0.5 - 0.01, 0);
  }

  // Cabin walls (colored plaster / timber)
  const wallY = stiltH + h.h * 0.5;
  pushLocalBox(parts, `${prefix}_walls`, w, h.h, d, wallMat, base, 0, wallY, 0);
  // Horizontal timber trim band
  pushLocalBox(parts, `${prefix}_trim_band`, w + 0.06, 0.1, d + 0.06, mat.teakDark, base, 0, stiltH + 0.08, 0);
  // Corner posts on cabin corners
  for (const sx of [-w * 0.5 + 0.05, w * 0.5 - 0.05]) {
    pushLocalBox(parts, `${prefix}_corner_${sx}`, 0.12, h.h, 0.12, mat.teakDark, base, sx, wallY, d * 0.5 + 0.01);
  }

  // Front door + shuttered warm windows on front face (+Z)
  const frontZ = d * 0.5;
  pushLocalBox(parts, `${prefix}_door_frame`, 1.05, 1.9, 0.09, mat.teakDark, base, -w * 0.16, stiltH + 0.95, frontZ + 0.02);
  pushLocalBox(parts, `${prefix}_door_panel`, 0.84, 1.78, 0.1, mat.teakMid, base, -w * 0.16, stiltH + 0.91, frontZ + 0.03);
  pushLocalBox(parts, `${prefix}_win_frame_f1`, 0.98, 0.86, 0.05, mat.teakDark, base, w * 0.25, stiltH + 1.38, frontZ + 0.005);
  addMappedWindow(interiorWindows, `${prefix}_win_f1`, base, w * 0.25, stiltH + 1.38, frontZ + 0.042, 0, 0.84, 0.72);
  // Side windows (±X faces)
  for (const side of [-1, 1]) {
    pushLocalBox(parts, `${prefix}_win_frame_s${side}`, 0.05, 0.82, 0.98, mat.teakDark, base, side * (w * 0.5 + 0.01), stiltH + 1.4, 0);
    addMappedWindow(interiorWindows, `${prefix}_win_s${side}`, base, side * (w * 0.5 + 0.047), stiltH + 1.4, 0, side * Math.PI * 0.5, 0.84, 0.68);
  }

  if (h.design === 0) {
    // Steep Indonesian gable roof + wide colored veranda awning + gable slats
    const pitch = 0.56;
    const slopeLen = Math.hypot(d * 0.5 + 0.5, (d * 0.5 + 0.5) * Math.tan(pitch));
    const ridgeY = stiltH + h.h + (d * 0.5 + 0.5) * Math.tan(pitch);
    for (const side of [-1, 1]) {
      pushLocalBox(
        parts,
        `${prefix}_roof_${side}`,
        w + 0.95,
        0.12,
        slopeLen,
        roofMat,
        base,
        0,
        stiltH + h.h + ((ridgeY - (stiltH + h.h)) * 0.5),
        side * (d * 0.25 + 0.14),
        { rx: side * pitch }
      );
    }
    pushLocalBox(parts, `${prefix}_ridge`, w + 1.0, 0.16, 0.22, mat.teakDark, base, 0, ridgeY + 0.02, 0);
    // Stepped timber gable infill triangles
    for (let t = 0; t < 3; t++) {
      const gw = w * (0.78 - t * 0.25);
      pushLocalBox(parts, `${prefix}_gable_${t}`, gw, 0.32, d + 0.02, wallMat, base, 0, stiltH + h.h + 0.16 + t * 0.3, 0);
    }
    // Wide front awning over veranda
    pushLocalBox(
      parts,
      `${prefix}_awning`,
      w + 0.4,
      0.09,
      frontExt + 0.55,
      awningMat,
      base,
      0,
      stiltH + h.h - 0.14,
      frontZ + (frontExt + 0.4) * 0.5,
      { rx: 0.22 }
    );
    // Porch bamboo rails on sides
    for (const side of [-1, 1]) {
      pushLocalBox(parts, `${prefix}_porch_rail_${side}`, 0.08, 0.1, frontExt - 0.1, mat.bamboo, base, side * (w * 0.5 + 0.02), stiltH + 0.5, frontZ + frontExt * 0.5);
      pushLocalPost(postBoxes, base, side * (w * 0.5 + 0.02), stiltH + h.h * 0.5 - 0.08, frontZ + frontExt - 0.08, 0.11, h.h - 0.1, 0.11);
    }
  } else if (h.design === 1) {
    // Grounded family house: hip-like zinc/terra gable + L side wing + mono-pitch porch roof
    const pitch = 0.46;
    const halfSpan = d * 0.5 + 0.45;
    const rise = halfSpan * Math.tan(pitch);
    const slopeLen = Math.hypot(halfSpan, rise);
    for (const side of [-1, 1]) {
      pushLocalBox(parts, `${prefix}_roof_${side}`, w + 0.85, 0.13, slopeLen, roofMat, base, 0, stiltH + h.h + rise * 0.5, side * halfSpan * 0.48, { rx: side * pitch });
    }
    pushLocalBox(parts, `${prefix}_ridge`, w + 0.9, 0.15, 0.22, mat.teakDark, base, 0, stiltH + h.h + rise, 0);
    pushLocalBox(parts, `${prefix}_gable_f`, w * 0.66, 0.55, d * 0.8, wallMat, base, 0, stiltH + h.h + 0.25, 0);
    pushLocalBox(parts, `${prefix}_gable_u`, w * 0.38, 0.45, d * 0.45, wallMat, base, 0, stiltH + h.h + 0.62, 0);

    // Porch roof (frontExt) with posts
    pushLocalBox(parts, `${prefix}_porch_roof`, w * 0.86, 0.1, frontExt + 0.38, awningMat, base, 0, stiltH + h.h - 0.25, frontZ + frontExt * 0.45, { rx: 0.2 });
    for (const sx of [-w * 0.38, w * 0.38]) {
      pushLocalPost(postBoxes, base, sx, (stiltH + h.h - 0.3) * 0.5, frontZ + frontExt - 0.12, 0.12, stiltH + h.h - 0.3, 0.12);
    }

    // L-shaped side wing
    if (dims.sideWing) {
      const wing = dims.sideWing;
      const wy = stiltH + wing.h * 0.5;
      pushLocalBox(parts, `${prefix}_wing_walls`, wing.w, wing.h, wing.d, wallMat, base, wing.offsetX, wy, wing.offsetZ);
      pushLocalBox(parts, `${prefix}_wing_plinth`, wing.w + 0.08, stiltH + 0.04, wing.d + 0.08, mat.concrete, base, wing.offsetX, stiltH * 0.5 - 0.01, wing.offsetZ);
      pushLocalBox(parts, `${prefix}_wing_roof`, wing.w + 0.5, 0.12, wing.d + 0.55, roofMat, base, wing.offsetX + 0.05, stiltH + wing.h + 0.14, wing.offsetZ, { rz: -0.3 });
      pushLocalBox(parts, `${prefix}_wing_win_frame`, 0.05, 0.72, 0.8, mat.teakDark, base, wing.offsetX + wing.w * 0.5 + 0.01, stiltH + 1.3, wing.offsetZ);
      addMappedWindow(interiorWindows, `${prefix}_wing_win`, base, wing.offsetX + wing.w * 0.5 + 0.05, stiltH + 1.3, wing.offsetZ, Math.PI * 0.5, 0.68, 0.6);
    }
  } else {
    // Design 2: two-tier joglo-inspired roof (wide lower veranda tier + steep upper tier + finials)
    const lowerPitch = 0.34;
    const lowerSpan = d * 0.5 + frontExt * 0.85;
    const lowerRise = lowerSpan * Math.tan(lowerPitch);
    const lowerBaseY = stiltH + h.h - 0.15;
    for (const side of [-1, 1]) {
      // Front lower tier extends further over the veranda than back tier
      const spanZ = side === 1 ? lowerSpan : d * 0.5 + 0.55;
      const riseZ = spanZ * Math.tan(lowerPitch);
      const lenZ = Math.hypot(spanZ, riseZ);
      pushLocalBox(
        parts,
        `${prefix}_lower_roof_${side}`,
        w + 1.35,
        0.12,
        lenZ,
        roofMat,
        base,
        0,
        lowerBaseY + riseZ * 0.5,
        side * spanZ * 0.5,
        { rx: side * lowerPitch }
      );
    }
    const upperSpan = d * 0.34;
    const upperPitch = 0.68;
    const upperRise = upperSpan * Math.tan(upperPitch);
    const upperBaseY = lowerBaseY + Math.min(lowerRise, (d * 0.5 + 0.55) * Math.tan(lowerPitch)) + 0.55;
    // Clerestory drum
    pushLocalBox(parts, `${prefix}_clerestory`, w * 0.58, 0.7, d * 0.6, wallMat, base, 0, upperBaseY + 0.2, -0.1);
    for (const side of [-1, 1]) {
      pushLocalBox(parts, `${prefix}_upper_roof_${side}`, w * 0.68 + 0.5, 0.12, Math.hypot(upperSpan, upperRise) + 0.2, roofMat, base, 0, upperBaseY + 0.55 + upperRise * 0.5, -0.1 + side * upperSpan * 0.5, { rx: side * upperPitch });
    }
    pushLocalBox(parts, `${prefix}_ridge_top`, w * 0.68 + 0.6, 0.18, 0.22, mat.teakDark, base, 0, upperBaseY + 0.55 + upperRise, -0.1);
    // Joglo ridge end ornaments (simplified upward tips)
    for (const side of [-1, 1]) {
      pushLocalBox(parts, `${prefix}_finial_${side}`, 0.14, 0.42, 0.14, mat.teakDark, base, side * (w * 0.34 + 0.3), upperBaseY + 0.55 + upperRise + 0.18, -0.1, { rz: -side * 0.3 });
    }
    // Wrap veranda posts + front rail
    for (const sx of [-w * 0.5 - 0.04, w * 0.5 + 0.04]) {
      pushLocalPost(postBoxes, base, sx, (stiltH + lowerBaseY) * 0.5, frontZ + frontExt - 0.1, 0.13, lowerBaseY - stiltH, 0.13);
      pushLocalBox(parts, `${prefix}_rail_${sx}`, 0.07, 0.09, frontExt - 0.1, mat.bamboo, base, sx, stiltH + 0.45, frontZ + frontExt * 0.5);
    }
  }
}

/**
 * Builds the surrounding Indonesian riverside village plus the expanded "Halte Desa Seberang"
 * riverside community: 16 houses across 3 designs along 3 winding lanes + 2 footpath spurs,
 * landing stage, warung bench nook, surau prayer house, well, laundry lines, gardens and playground.
 *
 * Static geometry is grouped into compact spatial zones (1 PBR atlas batch each + 1 shared glow batch)
 * and repeated timber posts / garden crops are instanced. No real-time lights are added.
 */
export function buildRiversideVillage(mat: MaterialPalette): VillageBuild {
  const group = new THREE.Group();
  group.name = 'riverside_village';

  const colliders: WorldCollider[] = [];
  const villageStopColliders: WorldCollider[] = [];
  const postBoxes: InstancedBoxSpec[] = [];
  const ownedMaterials: THREE.Material[] = [];

  const wallMatCache = new Map<string, THREE.MeshStandardMaterial>();
  const flatMatCache = new Map<string, THREE.MeshStandardMaterial>();
  const getWallMat = (hex: string) => {
    let m = wallMatCache.get(hex);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.9, metalness: 0 });
      wallMatCache.set(hex, m);
      ownedMaterials.push(m);
    }
    return m;
  };
  const getFlatMat = (hex: string, roughness = 0.8) => {
    const key = `${hex}_${roughness}`;
    let m = flatMatCache.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color: hex, roughness, metalness: 0.05 });
      flatMatCache.set(key, m);
      ownedMaterials.push(m);
    }
    return m;
  };

  const zoneParts = new Map<string, StaticPartSpec[]>();
  const getZone = (name: string): StaticPartSpec[] => {
    let arr = zoneParts.get(name);
    if (!arr) {
      arr = [];
      zoneParts.set(name, arr);
    }
    return arr;
  };
  // Single shared unlit glow batch for street-lamp bulbs
  const kampungGlowParts = getZone('village_kampung_glow');
  // All village & near-bank house windows rendered in ONE parallax interior-mapping InstancedMesh
  const interiorWindows: InteriorWindowSpec[] = [];

  // ── 1. NEAR BANK VILLAGE HOUSES (West & East of player's lot) ──
  const nearHouses: Array<{
    x: number;
    z: number;
    w: number;
    d: number;
    h: number;
    wall: THREE.Material;
    roof: THREE.Material;
    awning: THREE.Material;
  }> = [
    { x: -18.2, z: -6.4, w: 5.2, d: 4.2, h: 2.55, wall: mat.plasterSage, roof: mat.terracottaRoof, awning: mat.awningAmber },
    { x: -25.4, z: -7.0, w: 4.8, d: 4.0, h: 2.45, wall: mat.plasterWarm, roof: mat.zincRoof, awning: mat.awningGreen },
    { x: 26.8, z: -6.2, w: 5.2, d: 4.2, h: 2.55, wall: mat.plasterBlue, roof: mat.terracottaRoof, awning: mat.awningRed },
    { x: 33.8, z: -6.8, w: 4.8, d: 4.0, h: 2.45, wall: mat.plasterTerracotta, roof: mat.zincRoof, awning: mat.awningAmber },
  ];

  nearHouses.forEach((h, i) => {
    addStiltHouse(
      getZone(`village_near_house_${i}_static`),
      interiorWindows,
      postBoxes,
      `near_house_${i}`,
      h.x,
      h.z,
      h.w,
      h.d,
      h.h,
      h.wall,
      h.roof,
      h.awning,
      mat,
      false
    );
    colliders.push(
      createStiltHouseCollider(`village_house_${i}`, 'Neighbor house', h.x, h.z, h.w, h.d, h.h, false)
    );
  });

  // ── 2. VILLAGE BALAI / PRAYER GAZEBO (West riverside) ──
  const gx = -16.8;
  const gz = -0.9;
  const balaiParts = getZone('village_balai_static');
  balaiParts.push(
    { name: 'balai_floor', geometry: createBox(3.8, 0.28, 3.2), material: mat.teakMid, position: [gx, 0.16, gz] },
    { name: 'balai_roof_n', geometry: createBox(4.5, 0.14, 2.2), material: mat.terracottaRoof, position: [gx, 2.85, gz - 0.85], rotation: [-0.36, 0, 0] },
    { name: 'balai_roof_s', geometry: createBox(4.5, 0.14, 2.2), material: mat.terracottaRoof, position: [gx, 2.85, gz + 0.85], rotation: [0.36, 0, 0] },
    { name: 'balai_lantern', geometry: createBox(0.26, 0.34, 0.26), material: mat.lanternGlow, position: [gx, 2.55, gz] },
    { name: 'balai_bench', geometry: createBox(2.4, 0.12, 0.55), material: mat.bamboo, position: [gx, 0.58, gz - 0.8] }
  );
  postBoxes.push(
    { x: gx - 1.65, y: 1.4, z: gz - 1.35, w: 0.2, h: 2.4, d: 0.2 },
    { x: gx + 1.65, y: 1.4, z: gz - 1.35, w: 0.2, h: 2.4, d: 0.2 },
    { x: gx - 1.65, y: 1.4, z: gz + 1.35, w: 0.2, h: 2.4, d: 0.2 },
    { x: gx + 1.65, y: 1.4, z: gz + 1.35, w: 0.2, h: 2.4, d: 0.2 }
  );
  colliders.push({
    id: 'village_balai',
    label: 'Village balai gazebo',
    solid: true,
    tag: 'prop',
    shape: { kind: 'aabb', minX: gx - 1.9, maxX: gx + 1.9, minZ: gz - 1.6, maxZ: gz + 1.6, minY: 0, maxY: 2.5 },
  });

  // ── 3. ROADSIDE WARUNG KOPI BENCH NOOK (between player house & balai) ──
  const wx = -11.4;
  const wz = -1.3;
  const kopiParts = getZone('village_kopi_static');
  kopiParts.push(
    { name: 'kopi_counter', geometry: createBox(2.2, 0.88, 0.65), material: mat.bamboo, position: [wx, 0.44, wz] },
    { name: 'kopi_awning', geometry: createBox(2.6, 0.1, 1.4), material: mat.awningAmber, position: [wx, 2.2, wz + 0.35], rotation: [0.22, 0, 0] },
    { name: 'kopi_bench', geometry: createBox(1.8, 0.42, 0.42), material: mat.teakMid, position: [wx, 0.21, wz + 0.9] }
  );
  postBoxes.push(
    { x: wx - 1.0, y: 1.1, z: wz, w: 0.14, h: 2.2, d: 0.14 },
    { x: wx + 1.0, y: 1.1, z: wz, w: 0.14, h: 2.2, d: 0.14 }
  );
  colliders.push({
    id: 'village_kopi',
    label: 'Village coffee stall',
    solid: true,
    tag: 'prop',
    shape: { kind: 'aabb', minX: wx - 1.25, maxX: wx + 1.25, minZ: wz - 0.5, maxZ: wz + 1.15, minY: 0, maxY: 2.0 },
  });

  // ── 4. VILLAGE LANE WOODEN FENCES & STREET LAMPS ──
  const westPropsParts = getZone('village_near_west_props_static');
  const eastPropsParts = getZone('village_near_east_props_static');
  for (const fx of [-22, -13.5, 13.8, 22.8, 30.2]) {
    const targetParts = fx < 0 ? westPropsParts : eastPropsParts;
    targetParts.push(
      { name: `fence_rail_1_${fx}`, geometry: createBox(2.9, 0.1, 0.08), material: mat.bamboo, position: [fx, 0.72, -10.3] },
      { name: `fence_rail_2_${fx}`, geometry: createBox(2.9, 0.1, 0.08), material: mat.bamboo, position: [fx, 0.42, -10.3] }
    );
    postBoxes.push(
      { x: fx - 1.4, y: 0.46, z: -10.3, w: 0.14, h: 0.92, d: 0.14 },
      { x: fx + 1.4, y: 0.46, z: -10.3, w: 0.14, h: 0.92, d: 0.14 }
    );
    colliders.push({
      id: `village_fence_${fx}`,
      label: 'Bamboo fence',
      solid: true,
      tag: 'prop',
      shape: { kind: 'aabb', minX: fx - 1.48, maxX: fx + 1.48, minZ: -10.42, maxZ: -10.18, minY: 0, maxY: 1.0 },
    });
  }
  const lamps: Array<[number, number]> = [
    [-14.2, -2.8],
    [-6.6, -1.6],
    [6.6, -1.6],
    [13.8, -2.8],
    [22.5, -2.8],
    [-21.2, -2.8],
  ];
  lamps.forEach(([lx, lz], i) => {
    const targetParts = lx < -10 ? westPropsParts : lx < 0 ? kopiParts : eastPropsParts;
    addLampPost(targetParts, postBoxes, `lamp_${i}`, lx, lz, mat);
    colliders.push({
      id: `village_lamp_${i}`,
      label: 'Street lamp post',
      solid: true,
      tag: 'prop',
      shape: { kind: 'circle', cx: lx, cz: lz, radius: 0.18 },
    });
  });

  const eastPropsExtra = getZone('village_near_east_props_static');
  eastPropsExtra.push({
    name: 'east_pier',
    geometry: createBox(3.4, 0.16, 2.8),
    material: mat.teakMid,
    position: [14.6, 0.04, 0.8],
  });
  postBoxes.push(
    { x: 13.2, y: -0.35, z: 2.0, w: 0.22, h: 1.3, d: 0.22 },
    { x: 16.0, y: -0.35, z: 2.0, w: 0.22, h: 1.3, d: 0.22 },
    { x: -2.6, y: 0.72, z: 1.4, w: 0.18, h: 1.45, d: 0.18 }
  );
  colliders.push({
    id: 'dock_bell_post_col',
    label: 'Departure bell post',
    solid: true,
    tag: 'prop',
    shape: { kind: 'circle', cx: -2.6, cz: 1.4, radius: 0.2, minY: 0, maxY: 1.55 },
  });

  // ── 5. HALTE DESA SEBERANG LANDING STAGE, PIER & SHELTER ──
  const farParts = getZone('village_far_static');
  farParts.push(
    { name: 'village_pier_wing_w', geometry: createBox(5.15, 0.16, 3.2), material: mat.teakMid, position: [-5.125, 0.06, 21.2] },
    { name: 'village_pier_wing_e', geometry: createBox(5.15, 0.16, 3.2), material: mat.teakMid, position: [5.125, 0.06, 21.2] },
    { name: 'village_landing_stage_deck', geometry: createBox(4.98, 0.18, 3.2), material: mat.teakLight, position: [0, 0.07, 21.2] },
    { name: 'village_landing_stage_rail_w', geometry: createBox(0.14, 0.26, 3.24), material: mat.teakDark, position: [-2.42, 0.08, 21.2] },
    { name: 'village_landing_stage_rail_e', geometry: createBox(0.14, 0.26, 3.24), material: mat.teakDark, position: [2.42, 0.08, 21.2] },
    { name: 'village_landing_stage_lip', geometry: createBox(4.98, 0.2, 0.16), material: mat.teakDark, position: [0, 0.09, 19.68] },
    { name: 'village_landing_stage_threshold', geometry: createBox(4.98, 0.12, 0.16), material: mat.teakDark, position: [0, 0.07, 22.74] },
    { name: 'village_landing_stage_seam_a', geometry: createBox(4.7, 0.03, 0.07), material: mat.teakDark, position: [0, 0.165, 20.3] },
    { name: 'village_landing_stage_seam_b', geometry: createBox(4.7, 0.03, 0.07), material: mat.teakDark, position: [0, 0.165, 22.1] },
    { name: 'village_landing_stage_lamp_w', geometry: createBox(0.22, 0.24, 0.22), material: mat.lanternGlow, position: [-2.42, 1.12, 22.55] },
    { name: 'village_landing_stage_lamp_e', geometry: createBox(0.22, 0.24, 0.22), material: mat.lanternGlow, position: [2.42, 1.12, 22.55] },
    { name: 'village_landing_stage_cap_w', geometry: createBox(0.3, 0.06, 0.3), material: mat.teakDark, position: [-2.42, 1.28, 22.55] },
    { name: 'village_landing_stage_cap_e', geometry: createBox(0.3, 0.06, 0.3), material: mat.teakDark, position: [2.42, 1.28, 22.55] },
    { name: 'village_pier_bumper', geometry: createBox(15.4, 0.18, 0.22), material: mat.teakDark, position: [0, 0.08, 19.65] },
    { name: 'shelter_roof', geometry: createBox(3.1, 0.12, 2.1), material: mat.awningGreen, position: [-4.9, 2.48, 21.85], rotation: [0.18, 0, 0] },
    { name: 'shelter_trim', geometry: createBox(3.12, 0.12, 0.12), material: mat.awningAmber, position: [-4.9, 2.28, 20.82] },
    { name: 'shelter_lantern', geometry: createBox(0.24, 0.3, 0.24), material: mat.lanternGlow, position: [-4.9, 2.15, 21.55] },
    { name: 'shelter_bench_w', geometry: createBox(2.2, 0.44, 0.5), material: mat.bamboo, position: [-4.9, 0.36, 22.2] },
    { name: 'shelter_bench_e', geometry: createBox(2.2, 0.44, 0.5), material: mat.bamboo, position: [4.8, 0.36, 22.15] }
  );
  for (const px of [-6.6, -2.2, 2.2, 6.6]) {
    postBoxes.push({ x: px, y: -0.35, z: 19.75, w: 0.26, h: 1.4, d: 0.26 });
  }
  postBoxes.push(
    { x: -2.42, y: 0.55, z: 22.55, w: 0.16, h: 1.1, d: 0.16 },
    { x: 2.42, y: 0.55, z: 22.55, w: 0.16, h: 1.1, d: 0.16 },
    { x: -6.1, y: 1.24, z: 21.2, w: 0.16, h: 2.35, d: 0.16 },
    { x: -3.7, y: 1.24, z: 21.2, w: 0.16, h: 2.35, d: 0.16 },
    { x: -6.1, y: 1.28, z: 22.5, w: 0.16, h: 2.45, d: 0.16 },
    { x: -3.7, y: 1.28, z: 22.5, w: 0.16, h: 2.45, d: 0.16 },
    { x: 3.65, y: 1.15, z: 21.15, w: 0.14, h: 2.15, d: 0.14 },
    { x: 5.75, y: 1.15, z: 21.15, w: 0.14, h: 2.15, d: 0.14 }
  );

  villageStopColliders.push(
    ...getVillageWaterEdgeColliders(),
    { id: 'village_stage_post_l', label: 'Landing stage lamp post', solid: true, tag: 'prop', shape: { kind: 'circle', cx: -2.42, cz: 22.55, radius: 0.14 } },
    { id: 'village_stage_post_r', label: 'Landing stage lamp post', solid: true, tag: 'prop', shape: { kind: 'circle', cx: 2.42, cz: 22.55, radius: 0.14 } },
    { id: 'village_shelter_col', label: 'Village stop waiting shelter', solid: true, tag: 'wall', shape: { kind: 'aabb', minX: -6.25, maxX: -3.55, minZ: 21.1, maxZ: 22.6, minY: 0, maxY: 2.7 } },
    { id: 'village_sign_col', label: 'Halte Desa signboard', solid: true, tag: 'wall', shape: { kind: 'aabb', minX: 3.45, maxX: 5.95, minZ: 20.95, maxZ: 22.45, minY: 0, maxY: 2.4 } }
  );

  // ── 6. EXPANDED KAMPUNG COMMUNITY (paths, houses, POIs, fences, gardens, laundry, play) ──
  const groundParts = getZone('village_grounds_static');

  // Plaza dirt pad (flush above grass, slightly below lane ribbons so no z-fighting)
  const plazaW = VILLAGE_PLAZA_RECT.maxX - VILLAGE_PLAZA_RECT.minX;
  const plazaD = VILLAGE_PLAZA_RECT.maxZ - VILLAGE_PLAZA_RECT.minZ;
  groundParts.push({
    name: 'village_plaza_dirt_pad',
    geometry: createBox(plazaW, 0.02, plazaD),
    material: mat.dirt,
    position: [
      (VILLAGE_PLAZA_RECT.minX + VILLAGE_PLAZA_RECT.maxX) * 0.5,
      GROUND_Y + 0.015,
      (VILLAGE_PLAZA_RECT.minZ + VILLAGE_PLAZA_RECT.maxZ) * 0.5,
    ],
  });
  // Winding lane ribbons (main lanes + footpath spurs)
  for (const p of VILLAGE_ALL_PATHS) {
    groundParts.push({
      name: `ribbon_${p.id}`,
      geometry: buildPathRibbonGeometry(p.points, p.width, GROUND_Y + 0.024 + (p.kind === 'spur' ? -0.001 : 0)),
      material: mat.dirt,
    });
  }

  // Perimeter low bamboo fence rails (visual matches bound_village_* colliders)
  const perimRails: Array<{ x: number; z: number; len: number; alongZ: boolean }> = [
    { x: -29.9, z: 33.0, len: 26.8, alongZ: true },
    { x: 29.9, z: 33.0, len: 26.8, alongZ: true },
    { x: 0, z: 46.85, len: 59.8, alongZ: false },
  ];
  perimRails.forEach((rail, ri) => {
    for (const ry of [0.52, 0.94]) {
      groundParts.push({
        name: `perim_rail_${ri}_${ry}`,
        geometry: rail.alongZ ? createBox(0.08, 0.08, rail.len) : createBox(rail.len, 0.08, 0.08),
        material: mat.bamboo,
        position: [rail.x, GROUND_Y + ry, rail.z],
      });
    }
    const posts = Math.floor(rail.len / 2.0);
    for (let i = 0; i <= posts; i++) {
      const off = -rail.len * 0.5 + (i / posts) * rail.len;
      postBoxes.push({
        x: rail.alongZ ? rail.x : rail.x + off,
        y: GROUND_Y + 0.52,
        z: rail.alongZ ? rail.z + off : rail.z,
        w: 0.12,
        h: 1.04,
        d: 0.12,
      });
    }
  });

  // Kampung street lamps along lanes
  VILLAGE_LAMP_SITES.forEach(([lx, lz], i) => {
    addLampPost(kampungGlowParts, postBoxes, `kampung_lamp_${i}`, lx, lz, mat);
  });

  // 16 houses across 3 designs, clustered into 6 frustum-cullable zones
  VILLAGE_HOUSES.forEach((h) => {
    const zoneName = KAMPUNG_ZONE_FOR_HOUSE[h.id] ?? 'village_kampung_r1_w';
    const wallMat = getWallMat(h.wallColor);
    const roofMat =
      h.roofKind === 'terra'
        ? mat.terracottaRoof
        : h.roofColor
          ? getFlatMat(h.roofColor, 0.55)
          : mat.zincRoof;
    const awningMat = getFlatMat(h.awningColor, 0.85);
    addKampungHouse(h, getZone(zoneName), interiorWindows, postBoxes, mat, wallMat, roofMat, awningMat);

    getHouseFootprintAabbs(h).forEach((box, bi) => {
      villageStopColliders.push({
        id: `${h.id}_col_${bi}`,
        label: 'Kampung house',
        solid: true,
        tag: 'wall',
        shape: { kind: 'aabb', ...box, minY: 0, maxY: GROUND_Y + h.stiltH + h.h + 1.4 },
      });
    });
  });

  // ── Warung bench area (Halte east riverfront) ──
  const warungParts = getZone('village_warung_static');
  const warungDetail = getZone('village_detail_warung');
  const wrBase = new THREE.Matrix4().makeTranslation(VILLAGE_POIS.warung.x, GROUND_Y, VILLAGE_POIS.warung.z);
  pushLocalBox(warungParts, 'warung_counter_body', 3.9, 0.92, 0.95, mat.bamboo, wrBase, 0, 0.46, -0.35);
  pushLocalBox(warungParts, 'warung_counter_top', 4.1, 0.08, 1.05, mat.teakLight, wrBase, 0, 0.96, -0.35);
  pushLocalBox(warungParts, 'warung_back_shelf', 3.8, 1.65, 0.32, mat.teakMid, wrBase, 0, 0.825, -1.05);
  pushLocalBox(warungParts, 'warung_awning_roof', 4.5, 0.1, 2.5, mat.awningAmber, wrBase, 0, 2.36, -0.28, { rx: 0.14 });
  pushLocalBox(warungParts, 'warung_awning_valance', 4.5, 0.24, 0.06, mat.awningRed, wrBase, 0, 2.08, 0.96);
  pushLocalBox(warungParts, 'warung_sign_back', 2.7, 0.68, 0.08, mat.teakDark, wrBase, 0, 2.72, 0.82);
  for (const [bx, bz] of [[-1.1, 0.58], [1.1, 0.58]]) {
    pushLocalBox(warungParts, `warung_bench_seat_${bx}`, 1.36, 0.09, 0.36, mat.teakMid, wrBase, bx, 0.42, bz);
    for (const lxOff of [-0.5, 0.5]) {
      pushLocalBox(warungParts, `warung_bench_leg_${bx}_${lxOff}`, 0.1, 0.4, 0.3, mat.teakDark, wrBase, bx + lxOff, 0.2, bz);
    }
  }
  for (const [px, pz] of [[-2.0, -1.05], [2.0, -1.05], [-2.0, 0.78], [2.0, 0.78]]) {
    pushLocalPost(postBoxes, wrBase, px, 1.12, pz, 0.13, 2.25, 0.13);
  }
  // Warung goods small detail (hidden at distance in detail zone)
  const jarColors = ['#c94f3d', '#e6b64a', '#5c8d4e', '#d98a3a', '#4f83a8', '#b56576'];
  jarColors.forEach((hex, ji) => {
    pushLocalBox(warungDetail, `warung_jar_${ji}`, 0.22, 0.26, 0.22, getFlatMat(hex, 0.6), wrBase, -1.5 + ji * 0.6, 1.14, -0.45);
  });
  pushLocalBox(warungDetail, 'warung_crate_1', 0.5, 0.32, 0.36, mat.crateWood, wrBase, -1.2, 1.16, -0.95);
  pushLocalBox(warungDetail, 'warung_crate_2', 0.5, 0.32, 0.36, mat.crateWood, wrBase, 1.15, 1.16, -0.95);

  // ── Surau prayer house (courtyard + white hall + tiered green pyramid roofs + minaret) ──
  const surauParts = getZone('village_surau_static');
  const srBase = new THREE.Matrix4().compose(
    new THREE.Vector3(VILLAGE_POIS.surau.x, GROUND_Y, VILLAGE_POIS.surau.z),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), VILLAGE_POIS.surau.yaw),
    new THREE.Vector3(1, 1, 1)
  );
  const plasterWhite = getFlatMat('#f2efe4', 0.92);
  const surauGreen = getFlatMat('#2d6b4f', 0.72);
  // Courtyard ground mat (low, non-blocking; hall plinth sits inside hall collider)
  pushLocalBox(surauParts, 'surau_courtyard_mat', 2.2, 0.04, 3.6, mat.dirt, srBase, 0, 0.02, 2.35);
  pushLocalBox(surauParts, 'surau_hall_floor', 3.2, 0.2, 3.2, mat.concrete, srBase, 0, 0.1, -0.1);
  pushLocalBox(surauParts, 'surau_hall_walls', 3.2, 2.5, 3.2, plasterWhite, srBase, 0, 0.2 + 1.25, -0.1);
  // Front door & arched trim facing local +Z (toward Inland lane)
  pushLocalBox(surauParts, 'surau_door_frame', 1.26, 2.1, 0.12, surauGreen, srBase, 0, 0.2 + 1.05, 1.51);
  pushLocalBox(surauParts, 'surau_door_panel', 1.02, 1.92, 0.14, mat.teakMid, srBase, 0, 0.2 + 0.96, 1.52);
  for (const sx of [-1.05, 1.05]) {
    pushLocalBox(surauParts, `surau_win_frame_${sx}`, 0.74, 0.96, 0.08, surauGreen, srBase, sx, 0.2 + 1.35, 1.51);
    addMappedWindow(interiorWindows, `surau_win_${sx}`, srBase, sx, 0.2 + 1.35, 1.56, 0, 0.58, 0.8, 3);
  }
  // Tiered pyramid roofs (square 4-sided cones rotated 45 deg)
  const addPyramid = (name: string, radius: number, height: number, ly: number, material: THREE.Material) => {
    const geo = new THREE.ConeGeometry(radius, height, 4);
    pushLocalBoxPartGeo(surauParts, name, geo, material, srBase, 0, ly, -0.1, Math.PI * 0.25);
  };
  pushLocalBox(surauParts, 'surau_eave_band', 3.75, 0.16, 3.75, surauGreen, srBase, 0, 2.76, -0.1);
  addPyramid('surau_roof_lower', 2.78, 1.05, 2.84 + 0.525, surauGreen);
  // Drum between tiers (overlaps cone top cleanly from y=3.52 up)
  const drumGeo = new THREE.CylinderGeometry(0.92, 0.98, 0.55, 8);
  pushLocalBoxPartGeo(surauParts, 'surau_drum', drumGeo, plasterWhite, srBase, 0, 3.795, -0.1);
  addPyramid('surau_roof_upper', 1.38, 0.92, 4.05 + 0.46, surauGreen);
  const domeGeo = new THREE.SphereGeometry(0.42, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.5);
  pushLocalBoxPartGeo(surauParts, 'surau_dome', domeGeo, surauGreen, srBase, 0, 4.95, -0.1);
  const finialGeo = new THREE.CylinderGeometry(0.03, 0.05, 0.52, 6);
  pushLocalBoxPartGeo(surauParts, 'surau_finial', finialGeo, mat.teakLight, srBase, 0, 5.6, -0.1);
  // Small minaret inside hall back corner (inside hall AABB)
  pushLocalBox(surauParts, 'surau_minaret_shaft', 0.62, 4.5, 0.62, plasterWhite, srBase, -1.25, 2.35, -1.25);
  pushLocalBox(surauParts, 'surau_minaret_balcony', 0.86, 0.14, 0.86, surauGreen, srBase, -1.25, 4.35, -1.25);
  const minCap = new THREE.ConeGeometry(0.56, 0.85, 4);
  pushLocalBoxPartGeo(surauParts, 'surau_minaret_cap', minCap, surauGreen, srBase, -1.25, 5.15, -1.25, Math.PI * 0.25);

  // ── Village well (stone ring + timber posts + small pitched roof + bucket) ──
  const wellX = VILLAGE_POIS.well.x;
  const wellZ = VILLAGE_POIS.well.z;
  const wellRing = new THREE.CylinderGeometry(0.78, 0.8, 0.84, 12);
  pushLocalBoxPartGeo(groundParts, 'well_ring', wellRing, mat.concrete, new THREE.Matrix4(), wellX, GROUND_Y + 0.42, wellZ);
  const wellWater = new THREE.CircleGeometry(0.63, 12);
  wellWater.rotateX(-Math.PI * 0.5);
  groundParts.push({ name: 'well_water', geometry: wellWater, material: mat.teakDark, position: [wellX, GROUND_Y + 0.86, wellZ] });
  groundParts.push(
    { name: 'well_beam', geometry: createBox(1.72, 0.13, 0.13), material: mat.teakDark, position: [wellX, GROUND_Y + 1.98, wellZ] },
    { name: 'well_roof_n', geometry: createBox(1.95, 0.08, 1.05), material: mat.terracottaRoof, position: [wellX, GROUND_Y + 2.24, wellZ - 0.4], rotation: [-0.5, 0, 0] },
    { name: 'well_roof_s', geometry: createBox(1.95, 0.08, 1.05), material: mat.terracottaRoof, position: [wellX, GROUND_Y + 2.24, wellZ + 0.4], rotation: [0.5, 0, 0] }
  );
  postBoxes.push(
    { x: wellX - 0.6, y: GROUND_Y + 1.02, z: wellZ, w: 0.13, h: 2.05, d: 0.13 },
    { x: wellX + 0.6, y: GROUND_Y + 1.02, z: wellZ, w: 0.13, h: 2.05, d: 0.13 }
  );
  groundParts.push({ name: 'well_bucket', geometry: createBox(0.26, 0.3, 0.26), material: mat.teakMid, position: [wellX, GROUND_Y + 1.12, wellZ] });

  // ── Children's play spot (swing frame, seesaw, slide; visual footprints match colliders) ──
  const playParts = getZone('village_playground_static');
  // Swing top bar & seats (legs are circle-collider posts in postBoxes)
  playParts.push({
    name: 'play_swing_bar',
    geometry: createBox(2.25, 0.12, 0.12),
    material: mat.awningRed,
    position: [-15.1, GROUND_Y + 2.16, 21.4],
  });
  for (const sx of [-15.62, -14.6]) {
    playParts.push(
      { name: `play_swing_seat_${sx}`, geometry: createBox(0.48, 0.05, 0.26), material: mat.awningAmber, position: [sx, GROUND_Y + 0.62, 21.4] },
      { name: `play_swing_chain_a_${sx}`, geometry: createBox(0.025, 1.5, 0.025), material: mat.teakDark, position: [sx - 0.2, GROUND_Y + 1.38, 21.4] },
      { name: `play_swing_chain_b_${sx}`, geometry: createBox(0.025, 1.5, 0.025), material: mat.teakDark, position: [sx + 0.2, GROUND_Y + 1.38, 21.4] }
    );
  }
  for (const [lx, lz] of [[-16.05, 21.15], [-16.05, 21.65], [-14.15, 21.15], [-14.15, 21.65]]) {
    postBoxes.push({ x: lx, y: GROUND_Y + 1.08, z: lz, w: 0.11, h: 2.16, d: 0.11 });
  }
  // Seesaw (inside [-11.2,-9.6] x [21.05,21.65])
  playParts.push(
    { name: 'play_seesaw_base', geometry: createBox(0.36, 0.44, 0.42), material: mat.concrete, position: [-10.4, GROUND_Y + 0.22, 21.35] },
    { name: 'play_seesaw_plank', geometry: createBox(1.56, 0.07, 0.34), material: mat.awningGreen, position: [-10.4, GROUND_Y + 0.46, 21.35], rotation: [0, 0, 0.12] },
    { name: 'play_seesaw_seat_l', geometry: createBox(0.28, 0.14, 0.3), material: mat.awningAmber, position: [-11.0, GROUND_Y + 0.52, 21.35] },
    { name: 'play_seesaw_seat_r', geometry: createBox(0.28, 0.14, 0.3), material: mat.awningAmber, position: [-9.8, GROUND_Y + 0.34, 21.35] }
  );
  // Slide (inside [-9.05,-8.35] x [20.7,21.4])
  playParts.push(
    { name: 'play_slide_platform', geometry: createBox(0.56, 0.08, 0.5), material: mat.teakMid, position: [-8.7, GROUND_Y + 1.12, 20.96] },
    { name: 'play_slide_chute', geometry: createBox(0.48, 0.05, 0.62), material: mat.awningRed, position: [-8.7, GROUND_Y + 0.68, 21.12], rotation: [0.78, 0, 0] },
    { name: 'play_slide_ladder_1', geometry: createBox(0.5, 0.05, 0.06), material: mat.teakDark, position: [-8.7, GROUND_Y + 0.35, 20.75] },
    { name: 'play_slide_ladder_2', geometry: createBox(0.5, 0.05, 0.06), material: mat.teakDark, position: [-8.7, GROUND_Y + 0.7, 20.75] },
    { name: 'play_slide_ladder_3', geometry: createBox(0.5, 0.05, 0.06), material: mat.teakDark, position: [-8.7, GROUND_Y + 1.05, 20.75] }
  );
  postBoxes.push(
    { x: -8.94, y: GROUND_Y + 0.56, z: 20.76, w: 0.09, h: 1.12, d: 0.09 },
    { x: -8.46, y: GROUND_Y + 0.56, z: 20.76, w: 0.09, h: 1.12, d: 0.09 }
  );

  // ── Laundry lines (poles instanced; cloth in 2 wind-shader detail zones, 1 draw call each) ──
  const clothColors = ['#e07a5f', '#81b29a', '#f2cc8f', '#6d98ba', '#d8b46d', '#e8e4d8', '#b85c38'];
  const laundryZoneMap = new Map<string, StaticPartSpec[]>();
  VILLAGE_LAUNDRY_YARDS.forEach((y, yi) => {
    groundParts.push({
      name: `laundry_line_rope_${yi}`,
      geometry: createBox(y.span, 0.025, 0.025),
      material: mat.teakDark,
      position: [y.x, GROUND_Y + 1.98, y.z],
    });
    for (const side of [-1, 1]) {
      postBoxes.push({
        x: y.x + side * y.span * 0.5,
        y: GROUND_Y + 1.05,
        z: y.z,
        w: 0.11,
        h: 2.1,
        d: 0.11,
      });
    }
    const zoneKey = y.x < 0 ? 'village_detail_laundry_w' : 'village_detail_laundry_e';
    let clothZone = laundryZoneMap.get(zoneKey);
    if (!clothZone) {
      clothZone = [];
      laundryZoneMap.set(zoneKey, clothZone);
    }
    const pieces = 5;
    for (let c = 0; c < pieces; c++) {
      const cx = y.x - y.span * 0.36 + (c / (pieces - 1)) * y.span * 0.72;
      const h = 0.66 - (c % 2) * 0.12;
      clothZone.push({
        name: `laundry_cloth_${yi}_${c}`,
        geometry: new THREE.BoxGeometry(0.44, h, 0.03, 1, 4, 1),
        material: getFlatMat(clothColors[(yi * 3 + c) % clothColors.length], 0.9),
        position: [cx, GROUND_Y + 1.98 - h * 0.5, y.z],
        rotation: [0.05 * ((c % 3) - 1), 0, 0],
      });
    }
  });

  // ── Gardens (soil beds merged into ground zone; 120 crop bushes in ONE InstancedMesh) ──
  const cropOffsets: Array<{ x: number; y: number; z: number; s: number; c: THREE.Color }> = [];
  const cropPalette = ['#4b8a3c', '#5e9c46', '#3e7832', '#6aa84f'];
  const flowerColors = ['#f2cc8f', '#e07a5f', '#e8e4d8', '#d94f4f'];
  const tmpColor = new THREE.Color();
  VILLAGE_GARDEN_BEDS.forEach((b, bi) => {
    groundParts.push({
      name: `garden_soil_${bi}`,
      geometry: createBox(b.w, 0.1, b.d),
      material: mat.dirt,
      position: [b.x, GROUND_Y + 0.03, b.z],
    });
    for (const side of [-1, 1]) {
      groundParts.push(
        {
          name: `garden_rail_x_${bi}_${side}`,
          geometry: createBox(b.w + 0.12, 0.1, 0.07),
          material: mat.bamboo,
          position: [b.x, GROUND_Y + 0.1, b.z + side * b.d * 0.5],
        },
        {
          name: `garden_rail_z_${bi}_${side}`,
          geometry: createBox(0.07, 0.1, b.d + 0.08),
          material: mat.bamboo,
          position: [b.x + side * b.w * 0.5, GROUND_Y + 0.1, b.z],
        }
      );
    }
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 4; col++) {
        const px = b.x - b.w * 0.34 + (col / 3) * b.w * 0.68;
        const pz = b.z - b.d * 0.3 + (row / 2) * b.d * 0.6;
        tmpColor.set(cropPalette[(bi + row + col) % cropPalette.length]);
        cropOffsets.push({ x: px, y: GROUND_Y + 0.2, z: pz, s: 0.85 + ((row * 5 + col * 3) % 5) * 0.1, c: tmpColor.clone() });
      }
    }
    for (let f = 0; f < 4; f++) {
      tmpColor.set(flowerColors[(bi + f) % flowerColors.length]);
      cropOffsets.push({
        x: b.x - b.w * 0.36 + f * b.w * 0.24,
        y: GROUND_Y + 0.38,
        z: b.z + b.d * 0.42,
        s: 0.42,
        c: tmpColor.clone(),
      });
    }
  });
  const cropGeo = new THREE.IcosahedronGeometry(0.22, 0);
  const cropMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0 });
  ownedMaterials.push(cropMat);
  const cropMesh = new THREE.InstancedMesh(cropGeo, cropMat, cropOffsets.length);
  cropMesh.name = 'instanced_village_garden_crops';
  const dummy = new THREE.Object3D();
  cropOffsets.forEach((c, i) => {
    dummy.position.set(c.x, c.y, c.z);
    dummy.scale.set(c.s, c.s * 0.85, c.s);
    dummy.rotation.set(0, i * 1.1, 0);
    dummy.updateMatrix();
    cropMesh.setMatrixAt(i, dummy.matrix);
    cropMesh.setColorAt(i, c.c);
  });
  cropMesh.instanceMatrix.needsUpdate = true;
  if (cropMesh.instanceColor) cropMesh.instanceColor.needsUpdate = true;
  cropMesh.computeBoundingSphere();
  group.add(cropMesh);

  // Shared pure POI/perimeter/lamp colliders into Village Stop grid
  for (const c of getVillageStaticPoiColliders()) {
    villageStopColliders.push(c);
  }

  const detailZoneNames = [
    'village_detail_warung',
    'village_detail_laundry_w',
    'village_detail_laundry_e',
  ];

  const detailSet = new Set(detailZoneNames);
  const staticZoneNames: string[] = [];
  for (const [zoneName, parts] of zoneParts) {
    if (parts.length === 0) continue;
    group.add(buildMergedStaticGroup(zoneName, parts, false));
    if (!detailSet.has(zoneName)) staticZoneNames.push(zoneName);
  }

  // Single-draw-call parallax interior mapping across all village & near-bank windows
  const mappedWindows = buildInteriorWindowsMesh(interiorWindows);
  group.add(mappedWindows.mesh);

  // Painted "HALTE DESA SEBERANG" Village Stopping Point signboard
  const halteTex = createSignTexture(
    'HALTE DESA SEBERANG',
    'MORNING VISIT 06:30–08:00 · DINNER RUN 15:00–19:00',
    '#1f5e59',
    '#faf7f2',
    '#e0a943'
  );
  const halteMat = new THREE.MeshStandardMaterial({ map: halteTex, roughness: 0.55 });
  const halteGeo = createBox(2.4, 0.85, 0.12);
  const halteSign = new THREE.Mesh(halteGeo, halteMat);
  halteSign.name = 'halte_desa_sign';
  halteSign.position.set(4.7, 1.85, 21.15);
  halteSign.rotation.y = Math.PI;
  group.add(halteSign);

  // Small painted WARUNG sign on front of bench warung
  const warungTex = createSignTexture('WARUNG', 'KOPI · TEH · JAJAN', '#7a2e1d', '#fbf3df', '#f2c14e');
  const warungSignMat = new THREE.MeshStandardMaterial({ map: warungTex, roughness: 0.6 });
  const warungSignGeo = createBox(2.55, 0.6, 0.05);
  const warungSign = new THREE.Mesh(warungSignGeo, warungSignMat);
  warungSign.name = 'warung_sign';
  warungSign.position.set(VILLAGE_POIS.warung.x, GROUND_Y + 2.72, VILLAGE_POIS.warung.z + 0.886);
  group.add(warungSign);

  // Moored village wooden sampans along banks (clear of the central Village Stopping Point)
  const mooredBoats: Array<[number, number, number, string]> = [
    [14.6, 3.0, 0.4, '#5a4636'],
    [-12.5, 2.8, -0.25, '#7d4d2a'],
    [-20.0, 17.8, 0.15, '#6b4226'],
    [-13.5, 17.9, -0.2, '#4f3a2c'],
    [20.8, 17.7, 0.35, '#7d4d2a'],
  ];
  const boatDisposers: Array<() => void> = [];
  mooredBoats.forEach(([bx, bz, rot, hex], i) => {
    const built = buildCustomerBoatLod(mat, hex);
    built.lod.name = `moored_sampan_${i}`;
    built.lod.position.set(bx, -0.35, bz);
    built.lod.rotation.y = rot;
    group.add(built.lod);
    boatDisposers.push(built.dispose);
  });

  const villagerSpots: VillagerRouteSpot[] = [
    // Near-bank standing neighbors (unchanged home-bank life)
    { x: -11.4, z: -0.2, yaw: 0.3, shirt: '#4d7c42', skin: '#c68d5e', hat: true, pants: '#3a4a54', activityTier: 0 },
    { x: -16.8, z: 0.1, yaw: -0.2, shirt: '#c98a2c', skin: '#d29c6e', hat: false, pants: '#4a3b32', activityTier: 0 },
    { x: 14.6, z: -1.1, yaw: 0.15, shirt: '#3d5a80', skin: '#b97f53', hat: true, pants: '#3a4a54', activityTier: 0 },
    // Halte Desa Seberang community walkers (more near visit windows)
    ...VILLAGE_COMMUNITY_VILLAGERS,
  ];

  return {
    group,
    staticZoneNames,
    detailZoneNames,
    laundryZoneParts: Array.from(laundryZoneMap.entries()).map(([zoneName, parts]) => ({ zoneName, parts })),
    cropMesh,
    postBoxes,
    colliders,
    villageStopColliders,
    villagerSpots,
    setNightGlow: mappedWindows.setNightGlow,
    dispose: () => {
      mappedWindows.dispose();
      halteTex.dispose();
      halteMat.dispose();
      halteGeo.dispose();
      warungTex.dispose();
      warungSignMat.dispose();
      warungSignGeo.dispose();
      cropGeo.dispose();
      ownedMaterials.forEach((m) => m.dispose());
      boatDisposers.forEach((fn) => fn());
    },
  };
}

function pushLocalBoxPartGeo(
  parts: StaticPartSpec[],
  name: string,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  base: THREE.Matrix4,
  lx: number,
  ly: number,
  lz: number,
  ry = 0
): void {
  const local = new THREE.Matrix4().compose(
    new THREE.Vector3(lx, ly, lz),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)),
    new THREE.Vector3(1, 1, 1)
  );
  const world = new THREE.Matrix4().multiplyMatrices(base, local);
  parts.push({ name, geometry, material, matrix: world });
}
