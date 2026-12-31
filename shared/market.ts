import { PRODUCT_MAP, PRODUCTS } from './catalog';
import { getProductStockCounts, getEffectiveUnitPrice } from './rules';
import type {
  BoatStop,
  MarketForecast,
  ProductCategory,
  ProductDef,
  ProductPricing,
  RestockSuggestion,
  StockBatch,
  SupplierId,
  SupplierMarketTrend,
} from './types';
import { KID_BREAKFAST_PRODUCT_IDS, MORNING_FAMILY_PRODUCT_IDS } from './villageVisit';

const DAY_THEMES: Array<{
  seasonName: string;
  headline: string;
  demand: Partial<Record<ProductCategory, number>>;
  suppliers: Record<SupplierId, { multiplier: number; tag: string }>;
}> = [
  {
    seasonName: 'Calm Opening',
    headline: 'Steady village demand · Standard supplier rates today',
    demand: { staples: 1.1, drinks: 1.05 },
    suppliers: {
      pasar: { multiplier: 1.0, tag: 'Standard' },
      farmer: { multiplier: 1.0, tag: 'Fresh' },
      wholesaler: { multiplier: 1.0, tag: 'Bulk' },
    },
  },
  {
    seasonName: 'Sunny River Peak',
    headline: 'Warm weather boosts drinks & ice cream (+30%)',
    demand: { drinks: 1.3, ice_cream: 1.35, fruit: 1.15 },
    suppliers: {
      pasar: { multiplier: 1.05, tag: '+5% Busy' },
      farmer: { multiplier: 0.9, tag: 'Harvest -10%' },
      wholesaler: { multiplier: 0.96, tag: 'Deal -4%' },
    },
  },
  {
    seasonName: 'Market Day Rush',
    headline: 'Big staple & snack demand (+25%) · Bulk carton deals',
    demand: { staples: 1.25, snacks: 1.25, oil: 1.2 },
    suppliers: {
      pasar: { multiplier: 0.92, tag: 'Market -8%' },
      farmer: { multiplier: 1.06, tag: '+6% Tight' },
      wholesaler: { multiplier: 0.88, tag: 'Bulk -12%' },
    },
  },
  {
    seasonName: 'Monsoon Breeze',
    headline: 'Cozy rainy mood lifts noodles, oil & household goods',
    demand: { staples: 1.3, oil: 1.2, household: 1.2, ice_cream: 0.75 },
    suppliers: {
      pasar: { multiplier: 1.08, tag: '+8% Wet' },
      farmer: { multiplier: 0.94, tag: 'Fresh -6%' },
      wholesaler: { multiplier: 0.95, tag: 'Deal -5%' },
    },
  },
  {
    seasonName: 'Fresh Harvest',
    headline: 'Abundant produce at Pak Hasan · Fruit & veggies popular',
    demand: { fruit: 1.3, vegetables: 1.3, staples: 1.1 },
    suppliers: {
      pasar: { multiplier: 0.96, tag: 'Ease -4%' },
      farmer: { multiplier: 0.86, tag: 'Harvest -14%' },
      wholesaler: { multiplier: 1.04, tag: '+4% Firm' },
    },
  },
  {
    seasonName: 'Weekend Prep',
    headline: 'Families stock up on snacks, drinks & cooking oil (+30%)',
    demand: { snacks: 1.3, drinks: 1.25, oil: 1.25, ice_cream: 1.2, household: 1.15 },
    suppliers: {
      pasar: { multiplier: 1.1, tag: '+10% Peak' },
      farmer: { multiplier: 1.04, tag: '+4% Peak' },
      wholesaler: { multiplier: 0.92, tag: 'Bulk -8%' },
    },
  },
];

export function getMarketForecast(day: number): MarketForecast {
  const safeDay = Math.max(1, Math.floor(day));
  // Keep Day 1 neutral for steady onboarding and predictable starting prices
  const idx = safeDay === 1 ? 0 : ((safeDay - 2) % (DAY_THEMES.length - 1)) + 1;
  const theme = DAY_THEMES[idx];

  const demandMultipliers: Record<ProductCategory, number> = {
    fruit: theme.demand.fruit ?? 1,
    vegetables: theme.demand.vegetables ?? 1,
    staples: theme.demand.staples ?? 1,
    oil: theme.demand.oil ?? 1,
    snacks: theme.demand.snacks ?? 1,
    drinks: theme.demand.drinks ?? 1,
    ice_cream: theme.demand.ice_cream ?? 1,
    household: theme.demand.household ?? 1,
  };

  const suppliers: Record<SupplierId, SupplierMarketTrend> = {
    pasar: { supplierId: 'pasar', ...theme.suppliers.pasar },
    farmer: { supplierId: 'farmer', ...theme.suppliers.farmer },
    wholesaler: { supplierId: 'wholesaler', ...theme.suppliers.wholesaler },
  };

  return {
    day: safeDay,
    seasonName: theme.seasonName,
    headline: theme.headline,
    demandMultipliers,
    suppliers,
  };
}

