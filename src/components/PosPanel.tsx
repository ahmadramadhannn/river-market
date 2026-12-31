import { useMemo, useState } from 'react';
import { Minus, Plus, ReceiptText, RotateCcw, Search, Tag, Trash2, X } from 'lucide-react';
import { CATEGORY_LABELS, CATEGORY_ORDER, PRODUCT_MAP, PRODUCTS } from '../../shared/catalog';
import { formatClock, getMarketScheduleOpen, getVillageVisitPhase } from '../../shared/calendar';
import {
  clampCustomRetailPrice,
  formatRupiah,
  getEffectiveUnitPrice,
  getProductStockCounts,
} from '../../shared/rules';
import { evaluatePriceSentiment } from '../../shared/market';
import type {
  ActiveCustomerData,
  GameStateSnapshot,
  PaymentMethod,
  ProductCategory,
  SaleRecord,
} from '../../shared/types';
import { playCoinChime, playPromoChime, playRegisterBeep } from '../game/audio';

const PROMO_OPTIONS = [0, 5, 10, 15, 20, 30] as const;

interface PosPanelProps {
  state: GameStateSnapshot;
  customers: ActiveCustomerData[];
  onClose: () => void;
  onCompleteSale: (payload: {
    items: Array<{ productId: string; quantity: number }>;
    paymentMethod: PaymentMethod;
    cashTendered?: number;
  }) => Promise<SaleRecord>;
  onVoidSale: (saleId: number) => Promise<void>;
  onServeCustomer: (customerId: string, happy: boolean, missingItems: number) => void;
  onUpdatePricing: (payload: {
    productId?: string;
    customPrice?: number;
    promoDiscountPct?: number;
    resetAll?: boolean;
  }) => Promise<void>;
}

