import type { InteractionZone, WorldCollider } from '../../../shared/collision';
import { SUPPLIER_WORLD, WAREHOUSE_BIKE_BAY } from '../../../shared/supplierLocations';
import type { SupplierId } from '../../../shared/types';

export interface StallTablePlan {
  id: string;
  x: number;
  z: number;
  w: number;
  d: number;
  canopy: 'red' | 'amber' | 'green';
  goods: 'fruit' | 'veg' | 'pantry';
}

export interface PropBoxPlan {
  id: string;
  x: number;
  z: number;
  w: number;
  d: number;
  maxY: number;
}

const boxCollider = (
  id: string,
  label: string,
  tag: WorldCollider['tag'],
  cx: number,
  cz: number,
  w: number,
  d: number,
  maxY: number
): WorldCollider => ({
  id,
  label,
  solid: true,
  tag,
  shape: { kind: 'aabb', minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2, minY: 0, maxY },
});

// ── Local Market (Pasar Pagi) ────────────────────────────────────────────────
export const PASAR_HALL = {
  cx: SUPPLIER_WORLD.pasar.center.x, // -40
  cz: -27.3,
  w: 12,
  d: 11.4,
  wallH: 3.4,
} as const;

export const PASAR_COUNTER_BOX = {
  x: SUPPLIER_WORLD.pasar.counter.x, // -40
  z: -20.4,
  w: 4.4,
  d: 1.0,
  h: 0.95,
} as const;

export const PASAR_STALLS: StallTablePlan[] = [
  { id: 'pasar_stall_l1', x: -43.2, z: -23.6, w: 2.8, d: 1.4, canopy: 'red', goods: 'fruit' },
  { id: 'pasar_stall_l2', x: -43.2, z: -26.2, w: 2.8, d: 1.4, canopy: 'amber', goods: 'veg' },
  { id: 'pasar_stall_l3', x: -43.2, z: -28.8, w: 2.8, d: 1.4, canopy: 'green', goods: 'fruit' },
  { id: 'pasar_stall_r1', x: -36.8, z: -23.6, w: 2.8, d: 1.4, canopy: 'green', goods: 'pantry' },
  { id: 'pasar_stall_r2', x: -36.8, z: -26.2, w: 2.8, d: 1.4, canopy: 'amber', goods: 'veg' },
  { id: 'pasar_stall_r3', x: -36.8, z: -28.8, w: 2.8, d: 1.4, canopy: 'red', goods: 'pantry' },
  { id: 'pasar_stall_w1', x: -50.0, z: -25.0, w: 2.6, d: 1.6, canopy: 'amber', goods: 'fruit' },
  { id: 'pasar_stall_w2', x: -50.0, z: -30.0, w: 2.6, d: 1.6, canopy: 'green', goods: 'veg' },
  { id: 'pasar_stall_e1', x: -30.0, z: -25.0, w: 2.6, d: 1.6, canopy: 'red', goods: 'pantry' },
  { id: 'pasar_stall_e2', x: -30.0, z: -30.0, w: 2.6, d: 1.6, canopy: 'green', goods: 'fruit' },
];

export const PASAR_EAVE_POSTS: ReadonlyArray<readonly [number, number]> = [
  [-44.3, -21.8],
  [-35.7, -21.8],
];

// ── Local Farmer (Kebun Pak Hasan) ───────────────────────────────────────────
export const FARMER_SHED = {
  cx: SUPPLIER_WORLD.farmer.center.x - 0.8, // -0.8 aligned with farm road & counter
  cz: -83.6,
  w: 10.6,
  d: 5.8,
  wallH: 3.2,
} as const;

export const FARMER_COUNTER_BOX = {
  x: SUPPLIER_WORLD.farmer.counter.x, // -0.8
  z: -80.2,
  w: 3.8,
  d: 1.0,
  h: 0.95,
} as const;

export const FARMER_SHOP_TABLES: ReadonlyArray<{ id: string; x: number; z: number; w: number; d: number }> = [
  { id: 'farmer_table_l', x: -4.6, z: -83.5, w: 1.6, d: 3.0 },
  { id: 'farmer_table_r', x: 3.0, z: -83.5, w: 1.6, d: 3.0 },
];

export const FARMER_GATE = {
  leftX: -4.8,
  rightX: 3.2,
  z: -75.2,
  beamY: 3.8,
} as const;

export const FARMER_FIELD_BOUNDS = {
  west: { minX: -16.2, maxX: -6.4, minZ: -104, maxZ: -75.5 },
  east: { minX: 4.8, maxX: 14.6, minZ: -104, maxZ: -75.5 },
} as const;

export const FARMER_BARN = { x: 9.6, z: -99.2, w: 6.2, d: 5.8, h: 3.6 } as const;

