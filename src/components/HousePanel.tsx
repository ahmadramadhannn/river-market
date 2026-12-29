import { useState } from 'react';
import { Moon, Sun, X } from 'lucide-react';
import { formatClock, getDayName } from '../../shared/calendar';
import { formatRupiah } from '../../shared/rules';
import type { GameStateSnapshot } from '../../shared/types';

interface HousePanelProps {
  state: GameStateSnapshot;
  onClose: () => void;
  onRest: (mode: 'next_session' | 'next_day') => Promise<{ spoiledUnits: number }>;
  onNewGame: () => Promise<void>;
}

export function HousePanel({
  state,
  onClose,
  onRest,
  onNewGame,
}: HousePanelProps) {
  const [busy, setBusy] = useState(false);
  const [lastMessage, setLastMessage] = useState<string | null>(null);
  const report = state.todayReport;

  const handleRest = async (mode: 'next_session' | 'next_day') => {
    setBusy(true);
    setLastMessage(null);
    try {
      const res = await onRest(mode);
      if (res.spoiledUnits > 0) {
        setLastMessage(`Rested. ${res.spoiledUnits} expired unit(s) spoiled and were logged.`);
      } else {
        setLastMessage('Rested and ready for the next session.');
      }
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
      aria-label="Home and Daily Reports"
    >
      <div
        className="w-full max-w-4xl max-h-[86vh] rounded-2xl flex flex-col overflow-hidden text-teak-950"
        style={{
          background: '#faf7f2',
          boxShadow: '0 24px 60px rgba(27, 20, 14, 0.35)',
          border: '1px solid rgba(89, 67, 49, 0.18)',
        }}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-rattan-200 bg-paper-50 shrink-0">
          <div>
            <h2 className="text-xl font-bold leading-none" style={{ fontFamily: 'var(--font-display)' }}>
              Home & Daily Reports
            </h2>
            <p className="text-xs text-teak-700 mt-1 tabular-nums">
              {getDayName(state.day)} (Day {state.day}) · {formatClock(state.minuteOfDay)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Home Panel"
            className="w-9 h-9 rounded-lg flex items-center justify-center hover:bg-rattan-200 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6 rm-scroll">
          {/* Rest controls */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => handleRest('next_session')}
              className="rounded-xl p-4 bg-white border border-rattan-200 hover:border-river-600 text-left flex items-center gap-3 cursor-pointer disabled:opacity-50"
            >
              <Sun className="w-5 h-5 text-market-600 shrink-0" />
              <div>
                <div className="text-sm font-bold">Skip to Next Session</div>
                <div className="text-xs text-teak-700">Morning 06:00 · Noon 11:00 · Evening 16:00</div>
              </div>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleRest('next_day')}
              className="rounded-xl p-4 bg-white border border-rattan-200 hover:border-river-600 text-left flex items-center gap-3 cursor-pointer disabled:opacity-50"
            >
              <Moon className="w-5 h-5 text-river-700 shrink-0" />
              <div>
                <div className="text-sm font-bold">Sleep Until Tomorrow</div>
                <div className="text-xs text-teak-700">Starts at 06:00 · Checks expired batches</div>
              </div>
            </button>
          </div>

          {lastMessage && (
            <div className="rounded-lg px-4 py-2.5 bg-river-100 text-xs font-semibold text-river-700">
              {lastMessage}
            </div>
          )}

          {/* Today's Profit & Loss */}
          <div>
            <h3 className="text-sm font-bold mb-3">
              Day {report.day} ({getDayName(report.day)}) Summary
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
              <div className="rounded-xl p-4 bg-white border border-rattan-200">
                <div className="text-xs text-teak-700">Revenue</div>
                <div className="text-lg font-bold mt-1">{formatRupiah(report.revenue)}</div>
                <div className="text-[11px] text-teak-700 mt-0.5">{report.salesCount} completed sales</div>
              </div>
              <div className="rounded-xl p-4 bg-white border border-rattan-200">
                <div className="text-xs text-teak-700">Cost of Goods</div>
                <div className="text-lg font-bold mt-1">{formatRupiah(report.cogs)}</div>
                <div className="text-[11px] text-teak-700 mt-0.5">{report.voidedCount} voided</div>
              </div>
              <div className="rounded-xl p-4 bg-white border border-rattan-200">
                <div className="text-xs text-teak-700">Gross Profit</div>
                <div className={`text-lg font-bold mt-1 ${report.grossProfit >= 0 ? 'text-river-700' : 'text-spice-600'}`}>
                  {formatRupiah(report.grossProfit)}
                </div>
                <div className="text-[11px] text-teak-700 mt-0.5">Before spoilage</div>
              </div>
              <div className="rounded-xl p-4 bg-white border border-rattan-200">
                <div className="text-xs text-teak-700">Spoilage</div>
                <div className="text-lg font-bold mt-1 text-spice-600">{formatRupiah(report.spoilageCost)}</div>
                <div className="text-[11px] text-teak-700 mt-0.5">{report.spoilageUnits} units expired</div>
              </div>
            </div>
          </div>

          {report.spoiledBreakdown.length > 0 && (
            <div className="rounded-xl p-4 bg-white border border-rattan-200">
              <div className="text-xs font-bold mb-2">Spoiled Goods Today</div>
              <div className="space-y-1 text-xs tabular-nums">
                {report.spoiledBreakdown.map((item) => (
                  <div key={item.productId} className="flex justify-between">
                    <span>{item.quantity}× {item.name}</span>
                    <span className="text-spice-600 font-semibold">{formatRupiah(item.cost)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {state.pastReports.length > 0 && (
            <div>
              <h3 className="text-sm font-bold mb-2">Previous Days</h3>
              <table className="w-full text-xs border-collapse tabular-nums">
                <thead>
                  <tr className="text-left text-teak-700 border-b border-rattan-200">
                    <th className="py-2 pr-3">Day</th>
                    <th className="py-2 pr-3 text-right">Revenue</th>
                    <th className="py-2 pr-3 text-right">COGS</th>
                    <th className="py-2 pr-3 text-right">Gross Profit</th>
                    <th className="py-2 text-right">Spoilage</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rattan-200">
                  {state.pastReports.map((pr) => (
                    <tr key={pr.day}>
                      <td className="py-2 pr-3 font-medium">Day {pr.day} ({getDayName(pr.day)})</td>
                      <td className="py-2 pr-3 text-right">{formatRupiah(pr.revenue)}</td>
                      <td className="py-2 pr-3 text-right">{formatRupiah(pr.cogs)}</td>
                      <td className="py-2 pr-3 text-right font-semibold text-river-700">{formatRupiah(pr.grossProfit)}</td>
                      <td className="py-2 text-right text-spice-600">{formatRupiah(pr.spoilageCost)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="pt-4 border-t border-rattan-200 flex items-center justify-between">
            <span className="text-xs text-teak-700">
              All business actions save automatically to the server database.
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                await onNewGame();
                setBusy(false);
                onClose();
              }}
              className="px-3 py-1.5 text-xs font-semibold text-spice-600 rounded-lg bg-rattan-100 hover:bg-rattan-200 cursor-pointer"
            >
              Reset New Game
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
