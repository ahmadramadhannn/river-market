export interface BakedOccluderBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  strength?: number;
}

export interface VertexAoOptions {
  floorY?: number;
  contactHeight?: number;
  minAo?: number;
}

export interface ShadowCasterBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  height: number;
  opacity?: number;
  kind?: 'rect' | 'ellipse';
}

export interface ShadowMapBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Computes baked static ambient occlusion factor in [minAo, 1.0] for a single vertex.
 * Combines ground-contact darkening, downward soffit darkening, and proximity to nearby static boxes.
 * Pure & deterministic so it runs identically on all devices with zero per-frame GPU cost.
 */
export function computeBakedVertexAo(
  x: number,
  y: number,
  z: number,
  nx: number,
  ny: number,
  nz: number,
  occluders: ReadonlyArray<BakedOccluderBox>,
  options: VertexAoOptions = {}
): number {
  const floorY = options.floorY ?? 0.0;
  const contactHeight = options.contactHeight ?? 0.85;
  const minAo = options.minAo ?? 0.54;

  let ao = 1.0;

  // 1. Subtle ground-contact darkening near the terrain/deck seam
  const hAboveFloor = y - floorY;
  if (hAboveFloor >= -0.05 && hAboveFloor < contactHeight && ny < 0.75) {
    const t = clamp01(hAboveFloor / contactHeight);
    const contact = 0.78 + t * 0.22;
    ao = Math.min(ao, contact);
  }

  // 2. Gentle downward soffit / overhang darkening (eaves, undersides of verandas & shelves)
  if (ny < -0.25) {
    const under = clamp01((-ny - 0.25) / 0.75);
    ao *= 1.0 - under * 0.2;
  }

  // 3. Soft directional hemisphere balance so vertical walls stay slightly softer than roofs
  if (ny > 0.7) {
    ao = Math.min(1.0, ao + 0.03);
  }

  // 4. Overhead & side-crease occlusion from nearby static solid boxes
  let proximityDark = 0;
  for (let i = 0; i < occluders.length; i++) {
    const b = occluders[i];
    const strength = b.strength ?? 0.18;

    // Outside distance to occluder AABB along X/Z
    const dx = x < b.minX ? b.minX - x : x > b.maxX ? x - b.maxX : 0;
    const dz = z < b.minZ ? b.minZ - z : z > b.maxZ ? z - b.maxZ : 0;

    // Case A: Vertex sits directly beneath a raised roof/deck/overhang box
    if (dx <= 0.35 && dz <= 0.35 && y < b.minY + 0.15 && b.minY - y < 3.8) {
      const distY = Math.max(0, b.minY - y);
      const underFactor = (1 - clamp01(distY / 3.8)) * (ny > 0.3 ? 1.0 : 0.65);
      proximityDark = Math.max(proximityDark, strength * 0.95 * underFactor);
      continue;
    }

    // Case B: Horizontal crease where vertex sits near the side of a wall/building
    if (y >= b.minY - 0.15 && y <= b.maxY + 0.15) {
      const distXZ = Math.hypot(dx, dz);
      if (distXZ > 0.001 && distXZ < 1.15) {
        // Darken only surfaces loosely facing toward the occluder center
        const cx = (b.minX + b.maxX) * 0.5;
        const cz = (b.minZ + b.maxZ) * 0.5;
        const toCx = cx - x;
        const toCz = cz - z;
        const len = Math.hypot(toCx, toCz) || 1;
        const facing = (nx * toCx + nz * toCz) / len;
        if (facing > -0.25 || ny > 0.6) {
          const falloff = 1 - clamp01(distXZ / 1.15);
          proximityDark = Math.max(proximityDark, strength * falloff * 0.72);
        }
      }
    }
  }

  ao *= 1 - proximityDark;
  return Math.max(minAo, Math.min(1.0, ao));
}

/**
 * Computes soft baked ground shadow alpha [0, 0.45] at world (wx, wz)
 * projected slightly opposite the average tropical sun direction.
 */
