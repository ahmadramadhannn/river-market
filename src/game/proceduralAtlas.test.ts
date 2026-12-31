import assert from 'node:assert/strict';
import test from 'node:test';
import {
  WORLD_ATLAS_COLORS,
  WORLD_ATLAS_GRID,
  WORLD_ATLAS_PADDING,
  WORLD_ATLAS_SEED,
  WORLD_ATLAS_SIZE,
  WORLD_ATLAS_TILE_INDICES,
  createAtlasPrng,
  deriveTileSeed,
  getAllReservedAtlasIndices,
  getWorldAtlasTileRect,
} from './proceduralAtlas';
import { DECAL_KINDS, DECAL_TILE_INDICES } from './models/decalPlan';

test('atlas PRNG and derived tile seeds are deterministic for fixed seed', () => {
  const a = createAtlasPrng(WORLD_ATLAS_SEED);
  const b = createAtlasPrng(WORLD_ATLAS_SEED);
  for (let i = 0; i < 16; i++) {
    assert.equal(a(), b());
  }
  assert.equal(deriveTileSeed(WORLD_ATLAS_SEED, 1), deriveTileSeed(WORLD_ATLAS_SEED, 1));
  assert.notEqual(deriveTileSeed(WORLD_ATLAS_SEED, 1), deriveTileSeed(WORLD_ATLAS_SEED, 2));
});

test('all plank, brick, roof, woven bamboo, ground, and decal tiles pack into one non-overlapping atlas', () => {
  const indices = getAllReservedAtlasIndices();
  const maxCells = WORLD_ATLAS_GRID * WORLD_ATLAS_GRID;

  assert.equal(new Set(indices).size, indices.length, 'atlas cell indices must be unique');
  for (const idx of indices) {
    assert.ok(idx >= 0 && idx < maxCells, `atlas index ${idx} out of range 0..${maxCells - 1}`);
  }

  // Verify decal indices 10..15 remain completely intact
  for (const k of DECAL_KINDS) {
    assert.ok(DECAL_TILE_INDICES[k] >= 10 && DECAL_TILE_INDICES[k] <= 15);
  }

  // Verify inner UV rects stay strictly inside [0, 1] with padding
  const keys = Object.keys(WORLD_ATLAS_TILE_INDICES) as Array<keyof typeof WORLD_ATLAS_TILE_INDICES>;
  for (const key of keys) {
    const r = getWorldAtlasTileRect(key);
    assert.ok(r.innerSize >= 128, `${key} inner tile too small: ${r.innerSize}`);
    assert.ok(r.u0 >= WORLD_ATLAS_PADDING / WORLD_ATLAS_SIZE - 1e-6);
    assert.ok(r.v0 >= WORLD_ATLAS_PADDING / WORLD_ATLAS_SIZE - 1e-6);
    assert.ok(r.u0 + r.span <= 1);
    assert.ok(r.v0 + r.span <= 1);
  }
});

test('preserved palette keeps existing plank, bamboo, and roof hex colors verbatim', () => {
  assert.equal(WORLD_ATLAS_COLORS.teakDark.base, '#5e3d24');
  assert.equal(WORLD_ATLAS_COLORS.teakMid.base, '#8a5c36');
  assert.equal(WORLD_ATLAS_COLORS.teakLight.base, '#b88b5a');
  assert.equal(WORLD_ATLAS_COLORS.bamboo.base, '#c8aa74');
  assert.equal(WORLD_ATLAS_COLORS.zincRoof.base, '#859298');
  assert.equal(WORLD_ATLAS_COLORS.terracottaRoof.base, '#a84d32');
});
