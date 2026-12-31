import test from 'node:test';
import assert from 'node:assert/strict';
import { PRODUCTS, SUPPLIERS } from './catalog';
import { computeUsedSlots, getPurchaseQuote } from './rules';
import {
  BIKE_HOME,
  computeRideClockMinutesPerSecond,
  estimateSupplierRideMinutes,
  findSupplierAtPosition,
  getCompassDirectionLabel,
  getSupplierRouteLength,
  isNearSupplierCounter,
  isNearWarehouseBikeBay,
  SUPPLIER_WORLD_LIST,
  WAREHOUSE_BIKE_BAY,
  WORLD_LIMITS,
} from './supplierLocations';
import type { SupplierId, StockBatch } from './types';

test('supplier world sites are distinct, reachable from home road network, and match catalog offers', () => {
  assert.equal(SUPPLIER_WORLD_LIST.length, 3);
  for (const site of SUPPLIER_WORLD_LIST) {
    assert.ok(site.bounds.minX < site.bounds.maxX);
    assert.ok(site.bounds.minZ < site.bounds.maxZ);
    assert.equal(findSupplierAtPosition(site.counter.x, site.counter.z), site.id);
    assert.ok(isNearSupplierCounter(site.id, site.counter.x, site.counter.z));
    assert.ok(isNearSupplierCounter(site.id, site.counter.x + 2, site.counter.z + 1));
    assert.ok(!isNearSupplierCounter(site.id, BIKE_HOME.x, BIKE_HOME.z));
    assert.ok(site.counter.x > WORLD_LIMITS.minX && site.counter.x < WORLD_LIMITS.maxX);
    assert.ok(site.counter.z > WORLD_LIMITS.minZ && site.counter.z < WORLD_LIMITS.maxZ);
    const first = site.route[0];
    assert.ok(first, 'route has at least one waypoint');
    assert.ok(Math.abs(first[1] - (-13.2)) < 0.01 || Math.abs(first[0] - (-0.8)) < 0.01);

    const offered = PRODUCTS.filter((p) => p.suppliers[site.id]);
    assert.ok(offered.length >= 5, `${site.id} offers multiple products`);
    for (const p of offered) {
      const quote = getPurchaseQuote(p.id, site.id as SupplierId, 1, 1);
      assert.ok(quote.totalCost > 0);
      assert.ok(quote.units > 0);
    }
  }
  assert.equal(findSupplierAtPosition(0, 0), null);
});

test('estimated ride times shrink with engine tier and match catalog reference ballparks on tier 1', () => {
  for (const id of ['pasar', 'farmer', 'wholesaler'] as const) {
    const r1 = estimateSupplierRideMinutes(id, 1);
    const r2 = estimateSupplierRideMinutes(id, 2);
    const r3 = estimateSupplierRideMinutes(id, 3);
    assert.ok(r1 <= SUPPLIERS[id].tripMinutes + 1);
    assert.ok(r2 < r1);
    assert.ok(r3 < r2);
    assert.ok(getSupplierRouteLength(id) > 40);
  }
  assert.equal(computeRideClockMinutesPerSecond(0, 14), 1);
  assert.equal(computeRideClockMinutesPerSecond(14, 14), 3.3);
});

test('warehouse unload bay requires proximity and bike slots separate dry from cold', () => {
  assert.ok(isNearWarehouseBikeBay(WAREHOUSE_BIKE_BAY.x, WAREHOUSE_BIKE_BAY.z));
  assert.ok(!isNearWarehouseBikeBay(-40, -18.8, false));
  assert.ok(!isNearWarehouseBikeBay(4.6, -14.0, true));

  const batches: StockBatch[] = [
    { id: 1, productId: 'beras', location: 'bike', quantity: 2, unitCost: 24500, purchasedDay: 1, expiryDay: 30, supplierId: 'farmer' },
    { id: 2, productId: 'es_kelapa', location: 'bike', quantity: 3, unitCost: 4800, purchasedDay: 1, expiryDay: 7, supplierId: 'pasar' },
    { id: 3, productId: 'mie', location: 'warehouse', quantity: 10, unitCost: 2700, purchasedDay: 1, expiryDay: null, supplierId: 'wholesaler' },
  ];
  assert.equal(computeUsedSlots(batches, 'bike', false), 4);
  assert.equal(computeUsedSlots(batches, 'bike', true), 3);
  assert.equal(computeUsedSlots(batches, 'warehouse', false), 10);
  assert.equal(getPurchaseQuote('es_kelapa', 'pasar', 1, 1).needsCold, true);
  assert.equal(getCompassDirectionLabel(0, 0, -10, 0), 'W');
  assert.equal(getCompassDirectionLabel(0, 0, 0, -10), 'N');
});
