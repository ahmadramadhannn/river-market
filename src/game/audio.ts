import { computeAmbienceMix, type AmbienceInput, type AmbienceMix } from '../../shared/audioMix';

let audioCtx: AudioContext | null = null;
let muted = false;

interface AmbienceGraph {
  masterGain: GainNode;
  riverGain: GainNode;
  riverRippleFilter: BiquadFilterNode;
  breezeGain: GainNode;
  rainGain: GainNode;
  birdBus: GainNode;
  cricketGain: GainNode;
  echoSend: GainNode;
  sources: Array<AudioBufferSourceNode | OscillatorNode>;
  nodes: AudioNode[];
  birdTimer: number | null;
  lapTimer: number | null;
  cricketTimer: number | null;
}

let ambience: AmbienceGraph | null = null;
let lastAmbienceInput: Omit<AmbienceInput, 'muted'> = {
  playerZ: 6.2,
  minuteOfDay: 480,
  mode: 'playing',
  paused: false,
  rainIntensity: 0,
};
let currentMix: AmbienceMix = computeAmbienceMix({ ...lastAmbienceInput, muted });

function ensureContext(allowCreate: boolean): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx && allowCreate) {
    const AudioCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return null;
    try {
      audioCtx = new AudioCtor();
    } catch {
      return null;
    }
  }
  if (!audioCtx) return null;
  if (!muted && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function getCtx(): AudioContext | null {
  if (muted) return null;
  return ensureContext(true);
}

/**
 * Generates a seamless pink/brown-tinted stereo noise buffer using a short crossfade tail
 * so river flow and canopy breeze loop endlessly with zero seam clicks.
 */
function createSeamlessNoiseBuffer(
  ctx: AudioContext,
  durationSec: number,
  warmth: 'brown' | 'pink'
): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const len = Math.floor(sampleRate * durationSec);
  const fadeSamples = Math.floor(sampleRate * 0.6);
  const buffer = ctx.createBuffer(2, len, sampleRate);

  for (let ch = 0; ch < 2; ch++) {
    const raw = new Float32Array(len + fadeSamples);
    let lastOut = 0;
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < raw.length; i++) {
      const white = Math.random() * 2 - 1;
      if (warmth === 'brown') {
        lastOut = (lastOut + 0.025 * white) / 1.025;
        raw[i] = lastOut * 3.1;
      } else {
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.95 * b2 + white * 0.048;
        raw[i] = (b0 + b1 + b2 + white * 0.015) * 1.45;
      }
    }
    const out = buffer.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      if (i < fadeSamples) {
        const t = i / fadeSamples;
        const wIn = Math.sin(t * Math.PI * 0.5);
        const wOut = Math.cos(t * Math.PI * 0.5);
        out[i] = raw[i] * wIn + raw[len + i] * wOut;
      } else {
        out[i] = raw[i];
      }
    }
  }
  return buffer;
}

function createStereoPanner(ctx: AudioContext, pan: number): AudioNode | null {
  if (typeof ctx.createStereoPanner !== 'function') return null;
  const panner = ctx.createStereoPanner();
  panner.pan.value = Math.max(-0.85, Math.min(0.85, pan));
  return panner;
}

function connectWithOptionalPan(
  ctx: AudioContext,
  from: AudioNode,
  to: AudioNode,
  pan: number
): void {
  const panner = createStereoPanner(ctx, pan);
  if (panner) {
    from.connect(panner);
    panner.connect(to);
  } else {
    from.connect(to);
  }
}

function scheduleNextBird(graph: AmbienceGraph): void {
  if (ambience !== graph || typeof window === 'undefined') return;
  const span = Math.max(400, currentMix.birdMaxIntervalMs - currentMix.birdMinIntervalMs);
  const delay = currentMix.birdMinIntervalMs + Math.random() * span;
  graph.birdTimer = window.setTimeout(() => {
    if (ambience !== graph) return;
    if (!muted && currentMix.birdGain > 0.05 && audioCtx && audioCtx.state === 'running') {
      playTropicalBirdMotif(audioCtx, graph.birdBus, graph.echoSend, currentMix.birdGain);
    }
    scheduleNextBird(graph);
  }, delay);
}

