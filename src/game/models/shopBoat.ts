import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { InteractionZone, WorldCollider } from '../../../shared/collision';
import type { BoatStop } from '../../../shared/types';
import type { InstancedBoxSpec } from '../baking';
import { buildMergedStaticGroup, createBox, type MovingPart, type StaticPartSpec } from '../geometryMerge';
import { createSignTexture, type MaterialPalette } from '../textures';

export interface ModelBuild {
  group: THREE.Group;
  movingParts: MovingPart[];
  colliders: WorldCollider[];
  interactions: InteractionZone[];
  dispose?: () => void;
}

export interface ShopBoatBuild extends ModelBuild {
  setStop: (stop: BoatStop) => void;
  syncStockVisuals: (boatQuantities: Record<string, number>) => void;
  setShelfPropsVisible: (visible: boolean) => void;
  areShelfPropsVisible: () => boolean;
  setNightGlow: (glow: number, elapsed: number) => void;
  setMarketShuttersOpen: (open: boolean, dt: number) => void;
}

/**
 * Generates stop-aware world-space colliders for the floating minimarket barge
 * at either the Home Dock (`oz = BOAT_DOCK_Z`) or the Village Stop (`oz = BOAT_VILLAGE_Z`).
 */
export function buildShopBoatColliders(ox: number, oz: number, stop: BoatStop): WorldCollider[] {
  const edgeColliders: WorldCollider[] =
    stop === 'dock'
      ? [
          // River edge along outer back deck (+Z)
          {
            id: 'boat_river_edge',
            label: 'Boat river boarding edge',
            solid: true,
            tag: 'water',
            shape: { kind: 'aabb', minX: ox - 6.9, maxX: ox + 6.9, minZ: oz + 3.72, maxZ: oz + 4.3, minY: 0, maxY: 1.5 },
          },
          // Dock edge outside north deck flanks (center [-2.05, +2.05] open onto dock gangplank)
          {
            id: 'boat_dock_edge_w',
            label: 'Boat dock edge',
            solid: true,
            tag: 'water',
            shape: { kind: 'aabb', minX: ox - 6.9, maxX: ox - 2.05, minZ: oz - 3.95, maxZ: oz - 3.62, minY: 0, maxY: 1.5 },
          },
          {
            id: 'boat_dock_edge_e',
            label: 'Boat dock edge',
            solid: true,
            tag: 'water',
            shape: { kind: 'aabb', minX: ox + 2.05, maxX: ox + 6.9, minZ: oz - 3.95, maxZ: oz - 3.62, minY: 0, maxY: 1.5 },
          },
        ]
      : [
          // North edge solid water boundary when moored away from home dock
          {
            id: 'boat_north_water_edge',
            label: 'Boat north river edge',
            solid: true,
            tag: 'water',
            shape: { kind: 'aabb', minX: ox - 6.9, maxX: ox + 6.9, minZ: oz - 3.95, maxZ: oz - 3.62, minY: 0, maxY: 1.5 },
          },
          // South village-pier edge leaves [-2.05, +2.05] open onto the Village Stopping Point Pier!
          {
            id: 'boat_village_edge_w',
            label: 'Boat village pier edge',
            solid: true,
            tag: 'water',
            shape: { kind: 'aabb', minX: ox - 6.9, maxX: ox - 2.05, minZ: oz + 3.72, maxZ: oz + 4.3, minY: 0, maxY: 1.5 },
          },
          {
            id: 'boat_village_edge_e',
            label: 'Boat village pier edge',
            solid: true,
            tag: 'water',
            shape: { kind: 'aabb', minX: ox + 2.05, maxX: ox + 6.9, minZ: oz + 3.72, maxZ: oz + 4.3, minY: 0, maxY: 1.5 },
          },
        ];

  return [
    // Exterior boat rails / edges (stop falling in river)
    { id: 'boat_west_wall', label: 'Minimarket west wall', solid: true, tag: 'wall', shape: { kind: 'aabb', minX: ox - 6.85, maxX: ox - 5.95, minZ: oz - 3.9, maxZ: oz + 3.9, minY: 0, maxY: 2.8 } },
    { id: 'boat_east_wall', label: 'Minimarket east wall', solid: true, tag: 'wall', shape: { kind: 'aabb', minX: ox + 5.95, maxX: ox + 6.85, minZ: oz - 3.9, maxZ: oz + 3.9, minY: 0, maxY: 2.8 } },
    // North (dock-side) walls flanking doorway [-1.8, 1.8]
    { id: 'boat_nw_wall', label: 'Minimarket front wall', solid: true, tag: 'wall', shape: { kind: 'aabb', minX: ox - 6.2, maxX: ox - 1.82, minZ: oz - 3.2, maxZ: oz - 2.82, minY: 0, maxY: 2.8 } },
    { id: 'boat_ne_wall', label: 'Minimarket front wall', solid: true, tag: 'wall', shape: { kind: 'aabb', minX: ox + 1.82, maxX: ox + 6.2, minZ: oz - 3.2, maxZ: oz - 2.82, minY: 0, maxY: 2.8 } },
    { id: 'boat_door_dock_col', label: 'Minimarket dock double door', solid: true, doorId: 'boat_doors', tag: 'door', shape: { kind: 'aabb', minX: ox - 1.85, maxX: ox + 1.85, minZ: oz - 3.12, maxZ: oz - 2.88, minY: 0, maxY: 2.8 } },
    // South (river/village-side) walls flanking doorway [-1.8, 1.8]
    { id: 'boat_sw_wall', label: 'Minimarket river wall', solid: true, tag: 'wall', shape: { kind: 'aabb', minX: ox - 6.2, maxX: ox - 1.82, minZ: oz + 2.52, maxZ: oz + 2.9, minY: 0, maxY: 2.8 } },
    { id: 'boat_se_wall', label: 'Minimarket river wall', solid: true, tag: 'wall', shape: { kind: 'aabb', minX: ox + 1.82, maxX: ox + 6.2, minZ: oz + 2.52, maxZ: oz + 2.9, minY: 0, maxY: 2.8 } },
    { id: 'boat_door_river_col', label: 'Minimarket river double door', solid: true, doorId: 'boat_doors', tag: 'door', shape: { kind: 'aabb', minX: ox - 1.85, maxX: ox + 1.85, minZ: oz + 2.58, maxZ: oz + 2.82, minY: 0, maxY: 2.8 } },
    ...edgeColliders,
    // Interior shelves & fixtures
    { id: 'boat_checkout', label: 'Checkout counter', solid: true, tag: 'furniture', shape: { kind: 'aabb', minX: ox + 2.3, maxX: ox + 4.6, minZ: oz - 1.62, maxZ: oz - 0.88, minY: 0, maxY: 1.4 } },
    { id: 'boat_gondola_1', label: 'Shopping aisle shelf', solid: true, tag: 'furniture', shape: { kind: 'aabb', minX: ox - 3.28, maxX: ox - 2.42, minZ: oz - 1.45, maxZ: oz + 1.05, minY: 0, maxY: 2.0 } },
    { id: 'boat_gondola_2', label: 'Shopping aisle shelf', solid: true, tag: 'furniture', shape: { kind: 'aabb', minX: ox + 0.22, maxX: ox + 1.08, minZ: oz - 1.45, maxZ: oz + 1.05, minY: 0, maxY: 2.0 } },
    { id: 'boat_produce', label: 'Produce crates', solid: true, tag: 'furniture', shape: { kind: 'aabb', minX: ox - 6.02, maxX: ox - 5.02, minZ: oz - 2.05, maxZ: oz + 1.65, minY: 0, maxY: 1.5 } },
    { id: 'boat_chiller', label: 'Cold chiller & freezer', solid: true, tag: 'furniture', shape: { kind: 'aabb', minX: ox + 5.08, maxX: ox + 6.02, minZ: oz + 0.06, maxZ: oz + 2.52, minY: 0, maxY: 2.2 } },
    { id: 'boat_basket_stack', label: 'Shopping basket stack', solid: true, tag: 'prop', shape: { kind: 'aabb', minX: ox - 2.92, maxX: ox - 2.28, minZ: oz + 1.94, maxZ: oz + 2.48, minY: 0, maxY: 1.1 } },
    { id: 'boat_helm', label: "Captain's helm", solid: true, tag: 'furniture', shape: { kind: 'aabb', minX: ox - 4.42, maxX: ox - 3.78, minZ: oz - 2.65, maxZ: oz - 2.05, minY: 0, maxY: 1.7 } },
    ...([-5.6, -2.4, 2.4, 5.6] as number[]).map((bx) => ({
      id: `boat_bollard_${bx}`,
      label: 'Mooring bollard',
      solid: true,
      tag: 'prop' as const,
      shape: { kind: 'aabb' as const, minX: ox + bx - 0.16, maxX: ox + bx + 0.16, minZ: oz + 3.52, maxZ: oz + 3.84, minY: 0, maxY: 1.0 },
    })),
  ];
}

