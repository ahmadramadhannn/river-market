import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getMarketContextKey } from '../shared/calendar';
import { SUPPLIER_WORLD, WAREHOUSE_BIKE_BAY, estimateSupplierRideMinutes } from '../shared/supplierLocations';
import { getBikeTopSpeedMs } from '../shared/upgrades';
import { DatabaseSync } from 'node:sqlite';
import { RiverMarketDB } from './db';

const wsSite = SUPPLIER_WORLD.wholesaler;
const wsShopPose = {
  x: wsSite.counter.x,
  y: 0.02,
  z: wsSite.counter.z,
  yaw: 0,
  pitch: 0,
  viewMode: 'third' as const,
  area: 'wholesaler' as const,
};
const wsBikePose = { x: wsSite.counter.x + 1.5, z: wsSite.counter.z - 1, yaw: 0.3 };
const whUnloadPose = {
  x: WAREHOUSE_BIKE_BAY.x,
  y: 0.02,
  z: WAREHOUSE_BIKE_BAY.z,
  yaw: 0,
  pitch: 0,
  viewMode: 'third' as const,
  area: 'warehouse' as const,
};
const whUnloadBikePose = { x: 3.0, z: -6.2, yaw: 0.5 };

test('SQLite transaction flow: purchase on motorbike -> unload at warehouse -> load -> sale -> void -> rest spoilage', () => {
  const db = new RiverMarketDB(':memory:');
  try {
    const initial = db.getState();
    const startCash = initial.cash;
    const warehouseMieSeed = initial.batches
      .filter((b) => b.productId === 'mie' && b.location === 'warehouse')
      .reduce((s, b) => s + b.quantity, 0);

    // Purchase 1 pack of instant noodles at physical City Wholesaler counter into bike cargo
    const afterBuy = db.purchaseStock({
      supplierId: 'wholesaler',
      items: [{ productId: 'mie', packs: 1 }],
      pose: wsShopPose,
      bikePose: wsBikePose,
    });
    assert.equal(afterBuy.cash, startCash - 27000);
    assert.equal(
      afterBuy.batches.filter((b) => b.productId === 'mie' && b.location === 'warehouse').reduce((s, b) => s + b.quantity, 0),
      warehouseMieSeed
    );
    assert.equal(
      afterBuy.batches.filter((b) => b.productId === 'mie' && b.location === 'bike').reduce((s, b) => s + b.quantity, 0),
      10
    );

    // Warehouse stock did not receive bike cargo: loading warehouse mie + bike mie cannot all come from warehouse
    const whMieCount = afterBuy.batches
      .filter((b) => b.productId === 'mie' && b.location === 'warehouse')
      .reduce((s, b) => s + b.quantity, 0);
    assert.equal(whMieCount, warehouseMieSeed);

    // Ride back to warehouse and unload bike into warehouse
    const afterUnload = db.unloadBikeCargo({ pose: whUnloadPose, bikePose: whUnloadBikePose });
    assert.equal(afterUnload.batches.filter((b) => b.location === 'bike').length, 0);
    assert.equal(
      afterUnload.batches.filter((b) => b.productId === 'mie' && b.location === 'warehouse').reduce((s, b) => s + b.quantity, 0),
      warehouseMieSeed + 10
    );

    // Load 2 noodles onto boat
    const afterLoad = db.transferStock({
      direction: 'load',
      productId: 'mie',
      quantity: 2,
    });
    const boatMieBefore = afterLoad.batches
      .filter((b) => b.productId === 'mie' && b.location === 'boat')
      .reduce((s, b) => s + b.quantity, 0);

    // Complete sale of 2 noodles paid with Rp 10.000 cash (total Rp 8.000, change Rp 2.000)
    const { snapshot: afterSale, sale } = db.completeSale({
      items: [{ productId: 'mie', quantity: 2 }],
      paymentMethod: 'cash',
      cashTendered: 10000,
    });
    assert.equal(sale.total, 8000);
    assert.equal(sale.changeAmount, 2000);
    assert.equal(afterSale.cash, afterBuy.cash + 8000);

    const boatMieAfterSale = afterSale.batches
      .filter((b) => b.productId === 'mie' && b.location === 'boat')
      .reduce((s, b) => s + b.quantity, 0);
    assert.equal(boatMieAfterSale, boatMieBefore - 2);

    // Void the sale -> money & stock reversed, record remains voided
    const afterVoid = db.voidSale(sale.id);
    assert.equal(afterVoid.cash, afterBuy.cash);
    const voidedRecord = afterVoid.sales.find((s) => s.id === sale.id);
    assert.equal(voidedRecord?.status, 'voided');

    const boatMieAfterVoid = afterVoid.batches
      .filter((b) => b.productId === 'mie' && b.location === 'boat')
      .reduce((s, b) => s + b.quantity, 0);
    assert.equal(boatMieAfterVoid, boatMieBefore);

    // Rest to next day -> seed kangkung (expiryDay 1) spoils and is logged
    const { snapshot: afterRest, spoiledUnits } = db.rest('next_day');
    assert.equal(afterRest.day, 2);
    assert.ok(spoiledUnits > 0);
    const spoilEntry = afterRest.ledger.find((l) => l.type === 'spoil' && l.productId === 'kangkung');
    assert.ok(spoilEntry);

    // Sail minimarket barge to Village Stop -> persists boatStop='village' and advances clock +10 min
    assert.equal(afterRest.boatStop, 'dock');
    const prevMin = afterRest.minuteOfDay;
    const sailedVillage = db.sailBoat('village');
    assert.equal(sailedVillage.stop, 'village');
    assert.equal(sailedVillage.tripMinutes, 10);
    assert.equal(sailedVillage.snapshot.boatStop, 'village');
    assert.equal(sailedVillage.snapshot.minuteOfDay, prevMin + 10);

    // Saving pose in 'village' plaza area succeeds and sailing back returns to 'dock'
    const savedVillagePose = db.savePoseAndClock({
      pose: { x: 0, y: 0.14, z: 21.4, yaw: 0, pitch: 0, viewMode: 'first', area: 'village' },
    });
    assert.equal(savedVillagePose.pose.area, 'village');
    assert.equal(savedVillagePose.boatStop, 'village');

    const sailedDock = db.sailBoat('dock');
    assert.equal(sailedDock.snapshot.boatStop, 'dock');
    assert.equal(sailedDock.tripMinutes, 10);
  } finally {
    db.close();
  }
});