/**
 * Plays one of 4 gentle Indonesian riverside tropical bird calls:
 * 0: Kutilang/bulbul cheerful rising two-note whistle
 * 1: Tekukur/spotted dove warm soft coo
 * 2: Sunbird delicate high fluttering chirps
 * 3: Kingfisher airy distant two-tone river call
 */
function playTropicalBirdMotif(
  ctx: AudioContext,
  bus: GainNode,
  echoSend: GainNode,
  dayGain: number
): void {
  const now = ctx.currentTime + 0.02;
  const pan = (Math.random() * 2 - 1) * 0.78;
  const species = Math.floor(Math.random() * 4);
  const motifOut = ctx.createGain();
  motifOut.gain.value = 1;
  connectWithOptionalPan(ctx, motifOut, bus, pan);
  // Subtle valley echo for spacious river atmosphere
  const send = ctx.createGain();
  send.gain.value = 0.28;
  motifOut.connect(send);
  send.connect(echoSend);

  const playNote = (
    offset: number,
    dur: number,
    startHz: number,
    endHz: number,
    peak: number,
    type: OscillatorType = 'sine',
    midHz?: number
  ) => {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    const t0 = now + offset;
    osc.frequency.setValueAtTime(startHz, t0);
    if (midHz !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(midHz, t0 + dur * 0.45);
      osc.frequency.exponentialRampToValueAtTime(endHz, t0 + dur);
    } else {
      osc.frequency.exponentialRampToValueAtTime(endHz, t0 + dur);
    }
    const vol = Math.max(0.0002, peak * dayGain);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + Math.min(0.04, dur * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(motifOut);
    osc.start(t0);
    osc.stop(t0 + dur + 0.04);
  };

  if (species === 0) {
    // Kutilang cheerful 2-3 note whistle
    const base = 1650 + Math.random() * 240;
    playNote(0, 0.16, base, base * 1.24, 0.022, 'sine');
    playNote(0.22, 0.19, base * 1.12, base * 1.38, 0.024, 'sine', base * 1.44);
    if (Math.random() > 0.4) {
      playNote(0.48, 0.15, base * 1.25, base * 0.96, 0.017, 'sine');
    }
  } else if (species === 1) {
    // Tekukur warm riverside dove coo
    const base = 470 + Math.random() * 70;
    playNote(0, 0.36, base * 0.94, base * 1.06, 0.026, 'sine', base * 1.12);
    playNote(0.44, 0.46, base * 1.03, base * 0.89, 0.028, 'sine', base * 1.08);
    playNote(1.0, 0.32, base * 0.98, base * 0.85, 0.02, 'sine');
  } else if (species === 2) {
    // Sunbird gentle high flutter
    const count = 3 + Math.floor(Math.random() * 3);
    const startFreq = 2200 + Math.random() * 320;
    for (let i = 0; i < count; i++) {
      const f = startFreq + i * 95 + (Math.random() - 0.5) * 90;
      playNote(i * 0.11, 0.085, f * 0.9, f * 1.14, 0.011, 'sine');
    }
  } else {
    // Distant kingfisher river call
    const base = 1220 + Math.random() * 180;
    playNote(0, 0.28, base, base * 0.84, 0.018, 'triangle');
    playNote(0.38, 0.34, base * 0.96, base * 0.78, 0.015, 'triangle');
  }
}

function scheduleNextHullLap(graph: AmbienceGraph): void {
  if (ambience !== graph || typeof window === 'undefined') return;
  const delay = 3200 + Math.random() * 4400;
  graph.lapTimer = window.setTimeout(() => {
    if (ambience !== graph) return;
    if (!muted && currentMix.riverGain > 0.05 && audioCtx && audioCtx.state === 'running') {
      playSoftHullLap(audioCtx, graph.riverGain);
    }
    scheduleNextHullLap(graph);
  }, delay);
}

function playSoftHullLap(ctx: AudioContext, riverBus: GainNode): void {
  const now = ctx.currentTime + 0.01;
  const osc = ctx.createOscillator();
  const filter = ctx.createBiquadFilter();
  const g = ctx.createGain();
  osc.type = 'sine';
  const start = 160 + Math.random() * 70;
  osc.frequency.setValueAtTime(start, now);
  osc.frequency.exponentialRampToValueAtTime(start * 1.9, now + 0.11);
  osc.frequency.exponentialRampToValueAtTime(start * 0.8, now + 0.32);

  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(480, now);

  g.gain.setValueAtTime(0.0001, now);
  g.gain.exponentialRampToValueAtTime(0.085, now + 0.05);
  g.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);

  osc.connect(filter);
  filter.connect(g);
  connectWithOptionalPan(ctx, g, riverBus, (Math.random() * 2 - 1) * 0.55);
  osc.start(now);
  osc.stop(now + 0.42);
}

