import test from 'node:test';
import assert from 'node:assert/strict';
import { getForcedWeatherState, getWeatherState } from './weather';

test('Day 1 morning opens sunny with visible golden sun rays and dry sky', () => {
  const w = getWeatherState(1, 360); // Monday 06:00
  assert.equal(w.phase, 'sunny');
  assert.equal(w.rainIntensity, 0);
  assert.ok(w.sunRayStrength > 0.7, `Expected vivid sun rays, got ${w.sunRayStrength}`);
});

test('weather progresses cleanly through clouds, passing rain shower, and post-rain sunbreak', () => {
  const clouds = getWeatherState(1, 360 + 86);
  const rain = getWeatherState(1, 360 + 120);
  const sunbreak = getWeatherState(1, 360 + 156);

  assert.equal(clouds.phase, 'breezy');
  assert.ok(clouds.cloudCover > 0.45);

  assert.equal(rain.phase, 'shower');
  assert.ok(rain.rainIntensity > 0.7, `Expected strong rain shower, got ${rain.rainIntensity}`);
  assert.ok(rain.sunRayStrength < 0.2);

  assert.equal(sunbreak.phase, 'sunbreak');
  assert.ok(sunbreak.sunRayStrength > 0.75, `Expected bright sunbreak rays, got ${sunbreak.sunRayStrength}`);
  assert.ok(sunbreak.rainIntensity < rain.rainIntensity);
});

test('nighttime suppresses diagonal sun rays while keeping gentle weather progression', () => {
  const nightClear = getWeatherState(1, 1320);
  assert.equal(nightClear.sunRayStrength, 0);

  const forcedRain = getForcedWeatherState('shower');
  assert.equal(forcedRain.phase, 'shower');
  assert.ok(forcedRain.rainIntensity >= 0.8);
});
