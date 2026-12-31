import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  bakeGroundShadowPixels,
  computeBakedVertexAo,
  isMergeableSolidMatteMaterial,
  type BakedOccluderBox,
  type ShadowCasterBox,
  type ShadowMapBounds,
} from '../../shared/baking';

export interface BakedAtlasTile {
  u0: number;
  v0: number;
  rx: number;
  ry: number;
  roughness: number;
  metalness: number;
}

export interface BakedAtlasConfig {
  material: THREE.MeshStandardMaterial;
  tiles: ReadonlyMap<THREE.Material, BakedAtlasTile>;
  solidTile?: BakedAtlasTile;
}

export interface StaticBakeResult {
  group: THREE.Group;
  sourceMeshCount: number;
  bakedBatchCount: number;
  bakedVertexCount: number;
  dispose: () => void;
}

export interface BakedGroundShadowResult {
  mesh: THREE.Mesh;
  dispose: () => void;
}

export interface InstancedBoxSpec {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
}

export interface InstancedBoxBatchResult {
  mesh: THREE.InstancedMesh;
  dispose: () => void;
}

interface BakeBucket {
  material: THREE.Material;
  skipReflection: boolean;
  keepVertexColor: boolean;
  geos: THREE.BufferGeometry[];
}

function normalizeForBake(geo: THREE.BufferGeometry, worldMatrix: THREE.Matrix4): THREE.BufferGeometry {
  const nonIdx = geo.index ? geo.toNonIndexed() : geo.clone();
  if (!nonIdx.getAttribute('normal')) {
    nonIdx.computeVertexNormals();
  }
  if (!nonIdx.getAttribute('uv')) {
    const count = nonIdx.getAttribute('position').count;
    nonIdx.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  for (const key of Object.keys(nonIdx.attributes)) {
    if (key !== 'position' && key !== 'normal' && key !== 'uv') {
      nonIdx.deleteAttribute(key);
    }
  }
  nonIdx.applyMatrix4(worldMatrix);
  // Ensure normals stay unit-length after any rotation/scale matrix
  const norm = nonIdx.getAttribute('normal') as THREE.BufferAttribute;
  for (let i = 0; i < norm.count; i++) {
    const nx = norm.getX(i);
    const ny = norm.getY(i);
    const nz = norm.getZ(i);
    const len = Math.hypot(nx, ny, nz) || 1;
    norm.setXYZ(i, nx / len, ny / len, nz / len);
  }
  return nonIdx;
}

function applyBakedVertexAo(
  geo: THREE.BufferGeometry,
  occluders: ReadonlyArray<BakedOccluderBox>,
  floorY: number,
  contactHeight: number,
  minAo: number,
  tintColor?: THREE.Color
): number {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const norm = geo.getAttribute('normal') as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const tr = tintColor ? tintColor.r : 1;
  const tg = tintColor ? tintColor.g : 1;
  const tb = tintColor ? tintColor.b : 1;
  for (let i = 0; i < pos.count; i++) {
    const ao = computeBakedVertexAo(
      pos.getX(i),
      pos.getY(i),
      pos.getZ(i),
      norm.getX(i),
      norm.getY(i),
      norm.getZ(i),
      occluders,
      { floorY, contactHeight, minAo }
    );
    const i3 = i * 3;
    colors[i3] = ao * tr;
    colors[i3 + 1] = ao * tg;
    colors[i3 + 2] = ao * tb;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return pos.count;
}

function applySolidVertexColor(
  geo: THREE.BufferGeometry,
  color: THREE.Color,
  occluders: ReadonlyArray<BakedOccluderBox> | null,
  floorY: number,
  contactHeight: number,
  minAo: number
): number {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  if (!occluders) {
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const i3 = i * 3;
      colors[i3] = color.r;
      colors[i3 + 1] = color.g;
      colors[i3 + 2] = color.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return pos.count;
  }
  return applyBakedVertexAo(geo, occluders, floorY, contactHeight, minAo, color);
}

function isMatteStandardMergeable(mat: THREE.Material): mat is THREE.MeshStandardMaterial {
  if (!(mat instanceof THREE.MeshStandardMaterial)) return false;
  return isMergeableSolidMatteMaterial({
    hasMap: Boolean(mat.map || mat.normalMap || mat.roughnessMap || mat.metalnessMap || mat.aoMap),
    transparent: mat.transparent,
    metalness: mat.metalness,
    roughness: mat.roughness,
    isDoubleSide: mat.side === THREE.DoubleSide,
    isEmissive: mat.emissiveIntensity > 0 && mat.emissive.getHex() !== 0,
  });
}

function isSolidPbrAtlasMergeable(mat: THREE.Material): mat is THREE.MeshStandardMaterial {
  if (!(mat instanceof THREE.MeshStandardMaterial)) return false;
  if (
    mat.map ||
    mat.normalMap ||
    mat.roughnessMap ||
    mat.metalnessMap ||
    mat.aoMap ||
    mat.emissiveMap ||
    mat.alphaMap ||
    mat.bumpMap ||
    mat.displacementMap ||
    mat.lightMap
  ) {
    return false;
  }
  if (mat.transparent || mat.opacity < 1 || mat.alphaTest > 0) return false;
  if (mat.side !== THREE.FrontSide || mat.wireframe) return false;
  if (mat.emissiveIntensity > 0 && mat.emissive.getHex() !== 0) return false;
  if (mat.vertexColors) return false;
  return true;
}

function cloneMaterialWithVertexColors(
  baseMat: THREE.Material,
  cache: Map<THREE.Material, THREE.Material>,
  disposables: THREE.Material[]
): THREE.Material {
  // Never alter unlit emissive glow materials (lamps, lanterns, glowing windows)
  if (baseMat instanceof THREE.MeshBasicMaterial) {
    return baseMat;
  }
  const existing = cache.get(baseMat);
  if (existing) return existing;
  const cloned = baseMat.clone();
  if ('vertexColors' in cloned) {
    (cloned as THREE.MeshStandardMaterial).vertexColors = true;
    cloned.needsUpdate = true;
  }
  cache.set(baseMat, cloned);
  disposables.push(cloned);
  return cloned;
}

function getSharedMatteBatchMaterial(
  disposables: THREE.Material[]
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.02,
  });
  disposables.push(mat);
  return mat;
}

