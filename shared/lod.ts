export type LodTier = 0 | 1 | 2;

export const LOD_DIST_MED = 12.0;
export const LOD_DIST_LOW = 24.0;
export const LOD_HYSTERESIS = 1.8;

// Sampan hull LOD tiers use their own far-out thresholds: lower tiers must never drop the
// open-hull silhouette (prows, gunwales, interior floor) that makes a boat read as a boat.
export const BOAT_LOD_DIST_MED = 36.0;
export const BOAT_LOD_DIST_LOW = 80.0;

export const SHELF_PROPS_SHOW_DIST = 17.5;
export const SHELF_PROPS_HIDE_DIST = 20.0;

export const SMALL_PROPS_SHOW_DIST = 24.0;
export const SMALL_PROPS_HIDE_DIST = 27.5;

export const SHADOW_MAX_DIST = 23.5;
export const SHADOW_HIDE_DIST = 26.0;

export function distanceSq3(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number
): number {
  const dx = ax - bx;
  const dy = ay - by;
  const dz = az - bz;
  return dx * dx + dy * dy + dz * dz;
}

export function distanceSq2(ax: number, az: number, bx: number, bz: number): number {
  const dx = ax - bx;
  const dz = az - bz;
  return dx * dx + dz * dz;
}

/**
 * Pure distance-based LOD tier selector with hysteresis to prevent popping at boundaries.
 * - 0 (High): close detail (<= 12m)
 * - 1 (Med):  mid detail (12m .. 24m)
 * - 2 (Low):  distant detail (> 24m)
 */
export function computeLodTier(distSq: number, prevTier?: LodTier): LodTier {
  const medIn = LOD_DIST_MED * LOD_DIST_MED;
  const medOut = (LOD_DIST_MED + LOD_HYSTERESIS) * (LOD_DIST_MED + LOD_HYSTERESIS);
  const lowIn = LOD_DIST_LOW * LOD_DIST_LOW;
  const lowOut = (LOD_DIST_LOW + LOD_HYSTERESIS) * (LOD_DIST_LOW + LOD_HYSTERESIS);

  if (prevTier === 0) {
    if (distSq > lowOut) return 2;
    if (distSq > medOut) return 1;
    return 0;
  }
  if (prevTier === 1) {
    if (distSq <= medIn) return 0;
    if (distSq > lowOut) return 2;
    return 1;
  }
  if (prevTier === 2) {
    if (distSq <= medIn) return 0;
    if (distSq <= lowIn) return 1;
    return 2;
  }

  if (distSq <= medIn) return 0;
  if (distSq <= lowIn) return 1;
  return 2;
}

/**
 * Minimum seconds between skeletal animation updates for a given LOD tier.
 * Tier 0 updates every frame (0s); Tier 1 ~13Hz; Tier 2 ~4Hz.
 */
export function getAnimIntervalForTier(tier: LodTier): number {
  if (tier === 0) return 0;
  if (tier === 1) return 0.075;
  return 0.25;
}

/**
 * Hysteresis visibility check for interior boat shelf product props (16 InstancedMeshes).
 */
export function shouldShowShelfProps(distSq: number, currentlyVisible: boolean): boolean {
  const threshold = currentlyVisible ? SHELF_PROPS_HIDE_DIST : SHELF_PROPS_SHOW_DIST;
  return distSq <= threshold * threshold;
}

/**
 * Hysteresis visibility check for small bankside props (e.g. dock crates).
 */
export function shouldShowSmallProps(distSq: number, currentlyVisible: boolean): boolean {
  const threshold = currentlyVisible ? SMALL_PROPS_HIDE_DIST : SMALL_PROPS_SHOW_DIST;
  return distSq <= threshold * threshold;
}

/**
 * Hysteresis visibility check for flattened planar contact shadows.
 */
export function shouldShowPlanarShadow(distSq: number, currentlyVisible: boolean): boolean {
  const threshold = currentlyVisible ? SHADOW_HIDE_DIST : SHADOW_MAX_DIST;
  return distSq <= threshold * threshold;
}

/**
 * Scales drawn rain streak segments dynamically with tropical rain intensity.
 */
export function getRainStreakCount(maxCount: number, rainIntensity: number): number {
  if (maxCount <= 0 || rainIntensity <= 0.03) return 0;
  const clamped = Math.max(0, Math.min(1, rainIntensity));
  return Math.min(maxCount, Math.max(Math.round(maxCount * 0.22), Math.round(maxCount * (0.2 + clamped * 0.8))));
}

/**
 * Scales active raindrop river ripple instances with rain intensity.
 */
export function getRainRippleCount(maxCount: number, rainIntensity: number): number {
  if (maxCount <= 0 || rainIntensity <= 0.08) return 0;
  const clamped = Math.max(0, Math.min(1, rainIntensity));
  return Math.min(maxCount, Math.max(4, Math.round(maxCount * (0.25 + clamped * 0.75))));
}

export function getLodTierLabel(tier: LodTier): 'High' | 'Med' | 'Low' {
  if (tier === 0) return 'High';
  if (tier === 1) return 'Med';
  return 'Low';
}
