import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  DEFAULT_BOAT_CARGO_CAP,
  DEFAULT_BOAT_COOLER_CAP,
  DEFAULT_START_DAY,
  DEFAULT_START_MINUTE,
  DEFAULT_WAREHOUSE_FREEZER_CAP,
  PRODUCT_MAP,
  STARTING_CASH,
  STARTING_REPUTATION,
  SUPPLIERS,
} from '../shared/catalog';
import {
  advanceClock,
  getCurrentSession,
  getCurrentVillageRoute,
  getNextRestTarget,
  isMarketOpenEffective,
  isSunday,
  VILLAGE_VISIT_CLOSING_END_MINUTE,
  VILLAGE_VISIT_END_MINUTE,
  VILLAGE_VISIT_START_MINUTE,
} from '../shared/calendar';
import {
  allocateFEFO,
  assertPositiveInt,
  buildDailyReport,
  calculateCartTotals,
  calculateReputationDelta,
  clampCustomRetailPrice,
  clampPromoDiscount,
  clampReputation,
  computeExpiryDay,
  computeUsedSlots,
  findExpiredBatches,
  findLowStockProductIds,
  getDefaultPricingMap,
  getPurchaseQuote,
} from '../shared/rules';
import {
  getBikeCargoCap,
  getBikeCoolerCap,
  getNextUpgradeLevel,
  getUpgradeLevel,
  UPGRADE_TRACKS,
} from '../shared/upgrades';
import {
  BIKE_HOME,
  isNearSupplierCounter,
  isNearWarehouseBikeBay,
  SUPPLIER_WORLD,
  WORLD_LIMITS,
} from '../shared/supplierLocations';
import { clampRenderScalePercent, normalizeRenderScale } from '../shared/renderScale';
import { computeGoals, HELPER_HIRE_COST } from '../shared/goals';
import { getMarketForecast } from '../shared/market';
import {
  calculateVillageVisitReputationDelta,
  VILLAGE_VISIT_MISSED_REP_PENALTY,
} from '../shared/villageVisit';
import type {
  BikePose,
  BoatStop,
  ClockHint,
  CustomerKind,
  DailyReport,
  GameStateSnapshot,
  GraphicsQuality,
  HelperDuty,
  LedgerEntry,
  PaymentMethod,
  PlaceId,
  PlayerPose,
  ProductPricing,
  RenderScale,
  SaleItemRecord,
  SaleRecord,
  StockBatch,
  SupplierId,
  UpgradeTrack,
  VillageVisitSummary,
} from '../shared/types';

const DB_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DB_DIR, 'river-market.sqlite');

