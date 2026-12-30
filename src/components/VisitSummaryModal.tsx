import { formatClock } from '../../shared/calendar';
import { formatRupiah } from '../../shared/rules';
import type { VillageVisitSummary } from '../../shared/types';

interface VisitSummaryModalProps {
  visit: VillageVisitSummary;
  onClose: () => void;
}

export function VisitSummaryModal({ visit, onClose }: VisitSummaryModalProps) {
  const missed = visit.status === 'missed';
  const servedFamilies = visit.familiesServed;
  const kids = visit.kidsServed;
  const repPositive = visit.repDelta > 0;
  const repNeutral = visit.repDelta === 0;
  const startLabel = visit.startedMinute !== null ? formatClock(visit.startedMinute) : '06:30';
  const endLabel = visit.endedMinute !== null ? formatClock(visit.endedMinute) : '08:00';

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4"
      style={{ background: 'rgba(27, 20, 14, 0.5)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Morning Village Visit Report"
      data-testid="visit-summary-modal"
    >
      <div
        className="w-full max-w-md rounded-2xl p-6 text-teak-950"
        style={{
          background: '#faf7f2',
          boxShadow: '0 24px 60px rgba(27, 20, 14, 0.35)',
          border: '1px solid rgba(89, 67, 49, 0.18)',
        }}
      >
        <div className="flex items-start justify-between gap-3 mb-1">
          <h2 className="text-2xl font-bold" style={{ fontFamily: 'var(--font-display)' }}>
            {missed ? 'Morning Visit Missed' : 'Morning Village Visit Report'}
          </h2>
          <span
            data-testid="visit-summary-status"
            className={`px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wide shrink-0 ${
              missed ? 'bg-spice-600 text-paper-50' : 'bg-river-700 text-paper-50'
            }`}
          >
            {missed ? 'Missed' : 'Visited'}
          </span>
        </div>
        <p className="text-xs text-teak-700 mb-5">
          Day {visit.day} · Morning visit {startLabel}–{endLabel} · Halte Desa Seberang
        </p>

        {missed ? (
          <div className="rounded-xl bg-rattan-100 p-4 text-xs text-teak-800 mb-5 leading-relaxed">
            The village waited for the floating market, but the boat never arrived during the
            morning visit window (06:30–08:00). Families and children went home without breakfast
            goods.
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 mb-5">
            <div className="rounded-xl bg-white border border-rattan-200 p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-teak-600">Sales</div>
              <div className="text-2xl font-bold tabular-nums mt-1" data-testid="visit-summary-sales">
                {visit.salesCount}
              </div>
              <div className="text-xs text-teak-700 tabular-nums" data-testid="visit-summary-revenue">
                {formatRupiah(visit.revenue)}
              </div>
            </div>
            <div className="rounded-xl bg-white border border-rattan-200 p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-teak-600">
                Families Served
              </div>
              <div className="text-2xl font-bold tabular-nums mt-1" data-testid="visit-summary-families">
                {servedFamilies}
              </div>
              <div className="text-xs text-teak-700" data-testid="visit-summary-kids">
                {kids > 0 ? `incl. ${kids} ${kids === 1 ? 'child' : 'children'}` : 'no children served'}
              </div>
            </div>
            <div className="rounded-xl bg-white border border-rattan-200 p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-teak-600">
                Missed Items
              </div>
              <div className="text-2xl font-bold tabular-nums mt-1" data-testid="visit-summary-missed">
                {visit.missedItems}
              </div>
              <div className="text-xs text-teak-700">out-of-stock requests</div>
            </div>
            <div className="rounded-xl bg-white border border-rattan-200 p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-teak-600">
                Reputation
              </div>
              <div
                className={`text-2xl font-bold tabular-nums mt-1 ${
                  repNeutral ? 'text-teak-700' : repPositive ? 'text-river-700' : 'text-spice-600'
                }`}
                data-testid="visit-summary-rep"
              >
                {repPositive ? '+' : ''}
                {visit.repDelta}
              </div>
              {visit.timedOut > 0 && (
                <div className="text-xs text-spice-600">
                  {visit.timedOut} {visit.timedOut === 1 ? 'shopper' : 'shoppers'} walked away
                </div>
              )}
            </div>
          </div>
        )}

        {missed && (
          <div
            className="rounded-xl bg-white border border-rattan-200 p-4 mb-5 flex items-center justify-between"
          >
            <span className="text-xs font-semibold text-teak-700">Reputation</span>
            <span
              className={`text-lg font-bold tabular-nums ${visit.repDelta < 0 ? 'text-spice-600' : 'text-teak-700'}`}
              data-testid="visit-summary-rep"
            >
              {visit.repDelta > 0 ? '+' : ''}
              {visit.repDelta}
            </span>
          </div>
        )}

        <div className="text-[11px] text-teak-600 mb-5">
          {missed
            ? 'Tip: sail from Home Dock after 06:20 so you moor before the 08:00 close.'
            : 'Serving families and children in full raises reputation. Running out of items or missing a visit lowers it a little.'}
        </div>

        <button
          type="button"
          onClick={onClose}
          data-testid="visit-summary-close"
          className="w-full py-2.5 px-4 rounded-xl text-sm font-semibold text-paper-50 bg-river-700 hover:bg-river-600 transition-colors cursor-pointer"
        >
          Back to Market
        </button>
      </div>
    </div>
  );
}
