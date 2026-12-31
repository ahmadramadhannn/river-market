import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ALL_BROAD_TREE_PLACEMENTS,
  BROAD_TREE_DESIGNS,
  BROAD_TREE_MAX_BRANCH_LEVELS,
  BROAD_TREE_ZONES,
  buildBroadTreeTrunkColliders,
  buildFractalBroadTreeSpec,
  buildMergedBroadTreeGeometry,
  mulberry32,
} from './broadTrees';
import {
  distOutsidePaths,
  getHouseFootprintAabbs,
  VILLAGE_EXTRA_PALMS,
  VILLAGE_GARDEN_BEDS,
  VILLAGE_HOUSES,
  VILLAGE_LAMP_SITES,
  VILLAGE_LAUNDRY_YARDS,
  VILLAGE_SCENIC_BANK_PALMS,
} from './villagePlan';

test('mulberry32 produces identical sequence for a fixed seed', () => {
  const a = mulberry32(123456);
  const b = mulberry32(123456);
  for (let i = 0; i < 10; i++) {
    assert.equal(a(), b());
  }
});

test('all broad tree designs use deterministic fractal branching with at most 3 levels', () => {
  assert.ok(BROAD_TREE_DESIGNS.length >= 2 && BROAD_TREE_DESIGNS.length <= 3);

  for (const cfg of BROAD_TREE_DESIGNS) {
    const specA = buildFractalBroadTreeSpec(cfg);
    const specB = buildFractalBroadTreeSpec(cfg);

    assert.deepEqual(specA, specB, `${cfg.id} must be deterministic for seed ${cfg.seed}`);
    assert.ok(
      specA.maxBranchLevelCount <= BROAD_TREE_MAX_BRANCH_LEVELS,
      `${cfg.id} exceeded max branch levels (${specA.maxBranchLevelCount})`
    );
    assert.equal(specA.maxBranchLevelCount, 3, `${cfg.id} should have trunk, primary, and secondary levels`);

    const maxLevel = Math.max(...specA.branches.map((b) => b.level));
    assert.ok(maxLevel <= 2, `${cfg.id} branch depth index must be <= 2 (got ${maxLevel})`);
    assert.ok(specA.clusters.length >= 6, `${cfg.id} should produce a full canopy`);
  }
});

test('each design merges into one valid vertex-colored BufferGeometry', () => {
  for (const cfg of BROAD_TREE_DESIGNS) {
    const first = buildMergedBroadTreeGeometry(cfg);
    const second = buildMergedBroadTreeGeometry(cfg);

    assert.equal(first.triangleCount, second.triangleCount);
    assert.ok(first.triangleCount >= 180 && first.triangleCount <= 600, `${cfg.id} triangle budget ${first.triangleCount}`);
    assert.equal(first.geometry.index, null, 'merged geometry should be non-indexed');
    assert.ok(first.geometry.getAttribute('position'), 'missing position attribute');
    assert.ok(first.geometry.getAttribute('normal'), 'missing normal attribute');
    assert.ok(first.geometry.getAttribute('color'), 'missing color attribute');
    assert.equal(
      first.geometry.getAttribute('position').count,
      first.geometry.getAttribute('color').count,
      'vertex color count must match position count'
    );
    assert.ok(first.geometry.boundingSphere && first.geometry.boundingSphere.radius > 1);

    first.geometry.dispose();
    second.geometry.dispose();
  }
});

test('broad trees are instanced across multiple zones with trunk-only collision', () => {
  assert.ok(BROAD_TREE_ZONES.length >= 4);
  const colliders = buildBroadTreeTrunkColliders(ALL_BROAD_TREE_PLACEMENTS);

  assert.equal(colliders.length, ALL_BROAD_TREE_PLACEMENTS.length, 'exactly 1 trunk collider per tree');
  for (const c of colliders) {
    assert.equal(c.shape.kind, 'circle', 'trunk collider must be a narrow cylinder/circle');
    assert.equal(c.tag, 'prop');
    assert.ok(c.shape.radius > 0.2 && c.shape.radius < 0.72, `trunk radius ${c.shape.radius} should NOT enclose canopy`);
    assert.ok((c.shape.maxY ?? 0) <= 6.0, 'collider height should cover trunk only');
  }
});

