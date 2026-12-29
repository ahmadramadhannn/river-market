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

export interface BakedAtlasConfig {
  material: THREE.MeshStandardMaterial;
  tiles: ReadonlyMap<
    THREE.Material,
    { u0: number; v0: number; rx: number; ry: number; roughness: number; metalness: number }
  >;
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

function applyAtlasAttributes(
  geo: THREE.BufferGeometry,
  tile: { u0: number; v0: number; rx: number; ry: number; roughness: number; metalness: number }
): void {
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

/**
 * Merges static terrain and building meshes from the given groups into ONE baked draw call
 * for all atlas-packed textured materials, ONE single vertex-colored draw call for all untextured
 * matte materials (plaster walls, dirt, awnings, concrete, crates), plus any unlit animated glow
 * materials, while baking static ambient occlusion into vertex colors and freezing matrices.
 */
export function bakeStaticGroupsWithAo(
  root: THREE.Group,
  sourceGroupNames: ReadonlySet<string>,
  occluders: ReadonlyArray<BakedOccluderBox>,
  atlas?: BakedAtlasConfig
): StaticBakeResult {
  root.updateMatrixWorld(true);
  const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const relMat = new THREE.Matrix4();

  const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const toRemove: Array<{ parent: THREE.Object3D; child: THREE.Object3D; geo: THREE.BufferGeometry }> = [];
  const bakedMatCache = new Map<THREE.Material, THREE.Material>();
  const bakedMaterials: THREE.Material[] = [];
  const bakedGeos: THREE.BufferGeometry[] = [];
  let matteBatchMat: THREE.MeshStandardMaterial | null = null;
  let sourceMeshCount = 0;
  let bakedVertexCount = 0;

  root.traverse((obj) => {
    if (!sourceGroupNames.has(obj.name)) return;
    obj.traverse((child) => {
      if (!(child instanceof THREE.Mesh) || child instanceof THREE.InstancedMesh) return;
      if (Array.isArray(child.material)) return;
      if (!child.parent) return;

      sourceMeshCount++;
      relMat.multiplyMatrices(rootInv, child.matrixWorld);
      const geo = normalizeForBake(child.geometry, relMat);

      let targetMat: THREE.Material;
      const atlasTile = atlas?.tiles.get(child.material);
      if (atlas && atlasTile) {
        targetMat = atlas.material;
        bakedVertexCount += applyBakedVertexAo(geo, occluders, 0.02, 0.9, 0.56);
        applyAtlasAttributes(geo, atlasTile);
      } else if (isMatteStandardMergeable(child.material)) {
        if (!matteBatchMat) matteBatchMat = getSharedMatteBatchMaterial(bakedMaterials);
        targetMat = matteBatchMat;
        bakedVertexCount += applyBakedVertexAo(geo, occluders, 0.02, 0.9, 0.56, child.material.color);
      } else {
        targetMat = cloneMaterialWithVertexColors(child.material, bakedMatCache, bakedMaterials);
        if (targetMat !== child.material) {
          bakedVertexCount += applyBakedVertexAo(geo, occluders, 0.02, 0.9, 0.56);
        } else {
          // Keep emissive BasicMaterial un-darkened but matching attributes if merged
          const count = geo.getAttribute('position').count;
          const white = new Float32Array(count * 3);
          white.fill(1);
          geo.setAttribute('color', new THREE.BufferAttribute(white, 3));
        }
      }

      const list = buckets.get(targetMat);
      if (list) list.push(geo);
      else buckets.set(targetMat, [geo]);

      toRemove.push({ parent: child.parent, child, geo: child.geometry });
    });
  });

  // Remove original per-building static meshes and dispose their old geometries
  for (const item of toRemove) {
    item.parent.remove(item.child);
    item.geo.dispose();
  }

  const bakedGroup = new THREE.Group();
  bakedGroup.name = 'baked_static_world';
  let idx = 0;
  for (const [material, geos] of buckets.entries()) {
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) continue;
    // Strip unused white vertex colors for unlit MeshBasicMaterial
    if (material instanceof THREE.MeshBasicMaterial && merged.getAttribute('color')) {
      merged.deleteAttribute('color');
    }
    merged.computeBoundingBox();
    merged.computeBoundingSphere();
    bakedGeos.push(merged);

    const mesh = new THREE.Mesh(merged, material);
    mesh.name = `baked_world_batch_${idx++}`;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    bakedGroup.add(mesh);
  }
  bakedGroup.matrixAutoUpdate = false;
  bakedGroup.updateMatrix();
  root.add(bakedGroup);

  return {
    group: bakedGroup,
    sourceMeshCount,
    bakedBatchCount: bakedGeos.length,
    bakedVertexCount,
    dispose: () => {
      bakedGeos.forEach((g) => g.dispose());
      bakedMaterials.forEach((m) => m.dispose());
    },
  };
}

/**
 * Bakes subtle local-space ambient occlusion onto a movable static group (e.g. the floating
 * minimarket barge), collapsing all atlas-packed textured meshes into ONE draw call and all
 * untextured matte PBR meshes into ONE draw call.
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

    const atlasTile = atlas?.tiles.get(child.material);
    if (atlas && atlasTile) {
      relMat.multiplyMatrices(groupInv, child.matrixWorld);
      const geo = normalizeForBake(child.geometry, relMat);
      applyBakedVertexAo(geo, occluders, floorY, 0.72, 0.64);
      applyAtlasAttributes(geo, atlasTile);
      atlasGeos.push(geo);
      toRemove.push({ parent: child.parent, child });
      return;
    }

    if (isMatteStandardMergeable(child.material)) {
      if (!matteBatchMat) matteBatchMat = getSharedMatteBatchMaterial(clonedMaterials);
      relMat.multiplyMatrices(groupInv, child.matrixWorld);
      const geo = normalizeForBake(child.geometry, relMat);
      applyBakedVertexAo(geo, occluders, floorY, 0.72, 0.64, child.material.color);
      matteGeos.push(geo);
      toRemove.push({ parent: child.parent, child });
      return;
    }

    const geo = child.geometry.index ? child.geometry.toNonIndexed() : child.geometry.clone();
    if (!geo.getAttribute('normal')) geo.computeVertexNormals();
    applyBakedVertexAo(geo, occluders, floorY, 0.72, 0.64);
    child.geometry.dispose();
    child.geometry = geo;
    createdGeos.push(geo);
    child.material = cloneMaterialWithVertexColors(child.material, matCache, clonedMaterials);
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