function scheduleNextCricketPulse(graph: AmbienceGraph): void {
  if (ambience !== graph || typeof window === 'undefined') return;
  const delay = 900 + Math.random() * 1400;
  graph.cricketTimer = window.setTimeout(() => {
    if (ambience !== graph) return;
    if (!muted && currentMix.cricketGain > 0.003 && audioCtx && audioCtx.state === 'running') {
      const ctx = audioCtx;
      const now = ctx.currentTime + 0.01;
      const base = 3650 + Math.random() * 420;
      const chirps = 2 + Math.floor(Math.random() * 2);
      const pan = (Math.random() * 2 - 1) * 0.82;
      for (let i = 0; i < chirps; i++) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        const t0 = now + i * 0.095;
        osc.frequency.setValueAtTime(base, t0);
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(0.28, t0 + 0.018);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.068);
        osc.connect(g);
        connectWithOptionalPan(ctx, g, graph.cricketGain, pan);
        osc.start(t0);
        osc.stop(t0 + 0.08);
      }
    }
    scheduleNextCricketPulse(graph);
  }, delay);
}

function applyAmbienceTargets(graph: AmbienceGraph, ctx: AudioContext, mix: AmbienceMix): void {
  const now = ctx.currentTime;
  graph.masterGain.gain.setTargetAtTime(mix.masterGain, now, 0.28);
  graph.riverGain.gain.setTargetAtTime(mix.riverGain, now, 0.45);
  graph.riverRippleFilter.frequency.setTargetAtTime(mix.riverCutoffHz, now, 0.45);
  graph.breezeGain.gain.setTargetAtTime(mix.breezeGain, now, 0.55);
  graph.rainGain.gain.setTargetAtTime(mix.rainGain, now, 0.65);
  graph.cricketGain.gain.setTargetAtTime(mix.cricketGain, now, 0.8);
}

