import { useMemo, useState } from 'react';
import { Bike, MapPin, Minus, Navigation, Plus, Snowflake, X } from 'lucide-react';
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
import {
  estimateSupplierRideMinutes,
  getCompassDirectionLabel,
  isNearSupplierCounter,
  MAIN_ROAD_Z,
  SUPPLIER_WORLD,
  SUPPLIER_WORLD_LIST,
  WAREHOUSE_BIKE_BAY,
} from '../../shared/supplierLocations';
import type { GameStateSnapshot, SupplierId } from '../../shared/types';
import { playCoinChime } from '../game/audio';

interface SupplierPanelProps {
  state: GameStateSnapshot;
  supplierId: SupplierId | null;
  playerPos: { x: number; z: number };
  waypoint: SupplierId | null;
  onSetWaypoint: (id: SupplierId | null) => void;
  onSelectSupplier: (id: SupplierId | null) => void;
  onClose: () => void;
  onPurchase: (payload: {
    supplierId: SupplierId;
    items: Array<{ productId: string; packs: number }>;
  }) => Promise<void>;
}

const MAP_MIN_X = -90;
const MAP_MIN_Z = -102;
const toSvgX = (x: number) => (x - MAP_MIN_X) * 2;
const toSvgY = (z: number) => (z - MAP_MIN_Z) * 2;

function RouteMapSvg({
  playerPos,
  waypoint,
  onPickWaypoint,
}: {
  playerPos: { x: number; z: number };
  waypoint: SupplierId | null;
  onPickWaypoint: (id: SupplierId) => void;
}) {
  const waypointSite = waypoint ? SUPPLIER_WORLD[waypoint] : null;
  const routePoints = waypointSite
    ? [
        [playerPos.x, playerPos.z] as const,
        ...waypointSite.route,
        [waypointSite.counter.x, waypointSite.counter.z] as const,
      ]
    : [];
  return (
    <svg
      viewBox="0 0 360 220"
      className="w-full h-auto rounded-xl border border-rattan-200 select-none"
      style={{ background: '#eef3ea' }}
      role="img"
      aria-label="River Market supplier route map"
    >
      <rect x={0} y={toSvgY(1.2)} width={360} height={220 - toSvgY(1.2)} fill="#8ec4da" />
      <line
        x1={0}
        x2={360}
        y1={toSvgY(1.2)}
        y2={toSvgY(1.2)}
        stroke="#6aa4bf"
        strokeWidth={2}
      />
      <text x={10} y={214} fontSize={8} fill="#23586e" fontWeight={700}>SUNGAI · RIVER</text>

      {/* Main east-west road */}
      <line x1={0} x2={360} y1={toSvgY(MAIN_ROAD_Z)} y2={toSvgY(MAIN_ROAD_Z)} stroke="#6f665c" strokeWidth={11} />
      <line
        x1={0}
        x2={360}
        y1={toSvgY(MAIN_ROAD_Z)}
        y2={toSvgY(MAIN_ROAD_Z)}
        stroke="#e7dec8"
        strokeWidth={1}
        strokeDasharray="5 4"
      />
      {/* North farm road */}
      <line
        x1={toSvgX(-0.8)}
        x2={toSvgX(-0.8)}
        y1={toSvgY(MAIN_ROAD_Z)}
        y2={toSvgY(-80.5)}
        stroke="#6f665c"
        strokeWidth={11}
      />
      <line
        x1={toSvgX(-0.8)}
        x2={toSvgX(-0.8)}
        y1={toSvgY(MAIN_ROAD_Z)}
        y2={toSvgY(-80.5)}
        stroke="#e7dec8"
        strokeWidth={1}
        strokeDasharray="5 4"
      />

      {/* Apron spurs to each counter */}
      {SUPPLIER_WORLD_LIST.map((site) => (
        <polyline
          key={`spur-${site.id}`}
          points={[
            ...site.route,
            [site.counter.x, site.counter.z] as const,
          ]
            .map(([x, z]) => `${toSvgX(x).toFixed(1)},${toSvgY(z).toFixed(1)}`)
            .join(' ')}
          fill="none"
          stroke="#a3998b"
          strokeWidth={4}
        />
      ))}

      {waypointSite && (
        <polyline
          data-testid="map-waypoint-route"
          points={routePoints
            .map(([x, z]) => `${toSvgX(x).toFixed(1)},${toSvgY(z).toFixed(1)}`)
            .join(' ')}
          fill="none"
          stroke={waypointSite.accentColor}
          strokeWidth={3}
          strokeDasharray="6 4"
          strokeLinecap="round"
        />
      )}

      {/* Warehouse & unloading bay */}
      <g>
        <rect
          x={toSvgX(5)}
          y={toSvgY(-8.5)}
          width={14}
          height={11}
          rx={2}
          fill="#594331"
        />
        <circle
          cx={toSvgX(WAREHOUSE_BIKE_BAY.bikeParking.x)}
          cy={toSvgY(WAREHOUSE_BIKE_BAY.bikeParking.z)}
          r={3.5}
          fill="#eab308"
          stroke="#594331"
          strokeWidth={1.5}
        />
        <text
          x={toSvgX(12)}
          y={toSvgY(-9.5)}
          fontSize={8}
          fontWeight={700}
          fill="#3b2d22"
          textAnchor="middle"
          style={{ paintOrder: 'stroke', stroke: '#eef3ea', strokeWidth: 3 }}
        >
          Warehouse & Bike Bay
        </text>
      </g>

      {/* Supplier pins */}
      {SUPPLIER_WORLD_LIST.map((site) => {
        const px = toSvgX(site.counter.x);
        const py = toSvgY(site.counter.z);
        const labelY = site.id === 'pasar' ? py - 12 : site.id === 'farmer' ? py - 13 : py - 12;
        return (
          <g
            key={site.id}
            onClick={() => onPickWaypoint(site.id)}
            className="cursor-pointer"
            role="button"
            aria-label={`Set waypoint to ${site.mapLabel}`}
          >
            <circle cx={px} cy={py} r={10} fill="transparent" />
            <circle cx={px} cy={py} r={6.5} fill={site.mapColor} stroke="#ffffff" strokeWidth={2} />
            <text
              x={px}
              y={labelY}
              fontSize={8.5}
              fontWeight={700}
              fill="#1b140e"
              textAnchor="middle"
              style={{ paintOrder: 'stroke', stroke: '#ffffff', strokeWidth: 3 }}
            >
              {site.mapLabel}
            </text>
          </g>
        );
      })}

      {/* Player position */}
      <g data-testid="map-player-marker">
        <circle cx={toSvgX(playerPos.x)} cy={toSvgY(playerPos.z)} r={8} fill="rgba(27, 92, 88, 0.2)" />
        <circle
          cx={toSvgX(playerPos.x)}
          cy={toSvgY(playerPos.z)}
          r={4.5}
          fill="#1b5c58"
          stroke="#ffffff"
          strokeWidth={2}
        />
      </g>
    </svg>
  );
}

