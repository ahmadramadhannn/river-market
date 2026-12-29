import * as THREE from 'three';
import { BOAT_DOCK_Z, BOAT_VILLAGE_Z } from '../../shared/calendar';
import { SpatialGrid, type InteractionZone, type WorldCollider } from '../../shared/collision';
import type { BoatStop } from '../../shared/types';
import type { BakedOccluderBox, ShadowCasterBox } from '../../shared/baking';
import {
  bakeStaticZonesWithAo,
  bakeVertexAoOntoGroup,
  buildInstancedAtlasBoxes,
  createBakedGroundShadowMesh,
  freezeStaticObject,
  type InstancedBoxSpec,
} from './baking';
import { buildMergedStaticGroup, createBox, type MovingPart, type StaticPartSpec } from './geometryMerge';
import { buildInstancedFoliageAndProps } from './models/foliage';
import { buildHouse } from './models/house';
import { buildMotorbike } from './models/motorbike';
import {
  SHOP_BOAT_POST_BOXES,
  buildShopBoat,
  buildShopBoatColliders,
  buildShopBoatInteractions,
} from './models/shopBoat';
import { buildRiversideVillage } from './models/village';
import { buildWarehouse } from './models/warehouse';
import { buildWholesaler } from './models/wholesaler';
import type { MaterialPalette } from './textures';

export interface WorldBuild {
  root: THREE.Group;
  shopBoatGroup: THREE.Group;
  setBoatVisualStop: (stop: BoatStop) => void;
  syncBoatStock: (boatQuantities: Record<string, number>) => void;
  setNightGlow: (glow: number, elapsed: number) => void;
  updateLod: (camX: number, camZ: number, camera: THREE.Camera, frustum: THREE.Frustum) => void;
  areShelfPropsVisible: () => boolean;
  grids: Record<BoatStop, SpatialGrid>;
  interactionsByStop: Record<BoatStop, InteractionZone[]>;
  grid: SpatialGrid;
  interactions: InteractionZone[];
  movingParts: MovingPart[];
  blockedBoatBoxes: Array<{ minX: number; maxX: number; minZ: number; maxZ: number }>;
  villagerSpots: Array<{ x: number; z: number; yaw: number; shirt: string; skin: string; hat: boolean }>;
  bakeStats: { sourceMeshes: number; bakedBatches: number; bakedVertices: number };
  dispose: () => void;
}

interface BlockBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

function segmentHitsBox(
  cx: number,
  cy: number,
  cz: number,
  px: number,
  py: number,
  pz: number,
  box: BlockBox
): boolean {
  let tMin = 0.0005;
  let tMax = 0.9995;
  const dx = px - cx;
  const dy = py - cy;
  const dz = pz - cz;

  if (Math.abs(dx) < 1e-8) {
    if (cx < box.minX || cx > box.maxX) return false;
  } else {
    let t1 = (box.minX - cx) / dx;
    let t2 = (box.maxX - cx) / dx;
    if (t1 > t2) [t1, t2] = [t2, t1];
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return false;
  }
  if (Math.abs(dy) < 1e-8) {
    if (cy < box.minY || cy > box.maxY) return false;
  } else {
    let t1 = (box.minY - cy) / dy;
    let t2 = (box.maxY - cy) / dy;
    if (t1 > t2) [t1, t2] = [t2, t1];
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return false;
  }
  if (Math.abs(dz) < 1e-8) {
    if (cz < box.minZ || cz > box.maxZ) return false;
  } else {
    let t1 = (box.minZ - cz) / dz;
    let t2 = (box.maxZ - cz) / dz;
    if (t1 > t2) [t1, t2] = [t2, t1];
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return false;
  }
  return true;
}

// Minimarket interior bounds/blocks in boat-local coordinates (walls, roof, posts)
const BOAT_INTERIOR_LOCAL_MIN = new THREE.Vector3(-6.15, 0.46, -3.0);
const BOAT_INTERIOR_LOCAL_MAX = new THREE.Vector3(6.15, 3.7, 2.7);

