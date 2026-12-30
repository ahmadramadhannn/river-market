import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DECAL_KINDS,
  DECAL_TILE_INDICES,
  GROUND_DECAL_LIFT,
  WALL_DECAL_LIFT,
  cornersInsideLocal,
  decalGroundCorners,
  decalWallLocalCorners,
  generateDecalPlacements,
  getDecalRegionBoundsInfo,
  getExpectedDecalCount,
  polygonsOverlap,
  type Pt2,
  SHOP_FLOOR_LOCAL_Y,
} from './decalPlan';
import { buildShopBoatColliders } from './shopBoat';

test('decal atlas tiles use the six free cells without colliding with world tiles', () => {
  const indices = DECAL_KINDS.map((k) => DECAL_TILE_INDICES[k]);
  assert.deepEqual([...new Set(indices)].sort((a, b) => a - b), [10, 11, 12, 13, 14, 15]);
});

test('decal placement is deterministic across calls', () => {
  const a = generateDecalPlacements();
  const b = generateDecalPlacements();
  assert.deepEqual(a, b);
  assert.ok(a.length > 0);
});

test('all requested decal items are placed (no starved regions) and count stays sparse', () => {
  const placements = generateDecalPlacements();
  const expected = getExpectedDecalCount();
  assert.equal(placements.length, expected, `expected ${expected} placements, got ${placements.length}`);
  assert.ok(placements.length >= 130 && placements.length <= 190, `sparse count out of range: ${placements.length}`);

  const zones = new Set(placements.map((p) => p.zone));
  assert.ok(zones.size >= 12 && zones.size <= 16, `unexpected zone count: ${zones.size}`);

  const kinds = new Set(placements.map((p) => p.kind));
  assert.deepEqual([...kinds].sort(), [...DECAL_KINDS].sort());
});