function applyAtlasAttributes(geo: THREE.BufferGeometry, tile: BakedAtlasTile): void {
  const count = geo.getAttribute('position').count;
  const rects = new Float32Array(count * 4);
  const mats = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const i4 = i * 4;
    rects[i4] = tile.u0;
    rects[i4 + 1] = tile.v0;
    rects[i4 + 2] = tile.rx;
    rects[i4 + 3] = tile.ry;
    const i2 = i * 2;
    mats[i2] = tile.roughness;
    mats[i2 + 1] = tile.metalness;
  }
  geo.setAttribute('aAtlasRect', new THREE.BufferAttribute(rects, 4));
  geo.setAttribute('aAtlasMat', new THREE.BufferAttribute(mats, 2));
}

function getZoneBucket(
  buckets: BakeBucket[],
  material: THREE.Material,
  skipReflection: boolean,
  keepVertexColor: boolean
): BakeBucket {
  const found = buckets.find(
    (b) =>
      b.material === material &&
      b.skipReflection === skipReflection &&
      b.keepVertexColor === keepVertexColor
  );
  if (found) return found;
  const bucket: BakeBucket = { material, skipReflection, keepVertexColor, geos: [] };
  buckets.push(bucket);
  return bucket;
}

/**
 * Merges static meshes per building/zone into independent baked groups. Each zone gets its own
 * draw call(s) with tight bounding volumes so frustum culling works per zone; additionally, all
 * opaque standard PBR materials (textured or flat-colored) share the procedural texture atlas so
 * a whole zone collapses to one PBR batch plus at most one unlit glow batch.
 */
