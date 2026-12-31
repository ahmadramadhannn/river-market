import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allocateFEFO,
  buildDailyReport,
  calculateCartTotals,
  calculateReputationDelta,
  computeExpiryDay,
  computeUsedSlots,
  findExpiredBatches,
  findLowStockProductIds,
  formatRupiah,
  getPurchaseQuote,
} from './rules';
import {
  advanceClock,
  formatClock,
  getCurrentSession,
  getCurrentVillageRoute,
  getMarketContextKey,
  getMarketScheduleOpen,
  getNextRestTarget,
  getVillageVisitPhase,
  isMarketManualClosed,
  isMarketOpenEffective,
  isShopOpen,
  isSunday,
  VILLAGE_VISIT_END_MINUTE,
  VILLAGE_VISIT_START_MINUTE,
  VILLAGE_ROUTE_WINDOWS,
} from './calendar';
import {
  calculateVillageVisitReputationDelta,
  getVillageDemandPool,
  KID_BREAKFAST_PRODUCT_IDS,
  KID_MAX_ITEM_PRICE,
  MORNING_FAMILY_PRODUCT_IDS,
  VILLAGE_VISIT_MISSED_REP_PENALTY,
} from './villageVisit';
import { PRODUCT_MAP } from './catalog';
import type { LedgerEntry, SaleRecord, StockBatch } from './types';

test('formatRupiah formats whole Indonesian Rupiah cleanly', () => {
  assert.equal(formatRupiah(350000), 'Rp 350.000');
  assert.equal(formatRupiah(4500), 'Rp 4.500');
  assert.equal(formatRupiah(0), 'Rp 0');
  assert.equal(formatRupiah(-12000), '-Rp 12.000');
});

test('FEFO allocates oldest-expiring batch first', () => {
  const batches: StockBatch[] = [
    { id: 2, productId: 'pisang', location: 'boat', quantity: 5, unitCost: 7000, purchasedDay: 2, expiryDay: 6, supplierId: 'farmer' },
    { id: 1, productId: 'pisang', location: 'boat', quantity: 3, unitCost: 8500, purchasedDay: 1, expiryDay: 3, supplierId: 'pasar' },
  ];
  const alloc = allocateFEFO(batches, 'pisang', 'boat', 4);
  assert.equal(alloc.length, 2);
  assert.equal(alloc[0].batchId, 1);
  assert.equal(alloc[0].quantity, 3);
  assert.equal(alloc[1].batchId, 2);
  assert.equal(alloc[1].quantity, 1);
});

test('FEFO rejects insufficient stock', () => {
  const batches: StockBatch[] = [
    { id: 1, productId: 'mie', location: 'boat', quantity: 2, unitCost: 2700, purchasedDay: 1, expiryDay: null, supplierId: 'wholesaler' },
  ];
  assert.throws(() => allocateFEFO(batches, 'mie', 'boat', 3), /Not enough/);
});

test('purchase quote computes cartons at wholesaler and shelf life bonus at farmer', () => {
  const wholesaleQuote = getPurchaseQuote('mie', 'wholesaler', 2);
  assert.equal(wholesaleQuote.units, 20);
  assert.equal(wholesaleQuote.unitCost, 2700);
  assert.equal(wholesaleQuote.totalCost, 54000);

  const pisang = PRODUCT_MAP['pisang'];
  const pasarExpiry = computeExpiryDay(pisang, 1, 'pasar');
  const farmerExpiry = computeExpiryDay(pisang, 1, 'farmer');
  assert.equal(pasarExpiry, 3);
  assert.equal(farmerExpiry, 5);
});

test('cart totals ignore client prices and validate cash change', () => {
  const cashRes = calculateCartTotals([{ productId: 'pisang', quantity: 2 }], 'cash', 30000);
  assert.equal(cashRes.total, 24000);
  assert.equal(cashRes.tendered, 30000);
  assert.equal(cashRes.change, 6000);

  const qrisRes = calculateCartTotals([{ productId: 'mie', quantity: 3 }], 'qris');
  assert.equal(qrisRes.total, 12000);
  assert.equal(qrisRes.change, 0);

  assert.throws(() => calculateCartTotals([{ productId: 'beras', quantity: 1 }], 'cash', 20000), /Insufficient cash/);
});

