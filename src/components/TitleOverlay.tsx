import { formatClock, getDayName } from '../../shared/calendar';
import { formatRupiah } from '../../shared/rules';

interface TitleOverlayProps {
  day: number;
  minuteOfDay: number;
  cash: number;
  onStart: () => void;
  onNewGame: () => void;
  busy?: boolean;
}

export function TitleOverlay({
  day,
  minuteOfDay,
  cash,
  onStart,
  onNewGame,
  busy = false,
}: TitleOverlayProps) {
  return (
    <div className="fixed inset-0 z-20 flex flex-col justify-between p-8 md:p-14 pointer-events-none">
      {/* Upper calm negative-space lockup over the live river town camera tour */}
      <div className="max-w-lg pointer-events-auto">
        <div
          className="inline-block rounded-2xl p-6 md:p-7"
          style={{
            background: 'rgba(250, 247, 242, 0.9)',
            boxShadow: '0 14px 36px rgba(27, 20, 14, 0.16)',
            border: '1px solid rgba(89, 67, 49, 0.14)',
          }}
        >
          {/* Bespoke inline SVG floating boat emblem */}
          <div className="flex items-center gap-3 mb-3">
            <svg
              viewBox="0 0 64 40"
              className="w-14 h-9 shrink-0"
              aria-hidden="true"
            >
              <path
                d="M12 18 L52 18 L48 8 L16 8 Z"
                fill="#1b5c58"
                stroke="#1b140e"
                strokeWidth="2"
                strokeLinejoin="round"
              />
              <path
                d="M18 18 L18 25 M46 18 L46 25"
                stroke="#594331"
                strokeWidth="3"
              />
              <path
                d="M6 25 L58 25 L50 33 L14 33 Z"
                fill="#8a5c36"
                stroke="#1b140e"
                strokeWidth="2"
                strokeLinejoin="round"
              />
              <path
                d="M4 36 Q16 33 28 36 T52 36 T62 36"
                fill="none"
                stroke="#2d8f88"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
              <circle cx="32" cy="13" r="3" fill="#e0a943" />
            </svg>
            <div>
              <h1
                className="text-4xl md:text-[2.6rem] leading-none font-bold tracking-tight text-teak-950"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                River Market
              </h1>
              <p className="text-xs font-medium text-teak-700 mt-1">
                {getDayName(day)} · {formatClock(minuteOfDay)} · {formatRupiah(cash)}
              </p>
            </div>
          </div>

          <p className="text-sm leading-relaxed text-teak-800 max-w-sm mb-5">
            Run a spacious floating minimarket serving a lively riverside village. Restock from local suppliers, load your shelves, and welcome walk-in shoppers.
          </p>

          <div className="flex items-center gap-3">
            <button
              type="button"
              data-start="true"
              onClick={onStart}
              disabled={busy}
              className="px-6 py-3 rounded-xl text-sm font-semibold text-paper-50 bg-river-700 hover:bg-river-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-river-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
            >
              Open Shop
            </button>
            <button
              type="button"
              onClick={onNewGame}
              disabled={busy}
              className="px-4 py-3 rounded-xl text-sm font-medium text-teak-800 hover:bg-rattan-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teak-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
            >
              New Game
            </button>
          </div>
        </div>
      </div>

      {/* Single flat, borderless control hint line in bottom safe margin */}
      <div className="text-xs font-medium text-paper-50 hud-text-shadow">
        WASD Move · Move Mouse to Look · Click to Lock Cursor · E Interact · V First / Third Person · Esc Menu
      </div>
    </div>
  );
}