export function computeGroundShadowAlpha(
  wx: number,
  wz: number,
  casters: ReadonlyArray<ShadowCasterBox>,
  sunOffsetX = -0.36,
  sunOffsetZ = -0.28
): number {
  let maxAlpha = 0;

  for (let i = 0; i < casters.length; i++) {
    const c = casters[i];
    const baseOpacity = c.opacity ?? 0.32;
    const shiftX = sunOffsetX * c.height;
    const shiftZ = sunOffsetZ * c.height;

    const minX = c.minX + Math.min(0, shiftX);
    const maxX = c.maxX + Math.max(0, shiftX);
    const minZ = c.minZ + Math.min(0, shiftZ);
    const maxZ = c.maxZ + Math.max(0, shiftZ);

    if (c.kind === 'ellipse') {
      const cx = (c.minX + c.maxX) * 0.5 + shiftX * 0.65;
      const cz = (c.minZ + c.maxZ) * 0.5 + shiftZ * 0.65;
      const rx = Math.max(0.25, (c.maxX - c.minX) * 0.5);
      const rz = Math.max(0.25, (c.maxZ - c.minZ) * 0.5);
      const nx = (wx - cx) / rx;
      const nz = (wz - cz) / rz;
      const d = Math.hypot(nx, nz);
      if (d < 1.35) {
        const edge = 1 - clamp01((d - 0.35) / 1.0);
        const soft = edge * edge * (3 - 2 * edge);
        maxAlpha = Math.max(maxAlpha, baseOpacity * soft);
      }
      continue;
    }

    // Feathered contact + cast shadow around rectangular building footprint
    const feather = 0.72;
    const dx = wx < minX ? minX - wx : wx > maxX ? wx - maxX : 0;
    const dz = wz < minZ ? minZ - wz : wz > maxZ ? wz - maxZ : 0;
    const dist = Math.hypot(dx, dz);
    if (dist < feather) {
      const t = 1 - clamp01(dist / feather);
      const soft = t * t * (3 - 2 * t);
      maxAlpha = Math.max(maxAlpha, baseOpacity * soft);
    }
  }

  return Math.min(0.45, maxAlpha);
}

/**
 * Generates an RGBA pixel buffer (for CanvasTexture / DataTexture) containing all baked
 * static ground contact and soft directional shadows across the given world bounds.
 */
export function bakeGroundShadowPixels(
  width: number,
  height: number,
  bounds: ShadowMapBounds,
  casters: ReadonlyArray<ShadowCasterBox>,
  sunOffsetX = -0.36,
  sunOffsetZ = -0.28
): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  const spanX = bounds.maxX - bounds.minX;
  const spanZ = bounds.maxZ - bounds.minZ;

  for (let py = 0; py < height; py++) {
    const v = (py + 0.5) / height;
    const wz = bounds.minZ + v * spanZ;
    for (let px = 0; px < width; px++) {
      const u = (px + 0.5) / width;
      const wx = bounds.minX + u * spanX;
      const alpha = computeGroundShadowAlpha(wx, wz, casters, sunOffsetX, sunOffsetZ);
      const idx = (py * width + px) * 4;
      // Warm dark tropical earth/umber shadow tint (never sterile pure black)
      data[idx] = 24;
      data[idx + 1] = 22;
      data[idx + 2] = 16;
      data[idx + 3] = Math.round(alpha * 255);
    }
  }

  return data;
}

export interface SolidMaterialProps {
  hasMap: boolean;
  transparent: boolean;
  metalness: number;
  roughness: number;
  isDoubleSide: boolean;
  isEmissive?: boolean;
}

/**
 * Returns true when a MeshStandardMaterial can be safely collapsed into a single shared
 * vertex-colored matte batch without changing its visual appearance or UV mapping.
 */
export function isMergeableSolidMatteMaterial(props: SolidMaterialProps): boolean {
  if (props.hasMap || props.transparent || props.isDoubleSide || props.isEmissive) {
    return false;
  }
  return props.metalness <= 0.15 && props.roughness >= 0.65;
}

export interface AtlasTileRect {
  /** Pixel X origin of the full padded cell */
  cellX: number;
  /** Pixel Y origin of the full padded cell */
  cellY: number;
  /** Pixel size of the full padded cell */
  cellSize: number;
  /** Pixel X origin of inner usable tile */
  innerX: number;
  /** Pixel Y origin of inner usable tile */
  innerY: number;
  /** Pixel size of inner usable tile */
  innerSize: number;
  /** Normalized WebGL UV origin U (left edge of inner tile) */
  u0: number;
  /** Normalized WebGL UV origin V (bottom edge of inner tile, flipY=true) */
  v0: number;
  /** Normalized UV span of inner tile */
  span: number;
}

/**
 * Computes pixel and normalized WebGL UV coordinates for a tile inside a padded square
 * texture atlas so mipmaps and bilinear filtering never bleed across neighboring tiles.
 */
export function computeAtlasTileRect(
  index: number,
  gridCols = 4,
  atlasSize = 1024,
  paddingPx = 16
): AtlasTileRect {
  const cellSize = Math.floor(atlasSize / gridCols);
  const col = index % gridCols;
  const row = Math.floor(index / gridCols);
  const cellX = col * cellSize;
  const cellY = row * cellSize;
  const innerX = cellX + paddingPx;
  const innerY = cellY + paddingPx;
  const innerSize = cellSize - paddingPx * 2;
  const u0 = innerX / atlasSize;
  // flipY=true maps canvas bottom of inner tile (innerY + innerSize) to WebGL V origin
  const v0 = 1 - (innerY + innerSize) / atlasSize;
  const span = innerSize / atlasSize;
  return { cellX, cellY, cellSize, innerX, innerY, innerSize, u0, v0, span };
}


