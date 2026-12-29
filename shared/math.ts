const TWO_PI = Math.PI * 2;

/**
 * Wraps any angle in radians into (-PI, PI].
 */
export function normalizeAngle(angle: number): number {
  let a = (angle + Math.PI) % TWO_PI;
  if (a <= 0) a += TWO_PI;
  return a - Math.PI;
}

/**
 * Frame-rate-independent exponential smoothing for scalar values.
 * `lambda` controls responsiveness (higher = snappier, 0 = frozen).
 */
export function dampValue(current: number, target: number, lambda: number, dt: number): number {
  if (dt <= 0 || lambda <= 0) return current;
  const alpha = 1 - Math.exp(-lambda * dt);
  return current + (target - current) * alpha;
}

/**
 * Frame-rate-independent shortest-arc angular damping across the +/-PI seam.
 * Returns a normalized angle in (-PI, PI].
 */
export function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  if (dt <= 0 || lambda <= 0) return normalizeAngle(current);
  const diff = normalizeAngle(target - current);
  const alpha = 1 - Math.exp(-lambda * dt);
  return normalizeAngle(current + diff * alpha);
}

/**
 * Clamped cubic smoothstep over [0, 1].
 */
export function smoothstep01(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}
