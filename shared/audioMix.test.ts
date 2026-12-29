import test from 'node:test';
import assert from 'node:assert/strict';
import { computeAmbienceMix } from './audioMix';

test('river sound swells gently on the floating barge and softens inland', () => {
  const onBoat = computeAmbienceMix({ playerZ: 6.2, minuteOfDay: 540, mode: 'playing', paused: false, muted: false });
  const inland = computeAmbienceMix({ playerZ: -10, minuteOfDay: 540, mode: 'playing', paused: false, muted: false });
  assert.ok(onBoat.riverGain > inland.riverGain, `Expected river louder on boat (${onBoat.riverGain}) than inland (${inland.riverGain})`);
  assert.ok(onBoat.riverCutoffHz > inland.riverCutoffHz);
  assert.ok(onBoat.riverGain <= 0.12, 'Keep river bed soothing and below fatigue ceiling');
});

test('tropical birds peak in the morning, mellow in afternoon, and rest at night', () => {
  const morning = computeAmbienceMix({ playerZ: 4, minuteOfDay: 480, mode: 'playing', paused: false, muted: false });
  const afternoon = computeAmbienceMix({ playerZ: 4, minuteOfDay: 840, mode: 'playing', paused: false, muted: false });
  const night = computeAmbienceMix({ playerZ: 4, minuteOfDay: 1320, mode: 'playing', paused: false, muted: false });

  assert.equal(morning.birdGain, 1.0);
  assert.ok(afternoon.birdGain > 0 && afternoon.birdGain < morning.birdGain);
  assert.ok(morning.birdMaxIntervalMs < afternoon.birdMaxIntervalMs);
  assert.equal(night.birdGain, 0);
  assert.ok(night.cricketGain > 0);
  assert.equal(morning.cricketGain, 0);
});

test('muting zeroes master gain and title/pause screens hush ambience softly', () => {
  const playing = computeAmbienceMix({ playerZ: 4, minuteOfDay: 500, mode: 'playing', paused: false, muted: false });
  const paused = computeAmbienceMix({ playerZ: 4, minuteOfDay: 500, mode: 'playing', paused: true, muted: false });
  const title = computeAmbienceMix({ playerZ: 4, minuteOfDay: 500, mode: 'title', paused: false, muted: false });
  const muted = computeAmbienceMix({ playerZ: 4, minuteOfDay: 500, mode: 'playing', paused: false, muted: true });

  assert.equal(playing.masterGain, 1.0);
  assert.ok(paused.masterGain > 0 && paused.masterGain < playing.masterGain);
  assert.ok(title.masterGain > 0 && title.masterGain < playing.masterGain);
  assert.equal(muted.masterGain, 0);
});

test('rain showers fade in soft rain patter and quiet birds until skies clear', () => {
  const dry = computeAmbienceMix({ playerZ: 6, minuteOfDay: 480, mode: 'playing', paused: false, muted: false, rainIntensity: 0 });
  const rain = computeAmbienceMix({ playerZ: 6, minuteOfDay: 480, mode: 'playing', paused: false, muted: false, rainIntensity: 0.9 });
  assert.equal(dry.rainGain, 0);
  assert.ok(rain.rainGain > 0.06 && rain.rainGain <= 0.11);
  assert.ok(rain.birdGain < dry.birdGain * 0.4);
});