export function bakeStaticZonesWithAo(
  root: THREE.Group,
  sourceZoneNames: ReadonlyArray<string>,
  occluders: ReadonlyArray<BakedOccluderBox>,
  atlas?: BakedAtlasConfig
): StaticBakeResult {
  root.updateMatrixWorld(true);
  const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const relMat = new THREE.Matrix4();

  const bakedMaterials: THREE.Material[] = [];
  const bakedGeos: THREE.BufferGeometry[] = [];
  const bakedMatCache = new Map<THREE.Material, THREE.Material>();
  const unlitBatchMat = new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true });
  bakedMaterials.push(unlitBatchMat);
  const bakedRoot = new THREE.Group();
  bakedRoot.name = 'baked_static_zones';

  let sourceMeshCount = 0;
  let bakedBatchCount = 0;
  let bakedVertexCount = 0;

  for (const zoneName of sourceZoneNames) {
    const source = root.getObjectByName(zoneName);
    if (!source) continue;

    const entries: Array<{
      child: THREE.Mesh;
      parent: THREE.Object3D;
      oldGeo: THREE.BufferGeometry;
      skipReflection: boolean;
    }> = [];
    source.traverse((child) => {
      if (!(child instanceof THREE.Mesh) || child instanceof THREE.InstancedMesh) return;
      if (Array.isArray(child.material) || !child.parent) return;
      entries.push({
        child,
        parent: child.parent,
        oldGeo: child.geometry,
        skipReflection: child.userData.skipReflection === true,
      });
    });
    if (entries.length === 0) continue;

    const buckets: BakeBucket[] = [];

    for (const entry of entries) {
      const child = entry.child;
      sourceMeshCount++;
      relMat.multiplyMatrices(rootInv, child.matrixWorld);
      const geo = normalizeForBake(child.geometry, relMat);
      bakedVertexCount += geo.getAttribute('position').count;
      const mat = child.material as THREE.Material;

      let targetMat: THREE.Material;
      let keepColor: boolean;
      const atlasTile = atlas?.tiles.get(mat);

      if (atlas && atlasTile) {
        applyBakedVertexAo(
          geo,
          occluders,
          0.02,
          0.9,
          0.56,
          mat instanceof THREE.MeshStandardMaterial ? mat.color : undefined
        );
        applyAtlasAttributes(geo, atlasTile);
        targetMat = atlas.material;
        keepColor = true;
      } else if (atlas?.solidTile && isSolidPbrAtlasMergeable(mat)) {
        applyBakedVertexAo(geo, occluders, 0.02, 0.9, 0.56, mat.color);
        applyAtlasAttributes(geo, {
          ...atlas.solidTile,
          rx: -1,
          ry: -1,
          roughness: mat.roughness,
          metalness: mat.metalness,
        });
        targetMat = atlas.material;
        keepColor = true;
      } else if (isMatteStandardMergeable(mat)) {
        applyBakedVertexAo(geo, occluders, 0.02, 0.9, 0.56, mat.color);
        targetMat = getSharedMatteBatchMaterial(bakedMaterials);
        keepColor = true;
      } else if (mat instanceof THREE.MeshBasicMaterial && !mat.map && !mat.transparent) {
        applySolidVertexColor(geo, mat.color, null, 0, 1, 1);
        targetMat = unlitBatchMat;
        keepColor = true;
      } else {
        targetMat = cloneMaterialWithVertexColors(mat, bakedMatCache, bakedMaterials);
        if (targetMat !== mat) {
          applyBakedVertexAo(geo, occluders, 0.02, 0.9, 0.56);
          keepColor = true;
        } else {
          keepColor = false;
        }
      }

      getZoneBucket(buckets, targetMat, entry.skipReflection, keepColor).geos.push(geo);
    }

    for (const entry of entries) {
      entry.parent.remove(entry.child);
      entry.oldGeo.dispose();
    }

    const zoneGroup = new THREE.Group();
    zoneGroup.name = `baked_zone_${zoneName}`;
    let batchIdx = 0;
    for (const bucket of buckets) {
      const merged = mergeGeometries(bucket.geos, false);
      bucket.geos.forEach((g) => g.dispose());
      if (!merged) continue;
      if (!bucket.keepVertexColor && merged.getAttribute('color')) {
        merged.deleteAttribute('color');
      }
      merged.computeBoundingBox();
      merged.computeBoundingSphere();
      bakedGeos.push(merged);

      const mesh = new THREE.Mesh(merged, bucket.material);
      mesh.name = `bak_${zoneName}_batch_${batchIdx++}`;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      mesh.frustumCulled = true;
      mesh.userData.skipReflection = bucket.skipReflection;
      zoneGroup.add(mesh);
      bakedBatchCount++;
    }
    zoneGroup.matrixAutoUpdate = false;
    zoneGroup.updateMatrix();
    bakedRoot.add(zoneGroup);
  }

  bakedRoot.matrixAutoUpdate = false;
  bakedRoot.updateMatrix();
  root.add(bakedRoot);

  return {
    group: bakedRoot,
    sourceMeshCount,
    bakedBatchCount,
    bakedVertexCount,
    dispose: () => {
      bakedGeos.forEach((g) => g.dispose());
      bakedMaterials.forEach((m) => m.dispose());
    },
  };
}

