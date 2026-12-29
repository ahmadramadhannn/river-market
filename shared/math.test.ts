import assert from 'node:assert/strict';
import test from 'node:test';
import { dampAngle, dampValue, normalizeAngle, smoothstep01 } from './math';

test('normalizeAngle wraps into (-PI, PI]', () => {
  assert.ok(Math.abs(normalizeAngle(0)) < 1e-9);
  assert.ok(Math.abs(normalizeAngle(Math.PI * 2)) < 1e-9);
  assert.ok(Math.abs(normalizeAngle(Math.PI) - Math.PI) < 1e-9);
  assert.ok(Math.abs(normalizeAngle(-Math.PI) - Math.PI) < 1e-9);
  assert.ok(Math.abs(normalizeAngle(Math.PI * 1.5) + Math.PI * 0.5) < 1e-9);
  assert.ok(Math.abs(normalizeAngle(-Math.PI * 1.5) - Math.PI * 0.5) < 1e-9);
});

test('dampAngle always takes the shortest arc across the +/-PI seam', () => {
  const start = Math.PI - 0.1;
  const target = -Math.PI + 0.1; // +0.2 rad clockwise across PI seam
  const next = dampAngle(start, target, 12, 1 / 60);
  // Distance from start must move monotonically toward target (not loop around 0)
  const remaining = Math.abs(normalizeAngle(target - next));
  assert.ok(remaining < 0.2, `expected shorter distance < 0.2, got ${remaining}`);
  assert.ok(Math.abs(normalizeAngle(next - start)) < 0.2);
});

test('dampValue is frame-rate independent between 60fps and 10fps steps', () => {
  let fine = 0;
  for (let i = 0; i < 6; i++) {
    fine = dampValue(fine, 10, 8, 1 / 60);
  }
  const coarse = dampValue(0, 10, 8, 6 / 60);
  assert.ok(Math.abs(fine - coarse) < 1e-6);
});

test('smoothstep01 clamps and produces smooth S-curve endpoints', () => {
  assert.equal(smoothstep01(-0.5), 0);
  assert.equal(smoothstep01(0), 0);
  assert.equal(smoothstep01(0.5), 0.5);
  assert.equal(smoothstep01(1), 1);
  assert.equal(smoothstep01(1.5), 1);
  assert.ok(smoothstep01(0.1) < 0.1);
  assert.ok(smoothstep01(0.9) > 0.9);
});
