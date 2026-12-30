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
} from './decalPlan';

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
  assert.ok(zones.size >= 10 && zones.size <= 14, `unexpected zone count: ${zones.size}`);

  const kinds = new Set(placements.map((p) => p.kind));
  assert.deepEqual([...kinds].sort(), [...DECAL_KINDS].sort());
});

test('ground decals sit lifted on their exact surface inside bounds, off paths & obstacles, never overlapping', () => {
  const placements = generateDecalPlacements();
  const infos = new Map(getDecalRegionBoundsInfo().map((i) => [i.id, i]));
  const ground = placements.filter((p) => p.orientation === 'ground');
  assert.ok(ground.length >= 100);

  const allPolys: Pt2[][] = [];
  for (const p of ground) {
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