/**
 * Builds a single InstancedMesh of repeated atlas-textured box posts. Uses a shared unit cube
 * geometry scaled per instance (preserving UV repeat) and bakes an averaged AO tint per instance.
 */
export function buildInstancedAtlasBoxes(
  name: string,
  specs: ReadonlyArray<InstancedBoxSpec>,
  material: THREE.MeshStandardMaterial,
  atlas: BakedAtlasConfig,
  occluders: ReadonlyArray<BakedOccluderBox>,
  options: {
    floorY?: number;
    contactHeight?: number;
    minAo?: number;
    skipReflection?: boolean;
  } = {}
): InstancedBoxBatchResult | null {
  if (specs.length === 0) return null;
  const tile = atlas.tiles.get(material);
  if (!tile) return null;

  const geo = new THREE.BoxGeometry(1, 1, 1);
  applyAtlasAttributes(geo, tile);
  const count = geo.getAttribute('position').count;
  const white = new Float32Array(count * 3);
  white.fill(1);
  geo.setAttribute('color', new THREE.BufferAttribute(white, 3));

  const mesh = new THREE.InstancedMesh(geo, atlas.material, specs.length);
  mesh.name = name;
  mesh.userData.skipReflection = options.skipReflection === true;
  mesh.frustumCulled = true;

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const aoOpts = {
    floorY: options.floorY ?? 0,
    contactHeight: options.contactHeight ?? 0.85,
    minAo: options.minAo ?? 0.54,
  };

  for (let i = 0; i < specs.length; i++) {
    const s = specs[i];
    dummy.position.set(s.x, s.y, s.z);
    dummy.scale.set(s.w, s.h, s.d);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);

    let sum = 0;
    let samples = 0;
    for (let axis = 0; axis < 3; axis++) {
      for (const sign of [-1, 1]) {
        for (let corner = 0; corner < 4; corner++) {
          const a = corner & 1 ? 0.5 : -0.5;
          const b = corner & 2 ? 0.5 : -0.5;
          let ox = 0;
          let oy = 0;
          let oz = 0;
          let nx = 0;
          let ny = 0;
          let nz = 0;
          if (axis === 0) {
            ox = sign * 0.5 * s.w;
            oy = a * s.h;
            oz = b * s.d;
            nx = sign;
          } else if (axis === 1) {
            ox = a * s.w;
            oy = sign * 0.5 * s.h;
            oz = b * s.d;
            ny = sign;
          } else {
            ox = a * s.w;
            oy = b * s.h;
            oz = sign * 0.5 * s.d;
            nz = sign;
          }
          sum += computeBakedVertexAo(
            s.x + ox,
            s.y + oy,
            s.z + oz,
            nx,
            ny,
            nz,
            occluders,
            aoOpts
          );
          samples++;
        }
      }
    }
    const ao = Math.max(aoOpts.minAo, Math.min(1, sum / samples));
    color.setRGB(ao, ao, ao);
    mesh.setColorAt(i, color);
  }

  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingBox();
  mesh.computeBoundingSphere();
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();

  return {
    mesh,
    dispose: () => {
      mesh.dispose();
      geo.dispose();
    },
  };
}

