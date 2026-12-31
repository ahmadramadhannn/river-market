export type ProductCategory =
  | 'fruit'
  | 'vegetables'
  | 'staples'
  | 'oil'
  | 'snacks'
  | 'drinks'
  | 'ice_cream'
  | 'household';

export type SupplierId = 'pasar' | 'wholesaler' | 'farmer';

export type SessionId = 'morning' | 'noon' | 'evening';

export type BoatStop = 'dock' | 'village';

export type CustomerKind = 'boat' | 'village_kid' | 'village_family';

export type PlaceId = 'boat' | 'dock' | 'warehouse' | 'house' | 'road' | 'wholesaler' | 'pasar' | 'farmer' | 'village';

export type PaymentMethod = 'cash' | 'qris';

export type MovementType =
  | 'purchase'
  | 'load'
  | 'unload'
  | 'sale'
  | 'void'
  | 'spoil'
  | 'adjustment';

export type GraphicsQuality = 'high' | 'low';

export type RenderScale = number; // Integer percentage 50..100 (e.g. 0.7 fraction -> 70)

export type UpgradeTrack = 'cargo' | 'cooler' | 'engine';

export type HelperDuty = 'restock' | 'serve' | 'off';

export interface SupplierMarketTrend {
  supplierId: SupplierId;
  multiplier: number;
  tag: string;
}

export interface MarketForecast {
  day: number;
  seasonName: string;
  headline: string;
  demandMultipliers: Record<ProductCategory, number>;
  suppliers: Record<SupplierId, SupplierMarketTrend>;
}

export interface GoalProgress {
  id: string;
  scope: 'daily' | 'weekly';
  title: string;
  description: string;
  target: number;
  progress: number;
  rewardCash: number;
  rewardRep: number;
  unit: 'rp' | 'count';
  completed: boolean;
  claimed: boolean;
}

export interface RestockSuggestion {
  productId: string;
  productName: string;
  currentBoat: number;
  currentWarehouse: number;
  suggestedLoad: number;
  suggestedBuy: number;
  reason: string;
}

export interface ProductPricing {
  productId: string;
  customPrice: number; // Whole Rupiah before promo
  promoDiscountPct: number; // 0..30 percent off customPrice
}

export interface ProductDef {
  id: string;
  name: string;
  localName: string;
  category: ProductCategory;
  unit: string;
  sellPrice: number; // Whole Rupiah
  slots: number; // Cargo slot size per unit
  shelfLifeDays: number | null; // null = non-perishable
  needsCold: boolean; // Requires warehouse freezer & boat cooler
  lowStockThreshold: number;
  suppliers: Partial<
    Record<
      SupplierId,
      {
        price: number; // Whole Rupiah per unit
        packSize: number; // e.g., 1 at pasar/farmer, carton at wholesaler
        shelfLifeBonusDays?: number; // Local farmer gives freshest goods (+longest shelf life)
      }
    >
  >;
  color: string;
}

export interface SupplierDef {
  id: SupplierId;
  name: string;
  subtitle: string;
  tripMinutes: number; // One-way travel time in game minutes
  description: string;
}

export interface StockBatch {
  id: number;
  productId: string;
  location: 'warehouse' | 'boat' | 'bike';
  quantity: number;
  unitCost: number; // Whole Rupiah
  purchasedDay: number;
  expiryDay: number | null; // Expires at the start of day > expiryDay (usable through expiryDay)
  supplierId: SupplierId;
}

export interface LedgerEntry {
  id: number;
  day: number;
  minuteOfDay: number;
  type: MovementType;
  productId: string;
  location: 'warehouse' | 'boat' | 'bike' | 'both';
  quantityDelta: number;
  unitCost: number;
  totalValue: number;
  refId: string | null;
  note: string;
}

export interface SaleItemRecord {
  productId: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  unitCost: number;
  lineTotal: number;
  batchAllocations: Array<{ batchId: number; quantity: number; unitCost: number; expiryDay: number | null }>;
}