test('boat upgrades, custom retail pricing/promos, and new-game reset persist properly', () => {
  const db = new RiverMarketDB(':memory:');
  try {
    const start = db.getState();
    assert.equal(start.cargoTier, 1);
    assert.equal(start.coolerTier, 1);
    assert.equal(start.engineTier, 1);

    // Purchase Tier 2 Cargo (Rp 180.000) & Tier 2 Engine (Rp 160.000) from starting Rp 350.000
    const afterCargo = db.purchaseUpgrade('cargo');
    assert.equal(afterCargo.cargoTier, 2);
    assert.equal(afterCargo.boatCargoCap, 96);
    assert.equal(afterCargo.cash, 170000);

    const afterEngine = db.purchaseUpgrade('engine');
    assert.equal(afterEngine.engineTier, 2);
    assert.equal(afterEngine.cash, 10000);

    // Insufficient cash rejects Tier 2 Cooler (Rp 140.000)
    assert.throws(() => db.purchaseUpgrade('cooler'), /Not enough cash/);

    // Tier 2 Engine reduces river crossing time (10m -> 6m) and speeds up real motorbike riding
    const fastSail = db.sailBoat('village');
    assert.equal(fastSail.tripMinutes, 6);
    assert.ok(estimateSupplierRideMinutes('pasar', 2) < estimateSupplierRideMinutes('pasar', 1));
    assert.ok(getBikeTopSpeedMs(2) > getBikeTopSpeedMs(1));
    // Sail back to Home Dock before selling: before 06:30 morning village visit opening
    const backHome = db.sailBoat('dock');
    assert.equal(backHome.tripMinutes, 6);
    assert.equal(backHome.snapshot.boatStop, 'dock');

    // Update custom retail price + promo on mie (base Rp 4.000 -> custom Rp 5.000, -20% = Rp 4.000; or base 4.000 -25% = 3.000)
    const priced = db.updateProductPricing({
      productId: 'mie',
      customPrice: 4000,
      promoDiscountPct: 25,
    });
    assert.equal(priced.pricing['mie'].customPrice, 4000);
    assert.equal(priced.pricing['mie'].promoDiscountPct, 25);

    const { sale } = db.completeSale({
      items: [{ productId: 'mie', quantity: 2 }],
      paymentMethod: 'qris',
    });
    assert.equal(sale.items[0].unitPrice, 3000);
    assert.equal(sale.total, 6000);

    // Promo reputation bonus awards +4
    const repRes = db.resolveCustomer({
      served: true,
      missingItems: 0,
      timedOut: false,
      promoBonus: true,
    });
    assert.equal(repRes.delta, 4);

    // Render scale setting persists any value 50–100% (fractions normalized, out-of-range clamped)
    assert.equal(db.updateSettings({ renderScale: 75 }).renderScale, 75);
    assert.equal(db.updateSettings({ renderScale: 70 }).renderScale, 70);
    assert.equal(db.updateSettings({ renderScale: 87 }).renderScale, 87);
    assert.equal(db.updateSettings({ renderScale: 0.7 }).renderScale, 70);
    assert.equal(db.updateSettings({ renderScale: 20 }).renderScale, 50);
    assert.equal(db.updateSettings({ renderScale: 140 }).renderScale, 100);
    assert.equal(db.updateSettings({ renderScale: Number.NaN }).renderScale, 100);
    assert.equal(db.updateSettings({ renderScale: 50 }).renderScale, 50);

    // Resetting game restores all tiers & default pricing
    const reset = db.resetGame();
    assert.equal(reset.renderScale, 100);
    assert.equal(reset.cargoTier, 1);
    assert.equal(reset.engineTier, 1);
    assert.equal(reset.boatCargoCap, 64);
    assert.equal(reset.pricing['mie'].promoDiscountPct, 0);
  } finally {
    db.close();
  }
});


