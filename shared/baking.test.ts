import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  bakeGroundShadowPixels,
  computeBakedVertexAo,
  computeGroundShadowAlpha,
  computeAtlasTileRect,
  isMergeableSolidMatteMaterial,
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

test('isMergeableSolidMatteMaterial merges opaque untextured matte PBR materials only', () => {
  // Plaster, dirt, awnings, concrete, boat hull, tire rubber -> mergeable
  assert.equal(
    isMergeableSolidMatteMaterial({
      hasMap: false,
      transparent: false,
      metalness: 0.02,
      roughness: 0.88,
      isDoubleSide: false,
    }),
    true
  );
  // Textured wood/grass/roof -> keep separate for mipmapped tiling
  assert.equal(
    isMergeableSolidMatteMaterial({
      hasMap: true,
      transparent: false,
      metalness: 0.02,
      roughness: 0.85,
      isDoubleSide: false,
    }),
    false
  );
  // Glass / transparent -> keep separate
  assert.equal(
    isMergeableSolidMatteMaterial({
      hasMap: false,
      transparent: true,
      metalness: 0.0,
      roughness: 0.9,
      isDoubleSide: false,
    }),
    false
  );
  // Chrome / glossy freezer metal -> keep separate
  assert.equal(
    isMergeableSolidMatteMaterial({
      hasMap: false,
      transparent: false,
      metalness: 0.35,
      roughness: 0.28,
      isDoubleSide: false,
    }),
    false
  );
  // Double-sided foliage -> keep separate
  assert.equal(
    isMergeableSolidMatteMaterial({
      hasMap: false,
      transparent: false,
      metalness: 0.0,
      roughness: 0.78,
      isDoubleSide: true,
    }),
    false
  );
});

test('computeAtlasTileRect computes padded non-overlapping WebGL UV rects', () => {
  const r0 = computeAtlasTileRect(0, 4, 1024, 16);
  const r1 = computeAtlasTileRect(1, 4, 1024, 16);
  const r4 = computeAtlasTileRect(4, 4, 1024, 16);

  assert.equal(r0.cellSize, 256);
  assert.equal(r0.innerSize, 224);
  assert.equal(r0.innerX, 16);
  assert.equal(r0.innerY, 16);
  assert.ok(Math.abs(r0.span - 224 / 1024) < 1e-6);
  // Tile 1 sits to the right of Tile 0 with 32px combined gutter
  assert.ok(r1.u0 > r0.u0 + r0.span);
  // Tile 4 sits on row 1 (below row 0 in canvas, lower V in flipY=true WebGL UV)
  assert.ok(r4.v0 < r0.v0);
  assert.ok(r4.v0 + r4.span < r0.v0);
});