/**
 * Bakes subtle local-space ambient occlusion onto a movable static group (e.g. the floating
 * minimarket barge), collapsing all opaque PBR meshes into ONE atlas draw call (flat colors use
 * the atlas solid tile) while leaving transparent glass and unlit glow meshes separate.
 */
export function bakeVertexAoOntoGroup(
  group: THREE.Group,
  occluders: ReadonlyArray<BakedOccluderBox>,
  floorY = 0.52,
  atlas?: BakedAtlasConfig
): () => void {
  group.updateMatrixWorld(true);
  const groupInv = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const relMat = new THREE.Matrix4();

  const matCache = new Map<THREE.Material, THREE.Material>();
  const clonedMaterials: THREE.Material[] = [];
  const createdGeos: THREE.BufferGeometry[] = [];
  const atlasGeos: THREE.BufferGeometry[] = [];
  const matteGeos: THREE.BufferGeometry[] = [];
  const toRemove: Array<{ parent: THREE.Object3D; child: THREE.Mesh }> = [];
  let matteBatchMat: THREE.MeshStandardMaterial | null = null;

  group.traverse((child) => {
    if (!(child instanceof THREE.Mesh) || child instanceof THREE.InstancedMesh) return;
    if (Array.isArray(child.material) || child.material instanceof THREE.MeshBasicMaterial) return;
    if (!child.parent) return;

    const mat = child.material as THREE.Material;
    const atlasTile = atlas?.tiles.get(mat);
    if (atlas && atlasTile) {
      relMat.multiplyMatrices(groupInv, child.matrixWorld);
      const geo = normalizeForBake(child.geometry, relMat);
      applyBakedVertexAo(
        geo,
        occluders,
        floorY,
        0.72,
        0.64,
        mat instanceof THREE.MeshStandardMaterial ? mat.color : undefined
      );
      applyAtlasAttributes(geo, atlasTile);
      atlasGeos.push(geo);
      toRemove.push({ parent: child.parent, child });
      return;
    }

    if (atlas?.solidTile && isSolidPbrAtlasMergeable(mat)) {
      relMat.multiplyMatrices(groupInv, child.matrixWorld);
      const geo = normalizeForBake(child.geometry, relMat);
      applyBakedVertexAo(geo, occluders, floorY, 0.72, 0.64, mat.color);
      applyAtlasAttributes(geo, {
        ...atlas.solidTile,
        rx: -1,
        ry: -1,
        roughness: mat.roughness,
        metalness: mat.metalness,
      });
      atlasGeos.push(geo);
      toRemove.push({ parent: child.parent, child });
      return;
    }

    if (isMatteStandardMergeable(mat)) {
      if (!matteBatchMat) matteBatchMat = getSharedMatteBatchMaterial(clonedMaterials);
      relMat.multiplyMatrices(groupInv, child.matrixWorld);
      const geo = normalizeForBake(child.geometry, relMat);
      applyBakedVertexAo(geo, occluders, floorY, 0.72, 0.64, mat.color);
      matteGeos.push(geo);
      toRemove.push({ parent: child.parent, child });
      return;
    }

    relMat.multiplyMatrices(groupInv, child.matrixWorld);
    const geo = normalizeForBake(child.geometry, relMat);
    applyBakedVertexAo(geo, occluders, floorY, 0.72, 0.64);
    child.geometry.dispose();
    child.geometry = geo;
    createdGeos.push(geo);
    child.material = cloneMaterialWithVertexColors(mat, matCache, clonedMaterials);
  });

  if (toRemove.length > 0) {
    for (const item of toRemove) {
      item.parent.remove(item.child);
      item.child.geometry.dispose();
    }
  }

  if (atlasGeos.length > 0 && atlas) {
    const mergedAtlas = mergeGeometries(atlasGeos, false);
    atlasGeos.forEach((g) => g.dispose());
    if (mergedAtlas) {
      mergedAtlas.computeBoundingBox();
      mergedAtlas.computeBoundingSphere();
      createdGeos.push(mergedAtlas);
      const atlasMesh = new THREE.Mesh(mergedAtlas, atlas.material);
      atlasMesh.name = `${group.name}_atlas_batch`;
      atlasMesh.matrixAutoUpdate = false;
      atlasMesh.updateMatrix();
      atlasMesh.frustumCulled = true;
      group.add(atlasMesh);
    }
  }

  if (matteGeos.length > 0 && matteBatchMat) {
    const mergedMatte = mergeGeometries(matteGeos, false);
    matteGeos.forEach((g) => g.dispose());
    if (mergedMatte) {
      mergedMatte.computeBoundingBox();
      mergedMatte.computeBoundingSphere();
      createdGeos.push(mergedMatte);
      const matteMesh = new THREE.Mesh(mergedMatte, matteBatchMat);
      matteMesh.name = `${group.name}_matte_batch`;
      matteMesh.matrixAutoUpdate = false;
      matteMesh.updateMatrix();
      matteMesh.frustumCulled = true;
      group.add(matteMesh);
    }
  }

  return () => {
    createdGeos.forEach((g) => g.dispose());
    clonedMaterials.forEach((m) => m.dispose());
  };
}

