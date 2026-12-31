import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SpatialGrid,
  moveWithCollisions,
  type InteractionZone,
  type WorldCollider,
} from '../../../shared/collision';
import {
  BIKE_HOME,
  MAIN_ROAD_WIDTH,
  MAIN_ROAD_Z,
  SUPPLIER_WORLD,
  SUPPLIER_WORLD_LIST,
  WAREHOUSE_BIKE_BAY,
  WORLD_LIMITS,
  isNearSupplierCounter,
  isNearWarehouseBikeBay,
} from '../../../shared/supplierLocations';
import { BOAT_DOCK_Z } from '../../../shared/calendar';
import { buildShopBoatColliders } from './shopBoat';
import { ALL_BROAD_TREE_PLACEMENTS, buildBroadTreeTrunkColliders } from './broadTrees';
import {
  WHOLESALER_ATTENDANT,
  buildRoadsideSignColliders,
  buildSupplierCompoundColliders,
  buildSupplierShopInteraction,
  buildWarehouseBikeBayZone,
  buildWholesalerShopColliders,
} from './supplierPlan';

const aabb = (
  id: string,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  maxY = 3.0
): WorldCollider => ({
  id,
  label: id,
  solid: true,
  tag: 'wall',
  shape: { kind: 'aabb', minX, maxX, minZ, maxZ, minY: 0, maxY },
});

const circle = (id: string, cx: number, cz: number, radius: number): WorldCollider => ({
  id,
  label: id,
  solid: true,
  tag: 'prop',
  shape: { kind: 'circle', cx, cz, radius, minY: 0, maxY: 4.5 },
});

/** Near-bank colliders mirroring worldLayout.ts, house.ts, warehouse.ts, village.ts & foliage.ts. */
function buildNearBankGrid(): SpatialGrid {
  const grid = new SpatialGrid(6);
  const cols: WorldCollider[] = [
    aabb('river_left', -96, -8.35, 0.75, 2.8),
    aabb('river_right', 8.35, 96, 0.75, 2.8),
    aabb('dock_edge_l', -8.4, -1.96, 1.72, 2.45),
    aabb('dock_edge_r', 1.96, 8.4, 1.72, 2.45),
    aabb('bound_north', -96, 96, -113.2, -111.9),
    aabb('bound_west', -95.5, -94.0, -113.2, 2.8),
    aabb('bound_east', 94.0, 95.5, -113.2, 2.8),
    // House at (-8.5, -6.2) outer walls
    aabb('house_back', -11.6, -5.4, -8.65, -8.25),
    aabb('house_left', -11.6, -11.25, -8.65, -3.75),
    aabb('house_right', -5.75, -5.4, -8.65, -3.75),
    aabb('house_front_l', -11.6, -9.35, -4.15, -3.75),
    aabb('house_front_r', -7.65, -5.4, -4.15, -3.75),
    // Warehouse at (7.5, -6.2) outer walls
    aabb('wh_back', 4.0, 11.0, -8.95, -8.55),
    aabb('wh_left', 4.0, 4.38, -8.95, -3.45),
    aabb('wh_right', 10.62, 11.0, -8.95, -3.45),
    aabb('wh_front_l', 4.0, 6.35, -3.85, -3.45),
    aabb('wh_front_r', 8.65, 11.0, -3.85, -3.45),
    // Neighbor stilt houses (village.ts nearHouses footprint incl. porch)
    aabb('village_house_0', -21.02, -15.38, -9.24, -4.16),
    aabb('village_house_1', -28.02, -22.78, -9.64, -4.86),
    aabb('village_house_2', 23.98, 29.62, -9.04, -3.96),
    aabb('village_house_3', 31.18, 36.42, -9.44, -4.66),
    aabb('village_balai', -18.7, -14.9, -2.5, 0.7),
    aabb('village_kopi', -12.65, -10.15, -1.8, -0.15),
    aabb('dock_bell_base', -2.8, -2.4, 1.2, 1.6),
    ...[-22, -13.5, 13.8, 22.8, 30.2].map((fx) =>
      aabb(`village_fence_${fx}`, fx - 1.48, fx + 1.48, -10.42, -10.18, 1.0)
    ),
    ...[
      [-14.2, -2.8],
      [-6.6, -1.6],
      [6.6, -1.6],
      [13.8, -2.8],
      [22.5, -2.8],
      [-21.2, -2.8],
    ].map(([lx, lz], i) => circle(`village_lamp_${i}`, lx, lz, 0.18)),
    ...[
      [-29, -2.5],
      [-22.2, -1.5],
      [-14.2, -1.2],
      [-20.5, -16.8],
      [-11.5, -17.0],
      [-4.8, -17.2],
      [4.6, -16.9],
      [13.8, -16.5],
      [22.5, -2.0],
      [30.5, -1.6],
      [24.5, -16.6],
    ].map(([px, pz], i) => circle(`palm_${i}`, px, pz, 0.42)),
    aabb('crate_stack_a', -4.66, -3.94, -0.76, -0.04, 1.3),
    aabb('crate_stack_b', -4.66, -3.94, 0.09, 0.81, 1.3),
    aabb('crate_stack_c', 4.04, 4.76, -0.71, 0.01, 1.3),
    aabb('crate_stack_d', 4.04, 4.76, 0.12, 0.84, 1.3),
    // Wholesaler depot shell at (68, -25)
    aabb('ws_body', 68 - 3.6, 68 + 3.6, -25 - 2.65, -25 + 2.4, 6.0),
    ...buildWholesalerShopColliders(),
    ...buildSupplierCompoundColliders(),
    ...buildRoadsideSignColliders(),
    ...buildBroadTreeTrunkColliders(ALL_BROAD_TREE_PLACEMENTS),
    ...buildShopBoatColliders(0, BOAT_DOCK_Z, 'dock').filter((c) => !c.doorId),
  ];
  for (const c of cols) grid.add(c);
  return grid;
}

