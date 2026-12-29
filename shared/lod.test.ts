import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  LOD_DIST_LOW,
  LOD_DIST_MED,
  LOD_HYSTERESIS,
  computeLodTier,
  distanceSq2,
  distanceSq3,
  getAnimIntervalForTier,
  getLodTierLabel,
  getRainRippleCount,
  getRainStreakCount,
  shouldShowPlanarShadow,
  shouldShowShelfProps,
  shouldShowSmallProps,
} from './lod';

test('distanceSq2 and distanceSq3 match Euclidean squared distances', () => {
  assert.equal(distanceSq2(0, 0, 3, 4), 25);
  assert.equal(distanceSq3(1, 2, 3, 4, 6, 3), 25);
});

test('computeLodTier assigns high, medium, and low tiers cleanly without previous state', () => {
  assert.equal(computeLodTier((LOD_DIST_MED - 0.1) ** 2), 0);
  assert.equal(computeLodTier((LOD_DIST_MED + 0.1) ** 2), 1);
  assert.equal(computeLodTier((LOD_DIST_LOW - 0.1) ** 2), 1);
  assert.equal(computeLodTier((LOD_DIST_LOW + 0.1) ** 2), 2);
});

test('computeLodTier applies hysteresis band to prevent boundary thrashing', () => {
  const insideBandHighMed = (LOD_DIST_MED + LOD_HYSTERESIS * 0.5) ** 2;
  assert.equal(computeLodTier(insideBandHighMed, 0), 0);
  assert.equal(computeLodTier(insideBandHighMed, 1), 1);

  const pastBandHighMed = (LOD_DIST_MED + LOD_HYSTERESIS + 0.2) ** 2;
  assert.equal(computeLodTier(pastBandHighMed, 0), 1);

  const insideBandMedLow = (LOD_DIST_LOW + LOD_HYSTERESIS * 0.5) ** 2;
  assert.equal(computeLodTier(insideBandMedLow, 1), 1);
  assert.equal(computeLodTier(insideBandMedLow, 2), 2);

  const pastBandMedLow = (LOD_DIST_LOW + LOD_HYSTERESIS + 0.2) ** 2;
  assert.equal(computeLodTier(pastBandMedLow, 1), 2);

  const backInsideHigh = (LOD_DIST_MED - 0.5) ** 2;
  assert.equal(computeLodTier(backInsideHigh, 2), 0);
});

test('animation intervals scale down with distance', () => {
  assert.equal(getAnimIntervalForTier(0), 0);
  assert.ok(getAnimIntervalForTier(1) > 0 && getAnimIntervalForTier(1) < getAnimIntervalForTier(2));
  assert.equal(getLodTierLabel(0), 'High');
  assert.equal(getLodTierLabel(1), 'Med');
  assert.equal(getLodTierLabel(2), 'Low');
});

test('prop and shadow visibility helpers apply hysteresis', () => {
  assert.equal(shouldShowShelfProps(16 * 16, false), true);
  assert.equal(shouldShowShelfProps(18.5 * 18.5, false), false);
  assert.equal(shouldShowShelfProps(18.5 * 18.5, true), true);
  assert.equal(shouldShowShelfProps(21 * 21, true), false);

  assert.equal(shouldShowSmallProps(25 * 25, true), true);
  assert.equal(shouldShowSmallProps(25 * 25, false), false);
  assert.equal(shouldShowSmallProps(29 * 29, true), false);

  assert.equal(shouldShowPlanarShadow(24.5 * 24.5, true), true);
  assert.equal(shouldShowPlanarShadow(24.5 * 24.5, false), false);
  assert.equal(shouldShowPlanarShadow(28 * 28, true), false);
});

test('rain streak and ripple counts scale monotonically with intensity', () => {
  assert.equal(getRainStreakCount(540, 0), 0);
  assert.equal(getRainStreakCount(540, 0.02), 0);
  const light = getRainStreakCount(540, 0.15);
  const heavy = getRainStreakCount(540, 0.95);
  assert.ok(light > 0 && light < heavy && heavy <= 540);
  assert.equal(getRainStreakCount(540, 1.5), 540);

  assert.equal(getRainRippleCount(26, 0.05), 0);
  const lightRip = getRainRippleCount(26, 0.2);
  const heavyRip = getRainRippleCount(26, 1.0);
  assert.ok(lightRip >= 4 && lightRip < heavyRip && heavyRip === 26);
});
