import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  bakeGroundShadowPixels,
  computeBakedVertexAo,
  computeGroundShadowAlpha,
  type BakedOccluderBox,
  type ShadowCasterBox,
} from './baking';

test('computeBakedVertexAo darkens ground contact seams and soffits without crushing to black', () => {
  const openTop = computeBakedVertexAo(0, 3.5, 0, 0, 1, 0, []);
  const wallBase = computeBakedVertexAo(0, 0.05, 0, 0, 0, 1, []);
  const soffit = computeBakedVertexAo(0, 2.5, 0, 0, -1, 0, []);

  assert.equal(openTop, 1.0);
  assert.ok(wallBase < openTop && wallBase >= 0.54, `expected wallBase in [0.54, 1), got ${wallBase}`);
  assert.ok(soffit < openTop && soffit >= 0.54, `expected soffit in [0.54, 1), got ${soffit}`);
});

test('computeBakedVertexAo darkens vertices tucked underneath overhangs and beside walls', () => {
  const occluders: BakedOccluderBox[] = [
    { minX: -2, maxX: 2, minY: 2.0, maxY: 2.3, minZ: -2, maxZ: 2, strength: 0.28 },
    { minX: 1, maxX: 3, minY: 0, maxY: 3, minZ: -1, maxZ: 1, strength: 0.25 },
  ];
  const exposed = computeBakedVertexAo(8, 1.2, 8, 0, 1, 0, occluders);
  const underDeck = computeBakedVertexAo(0, 1.2, 0, 0, 1, 0, occluders);
  const nearWall = computeBakedVertexAo(0.7, 1.2, 0, 1, 0, 0, occluders);

  assert.ok(underDeck < exposed);
  assert.ok(nearWall < exposed);
});

test('computeGroundShadowAlpha casts soft shadows under houses and palm trees', () => {
  const casters: ShadowCasterBox[] = [
    { minX: -2, maxX: 2, minZ: -2, maxZ: 2, height: 3, opacity: 0.34, kind: 'rect' },
    { minX: 9, maxX: 11, minZ: 9, maxZ: 11, height: 2, opacity: 0.24, kind: 'ellipse' },
  ];
  const centerHouse = computeGroundShadowAlpha(0, 0, casters, -0.3, -0.2);
  const farAway = computeGroundShadowAlpha(-25, -25, casters, -0.3, -0.2);
  const palmCenter = computeGroundShadowAlpha(9.6, 9.7, casters, -0.3, -0.2);

  assert.ok(centerHouse > 0.25 && centerHouse <= 0.45);
  assert.equal(farAway, 0);
  assert.ok(palmCenter > 0.08 && palmCenter <= 0.25);
});

test('bakeGroundShadowPixels outputs properly sized RGBA buffer with transparent clear regions', () => {
  const casters: ShadowCasterBox[] = [
    { minX: -1, maxX: 1, minZ: -1, maxZ: 1, height: 2, opacity: 0.3 },
  ];
  const px = bakeGroundShadowPixels(
    16,
    16,
    { minX: -10, maxX: 10, minZ: -10, maxZ: 10 },
    casters
  );
  assert.equal(px.length, 16 * 16 * 4);
  // Corner (-10, -10) should be fully transparent
  assert.equal(px[3], 0);
  // Center (around 8,8) should have non-zero shadow alpha
  const centerIdx = (8 * 16 + 8) * 4;
  assert.ok(px[centerIdx + 3] > 0);
});
