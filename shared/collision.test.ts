import test from 'node:test';
import assert from 'node:assert/strict';
import { BOAT_VILLAGE_Z } from './calendar';
import {
  moveWithCollisions,
  pullCameraFromWalls,
  resolveBoatOverlap,
  SpatialGrid,
} from './collision';

function createTestGrid(): SpatialGrid {
  const grid = new SpatialGrid(4);
  // Thin horizontal wall with a doorway gap between x=-1 and x=1
  grid.add({
    id: 'wall_left',
    label: 'Left wall',
    solid: true,
    tag: 'wall',
    shape: { kind: 'aabb', minX: -6, maxX: -1, minZ: 1.9, maxZ: 2.1, minY: 0, maxY: 3.2 },
  });
  grid.add({
    id: 'wall_right',
    label: 'Right wall',
    solid: true,
    tag: 'wall',
    shape: { kind: 'aabb', minX: 1, maxX: 6, minZ: 1.9, maxZ: 2.1, minY: 0, maxY: 3.2 },
  });
  // Door filling the gap
  grid.add({
    id: 'door_front',
    label: 'Front door',
    solid: true,
    doorId: 'house_door',
    tag: 'door',
    shape: { kind: 'aabb', minX: -1, maxX: 1, minZ: 1.92, maxZ: 2.08, minY: 0, maxY: 2.3 },
  });
  return grid;
}

test('solid walls block straight movement and prevent tunneling while running', () => {
  const grid = createTestGrid();
  const open = new Set<string>();
  // Attempt a huge sprint delta straight through the thin wall
  const res = moveWithCollisions(-3, 1.0, 0, 5.0, 0.35, grid, open);
  assert.equal(res.collided, true);
  assert.ok(res.z <= 1.9 - 0.34, `Player tunneled to z=${res.z}`);
});

test('moving into a wall at an angle slides along it instead of stopping dead', () => {
  const grid = createTestGrid();
  const open = new Set<string>();
  const res = moveWithCollisions(-3.5, 1.4, 1.2, 1.5, 0.35, grid, open);
  assert.equal(res.collided, true);
  assert.ok(res.x > -2.5, `Expected player to slide along +X, got x=${res.x}`);
  assert.ok(res.z <= 1.9 - 0.34, `Expected player blocked at wall face, got z=${res.z}`);
});

test('closed doors block movement and open doors allow passage', () => {
  const grid = createTestGrid();
  const closed = new Set<string>();
  const blockedRes = moveWithCollisions(0, 1.2, 0, 2.0, 0.35, grid, closed);
  assert.equal(blockedRes.collided, true);
  assert.ok(blockedRes.z <= 1.92 - 0.34);

  const open = new Set<string>(['house_door']);
  const passRes = moveWithCollisions(0, 1.2, 0, 2.0, 0.35, grid, open);
  assert.equal(passRes.collided, false);
  assert.ok(passRes.z > 3.0);
});

test('third-person camera pulls closer instead of clipping through walls', () => {
  const grid = createTestGrid();
  const open = new Set<string>();
  // Anchor inside at (-3, 1.6, 1.0), desired camera outside behind wall at (-3, 1.6, 4.5)
  const pulled = pullCameraFromWalls(-3, 1.6, 1.0, -3, 1.6, 4.5, grid, open, 0.2);
  assert.ok(pulled.z < 1.9, `Camera clipped past wall to z=${pulled.z}`);
});

test('customer boats never overlap each other or the dock/shop boat', () => {
  const blocked = [{ minX: -3, maxX: 3, minZ: -2, maxZ: 2 }];
  const pos = resolveBoatOverlap(0, 1.8, 1.0, [{ x: 0, z: 3.1, radius: 1.0 }], blocked);
  assert.ok(pos.z >= 2.0 + 0.99 || Math.abs(pos.x) >= 3.0 + 0.99);
});

test('player cannot pass through solid people or cargo crate stacks', () => {
  const grid = new SpatialGrid(4);
  grid.add({
    id: 'crate_stack_dock',
    label: 'Wooden cargo crate',
    solid: true,
    tag: 'prop',
    shape: { kind: 'aabb', minX: -4.66, maxX: -3.94, minZ: -0.76, maxZ: -0.04, minY: 0, maxY: 1.3 },
  });
  const open = new Set<string>();
  const crateRes = moveWithCollisions(-4.3, -1.6, 0, 2.5, 0.38, grid, open);
  assert.equal(crateRes.collided, true);
  assert.ok(crateRes.z <= -0.76 - 0.37, `Player walked through crate to z=${crateRes.z}`);

  const personRes = moveWithCollisions(0, 5.0, 0, 3.0, 0.38, grid, open, [
    { cx: 0, cz: 6.4, radius: 0.38 },
  ]);
  assert.equal(personRes.collided, true);
  assert.ok(personRes.z <= 6.4 - 0.75, `Player walked through person to z=${personRes.z}`);
});