const BOAT_INTERIOR_BLOCKER_LOCALS: BlockBox[] = (() => {
  const boxes: BlockBox[] = [
    { minX: -6.26, maxX: -6.04, minY: 0.495, maxY: 1.545, minZ: -3.025, maxZ: 2.725 },
    { minX: 6.04, maxX: 6.26, minY: 0.495, maxY: 1.545, minZ: -3.025, maxZ: 2.725 },
    { minX: -6.15, maxX: -1.85, minY: 0.495, maxY: 1.545, minZ: -3.11, maxZ: -2.89 },
    { minX: 1.85, maxX: 6.15, minY: 0.495, maxY: 1.545, minZ: -3.11, maxZ: -2.89 },
    { minX: -6.15, maxX: -1.85, minY: 0.495, maxY: 1.545, minZ: 2.59, maxZ: 2.81 },
    { minX: 1.85, maxX: 6.15, minY: 0.495, maxY: 1.545, minZ: 2.59, maxZ: 2.81 },
    { minX: -6.26, maxX: -6.04, minY: 3.19, maxY: 3.61, minZ: -3.025, maxZ: 2.725 },
    { minX: 6.04, maxX: 6.26, minY: 3.19, maxY: 3.61, minZ: -3.025, maxZ: 2.725 },
    { minX: -6.15, maxX: -1.85, minY: 3.19, maxY: 3.61, minZ: -3.11, maxZ: -2.89 },
    { minX: 1.85, maxX: 6.15, minY: 3.19, maxY: 3.61, minZ: -3.11, maxZ: -2.89 },
    { minX: -6.15, maxX: -1.85, minY: 3.19, maxY: 3.61, minZ: 2.59, maxZ: 2.81 },
    { minX: 1.85, maxX: 6.15, minY: 3.19, maxY: 3.61, minZ: 2.59, maxZ: 2.81 },
    { minX: -7.3, maxX: 7.3, minY: 3.42, maxY: 4.82, minZ: -4.42, maxZ: 4.22 },
  ];
  for (const px of [-6.15, -1.88, 1.88, 6.15]) {
    for (const pz of [-3.0, 2.7]) {
      boxes.push({ minX: px - 0.13, maxX: px + 0.13, minY: 0.505, maxY: 3.655, minZ: pz - 0.13, maxZ: pz + 0.13 });
    }
  }
  return boxes;
})();

const BOAT_INTERIOR_SAMPLES: Array<[number, number, number]> = (() => {
  const xs = [0, -1.35, 1.35, -2.7, 2.7, -4.05, 4.05, -5.4, 5.4];
  const ys = [1.9, 2.5, 1.4, 3.1, 0.85];
  const zs = [-0.2, -1.4, 1.0, -2.4, 2.1];
  const pts: Array<[number, number, number]> = [];
  for (const x of xs) for (const y of ys) for (const z of zs) pts.push([x, y, z]);
  return pts;
})();

