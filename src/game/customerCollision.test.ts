import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { SpatialGrid, moveWithCollisions } from '../../shared/collision';
import {
  BROWSE_LOCAL,
  CustomerManager,
  QUEUE_LOCAL,
  planShopInteriorRoute,
  type SimCustomer,
} from './customers';
import { buildShopBoatColliders } from './models/shopBoat';
import type { PlanarShadowBatch } from './planarShadow';
import type { MaterialPalette } from './textures';

const manager = new CustomerManager(
  new THREE.Scene(),
  {} as MaterialPalette,
  {} as PlanarShadowBatch,
  []
);

const separateWalkers = (
  manager: CustomerManager,
  customer: SimCustomer,
  selfIdx: number,
  dt: number,
  playerPos?: { x: number; z: number; radius: number },
  collisionGrid?: SpatialGrid,
  openDoorIds?: ReadonlySet<string>
) =>
  (
    manager as unknown as {
      separateWalkers: (
        customer: SimCustomer,
        selfIdx: number,
        dt: number,
        playerPos?: { x: number; z: number; radius: number },
        collisionGrid?: SpatialGrid,
        openDoorIds?: ReadonlySet<string>
      ) => void;
    }
  ).separateWalkers(customer, selfIdx, dt, playerPos, collisionGrid, openDoorIds);

const moveWalker = (
  manager: CustomerManager,
  customer: SimCustomer,
  dx: number,
  dz: number,
  collisionGrid: SpatialGrid,
  openDoorIds: ReadonlySet<string>
) =>
  (
    manager as unknown as {
      moveWalker: (
        customer: SimCustomer,
        dx: number,
        dz: number,
        collisionGrid: SpatialGrid,
        openDoorIds: ReadonlySet<string>
      ) => void;
    }
  ).moveWalker(customer, dx, dz, collisionGrid, openDoorIds);

function makeCustomer(x: number, z: number): SimCustomer {
  return { x, z, inBoat: false, kind: 'boat', radius: 1.05 } as SimCustomer;
}

function buildBoatGrid(boatZ: number): SpatialGrid {
  const grid = new SpatialGrid();
  for (const collider of buildShopBoatColliders(0, boatZ, 'dock')) grid.add(collider);
  return grid;
}

function simulateRoute(
  startX: number,
  startZ: number,
  waypoints: Array<[number, number]>,
  grid: SpatialGrid,
  radius = 0.7
): { reached: boolean; x: number; z: number; remaining: number; steps: number } {
  const openDoors = new Set(['boat_doors']);
  const queue = waypoints.map(([wx, wz]) => [wx, wz] as [number, number]);
  let x = startX;
  let z = startZ;
  const dt = 1 / 60;
  const speed = 1.65;
  let steps = 0;

  while (queue.length > 0 && steps < 1800) {
    const [tx, tz] = queue[0];
    const dx = tx - x;
    const dz = tz - z;
    const dist = Math.hypot(dx, dz);
    const isFinal = queue.length === 1;
    const reachRadius = isFinal ? 0.18 : 0.24;
    if (dist <= reachRadius) {
      queue.shift();
      continue;
    }
    const step = Math.min(dist, speed * dt);
    const moved = moveWithCollisions(x, z, (dx / dist) * step, (dz / dist) * step, radius, grid, openDoors);
    x = moved.x;
    z = moved.z;
    steps++;
  }

  return { reached: queue.length === 0, x, z, remaining: queue.length, steps };
}

test('coincident buyers separate instead of staying overlapped', () => {
  const first = makeCustomer(0, 0);
  const second = makeCustomer(0, 0);
  manager.customers.push(first, second);

  separateWalkers(manager, first, 0, 1 / 60);

  assert.ok(Math.hypot(first.x - second.x, first.z - second.z) > 0);
  manager.customers.length = 0;
});

test('a buyer separates from a player at the exact same position', () => {
  const customer = makeCustomer(0, 0);
  manager.customers.push(customer);

  separateWalkers(manager, customer, 0, 1 / 60, { x: 0, z: 0, radius: 0.38 });

  assert.ok(Math.hypot(customer.x, customer.z) > 0);
  manager.customers.length = 0;
});

