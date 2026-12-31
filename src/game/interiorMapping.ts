import * as THREE from 'three';

/**
 * Single-draw-call parallax interior mapping for village & near-bank house windows.
 *
 * Uses a ray-box intersection against a virtual 3D room behind each window quad,
 * sampled from one deterministic 4x4 procedural canvas atlas (4 room styles x 4 faces).
 * All mapped windows across the entire map render in ONE InstancedMesh draw call.
 */

export const INTERIOR_ATLAS_SEED = 20260418;
export const INTERIOR_ATLAS_SIZE = 512;
export const INTERIOR_ATLAS_COLS = 4; // 0: back wall, 1: side wall, 2: ceiling, 3: floor
export const INTERIOR_ATLAS_ROWS = 4; // 0: living, 1: bedroom, 2: kitchen, 3: surau
export const INTERIOR_ROOM_STYLES = ['living', 'bedroom', 'kitchen', 'surau'] as const;
export type InteriorRoomStyle = (typeof INTERIOR_ROOM_STYLES)[number];

export interface InteriorWindowSpec {
  id: string;
  /** World-space matrix placing the window center at the outer glass plane, local +Z facing outward. */
  matrix: THREE.Matrix4;
  width: number;
  height: number;
  /** Optional explicit room theme (0..3). Otherwise chosen deterministically from window id. */
  styleIndex?: number;
  /** Depth multiplier relative to window size (default 1.0). */
  depthScale?: number;
}

export interface InteriorWindowsBuild {
  mesh: THREE.InstancedMesh;
  count: number;
  setNightGlow: (glow: number) => void;
  dispose: () => void;
}

/** Deterministic PRNG (Mulberry32) so interior artwork is identical on every load. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashWindowId(id: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/**
 * Computes a world-space transform for a window quad whose local +Z faces outward from a wall.
 */
export function computeInteriorWindowMatrix(
  base: THREE.Matrix4 | null,
  lx: number,
  ly: number,
  lz: number,
  yaw: number,
  width: number,
  height: number
): THREE.Matrix4 {
  const local = new THREE.Matrix4().compose(
    new THREE.Vector3(lx, ly, lz),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw),
    new THREE.Vector3(width, height, 1)
  );
  if (!base) return local;
  return new THREE.Matrix4().multiplyMatrices(base, local);
}

/** Maps a face-local UV in [0,1] into its padded atlas cell without bleeding. */
export function computeAtlasCellUv(
  faceU: number,
  faceV: number,
  col: number,
  row: number,
  atlasSize = INTERIOR_ATLAS_SIZE
): { u: number; v: number } {
  const cellW = 1 / INTERIOR_ATLAS_COLS;
  const cellH = 1 / INTERIOR_ATLAS_ROWS;
  const pad = 1.5 / atlasSize;
  const clampedU = Math.max(0, Math.min(1, faceU));
  const clampedV = Math.max(0, Math.min(1, faceV));
  return {
    u: col * cellW + pad + clampedU * (cellW - pad * 2),
    v: row * cellH + pad + clampedV * (cellH - pad * 2),
  };
}