test('cargo slots separate cold storage from regular storage', () => {
  const batches: StockBatch[] = [
    { id: 1, productId: 'beras', location: 'boat', quantity: 2, unitCost: 21500, purchasedDay: 1, expiryDay: 30, supplierId: 'farmer' }, // 4 regular slots
    { id: 2, productId: 'es_kelapa', location: 'boat', quantity: 3, unitCost: 3800, purchasedDay: 1, expiryDay: 7, supplierId: 'wholesaler' }, // 3 cold slots
  ];
  assert.equal(computeUsedSlots(batches, 'boat', false), 4);
  assert.equal(computeUsedSlots(batches, 'boat', true), 3);
});

test('expired batches and low stock detection work cleanly', () => {
  const batches: StockBatch[] = [
    { id: 1, productId: 'kangkung', location: 'warehouse', quantity: 2, unitCost: 2400, purchasedDay: 1, expiryDay: 2, supplierId: 'farmer' },
    { id: 2, productId: 'mie', location: 'boat', quantity: 10, unitCost: 2700, purchasedDay: 1, expiryDay: null, supplierId: 'wholesaler' },
  ];
  assert.equal(findExpiredBatches(batches, 2).length, 0);
  assert.equal(findExpiredBatches(batches, 3).length, 1);

  const low = findLowStockProductIds(batches);
  assert.equal(low.includes('kangkung'), true);
  assert.equal(low.includes('mie'), false);
});

test('daily report computes revenue, COGS, gross profit, and excludes voided sales', () => {
  const sales: SaleRecord[] = [
    {
      id: 1,
      receiptNo: 'RM-001',
      day: 1,
      minuteOfDay: 400,
      paymentMethod: 'cash',
      total: 24000,
      cashTendered: 25000,
      changeAmount: 1000,
      cogs: 14000,
      status: 'completed',
      voidedAtMinute: null,
      voidedDay: null,
      items: [],
    },
    {
      id: 2,
      receiptNo: 'RM-002',
      day: 1,
      minuteOfDay: 420,
      paymentMethod: 'qris',
      total: 10000,
      cashTendered: 10000,
      changeAmount: 0,
      cogs: 6000,
      status: 'voided',
      voidedAtMinute: 430,
      voidedDay: 1,
      items: [],
    },
  ];
  const ledger: LedgerEntry[] = [
    { id: 1, day: 1, minuteOfDay: 360, type: 'spoil', productId: 'kangkung', location: 'warehouse', quantityDelta: -2, unitCost: 2400, totalValue: 4800, refId: null, note: 'Expired' },
    { id: 2, day: 1, minuteOfDay: 365, type: 'purchase', productId: 'mie', location: 'warehouse', quantityDelta: 10, unitCost: 2700, totalValue: 27000, refId: null, note: 'Bought' },
  ];
  const report = buildDailyReport(1, sales, ledger);
  assert.equal(report.revenue, 24000);
  assert.equal(report.cogs, 14000);
  assert.equal(report.grossProfit, 10000);
  assert.equal(report.spoilageCost, 4800);
  assert.equal(report.spoilageUnits, 2);
  assert.equal(report.salesCount, 1);
  assert.equal(report.voidedCount, 1);
  assert.equal(report.purchasesTotal, 27000);
});

test('calendar sessions, Sunday closed, rest targets, and reputation', () => {
  assert.equal(formatClock(360), '06:00');
  assert.equal(getCurrentSession(360)?.id, 'morning');
  assert.equal(getCurrentSession(600), null);
  assert.equal(isShopOpen(1, 360), true);
  assert.equal(isSunday(7), true);
  assert.equal(isShopOpen(7, 360), false);
  assert.deepEqual(advanceClock(1, 1430, 20), { day: 2, minuteOfDay: 10, daysCrossed: 1 });
  assert.deepEqual(getNextRestTarget(1, 450, 'next_session'), { day: 1, minuteOfDay: 660, daysCrossed: 0 });
  assert.deepEqual(getNextRestTarget(1, 1100, 'next_session'), { day: 2, minuteOfDay: 360, daysCrossed: 1 });
  assert.equal(calculateReputationDelta({ served: true, missingItems: 0, timedOut: false }), 3);
  assert.equal(calculateReputationDelta({ served: false, missingItems: 2, timedOut: true }), -4);
});