export function buildShopBoatInteractions(ox: number, oz: number, stop: BoatStop): InteractionZone[] {
  return [
    {
      id: 'zone_pos',
      label: 'Checkout POS Register',
      hint: 'Serve shoppers inside the minimarket',
      cx: ox + 3.45,
      cz: oz - 1.25,
      radius: 2.75,
      action: 'pos',
    },
    {
      id: 'zone_helm_sail',
      label: stop === 'dock' ? 'Sail to Village Stop' : 'Sail Back to Home Dock',
      hint:
        stop === 'dock'
          ? 'Motor across river for kids & village families (+10m)'
          : 'Return across river to home dock & warehouse (+10m)',
      cx: ox - 4.1,
      cz: oz - 2.35,
      radius: 2.3,
      action: 'sail',
    },
    {
      id: 'zone_boat_door_dock',
      label: 'Minimarket Doors',
      hint: 'Open or close shop doors',
      cx: ox,
      cz: oz - 3.0,
      radius: 1.9,
      action: 'door',
      doorId: 'boat_doors',
    },
    {
      id: 'zone_boat_door_river',
      label: stop === 'village' ? 'Village Pier Doors' : 'Minimarket River Doors',
      hint: 'Open or close river doors',
      cx: ox,
      cz: oz + 2.7,
      radius: 1.9,
      action: 'door',
      doorId: 'boat_doors',
    },
  ];
}

export const SHOP_BOAT_POST_BOXES: InstancedBoxSpec[] = [
  ...([-5.6, -2.4, 2.4, 5.6] as number[]).map((x) => ({ x, y: 0.72, z: 3.68, w: 0.22, h: 0.48, d: 0.22 })),
  ...([-6.15, -1.88, 1.88, 6.15] as number[]).flatMap((x) => [
    { x, y: 2.08, z: -3.0, w: 0.26, h: 3.15, d: 0.26 },
    { x, y: 2.08, z: 2.7, w: 0.26, h: 3.15, d: 0.26 },
  ]),
];

/**
 * Spacious walk-in floating minimarket barge ("MINIMARKET APUNG").
 * Centered at (ox, oy, oz) -> local Y deck floor top sits at world y = 0.15
 * so players and customers walk seamlessly aboard at either Home Dock or Village Stop.
 */
