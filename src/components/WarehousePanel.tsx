import { useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Bike, CheckCircle2, Gauge, PackagePlus, Snowflake, X } from 'lucide-react';
import { PRODUCT_MAP, PRODUCTS } from '../../shared/catalog';
import { formatClock } from '../../shared/calendar';
import {
  computeUsedSlots,
  formatRupiah,
  getEffectiveUnitPrice,
  getProductStockCounts,
} from '../../shared/rules';
import { HELPER_HIRE_COST } from '../../shared/goals';
import { computeRestockSuggestions } from '../../shared/market';
import type { GameStateSnapshot, HelperDuty, UpgradeTrack } from '../../shared/types';
import { getNextUpgradeLevel, getUpgradeLevel, UPGRADE_TRACKS } from '../../shared/upgrades';
import { playUpgradeFanfare } from '../game/audio';

interface WarehousePanelProps {
  state: GameStateSnapshot;
  onClose: () => void;
  onTransfer: (payload: { direction: 'load' | 'unload'; productId: string; quantity: number }) => Promise<void>;
  onUnloadBike: () => Promise<void>;
  nearBikeBay: boolean;
  onWriteOff: (payload: { batchId: number; quantity: number; reason: string }) => Promise<void>;
  onPurchaseUpgrade: (track: UpgradeTrack) => Promise<void>;
  onUpdateHelper: (payload: { action: 'hire' | 'duty'; duty?: HelperDuty }) => Promise<void>;
}