export class GameError extends Error {
  public readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export class RiverMarketDB {
  private readonly db: DatabaseSync;

  constructor(dbFilePath = DB_PATH) {
    if (dbFilePath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbFilePath), { recursive: true });
    }
    this.db = new DatabaseSync(dbFilePath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.initSchema();
    this.ensureSeeded();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS game_state (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        day INTEGER NOT NULL,
        minute_of_day INTEGER NOT NULL,
        cash INTEGER NOT NULL,
        reputation INTEGER NOT NULL,
        graphics_quality TEXT NOT NULL,
        render_scale INTEGER NOT NULL DEFAULT 100,
        warehouse_freezer_cap INTEGER NOT NULL,
        boat_cargo_cap INTEGER NOT NULL,
        boat_cooler_cap INTEGER NOT NULL,
        cargo_tier INTEGER NOT NULL DEFAULT 1,
        cooler_tier INTEGER NOT NULL DEFAULT 1,
        engine_tier INTEGER NOT NULL DEFAULT 1,
        pos_x REAL NOT NULL,
        pos_y REAL NOT NULL,
        pos_z REAL NOT NULL,
        yaw REAL NOT NULL,
        pitch REAL NOT NULL,
        bike_x REAL NOT NULL DEFAULT -3.2,
        bike_z REAL NOT NULL DEFAULT -9.6,
        bike_yaw REAL NOT NULL DEFAULT 0,
        view_mode TEXT NOT NULL,
        area TEXT NOT NULL,
        boat_stop TEXT NOT NULL DEFAULT 'dock',
        shop_close_context TEXT NOT NULL DEFAULT '',
        helper_hired INTEGER NOT NULL DEFAULT 0,
        helper_duty TEXT NOT NULL DEFAULT 'restock',
        receipt_seq INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS product_pricing (
        product_id TEXT PRIMARY KEY,
        custom_price INTEGER NOT NULL CHECK (custom_price > 0),
        promo_discount_pct INTEGER NOT NULL DEFAULT 0 CHECK (promo_discount_pct >= 0 AND promo_discount_pct <= 30)
      );

      CREATE TABLE IF NOT EXISTS batches (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        product_id TEXT NOT NULL,
        location TEXT NOT NULL CHECK (location IN ('warehouse', 'boat', 'bike')),
        quantity INTEGER NOT NULL CHECK (quantity >= 0),
        unit_cost INTEGER NOT NULL CHECK (unit_cost >= 0),
        purchased_day INTEGER NOT NULL,
        expiry_day INTEGER,
        supplier_id TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS ledger (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        day INTEGER NOT NULL,
        minute_of_day INTEGER NOT NULL,
        type TEXT NOT NULL,
        product_id TEXT NOT NULL,
        location TEXT NOT NULL,
        quantity_delta INTEGER NOT NULL,
        unit_cost INTEGER NOT NULL,
        total_value INTEGER NOT NULL,
        ref_id TEXT,
        note TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sales (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        receipt_no TEXT NOT NULL UNIQUE,
        day INTEGER NOT NULL,
        minute_of_day INTEGER NOT NULL,
        payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'qris')),
        total INTEGER NOT NULL,
        cash_tendered INTEGER NOT NULL,
        change_amount INTEGER NOT NULL,
        cogs INTEGER NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('completed', 'voided')),
        voided_day INTEGER,
        voided_minute INTEGER,
        village_visit_id INTEGER
      );

      CREATE TABLE IF NOT EXISTS village_visits (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        day INTEGER NOT NULL,
        window_id TEXT NOT NULL,
        status TEXT NOT NULL,
        visited INTEGER NOT NULL DEFAULT 0,
        started_minute INTEGER,
        ended_minute INTEGER,
        sales_count INTEGER NOT NULL DEFAULT 0,
        revenue INTEGER NOT NULL DEFAULT 0,
        families_served INTEGER NOT NULL DEFAULT 0,
        kids_served INTEGER NOT NULL DEFAULT 0,
        missed_items INTEGER NOT NULL DEFAULT 0,
        timed_out_count INTEGER NOT NULL DEFAULT 0,
        rep_delta INTEGER NOT NULL DEFAULT 0,
        UNIQUE(day, window_id)
      );

      CREATE TABLE IF NOT EXISTS sale_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
        product_id TEXT NOT NULL,
        product_name TEXT NOT NULL,
        quantity INTEGER NOT NULL,
        unit_price INTEGER NOT NULL,
        unit_cost INTEGER NOT NULL,
        line_total INTEGER NOT NULL,
        allocations_json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS claimed_goals (
        goal_id TEXT PRIMARY KEY,
        claimed_day INTEGER NOT NULL
      );
    `);

    const cols = this.db.prepare('PRAGMA table_info(game_state);').all() as Array<Record<string, unknown>>;
    const colNames = new Set(cols.map((c) => String(c.name)));
    if (!colNames.has('boat_stop')) {
      this.db.exec("ALTER TABLE game_state ADD COLUMN boat_stop TEXT NOT NULL DEFAULT 'dock';");
    }
    if (!colNames.has('cargo_tier')) {
      this.db.exec('ALTER TABLE game_state ADD COLUMN cargo_tier INTEGER NOT NULL DEFAULT 1;');
    }
    if (!colNames.has('cooler_tier')) {
      this.db.exec('ALTER TABLE game_state ADD COLUMN cooler_tier INTEGER NOT NULL DEFAULT 1;');
    }
    if (!colNames.has('engine_tier')) {
      this.db.exec('ALTER TABLE game_state ADD COLUMN engine_tier INTEGER NOT NULL DEFAULT 1;');
    }
    if (!colNames.has('render_scale')) {
      this.db.exec('ALTER TABLE game_state ADD COLUMN render_scale INTEGER NOT NULL DEFAULT 100;');
    }
    if (!colNames.has('shop_close_context')) {
      this.db.exec("ALTER TABLE game_state ADD COLUMN shop_close_context TEXT NOT NULL DEFAULT '';");
    }
    if (!colNames.has('helper_hired')) {
      this.db.exec('ALTER TABLE game_state ADD COLUMN helper_hired INTEGER NOT NULL DEFAULT 0;');
    }
    if (!colNames.has('helper_duty')) {
      this.db.exec("ALTER TABLE game_state ADD COLUMN helper_duty TEXT NOT NULL DEFAULT 'restock';");
    }
    if (!colNames.has('bike_x')) {
      this.db.exec(`ALTER TABLE game_state ADD COLUMN bike_x REAL NOT NULL DEFAULT ${BIKE_HOME.x};`);
    }
    if (!colNames.has('bike_z')) {
      this.db.exec(`ALTER TABLE game_state ADD COLUMN bike_z REAL NOT NULL DEFAULT ${BIKE_HOME.z};`);
    }
    if (!colNames.has('bike_yaw')) {
      this.db.exec(`ALTER TABLE game_state ADD COLUMN bike_yaw REAL NOT NULL DEFAULT ${BIKE_HOME.yaw};`);
    }
    const saleCols = this.db.prepare('PRAGMA table_info(sales);').all() as Array<Record<string, unknown>>;
    if (!new Set(saleCols.map((c) => String(c.name))).has('village_visit_id')) {
      this.db.exec('ALTER TABLE sales ADD COLUMN village_visit_id INTEGER;');
    }

    const batchSchema = this.db
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'batches'")
      .get() as { sql?: string } | undefined;
    if (batchSchema?.sql && !batchSchema.sql.includes("'bike'")) {
      this.db.exec(`
        CREATE TABLE batches_with_bike (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          product_id TEXT NOT NULL,
          location TEXT NOT NULL CHECK (location IN ('warehouse', 'boat', 'bike')),
          quantity INTEGER NOT NULL CHECK (quantity >= 0),
          unit_cost INTEGER NOT NULL CHECK (unit_cost >= 0),
          purchased_day INTEGER NOT NULL,
          expiry_day INTEGER,
          supplier_id TEXT NOT NULL
        );
        INSERT INTO batches_with_bike (id, product_id, location, quantity, unit_cost, purchased_day, expiry_day, supplier_id)
          SELECT id, product_id, location, quantity, unit_cost, purchased_day, expiry_day, supplier_id FROM batches;
        DROP TABLE batches;
        ALTER TABLE batches_with_bike RENAME TO batches;
      `);
    }
  }

  private withTransaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      const result = fn();
      this.db.exec('COMMIT;');
      return result;
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }

  private ensureSeeded(): void {
    const row = this.db.prepare('SELECT id FROM game_state WHERE id = 1').get();
    if (!row) {
      this.resetGame();
    }
  }

  public resetGame(): GameStateSnapshot {
    return this.withTransaction(() => {
      this.db.exec('DELETE FROM sale_items;');
      this.db.exec('DELETE FROM sales;');
      this.db.exec('DELETE FROM village_visits;');
      this.db.exec('DELETE FROM ledger;');
      this.db.exec('DELETE FROM batches;');
      this.db.exec('DELETE FROM product_pricing;');
      this.db.exec('DELETE FROM claimed_goals;');
      this.db.exec('DELETE FROM game_state;');

      // Spawn on the wooden dock facing the floating shop boat across the water edge
      this.db
        .prepare(
          `INSERT INTO game_state (
            id, day, minute_of_day, cash, reputation, graphics_quality,
            warehouse_freezer_cap, boat_cargo_cap, boat_cooler_cap,
            cargo_tier, cooler_tier, engine_tier,
            pos_x, pos_y, pos_z, yaw, pitch, view_mode, area, boat_stop, receipt_seq,
            bike_x, bike_z, bike_yaw
          ) VALUES (1, ?, ?, ?, ?, 'high', ?, ?, ?, 1, 1, 1, 0, 0, -1.35, ?, -0.06, 'first', 'dock', 'dock', 1, ?, ?, ?)`
        )
        .run(
          DEFAULT_START_DAY,
          DEFAULT_START_MINUTE,
          STARTING_CASH,
          STARTING_REPUTATION,
          DEFAULT_WAREHOUSE_FREEZER_CAP,
          DEFAULT_BOAT_CARGO_CAP,
          DEFAULT_BOAT_COOLER_CAP,
          Math.PI,
          BIKE_HOME.x,
          BIKE_HOME.z,
          BIKE_HOME.yaw
        );

      const insertBatch = this.db.prepare(
        `INSERT INTO batches (product_id, location, quantity, unit_cost, purchased_day, expiry_day, supplier_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      );
      const insertLedger = this.db.prepare(
        `INSERT INTO ledger (day, minute_of_day, type, product_id, location, quantity_delta, unit_cost, total_value, ref_id, note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      // Starter curated stock so the player can sell immediately AND see low-stock + spoilage mechanics
      const seedBatches: Array<{
        productId: string;
        location: 'warehouse' | 'boat';
        quantity: number;
        supplierId: SupplierId;
        expiryOverride?: number | null;
      }> = [
        { productId: 'pisang', location: 'boat', quantity: 5, supplierId: 'farmer' },
        { productId: 'pisang', location: 'warehouse', quantity: 4, supplierId: 'pasar' },
        { productId: 'jeruk', location: 'boat', quantity: 3, supplierId: 'pasar' },
        { productId: 'kangkung', location: 'boat', quantity: 4, supplierId: 'pasar', expiryOverride: 1 },
        { productId: 'cabai', location: 'warehouse', quantity: 2, supplierId: 'farmer' },
        { productId: 'beras', location: 'boat', quantity: 2, supplierId: 'farmer' },
        { productId: 'beras', location: 'warehouse', quantity: 3, supplierId: 'farmer' },
        { productId: 'mie', location: 'boat', quantity: 8, supplierId: 'wholesaler' },
        { productId: 'mie', location: 'warehouse', quantity: 6, supplierId: 'wholesaler' },
        { productId: 'telur', location: 'boat', quantity: 2, supplierId: 'farmer' },
        { productId: 'minyak', location: 'boat', quantity: 3, supplierId: 'wholesaler' },
        { productId: 'kerupuk', location: 'boat', quantity: 4, supplierId: 'wholesaler' },
        { productId: 'teh_botol', location: 'boat', quantity: 6, supplierId: 'wholesaler' },
        { productId: 'air_mineral', location: 'boat', quantity: 6, supplierId: 'wholesaler' },
        { productId: 'es_kelapa', location: 'boat', quantity: 4, supplierId: 'wholesaler' },
        { productId: 'es_coklat', location: 'warehouse', quantity: 3, supplierId: 'wholesaler' },
        { productId: 'sabun', location: 'boat', quantity: 3, supplierId: 'wholesaler' },
      ];

      for (const item of seedBatches) {
        const product = PRODUCT_MAP[item.productId];
        if (!product) continue;
        const offer = product.suppliers[item.supplierId] ?? Object.values(product.suppliers)[0];
        if (!offer) continue;
        const unitCost = offer.price;
        const expiryDay =
          item.expiryOverride !== undefined
            ? item.expiryOverride
            : computeExpiryDay(product, DEFAULT_START_DAY, item.supplierId);
        insertBatch.run(
          item.productId,
          item.location,
          item.quantity,
          unitCost,
          DEFAULT_START_DAY,
          expiryDay,
          item.supplierId
        );
        insertLedger.run(
          DEFAULT_START_DAY,
          DEFAULT_START_MINUTE,
          'adjustment',
          item.productId,
          item.location,
          item.quantity,
          unitCost,
          item.quantity * unitCost,
          'OPENING',
          'Opening shop stock'
        );
      }

      return this.getSnapshotInternal();
    });
  }

  private getStateRow(): Record<string, unknown> {
    return this.db.prepare('SELECT * FROM game_state WHERE id = 1').get() as Record<string, unknown>;
  }

  private getBatchesInternal(): StockBatch[] {
    const rows = this.db
      .prepare('SELECT * FROM batches WHERE quantity > 0 ORDER BY id ASC')
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: Number(r.id),
      productId: String(r.product_id),
      location: String(r.location) as StockBatch['location'],
      quantity: Number(r.quantity),
      unitCost: Number(r.unit_cost),
      purchasedDay: Number(r.purchased_day),
      expiryDay: r.expiry_day === null ? null : Number(r.expiry_day),
      supplierId: String(r.supplier_id) as SupplierId,
    }));
  }

  private getLedgerInternal(limit = 200): LedgerEntry[] {
    const rows = this.db
      .prepare('SELECT * FROM ledger ORDER BY id DESC LIMIT ?')
      .all(limit) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: Number(r.id),
      day: Number(r.day),
      minuteOfDay: Number(r.minute_of_day),
      type: String(r.type) as LedgerEntry['type'],
      productId: String(r.product_id),
      location: String(r.location) as LedgerEntry['location'],
      quantityDelta: Number(r.quantity_delta),
      unitCost: Number(r.unit_cost),
      totalValue: Number(r.total_value),
      refId: r.ref_id === null ? null : String(r.ref_id),
      note: String(r.note),
    }));
  }

  private getSalesInternal(limit = 80): SaleRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM sales ORDER BY id DESC LIMIT ?')
      .all(limit) as Array<Record<string, unknown>>;
    const itemsStmt = this.db.prepare('SELECT * FROM sale_items WHERE sale_id = ? ORDER BY id ASC');

    return rows.map((r) => {
      const id = Number(r.id);
      const itemRows = itemsStmt.all(id) as Array<Record<string, unknown>>;
      const items: SaleItemRecord[] = itemRows.map((ir) => ({
        productId: String(ir.product_id),
        productName: String(ir.product_name),
        quantity: Number(ir.quantity),
        unitPrice: Number(ir.unit_price),
        unitCost: Number(ir.unit_cost),
        lineTotal: Number(ir.line_total),
        batchAllocations: JSON.parse(String(ir.allocations_json)),
      }));
      return {
        id,
        receiptNo: String(r.receipt_no),
        day: Number(r.day),
        minuteOfDay: Number(r.minute_of_day),
        paymentMethod: String(r.payment_method) as PaymentMethod,
        total: Number(r.total),
        cashTendered: Number(r.cash_tendered),
        changeAmount: Number(r.change_amount),
        cogs: Number(r.cogs),
        status: String(r.status) as 'completed' | 'voided',
        voidedDay: r.voided_day === null ? null : Number(r.voided_day),
        voidedAtMinute: r.voided_minute === null ? null : Number(r.voided_minute),
        items,
      };
    });
  }

  private getAllSalesAndLedgerForReports(): { sales: SaleRecord[]; ledger: LedgerEntry[] } {
    const sales = this.getSalesInternal(500);
    const ledger = this.getLedgerInternal(1000);
    return { sales, ledger };
  }

  private processSpoilage(currentDay: number, minuteOfDay: number): number {
    const batches = this.getBatchesInternal();
    const expired = findExpiredBatches(batches, currentDay);
    if (expired.length === 0) return 0;

    const zeroStmt = this.db.prepare('UPDATE batches SET quantity = 0 WHERE id = ?');
    const ledgerStmt = this.db.prepare(
      `INSERT INTO ledger (day, minute_of_day, type, product_id, location, quantity_delta, unit_cost, total_value, ref_id, note)
       VALUES (?, ?, 'spoil', ?, ?, ?, ?, ?, ?, ?)`
    );

    let totalUnits = 0;
    for (const b of expired) {
      zeroStmt.run(b.id);
      const value = b.quantity * b.unitCost;
      ledgerStmt.run(
        currentDay,
        minuteOfDay,
        b.productId,
        b.location,
        -b.quantity,
        b.unitCost,
        value,
        `BATCH-${b.id}`,
        `Expired after Day ${b.expiryDay}`
      );
      totalUnits += b.quantity;
    }
    return totalUnits;
  }

  private getVisitRow(day: number): Record<string, unknown> | undefined {
    return this.db
      .prepare("SELECT * FROM village_visits WHERE day = ? AND window_id = 'morning_visit'")
      .get(day) as Record<string, unknown> | undefined;
  }

  private mapVisitRow(r: Record<string, unknown>): VillageVisitSummary {
    return {
      id: Number(r.id),
      day: Number(r.day),
      windowId: 'morning_visit',
      status: String(r.status) as VillageVisitSummary['status'],
      visited: Number(r.visited) === 1,
      startedMinute: r.started_minute === null ? null : Number(r.started_minute),
      endedMinute: r.ended_minute === null ? null : Number(r.ended_minute),
      salesCount: Number(r.sales_count),
      revenue: Number(r.revenue),
      familiesServed: Number(r.families_served),
      kidsServed: Number(r.kids_served),
      missedItems: Number(r.missed_items),
      timedOut: Number(r.timed_out_count),
      repDelta: Number(r.rep_delta),
    };
  }

  private getVillageVisitForDay(day: number): VillageVisitSummary | null {
    const row = this.getVisitRow(day);
    return row ? this.mapVisitRow(row) : null;
  }

  private insertVillageVisit(
    day: number,
    status: 'active' | 'missed',
    startedMinute: number | null,
    endedMinute: number | null,
    visited: boolean,
    repDelta: number
  ): number {
    const res = this.db
      .prepare(
        `INSERT INTO village_visits (day, window_id, status, visited, started_minute, ended_minute, rep_delta)
         VALUES (?, 'morning_visit', ?, ?, ?, ?, ?)`
      )
      .run(day, status, visited ? 1 : 0, startedMinute, endedMinute, repDelta);
    return Number(res.lastInsertRowid);
  }

  private applyReputationDeltaSql(delta: number): void {
    if (delta === 0) return;
    const row = this.getStateRow();
    const next = clampReputation(Number(row.reputation) + delta);
    this.db.prepare('UPDATE game_state SET reputation = ? WHERE id = 1').run(next);
  }

  private createMissedVisit(day: number): void {
    if (this.getVisitRow(day)) return;
    this.insertVillageVisit(
      day,
      'missed',
      null,
      VILLAGE_VISIT_END_MINUTE,
      false,
      VILLAGE_VISIT_MISSED_REP_PENALTY
    );
    this.applyReputationDeltaSql(VILLAGE_VISIT_MISSED_REP_PENALTY);
  }

  /**
   * Advances morning-visit state across a clock interval [prevTotal, newTotal].
   * Only boundary crossings act, so old saves past the window are never penalized retroactively.
   */
  private processVillageVisitsForInterval(
    prevDay: number,
    prevMin: number,
    newDay: number,
    newMin: number,
    boatStop: BoatStop
  ): void {
    const prevTotal = prevDay * 1440 + prevMin;
    const newTotal = newDay * 1440 + newMin;
    if (newTotal <= prevTotal) return;
    const setStatus = this.db.prepare('UPDATE village_visits SET status = ?, ended_minute = ? WHERE id = ?');

    for (let d = prevDay; d <= newDay; d++) {
      if (isSunday(d)) continue;
      const windowStart = d * 1440 + VILLAGE_VISIT_START_MINUTE;
      const windowEnd = d * 1440 + VILLAGE_VISIT_END_MINUTE;
      const graceEnd = d * 1440 + VILLAGE_VISIT_CLOSING_END_MINUTE;
      if (newTotal < windowStart) continue;

      const row = this.getVisitRow(d);
      if (row) {
        const status = String(row.status);
        if (status !== 'active' && status !== 'closing') continue;
        const id = Number(row.id);
        const closedAtEnd = status === 'closing' || newTotal >= windowEnd;
        if (boatStop !== 'village') {
          const endedMinute = closedAtEnd
            ? VILLAGE_VISIT_END_MINUTE
            : Math.max(VILLAGE_VISIT_START_MINUTE, Math.min(VILLAGE_VISIT_END_MINUTE, newMin));
          setStatus.run('completed', endedMinute, id);
        } else if (newTotal >= graceEnd) {
          setStatus.run('completed', VILLAGE_VISIT_END_MINUTE, id);
        } else if (closedAtEnd) {
          setStatus.run('closing', null, id);
        }
        continue;
      }

      if (boatStop === 'village' && prevTotal < windowEnd) {
        const startedMinute =
          prevTotal < windowStart
            ? VILLAGE_VISIT_START_MINUTE
            : Math.max(VILLAGE_VISIT_START_MINUTE, Math.min(VILLAGE_VISIT_END_MINUTE - 1, prevMin));
        const id = this.insertVillageVisit(d, 'active', startedMinute, null, true, 0);
        if (newTotal >= graceEnd) {
          setStatus.run('completed', VILLAGE_VISIT_END_MINUTE, id);
        } else if (newTotal >= windowEnd) {
          setStatus.run('closing', null, id);
        }
        continue;
      }

      if (prevTotal < windowEnd && newTotal >= windowEnd) {
        this.createMissedVisit(d);
      }
    }
  }

  private finalizeVillageVisitForDeparture(day: number, minuteOfDay: number): void {
    const row = this.getVisitRow(day);
    if (!row) return;
    const status = String(row.status);
    if (status !== 'active' && status !== 'closing') return;
    const endedMinute =
      status === 'closing'
        ? VILLAGE_VISIT_END_MINUTE
        : Math.max(VILLAGE_VISIT_START_MINUTE, Math.min(VILLAGE_VISIT_END_MINUTE, Math.floor(minuteOfDay)));
    this.db
      .prepare('UPDATE village_visits SET status = ?, ended_minute = ? WHERE id = ?')
      .run('completed', endedMinute, Number(row.id));
  }

  private ensureActiveVillageVisitOnArrival(day: number, minuteOfDay: number): void {
    if (isSunday(day)) return;
    if (minuteOfDay < VILLAGE_VISIT_START_MINUTE || minuteOfDay >= VILLAGE_VISIT_END_MINUTE) return;
    if (this.getVisitRow(day)) return;
    this.insertVillageVisit(day, 'active', minuteOfDay, null, true, 0);
  }

  /** Catches the server clock up to the client's local clock (forward-only, max +180m). */
  private applyClockHint(hint?: ClockHint): { prevDay: number; prevMin: number; day: number; minuteOfDay: number } {
    const row = this.getStateRow();
    const prevDay = Number(row.day);
    const prevMin = Number(row.minute_of_day);
    let day = prevDay;
    let minuteOfDay = prevMin;
    if (
      hint &&
      typeof hint.day === 'number' &&
      typeof hint.minuteOfDay === 'number' &&
      Number.isInteger(hint.day) &&
      Number.isInteger(hint.minuteOfDay)
    ) {
      const clampedMin = Math.max(0, Math.min(1439, hint.minuteOfDay));
      const delta = hint.day * 1440 + clampedMin - (prevDay * 1440 + prevMin);
      if (delta > 0) {
        const next = advanceClock(prevDay, prevMin, Math.min(180, delta));
        day = next.day;
        minuteOfDay = next.minuteOfDay;
        this.db.prepare('UPDATE game_state SET day = ?, minute_of_day = ? WHERE id = 1').run(day, minuteOfDay);
        if (next.daysCrossed > 0) {
          this.processSpoilage(day, minuteOfDay);
        }
        const boatStop: BoatStop = String(row.boat_stop) === 'village' ? 'village' : 'dock';
        this.processVillageVisitsForInterval(prevDay, prevMin, day, minuteOfDay, boatStop);
      }
    }
    return { prevDay, prevMin, day, minuteOfDay };
  }

  private getPricingInternal(): Record<string, ProductPricing> {
    const map = getDefaultPricingMap();
    const rows = this.db.prepare('SELECT * FROM product_pricing').all() as Array<Record<string, unknown>>;
    for (const r of rows) {
      const pid = String(r.product_id);
      const product = PRODUCT_MAP[pid];
      if (!product) continue;
      map[pid] = {
        productId: pid,
        customPrice: clampCustomRetailPrice(product, Number(r.custom_price)),
        promoDiscountPct: clampPromoDiscount(Number(r.promo_discount_pct)),
      };
    }
    return map;
  }

  private getSnapshotInternal(): GameStateSnapshot {
    const row = this.getStateRow();
    const day = Number(row.day);
    const minuteOfDay = Number(row.minute_of_day);
    const batches = this.getBatchesInternal();
    const pricing = this.getPricingInternal();
    const sales = this.getSalesInternal(80);
    const ledger = this.getLedgerInternal(200);
    const { sales: allSales, ledger: allLedger } = this.getAllSalesAndLedgerForReports();

    const reportDays = new Set<number>([day]);
    for (const s of allSales) reportDays.add(s.day);
    for (const l of allLedger) reportDays.add(l.day);

    const sortedDays = Array.from(reportDays).sort((a, b) => b - a);
    const todayReport: DailyReport = buildDailyReport(day, allSales, allLedger);
    const pastReports: DailyReport[] = sortedDays
      .filter((d) => d !== day)
      .slice(0, 7)
      .map((d) => buildDailyReport(d, allSales, allLedger));

    const currentSession = getCurrentSession(minuteOfDay);
    const boatStop: BoatStop = String(row.boat_stop) === 'village' ? 'village' : 'dock';
    const shopCloseContext = String(row.shop_close_context ?? '');

    const villageVisit = this.getVillageVisitForDay(day);
    const claimedRows = this.db.prepare('SELECT goal_id FROM claimed_goals').all() as Array<{ goal_id: string }>;
    const claimedGoalIds = new Set(claimedRows.map((r) => String(r.goal_id)));
    const helperDutyRaw = String(row.helper_duty ?? 'restock');
    const helperDuty: HelperDuty =
      helperDutyRaw === 'serve' || helperDutyRaw === 'off' ? helperDutyRaw : 'restock';

    const engineTier = Number(row.engine_tier ?? 1);
    return {
      day,
      minuteOfDay,
      cash: Number(row.cash),
      reputation: Number(row.reputation),
      graphicsQuality: String(row.graphics_quality) as GraphicsQuality,
      renderScale: clampRenderScalePercent(Number(row.render_scale)),
      warehouseFreezerCap: Number(row.warehouse_freezer_cap),
      boatCargoCap: Number(row.boat_cargo_cap),
      boatCoolerCap: Number(row.boat_cooler_cap),
      bikeCargoCap: getBikeCargoCap(engineTier),
      bikeCoolerCap: getBikeCoolerCap(engineTier),
      cargoTier: Number(row.cargo_tier ?? 1),
      coolerTier: Number(row.cooler_tier ?? 1),
      engineTier,
      pricing,
      pose: {
        x: Number(row.pos_x),
        y: Number(row.pos_y),
        z: Number(row.pos_z),
        yaw: Number(row.yaw),
        pitch: Number(row.pitch),
        viewMode: String(row.view_mode) as 'first' | 'third',
        area: String(row.area) as PlaceId,
      },
      bikePose: {
        x: Number(row.bike_x ?? BIKE_HOME.x),
        z: Number(row.bike_z ?? BIKE_HOME.z),
        yaw: Number(row.bike_yaw ?? BIKE_HOME.yaw),
      },
      batches,
      sales,
      ledger,
      todayReport,
      pastReports,
      lowStockProductIds: findLowStockProductIds(batches),
      shopOpen: isMarketOpenEffective(boatStop, day, minuteOfDay, shopCloseContext),
      shopCloseContext,
      currentSession: currentSession ? currentSession.id : null,
      boatStop,
      villageVisit,
      helperHired: Boolean(Number(row.helper_hired ?? 0)),
      helperDuty,
      market: getMarketForecast(day),
      goals: computeGoals({
        day,
        todayReport,
        pastReports,
        sales: allSales,
        villageVisit,
        claimedGoalIds,
      }),
    };
  }

  public getState(): GameStateSnapshot {
    return this.getSnapshotInternal();
  }

  private applyLivePosition(pose?: Partial<PlayerPose>, bikePose?: Partial<BikePose>): void {
    const row = this.getStateRow();
    const p = pose ?? {};
    const x = typeof p.x === 'number' && Number.isFinite(p.x)
      ? Math.max(WORLD_LIMITS.minX, Math.min(WORLD_LIMITS.maxX, p.x))
      : Number(row.pos_x);
    const y = typeof p.y === 'number' && Number.isFinite(p.y) ? Math.max(-2, Math.min(10, p.y)) : Number(row.pos_y);
    const z = typeof p.z === 'number' && Number.isFinite(p.z)
      ? Math.max(WORLD_LIMITS.minZ - 2, Math.min(60, p.z))
      : Number(row.pos_z);
    const yaw = typeof p.yaw === 'number' && Number.isFinite(p.yaw) ? p.yaw : Number(row.yaw);
    const pitch = typeof p.pitch === 'number' && Number.isFinite(p.pitch) ? Math.max(-1.3, Math.min(1.3, p.pitch)) : Number(row.pitch);
    const viewMode = p.viewMode === 'first' || p.viewMode === 'third' ? p.viewMode : String(row.view_mode);
    const validAreas: PlaceId[] = ['boat', 'dock', 'village', 'warehouse', 'house', 'road', 'wholesaler', 'pasar', 'farmer'];
    const area = p.area && validAreas.includes(p.area) ? p.area : String(row.area);

    this.db
      .prepare(
        `UPDATE game_state
         SET pos_x = ?, pos_y = ?, pos_z = ?, yaw = ?, pitch = ?, view_mode = ?, area = ?
         WHERE id = 1`
      )
      .run(x, y, z, yaw, pitch, viewMode, area);

    const b = bikePose ?? {};
    const bx = typeof b.x === 'number' && Number.isFinite(b.x)
      ? Math.max(WORLD_LIMITS.minX, Math.min(WORLD_LIMITS.maxX, b.x))
      : Number(row.bike_x ?? BIKE_HOME.x);
    const bz = typeof b.z === 'number' && Number.isFinite(b.z)
      ? Math.max(WORLD_LIMITS.minZ - 2, Math.min(60, b.z))
      : Number(row.bike_z ?? BIKE_HOME.z);
    const byaw = typeof b.yaw === 'number' && Number.isFinite(b.yaw) ? b.yaw : Number(row.bike_yaw ?? 0);
    this.db
      .prepare('UPDATE game_state SET bike_x = ?, bike_z = ?, bike_yaw = ? WHERE id = 1')
      .run(bx, bz, byaw);
  }

  public savePoseAndClock(input: {
    pose?: Partial<PlayerPose>;
    bikePose?: Partial<BikePose>;
    advanceMinutes?: number;
    day?: number;
    minuteOfDay?: number;
  }): GameStateSnapshot {
    return this.withTransaction(() => {
      const row = this.getStateRow();
      const startDay = Number(row.day);
      const startMin = Number(row.minute_of_day);
      const boatStop: BoatStop = String(row.boat_stop) === 'village' ? 'village' : 'dock';
      let day = startDay;
      let minuteOfDay = startMin;

      if (typeof input.advanceMinutes === 'number' && input.advanceMinutes > 0) {
        const clampedAdvance = Math.min(180, Math.floor(input.advanceMinutes));
        const next = advanceClock(day, minuteOfDay, clampedAdvance);
        day = next.day;
        minuteOfDay = next.minuteOfDay;
        if (next.daysCrossed > 0) {
          this.processSpoilage(day, minuteOfDay);
        }
      } else if (
        typeof input.day === 'number' &&
        typeof input.minuteOfDay === 'number' &&
        Number.isInteger(input.day) &&
        Number.isInteger(input.minuteOfDay)
      ) {
        // Only allow forward clock progression via auto-save
        const currentTotal = day * 1440 + minuteOfDay;
        const incomingTotal = input.day * 1440 + Math.max(0, Math.min(1439, input.minuteOfDay));
        if (incomingTotal > currentTotal && incomingTotal - currentTotal <= 180) {
          const prevDay = day;
          day = input.day;
          minuteOfDay = Math.max(0, Math.min(1439, input.minuteOfDay));
          if (day > prevDay) {
            this.processSpoilage(day, minuteOfDay);
          }
        }
      }

      if (day * 1440 + minuteOfDay > startDay * 1440 + startMin) {
        this.processVillageVisitsForInterval(startDay, startMin, day, minuteOfDay, boatStop);
      }

      this.applyLivePosition(input.pose, input.bikePose);
      this.db
        .prepare('UPDATE game_state SET day = ?, minute_of_day = ? WHERE id = 1')
        .run(day, minuteOfDay);

      return this.getSnapshotInternal();
    });
  }

  public updateSettings(input: {
    graphicsQuality?: GraphicsQuality;
    renderScale?: RenderScale;
    shopCloseContext?: string;
  }): GameStateSnapshot {
    return this.withTransaction(() => {
      if (input.graphicsQuality === 'high' || input.graphicsQuality === 'low') {
        this.db.prepare('UPDATE game_state SET graphics_quality = ? WHERE id = 1').run(input.graphicsQuality);
      }
      if (input.renderScale !== undefined) {
        const scale = normalizeRenderScale(input.renderScale);
        if (scale !== null) {
          this.db.prepare('UPDATE game_state SET render_scale = ? WHERE id = 1').run(scale);
        }
      }
      if (input.shopCloseContext !== undefined) {
        if (typeof input.shopCloseContext !== 'string' || input.shopCloseContext.length > 48) {
          throw new GameError('Invalid shop close context.');
        }
        this.db.prepare('UPDATE game_state SET shop_close_context = ? WHERE id = 1').run(input.shopCloseContext);
      }
      return this.getSnapshotInternal();
    });
  }

  public purchaseStock(input: {
    supplierId: SupplierId;
    items: Array<{ productId: string; packs: number }>;
    pose?: Partial<PlayerPose>;
    bikePose?: Partial<BikePose>;
    clock?: ClockHint;
  }): GameStateSnapshot {
    return this.withTransaction(() => {
      const supplier = SUPPLIERS[input.supplierId];
      if (!supplier) throw new GameError('Unknown supplier.');
      if (!Array.isArray(input.items) || input.items.length === 0) {
        throw new GameError('Select at least one item to buy.');
      }

      this.applyClockHint(input.clock);
      this.applyLivePosition(input.pose, input.bikePose);

      const row = this.getStateRow();
      const px = Number(row.pos_x);
      const pz = Number(row.pos_z);
      const site = SUPPLIER_WORLD[input.supplierId];
      if (!isNearSupplierCounter(input.supplierId, px, pz)) {
        throw new GameError(
          `You must be standing at the ${supplier.name} counter (${site.signTitle}) to buy there. Ride your motorbike there first.`
        );
      }
      const bikeDistance = Math.hypot(Number(row.bike_x) - site.counter.x, Number(row.bike_z) - site.counter.z);
      if (bikeDistance > site.bikeMaxDistance) {
        throw new GameError('Your motorbike is too far away to load cargo onto it. Park it near the supplier first.');
      }

      const day = Number(row.day);
      const minuteOfDay = Number(row.minute_of_day);
      const cash = Number(row.cash);
      const engineTier = Number(row.engine_tier ?? 1);
      const bikeCargoCap = getBikeCargoCap(engineTier);
      const bikeCoolerCap = getBikeCoolerCap(engineTier);
      const currentBatches = this.getBatchesInternal();
      let usedDry = computeUsedSlots(currentBatches, 'bike', false);
      let usedCold = computeUsedSlots(currentBatches, 'bike', true);

      let totalCost = 0;
      const quotes = input.items.map((item) => {
        try {
          return getPurchaseQuote(item.productId, input.supplierId, item.packs, day);
        } catch (err) {
          throw new GameError((err as Error).message);
        }
      });

      for (const q of quotes) {
        totalCost += q.totalCost;
        if (q.needsCold) usedCold += q.slotsNeeded;
        else usedDry += q.slotsNeeded;
      }

      if (usedDry > bikeCargoCap) {
        throw new GameError(
          `Motorbike rear rack is full (${usedDry}/${bikeCargoCap} dry slots after order). Unload at your warehouse first.`
        );
      }
      if (usedCold > bikeCoolerCap) {
        throw new GameError(
          `Motorbike cooler bag is full (${usedCold}/${bikeCoolerCap} cold slots after order). Unload at your warehouse first.`
        );
      }
      if (totalCost > cash) {
        throw new GameError('Not enough Rupiah cash for this order.');
      }

      this.db.prepare('UPDATE game_state SET cash = ? WHERE id = 1').run(cash - totalCost);

      const insertBatch = this.db.prepare(
        `INSERT INTO batches (product_id, location, quantity, unit_cost, purchased_day, expiry_day, supplier_id)
         VALUES (?, 'bike', ?, ?, ?, ?, ?)`
      );
      const insertLedger = this.db.prepare(
        `INSERT INTO ledger (day, minute_of_day, type, product_id, location, quantity_delta, unit_cost, total_value, ref_id, note)
         VALUES (?, ?, 'purchase', ?, 'bike', ?, ?, ?, ?, ?)`
      );

      for (const q of quotes) {
        const expiryDay = computeExpiryDay(q.product, day, input.supplierId);
        const res = insertBatch.run(
          q.product.id,
          q.units,
          q.unitCost,
          day,
          expiryDay,
          input.supplierId
        );
        const batchId = Number(res.lastInsertRowid);
        insertLedger.run(
          day,
          minuteOfDay,
          q.product.id,
          q.units,
          q.unitCost,
          q.totalCost,
          `BATCH-${batchId}`,
          `Bought from ${supplier.name} · loaded on motorbike`
        );
      }

      return this.getSnapshotInternal();
    });
  }

  public unloadBikeCargo(input: {
    pose?: Partial<PlayerPose>;
    bikePose?: Partial<BikePose>;
    clock?: ClockHint;
  } = {}): GameStateSnapshot {
    return this.withTransaction(() => {
      this.applyClockHint(input.clock);
      this.applyLivePosition(input.pose, input.bikePose);
      const row = this.getStateRow();

      if (!isNearWarehouseBikeBay(Number(row.pos_x), Number(row.pos_z), false)) {
        throw new GameError('Stand at your warehouse loading bay (front of the warehouse) to unload your motorbike.');
      }
      if (!isNearWarehouseBikeBay(Number(row.bike_x), Number(row.bike_z), true)) {
        throw new GameError('Park your motorbike next to the warehouse loading bay before unloading its cargo.');
      }

      const allBatches = this.getBatchesInternal();
      const bikeBatches = allBatches.filter((b) => b.location === 'bike' && b.quantity > 0);
      if (bikeBatches.length === 0) {
        throw new GameError('Your motorbike cargo is empty — buy goods at a supplier first.');
      }

      let coldSlotsToAdd = 0;
      for (const b of bikeBatches) {
        const product = PRODUCT_MAP[b.productId];
        if (product?.needsCold) coldSlotsToAdd += b.quantity * product.slots;
      }
      const usedFreezer = computeUsedSlots(allBatches, 'warehouse', true);
      const freezerCap = Number(row.warehouse_freezer_cap);
      if (usedFreezer + coldSlotsToAdd > freezerCap) {
        throw new GameError(
          `Warehouse freezer is too small for this load (${usedFreezer}/${freezerCap} used, needs +${coldSlotsToAdd}). Sell or clear freezer stock first.`
        );
      }

      const day = Number(row.day);
      const minuteOfDay = Number(row.minute_of_day);
      const zeroStmt = this.db.prepare('UPDATE batches SET quantity = 0 WHERE id = ?');
      const insStmt = this.db.prepare(
        `INSERT INTO batches (product_id, location, quantity, unit_cost, purchased_day, expiry_day, supplier_id)
         VALUES (?, 'warehouse', ?, ?, ?, ?, ?)`
      );
      const ledgerStmt = this.db.prepare(
        `INSERT INTO ledger (day, minute_of_day, type, product_id, location, quantity_delta, unit_cost, total_value, ref_id, note)
         VALUES (?, ?, 'unload', ?, 'both', ?, ?, ?, ?, ?)`
      );

      for (const b of bikeBatches) {
        zeroStmt.run(b.id);
        const ins = insStmt.run(
          b.productId,
          b.quantity,
          b.unitCost,
          b.purchasedDay,
          b.expiryDay,
          b.supplierId
        );
        ledgerStmt.run(
          day,
          minuteOfDay,
          b.productId,
          -b.quantity,
          b.unitCost,
          b.quantity * b.unitCost,
          `BATCH-${Number(ins.lastInsertRowid)}`,
          'Unloaded from motorbike to warehouse'
        );
      }

      return this.getSnapshotInternal();
    });
  }

  public travelToSupplier(supplierId: SupplierId): {
    snapshot: GameStateSnapshot;
    tripMinutes: number;
  } {
    return this.withTransaction(() => {
      const supplier = SUPPLIERS[supplierId];
      if (!supplier) throw new GameError('Unknown supplier.');
      const row = this.getStateRow();
      const prevDay = Number(row.day);
      const prevMin = Number(row.minute_of_day);
      const boatStop: BoatStop = String(row.boat_stop) === 'village' ? 'village' : 'dock';
      const engineLevel = getUpgradeLevel('engine', Number(row.engine_tier ?? 1));
      const tripMinutes = Math.max(
        5,
        Math.round(supplier.tripMinutes * (engineLevel.supplierSpeedMultiplier ?? 1))
      );
      const next = advanceClock(prevDay, prevMin, tripMinutes);

      this.db
        .prepare('UPDATE game_state SET day = ?, minute_of_day = ? WHERE id = 1')
        .run(next.day, next.minuteOfDay);

      if (next.daysCrossed > 0) {
        this.processSpoilage(next.day, next.minuteOfDay);
      }
      this.processVillageVisitsForInterval(prevDay, prevMin, next.day, next.minuteOfDay, boatStop);

      return {
        snapshot: this.getSnapshotInternal(),
        tripMinutes,
      };
    });
  }

  public sailBoat(stop: BoatStop, tripMinutesOverride?: number, clockHint?: ClockHint): {
    snapshot: GameStateSnapshot;
    tripMinutes: number;
    stop: BoatStop;
  } {
    if (stop !== 'dock' && stop !== 'village') {
      throw new GameError('Invalid boat stop destination.');
    }
    return this.withTransaction(() => {
      this.applyClockHint(clockHint);
      const row = this.getStateRow();
      const currentStop: BoatStop = String(row.boat_stop) === 'village' ? 'village' : 'dock';
      if (currentStop === stop) {
        return {
          snapshot: this.getSnapshotInternal(),
          tripMinutes: 0,
          stop,
        };
      }

      const engineLevel = getUpgradeLevel('engine', Number(row.engine_tier ?? 1));
      const tripMinutes = tripMinutesOverride ?? (engineLevel.sailMinutes ?? 10);
      const prevDay = Number(row.day);
      const prevMin = Number(row.minute_of_day);
      const next = advanceClock(prevDay, prevMin, tripMinutes);

      if (currentStop === 'village') {
        // Leaving the village ends an active/closing morning visit at the departure minute
        this.finalizeVillageVisitForDeparture(prevDay, prevMin);
      }
      // While under way the boat is away from the village, so the 08:00 boundary can be missed
      this.processVillageVisitsForInterval(prevDay, prevMin, next.day, next.minuteOfDay, 'dock');

      this.db
        .prepare("UPDATE game_state SET boat_stop = ?, day = ?, minute_of_day = ?, area = 'boat' WHERE id = 1")
        .run(stop, next.day, next.minuteOfDay);

      if (next.daysCrossed > 0) {
        this.processSpoilage(next.day, next.minuteOfDay);
      }
      if (stop === 'village') {
        this.ensureActiveVillageVisitOnArrival(next.day, next.minuteOfDay);
      }

      return {
        snapshot: this.getSnapshotInternal(),
        tripMinutes,
        stop,
      };
    });
  }

  public transferStock(input: {
    direction: 'load' | 'unload';
    productId: string;
    quantity: number;
  }): GameStateSnapshot {
    return this.withTransaction(() => {
      const product = PRODUCT_MAP[input.productId];
      if (!product) throw new GameError('Unknown product.');
      let qty: number;
      try {
        qty = assertPositiveInt(input.quantity, 'quantity');
      } catch (err) {
        throw new GameError((err as Error).message);
      }

      const row = this.getStateRow();
      const day = Number(row.day);
      const minuteOfDay = Number(row.minute_of_day);
      const fromLoc: 'warehouse' | 'boat' = input.direction === 'load' ? 'warehouse' : 'boat';
      const toLoc: 'warehouse' | 'boat' = input.direction === 'load' ? 'boat' : 'warehouse';
      const batches = this.getBatchesInternal();

      const slotsNeeded = qty * product.slots;
      if (toLoc === 'boat') {
        if (product.needsCold) {
          const used = computeUsedSlots(batches, 'boat', true);
          const cap = Number(row.boat_cooler_cap);
          if (used + slotsNeeded > cap) {
            throw new GameError(`Boat cooler box full (${used}/${cap} slots).`);
          }
        } else {
          const used = computeUsedSlots(batches, 'boat', false);
          const cap = Number(row.boat_cargo_cap);
          if (used + slotsNeeded > cap) {
            throw new GameError(`Boat cargo full (${used}/${cap} slots).`);
          }
        }
      } else if (product.needsCold) {
        const used = computeUsedSlots(batches, 'warehouse', true);
        const cap = Number(row.warehouse_freezer_cap);
        if (used + slotsNeeded > cap) {
          throw new GameError(`Warehouse freezer full (${used}/${cap} slots).`);
        }
      }

      let allocations;
      try {
        allocations = allocateFEFO(batches, product.id, fromLoc, qty);
      } catch (err) {
        throw new GameError((err as Error).message);
      }

      const decStmt = this.db.prepare('UPDATE batches SET quantity = quantity - ? WHERE id = ?');
      const getBatchStmt = this.db.prepare('SELECT * FROM batches WHERE id = ?');
      const insStmt = this.db.prepare(
        `INSERT INTO batches (product_id, location, quantity, unit_cost, purchased_day, expiry_day, supplier_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      );
      const ledgerStmt = this.db.prepare(
        `INSERT INTO ledger (day, minute_of_day, type, product_id, location, quantity_delta, unit_cost, total_value, ref_id, note)
         VALUES (?, ?, ?, ?, 'both', ?, ?, ?, ?, ?)`
      );

      for (const a of allocations) {
        const src = getBatchStmt.get(a.batchId) as Record<string, unknown>;
        decStmt.run(a.quantity, a.batchId);
        const inserted = insStmt.run(
          product.id,
          toLoc,
          a.quantity,
          a.unitCost,
          Number(src.purchased_day),
          src.expiry_day === null ? null : Number(src.expiry_day),
          String(src.supplier_id)
        );
        ledgerStmt.run(
          day,
          minuteOfDay,
          input.direction,
          product.id,
          input.direction === 'load' ? a.quantity : -a.quantity,
          a.unitCost,
          a.quantity * a.unitCost,
          `BATCH-${Number(inserted.lastInsertRowid)}`,
          input.direction === 'load' ? 'Loaded onto boat' : 'Unloaded to warehouse'
        );
      }

      return this.getSnapshotInternal();
    });
  }

  public completeSale(input: {
    items: Array<{ productId: string; quantity: number }>;
    paymentMethod: PaymentMethod;
    cashTendered?: number;
    clock?: ClockHint;
  }): { snapshot: GameStateSnapshot; sale: SaleRecord } {
    return this.withTransaction(() => {
      if (input.paymentMethod !== 'cash' && input.paymentMethod !== 'qris') {
        throw new GameError('Invalid payment method.');
      }

      this.applyClockHint(input.clock);

      let cart;
      const pricingMap = this.getPricingInternal();
      try {
        cart = calculateCartTotals(input.items, input.paymentMethod, input.cashTendered, pricingMap);
      } catch (err) {
        throw new GameError((err as Error).message);
      }

      const row = this.getStateRow();
      const day = Number(row.day);
      const minuteOfDay = Number(row.minute_of_day);
      const cash = Number(row.cash);
      const receiptSeq = Number(row.receipt_seq);
      const boatStop: BoatStop = String(row.boat_stop) === 'village' ? 'village' : 'dock';

      // Server checks location + game time: village sales need an active/closing morning visit
      // or the afternoon family run window.
      let visitId: number | null = null;
      if (boatStop === 'village') {
        const visitRow = this.getVisitRow(day);
        const visitStatus = visitRow ? String(visitRow.status) : '';
        if (visitRow && (visitStatus === 'active' || visitStatus === 'closing')) {
          visitId = Number(visitRow.id);
        } else {
          const route = getCurrentVillageRoute(day, minuteOfDay);
          if (!route || route.id !== 'afternoon_families') {
            throw new GameError('Village Stop is closed — morning visits run 06:30–08:00 Mon–Sat.');
          }
        }
      }

      const receiptNo = `RM-${String(day).padStart(2, '0')}-${String(receiptSeq).padStart(4, '0')}`;

      const batches = this.getBatchesInternal();
      const workingBatches = batches.map((b) => ({ ...b }));

      const decStmt = this.db.prepare('UPDATE batches SET quantity = quantity - ? WHERE id = ?');
      let totalCogs = 0;
      const preparedItems: SaleItemRecord[] = [];

      for (const line of cart.lines) {
        let allocations;
        try {
          allocations = allocateFEFO(workingBatches, line.product.id, 'boat', line.quantity);
        } catch (err) {
          throw new GameError((err as Error).message);
        }

        let lineCost = 0;
        for (const a of allocations) {
          const target = workingBatches.find((wb) => wb.id === a.batchId);
          if (target) target.quantity -= a.quantity;
          decStmt.run(a.quantity, a.batchId);
          lineCost += a.quantity * a.unitCost;
        }
        totalCogs += lineCost;
        preparedItems.push({
          productId: line.product.id,
          productName: line.product.name,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          unitCost: Math.round(lineCost / line.quantity),
          lineTotal: line.lineTotal,
          batchAllocations: allocations,
        });
      }

      const saleInsert = this.db
        .prepare(
          `INSERT INTO sales (
            receipt_no, day, minute_of_day, payment_method, total, cash_tendered, change_amount, cogs, status, village_visit_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?)`
        )
        .run(
          receiptNo,
          day,
          minuteOfDay,
          input.paymentMethod,
          cart.total,
          cart.tendered,
          cart.change,
          totalCogs,
          visitId
        );
      const saleId = Number(saleInsert.lastInsertRowid);

      const itemInsert = this.db.prepare(
        `INSERT INTO sale_items (
          sale_id, product_id, product_name, quantity, unit_price, unit_cost, line_total, allocations_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );
      const ledgerInsert = this.db.prepare(
        `INSERT INTO ledger (day, minute_of_day, type, product_id, location, quantity_delta, unit_cost, total_value, ref_id, note)
         VALUES (?, ?, 'sale', ?, 'boat', ?, ?, ?, ?, ?)`
      );

      for (const item of preparedItems) {
        itemInsert.run(
          saleId,
          item.productId,
          item.productName,
          item.quantity,
          item.unitPrice,
          item.unitCost,
          item.lineTotal,
          JSON.stringify(item.batchAllocations)
        );
        for (const a of item.batchAllocations) {
          ledgerInsert.run(
            day,
            minuteOfDay,
            item.productId,
            -a.quantity,
            a.unitCost,
            a.quantity * a.unitCost,
            receiptNo,
            `POS sale (${input.paymentMethod.toUpperCase()})`
          );
        }
      }

      this.db
        .prepare('UPDATE game_state SET cash = ?, receipt_seq = ? WHERE id = 1')
        .run(cash + cart.total, receiptSeq + 1);

      if (visitId !== null) {
        this.db
          .prepare('UPDATE village_visits SET sales_count = sales_count + 1, revenue = revenue + ? WHERE id = ?')
          .run(cart.total, visitId);
      }

      const snapshot = this.getSnapshotInternal();
      const sale = snapshot.sales.find((s) => s.id === saleId)!;
      return { snapshot, sale };
    });
  }

  public voidSale(saleId: number): GameStateSnapshot {
    return this.withTransaction(() => {
      const saleRow = this.db
        .prepare('SELECT * FROM sales WHERE id = ?')
        .get(saleId) as Record<string, unknown> | undefined;
      if (!saleRow) throw new GameError('Sale not found.', 404);
      if (String(saleRow.status) === 'voided') {
        throw new GameError('Sale is already voided.');
      }

      const row = this.getStateRow();
      const day = Number(row.day);
      const minuteOfDay = Number(row.minute_of_day);
      const cash = Number(row.cash);
      const saleTotal = Number(saleRow.total);
      const receiptNo = String(saleRow.receipt_no);

      // Mark voided (record stays in sales history!)
      this.db
        .prepare("UPDATE sales SET status = 'voided', voided_day = ?, voided_minute = ? WHERE id = ?")
        .run(day, minuteOfDay, saleId);

      const visitId =
        saleRow.village_visit_id === null || saleRow.village_visit_id === undefined
          ? null
          : Number(saleRow.village_visit_id);
      if (visitId !== null) {
        this.db
          .prepare(
            'UPDATE village_visits SET sales_count = MAX(0, sales_count - 1), revenue = MAX(0, revenue - ?) WHERE id = ?'
          )
          .run(saleTotal, visitId);
      }

      // Reverse cash (clamp safe check — allow reversing even if cash would dip below 0 only if player spent it; reject if insufficient)
      if (cash < saleTotal) {
        throw new GameError('Not enough cash on hand to refund this voided sale.');
      }
      this.db.prepare('UPDATE game_state SET cash = ? WHERE id = 1').run(cash - saleTotal);

      // Restore exact batch quantities allocated to the sale
      const itemRows = this.db
        .prepare('SELECT * FROM sale_items WHERE sale_id = ?')
        .all(saleId) as Array<Record<string, unknown>>;
      const restoreStmt = this.db.prepare('UPDATE batches SET quantity = quantity + ? WHERE id = ?');
      const ledgerInsert = this.db.prepare(
        `INSERT INTO ledger (day, minute_of_day, type, product_id, location, quantity_delta, unit_cost, total_value, ref_id, note)
         VALUES (?, ?, 'void', ?, 'boat', ?, ?, ?, ?, ?)`
      );

      for (const ir of itemRows) {
        const productId = String(ir.product_id);
        const allocations: Array<{ batchId: number; quantity: number; unitCost: number }> = JSON.parse(
          String(ir.allocations_json)
        );
        for (const a of allocations) {
          restoreStmt.run(a.quantity, a.batchId);
          ledgerInsert.run(
            day,
            minuteOfDay,
            productId,
            a.quantity,
            a.unitCost,
            a.quantity * a.unitCost,
            receiptNo,
            `Voided receipt ${receiptNo}`
          );
        }
      }

      return this.getSnapshotInternal();
    });
  }

  public writeOffBatch(input: {
    batchId: number;
    quantity: number;
    reason: string;
  }): GameStateSnapshot {
    return this.withTransaction(() => {
      let qty: number;
      try {
        qty = assertPositiveInt(input.quantity, 'write-off quantity');
      } catch (err) {
        throw new GameError((err as Error).message);
      }
      const batchRow = this.db
        .prepare('SELECT * FROM batches WHERE id = ?')
        .get(input.batchId) as Record<string, unknown> | undefined;
      if (!batchRow) throw new GameError('Batch not found.', 404);
      const currentQty = Number(batchRow.quantity);
      if (qty > currentQty) {
        throw new GameError(`Cannot write off ${qty}; batch only has ${currentQty}.`);
      }

      const row = this.getStateRow();
      const day = Number(row.day);
      const minuteOfDay = Number(row.minute_of_day);
      const unitCost = Number(batchRow.unit_cost);
      const cleanReason = (input.reason || 'Damaged / lost stock').trim().slice(0, 120);

      this.db.prepare('UPDATE batches SET quantity = quantity - ? WHERE id = ?').run(qty, input.batchId);
      this.db
        .prepare(
          `INSERT INTO ledger (day, minute_of_day, type, product_id, location, quantity_delta, unit_cost, total_value, ref_id, note)
           VALUES (?, ?, 'adjustment', ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          day,
          minuteOfDay,
          String(batchRow.product_id),
          String(batchRow.location),
          -qty,
          unitCost,
          qty * unitCost,
          `BATCH-${input.batchId}`,
          cleanReason
        );

      return this.getSnapshotInternal();
    });
  }

  public rest(mode: 'next_session' | 'next_day'): {
    snapshot: GameStateSnapshot;
    spoiledUnits: number;
  } {
    return this.withTransaction(() => {
      const row = this.getStateRow();
      const day = Number(row.day);
      const minuteOfDay = Number(row.minute_of_day);
      const boatStop: BoatStop = String(row.boat_stop) === 'village' ? 'village' : 'dock';
      const target = getNextRestTarget(day, minuteOfDay, mode);

      this.db
        .prepare('UPDATE game_state SET day = ?, minute_of_day = ? WHERE id = 1')
        .run(target.day, target.minuteOfDay);

      let spoiledUnits = 0;
      if (target.daysCrossed > 0) {
        spoiledUnits = this.processSpoilage(target.day, target.minuteOfDay);
      }
      this.processVillageVisitsForInterval(day, minuteOfDay, target.day, target.minuteOfDay, boatStop);

      return {
        snapshot: this.getSnapshotInternal(),
        spoiledUnits,
      };
    });
  }

  public purchaseUpgrade(track: UpgradeTrack): GameStateSnapshot {
    if (!UPGRADE_TRACKS[track]) {
      throw new GameError('Unknown upgrade track.');
    }
    return this.withTransaction(() => {
      const row = this.getStateRow();
      const cash = Number(row.cash);
      const day = Number(row.day);
      const minuteOfDay = Number(row.minute_of_day);
      const col = track === 'cargo' ? 'cargo_tier' : track === 'cooler' ? 'cooler_tier' : 'engine_tier';
      const currentTier = Number(row[col] ?? 1);
      const next = getNextUpgradeLevel(track, currentTier);
      if (!next) {
        throw new GameError(`${UPGRADE_TRACKS[track].title} is already at max tier.`);
      }
      if (cash < next.cost) {
        throw new GameError(`Not enough cash for ${next.name}. Need Rp ${next.cost.toLocaleString('id-ID')}.`);
      }

      const nextCargoCap = next.cargoCap ?? Number(row.boat_cargo_cap);
      const nextBoatCoolerCap = next.boatCoolerCap ?? Number(row.boat_cooler_cap);
      const nextWhFreezerCap = next.warehouseFreezerCap ?? Number(row.warehouse_freezer_cap);

      this.db
        .prepare(
          `UPDATE game_state
           SET cash = ?, ${col} = ?, boat_cargo_cap = ?, boat_cooler_cap = ?, warehouse_freezer_cap = ?
           WHERE id = 1`
        )
        .run(cash - next.cost, next.tier, nextCargoCap, nextBoatCoolerCap, nextWhFreezerCap);

      this.db
        .prepare(
          `INSERT INTO ledger (day, minute_of_day, type, product_id, location, quantity_delta, unit_cost, total_value, ref_id, note)
           VALUES (?, ?, 'adjustment', ?, 'boat', 0, ?, ?, ?, ?)`
        )
        .run(
          day,
          minuteOfDay,
          `upgrade_${track}`,
          next.cost,
          next.cost,
          `UPGRADE-${track.toUpperCase()}-T${next.tier}`,
          `Upgraded ${UPGRADE_TRACKS[track].title} to ${next.name}`
        );

      return this.getSnapshotInternal();
    });
  }

  public updateProductPricing(input: {
    productId?: string;
    customPrice?: number;
    promoDiscountPct?: number;
    resetAll?: boolean;
  }): GameStateSnapshot {
    return this.withTransaction(() => {
      if (input.resetAll) {
        this.db.exec('DELETE FROM product_pricing;');
        return this.getSnapshotInternal();
      }
      const product = input.productId ? PRODUCT_MAP[input.productId] : undefined;
      if (!product) {
        throw new GameError('Unknown product for pricing update.');
      }
      const existing = this.getPricingInternal()[product.id];
      const nextPrice = clampCustomRetailPrice(
        product,
        typeof input.customPrice === 'number' ? input.customPrice : existing.customPrice
      );
      const nextPromo = clampPromoDiscount(
        typeof input.promoDiscountPct === 'number' ? input.promoDiscountPct : existing.promoDiscountPct
      );
      this.db
        .prepare(
          `INSERT INTO product_pricing (product_id, custom_price, promo_discount_pct)
           VALUES (?, ?, ?)
           ON CONFLICT(product_id) DO UPDATE SET
             custom_price = excluded.custom_price,
             promo_discount_pct = excluded.promo_discount_pct`
        )
        .run(product.id, nextPrice, nextPromo);

      return this.getSnapshotInternal();
    });
  }

  public resolveCustomer(outcome: {
    served: boolean;
    missingItems: number;
    timedOut: boolean;
    promoBonus?: boolean;
    customerKind?: CustomerKind;
    clock?: ClockHint;
  }): { snapshot: GameStateSnapshot; delta: number } {
    return this.withTransaction(() => {
      this.applyClockHint(outcome.clock);
      const row = this.getStateRow();
      const day = Number(row.day);
      const boatStop: BoatStop = String(row.boat_stop) === 'village' ? 'village' : 'dock';
      const currentRep = Number(row.reputation);
      const served = Boolean(outcome.served);
      const timedOut = Boolean(outcome.timedOut);
      const missingItems = Math.max(0, Math.floor(outcome.missingItems || 0));
      const promoBonus = Boolean(outcome.promoBonus);

      const visitRow = boatStop === 'village' ? this.getVisitRow(day) : undefined;
      const visitStatus = visitRow ? String(visitRow.status) : '';
      const inVisit = Boolean(visitRow && (visitStatus === 'active' || visitStatus === 'closing'));

      const delta = inVisit
        ? calculateVillageVisitReputationDelta({ served, missingItems, timedOut, promoBonus })
        : calculateReputationDelta({ served, missingItems, timedOut, promoBonus });
      const nextRep = clampReputation(currentRep + delta);
      this.db.prepare('UPDATE game_state SET reputation = ? WHERE id = 1').run(nextRep);

      if (inVisit && visitRow) {
        const servedCount = served && !timedOut ? 1 : 0;
        const kidsCount = servedCount > 0 && outcome.customerKind === 'village_kid' ? 1 : 0;
        const missedCount = servedCount > 0 ? missingItems : 0;
        const timedOutCount = timedOut ? 1 : 0;
        this.db
          .prepare(
            `UPDATE village_visits
             SET families_served = families_served + ?, kids_served = kids_served + ?,
                 missed_items = missed_items + ?, timed_out_count = timed_out_count + ?,
                 rep_delta = rep_delta + ?
             WHERE id = ?`
          )
          .run(servedCount, kidsCount, missedCount, timedOutCount, delta, Number(visitRow.id));
      }

      return {
        snapshot: this.getSnapshotInternal(),
        delta,
      };
    });
  }

  public claimGoal(goalId: string): { snapshot: GameStateSnapshot; rewardCash: number; rewardRep: number } {
    return this.withTransaction(() => {
      const snap = this.getSnapshotInternal();
      const goal = snap.goals.find((g) => g.id === goalId);
      if (!goal) {
        throw new GameError('Goal not found.');
      }
      if (!goal.completed) {
        throw new GameError('This goal is not completed yet.');
      }
      if (goal.claimed) {
        throw new GameError('Goal reward already claimed.');
      }
      this.db
        .prepare('INSERT INTO claimed_goals (goal_id, claimed_day) VALUES (?, ?)')
        .run(goal.id, snap.day);
      const nextRep = clampReputation(snap.reputation + goal.rewardRep);
      this.db
        .prepare('UPDATE game_state SET cash = cash + ?, reputation = ? WHERE id = 1')
        .run(goal.rewardCash, nextRep);
      return {
        snapshot: this.getSnapshotInternal(),
        rewardCash: goal.rewardCash,
        rewardRep: goal.rewardRep,
      };
    });
  }

  public updateHelper(input: { action: 'hire' | 'duty'; duty?: HelperDuty }): GameStateSnapshot {
    return this.withTransaction(() => {
      const row = this.getStateRow();
      const hired = Boolean(Number(row.helper_hired ?? 0));
      if (input.action === 'hire') {
        if (hired) {
          return this.getSnapshotInternal();
        }
        const cash = Number(row.cash);
        if (cash < HELPER_HIRE_COST) {
          throw new GameError(`Not enough cash. Hiring a shop helper costs Rp ${HELPER_HIRE_COST.toLocaleString('id-ID')}.`);
        }
        const duty: HelperDuty =
          input.duty === 'serve' || input.duty === 'off' ? input.duty : 'restock';
        this.db
          .prepare('UPDATE game_state SET cash = cash - ?, helper_hired = 1, helper_duty = ? WHERE id = 1')
          .run(HELPER_HIRE_COST, duty);
        return this.getSnapshotInternal();
      }
      if (!hired) {
        throw new GameError('Hire a shop helper first.');
      }
      const nextDuty: HelperDuty =
        input.duty === 'serve' || input.duty === 'off' ? input.duty : 'restock';
      this.db.prepare('UPDATE game_state SET helper_duty = ? WHERE id = 1').run(nextDuty);
      return this.getSnapshotInternal();
    });
  }

  public close(): void {
    this.db.close();
  }
}