test('market open/close manual override persists for the day at Home Dock and resets on next day', () => {
  const db = new RiverMarketDB(':memory:');
  try {
    const initial = db.getState();
    assert.equal(initial.shopCloseContext, '');
    assert.equal(initial.shopOpen, true);

    const s = db.savePoseAndClock({ advanceMinutes: 40 });
    assert.equal(s.minuteOfDay, 400);
    assert.equal(s.shopOpen, true);

    const key = getMarketContextKey(s.boatStop, s.day, s.minuteOfDay);
    assert.equal(key, 'dock:1');
    const closed = db.updateSettings({ shopCloseContext: key });
    assert.equal(closed.shopCloseContext, key);
    assert.equal(closed.shopOpen, false);
    assert.equal(db.getState().shopOpen, false);

    assert.throws(() => db.updateSettings({ shopCloseContext: 'x'.repeat(60) }));

    // Stays closed across what used to be a session boundary until player reopens or starts next day
    const midMorning = db.savePoseAndClock({ advanceMinutes: 180 });
    assert.equal(midMorning.minuteOfDay, 580);
    assert.equal(midMorning.shopOpen, false);
    const later = db.savePoseAndClock({ advanceMinutes: 120 });
    assert.equal(later.minuteOfDay, 700);
    assert.equal(later.shopOpen, false);
    assert.equal(later.shopCloseContext, key);

    // Reopening manually makes it open immediately even at mid-morning/evening
    assert.equal(db.updateSettings({ shopCloseContext: '' }).shopOpen, true);

    // Closing again stays closed for the rest of Day 1, then auto-opens on Day 2
    const closedAgain = db.updateSettings({
      shopCloseContext: getMarketContextKey('dock', later.day, later.minuteOfDay),
    });
    assert.equal(closedAgain.shopOpen, false);
    const nextDay = db.rest('next_day').snapshot;
    assert.equal(nextDay.day, 2);
    assert.equal(nextDay.shopOpen, true);

    assert.equal(db.resetGame().shopCloseContext, '');
  } finally {
    db.close();
  }
});