export function buildRiverWorld(mat: MaterialPalette): WorldBuild {
  const root = new THREE.Group();
  root.name = 'river_world_root';

  const dockGrid = new SpatialGrid(6);
  const villageGrid = new SpatialGrid(6);
  const dockInteractions: InteractionZone[] = [];
  const villageInteractions: InteractionZone[] = [];
  const movingParts: MovingPart[] = [];
  const disposers: Array<() => void> = [];

  // Terrain, widened river channel (z = 1.2..20.0), dock, road, opposite bank hills.
  // Split into independently frustum-culled zones instead of one map-wide batch.
  const terrainNearParts: StaticPartSpec[] = [
    // Main village bank (z <= 1.2)
    { name: 'bank_main', geometry: createBox(120, 1.0, 48), material: mat.grass, position: [0, -0.5, -23.0] },
    // Gentle mud embankment slope to river
    { name: 'bank_slope', geometry: createBox(120, 0.45, 2.2), material: mat.dirt, position: [0, -0.25, 0.9], rotation: [0.35, 0, 0] },
    // Dirt village paths connecting dock, house, warehouse, motorbike, balai, and neighbors
    { name: 'path_dock_road', geometry: createBox(3.8, 0.06, 9.2), material: mat.dirt, position: [-0.8, 0.02, -6.2] },
    { name: 'path_village_west', geometry: createBox(26, 0.06, 2.2), material: mat.dirt, position: [-14, 0.02, -2.5] },
    { name: 'path_village_east', geometry: createBox(26, 0.06, 2.2), material: mat.dirt, position: [14, 0.02, -2.5] },
  ];
  root.add(buildMergedStaticGroup('terrain_near_static', terrainNearParts, false));

  const terrainRoadParts: StaticPartSpec[] = [
    // Riverside village road running east-west through the kampung
    { name: 'road_main', geometry: createBox(118, 0.08, 4.8), material: mat.asphalt, position: [0, 0.02, -13.2] },
  ];
  root.add(buildMergedStaticGroup('terrain_road_static', terrainRoadParts, false));

  const dockParts: StaticPartSpec[] = [
    // Wide wooden pier/dock leading straight onto the spacious floating minimarket
    { name: 'dock_deck', geometry: createBox(16.6, 0.16, 4.2), material: mat.teakMid, position: [0, 0.06, -0.35] },
    { name: 'dock_edge_front', geometry: createBox(16.8, 0.18, 0.22), material: mat.teakDark, position: [0, 0.09, 1.78] },
    // Home dock departure bell cap & brass dome atop the instanced timber bell post
    { name: 'dock_bell_cap', geometry: createBox(0.32, 0.12, 0.32), material: mat.awningAmber, position: [-2.6, 1.46, 1.4] },
    { name: 'dock_bell_brass', geometry: createBox(0.2, 0.22, 0.2), material: mat.lampShade, position: [-2.6, 1.25, 1.4] },
  ];
  root.add(buildMergedStaticGroup('dock_static', dockParts, false));

  const terrainFarParts: StaticPartSpec[] = [
    // Opposite riverbank (z >= 20.0)
    { name: 'bank_far', geometry: createBox(130, 1.2, 36), material: mat.grass, position: [0, -0.45, 38.0] },
    { name: 'bank_far_slope', geometry: createBox(130, 0.45, 2.2), material: mat.dirt, position: [0, -0.25, 20.2], rotation: [-0.35, 0, 0] },
    { name: 'hill_far_1', geometry: createBox(34, 4.8, 18), material: mat.grass, position: [-26, 2.0, 39], rotation: [0, 0.2, 0] },
    { name: 'hill_far_2', geometry: createBox(38, 5.8, 20), material: mat.grass, position: [18, 2.5, 42], rotation: [0, -0.18, 0] },
    { name: 'hill_far_3', geometry: createBox(30, 4.2, 16), material: mat.grass, position: [-4, 1.8, 43], rotation: [0, 0.08, 0] },
  ];
  root.add(buildMergedStaticGroup('terrain_far_static', terrainFarParts, false));

  // Dock pilings driven into river (instanced with other repeated timber posts)
  const dockPilings: InstancedBoxSpec[] = ([-7.8, -4.4, -2.2, 2.2, 4.4, 7.8] as number[]).map((px) => ({
    x: px,
    y: -0.25,
    z: 1.55,
    w: 0.28,
    h: 1.6,
    d: 0.28,
  }));

  // Shared riverbank & dock edge water colliders
  const baseColliders: WorldCollider[] = [
    { id: 'river_left', label: 'River edge', solid: true, tag: 'water', shape: { kind: 'aabb', minX: -50, maxX: -8.35, minZ: 0.75, maxZ: 2.8, minY: 0, maxY: 1.5 } },
    { id: 'river_right', label: 'River edge', solid: true, tag: 'water', shape: { kind: 'aabb', minX: 8.35, maxX: 50, minZ: 0.75, maxZ: 2.8, minY: 0, maxY: 1.5 } },
    { id: 'dock_edge_l', label: 'Dock water edge', solid: true, tag: 'water', shape: { kind: 'aabb', minX: -8.4, maxX: -1.96, minZ: 1.72, maxZ: 2.45, minY: 0, maxY: 1.5 } },
    { id: 'dock_edge_r', label: 'Dock water edge', solid: true, tag: 'water', shape: { kind: 'aabb', minX: 1.96, maxX: 8.4, minZ: 1.72, maxZ: 2.45, minY: 0, maxY: 1.5 } },
    // Outer soft world perimeter along village road & ends
    { id: 'bound_north', label: 'Village boundary', solid: true, tag: 'wall', shape: { kind: 'aabb', minX: -42, maxX: 42, minZ: -17.5, maxZ: -16.0, minY: 0, maxY: 2.5 } },
    { id: 'bound_west', label: 'Village boundary', solid: true, tag: 'wall', shape: { kind: 'aabb', minX: -32, maxX: -30.8, minZ: -18, maxZ: 2.5, minY: 0, maxY: 2.5 } },
    { id: 'bound_east', label: 'Village boundary', solid: true, tag: 'wall', shape: { kind: 'aabb', minX: 38, maxX: 39.2, minZ: -18, maxZ: 2.5, minY: 0, maxY: 2.5 } },
  ];
  for (const c of baseColliders) {
    dockGrid.add(c);
    villageGrid.add(c);
  }
  // When boat leaves Home Dock for Village Stop, seal the dock gangplank opening against open water
  villageGrid.add({
    id: 'dock_edge_center_closed',
    label: 'Dock water edge',
    solid: true,
    tag: 'water',
    shape: { kind: 'aabb', minX: -2.05, maxX: 2.05, minZ: 1.72, maxZ: 2.45, minY: 0, maxY: 1.5 },
  });

  // Floating minimarket barge (repositioned dynamically between BOAT_DOCK_Z and BOAT_VILLAGE_Z)
  const shopBoat = buildShopBoat(mat, 0, -0.35, BOAT_DOCK_Z);
  root.add(shopBoat.group);
  shopBoat.movingParts.forEach((mp) => movingParts.push(mp));
  if (shopBoat.dispose) disposers.push(shopBoat.dispose);

  buildShopBoatColliders(0, BOAT_DOCK_Z, 'dock').forEach((c) => dockGrid.add(c));
  buildShopBoatInteractions(0, BOAT_DOCK_Z, 'dock').forEach((z) => dockInteractions.push(z));

  buildShopBoatColliders(0, BOAT_VILLAGE_Z, 'village').forEach((c) => villageGrid.add(c));
  buildShopBoatInteractions(0, BOAT_VILLAGE_Z, 'village').forEach((z) => villageInteractions.push(z));

  // Dock Departure Bell interaction on Home Dock
  dockInteractions.push({
    id: 'zone_dock_sail',
    label: 'Sail Minimarket to Village Stop',
    hint: 'Cross river to Halte Desa Seberang for kids & families (+10m)',
    cx: -2.6,
    cz: 1.15,
    radius: 1.9,
    action: 'sail',
  });

  // Landside interactive buildings
  const landModels = [
    buildHouse(mat, -8.5, 0, -6.2),
    buildWarehouse(mat, 7.5, 0, -6.2),
    buildMotorbike(mat, -0.8, 0, -9.6),
    buildWholesaler(mat, 18.5, 0, -5.8),
  ];

  for (const m of landModels) {
    root.add(m.group);
    m.colliders.forEach((c) => {
      dockGrid.add(c);
      villageGrid.add(c);
    });
    m.interactions.forEach((z) => {
      dockInteractions.push(z);
      villageInteractions.push(z);
    });
    m.movingParts.forEach((mp) => movingParts.push(mp));
    if (m.dispose) disposers.push(m.dispose);
  }

  // Surrounding Indonesian riverside village + opposite-bank Village Stop Pier (Halte Desa Seberang)
  const village = buildRiversideVillage(mat);
  root.add(village.group);
  village.colliders.forEach((c) => {
    dockGrid.add(c);
    villageGrid.add(c);
  });
  village.villageStopColliders.forEach((c) => villageGrid.add(c));
  disposers.push(village.dispose);

  // Instanced foliage and crates
  const foliage = buildInstancedFoliageAndProps(mat);
  root.add(foliage.group);
  foliage.colliders.forEach((c) => {
    dockGrid.add(c);
    villageGrid.add(c);
  });
  disposers.push(foliage.dispose);

  // Blocked boxes for customer paddle boats (cannot overlap minimarket barge or dock)
  const blockedBoatBoxes = [
    { minX: -7.6, maxX: 7.6, minZ: 2.1, maxZ: 10.3 }, // minimarket barge at Home Dock
    { minX: -8.6, maxX: 8.6, minZ: -2.2, maxZ: 2.0 }, // wooden dock
  ];

  // Warm dusk/night lights on Home Dock/House lane and opposite-bank Halte Desa Seberang pier
  const dockLanternLight = new THREE.PointLight(0xffc168, 0, 22, 1.45);
  dockLanternLight.position.set(-4.5, 3.1, -2.5);
  root.add(dockLanternLight);

  const villageLanternLight = new THREE.PointLight(0xffc168, 0, 20, 1.45);
  villageLanternLight.position.set(-4.8, 2.5, 21.4);
  root.add(villageLanternLight);

  const _dayLanternCol = new THREE.Color('#e8d5ad');
  const _nightLanternCol = new THREE.Color('#ffd366');
  const _dayLampCol = new THREE.Color('#ebe4d0');
  const _nightLampCol = new THREE.Color('#fff1b3');
  const _dayWindowCol = new THREE.Color('#b6c5cc');
  const _nightWindowCol = new THREE.Color('#ffc966');

  const setNightGlow = (glow: number, elapsed: number) => {
    const g = Math.max(0, Math.min(1, glow));
    shopBoat.setNightGlow(g, elapsed);
    dockLanternLight.intensity = g * 16.0;
    villageLanternLight.intensity = g * 14.5;
    mat.lanternGlow.color.lerpColors(_dayLanternCol, _nightLanternCol, g);
    mat.lampShade.color.lerpColors(_dayLampCol, _nightLampCol, g);
    mat.windowWarm.color.lerpColors(_dayWindowCol, _nightWindowCol, g);
  };

  // ── STATIC BAKING PASS (world batch merge + vertex AO + ground contact shadows) ──
  // Derive occluders & shadow casters directly from solid building colliders and palm trunks
  const worldOccluders: BakedOccluderBox[] = [];
  const shadowCasters: ShadowCasterBox[] = [];
  for (const c of villageGrid.all) {
    if (c.tag === 'water' || c.tag === 'door') continue;
    if (c.id.startsWith('boat_') || c.id.startsWith('bound_') || c.id.startsWith('village_plaza_bound_')) {
      continue;
    }
    if (c.shape.kind === 'aabb') {
      const h = (c.shape.maxY ?? 2.5) - (c.shape.minY ?? 0);
      if (h < 0.8) continue;
      worldOccluders.push({
        minX: c.shape.minX,
        maxX: c.shape.maxX,
        minY: c.shape.minY ?? 0,
        maxY: c.shape.maxY ?? 2.5,
        minZ: c.shape.minZ,
        maxZ: c.shape.maxZ,
        strength: c.tag === 'wall' ? 0.24 : 0.16,
      });
      if (c.tag === 'wall' || c.id === 'village_balai' || c.id === 'village_kopi') {
        shadowCasters.push({
          minX: c.shape.minX,
          maxX: c.shape.maxX,
          minZ: c.shape.minZ,
          maxZ: c.shape.maxZ,
          height: Math.min(5.0, h),
          opacity: 0.34,
          kind: 'rect',
        });
      }
    } else if (c.id.startsWith('palm_')) {
      // Soft canopy shadow ellipse beneath each coconut palm
      shadowCasters.push({
        minX: c.shape.cx - 2.35,
        maxX: c.shape.cx + 2.35,
        minZ: c.shape.cz - 2.15,
        maxZ: c.shape.cz + 2.15,
        height: 4.4,
        opacity: 0.22,
        kind: 'ellipse',
      });
    }
  }

  const bakedAtlas = {
    material: mat.atlasMaterial,
    tiles: mat.atlasTiles,
    solidTile: mat.atlasSolidTile,
  };

  // Bake each static building/zone into its own culled batch group (never one map-wide batch)
  const staticBake = bakeStaticZonesWithAo(
    root,
    [
      'terrain_near_static',
      'terrain_road_static',
      'dock_static',
      'terrain_far_static',
      ...village.staticZoneNames,
      'house_static',
      'warehouse_static',
      'wholesaler_static',
      'motorbike_static',
    ],
    worldOccluders,
    bakedAtlas
  );
  disposers.push(staticBake.dispose);

  // Repeated timber dockside/village posts in one InstancedMesh (posts, stilts, pilings, lamps)
  const worldPosts = buildInstancedAtlasBoxes(
    'world_posts_instanced',
    [...dockPilings, ...village.postBoxes],
    mat.teakDark,
    bakedAtlas,
    worldOccluders,
    { floorY: 0.02, contactHeight: 0.9, minAo: 0.56 }
  );
  if (worldPosts) {
    root.add(worldPosts.mesh);
    disposers.push(worldPosts.dispose);
  }

  // Bake local-space contact AO onto the movable floating minimarket barge (exterior & interior
  // stay separate so the interior can be hidden independently when fully unseen)
  const boatOccluders: BakedOccluderBox[] = [
    // Overhead gabled roof canopy creates subtle cozy interior shade
    { minX: -7.1, maxX: 7.1, minY: 3.35, maxY: 4.75, minZ: -4.2, maxZ: 3.9, strength: 0.18 },
    // Checkout counter & gondolas cast subtle seam AO on tiled floor
    { minX: 2.3, maxX: 4.6, minY: 0.5, maxY: 1.55, minZ: -1.62, maxZ: -0.88, strength: 0.2 },
    { minX: -3.22, maxX: -2.48, minY: 0.5, maxY: 1.95, minZ: -1.45, maxZ: 1.05, strength: 0.18 },
    { minX: 0.28, maxX: 1.02, minY: 0.5, maxY: 1.95, minZ: -1.45, maxZ: 1.05, strength: 0.18 },
    { minX: -5.98, maxX: -5.06, minY: 0.5, maxY: 1.55, minZ: -2.05, maxZ: 1.65, strength: 0.18 },
    { minX: 5.12, maxX: 5.98, minY: 0.5, maxY: 2.6, minZ: 0.08, maxZ: 2.5, strength: 0.2 },
  ];
  const boatExterior = shopBoat.group.getObjectByName('shop_boat_exterior_static');
  const boatInterior = shopBoat.group.getObjectByName('shop_boat_interior_static');
  if (boatExterior instanceof THREE.Group) {
    disposers.push(bakeVertexAoOntoGroup(boatExterior, boatOccluders, 0.54, bakedAtlas));
    freezeStaticObject(boatExterior);
  }
  if (boatInterior instanceof THREE.Group) {
    disposers.push(bakeVertexAoOntoGroup(boatInterior, boatOccluders, 0.54, bakedAtlas));
    freezeStaticObject(boatInterior);
  }

  const boatPosts = buildInstancedAtlasBoxes(
    'shop_boat_posts_instanced',
    SHOP_BOAT_POST_BOXES,
    mat.teakDark,
    bakedAtlas,
    boatOccluders,
    { floorY: 0.54, contactHeight: 0.72, minAo: 0.64 }
  );
  if (boatPosts) {
    shopBoat.group.add(boatPosts.mesh);
    disposers.push(boatPosts.dispose);
  }

  // Single baked ground contact-shadow mesh across BOTH riverbanks (1 draw call total!)
  const bakedShadows = createBakedGroundShadowMesh(
    shadowCasters,
    { minX: -40, maxX: 40, minZ: -20, maxZ: 34 },
    256
  );
  root.add(bakedShadows.mesh);
  disposers.push(bakedShadows.dispose);

  // Freeze static foliage parent transform
  freezeStaticObject(foliage.group);

  // Interior visibility: show unless outside frustum OR every interior sample is occluded by
  // world buildings or the barge's own walls/roof/columns.
  const worldBlockers: BlockBox[] = worldOccluders.map((o) => ({
    minX: o.minX,
    maxX: o.maxX,
    minY: o.minY,
    maxY: o.maxY,
    minZ: o.minZ,
    maxZ: o.maxZ,
  }));
  const boatBlockersWorld: BlockBox[] = BOAT_INTERIOR_BLOCKER_LOCALS.map((b) => ({ ...b }));
  const invBoatMatrix = new THREE.Matrix4();
  const camLocal = new THREE.Vector3();
  const tmpWorld = new THREE.Vector3();
  const interiorWorldBox = new THREE.Box3();

  const transformLocalBox = (matrix: THREE.Matrix4, box: BlockBox, out: BlockBox): void => {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < 8; i++) {
      tmpWorld.set(
        i & 1 ? box.maxX : box.minX,
        i & 2 ? box.maxY : box.minY,
        i & 4 ? box.maxZ : box.minZ
      );
      tmpWorld.applyMatrix4(matrix);
      if (tmpWorld.x < minX) minX = tmpWorld.x;
      if (tmpWorld.x > maxX) maxX = tmpWorld.x;
      if (tmpWorld.y < minY) minY = tmpWorld.y;
      if (tmpWorld.y > maxY) maxY = tmpWorld.y;
      if (tmpWorld.z < minZ) minZ = tmpWorld.z;
      if (tmpWorld.z > maxZ) maxZ = tmpWorld.z;
    }
    out.minX = minX;
    out.maxX = maxX;
    out.minY = minY;
    out.maxY = maxY;
    out.minZ = minZ;
    out.maxZ = maxZ;
  };

  const interiorLocalBox: BlockBox = {
    minX: BOAT_INTERIOR_LOCAL_MIN.x,
    maxX: BOAT_INTERIOR_LOCAL_MAX.x,
    minY: BOAT_INTERIOR_LOCAL_MIN.y,
    maxY: BOAT_INTERIOR_LOCAL_MAX.y,
    minZ: BOAT_INTERIOR_LOCAL_MIN.z,
    maxZ: BOAT_INTERIOR_LOCAL_MAX.z,
  };
  const interiorWorldBlock: BlockBox = { ...interiorLocalBox };

  const isBoatInteriorVisible = (camera: THREE.Camera, frustum: THREE.Frustum): boolean => {
    const group = shopBoat.group;
    group.updateWorldMatrix(true, false);
    const matrix = group.matrixWorld;

    invBoatMatrix.copy(matrix).invert();
    camLocal.copy(camera.position).applyMatrix4(invBoatMatrix);
    if (
      camLocal.x >= BOAT_INTERIOR_LOCAL_MIN.x &&
      camLocal.x <= BOAT_INTERIOR_LOCAL_MAX.x &&
      camLocal.y >= BOAT_INTERIOR_LOCAL_MIN.y &&
      camLocal.y <= BOAT_INTERIOR_LOCAL_MAX.y &&
      camLocal.z >= BOAT_INTERIOR_LOCAL_MIN.z &&
      camLocal.z <= BOAT_INTERIOR_LOCAL_MAX.z
    ) {
      return true;
    }

    transformLocalBox(matrix, interiorLocalBox, interiorWorldBlock);
    interiorWorldBox.min.set(interiorWorldBlock.minX, interiorWorldBlock.minY, interiorWorldBlock.minZ);
    interiorWorldBox.max.set(interiorWorldBlock.maxX, interiorWorldBlock.maxY, interiorWorldBlock.maxZ);
    if (!frustum.intersectsBox(interiorWorldBox)) return false;

    for (let i = 0; i < BOAT_INTERIOR_BLOCKER_LOCALS.length; i++) {
      transformLocalBox(matrix, BOAT_INTERIOR_BLOCKER_LOCALS[i], boatBlockersWorld[i]);
    }

    const cx = camera.position.x;
    const cy = camera.position.y;
    const cz = camera.position.z;
    for (let i = 0; i < BOAT_INTERIOR_SAMPLES.length; i++) {
      const s = BOAT_INTERIOR_SAMPLES[i];
      tmpWorld.set(s[0], s[1], s[2]).applyMatrix4(matrix);
      if (!frustum.containsPoint(tmpWorld)) continue;
      let blocked = false;
      for (let b = 0; b < worldBlockers.length; b++) {
        if (segmentHitsBox(cx, cy, cz, tmpWorld.x, tmpWorld.y, tmpWorld.z, worldBlockers[b])) {
          blocked = true;
          break;
        }
      }
      if (!blocked) {
        for (let b = 0; b < boatBlockersWorld.length; b++) {
          if (segmentHitsBox(cx, cy, cz, tmpWorld.x, tmpWorld.y, tmpWorld.z, boatBlockersWorld[b])) {
            blocked = true;
            break;
          }
        }
      }
      if (!blocked) return true;
    }
    return false;
  };

  const updateLod = (
    camX: number,
    camZ: number,
    camera: THREE.Camera,
    frustum: THREE.Frustum
  ) => {
    shopBoat.setShelfPropsVisible(isBoatInteriorVisible(camera, frustum));
    foliage.updateLod(camX, camZ);
  };

  return {
    root,
    shopBoatGroup: shopBoat.group,
    setBoatVisualStop: shopBoat.setStop,
    syncBoatStock: shopBoat.syncStockVisuals,
    setNightGlow,
    updateLod,
    areShelfPropsVisible: shopBoat.areShelfPropsVisible,
    grids: { dock: dockGrid, village: villageGrid },
    interactionsByStop: { dock: dockInteractions, village: villageInteractions },
    grid: dockGrid,
    interactions: dockInteractions,
    movingParts,
    blockedBoatBoxes,
    villagerSpots: village.villagerSpots,
    bakeStats: {
      sourceMeshes: staticBake.sourceMeshCount,
      bakedBatches: staticBake.bakedBatchCount,
      bakedVertices: staticBake.bakedVertexCount,
    },
    dispose: () => {
      disposers.forEach((fn) => fn());
    },
  };
}
