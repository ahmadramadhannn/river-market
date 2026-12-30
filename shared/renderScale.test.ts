import assert from 'node:assert/strict';
import test from 'node:test';
import { clampRenderScalePercent, normalizeRenderScale, parseRenderScaleInput } from './renderScale';

test('parseRenderScaleInput accepts fractions and percentages', () => {
  assert.equal(parseRenderScaleInput('1'), 100);
  assert.equal(parseRenderScaleInput('0.9'), 90);
  assert.equal(parseRenderScaleInput('0.7'), 70);
  assert.equal(parseRenderScaleInput('0.5'), 50);
  assert.equal(parseRenderScaleInput('0.75'), 75);
  assert.equal(parseRenderScaleInput('.6'), 60);
  assert.equal(parseRenderScaleInput('0,8'), 80);
  assert.equal(parseRenderScaleInput('70'), 70);
  assert.equal(parseRenderScaleInput('70%'), 70);
  assert.equal(parseRenderScaleInput(' 85 % '), 85);
  assert.equal(parseRenderScaleInput('100%'), 100);
});

test('parseRenderScaleInput clamps to 50–100', () => {
  assert.equal(parseRenderScaleInput('0.3'), 50);
  assert.equal(parseRenderScaleInput('20'), 50);
  assert.equal(parseRenderScaleInput('1.5'), 100);
  assert.equal(parseRenderScaleInput('90.7%'), 91);
  assert.equal(parseRenderScaleInput('150%'), 100);
});

test('parseRenderScaleInput rejects empty or non-numeric junk', () => {
  assert.equal(parseRenderScaleInput(''), null);
  assert.equal(parseRenderScaleInput('   '), null);
  assert.equal(parseRenderScaleInput('abc'), null);
  assert.equal(parseRenderScaleInput('0.7x'), null);
  assert.equal(parseRenderScaleInput('%'), null);
  assert.equal(parseRenderScaleInput('-0.7'), null);
});

test('normalizeRenderScale and clampRenderScalePercent handle edge values', () => {
  assert.equal(normalizeRenderScale(0.7), 70);
  assert.equal(normalizeRenderScale(1), 100);
  assert.equal(normalizeRenderScale(64), 64);
  assert.equal(normalizeRenderScale(Number.NaN), null);
  assert.equal(normalizeRenderScale(Number.POSITIVE_INFINITY), null);
  assert.equal(clampRenderScalePercent(Number.NaN), 100);
  assert.equal(clampRenderScalePercent(49.4), 50);
  assert.equal(clampRenderScalePercent(100.6), 100);
});
