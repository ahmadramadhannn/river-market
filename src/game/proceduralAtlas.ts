import { computeAtlasTileRect, type AtlasTileRect } from '../../shared/baking';
import { DECAL_KINDS, DECAL_TILE_INDICES } from './models/decalPlan';

/**
 * Pure deterministic configuration and PRNG for River Market's single packed procedural atlas.
 * Kept free of DOM / THREE runtime imports so layout, fixed seed, and color preservation are testable in Node.
 */

export const WORLD_ATLAS_SEED = 20260410;
export const WORLD_ATLAS_SIZE = 1024;
export const WORLD_ATLAS_GRID = 5;
export const WORLD_ATLAS_PADDING = 12;

export type WorldAtlasTileKey =
  | 'teakDark'
  | 'teakMid'
  | 'teakLight'
  | 'bamboo'
  | 'zincRoof'
  | 'terracottaRoof'
  | 'grass'
  | 'asphalt'
  | 'tileFloor'
  | 'solidWhite'
  | 'brick';

/**
 * Fixed 5x5 cell indices keeping cells 10..15 reserved for decals (matches decalPlan.ts).
 */
export const WORLD_ATLAS_TILE_INDICES: Record<WorldAtlasTileKey, number> = {
  teakDark: 0,
  teakMid: 1,
  teakLight: 2,
  bamboo: 3,
  zincRoof: 4,
  terracottaRoof: 5,
  grass: 6,
  asphalt: 7,
  tileFloor: 8,
  solidWhite: 9,
  // 10..15 reserved for decals (moss, stain, leaves, crack, poster, chalk)
  brick: 16,
};

/** Exact existing color palette preserved verbatim when generating seeded canvas textures. */
export const WORLD_ATLAS_COLORS = {
  teakDark: { base: '#5e3d24', line: '#3b2413', knot: '#432814', planks: 6 },
  teakMid: { base: '#8a5c36', line: '#5e3b1f', knot: '#6b4425', planks: 6 },
  teakLight: { base: '#b88b5a', line: '#8c6438', knot: '#996f40', planks: 8 },
  bamboo: { base: '#c8aa74', light: '#d5b984', dark: '#b89861', seam: 'rgba(72,49,21,0.3)' },
  zincRoof: { base: '#859298', dark: '#66737a' },
  terracottaRoof: { base: '#a84d32', dark: '#7d341f' },
  grass: { base: '#628a49', shades: ['#557b3e', '#6f9653', '#7ea15b'] as const },
  asphalt: { base: '#4e5256', stripe: 'rgba(235, 224, 192, 0.55)' },
  tileFloor: { base: '#ebe4d6', light: '#f2ece1', dark: '#e4dccb', seam: 'rgba(110,95,78,0.22)' },
  // Neutral luminance-preserving running-bond brick mask multiplied by existing plaster vertex colors
  brick: { mortar: '#ddd7cd', shades: ['#f9f7f3', '#f4f0e9', '#eee9e0', '#fcfaf6'] as const },
} as const;

/** Deterministic seeded PRNG (mulberry32). */
export function createAtlasPrng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Derive a stable sub-seed per tile key so editing one tile never shifts noise in others. */
export function deriveTileSeed(baseSeed: number, salt: number): number {
  return (Math.imul(baseSeed ^ salt, 0x9e3779b1) >>> 0);
}

export function getWorldAtlasTileRect(key: WorldAtlasTileKey): AtlasTileRect {
  return computeAtlasTileRect(
    WORLD_ATLAS_TILE_INDICES[key],
    WORLD_ATLAS_GRID,
    WORLD_ATLAS_SIZE,
    WORLD_ATLAS_PADDING
  );
}

export function getAllReservedAtlasIndices(): number[] {
  const world = Object.values(WORLD_ATLAS_TILE_INDICES);
  const decals = DECAL_KINDS.map((k) => DECAL_TILE_INDICES[k]);
  return [...world, ...decals];
}
