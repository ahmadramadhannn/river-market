import { PRODUCT_MAP, PRODUCTS } from './catalog';
import type {
  DailyReport,
  LedgerEntry,
  PaymentMethod,
  ProductDef,
  ProductPricing,
  SaleRecord,
  StockBatch,
  SupplierId,
} from './types';

export const ALLOWED_PROMO_DISCOUNTS = [0, 5, 10, 15, 20, 25, 30] as const;

export function getDefaultPricingMap(): Record<string, ProductPricing> {
  const map: Record<string, ProductPricing> = {};
  for (const p of PRODUCTS) {
    map[p.id] = {
      productId: p.id,
      customPrice: p.sellPrice,
      promoDiscountPct: 0,
    };
  }
  return map;
}

export function clampCustomRetailPrice(product: ProductDef, requestedPrice: number): number {
  const whole = Math.round(requestedPrice / 100) * 100;
  const minPrice = Math.max(500, Math.round((product.sellPrice * 0.5) / 100) * 100);
  const maxPrice = Math.round((product.sellPrice * 1.8) / 100) * 100;
  if (!Number.isFinite(whole)) return product.sellPrice;
  return Math.max(minPrice, Math.min(maxPrice, whole));
}

export function clampPromoDiscount(pct: number): number {
  if (!Number.isFinite(pct)) return 0;
  const rounded = Math.round(pct / 5) * 5;
  return Math.max(0, Math.min(30, rounded));
}

export function getEffectiveUnitPrice(
  product: ProductDef,
  pricing?: Record<string, ProductPricing>
): { basePrice: number; effectivePrice: number; promoDiscountPct: number } {
  const entry = pricing?.[product.id];
  const basePrice = entry ? clampCustomRetailPrice(product, entry.customPrice) : product.sellPrice;
  const promoDiscountPct = entry ? clampPromoDiscount(entry.promoDiscountPct) : 0;
  if (promoDiscountPct <= 0) {
    return { basePrice, effectivePrice: basePrice, promoDiscountPct: 0 };
  }
  const discounted = Math.max(500, Math.round(((basePrice * (100 - promoDiscountPct)) / 100) / 100) * 100);
  return { basePrice, effectivePrice: discounted, promoDiscountPct };
}

export function formatRupiah(amount: number): string {
  const whole = Math.round(amount);
  const abs = Math.abs(whole);
  const formatted = abs.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return whole < 0 ? `-Rp ${formatted}` : `Rp ${formatted}`;
}

export function assertWholeRupiah(value: number, label = 'amount'): number {
  if (!Number.isFinite(value) || !Number.isInteger(value) || value < 0) {
    throw new Error(`Invalid ${label}: must be a non-negative whole Rupiah integer.`);
  }
  return value;
}

export function assertPositiveInt(value: number, label = 'quantity'): number {
  if (!Number.isFinite(value) || !Number.isInteger(value) || value <= 0) {
    throw new Error(`Invalid ${label}: must be a positive whole number.`);
  }
  return value;
}

export function computeExpiryDay(
  product: ProductDef,
  purchasedDay: number,
  supplierId: SupplierId
): number | null {
  if (product.shelfLifeDays === null) return null;
  const offer = product.suppliers[supplierId];
  const bonus = offer?.shelfLifeBonusDays ?? 0;
  return purchasedDay + product.shelfLifeDays + bonus;
}

export function getPurchaseQuote(
  productId: string,
  supplierId: SupplierId,
  packs: number,
  day?: number
): {
  product: ProductDef;
  units: number;
  unitCost: number;
  totalCost: number;
  slotsNeeded: number;
  needsCold: boolean;
} {
  const product = PRODUCT_MAP[productId];
  if (!product) throw new Error(`Unknown product: ${productId}`);
  const offer = product.suppliers[supplierId];
  if (!offer) throw new Error(`${product.name} is not sold by ${supplierId}.`);
  const safePacks = assertPositiveInt(packs, 'packs');
  const units = safePacks * offer.packSize;
  const unitCost =
    day === undefined
      ? offer.price
      : Math.max(500, Math.round((offer.price * getDynamicSupplierMult(day, supplierId)) / 100) * 100);
  const totalCost = units * unitCost;
  return {
    product,
    units,
    unitCost,
    totalCost,
    slotsNeeded: units * product.slots,
    needsCold: product.needsCold,
  };
}

