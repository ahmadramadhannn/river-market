import type { RenderScale } from './types';

export const MIN_RENDER_SCALE = 50;
export const MAX_RENDER_SCALE = 100;

export function clampRenderScalePercent(percent: number): RenderScale {
  if (!Number.isFinite(percent)) return MAX_RENDER_SCALE;
  return Math.min(MAX_RENDER_SCALE, Math.max(MIN_RENDER_SCALE, Math.round(percent)));
}

// Accepts either a percentage (50..100) or a fraction (0.5..1) and clamps into range.
export function normalizeRenderScale(value: number): RenderScale | null {
  if (!Number.isFinite(value)) return null;
  return clampRenderScalePercent(value > 0 && value < 2 ? value * 100 : value);
}

// Parses free-form input like "0.7", "70", "70%" or "1" into an integer percentage.
export function parseRenderScaleInput(raw: string): RenderScale | null {
  const cleaned = raw.trim().replace(',', '.');
  if (!cleaned) return null;
  const hasPercent = cleaned.endsWith('%');
  const core = (hasPercent ? cleaned.slice(0, -1) : cleaned).trim();
  if (!/^(?:\d+\.?\d*|\.\d+)$/.test(core)) return null;
  const value = Number(core);
  return hasPercent ? clampRenderScalePercent(value) : normalizeRenderScale(value);
}
