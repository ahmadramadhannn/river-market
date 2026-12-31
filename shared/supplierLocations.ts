import type { BikePose, PlaceId, SupplierId } from './types';
import { getBikeTopSpeedMs } from './upgrades';

export interface SupplierWorldSite {
  id: SupplierId;
  placeId: PlaceId;
  signTitle: string;
  signSubtitle: string;
  signBg: string;
  accentColor: string;
  mapColor: string;
  /** Compound visual center (banners, compound layout anchor) */
  center: { x: number; z: number };
  /** Physical shop counter interaction center */
  counter: { x: number; z: number };
  shopRadius: number;
  purchaseRadius: number;
  bikeMaxDistance: number;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  /** Main-road waypoints from home bike parking to the shop counter */
  route: ReadonlyArray<readonly [number, number]>;
  routeHint: string;
  mapLabel: string;
}

export const WORLD_LIMITS = {
  minX: -94,
  maxX: 94,
  minZ: -112,
  maxZ: 1.2,
} as const;

export const MAIN_ROAD_Z = -13.2;
export const FARM_ROAD_X = -0.8;
export const MAIN_ROAD_WIDTH = 5.2;
export const FARM_ROAD_WIDTH = 5.2;
/** North-south arterial farm road center X runs from main road junction to farmer counter */
export const FARM_ROAD_MIN_Z = -80.5;

export const BIKE_HOME: BikePose = { x: -3.2, z: -9.6, yaw: 0 };

/** Front-of-warehouse apron where motorbike goods are unloaded into warehouse stock. */
export const WAREHOUSE_BIKE_BAY = {
  x: 4.6,
  z: -2.9,
  playerRadius: 5.6,
  bikeRadius: 9.0,
  bikeParking: { x: 2.8, z: -6.2 },
} as const;

export const SUPPLIER_WORLD: Record<SupplierId, SupplierWorldSite> = {
  pasar: {
    id: 'pasar',
    placeId: 'pasar',
    signTitle: 'PASAR PAGI',
    signSubtitle: 'LOCAL MARKET · FRESH & PANTRY',
    signBg: '#7a2822',
    accentColor: '#d94836',
    mapColor: '#d94836',
    center: { x: -40, z: -26 },
    counter: { x: -40, z: -18.8 },
    shopRadius: 3.4,
    purchaseRadius: 5.2,
    bikeMaxDistance: 26,
    bounds: { minX: -53, maxX: -27, minZ: -36, maxZ: -15.8 },
    route: [
      [-3.2, -13.2],
      [-40, -13.2],
      [-40, -18.8],
    ],
    routeHint: 'Head west along the main road — red awnings on the north side past the riverside homes.',
    mapLabel: 'Local Market',
  },
  farmer: {
    id: 'farmer',
    placeId: 'farmer',
    signTitle: 'KEBUN PAK HASAN',
    signSubtitle: 'LOCAL FARMER · FRESH HARVEST',
    signBg: '#244b2a',
    accentColor: '#5aa843',
    mapColor: '#3d8b40',
    center: { x: 0, z: -86 },
    counter: { x: -0.8, z: -78.6 },
    shopRadius: 3.6,
    purchaseRadius: 5.4,
    bikeMaxDistance: 28,
    bounds: { minX: -18, maxX: 17, minZ: -110, maxZ: -70 },
    route: [
      [-0.8, -13.2],
      [-0.8, -78.6],
    ],
    routeHint: 'Take the north farm road straight inland from the main road junction to Pak Hasan’s gate.',
    mapLabel: 'Local Farmer',
  },
  wholesaler: {
    id: 'wholesaler',
    placeId: 'wholesaler',
    signTitle: 'GROSIR KOTA',
    signSubtitle: 'CITY WHOLESALER · CARTON PRICES',
    signBg: '#293d52',
    accentColor: '#2f5d8c',
    mapColor: '#2f5d8c',
    center: { x: 68, z: -25 },
    counter: { x: 64.6, z: -19.6 },
    shopRadius: 3.2,
    purchaseRadius: 4.8,
    bikeMaxDistance: 26,
    bounds: { minX: 52, maxX: 86, minZ: -40, maxZ: -15.8 },
    route: [
      [-0.8, -13.2],
      [64.6, -13.2],
      [64.6, -19.6],
    ],
    routeHint: 'Ride east along the main road to the blue Grosir Kota depot on the north side.',
    mapLabel: 'City Wholesaler',
  },
};

export const SUPPLIER_WORLD_LIST: SupplierWorldSite[] = [
  SUPPLIER_WORLD.pasar,
  SUPPLIER_WORLD.farmer,
  SUPPLIER_WORLD.wholesaler,
];

export const RIDE_CLOCK_MINUTES_PER_SECOND = 3.3;

export function getSupplierWorldSite(supplierId: SupplierId): SupplierWorldSite {
  return SUPPLIER_WORLD[supplierId];
}

export function isInsideSupplierBounds(supplierId: SupplierId, x: number, z: number): boolean {
  const b = SUPPLIER_WORLD[supplierId].bounds;
  return x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ;
}

export function findSupplierAtPosition(x: number, z: number): SupplierId | null {
  for (const site of SUPPLIER_WORLD_LIST) {
    if (isInsideSupplierBounds(site.id, x, z)) return site.id;
  }
  return null;
}

export function isNearSupplierCounter(supplierId: SupplierId, x: number, z: number): boolean {
  const site = SUPPLIER_WORLD[supplierId];
  return Math.hypot(x - site.counter.x, z - site.counter.z) <= site.purchaseRadius;
}

export function isNearWarehouseBikeBay(x: number, z: number, forBike = false): boolean {
  const r = forBike ? WAREHOUSE_BIKE_BAY.bikeRadius : WAREHOUSE_BIKE_BAY.playerRadius;
  return Math.hypot(x - WAREHOUSE_BIKE_BAY.x, z - WAREHOUSE_BIKE_BAY.z) <= r;
}

export function getSupplierRouteLength(supplierId: SupplierId): number {
  const pts: Array<readonly [number, number]> = [[BIKE_HOME.x, BIKE_HOME.z], ...SUPPLIER_WORLD[supplierId].route];
  let len = 0;
  for (let i = 1; i < pts.length; i++) {
    len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  }
  return len;
}

export function estimateSupplierRideMinutes(supplierId: SupplierId, engineTier: number): number {
  const avgSpeed = getBikeTopSpeedMs(engineTier) * 0.72;
  const seconds = getSupplierRouteLength(supplierId) / avgSpeed;
  return Math.max(4, Math.round(seconds * RIDE_CLOCK_MINUTES_PER_SECOND));
}

export function computeRideClockMinutesPerSecond(speedMs: number, topSpeedMs: number): number {
  const ratio = Math.min(1, Math.abs(speedMs) / Math.max(1, topSpeedMs));
  return 1 + (RIDE_CLOCK_MINUTES_PER_SECOND - 1) * ratio;
}

export function getCompassDirectionLabel(fromX: number, fromZ: number, toX: number, toZ: number): string {
  const dx = toX - fromX;
  const dz = toZ - fromZ;
  if (Math.hypot(dx, dz) < 3) return 'Here';
  const angle = (Math.atan2(dx, -dz) * 180) / Math.PI; // 0 = north (-Z), clockwise positive
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round(((angle + 360) % 360) / 45) % 8;
  return dirs[idx];
}
