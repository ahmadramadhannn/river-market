export type WeatherPhase = 'sunny' | 'breezy' | 'shower' | 'sunbreak';

export interface WeatherState {
  phase: WeatherPhase;
  label: string;
  /** 0 = dry, 1 = full passing tropical rain shower */
  rainIntensity: number;
  /** 0 = overcast/hidden, 1 = vivid diagonal sun rays over the river */
  sunRayStrength: number;
  /** 0 = clear sky, 1 = heavy tropical cloud cover */
  cloudCover: number;
  /** Fog pull-in factor [0..1] for soft misty tropical rain */
  mistFactor: number;
  /** Wind strength [0..1] affecting rain slant and cloud drift */
  windStrength: number;
}

const CYCLE_MINUTES = 180; // 3 in-game hours (~3 real minutes) per weather wave

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp01(t);
}

export function isWeatherPhase(value: string | null | undefined): value is WeatherPhase {
  return value === 'sunny' || value === 'breezy' || value === 'shower' || value === 'sunbreak';
}

export function getForcedWeatherState(phase: WeatherPhase): WeatherState {
  if (phase === 'shower') {
    return {
      phase: 'shower',
      label: 'Rain',
      rainIntensity: 0.9,
      sunRayStrength: 0.1,
      cloudCover: 0.92,
      mistFactor: 0.85,
      windStrength: 0.82,
    };
  }
  if (phase === 'breezy') {
    return {
      phase: 'breezy',
      label: 'Clouds',
      rainIntensity: 0.0,
      sunRayStrength: 0.32,
      cloudCover: 0.62,
      mistFactor: 0.22,
      windStrength: 0.48,
    };
  }
  if (phase === 'sunbreak') {
    return {
      phase: 'sunbreak',
      label: 'Sunbreak',
      rainIntensity: 0.18,
      sunRayStrength: 0.96,
      cloudCover: 0.46,
      mistFactor: 0.4,
      windStrength: 0.36,
    };
  }
  return {
    phase: 'sunny',
    label: 'Sunny',
    rainIntensity: 0.0,
    sunRayStrength: 0.84,
    cloudCover: 0.2,
    mistFactor: 0.0,
    windStrength: 0.24,
  };
}

/**
 * Deterministic tropical weather cycle over the river market:
 *   0..72m   : Sunny morning/daylight with gentle sun rays
 *   72..102m : Breezy clouds gathering over the river
 *   102..144m: Passing tropical rain shower with mist & ripples
 *   144..180m: Sunbreak (hujan panas) clearing with vivid golden rays
 */
export function getWeatherState(
  day: number,
  minuteOfDay: number,
  override?: WeatherPhase | null
): WeatherState {
  if (override) {
    return getForcedWeatherState(override);
  }

  const normalizedMinute = ((minuteOfDay % 1440) + 1440) % 1440;
  // Nighttime stays calm with occasional soft breeze rather than bright sun rays
  const isNight = normalizedMinute < 315 || normalizedMinute >= 1140;

  // Day-offset shifts each morning slightly while keeping Day 1 06:00 crisp & sunny
  const dayOffset = ((Math.max(1, day) - 1) * 55) % CYCLE_MINUTES;
  const pos = (normalizedMinute + dayOffset) % CYCLE_MINUTES;

  let phase: WeatherPhase = 'sunny';
  let label = 'Sunny';
  let rainIntensity = 0;
  let sunRayStrength = 0.84;
  let cloudCover = 0.2;
  let mistFactor = 0;
  let windStrength = 0.24;

  if (pos < 72) {
    phase = 'sunny';
    label = isNight ? 'Clear' : 'Sunny';
    const edgeOut = smoothstep(56, 72, pos);
    rainIntensity = 0;
    cloudCover = lerp(0.18, 0.34, edgeOut);
    sunRayStrength = isNight ? 0 : lerp(0.86, 0.65, edgeOut);
    mistFactor = lerp(0, 0.08, edgeOut);
    windStrength = lerp(0.22, 0.36, edgeOut);
  } else if (pos < 102) {
    phase = 'breezy';
    label = 'Clouds';
    const t = smoothstep(72, 102, pos);
    rainIntensity = lerp(0, 0.35, smoothstep(90, 102, pos));
    cloudCover = lerp(0.34, 0.86, t);
    sunRayStrength = isNight ? 0 : lerp(0.65, 0.14, t);
    mistFactor = lerp(0.08, 0.45, t);
    windStrength = lerp(0.36, 0.72, t);
  } else if (pos < 144) {
    phase = 'shower';
    label = 'Rain';
    const rise = smoothstep(102, 114, pos);
    const fall = 1 - smoothstep(130, 144, pos);
    rainIntensity = clamp01(0.35 + 0.6 * rise) * lerp(0.35, 1.0, fall);
    cloudCover = lerp(0.86, 0.94, Math.sin(((pos - 102) / 42) * Math.PI));
    sunRayStrength = isNight ? 0 : lerp(0.14, 0.08, rise);
    mistFactor = lerp(0.45, 0.85, rise) * lerp(0.55, 1.0, fall);
    windStrength = lerp(0.65, 0.86, rise);
  } else {
    phase = 'sunbreak';
    label = isNight ? 'Clearing' : 'Sunbreak';
    const t = smoothstep(144, 180, pos);
    rainIntensity = lerp(0.32, 0, smoothstep(144, 158, pos));
    cloudCover = lerp(0.76, 0.18, t);
    // Dramatic golden clearing shaft peak right as clouds part after rain
    const burst = Math.sin(clamp01((pos - 144) / 36) * Math.PI);
    sunRayStrength = isNight ? 0 : clamp01(lerp(0.48, 0.84, t) + burst * 0.24);
    mistFactor = lerp(0.5, 0, t);
    windStrength = lerp(0.55, 0.22, t);
  }

  return {
    phase,
    label,
    rainIntensity,
    sunRayStrength,
    cloudCover,
    mistFactor,
    windStrength,
  };
}