function pointClearance(x: number, z: number, grid: SpatialGrid): number {
  let best = Infinity;
  for (const c of grid.query(x - 4, z - 4, x + 4, z + 4)) {
    if (!c.solid) continue;
    if (c.shape.kind === 'aabb') {
      const dx = Math.max(c.shape.minX - x, 0, x - c.shape.maxX);
      const dz = Math.max(c.shape.minZ - z, 0, z - c.shape.maxZ);
      best = Math.min(best, Math.hypot(dx, dz));
    } else {
      best = Math.min(best, Math.hypot(x - c.shape.cx, z - c.shape.cz) - c.shape.radius);
    }
  }
  return best;
}

interface RideResult {
  x: number;
  z: number;
  reached: boolean;
}

/** Simulate straight-to-waypoint motorbike steering with slide collision response. */
function rideSegment(
  grid: SpatialGrid,
  startX: number,
  startZ: number,
  targetX: number,
  targetZ: number,
  arriveWhen: (x: number, z: number) => boolean,
  stopRadius = 0.6
): RideResult {
  let x = startX;
  let z = startZ;
  const openDoors = new Set<string>();
  const dynamic = [{ cx: WHOLESALER_ATTENDANT.x, cz: WHOLESALER_ATTENDANT.z, radius: 0.42 }];
  let stuckSteps = 0;

  for (let i = 0; i < 4000; i++) {
    if (arriveWhen(x, z)) return { x, z, reached: true };
    const dx = targetX - x;
    const dz = targetZ - z;
    const dist = Math.hypot(dx, dz);
    if (dist <= stopRadius) return { x, z, reached: true };

    const stepLen = Math.min(0.14, dist);
    const res = moveWithCollisions(x, z, (dx / dist) * stepLen, (dz / dist) * stepLen, 0.72, grid, openDoors, dynamic);
    const moved = Math.hypot(res.x - x, res.z - z);
    x = res.x;
    z = res.z;
    if (moved < 0.008) stuckSteps++;
    else stuckSteps = 0;
    if (stuckSteps > 30) {
      if (arriveWhen(x, z)) return { x, z, reached: true };
      return { x, z, reached: false };
    }
  }
  return { x, z, reached: arriveWhen(x, z) };
}

function rideWaypoints(
  grid: SpatialGrid,
  start: { x: number; z: number },
  waypoints: ReadonlyArray<readonly [number, number]>,
  arriveFinal: (x: number, z: number) => boolean
): RideResult {
  let cur = { x: start.x, z: start.z };
  for (let i = 0; i < waypoints.length; i++) {
    const [wx, wz] = waypoints[i];
    const last = i === waypoints.length - 1;
    const res = rideSegment(grid, cur.x, cur.z, wx, wz, last ? arriveFinal : (x, z) => Math.hypot(x - wx, z - wz) < 1.1, last ? 0.6 : 1.1);
    if (!res.reached) return res;
    cur = res;
  }
  return { x: cur.x, z: cur.z, reached: arriveFinal(cur.x, cur.z) };
}