test('market open/close schedule lets Home Dock stay player-controlled Mon–Sat and scopes manual close', () => {
  // Home Dock is open Mon–Sat whenever the player chooses (including 09:29, 10:00, 19:30, 20:15)
  assert.equal(getMarketScheduleOpen('dock', 1, 400), true);
  assert.equal(getMarketScheduleOpen('dock', 1, 569), true);
  assert.equal(getMarketScheduleOpen('dock', 1, 600), true);
  assert.equal(getMarketScheduleOpen('dock', 1, 19 * 60 + 30), true);
  assert.equal(getMarketScheduleOpen('dock', 1, 20 * 60 + 15), true);
  assert.equal(getMarketScheduleOpen('dock', 7, 400), false);

  // Village Stop follows scheduled visit windows for boatless families
  assert.equal(getMarketScheduleOpen('village', 1, 420), true);
  assert.equal(getMarketScheduleOpen('village', 1, 600), false);
  assert.equal(getMarketScheduleOpen('village', 1, 16 * 60), true);
  assert.equal(getMarketScheduleOpen('village', 7, 420), false);
  assert.equal(isMarketOpenEffective('dock', 1, 600, ''), true);
  assert.equal(isMarketOpenEffective('village', 1, 420, ''), true);
  assert.equal(isMarketOpenEffective('village', 1, 600, ''), false);

  // Manual close at Home Dock is scoped to the day (stays closed until player reopens, sails to village, or next day)
  const dockDay1Key = getMarketContextKey('dock', 1, 400);
  assert.equal(dockDay1Key, 'dock:1');
  assert.equal(isMarketManualClosed('dock', 1, 539, dockDay1Key), true);
  assert.equal(isMarketOpenEffective('dock', 1, 539, dockDay1Key), false);
  assert.equal(isMarketManualClosed('dock', 1, 600, dockDay1Key), true);
  assert.equal(isMarketOpenEffective('dock', 1, 600, dockDay1Key), false);
  assert.equal(isMarketOpenEffective('dock', 1, 660, dockDay1Key), false);
  assert.equal(isMarketOpenEffective('dock', 1, 19 * 60 + 30, dockDay1Key), false);

  // Reopening clears context; sailing to village or starting Day 2 resets automatically
  assert.equal(isMarketOpenEffective('dock', 1, 660, ''), true);
  assert.equal(isMarketOpenEffective('dock', 2, 400, dockDay1Key), true);
  assert.equal(isMarketOpenEffective('village', 1, 450, dockDay1Key), true);

  // Village manual close applies to the morning visit window only and auto-resets on the next window/day
  const villageKey = getMarketContextKey('village', 1, 450);
  assert.equal(villageKey, 'village:1:morning_visit');
  assert.equal(isMarketManualClosed('village', 1, 479, villageKey), true);
  assert.equal(isMarketOpenEffective('village', 1, 479, villageKey), false);
  assert.equal(isMarketManualClosed('village', 1, 16 * 60, villageKey), false);
  assert.equal(isMarketOpenEffective('village', 1, 16 * 60, villageKey), true);
  assert.equal(isMarketOpenEffective('village', 2, 16 * 60, villageKey), true);

  // Sunday stays closed regardless of context strings
  assert.equal(isMarketOpenEffective('village', 7, 700, ''), false);
  assert.equal(isMarketOpenEffective('dock', 7, 400, ''), false);
});

test('village stopping point schedules morning visit (06:30–08:00) and afternoon family dinner runs', () => {
  assert.equal(VILLAGE_ROUTE_WINDOWS.length, 2);
  assert.equal(VILLAGE_VISIT_START_MINUTE, 390);
  assert.equal(VILLAGE_VISIT_END_MINUTE, 480);
  const morningRun = getCurrentVillageRoute(1, 7 * 60 + 15);
  assert.equal(morningRun?.id, 'morning_visit');
  assert.equal(morningRun?.label, 'Morning Village Visit');
  assert.equal(morningRun?.demandSummary, 'Breakfast Visit');
  assert.equal(getCurrentVillageRoute(1, 6 * 60 + 29), null);
  assert.equal(getCurrentVillageRoute(1, 8 * 60), null);

  assert.equal(getCurrentVillageRoute(1, 12 * 60), null);

  const afternoonRun = getCurrentVillageRoute(2, 16 * 60 + 30);
  assert.equal(afternoonRun?.id, 'afternoon_families');
  assert.equal(afternoonRun?.demandSummary, 'Family Dinner');

  // Sunday has no scheduled village route
  assert.equal(getCurrentVillageRoute(7, 7 * 60 + 30), null);
});

test('morning village visit phases follow the game clock (Mon–Sat)', () => {
  assert.equal(getVillageVisitPhase(1, 5 * 60 + 59), 'scheduled');
  assert.equal(getVillageVisitPhase(1, 6 * 60), 'upcoming');
  assert.equal(getVillageVisitPhase(1, 6 * 60 + 29), 'upcoming');
  assert.equal(getVillageVisitPhase(1, 6 * 60 + 30), 'active');
  assert.equal(getVillageVisitPhase(1, 7 * 60 + 59), 'active');
  assert.equal(getVillageVisitPhase(1, 8 * 60), 'closing');
  assert.equal(getVillageVisitPhase(1, 8 * 60 + 29), 'closing');
  assert.equal(getVillageVisitPhase(1, 8 * 60 + 30), 'ended');
  assert.equal(getVillageVisitPhase(1, 17 * 60), 'ended');
  assert.equal(getVillageVisitPhase(7, 7 * 60), 'none');
});

