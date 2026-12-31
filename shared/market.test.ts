import test from 'node:test';
import assert from 'node:assert/strict';
import { PRODUCT_MAP } from './catalog';
import { computeGoals, HELPER_HIRE_COST } from './goals';
import {
  computeProductDemandWeight,
  computeRestockSuggestions,
  evaluatePriceSentiment,
  getMarketForecast,
  getSupplierOfferPrice,
} from './market';
import { getPurchaseQuote } from './rules';
import type { DailyReport, StockBatch } from './types';

test('dynamic daily supplier pricing stays neutral on Day 1 and shifts on Day 2+', () => {
  const mie = PRODUCT_MAP['mie'];
  const d1 = getSupplierOfferPrice(mie, 'wholesaler', 1);
  assert.equal(d1.price, 2700);
  assert.equal(d1.pctDelta, 0);

  const d2 = getMarketForecast(2);
  assert.ok(d2.suppliers.farmer.multiplier < 1);
  const d3Quote = getPurchaseQuote('mie', 'wholesaler', 1, 3);
  assert.ok(d3Quote.unitCost < 2700, 'Day 3 wholesaler bulk deal should reduce mie unit cost');

  const baseQuote = getPurchaseQuote('mie', 'wholesaler', 1);
  assert.equal(baseQuote.unitCost, 2700);
});

test('price sentiment and seasonal demand reward promos and penalize overpriced goods', () => {
  const teh = PRODUCT_MAP['teh_botol'];
  const steal = evaluatePriceSentiment(teh, {
    teh_botol: { productId: 'teh_botol', customPrice: 6000, promoDiscountPct: 20 },
  });
  const pricey = evaluatePriceSentiment(teh, {
    teh_botol: { productId: 'teh_botol', customPrice: 9500, promoDiscountPct: 0 },
  });
  assert.equal(steal.sentiment, 'steal');
  assert.equal(pricey.sentiment, 'pricey');
  assert.ok(steal.demandWeight > pricey.demandWeight);
  assert.ok(steal.patienceMultiplier > pricey.patienceMultiplier);

  const sunnyWeight = computeProductDemandWeight(teh, 2);
  const rainyRice = computeProductDemandWeight(PRODUCT_MAP['beras'], 4, undefined, 0.8);
  assert.ok(sunnyWeight > 1.2);
  assert.ok(rainyRice > 1.2);
});

test('restock suggestions prioritize village visit items with warehouse stock available', () => {
  const batches: StockBatch[] = [
    { id: 1, productId: 'beras', location: 'warehouse', quantity: 6, unitCost: 21500, purchasedDay: 1, expiryDay: 30, supplierId: 'farmer' },
    { id: 2, productId: 'mie', location: 'boat', quantity: 10, unitCost: 2700, purchasedDay: 1, expiryDay: null, supplierId: 'wholesaler' },
  ];
  const sugg = computeRestockSuggestions(batches, 1, 'dock', 4);
  const berasSugg = sugg.find((s) => s.productId === 'beras');
  assert.ok(berasSugg);
  assert.ok(berasSugg.suggestedLoad > 0);
  assert.equal(berasSugg.reason, 'Village Visit');
});

test('daily and weekly goals compute progress and claim status accurately', () => {
  const emptyReport: DailyReport = {
    day: 1,
    revenue: 65000,
    cogs: 40000,
    grossProfit: 25000,
    spoilageCost: 0,
    spoilageUnits: 0,
    salesCount: 3,
    voidedCount: 0,
    purchasesTotal: 0,
    writeOffCost: 0,
    spoiledBreakdown: [],
  };
  const goals = computeGoals({
    day: 1,
    todayReport: emptyReport,
    pastReports: [],
    sales: [],
    villageVisit: null,
    claimedGoalIds: new Set(['d1_sales']),
  });
  const revGoal = goals.find((g) => g.id === 'd1_rev');
  const salesGoal = goals.find((g) => g.id === 'd1_sales');
  assert.ok(revGoal?.completed);
  assert.equal(revGoal?.claimed, false);
  assert.equal(salesGoal?.claimed, true);
  assert.equal(HELPER_HIRE_COST, 150000);
});