test('supplier shop zones and bike unloading zone sit in clear walkable space', () => {
  const grid = buildNearBankGrid();
  for (const site of SUPPLIER_WORLD_LIST) {
    const zone: InteractionZone = buildSupplierShopInteraction(site.id);
    assert.equal(zone.action, 'supplier');
    assert.equal(zone.supplierId, site.id);
    assert.ok(zone.radius <= site.purchaseRadius);

    // Counter point itself may lie inside the counter body, but a standing spot inside shopRadius must exist
    let standingSpotFound = false;
    for (const r of [1.0, 1.4, 1.8, 2.3]) {
      for (let a = 0; a < 16; a++) {
        const ang = (a / 16) * Math.PI * 2;
        const sx = site.counter.x + Math.cos(ang) * r;
        const sz = site.counter.z + Math.sin(ang) * r;
        if (Math.hypot(sx - site.counter.x, sz - site.counter.z) <= site.shopRadius && pointClearance(sx, sz, grid) >= 0.4) {
          standingSpotFound = true;
        }
      }
    }
    assert.ok(standingSpotFound, `${site.id} counter has a free standing spot within shopRadius`);
  }

  const bayZone = buildWarehouseBikeBayZone();
  assert.equal(bayZone.action, 'warehouse');
  assert.ok(pointClearance(bayZone.cx, bayZone.cz, grid) >= 0.38, 'bike bay zone center is walkable');
  assert.ok(isNearWarehouseBikeBay(bayZone.cx, bayZone.cz, false));
  assert.ok(isNearWarehouseBikeBay(WAREHOUSE_BIKE_BAY.bikeParking.x, WAREHOUSE_BIKE_BAY.bikeParking.z, true));
  assert.ok(pointClearance(WAREHOUSE_BIKE_BAY.bikeParking.x, WAREHOUSE_BIKE_BAY.bikeParking.z, grid) >= 0.72);

  assert.ok(pointClearance(WHOLESALER_ATTENDANT.x, WHOLESALER_ATTENDANT.z, grid) >= 0.42, 'attendant outside solids');
  assert.ok(pointClearance(BIKE_HOME.x, BIKE_HOME.z, grid) >= 0.72, 'bike home spawn is clear for bike radius');
});

test('wholesaler shop zone is disjoint from goods lift zone', () => {
  const shop = buildSupplierShopInteraction('wholesaler');
  const liftZone = { x: 68 + 2.35, z: -25 + 3.25, r: 2.3 };
  const d = Math.hypot(shop.cx - liftZone.x, shop.cz - liftZone.z);
  assert.ok(d > shop.radius + liftZone.r, `zones overlap (dist=${d.toFixed(2)})`);
});

test('motorbike can ride from home along main/farm roads to every supplier counter and haul back to warehouse bay', () => {
  const grid = buildNearBankGrid();
  const bayApproach: Array<readonly [number, number]> = [
    [2.8, MAIN_ROAD_Z],
    [WAREHOUSE_BIKE_BAY.bikeParking.x, WAREHOUSE_BIKE_BAY.bikeParking.z],
  ];
  const bayDone = (x: number, z: number) => isNearWarehouseBikeBay(x, z, true);

  for (const site of SUPPLIER_WORLD_LIST) {
    const outbound = rideWaypoints(grid, BIKE_HOME, site.route, (x, z) =>
      isNearSupplierCounter(site.id, x, z) && Math.hypot(x - site.counter.x, z - site.counter.z) <= site.shopRadius
    );
    assert.ok(
      outbound.reached,
      `${site.id} outbound stopped unreached at (${outbound.x.toFixed(2)}, ${outbound.z.toFixed(2)})`
    );

    // Orthogonal return path: exit counter straight to main road, then follow road lanes to bay
    const cleanReturn: Array<readonly [number, number]> = [
      [site.counter.x, MAIN_ROAD_Z],
      ...[...site.route].reverse().slice(1).map(([rx]) => [rx, MAIN_ROAD_Z] as const),
      ...bayApproach,
    ];
    const back = rideWaypoints(grid, outbound, cleanReturn, bayDone);
    assert.ok(
      back.reached,
      `${site.id} return to bike bay stopped at (${back.x.toFixed(2)}, ${back.z.toFixed(2)})`
    );
  }
});

test('main road asphalt and farm road shoulders stay clear of hard obstacles along driving corridor', () => {
  const grid = buildNearBankGrid();
  const halfRoad = MAIN_ROAD_WIDTH / 2 - 0.85;
  for (let x = -85; x <= 85; x += 2.5) {
    assert.ok(pointClearance(x, MAIN_ROAD_Z - halfRoad * 0.5, grid) >= 0.72, `main road N lane blocked near x=${x}`);
    assert.ok(pointClearance(x, MAIN_ROAD_Z + halfRoad * 0.5, grid) >= 0.72, `main road S lane blocked near x=${x}`);
  }
  for (let z = -16; z >= -78.5; z -= 1.5) {
    assert.ok(pointClearance(-0.8, z, grid) >= 0.72, `farm road center blocked near z=${z}`);
  }
  assert.ok(WORLD_LIMITS.minZ < -104, 'world extends past farm belt');
});