export function WarehousePanel({
  state,
  onClose,
  onTransfer,
  onUnloadBike,
  nearBikeBay,
  onWriteOff,
  onPurchaseUpgrade,
  onUpdateHelper,
}: WarehousePanelProps) {
  const [tab, setTab] = useState<'stock' | 'upgrades' | 'batches' | 'ledger'>('stock');
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [writeOffBatchId, setWriteOffBatchId] = useState<number | null>(null);
  const [writeOffQty, setWriteOffQty] = useState('1');
  const [writeOffReason, setWriteOffReason] = useState('Damaged packaging');

  const counts = useMemo(() => getProductStockCounts(state.batches), [state.batches]);
  const boatRegularUsed = computeUsedSlots(state.batches, 'boat', false);
  const boatCoolerUsed = computeUsedSlots(state.batches, 'boat', true);
  const whFreezerUsed = computeUsedSlots(state.batches, 'warehouse', true);
  const bikeDryUsed = computeUsedSlots(state.batches, 'bike', false);
  const bikeColdUsed = computeUsedSlots(state.batches, 'bike', true);
  const bikeBatches = useMemo(
    () => state.batches.filter((b) => b.location === 'bike' && b.quantity > 0),
    [state.batches]
  );
  const bikeTotalUnits = bikeBatches.reduce((sum, b) => sum + b.quantity, 0);
  const restockSuggestions = useMemo(
    () => computeRestockSuggestions(state.batches, state.day, state.boatStop, 6),
    [state.batches, state.day, state.boatStop]
  );

  const handleTransfer = async (direction: 'load' | 'unload', productId: string, quantity: number) => {
    setBusy(true);
    setError(null);
    setSuccessMsg(null);
    try {
      await onTransfer({ direction, productId, quantity });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleUnloadBikeClick = async () => {
    setBusy(true);
    setError(null);
    setSuccessMsg(null);
    try {
      await onUnloadBike();
      setSuccessMsg('Unloaded motorbike cargo into warehouse stock.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleUpgrade = async (track: UpgradeTrack) => {
    setBusy(true);
    setError(null);
    setSuccessMsg(null);
    try {
      await onPurchaseUpgrade(track);
      playUpgradeFanfare();
      setSuccessMsg(`${UPGRADE_TRACKS[track].title} upgraded!`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleHelper = async (payload: { action: 'hire' | 'duty'; duty?: HelperDuty }) => {
    setBusy(true);
    setError(null);
    setSuccessMsg(null);
    try {
      await onUpdateHelper(payload);
      if (payload.action === 'hire') {
        playUpgradeFanfare();
        setSuccessMsg('Shop helper Bu Dewi hired! She is now aboard your minimarket.');
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const submitWriteOff = async (batchId: number) => {
    setBusy(true);
    setError(null);
    setSuccessMsg(null);
    try {
      await onWriteOff({
        batchId,
        quantity: Math.max(1, Math.floor(Number(writeOffQty) || 1)),
        reason: writeOffReason,
      });
      setWriteOffBatchId(null);
      setWriteOffQty('1');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const tierByTrack: Record<UpgradeTrack, number> = {
    cargo: state.cargoTier,
    cooler: state.coolerTier,
    engine: state.engineTier,
  };

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-3 md:p-6"
      style={{ background: 'rgba(27, 20, 14, 0.45)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Warehouse Inventory"
    >
      <div
        className="w-full max-w-6xl h-[min(86vh,760px)] rounded-2xl flex flex-col overflow-hidden text-teak-950"
        style={{
          background: '#faf7f2',
          boxShadow: '0 24px 60px rgba(27, 20, 14, 0.35)',
          border: '1px solid rgba(89, 67, 49, 0.18)',
        }}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-rattan-200 bg-paper-50 shrink-0">
          <div className="flex items-center gap-6 flex-wrap">
            <div>
              <h2 className="text-xl font-bold leading-none" style={{ fontFamily: 'var(--font-display)' }}>
                Warehouse & Boat Loading
              </h2>
              <p className="text-xs text-teak-700 mt-1 tabular-nums">
                Cash {formatRupiah(state.cash)} · Boat cargo {boatRegularUsed}/{state.boatCargoCap} · Boat cooler {boatCoolerUsed}/{state.boatCoolerCap} · Freezer {whFreezerUsed}/{state.warehouseFreezerCap}
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-rattan-100 rounded-lg">
              {(['stock', 'upgrades', 'batches', 'ledger'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    setTab(t);
                    setError(null);
                    setSuccessMsg(null);
                  }}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                    tab === t ? 'bg-paper-50 text-teak-950 shadow-sm' : 'text-teak-700 hover:text-teak-950'
                  }`}
                >
                  {t === 'stock'
                    ? 'Stock & Load'
                    : t === 'upgrades'
                    ? 'Upgrades & Crew'
                    : t === 'batches'
                    ? `Batches (${state.batches.length})`
                    : `Ledger (${state.ledger.length})`}
                </button>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Warehouse"
            className="w-9 h-9 rounded-lg flex items-center justify-center hover:bg-rattan-200 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="px-6 py-2 bg-rattan-100 text-xs font-semibold text-spice-600 border-b border-rattan-200">
            {error}
          </div>
        )}
        {successMsg && (
          <div className="px-6 py-2 bg-river-100/70 text-xs font-semibold text-river-700 border-b border-rattan-200">
            {successMsg}
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-6 rm-scroll">
          {tab === 'stock' && (
            <div className="space-y-4">
              <div
                data-testid="bike-cargo-card"
                className="rounded-xl p-4 bg-white border border-rattan-200 flex flex-col gap-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold flex items-center gap-2" style={{ fontFamily: 'var(--font-display)' }}>
                      <Bike className="w-4 h-4 text-river-700" />
                      Motorbike Cargo
                      {bikeTotalUnits > 0 && (
                        <span className="text-xs font-semibold text-teak-700">({bikeTotalUnits} units)</span>
                      )}
                    </h3>
                    <p className="text-xs text-teak-700 mt-1 tabular-nums">
                      Dry rack {bikeDryUsed}/{state.bikeCargoCap} slots · Cooler bag {bikeColdUsed}/{state.bikeCoolerCap} slots
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid="unload-bike-btn"
                    disabled={busy || bikeBatches.length === 0 || !nearBikeBay}
                    onClick={handleUnloadBikeClick}
                    className="px-4 py-2 rounded-xl text-xs font-semibold text-paper-50 bg-river-700 hover:bg-river-600 disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed"
                  >
                    {busy ? 'Unloading...' : 'Unload All to Warehouse'}
                  </button>
                </div>

                {bikeBatches.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {bikeBatches.map((b) => {
                      const p = PRODUCT_MAP[b.productId];
                      return (
                        <span
                          key={b.id}
                          className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 bg-paper-50 border border-rattan-200 text-xs font-medium tabular-nums"
                        >
                          <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: p?.color ?? '#999' }} />
                          {p?.name ?? b.productId}
                          <strong>×{b.quantity}</strong>
                          {p?.needsCold && <Snowflake className="w-3 h-3 text-river-600" />}
                        </span>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-teak-700">No goods on your motorbike right now.</p>
                )}

                {!nearBikeBay && bikeBatches.length > 0 && (
                  <p className="text-xs font-semibold text-market-600">
                    Ride the motorbike to the yellow unloading bay beside the warehouse and press E (or open Stock here) to unload.
                  </p>
                )}
                {nearBikeBay && bikeBatches.length === 0 && (
                  <p className="text-[11px] text-river-700 font-medium">You are at the warehouse unloading bay.</p>
                )}
              </div>

              {restockSuggestions.length > 0 && (
                <div className="rounded-xl p-3.5 bg-river-100/45 border border-river-600/25 flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-bold text-river-700">
                      Quick Restock Suggestions · {state.market.seasonName}
                    </div>
                    <span className="text-[11px] text-teak-700">
                      {state.market.headline}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {restockSuggestions.map((s) => (
                      <button
                        key={s.productId}
                        type="button"
                        disabled={busy || s.suggestedLoad <= 0}
                        onClick={() => handleTransfer('load', s.productId, Math.max(1, s.suggestedLoad))}
                        className="px-2.5 py-1 rounded-lg bg-white border border-rattan-200 hover:border-river-600 disabled:opacity-55 text-[11px] font-semibold text-teak-950 cursor-pointer tabular-nums"
                      >
                        {s.suggestedLoad > 0 ? `Load ${s.suggestedLoad}× ${s.productName}` : `Buy ${s.productName}`}
                        <span className="text-river-700"> · {s.reason}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="text-left text-xs text-teak-700 border-b border-rattan-200">
                  <th className="py-2 pr-3">Product</th>
                  <th className="py-2 pr-3 text-right">Slots</th>
                  <th className="py-2 pr-3 text-right">Warehouse</th>
                  <th className="py-2 pr-3 text-right">Bike</th>
                  <th className="py-2 pr-3 text-right">Boat</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 text-right">Transfer</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rattan-200 tabular-nums">
                {PRODUCTS.map((p) => {
                  const st = counts[p.id];
                  const isLow = state.lowStockProductIds.includes(p.id);
                  const { effectivePrice, promoDiscountPct } = getEffectiveUnitPrice(p, state.pricing);
                  return (
                    <tr key={p.id}>
                      <td className="py-2.5 pr-3">
                        <div className="flex items-center gap-2">
                          <span className="w-3 h-3 rounded-sm shrink-0" style={{ backgroundColor: p.color }} aria-hidden="true" />
                          <div>
                            <div className="font-semibold flex items-center gap-1.5">
                              <span>{p.name}</span>
                              {p.needsCold && <Snowflake className="w-3.5 h-3.5 text-river-600" aria-label="Requires cold storage" />}
                            </div>
                            <div className="text-xs text-teak-700">
                              {p.localName} · Sell {formatRupiah(effectivePrice)}/{p.unit}
                              {promoDiscountPct > 0 ? ` (-${promoDiscountPct}% promo)` : ''}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 text-right text-xs text-teak-700">{p.slots}</td>
                      <td className="py-2.5 pr-3 text-right font-semibold">{st?.warehouse ?? 0}</td>
                      <td className="py-2.5 pr-3 text-right font-semibold text-market-600">{st?.bike ?? 0}</td>
                      <td className="py-2.5 pr-3 text-right font-semibold text-river-700">{st?.boat ?? 0}</td>
                      <td className="py-2.5 pr-3 text-xs">
                        {isLow ? (
                          <span className="text-market-600 font-semibold">Low stock</span>
                        ) : st?.earliestExpiry !== null ? (
                          <span className="text-teak-700">Exp Day {st.earliestExpiry}</span>
                        ) : (
                          <span className="text-teak-700">Good</span>
                        )}
                      </td>
                      <td className="py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busy || (st?.warehouse ?? 0) < 1}
                            onClick={() => handleTransfer('load', p.id, 1)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md bg-river-700 text-paper-50 hover:bg-river-600 disabled:opacity-40 cursor-pointer"
                          >
                            <ArrowUpRight className="w-3.5 h-3.5" /> Load
                          </button>
                          <button
                            type="button"
                            disabled={busy || (st?.boat ?? 0) < 1}
                            onClick={() => handleTransfer('unload', p.id, 1)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md bg-rattan-100 text-teak-900 hover:bg-rattan-200 disabled:opacity-40 cursor-pointer"
                          >
                            <ArrowDownLeft className="w-3.5 h-3.5" /> Unload
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          )}

          {tab === 'upgrades' && (
            <div className="space-y-4">
              <p className="text-xs text-teak-700">
                Reinvest shop profits to expand your floating minimarket shelves, keep more cold drinks and ice cream aboard, and install faster engines for river crossings and supplier runs.
              </p>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {(['cargo', 'cooler', 'engine'] as const).map((track) => {
                  const def = UPGRADE_TRACKS[track];
                  const currentTier = tierByTrack[track];
                  const currentLevel = getUpgradeLevel(track, currentTier);
                  const nextLevel = getNextUpgradeLevel(track, currentTier);
                  const affordable = nextLevel ? state.cash >= nextLevel.cost : false;

                  return (
                    <div
                      key={track}
                      className="rounded-xl p-5 bg-white border border-rattan-200 flex flex-col justify-between gap-4"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-river-700">
                            {track === 'cargo' ? (
                              <PackagePlus className="w-4 h-4" />
                            ) : track === 'cooler' ? (
                              <Snowflake className="w-4 h-4" />
                            ) : (
                              <Gauge className="w-4 h-4" />
                            )}
                            {def.title}
                          </span>
                          <span className="text-xs font-bold text-teak-700 tabular-nums">
                            Tier {currentTier}/{def.levels.length}
                          </span>
                        </div>

                        <h3 className="text-lg font-bold leading-snug" style={{ fontFamily: 'var(--font-display)' }}>
                          {currentLevel.name}
                        </h3>
                        <p className="text-xs text-teak-700 mt-1">{currentLevel.summary}</p>

                        <div className="mt-4 space-y-2 border-t border-rattan-100 pt-3">
                          {def.levels.map((lvl) => {
                            const installed = lvl.tier <= currentTier;
                            const isNext = nextLevel?.tier === lvl.tier;
                            return (
                              <div
                                key={lvl.tier}
                                className={`rounded-lg px-3 py-2 text-xs border ${
                                  installed
                                    ? 'bg-river-100/45 border-river-600/30 text-teak-950'
                                    : isNext
                                    ? 'bg-paper-50 border-rattan-200 text-teak-950'
                                    : 'bg-rattan-100/40 border-transparent text-teak-700 opacity-75'
                                }`}
                              >
                                <div className="flex items-center justify-between font-semibold">
                                  <span className="flex items-center gap-1">
                                    {installed && <CheckCircle2 className="w-3.5 h-3.5 text-river-700" />}
                                    T{lvl.tier} · {lvl.name}
                                  </span>
                                  <span className="tabular-nums">
                                    {installed ? 'Installed' : formatRupiah(lvl.cost)}
                                  </span>
                                </div>
                                <div className="text-[11px] text-teak-700 mt-0.5">{lvl.summary}</div>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {nextLevel ? (
                        <button
                          type="button"
                          data-testid={`upgrade-btn-${track}`}
                          disabled={busy || !affordable}
                          onClick={() => handleUpgrade(track)}
                          className="w-full py-2.5 px-4 rounded-xl text-sm font-semibold text-paper-50 bg-river-700 hover:bg-river-600 disabled:opacity-45 cursor-pointer tabular-nums"
                        >
                          {affordable
                            ? `Upgrade to Tier ${nextLevel.tier} (${formatRupiah(nextLevel.cost)})`
                            : `Need ${formatRupiah(nextLevel.cost)}`}
                        </button>
                      ) : (
                        <div className="w-full py-2.5 px-4 rounded-xl text-center text-xs font-semibold text-river-700 bg-river-100/60">
                          Maximum Tier Installed
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Hireable Shop Helper Deckhand */}
              <div className="rounded-xl p-5 bg-white border border-rattan-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <div className="text-xs font-bold text-river-700 uppercase tracking-wide">
                    Shop Crew · Minimarket Helper
                  </div>
                  <h3 className="text-lg font-bold mt-0.5" style={{ fontFamily: 'var(--font-display)' }}>
                    Bu Dewi (Deckhand & Assistant)
                  </h3>
                  <p className="text-xs text-teak-700 mt-1 max-w-xl">
                    Keep your floating shop running smoothly during busy rushes. Set her to <strong>Restock</strong> to automatically load low boat shelves from your warehouse, or <strong>Serve</strong> to calm waiting shoppers (-35% patience drain).
                  </p>
                </div>
                {state.helperHired ? (
                  <div className="flex flex-col sm:items-end gap-2 shrink-0">
                    <span className="text-xs font-bold text-river-700">Aboard & Active</span>
                    <div className="flex items-center gap-1 p-1 rounded-lg bg-rattan-100">
                      {(['restock', 'serve', 'off'] as const).map((duty) => (
                        <button
                          key={duty}
                          type="button"
                          disabled={busy}
                          onClick={() => handleHelper({ action: 'duty', duty })}
                          className={`px-3 py-1.5 text-xs font-semibold rounded-md capitalize cursor-pointer ${
                            state.helperDuty === duty
                              ? 'bg-river-700 text-paper-50'
                              : 'text-teak-800 hover:bg-rattan-200'
                          }`}
                        >
                          {duty}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    data-testid="hire-helper-btn"
                    disabled={busy || state.cash < HELPER_HIRE_COST}
                    onClick={() => handleHelper({ action: 'hire', duty: 'restock' })}
                    className="shrink-0 px-5 py-2.5 rounded-xl text-sm font-semibold text-paper-50 bg-river-700 hover:bg-river-600 disabled:opacity-45 cursor-pointer tabular-nums"
                  >
                    {state.cash >= HELPER_HIRE_COST
                      ? `Hire Helper (${formatRupiah(HELPER_HIRE_COST)})`
                      : `Need ${formatRupiah(HELPER_HIRE_COST)}`}
                  </button>
                )}
              </div>
            </div>
          )}

          {tab === 'batches' && (
            <div className="space-y-4">
              <p className="text-xs text-teak-700">
                Oldest-expiring batches are always loaded and sold first (FEFO). Write off damaged or lost stock here.
              </p>
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="text-left text-xs text-teak-700 border-b border-rattan-200">
                    <th className="py-2 pr-3">Batch</th>
                    <th className="py-2 pr-3">Product</th>
                    <th className="py-2 pr-3">Location</th>
                    <th className="py-2 pr-3 text-right">Qty</th>
                    <th className="py-2 pr-3 text-right">Unit Cost</th>
                    <th className="py-2 pr-3">Expiry</th>
                    <th className="py-2 text-right">Write-Off</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rattan-200 tabular-nums">
                  {state.batches.map((b) => {
                    const p = PRODUCT_MAP[b.productId];
                    const expiringSoon = b.expiryDay !== null && b.expiryDay <= state.day;
                    return (
                      <tr key={b.id}>
                        <td className="py-2 pr-3 text-xs text-teak-700" style={{ fontFamily: 'var(--font-mono)' }}>
                          #{b.id}
                        </td>
                        <td className="py-2 pr-3 font-medium">{p?.name ?? b.productId}</td>
                        <td className="py-2 pr-3 text-xs capitalize">{b.location}</td>
                        <td className="py-2 pr-3 text-right font-semibold">{b.quantity}</td>
                        <td className="py-2 pr-3 text-right">{formatRupiah(b.unitCost)}</td>
                        <td className={`py-2 pr-3 text-xs ${expiringSoon ? 'text-spice-600 font-semibold' : 'text-teak-700'}`}>
                          {b.expiryDay === null ? 'Non-perishable' : `Day ${b.expiryDay}${expiringSoon ? ' (Today)' : ''}`}
                        </td>
                        <td className="py-2 text-right">
                          {writeOffBatchId === b.id ? (
                            <div className="inline-flex items-center gap-1.5">
                              <input
                                type="number"
                                min={1}
                                max={b.quantity}
                                value={writeOffQty}
                                onChange={(e) => setWriteOffQty(e.target.value)}
                                className="w-14 h-7 px-2 text-xs rounded border border-rattan-200"
                              />
                              <input
                                type="text"
                                value={writeOffReason}
                                onChange={(e) => setWriteOffReason(e.target.value)}
                                placeholder="Reason"
                                className="w-32 h-7 px-2 text-xs rounded border border-rattan-200"
                              />
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => submitWriteOff(b.id)}
                                className="px-2 py-1 text-xs font-semibold text-paper-50 bg-spice-600 rounded cursor-pointer"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => setWriteOffBatchId(null)}
                                className="px-2 py-1 text-xs text-teak-700 hover:underline cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setWriteOffBatchId(b.id)}
                              className="px-2.5 py-1 text-xs font-medium text-spice-600 rounded bg-rattan-100 hover:bg-rattan-200 cursor-pointer"
                            >
                              Write Off
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'ledger' && (
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="text-left text-xs text-teak-700 border-b border-rattan-200">
                  <th className="py-2 pr-3">Time</th>
                  <th className="py-2 pr-3">Type</th>
                  <th className="py-2 pr-3">Product</th>
                  <th className="py-2 pr-3 text-right">Qty</th>
                  <th className="py-2 pr-3 text-right">Value</th>
                  <th className="py-2">Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rattan-200 tabular-nums">
                {state.ledger.map((l) => (
                  <tr key={l.id}>
                    <td className="py-2 pr-3 text-xs text-teak-700">
                      Day {l.day} · {formatClock(l.minuteOfDay)}
                    </td>
                    <td className="py-2 pr-3 text-xs font-semibold capitalize">{l.type}</td>
                    <td className="py-2 pr-3 text-xs">{PRODUCT_MAP[l.productId]?.name ?? l.productId}</td>
                    <td className={`py-2 pr-3 text-right font-semibold ${l.quantityDelta < 0 ? 'text-spice-600' : 'text-river-700'}`}>
                      {l.quantityDelta > 0 ? `+${l.quantityDelta}` : l.quantityDelta}
                    </td>
                    <td className="py-2 pr-3 text-right text-xs">{formatRupiah(l.totalValue)}</td>
                    <td className="py-2 text-xs text-teak-700">{l.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
