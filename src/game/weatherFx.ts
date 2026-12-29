import * as THREE from 'three';
import { getRainRippleCount, getRainStreakCount } from '../../shared/lod';
import { dampValue } from '../../shared/math';
import type { WeatherState } from '../../shared/weather';

export interface WeatherFx {
  group: THREE.Group;
  update: (
    dt: number,
    elapsed: number,
    weather: WeatherState,
    sunPos: THREE.Vector3,
    anchorX: number,
    anchorZ: number,
    sunWarmth: number
  ) => void;
  dispose: () => void;
}

const RAIN_COUNT = 540;
const RAIN_WIDTH = 34;
const RAIN_HEIGHT = 17;
const RAIN_DEPTH = 34;
const RIPPLE_COUNT = 26;
const CLOUD_COUNT = 12;
const PUFFS_PER_CLOUD = 4;

const CLOUD_PUFFS: ReadonlyArray<[number, number, number, number, number, number]> = [
  [0, 0, 0, 7.5, 2.2, 5.2],
  [-4.2, -0.4, 0.8, 5.2, 1.7, 4.1],
  [4.4, -0.5, -0.6, 5.6, 1.6, 4.2],
  [-1.4, 1.15, -0.4, 4.2, 1.4, 3.4],
];

function createSunRayTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 256);

  // Soft vertical shaft tapering from bright canopy break at top into misty river air below
  const vGrad = ctx.createLinearGradient(0, 0, 0, 256);
  vGrad.addColorStop(0.0, 'rgba(255, 245, 210, 0.0)');
  vGrad.addColorStop(0.14, 'rgba(255, 243, 200, 0.65)');
  vGrad.addColorStop(0.55, 'rgba(255, 232, 175, 0.36)');
  vGrad.addColorStop(0.88, 'rgba(255, 224, 160, 0.10)');
  vGrad.addColorStop(1.0, 'rgba(255, 224, 160, 0.0)');
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, 128, 256);

  // Multiply soft horizontal bell-curve mask so sides feather invisibly
  ctx.globalCompositeOperation = 'destination-in';
  const hGrad = ctx.createLinearGradient(0, 0, 128, 0);
  hGrad.addColorStop(0.0, 'rgba(0,0,0,0)');
  hGrad.addColorStop(0.28, 'rgba(0,0,0,0.85)');
  hGrad.addColorStop(0.5, 'rgba(0,0,0,1.0)');
  hGrad.addColorStop(0.72, 'rgba(0,0,0,0.85)');
  hGrad.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = hGrad;
  ctx.fillRect(0, 0, 128, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Lightweight, instanced tropical weather visuals:
 * - 1 InstancedMesh for all 48 drifting cumulus cloud puffs (replaces 48 draw calls)
 * - Diagonal additive sun ray shafts angled along the live sun position
 * - Dynamic draw-range wind-slanted rain streaks scaled by rain intensity
 * - 1 InstancedMesh with per-instance alpha for all raindrop ripple rings (replaces 26 draw calls)
 */
export function createWeatherFx(waterY = -0.35): WeatherFx {
  const group = new THREE.Group();
  group.name = 'tropical_weather_fx';

  const disposables: Array<{ dispose: () => void }> = [];

  // ── 1. Instanced drifting tropical cumulus clouds (1 draw call for all puffs) ──
  const cloudMat = new THREE.MeshBasicMaterial({
    color: 0xfffaf0,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });
  const puffGeo = new THREE.BoxGeometry(1, 1, 1);
  disposables.push(cloudMat, puffGeo);

  const cloudMesh = new THREE.InstancedMesh(puffGeo, cloudMat, CLOUD_COUNT * PUFFS_PER_CLOUD);
  cloudMesh.name = 'instanced_clouds';
  cloudMesh.frustumCulled = false;
  cloudMesh.userData.skipReflection = true;
  group.add(cloudMesh);

  interface CloudItem {
    x: number;
    z: number;
    baseY: number;
    baseScale: number;
    curVis: number;
    speed: number;
    minCoverage: number;
  }
  const clouds: CloudItem[] = [];
  for (let i = 0; i < CLOUD_COUNT; i++) {
    clouds.push({
      x: -52 + (i / CLOUD_COUNT) * 104 + Math.sin(i * 4.1) * 5,
      z: -20 + ((i * 11) % 52),
      baseY: 19.5 + (i % 3) * 2.6,
      baseScale: 0.88 + (i % 4) * 0.16,
      curVis: 0.6,
      speed: 0.75 + (i % 4) * 0.25,
      minCoverage: i < 4 ? 0.0 : (i - 3) * 0.09,
    });
  }

  // ── 2. Volumetric diagonal sun rays (crepuscular shafts over the minimarket & river) ──
  const rayTex = createSunRayTexture();
  disposables.push(rayTex);
  const rayGroup = new THREE.Group();
  rayGroup.name = 'sun_rays';
  rayGroup.userData.skipReflection = true;
  group.add(rayGroup);

  interface SunRayItem {
    pivot: THREE.Group;
    mat: THREE.MeshBasicMaterial;
    phase: number;
    baseWidth: number;
    baseOpacity: number;
  }
  const raySpecs: Array<[number, number, number, number, number]> = [
    [-8.5, 4.2, 5.4, 0.25, 0.2],
    [-3.0, 6.2, 7.0, 0.32, 1.3],
    [1.8, 5.4, 6.0, 0.28, 2.4],
    [6.6, 8.8, 6.6, 0.26, 3.6],
    [12.5, 4.6, 5.6, 0.22, 4.7],
    [-1.2, 11.4, 7.4, 0.28, 5.4],
    [-12.0, 9.2, 5.2, 0.22, 2.9],
  ];
  const rayGeo = new THREE.PlaneGeometry(1, 24);
  disposables.push(rayGeo);

  const sunRays: SunRayItem[] = raySpecs.map(([rx, rz, width, baseOpacity, phase]) => {
    const pivot = new THREE.Group();
    pivot.position.set(rx, 9.2, rz);
    pivot.userData.skipReflection = true;
    const mat = new THREE.MeshBasicMaterial({
      map: rayTex,
      color: 0xffebb8,
      transparent: true,
      opacity: baseOpacity,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    disposables.push(mat);

    const pA = new THREE.Mesh(rayGeo, mat);
    pA.scale.set(width, 1, 1);
    pA.userData.skipReflection = true;
    const pB = new THREE.Mesh(rayGeo, mat);
    pB.scale.set(width * 0.85, 1, 1);
    pB.rotation.y = Math.PI * 0.45;
    pB.userData.skipReflection = true;
    pivot.add(pA, pB);
    rayGroup.add(pivot);
    return { pivot, mat, phase, baseWidth: width, baseOpacity };
  });

  // ── 3. Diagonal falling rain streaks (LineSegments with intensity-scaled drawRange) ──
  const rainOffsets = new Float32Array(RAIN_COUNT * 3);
  const rainSpeeds = new Float32Array(RAIN_COUNT);
  const rainPositions = new Float32Array(RAIN_COUNT * 6);
  for (let i = 0; i < RAIN_COUNT; i++) {
    rainOffsets[i * 3] = (Math.random() - 0.5) * RAIN_WIDTH;
    rainOffsets[i * 3 + 1] = Math.random() * RAIN_HEIGHT;
    rainOffsets[i * 3 + 2] = (Math.random() - 0.5) * RAIN_DEPTH;
    rainSpeeds[i] = 13.5 + Math.random() * 5.5;
  }
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPositions, 3));
  rainGeo.setDrawRange(0, 0);
  const rainMat = new THREE.LineBasicMaterial({
    color: 0xd8ecf5,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
  });
  disposables.push(rainGeo, rainMat);
  const rainLines = new THREE.LineSegments(rainGeo, rainMat);
  rainLines.name = 'tropical_rain_streaks';
  rainLines.frustumCulled = false;
  rainLines.userData.skipReflection = true;
  rainLines.visible = false;
  group.add(rainLines);

  // ── 4. Instanced expanding rain ripples (1 draw call for all 26 rings) ──
  const rippleGeo = new THREE.RingGeometry(0.14, 0.21, 12);
  rippleGeo.rotateX(-Math.PI / 2);
  const rippleAlphas = new Float32Array(RIPPLE_COUNT);
  const rippleAlphaAttr = new THREE.InstancedBufferAttribute(rippleAlphas, 1);
  rippleGeo.setAttribute('aAlpha', rippleAlphaAttr);

  const rippleMat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(0xe6f4fa) },
    },
    vertexShader: /* glsl */ `
      attribute float aAlpha;
      varying float vAlpha;
      void main() {
        vAlpha = aAlpha;
        vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vAlpha;
      void main() {
        if (vAlpha <= 0.01) discard;
        gl_FragColor = vec4(uColor, vAlpha);
      }
    `,
    transparent: true,
    depthWrite: false,
  });
  disposables.push(rippleGeo, rippleMat);

  const rippleMesh = new THREE.InstancedMesh(rippleGeo, rippleMat, RIPPLE_COUNT);
  rippleMesh.name = 'instanced_rain_ripples';
  rippleMesh.frustumCulled = false;
  rippleMesh.userData.skipReflection = true;
  rippleMesh.visible = false;
  rippleMesh.count = 0;
  group.add(rippleMesh);

  interface RippleState {
    x: number;
    z: number;
    age: number;
    life: number;
  }
  const ripples: RippleState[] = [];
  for (let i = 0; i < RIPPLE_COUNT; i++) {
    ripples.push({
      x: (Math.random() - 0.5) * 32,
      z: 1.6 + Math.random() * 17.5,
      age: Math.random() * 1.1,
      life: 0.8 + Math.random() * 0.45,
    });
  }

  const _up = new THREE.Vector3(0, 1, 0);
  const _sunDir = new THREE.Vector3();
  const _cloudLight = new THREE.Color('#fffdf8');
  const _cloudStorm = new THREE.Color('#748797');
  const _cloudColor = new THREE.Color();
  const _rayNoon = new THREE.Color('#fff0c8');
  const _rayGold = new THREE.Color('#ffcb82');
  const _rayColor = new THREE.Color();
  const _dummy = new THREE.Object3D();

  return {
    group,
    update: (dt, elapsed, weather, sunPos, anchorX, anchorZ, sunWarmth) => {
      // Clouds: drift smoothly downwind, pack visible cloud puffs into 1 InstancedMesh
      _cloudColor.lerpColors(_cloudLight, _cloudStorm, weather.rainIntensity * 0.85 + weather.cloudCover * 0.15);
      cloudMat.color.copy(_cloudColor);
      cloudMat.opacity = dampValue(cloudMat.opacity, 0.25 + weather.cloudCover * 0.58, 3.5, dt);

      let puffWriteIdx = 0;
      const windDrift = 0.65 + weather.windStrength * 1.55;
      for (let i = 0; i < clouds.length; i++) {
        const c = clouds[i];
        c.x += c.speed * windDrift * dt;
        if (c.x > 58) c.x = -58;
        const cy = c.baseY - weather.rainIntensity * 1.8 + Math.sin(elapsed * 0.25 + c.baseScale * 3) * 0.35;
        const targetVis = THREE.MathUtils.clamp((weather.cloudCover - c.minCoverage) / 0.28, 0, 1);
        c.curVis = dampValue(c.curVis, targetVis, 3.5, dt);
        if (c.curVis <= 0.04) continue;

        const cScale = c.baseScale * (0.65 + c.curVis * 0.55);
        for (let p = 0; p < PUFFS_PER_CLOUD; p++) {
          const [px, py, pz, sx, sy, sz] = CLOUD_PUFFS[p];
          _dummy.position.set(c.x + px * cScale, cy + py * cScale, c.z + pz * cScale);
          _dummy.rotation.set(0, 0, 0);
          _dummy.scale.set(sx * cScale, sy * cScale, sz * cScale);
          _dummy.updateMatrix();
          cloudMesh.setMatrixAt(puffWriteIdx++, _dummy.matrix);
        }
      }
      cloudMesh.count = puffWriteIdx;
      cloudMesh.visible = puffWriteIdx > 0;
      if (puffWriteIdx > 0) {
        cloudMesh.instanceMatrix.needsUpdate = true;
      }

      // Sun rays: tilt shafts along live sun vector & pulse softly across the market
      rayGroup.visible = weather.sunRayStrength > 0.025;
      if (rayGroup.visible) {
        _sunDir.copy(sunPos).normalize();
        _rayColor.lerpColors(_rayGold, _rayNoon, THREE.MathUtils.clamp(sunWarmth, 0, 1));
        for (const r of sunRays) {
          r.pivot.quaternion.setFromUnitVectors(_up, _sunDir);
          r.pivot.rotation.z += Math.sin(elapsed * 0.22 + r.phase) * 0.025;
          const shimmer = 0.72 + Math.sin(elapsed * 0.55 + r.phase) * 0.28;
          r.mat.color.copy(_rayColor);
          r.mat.opacity = dampValue(r.mat.opacity, r.baseOpacity * weather.sunRayStrength * shimmer, 4.5, dt);
        }
      }

      // Rain streaks: scale active drawn segments dynamically by rain intensity
      const activeRainCount = getRainStreakCount(RAIN_COUNT, weather.rainIntensity);
      rainLines.visible = activeRainCount > 0;
      rainGeo.setDrawRange(0, activeRainCount * 2);
      if (activeRainCount > 0) {
        rainMat.opacity = dampValue(rainMat.opacity, Math.min(0.68, 0.12 + weather.rainIntensity * 0.54), 4.0, dt);
        const slantX = -(0.28 + weather.windStrength * 0.34);
        const slantZ = 0.1 + weather.windStrength * 0.12;
        const streakLen = 0.8 + weather.rainIntensity * 0.72;
        const posAttr = rainGeo.getAttribute('position') as THREE.BufferAttribute;
        const arr = posAttr.array as Float32Array;
        for (let i = 0; i < activeRainCount; i++) {
          const i3 = i * 3;
          let y = rainOffsets[i3 + 1] - rainSpeeds[i] * dt;
          let x = rainOffsets[i3] + slantX * rainSpeeds[i] * 0.35 * dt;
          let z = rainOffsets[i3 + 2] + slantZ * rainSpeeds[i] * 0.35 * dt;
          if (y < 0) y += RAIN_HEIGHT;
          if (x < -RAIN_WIDTH * 0.5) x += RAIN_WIDTH;
          if (x > RAIN_WIDTH * 0.5) x -= RAIN_WIDTH;
          if (z < -RAIN_DEPTH * 0.5) z += RAIN_DEPTH;
          if (z > RAIN_DEPTH * 0.5) z -= RAIN_DEPTH;
          rainOffsets[i3] = x;
          rainOffsets[i3 + 1] = y;
          rainOffsets[i3 + 2] = z;

          const wx = anchorX + x;
          const wy = waterY + y;
          const wz = anchorZ + z;
          const i6 = i * 6;
          arr[i6] = wx;
          arr[i6 + 1] = wy;
          arr[i6 + 2] = wz;
          arr[i6 + 3] = wx + slantX * streakLen;
          arr[i6 + 4] = wy - streakLen;
          arr[i6 + 5] = wz + slantZ * streakLen;
        }
        posAttr.needsUpdate = true;
      }

      // Instanced raindrop ripples scaled dynamically by rain intensity
      const activeRippleCount = getRainRippleCount(RIPPLE_COUNT, weather.rainIntensity);
      rippleMesh.count = activeRippleCount;
      rippleMesh.visible = activeRippleCount > 0;
      if (activeRippleCount > 0) {
        for (let i = 0; i < activeRippleCount; i++) {
          const rip = ripples[i];
          rip.age += dt * (0.75 + weather.rainIntensity * 0.7);
          if (rip.age >= rip.life) {
            rip.age = 0;
            rip.x = anchorX + (Math.random() - 0.5) * 28;
            rip.z = 1.6 + Math.random() * 17.5;
          }
          const t = rip.age / rip.life;
          const sc = 0.5 + t * 3.1;
          _dummy.position.set(rip.x, waterY + 0.025, rip.z);
          _dummy.rotation.set(0, 0, 0);
          _dummy.scale.set(sc, 1, sc);
          _dummy.updateMatrix();
          rippleMesh.setMatrixAt(i, _dummy.matrix);
          rippleAlphas[i] = (1 - t) * weather.rainIntensity * 0.5;
        }
        rippleMesh.instanceMatrix.needsUpdate = true;
        rippleAlphaAttr.needsUpdate = true;
      }
    },
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