export function startAmbience(): void {
  if (typeof window === 'undefined') return;
  const ctx = ensureContext(true);
  if (!ctx) return;

  currentMix = computeAmbienceMix({ ...lastAmbienceInput, muted });
  if (ambience) {
    applyAmbienceTargets(ambience, ctx, currentMix);
    return;
  }

  const masterGain = ctx.createGain();
  masterGain.gain.value = 0.0001;
  masterGain.connect(ctx.destination);

  const riverGain = ctx.createGain();
  riverGain.gain.value = currentMix.riverGain;
  riverGain.connect(masterGain);

  const breezeGain = ctx.createGain();
  breezeGain.gain.value = currentMix.breezeGain;
  breezeGain.connect(masterGain);

  const rainGain = ctx.createGain();
  rainGain.gain.value = currentMix.rainGain;
  rainGain.connect(masterGain);

  const birdBus = ctx.createGain();
  birdBus.gain.value = 1.0;
  birdBus.connect(masterGain);

  const cricketGain = ctx.createGain();
  cricketGain.gain.value = currentMix.cricketGain;
  cricketGain.connect(masterGain);

  // Airy river-valley stereo echo for birds
  const echoSend = ctx.createGain();
  const echoDelay = ctx.createDelay(1.0);
  echoDelay.delayTime.value = 0.29;
  const echoFilter = ctx.createBiquadFilter();
  echoFilter.type = 'lowpass';
  echoFilter.frequency.value = 1900;
  const echoFeedback = ctx.createGain();
  echoFeedback.gain.value = 0.34;
  echoSend.connect(echoDelay);
  echoDelay.connect(echoFilter);
  echoFilter.connect(echoFeedback);
  echoFeedback.connect(echoDelay);
  echoFilter.connect(birdBus);

  // Layer 1a: Warm deep moving river current (brown noise through lowpass)
  const brownBuf = createSeamlessNoiseBuffer(ctx, 6.0, 'brown');
  const riverLowSrc = ctx.createBufferSource();
  riverLowSrc.buffer = brownBuf;
  riverLowSrc.loop = true;
  const riverLowFilter = ctx.createBiquadFilter();
  riverLowFilter.type = 'lowpass';
  riverLowFilter.frequency.value = 250;
  riverLowFilter.Q.value = 0.7;
  const riverLowTrim = ctx.createGain();
  riverLowTrim.gain.value = 0.85;
  riverLowSrc.connect(riverLowFilter);
  riverLowFilter.connect(riverLowTrim);
  riverLowTrim.connect(riverGain);

  // Layer 1b: Gentle undulating water surface ripple (pink noise + slow dual LFO sway)
  const pinkBuf = createSeamlessNoiseBuffer(ctx, 6.0, 'pink');
  const riverRippleSrc = ctx.createBufferSource();
  riverRippleSrc.buffer = pinkBuf;
  riverRippleSrc.loop = true;
  const riverRippleFilter = ctx.createBiquadFilter();
  riverRippleFilter.type = 'bandpass';
  riverRippleFilter.frequency.value = currentMix.riverCutoffHz;
  riverRippleFilter.Q.value = 0.85;
  const riverRippleAmp = ctx.createGain();
  riverRippleAmp.gain.value = 0.52;

  const lfoWave = ctx.createOscillator();
  lfoWave.type = 'sine';
  lfoWave.frequency.value = 0.11;
  const lfoWaveAmt = ctx.createGain();
  lfoWaveAmt.gain.value = 0.18;
  lfoWave.connect(lfoWaveAmt);
  lfoWaveAmt.connect(riverRippleAmp.gain);

  const lfoFreq = ctx.createOscillator();
  lfoFreq.type = 'sine';
  lfoFreq.frequency.value = 0.075;
  const lfoFreqAmt = ctx.createGain();
  lfoFreqAmt.gain.value = 180;
  lfoFreq.connect(lfoFreqAmt);
  lfoFreqAmt.connect(riverRippleFilter.frequency);

  riverRippleSrc.connect(riverRippleFilter);
  riverRippleFilter.connect(riverRippleAmp);
  riverRippleAmp.connect(riverGain);

  // Layer 2: Soft riverbank palm breeze
  const breezeSrc = ctx.createBufferSource();
  breezeSrc.buffer = pinkBuf;
  breezeSrc.loop = true;
  const breezeFilter = ctx.createBiquadFilter();
  breezeFilter.type = 'bandpass';
  breezeFilter.frequency.value = 1150;
  breezeFilter.Q.value = 0.55;
  const breezeAmp = ctx.createGain();
  breezeAmp.gain.value = 0.8;
  const breezeLfo = ctx.createOscillator();
  breezeLfo.type = 'sine';
  breezeLfo.frequency.value = 0.055;
  const breezeLfoAmt = ctx.createGain();
  breezeLfoAmt.gain.value = 0.32;
  breezeLfo.connect(breezeLfoAmt);
  breezeLfoAmt.connect(breezeAmp.gain);
  breezeSrc.connect(breezeFilter);
  breezeFilter.connect(breezeAmp);
  breezeAmp.connect(breezeGain);

  // Layer 2b: Warm tropical rain patter on river & corrugated roof (high-mid shimmer + gentle body)
  const rainSrc = ctx.createBufferSource();
  rainSrc.buffer = pinkBuf;
  rainSrc.loop = true;
  const rainHighFilter = ctx.createBiquadFilter();
  rainHighFilter.type = 'bandpass';
  rainHighFilter.frequency.value = 1850;
  rainHighFilter.Q.value = 0.45;
  const rainBodyFilter = ctx.createBiquadFilter();
  rainBodyFilter.type = 'lowpass';
  rainBodyFilter.frequency.value = 3400;
  const rainAmp = ctx.createGain();
  rainAmp.gain.value = 0.95;
  rainSrc.connect(rainHighFilter);
  rainHighFilter.connect(rainBodyFilter);
  rainBodyFilter.connect(rainAmp);
  rainAmp.connect(rainGain);

  const sources: Array<AudioBufferSourceNode | OscillatorNode> = [
    riverLowSrc,
    riverRippleSrc,
    breezeSrc,
    rainSrc,
    lfoWave,
    lfoFreq,
    breezeLfo,
  ];
  const nodes: AudioNode[] = [
    masterGain,
    riverGain,
    breezeGain,
    rainGain,
    birdBus,
    cricketGain,
    echoSend,
    echoDelay,
    echoFilter,
    echoFeedback,
    riverLowFilter,
    riverLowTrim,
    riverRippleFilter,
    riverRippleAmp,
    lfoWaveAmt,
    lfoFreqAmt,
    breezeFilter,
    breezeAmp,
    breezeLfoAmt,
    rainHighFilter,
    rainBodyFilter,
    rainAmp,
  ];

  riverLowSrc.start(0);
  riverRippleSrc.start(1.3);
  breezeSrc.start(2.7);
  rainSrc.start(0.9);
  lfoWave.start(0);
  lfoFreq.start(0);
  breezeLfo.start(0);

  ambience = {
    masterGain,
    riverGain,
    riverRippleFilter,
    breezeGain,
    rainGain,
    birdBus,
    cricketGain,
    echoSend,
    sources,
    nodes,
    birdTimer: null,
    lapTimer: null,
    cricketTimer: null,
  };

  applyAmbienceTargets(ambience, ctx, currentMix);

  // Trigger a gentle welcoming bird call shortly after starting if it's daytime
  if (!muted && currentMix.birdGain > 0.25) {
    const active = ambience;
    window.setTimeout(() => {
      if (ambience === active && !muted && audioCtx && audioCtx.state === 'running' && currentMix.birdGain > 0.2) {
        playTropicalBirdMotif(audioCtx, active.birdBus, active.echoSend, currentMix.birdGain);
      }
    }, 850);
  }

  scheduleNextBird(ambience);
  scheduleNextHullLap(ambience);
  scheduleNextCricketPulse(ambience);
}

