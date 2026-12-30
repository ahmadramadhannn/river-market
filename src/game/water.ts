import * as THREE from 'three';

export interface PlanarWater {
  mesh: THREE.Mesh;
  waterY: number;
  renderReflection: (
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    enabled: boolean,
    elapsed: number
  ) => void;
  setSunColors: (horizonColor: THREE.Color, deepColor: THREE.Color) => void;
  setRainIntensity: (intensity: number, fogNear?: number, fogFar?: number) => void;
  setQualityScale: (scalePct: number) => void;
  dispose: () => void;
}

/**
 * River plane with planar reflection render target + gentle ripple distortion shader.
 * Automatically skips the reflection pass when Graphics = Low or when the river is out of view.
 */
export function createPlanarWater(
  waterY: number,
  width: number,
  depth: number,
  centerZ: number,
  isSoftwareGl: boolean
): PlanarWater {
  const rtW = isSoftwareGl ? 256 : 512;
  const rtH = isSoftwareGl ? 160 : 320;
  const baseRtW = rtW;
  const baseRtH = rtH;
  const rt = new THREE.WebGLRenderTarget(rtW, rtH, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
    stencilBuffer: false,
  });

  const mirrorCamera = new THREE.PerspectiveCamera();
  const textureMatrix = new THREE.Matrix4();
  const clipPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -waterY + 0.02);
  const frustum = new THREE.Frustum();
  const projScreenMatrix = new THREE.Matrix4();
  const worldBox = new THREE.Box3(
    new THREE.Vector3(-width * 0.5, waterY - 0.1, centerZ - depth * 0.5),
    new THREE.Vector3(width * 0.5, waterY + 0.1, centerZ + depth * 0.5)
  );

  const uniforms = {
    tReflection: { value: rt.texture },
    uTextureMatrix: { value: textureMatrix },
    uTime: { value: 0 },
    uUseReflection: { value: 1.0 },
    uWaterColor: { value: new THREE.Color('#256a66') },
    uSkyColor: { value: new THREE.Color('#b8d6e0') },
    uFogColor: { value: new THREE.Color('#c8dce6') },
    uFogNear: { value: 26 },
    uFogFar: { value: 82 },
    uRainIntensity: { value: 0.0 },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      uniform mat4 uTextureMatrix;
      varying vec4 vReflectUv;
      varying vec2 vWorldXz;
      varying float vViewDist;

      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldXz = worldPos.xz;
        vReflectUv = uTextureMatrix * worldPos;
        vec4 mvPos = viewMatrix * worldPos;
        vViewDist = -mvPos.z;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tReflection;
      uniform float uTime;
      uniform float uUseReflection;
      uniform vec3 uWaterColor;
      uniform vec3 uSkyColor;
      uniform vec3 uFogColor;
      uniform float uFogNear;
      uniform float uFogFar;
      uniform float uRainIntensity;

      varying vec4 vReflectUv;
      varying vec2 vWorldXz;
      varying float vViewDist;

      void main() {
        float w1 = sin(vWorldXz.x * (1.45 + uRainIntensity * 1.1) + uTime * (1.25 + uRainIntensity * 0.9) + vWorldXz.y * 0.65);
        float w2 = cos(vWorldXz.y * (2.1 + uRainIntensity * 1.3) - uTime * (0.9 + uRainIntensity * 0.8) + vWorldXz.x * 0.8);
        float ripple = (w1 + w2) * (0.0042 + uRainIntensity * 0.005);

        vec3 baseCol = mix(uWaterColor, uSkyColor * 0.82, 0.22 + (w1 * 0.035));
        vec3 col = baseCol;

        if (uUseReflection > 0.5 && vReflectUv.w > 0.0) {
          vec2 uv = vReflectUv.xy / vReflectUv.w;
          uv += vec2(ripple * 0.9, ripple * 1.25);
          uv = clamp(uv, 0.004, 0.996);
          vec3 refl = texture2D(tReflection, uv).rgb;
          col = mix(baseCol, refl, mix(0.46, 0.34, uRainIntensity));
        }

        // Subtle dappled river sparkle (calmed slightly during overcast showers)
        float glintA = sin(vWorldXz.x * 1.9 + uTime * 0.9) * cos(vWorldXz.y * 2.6 - uTime * 1.1);
        float glintB = sin(vWorldXz.x * 3.1 - uTime * 1.3 + vWorldXz.y * 1.7);
        float spec = pow(max(0.0, glintA * glintB), 6.0);
        col += vec3(0.98, 0.94, 0.84) * spec * mix(0.16, 0.04, uRainIntensity);

        // Soft animated raindrop micro-glints during tropical showers
        if (uRainIntensity > 0.05) {
          float p1 = sin(vWorldXz.x * 8.5 + uTime * 7.2) * cos(vWorldXz.y * 9.3 - uTime * 6.4);
          float drop = smoothstep(0.92, 0.995, p1);
          col += vec3(0.84, 0.93, 0.98) * drop * uRainIntensity * 0.22;
        }

        // Horizon fog match
        float fogFactor = smoothstep(uFogNear, uFogFar, vViewDist);
        col = mix(col, uFogColor, fogFactor);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    side: THREE.FrontSide,
  });

  const geo = new THREE.PlaneGeometry(width, depth, 1, 1);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'river_planar_water';
  mesh.position.set(0, waterY, centerZ);

  const hiddenList: THREE.Object3D[] = [];
  const camPos = new THREE.Vector3();
  const camDir = new THREE.Vector3();
  const lookTarget = new THREE.Vector3();
  const upVec = new THREE.Vector3();

  return {
    mesh,
    waterY,
    setSunColors: (horizonColor: THREE.Color, deepColor: THREE.Color) => {
      uniforms.uSkyColor.value.copy(horizonColor);
      uniforms.uFogColor.value.copy(horizonColor);
      uniforms.uWaterColor.value.copy(deepColor);
    },
    setRainIntensity: (intensity: number, fogNear?: number, fogFar?: number) => {
      uniforms.uRainIntensity.value = Math.max(0, Math.min(1, intensity));
      if (fogNear !== undefined) uniforms.uFogNear.value = fogNear;
      if (fogFar !== undefined) uniforms.uFogFar.value = fogFar;
    },
    setQualityScale: (scalePct: number) => {
      const f = Math.max(0.25, Math.min(1, scalePct / 100));
      rt.setSize(Math.max(96, Math.round(baseRtW * f)), Math.max(64, Math.round(baseRtH * f)));
    },
    renderReflection: (renderer, scene, camera, enabled, elapsed) => {
      uniforms.uTime.value = elapsed;
      if (!enabled) {
        uniforms.uUseReflection.value = 0.0;
        return;
      }

      // Skip reflection pass completely if water bounds are outside the camera frustum
      projScreenMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(projScreenMatrix);
      if (!frustum.intersectsBox(worldBox)) {
        return;
      }

      uniforms.uUseReflection.value = 1.0;

      camera.getWorldPosition(camPos);
      camera.getWorldDirection(camDir);
      lookTarget.copy(camPos).add(camDir);

      // Reflect camera across horizontal plane y = waterY
      mirrorCamera.fov = camera.fov;
      mirrorCamera.aspect = camera.aspect;
      mirrorCamera.near = camera.near;
      mirrorCamera.far = camera.far;
      mirrorCamera.updateProjectionMatrix();

      mirrorCamera.position.set(camPos.x, 2 * waterY - camPos.y, camPos.z);
      upVec.set(0, 1, 0).applyQuaternion(camera.quaternion);
      upVec.y = -upVec.y;
      mirrorCamera.up.copy(upVec).normalize();
      mirrorCamera.lookAt(lookTarget.x, 2 * waterY - lookTarget.y, lookTarget.z);
      mirrorCamera.updateMatrixWorld();

      // Update UV projection matrix
      textureMatrix.set(
        0.5, 0.0, 0.0, 0.5,
        0.0, 0.5, 0.0, 0.5,
        0.0, 0.0, 0.5, 0.5,
        0.0, 0.0, 0.0, 1.0
      );
      textureMatrix.multiply(mirrorCamera.projectionMatrix);
      textureMatrix.multiply(mirrorCamera.matrixWorldInverse);

      // Hide water plane and small non-essential objects during reflection pass
      hiddenList.length = 0;
      mesh.visible = false;
      scene.traverse((obj) => {
        if (obj.visible && obj.userData.skipReflection === true) {
          obj.visible = false;
          hiddenList.push(obj);
        }
      });

      const prevTarget = renderer.getRenderTarget();
      const prevClipping = renderer.clippingPlanes;
      renderer.clippingPlanes = [clipPlane];
      renderer.setRenderTarget(rt);
      renderer.clear();
      renderer.render(scene, mirrorCamera);
      renderer.setRenderTarget(prevTarget);
      renderer.clippingPlanes = prevClipping;

      mesh.visible = true;
      for (let i = 0; i < hiddenList.length; i++) {
        hiddenList[i].visible = true;
      }
    },
    dispose: () => {
      rt.dispose();
      geo.dispose();
      mat.dispose();
    },
  };
}