test('broad tree trunks stay clear of river, road, dock, near-bank buildings, village paths, and palms', () => {
  const houseBoxes = VILLAGE_HOUSES.flatMap((h) => getHouseFootprintAabbs(h));
  const nearBuildings = [
    { name: 'house', minX: -11.6, maxX: -5.4, minZ: -8.65, maxZ: -3.75 },
    { name: 'warehouse', minX: 4.0, maxX: 11.0, minZ: -8.95, maxZ: -3.45 },
    { name: 'wholesaler', minX: 64.4, maxX: 71.6, minZ: -27.65, maxZ: -22.6 },
    { name: 'pasar', minX: -52.5, maxX: -27.5, minZ: -34.2, maxZ: -15.8 },
    { name: 'farmer_shed', minX: -6.6, maxX: 5.0, minZ: -87.0, maxZ: -74.8 },
    { name: 'dock', minX: -8.6, maxX: 8.6, minZ: -2.45, maxZ: 1.8 },
    { name: 'road', minX: -92, maxX: 92, minZ: -15.8, maxZ: -10.6 },
    { name: 'farm_road', minX: -3.4, maxX: 1.8, minZ: -79, maxZ: -15.8 },
    { name: 'river', minX: -70, maxX: 70, minZ: 1.2, maxZ: 20.0 },
  ];
  const palmPts: Array<[number, number]> = [
    [-29, -2.5], [-22.2, -1.5], [-14.2, -1.2], [-20.5, -16.8], [-11.5, -17.0],
    [-4.8, -17.2], [4.6, -16.9], [13.8, -16.5], [22.5, -2.0], [30.5, -1.6], [24.5, -16.6],
    ...VILLAGE_SCENIC_BANK_PALMS.map(([x, z]) => [x, z] as [number, number]),
    ...VILLAGE_EXTRA_PALMS.map((p) => [p.x, p.z] as [number, number]),
  ];

  for (const p of ALL_BROAD_TREE_PLACEMENTS) {
    for (const box of nearBuildings) {
      const overlaps =
        p.x >= box.minX - 0.8 &&
        p.x <= box.maxX + 0.8 &&
        p.z >= box.minZ - 0.8 &&
        p.z <= box.maxZ + 0.8;
      assert.equal(overlaps, false, `${p.id} (${p.x}, ${p.z}) overlaps ${box.name}`);
    }

    for (const hb of houseBoxes) {
      const overlaps =
        p.x >= hb.minX - 1.0 &&
        p.x <= hb.maxX + 1.0 &&
        p.z >= hb.minZ - 1.0 &&
        p.z <= hb.maxZ + 1.0;
      assert.equal(overlaps, false, `${p.id} (${p.x}, ${p.z}) overlaps village house`);
    }

    if (p.z >= 19.5 && p.z <= 47.0) {
      assert.ok(distOutsidePaths(p.x, p.z) >= 1.2, `${p.id} (${p.x}, ${p.z}) too close to village path`);
      for (const bed of VILLAGE_GARDEN_BEDS) {
        const d = Math.hypot(p.x - bed.x, p.z - bed.z);
        assert.ok(d >= 1.8, `${p.id} too close to garden bed`);
      }
      for (const yard of VILLAGE_LAUNDRY_YARDS) {
        const d = Math.hypot(p.x - yard.x, p.z - yard.z);
        assert.ok(d >= 2.2, `${p.id} too close to laundry yard`);
      }
      for (const [lx, lz] of VILLAGE_LAMP_SITES) {
        assert.ok(Math.hypot(p.x - lx, p.z - lz) >= 1.5, `${p.id} too close to lamp`);
      }
    }

    for (const [px, pz] of palmPts) {
      const d = Math.hypot(p.x - px, p.z - pz);
      assert.ok(d >= 2.8, `${p.id} (${p.x}, ${p.z}) too close to palm (${px}, ${pz}), dist=${d.toFixed(2)}`);
    }
  }
});