function getDynamicSupplierMult(day: number, supplierId: SupplierId): number {
  const safeDay = Math.max(1, Math.floor(day));
  if (safeDay === 1) return 1.0;
  const table: Record<SupplierId, number[]> = {
    pasar: [1.05, 0.92, 1.08, 0.96, 1.1],
    farmer: [0.9, 1.06, 0.94, 0.86, 1.04],
    wholesaler: [0.96, 0.88, 0.95, 1.04, 0.92],
  };
  const idx = (safeDay - 2) % 5;
  return table[supplierId][idx] ?? 1.0;
}

export function computeUsedSlots(
  batches: StockBatch[],
  location: 'warehouse' | 'boat' | 'bike',
  coldOnly: boolean
): number {
  let used = 0;
  for (const b of batches) {
    if (b.location !== location || b.quantity <= 0) continue;
    const p = PRODUCT_MAP[b.productId];
    if (!p) continue;
    if (coldOnly ? p.needsCold : !p.needsCold) {
      used += b.quantity * p.slots;
    }
  }
  return used;
}

export function sortBatchesFEFO(batches: StockBatch[]): StockBatch[] {
  return [...batches].sort((a, b) => {
    const aExp = a.expiryDay === null ? Number.MAX_SAFE_INTEGER : a.expiryDay;
    const bExp = b.expiryDay === null ? Number.MAX_SAFE_INTEGER : b.expiryDay;
    if (aExp !== bExp) return aExp - bExp;
    if (a.purchasedDay !== b.purchasedDay) return a.purchasedDay - b.purchasedDay;
    return a.id - b.id;
  });
}

export interface BatchAllocation {
  batchId: number;
  quantity: number;
  unitCost: number;
  expiryDay: number | null;
}

export function allocateFEFO(
  batches: StockBatch[],
  productId: string,
  location: 'warehouse' | 'boat' | 'bike',
  quantityNeeded: number
): BatchAllocation[] {
  const needed = assertPositiveInt(quantityNeeded, 'quantity');
  const candidates = sortBatchesFEFO(
    batches.filter((b) => b.productId === productId && b.location === location && b.quantity > 0)
  );
  const allocations: BatchAllocation[] = [];
  let remaining = needed;
  for (const batch of candidates) {
    if (remaining <= 0) break;
    const take = Math.min(batch.quantity, remaining);
    allocations.push({
      batchId: batch.id,
      quantity: take,
      unitCost: batch.unitCost,
      expiryDay: batch.expiryDay,
    });
    remaining -= take;
  }
  if (remaining > 0) {
    const product = PRODUCT_MAP[productId];
    throw new Error(`Not enough ${product ? product.name : productId} in ${location}.`);
  }
  return allocations;
}

export function calculateCartTotals(
  items: Array<{ productId: string; quantity: number }>,
  paymentMethod: PaymentMethod,
  cashTendered?: number,
  pricing?: Record<string, ProductPricing>
): {
  lines: Array<{ product: ProductDef; quantity: number; unitPrice: number; lineTotal: number }>;
  total: number;
  tendered: number;
  change: number;
} {
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error('Cart is empty.');
  }

  const merged = new Map<string, number>();
  for (const item of items) {
    const qty = assertPositiveInt(item.quantity, 'item quantity');
    const product = PRODUCT_MAP[item.productId];
    if (!product) throw new Error(`Unknown product: ${item.productId}`);
    merged.set(item.productId, (merged.get(item.productId) ?? 0) + qty);
  }

  const lines: Array<{ product: ProductDef; quantity: number; unitPrice: number; lineTotal: number }> = [];
  let total = 0;
  for (const [productId, quantity] of merged.entries()) {
    const product = PRODUCT_MAP[productId];
    const { effectivePrice } = getEffectiveUnitPrice(product, pricing);
    const lineTotal = effectivePrice * quantity;
    total += lineTotal;
    lines.push({ product, quantity, unitPrice: effectivePrice, lineTotal });
  }

  if (paymentMethod === 'qris') {
    return { lines, total, tendered: total, change: 0 };
  }

  const tendered = assertWholeRupiah(cashTendered ?? 0, 'cash tendered');
  if (tendered < total) {
    throw new Error(`Insufficient cash. Total is ${formatRupiah(total)}.`);
  }
  return {
    lines,
    total,
    tendered,
    change: tendered - total,
  };
}