export function updateAmbience(input: Omit<AmbienceInput, 'muted'>): void {
  lastAmbienceInput = input;
  currentMix = computeAmbienceMix({ ...input, muted });
  if (ambience && audioCtx) {
    applyAmbienceTargets(ambience, audioCtx, currentMix);
  }
}

export function unlockAudio(): void {
  if (muted) return;
  startAmbience();
}

export function stopAmbience(): void {
  const graph = ambience;
  if (!graph) return;
  ambience = null;
  if (graph.birdTimer !== null) window.clearTimeout(graph.birdTimer);
  if (graph.lapTimer !== null) window.clearTimeout(graph.lapTimer);
  if (graph.cricketTimer !== null) window.clearTimeout(graph.cricketTimer);
  for (const src of graph.sources) {
    try {
      src.stop();
    } catch {
      // Ignore already-stopped nodes
    }
    try {
      src.disconnect();
    } catch {
      // Ignore disconnect errors
    }
  }
  for (const n of graph.nodes) {
    try {
      n.disconnect();
    } catch {
      // Ignore disconnect errors
    }
  }
}

export function setAudioMuted(next: boolean): void {
  muted = next;
  currentMix = computeAmbienceMix({ ...lastAmbienceInput, muted });
  if (muted) {
    if (ambience && audioCtx) {
      applyAmbienceTargets(ambience, audioCtx, currentMix);
    }
  } else {
    startAmbience();
  }
}