test('morning village visit activates on arrival, tracks sales/families, and completes on sail home', () => {
  const db = new RiverMarketDB(':memory:');
  try {
    const start = db.getState();
    assert.equal(start.villageVisit, null);
    const startRep = start.reputation;

    // Sail from Home Dock with a clock hint catching the server up to 06:40 (+10m travel)
    const sailed = db.sailBoat('village', undefined, { day: 1, minuteOfDay: 6 * 60 + 40 });
    assert.equal(sailed.snapshot.minuteOfDay, 6 * 60 + 50);
    const visit = sailed.snapshot.villageVisit;
    assert.ok(visit && visit.id !== null);
    assert.equal(visit.status, 'active');
    assert.equal(visit.visited, true);
    assert.equal(visit.startedMinute, 6 * 60 + 50);
    assert.equal(visit.endedMinute, null);

    // Uniform POS/stock: a village sale is attributed to the visit; voiding reverses it
    const { snapshot: afterSale, sale } = db.completeSale({
      items: [{ productId: 'mie', quantity: 2 }],
      paymentMethod: 'cash',
      cashTendered: 10000,
    });
    assert.equal(sale.total, 8000);
    assert.equal(afterSale.villageVisit?.salesCount, 1);
    assert.equal(afterSale.villageVisit?.revenue, 8000);

    const afterVoid = db.voidSale(sale.id);
    assert.equal(afterVoid.villageVisit?.salesCount, 0);
    assert.equal(afterVoid.villageVisit?.revenue, 0);

    const { snapshot: afterResale } = db.completeSale({
      items: [{ productId: 'mie', quantity: 2 }],
      paymentMethod: 'qris',
    });
    assert.equal(afterResale.villageVisit?.salesCount, 1);
    assert.equal(afterResale.villageVisit?.revenue, 8000);

    // Serving families & kids raises reputation; a missing item lowers a little; timeout lowers more
    const full = db.resolveCustomer({
      served: true,
      missingItems: 0,
      timedOut: false,
      customerKind: 'village_family',
    });
    assert.equal(full.delta, 3);
    const kid = db.resolveCustomer({
      served: true,
      missingItems: 0,
      timedOut: false,
      customerKind: 'village_kid',
    });
    assert.equal(kid.delta, 3);
    const partial = db.resolveCustomer({
      served: true,
      missingItems: 2,
      timedOut: false,
      customerKind: 'village_family',
    });
    assert.equal(partial.delta, -1);
    const walkout = db.resolveCustomer({
      served: false,
      missingItems: 0,
      timedOut: true,
      customerKind: 'village_family',
    });
    assert.equal(walkout.delta, -4);
    assert.equal(walkout.snapshot.reputation, startRep + 3 + 3 - 1 - 4);

    const v = walkout.snapshot.villageVisit;
    assert.equal(v?.familiesServed, 3);
    assert.equal(v?.kidsServed, 1);
    assert.equal(v?.missedItems, 2);
    assert.equal(v?.timedOut, 1);
    assert.equal(v?.repDelta, 1);

    // Sailing home finishes the visit at the departure minute and keeps the report
    const home = db.sailBoat('dock');
    assert.equal(home.snapshot.boatStop, 'dock');
    assert.equal(home.snapshot.minuteOfDay, 6 * 60 + 50 + home.tripMinutes);
    const done = home.snapshot.villageVisit;
    assert.equal(done?.status, 'completed');
    assert.equal(done?.endedMinute, 6 * 60 + 50);
    assert.equal(done?.salesCount, 1);
    assert.equal(done?.revenue, 8000);
    assert.equal(done?.familiesServed, 3);
  } finally {
    db.close();
  }
});

test('village stop closes at 08:00 for new shoppers, allows finishing current sales during grace, then rejects', () => {
  const db = new RiverMarketDB(':memory:');
  try {
    // Moored at the village before 06:30: no visit yet, so the server rejects a sale
    const early = db.sailBoat('village', 10);
    assert.equal(early.snapshot.minuteOfDay, 6 * 60 + 10);
    assert.equal(early.snapshot.villageVisit, null);
    assert.throws(
      () =>
        db.completeSale({
          items: [{ productId: 'mie', quantity: 1 }],
          paymentMethod: 'cash',
          cashTendered: 10000,
        }),
      /Village Stop is closed/
    );

    // Waiting at the landing stage into 06:30 opens the visit automatically
    const opened = db.savePoseAndClock({ advanceMinutes: 30 }); // 06:40
    assert.equal(opened.minuteOfDay, 6 * 60 + 40);
    assert.equal(opened.villageVisit?.status, 'active');
    assert.equal(opened.villageVisit?.startedMinute, 6 * 60 + 30);

    const sale = db.completeSale({ items: [{ productId: 'mie', quantity: 1 }], paymentMethod: 'qris' });
    assert.equal(sale.snapshot.villageVisit?.salesCount, 1);

    // Clock hint into the 08:00–08:30 grace window flips to closing, but the current sale still goes through
    const lateSale = db.completeSale({
      items: [{ productId: 'mie', quantity: 1 }],
      paymentMethod: 'qris',
      clock: { day: 1, minuteOfDay: 8 * 60 + 5 },
    });
    assert.equal(lateSale.snapshot.minuteOfDay, 8 * 60 + 5);
    assert.equal(lateSale.snapshot.villageVisit?.status, 'closing');
    assert.equal(lateSale.snapshot.villageVisit?.endedMinute, null);
    assert.equal(lateSale.snapshot.villageVisit?.salesCount, 2);

    // After 08:30 the visit completes automatically and further sales are rejected
    const closed = db.savePoseAndClock({ advanceMinutes: 30 }); // 08:35
    assert.equal(closed.villageVisit?.status, 'completed');
    assert.equal(closed.villageVisit?.endedMinute, 8 * 60);
    assert.throws(
      () => db.completeSale({ items: [{ productId: 'mie', quantity: 1 }], paymentMethod: 'qris' }),
      /Village Stop is closed/
    );

    // Sailing home from a completed visit keeps totals and docks at Home Dock
    const home = db.sailBoat('dock');
    assert.equal(home.snapshot.boatStop, 'dock');
    assert.equal(home.snapshot.villageVisit?.status, 'completed');
    assert.equal(home.snapshot.villageVisit?.salesCount, 2);
  } finally {
    db.close();
  }
});

