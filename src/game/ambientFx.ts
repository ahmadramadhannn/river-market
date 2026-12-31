import * as THREE from 'three';

export interface BoatWakeFx {
  mesh: THREE.Mesh;
  update: (elapsed: number, speedFactor: number, moveDir: number) => void;
  dispose: () => void;
}

/**
 * Lightweight 1-draw-call procedural boat wake & bow ripple shader attached beneath the barge.
 * Gently pulses while moored and blooms into a crisp foamy V-wake during river crossings.
 */
export function createBoatWake(waterY: number): BoatWakeFx {
  const geo = new THREE.PlaneGeometry(18, 22, 1, 1);
  geo.rotateX(-Math.PI / 2);

  const uniforms = {
    uTime: { value: 0 },
    uSpeed: { value: 0 },
    uDir: { value: 1 },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uSpeed;
      uniform float uDir;
      varying vec2 vUv;

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        // Scale into world-like barge proportions
        float x = p.x * 9.0;
        float z = p.y * 11.0 * uDir;

        // Soft ambient mooring ripple hugging hull footprint
        vec2 hull = max(vec2(abs(x) - 6.3, abs(z) - 3.0), 0.0);
        float dHull = length(hull);
        float idleWave = sin(dHull * 7.5 - uTime * 2.8) * 0.5 + 0.5;
        float idleMask = smoothstep(0.0, 0.2, dHull) * smoothstep(2.4, 0.15, dHull);
        float idleFoam = smoothstep(0.68, 0.96, idleWave) * idleMask * 0.24;

        // Moving V-wake trailing behind the stern (z < -2.4)
        float behind = max(0.0, -z - 2.3);
        float vWidth = 3.2 + behind * 0.52;
        float vEdge = abs(abs(x) - vWidth);
        float vWave = smoothstep(0.95, 0.0, vEdge) * smoothstep(0.0, 1.0, behind) * smoothstep(8.2, 1.5, behind);
        float propWash = smoothstep(2.4, 0.0, abs(x)) * smoothstep(0.0, 0.7, behind) * smoothstep(7.2, 0.6, behind);
        float streak = 0.6 + 0.4 * sin(behind * 3.8 - uTime * 11.0 + abs(x) * 1.6);

        // Bow curl directly ahead of the hull
        float bow = smoothstep(0.85, 0.0, abs(z - 3.25)) * smoothstep(6.2, 2.5, abs(x));
        float moveFoam = (vWave * 0.85 + propWash * 0.55 * streak + bow * 0.65) * uSpeed;

        float alpha = clamp(idleFoam + moveFoam * 0.72, 0.0, 0.68);
        if (alpha < 0.01) discard;
        vec3 col = mix(vec3(0.76, 0.91, 0.92), vec3(0.98, 0.99, 1.0), clamp(moveFoam * 1.2, 0.0, 1.0));
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'shop_boat_wake';
  mesh.position.set(0, waterY + 0.04, 0);
  mesh.renderOrder = 1;
  mesh.userData.skipReflection = true;

  return {
    mesh,
    update: (elapsed: number, speedFactor: number, moveDir: number) => {
      uniforms.uTime.value = elapsed;
      uniforms.uSpeed.value = Math.max(0, Math.min(1, speedFactor));
      uniforms.uDir.value = moveDir >= 0 ? 1 : -1;
    },
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}

export interface RiverWildlifeFx {
  group: THREE.Group;
  update: (elapsed: number, nightGlow: number, rainIntensity: number) => void;
  dispose: () => void;
}

/**
 * Ambient tropical river wildlife in just 3 lightweight draw calls:
 * - Gliding river swallows / kingfishers circling overhead
 * - Gentle fish-jump expanding ripple rings in the river channel
 * - Warm golden dusk/night fireflies drifting over the riverbank reeds
 */
export function createRiverWildlife(waterY: number): RiverWildlifeFx {
  const group = new THREE.Group();
  group.name = 'river_wildlife_fx';

  // 1. Circling tropical birds (instanced wing-flap silhouette)
  const birdCount = 7;
  const wingPositions = new Float32Array([
    // Left wing
    0, 0, 0.14, -0.46, 0.08, -0.06, 0, 0, -0.14,
    // Right wing
    0, 0, 0.14, 0, 0, -0.14, 0.46, 0.08, -0.06,
  ]);
  const birdGeo = new THREE.BufferGeometry();
  birdGeo.setAttribute('position', new THREE.BufferAttribute(wingPositions, 3));
  birdGeo.computeVertexNormals();
  const birdMat = new THREE.MeshBasicMaterial({
    color: 0x2d3a3a,
    side: THREE.DoubleSide,
  });
  const birds = new THREE.InstancedMesh(birdGeo, birdMat, birdCount);
  birds.frustumCulled = false;
  birds.userData.skipReflection = true;
  group.add(birds);

  const birdSeeds = Array.from({ length: birdCount }, (_, i) => ({
    radiusX: 12 + (i % 4) * 5.2,
    radiusZ: 5.5 + (i % 3) * 3.1,
    centerX: (i % 2 === 0 ? -4 : 5) + (i - 3) * 1.4,
    centerZ: 10.5 + (i % 3) * 2.2,
    height: 8.5 + (i % 4) * 1.9,
    speed: 0.22 + (i % 3) * 0.06,
    phase: i * 1.15,
  }));

  // 2. Periodic expanding river fish ripple rings
  const ringCount = 3;
  const ringGeo = new THREE.RingGeometry(0.18, 0.3, 18);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xd9f1f0,
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
  });
  const fishRings = new THREE.InstancedMesh(ringGeo, ringMat, ringCount);
  fishRings.frustumCulled = false;
  fishRings.userData.skipReflection = true;
  group.add(fishRings);

  const ringSeeds = [
    { x: -11.5, z: 11.2, period: 7.5, offset: 0.4 },
    { x: 9.8, z: 13.6, period: 8.8, offset: 3.1 },
    { x: -2.4, z: 15.8, period: 9.4, offset: 6.2 },
  ];

  // 3. Dusk & night fireflies hovering near riverbank reeds
  const fireflyCount = 22;
  const ffPositions = new Float32Array(fireflyCount * 3);
  const ffSeeds = Array.from({ length: fireflyCount }, (_, i) => {
    const bank = i % 2 === 0 ? 1.4 : 19.6;
    const x = -22 + (i / (fireflyCount - 1)) * 44;
    const y = 0.65 + (i % 4) * 0.38;
    return { x, y, z: bank + ((i % 3) - 1) * 0.9, phase: i * 0.91 };
  });
  for (let i = 0; i < fireflyCount; i++) {
    ffPositions[i * 3] = ffSeeds[i].x;
    ffPositions[i * 3 + 1] = ffSeeds[i].y;
    ffPositions[i * 3 + 2] = ffSeeds[i].z;
  }
  const ffGeo = new THREE.BufferGeometry();
  ffGeo.setAttribute('position', new THREE.BufferAttribute(ffPositions, 3));
  const ffMat = new THREE.PointsMaterial({
    color: 0xffe47a,
    size: 0.24,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    sizeAttenuation: true,
  });
  const fireflies = new THREE.Points(ffGeo, ffMat);
  fireflies.userData.skipReflection = true;
  group.add(fireflies);

  const dummy = new THREE.Object3D();

  return {
    group,
    update: (elapsed: number, nightGlow: number, rainIntensity: number) => {
      // Birds retreat slightly when it pours or turns dark
      const birdVisible = nightGlow < 0.72 && rainIntensity < 0.75;
      birds.visible = birdVisible;
      if (birdVisible) {
        for (let i = 0; i < birdCount; i++) {
          const s = birdSeeds[i];
          const ang = elapsed * s.speed + s.phase;
          const x = s.centerX + Math.cos(ang) * s.radiusX;
          const z = s.centerZ + Math.sin(ang) * s.radiusZ;
          const y = s.height + Math.sin(elapsed * 1.4 + s.phase) * 0.45;
          const dx = -Math.sin(ang) * s.radiusX;
          const dz = Math.cos(ang) * s.radiusZ;
          const flap = 0.7 + Math.sin(elapsed * 7.8 + s.phase * 2.0) * 0.55;
          dummy.position.set(x, y, z);
          dummy.rotation.set(0, Math.atan2(dx, dz), Math.sin(ang) * 0.14);
          dummy.scale.set(1.0, flap, 1.0);
          dummy.updateMatrix();
          birds.setMatrixAt(i, dummy.matrix);
        }
        birds.instanceMatrix.needsUpdate = true;
      }

      // Fish jump ripples across river channel
      for (let i = 0; i < ringCount; i++) {
        const rs = ringSeeds[i];
        const cycle = ((elapsed + rs.offset) % rs.period) / rs.period;
        if (cycle < 0.34) {
          const u = cycle / 0.34;
          const scale = 0.6 + u * 5.2;
          dummy.position.set(rs.x, waterY + 0.035, rs.z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(scale, 1, scale);
          dummy.updateMatrix();
        } else {
          dummy.position.set(0, -10, 0);
          dummy.scale.set(0.001, 0.001, 0.001);
          dummy.updateMatrix();
        }
        fishRings.setMatrixAt(i, dummy.matrix);
      }
      fishRings.instanceMatrix.needsUpdate = true;

      // Golden fireflies glowing softly at dusk & night
      const ffOpacity = Math.max(0, Math.min(0.88, (nightGlow - 0.18) * 1.35 * (1 - rainIntensity * 0.6)));
      fireflies.visible = ffOpacity > 0.02;
      if (fireflies.visible) {
        ffMat.opacity = ffOpacity * (0.78 + Math.sin(elapsed * 4.2) * 0.18);
        const attr = ffGeo.getAttribute('position') as THREE.BufferAttribute;
        for (let i = 0; i < fireflyCount; i++) {
          const fs = ffSeeds[i];
          attr.setXYZ(
            i,
            fs.x + Math.sin(elapsed * 0.65 + fs.phase) * 0.85,
            fs.y + Math.sin(elapsed * 1.15 + fs.phase * 1.7) * 0.32,
            fs.z + Math.cos(elapsed * 0.55 + fs.phase) * 0.6
          );
        }
        attr.needsUpdate = true;
      }
    },
    dispose: () => {
      birdGeo.dispose();
      birdMat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      ffGeo.dispose();
      ffMat.dispose();
    },
  };
}
