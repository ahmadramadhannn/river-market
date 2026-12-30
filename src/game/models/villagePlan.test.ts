import test from 'node:test';
import assert from 'node:assert/strict';
import { SpatialGrid, moveWithCollisions, type WorldCollider } from '../../../shared/collision';
import {
  MAIN_VILLAGE_PATHS,
  VILLAGE_ALL_PATHS,
  VILLAGE_COMMUNITY_VILLAGERS,
  VILLAGE_EXTRA_PALMS,
  VILLAGE_HOUSES,
  VILLAGE_SCENIC_BANK_PALMS,
  VILLAGE_WALK_BOUNDS,
  computePathLengths,
  distOutsidePaths,
  getHouseFootprintAabbs,
  getVillageStaticPoiColliders,
  getVillageWaterEdgeColliders,
  getVillagerActivityLevel,
  isCommunityVillagerActive,
  samplePolylineAtDistance,
  type AabbRect,
} from './villagePlan';

function boxGap(a: AabbRect, b: AabbRect): number {
  const dx = Math.max(0, Math.max(a.minX - b.maxX, b.minX - a.maxX));
  const dz = Math.max(0, Math.max(a.minZ - b.maxZ, b.minZ - a.maxZ));
  return Math.hypot(dx, dz);
}

function pointBoxGap(px: number, pz: number, b: AabbRect): number {
  const dx = Math.max(0, Math.max(b.minX - px, px - b.maxX));
  const dz = Math.max(0, Math.max(b.minZ - pz, pz - b.maxZ));
  return Math.hypot(dx, dz);
}

function buildVillageGrid(): SpatialGrid {
  const grid = new SpatialGrid(6);
  for (const h of VILLAGE_HOUSES) {
    for (const b of getHouseFootprintAabbs(h)) {
      grid.add({ id: `${h.id}_col`, label: h.id, solid: true, tag: 'wall', shape: { kind: 'aabb', ...b } });
    }
  }
  for (const c of getVillageStaticPoiColliders()) grid.add(c);
  for (const c of getVillageWaterEdgeColliders()) grid.add(c);
  grid.add({ id: 'village_shelter_col', label: 'Shelter', solid: true, tag: 'wall', shape: { kind: 'aabb', minX: -6.25, maxX: -3.55, minZ: 21.1, maxZ: 22.6 } });
  grid.add({ id: 'village_sign_col', label: 'Sign', solid: true, tag: 'wall', shape: { kind: 'aabb', minX: 3.45, maxX: 5.95, minZ: 20.95, maxZ: 22.45 } });
  const palmPts: Array<[number, number]> = [
    ...VILLAGE_SCENIC_BANK_PALMS.map(([x, z]): [number, number] => [x, z]),
    ...VILLAGE_EXTRA_PALMS.map((p): [number, number] => [p.x, p.z]),
  ];
  palmPts.forEach(([x, z], i) => {
    grid.add({ id: `palm_${i}`, label: 'Palm', solid: true, tag: 'prop', shape: { kind: 'circle', cx: x, cz: z, radius: 0.42 } });
  });
  return grid;
}

function walkSegment(grid: SpatialGrid, ax: number, az: number, bx: number, bz: number) {
  let x = ax;
  let z = az;
  const total = Math.hypot(bx - ax, bz - az);
  const steps = Math.max(1, Math.ceil(total / 0.04));
  for (let i = 0; i < steps; i++) {
    const remX = bx - x;
    const remZ = bz - z;
    const distRem = Math.hypot(remX, remZ);
    const stepLen = Math.min(0.04, distRem);
    if (distRem < 1e-6) break;
    const res = moveWithCollisions(x, z, (remX / distRem) * stepLen, (remZ / distRem) * stepLen, 0.38, grid, new Set());
    x = res.x;
    z = res.z;
  }
  return { x, z };
}