test('missing a morning visit lowers reputation once at 08:00; Sunday has no visit', () => {
  const db = new RiverMarketDB(':memory:');
  try {
    const startRep = db.getState().reputation;
    // Stay at Home Dock through 07:50 — no visit row yet, no penalty yet
    const before = db.savePoseAndClock({ advanceMinutes: 110 }); // 07:50
    assert.equal(before.minuteOfDay, 7 * 60 + 50);
    assert.equal(before.villageVisit, null);
    assert.equal(before.reputation, startRep);

    // Crossing 08:00 away from the village marks the visit missed once (-2 rep)
    const missed = db.savePoseAndClock({ advanceMinutes: 20 }); // 08:10
    assert.equal(missed.villageVisit?.status, 'missed');
    assert.equal(missed.villageVisit?.visited, false);
    assert.equal(missed.villageVisit?.endedMinute, 8 * 60);
    assert.equal(missed.villageVisit?.repDelta, -2);
    assert.equal(missed.reputation, startRep - 2);

    // Further clock movement does not double-penalize
    const later = db.savePoseAndClock({ advanceMinutes: 20 });
    assert.equal(later.reputation, startRep - 2);
    assert.equal(later.villageVisit?.status, 'missed');

    // Resting to the next day records a miss for the skipped day, but Sunday (day 7) has no visit
    db.resetGame();
    const freshRep = db.getState().reputation;
    for (let d = 1; d <= 6; d++) db.rest('next_day');
    const sunday = db.getState();
    assert.equal(sunday.day, 7);
    assert.equal(sunday.villageVisit, null);
    assert.ok(sunday.reputation < freshRep);
    const sundayLater = db.savePoseAndClock({ advanceMinutes: 140 }); // 08:20 Sunday
    assert.equal(sundayLater.villageVisit, null);
    assert.equal(sundayLater.reputation, sunday.reputation);
  } finally {
    db.close();
  }
});