function drawRoomCell(
  ctx: CanvasRenderingContext2D,
  col: number,
  row: number,
  size: number,
  rng: () => number
): void {
  const ox = col * size;
  // Canvas Y=0 is top, while WebGL flipY=true maps UV v=0 to bottom row.
  const oy = (INTERIOR_ATLAS_ROWS - 1 - row) * size;
  const s = size;

  ctx.save();
  ctx.beginPath();
  ctx.rect(ox, oy, s, s);
  ctx.clip();

  // Style palettes (authentic warm Indonesian kampung interiors)
  const palettes = [
    // 0: Living Room (Ruang Tamu)
    {
      wall: '#f2e4c8',
      wallShade: '#ddc9a2',
      trim: '#6a462c',
      accent: '#b85c38',
      floor: '#9a6d43',
      floorAlt: '#815733',
      ceil: '#d8c4a0',
      lamp: '#ffe4a3',
      rug: '#c9a66b',
    },
    // 1: Bedroom (Kamar)
    {
      wall: '#dce6d5',
      wallShade: '#b8c9b0',
      trim: '#5d422d',
      accent: '#4a7a78',
      floor: '#8b623f',
      floorAlt: '#754f30',
      ceil: '#e4dfd2',
      lamp: '#ffd88c',
      rug: '#8aa488',
    },
    // 2: Kitchen / Warung Nook (Dapur)
    {
      wall: '#f1dfcb',
      wallShade: '#d9be9f',
      trim: '#593b26',
      accent: '#c06a3e',
      floor: '#c9b79f',
      floorAlt: '#b09d84',
      ceil: '#cdb390',
      lamp: '#ffe8b0',
      rug: '#7b4f34',
    },
    // 3: Surau Prayer Hall
    {
      wall: '#f4f2e8',
      wallShade: '#d8d5c7',
      trim: '#2d6b4f',
      accent: '#d6a442',
      floor: '#2d6b4f',
      floorAlt: '#245840',
      ceil: '#ebe5d3',
      lamp: '#ffe18f',
      rug: '#1f543d',
    },
  ];
  const p = palettes[row % palettes.length];

  // Subtle wall/surface gradient
  const drawWallBase = (isBack: boolean) => {
    const grad = ctx.createLinearGradient(ox, oy, ox, oy + s);
    grad.addColorStop(0, p.wallShade);
    grad.addColorStop(0.22, p.wall);
    grad.addColorStop(0.75, p.wall);
    grad.addColorStop(1, p.wallShade);
    ctx.fillStyle = grad;
    ctx.fillRect(ox, oy, s, s);

    // Subtle vertical woven/plaster grain
    for (let i = 0; i < 18; i++) {
      const gx = ox + Math.floor(rng() * s);
      ctx.fillStyle = rng() > 0.5 ? 'rgba(90,65,40,0.035)' : 'rgba(255,250,240,0.045)';
      ctx.fillRect(gx, oy, 2, s);
    }

    // Timber baseboard / wainscoting
    ctx.fillStyle = p.trim;
    ctx.fillRect(ox, oy + s * 0.78, s, s * 0.22);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(ox, oy + s * 0.78, s, 2);

    // Crown moulding at ceiling seam
    ctx.fillStyle = p.trim;
    ctx.fillRect(ox, oy, s, s * 0.06);

    if (row === 2 && isBack) {
      // Warm ceramic tile backsplash in kitchen
      ctx.fillStyle = '#e8dfd1';
      ctx.fillRect(ox, oy + s * 0.44, s, s * 0.24);
      ctx.strokeStyle = 'rgba(110,85,60,0.22)';
      ctx.lineWidth = 1;
      for (let ty = 0; ty <= 3; ty++) {
        ctx.beginPath();
        ctx.moveTo(ox, oy + s * 0.44 + ty * (s * 0.08));
        ctx.lineTo(ox + s, oy + s * 0.44 + ty * (s * 0.08));
        ctx.stroke();
      }
      for (let tx = 0; tx <= 6; tx++) {
        ctx.beginPath();
        ctx.moveTo(ox + (tx * s) / 6, oy + s * 0.44);
        ctx.lineTo(ox + (tx * s) / 6, oy + s * 0.68);
        ctx.stroke();
      }
    }
  };

  if (col === 0) {
    // BACK WALL
    drawWallBase(true);

    if (row === 0) {
      // Living room: framed batik painting + side calendar + teak cabinet with vase
      ctx.fillStyle = p.trim;
      ctx.fillRect(ox + s * 0.28, oy + s * 0.22, s * 0.34, s * 0.28);
      ctx.fillStyle = '#e8d7b6';
      ctx.fillRect(ox + s * 0.31, oy + s * 0.25, s * 0.28, s * 0.22);
      ctx.fillStyle = p.accent;
      ctx.beginPath();
      ctx.arc(ox + s * 0.45, oy + s * 0.36, s * 0.07, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#d4a34c';
      ctx.fillRect(ox + s * 0.33, oy + s * 0.39, s * 0.24, s * 0.05);

      // Wall calendar
      ctx.fillStyle = '#faf5ea';
      ctx.fillRect(ox + s * 0.72, oy + s * 0.24, s * 0.14, s * 0.2);
      ctx.fillStyle = p.accent;
      ctx.fillRect(ox + s * 0.72, oy + s * 0.24, s * 0.14, s * 0.06);

      // Low teak credenza / cabinet
      ctx.fillStyle = '#5a3a23';
      ctx.fillRect(ox + s * 0.14, oy + s * 0.64, s * 0.72, s * 0.36);
      ctx.fillStyle = '#7c5132';
      ctx.fillRect(ox + s * 0.18, oy + s * 0.68, s * 0.3, s * 0.22);
      ctx.fillRect(ox + s * 0.52, oy + s * 0.68, s * 0.3, s * 0.22);
      // Vase & small lamp on cabinet
      ctx.fillStyle = '#407470';
      ctx.fillRect(ox + s * 0.24, oy + s * 0.5, s * 0.08, s * 0.14);
      ctx.fillStyle = p.lamp;
      ctx.beginPath();
      ctx.arc(ox + s * 0.72, oy + s * 0.54, s * 0.08, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e8c070';
      ctx.fillRect(ox + s * 0.66, oy + s * 0.5, s * 0.12, s * 0.07);
    } else if (row === 1) {
      // Bedroom: framed picture + headboard + pillow + glowing bedside lamp
      ctx.fillStyle = p.trim;
      ctx.fillRect(ox + s * 0.32, oy + s * 0.18, s * 0.36, s * 0.22);
      ctx.fillStyle = '#f2e8d4';
      ctx.fillRect(ox + s * 0.35, oy + s * 0.21, s * 0.3, s * 0.16);
      ctx.fillStyle = '#52807a';
      ctx.fillRect(ox + s * 0.38, oy + s * 0.28, s * 0.24, s * 0.07);

      // Bed headboard
      ctx.fillStyle = '#5a3a23';
      ctx.fillRect(ox + s * 0.16, oy + s * 0.52, s * 0.56, s * 0.32);
      // Pillows
      ctx.fillStyle = '#f5efe3';
      ctx.fillRect(ox + s * 0.2, oy + s * 0.64, s * 0.22, s * 0.12);
      ctx.fillRect(ox + s * 0.45, oy + s * 0.64, s * 0.22, s * 0.12);
      // Blanket
      ctx.fillStyle = p.accent;
      ctx.fillRect(ox + s * 0.14, oy + s * 0.74, s * 0.6, s * 0.26);
      // Nightstand lamp glow
      const lg = ctx.createRadialGradient(ox + s * 0.82, oy + s * 0.56, 2, ox + s * 0.82, oy + s * 0.56, s * 0.26);
      lg.addColorStop(0, 'rgba(255, 226, 150, 0.95)');
      lg.addColorStop(0.45, 'rgba(255, 200, 100, 0.35)');
      lg.addColorStop(1, 'rgba(255, 200, 100, 0)');
      ctx.fillStyle = lg;
      ctx.fillRect(ox + s * 0.56, oy + s * 0.3, s * 0.44, s * 0.52);
      ctx.fillStyle = '#5a3a23';
      ctx.fillRect(ox + s * 0.75, oy + s * 0.66, s * 0.18, s * 0.34);
      ctx.fillStyle = '#f5cf78';
      ctx.fillRect(ox + s * 0.77, oy + s * 0.5, s * 0.14, s * 0.11);
    } else if (row === 2) {
      // Kitchen / Warung nook: shelves with spice jars + counter + kettle
      for (const sy of [0.22, 0.36]) {
        ctx.fillStyle = '#623f27';
        ctx.fillRect(ox + s * 0.14, oy + s * sy, s * 0.72, s * 0.04);
        const jarColors = ['#d16641', '#4f8259', '#e5b84b', '#4d7396', '#b84f3a'];
        for (let j = 0; j < 5; j++) {
          ctx.fillStyle = jarColors[(j + Math.floor(sy * 10)) % jarColors.length];
          ctx.fillRect(ox + s * (0.2 + j * 0.13), oy + s * (sy - 0.1), s * 0.075, s * 0.1);
          ctx.fillStyle = '#e8dfd0';
          ctx.fillRect(ox + s * (0.205 + j * 0.13), oy + s * (sy - 0.115), s * 0.065, s * 0.02);
        }
      }
      // Countertop
      ctx.fillStyle = '#5b3c25';
      ctx.fillRect(ox + s * 0.04, oy + s * 0.66, s * 0.92, s * 0.34);
      ctx.fillStyle = '#8d6442';
      ctx.fillRect(ox + s * 0.04, oy + s * 0.66, s * 0.92, s * 0.06);
      // Kettle & bowls
      ctx.fillStyle = '#d8dee0';
      ctx.fillRect(ox + s * 0.24, oy + s * 0.54, s * 0.14, s * 0.12);
      ctx.fillStyle = '#c85b3a';
      ctx.fillRect(ox + s * 0.58, oy + s * 0.58, s * 0.18, s * 0.08);
    } else {
      // Surau: arched green mihrab niche + gold trim + glowing lantern silhouette
      ctx.fillStyle = p.trim;
      ctx.beginPath();
      ctx.arc(ox + s * 0.5, oy + s * 0.42, s * 0.25, Math.PI, 0, false);
      ctx.lineTo(ox + s * 0.75, oy + s * 0.96);
      ctx.lineTo(ox + s * 0.25, oy + s * 0.96);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = p.accent;
      ctx.lineWidth = 3;
      ctx.stroke();

      ctx.fillStyle = '#e9e6d8';
      ctx.beginPath();
      ctx.arc(ox + s * 0.5, oy + s * 0.45, s * 0.18, Math.PI, 0, false);
      ctx.lineTo(ox + s * 0.68, oy + s * 0.96);
      ctx.lineTo(ox + s * 0.32, oy + s * 0.96);
      ctx.closePath();
      ctx.fill();

      // Hanging lantern glow in arch
      const lg = ctx.createRadialGradient(ox + s * 0.5, oy + s * 0.38, 2, ox + s * 0.5, oy + s * 0.38, s * 0.28);
      lg.addColorStop(0, 'rgba(255, 224, 130, 0.95)');
      lg.addColorStop(0.5, 'rgba(255, 200, 95, 0.25)');
      lg.addColorStop(1, 'rgba(255, 200, 95, 0)');
      ctx.fillStyle = lg;
      ctx.fillRect(ox + s * 0.2, oy + s * 0.1, s * 0.6, s * 0.56);
      ctx.fillStyle = p.accent;
      ctx.fillRect(ox + s * 0.49, oy, 2, s * 0.34);
      ctx.fillRect(ox + s * 0.45, oy + s * 0.33, s * 0.1, s * 0.12);
    }
  } else if (col === 1) {
    // SIDE WALL
    drawWallBase(false);
    if (row === 3) {
      // Surau side panels
      ctx.strokeStyle = p.accent;
      ctx.lineWidth = 2;
      ctx.strokeRect(ox + s * 0.16, oy + s * 0.18, s * 0.68, s * 0.52);
    } else {
      // Framed picture / wooden shelf / calendar accent on side wall
      ctx.fillStyle = p.trim;
      ctx.fillRect(ox + s * 0.26, oy + s * 0.24, s * 0.48, s * 0.28);
      ctx.fillStyle = row === 1 ? '#e2e9dc' : '#eadec6';
      ctx.fillRect(ox + s * 0.3, oy + s * 0.28, s * 0.4, s * 0.2);
      ctx.fillStyle = p.accent;
      ctx.fillRect(ox + s * 0.34, oy + s * 0.35, s * 0.32, s * 0.08);

      // Subtle side cabinet edge
      ctx.fillStyle = '#5f3f26';
      ctx.fillRect(ox + s * 0.14, oy + s * 0.72, s * 0.36, s * 0.28);
    }
  } else if (col === 2) {
    // CEILING with timber rafters + central warm lamp fixture
    ctx.fillStyle = p.ceil;
    ctx.fillRect(ox, oy, s, s);
    ctx.fillStyle = p.trim;
    for (let i = 0; i < 4; i++) {
      ctx.fillRect(ox + i * (s / 3) - 3, oy, 6, s);
    }
    const lg = ctx.createRadialGradient(ox + s * 0.5, oy + s * 0.5, 4, ox + s * 0.5, oy + s * 0.5, s * 0.46);
    lg.addColorStop(0, p.lamp);
    lg.addColorStop(0.28, 'rgba(255, 224, 150, 0.75)');
    lg.addColorStop(1, 'rgba(255, 220, 140, 0)');
    ctx.fillStyle = lg;
    ctx.fillRect(ox, oy, s, s);
    ctx.fillStyle = '#fff6db';
    ctx.beginPath();
    ctx.arc(ox + s * 0.5, oy + s * 0.5, s * 0.1, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // FLOOR (planks/tiles + woven tikar or prayer rug)
    const strips = row === 2 ? 4 : 6;
    for (let i = 0; i < strips; i++) {
      ctx.fillStyle = i % 2 === 0 ? p.floor : p.floorAlt;
      ctx.fillRect(ox, oy + (i * s) / strips, s, s / strips);
      if (row === 2) {
        for (let j = 0; j < strips; j++) {
          ctx.fillStyle = (i + j) % 2 === 0 ? p.floor : p.floorAlt;
          ctx.fillRect(ox + (j * s) / strips, oy + (i * s) / strips, s / strips, s / strips);
        }
      }
    }
    // Woven rug / tikar mat centered on floor
    ctx.fillStyle = p.rug;
    ctx.fillRect(ox + s * 0.18, oy + s * 0.22, s * 0.64, s * 0.56);
    ctx.strokeStyle = row === 3 ? p.accent : 'rgba(255,245,220,0.35)';
    ctx.lineWidth = 3;
    ctx.strokeRect(ox + s * 0.22, oy + s * 0.26, s * 0.56, s * 0.48);
  }

  ctx.restore();
}

export function createInteriorAtlasTexture(): THREE.CanvasTexture | THREE.DataTexture {
  if (typeof document === 'undefined') {
    const data = new Uint8Array(4 * 4 * 4);
    data.fill(200);
    const tex = new THREE.DataTexture(data, 4, 4, THREE.RGBAFormat);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  const cellSize = INTERIOR_ATLAS_SIZE / INTERIOR_ATLAS_COLS;
  const canvas = document.createElement('canvas');
  canvas.width = INTERIOR_ATLAS_SIZE;
  canvas.height = INTERIOR_ATLAS_SIZE;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const rng = mulberry32(INTERIOR_ATLAS_SEED);
    for (let row = 0; row < INTERIOR_ATLAS_ROWS; row++) {
      for (let col = 0; col < INTERIOR_ATLAS_COLS; col++) {
        drawRoomCell(ctx, col, row, cellSize, rng);
      }
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

const INTERIOR_VERT = /* glsl */ `
  #include <common>
  #include <fog_pars_vertex>

  attribute vec4 aRoomData; // x=style(0..3), y=litFactor(0..1), z=curtainTint(0..1), w=depthScale

  varying vec2 vUv;
  varying vec3 vRayDirLocal;
  varying vec3 vViewDirWorld;
  varying vec3 vNormalWorld;
  varying vec2 vWinSize;
  varying vec4 vRoomData;

  void main() {
    vUv = uv;
    vRoomData = aRoomData;

    mat4 instWorld = modelMatrix * instanceMatrix;
    vec3 colX = mat3(instWorld) * vec3(1.0, 0.0, 0.0);
    vec3 colY = mat3(instWorld) * vec3(0.0, 1.0, 0.0);
    float winW = max(0.05, length(colX));
    float winH = max(0.05, length(colY));
    vec3 axisX = colX / winW;
    vec3 axisY = colY / winH;
    vec3 axisZ = normalize(cross(axisX, axisY));

    vec4 worldPosition = instWorld * vec4(position, 1.0);
    vec3 toFrag = worldPosition.xyz - cameraPosition;

    vRayDirLocal = vec3(dot(toFrag, axisX), dot(toFrag, axisY), dot(toFrag, axisZ));
    vViewDirWorld = -normalize(toFrag);
    vNormalWorld = axisZ;
    vWinSize = vec2(winW, winH);

    vec4 mvPosition = viewMatrix * worldPosition;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const INTERIOR_FRAG = /* glsl */ `
  #include <common>
  #include <fog_pars_fragment>

  uniform sampler2D uAtlas;
  uniform float uNightGlow;

  varying vec2 vUv;
  varying vec3 vRayDirLocal;
  varying vec3 vViewDirWorld;
  varying vec3 vNormalWorld;
  varying vec2 vWinSize;
  varying vec4 vRoomData;

  vec2 cellUv(vec2 localUv, float col, float row) {
    float cell = 0.25;
    float pad = 1.5 / ${INTERIOR_ATLAS_SIZE.toFixed(1)};
    vec2 c = clamp(localUv, 0.0, 1.0);
    return vec2(
      col * cell + pad + c.x * (cell - pad * 2.0),
      row * cell + pad + c.y * (cell - pad * 2.0)
    );
  }

  void main() {
    float styleRow = floor(vRoomData.x + 0.5);
    float lit = vRoomData.y;
    float curtainSeed = vRoomData.z;
    float depthScale = vRoomData.w;

    // Room origin at window glass plane z=0; box spans x,y in [-1,1], z in [-1,0].
    vec3 ro = vec3(vUv * 2.0 - 1.0, 0.0);
    float roomW = max(0.55, vWinSize.x * 1.15);
    float roomH = max(0.55, vWinSize.y * 1.15);
    float roomD = 1.45 * max(roomW, roomH) * depthScale;

    // Safe negative z component so rays always enter the room interior
    vec3 rd = normalize(vec3(
      vRayDirLocal.x / (roomW * 0.5),
      vRayDirLocal.y / (roomH * 0.5),
      min(vRayDirLocal.z, -0.002) / roomD
    ));

    float tx = (rd.x > 0.0 ? (1.0 - ro.x) : (-1.0 - ro.x)) / (abs(rd.x) < 1e-4 ? 1e-4 : rd.x);
    float ty = (rd.y > 0.0 ? (1.0 - ro.y) : (-1.0 - ro.y)) / (abs(rd.y) < 1e-4 ? 1e-4 : rd.y);
    float tz = (-1.0 - ro.z) / rd.z;

    float tMin = min(tz, min(tx, ty));
    vec3 hit = ro + rd * tMin;

    float faceCol = 0.0;
    vec2 fuv = vec2(0.5);
    float faceLight = 1.0;

    if (tz <= tx && tz <= ty) {
      // Back wall
      faceCol = 0.0;
      fuv = hit.xy * 0.5 + 0.5;
      faceLight = 0.96;
    } else if (tx <= ty) {
      // Left or right side wall
      faceCol = 1.0;
      fuv = vec2(rd.x < 0.0 ? (hit.z + 1.0) : -hit.z, hit.y * 0.5 + 0.5);
      faceLight = rd.x < 0.0 ? 0.80 : 0.86;
    } else if (rd.y >= 0.0) {
      // Ceiling
      faceCol = 2.0;
      fuv = vec2(hit.x * 0.5 + 0.5, -hit.z);
      faceLight = 1.08;
    } else {
      // Floor
      faceCol = 3.0;
      fuv = vec2(hit.x * 0.5 + 0.5, hit.z + 1.0);
      faceLight = 0.72;
    }

    vec3 roomCol = texture2D(uAtlas, cellUv(fuv, faceCol, styleRow)).rgb;

    // 3D room corner ambient occlusion & depth darkening
    float depthAo = mix(1.0, 0.72, clamp(-hit.z, 0.0, 1.0));
    float seamX = 1.0 - pow(abs(fuv.x * 2.0 - 1.0), 6.0) * 0.24;
    float seamY = 1.0 - pow(abs(fuv.y * 2.0 - 1.0), 6.0) * 0.24;
    float ao = depthAo * seamX * seamY;

    // Day vs Night lighting balance (lit rooms glow warm amber at dusk/night)
    float dayBrightness = mix(0.46, 0.62, lit);
    float nightBrightness = mix(0.08, 1.48, lit);
    vec3 warmTint = mix(vec3(0.75, 0.82, 0.92), vec3(1.18, 0.92, 0.58), uNightGlow * lit);
    vec3 col = roomCol * ao * faceLight * mix(dayBrightness, nightBrightness, uNightGlow) * warmTint;

    // Soft glowing overhead lamp falloff near top-center of back room at night
    float lampDist = length(hit.xy - vec2(0.0, 0.65));
    float lampPool = exp(-lampDist * 1.9) * lit * mix(0.06, 0.55, uNightGlow);
    col += vec3(1.0, 0.78, 0.42) * lampPool;

    // Translucent side curtains inside glass plane (subtle kampung cloth texture)
    float curtainWave = sin(vUv.y * 18.0 + curtainSeed * 6.28) * 0.015;
    float curtainMask =
      smoothstep(0.24 + curtainWave, 0.14 + curtainWave, vUv.x) +
      smoothstep(0.76 - curtainWave, 0.86 - curtainWave, vUv.x);
    curtainMask = clamp(curtainMask, 0.0, 1.0) * (0.45 + 0.35 * (1.0 - vUv.y));
    vec3 curtainBase = mix(vec3(0.86, 0.78, 0.64), vec3(0.72, 0.80, 0.73), curtainSeed);
    vec3 curtainLit = curtainBase * mix(0.72, mix(0.18, 1.05, lit), uNightGlow);
    col = mix(col, curtainLit, curtainMask * 0.58);

    // Subtle timber window mullions + recessed outer frame shadow
    float edgeDist = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
    float innerShadow = smoothstep(0.0, 0.11, edgeDist);
    col *= mix(0.58, 1.0, innerShadow);

    float vMullion = 1.0 - smoothstep(0.025, 0.042, abs(vUv.x - 0.5));
    float hMullion = 1.0 - smoothstep(0.022, 0.038, abs(vUv.y - 0.52));
    float frameBar = clamp(max(vMullion, hMullion), 0.0, 1.0);
    vec3 mullionCol = vec3(0.14, 0.08, 0.05) * mix(1.0, 0.45, uNightGlow);
    col = mix(col, mullionCol, frameBar);

    // Fresnel sky reflection on glass pane (stronger in daytime, softer at night)
    float ndotv = max(dot(normalize(vNormalWorld), normalize(vViewDirWorld)), 0.0);
    float fresnel = pow(1.0 - ndotv, 3.0) * (1.0 - frameBar);
    vec3 skyReflect = mix(vec3(0.52, 0.70, 0.82), vec3(0.10, 0.14, 0.24), uNightGlow);
    col = mix(col, skyReflect, fresnel * mix(0.52, 0.18, uNightGlow));

    gl_FragColor = vec4(col, 1.0);

    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

export function buildInteriorWindowsMesh(specs: InteriorWindowSpec[]): InteriorWindowsBuild {
  const geo = new THREE.PlaneGeometry(1, 1);
  const atlas = createInteriorAtlasTexture();
  const uniforms = THREE.UniformsUtils.merge([
    THREE.UniformsLib.fog,
    {
      uAtlas: { value: atlas },
      uNightGlow: { value: 0 },
    },
  ]);

  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: INTERIOR_VERT,
    fragmentShader: INTERIOR_FRAG,
    fog: true,
    side: THREE.FrontSide,
  });

  const count = Math.max(0, specs.length);
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, count));
  mesh.name = 'village_interior_windows_instanced';
  mesh.count = count;
  mesh.castShadow = false;
  mesh.receiveShadow = false;

  const roomData = new Float32Array(Math.max(1, count) * 4);
  for (let i = 0; i < count; i++) {
    const spec = specs[i];
    mesh.setMatrixAt(i, spec.matrix);

    const h = hashWindowId(spec.id);
    const style =
      spec.styleIndex !== undefined
        ? Math.max(0, Math.min(INTERIOR_ATLAS_ROWS - 1, spec.styleIndex))
        : h % 3; // Houses pick living/bedroom/kitchen; surau sets styleIndex: 3
    // ~85% warmly lit at night, ~15% dim/resting for natural kampung variation
    const litRoll = ((h >>> 8) % 100) / 100;
    const lit = spec.styleIndex === 3 ? 1.0 : litRoll < 0.85 ? 0.65 + (litRoll / 0.85) * 0.35 : 0.08;
    const curtainTint = ((h >>> 16) % 100) / 100;
    const depthScale = spec.depthScale ?? 0.92 + (((h >>> 24) % 20) / 100);

    roomData[i * 4 + 0] = style;
    roomData[i * 4 + 1] = lit;
    roomData[i * 4 + 2] = curtainTint;
    roomData[i * 4 + 3] = depthScale;
  }

  geo.setAttribute('aRoomData', new THREE.InstancedBufferAttribute(roomData, 4));
  mesh.instanceMatrix.needsUpdate = true;
  if (count > 0) {
    mesh.computeBoundingSphere();
  }

  return {
    mesh,
    count,
    setNightGlow: (glow: number) => {
      mat.uniforms.uNightGlow.value = Math.max(0, Math.min(1, glow));
    },
    dispose: () => {
      geo.dispose();
      mat.dispose();
      atlas.dispose();
    },
  };
}