test('village has 12–18 houses from all 3 designs with varied wall colors', () => {
  assert.ok(VILLAGE_HOUSES.length >= 12 && VILLAGE_HOUSES.length <= 18);
  for (const design of [0, 1, 2]) {
    assert.ok(VILLAGE_HOUSES.some((h) => h.design === design), `missing design ${design}`);
  }
  const colors = new Set(VILLAGE_HOUSES.map((h) => h.wallColor));
  assert.ok(colors.size >= 10, `expected varied wall colors, got ${colors.size}`);
  assert.equal(MAIN_VILLAGE_PATHS.length, 3);
});

test('house footprints are well-separated and clear all paths', () => {
  const boxes = VILLAGE_HOUSES.flatMap((h) => getHouseFootprintAabbs(h).map((b) => ({ id: h.id, b })));
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      if (boxes[i].id === boxes[j].id) continue;
      const gap = boxGap(boxes[i].b, boxes[j].b);
      assert.ok(gap >= 1.2, `houses ${boxes[i].id} and ${boxes[j].id} too close: ${gap.toFixed(2)}m`);
    }
    const b = boxes[i].b;
    for (let x = b.minX; x <= b.maxX + 1e-6; x += 0.2) {
      for (const z of [b.minZ, b.maxZ]) {
        assert.ok(distOutsidePaths(x, z) >= 1.0, `house ${boxes[i].id} too close to path at (${x.toFixed(1)}, ${z})`);
      }
    }
    for (let z = b.minZ; z <= b.maxZ + 1e-6; z += 0.2) {
      for (const x of [b.minX, b.maxX]) {
        assert.ok(distOutsidePaths(x, z) >= 1.0, `house ${boxes[i].id} too close to path at (${x}, ${z.toFixed(1)})`);
      }
    }
  }
});

test('extra palms stay clear of lanes and house footprints', () => {
  const allPalms: Array<[number, number]> = [
    ...VILLAGE_SCENIC_BANK_PALMS.map(([x, z]): [number, number] => [x, z]),
    ...VILLAGE_EXTRA_PALMS.map((p): [number, number] => [p.x, p.z]),
  ];
  const houseBoxes = VILLAGE_HOUSES.flatMap((h) => getHouseFootprintAabbs(h));
  allPalms.forEach(([x, z], i) => {
    assert.ok(distOutsidePaths(x, z) >= 1.1, `palm ${i} at (${x}, ${z}) intrudes on lane`);
    for (const hb of houseBoxes) {
      assert.ok(pointBoxGap(x, z, hb) >= 1.0, `palm ${i} overlaps house footprint`);
    }
    for (let j = i + 1; j < allPalms.length; j++) {
      assert.ok(Math.hypot(x - allPalms[j][0], z - allPalms[j][1]) >= 2.5, `palms ${i} and ${j} overlap`);
    }
  });
});

test('player can walk from landing stage onto plaza and end-to-end along every main lane and spur', () => {
  const grid = buildVillageGrid();
  const openDoors = new Set<string>();

  // Landing stage -> plaza
  const plazaRes = walkSegment(grid, 0, 21.6, 0, 23.6);
  assert.ok(Math.hypot(plazaRes.x - 0, plazaRes.z - 23.6) < 0.1, `blocked landing->plaza at ${plazaRes.x}, ${plazaRes.z}`);

  for (const path of VILLAGE_ALL_PATHS) {
    // Walk straight into path's first waypoint via nearest plaza connection
    const first = path.points[0];
    for (let i = 0; i < path.points.length - 1; i++) {
      const a = path.points[i];
      const b = path.points[i + 1];
      const res = walkSegment(grid, a[0], a[1], b[0], b[1]);
      const err = Math.hypot(res.x - b[0], res.z - b[1]);
      assert.ok(err < 0.05, `${path.id} segment ${i} obstructed: expected (${b[0]}, ${b[1]}), got (${res.x.toFixed(2)}, ${res.z.toFixed(2)})`);
    }
    // Entire route walk continuously from start to end
    let cx = first[0];
    let cz = first[1];
    for (let i = 1; i < path.points.length; i++) {
      const next = path.points[i];
      const r = walkSegment(grid, cx, cz, next[0], next[1]);
      cx = r.x;
      cz = r.z;
    }
    const last = path.points[path.points.length - 1];
    assert.ok(Math.hypot(cx - last[0], cz - last[1]) < 0.05, `${path.id} continuous walk blocked`);
    for (const [px, pz] of path.points) {
      assert.ok(
        px > VILLAGE_WALK_BOUNDS.minX && px < VILLAGE_WALK_BOUNDS.maxX && pz > VILLAGE_WALK_BOUNDS.minZ && pz < VILLAGE_WALK_BOUNDS.maxZ,
        `${path.id} waypoint outside walk bounds`
      );
    }
  }
  assert.equal(openDoors.size, 0);
});