export interface SaleRecord {
  id: number;
  receiptNo: string;
  day: number;
  minuteOfDay: number;
  paymentMethod: PaymentMethod;
  total: number;
  cashTendered: number;
  changeAmount: number;
  cogs: number;
  status: 'completed' | 'voided';
  voidedAtMinute: number | null;
  voidedDay: number | null;
  items: SaleItemRecord[];
}

export interface DailyReport {
  day: number;
  revenue: number;
  cogs: number;
  grossProfit: number;
  spoilageCost: number;
  spoilageUnits: number;
  salesCount: number;
  voidedCount: number;
  purchasesTotal: number;
  writeOffCost: number;
  spoiledBreakdown: Array<{ productId: string; name: string; quantity: number; cost: number }>;
}

export interface BikePose {
  x: number;
  z: number;
  yaw: number; // World heading in radians; 0 faces -Z (north along main road toward farm)
}

export interface RideStatus {
  riding: boolean;
  bikeX: number;
  bikeZ: number;
  speedKmh: number;
  waypointSupplier: SupplierId | null;
}

export interface PlayerPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  viewMode: 'first' | 'third';
  area: PlaceId;
}

export interface ActiveCustomerData {
  id: string;
  name: string;
  outfitColor: string;
  hatColor: string;
  shirtColor: string;
  skinColor: string;
  items: Array<{ productId: string; quantity: number }>;
  patience: number; // 0..1
  maxPatienceSeconds: number;
  customerKind?: CustomerKind;
  orderTag?: string;
}

export interface ProjectedCustomerOrder {
  customer: ActiveCustomerData;
  screenX: number; // 0..1 normalized viewport X
  screenY: number; // 0..1 normalized viewport Y
  distance: number;
  focused: boolean;
}

export type VillageVisitStatus = 'scheduled' | 'upcoming' | 'active' | 'closing' | 'completed' | 'missed';

export interface VillageVisitSummary {
  id: number | null; // null while the visit has not started yet
  day: number;
  windowId: 'morning_visit';
  status: VillageVisitStatus;
  visited: boolean;
  startedMinute: number | null;
  endedMinute: number | null;
  salesCount: number;
  revenue: number;
  familiesServed: number;
  kidsServed: number;
  missedItems: number;
  timedOut: number;
  repDelta: number;
}

export interface ClockHint {
  day: number;
  minuteOfDay: number;
}

export interface GameStateSnapshot {
  day: number; // Starts at 1 (Monday)
  minuteOfDay: number; // 0..1440 (360 = 06:00)
  cash: number; // Whole Rupiah
  reputation: number; // 0..100
  graphicsQuality: GraphicsQuality;
  renderScale: RenderScale;
  warehouseFreezerCap: number;
  boatCargoCap: number;
  boatCoolerCap: number;
  bikeCargoCap: number;
  bikeCoolerCap: number;
  cargoTier: number;
  coolerTier: number;
  engineTier: number;
  pricing: Record<string, ProductPricing>;
  pose: PlayerPose;
  bikePose: BikePose;
  batches: StockBatch[];
  sales: SaleRecord[];
  ledger: LedgerEntry[];
  todayReport: DailyReport;
  pastReports: DailyReport[];
  lowStockProductIds: string[];
  shopOpen: boolean; // Effective market open (schedule AND not manually closed in current context)
  shopCloseContext: string; // Context key of a manual close ('' = auto/open by schedule)
  currentSession: SessionId | null;
  boatStop: BoatStop;
  villageVisit: VillageVisitSummary | null;
  helperHired: boolean;
  helperDuty: HelperDuty;
  market: MarketForecast;
  goals: GoalProgress[];
}

export interface CustomerResolveResult {
  cash?: number;
  reputation: number;
  delta: number;
}

export interface TravelResult {
  day: number;
  minuteOfDay: number;
  tripMinutes: number;
  arrivedAt: SupplierId;
}