export function PosPanel({
  state,
  customers,
  onClose,
  onCompleteSale,
  onVoidSale,
  onServeCustomer,
  onUpdatePricing,
}: PosPanelProps) {
  const [tab, setTab] = useState<'register' | 'pricing' | 'history'>('register');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<ProductCategory | 'all'>('all');
  const [cart, setCart] = useState<Record<string, number>>({});
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [cashInput, setCashInput] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<SaleRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const manualClosed =
    !state.shopOpen && getMarketScheduleOpen(state.boatStop, state.day, state.minuteOfDay);
  const visitPhase = getVillageVisitPhase(state.day, state.minuteOfDay);
  const atVillageClosing = state.boatStop === 'village' && visitPhase === 'closing';

  const stockCounts = useMemo(() => getProductStockCounts(state.batches), [state.batches]);
  const selectedCustomer = customers.find((c) => c.id === selectedCustomerId) ?? customers[0] ?? null;

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return PRODUCTS.filter((p) => {
      if (category !== 'all' && p.category !== category) return false;
      if (!q) return true;
      return p.name.toLowerCase().includes(q) || p.localName.toLowerCase().includes(q);
    });
  }, [search, category]);

  const cartEntries = useMemo(() => {
    return Object.entries(cart)
      .filter(([, qty]) => qty > 0)
      .map(([productId, qty]) => {
        const product = PRODUCT_MAP[productId];
        const { basePrice, effectivePrice, promoDiscountPct } = getEffectiveUnitPrice(
          product,
          state.pricing
        );
        return {
          product,
          qty,
          basePrice,
          unitPrice: effectivePrice,
          promoDiscountPct,
          lineTotal: effectivePrice * qty,
        };
      });
  }, [cart, state.pricing]);

  const cartTotal = useMemo(
    () => cartEntries.reduce((sum, item) => sum + item.lineTotal, 0),
    [cartEntries]
  );

  const parsedTendered = paymentMethod === 'qris' ? cartTotal : Math.max(0, Math.floor(Number(cashInput) || 0));
  const changePreview = paymentMethod === 'cash' ? Math.max(0, parsedTendered - cartTotal) : 0;

  const updateCartQty = (productId: string, delta: number) => {
    const maxBoat = stockCounts[productId]?.boat ?? 0;
    setError(null);
    setCart((prev) => {
      const nextQty = Math.max(0, Math.min(maxBoat, (prev[productId] ?? 0) + delta));
      if (nextQty === 0) {
        const copy = { ...prev };
        delete copy[productId];
        return copy;
      }
      return { ...prev, [productId]: nextQty };
    });
  };

  const loadCustomerOrderIntoCart = (cust: ActiveCustomerData) => {
    setSelectedCustomerId(cust.id);
    setError(null);
    const nextCart: Record<string, number> = {};
    for (const item of cust.items) {
      const available = stockCounts[item.productId]?.boat ?? 0;
      const qty = Math.min(available, item.quantity);
      if (qty > 0) nextCart[item.productId] = qty;
    }
    setCart(nextCart);
    const estTotal = Object.entries(nextCart).reduce((sum, [pid, qty]) => {
      const prod = PRODUCT_MAP[pid];
      return sum + (prod ? getEffectiveUnitPrice(prod, state.pricing).effectivePrice * qty : 0);
    }, 0);
    if (paymentMethod === 'cash') setCashInput(String(estTotal));
  };

  const handleCheckout = async () => {
    if (cartEntries.length === 0) {
      setError('Add at least one item to the cart.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const sale = await onCompleteSale({
        items: cartEntries.map((e) => ({ productId: e.product.id, quantity: e.qty })),
        paymentMethod,
        cashTendered: paymentMethod === 'cash' ? parsedTendered : undefined,
      });
      const hasPromoSold = cartEntries.some(
        (e) => (state.pricing[e.product.id]?.promoDiscountPct ?? 0) > 0
      );
      if (hasPromoSold) playPromoChime();
      else if (paymentMethod === 'qris') playRegisterBeep();
      else playCoinChime();
      setReceipt(sale);

      // Score active customer if one was matched
      if (selectedCustomer) {
        let missing = 0;
        for (const req of selectedCustomer.items) {
          const soldQty = cart[req.productId] ?? 0;
          if (soldQty < req.quantity) missing += req.quantity - soldQty;
        }
        onServeCustomer(selectedCustomer.id, missing === 0, missing);
        setSelectedCustomerId(null);
      }

      setCart({});
      setCashInput('');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleVoid = async (saleId: number) => {
    setBusy(true);
    setError(null);
    try {
      await onVoidSale(saleId);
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
      aria-label="Boat Shop Point of Sale"
    >
      <div
        className="w-full max-w-6xl h-[min(86vh,760px)] rounded-2xl flex flex-col overflow-hidden text-teak-950"
        style={{
          background: '#faf7f2',
          boxShadow: '0 24px 60px rgba(27, 20, 14, 0.35)',
          border: '1px solid rgba(89, 67, 49, 0.18)',
        }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-rattan-200 bg-paper-50 shrink-0">
          <div className="flex items-center gap-6">
            <div>
              <h2 className="text-xl font-bold leading-none" style={{ fontFamily: 'var(--font-display)' }}>
                Floating Minimarket POS
              </h2>
              <p className="text-xs text-teak-700 mt-1 tabular-nums">
                {state.boatStop === 'village' && state.shopOpen
                  ? visitPhase === 'active'
                    ? 'Moored at Halte Desa Seberang · Morning visit open until 08:00 · Families queue on the landing stage · Clock keeps running'
                    : 'Moored at Halte Desa Seberang · Family dinner run · Clock keeps running'
                  : atVillageClosing
                  ? 'Village visit closed at 08:00 · Finish the current sale, then sail home · Clock keeps running'
                  : state.shopOpen
                  ? 'Open for business · Clock keeps running while serving'
                  : manualClosed
                  ? 'Market closed manually · Shoppers inside can still check out · Press O to reopen'
                  : 'Outside selling hours · Clock keeps running while serving'}
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-rattan-100 rounded-lg">
              <button
                type="button"
                onClick={() => setTab('register')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  tab === 'register' ? 'bg-paper-50 text-teak-950 shadow-sm' : 'text-teak-700 hover:text-teak-950'
                }`}
              >
                Register
              </button>
              <button
                type="button"
                onClick={() => setTab('pricing')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  tab === 'pricing' ? 'bg-paper-50 text-teak-950 shadow-sm' : 'text-teak-700 hover:text-teak-950'
                }`}
              >
                Pricing & Promos
              </button>
              <button
                type="button"
                onClick={() => setTab('history')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  tab === 'history' ? 'bg-paper-50 text-teak-950 shadow-sm' : 'text-teak-700 hover:text-teak-950'
                }`}
              >
                Sales History ({state.sales.length})
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close POS"
            className="w-9 h-9 rounded-lg flex items-center justify-center hover:bg-rattan-200 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Receipt confirmation view */}
        {receipt && (
          <div className="p-6 flex-1 overflow-y-auto flex items-center justify-center bg-rattan-100">
            <div
              className="w-full max-w-sm rounded-xl p-6 text-teak-950"
              style={{ background: '#ffffff', border: '1px solid rgba(89, 67, 49, 0.2)' }}
            >
              <div className="flex items-center justify-between mb-3 pb-3 border-b border-dashed border-rattan-200">
                <div>
                  <div className="text-lg font-bold" style={{ fontFamily: 'var(--font-display)' }}>
                    River Market
                  </div>
                  <div className="text-xs text-teak-700">Warung Apung Receipt</div>
                </div>
                <ReceiptText className="w-6 h-6 text-river-700" />
              </div>
              <div className="text-xs text-teak-700 space-y-0.5 mb-4 tabular-nums" style={{ fontFamily: 'var(--font-mono)' }}>
                <div>No: {receipt.receiptNo}</div>
                <div>Day {receipt.day} · {formatClock(receipt.minuteOfDay)}</div>
                <div>Method: {receipt.paymentMethod.toUpperCase()}</div>
              </div>
              <div className="space-y-2 mb-4 pb-3 border-b border-dashed border-rattan-200 text-sm">
                {receipt.items.map((item) => (
                  <div key={item.productId} className="flex justify-between gap-2 tabular-nums">
                    <span>{item.quantity}x {item.productName}</span>
                    <span>{formatRupiah(item.lineTotal)}</span>
                  </div>
                ))}
              </div>
              <div className="space-y-1 text-sm tabular-nums mb-5">
                <div className="flex justify-between font-bold text-base">
                  <span>Total</span>
                  <span>{formatRupiah(receipt.total)}</span>
                </div>
                <div className="flex justify-between text-xs text-teak-700">
                  <span>Paid</span>
                  <span>{formatRupiah(receipt.cashTendered)}</span>
                </div>
                {receipt.paymentMethod === 'cash' && (
                  <div className="flex justify-between text-xs text-river-700 font-semibold">
                    <span>Change</span>
                    <span>{formatRupiah(receipt.changeAmount)}</span>
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => setReceipt(null)}
                className="w-full py-2.5 rounded-xl text-sm font-semibold text-paper-50 bg-river-700 hover:bg-river-600 cursor-pointer"
              >
                Next Customer
              </button>
            </div>
          </div>
        )}

        {/* Register Tab */}
        {!receipt && tab === 'register' && (
          <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0">
            {/* Left: Customer Queue + Product Grid */}
            <div className="lg:col-span-8 flex flex-col min-h-0 border-r border-rattan-200">
              {/* Customer queue bar */}
              <div className="px-5 py-3 border-b border-rattan-200 bg-rattan-100/70 shrink-0">
                <div className="text-xs font-semibold text-teak-800 mb-2">
                  {state.boatStop === 'village'
                    ? `Village Queue on Landing Stage (${customers.length})`
                    : `Shoppers Inside Minimarket (${customers.length})`}
                </div>
                {customers.length === 0 ? (
                  <p className="text-xs text-teak-700">
                    {manualClosed
                      ? 'Market is closed manually — no new shoppers will arrive. Shoppers already inside can still be served. Press O to reopen.'
                      : state.boatStop === 'village'
                      ? atVillageClosing
                        ? 'The village visit closed at 08:00. No new villagers are walking up — finish any sale in progress, then sail home.'
                        : visitPhase === 'active'
                        ? 'Village families and children are walking to the landing stage and queueing on land.'
                        : 'Village visits run Mon–Sat: Morning Visit 06:30–08:00, Family Dinner Run 15:00–19:00. Villagers arrive during a visit.'
                      : state.shopOpen
                      ? 'Customers are arriving by boat and walking inside. You can also ring up a walk-up sale anytime.'
                      : 'Shop is currently between selling sessions. Rest at home or sail to the Village Stop.'}
                  </p>
                ) : (
                  <div className="flex gap-2 overflow-x-auto pb-1 rm-scroll">
                    {customers.map((c) => {
                      const active = selectedCustomer?.id === c.id;
                      const reqText = c.items
                        .map((i) => `${i.quantity}x ${PRODUCT_MAP[i.productId]?.name ?? i.productId}`)
                        .join(', ');
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => loadCustomerOrderIntoCart(c)}
                          className={`text-left shrink-0 w-56 rounded-lg px-3 py-2 border transition-colors cursor-pointer ${
                            active
                              ? 'bg-paper-50 border-river-700'
                              : 'bg-paper-50/80 border-rattan-200 hover:border-teak-700'
                          }`}
                        >
                          <div className="flex items-center justify-between text-xs font-semibold">
                            <span>{c.name}</span>
                            <span className="tabular-nums text-teak-700">
                              {Math.round(c.patience * 100)}%
                            </span>
                          </div>
                          {c.orderTag && (
                            <div
                              className={`text-[10px] font-semibold mt-0.5 ${
                                c.customerKind === 'village_kid'
                                  ? 'text-market-600'
                                  : c.customerKind === 'village_family'
                                  ? 'text-river-700'
                                  : 'text-teak-700'
                              }`}
                            >
                              {c.orderTag}
                            </div>
                          )}
                          <div className="text-[11px] text-teak-700 truncate mt-0.5">{reqText}</div>
                          <div className="h-1 bg-rattan-200 rounded-full mt-1.5 overflow-hidden">
                            <div
                              className={`h-full transition-all ${
                                c.patience > 0.45 ? 'bg-river-600' : 'bg-spice-600'
                              }`}
                              style={{ width: `${Math.round(c.patience * 100)}%` }}
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Search & Category filter */}
              <div className="px-5 py-3 flex flex-wrap items-center gap-2 border-b border-rattan-200 shrink-0">
                <label className="relative flex-1 min-w-[180px]">
                  <span className="sr-only">Search products</span>
                  <Search className="w-4 h-4 text-teak-700 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search groceries..."
                    className="w-full h-9 pl-9 pr-3 text-sm rounded-lg border border-rattan-200 bg-white focus:outline-none focus:border-river-700"
                  />
                </label>
                <div className="flex items-center gap-1 overflow-x-auto rm-scroll max-w-full">
                  <button
                    type="button"
                    onClick={() => setCategory('all')}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
                      category === 'all' ? 'bg-river-700 text-paper-50' : 'bg-rattan-100 text-teak-800 hover:bg-rattan-200'
                    }`}
                  >
                    All
                  </button>
                  {CATEGORY_ORDER.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategory(cat)}
                      className={`px-2.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
                        category === cat ? 'bg-river-700 text-paper-50' : 'bg-rattan-100 text-teak-800 hover:bg-rattan-200'
                      }`}
                    >
                      {CATEGORY_LABELS[cat]}
                    </button>
                  ))}
                </div>
              </div>

              {/* Product Grid */}
              <div className="flex-1 overflow-y-auto p-5 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 rm-scroll">
                {filteredProducts.map((p) => {
                  const boatStock = stockCounts[p.id]?.boat ?? 0;
                  const inCart = cart[p.id] ?? 0;
                  const out = boatStock <= 0;
                  const { basePrice, effectivePrice, promoDiscountPct } = getEffectiveUnitPrice(
                    p,
                    state.pricing
                  );
                  return (
                    <button
                      key={p.id}
                      type="button"
                      disabled={out}
                      onClick={() => updateCartQty(p.id, 1)}
                      className={`text-left rounded-xl p-3 border transition-colors flex flex-col justify-between ${
                        out
                          ? 'bg-rattan-100/60 border-rattan-200 opacity-55 cursor-not-allowed'
                          : inCart > 0
                          ? 'bg-river-100/60 border-river-600 cursor-pointer'
                          : 'bg-white border-rattan-200 hover:border-river-600 cursor-pointer'
                      }`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <span
                            className="w-3.5 h-3.5 rounded-sm shrink-0 mt-0.5"
                            style={{ backgroundColor: p.color }}
                            aria-hidden="true"
                          />
                          <div className="flex items-center gap-1.5">
                            {promoDiscountPct > 0 && (
                              <span className="text-[10px] font-bold text-spice-600">
                                -{promoDiscountPct}%
                              </span>
                            )}
                            <span className="text-[11px] font-medium text-teak-700 tabular-nums">
                              {boatStock} left
                            </span>
                          </div>
                        </div>
                        <div className="text-sm font-semibold mt-2 leading-tight">{p.name}</div>
                        <div className="text-[11px] text-teak-700 mt-0.5">
                          {p.localName} · {p.unit}
                        </div>
                      </div>
                      <div className="flex items-baseline justify-between mt-3 pt-2 border-t border-rattan-100 tabular-nums">
                        <div className="flex items-baseline gap-1.5">
                          <span className="text-sm font-bold text-river-700">
                            {formatRupiah(effectivePrice)}
                          </span>
                          {(promoDiscountPct > 0 || basePrice !== p.sellPrice) && (
                            <span className="text-[10px] text-teak-600 line-through">
                              {formatRupiah(promoDiscountPct > 0 ? basePrice : p.sellPrice)}
                            </span>
                          )}
                        </div>
                        {inCart > 0 && (
                          <span className="text-xs font-semibold text-teak-950">×{inCart}</span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Right: Cart & Payment */}
            <div className="lg:col-span-4 flex flex-col min-h-0 bg-paper-50">
              <div className="px-5 py-3 border-b border-rattan-200 flex items-center justify-between shrink-0">
                <h3 className="text-sm font-bold">Order Cart</h3>
                {cartEntries.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setCart({})}
                    className="text-xs text-spice-600 hover:underline cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>

              <div className="flex-1 overflow-y-auto px-5 py-3 space-y-2.5 rm-scroll">
                {cartEntries.length === 0 ? (
                  <p className="text-xs text-teak-700 py-8 text-center">
                    Click a product on the left or pick a shopper inside to fill the cart.
                  </p>
                ) : (
                  cartEntries.map(({ product, qty, unitPrice, promoDiscountPct, lineTotal }) => (
                    <div
                      key={product.id}
                      className="flex items-center justify-between gap-2 pb-2.5 border-b border-rattan-200"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold truncate">{product.name}</div>
                        <div className="text-xs text-teak-700 tabular-nums">
                          {formatRupiah(unitPrice)}
                          {promoDiscountPct > 0 ? ` (-${promoDiscountPct}%)` : ''} · {formatRupiah(lineTotal)}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          aria-label={`Decrease ${product.name}`}
                          onClick={() => updateCartQty(product.id, -1)}
                          className="w-7 h-7 rounded-md bg-rattan-100 hover:bg-rattan-200 flex items-center justify-center cursor-pointer"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="w-7 text-center text-sm font-semibold tabular-nums">{qty}</span>
                        <button
                          type="button"
                          aria-label={`Increase ${product.name}`}
                          onClick={() => updateCartQty(product.id, 1)}
                          className="w-7 h-7 rounded-md bg-rattan-100 hover:bg-rattan-200 flex items-center justify-center cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Remove ${product.name}`}
                          onClick={() => updateCartQty(product.id, -qty)}
                          className="w-7 h-7 rounded-md hover:bg-rattan-200 text-spice-600 flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="p-5 border-t border-rattan-200 bg-white space-y-3 shrink-0">
                <div className="flex items-baseline justify-between">
                  <span className="text-xs font-semibold text-teak-700">Total (Server-Verified)</span>
                  <span className="text-2xl font-bold tabular-nums text-teak-950">
                    {formatRupiah(cartTotal)}
                  </span>
                </div>

                {/* Payment Method Switch */}
                <div className="flex gap-1 p-1 bg-rattan-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('cash')}
                    className={`flex-1 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                      paymentMethod === 'cash' ? 'bg-white text-teak-950 shadow-sm' : 'text-teak-700'
                    }`}
                  >
                    Cash
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('qris')}
                    className={`flex-1 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                      paymentMethod === 'qris' ? 'bg-white text-teak-950 shadow-sm' : 'text-teak-700'
                    }`}
                  >
                    QRIS
                  </button>
                </div>

                {paymentMethod === 'cash' ? (
                  <div className="space-y-2">
                    <label className="block">
                      <span className="text-xs font-medium text-teak-700">Cash Received (Rp)</span>
                      <input
                        type="number"
                        min={0}
                        step={1000}
                        value={cashInput}
                        onChange={(e) => setCashInput(e.target.value)}
                        placeholder={String(cartTotal || 0)}
                        className="mt-1 w-full h-9 px-3 rounded-lg border border-rattan-200 text-sm tabular-nums focus:outline-none focus:border-river-700"
                      />
                    </label>
                    <div className="flex gap-1.5 flex-wrap">
                      {[cartTotal, 10000, 20000, 50000, 100000]
                        .filter((v) => v > 0)
                        .map((amt, i) => (
                          <button
                            key={`${amt}-${i}`}
                            type="button"
                            onClick={() => setCashInput(String(amt))}
                            className="px-2 py-1 text-[11px] font-medium rounded bg-rattan-100 hover:bg-rattan-200 tabular-nums cursor-pointer"
                          >
                            {i === 0 ? 'Exact' : formatRupiah(amt)}
                          </button>
                        ))}
                    </div>
                    <div className="flex justify-between text-xs font-semibold pt-1">
                      <span className="text-teak-700">Change</span>
                      <span className="tabular-nums text-river-700">{formatRupiah(changePreview)}</span>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-lg bg-rattan-100 p-3 text-xs text-teak-800">
                    Exact amount settled via QRIS scan — no change needed.
                  </div>
                )}

                {error && (
                  <div className="text-xs font-medium text-spice-600">{error}</div>
                )}

                <button
                  type="button"
                  disabled={busy || cartEntries.length === 0}
                  onClick={handleCheckout}
                  className="w-full py-3 rounded-xl text-sm font-semibold text-paper-50 bg-river-700 hover:bg-river-600 disabled:opacity-50 cursor-pointer"
                >
                  {busy ? 'Recording Sale...' : 'Complete Sale'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Pricing & Promos Tab */}
        {!receipt && tab === 'pricing' && (
          <div className="flex-1 overflow-y-auto p-6 space-y-4 rm-scroll">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-rattan-200">
              <div className="flex items-center gap-2 text-xs text-teak-700 max-w-2xl">
                <Tag className="w-4 h-4 text-river-700 shrink-0" />
                <span>
                  Adjust retail prices (50%–180% of base) and run discount promos. Shoppers seek out promo goods and grant +1 bonus reputation when served in full.
                </span>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setError(null);
                  try {
                    await onUpdatePricing({ resetAll: true });
                  } catch (err) {
                    setError((err as Error).message);
                  } finally {
                    setBusy(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-rattan-100 hover:bg-rattan-200 text-teak-900 cursor-pointer disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reset All Defaults
              </button>
            </div>

            {error && <div className="text-xs font-semibold text-spice-600">{error}</div>}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {PRODUCTS.map((p) => {
                const { basePrice, effectivePrice, promoDiscountPct } = getEffectiveUnitPrice(
                  p,
                  state.pricing
                );
                const lowestSupplierCost = Math.min(
                  ...Object.values(p.suppliers).map((s) => s?.price ?? p.sellPrice)
                );
                const marginPct = Math.round(
                  ((effectivePrice - lowestSupplierCost) / Math.max(1, effectivePrice)) * 100
                );
                const minAllowed = clampCustomRetailPrice(p, 0);
                const maxAllowed = clampCustomRetailPrice(p, p.sellPrice * 2);

                const applyPrice = async (nextPrice: number, nextPromo = promoDiscountPct) => {
                  setBusy(true);
                  setError(null);
                  try {
                    await onUpdatePricing({
                      productId: p.id,
                      customPrice: clampCustomRetailPrice(p, nextPrice),
                      promoDiscountPct: nextPromo,
                    });
                  } catch (err) {
                    setError((err as Error).message);
                  } finally {
                    setBusy(false);
                  }
                };

                return (
                  <div
                    key={p.id}
                    className="rounded-xl p-4 bg-white border border-rattan-200 flex flex-col gap-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className="w-3 h-3 rounded-sm shrink-0"
                          style={{ backgroundColor: p.color }}
                          aria-hidden="true"
                        />
                        <div>
                          <div className="text-sm font-bold leading-tight">{p.name}</div>
                          <div className="text-[11px] text-teak-700 tabular-nums">
                            Base {formatRupiah(p.sellPrice)} · Best cost {formatRupiah(lowestSupplierCost)} · Margin{' '}
                            <span className={marginPct >= 15 ? 'text-river-700 font-semibold' : 'text-spice-600 font-semibold'}>
                              {marginPct}%
                            </span>
                          </div>
                        </div>
                      </div>
                      <div className="text-right tabular-nums">
                        <div className="text-base font-bold text-river-700">
                          {formatRupiah(effectivePrice)}
                        </div>
                        {(() => {
                          const sent = evaluatePriceSentiment(p, state.pricing);
                          return (
                            <div
                              className={`text-[10px] font-bold ${
                                sent.sentiment === 'steal'
                                  ? 'text-river-700'
                                  : sent.sentiment === 'pricey'
                                  ? 'text-spice-600'
                                  : 'text-teak-700'
                              }`}
                            >
                              {sent.buzzLabel}
                            </div>
                          );
                        })()}
                        <div className="text-[10px] text-teak-700">
                          {stockCounts[p.id]?.boat ?? 0} on boat
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-rattan-100">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] font-medium text-teak-700 mr-1">Price:</span>
                        <button
                          type="button"
                          data-testid={`price-dec-${p.id}`}
                          disabled={busy || basePrice <= minAllowed}
                          onClick={() => applyPrice(basePrice - 500)}
                          className="px-2 py-1 text-xs font-semibold rounded bg-rattan-100 hover:bg-rattan-200 disabled:opacity-40 cursor-pointer tabular-nums"
                        >
                          -500
                        </button>
                        <span className="text-xs font-semibold tabular-nums min-w-[74px] text-center">
                          {formatRupiah(basePrice)}
                        </span>
                        <button
                          type="button"
                          data-testid={`price-inc-${p.id}`}
                          disabled={busy || basePrice >= maxAllowed}
                          onClick={() => applyPrice(basePrice + 500)}
                          className="px-2 py-1 text-xs font-semibold rounded bg-rattan-100 hover:bg-rattan-200 disabled:opacity-40 cursor-pointer tabular-nums"
                        >
                          +500
                        </button>
                      </div>

                      <div className="flex items-center gap-1">
                        <span className="text-[11px] font-medium text-teak-700 mr-0.5">Promo:</span>
                        {PROMO_OPTIONS.map((pct) => (
                          <button
                            key={pct}
                            type="button"
                            data-testid={`promo-${p.id}-${pct}`}
                            disabled={busy}
                            onClick={() => applyPrice(basePrice, pct)}
                            className={`px-2 py-1 text-[11px] font-semibold rounded tabular-nums cursor-pointer ${
                              promoDiscountPct === pct
                                ? pct > 0
                                  ? 'bg-spice-600 text-paper-50'
                                  : 'bg-teak-900 text-paper-50'
                                : 'bg-rattan-100 text-teak-800 hover:bg-rattan-200'
                            }`}
                          >
                            {pct === 0 ? 'None' : `-${pct}%`}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* History Tab */}
        {!receipt && tab === 'history' && (
          <div className="flex-1 overflow-y-auto p-6 rm-scroll">
            {error && <div className="mb-3 text-xs font-semibold text-spice-600">{error}</div>}
            {state.sales.length === 0 ? (
              <p className="text-sm text-teak-700 py-12 text-center">No sales recorded yet.</p>
            ) : (
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="text-left text-xs text-teak-700 border-b border-rattan-200">
                    <th className="py-2 pr-3">Receipt</th>
                    <th className="py-2 pr-3">Time</th>
                    <th className="py-2 pr-3">Items</th>
                    <th className="py-2 pr-3">Method</th>
                    <th className="py-2 pr-3 text-right">Total</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rattan-200 tabular-nums">
                  {state.sales.map((s) => (
                    <tr key={s.id} className={s.status === 'voided' ? 'opacity-60' : ''}>
                      <td className="py-2.5 pr-3 font-medium" style={{ fontFamily: 'var(--font-mono)' }}>
                        {s.receiptNo}
                      </td>
                      <td className="py-2.5 pr-3 text-xs text-teak-700">
                        Day {s.day} · {formatClock(s.minuteOfDay)}
                      </td>
                      <td className="py-2.5 pr-3 text-xs">
                        {s.items.map((i) => `${i.quantity}x ${i.productName}`).join(', ')}
                      </td>
                      <td className="py-2.5 pr-3 text-xs uppercase">{s.paymentMethod}</td>
                      <td className="py-2.5 pr-3 text-right font-semibold">{formatRupiah(s.total)}</td>
                      <td className="py-2.5 pr-3 text-xs">
                        {s.status === 'voided' ? 'Voided' : 'Completed'}
                      </td>
                      <td className="py-2.5 text-right">
                        {s.status === 'completed' ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleVoid(s.id)}
                            className="px-2.5 py-1 text-xs font-medium text-spice-600 rounded bg-rattan-100 hover:bg-rattan-200 cursor-pointer"
                          >
                            Void Sale
                          </button>
                        ) : (
                          <span className="text-xs text-teak-700">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
