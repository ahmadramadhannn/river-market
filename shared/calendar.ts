import type { BoatStop, SessionId } from './types';

export interface SessionWindow {
  id: SessionId;
  label: string;
  startMinute: number;
  endMinute: number;
}

export const DAY_NAMES = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;

export const SESSIONS: SessionWindow[] = [
  { id: 'morning', label: 'Morning', startMinute: 6 * 60, endMinute: 9 * 60 },
  { id: 'noon', label: 'Noon', startMinute: 11 * 60, endMinute: 14 * 60 },
  { id: 'evening', label: 'Evening', startMinute: 16 * 60, endMinute: 19 * 60 },
];

export function getDayName(day: number): string {
  const index = ((Math.max(1, Math.floor(day)) - 1) % 7 + 7) % 7;
  return DAY_NAMES[index];
}

export function isSunday(day: number): boolean {
  return getDayName(day) === 'Sunday';
}

export function getCurrentSession(minuteOfDay: number): SessionWindow | null {
  for (const s of SESSIONS) {
    if (minuteOfDay >= s.startMinute && minuteOfDay < s.endMinute) {
      return s;
    }
  }
  return null;
}

export const DOCK_RECOMMENDED_CLOSE_MINUTE = 20 * 60; // 20:00 soft evening cue (player chooses when to close)

export function isShopOpen(day: number, _minuteOfDay: number): boolean {
  return !isSunday(day);
}

/**
 * Schedule-driven market openness before manual override:
 * - Home Dock is open Mon–Sat whenever the player chooses (no forced session lockouts).
 * - Village Stop opens during scheduled village visit windows for boatless families.
 */
export function getMarketScheduleOpen(boatStop: BoatStop, day: number, minuteOfDay: number): boolean {
  if (isSunday(day)) return false;
  if (boatStop === 'village') return getCurrentVillageRoute(day, minuteOfDay) !== null;
  return true;
}

/**
 * Identifies the manual-close context:
 * - Home Dock: scoped to the day (`dock:<day>`) so closing stays closed until you reopen or start tomorrow.
 * - Village Stop: scoped to the current visit window (`village:<day>:<routeId>`).
 */
export function getMarketContextKey(boatStop: BoatStop, day: number, minuteOfDay: number): string {
  if (!getMarketScheduleOpen(boatStop, day, minuteOfDay)) return '';
  const safeDay = Math.max(1, Math.floor(day));
  if (boatStop === 'village') {
    const scope = getCurrentVillageRoute(day, minuteOfDay)?.id ?? 'window';
    return `village:${safeDay}:${scope}`;
  }
  return `dock:${safeDay}`;
}

/**
 * Manual close applies to the context it was set in (the day at Home Dock, or the visit window at Village Stop).
 */
export function isMarketManualClosed(
  boatStop: BoatStop,
  day: number,
  minuteOfDay: number,
  closeContext: string
): boolean {
  if (!closeContext) return false;
  const key = getMarketContextKey(boatStop, day, minuteOfDay);
  return key !== '' && key === closeContext;
}

export function isMarketOpenEffective(
  boatStop: BoatStop,
  day: number,
  minuteOfDay: number,
  closeContext: string
): boolean {
  return (
    getMarketScheduleOpen(boatStop, day, minuteOfDay) &&
    !isMarketManualClosed(boatStop, day, minuteOfDay, closeContext)
  );
}

