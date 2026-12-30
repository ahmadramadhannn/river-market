import type { GraphicsQuality, RenderScale } from '../../shared/types';

interface PauseMenuProps {
  graphicsQuality: GraphicsQuality;
  renderScale: RenderScale;
  showFpsCounter: boolean;
  onResume: () => void;
  onSetGraphics: (q: GraphicsQuality) => void;
  onSetRenderScale: (s: RenderScale) => void;
  onToggleFpsCounter: () => void;
  onNewGame: () => void;
  onReturnTitle: () => void;
}

export function PauseMenu({
  graphicsQuality,
  renderScale,
  showFpsCounter,
  onResume,
  onSetGraphics,
  onSetRenderScale,
  onToggleFpsCounter,
  onNewGame,
  onReturnTitle,
}: PauseMenuProps) {
  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4"
      style={{ background: 'rgba(27, 20, 14, 0.5)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Game Menu"
    >
      <div
        className="w-full max-w-md rounded-2xl p-6 text-teak-950"
        style={{
          background: '#faf7f2',
          boxShadow: '0 24px 60px rgba(27, 20, 14, 0.35)',
          border: '1px solid rgba(89, 67, 49, 0.18)',
        }}
      >
        <h2
          className="text-2xl font-bold mb-1"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          River Market
        </h2>
        <p className="text-xs text-teak-700 mb-5">
          Game clock is paused while this menu is open.
        </p>

        <div className="mb-5 pb-5 border-b border-rattan-200">
          <div className="text-xs font-semibold text-teak-800 mb-2">
            Graphics Quality (Water Reflections)
          </div>
          <div className="flex items-center gap-1 p-1 bg-rattan-100 rounded-lg">
            <button
              type="button"
              onClick={() => onSetGraphics('high')}
              className={`flex-1 py-2 px-3 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                graphicsQuality === 'high'
                  ? 'bg-paper-50 text-teak-950 shadow-sm'
                  : 'text-teak-700 hover:text-teak-950'
              }`}
            >
              High (Reflections On)
            </button>
            <button
              type="button"
              onClick={() => onSetGraphics('low')}
              className={`flex-1 py-2 px-3 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                graphicsQuality === 'low'
                  ? 'bg-paper-50 text-teak-950 shadow-sm'
                  : 'text-teak-700 hover:text-teak-950'
              }`}
            >
              Low (Faster)
            </button>
          </div>
          <div className="flex items-center justify-between gap-3 mt-4 pt-4 border-t border-rattan-200">
            <div>
              <div className="text-xs font-semibold text-teak-800">Render Scale</div>
              <div className="text-[11px] text-teak-600">
                Lower scale = fewer pixels = higher FPS
              </div>
            </div>
            <div className="flex items-center gap-1 p-1 bg-rattan-100 rounded-lg">
              {([100, 75, 50] as RenderScale[]).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => onSetRenderScale(s)}
                  aria-pressed={renderScale === s}
                  className={`px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                    renderScale === s
                      ? 'bg-paper-50 text-teak-950 shadow-sm'
                      : 'text-teak-700 hover:text-teak-950'
                  }`}
                >
                  {s}%
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 mt-4 pt-4 border-t border-rattan-200">
            <div>
              <div className="text-xs font-semibold text-teak-800">FPS Counter</div>
              <div className="text-[11px] text-teak-600">
                Click counter or press F3 for draw calls &amp; LOD
              </div>
            </div>
            <button
              type="button"
              onClick={onToggleFpsCounter}
              aria-pressed={showFpsCounter}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                showFpsCounter
                  ? 'bg-river-700 text-paper-50 hover:bg-river-600'
                  : 'bg-rattan-100 text-teak-800 hover:bg-rattan-200'
              }`}
            >
              {showFpsCounter ? 'Shown' : 'Hidden'}
            </button>
          </div>
        </div>

        <div className="text-xs text-teak-700 space-y-1 mb-6">
          <div>WASD / Arrow keys to move · Hold Shift to run</div>
          <div>Drag mouse to look around · Press V to toggle camera view</div>
          <div>Press E near doors, boat, warehouse, motorbike, or house</div>
          <div>Press O to open/close the market (stops new shoppers arriving)</div>
          <div>F3 toggles detailed stats · F4 draws collision boxes</div>
        </div>

        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={onResume}
            className="w-full py-2.5 px-4 rounded-xl text-sm font-semibold text-paper-50 bg-river-700 hover:bg-river-600 transition-colors cursor-pointer"
          >
            Resume Game
          </button>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onReturnTitle}
              className="flex-1 py-2.5 px-4 rounded-xl text-sm font-medium text-teak-800 bg-rattan-100 hover:bg-rattan-200 transition-colors cursor-pointer"
            >
              Title Screen
            </button>
            <button
              type="button"
              onClick={onNewGame}
              className="flex-1 py-2.5 px-4 rounded-xl text-sm font-medium text-spice-600 bg-rattan-100 hover:bg-rattan-200 transition-colors cursor-pointer"
            >
              New Game
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
