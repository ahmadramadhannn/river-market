import type { UpgradeTrack } from './types';

export interface UpgradeLevelDef {
  tier: number;
  name: string;
  cost: number;
  summary: string;
  cargoCap?: number;
  boatCoolerCap?: number;
  warehouseFreezerCap?: number;
  bikeCargoCap?: number;
  bikeCoolerCap?: number;
  bikeTopSpeedMs?: number;
  sailMinutes?: number;
  sailAnimSeconds?: number;
  supplierSpeedMultiplier?: number;
}

export const UPGRADE_TRACKS: Record<
  UpgradeTrack,
  {
    track: UpgradeTrack;
    title: string;
    levels: UpgradeLevelDef[];
  }
> = {
  cargo: {
    track: 'cargo',
    title: 'Cargo Hold & Shelves',
    levels: [
      {
        tier: 1,
        name: 'Standard Deck Hold',
        cost: 0,
        summary: '64 dry cargo slots across twin aisle gondolas',
        cargoCap: 64,
      },
      {
        tier: 2,
        name: 'Extended Teak Racks',
        cost: 180000,
        summary: 'Expands boat dry cargo to 96 slots',
        cargoCap: 96,
      },
      {
        tier: 3,
        name: 'Double-Tier Barge Hold',
        cost: 340000,
        summary: 'Expands boat dry cargo to 132 slots',
        cargoCap: 132,
      },
    ],
  },
  cooler: {
    track: 'cooler',
    title: 'Marine Cooler & Freezer',
    levels: [
      {
        tier: 1,
        name: 'Basic Ice Chest',
        cost: 0,
        summary: '12 boat cooler slots · 20 warehouse freezer slots',
        boatCoolerCap: 12,
        warehouseFreezerCap: 20,
      },
      {
        tier: 2,
        name: 'Insulated Marine Cooler',
        cost: 140000,
        summary: '22 boat cooler slots · 32 warehouse freezer slots',
        boatCoolerCap: 22,
        warehouseFreezerCap: 32,
      },
      {
        tier: 3,
        name: 'Twin Commercial Freezer',
        cost: 260000,
        summary: '34 boat cooler slots · 48 warehouse freezer slots',
        boatCoolerCap: 34,
        warehouseFreezerCap: 48,
      },
    ],
  },
  engine: {
    track: 'engine',
    title: 'Outboard Motor & Logistics',
    levels: [
      {
        tier: 1,
        name: 'Single Outboard 15HP',
        cost: 0,
        summary: '10 min river crossing · 24-slot bike rack & 10-slot cooler (50 km/h)',
        sailMinutes: 10,
        sailAnimSeconds: 2.0,
        supplierSpeedMultiplier: 1.0,
        bikeCargoCap: 24,
        bikeCoolerCap: 10,
        bikeTopSpeedMs: 14,
      },
      {
        tier: 2,
        name: 'Twin-Prop Outboard',
        cost: 160000,
        summary: '6 min crossing · 32-slot bike rack & 16-slot cooler · 20% faster bike',
        sailMinutes: 6,
        sailAnimSeconds: 1.45,
        supplierSpeedMultiplier: 0.85,
        bikeCargoCap: 32,
        bikeCoolerCap: 16,
        bikeTopSpeedMs: 16.8,
      },
      {
        tier: 3,
        name: 'Jet River Motor',
        cost: 300000,
        summary: '3 min crossing · 44-slot bike rack & 24-slot cooler · 39% faster bike',
        sailMinutes: 3,
        sailAnimSeconds: 1.05,
        supplierSpeedMultiplier: 0.7,
        bikeCargoCap: 44,
        bikeCoolerCap: 24,
        bikeTopSpeedMs: 19.5,
      },
    ],
  },
};

export function getUpgradeLevel(track: UpgradeTrack, tier: number): UpgradeLevelDef {
  const def = UPGRADE_TRACKS[track];
  const clamped = Math.max(1, Math.min(def.levels.length, Math.floor(tier)));
  return def.levels[clamped - 1];
}

export function getNextUpgradeLevel(track: UpgradeTrack, currentTier: number): UpgradeLevelDef | null {
  const def = UPGRADE_TRACKS[track];
  const nextIdx = Math.floor(currentTier);
  if (nextIdx < 1 || nextIdx >= def.levels.length) return null;
  return def.levels[nextIdx];
}

export function getBikeCargoCap(engineTier: number): number {
  return getUpgradeLevel('engine', engineTier).bikeCargoCap ?? 24;
}

export function getBikeCoolerCap(engineTier: number): number {
  return getUpgradeLevel('engine', engineTier).bikeCoolerCap ?? 6;
}

export function getBikeTopSpeedMs(engineTier: number): number {
  return getUpgradeLevel('engine', engineTier).bikeTopSpeedMs ?? 14;
}
