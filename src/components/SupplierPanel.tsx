import { useMemo, useState } from 'react';
import { Bike, Minus, Plus, Snowflake, X } from 'lucide-react';
import { PRODUCTS, SUPPLIER_LIST, SUPPLIERS } from '../../shared/catalog';
import {
  computeExpiryDay,
  computeUsedSlots,
  formatRupiah,
  getEffectiveUnitPrice,
  getPurchaseQuote,
} from '../../shared/rules';
import {
  computeRestockSuggestions,
  getSupplierOfferPrice,
} from '../../shared/market';
import type { GameStateSnapshot, SupplierId } from '../../shared/types';
import { getUpgradeLevel } from '../../shared/upgrades';
import { playCoinChime } from '../game/audio';

interface SupplierPanelProps {
  state: GameStateSnapshot;
  onClose: () => void;
  onTravel: (supplierId: SupplierId) => Promise<{ tripMinutes: number }>;
  onPurchase: (payload: {
    supplierId: SupplierId;
    items: Array<{ productId: string; packs: number }>;
  }) => Promise<void>;
}

export function SupplierPanel({
  state,
  onClose,
  onTravel,
  onPurchase,
}: SupplierPanelProps) {
  const [selectedSupplier, setSelectedSupplier] = useState<SupplierId | null>(null);
  const [packsCart, setPacksCart] = useState<Record<string, number>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const freezerUsed = computeUsedSlots(state.batches, 'warehouse', true);
  const speedMultiplier = getUpgradeLevel('engine', state.engineTier).supplierSpeedMultiplier ?? 1;

  const supplierProducts = useMemo(() => {
    if (!selectedSupplier) return [];
    return PRODUCTS.filter((p) => Boolean(p.suppliers[selectedSupplier]));
  }, [selectedSupplier]);

  const restockSuggestions = useMemo(
    () => computeRestockSuggestions(state.batches, state.day, state.boatStop, 6),
    [state.batches, state.day, state.boatStop]
  );

  const orderSummary = useMemo(() => {
    if (!selectedSupplier) return { lines: [], total: 0, freezerAdded: 0 };
    const lines: Array<ReturnType<typeof getPurchaseQuote> & { packs: number }> = [];
    let total = 0;
    let freezerAdded = 0;
    for (const [productId, packs] of Object.entries(packsCart)) {
      if (packs <= 0) continue;
      const q = getPurchaseQuote(productId, selectedSupplier, packs, state.day);
      lines.push({ ...q, packs });
      total += q.totalCost;
      if (q.needsCold) freezerAdded += q.slotsNeeded;
    }
    return { lines, total, freezerAdded };
  }, [selectedSupplier, packsCart, state.day]);

  const handleTravel = async (supplierId: SupplierId) => {
    setBusy(true);
    setError(null);
    try {
      await onTravel(supplierId);
      setSelectedSupplier(supplierId);
      setPacksCart({});
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const adjustPack = (productId: string, delta: number) => {
    setError(null);
    setPacksCart((prev) => {
      const next = Math.max(0, (prev[productId] ?? 0) + delta);
      if (next === 0) {
        const copy = { ...prev };
        delete copy[productId];
        return copy;
      }
      return { ...prev, [productId]: next };
    });
  };

  const handleBuy = async () => {
    if (!selectedSupplier || orderSummary.lines.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      await onPurchase({
        supplierId: selectedSupplier,
        items: orderSummary.lines.map((l) => ({ productId: l.product.id, packs: l.packs })),
      });
      playCoinChime();
      setPacksCart({});
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-3 md:p-6"
      style={{ background: 'rgba(27, 20, 14, 0.45)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Suppliers and Motorbike Travel"
    >
      <div
        className="w-full max-w-5xl h-[min(86vh,720px)] rounded-2xl flex flex-col overflow-hidden text-teak-950"
        style={{
          background: '#faf7f2',
          boxShadow: '0 24px 60px rgba(27, 20, 14, 0.35)',
          border: '1px solid rgba(89, 67, 49, 0.18)',
        }}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-rattan-200 bg-paper-50 shrink-0">
          <div>
            <h2 className="text-xl font-bold leading-none" style={{ fontFamily: 'var(--font-display)' }}>
              {selectedSupplier ? SUPPLIERS[selectedSupplier].name : 'Motorbike Trip & Suppliers'}
            </h2>
            <p className="text-xs text-teak-700 mt-1 tabular-nums">
              Cash {formatRupiah(state.cash)} · Warehouse freezer {freezerUsed}/{state.warehouseFreezerCap} slots
            </p>
          </div>
          <div className="flex items-center gap-2">
            {selectedSupplier && (
              <button
                type="button"
                onClick={() => {
                  setSelectedSupplier(null);
                  setPacksCart({});
                  setError(null);
                }}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-rattan-100 hover:bg-rattan-200 cursor-pointer"
              >
                All Suppliers
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Suppliers"
              className="w-9 h-9 rounded-lg flex items-center justify-center hover:bg-rattan-200 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {error && (
          <div className="px-6 py-2 bg-rattan-100 text-xs font-semibold text-spice-600 border-b border-rattan-200">
            {error}
          </div>
        )}

        {!selectedSupplier ? (
          <div className="flex-1 p-6 grid grid-cols-1 md:grid-cols-3 gap-5 items-stretch overflow-y-auto rm-scroll">
            {SUPPLIER_LIST.map((sup) => {
              const effTripMinutes = Math.max(5, Math.round(sup.tripMinutes * speedMultiplier));
              const trend = state.market.suppliers[sup.id];
              const isDiscount = trend.multiplier < 0.99;
              const isHigh = trend.multiplier > 1.01;
              return (
                <div
                  key={sup.id}
                  className="rounded-xl p-5 bg-white border border-rattan-200 flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center justify-between text-xs font-medium text-teak-700 mb-2">
                      <span>{sup.subtitle}</span>
                      <span className="tabular-nums">{effTripMinutes} min trip</span>
                    </div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <h3 className="text-lg font-bold" style={{ fontFamily: 'var(--font-display)' }}>
                        {sup.name}
                      </h3>
                      <span
                        className={`text-[11px] font-bold px-2 py-0.5 rounded-md tabular-nums ${
                          isDiscount
                            ? 'bg-river-100 text-river-700'
                            : isHigh
                            ? 'bg-rattan-100 text-spice-600'
                            : 'bg-rattan-100 text-teak-700'
                        }`}
                      >
                        {trend.tag}
                      </span>
                    </div>
                    <p className="text-sm text-teak-800 leading-relaxed">{sup.description}</p>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleTravel(sup.id)}
                    className="mt-6 w-full py-2.5 px-4 rounded-xl text-sm font-semibold text-paper-50 bg-river-700 hover:bg-river-600 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <Bike className="w-4 h-4" />
                    <span>Ride There ({effTripMinutes} min)</span>
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0">
            <div className="lg:col-span-8 overflow-y-auto p-5 border-r border-rattan-200 rm-scroll space-y-4">
              {restockSuggestions.some((s) =>
                supplierProducts.some((p) => p.id === s.productId)
              ) && (
                <div className="rounded-xl p-3 bg-river-100/45 border border-river-600/25">
                  <div className="text-xs font-bold text-river-700 mb-2">
                    Quick Restock Suggestions ({state.market.seasonName})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {restockSuggestions
                      .filter((s) => supplierProducts.some((p) => p.id === s.productId))
                      .map((s) => (
                        <button
                          key={s.productId}
                          type="button"
                          onClick={() => adjustPack(s.productId, 1)}
                          className="px-2.5 py-1 rounded-lg bg-white border border-rattan-200 hover:border-river-600 text-[11px] font-semibold text-teak-950 cursor-pointer tabular-nums"
                        >
                          + {s.productName} <span className="text-river-700">({s.reason})</span>
                        </button>
                      ))}
                  </div>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {supplierProducts.map((p) => {
                  const offer = p.suppliers[selectedSupplier]!;
                  const packs = packsCart[p.id] ?? 0;
                  const expDay = computeExpiryDay(p, state.day, selectedSupplier);
                  const dynOffer = getSupplierOfferPrice(p, selectedSupplier, state.day);
                  const packPrice = dynOffer.price * offer.packSize;
                  const { effectivePrice } = getEffectiveUnitPrice(p, state.pricing);
                  return (
                    <div
                      key={p.id}
                      className="rounded-xl p-3.5 bg-white border border-rattan-200 flex flex-col justify-between gap-3"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 font-semibold text-sm">
                            <span className="w-3 h-3 rounded-sm shrink-0" style={{ backgroundColor: p.color }} />
                            <span>{p.name}</span>
                            {p.needsCold && <Snowflake className="w-3.5 h-3.5 text-river-600" />}
                          </div>
                          <span className="text-[11px] text-teak-700">
                            {offer.packSize > 1 ? `Carton (${offer.packSize})` : `Single ${p.unit}`}
                          </span>
                        </div>
                        <div className="text-xs text-teak-700 mt-1 tabular-nums">
                          {formatRupiah(dynOffer.price)}/{p.unit}
                          {dynOffer.pctDelta !== 0 && (
                            <span className={dynOffer.pctDelta < 0 ? ' text-river-700 font-bold' : ' text-spice-600 font-bold'}>
                              {' '}({dynOffer.pctDelta > 0 ? `+${dynOffer.pctDelta}%` : `${dynOffer.pctDelta}%`})
                            </span>
                          )}
                          {' '}· Sell {formatRupiah(effectivePrice)} ·{' '}
                          {expDay === null ? 'Non-perishable' : `Exp Day ${expDay}`}
                        </div>
                      </div>
                      <div className="flex items-center justify-between pt-2 border-t border-rattan-100">
                        <span className="text-sm font-bold text-river-700 tabular-nums">
                          {formatRupiah(packPrice)}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => adjustPack(p.id, -1)}
                            className="w-7 h-7 rounded bg-rattan-100 hover:bg-rattan-200 flex items-center justify-center cursor-pointer"
                            aria-label={`Remove pack of ${p.name}`}
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="w-6 text-center text-sm font-semibold tabular-nums">{packs}</span>
                          <button
                            type="button"
                            onClick={() => adjustPack(p.id, 1)}
                            className="w-7 h-7 rounded bg-rattan-100 hover:bg-rattan-200 flex items-center justify-center cursor-pointer"
                            aria-label={`Add pack of ${p.name}`}
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-4 flex flex-col justify-between p-5 bg-paper-50">
              <div className="flex-1 overflow-y-auto rm-scroll">
                <h3 className="text-sm font-bold mb-3">Delivery to Warehouse</h3>
                {orderSummary.lines.length === 0 ? (
                  <p className="text-xs text-teak-700">
                    Select packs or cartons on the left to add them to your motorbike order.
                  </p>
                ) : (
                  <div className="space-y-2 text-xs tabular-nums">
                    {orderSummary.lines.map((l) => (
                      <div key={l.product.id} className="flex justify-between gap-2 pb-2 border-b border-rattan-200">
                        <span>
                          {l.packs}× {l.product.name} ({l.units} {l.product.unit})
                        </span>
                        <span className="font-semibold">{formatRupiah(l.totalCost)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="pt-4 border-t border-rattan-200 space-y-2.5">
                <div className="flex justify-between text-xs text-teak-700 tabular-nums">
                  <span>Freezer slots added</span>
                  <span>
                    +{orderSummary.freezerAdded} ({freezerUsed + orderSummary.freezerAdded}/{state.warehouseFreezerCap})
                  </span>
                </div>
                <div className="flex justify-between items-baseline">
                  <span className="text-xs font-semibold text-teak-700">Order Total</span>
                  <span className="text-xl font-bold tabular-nums">{formatRupiah(orderSummary.total)}</span>
                </div>
                <button
                  type="button"
                  disabled={busy || orderSummary.lines.length === 0}
                  onClick={handleBuy}
                  className="w-full py-3 rounded-xl text-sm font-semibold text-paper-50 bg-river-700 hover:bg-river-600 disabled:opacity-50 cursor-pointer"
                >
                  {busy ? 'Ordering...' : 'Buy & Deliver to Warehouse'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
