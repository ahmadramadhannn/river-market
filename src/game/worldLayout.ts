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
import { buildFarmerPlace, buildPasarPlace, buildRoadSignStaticParts } from './models/supplierPlaces';
import {
  buildRoadsideSignColliders,
  buildWarehouseBikeBayZone,
} from './models/supplierPlan';
import {
  SHOP_BOAT_POST_BOXES,
  buildShopBoat,
  buildShopBoatColliders,
  buildShopBoatInteractions,
} from './models/shopBoat';
import { buildRiversideVillage } from './models/village';
import type { VillagerRouteSpot } from './models/villagePlan';
import { buildVillageAndDockDecals } from './models/decals';
import { buildLaundryWindZone, createLaundryWindMaterial, type WindTimeUniform } from './wind';
import { buildWarehouse } from './models/warehouse';
import { buildWholesaler } from './models/wholesaler';
import {
  FARM_ROAD_WIDTH,
  FARM_ROAD_X,
  MAIN_ROAD_WIDTH,
  MAIN_ROAD_Z,
  SUPPLIER_WORLD,
} from '../../shared/supplierLocations';
import type { MaterialPalette } from './textures';

export interface WorldBuild {
  root: THREE.Group;
  shopBoatGroup: THREE.Group;
  setBoatVisualStop: (stop: BoatStop) => void;
  syncBoatStock: (boatQuantities: Record<string, number>) => void;
  setNightGlow: (glow: number, elapsed: number) => void;
  setWindTime: (elapsed: number) => void;
  setMarketShuttersOpen: (open: boolean, dt: number) => void;
  updateLod: (camera: THREE.Camera, frustum: THREE.Frustum) => void;
  areShelfPropsVisible: () => boolean;
  grids: Record<BoatStop, SpatialGrid>;
  interactionsByStop: Record<BoatStop, InteractionZone[]>;
  grid: SpatialGrid;
  interactions: InteractionZone[];
  movingParts: MovingPart[];
  blockedBoatBoxes: Array<{ minX: number; maxX: number; minZ: number; maxZ: number }>;
  villagerSpots: VillagerRouteSpot[];
  bakeStats: { sourceMeshes: number; bakedBatches: number; bakedVertices: number };
  dispose: () => void;
}

// Minimarket interior bounds in boat-local coordinates
const BOAT_INTERIOR_LOCAL_MIN = new THREE.Vector3(-6.15, 0.46, -3.0);
const BOAT_INTERIOR_LOCAL_MAX = new THREE.Vector3(6.15, 3.7, 2.7);