test('morning village visit survives a reload (SQLite reopen)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rm-visit-'));
  const file = path.join(dir, 'test.sqlite');
  try {
    let db = new RiverMarketDB(file);
    db.sailBoat('village', undefined, { day: 1, minuteOfDay: 6 * 60 + 40 });
    db.completeSale({ items: [{ productId: 'mie', quantity: 2 }], paymentMethod: 'qris' });
    const res = db.resolveCustomer({
      served: true,
      missingItems: 0,
      timedOut: false,
      customerKind: 'village_family',
    });
    const activeId = res.snapshot.villageVisit?.id;
    assert.ok(activeId !== null && activeId !== undefined);
    db.close();

    // Reopen: still moored at the village with the active visit and its counters
    db = new RiverMarketDB(file);
    const reloaded = db.getState();
    assert.equal(reloaded.boatStop, 'village');
    assert.equal(reloaded.villageVisit?.id, activeId);
    assert.equal(reloaded.villageVisit?.status, 'active');
    assert.equal(reloaded.villageVisit?.salesCount, 1);
    assert.equal(reloaded.villageVisit?.revenue, 8000);
    assert.equal(reloaded.villageVisit?.familiesServed, 1);
    assert.equal(reloaded.villageVisit?.repDelta, 3);

    // Sail home, reopen again: the completed visit report persisted too
    db.sailBoat('dock');
    db.close();
    db = new RiverMarketDB(file);
    const final = db.getState();
    assert.equal(final.boatStop, 'dock');
    assert.equal(final.villageVisit?.status, 'completed');
    assert.equal(final.villageVisit?.endedMinute, 6 * 60 + 50);
    assert.equal(final.villageVisit?.salesCount, 1);
    assert.equal(final.villageVisit?.familiesServed, 1);
    db.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('afternoon village family run still allows sales without a morning visit row', () => {
  const db = new RiverMarketDB(':memory:');
  try {
    db.sailBoat('village'); // 06:10, before the morning window: no visit row
    assert.equal(db.getState().villageVisit, null);
    // Stay moored across the morning window and into the 15:00 afternoon run
    db.savePoseAndClock({ advanceMinutes: 180 }); // 09:10 -> morning visit completed 08:30
    db.savePoseAndClock({ advanceMinutes: 180 }); // 12:10
    const afternoon = db.savePoseAndClock({ advanceMinutes: 180 }); // 15:10
    assert.equal(afternoon.minuteOfDay, 15 * 60 + 10);
    assert.equal(afternoon.villageVisit?.status, 'completed');
    assert.equal(afternoon.shopOpen, true);

    const { snapshot: afterSale, sale } = db.completeSale({
      items: [{ productId: 'mie', quantity: 2 }],
      paymentMethod: 'qris',
    });
    assert.equal(sale.total, 8000);
    assert.equal(afterSale.villageVisit?.salesCount, 0);

    // Generic reputation rules apply outside the morning visit (promo bonus still +1)
    const rep = db.resolveCustomer({
      served: true,
      missingItems: 0,
      timedOut: false,
      promoBonus: true,
    });
    assert.equal(rep.delta, 4);
    assert.equal(rep.snapshot.villageVisit?.repDelta, 0);
  } finally {
    db.close();
  }
});

test('clock hint catches the server clock up forward-only and can trigger the 08:00 visit boundary', () => {
  const db = new RiverMarketDB(':memory:');
  try {
    const startRep = db.getState().reputation;
    // Hint to 06:35 at the dock advances the server clock (used when client ticks sell/resolve)
    const first = db.resolveCustomer({
      served: true,
      missingItems: 0,
      timedOut: false,
      clock: { day: 1, minuteOfDay: 6 * 60 + 35 },
    });
    assert.equal(first.snapshot.minuteOfDay, 6 * 60 + 35);
    assert.equal(first.delta, 3);
    assert.equal(first.snapshot.villageVisit, null);

    // Backward hints are ignored
    const back = db.resolveCustomer({
      served: true,
      missingItems: 0,
      timedOut: false,
      clock: { day: 1, minuteOfDay: 6 * 60 + 10 },
    });
    assert.equal(back.snapshot.minuteOfDay, 6 * 60 + 35);

    // Oversized hints cap at +180 minutes and still process the 08:00 boundary at the dock
    const capped = db.resolveCustomer({
      served: true,
      missingItems: 0,
      timedOut: false,
      clock: { day: 1, minuteOfDay: 19 * 60 },
    });
    assert.equal(capped.snapshot.minuteOfDay, 6 * 60 + 35 + 180);
    assert.equal(capped.snapshot.villageVisit?.status, 'missed');
    assert.equal(capped.snapshot.villageVisit?.repDelta, -2);
    assert.equal(capped.snapshot.reputation, startRep + 3 + 3 + 3 - 2);
  } finally {
    db.close();
  }

  const lateDb = new RiverMarketDB(':memory:');
  try {
    const rep = lateDb.getState().reputation;
    // Leaving late: 07:55 at the dock, arrival at 08:05 -> missed at the 08:00 crossing, stop stays closed
    lateDb.savePoseAndClock({ advanceMinutes: 115 });
    const lateSail = lateDb.sailBoat('village');
    assert.equal(lateSail.snapshot.minuteOfDay, 8 * 60 + 5);
    assert.equal(lateSail.snapshot.boatStop, 'village');
    assert.equal(lateSail.snapshot.villageVisit?.status, 'missed');
    assert.equal(lateSail.snapshot.reputation, rep - 2);
    assert.throws(
      () => lateDb.completeSale({ items: [{ productId: 'mie', quantity: 1 }], paymentMethod: 'qris' }),
      /Village Stop is closed/
    );
  } finally {
    lateDb.close();
  }
});

test('helper hiring/duty switching, goal claiming, and dynamic Day 2+ pricing work atomically', () => {
  const db = new RiverMarketDB(':memory:');
  try {
    const start = db.getState();
    assert.equal(start.helperHired, false);
    assert.equal(start.market.day, 1);

    // Hire shop helper (Rp 150.000) and switch duty to serve
    const hired = db.updateHelper({ action: 'hire', duty: 'restock' });
    assert.equal(hired.helperHired, true);
    assert.equal(hired.helperDuty, 'restock');
    assert.equal(hired.cash, start.cash - 150000);

    const switched = db.updateHelper({ action: 'duty', duty: 'serve' });
    assert.equal(switched.helperDuty, 'serve');

    // Complete 3 quick sales to finish Day 1 Steady Service goal (d1_sales)
    db.completeSale({ items: [{ productId: 'mie', quantity: 1 }], paymentMethod: 'qris' });
    db.completeSale({ items: [{ productId: 'mie', quantity: 1 }], paymentMethod: 'qris' });
    const after3 = db.completeSale({ items: [{ productId: 'mie', quantity: 1 }], paymentMethod: 'qris' }).snapshot;

    const salesGoal = after3.goals.find((g) => g.id === 'd1_sales');
    assert.ok(salesGoal?.completed);
    assert.equal(salesGoal?.claimed, false);

    const claimed = db.claimGoal('d1_sales');
    assert.equal(claimed.rewardCash, 18000);
    assert.equal(claimed.snapshot.cash, after3.cash + 18000);
    assert.throws(() => db.claimGoal('d1_sales'), /already claimed/);

    // Reset restores helper and clears claimed goals
    const reset = db.resetGame();
    assert.equal(reset.helperHired, false);
    assert.equal(reset.goals.find((g) => g.id === 'd1_sales')?.claimed, false);
  } finally {
    db.close();
  }
});


test('physical supplier shopping enforces presence, bike cargo capacity, proximity unload, and spoilage', () => {
  const db = new RiverMarketDB(':memory:');
  try {
    const pasar = SUPPLIER_WORLD.pasar;
    const pasarPose = {
      x: pasar.counter.x,
      y: 0.02,
      z: pasar.counter.z,
      yaw: 0,
      pitch: 0,
      viewMode: 'third' as const,
      area: 'pasar' as const,
    };
    const pasarBike = { x: pasar.counter.x + 2, z: pasar.counter.z + 1, yaw: 0 };

    // Remote purchase from default dock pose is rejected
    assert.throws(
      () => db.purchaseStock({ supplierId: 'pasar', items: [{ productId: 'kangkung', packs: 2 }] }),
      /must be standing at the Local Market counter/
    );

    // Standing at farmer counter cannot buy pasar-exclusive assortment (and wrong supplier pose rejected)
    assert.throws(
      () =>
        db.purchaseStock({
          supplierId: 'wholesaler',
          items: [{ productId: 'mie', packs: 1 }],
          pose: pasarPose,
          bikePose: pasarBike,
        }),
      /City Wholesaler counter/
    );

    // Cold order larger than bike cooler (11 es_kelapa packs > 10 slots) is rejected atomically
    assert.throws(
      () =>
        db.purchaseStock({
          supplierId: 'pasar',
          items: [{ productId: 'es_kelapa', packs: 11 }],
          pose: pasarPose,
          bikePose: pasarBike,
        }),
      /Motorbike cooler bag is full/
    );

    // Bike parked far away from supplier cannot be loaded remotely
    assert.throws(
      () =>
        db.purchaseStock({
          supplierId: 'pasar',
          items: [{ productId: 'kangkung', packs: 2 }],
          pose: pasarPose,
          bikePose: { x: -3.2, z: -9.6, yaw: 0 },
        }),
      /motorbike is too far away/
    );

    // Valid pasar purchase: 8 kangkung (shelf life 1d) + 4 es_kelapa (cold 4 slots)
    const bought = db.purchaseStock({
      supplierId: 'pasar',
      items: [
        { productId: 'kangkung', packs: 8 },
        { productId: 'es_kelapa', packs: 4 },
      ],
      pose: pasarPose,
      bikePose: pasarBike,
    });
    assert.equal(bought.bikePose.x, pasarBike.x);
    assert.equal(bought.bikeCargoCap, 24);
    assert.equal(bought.bikeCoolerCap, 10);
    assert.equal(bought.batches.filter((b) => b.location === 'bike').reduce((s, b) => s + b.quantity, 0), 12);

    // Unload rejected when player/bike are still at market
    assert.throws(
      () => db.unloadBikeCargo({ pose: pasarPose, bikePose: pasarBike }),
      /warehouse loading bay/
    );
    assert.throws(
      () =>
        db.unloadBikeCargo({
          pose: whUnloadPose,
          bikePose: { x: -40, z: -18.8, yaw: 0 },
        }),
      /Park your motorbike next to the warehouse/
    );

    // Dry goods fit, but freezer load can fail if warehouse freezer capacity is exceeded
    const freezerUsedBefore = bought.batches
      .filter((b) => b.location === 'warehouse' && b.productId.startsWith('es_'))
      .reduce((s, b) => s + b.quantity, 0);
    assert.ok(freezerUsedBefore + 4 <= bought.warehouseFreezerCap || bought.warehouseFreezerCap < 20);

    // Fresh kangkung shelf life 1d is usable through Day 2 and spoils when Day 3 starts; es_kelapa survives
    db.rest('next_day');
    const rested = db.rest('next_day');
    assert.equal(rested.snapshot.day, 3);
    assert.ok(rested.spoiledUnits >= 8);
    const kangkungSpoil = rested.snapshot.ledger.find(
      (l) => l.type === 'spoil' && l.productId === 'kangkung' && l.location === 'bike'
    );
    assert.ok(kangkungSpoil);
    assert.equal(rested.snapshot.batches.filter((b) => b.location === 'bike' && b.productId === 'kangkung').length, 0);
    const bikeColdLeft = rested.snapshot.batches.filter((b) => b.location === 'bike' && b.productId === 'es_kelapa');
    assert.equal(bikeColdLeft.reduce((s, b) => s + b.quantity, 0), 4);

    // Ride home, unload remaining cold goods into warehouse
    const unloaded = db.unloadBikeCargo({ pose: whUnloadPose, bikePose: whUnloadBikePose });
    assert.equal(unloaded.batches.filter((b) => b.location === 'bike').length, 0);

    // Wide world pose bounds + new area ids persist
    const farPose = db.savePoseAndClock({
      pose: { ...pasarPose, x: -78.5, z: -96.2, area: 'farmer' },
      bikePose: { x: -77.8, z: -95.1, yaw: 1.2 },
    });
    assert.equal(farPose.pose.x, -78.5);
    assert.equal(farPose.pose.z, -96.2);
    assert.equal(farPose.pose.area, 'farmer');
    assert.equal(farPose.bikePose.x, -77.8);
  } finally {
    db.close();
  }
});

test('opening a legacy SQLite database migrates batches CHECK constraint and bike columns without losing stock', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rm-bike-mig-'));
  const file = path.join(tmpDir, 'legacy.sqlite');
  try {
    // Create a legacy-schema DB file (old CHECK excludes 'bike', no bike_x/z/yaw columns)
    const raw = new DatabaseSync(file);
    raw.exec(`
      CREATE TABLE game_state (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        day INTEGER NOT NULL, minute_of_day INTEGER NOT NULL, cash INTEGER NOT NULL, reputation INTEGER NOT NULL,
        graphics_quality TEXT NOT NULL, render_scale INTEGER NOT NULL DEFAULT 100,
        warehouse_freezer_cap INTEGER NOT NULL, boat_cargo_cap INTEGER NOT NULL, boat_cooler_cap INTEGER NOT NULL,
        cargo_tier INTEGER NOT NULL DEFAULT 1, cooler_tier INTEGER NOT NULL DEFAULT 1, engine_tier INTEGER NOT NULL DEFAULT 1,
        pos_x REAL NOT NULL, pos_y REAL NOT NULL, pos_z REAL NOT NULL, yaw REAL NOT NULL, pitch REAL NOT NULL,
        view_mode TEXT NOT NULL, area TEXT NOT NULL, boat_stop TEXT NOT NULL DEFAULT 'dock',
        shop_close_context TEXT NOT NULL DEFAULT '', helper_hired INTEGER NOT NULL DEFAULT 0,
        helper_duty TEXT NOT NULL DEFAULT 'restock', receipt_seq INTEGER NOT NULL
      );
      INSERT INTO game_state (
        id, day, minute_of_day, cash, reputation, graphics_quality, render_scale,
        warehouse_freezer_cap, boat_cargo_cap, boat_cooler_cap, pos_x, pos_y, pos_z, yaw, pitch, view_mode, area, receipt_seq
      ) VALUES (1, 2, 400, 999999, 50, 'high', 100, 20, 64, 12, 0, 0, -1.35, 3.14, 0, 'first', 'dock', 1);
      CREATE TABLE batches (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        product_id TEXT NOT NULL,
        location TEXT NOT NULL CHECK (location IN ('warehouse', 'boat')),
        quantity INTEGER NOT NULL CHECK (quantity >= 0),
        unit_cost INTEGER NOT NULL CHECK (unit_cost >= 0),
        purchased_day INTEGER NOT NULL, expiry_day INTEGER, supplier_id TEXT NOT NULL
      );
      INSERT INTO batches (product_id, location, quantity, unit_cost, purchased_day, expiry_day, supplier_id)
        VALUES ('mie', 'warehouse', 7, 2700, 1, NULL, 'wholesaler');
    `);
    raw.close();

    const migrated = new RiverMarketDB(file);
    try {
      const s = migrated.getState();
      assert.equal(s.cash, 999999);
      assert.equal(s.bikePose.x, -3.2);
      const mie = s.batches.find((b) => b.productId === 'mie');
      assert.equal(mie?.quantity, 7);
      assert.equal(mie?.id, 1);

      // Buying now writes location 'bike' with id continuing after migrated max(id)
      const bought = migrated.purchaseStock({
        supplierId: 'wholesaler',
        items: [{ productId: 'mie', packs: 1 }],
        pose: wsShopPose,
        bikePose: wsBikePose,
      });
      const bikeMie = bought.batches.find((b) => b.location === 'bike' && b.productId === 'mie');
      assert.ok(bikeMie);
      assert.ok(bikeMie.id > 1);
      assert.equal(bikeMie.quantity, 10);
    } finally {
      migrated.close();
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
