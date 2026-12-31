import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { SpatialGrid } from '../../shared/collision';
import { CustomerManager, type SimCustomer } from './customers';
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
  const grid = new SpatialGrid();
  for (const collider of buildShopBoatColliders(0, 0, 'dock')) grid.add(collider);
  const customer = makeCustomer(-4, 0);
  manager.customers.push(customer);

  moveWalker(manager, customer, 1.5, 0, grid, new Set(['boat_doors']));

  assert.ok(customer.x <= -3.28 - 0.38 + 0.01, `Buyer moved through shelf to x=${customer.x}`);
  manager.customers.length = 0;
});

test('a buyer keeps visible-character clearance beside a minimarket gondola shelf', () => {
  const grid = new SpatialGrid();
  for (const collider of buildShopBoatColliders(0, 0, 'dock')) grid.add(collider);
  const customer = makeCustomer(1.75, 0.6);
  manager.customers.push(customer);

  moveWalker(manager, customer, -1, 0, grid, new Set(['boat_doors']));

  assert.ok(customer.x >= 1.08 + 0.55 - 0.01, `Buyer clipped the shelf edge at x=${customer.x}`);
  manager.customers.length = 0;
});

test('crowd separation cannot push a buyer through a minimarket gondola shelf', () => {
  const grid = new SpatialGrid();
  for (const collider of buildShopBoatColliders(0, 0, 'dock')) grid.add(collider);
  const customer = makeCustomer(-3.7, 0);
  const nearbyCustomer = makeCustomer(-4.4, 0);
  manager.customers.push(customer, nearbyCustomer);

  separateWalkers(manager, customer, 0, 1, undefined, grid, new Set(['boat_doors']));

  assert.ok(customer.x <= -3.28 - 0.38 + 0.01, `Separation pushed buyer through shelf to x=${customer.x}`);
  manager.customers.length = 0;
});