export function SupplierPanel({
  state,
  supplierId,
  playerPos,
  waypoint,
  onSetWaypoint,
  onSelectSupplier,
  onClose,
  onPurchase,
}: SupplierPanelProps) {
  const site = supplierId ? SUPPLIER_WORLD[supplierId] : null;
  const nearCounter = supplierId
    ? isNearSupplierCounter(supplierId, playerPos.x, playerPos.z)
    : false;

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-3 md:p-6"
      style={{ background: 'rgba(27, 20, 14, 0.45)' }}
      role="dialog"
      aria-modal="true"
      aria-label={supplierId ? `${SUPPLIERS[supplierId].name} Counter` : 'Supplier Route Map'}
      data-testid="supplier-panel"
      data-mode={supplierId ? 'shop' : 'map'}
    >
      <div
        className="w-full max-w-5xl h-[min(86vh,740px)] rounded-2xl flex flex-col overflow-hidden text-teak-950"
        style={{
          background: '#faf7f2',
          boxShadow: '0 24px 60px rgba(27, 20, 14, 0.35)',
          border: '1px solid rgba(89, 67, 49, 0.18)',
        }}
      >
        <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-rattan-200 bg-paper-50 shrink-0 gap-3">
          <div>
            <h2 className="text-xl font-bold leading-none" style={{ fontFamily: 'var(--font-display)' }}>
              {supplierId ? SUPPLIERS[supplierId].name : 'Supplier Route Map'}
            </h2>
            <p className="text-xs text-teak-700 mt-1.5 tabular-nums">
              {site ? `${site.signTitle} · ` : ''}
              Cash {formatRupiah(state.cash)}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {supplierId && (
              <button
                type="button"
                data-testid="supplier-back-to-map"
                onClick={() => onSelectSupplier(null)}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-rattan-100 hover:bg-rattan-200 cursor-pointer"
              >
                Route Map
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

        {!supplierId ? (
          <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5 rm-scroll">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              <div className="lg:col-span-6">
                <RouteMapSvg
                  playerPos={playerPos}
                  waypoint={waypoint}
                  onPickWaypoint={(id) => onSetWaypoint(id)}
                />
                <div className="flex items-center justify-between text-[11px] text-teak-700 mt-2">
                  <span>Teal dot = you · Click a pin to set GPS beacon</span>
                  {waypoint && (
                    <button
                      type="button"
                      data-testid="map-clear-waypoint"
                      onClick={() => onSetWaypoint(null)}
                      className="font-semibold text-river-700 hover:underline cursor-pointer"
                    >
                      Clear waypoint
                    </button>
                  )}
                </div>
              </div>

              <div className="lg:col-span-6 space-y-3">
                <div className="rounded-xl p-4 bg-river-100/50 border border-river-600/25 space-y-2.5 text-xs text-teak-800">
                  <div className="font-bold text-river-700 text-sm">How supplier runs work</div>
                  <ol className="space-y-2 list-decimal pl-4">
                    <li>
                      Pick a destination below and press <strong>Set GPS Waypoint</strong> — a beacon marker appears in the 3D world. Nothing teleports you.
                    </li>
                    <li>
                      Walk to your motorbike and press <strong>E</strong> to ride. Follow the roads (<strong>W/S</strong> throttle, <strong>A/D</strong> steer, <strong>Shift</strong> boost, <strong>F</strong> get off).
                    </li>
                    <li>
                      Park by the shop counter and press <strong>E</strong> to shop on-site. Purchased goods load onto your motorbike rack and cooler bag.
                    </li>
                    <li>
                      Ride back to the <strong>yellow unloading bay beside your warehouse</strong> and press <strong>E</strong> (or use Stock → Unload All) to move cargo into warehouse stock.
                    </li>
                  </ol>
                </div>
                <div className="rounded-xl p-3.5 bg-white border border-rattan-200 flex items-center justify-between text-xs tabular-nums">
                  <span className="inline-flex items-center gap-2 font-semibold text-teak-950">
                    <Bike className="w-4 h-4 text-river-700" /> Motorbike Cargo Capacity
                  </span>
                  <span className="text-teak-700">
                    Dry {computeUsedSlots(state.batches, 'bike', false)}/{state.bikeCargoCap} · Cold{' '}
                    {computeUsedSlots(state.batches, 'bike', true)}/{state.bikeCoolerCap}
                  </span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {SUPPLIER_LIST.map((sup) => {
                const worldSite = SUPPLIER_WORLD[sup.id];
                const trend = state.market.suppliers[sup.id];
                const isDiscount = trend.multiplier < 0.99;
                const isHigh = trend.multiplier > 1.01;
                const dist = Math.round(
                  Math.hypot(worldSite.center.x - playerPos.x, worldSite.center.z - playerPos.z)
                );
                const dir = getCompassDirectionLabel(
                  playerPos.x,
                  playerPos.z,
                  worldSite.counter.x,
                  worldSite.counter.z
                );
                const eta = estimateSupplierRideMinutes(sup.id, state.engineTier);
                const isActiveWaypoint = waypoint === sup.id;
                return (
                  <div
                    key={sup.id}
                    data-testid={`supplier-card-${sup.id}`}
                    className={`rounded-xl p-4 bg-white border flex flex-col justify-between gap-3 ${
                      isActiveWaypoint ? 'border-river-600 ring-1 ring-river-600/40' : 'border-rattan-200'
                    }`}
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-[11px] font-medium text-teak-700">
                        <span>{sup.subtitle}</span>
                        <span className="tabular-nums font-semibold">{eta} min ride</span>
                      </div>
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-base font-bold leading-tight" style={{ fontFamily: 'var(--font-display)' }}>
                          {sup.name}
                        </h3>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-md tabular-nums shrink-0 ${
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
                      <div className="text-xs font-semibold text-river-700 tabular-nums flex items-center gap-1.5">
                        <Navigation className="w-3.5 h-3.5" />
                        <span>
                          {dir === 'Here' ? 'You are here' : `${dir} · ${dist} m away`}
                        </span>
                      </div>
                      <p className="text-xs text-teak-700 leading-relaxed">{worldSite.routeHint}</p>
                    </div>
                    <div className="space-y-1.5">
                      <button
                        type="button"
                        data-testid={`waypoint-btn-${sup.id}`}
                        onClick={() => onSetWaypoint(isActiveWaypoint ? null : sup.id)}
                        className={`w-full py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                          isActiveWaypoint
                            ? 'bg-river-100 text-river-700 hover:bg-river-200/70 border border-river-600/40'
                            : 'bg-river-700 text-paper-50 hover:bg-river-600'
                        }`}
                      >
                        <MapPin className="w-3.5 h-3.5" />
                        <span>{isActiveWaypoint ? 'Clear GPS Waypoint' : 'Set GPS Waypoint'}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <SupplierShopView
            key={supplierId}
            state={state}
            supplierId={supplierId}
            nearCounter={nearCounter}
            onPurchase={onPurchase}
          />
        )}
      </div>
    </div>
  );
}

function SupplierShopView({
  state,
  supplierId,
  nearCounter,
  onPurchase,
}: {
  state: GameStateSnapshot;
  supplierId: SupplierId;
  nearCounter: boolean;
  onPurchase: SupplierPanelProps['onPurchase'];
}) {
  const [packsCart, setPacksCart] = useState<Record<string, number>>({});
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const site = SUPPLIER_WORLD[supplierId];
  const bikeDryUsed = computeUsedSlots(state.batches, 'bike', false);
  const bikeColdUsed = computeUsedSlots(state.batches, 'bike', true);
  const bikeUnits = useMemo(
    () =>
      state.batches
        .filter((b) => b.location === 'bike' && b.quantity > 0)
        .reduce((sum, b) => sum + b.quantity, 0),
    [state.batches]
  );

  const supplierProducts = useMemo(
    () => PRODUCTS.filter((p) => Boolean(p.suppliers[supplierId])),
    [supplierId]
  );

  const restockSuggestions = useMemo(
    () => computeRestockSuggestions(state.batches, state.day, state.boatStop, 6),
    [state.batches, state.day, state.boatStop]
  );

  const orderSummary = useMemo(() => {
    const lines: Array<ReturnType<typeof getPurchaseQuote> & { packs: number }> = [];
    let total = 0;
    let dryAdded = 0;
    let coldAdded = 0;
    for (const [productId, packs] of Object.entries(packsCart)) {
      if (packs <= 0) continue;
      const q = getPurchaseQuote(productId, supplierId, packs, state.day);
      lines.push({ ...q, packs });
      total += q.totalCost;
      if (q.needsCold) coldAdded += q.slotsNeeded;
      else dryAdded += q.slotsNeeded;
    }
    return { lines, total, dryAdded, coldAdded };
  }, [supplierId, packsCart, state.day]);

  const overDry = bikeDryUsed + orderSummary.dryAdded > state.bikeCargoCap;
  const overCold = bikeColdUsed + orderSummary.coldAdded > state.bikeCoolerCap;
  const overCash = orderSummary.total > state.cash;

  const adjustPack = (productId: string, delta: number) => {
    setError(null);
    setNotice(null);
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
    if (orderSummary.lines.length === 0 || overDry || overCold || overCash) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await onPurchase({
        supplierId,
        items: orderSummary.lines.map((l) => ({ productId: l.product.id, packs: l.packs })),
      });
      playCoinChime();
      setPacksCart({});
      setNotice('Loaded onto your motorbike! Ride back to the warehouse bike bay to unload into storage.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="px-5 sm:px-6 py-2.5 bg-paper-50 border-b border-rattan-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 flex-wrap text-xs tabular-nums">
          <span className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 font-bold bg-river-100 text-river-700">
            <MapPin className="w-3.5 h-3.5" />
            {nearCounter ? 'On-site at counter' : 'Away from counter'}
          </span>
          <span className="text-teak-700">
            Motorbike dry <strong>{bikeDryUsed}/{state.bikeCargoCap}</strong> · cold{' '}
            <strong>{bikeColdUsed}/{state.bikeCoolerCap}</strong>
            {bikeUnits > 0 ? ` · ${bikeUnits} units on bike` : ''}
          </span>
        </div>
        <span className="text-[11px] text-teak-700">Haul goods to warehouse before loading boat</span>
      </div>

      {(error || notice || !nearCounter) && (
        <div className="shrink-0">
          {!nearCounter && (
            <div className="px-6 py-2 bg-market-600/15 text-xs font-semibold text-market-600 border-b border-rattan-200">
              You are not standing close enough to the {site.signTitle} counter. Walk up to the counter and press E to buy.
            </div>
          )}
          {error && (
            <div className="px-6 py-2 bg-rattan-100 text-xs font-semibold text-spice-600 border-b border-rattan-200">
              {error}
            </div>
          )}
          {notice && (
            <div className="px-6 py-2 bg-river-100/80 text-xs font-semibold text-river-700 border-b border-rattan-200">
              {notice}
            </div>
          )}
        </div>
      )}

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
              const offer = p.suppliers[supplierId]!;
              const packs = packsCart[p.id] ?? 0;
              const expDay = computeExpiryDay(p, state.day, supplierId);
              const dynOffer = getSupplierOfferPrice(p, supplierId, state.day);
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
                        data-testid={`add-pack-${p.id}`}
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

        <div className="lg:col-span-4 flex flex-col justify-between p-5 bg-paper-50 min-h-0">
          <div className="flex-1 overflow-y-auto rm-scroll">
            <h3 className="text-sm font-bold mb-3">Load onto Motorbike</h3>
            {orderSummary.lines.length === 0 ? (
              <p className="text-xs text-teak-700">
                Select packs or cartons on the left. Everything you buy is strapped to your motorbike rack — there is no delivery service.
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
            <div className={`flex justify-between text-xs tabular-nums ${overDry ? 'text-spice-600 font-bold' : 'text-teak-700'}`}>
              <span>Dry rack slots</span>
              <span>
                +{orderSummary.dryAdded} ({bikeDryUsed + orderSummary.dryAdded}/{state.bikeCargoCap})
              </span>
            </div>
            <div className={`flex justify-between text-xs tabular-nums ${overCold ? 'text-spice-600 font-bold' : 'text-teak-700'}`}>
              <span className="inline-flex items-center gap-1">
                <Snowflake className="w-3 h-3" /> Cooler bag slots
              </span>
              <span>
                +{orderSummary.coldAdded} ({bikeColdUsed + orderSummary.coldAdded}/{state.bikeCoolerCap})
              </span>
            </div>
            <div className="flex justify-between items-baseline">
              <span className="text-xs font-semibold text-teak-700">Order Total</span>
              <span className={`text-xl font-bold tabular-nums ${overCash ? 'text-spice-600' : ''}`}>
                {formatRupiah(orderSummary.total)}
              </span>
            </div>
            {(overDry || overCold) && (
              <p className="text-[11px] font-semibold text-spice-600">
                Too much for your motorbike. Remove packs or unload at your warehouse bike bay first.
              </p>
            )}
            {overCash && (
              <p className="text-[11px] font-semibold text-spice-600">Not enough cash for this order.</p>
            )}
            <button
              type="button"
              data-testid="buy-load-bike-btn"
              disabled={busy || orderSummary.lines.length === 0 || overDry || overCold || overCash || !nearCounter}
              onClick={handleBuy}
              className="w-full py-3 rounded-xl text-sm font-semibold text-paper-50 bg-river-700 hover:bg-river-600 disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed"
            >
              <Bike className="w-4 h-4" />
              {busy ? 'Loading...' : 'Buy & Load onto Motorbike'}
            </button>
            <p className="text-[11px] text-teak-700 leading-snug">
              Ride back to the warehouse bike bay and press E (or Stock → Unload All) to store these goods.
            </p>
          </div>
        </div>
      </div>
    </>
  );
}