export function buildShopBoat(mat: MaterialPalette, ox = 0, oy = -0.35, oz = 6.2): ShopBoatBuild {
  const group = new THREE.Group();
  group.name = 'shop_boat';
  group.position.set(ox, oy, oz);

  const exteriorParts: StaticPartSpec[] = [
    // Heavy double-wide barge hull & flared bow/stern
    { name: 'hull_bottom', geometry: createBox(13.6, 0.52, 7.6), material: mat.boatHull, position: [0, 0.0, 0] },
    { name: 'hull_trim_w', geometry: createBox(0.35, 0.62, 7.8), material: mat.teakDark, position: [-6.95, 0.16, 0] },
    { name: 'hull_trim_e', geometry: createBox(0.35, 0.62, 7.8), material: mat.teakDark, position: [6.95, 0.16, 0] },
    { name: 'hull_bow_w', geometry: createBox(1.1, 0.58, 6.8), material: mat.boatHull, position: [-7.35, 0.14, 0], rotation: [0, 0, -0.22] },
    { name: 'hull_bow_e', geometry: createBox(1.1, 0.58, 6.8), material: mat.boatHull, position: [7.35, 0.14, 0], rotation: [0, 0, 0.22] },
    // Rubber bumper fenders along river boarding edge (+Z)
    { name: 'fender_1', geometry: createBox(1.2, 0.24, 0.22), material: mat.tireRubber, position: [-4.6, 0.18, 3.88] },
    { name: 'fender_2', geometry: createBox(1.2, 0.24, 0.22), material: mat.tireRubber, position: [-2.0, 0.18, 3.88] },
    { name: 'fender_3', geometry: createBox(1.2, 0.24, 0.22), material: mat.tireRubber, position: [2.0, 0.18, 3.88] },
    { name: 'fender_4', geometry: createBox(1.2, 0.24, 0.22), material: mat.tireRubber, position: [4.6, 0.18, 3.88] },

    // Exterior timber boardwalk deck (porch + river boarding landing)
    { name: 'deck_outer', geometry: createBox(13.8, 0.14, 7.8), material: mat.teakMid, position: [0, 0.43, 0] },

    // Outer deck safety railings (leaving wide openings at dock gangplank & village boarding deck)
    { name: 'rail_w', geometry: createBox(0.14, 0.78, 7.4), material: mat.teakDark, position: [-6.75, 0.88, 0] },
    { name: 'rail_e', geometry: createBox(0.14, 0.78, 7.4), material: mat.teakDark, position: [6.75, 0.88, 0] },
    { name: 'rail_nw', geometry: createBox(4.6, 0.78, 0.14), material: mat.teakDark, position: [-4.45, 0.88, -3.76] },
    { name: 'rail_ne', geometry: createBox(4.6, 0.78, 0.14), material: mat.teakDark, position: [4.45, 0.88, -3.76] },

    // Low wainscot cabin walls + bright panoramic storefront framing (keeps interior open & airy!)
    { name: 'wall_w_low', geometry: createBox(0.22, 1.05, 5.75), material: mat.plasterWarm, position: [-6.15, 1.02, -0.15] },
    { name: 'wall_w_top', geometry: createBox(0.22, 0.42, 5.75), material: mat.awningGreen, position: [-6.15, 3.4, -0.15] },
    { name: 'wall_e_low', geometry: createBox(0.22, 1.05, 5.75), material: mat.plasterWarm, position: [6.15, 1.02, -0.15] },
    { name: 'wall_e_top', geometry: createBox(0.22, 0.42, 5.75), material: mat.awningGreen, position: [6.15, 3.4, -0.15] },
    { name: 'wall_nw_low', geometry: createBox(4.3, 1.05, 0.22), material: mat.plasterWarm, position: [-4.0, 1.02, -3.0] },
    { name: 'wall_nw_top', geometry: createBox(4.3, 0.42, 0.22), material: mat.awningGreen, position: [-4.0, 3.4, -3.0] },
    { name: 'wall_ne_low', geometry: createBox(4.3, 1.05, 0.22), material: mat.plasterWarm, position: [4.0, 1.02, -3.0] },
    { name: 'wall_ne_top', geometry: createBox(4.3, 0.42, 0.22), material: mat.awningGreen, position: [4.0, 3.4, -3.0] },
    { name: 'wall_sw_low', geometry: createBox(4.3, 1.05, 0.22), material: mat.plasterWarm, position: [-4.0, 1.02, 2.7] },
    { name: 'wall_sw_top', geometry: createBox(4.3, 0.42, 0.22), material: mat.awningGreen, position: [-4.0, 3.4, 2.7] },
    { name: 'wall_se_low', geometry: createBox(4.3, 1.05, 0.22), material: mat.plasterWarm, position: [4.0, 1.02, 2.7] },
    { name: 'wall_se_top', geometry: createBox(4.3, 0.42, 0.22), material: mat.awningGreen, position: [4.0, 3.4, 2.7] },

    // High gabled terracotta roof with wide eaves
    { name: 'roof_ridge', geometry: createBox(14.5, 0.2, 0.34), material: mat.teakDark, position: [0, 4.72, -0.15] },
    { name: 'roof_n', geometry: createBox(14.6, 0.14, 4.55), material: mat.terracottaRoof, position: [0, 4.12, -2.25], rotation: [-0.27, 0, 0] },
    { name: 'roof_s', geometry: createBox(14.6, 0.14, 4.55), material: mat.terracottaRoof, position: [0, 4.12, 1.95], rotation: [0.27, 0, 0] },
    { name: 'fascia_n', geometry: createBox(14.4, 0.32, 0.12), material: mat.awningGreen, position: [0, 3.45, -4.35] },
    { name: 'fascia_s', geometry: createBox(14.4, 0.32, 0.12), material: mat.awningGreen, position: [0, 3.45, 4.05] },
    { name: 'fascia_n_trim', geometry: createBox(14.4, 0.1, 0.14), material: mat.awningAmber, position: [0, 3.26, -4.35] },
    { name: 'fascia_s_trim', geometry: createBox(14.4, 0.1, 0.14), material: mat.awningAmber, position: [0, 3.26, 4.05] },
  ];

  const interiorParts: StaticPartSpec[] = [
    // Crisp interior tiled minimarket floor (slightly proud of outer deck)
    { name: 'floor_tiles', geometry: createBox(12.2, 0.06, 5.7), material: mat.tileFloor, position: [0, 0.51, -0.15] },
    // Warm interior ceiling strip lights
    { name: 'light_strip_w', geometry: createBox(3.4, 0.08, 0.26), material: mat.lampShade, position: [-2.8, 3.65, -0.15] },
    { name: 'light_strip_e', geometry: createBox(3.4, 0.08, 0.26), material: mat.lampShade, position: [2.8, 3.65, -0.15] },

    // INTERIOR MINIMARKET FIXTURES (spacious aisles for 4+ customers!)
    // 1. Checkout counter & POS register desk
    { name: 'checkout_body', geometry: createBox(2.15, 0.94, 0.62), material: mat.teakLight, position: [3.45, 1.01, -1.25] },
    { name: 'checkout_top', geometry: createBox(2.3, 0.08, 0.74), material: mat.teakDark, position: [3.45, 1.5, -1.25] },
    { name: 'checkout_stripe', geometry: createBox(2.17, 0.18, 0.65), material: mat.awningGreen, position: [3.45, 0.84, -1.25] },
    { name: 'pos_monitor', geometry: createBox(0.42, 0.34, 0.1), material: mat.freezerMetal, position: [3.05, 1.72, -1.28], rotation: [0, 0.2, 0] },
    { name: 'pos_stand', geometry: createBox(0.12, 0.18, 0.14), material: mat.teakDark, position: [3.05, 1.58, -1.28] },
    { name: 'checkout_basket', geometry: createBox(0.45, 0.22, 0.35), material: mat.awningAmber, position: [4.12, 1.65, -1.25] },

    // 2. Captain's Helm Pedestal & Ship Bell in NW corner (walk up & press [E] to sail across river!)
    { name: 'helm_pedestal', geometry: createBox(0.46, 0.92, 0.42), material: mat.teakDark, position: [-4.1, 1.0, -2.35] },
    { name: 'helm_cap', geometry: createBox(0.54, 0.08, 0.5), material: mat.awningAmber, position: [-4.1, 1.48, -2.35] },
    { name: 'helm_bell', geometry: createBox(0.22, 0.22, 0.22), material: mat.lampShade, position: [-3.72, 1.58, -2.35] },

    // 3. Gondola Aisle 1 (West-center double-sided shelf)
    { name: 'gondola_1_base', geometry: createBox(0.72, 0.18, 2.45), material: mat.teakDark, position: [-2.85, 0.63, -0.2] },
    { name: 'gondola_1_back', geometry: createBox(0.08, 1.48, 2.42), material: mat.shelfMetal, position: [-2.85, 1.38, -0.2] },
    { name: 'gondola_1_s1', geometry: createBox(0.68, 0.06, 2.4), material: mat.shelfMetal, position: [-2.85, 1.05, -0.2] },
    { name: 'gondola_1_s2', geometry: createBox(0.68, 0.06, 2.4), material: mat.shelfMetal, position: [-2.85, 1.48, -0.2] },
    { name: 'gondola_1_s3', geometry: createBox(0.68, 0.06, 2.4), material: mat.shelfMetal, position: [-2.85, 1.9, -0.2] },

    // 4. Gondola Aisle 2 (Center-east double-sided shelf)
    { name: 'gondola_2_base', geometry: createBox(0.72, 0.18, 2.45), material: mat.teakDark, position: [0.65, 0.63, -0.2] },
    { name: 'gondola_2_back', geometry: createBox(0.08, 1.48, 2.42), material: mat.shelfMetal, position: [0.65, 1.38, -0.2] },
    { name: 'gondola_2_s1', geometry: createBox(0.68, 0.06, 2.4), material: mat.shelfMetal, position: [0.65, 1.05, -0.2] },
    { name: 'gondola_2_s2', geometry: createBox(0.68, 0.06, 2.4), material: mat.shelfMetal, position: [0.65, 1.48, -0.2] },
    { name: 'gondola_2_s3', geometry: createBox(0.68, 0.06, 2.4), material: mat.shelfMetal, position: [0.65, 1.9, -0.2] },

    // 5. West wall fresh produce display rack (fruits & veggies)
    { name: 'produce_rack', geometry: createBox(0.88, 0.78, 3.6), material: mat.teakMid, position: [-5.52, 0.92, -0.2] },
    { name: 'produce_crate_1', geometry: createBox(0.68, 0.24, 0.76), material: mat.crateWood, position: [-5.52, 1.4, -1.35] },
    { name: 'produce_crate_2', geometry: createBox(0.68, 0.24, 0.76), material: mat.crateWood, position: [-5.52, 1.4, -0.45] },
    { name: 'produce_crate_3', geometry: createBox(0.68, 0.24, 0.76), material: mat.crateWood, position: [-5.52, 1.4, 0.45] },
    { name: 'produce_crate_4', geometry: createBox(0.68, 0.24, 0.76), material: mat.crateWood, position: [-5.52, 1.4, 1.35] },

    // 6. East wall refrigerated drinks chiller & boat ice cream chest freezer
    { name: 'chiller_body', geometry: createBox(0.82, 2.15, 1.45), material: mat.freezerMetal, position: [5.56, 1.62, 0.82] },
    { name: 'chiller_glass', geometry: createBox(0.08, 1.65, 1.24), material: mat.chillerGlass, position: [5.12, 1.68, 0.82] },
    { name: 'cooler_chest', geometry: createBox(0.88, 0.86, 0.9), material: mat.freezerMetal, position: [5.53, 0.96, 2.04] },

    // 7. Neat stack of shopping baskets inside south river doorway
    { name: 'basket_stack_s', geometry: createBox(0.55, 0.52, 0.45), material: mat.awningRed, position: [-2.6, 0.8, 2.2] },
  ];

  // Toggleable gangplanks (North bridges Home Dock; South bridges Halte Desa Village Pier)
  const gangplankGeo = createBox(4.0, 0.12, 1.5);
  const gangplankDock = new THREE.Mesh(gangplankGeo, mat.teakLight);
  gangplankDock.name = 'gangplank_dock';
  gangplankDock.position.set(0, 0.45, -4.35);
  group.add(gangplankDock);

  const gangplankVillage = new THREE.Mesh(gangplankGeo, mat.teakLight);
  gangplankVillage.name = 'gangplank_village';
  gangplankVillage.position.set(0, 0.45, 4.15);
  gangplankVillage.visible = false;
  group.add(gangplankVillage);

  // ── LIVE 3D PRODUCT PROPS TIED TO ACTUAL BOAT STOCK ──
  // ONE single InstancedMesh for ALL 16 products (replaces 16 draw calls & 16 materials with 1!)
  interface StockPropSpec {
    productId: string;
    color: number;
    boxSize: [number, number, number];
    slots: Array<[number, number, number]>;
  }
  const stockPropSpecs: StockPropSpec[] = [
    // West produce rack crates
    { productId: 'pisang', color: 0xe8bd31, boxSize: [0.18, 0.12, 0.22], slots: [[-5.64, 1.56, -1.48], [-5.40, 1.56, -1.48], [-5.64, 1.56, -1.22], [-5.40, 1.56, -1.22], [-5.52, 1.68, -1.35], [-5.52, 1.68, -1.16]] },
    { productId: 'jeruk', color: 0xdd7422, boxSize: [0.16, 0.14, 0.16], slots: [[-5.64, 1.56, -0.58], [-5.40, 1.56, -0.58], [-5.64, 1.56, -0.32], [-5.40, 1.56, -0.32], [-5.52, 1.69, -0.45], [-5.52, 1.69, -0.26]] },
    { productId: 'kangkung', color: 0x3f8f47, boxSize: [0.22, 0.13, 0.18], slots: [[-5.64, 1.56, 0.32], [-5.40, 1.56, 0.32], [-5.64, 1.56, 0.58], [-5.40, 1.56, 0.58], [-5.52, 1.68, 0.45], [-5.52, 1.68, 0.62]] },
    { productId: 'cabai', color: 0xcf3e2e, boxSize: [0.16, 0.12, 0.18], slots: [[-5.64, 1.56, 1.22], [-5.40, 1.56, 1.22], [-5.64, 1.56, 1.48], [-5.40, 1.56, 1.48], [-5.52, 1.68, 1.35], [-5.52, 1.68, 1.52]] },

    // Gondola 1 (x = -2.85, lower y=1.18, mid y=1.62, top y=2.04)
    { productId: 'beras', color: 0xe6dcc8, boxSize: [0.24, 0.24, 0.34], slots: [[-3.04, 1.20, -1.0], [-3.04, 1.20, -0.52], [-3.04, 1.20, -0.04], [-3.04, 1.20, 0.44], [-3.04, 1.20, 0.90]] },
    { productId: 'minyak', color: 0xd49d2a, boxSize: [0.2, 0.26, 0.26], slots: [[-2.66, 1.21, -1.0], [-2.66, 1.21, -0.52], [-2.66, 1.21, -0.04], [-2.66, 1.21, 0.44], [-2.66, 1.21, 0.90]] },
    { productId: 'telur', color: 0xcbb292, boxSize: [0.24, 0.18, 0.32], slots: [[-3.04, 1.60, -1.0], [-3.04, 1.60, -0.52], [-3.04, 1.60, -0.04], [-3.04, 1.60, 0.44], [-3.04, 1.60, 0.90]] },
    { productId: 'mie', color: 0xcf5c2c, boxSize: [0.2, 0.22, 0.24], slots: [[-2.66, 1.62, -1.05], [-2.66, 1.62, -0.68], [-2.66, 1.62, -0.31], [-2.66, 1.62, 0.06], [-2.66, 1.62, 0.43], [-2.66, 1.62, 0.80], [-2.66, 1.84, -0.68], [-2.66, 1.84, 0.06]] },
    { productId: 'kerupuk', color: 0xe0c097, boxSize: [0.22, 0.25, 0.28], slots: [[-3.04, 2.05, -1.0], [-3.04, 2.05, -0.52], [-3.04, 2.05, -0.04], [-3.04, 2.05, 0.44], [-3.04, 2.05, 0.90]] },
    { productId: 'biskuit', color: 0x9c6b3b, boxSize: [0.2, 0.22, 0.26], slots: [[-2.66, 2.04, -1.0], [-2.66, 2.04, -0.52], [-2.66, 2.04, -0.04], [-2.66, 2.04, 0.44], [-2.66, 2.04, 0.90]] },

    // Gondola 2 (x = 0.65)
    { productId: 'teh_botol', color: 0x7a3f1f, boxSize: [0.16, 0.26, 0.16], slots: [[0.46, 1.21, -1.02], [0.46, 1.21, -0.62], [0.46, 1.21, -0.22], [0.46, 1.21, 0.18], [0.46, 1.21, 0.58], [0.46, 1.21, 0.96]] },
    { productId: 'air_mineral', color: 0x3e8e9c, boxSize: [0.16, 0.26, 0.16], slots: [[0.84, 1.21, -1.02], [0.84, 1.21, -0.62], [0.84, 1.21, -0.22], [0.84, 1.21, 0.18], [0.84, 1.21, 0.58], [0.84, 1.21, 0.96]] },
    { productId: 'sabun', color: 0x5b8a72, boxSize: [0.2, 0.18, 0.24], slots: [[0.46, 1.60, -0.95], [0.46, 1.60, -0.48], [0.46, 1.60, 0.0], [0.46, 1.60, 0.48], [0.46, 1.60, 0.92]] },
    { productId: 'detergen', color: 0x3c6e91, boxSize: [0.22, 0.26, 0.26], slots: [[0.84, 1.64, -0.95], [0.84, 1.64, -0.48], [0.84, 1.64, 0.0], [0.84, 1.64, 0.48], [0.84, 1.64, 0.92]] },

    // East glass chiller & chest freezer (cold items)
    { productId: 'es_kelapa', color: 0x74b7b8, boxSize: [0.18, 0.2, 0.2], slots: [[5.36, 1.38, 0.52], [5.36, 1.38, 0.82], [5.36, 1.38, 1.12], [5.36, 1.78, 0.52], [5.36, 1.78, 0.82], [5.36, 1.78, 1.12]] },
    { productId: 'es_coklat', color: 0x5a3a29, boxSize: [0.18, 0.2, 0.2], slots: [[5.36, 1.44, 1.84], [5.68, 1.44, 1.84], [5.36, 1.44, 2.20], [5.68, 1.44, 2.20], [5.52, 1.44, 2.02]] },
  ];

  const totalStockSlots = stockPropSpecs.reduce((sum, spec) => sum + spec.slots.length, 0);
  const stockGeo = new THREE.BoxGeometry(1, 1, 1);
  const stockMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 });
  const stockIm = new THREE.InstancedMesh(stockGeo, stockMat, totalStockSlots);
  stockIm.name = 'stock_props_instanced';
  stockIm.userData.skipReflection = true;
  group.add(stockIm);

  let shelfPropsVisible = true;
  let interiorStaticRoot: THREE.Group | null = null;
  const interiorToggleObjects: THREE.Object3D[] = [];
  let shownStockCount = totalStockSlots;
  const stockDisposables: Array<{ dispose: () => void }> = [stockGeo, stockMat];
  const slotDummy = new THREE.Object3D();
  const slotColor = new THREE.Color();

  const packStockInstances = (boatQuantities: Record<string, number> | null) => {
    let writeIdx = 0;
    for (const spec of stockPropSpecs) {
      const limit =
        boatQuantities === null
          ? spec.slots.length
          : Math.min(spec.slots.length, Math.max(0, Math.floor(boatQuantities[spec.productId] ?? 0)));
      if (limit <= 0) continue;
      slotColor.setHex(spec.color);
      for (let i = 0; i < limit; i++) {
        const [x, y, z] = spec.slots[i];
        slotDummy.position.set(x, y, z);
        slotDummy.rotation.set(0, 0, 0);
        slotDummy.scale.set(spec.boxSize[0], spec.boxSize[1], spec.boxSize[2]);
        slotDummy.updateMatrix();
        stockIm.setMatrixAt(writeIdx, slotDummy.matrix);
        stockIm.setColorAt(writeIdx, slotColor);
        writeIdx++;
      }
    }
    shownStockCount = writeIdx;
    stockIm.count = writeIdx;
    stockIm.visible = shelfPropsVisible && writeIdx > 0;
    stockIm.instanceMatrix.needsUpdate = true;
    if (stockIm.instanceColor) stockIm.instanceColor.needsUpdate = true;
    if (boatQuantities === null) {
      stockIm.computeBoundingSphere();
    }
  };
  packStockInstances(null);

  const syncStockVisuals = (boatQuantities: Record<string, number>) => {
    packStockInstances(boatQuantities);
  };

  const applyShelfVisibility = () => {
    if (interiorStaticRoot) interiorStaticRoot.visible = shelfPropsVisible;
    for (const obj of interiorToggleObjects) obj.visible = shelfPropsVisible;
    stockIm.visible = shelfPropsVisible && shownStockCount > 0;
  };

  const setShelfPropsVisible = (visible: boolean) => {
    if (shelfPropsVisible === visible) return;
    shelfPropsVisible = visible;
    applyShelfVisibility();
  };

  const areShelfPropsVisible = () => shelfPropsVisible;

  const exteriorStaticRoot = buildMergedStaticGroup('shop_boat_exterior_static', exteriorParts, false);
  interiorStaticRoot = buildMergedStaticGroup('shop_boat_interior_static', interiorParts, false);
  group.add(exteriorStaticRoot, interiorStaticRoot);

  // Painted bold minimarket signs mounted cleanly outside both eaves
  const signTex = createSignTexture('MINIMARKET APUNG', 'FLOATING GROCERIES · FRESH DAILY', '#1b5c58', '#faf7f2', '#e0a943');
  const signMat = new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.56 });
  const signGeo = createBox(5.6, 0.92, 0.14);

  const signDock = new THREE.Mesh(signGeo, signMat);
  signDock.name = 'sign_dock';
  signDock.position.set(0, 3.62, -4.46);
  signDock.rotation.y = Math.PI;
  group.add(signDock);

  const signRiver = new THREE.Mesh(signGeo, signMat);
  signRiver.name = 'sign_river';
  signRiver.position.set(0, 3.62, 4.16);
  group.add(signRiver);

  const movingParts: MovingPart[] = [];

  // Spinning Captain's Ship Wheel on the helm pedestal (merged cross-spokes = 1 draw call less)
  const helmPivot = new THREE.Group();
  helmPivot.name = 'captains_helm_wheel';
  helmPivot.position.set(-4.1, 1.62, -2.35);
  const wheelRimGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.06, 12);
  const spA = createBox(0.66, 0.04, 0.05).toNonIndexed();
  const spB = createBox(0.05, 0.04, 0.66).toNonIndexed();
  const wheelSpokesGeo = mergeGeometries([spA, spB], false)!;
  spA.dispose();
  spB.dispose();
  const wheelRim = new THREE.Mesh(wheelRimGeo, mat.teakMid);
  const spokes = new THREE.Mesh(wheelSpokesGeo, mat.teakDark);
  helmPivot.add(wheelRim, spokes);
  group.add(helmPivot);
  interiorToggleObjects.push(helmPivot);
  movingParts.push({
    name: 'helmWheel',
    pivot: helmPivot,
    motion: 'spinY',
    trigger: 'travel',
    closedValue: 0,
    openValue: 0,
    currentValue: 0,
  });

  // 1. Sliding glass minimarket doors on BOTH north (dock) and south (village/river) entrances
  // Batched into 2 InstancedMeshes (8 draw calls -> 2!) driven by lightweight empty pivots
  const doorFrameGeo = createBox(1.82, 2.25, 0.08);
  const doorGlassGeo = createBox(1.52, 1.88, 0.1);
  const doorPivots: THREE.Group[] = [];
  const doorFrameIm = new THREE.InstancedMesh(doorFrameGeo, mat.teakDark, 4);
  doorFrameIm.name = 'boat_door_frames_instanced';
  doorFrameIm.frustumCulled = false;
  const doorGlassMat = mat.chillerGlass.clone();
  const DOOR_GLASS_OPEN_COLOR = new THREE.Color(0x99d6e0);
  const DOOR_GLASS_CLOSED_COLOR = new THREE.Color(0x31494f);
  const doorGlassIm = new THREE.InstancedMesh(doorGlassGeo, doorGlassMat, 4);
  doorGlassIm.name = 'boat_door_glass_instanced';
  doorGlassIm.frustumCulled = false;
  group.add(doorFrameIm, doorGlassIm);

  const makeDoor = (name: string, closedX: number, openX: number, pz: number) => {
    const pivot = new THREE.Group();
    pivot.name = name;
    // Bottom of the 2.25m panel sits flush on the deck (local y 0.5) so closed doors seal to the floor
    pivot.position.set(openX, 1.625, pz);
    group.add(pivot);
    doorPivots.push(pivot);
    movingParts.push({
      name,
      pivot,
      motion: 'slideX',
      trigger: 'door',
      doorId: 'boat_doors',
      closedValue: closedX,
      openValue: openX,
      currentValue: openX,
    });
  };
  makeDoor('door_dock_l', -0.9, -2.75, -2.84);
  makeDoor('door_dock_r', 0.9, 2.75, -2.84);
  makeDoor('door_river_l', -0.9, -2.75, 2.54);
  makeDoor('door_river_r', 0.9, 2.75, 2.54);

  // 2. Cash drawer slides out from checkout counter toward cashier
  const drawerPivot = new THREE.Group();
  drawerPivot.name = 'cash_drawer_pivot';
  drawerPivot.position.set(3.45, 1.38, -1.56);
  const drawerGeo = createBox(0.56, 0.16, 0.42);
  const drawerMesh = new THREE.Mesh(drawerGeo, mat.teakDark);
  drawerPivot.add(drawerMesh);
  group.add(drawerPivot);
  interiorToggleObjects.push(drawerPivot);
  movingParts.push({
    name: 'cashDrawer',
    pivot: drawerPivot,
    motion: 'slideZ',
    trigger: 'interact',
    closedValue: -1.56,
    openValue: -1.86,
    currentValue: -1.56,
  });

  // 3. Four swaying warm lanterns batched into 2 InstancedMeshes (8 draw calls -> 2!)
  const lanternCoords: [number, number, number][] = [
    [-5.9, 3.05, -3.55],
    [5.9, 3.05, -3.55],
    [-5.9, 3.05, 3.35],
    [5.9, 3.05, 3.35],
  ];
  const cordGeo = createBox(0.03, 0.28, 0.03);
  cordGeo.translate(0, -0.14, 0);
  const bulbGeo = new THREE.CylinderGeometry(0.16, 0.13, 0.3, 8);
  bulbGeo.translate(0, -0.35, 0);
  const lanternCordsIm = new THREE.InstancedMesh(cordGeo, mat.teakDark, lanternCoords.length);
  lanternCordsIm.name = 'lantern_cords_instanced';
  const lanternBulbsIm = new THREE.InstancedMesh(bulbGeo, mat.lanternGlow, lanternCoords.length);
  lanternBulbsIm.name = 'lantern_bulbs_instanced';
  lanternCordsIm.frustumCulled = false;
  lanternBulbsIm.frustumCulled = false;
  group.add(lanternCordsIm, lanternBulbsIm);

  const lanternDummy = new THREE.Object3D();
  const updateDynamicInstances = (elapsed: number) => {
    const angle = Math.sin(elapsed * 2.1) * 0.1;
    for (let i = 0; i < lanternCoords.length; i++) {
      const [lx, ly, lz] = lanternCoords[i];
      lanternDummy.position.set(lx, ly, lz);
      lanternDummy.rotation.set(0, 0, angle);
      lanternDummy.scale.setScalar(1);
      lanternDummy.updateMatrix();
      lanternCordsIm.setMatrixAt(i, lanternDummy.matrix);
      lanternBulbsIm.setMatrixAt(i, lanternDummy.matrix);
    }
    lanternCordsIm.instanceMatrix.needsUpdate = true;
    lanternBulbsIm.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < doorPivots.length; i++) {
      const p = doorPivots[i];
      lanternDummy.position.set(p.position.x, p.position.y, p.position.z);
      lanternDummy.rotation.set(0, 0, 0);
      lanternDummy.scale.setScalar(1);
      lanternDummy.updateMatrix();
      doorFrameIm.setMatrixAt(i, lanternDummy.matrix);
      lanternDummy.position.y = p.position.y + 0.04;
      lanternDummy.updateMatrix();
      doorGlassIm.setMatrixAt(i, lanternDummy.matrix);
    }
    doorFrameIm.instanceMatrix.needsUpdate = true;
    doorGlassIm.instanceMatrix.needsUpdate = true;
  };
  updateDynamicInstances(0);

  // Roll-down window shutters covering the 6 open-air storefront window bands when market closes,
  // plus 2 transom shutters that seal the strip above the north (dock) & south (river) doorways
  const SHUTTER_TOP = 3.2;
  const WINDOW_SHUTTER_H = SHUTTER_TOP - 1.54;
  const TRANSOM_SHUTTER_H = SHUTTER_TOP - 2.73;
  const shutterSpecs: Array<{ x: number; z: number; sx: number; sz: number; h: number }> = [
    { x: -6.285, z: -0.15, sx: 0.05, sz: 5.75, h: WINDOW_SHUTTER_H },
    { x: 6.285, z: -0.15, sx: 0.05, sz: 5.75, h: WINDOW_SHUTTER_H },
    { x: -4.0, z: -3.135, sx: 4.3, sz: 0.05, h: WINDOW_SHUTTER_H },
    { x: 4.0, z: -3.135, sx: 4.3, sz: 0.05, h: WINDOW_SHUTTER_H },
    { x: -4.0, z: 2.855, sx: 4.3, sz: 0.05, h: WINDOW_SHUTTER_H },
    { x: 4.0, z: 2.855, sx: 4.3, sz: 0.05, h: WINDOW_SHUTTER_H },
    // Transom shutters span the full recess from outer wall plane back to the door frames
    // so no sightline slips over the door tops when closed
    { x: 0, z: -2.98, sx: 3.56, sz: 0.36, h: TRANSOM_SHUTTER_H },
    { x: 0, z: 2.68, sx: 3.56, sz: 0.36, h: TRANSOM_SHUTTER_H },
  ];
  const shutterGeo = createBox(1, 1, 1);
  const shutterCanvas = document.createElement('canvas');
  shutterCanvas.width = 64;
  shutterCanvas.height = 64;
  const sctx = shutterCanvas.getContext('2d');
  if (sctx) {
    sctx.fillStyle = '#ffffff';
    sctx.fillRect(0, 0, 64, 64);
    for (let y = 0; y < 64; y += 8) {
      sctx.fillStyle = '#bdbdbd';
      sctx.fillRect(0, y, 64, 2);
      sctx.fillStyle = '#ececec';
      sctx.fillRect(0, y + 2, 64, 1);
    }
  }
  const shutterTex = new THREE.CanvasTexture(shutterCanvas);
  shutterTex.wrapS = THREE.RepeatWrapping;
  shutterTex.wrapT = THREE.RepeatWrapping;
  shutterTex.repeat.set(1, 14);
  shutterTex.colorSpace = THREE.SRGBColorSpace;
  const shutterMat = new THREE.MeshStandardMaterial({
    map: shutterTex,
    color: 0x2b7a70,
    roughness: 0.62,
    metalness: 0.14,
  });
  const shutterIm = new THREE.InstancedMesh(shutterGeo, shutterMat, shutterSpecs.length);
  shutterIm.name = 'boat_window_shutters_instanced';
  shutterIm.frustumCulled = false;
  group.add(shutterIm);

  let shutterProgress = 1;
  let shutterInit = false;
  const shutterDummy = new THREE.Object3D();
  const updateShutterInstances = () => {
    // Closed doors frost & darken the glass so the shut shop reads as closed from outside
    const closed = shutterProgress;
    doorGlassMat.opacity = 0.55 + 0.37 * closed;
    doorGlassMat.roughness = 0.14 + 0.46 * closed;
    doorGlassMat.color.lerpColors(DOOR_GLASS_OPEN_COLOR, DOOR_GLASS_CLOSED_COLOR, closed);

    shutterIm.visible = shutterProgress > 0.005;
    if (!shutterIm.visible) return;
    for (let i = 0; i < shutterSpecs.length; i++) {
      const s = shutterSpecs[i];
      const h = Math.max(0.001, s.h * shutterProgress);
      shutterDummy.position.set(s.x, SHUTTER_TOP - h / 2, s.z);
      shutterDummy.rotation.set(0, 0, 0);
      shutterDummy.scale.set(s.sx, h, s.sz);
      shutterDummy.updateMatrix();
      shutterIm.setMatrixAt(i, shutterDummy.matrix);
    }
    shutterIm.instanceMatrix.needsUpdate = true;
  };
  updateShutterInstances();

  const setMarketShuttersOpen = (open: boolean, dt: number) => {
    const target = open ? 0 : 1;
    if (!shutterInit) {
      shutterProgress = target;
      shutterInit = true;
    } else {
      shutterProgress = THREE.MathUtils.damp(shutterProgress, target, 9, dt);
      if (Math.abs(shutterProgress - target) < 0.002) shutterProgress = target;
    }
    updateShutterInstances();
  };

  // Warm tungsten interior & porch lights (physical units for cozy dusk/night glow)
  const interiorLight = new THREE.PointLight(0xffcb78, 0, 18, 1.45);
  interiorLight.position.set(0, 3.25, -0.15);
  group.add(interiorLight);

  const porchLight = new THREE.PointLight(0xffb457, 0, 14, 1.5);
  porchLight.position.set(0, 2.88, 3.35);
  group.add(porchLight);

  const dockPorchLight = new THREE.PointLight(0xffb457, 0, 14, 1.5);
  dockPorchLight.position.set(0, 2.88, -3.55);
  group.add(dockPorchLight);

  const setNightGlow = (glow: number, elapsed: number) => {
    const g = Math.max(0, Math.min(1.25, glow));
    const flicker = 1 + Math.sin(elapsed * 5.1) * 0.035 + Math.sin(elapsed * 11.3) * 0.015;
    // Dim interior lighting when the shutters are down so the closed shop looks dark inside
    interiorLight.intensity = g * 20.0 * (1 - 0.8 * shutterProgress);
    porchLight.intensity = g * 12.0 * flicker;
    dockPorchLight.intensity = g * 10.5 * flicker;
    updateDynamicInstances(elapsed);
  };

  const setStop = (stop: BoatStop) => {
    gangplankDock.visible = stop === 'dock';
    gangplankVillage.visible = stop === 'village';
  };
  setStop('dock');

  return {
    group,
    movingParts,
    colliders: buildShopBoatColliders(ox, oz, 'dock'),
    interactions: buildShopBoatInteractions(ox, oz, 'dock'),
    setStop,
    syncStockVisuals,
    setShelfPropsVisible,
    areShelfPropsVisible,
    setNightGlow,
    setMarketShuttersOpen,
    dispose: () => {
      shutterGeo.dispose();
      shutterTex.dispose();
      shutterMat.dispose();
      doorGlassMat.dispose();
      gangplankGeo.dispose();
      wheelRimGeo.dispose();
      wheelSpokesGeo.dispose();
      doorFrameGeo.dispose();
      doorGlassGeo.dispose();
      drawerGeo.dispose();
      cordGeo.dispose();
      bulbGeo.dispose();
      signTex.dispose();
      signMat.dispose();
      signGeo.dispose();
      stockDisposables.forEach((d) => d.dispose());
    },
  };
}