export const FARMER_CRATE_STACKS: PropBoxPlan[] = [
  { id: 'farmer_crates_l', x: -3.9, z: -78.8, w: 1.2, d: 1.2, maxY: 1.4 },
  { id: 'farmer_crates_r', x: 2.3, z: -78.8, w: 1.2, d: 1.2, maxY: 1.2 },
];

export const FARMER_SHADE_TREES: ReadonlyArray<{ x: number; z: number; r: number }> = [
  { x: -15.5, z: -72.5, r: 0.36 },
  { x: 14.5, z: -72.5, r: 0.36 },
  { x: -15.0, z: -107.5, r: 0.36 },
  { x: 13.5, z: -107.5, r: 0.36 },
];

// ── City Wholesaler (Grosir Kota) storefront additions ───────────────────────
export const WHOLESALER_COUNTER_BOX = {
  x: SUPPLIER_WORLD.wholesaler.counter.x, // 64.6
  z: SUPPLIER_WORLD.wholesaler.counter.z - 1.6, // -21.2
  w: 4.2,
  d: 0.9,
  h: 0.95,
} as const;

export const WHOLESALER_CANOPY_POSTS: ReadonlyArray<readonly [number, number]> = [
  [62.4, -17.6],
  [66.8, -17.6],
];

export const WHOLESALER_PALLET_STACK: PropBoxPlan = {
  id: 'ws_pallet_stack',
  x: 60.85,
  z: -21.2,
  w: 2.1,
  d: 1.8,
  maxY: 2.2,
};

export const WHOLESALER_ATTENDANT = { x: 67.8, z: -20.2, yaw: -0.45 } as const;

export function buildWholesalerShopColliders(): WorldCollider[] {
  return [
    boxCollider('ws_shop_counter', 'Grosir Kota counter', 'furniture', WHOLESALER_COUNTER_BOX.x, WHOLESALER_COUNTER_BOX.z, WHOLESALER_COUNTER_BOX.w, WHOLESALER_COUNTER_BOX.d, WHOLESALER_COUNTER_BOX.h),
    boxCollider(WHOLESALER_PALLET_STACK.id, 'Wholesale cartons', 'prop', WHOLESALER_PALLET_STACK.x, WHOLESALER_PALLET_STACK.z, WHOLESALER_PALLET_STACK.w, WHOLESALER_PALLET_STACK.d, WHOLESALER_PALLET_STACK.maxY),
    ...WHOLESALER_CANOPY_POSTS.map(([x, z], i): WorldCollider => ({
      id: `ws_canopy_post_${i}`,
      label: 'Canopy post',
      solid: true,
      tag: 'prop',
      shape: { kind: 'circle', cx: x, cz: z, radius: 0.14, minY: 0, maxY: 3.4 },
    })),
  ];
}

