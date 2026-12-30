import type { CustomerKind } from './types';

/**
 * Morning village visit demand: breakfast staples built only from the existing catalog.
 * Families buy bread/snacks, eggs, rice, noodles and drinks.
 */
export const MORNING_FAMILY_PRODUCT_IDS = [
  'biskuit',
  'kerupuk',
  'telur',
  'beras',
  'mie',
  'teh_botol',
  'air_mineral',
  'pisang',
] as const;

/** Children buy small, cheap items only (all <= Rp 8.000 in the base catalog). */
export const KID_BREAKFAST_PRODUCT_IDS = [
  'mie',
  'air_mineral',
  'teh_botol',
  'kerupuk',
  'es_kelapa',
] as const;

export const KID_MAX_ITEM_PRICE = 8000;

export const VILLAGE_VISIT_MISSED_REP_PENALTY = -2;

/** Afternoon family run keeps the regular dinner staples pool. */
export const AFTERNOON_FAMILY_PRODUCT_IDS = [
  'beras',
  'kangkung',
  'cabai',
  'telur',
  'minyak',
  'mie',
  'pisang',
  'jeruk',
  'air_mineral',
  'sabun',
] as const;

export function getVillageDemandPool(
  kind: CustomerKind,
  morningVisit: boolean
): readonly string[] {
  if (kind === 'village_kid') return KID_BREAKFAST_PRODUCT_IDS;
  if (kind === 'village_family') {
    return morningVisit ? MORNING_FAMILY_PRODUCT_IDS : AFTERNOON_FAMILY_PRODUCT_IDS;
  }
  return [];
}

/**
 * Village visit reputation outcome:
 * - serving a family in full raises reputation (+3, +1 more with a promo item)
 * - running out of any item ("missing items") lowers it a little (-1)
 * - a timed-out shopper lowers it more (-4)
 * - not serving at all lowers it a little (-2)
 */
export function calculateVillageVisitReputationDelta(outcome: {
  served: boolean;
  missingItems: number;
  timedOut: boolean;
  promoBonus?: boolean;
}): number {
  if (outcome.timedOut) return -4;
  if (!outcome.served) return -2;
  const missing = Math.max(0, Math.floor(outcome.missingItems));
  if (missing === 0) return 3 + (outcome.promoBonus ? 1 : 0);
  return -1;
}
