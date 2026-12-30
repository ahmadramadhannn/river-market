import test from 'node:test';
import assert from 'node:assert/strict';
import { getMarketContextKey } from '../shared/calendar';
import { RiverMarketDB } from './db';

test('SQLite transaction flow: purchase -> load -> sale -> void -> rest spoilage', () => {
  const db = new RiverMarketDB(':memory:');
  try {
    const initial = db.getState();
    const startCash = initial.cash;

    // Purchase 1 pack of instant noodles from wholesaler (10 units @ Rp 2.700 = Rp 27.000)
    const afterBuy = db.purchaseStock({
      supplierId: 'wholesaler',
      items: [{ productId: 'mie', packs: 1 }],
    });
    assert.equal(afterBuy.cash, startCash - 27000);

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

    // Tier 2 Engine reduces river crossing time (10m -> 6m) and supplier motorbike trip (15m -> 13m)
    const fastSail = db.sailBoat('village');
    assert.equal(fastSail.tripMinutes, 6);
    const fastTrip = db.travelToSupplier('pasar');
    assert.equal(fastTrip.tripMinutes, 13);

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


test('market open/close manual override persists and scopes to session context', () => {
  const db = new RiverMarketDB(':memory:');
  try {
    const initial = db.getState();
    assert.equal(initial.shopCloseContext, '');
    assert.equal(initial.shopOpen, true);

    const s = db.savePoseAndClock({ advanceMinutes: 40 });
    assert.equal(s.minuteOfDay, 400);
    assert.equal(s.shopOpen, true);

    const key = getMarketContextKey(s.boatStop, s.day, s.minuteOfDay);
    const closed = db.updateSettings({ shopCloseContext: key });
    assert.equal(closed.shopCloseContext, key);
    assert.equal(closed.shopOpen, false);
    assert.equal(db.getState().shopOpen, false);

    assert.throws(() => db.updateSettings({ shopCloseContext: 'x'.repeat(60) }));

    db.savePoseAndClock({ advanceMinutes: 180 });
    const afterNoon = db.savePoseAndClock({ advanceMinutes: 120 });
    assert.equal(afterNoon.minuteOfDay, 700);
    assert.equal(afterNoon.shopOpen, true);
    assert.equal(afterNoon.shopCloseContext, key);

    const closedNoon = db.updateSettings({
      shopCloseContext: getMarketContextKey('dock', afterNoon.day, afterNoon.minuteOfDay),
    });
    assert.equal(closedNoon.shopOpen, false);
    assert.equal(db.updateSettings({ shopCloseContext: '' }).shopOpen, true);

    assert.equal(db.resetGame().shopCloseContext, '');
  } finally {
    db.close();
  }
});