export function buildSupplierCompoundColliders(): WorldCollider[] {
  const out: WorldCollider[] = [];
  const pasarLeft = PASAR_HALL.cx - PASAR_HALL.w / 2;
  const pasarRight = PASAR_HALL.cx + PASAR_HALL.w / 2;
  const pasarBack = PASAR_HALL.cz - PASAR_HALL.d / 2;
  const pasarFront = PASAR_HALL.cz + PASAR_HALL.d / 2;

  out.push(
    boxCollider('pasar_wall_back', 'Market hall back wall', 'wall', PASAR_HALL.cx, pasarBack, PASAR_HALL.w, 0.3, PASAR_HALL.wallH),
    boxCollider('pasar_wall_left', 'Market hall side wall', 'wall', pasarLeft + 0.15, PASAR_HALL.cz, 0.3, PASAR_HALL.d, PASAR_HALL.wallH),
    boxCollider('pasar_wall_right', 'Market hall side wall', 'wall', pasarRight - 0.15, PASAR_HALL.cz, 0.3, PASAR_HALL.d, PASAR_HALL.wallH),
    boxCollider('pasar_counter', 'Pasar Pagi counter', 'furniture', PASAR_COUNTER_BOX.x, PASAR_COUNTER_BOX.z, PASAR_COUNTER_BOX.w, PASAR_COUNTER_BOX.d, PASAR_COUNTER_BOX.h)
  );
  for (const s of PASAR_STALLS) {
    out.push(boxCollider(s.id, 'Market stall table', 'furniture', s.x, s.z, s.w, s.d, 0.95));
  }
  PASAR_EAVE_POSTS.forEach(([x, z], i) => {
    out.push({
      id: `pasar_eave_post_${i}`,
      label: 'Pavilion post',
      solid: true,
      tag: 'prop',
      shape: { kind: 'circle', cx: x, cz: z, radius: 0.15, minY: 0, maxY: 3.6 },
    });
  });

  const farmLeft = FARMER_SHED.cx - FARMER_SHED.w / 2;
  const farmRight = FARMER_SHED.cx + FARMER_SHED.w / 2;
  const farmBack = FARMER_SHED.cz - FARMER_SHED.d / 2;
  out.push(
    boxCollider('farmer_wall_back', 'Farm shop back wall', 'wall', FARMER_SHED.cx, farmBack, FARMER_SHED.w, 0.3, FARMER_SHED.wallH),
    boxCollider('farmer_wall_left', 'Farm shop side wall', 'wall', farmLeft + 0.15, FARMER_SHED.cz, 0.3, FARMER_SHED.d, FARMER_SHED.wallH),
    boxCollider('farmer_wall_right', 'Farm shop side wall', 'wall', farmRight - 0.15, FARMER_SHED.cz, 0.3, FARMER_SHED.d, FARMER_SHED.wallH),
    boxCollider('farmer_counter', 'Farm harvest counter', 'furniture', FARMER_COUNTER_BOX.x, FARMER_COUNTER_BOX.z, FARMER_COUNTER_BOX.w, FARMER_COUNTER_BOX.d, FARMER_COUNTER_BOX.h)
  );
  for (const t of FARMER_SHOP_TABLES) {
    out.push(boxCollider(t.id, 'Farm produce table', 'furniture', t.x, t.z, t.w, t.d, 0.95));
  }
  for (const [id, gx] of [
    ['farmer_gate_l', FARMER_GATE.leftX],
    ['farmer_gate_r', FARMER_GATE.rightX],
  ] as const) {
    out.push({
      id,
      label: 'Farm gate post',
      solid: true,
      tag: 'prop',
      shape: { kind: 'circle', cx: gx, cz: FARMER_GATE.z, radius: 0.24, minY: 0, maxY: 4.0 },
    });
  }
  out.push(
    boxCollider('farmer_field_west', 'Cultivated farm beds', 'prop', (FARMER_FIELD_BOUNDS.west.minX + FARMER_FIELD_BOUNDS.west.maxX) / 2, (FARMER_FIELD_BOUNDS.west.minZ + FARMER_FIELD_BOUNDS.west.maxZ) / 2, FARMER_FIELD_BOUNDS.west.maxX - FARMER_FIELD_BOUNDS.west.minX, FARMER_FIELD_BOUNDS.west.maxZ - FARMER_FIELD_BOUNDS.west.minZ, 1.4),
    boxCollider('farmer_field_east', 'Cultivated farm beds', 'prop', (FARMER_FIELD_BOUNDS.east.minX + FARMER_FIELD_BOUNDS.east.maxX) / 2, (FARMER_FIELD_BOUNDS.east.minZ + FARMER_FIELD_BOUNDS.east.maxZ) / 2, FARMER_FIELD_BOUNDS.east.maxX - FARMER_FIELD_BOUNDS.east.minX, FARMER_FIELD_BOUNDS.east.maxZ - FARMER_FIELD_BOUNDS.east.minZ, 1.4)
  );
  for (const c of FARMER_CRATE_STACKS) {
    out.push(boxCollider(c.id, 'Harvest crates', 'prop', c.x, c.z, c.w, c.d, c.maxY));
  }
  FARMER_SHADE_TREES.forEach((t, i) => {
    out.push({
      id: `farmer_shade_tree_${i}`,
      label: 'Farm shade tree trunk',
      solid: true,
      tag: 'prop',
      shape: { kind: 'circle', cx: t.x, cz: t.z, radius: t.r, minY: 0, maxY: 3.5 },
    });
  });

  return out;
}

export function buildSupplierShopInteraction(id: SupplierId): InteractionZone {
  const site = SUPPLIER_WORLD[id];
  return {
    id: `zone_${id}_shop`,
    label: `${site.mapLabel} Counter`,
    hint: `Press E to shop at ${site.signTitle} · goods load onto your motorbike`,
    cx: site.counter.x,
    cz: site.counter.z,
    radius: site.shopRadius,
    action: 'supplier',
    supplierId: id,
  };
}

export function buildSupplierShopInteractions(): InteractionZone[] {
  return (['pasar', 'farmer', 'wholesaler'] as const).map(buildSupplierShopInteraction);
}

export function buildWarehouseBikeBayZone(): InteractionZone {
  return {
    id: 'zone_bike_unload',
    label: 'Motorbike Unloading Bay',
    hint: 'Press E to open warehouse stock & unload motorbike cargo',
    cx: WAREHOUSE_BIKE_BAY.x - 1.5,
    cz: WAREHOUSE_BIKE_BAY.z - 1.6,
    radius: 2.9,
    action: 'warehouse',
  };
}

export function buildRoadsideSignColliders(): WorldCollider[] {
  return [
    {
      id: 'road_sign_junction',
      label: 'Direction signpost',
      solid: true,
      tag: 'prop',
      shape: { kind: 'circle', cx: 3.0, cz: -17.6, radius: 0.16, minY: 0, maxY: 3.4 },
    },
  ];
}