export function buildRiverWorld(mat: MaterialPalette): WorldBuild {
  const root = new THREE.Group();
  root.name = 'river_world_root';

  const dockGrid = new SpatialGrid(6);
  const villageGrid = new SpatialGrid(6);
  const dockInteractions: InteractionZone[] = [];
  const villageInteractions: InteractionZone[] = [];
  const movingParts: MovingPart[] = [];
  const disposers: Array<() => void> = [];

  // Terrain, widened river channel (z = 1.2..20.0), dock, regional roads & supplier aprons.
  // Split into independently frustum-culled zones instead of one map-wide batch.
  const FENCE_Z_N = -112.45;
  const FENCE_X_SIDE = 94.5;
  const perimeterRails: StaticPartSpec[] = [
    { name: 'perimeter_rail_n_top', geometry: createBox(189.2, 0.09, 0.09), material: mat.bamboo, position: [0, 0.92, FENCE_Z_N] },
    { name: 'perimeter_rail_n_mid', geometry: createBox(189.2, 0.09, 0.09), material: mat.bamboo, position: [0, 0.5, FENCE_Z_N] },
    { name: 'perimeter_rail_w_top', geometry: createBox(0.09, 0.09, 112.65), material: mat.bamboo, position: [-FENCE_X_SIDE, 0.92, -56.125] },
    { name: 'perimeter_rail_w_mid', geometry: createBox(0.09, 0.09, 112.65), material: mat.bamboo, position: [-FENCE_X_SIDE, 0.5, -56.125] },
    { name: 'perimeter_rail_e_top', geometry: createBox(0.09, 0.09, 112.65), material: mat.bamboo, position: [FENCE_X_SIDE, 0.92, -56.125] },
    { name: 'perimeter_rail_e_mid', geometry: createBox(0.09, 0.09, 112.65), material: mat.bamboo, position: [FENCE_X_SIDE, 0.5, -56.125] },
  ];
  const terrainNearParts: StaticPartSpec[] = [
    // Main village bank extending inland to the farm & supplier belt (z <= 1.2)
    { name: 'bank_main', geometry: createBox(196, 1.0, 115), material: mat.grass, position: [0, -0.5, -56.3] },
    // Gentle mud embankment slope to river
    { name: 'bank_slope', geometry: createBox(196, 0.45, 2.2), material: mat.dirt, position: [0, -0.25, 0.9], rotation: [0.35, 0, 0] },
    // Dirt village paths connecting dock, house, warehouse, motorbike, balai, and neighbors
    { name: 'path_dock_road', geometry: createBox(3.8, 0.06, 9.2), material: mat.dirt, position: [-0.8, 0.02, -6.2] },
    { name: 'path_village_west', geometry: createBox(26, 0.06, 2.2), material: mat.dirt, position: [-14, 0.02, -2.5] },
    { name: 'path_village_east', geometry: createBox(26, 0.06, 2.2), material: mat.dirt, position: [14, 0.02, -2.5] },
    ...perimeterRails,
  ];
  root.add(buildMergedStaticGroup('terrain_near_static', terrainNearParts, false));

  const roadCenterDashes: StaticPartSpec[] = [];
  for (let x = -88; x <= 88; x += 6) {
    if (Math.abs(x - FARM_ROAD_X) < 4.5) continue;
    roadCenterDashes.push({
      name: `dash_main_${x}`,
      geometry: createBox(2.2, 0.012, 0.12),
      material: mat.plasterWarm,
      position: [x, 0.064, MAIN_ROAD_Z],
    });
  }
  for (let z = -77; z <= -20; z += 6) {
    roadCenterDashes.push({
      name: `dash_farm_${z}`,
      geometry: createBox(0.12, 0.012, 2.2),
      material: mat.plasterWarm,
      position: [FARM_ROAD_X, 0.064, z],
    });
  }
  const farmRoadLen = -15.8 - -78.9;
  const farmRoadMidZ = (-15.8 + -78.9) / 2;
  const terrainRoadParts: StaticPartSpec[] = [
    // Regional asphalt roads connecting home, Local Market (west), Kebun Pak Hasan (north) & Grosir Kota (east)
    { name: 'road_main', geometry: createBox(184, 0.08, MAIN_ROAD_WIDTH), material: mat.asphalt, position: [0, 0.02, MAIN_ROAD_Z] },
    { name: 'road_farm', geometry: createBox(FARM_ROAD_WIDTH, 0.08, farmRoadLen), material: mat.asphalt, position: [FARM_ROAD_X, 0.02, farmRoadMidZ] },
    { name: 'shoulder_main_n', geometry: createBox(184, 0.06, 0.5), material: mat.dirt, position: [0, 0.02, MAIN_ROAD_Z - MAIN_ROAD_WIDTH / 2 - 0.25] },
    { name: 'shoulder_main_s', geometry: createBox(184, 0.06, 0.5), material: mat.dirt, position: [0, 0.02, MAIN_ROAD_Z + MAIN_ROAD_WIDTH / 2 + 0.25] },
    { name: 'shoulder_farm_w', geometry: createBox(0.6, 0.06, farmRoadLen), material: mat.dirt, position: [FARM_ROAD_X - FARM_ROAD_WIDTH / 2 - 0.3, 0.02, farmRoadMidZ] },
    { name: 'shoulder_farm_e', geometry: createBox(0.6, 0.06, farmRoadLen), material: mat.dirt, position: [FARM_ROAD_X + FARM_ROAD_WIDTH / 2 + 0.3, 0.02, farmRoadMidZ] },
    ...roadCenterDashes,
    // Concrete forecourt aprons (top y = 0.054, tucked 6mm below asphalt 0.06 to avoid coplanar z-fighting)
    { name: 'apron_pasar', geometry: createBox(24, 0.11, 19.0), material: mat.concrete, position: [-40, -0.001, -24.8] },
    { name: 'apron_farmer', geometry: createBox(14, 0.11, 11.5), material: mat.concrete, position: [-0.8, -0.001, -81.2] },
    { name: 'apron_wholesaler', geometry: createBox(19, 0.11, 7.4), material: mat.concrete, position: [64.6, -0.001, -19.3] },
    // Painted motorbike unloading bay beside warehouse left wall
    { name: 'bike_bay_pad', geometry: createBox(2.3, 0.12, 5.0), material: mat.concrete, position: [2.85, 0, -6.2] },
    { name: 'bike_bay_stripe_l', geometry: createBox(0.1, 0.012, 4.4), material: mat.awningAmber, position: [1.95, 0.064, -6.2] },
    { name: 'bike_bay_stripe_r', geometry: createBox(0.1, 0.012, 4.4), material: mat.awningAmber, position: [3.75, 0.064, -6.2] },
    { name: 'bike_bay_stripe_n', geometry: createBox(1.9, 0.012, 0.1), material: mat.awningAmber, position: [2.85, 0.064, -8.3] },
    { name: 'bike_bay_stripe_s', geometry: createBox(1.9, 0.012, 0.1), material: mat.awningAmber, position: [2.85, 0.064, -4.1] },
    ...buildRoadSignStaticParts(mat),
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
    // Opposite riverbank (z >= 20.0) — deep enough for the full Halte Desa Seberang community (z up to 47)
    { name: 'bank_far', geometry: createBox(196, 1.2, 58), material: mat.grass, position: [0, -0.45, 49.0] },
    { name: 'bank_far_slope', geometry: createBox(196, 0.45, 2.2), material: mat.dirt, position: [0, -0.25, 20.2], rotation: [-0.35, 0, 0] },
    { name: 'hill_far_1', geometry: createBox(34, 4.8, 18), material: mat.grass, position: [-30, 2.0, 72], rotation: [0, 0.2, 0] },
    { name: 'hill_far_2', geometry: createBox(38, 5.8, 20), material: mat.grass, position: [22, 2.5, 74], rotation: [0, -0.18, 0] },
    { name: 'hill_far_3', geometry: createBox(30, 4.2, 16), material: mat.grass, position: [-4, 1.8, 76], rotation: [0, 0.08, 0] },
    // Distant northern inland hills beyond the farm belt fence
    { name: 'hill_north_1', geometry: createBox(72, 9.5, 26), material: mat.grass, position: [-52, 3.4, -126], rotation: [0, 0.12, 0] },
    { name: 'hill_north_2', geometry: createBox(84, 11.0, 28), material: mat.grass, position: [28, 4.0, -128], rotation: [0, -0.1, 0] },
    { name: 'hill_north_3', geometry: createBox(54, 7.8, 22), material: mat.grass, position: [-92, 2.8, -122], rotation: [0, -0.2, 0] },
    { name: 'hill_north_4', geometry: createBox(60, 8.4, 24), material: mat.grass, position: [90, 3.0, -123], rotation: [0, 0.18, 0] },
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
  const perimeterPostBoxes: InstancedBoxSpec[] = [];
  for (let x = -93; x <= 93.01; x += 6) {
    perimeterPostBoxes.push({ x, y: 0.55, z: FENCE_Z_N, w: 0.14, h: 1.1, d: 0.14 });
  }
  for (let z = -111; z <= -0.4; z += 6) {
    perimeterPostBoxes.push({ x: -FENCE_X_SIDE, y: 0.55, z, w: 0.14, h: 1.1, d: 0.14 });
    perimeterPostBoxes.push({ x: FENCE_X_SIDE, y: 0.55, z, w: 0.14, h: 1.1, d: 0.14 });
  }

  // Shared riverbank, dock edge water & regional world perimeter colliders
  const baseColliders: WorldCollider[] = [
    { id: 'river_left', label: 'River edge', solid: true, tag: 'water', shape: { kind: 'aabb', minX: -96, maxX: -8.35, minZ: 0.75, maxZ: 2.8, minY: 0, maxY: 1.5 } },
    { id: 'river_right', label: 'River edge', solid: true, tag: 'water', shape: { kind: 'aabb', minX: 8.35, maxX: 96, minZ: 0.75, maxZ: 2.8, minY: 0, maxY: 1.5 } },
    { id: 'dock_edge_l', label: 'Dock water edge', solid: true, tag: 'water', shape: { kind: 'aabb', minX: -8.4, maxX: -1.96, minZ: 1.72, maxZ: 2.45, minY: 0, maxY: 1.5 } },
    { id: 'dock_edge_r', label: 'Dock water edge', solid: true, tag: 'water', shape: { kind: 'aabb', minX: 1.96, maxX: 8.4, minZ: 1.72, maxZ: 2.45, minY: 0, maxY: 1.5 } },
    // Outer world perimeter bamboo fence line (around inland supplier belt)
    { id: 'bound_north', label: 'Regional boundary fence', solid: true, tag: 'wall', shape: { kind: 'aabb', minX: -96, maxX: 96, minZ: -113.2, maxZ: -111.9, minY: 0, maxY: 2.5 } },
    { id: 'bound_west', label: 'Regional boundary fence', solid: true, tag: 'wall', shape: { kind: 'aabb', minX: -95.5, maxX: -94.0, minZ: -113.2, maxZ: 2.8, minY: 0, maxY: 2.5 } },
    { id: 'bound_east', label: 'Regional boundary fence', solid: true, tag: 'wall', shape: { kind: 'aabb', minX: 94.0, maxX: 95.5, minZ: -113.2, maxZ: 2.8, minY: 0, maxY: 2.5 } },
    ...buildRoadsideSignColliders(),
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

  // Landside interactive buildings & physical supplier compounds
  const landModels = [
    buildHouse(mat, -8.5, 0, -6.2),
    buildWarehouse(mat, 7.5, 0, -6.2),
    buildWholesaler(mat, SUPPLIER_WORLD.wholesaler.center.x, 0, SUPPLIER_WORLD.wholesaler.center.z),
    buildPasarPlace(mat),
    buildFarmerPlace(mat),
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
  for (const z of [buildWarehouseBikeBayZone()]) {
    dockInteractions.push(z);
    villageInteractions.push(z);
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

  // Instanced foliage and crates (wind uniform shared by palms, reeds and laundry)
  const windTime: WindTimeUniform = { value: 0 };
  const foliage = buildInstancedFoliageAndProps(mat, windTime);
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
    village.setNightGlow(g);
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
    } else if (c.id.startsWith('broad_tree_')) {
      // Soft wide canopy shadow ellipse beneath each broad tree (0 extra draw calls)
      shadowCasters.push({
        minX: c.shape.cx - 3.1,
        maxX: c.shape.cx + 3.1,
        minZ: c.shape.cz - 2.9,
        maxZ: c.shape.cz + 2.9,
        height: 4.8,
        opacity: 0.26,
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
      ...village.detailZoneNames.filter((n) => !n.startsWith('village_detail_laundry_')),
      'house_static',
      'warehouse_static',
      'wholesaler_static',
      'pasar_static',
      'farmer_static',
    ],
    worldOccluders,
    bakedAtlas
  );
  disposers.push(staticBake.dispose);

  // Laundry cloth: 2 dedicated wind-shader zone meshes (same draw-call count as previous atlas batches)
  const laundryMat = createLaundryWindMaterial(windTime);
  const laundryZones = village.laundryZoneParts.map((lz) => {
    const built = buildLaundryWindZone(lz.zoneName, lz.parts, worldOccluders, laundryMat);
    root.add(built.group);
    return built;
  });
  disposers.push(() => {
    for (const lz of laundryZones) lz.dispose();
    laundryMat.dispose();
  });

  // Repeated timber dockside/village posts in one InstancedMesh (posts, stilts, pilings, lamps)
  const worldPosts = buildInstancedAtlasBoxes(
    'world_posts_instanced',
    [...dockPilings, ...perimeterPostBoxes, ...village.postBoxes],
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
    { minX: -42, maxX: 42, minZ: -20, maxZ: 48 },
    384
  );
  root.add(bakedShadows.mesh);
  disposers.push(bakedShadows.dispose);

  // Sparse small decals on dock, village & interior floors, merged per spatial zone onto the shared world atlas
  const decals = buildVillageAndDockDecals(mat, worldOccluders, boatOccluders);
  root.add(decals.group);
  shopBoat.group.add(decals.boatGroup);
  disposers.push(decals.dispose);

  // Freeze static foliage parent transform
  freezeStaticObject(foliage.group);

  // Interior visibility: hidden only when the camera is outside the barge and the interior's
  // world-space bounds are completely outside the view frustum. Never distance-culled, and no
  // conservative occlusion test that could hide fixtures still visible through doors/windows.
  const invBoatMatrix = new THREE.Matrix4();
  const camLocal = new THREE.Vector3();
  const interiorCorner = new THREE.Vector3();
  const interiorWorldBox = new THREE.Box3();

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

    interiorWorldBox.makeEmpty();
    for (let i = 0; i < 8; i++) {
      interiorCorner
        .set(
          i & 1 ? BOAT_INTERIOR_LOCAL_MAX.x : BOAT_INTERIOR_LOCAL_MIN.x,
          i & 2 ? BOAT_INTERIOR_LOCAL_MAX.y : BOAT_INTERIOR_LOCAL_MIN.y,
          i & 4 ? BOAT_INTERIOR_LOCAL_MAX.z : BOAT_INTERIOR_LOCAL_MIN.z
        )
        .applyMatrix4(matrix);
      interiorWorldBox.expandByPoint(interiorCorner);
    }
    return frustum.intersectsBox(interiorWorldBox);
  };

  // Distance-hysteresis LOD for small-detail baked zones and instanced garden crops (0 extra draw calls)
  const detailLodEntries: Array<{ obj: THREE.Object3D; center: THREE.Vector3; radius: number; visible: boolean }> = [];
  for (const zoneName of village.detailZoneNames) {
    const obj = root.getObjectByName(`baked_zone_${zoneName}`);
    if (!obj) continue;
    const sphere = new THREE.Box3().setFromObject(obj).getBoundingSphere(new THREE.Sphere());
    detailLodEntries.push({ obj, center: sphere.center, radius: sphere.radius, visible: true });
  }
  const cropSphere = village.cropMesh?.boundingSphere ?? null;

  const updateLod = (camera: THREE.Camera, frustum: THREE.Frustum) => {
    shopBoat.setShelfPropsVisible(isBoatInteriorVisible(camera, frustum));
    decals.boatGroup.visible = shopBoat.areShelfPropsVisible();
    for (const e of detailLodEntries) {
      const dist = Math.max(0, camera.position.distanceTo(e.center) - e.radius);
      e.visible = e.visible ? dist <= 35 : dist < 30;
      e.obj.visible = e.visible;
    }
    if (village.cropMesh && cropSphere) {
      const cropDist = Math.max(0, camera.position.distanceTo(cropSphere.center) - cropSphere.radius * 0.5);
      village.cropMesh.visible = village.cropMesh.visible ? cropDist <= 50 : cropDist < 45;
    }
  };

  return {
    root,
    shopBoatGroup: shopBoat.group,
    setBoatVisualStop: shopBoat.setStop,
    syncBoatStock: shopBoat.syncStockVisuals,
    setNightGlow,
    setWindTime: (elapsed: number) => {
      windTime.value = elapsed;
    },
    setMarketShuttersOpen: shopBoat.setMarketShuttersOpen,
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