test('ground decals sit lifted on their exact surface inside bounds, off paths & obstacles, never overlapping', () => {
  const placements = generateDecalPlacements();
  const infos = new Map(getDecalRegionBoundsInfo().map((i) => [i.id, i]));
  const ground = placements.filter((p) => p.orientation === 'ground');
  assert.ok(ground.length >= 100);

  const allPolysBySpace = new Map<string, Pt2[][]>();
  for (const p of ground) {
    const allPolys = allPolysBySpace.get(p.space) ?? [];
    allPolysBySpace.set(p.space, allPolys);
    const info = infos.get(p.surfaceId);
    assert.ok(info, `missing surface info ${p.surfaceId}`);
    assert.equal(info.orientation, 'ground');
    assert.equal(info.zone, p.zone);
    assert.equal(p.y, (info.surfaceY as number) + GROUND_DECAL_LIFT);
    assert.ok(GROUND_DECAL_LIFT > 0.005 && GROUND_DECAL_LIFT < 0.03);
    assert.ok(p.w >= 0.35 && p.h >= 0.2, `tiny ground decal ${p.w}x${p.h}`);
    assert.match(p.tint, /^#[0-9a-fA-F]{6}$/);

    const corners = decalGroundCorners(p.x, p.z, p.w, p.h, p.yaw);
    assert.ok(
      cornersInsideLocal(corners, { cx: info.cx, cz: info.cz, yaw: info.yaw, halfU: info.halfU, halfV: info.halfV as number }),
      `out of surface bounds: ${p.surfaceId}`
    );
    for (const obs of info.obstaclePolys) {
      assert.ok(!polygonsOverlap(corners, obs, 0.05), `obstacle overlap in ${p.surfaceId}`);
    }
    for (const prev of allPolys) {
      assert.ok(!polygonsOverlap(corners, prev, 0.1), 'ground decals overlap each other');
    }
    allPolys.push(corners);
  }
});

test('wall decals stay on their wall plane, clear of windows/trim, and non-overlapping', () => {
  const placements = generateDecalPlacements();
  const infos = new Map(getDecalRegionBoundsInfo().map((i) => [i.id, i]));
  const wall = placements.filter((p) => p.orientation === 'wall');
  assert.ok(wall.length >= 25);

  const byWall = new Map<string, Pt2[][]>();
  for (const p of wall) {
    assert.equal(p.tilt !== undefined, true);
    assert.ok(Math.abs(p.tilt) < 0.1);
    const info = infos.get(p.surfaceId);
    assert.ok(info);
    assert.equal(info.orientation, 'wall');
    assert.equal(info.zone, p.zone);

    const dx = p.x - info.cx;
    const dz = p.z - info.cz;
    const u = dx * Math.cos(info.yaw) - dz * Math.sin(info.yaw);
    // Check center lies on wall face line (perpendicular distance ~0)
    const alongNormal = dx * Math.sin(info.yaw) + dz * Math.cos(info.yaw);
    assert.ok(Math.abs(alongNormal) < 1e-9, 'wall decal center off wall face plane');

    const corners = decalWallLocalCorners(u, p.y, p.w, p.h, p.tilt);
    for (const [cu, cy] of corners) {
      assert.ok(Math.abs(cu) <= info.halfU + 1e-9, `wall decal past wall edge: ${p.surfaceId}`);
      assert.ok(cy >= (info.yMin as number) - 1e-9 && cy <= (info.yMax as number) + 1e-9, `wall decal past y bounds`);
    }
    for (const obs of info.obstaclePolys) {
      assert.ok(!polygonsOverlap(corners, obs, 0.04), `wall obstacle overlap in ${p.surfaceId}`);
    }

    const key = `${info.cx.toFixed(2)},${info.cz.toFixed(2)},${info.yaw.toFixed(3)}`;
    const list = byWall.get(key) ?? [];
    for (const prev of list) {
      assert.ok(!polygonsOverlap(corners, prev, 0.1), 'wall decals overlap each other');
    }
    list.push(corners);
    byWall.set(key, list);
  }
  assert.ok(WALL_DECAL_LIFT > 0 && WALL_DECAL_LIFT < 0.02);
});

test('shop interior floor decals live in boat-local space, clear of every fixture collider and barge wall', () => {
  const placements = generateDecalPlacements();
  const shop = placements.filter((p) => p.space === 'boat');
  assert.equal(shop.length, 12);
  assert.equal(new Set(shop.map((p) => p.zone)).size, 1);
  assert.equal(shop[0].zone, 'decal_shop_interior');

  const fixturePolys: Pt2[][] = [];
  for (const c of buildShopBoatColliders(0, 0, 'dock')) {
    if (c.shape.kind !== 'aabb') continue;
    if (c.tag !== 'furniture' && !(c.tag === 'prop' && c.shape.minZ < 3.0)) continue;
    const { minX, maxX, minZ, maxZ } = c.shape;
    fixturePolys.push([
      [minX, minZ],
      [maxX, minZ],
      [maxX, maxZ],
      [minX, maxZ],
    ]);
  }
  assert.ok(fixturePolys.length >= 7);

  const polys: Pt2[][] = [];
  for (const p of shop) {
    assert.equal(p.orientation, 'ground');
    assert.equal(p.surfaceId, 'shop_interior_floor');
    assert.ok(Math.abs(p.y - (SHOP_FLOOR_LOCAL_Y + GROUND_DECAL_LIFT)) < 1e-9);
    const corners = decalGroundCorners(p.x, p.z, p.w, p.h, p.yaw);
    for (const [cx, cz] of corners) {
      assert.ok(Math.abs(cx) <= 5.86 && cz >= -2.46 && cz <= 2.46, `shop decal off floor margin: ${cx},${cz}`);
    }
    for (const fp of fixturePolys) {
      assert.ok(!polygonsOverlap(corners, fp, 0.04), `shop decal overlaps fixture collider at ${p.x},${p.z}`);
    }
    for (const prev of polys) {
      assert.ok(!polygonsOverlap(corners, prev, 0.2), 'shop decals overlap each other');
    }
    polys.push(corners);
  }
});

test('warehouse interior floor decals sit on interior slab, sparse and clear of racks, freezer and walls', () => {
  const placements = generateDecalPlacements();
  const wh = placements.filter((p) => p.surfaceId === 'warehouse_interior_floor');
  assert.equal(wh.length, 8);
  const polys: Pt2[][] = [];
  const fixedBoxes: Pt2[][] = [
    [
      [4.45, -8.35],
      [5.65, -8.35],
      [5.65, -4.65],
      [4.45, -4.65],
    ],
    [
      [6.05, -8.58],
      [9.55, -8.58],
      [9.55, -7.7],
      [6.05, -7.7],
    ],
    [
      [8.65, -7.08],
      [10.45, -7.08],
      [10.45, -6.04],
      [8.65, -6.04],
    ],
  ];
  for (const p of wh) {
    assert.equal(p.zone, 'decal_warehouse_interior');
    assert.equal(p.space, 'world');
    assert.ok(Math.abs(p.y - (0.2 + GROUND_DECAL_LIFT)) < 1e-9);
    const corners = decalGroundCorners(p.x, p.z, p.w, p.h, p.yaw);
    for (const [cx, cz] of corners) {
      assert.ok(cx >= 4.5 && cx <= 10.5 && cz >= -8.45 && cz <= -3.95, `warehouse decal near wall: ${cx},${cz}`);
    }
    for (const box of fixedBoxes) {
      assert.ok(!polygonsOverlap(corners, box, 0.04), 'warehouse decal overlaps rack/freezer');
    }
    for (const prev of polys) {
      assert.ok(!polygonsOverlap(corners, prev, 0.2), 'warehouse decals overlap each other');
    }
    polys.push(corners);
  }
});