export function isAudioMuted(): boolean {
  return muted;
}

export function playCoinChime(): void {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;
  const notes = [880, 1174.66];
  notes.forEach((freq, idx) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now + idx * 0.06);
    gain.gain.setValueAtTime(0.0001, now + idx * 0.06);
    gain.gain.exponentialRampToValueAtTime(0.06, now + idx * 0.06 + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.06 + 0.28);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + idx * 0.06);
    osc.stop(now + idx * 0.06 + 0.3);
  });
}

export function playWoodClick(): void {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(320 + Math.random() * 40, now);
  osc.frequency.exponentialRampToValueAtTime(140, now + 0.055);
  gain.gain.setValueAtTime(0.05, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.065);
}

export function playWaterSplash(): void {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(220, now);
  osc.frequency.exponentialRampToValueAtTime(520, now + 0.09);
  gain.gain.setValueAtTime(0.025, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.15);
}

export function playBoatHornAndEngine(durationSec = 1.8): void {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;
  const clampedDur = Math.max(0.9, Math.min(3.0, durationSec));

  // Friendly two-note brass riverboat whistle/horn
  const hornFreqs = [293.66, 369.99];
  hornFreqs.forEach((freq, idx) => {
    const t0 = now + idx * 0.24;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t0);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(920, t0);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(0.045, t0 + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.36);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + 0.38);
  });

  // Soft wooden barge outboard motor rumble synced to crossing duration
  const motor = ctx.createOscillator();
  const motorFilter = ctx.createBiquadFilter();
  const motorGain = ctx.createGain();
  motor.type = 'sawtooth';
  motor.frequency.setValueAtTime(54, now);
  motor.frequency.linearRampToValueAtTime(72, now + clampedDur * 0.35);
  motor.frequency.linearRampToValueAtTime(46, now + clampedDur);
  motorFilter.type = 'lowpass';
  motorFilter.frequency.setValueAtTime(175, now);
  motorGain.gain.setValueAtTime(0.0001, now);
  motorGain.gain.exponentialRampToValueAtTime(0.036, now + 0.2);
  motorGain.gain.exponentialRampToValueAtTime(0.0001, now + clampedDur);
  motor.connect(motorFilter);
  motorFilter.connect(motorGain);
  motorGain.connect(ctx.destination);
  motor.start(now);
  motor.stop(now + clampedDur + 0.05);
}

export function playShopBell(): void {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;
  const partials = [1046.5, 2093, 3136];
  partials.forEach((freq, i) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    const amp = i === 0 ? 0.05 : i === 1 ? 0.025 : 0.012;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(amp, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.55 - i * 0.12);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.6);
  });
}

export function playRegisterBeep(): void {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(1560, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.04, now + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.13);
}

export function playPromoChime(): void {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;
  const notes = [659.25, 830.61, 987.77, 1318.51];
  notes.forEach((freq, idx) => {
    const t0 = now + idx * 0.065;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t0);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(0.048, t0 + 0.016);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.36);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + 0.4);
  });
}

export function playUpgradeFanfare(): void {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;
  const chord = [523.25, 659.25, 783.99, 1046.5];
  chord.forEach((freq, idx) => {
    const t0 = now + idx * 0.055;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t0);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(0.05, t0 + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.62);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + 0.66);
  });
}

