export interface AmbienceInput {
  /** World Z position of the player (dock edge ~0, minimarket barge ~6.2, river >9, inland village < -4) */
  playerZ: number;
  /** Minute of day [0, 1440) */
  minuteOfDay: number;
  /** Title screen vs active gameplay */
  mode: 'title' | 'playing';
  /** True when a blocking menu/pause overlay is open */
  paused: boolean;
  /** True when audio is muted */
  muted: boolean;
  /** Passing tropical rain intensity [0..1] */
  rainIntensity?: number;
}

export interface AmbienceMix {
  masterGain: number;
  riverGain: number;
  riverCutoffHz: number;
  breezeGain: number;
  rainGain: number;
  birdGain: number;
  birdMinIntervalMs: number;
  birdMaxIntervalMs: number;
  cricketGain: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp(t, 0, 1);
}

/**
 * Pure ambience mix calculator mapping player river proximity, time of day,
 * tropical rain intensity, and UI state to calm, non-fatiguing Web Audio levels.
 */
export function computeAmbienceMix(input: AmbienceInput): AmbienceMix {
  const m = ((input.minuteOfDay % 1440) + 1440) % 1440;
  const rain = clamp(input.rainIntensity ?? 0, 0, 1);

  // River proximity: 0.0 far inland (z <= -8), 1.0 on/near the floating minimarket & river (z >= 4)
  const riverProximity = clamp((input.playerZ + 8) / 12, 0, 1);

  const riverGain = lerp(0.042, 0.095, riverProximity);
  const riverCutoffHz = lerp(420, 920, riverProximity);
  const breezeGain = lerp(0.018, 0.012, riverProximity) + rain * 0.012;
  // Soft warm tropical rain patter loop (scaled subtly softer indoors/inland)
  const rainGain = rain * lerp(0.068, 0.095, riverProximity);

  // Tropical bird chorus follows natural tropical daylight:
  // lively morning (05:30–10:30), warm daytime (10:30–16:30), mellow dusk (16:30–18:30), silent night
  let birdGain = 0;
  let birdMinIntervalMs = 5200;
  let birdMaxIntervalMs = 10500;

  if (m >= 310 && m < 360) {
    // Dawn warm-up (05:10–06:00)
    const t = (m - 310) / 50;
    birdGain = lerp(0, 1.0, t);
    birdMinIntervalMs = lerp(6500, 2400, t);
    birdMaxIntervalMs = lerp(12000, 5200, t);
  } else if (m >= 360 && m < 630) {
    // Morning chorus (06:00–10:30)
    birdGain = 1.0;
    birdMinIntervalMs = 2400;
    birdMaxIntervalMs = 5200;
  } else if (m >= 630 && m < 990) {
    // Warm midday / afternoon (10:30–16:30)
    birdGain = 0.78;
    birdMinIntervalMs = 3400;
    birdMaxIntervalMs = 7400;
  } else if (m >= 990 && m < 1125) {
    // Golden hour winding down (16:30–18:45)
    const t = (m - 990) / 135;
    birdGain = lerp(0.7, 0.0, t);
    birdMinIntervalMs = lerp(4200, 8200, t);
    birdMaxIntervalMs = lerp(8500, 14500, t);
  }

  // Birds shelter quietly during heavy rain showers and sing brightly again as it clears
  birdGain *= lerp(1.0, 0.2, rain);

  // Subtle evening/night riverbank crickets fade in after dusk and fade out before dawn
  let cricketGain = 0;
  if (m >= 1065 && m < 1155) {
    // Dusk fade-in (17:45–19:15)
    cricketGain = lerp(0, 0.026, (m - 1065) / 90);
  } else if (m >= 1155 || m < 300) {
    // Calm night (19:15–05:00)
    cricketGain = 0.026;
  } else if (m >= 300 && m < 350) {
    // Pre-dawn fade-out (05:00–05:50)
    cricketGain = lerp(0.026, 0, (m - 300) / 50);
  }
  cricketGain *= lerp(1.0, 0.3, rain);

  let masterGain = 1.0;
  if (input.muted) masterGain = 0;
  else if (input.paused || input.mode === 'title') masterGain = 0.52;

  return {
    masterGain,
    riverGain,
    riverCutoffHz,
    breezeGain,
    rainGain,
    birdGain,
    birdMinIntervalMs,
    birdMaxIntervalMs,
    cricketGain,
  };
}
