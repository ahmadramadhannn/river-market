import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { CustomerManager, type SimCustomer } from './customers';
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
  playerPos?: { x: number; z: number; radius: number }
) =>
  (
    manager as unknown as {
      separateWalkers: (
        customer: SimCustomer,
        selfIdx: number,
        dt: number,
        playerPos?: { x: number; z: number; radius: number }
      ) => void;
    }
  ).separateWalkers(customer, selfIdx, dt, playerPos);

function makeCustomer(x: number, z: number): SimCustomer {
  return { x, z, inBoat: false, kind: 'boat' } as SimCustomer;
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