export function getProductStockCounts(batches: StockBatch[]): Record<string, { warehouse: number; boat: number; bike: number; total: number; earliestExpiry: number | null }> {
  const result: Record<string, { warehouse: number; boat: number; bike: number; total: number; earliestExpiry: number | null }> = {};
  for (const p of PRODUCTS) {
    result[p.id] = { warehouse: 0, boat: 0, bike: 0, total: 0, earliestExpiry: null };
  }
  for (const b of batches) {
    if (b.quantity <= 0) continue;
    const entry = result[b.productId];
    if (!entry) continue;
    if (b.location === 'warehouse') entry.warehouse += b.quantity;
    else if (b.location === 'boat') entry.boat += b.quantity;
    else entry.bike += b.quantity;
    entry.total += b.quantity;
    if (b.expiryDay !== null && (entry.earliestExpiry === null || b.expiryDay < entry.earliestExpiry)) {
      entry.earliestExpiry = b.expiryDay;
    }
  }
  return result;
}

export function findLowStockProductIds(batches: StockBatch[]): string[] {
  const counts = getProductStockCounts(batches);
  const low: string[] = [];
  for (const p of PRODUCTS) {
    if ((counts[p.id]?.total ?? 0) <= p.lowStockThreshold) {
      low.push(p.id);
    }
  }
  return low;
}

export function findExpiredBatches(batches: StockBatch[], currentDay: number): StockBatch[] {
  return batches.filter(
    (b) => b.quantity > 0 && b.expiryDay !== null && currentDay > b.expiryDay
  );
}

export function calculateReputationDelta(outcome: {
  served: boolean;
  missingItems: number;
  timedOut: boolean;
  promoBonus?: boolean;
}): number {
  if (outcome.timedOut) return -4;
  if (!outcome.served) return -2;
  const bonus = outcome.promoBonus && outcome.missingItems === 0 ? 1 : 0;
  if (outcome.missingItems === 0) return 3 + bonus;
  if (outcome.missingItems === 1) return 1;
  return -1;
}

export function clampReputation(rep: number): number {
  return Math.max(0, Math.min(100, Math.round(rep)));
}

export function getMaxActiveCustomers(reputation: number): number {
  if (reputation >= 80) return 6;
  if (reputation >= 55) return 5;
  return 4;
}

export function getCustomerArrivalIntervalSeconds(reputation: number): number {
  // Higher reputation brings more frequent paddle-boat customers
  return Math.max(5, Math.round(14 - reputation * 0.08));
}

export function buildDailyReport(
  day: number,
  sales: SaleRecord[],
  ledger: LedgerEntry[]
): DailyReport {
  let revenue = 0;
  let cogs = 0;
  let salesCount = 0;
  let voidedCount = 0;

  for (const s of sales) {
    if (s.day !== day) continue;
    if (s.status === 'voided') {
      voidedCount += 1;
    } else {
      revenue += s.total;
      cogs += s.cogs;
      salesCount += 1;
    }
  }

  let spoilageCost = 0;
  let spoilageUnits = 0;
  let purchasesTotal = 0;
  let writeOffCost = 0;
  const spoiledMap = new Map<string, { quantity: number; cost: number }>();

  for (const entry of ledger) {
    if (entry.day !== day) continue;
    if (entry.type === 'spoil') {
      const qty = Math.abs(entry.quantityDelta);
      spoilageUnits += qty;
      spoilageCost += entry.totalValue;
      const cur = spoiledMap.get(entry.productId) ?? { quantity: 0, cost: 0 };
      cur.quantity += qty;
      cur.cost += entry.totalValue;
      spoiledMap.set(entry.productId, cur);
    } else if (entry.type === 'purchase') {
      purchasesTotal += entry.totalValue;
    } else if (entry.type === 'adjustment' && entry.quantityDelta < 0) {
      writeOffCost += entry.totalValue;
    }
  }

  const spoiledBreakdown = Array.from(spoiledMap.entries()).map(([productId, v]) => ({
    productId,
    name: PRODUCT_MAP[productId]?.name ?? productId,
    quantity: v.quantity,
    cost: v.cost,
  }));

  return {
    day,
    revenue,
    cogs,
    grossProfit: revenue - cogs,
    spoilageCost,
    spoilageUnits,
    salesCount,
    voidedCount,
    purchasesTotal,
    writeOffCost,
    spoiledBreakdown,
  };
}