test('house and well colliders physically block walking through them', () => {
  const grid = buildVillageGrid();
  const h = VILLAGE_HOUSES[0]; // kh_w1 at (-20.5, 31) yaw PI -> front faces -Z
  const mainBox = getHouseFootprintAabbs(h)[0];
  const cx = (mainBox.minX + mainBox.maxX) * 0.5;
  // Approach from -Z (front side toward West lane)
  const res = walkSegment(grid, cx, mainBox.minZ - 2.0, cx, (mainBox.minZ + mainBox.maxZ) * 0.5);
  assert.ok(res.z < mainBox.minZ - 0.3, `walked into house collider: z=${res.z}, minZ=${mainBox.minZ}`);

  // Well ring circle collider blocks
  const wellStart = walkSegment(grid, -4.25, 36.4, -4.25, 34.6);
  assert.ok(Math.hypot(wellStart.x - -4.25, wellStart.z - 34.6) > 0.9, 'walked through village well');

  // Perimeter fence bounds player
  const fenceRes = walkSegment(grid, 0, 44.0, 0, 50.0);
  assert.ok(fenceRes.z <= 46.3, `crossed inland perimeter fence: z=${fenceRes.z}`);
});

test('villager crowd increases near visit windows vs off-visit day and night', () => {
  const countActive = (minute: number, day = 1) => {
    const level = getVillagerActivityLevel(minute, day);
    return VILLAGE_COMMUNITY_VILLAGERS.filter((v, idx) => isCommunityVillagerActive(v.activityTier, level, idx)).length;
  };
  const morningVisit = countActive(420, 1); // 07:00 morning visit
  const preVisit = countActive(365, 1); // 06:05 upcoming reminder
  const afternoonVisit = countActive(960, 2); // 16:00 afternoon family run (Tue)
  const middayOffVisit = countActive(780, 1); // 13:00 ordinary daytime
  const night = countActive(1380, 1); // 23:00 night

  assert.equal(morningVisit, VILLAGE_COMMUNITY_VILLAGERS.length);
  assert.equal(preVisit, VILLAGE_COMMUNITY_VILLAGERS.length);
  assert.equal(afternoonVisit, VILLAGE_COMMUNITY_VILLAGERS.length);
  assert.ok(morningVisit > middayOffVisit, 'more villagers near visit than midday');
  assert.ok(middayOffVisit > night, 'more villagers by day than night');
  assert.ok(night >= 2);
});

test('path polyline arc-length sampling is exact at endpoints', () => {
  for (const p of MAIN_VILLAGE_PATHS) {
    const lengths = computePathLengths(p.points);
    const s0 = samplePolylineAtDistance(p.points, lengths, 0);
    const s1 = samplePolylineAtDistance(p.points, lengths, lengths.total);
    assert.ok(Math.hypot(s0.x - p.points[0][0], s0.z - p.points[0][1]) < 1e-9);
    const last = p.points[p.points.length - 1];
    assert.ok(Math.hypot(s1.x - last[0], s1.z - last[1]) < 1e-9);
  }
});
