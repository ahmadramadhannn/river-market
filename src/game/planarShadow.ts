import * as THREE from 'three';

export interface ShadowSurfaceBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  y: number;
}

export interface PlanarShadowHandle {
  visible: boolean;
  update: (
    cx: number,
    cz: number,
    radiusX: number,
    radiusZ: number,
    sunDirX: number,
    sunDirZ: number,
    sunElevation: number,
    bounds: ShadowSurfaceBounds
  ) => void;
  dispose: () => void;
}

export interface PlanarShadowBatch {
  mesh: THREE.InstancedMesh;
  acquire: (name?: string) => PlanarShadowHandle;
  commit: () => void;
  dispose: () => void;
}

interface ShadowSlot {
  active: boolean;
  visible: boolean;
  x: number;
  y: number;
  z: number;
  sx: number;
  sz: number;
}

/**
 * Single-draw-call InstancedMesh batch for ALL dynamic character & customer-boat planar shadows.
 * Replaces ~6-11 separate shadow draw calls with exactly 1 draw call per frame.
 */
export function createPlanarShadowBatch(maxShadows = 24): PlanarShadowBatch {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 6, 32, 32, 30);
  grad.addColorStop(0, 'rgba(18, 16, 12, 0.55)');
  grad.addColorStop(0.65, 'rgba(18, 16, 12, 0.25)');
  grad.addColorStop(1, 'rgba(18, 16, 12, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);

  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;

  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const geo = new THREE.PlaneGeometry(1, 1);
  geo.rotateX(-Math.PI / 2);

  const mesh = new THREE.InstancedMesh(geo, mat, maxShadows);
  mesh.name = 'planar_shadows_instanced';
  mesh.userData.skipReflection = true;
  mesh.renderOrder = 1;
  mesh.frustumCulled = false;
  mesh.count = 0;

  const slots: ShadowSlot[] = [];
  const _dummy = new THREE.Object3D();

  const acquire = (_name?: string): PlanarShadowHandle => {
    const slot: ShadowSlot = {
      active: true,
      visible: false,
      x: 0,
      y: 0,
      z: 0,
      sx: 0,
      sz: 0,
    };
    slots.push(slot);

    return {
      get visible() {
        return slot.visible;
      },
      set visible(v: boolean) {
        slot.visible = v;
      },
      update: (cx, cz, radiusX, radiusZ, sunDirX, sunDirZ, sunElevation, bounds) => {
        const stretch = Math.max(0.25, Math.min(1.35, 1 / Math.max(0.35, sunElevation)));
        const offsetX = -sunDirX * 0.42 * stretch;
        const offsetZ = -sunDirZ * 0.42 * stretch;

        const desiredW = radiusX * (1.7 + stretch * 0.45);
        const desiredD = radiusZ * (1.7 + stretch * 0.45);

        const minX = Math.max(bounds.minX, cx + offsetX - desiredW * 0.5);
        const maxX = Math.min(bounds.maxX, cx + offsetX + desiredW * 0.5);
        const minZ = Math.max(bounds.minZ, cz + offsetZ - desiredD * 0.5);
        const maxZ = Math.min(bounds.maxZ, cz + offsetZ + desiredD * 0.5);

        const clampedW = maxX - minX;
        const clampedD = maxZ - minZ;

        if (clampedW <= 0.05 || clampedD <= 0.05) {
          slot.visible = false;
          return;
        }

        slot.visible = true;
        slot.x = (minX + maxX) * 0.5;
        slot.y = bounds.y + 0.025;
        slot.z = (minZ + maxZ) * 0.5;
        slot.sx = clampedW;
        slot.sz = clampedD;
      },
      dispose: () => {
        slot.active = false;
        slot.visible = false;
        const idx = slots.indexOf(slot);
        if (idx >= 0) slots.splice(idx, 1);
      },
    };
  };

  const commit = () => {
    let writeIdx = 0;
    for (let i = 0; i < slots.length && writeIdx < maxShadows; i++) {
      const s = slots[i];
      if (!s.active || !s.visible) continue;
      _dummy.position.set(s.x, s.y, s.z);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.set(s.sx, 1, s.sz);
      _dummy.updateMatrix();
      mesh.setMatrixAt(writeIdx++, _dummy.matrix);
    }
    mesh.count = writeIdx;
    mesh.visible = writeIdx > 0;
    if (writeIdx > 0) {
      mesh.instanceMatrix.needsUpdate = true;
    }
  };

  return {
    mesh,
    acquire,
    commit,
    dispose: () => {
      slots.length = 0;
      geo.dispose();
      mat.dispose();
      tex.dispose();
    },
  };
}
