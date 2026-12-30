import * as THREE from 'three';
import type { WorldCollider } from '../../../shared/collision';
import type { InstancedBoxSpec } from '../baking';
import { buildMergedStaticGroup, createBox, type StaticPartSpec } from '../geometryMerge';
import { buildCustomerBoatLod } from './customerBoat';
import { createSignTexture, type MaterialPalette } from '../textures';

export interface VillageBuild {
  group: THREE.Group;
  staticZoneNames: string[];
  postBoxes: InstancedBoxSpec[];
  colliders: WorldCollider[];
  villageStopColliders: WorldCollider[];
  villagerSpots: Array<{ x: number; z: number; yaw: number; shirt: string; skin: string; hat: boolean }>;
  dispose: () => void;
}

function addStiltHouse(
  parts: StaticPartSpec[],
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

  // Four corner stilts + center pilings (instanced with all other repeated timber posts)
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
  // Wooden veranda deck extending toward river
  parts.push({
    name: `${prefix}_deck`,
    geometry: createBox(w + 0.6, 0.14, d + 1.15),
    material: mat.teakMid,
    position: [cx, deckY, cz + dir * 0.38],
  });
  // Main house cabin
  parts.push({
    name: `${prefix}_walls`,
    geometry: createBox(w, h, d),
    material: wallMat,
    position: [cx, wallY, cz],
  });
  // Door facing river
  parts.push({
    name: `${prefix}_door`,
    geometry: createBox(0.95, 1.85, 0.08),
    material: mat.teakDark,
    position: [cx - w * 0.15, deckY + 0.96, cz + dir * (d * 0.5 + 0.02)],
  });
  // Warm glowing shuttered windows
  for (const wx of [w * 0.22, -w * 0.36]) {
    parts.push({
      name: `${prefix}_win_${wx}`,
      geometry: createBox(0.85, 0.72, 0.08),
      material: mat.windowWarm,
      position: [cx + wx, deckY + 1.38, cz + dir * (d * 0.5 + 0.02)],
    });
  }
  // Veranda awning over porch
  parts.push({
    name: `${prefix}_awning`,
    geometry: createBox(w + 0.4, 0.1, 1.25),
    material: awningMat,
    position: [cx, deckY + h - 0.22, cz + dir * (d * 0.5 + 0.48)],
    rotation: [dir * 0.24, 0, 0],
  });
  // Gabled Indonesian pitched roof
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

function addLampPost(
  parts: StaticPartSpec[],
  postBoxes: InstancedBoxSpec[],
  prefix: string,
  x: number,
  z: number,
  mat: MaterialPalette
): void {
  postBoxes.push(
    { x, y: 1.38, z, w: 0.12, h: 2.75, d: 0.12 },
    { x: x + 0.22, y: 2.68, z, w: 0.5, h: 0.1, d: 0.1 }
  );
  parts.push({
    name: `${prefix}_bulb`,
    geometry: createBox(0.28, 0.34, 0.28),
    material: mat.lanternGlow,
    position: [x + 0.4, 2.45, z],
  });
}

/**
 * Builds the surrounding Indonesian riverside village ("kampung tepi sungai"):
 * neighboring stilt houses on both riverbanks, village gazebo (balai), coffee stall,
 * bamboo fences, lamps, moored sampans, AND the dedicated opposite-bank stopping point
 * ("Halte Desa Seberang") where boatless school kids & families walk onto the floating minimarket.
 *
 * Static geometry is grouped into independent building/zone batches (never one map-wide batch)
 * so every zone can be frustum-culled, while repeated timber posts are instanced separately.
 */
export function buildRiversideVillage(mat: MaterialPalette): VillageBuild {
  const group = new THREE.Group();
  group.name = 'riverside_village';

  const colliders: WorldCollider[] = [];
  const villageStopColliders: WorldCollider[] = [];
  const postBoxes: InstancedBoxSpec[] = [];

  const zoneParts = new Map<string, StaticPartSpec[]>();
  const getZone = (name: string): StaticPartSpec[] => {
    let arr = zoneParts.get(name);
    if (!arr) {
      arr = [];
      zoneParts.set(name, arr);
    }
    return arr;
  };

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

  nearHouses.forEach((h, i) => {
    addStiltHouse(
      getZone(`village_near_house_${i}_static`),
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

  // Small near-bank wooden fishing pier on the east bank (dock bell cap/brass live in dock zone)
  eastPropsParts.push({
    name: 'east_pier',
    geometry: createBox(3.4, 0.16, 2.8),
    material: mat.teakMid,
    position: [14.6, 0.04, 0.8],
  });
  postBoxes.push(
    { x: 13.2, y: -0.35, z: 2.0, w: 0.22, h: 1.3, d: 0.22 },
    { x: 16.0, y: -0.35, z: 2.0, w: 0.22, h: 1.3, d: 0.22 },
    // Mooring departure bell post on home dock
    { x: -2.6, y: 0.72, z: 1.4, w: 0.18, h: 1.45, d: 0.18 }
  );
  colliders.push({
    id: 'dock_bell_post_col',
    label: 'Departure bell post',
    solid: true,
    tag: 'prop',
    shape: { kind: 'circle', cx: -2.6, cz: 1.4, radius: 0.2, minY: 0, maxY: 1.55 },
  });

  // ── 5. OPPOSITE BANK STOPPING POINT PIER & PLAZA ("Halte Desa Seberang") ──
  // Flush with Minimarket barge south edge when moored at BOAT_VILLAGE_Z (15.8 + 3.88 = 19.68)
  const farParts = getZone('village_far_static');
  farParts.push(
    // Halte pier wings flank the raised wooden landing stage where the boat moors
    { name: 'village_pier_wing_w', geometry: createBox(5.15, 0.16, 3.2), material: mat.teakMid, position: [-5.125, 0.06, 21.2] },
    { name: 'village_pier_wing_e', geometry: createBox(5.15, 0.16, 3.2), material: mat.teakMid, position: [5.125, 0.06, 21.2] },
    // Small raised landing stage (x -2.49..2.49, z 19.6..22.8) where families & kids queue on land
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
    // Dirt plaza connecting Village Stop Pier to all opposite-bank kampung homes
    { name: 'village_plaza_dirt', geometry: createBox(18.0, 0.06, 3.4), material: mat.dirt, position: [0, 0.14, 24.4] },
    { name: 'village_lane_dirt', geometry: createBox(46.0, 0.05, 1.8), material: mat.dirt, position: [0, 0.14, 24.7] },
    // Shaded passenger waiting shelter on the West side of Halte pier (x = -4.9, z = 21.9)
    { name: 'shelter_roof', geometry: createBox(3.1, 0.12, 2.1), material: mat.awningGreen, position: [-4.9, 2.48, 21.85], rotation: [0.18, 0, 0] },
    { name: 'shelter_trim', geometry: createBox(3.12, 0.12, 0.12), material: mat.awningAmber, position: [-4.9, 2.28, 20.82] },
    { name: 'shelter_lantern', geometry: createBox(0.24, 0.3, 0.24), material: mat.lanternGlow, position: [-4.9, 2.15, 21.55] },
    { name: 'shelter_bench_w', geometry: createBox(2.2, 0.44, 0.5), material: mat.bamboo, position: [-4.9, 0.36, 22.2] },
    // East pier bench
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

  // Village Stop colliders (only active when moored at 'village')
  villageStopColliders.push(
    { id: 'village_water_far_l', label: 'Opposite bank water edge', solid: true, tag: 'water', shape: { kind: 'aabb', minX: -50, maxX: -7.65, minZ: 19.2, maxZ: 20.3, minY: 0, maxY: 1.5 } },
    { id: 'village_water_far_r', label: 'Opposite bank water edge', solid: true, tag: 'water', shape: { kind: 'aabb', minX: 7.65, maxX: 50, minZ: 19.2, maxZ: 20.3, minY: 0, maxY: 1.5 } },
    { id: 'village_pier_edge_l', label: 'Village pier water edge', solid: true, tag: 'water', shape: { kind: 'aabb', minX: -7.65, maxX: -1.96, minZ: 19.2, maxZ: 19.85, minY: 0, maxY: 1.5 } },
    { id: 'village_pier_edge_r', label: 'Village pier water edge', solid: true, tag: 'water', shape: { kind: 'aabb', minX: 1.96, maxX: 7.65, minZ: 19.2, maxZ: 19.85, minY: 0, maxY: 1.5 } },
    { id: 'village_stage_post_l', label: 'Landing stage lamp post', solid: true, tag: 'prop', shape: { kind: 'circle', cx: -2.42, cz: 22.55, radius: 0.14 } },
    { id: 'village_stage_post_r', label: 'Landing stage lamp post', solid: true, tag: 'prop', shape: { kind: 'circle', cx: 2.42, cz: 22.55, radius: 0.14 } },
    { id: 'village_shelter_col', label: 'Village stop waiting shelter', solid: true, tag: 'wall', shape: { kind: 'aabb', minX: -6.25, maxX: -3.55, minZ: 21.1, maxZ: 22.6, minY: 0, maxY: 2.7 } },
    { id: 'village_sign_col', label: 'Halte Desa signboard', solid: true, tag: 'wall', shape: { kind: 'aabb', minX: 3.45, maxX: 5.95, minZ: 20.95, maxZ: 22.45, minY: 0, maxY: 2.4 } },
    { id: 'village_plaza_bound_n', label: 'Village plaza edge', solid: true, tag: 'wall', shape: { kind: 'aabb', minX: -15.2, maxX: 15.2, minZ: 24.95, maxZ: 25.8, minY: 0, maxY: 2.4 } },
    { id: 'village_plaza_bound_w', label: 'Village plaza west', solid: true, tag: 'wall', shape: { kind: 'aabb', minX: -14.8, maxX: -14.0, minZ: 19.4, maxZ: 26.0, minY: 0, maxY: 2.4 } },
    { id: 'village_plaza_bound_e', label: 'Village plaza east', solid: true, tag: 'wall', shape: { kind: 'aabb', minX: 14.0, maxX: 14.8, minZ: 19.4, maxZ: 26.0, minY: 0, maxY: 2.4 } }
  );

  // ── 6. OPPOSITE RIVERBANK KAMPUNG HOUSES (center row stepped back cleanly behind Halte plaza lane!) ──
  const farHouses: Array<{
    x: number;
    z: number;
    w: number;
    d: number;
    h: number;
    wall: THREE.Material;
    roof: THREE.Material;
    awning: THREE.Material;
    pier?: boolean;
  }> = [
    { x: -28, z: 22.8, w: 5.0, d: 4.0, h: 2.5, wall: mat.plasterSage, roof: mat.terracottaRoof, awning: mat.awningGreen },
    { x: -20, z: 22.2, w: 5.2, d: 4.2, h: 2.65, wall: mat.plasterWarm, roof: mat.zincRoof, awning: mat.awningAmber, pier: true },
    { x: -12.4, z: 27.6, w: 4.8, d: 4.0, h: 2.45, wall: mat.plasterTerracotta, roof: mat.terracottaRoof, awning: mat.awningRed },
    { x: -5.4, z: 27.6, w: 5.4, d: 4.2, h: 2.7, wall: mat.plasterBlue, roof: mat.zincRoof, awning: mat.awningGreen },
    { x: 5.6, z: 27.6, w: 5.0, d: 4.0, h: 2.55, wall: mat.plasterWarm, roof: mat.terracottaRoof, awning: mat.awningAmber },
    { x: 12.5, z: 27.6, w: 5.2, d: 4.2, h: 2.65, wall: mat.plasterSage, roof: mat.zincRoof, awning: mat.awningGreen },
    { x: 20.8, z: 22.8, w: 5.0, d: 4.0, h: 2.5, wall: mat.plasterBlue, roof: mat.terracottaRoof, awning: mat.awningRed, pier: true },
    { x: 29.0, z: 22.4, w: 5.2, d: 4.2, h: 2.6, wall: mat.plasterTerracotta, roof: mat.zincRoof, awning: mat.awningAmber },
  ];

  farHouses.forEach((h, i) => {
    addStiltHouse(
      farParts,
      postBoxes,
      `far_house_${i}`,
      h.x,
      h.z,
      h.w,
      h.d,
      h.h,
      h.wall,
      h.roof,
      h.awning,
      mat,
      true
    );
    villageStopColliders.push(
      createStiltHouseCollider(`far_house_col_${i}`, 'Village house', h.x, h.z, h.w, h.d, h.h, true)
    );
    if (h.pier) {
      farParts.push({
        name: `far_pier_${i}`,
        geometry: createBox(2.4, 0.14, 2.2),
        material: mat.teakMid,
        position: [h.x, 0.08, h.z - h.d * 0.5 - 1.3],
      });
      postBoxes.push(
        { x: h.x - 1.0, y: -0.35, z: h.z - h.d * 0.5 - 2.2, w: 0.2, h: 1.4, d: 0.2 },
        { x: h.x + 1.0, y: -0.35, z: h.z - h.d * 0.5 - 2.2, w: 0.2, h: 1.4, d: 0.2 }
      );
    }
  });

  const staticZoneNames: string[] = [];
  for (const [zoneName, parts] of zoneParts) {
    if (parts.length === 0) continue;
    group.add(buildMergedStaticGroup(zoneName, parts, false));
    staticZoneNames.push(zoneName);
  }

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

  // Standing friendly villagers around the near-bank kampung
  const villagerSpots = [
    { x: -11.4, z: -0.2, yaw: 0.3, shirt: '#4d7c42', skin: '#c68d5e', hat: true },
    { x: -16.8, z: 0.1, yaw: -0.2, shirt: '#c98a2c', skin: '#d29c6e', hat: false },
    { x: 14.6, z: -1.1, yaw: 0.15, shirt: '#3d5a80', skin: '#b97f53', hat: true },
  ];

  return {
    group,
    staticZoneNames,
    postBoxes,
    colliders,
    villageStopColliders,
    villagerSpots,
    dispose: () => {
      halteTex.dispose();
      halteMat.dispose();
      halteGeo.dispose();
      boatDisposers.forEach((fn) => fn());
    },
  };
}
