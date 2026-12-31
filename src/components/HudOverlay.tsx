import { useMemo, useState } from 'react';
import {
  Anchor,
  Bike,
  ClipboardList,
  Cloud,
  CloudRain,
  CloudSun,
  Compass,
  Eye,
  Home,
  Menu,
  Package,
  Store,
  Sun,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  DOCK_RECOMMENDED_CLOSE_MINUTE,
  formatClock,
  getCurrentVillageRoute,
  getDayName,
  getMarketScheduleOpen,
  getVillageVisitPhase,
  isSunday,
  VILLAGE_VISIT_END_MINUTE,
  VILLAGE_VISIT_START_MINUTE,
} from '../../shared/calendar';
import { PRODUCT_MAP } from '../../shared/catalog';
import type { InteractionZone } from '../../shared/collision';
import {
  computeUsedSlots,
  formatRupiah,
  getEffectiveUnitPrice,
  getProductStockCounts,
} from '../../shared/rules';
import type { BoatStop, GameStateSnapshot, ProjectedCustomerOrder, RideStatus, SupplierId } from '../../shared/types';
import { getCompassDirectionLabel, SUPPLIER_WORLD } from '../../shared/supplierLocations';
import type { WeatherState } from '../../shared/weather';
import type { EngineStats } from '../game/RiverMarketEngine';

interface HudOverlayProps {
  state: GameStateSnapshot;
  nearestZone: InteractionZone | null;
  waitingCustomerCount: number;
  orderPreviews: ProjectedCustomerOrder[];
  viewMode: 'first' | 'third';
  weather: WeatherState;
  muted: boolean;
  showF3: boolean;
  showFpsCounter: boolean;
  stats: EngineStats;
  sailing?: boolean;
  rideStatus: RideStatus;
  waypoint: SupplierId | null;
  playerPos: { x: number; z: number };
  onSetWaypoint: (id: SupplierId | null) => void;
  onToggleRide: () => void;
  onOpenPanel: (panel: 'pos' | 'warehouse' | 'supplier' | 'house' | 'pause') => void;
  onSailStop: (stop: BoatStop) => void;
  onInteract: () => void;
  onToggleView: () => void;
  onToggleMute: () => void;
  onToggleF3: () => void;
  onToggleMarketOpen: () => void;
  onClaimGoal: (goalId: string) => Promise<void>;
  marketToggleBusy?: boolean;
  onTouchMove: (x: number, z: number) => void;
  notice: string | null;
}

