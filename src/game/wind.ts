import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { computeBakedVertexAo, type BakedOccluderBox } from '../../shared/baking';
import type { StaticPartSpec } from './geometryMerge';

export interface WindTimeUniform {
  value: number;
}

export const WIND_BOUNDS_PAD = 0.35;

export function applyPalmFrondWind(mat: THREE.MeshStandardMaterial, windTime: WindTimeUniform): void {
  mat.customProgramCacheKey = () => 'river-market-palm-wind-v1';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uWindTime;
attribute vec2 aWind;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
#ifdef USE_INSTANCING
  float windW = clamp((position.y + 0.05) / 3.1, 0.0, 1.0);
  windW *= windW;
  float phase = aWind.x;
  float flex = aWind.y;
  float sway = sin(uWindTime * 1.35 + phase) * 0.17 + sin(uWindTime * 2.75 + phase * 1.7) * 0.045;
  float lift = sin(uWindTime * 1.85 + phase * 1.31) * 0.14 + cos(uWindTime * 3.4 + phase * 2.1) * 0.035;
  transformed.x += windW * sway * flex;
  transformed.z += windW * lift * flex;
#endif`
      );
  };
  mat.needsUpdate = true;
}

export function applyReedWind(mat: THREE.MeshStandardMaterial, windTime: WindTimeUniform): void {
  mat.customProgramCacheKey = () => 'river-market-reed-wind-v1';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uWindTime;
attribute vec2 aWind;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
#ifdef USE_INSTANCING
  float windW = clamp((position.y + 0.125) / 1.25, 0.0, 1.0);
  windW *= windW;
  float phase = aWind.x;
  float flex = aWind.y;
  transformed.x += windW * (sin(uWindTime * 1.6 + phase) * 0.11 + sin(uWindTime * 3.3 + phase * 1.9) * 0.025) * flex;
  transformed.z += windW * (cos(uWindTime * 1.25 + phase * 0.8) * 0.08) * flex;
#endif`
      );
  };
  mat.needsUpdate = true;
}

export function createLaundryWindMaterial(windTime: WindTimeUniform): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.05,
  });
  mat.customProgramCacheKey = () => 'river-market-laundry-wind-v1';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uWindTime;
attribute vec3 aWind;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
  float windW = aWind.x;
  float phase = aWind.y;
  float flex = aWind.z;
  float gust = sin(uWindTime * 1.45 + phase) * 0.13 + sin(uWindTime * 3.2 + phase * 1.6) * 0.035;
  float ripple = sin(uWindTime * 4.1 + phase + position.x * 7.0) * 0.022;
  float dz = (gust + ripple) * flex * windW;
  transformed.z += dz;
  transformed.x += sin(uWindTime * 1.1 + phase * 0.7) * 0.035 * flex * windW;
  transformed.y += windW * dz * dz * 1.1;`
      );
  };
  return mat;
}

export interface LaundryWindZoneBuild {
  group: THREE.Group;
  mesh: THREE.Mesh;
  dispose: () => void;
}

/**
 * Builds one merged laundry-cloth mesh per zone with baked vertex AO + color and a per-vertex
 * aWind attribute (weight, phase, flex): weight=0 on the rope edge (pinned), 1 at the hem.
 * Zone group is named baked_zone_<zoneName> so existing detail LOD distance-culling finds it.
 */
export function buildLaundryWindZone(
  zoneName: string,
  parts: readonly StaticPartSpec[],
  occluders: ReadonlyArray<BakedOccluderBox>,
  material: THREE.MeshStandardMaterial
): LaundryWindZoneBuild {
  const geos: THREE.BufferGeometry[] = [];
  const mat4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const aoOpts = { floorY: 0.02, contactHeight: 0.9, minAo: 0.56 };

  parts.forEach((part, partIndex) => {
    const geo = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone();
    if (!geo.getAttribute('normal')) geo.computeVertexNormals();
    if (geo.getAttribute('uv')) geo.deleteAttribute('uv');

    const posAttr = geo.getAttribute('position') as THREE.BufferAttribute;
    geo.computeBoundingBox();
    const localMaxY = geo.boundingBox!.max.y;
    const localMinY = geo.boundingBox!.min.y;
    const localH = Math.max(0.01, localMaxY - localMinY);

    const phase =
      partIndex * 2.03 + (part.position?.[0] ?? 0) * 0.41 + (part.position?.[2] ?? 0) * 0.27;
    const flex = 0.85 + (partIndex % 4) * 0.1;
    const windAttr = new Float32Array(posAttr.count * 3);
    for (let i = 0; i < posAttr.count; i++) {
      const raw = Math.max(0, Math.min(1, (localMaxY - posAttr.getY(i)) / localH));
      const i3 = i * 3;
      windAttr[i3] = Math.pow(raw, 1.35);
      windAttr[i3 + 1] = phase;
      windAttr[i3 + 2] = flex;
    }
    geo.setAttribute('aWind', new THREE.BufferAttribute(windAttr, 3));

    pos.set(...(part.position ?? [0, 0, 0]));
    euler.set(...(part.rotation ?? [0, 0, 0]));
    quat.setFromEuler(euler);
    scl.set(...(part.scale ?? [1, 1, 1]));
    if (part.matrix) mat4.copy(part.matrix);
    else mat4.compose(pos, quat, scl);
    geo.applyMatrix4(mat4);

    const normAttr = geo.getAttribute('normal') as THREE.BufferAttribute;
    const colors = new Float32Array(posAttr.count * 3);
    const stdMat = part.material as THREE.MeshStandardMaterial;
    const tr = stdMat.color ? stdMat.color.r : 1;
    const tg = stdMat.color ? stdMat.color.g : 1;
    const tb = stdMat.color ? stdMat.color.b : 1;
    for (let i = 0; i < posAttr.count; i++) {
      const nx = normAttr.getX(i);
      const ny = normAttr.getY(i);
      const nz = normAttr.getZ(i);
      const len = Math.hypot(nx, ny, nz) || 1;
      const ux = nx / len;
      const uy = ny / len;
      const uz = nz / len;
      normAttr.setXYZ(i, ux, uy, uz);
      const ao = computeBakedVertexAo(posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i), ux, uy, uz, occluders, aoOpts);
      const i3 = i * 3;
      colors[i3] = ao * tr;
      colors[i3 + 1] = ao * tg;
      colors[i3 + 2] = ao * tb;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    geos.push(geo);
    part.geometry.dispose();
  });

  const merged = mergeGeometries(geos, false);
  geos.forEach((g) => g.dispose());
  if (!merged) throw new Error(`Failed to merge laundry wind zone ${zoneName}`);
  merged.computeBoundingBox();
  merged.boundingBox!.expandByScalar(WIND_BOUNDS_PAD);
  merged.computeBoundingSphere();
  merged.boundingSphere!.radius += WIND_BOUNDS_PAD;

  const mesh = new THREE.Mesh(merged, material);
  mesh.name = `bak_${zoneName}_batch_0`;
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.frustumCulled = true;
  mesh.userData.skipReflection = false;

  const group = new THREE.Group();
  group.name = `baked_zone_${zoneName}`;
  group.add(mesh);
  group.matrixAutoUpdate = false;
  group.updateMatrix();

  return {
    group,
    mesh,
    dispose: () => merged.dispose(),
  };
}