test('a buyer cannot walk through a minimarket gondola shelf', () => {
  const grid = buildBoatGrid(0);
  const customer = makeCustomer(-4, 0);
  manager.customers.push(customer);

  moveWalker(manager, customer, 1.5, 0, grid, new Set(['boat_doors']));

  assert.ok(customer.x <= -3.28 - 0.38 + 0.01, `Buyer moved through shelf to x=${customer.x}`);
  manager.customers.length = 0;
});

test('a buyer keeps visible-character clearance beside a minimarket gondola shelf', () => {
  const grid = buildBoatGrid(0);
  const customer = makeCustomer(1.75, 0.6);
  manager.customers.push(customer);

  moveWalker(manager, customer, -1, 0, grid, new Set(['boat_doors']));

  assert.ok(customer.x >= 1.08 + 0.7 - 0.01, `Buyer clipped the shelf edge at x=${customer.x}`);
  manager.customers.length = 0;
});

test('crowd separation cannot push a buyer through a minimarket gondola shelf', () => {
  const grid = buildBoatGrid(0);
  const customer = makeCustomer(-3.7, 0);
  const nearbyCustomer = makeCustomer(-4.4, 0);
  manager.customers.push(customer, nearbyCustomer);

  separateWalkers(manager, customer, 0, 1, undefined, grid, new Set(['boat_doors']));

  assert.ok(customer.x <= -3.28 - 0.38 + 0.01, `Separation pushed buyer through shelf to x=${customer.x}`);
  manager.customers.length = 0;
});

test('every browse and queue spot has full 0.7m clearance inside the minimarket', () => {
  for (const boatZ of [0, 6.2]) {
    const grid = buildBoatGrid(boatZ);
    const openDoors = new Set(['boat_doors']);
    const spots: Array<{ label: string; spot: [number, number] }> = [
      ...BROWSE_LOCAL.map((spot, i) => ({ label: `BROWSE_LOCAL[${i}]`, spot })),
      ...QUEUE_LOCAL.map((spot, i) => ({ label: `QUEUE_LOCAL[${i}]`, spot })),
    ];
    for (const { label, spot: [lx, lz] } of spots) {
      const wx = lx;
      const wz = boatZ + lz;
      const check = moveWithCollisions(wx, wz, 0, 0, 0.7, grid, openDoors);
      assert.ok(
        Math.hypot(check.x - wx, check.z - wz) < 0.001,
        `${label} (${wx}, ${wz}) overlaps collider at boatZ=${boatZ}; pushed to (${check.x}, ${check.z})`
      );
    }
  }
});

test('all 6 customer slots complete doorway -> browseA -> browseB -> queue -> exit without stalling on racks', () => {
  const boatZ = 6.2;
  const grid = buildBoatGrid(boatZ);
  const toWorld = ([lx, lz]: [number, number]): [number, number] => [lx, boatZ + lz];
  const door: [number, number] = [0, boatZ + 3.0];

  for (let slotIndex = 0; slotIndex < 6; slotIndex++) {
    const browseA = toWorld(BROWSE_LOCAL[(slotIndex * 2) % BROWSE_LOCAL.length]);
    const browseB = toWorld(BROWSE_LOCAL[(slotIndex * 2 + 3) % BROWSE_LOCAL.length]);
    const queueSpot = toWorld(QUEUE_LOCAL[slotIndex]);

    const leg1 = simulateRoute(door[0], door[1], planShopInteriorRoute(door[0], door[1], browseA[0], browseA[1], boatZ), grid);
    assert.ok(leg1.reached, `Slot ${slotIndex} door->browseA stalled at (${leg1.x.toFixed(2)}, ${leg1.z.toFixed(2)})`);

    const leg2 = simulateRoute(leg1.x, leg1.z, planShopInteriorRoute(leg1.x, leg1.z, browseB[0], browseB[1], boatZ), grid);
    assert.ok(leg2.reached, `Slot ${slotIndex} browseA->browseB stalled at (${leg2.x.toFixed(2)}, ${leg2.z.toFixed(2)})`);

    const leg3 = simulateRoute(leg2.x, leg2.z, planShopInteriorRoute(leg2.x, leg2.z, queueSpot[0], queueSpot[1], boatZ), grid);
    assert.ok(leg3.reached, `Slot ${slotIndex} browseB->queue stalled at (${leg3.x.toFixed(2)}, ${leg3.z.toFixed(2)})`);

    const exit = simulateRoute(leg3.x, leg3.z, planShopInteriorRoute(leg3.x, leg3.z, door[0], door[1], boatZ), grid);
    assert.ok(exit.reached, `Slot ${slotIndex} queue->exit stalled at (${exit.x.toFixed(2)}, ${exit.z.toFixed(2)})`);
  }
});