export function HudOverlay({
  state,
  nearestZone,
  waitingCustomerCount,
  orderPreviews,
  viewMode,
  weather,
  muted,
  showF3,
  showFpsCounter,
  stats,
  sailing = false,
  rideStatus,
  waypoint,
  playerPos,
  onSetWaypoint,
  onToggleRide,
  onOpenPanel,
  onSailStop,
  onInteract,
  onToggleView,
  onToggleMute,
  onToggleF3,
  onToggleMarketOpen,
  onClaimGoal,
  marketToggleBusy = false,
  onTouchMove,
  notice,
}: HudOverlayProps) {
  const [goalsOpen, setGoalsOpen] = useState(false);
  const [claimingId, setClaimingId] = useState<string | null>(null);
  const claimableGoals = useMemo(
    () => state.goals.filter((g) => g.completed && !g.claimed).length,
    [state.goals]
  );
  const scheduleOpen = getMarketScheduleOpen(state.boatStop, state.day, state.minuteOfDay);
  const manualClosed = scheduleOpen && !state.shopOpen;
  const villageRoute = getCurrentVillageRoute(state.day, state.minuteOfDay);
  const isLateEvening = state.minuteOfDay >= 19 * 60;
  const isPastRecommendedClose = state.minuteOfDay >= DOCK_RECOMMENDED_CLOSE_MINUTE;
  const visitPhase = getVillageVisitPhase(state.day, state.minuteOfDay);
  const visitActive = visitPhase === 'active';
  const visitClosing = visitPhase === 'closing';
  const sunday = isSunday(state.day);
  const atVillage = state.boatStop === 'village';
  const atVillageClosing = atVillage && visitClosing;
  const showVisitReminder = !atVillage && (visitPhase === 'upcoming' || visitActive);
  const visitReminderMinutes =
    visitPhase === 'upcoming'
      ? Math.max(0, VILLAGE_VISIT_START_MINUTE - state.minuteOfDay)
      : Math.max(0, VILLAGE_VISIT_END_MINUTE - state.minuteOfDay);
  const seaRouteHighlight =
    state.boatStop === 'dock' && (villageRoute !== null || visitActive || visitPhase === 'upcoming');
  const cargoUsed = computeUsedSlots(state.batches, 'boat', false);
  const coolerUsed = computeUsedSlots(state.batches, 'boat', true);
  const bikeDryUsed = computeUsedSlots(state.batches, 'bike', false);
  const bikeColdUsed = computeUsedSlots(state.batches, 'bike', true);
  const waypointSite = waypoint ? SUPPLIER_WORLD[waypoint] : null;
  const lowCount = state.lowStockProductIds.length;
  const nextStop: BoatStop = state.boatStop === 'dock' ? 'village' : 'dock';
  const stockCounts = useMemo(() => getProductStockCounts(state.batches), [state.batches]);
  const visiblePreviews = useMemo(() => {
    const sorted = [...orderPreviews].sort((a, b) => {
      if (a.focused !== b.focused) return a.focused ? -1 : 1;
      return a.distance - b.distance;
    });
    const placed: ProjectedCustomerOrder[] = [];
    for (const candidate of sorted) {
      const overlaps = placed.some(
        (p) => Math.abs(p.screenX - candidate.screenX) < 0.18 && Math.abs(p.screenY - candidate.screenY) < 0.14
      );
      if (!overlaps) placed.push(candidate);
    }
    return placed;
  }, [orderPreviews]);

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-2.5 sm:p-4 md:p-5">
      {/* Live 3D Quick-View Customer Order Previews */}
      {visiblePreviews.map((preview) => {
        const cust = preview.customer;
        const estTotal = cust.items.reduce((sum, item) => {
          const p = PRODUCT_MAP[item.productId];
          if (!p) return sum;
          return sum + getEffectiveUnitPrice(p, state.pricing).effectivePrice * item.quantity;
        }, 0);
        const patiencePct = Math.max(0, Math.min(100, Math.round(cust.patience * 100)));
        const hasPromoItem = cust.items.some(
          (item) => (state.pricing[item.productId]?.promoDiscountPct ?? 0) > 0
        );

        return (
          <div
            key={cust.id}
            data-testid="order-preview-card"
            data-focused={preview.focused ? 'true' : 'false'}
            className={`fixed pointer-events-none rounded-xl px-3 py-2 text-teak-950 transition-opacity ${
              preview.focused ? 'z-20 w-56' : 'z-10 w-44 opacity-90'
            }`}
            style={{
              left: `${(preview.screenX * 100).toFixed(2)}%`,
              top: `${(preview.screenY * 100).toFixed(2)}%`,
              transform: 'translate(-50%, -100%)',
              background: preview.focused ? 'rgba(250, 247, 242, 0.96)' : 'rgba(250, 247, 242, 0.88)',
              border: preview.focused
                ? '1.5px solid rgba(27, 92, 88, 0.65)'
                : '1px solid rgba(89, 67, 49, 0.18)',
              boxShadow: '0 8px 22px rgba(27, 20, 14, 0.18)',
            }}
          >
            <div className="flex items-center justify-between gap-2 text-xs font-bold leading-tight">
              <span className="truncate">{cust.name}</span>
              <span
                className={`tabular-nums text-[11px] font-semibold ${
                  patiencePct > 45 ? 'text-river-700' : 'text-spice-600'
                }`}
              >
                {patiencePct}%
              </span>
            </div>

            {cust.orderTag && (
              <div className="flex items-center justify-between gap-1 text-[10px] font-semibold text-market-600 mt-0.5">
                <span className="truncate">{cust.orderTag}</span>
                {hasPromoItem && <span className="text-river-700 shrink-0">Promo</span>}
              </div>
            )}

            {preview.focused ? (
              <div className="mt-1.5 space-y-1 text-[11px] tabular-nums">
                {cust.items.map((item) => {
                  const prod = PRODUCT_MAP[item.productId];
                  const inBoat = stockCounts[item.productId]?.boat ?? 0;
                  const ready = inBoat >= item.quantity;
                  return (
                    <div key={item.productId} className="flex items-center justify-between gap-2">
                      <span className="truncate text-teak-900">
                        {item.quantity}x {prod?.name ?? item.productId}
                      </span>
                      <span className={ready ? 'text-river-700 font-semibold shrink-0' : 'text-spice-600 font-semibold shrink-0'}>
                        {ready ? '✓ Ready' : `Need ${item.quantity - inBoat}`}
                      </span>
                    </div>
                  );
                })}
                <div className="flex items-center justify-between pt-1 mt-1 border-t border-rattan-200 font-semibold text-xs">
                  <span className="text-teak-700">Est. Total</span>
                  <span>{formatRupiah(estTotal)}</span>
                </div>
              </div>
            ) : (
              <div className="mt-1 text-[11px] text-teak-800 truncate tabular-nums">
                {cust.items.map((i) => `${i.quantity}x ${PRODUCT_MAP[i.productId]?.name ?? i.productId}`).join(', ')}
              </div>
            )}

            <div className="h-1 bg-rattan-200 rounded-full mt-1.5 overflow-hidden">
              <div
                className={patiencePct > 45 ? 'h-full bg-river-600' : 'h-full bg-spice-600'}
                style={{ width: `${patiencePct}%` }}
              />
            </div>
          </div>
        );
      })}

      {/* Top perimeter corners */}
      <div className="flex items-start justify-between gap-2 sm:gap-4">
        {/* Top-left: Compact ledger readout + live FPS counter */}
        <div className="flex flex-col items-start gap-2 pointer-events-none min-w-0">
          <div
            className="rounded-xl px-3 py-2 sm:px-4 sm:py-2.5 pointer-events-auto max-w-[54vw] sm:max-w-none"
            style={{
              background: 'rgba(250, 247, 242, 0.9)',
              border: '1px solid rgba(89, 67, 49, 0.16)',
              boxShadow: '0 6px 20px rgba(27, 20, 14, 0.12)',
            }}
          >
            <div className="flex items-baseline gap-2 flex-wrap">
              <span
                className="text-base sm:text-xl font-bold text-teak-950 tabular-nums leading-none"
                data-testid="hud-cash"
              >
                {formatRupiah(state.cash)}
              </span>
              <span className="text-[11px] sm:text-xs font-medium text-teak-700 tabular-nums">
                Rep {state.reputation}
              </span>
            </div>
            <div className="hidden sm:flex items-center gap-2 text-[11px] text-teak-700 mt-1">
              <span className="font-semibold text-river-700">{state.market.seasonName}</span>
              {state.helperHired && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="capitalize font-medium">
                    Helper: {state.helperDuty}
                  </span>
                </>
              )}
            </div>
            <div className="flex items-center gap-2 text-xs text-teak-800 mt-1 tabular-nums">
              <span className="font-semibold">
                {getDayName(state.day)} {formatClock(state.minuteOfDay)}
              </span>
              <span aria-hidden="true">·</span>
              <span
                data-testid="hud-market-status"
                className={
                  state.shopOpen
                    ? 'text-river-700 font-semibold'
                    : manualClosed || atVillageClosing
                    ? 'text-spice-600 font-semibold'
                    : 'text-market-600 font-medium'
                }
              >
                {state.shopOpen
                  ? atVillage && villageRoute
                    ? `Open · ${villageRoute.label}`
                    : atVillage
                    ? 'Open · Village Trading'
                    : isLateEvening
                    ? 'Open · Evening'
                    : 'Open · Home Dock'
                  : manualClosed
                  ? atVillage
                    ? 'Closed (Manual)'
                    : 'Closed (By You)'
                  : atVillageClosing
                  ? 'Visit Closing · Finish Sales'
                  : sunday
                  ? 'Closed (Sunday)'
                  : 'Village Visit Closed'}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Boat {cargoUsed}/{state.boatCargoCap}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Cooler {coolerUsed}/{state.boatCoolerCap}
              </span>
              <span aria-hidden="true">·</span>
              <span
                className="inline-flex items-center gap-1 font-medium text-teak-800"
                data-testid="hud-weather"
              >
                {weather.phase === 'shower' ? (
                  <CloudRain className="w-3.5 h-3.5 text-river-700" />
                ) : weather.phase === 'sunbreak' ? (
                  <CloudSun className="w-3.5 h-3.5 text-market-600" />
                ) : weather.phase === 'breezy' ? (
                  <Cloud className="w-3.5 h-3.5 text-teak-600" />
                ) : (
                  <Sun className="w-3.5 h-3.5 text-market-600" />
                )}
                {weather.label}
              </span>
              <span aria-hidden="true">·</span>
              <span
                className="font-semibold text-river-700"
                data-testid="hud-mooring"
              >
                {atVillage
                  ? villageRoute
                    ? `Village Stop (${villageRoute.id === 'morning_visit' ? 'Morning Visit' : 'Family Dinner'})`
                    : atVillageClosing
                    ? 'Village Stop (Closing)'
                    : 'Village Stop (Closed)'
                  : visitActive
                  ? 'Home Dock (Visit Open · Sail Now!)'
                  : visitPhase === 'upcoming'
                  ? 'Home Dock (Visit 06:30)'
                  : villageRoute
                  ? `Home Dock (${villageRoute.demandSummary} Ready)`
                  : 'Home Dock'}
              </span>
            </div>
            <div className="flex items-center gap-2 mt-2 pt-1.5 border-t border-rattan-200/70">
              <button
                type="button"
                data-testid="hud-toggle-market"
                disabled={!scheduleOpen || marketToggleBusy}
                aria-pressed={!state.shopOpen}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onToggleMarketOpen();
                }}
                title={
                  scheduleOpen
                    ? state.shopOpen
                      ? 'Close market now — shoppers inside can still finish & check out (shortcut: O)'
                      : 'Open market now (shortcut: O)'
                    : sunday
                    ? 'Sunday is a rest day — market reopens Monday morning'
                    : 'Village visits run Mon–Sat: Morning Visit 06:30–08:00, Family Dinner Run 15:00–19:00'
                }
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  !scheduleOpen
                    ? 'bg-rattan-100 text-teak-700 opacity-75 cursor-not-allowed'
                    : state.shopOpen
                    ? 'bg-spice-600 text-paper-50 hover:opacity-90 cursor-pointer'
                    : 'bg-river-700 text-paper-50 hover:bg-river-600 cursor-pointer'
                }`}
              >
                <Store className="w-3 h-3" />
                {state.shopOpen ? 'Close Market' : scheduleOpen ? 'Open Market' : 'Market Closed'}
                {scheduleOpen && (
                  <span className="rounded px-1 text-[10px] font-bold bg-black/15 leading-4">O</span>
                )}
              </button>
              <span className="text-[11px] text-teak-700 leading-tight">
                {state.shopOpen
                  ? atVillage && villageRoute
                    ? `Village trading until ${formatClock(villageRoute.endMinute)}`
                    : isPastRecommendedClose
                    ? 'Late evening · close when ready'
                    : isLateEvening
                    ? 'Open until ~19:00–20:00 (your call)'
                    : 'Accepting shoppers · close anytime'
                  : manualClosed
                  ? atVillage
                    ? 'No new arrivals · press O to reopen'
                    : 'Closed by you · press O to open anytime'
                  : atVillageClosing
                  ? 'Visit closed at 08:00 · finish current sales'
                  : sunday
                  ? 'Rest day · opens Monday 06:00'
                  : 'Visits: Morning 06:30–08:00 · Dinner 15:00–19:00'}
              </span>
            </div>
          </div>

          {(showFpsCounter || showF3) && (
            <div className="flex flex-col items-start gap-1.5 pointer-events-auto">
              <button
                type="button"
                tabIndex={-1}
                data-testid="hud-fps-counter"
                title="Click or press F3 to toggle detailed performance stats"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onToggleF3();
                }}
                className="inline-flex items-center gap-2 rounded-lg px-2.5 py-1 text-[11px] font-semibold text-paper-50 tabular-nums transition-opacity hover:opacity-95 cursor-pointer"
                style={{
                  background: 'rgba(27, 20, 14, 0.82)',
                  border: '1px solid rgba(250, 247, 242, 0.14)',
                  fontFamily: 'var(--font-mono)',
                }}
              >
                <span
                  className="inline-block w-1.5 h-1.5 rounded-full shrink-0"
                  style={{
                    background:
                      stats.fps >= 50
                        ? '#4ade80'
                        : stats.fps >= 30
                        ? '#fbbf24'
                        : '#f87171',
                  }}
                />
                <span>{stats.fps} FPS</span>
                {stats.frameTimeMs !== undefined && (
                  <span className="text-rattan-200 font-normal">
                    {stats.frameTimeMs.toFixed(1)} ms
                  </span>
                )}
              </button>

              {showF3 && (
                <div
                  data-testid="hud-f3-details"
                  className="rounded-lg px-3 py-2 text-[11px] text-paper-50 tabular-nums space-y-0.5"
                  style={{
                    background: 'rgba(27, 20, 14, 0.85)',
                    border: '1px solid rgba(250, 247, 242, 0.12)',
                    fontFamily: 'var(--font-mono)',
                  }}
                >
                  {stats.minFps !== undefined && (
                    <div>
                      FPS: {stats.fps} (low {stats.minFps}) ·{' '}
                      {(stats.frameTimeMs ?? 0).toFixed(1)} ms
                    </div>
                  )}
                  <div>Draw calls: {stats.drawCalls}</div>
                  <div>Triangles: {stats.triangles}</div>
                  {stats.lodHigh !== undefined && (
                    <div>
                      LOD: H{stats.lodHigh} M{stats.lodMed ?? 0} L{stats.lodLow ?? 0} · Shelves:{' '}
                      {stats.shelfPropsVisible ? 'On' : 'Culled'}
                      {stats.interiorVisible !== undefined && (
                        <> · Interior: {stats.interiorVisible ? 'On' : 'Hidden'}</>
                      )}
                    </div>
                  )}
                  {stats.bakedBatches !== undefined && (
                    <div>
                      Baked: {stats.bakedSourceMeshes ?? 0} → {stats.bakedBatches} batches
                      {stats.bakedZones !== undefined ? ` (${stats.bakedZones} zones)` : ''} + shadows
                    </div>
                  )}
                  <div>View: {viewMode === 'first' ? '1st' : '3rd'} · F4 Colliders</div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Top-right: Quick workspace buttons (always clickable, tabIndex -1) */}
        <div className="flex items-center justify-end flex-wrap gap-1 sm:gap-1.5 pointer-events-auto max-w-[44vw] sm:max-w-none relative">
          <button
            type="button"
            tabIndex={-1}
            data-testid="hud-goals-btn"
            onClick={(e) => {
              e.currentTarget.blur();
              setGoalsOpen((v) => !v);
            }}
            aria-label="Daily and Weekly Goals"
            className="flex items-center gap-1 h-9 sm:h-10 px-2.5 sm:px-3 rounded-lg text-xs font-semibold text-teak-950 hover:bg-rattan-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            style={{
              background: claimableGoals > 0 ? 'rgba(230, 245, 244, 0.96)' : 'rgba(250, 247, 242, 0.9)',
              border:
                claimableGoals > 0
                  ? '1px solid rgba(27, 92, 88, 0.5)'
                  : '1px solid rgba(89, 67, 49, 0.16)',
            }}
          >
            <Trophy className="w-4 h-4 text-market-600" />
            <span className="hidden md:inline">Goals</span>
            {claimableGoals > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-river-700 text-paper-50 text-[10px] font-bold leading-none tabular-nums">
                {claimableGoals}
              </span>
            )}
          </button>

          {goalsOpen && (
            <div
              data-testid="hud-goals-popover"
              className="fixed sm:absolute right-2.5 sm:right-0 top-14 sm:top-12 w-[min(92vw,340px)] max-h-[70vh] overflow-y-auto rm-scroll rounded-2xl p-4 text-teak-950 z-30 space-y-3"
              style={{
                background: 'rgba(250, 247, 242, 0.98)',
                border: '1px solid rgba(89, 67, 49, 0.2)',
                boxShadow: '0 18px 42px rgba(27, 20, 14, 0.28)',
              }}
            >
              <div className="flex items-center justify-between border-b border-rattan-200 pb-2">
                <div>
                  <h3 className="text-sm font-bold leading-tight">Shop Goals & Rewards</h3>
                  <p className="text-[11px] text-teak-700">{state.market.seasonName} · {state.market.headline}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setGoalsOpen(false)}
                  aria-label="Close Goals"
                  className="w-7 h-7 rounded-lg flex items-center justify-center hover:bg-rattan-200 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="space-y-2.5">
                {state.goals.map((g) => {
                  const pct = Math.max(0, Math.min(100, Math.round((g.progress / Math.max(1, g.target)) * 100)));
                  const progLabel =
                    g.unit === 'rp'
                      ? `${formatRupiah(g.progress)} / ${formatRupiah(g.target)}`
                      : `${g.progress} / ${g.target}`;
                  return (
                    <div key={g.id} className="rounded-xl p-3 bg-white border border-rattan-200 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-[10px] font-bold uppercase tracking-wide text-river-700">
                            {g.scope === 'weekly' ? 'Weekly' : 'Daily'}
                          </div>
                          <div className="text-xs font-bold leading-snug">{g.title}</div>
                          <div className="text-[11px] text-teak-700">{g.description}</div>
                        </div>
                        <div className="text-right text-[10px] font-semibold text-market-600 tabular-nums shrink-0">
                          <div>+{formatRupiah(g.rewardCash)}</div>
                          <div>+{g.rewardRep} rep</div>
                        </div>
                      </div>
                      <div className="h-1.5 bg-rattan-100 rounded-full overflow-hidden">
                        <div className="h-full bg-river-600" style={{ width: `${pct}%` }} />
                      </div>
                      <div className="flex items-center justify-between text-[11px] tabular-nums">
                        <span className="text-teak-700">{progLabel}</span>
                        {g.claimed ? (
                          <span className="text-river-700 font-bold">Claimed</span>
                        ) : g.completed ? (
                          <button
                            type="button"
                            disabled={claimingId === g.id}
                            data-testid={`claim-goal-${g.id}`}
                            onClick={async () => {
                              setClaimingId(g.id);
                              try {
                                await onClaimGoal(g.id);
                              } finally {
                                setClaimingId(null);
                              }
                            }}
                            className="px-2.5 py-1 rounded-md bg-river-700 hover:bg-river-600 text-paper-50 font-bold cursor-pointer disabled:opacity-50"
                          >
                            {claimingId === g.id ? 'Claiming...' : 'Claim'}
                          </button>
                        ) : (
                          <span className="text-teak-600">{pct}%</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenPanel('pos');
            }}
            aria-label="Open Boat POS"
            className="flex items-center gap-1 h-9 sm:h-10 px-2.5 sm:px-3 rounded-lg text-xs font-semibold text-teak-950 hover:bg-rattan-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            style={{
              background: 'rgba(250, 247, 242, 0.9)',
              border: '1px solid rgba(89, 67, 49, 0.16)',
            }}
          >
            <Store className="w-4 h-4 text-river-700" />
            <span>POS{waitingCustomerCount > 0 ? ` (${waitingCustomerCount})` : ''}</span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenPanel('warehouse');
            }}
            aria-label="Open Warehouse"
            className="flex items-center gap-1.5 h-10 px-3 rounded-lg text-xs font-semibold text-teak-950 hover:bg-rattan-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            style={{
              background: 'rgba(250, 247, 242, 0.9)',
              border: '1px solid rgba(89, 67, 49, 0.16)',
            }}
          >
            <Package className="w-4 h-4 text-teak-700" />
            <span>Stock{lowCount > 0 ? ` (${lowCount} low)` : ''}</span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            disabled={sailing}
            data-testid="hud-sail-btn"
            onClick={(e) => {
              e.currentTarget.blur();
              onSailStop(nextStop);
            }}
            aria-label={
              state.boatStop === 'dock'
                ? 'Sail minimarket to Village Stop'
                : 'Sail minimarket back to Home Dock'
            }
            className="flex items-center gap-1.5 h-10 px-3 rounded-lg text-xs font-semibold text-teak-950 hover:bg-rattan-100 disabled:opacity-55 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            style={{
              background: seaRouteHighlight
                ? 'rgba(230, 245, 244, 0.94)'
                : 'rgba(250, 247, 242, 0.9)',
              border: seaRouteHighlight
                ? '1px solid rgba(27, 92, 88, 0.45)'
                : '1px solid rgba(89, 67, 49, 0.16)',
            }}
          >
            <Anchor className="w-4 h-4 text-river-700" />
            <span>
              {sailing
                ? 'Sailing...'
                : state.boatStop === 'dock'
                ? 'Village Stop'
                : 'Home Dock'}
            </span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            data-testid="hud-map-btn"
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenPanel('supplier');
            }}
            aria-label="Open Supplier Route Map"
            className={`flex items-center gap-1.5 h-10 px-3 rounded-lg text-xs font-semibold text-teak-950 hover:bg-rattan-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              waypoint ? 'ring-1 ring-river-600/40' : ''
            }`}
            style={{
              background: waypoint ? 'rgba(230, 245, 244, 0.95)' : 'rgba(250, 247, 242, 0.9)',
              border: '1px solid rgba(89, 67, 49, 0.16)',
            }}
          >
            <Compass className="w-4 h-4 text-market-600" />
            <span className="hidden sm:inline">Map</span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenPanel('house');
            }}
            aria-label="House and Daily Report"
            className="flex items-center gap-1.5 h-10 px-3 rounded-lg text-xs font-semibold text-teak-950 hover:bg-rattan-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            style={{
              background: 'rgba(250, 247, 242, 0.9)',
              border: '1px solid rgba(89, 67, 49, 0.16)',
            }}
          >
            <Home className="w-4 h-4 text-teak-700" />
            <span className="hidden sm:inline">Reports</span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleView();
            }}
            aria-label={`Switch to ${viewMode === 'first' ? 'third' : 'first'} person view`}
            title="Toggle First / Third Person (V)"
            className="w-10 h-10 rounded-lg flex items-center justify-center text-teak-950 hover:bg-rattan-100 transition-colors cursor-pointer"
            style={{
              background: 'rgba(250, 247, 242, 0.9)',
              border: '1px solid rgba(89, 67, 49, 0.16)',
            }}
          >
            <Eye className="w-4 h-4" />
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            className="w-10 h-10 rounded-lg flex items-center justify-center text-teak-950 hover:bg-rattan-100 transition-colors cursor-pointer"
            style={{
              background: 'rgba(250, 247, 242, 0.9)',
              border: '1px solid rgba(89, 67, 49, 0.16)',
            }}
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenPanel('pause');
            }}
            aria-label="Open menu"
            className="w-10 h-10 rounded-lg flex items-center justify-center text-teak-950 hover:bg-rattan-100 transition-colors cursor-pointer"
            style={{
              background: 'rgba(250, 247, 242, 0.9)',
              border: '1px solid rgba(89, 67, 49, 0.16)',
            }}
          >
            <Menu className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Center alerts: waypoint banner + morning visit reminder + transient notice */}
      <div className="flex flex-col items-center gap-2">
        {waypointSite && (
          <div
            data-testid="hud-waypoint-banner"
            className="pointer-events-auto flex items-center gap-3 rounded-xl px-3.5 py-2 text-xs font-semibold text-teak-950"
            style={{
              background: 'rgba(250, 247, 242, 0.95)',
              border: '1px solid rgba(27, 92, 88, 0.4)',
              boxShadow: '0 8px 22px rgba(27, 20, 14, 0.14)',
            }}
          >
            <Compass className="w-4 h-4 text-river-700 shrink-0" />
            <span className="tabular-nums">
              {waypointSite.mapLabel} ·{' '}
              {getCompassDirectionLabel(
                playerPos.x,
                playerPos.z,
                waypointSite.counter.x,
                waypointSite.counter.z
              )}{' '}
              ·{' '}
              {Math.round(
                Math.hypot(waypointSite.counter.x - playerPos.x, waypointSite.counter.z - playerPos.z)
              )}{' '}
              m
            </span>
            <button
              type="button"
              tabIndex={-1}
              data-testid="hud-clear-waypoint"
              onClick={(e) => {
                e.currentTarget.blur();
                onSetWaypoint(null);
              }}
              className="shrink-0 rounded-lg px-2 py-0.5 text-[11px] font-bold bg-rattan-100 hover:bg-rattan-200 text-teak-800 cursor-pointer"
            >
              Clear
            </button>
          </div>
        )}
        {rideStatus.riding && (
          <div
            data-testid="hud-ride-panel"
            className="pointer-events-auto flex flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-xl px-4 py-2 text-xs font-semibold text-teak-950"
            style={{
              background: 'rgba(250, 247, 242, 0.94)',
              border: '1px solid rgba(89, 67, 49, 0.2)',
              boxShadow: '0 8px 22px rgba(27, 20, 14, 0.14)',
            }}
          >
            <span className="inline-flex items-center gap-1.5 tabular-nums text-river-700">
              <Bike className="w-4 h-4" />
              {rideStatus.speedKmh} km/h
            </span>
            <span className="tabular-nums text-teak-700">
              Bike dry {bikeDryUsed}/{state.bikeCargoCap} · cold {bikeColdUsed}/{state.bikeCoolerCap}
            </span>
            <span className="text-[11px] font-medium text-teak-700 hidden sm:inline">
              W/S gas · A/D steer · Shift boost · E shop · F get off
            </span>
            <button
              type="button"
              tabIndex={-1}
              data-testid="hud-dismount-btn"
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleRide();
              }}
              className="shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-bold text-paper-50 bg-river-700 hover:bg-river-600 cursor-pointer"
            >
              Get Off (F)
            </button>
          </div>
        )}
        {showVisitReminder && (
          <div
            data-testid="hud-visit-reminder"
            data-phase={visitPhase}
            className="pointer-events-auto flex items-center gap-3 rounded-xl px-4 py-2 text-xs font-semibold text-teak-950"
            style={{
              background: visitActive ? 'rgba(230, 245, 244, 0.96)' : 'rgba(250, 247, 242, 0.94)',
              border: visitActive
                ? '1px solid rgba(27, 92, 88, 0.45)'
                : '1px solid rgba(89, 67, 49, 0.18)',
              boxShadow: '0 8px 22px rgba(27, 20, 14, 0.16)',
            }}
          >
            <span>
              {visitPhase === 'upcoming'
                ? `Morning village visit opens at 06:30 (in ${visitReminderMinutes} min) — load breakfast stock and sail!`
                : `Morning village visit open until 08:00 (${visitReminderMinutes} min left) — sail now!`}
            </span>
            <button
              type="button"
              tabIndex={-1}
              disabled={sailing}
              data-testid="hud-visit-reminder-sail"
              onClick={(e) => {
                e.currentTarget.blur();
                onSailStop('village');
              }}
              className="shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-bold text-paper-50 bg-river-700 hover:bg-river-600 disabled:opacity-55 transition-colors cursor-pointer"
            >
              {sailing ? 'Sailing...' : 'Sail to Village'}
            </button>
          </div>
        )}
        {notice && (
          <div className="rounded-lg px-4 py-2 text-xs font-semibold text-paper-50 bg-teak-900">
            {notice}
          </div>
        )}
      </div>

      {/* Bottom: Context [E] interaction prompt + touch movement buttons */}
      <div className="flex items-end justify-between gap-4">
        {/* Touch-friendly D-pad visible on narrow/touch screens */}
        <div className="grid grid-cols-3 gap-1 w-32 md:hidden pointer-events-auto">
          <div />
          <button
            type="button"
            aria-label="Move forward"
            onPointerDown={() => onTouchMove(0, 1)}
            onPointerUp={() => onTouchMove(0, 0)}
            onPointerLeave={() => onTouchMove(0, 0)}
            className="h-10 rounded-lg text-sm font-bold text-teak-950"
            style={{ background: 'rgba(250, 247, 242, 0.86)' }}
          >
            ▲
          </button>
          <div />
          <button
            type="button"
            aria-label="Move left"
            onPointerDown={() => onTouchMove(-1, 0)}
            onPointerUp={() => onTouchMove(0, 0)}
            onPointerLeave={() => onTouchMove(0, 0)}
            className="h-10 rounded-lg text-sm font-bold text-teak-950"
            style={{ background: 'rgba(250, 247, 242, 0.86)' }}
          >
            ◀
          </button>
          <button
            type="button"
            aria-label="Move back"
            onPointerDown={() => onTouchMove(0, -1)}
            onPointerUp={() => onTouchMove(0, 0)}
            onPointerLeave={() => onTouchMove(0, 0)}
            className="h-10 rounded-lg text-sm font-bold text-teak-950"
            style={{ background: 'rgba(250, 247, 242, 0.86)' }}
          >
            ▼
          </button>
          <button
            type="button"
            aria-label="Move right"
            onPointerDown={() => onTouchMove(1, 0)}
            onPointerUp={() => onTouchMove(0, 0)}
            onPointerLeave={() => onTouchMove(0, 0)}
            className="h-10 rounded-lg text-sm font-bold text-teak-950"
            style={{ background: 'rgba(250, 247, 242, 0.86)' }}
          >
            ▶
          </button>
        </div>

        {/* Center active [E] interaction prompt */}
        <div className="flex-1 flex justify-center">
          {nearestZone && (
            <button
              type="button"
              onClick={onInteract}
              className="pointer-events-auto flex items-center gap-2.5 rounded-xl px-4 py-2.5 text-sm font-semibold text-paper-50 bg-teak-950 hover:bg-teak-800 transition-colors cursor-pointer"
              style={{ boxShadow: '0 8px 24px rgba(27,20,14,0.28)' }}
            >
              <span
                className="px-2 py-0.5 rounded bg-river-600 text-xs font-bold"
                style={{ fontFamily: 'var(--font-mono)' }}
              >
                E
              </span>
              <span>{nearestZone.label}</span>
              <span className="text-xs font-normal text-rattan-200 hidden sm:inline">
                · {nearestZone.hint}
              </span>
            </button>
          )}
        </div>

        {/* Compact right-side quiet hint */}
        <div className="hidden md:flex items-center gap-1.5 text-xs font-medium text-paper-50 hud-text-shadow">
          <ClipboardList className="w-3.5 h-3.5" />
          <span>{rideStatus.riding ? 'Riding · F get off · E interact' : `${viewMode === 'first' ? 'First person' : 'Third person'} · Move mouse to look · V · F3 Stats · F4 Colliders`}</span>
        </div>
      </div>
    </div>
  );
}