export function getSupplierOfferPrice(
  product: ProductDef,
  supplierId: SupplierId,
  day?: number
): { basePrice: number; price: number; pctDelta: number } {
  const offer = product.suppliers[supplierId];
  if (!offer) {
    throw new Error(`${product.name} is not sold by ${supplierId}.`);
  }
  const basePrice = offer.price;
  if (day === undefined) {
    return { basePrice, price: basePrice, pctDelta: 0 };
  }
  const forecast = getMarketForecast(day);
  const mult = forecast.suppliers[supplierId].multiplier;
  const rounded = Math.max(500, Math.round((basePrice * mult) / 100) * 100);
  const pctDelta = Math.round(((rounded - basePrice) / basePrice) * 100);
  return { basePrice, price: rounded, pctDelta };
}

export interface PriceSentiment {
  ratio: number;
  sentiment: 'steal' | 'fair' | 'pricey';
  demandWeight: number;
  patienceMultiplier: number;
  buzzLabel: string;
}

export function evaluatePriceSentiment(
  product: ProductDef,
  pricing?: Record<string, ProductPricing>
): PriceSentiment {
  const { effectivePrice, promoDiscountPct } = getEffectiveUnitPrice(product, pricing);
  const ratio = effectivePrice / Math.max(1, product.sellPrice);

  if (ratio <= 0.88 || promoDiscountPct >= 15) {
    return {
      ratio,
      sentiment: 'steal',
      demandWeight: 1.45,
      patienceMultiplier: 1.18,
      buzzLabel: promoDiscountPct > 0 ? `Promo Buzz (-${promoDiscountPct}%)` : 'Great Deal',
    };
  }
  if (ratio <= 1.1) {
    return {
      ratio,
      sentiment: 'fair',
      demandWeight: 1.05,
      patienceMultiplier: 1.0,
      buzzLabel: promoDiscountPct > 0 ? `Promo (-${promoDiscountPct}%)` : 'Fair Price',
    };
  }
  if (ratio <= 1.32) {
    return {
      ratio,
      sentiment: 'pricey',
      demandWeight: 0.72,
      patienceMultiplier: 0.85,
      buzzLabel: 'Pricey',
    };
  }
  return {
    ratio,
    sentiment: 'pricey',
    demandWeight: 0.48,
    patienceMultiplier: 0.72,
    buzzLabel: 'Overpriced',
  };
}

export function computeProductDemandWeight(
  product: ProductDef,
  day: number,
  pricing?: Record<string, ProductPricing>,
  rainIntensity = 0
): number {
  const forecast = getMarketForecast(day);
  let catWeight = forecast.demandMultipliers[product.category] ?? 1;
  if (rainIntensity > 0.35) {
    if (product.category === 'staples' || product.category === 'oil') catWeight *= 1.18;
    if (product.category === 'ice_cream') catWeight *= 0.7;
  }
  const price = evaluatePriceSentiment(product, pricing);
  return Math.max(0.25, catWeight * price.demandWeight);
}

const VISIT_PRIORITY_SET = new Set<string>([
  ...MORNING_FAMILY_PRODUCT_IDS,
  ...KID_BREAKFAST_PRODUCT_IDS,
]);

export function computeRestockSuggestions(
  batches: StockBatch[],
  day: number,
  boatStop: BoatStop,
  limit = 6
): RestockSuggestion[] {
  const counts = getProductStockCounts(batches);
  const forecast = getMarketForecast(day);
  const suggestions: Array<RestockSuggestion & { score: number }> = [];

  for (const p of PRODUCTS) {
    const st = counts[p.id] ?? { warehouse: 0, boat: 0, bike: 0, total: 0, earliestExpiry: null };
    const isVisitItem = VISIT_PRIORITY_SET.has(p.id);
    const demandBoost = forecast.demandMultipliers[p.category] ?? 1;
    const targetBoat = Math.max(
      p.lowStockThreshold,
      Math.ceil((isVisitItem ? 5 : 3) * (demandBoost >= 1.2 ? 1.35 : 1))
    );
    const boatGap = Math.max(0, targetBoat - st.boat);
    const totalGap = Math.max(0, targetBoat + 2 - st.total);
    if (boatGap === 0 && totalGap === 0) continue;

    let reason = 'Low Stock';
    let score = boatGap * 2 + totalGap;
    if (isVisitItem && boatStop === 'dock') {
      reason = 'Village Visit';
      score += 8;
    } else if (demandBoost >= 1.2) {
      reason = 'High Demand';
      score += 6;
    }
    if (st.warehouse > 0 && boatGap > 0) score += 8;
    if (st.boat === 0) score += 10;

    suggestions.push({
      productId: p.id,
      productName: p.name,
      currentBoat: st.boat,
      currentWarehouse: st.warehouse,
      suggestedLoad: Math.min(st.warehouse, boatGap),
      suggestedBuy: totalGap,
      reason,
      score,
    });
  }

  return suggestions
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ score: _s, ...rest }) => rest);
}

export function getSuggestedBestSupplier(productId: string, day: number): SupplierId | null {
  const p = PRODUCT_MAP[productId];
  if (!p) return null;
  const ids = Object.keys(p.suppliers) as SupplierId[];
  let bestId: SupplierId | null = null;
  let bestPrice = Number.POSITIVE_INFINITY;
  for (const id of ids) {
    const { price } = getSupplierOfferPrice(p, id, day);
    if (price < bestPrice) {
      bestPrice = price;
      bestId = id;
    }
  }
  return bestId;
}