/**
 * Bakes all static building, gazebo, shelter, and coconut palm ground contact shadows into ONE
 * CanvasTexture rendered as a single merged mesh across both riverbanks (1 draw call total!).
 */
export function createBakedGroundShadowMesh(
  casters: ReadonlyArray<ShadowCasterBox>,
  bounds: ShadowMapBounds,
  resolution = 256
): BakedGroundShadowResult {
  const pixels = bakeGroundShadowPixels(resolution, resolution, bounds, casters, -0.34, -0.26);
  const canvas = document.createElement('canvas');
  canvas.width = resolution;
  canvas.height = resolution;
  const ctx = canvas.getContext('2d')!;
  const imgData = new ImageData(new Uint8ClampedArray(pixels), resolution, resolution);
  ctx.putImageData(imgData, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;

  const spanX = bounds.maxX - bounds.minX;
  const spanZ = bounds.maxZ - bounds.minZ;

  // Build two UV-aligned riverbank quads (skips river water z = 1.1..20.1) merged into 1 draw call
  const makeBankQuad = (z0: number, z1: number, y: number): THREE.BufferGeometry => {
    const d = z1 - z0;
    const g = new THREE.PlaneGeometry(spanX, d, 1, 1);
    g.rotateX(-Math.PI / 2);
    g.translate((bounds.minX + bounds.maxX) * 0.5, y, (z0 + z1) * 0.5);

    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const u = (pos.getX(i) - bounds.minX) / spanX;
      const v = 1 - (pos.getZ(i) - bounds.minZ) / spanZ;
      uv.setXY(i, u, v);
    }
    return g.toNonIndexed();
  };

  const nearQuad = makeBankQuad(bounds.minZ, 1.0, 0.032);
  const farQuad = makeBankQuad(20.15, bounds.maxZ, 0.165);
  const merged = mergeGeometries([nearQuad, farQuad], false);
  nearQuad.dispose();
  farQuad.dispose();
  if (!merged) {
    tex.dispose();
    throw new Error('Failed to merge baked ground shadow bank quads');
  }
  merged.computeBoundingBox();
  merged.computeBoundingSphere();

  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    fog: true,
  });

  const mesh = new THREE.Mesh(merged, mat);
  mesh.name = 'baked_ground_shadows';
  mesh.userData.skipReflection = true;
  mesh.renderOrder = 0;
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();

  return {
    mesh,
    dispose: () => {
      merged.dispose();
      mat.dispose();
      tex.dispose();
    },
  };
}

/**
 * Freezes matrixAutoUpdate on static meshes and instanced meshes to avoid redundant per-frame
 * matrix recomputation, while leaving moving groups/pivots and LOD nodes untouched.
 */
export function freezeStaticObject(obj: THREE.Object3D): void {
  obj.updateMatrix();
  obj.matrixAutoUpdate = false;
}