test('player can walk freely behind and around the minimarket cashier counter', () => {
  const ox = 0;
  const oz = 6.2;
  const grid = new SpatialGrid(6);
  grid.add({ id: 'boat_east_wall', label: 'East wall', solid: true, tag: 'wall', shape: { kind: 'aabb', minX: ox + 5.95, maxX: ox + 6.85, minZ: oz - 3.9, maxZ: oz + 3.9 } });
  grid.add({ id: 'boat_ne_wall', label: 'Front wall', solid: true, tag: 'wall', shape: { kind: 'aabb', minX: ox + 1.82, maxX: ox + 6.2, minZ: oz - 3.2, maxZ: oz - 2.82 } });
  grid.add({ id: 'boat_checkout', label: 'Checkout counter', solid: true, tag: 'furniture', shape: { kind: 'aabb', minX: ox + 2.3, maxX: ox + 4.6, minZ: oz - 1.62, maxZ: oz - 0.88 } });
  grid.add({ id: 'boat_gondola_2', label: 'Gondola 2', solid: true, tag: 'furniture', shape: { kind: 'aabb', minX: ox + 0.22, maxX: ox + 1.08, minZ: oz - 1.45, maxZ: oz + 1.05 } });
  grid.add({ id: 'boat_chiller', label: 'Chiller', solid: true, tag: 'furniture', shape: { kind: 'aabb', minX: ox + 5.08, maxX: ox + 6.02, minZ: oz + 0.06, maxZ: oz + 2.52 } });

  const open = new Set<string>(['boat_doors']);
  const radius = 0.38;

  // Walk straight behind the counter from west doorway area to east end
  const behind = moveWithCollisions(1.65, 3.98, 3.63, 0, radius, grid, open);
  assert.equal(behind.collided, false, `Blocked behind cashier counter at x=${behind.x}, z=${behind.z}`);
  assert.ok(behind.x > 5.2, `Expected to reach east end behind counter, got x=${behind.x}`);

  // Walk south around the east end of the counter
  const eastSide = moveWithCollisions(5.28, 3.98, 0, 1.8, radius, grid, open);
  assert.equal(eastSide.collided, false, `Blocked on east side of counter at x=${eastSide.x}, z=${eastSide.z}`);
  assert.ok(eastSide.z > 5.7, `Expected to pass east end south to z=5.78, got z=${eastSide.z}`);

  // Walk west between counter and chiller back into the main aisle
  const frontLoop = moveWithCollisions(5.28, 5.78, -3.55, 0, radius, grid, open);
  assert.equal(frontLoop.collided, false, `Blocked between counter and chiller at x=${frontLoop.x}, z=${frontLoop.z}`);
  assert.ok(frontLoop.x < 1.8, `Expected to loop back west of counter, got x=${frontLoop.x}`);

  // Walk north between gondola 2 and checkout counter back to the start
  const westSide = moveWithCollisions(1.69, 5.78, 0, -1.8, radius, grid, open);
  assert.equal(westSide.collided, false, `Blocked between gondola and counter at x=${westSide.x}, z=${westSide.z}`);
  assert.ok(westSide.z < 4.05, `Expected to complete full loop around counter, got z=${westSide.z}`);
});