test('crowd separation does not pin a crossing customer inside the narrow south gondola pass', () => {
  const boatZ = 6.2;
  const grid = buildBoatGrid(boatZ);
  const crossing: SimCustomer = {
    x: 0.65,
    z: boatZ + 1.785,
    inBoat: false,
    kind: 'boat',
    state: 'walking_in',
    boatZAnchor: boatZ,
    radius: 1.05,
  } as SimCustomer;
  const blocker: SimCustomer = {
    x: 0.65,
    z: boatZ + 1.45,
    inBoat: false,
    kind: 'boat',
    state: 'waiting',
    boatZAnchor: boatZ,
    radius: 1.05,
  } as SimCustomer;
  manager.customers.push(crossing, blocker);

  separateWalkers(manager, crossing, 0, 1, undefined, grid, new Set(['boat_doors']));

  assert.equal(crossing.x, 0.65);
  assert.equal(crossing.z, boatZ + 1.785);
  manager.customers.length = 0;
});

test('boat customers boarding and exiting from every berth reach their target without getting stuck on south walls', () => {
  const boatZ = 6.2;
  const grid = buildBoatGrid(boatZ);
  const openDoors = new Set(['boat_doors']);
  const berths = [-5.1, -2.7, -0.3, 2.1, 4.5, -1.5];

  const runWithMoveWalker = (
    customer: SimCustomer,
    waypoints: Array<[number, number]>
  ): { reached: boolean; x: number; z: number } => {
    const queue = waypoints.map(([wx, wz]) => [wx, wz] as [number, number]);
    const dt = 1 / 60;
    const speed = 1.65;
    let steps = 0;
    while (queue.length > 0 && steps < 1800) {
      const [tx, tz] = queue[0];
      const dx = tx - customer.x;
      const dz = tz - customer.z;
      const dist = Math.hypot(dx, dz);
      const isFinal = queue.length === 1;
      if (dist <= (isFinal ? 0.18 : 0.24)) {
        queue.shift();
        continue;
      }
      const step = Math.min(dist, speed * dt);
      moveWalker(manager, customer, (dx / dist) * step, (dz / dist) * step, grid, openDoors);
      steps++;
    }
    return { reached: queue.length === 0, x: customer.x, z: customer.z };
  };

  for (let i = 0; i < berths.length; i++) {
    const berthX = berths[i];
    const boarding: SimCustomer = {
      x: berthX * 0.8,
      z: boatZ + 3.35,
      inBoat: false,
      kind: 'boat',
      state: 'walking_in',
      boatZAnchor: boatZ,
      radius: 1.05,
    } as SimCustomer;
    const enterRes = runWithMoveWalker(boarding, [
      [berthX * 0.45, boatZ + 3.2],
      [0, boatZ + 3.0],
      ...planShopInteriorRoute(0, boatZ + 3.0, BROWSE_LOCAL[0][0], boatZ + BROWSE_LOCAL[0][1], boatZ),
    ]);
    assert.ok(enterRes.reached, `Berth ${i} (${berthX}) boarding stalled at (${enterRes.x.toFixed(2)}, ${enterRes.z.toFixed(2)})`);

    boarding.state = 'walking_out';
    const exitRes = runWithMoveWalker(boarding, [
      ...planShopInteriorRoute(boarding.x, boarding.z, 0, boatZ + 3.0, boatZ),
      [0, boatZ + 3.22],
      [berthX * 0.55, boatZ + 3.3],
      [berthX, boatZ + 3.55],
    ]);
    assert.ok(exitRes.reached, `Berth ${i} (${berthX}) exit stalled at (${exitRes.x.toFixed(2)}, ${exitRes.z.toFixed(2)})`);
  }
});