export function formatClock(minuteOfDay: number): string {
  const clamped = ((Math.floor(minuteOfDay) % 1440) + 1440) % 1440;
  const hh = Math.floor(clamped / 60);
  const mm = clamped % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function advanceClock(
  day: number,
  minuteOfDay: number,
  deltaMinutes: number
): { day: number; minuteOfDay: number; daysCrossed: number } {
  const safeDelta = Math.max(0, Math.floor(deltaMinutes));
  const total = Math.floor(minuteOfDay) + safeDelta;
  const daysCrossed = Math.floor(total / 1440);
  return {
    day: day + daysCrossed,
    minuteOfDay: total % 1440,
    daysCrossed,
  };
}

export function getNextRestTarget(
  day: number,
  minuteOfDay: number,
  mode: 'next_session' | 'next_day'
): { day: number; minuteOfDay: number; daysCrossed: number } {
  if (mode === 'next_day') {
    return {
      day: day + 1,
      minuteOfDay: SESSIONS[0].startMinute,
      daysCrossed: 1,
    };
  }

  for (const s of SESSIONS) {
    if (minuteOfDay < s.startMinute) {
      return {
        day,
        minuteOfDay: s.startMinute,
        daysCrossed: 0,
      };
    }
  }

  return {
    day: day + 1,
    minuteOfDay: SESSIONS[0].startMinute,
    daysCrossed: 1,
  };
}

export function getSunProgress(minuteOfDay: number): number {
  // Maps 05:30 (330) -> 0.0, 12:30 (750) -> 0.5, 19:30 (1170) -> 1.0
  const start = 330;
  const end = 1170;
  return Math.max(0, Math.min(1, (minuteOfDay - start) / (end - start)));
}

export const BOAT_DOCK_Z = 6.2;
export const BOAT_VILLAGE_Z = 15.8;

export const VILLAGE_VISIT_START_MINUTE = 6 * 60 + 30; // 06:30
export const VILLAGE_VISIT_END_MINUTE = 8 * 60; // 08:00
export const VILLAGE_VISIT_REMINDER_START_MINUTE = 6 * 60; // 06:00
export const VILLAGE_VISIT_CLOSING_END_MINUTE = 8 * 60 + 30; // 08:30 grace to finish sales

export type VillageVisitPhase = 'none' | 'scheduled' | 'upcoming' | 'active' | 'closing' | 'ended';

/**
 * Morning village visit phase for a given game clock (Mon–Sat only):
 * - upcoming: 06:00–06:30 (reminder window before departure)
 * - active: 06:30–08:00 (landing stage open for trading)
 * - closing: 08:00–08:30 (stop closed to new shoppers; finish current sale then sail home)
 */
export function getVillageVisitPhase(day: number, minuteOfDay: number): VillageVisitPhase {
  if (isSunday(day)) return 'none';
  const m = Math.floor(minuteOfDay);
  if (m < VILLAGE_VISIT_REMINDER_START_MINUTE) return 'scheduled';
  if (m < VILLAGE_VISIT_START_MINUTE) return 'upcoming';
  if (m < VILLAGE_VISIT_END_MINUTE) return 'active';
  if (m < VILLAGE_VISIT_CLOSING_END_MINUTE) return 'closing';
  return 'ended';
}

export interface VillageRouteWindow {
  id: 'morning_visit' | 'afternoon_families';
  label: string;
  demandSummary: string;
  startMinute: number;
  endMinute: number;
}

export const VILLAGE_ROUTE_WINDOWS: VillageRouteWindow[] = [
  {
    id: 'morning_visit',
    label: 'Morning Village Visit',
    demandSummary: 'Breakfast Visit',
    startMinute: VILLAGE_VISIT_START_MINUTE,
    endMinute: VILLAGE_VISIT_END_MINUTE,
  },
  {
    id: 'afternoon_families',
    label: 'Afternoon Village Run',
    demandSummary: 'Family Dinner',
    startMinute: 15 * 60, // 15:00
    endMinute: 19 * 60, // 19:00
  },
];

export function getCurrentVillageRoute(day: number, minuteOfDay: number): VillageRouteWindow | null {
  if (isSunday(day)) return null;
  for (const w of VILLAGE_ROUTE_WINDOWS) {
    if (minuteOfDay >= w.startMinute && minuteOfDay < w.endMinute) {
      return w;
    }
  }
  return null;
}

export function isMorningVillagePeriod(minuteOfDay: number): boolean {
  const m = ((Math.floor(minuteOfDay) % 1440) + 1440) % 1440;
  return m < 12 * 60;
}