test('villagers and player can walk straight through south boat doors onto Village Stopping Point pier', () => {
  const oz = BOAT_VILLAGE_Z;
  const grid = new SpatialGrid(6);
  // Boat south walls & river doorway + village pier edge flanking [-1.96, 1.96]
  grid.add({ id: 'boat_sw_wall', label: 'South wall', solid: true, tag: 'wall', shape: { kind: 'aabb', minX: -6.2, maxX: -1.82, minZ: oz + 2.52, maxZ: oz + 2.9 } });
  grid.add({ id: 'boat_se_wall', label: 'South wall', solid: true, tag: 'wall', shape: { kind: 'aabb', minX: 1.82, maxX: 6.2, minZ: oz + 2.52, maxZ: oz + 2.9 } });
  grid.add({ id: 'boat_village_edge_w', label: 'Boat edge', solid: true, tag: 'water', shape: { kind: 'aabb', minX: -6.9, maxX: -2.05, minZ: oz + 3.72, maxZ: oz + 4.3 } });
  grid.add({ id: 'boat_village_edge_e', label: 'Boat edge', solid: true, tag: 'water', shape: { kind: 'aabb', minX: 2.05, maxX: 6.9, minZ: oz + 3.72, maxZ: oz + 4.3 } });
  grid.add({ id: 'village_pier_edge_l', label: 'Pier edge', solid: true, tag: 'water', shape: { kind: 'aabb', minX: -7.65, maxX: -1.96, minZ: 19.2, maxZ: 19.85 } });
  grid.add({ id: 'village_pier_edge_r', label: 'Pier edge', solid: true, tag: 'water', shape: { kind: 'aabb', minX: 1.96, maxX: 7.65, minZ: 19.2, maxZ: 19.85 } });

  const open = new Set<string>(['boat_doors']);
  const walkToPier = moveWithCollisions(0, oz + 1.5, 0, 4.2, 0.38, grid, open);
  assert.equal(walkToPier.collided, false, `Blocked crossing onto village pier at z=${walkToPier.z}`);
  assert.ok(walkToPier.z > 21.0, `Expected to step onto village pier, got z=${walkToPier.z}`);

  // Walking off the boat north side is blocked by solid water edge when moored at village
  grid.add({ id: 'boat_north_water_edge', label: 'North water', solid: true, tag: 'water', shape: { kind: 'aabb', minX: -6.9, maxX: 6.9, minZ: oz - 3.95, maxZ: oz - 3.62 } });
  const northEdge = moveWithCollisions(0, oz - 3.2, 0, -1.2, 0.38, grid, open);
  assert.equal(northEdge.collided, true);
  assert.ok(northEdge.z >= oz - 3.62);
});

test('opposite-bank village stilt house cabin and veranda block player movement', () => {
  const grid = new SpatialGrid(6);
  // Matches createStiltHouseCollider for far_house_5 at (12.5, 27.6, w=5.2, d=4.2, faceNorth=true)
  grid.add({
    id: 'far_house_col_5',
    label: 'Village house',
    solid: true,
    tag: 'wall',
    shape: { kind: 'aabb', minX: 9.68, maxX: 15.32, minZ: 24.85, maxZ: 29.84, minY: 0, maxY: 4.7 },
  });
  const open = new Set<string>();
  // Attempt to sprint south directly into the veranda and front wall
  const resFront = moveWithCollisions(12.5, 23.6, 0, 4.0, 0.38, grid, open);
  assert.equal(resFront.collided, true);
  assert.ok(resFront.z <= 24.85 - 0.37, `Player walked into stilt house veranda at z=${resFront.z}`);

  // Attempt to enter from the west side along the lane
  const resSide = moveWithCollisions(8.8, 26.2, 3.0, 0, 0.38, grid, open);
  assert.equal(resSide.collided, true);
  assert.ok(resSide.x <= 9.68 - 0.37, `Player walked into stilt house side wall at x=${resSide.x}`);
});

test('opposite-bank coconut palm trunks block player movement', () => {
  const grid = new SpatialGrid(6);
  grid.add({
    id: 'palm_east_plaza',
    label: 'Coconut palm',
    solid: true,
    tag: 'prop',
    shape: { kind: 'circle', cx: 8.8, cz: 22.3, radius: 0.42, minY: 0, maxY: 4.5 },
  });
  const open = new Set<string>();
  const res = moveWithCollisions(8.8, 20.8, 0, 2.5, 0.38, grid, open);
  assert.equal(res.collided, true);
  assert.ok(res.z <= 22.3 - (0.42 + 0.37), `Player walked through palm trunk to z=${res.z}`);
});

test('third-person camera pulls forward from tall props, furniture, and village houses', () => {
  const grid = new SpatialGrid(6);
  grid.add({
    id: 'tall_shelter',
    label: 'Village stop waiting shelter',
    solid: true,
    tag: 'prop',
    shape: { kind: 'aabb', minX: -6.25, maxX: -3.55, minZ: 21.1, maxZ: 22.6, minY: 0, maxY: 2.7 },
  });
  grid.add({
    id: 'low_crate',
    label: 'Low cargo crate',
    solid: true,
    tag: 'prop',
    shape: { kind: 'aabb', minX: -1.0, maxX: 1.0, minZ: 21.5, maxZ: 22.5, minY: 0, maxY: 0.9 },
  });
  const open = new Set<string>();
  // Tall prop blocks camera from pulling behind z=21.1
  const shelterCam = pullCameraFromWalls(-4.9, 1.5, 20.4, -4.9, 1.7, 24.0, grid, open, 0.22);
  assert.ok(shelterCam.z < 21.1, `Camera clipped into tall shelter to z=${shelterCam.z}`);

  // Low prop does NOT block elevated third-person camera
  const crateCam = pullCameraFromWalls(0, 1.5, 20.4, 0, 1.7, 24.0, grid, open, 0.22);
  assert.ok(crateCam.z > 23.5, `Camera unexpectedly stopped by low crate at z=${crateCam.z}`);
});

