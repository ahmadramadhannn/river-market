import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isBoxOccludedByAnySolidWall,
  isBoxOccludedBySolidWall,
  segmentIntersectsAabb,
  type Aabb3,
} from './visibility';

const TARGET_INTERIOR: Aabb3 = {
  minX: -6,
  maxX: 6,
  minY: 0,
  maxY: 3.5,
  minZ: 3,
  maxZ: 9,
};

test('segmentIntersectsAabb hits a blocking wall strictly between origin and target', () => {
  const wall: Aabb3 = { minX: -10, maxX: 10, minY: -1, maxY: 6, minZ: -2, maxZ: -1 };
  assert.equal(segmentIntersectsAabb(0, 1.6, -5, 0, 0, 10, wall), true);
  assert.equal(segmentIntersectsAabb(0, 1.6, -5, 0, 0, 2, wall), false); // stops before wall
  assert.equal(segmentIntersectsAabb(0, 1.6, 0, 0, 0, 5, wall), false); // starts past wall
});

test('isBoxOccludedBySolidWall hides target only when ALL 8 corners are blocked by the same wall', () => {
  const hugeWall: Aabb3 = { minX: -20, maxX: 20, minY: -2, maxY: 10, minZ: -1, maxZ: 0 };
  const partialWall: Aabb3 = { minX: -1.5, maxX: 1.5, minY: 0, maxY: 4, minZ: -1, maxZ: 0 };

  // Behind wide tall wall: every corner ray is blocked
  assert.equal(isBoxOccludedBySolidWall({ x: 0, y: 1.6, z: -4 }, TARGET_INTERIOR, hugeWall), true);

  // Behind narrower wall: outer corners peek past edges -> stays visible
  assert.equal(isBoxOccludedBySolidWall({ x: 0, y: 1.6, z: -4 }, TARGET_INTERIOR, partialWall), false);

  // Camera inside target or wall -> stays visible
  assert.equal(isBoxOccludedBySolidWall({ x: 0, y: 1.6, z: 6 }, TARGET_INTERIOR, hugeWall), false);
  assert.equal(isBoxOccludedBySolidWall({ x: 0, y: 1.6, z: -0.5 }, TARGET_INTERIOR, hugeWall), false);

  // Camera looking from south (unblocked side) -> stays visible
  assert.equal(isBoxOccludedBySolidWall({ x: 0, y: 1.6, z: 14 }, TARGET_INTERIOR, hugeWall), false);
});

test('isBoxOccludedByAnySolidWall checks across a list of opaque wall slabs', () => {
  const walls: Aabb3[] = [
    { minX: -30, maxX: -22, minY: 0, maxY: 5, minZ: -1, maxZ: 0 },
    { minX: -12, maxX: 12, minY: -1, maxY: 8, minZ: -2, maxZ: -1 },
  ];
  assert.equal(isBoxOccludedByAnySolidWall({ x: 0, y: 1.6, z: -4 }, TARGET_INTERIOR, walls), true);
  assert.equal(isBoxOccludedByAnySolidWall({ x: 15, y: 1.6, z: -4 }, TARGET_INTERIOR, walls), false);
});