test('village visit demand uses existing breakfast products and kids buy cheap items', () => {
  for (const id of MORNING_FAMILY_PRODUCT_IDS) {
    assert.ok(PRODUCT_MAP[id], `morning family product ${id} must exist in catalog`);
  }
  for (const id of KID_BREAKFAST_PRODUCT_IDS) {
    const product = PRODUCT_MAP[id];
    assert.ok(product, `kid product ${id} must exist in catalog`);
    assert.ok(product.sellPrice <= KID_MAX_ITEM_PRICE, `${id} must be <= ${KID_MAX_ITEM_PRICE}`);
  }
  assert.deepEqual(getVillageDemandPool('village_kid', true), KID_BREAKFAST_PRODUCT_IDS);
  assert.deepEqual(getVillageDemandPool('village_family', true), MORNING_FAMILY_PRODUCT_IDS);
  assert.notDeepEqual(getVillageDemandPool('village_family', false), MORNING_FAMILY_PRODUCT_IDS);
  assert.deepEqual(getVillageDemandPool('boat', true), []);

  assert.equal(calculateVillageVisitReputationDelta({ served: true, missingItems: 0, timedOut: false }), 3);
  assert.equal(
    calculateVillageVisitReputationDelta({ served: true, missingItems: 0, timedOut: false, promoBonus: true }),
    4
  );
  assert.equal(calculateVillageVisitReputationDelta({ served: true, missingItems: 1, timedOut: false }), -1);
  assert.equal(calculateVillageVisitReputationDelta({ served: false, missingItems: 0, timedOut: false }), -2);
  assert.equal(calculateVillageVisitReputationDelta({ served: false, missingItems: 0, timedOut: true }), -4);
  assert.equal(VILLAGE_VISIT_MISSED_REP_PENALTY, -2);
});

import { getNextUpgradeLevel, getUpgradeLevel } from './upgrades';
import {
  clampCustomRetailPrice,
  clampPromoDiscount,
  getDefaultPricingMap,
  getEffectiveUnitPrice,
} from './rules';

test('boat upgrade tiers advance cleanly and cap at tier 3', () => {
  assert.equal(getUpgradeLevel('cargo', 1).cargoCap, 64);
  assert.equal(getNextUpgradeLevel('cargo', 1)?.cargoCap, 96);
  assert.equal(getNextUpgradeLevel('cargo', 2)?.cargoCap, 132);
  assert.equal(getNextUpgradeLevel('cargo', 3), null);

  assert.equal(getUpgradeLevel('cooler', 2).boatCoolerCap, 22);
  assert.equal(getUpgradeLevel('engine', 3).sailMinutes, 3);
  assert.equal(getUpgradeLevel('engine', 3).bikeTopSpeedMs, 19.5);
});

test('custom pricing, promo clamping, cart discounting, and promo reputation bonus', () => {
  const pisang = PRODUCT_MAP['pisang']; // sellPrice 12000 -> min 6000, max 21600
  assert.equal(clampCustomRetailPrice(pisang, 1000), 6000);
  assert.equal(clampCustomRetailPrice(pisang, 50000), 21600);
  assert.equal(clampCustomRetailPrice(pisang, 15040), 15000);
  assert.equal(clampPromoDiscount(18), 20);
  assert.equal(clampPromoDiscount(45), 30);

  const pricing = getDefaultPricingMap();
  pricing['pisang'] = { productId: 'pisang', customPrice: 15000, promoDiscountPct: 20 };
  const eff = getEffectiveUnitPrice(pisang, pricing);
  assert.equal(eff.basePrice, 15000);
  assert.equal(eff.effectivePrice, 12000);
  assert.equal(eff.promoDiscountPct, 20);

  const cart = calculateCartTotals([{ productId: 'pisang', quantity: 2 }], 'qris', undefined, pricing);
  assert.equal(cart.total, 24000);
  assert.equal(cart.lines[0].unitPrice, 12000);

  assert.equal(calculateReputationDelta({ served: true, missingItems: 0, timedOut: false, promoBonus: true }), 4);
  assert.equal(calculateReputationDelta({ served: true, missingItems: 1, timedOut: false, promoBonus: true }), 1);
});

