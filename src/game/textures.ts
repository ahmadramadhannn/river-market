import * as THREE from 'three';
import { computeAtlasTileRect, type AtlasTileRect } from '../../shared/baking';
import { DECAL_KINDS, DECAL_TILE_INDICES, DECAL_TILE_ROUGHNESS, type DecalKind } from './models/decalPlan';
import {
  WORLD_ATLAS_COLORS,
  WORLD_ATLAS_GRID,
  WORLD_ATLAS_PADDING,
  WORLD_ATLAS_SEED,
  WORLD_ATLAS_SIZE,
  WORLD_ATLAS_TILE_INDICES,
  createAtlasPrng,
  deriveTileSeed,
  getWorldAtlasTileRect,
} from './proceduralAtlas';

export interface AtlasTileInfo {
  u0: number;
  v0: number;
  rx: number;
  ry: number;
  roughness: number;
  metalness: number;
}

export interface MaterialPalette {
  teakDark: THREE.MeshStandardMaterial;
  teakMid: THREE.MeshStandardMaterial;
  teakLight: THREE.MeshStandardMaterial;
  bamboo: THREE.MeshStandardMaterial;
  plasterWarm: THREE.MeshStandardMaterial;
  zincRoof: THREE.MeshStandardMaterial;
  terracottaRoof: THREE.MeshStandardMaterial;
  grass: THREE.MeshStandardMaterial;
  dirt: THREE.MeshStandardMaterial;
  asphalt: THREE.MeshStandardMaterial;
  concrete: THREE.MeshStandardMaterial;
  freezerMetal: THREE.MeshStandardMaterial;
  boatHull: THREE.MeshStandardMaterial;
  awningGreen: THREE.MeshStandardMaterial;
  awningAmber: THREE.MeshStandardMaterial;
  awningRed: THREE.MeshStandardMaterial;
  lanternGlow: THREE.MeshBasicMaterial;
  lampShade: THREE.MeshBasicMaterial;
  bikeRed: THREE.MeshStandardMaterial;
  tireRubber: THREE.MeshStandardMaterial;
  chrome: THREE.MeshStandardMaterial;
  palmTrunk: THREE.MeshStandardMaterial;
  palmLeaf: THREE.MeshStandardMaterial;
  reed: THREE.MeshStandardMaterial;
  crateWood: THREE.MeshStandardMaterial;
  tileFloor: THREE.MeshStandardMaterial;
  shelfMetal: THREE.MeshStandardMaterial;
  chillerGlass: THREE.MeshStandardMaterial;
  windowWarm: THREE.MeshBasicMaterial;
  plasterSage: THREE.MeshStandardMaterial;
  plasterTerracotta: THREE.MeshStandardMaterial;
  plasterBlue: THREE.MeshStandardMaterial;
  atlasMaterial: THREE.MeshStandardMaterial;
  atlasTiles: Map<THREE.Material, AtlasTileInfo>;
  atlasSolidTile: AtlasTileInfo;
  decalMaterial: THREE.MeshStandardMaterial;
  decalTiles: Record<DecalKind, AtlasTileInfo>;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function createWoodTexture(
  base: string,
  line: string,
  knot: string,
  planks: number,
  seed: number
): HTMLCanvasElement {
  const rand = createAtlasPrng(seed);
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 256, 256);
  const h = 256 / planks;
  for (let i = 0; i < planks; i++) {
    const y = i * h;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.045)';
    ctx.fillRect(0, y, 256, h);
    // Subtle seeded per-plank warmth variation keeping exact base hue
    const shade = (rand() - 0.5) * 0.08;
    ctx.fillStyle = shade > 0 ? `rgba(255,244,224,${shade.toFixed(3)})` : `rgba(28,16,8,${(-shade).toFixed(3)})`;
    ctx.fillRect(0, y, 256, h);

    // Horizontal plank seam + faint vertical butt joint
    ctx.fillStyle = line;
    ctx.fillRect(0, y, 256, 2);
    if (rand() > 0.35) {
      const jx = Math.floor(40 + rand() * 176);
      ctx.fillRect(jx, y, 1.5, h);
    }

    // Seeded wood grain streaks
    ctx.strokeStyle = 'rgba(0,0,0,0.08)';
    ctx.lineWidth = 1;
    for (let g = 0; g < 6; g++) {
      ctx.beginPath();
      const gy = y + 5 + g * (h / 7) + (rand() - 0.5) * 2;
      const w1 = (rand() - 0.5) * 5;
      const w2 = (rand() - 0.5) * 5;
      ctx.moveTo(0, gy);
      ctx.bezierCurveTo(85, gy + w1, 170, gy + w2, 256, gy);
      ctx.stroke();
    }

    // Occasional knot
    if (rand() > 0.25) {
      ctx.fillStyle = knot;
      ctx.beginPath();
      ctx.ellipse(22 + rand() * 212, y + h * (0.3 + rand() * 0.4), 4 + rand() * 3, 2 + rand() * 1.4, (rand() - 0.5) * 0.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return c;
}

function createBrickTexture(seed: number): HTMLCanvasElement {
  const rand = createAtlasPrng(seed);
  const { mortar, shades } = WORLD_ATLAS_COLORS.brick;
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = mortar;
  ctx.fillRect(0, 0, 256, 256);

  const rows = 8;
  const cols = 4;
  const rowH = 256 / rows;
  const colW = 256 / cols;
  const gap = 2;

  for (let r = 0; r < rows; r++) {
    const offset = r % 2 === 0 ? 0 : colW * 0.5;
    for (let col = -1; col <= cols; col++) {
      const bx = col * colW + offset;
      const by = r * rowH;
      ctx.fillStyle = shades[Math.floor(rand() * shades.length)];
      ctx.fillRect(bx + gap * 0.5, by + gap * 0.5, colW - gap, rowH - gap);

      // Faint top highlight + bottom shadow for tactile masonry
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.fillRect(bx + gap * 0.5, by + gap * 0.5, colW - gap, 2);
      ctx.fillStyle = 'rgba(90,78,66,0.08)';
      ctx.fillRect(bx + gap * 0.5, by + rowH - gap * 0.5 - 2, colW - gap, 2);

      // Tiny seeded surface specks
      for (let s = 0; s < 3; s++) {
        ctx.fillStyle = rand() > 0.5 ? 'rgba(90,78,66,0.06)' : 'rgba(255,255,255,0.14)';
        ctx.fillRect(bx + 4 + rand() * (colW - 10), by + 4 + rand() * (rowH - 10), 2 + rand() * 3, 1.5);
      }
    }
  }
  return c;
}

function createBambooTexture(seed: number): HTMLCanvasElement {
  const rand = createAtlasPrng(seed);
  const { base, light, dark, seam } = WORLD_ATLAS_COLORS.bamboo;
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 256, 256);
  const step = 32;
  for (let y = 0; y < 256; y += step) {
    for (let x = 0; x < 256; x += step) {
      const alt = ((x + y) / step) % 2 === 0;
      ctx.fillStyle = alt ? light : dark;
      ctx.fillRect(x + 1, y + 1, step - 2, step - 2);

      // Woven bamboo fiber direction (horizontal vs vertical alternating slats)
      ctx.strokeStyle = 'rgba(72,49,21,0.14)';
      ctx.lineWidth = 1;
      for (let k = 0; k < 4; k++) {
        ctx.beginPath();
        if (alt) {
          const fy = y + 4 + k * 7 + (rand() - 0.5) * 1.2;
          ctx.moveTo(x + 2, fy);
          ctx.lineTo(x + step - 2, fy);
        } else {
          const fx = x + 4 + k * 7 + (rand() - 0.5) * 1.2;
          ctx.moveTo(fx, y + 2);
          ctx.lineTo(fx, y + step - 2);
        }
        ctx.stroke();
      }

      // Subtle under-weave crease shading
      ctx.fillStyle = `rgba(72,49,21,${(0.08 + rand() * 0.05).toFixed(3)})`;
      if (alt) {
        ctx.fillRect(x + 1, y + 1, 3, step - 2);
        ctx.fillRect(x + step - 4, y + 1, 3, step - 2);
      } else {
        ctx.fillRect(x + 1, y + 1, step - 2, 3);
        ctx.fillRect(x + 1, y + step - 4, step - 2, 3);
      }

      ctx.strokeStyle = seam;
      ctx.strokeRect(x, y, step, step);
    }
  }
  return c;
}

function createCorrugatedTexture(base: string, dark: string, seed: number): HTMLCanvasElement {
  const rand = createAtlasPrng(seed);
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 16) {
    ctx.fillStyle = dark;
    ctx.fillRect(x, 0, 6, 256);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(x + 8, 0, 4, 256);
    // Subtle seeded weathering streaks along roof ribs
    if (rand() > 0.35) {
      ctx.fillStyle = `rgba(0,0,0,${(0.03 + rand() * 0.04).toFixed(3)})`;
      ctx.fillRect(x + 2, rand() * 140, 3, 40 + rand() * 90);
    }
  }
  // Faint horizontal roof sheet lap seam
  ctx.fillStyle = 'rgba(0,0,0,0.08)';
  ctx.fillRect(0, 126, 256, 3);
  return c;
}

function createGrassTexture(seed: number): HTMLCanvasElement {
  const rand = createAtlasPrng(seed);
  const { base, shades } = WORLD_ATLAS_COLORS.grass;
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 480; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    ctx.fillStyle = shades[Math.floor(rand() * shades.length)];
    ctx.fillRect(x, y, 4 + rand() * 5, 4 + rand() * 4);
  }
  return c;
}

function createRoadTexture(seed: number): HTMLCanvasElement {
  const rand = createAtlasPrng(seed);
  const { base, stripe } = WORLD_ATLAS_COLORS.asphalt;
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 400; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.07)';
    ctx.fillRect(rand() * 256, rand() * 256, 3, 3);
  }
  // Subtle worn dashed line
  ctx.fillStyle = stripe;
  ctx.fillRect(122, 18, 12, 86);
  ctx.fillRect(122, 146, 12, 86);
  return c;
}

export function createSignTexture(title: string, subtitle: string, bg: string, fg: string, accent: string): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 192);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 192);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, 492, 172);
  ctx.fillStyle = fg;
  ctx.font = 'bold 42px "Fraunces", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 256, 78, 464);
  ctx.fillStyle = accent;
  ctx.font = '600 24px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(subtitle, 256, 136, 464);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createTileTexture(): HTMLCanvasElement {
  const { base, light, dark, seam } = WORLD_ATLAS_COLORS.tileFloor;
  const [c, ctx] = makeCanvas(128, 128);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 128, 128);
  const s = 32;
  for (let y = 0; y < 128; y += s) {
    for (let x = 0; x < 128; x += s) {
      ctx.fillStyle = ((x + y) / s) % 2 === 0 ? light : dark;
      ctx.fillRect(x + 1, y + 1, s - 2, s - 2);
      ctx.strokeStyle = seam;
      ctx.strokeRect(x, y, s, s);
    }
  }
  return c;
}

const ATLAS_SIZE = WORLD_ATLAS_SIZE;
const ATLAS_GRID = WORLD_ATLAS_GRID;
const ATLAS_PADDING = WORLD_ATLAS_PADDING;

function drawPaddedAtlasTile(
  ctx: CanvasRenderingContext2D,
  src: HTMLCanvasElement,
  rect: AtlasTileRect
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(rect.cellX, rect.cellY, rect.cellSize, rect.cellSize);
  ctx.clip();
  const s = rect.innerSize;
  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      ctx.drawImage(src, rect.innerX + ox * s, rect.innerY + oy * s, s, s);
    }
  }
  ctx.restore();
}

function decalPrng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hexRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Propagate RGB from opaque neighbors into transparent pixels (alpha untouched) to prevent dark mip fringes. */
function bleedTransparentRgb(c: HTMLCanvasElement): void {
  const ctx = c.getContext('2d')!;
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  const w = c.width;
  const h = c.height;
  let mask = new Uint8Array(w * h);
  let next = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) mask[i] = d[i * 4 + 3] > 0 ? 1 : 0;

  for (let pass = 0; pass < 12; pass++) {
    next.set(mask);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        if (mask[i]) continue;
        const nbrs = [i - 1, i + 1, i - w, i + w];
        let r = 0;
        let g = 0;
        let b = 0;
        let count = 0;
        for (const n of nbrs) {
          if (mask[n]) {
            r += d[n * 4];
            g += d[n * 4 + 1];
            b += d[n * 4 + 2];
            count++;
          }
        }
        if (count > 0) {
          d[i * 4] = r / count;
          d[i * 4 + 1] = g / count;
          d[i * 4 + 2] = b / count;
          next[i] = 1;
        }
      }
    }
    const tmp = mask;
    mask = next;
    next = tmp;
  }
  ctx.putImageData(img, 0, 0);
}

function createDecalTileCanvas(kind: DecalKind): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(256, 256);

  if (kind === 'moss') {
    const rnd = decalPrng(7101);
    const palette = ['#4b6b2d', '#3d5922', '#6c8a3c', '#7d9849', '#577834'];
    for (let i = 0; i < 34; i++) {
      const a = rnd() * Math.PI * 2;
      const r = Math.sqrt(rnd()) * 58;
      const cx = 128 + Math.cos(a) * r;
      const cy = 128 + Math.sin(a) * r * 0.85;
      const rad = 16 + rnd() * 32;
      const [rr, gg, bb] = hexRgb(palette[i % palette.length]);
      const alpha = 0.34 + rnd() * 0.3;
      const g = ctx.createRadialGradient(cx, cy, rad * 0.1, cx, cy, rad);
      g.addColorStop(0, `rgba(${rr},${gg},${bb},${alpha.toFixed(3)})`);
      g.addColorStop(0.65, `rgba(${rr},${gg},${bb},${(alpha * 0.55).toFixed(3)})`);
      g.addColorStop(1, `rgba(${rr},${gg},${bb},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
    }
    for (let i = 0; i < 170; i++) {
      const a = rnd() * Math.PI * 2;
      const r = Math.sqrt(rnd()) * 78;
      ctx.fillStyle = rnd() > 0.5 ? 'rgba(42,66,24,0.35)' : 'rgba(134,164,74,0.32)';
      ctx.beginPath();
      ctx.arc(128 + Math.cos(a) * r, 128 + Math.sin(a) * r * 0.85, 1.2 + rnd() * 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (kind === 'stain') {
    const rnd = decalPrng(7202);
    const palette = ['#3b2f22', '#4c3c2b', '#2f261c', '#574631'];
    for (let i = 0; i < 16; i++) {
      const a = rnd() * Math.PI * 2;
      const r = Math.sqrt(rnd()) * 24;
      const cx = 128 + Math.cos(a) * r;
      const cy = 128 + Math.sin(a) * r;
      const rad = 26 + rnd() * 42;
      const [rr, gg, bb] = hexRgb(palette[i % palette.length]);
      const alpha = 0.2 + rnd() * 0.2;
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
      g.addColorStop(0, `rgba(${rr},${gg},${bb},${alpha.toFixed(3)})`);
      g.addColorStop(0.6, `rgba(${rr},${gg},${bb},${(alpha * 0.6).toFixed(3)})`);
      g.addColorStop(1, `rgba(${rr},${gg},${bb},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
    }
  } else if (kind === 'leaves') {
    const rnd = decalPrng(7303);
    const colors = ['#b57d39', '#9e6c31', '#c79c45', '#828f3f', '#8c5c2d', '#a66d2e'];
    for (let i = 0; i < 24; i++) {
      const a = rnd() * Math.PI * 2;
      const r = Math.sqrt(rnd()) * 78;
      const x = 128 + Math.cos(a) * r;
      const y = 128 + Math.sin(a) * r * 0.9;
      const len = 18 + rnd() * 12;
      const wid = 5 + rnd() * 4;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rnd() * Math.PI * 2);
      ctx.globalAlpha = 0.82 + rnd() * 0.15;
      ctx.fillStyle = colors[i % colors.length];
      ctx.beginPath();
      ctx.moveTo(-len * 0.5, 0);
      ctx.quadraticCurveTo(0, -wid, len * 0.5, 0);
      ctx.quadraticCurveTo(0, wid, -len * 0.5, 0);
      ctx.fill();
      ctx.strokeStyle = 'rgba(70,45,18,0.45)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-len * 0.42, 0);
      ctx.lineTo(len * 0.42, 0);
      ctx.stroke();
      ctx.restore();
    }
  } else if (kind === 'crack') {
    const rnd = decalPrng(7404);
    const main: Array<[number, number]> = [];
    let y = 126;
    for (let x = 28; x <= 228; x += 16) {
      main.push([x, y]);
      y = 128 + Math.sin(x * 0.05) * 12 + (rnd() - 0.5) * 16;
      y = Math.max(88, Math.min(168, y));
    }
    const drawPath = (pts: Array<[number, number]>, w0: number, w1: number, style: string) => {
      ctx.strokeStyle = style;
      ctx.lineCap = 'round';
      for (let i = 0; i < pts.length - 1; i++) {
        const t = i / Math.max(1, pts.length - 1);
        ctx.lineWidth = w0 + (w1 - w0) * t;
        ctx.beginPath();
        ctx.moveTo(pts[i][0], pts[i][1]);
        ctx.lineTo(pts[i + 1][0], pts[i + 1][1]);
        ctx.stroke();
      }
    };
    drawPath(main.map(([px, py]) => [px + 1, py + 1.8] as [number, number]), 3, 1, 'rgba(255,248,232,0.2)');
    drawPath(main, 4.4, 1.2, 'rgba(32,24,18,0.74)');
    for (let b = 0; b < 5; b++) {
      const idx = 2 + Math.floor(rnd() * (main.length - 4));
      let [bx, by] = main[idx];
      const pts: Array<[number, number]> = [[bx, by]];
      const dir = rnd() > 0.5 ? 1 : -1;
      const steps = 3 + Math.floor(rnd() * 3);
      for (let s = 0; s < steps; s++) {
        bx += 6 + rnd() * 10;
        by += dir * (7 + rnd() * 9);
        bx = Math.max(26, Math.min(230, bx));
        by = Math.max(30, Math.min(226, by));
        pts.push([bx, by]);
      }
      drawPath(pts, 2.2, 0.7, 'rgba(38,29,21,0.6)');
    }
  } else if (kind === 'poster') {
    const g = ctx.createLinearGradient(60, 26, 60, 230);
    g.addColorStop(0, '#f8f3e6');
    g.addColorStop(1, '#ebe2ce');
    ctx.fillStyle = g;
    ctx.globalAlpha = 0.97;
    ctx.fillRect(60, 26, 136, 204);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = 'rgba(120,105,80,0.35)';
    ctx.lineWidth = 2;
    ctx.strokeRect(61, 27, 134, 202);

    ctx.fillStyle = '#c04637';
    ctx.fillRect(68, 36, 120, 34);
    ctx.fillStyle = 'rgba(255,248,236,0.92)';
    ctx.fillRect(76, 43, 86, 8);
    ctx.fillRect(76, 57, 58, 5);

    ctx.fillStyle = 'rgba(48,54,60,0.78)';
    const widths = [104, 114, 92, 110, 78, 106, 66];
    widths.forEach((w, i) => ctx.fillRect(74, 84 + i * 13, w, 5));

    ctx.strokeStyle = 'rgba(44,107,99,0.8)';
    ctx.lineWidth = 3;
    ctx.strokeRect(74, 184, 30, 26);
    ctx.fillStyle = 'rgba(48,54,60,0.65)';
    ctx.fillRect(112, 188, 72, 5);
    ctx.fillRect(112, 199, 52, 5);

    ctx.fillStyle = 'rgba(40,40,40,0.7)';
    for (let x = 74; x < 186; x += 4) {
      if (x % 12 !== 2) ctx.fillRect(x, 216, 2, 8);
    }
    ctx.fillStyle = 'rgba(232,220,178,0.68)';
    ctx.save();
    ctx.translate(68, 30);
    ctx.rotate(-0.5);
    ctx.fillRect(-13, -5, 26, 10);
    ctx.restore();
    ctx.save();
    ctx.translate(188, 30);
    ctx.rotate(0.5);
    ctx.fillRect(-13, -5, 26, 10);
    ctx.restore();
  } else if (kind === 'chalk') {
    const rnd = decalPrng(7606);
    const chalkLine = (x1: number, y1: number, x2: number, y2: number) => {
      for (let p = 0; p < 3; p++) {
        ctx.strokeStyle = `rgba(252,250,242,${(0.28 + p * 0.14).toFixed(2)})`;
        ctx.lineWidth = 5.5 - p * 1.3;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x1 + (rnd() - 0.5) * 2.2, y1 + (rnd() - 0.5) * 2.2);
        ctx.lineTo(x2 + (rnd() - 0.5) * 2.2, y2 + (rnd() - 0.5) * 2.2);
        ctx.stroke();
      }
    };
    const chalkRect = (x: number, y: number, w: number, h: number) => {
      chalkLine(x, y, x + w, y);
      chalkLine(x + w, y, x + w, y + h);
      chalkLine(x + w, y + h, x, y + h);
      chalkLine(x, y + h, x, y);
    };
    chalkRect(104, 192, 48, 32);
    chalkRect(80, 158, 46, 32);
    chalkRect(130, 158, 46, 32);
    chalkRect(104, 124, 48, 32);
    chalkRect(80, 90, 46, 32);
    chalkRect(130, 90, 46, 32);
    chalkLine(80, 88, 176, 88);
    ctx.strokeStyle = 'rgba(252,250,242,0.65)';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(128, 88, 48, Math.PI, 0);
    ctx.stroke();
    for (const cy of [208, 140]) {
      ctx.strokeStyle = 'rgba(252,250,242,0.7)';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(128, cy, 7, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  bleedTransparentRgb(c);
  return c;
}

function createProceduralAtlasMaterial(
  atlasTex: THREE.CanvasTexture,
  tileSpan: number,
  decal = false
): THREE.MeshStandardMaterial {
  const spanLit = tileSpan.toFixed(8);
  const maxGradLit = ((ATLAS_PADDING - 1) / ATLAS_SIZE).toFixed(8);

  const mat = new THREE.MeshStandardMaterial(
    decal
      ? {
          color: 0xffffff,
          map: atlasTex,
          vertexColors: true,
          roughness: 1.0,
          metalness: 0.0,
          transparent: true,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -4,
          side: THREE.FrontSide,
        }
      : {
          color: 0xffffff,
          map: atlasTex,
          vertexColors: true,
          roughness: 1.0,
          metalness: 1.0,
        }
  );

  mat.customProgramCacheKey = () => (decal ? 'river-market-decal-atlas-v1' : 'river-market-procedural-atlas-v1');
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec4 aAtlasRect;
attribute vec2 aAtlasMat;
varying vec4 vAtlasRect;
varying vec2 vAtlasMat;
varying vec2 vAtlasUv;`
      )
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
vAtlasRect = aAtlasRect;
vAtlasMat = aAtlasMat;
#ifdef USE_MAP
  vAtlasUv = vMapUv;
#else
  vAtlasUv = vec2(0.0);
#endif`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec4 vAtlasRect;
varying vec2 vAtlasMat;
varying vec2 vAtlasUv;`
      )
      .replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
  vec4 sampledDiffuseColor = vec4(1.0);
  if (vAtlasRect.z > 0.0) {
    vec2 atlasTiled = vAtlasUv * vAtlasRect.zw;
    vec2 atlasLocalUv = vAtlasRect.xy + fract(atlasTiled) * ${spanLit};
    vec2 atlasDx = dFdx(atlasTiled) * ${spanLit};
    vec2 atlasDy = dFdy(atlasTiled) * ${spanLit};
    float maxAtlasGrad = ${maxGradLit};
    float dxLen = length(atlasDx);
    float dyLen = length(atlasDy);
    if (dxLen > maxAtlasGrad) atlasDx *= maxAtlasGrad / dxLen;
    if (dyLen > maxAtlasGrad) atlasDy *= maxAtlasGrad / dyLen;
    sampledDiffuseColor = textureGrad(map, atlasLocalUv, atlasDx, atlasDy);
  }
  diffuseColor *= sampledDiffuseColor;
#endif`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        'float roughnessFactor = vAtlasMat.x;'
      )
      .replace(
        '#include <metalnessmap_fragment>',
        'float metalnessFactor = vAtlasMat.y;'
      );
  };

  return mat;
}

interface CachedAtlasCanvasBundle {
  canvas: HTMLCanvasElement;
  tileSpan: number;
  rects: Record<keyof typeof WORLD_ATLAS_TILE_INDICES, AtlasTileRect>;
  decalTiles: Record<DecalKind, AtlasTileInfo>;
}

let cachedAtlasBundle: CachedAtlasCanvasBundle | null = null;
let atlasBuildCount = 0;

export function getWorldAtlasBuildCount(): number {
  return atlasBuildCount;
}

/** Generate and pack all procedural textures into one fixed-seed canvas atlas ONCE per session. */
function getOrBuildPackedAtlasCanvas(): CachedAtlasCanvasBundle {
  if (cachedAtlasBundle) return cachedAtlasBundle;

  const [atlasCanvas, atlasCtx] = makeCanvas(ATLAS_SIZE, ATLAS_SIZE);
  const rects = {} as Record<keyof typeof WORLD_ATLAS_TILE_INDICES, AtlasTileRect>;

  const tileCanvases: Record<keyof typeof WORLD_ATLAS_TILE_INDICES, HTMLCanvasElement> = {
    teakDark: createWoodTexture(
      WORLD_ATLAS_COLORS.teakDark.base,
      WORLD_ATLAS_COLORS.teakDark.line,
      WORLD_ATLAS_COLORS.teakDark.knot,
      WORLD_ATLAS_COLORS.teakDark.planks,
      deriveTileSeed(WORLD_ATLAS_SEED, 1)
    ),
    teakMid: createWoodTexture(
      WORLD_ATLAS_COLORS.teakMid.base,
      WORLD_ATLAS_COLORS.teakMid.line,
      WORLD_ATLAS_COLORS.teakMid.knot,
      WORLD_ATLAS_COLORS.teakMid.planks,
      deriveTileSeed(WORLD_ATLAS_SEED, 2)
    ),
    teakLight: createWoodTexture(
      WORLD_ATLAS_COLORS.teakLight.base,
      WORLD_ATLAS_COLORS.teakLight.line,
      WORLD_ATLAS_COLORS.teakLight.knot,
      WORLD_ATLAS_COLORS.teakLight.planks,
      deriveTileSeed(WORLD_ATLAS_SEED, 3)
    ),
    bamboo: createBambooTexture(deriveTileSeed(WORLD_ATLAS_SEED, 4)),
    zincRoof: createCorrugatedTexture(
      WORLD_ATLAS_COLORS.zincRoof.base,
      WORLD_ATLAS_COLORS.zincRoof.dark,
      deriveTileSeed(WORLD_ATLAS_SEED, 5)
    ),
    terracottaRoof: createCorrugatedTexture(
      WORLD_ATLAS_COLORS.terracottaRoof.base,
      WORLD_ATLAS_COLORS.terracottaRoof.dark,
      deriveTileSeed(WORLD_ATLAS_SEED, 6)
    ),
    grass: createGrassTexture(deriveTileSeed(WORLD_ATLAS_SEED, 7)),
    asphalt: createRoadTexture(deriveTileSeed(WORLD_ATLAS_SEED, 8)),
    tileFloor: createTileTexture(),
    solidWhite: (() => {
      const [wc, wctx] = makeCanvas(64, 64);
      wctx.fillStyle = '#ffffff';
      wctx.fillRect(0, 0, 64, 64);
      return wc;
    })(),
    brick: createBrickTexture(deriveTileSeed(WORLD_ATLAS_SEED, 11)),
  };

  let tileSpan = (Math.floor(ATLAS_SIZE / ATLAS_GRID) - ATLAS_PADDING * 2) / ATLAS_SIZE;
  (Object.keys(WORLD_ATLAS_TILE_INDICES) as Array<keyof typeof WORLD_ATLAS_TILE_INDICES>).forEach((key) => {
    const rect = getWorldAtlasTileRect(key);
    tileSpan = rect.span;
    drawPaddedAtlasTile(atlasCtx, tileCanvases[key], rect);
    rects[key] = rect;
  });

  // Pack the six decal motifs into reserved cells 10..15 of the SAME atlas canvas
  const decalTiles = {} as Record<DecalKind, AtlasTileInfo>;
  for (const kind of DECAL_KINDS) {
    const rect = computeAtlasTileRect(DECAL_TILE_INDICES[kind], ATLAS_GRID, ATLAS_SIZE, ATLAS_PADDING);
    drawPaddedAtlasTile(atlasCtx, createDecalTileCanvas(kind), rect);
    decalTiles[kind] = {
      u0: rect.u0,
      v0: rect.v0,
      rx: 1,
      ry: 1,
      roughness: DECAL_TILE_ROUGHNESS[kind],
      metalness: 0,
    };
  }

  atlasBuildCount += 1;
  cachedAtlasBundle = { canvas: atlasCanvas, tileSpan, rects, decalTiles };
  return cachedAtlasBundle;
}

/**
 * Shared-shader single-tile material reading straight from the ONE packed atlas texture
 * (no extra GPU CanvasTexture uploads, zero cross-tile mip bleeding on moving unbaked meshes).
 */
function createSingleTileAtlasMaterial(
  atlasTex: THREE.CanvasTexture,
  rect: AtlasTileRect,
  tileSpan: number,
  rx: number,
  ry: number,
  roughness: number,
  metalness: number
): THREE.MeshStandardMaterial {
  const spanLit = tileSpan.toFixed(8);
  const maxGradLit = ((ATLAS_PADDING - 1) / ATLAS_SIZE).toFixed(8);
  const uTileOrigin = { value: new THREE.Vector2(rect.u0, rect.v0) };
  const uTileRepeat = { value: new THREE.Vector2(rx, ry) };

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: atlasTex,
    roughness,
    metalness,
  });

  mat.customProgramCacheKey = () => 'river-market-atlas-tile-v1';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTileOrigin = uTileOrigin;
    shader.uniforms.uTileRepeat = uTileRepeat;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec2 uTileOrigin;
uniform vec2 uTileRepeat;`
      )
      .replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
  vec2 atlasTiled = vMapUv * uTileRepeat;
  vec2 atlasLocalUv = uTileOrigin + fract(atlasTiled) * ${spanLit};
  vec2 atlasDx = dFdx(atlasTiled) * ${spanLit};
  vec2 atlasDy = dFdy(atlasTiled) * ${spanLit};
  float maxAtlasGrad = ${maxGradLit};
  float dxLen = length(atlasDx);
  float dyLen = length(atlasDy);
  if (dxLen > maxAtlasGrad) atlasDx *= maxAtlasGrad / dxLen;
  if (dyLen > maxAtlasGrad) atlasDy *= maxAtlasGrad / dyLen;
  diffuseColor *= textureGrad(map, atlasLocalUv, atlasDx, atlasDy);
#endif`
      );
  };
  return mat;
}

export function createMaterialPalette(maxAniso: number): MaterialPalette {
  const textures: THREE.Texture[] = [];
  const materials: THREE.Material[] = [];

  const regMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // Generated ONCE on canvas using fixed seed, uploaded as ONE single GPU texture
  const bundle = getOrBuildPackedAtlasCanvas();
  const { canvas: atlasCanvas, tileSpan, rects, decalTiles } = bundle;

  const atlasTex = new THREE.CanvasTexture(atlasCanvas);
  atlasTex.colorSpace = THREE.SRGBColorSpace;
  atlasTex.wrapS = THREE.ClampToEdgeWrapping;
  atlasTex.wrapT = THREE.ClampToEdgeWrapping;
  atlasTex.generateMipmaps = true;
  atlasTex.minFilter = THREE.LinearMipmapLinearFilter;
  atlasTex.magFilter = THREE.LinearFilter;
  atlasTex.anisotropy = Math.min(8, maxAniso);
  atlasTex.needsUpdate = true;
  textures.push(atlasTex);

  const makeTileMat = (
    key: keyof typeof WORLD_ATLAS_TILE_INDICES,
    rx: number,
    ry: number,
    roughness: number,
    metalness: number
  ) => regMat(createSingleTileAtlasMaterial(atlasTex, rects[key], tileSpan, rx, ry, roughness, metalness));

  const teakDark = makeTileMat('teakDark', 2, 2, 0.85, 0.02);
  const teakMid = makeTileMat('teakMid', 2, 2, 0.8, 0.02);
  const teakLight = makeTileMat('teakLight', 2, 2, 0.78, 0.02);
  const bamboo = makeTileMat('bamboo', 3, 2, 0.88, 0);
  const zincRoof = makeTileMat('zincRoof', 3, 2, 0.45, 0.42);
  const terracottaRoof = makeTileMat('terracottaRoof', 3, 2, 0.76, 0.05);
  const grass = makeTileMat('grass', 18, 18, 0.95, 0);
  const asphalt = makeTileMat('asphalt', 1, 14, 0.88, 0.04);
  const tileFloor = makeTileMat('tileFloor', 6, 4, 0.55, 0.04);

  // Plaster walls preserve their exact existing colors while sampling the subtle neutral brick tile
  const plasterWarm = regMat(new THREE.MeshStandardMaterial({ color: 0xeadfce, roughness: 0.9, metalness: 0 }));
  const plasterSage = regMat(new THREE.MeshStandardMaterial({ color: 0xc6d3be, roughness: 0.9, metalness: 0 }));
  const plasterTerracotta = regMat(new THREE.MeshStandardMaterial({ color: 0xdcb49a, roughness: 0.9, metalness: 0 }));
  const plasterBlue = regMat(new THREE.MeshStandardMaterial({ color: 0xb7ccd6, roughness: 0.9, metalness: 0 }));

  const atlasTiles = new Map<THREE.Material, AtlasTileInfo>();
  const registerTile = (
    mat: THREE.MeshStandardMaterial,
    key: keyof typeof WORLD_ATLAS_TILE_INDICES,
    rx: number,
    ry: number
  ) => {
    const r = rects[key];
    atlasTiles.set(mat, {
      u0: r.u0,
      v0: r.v0,
      rx,
      ry,
      roughness: mat.roughness,
      metalness: mat.metalness,
    });
  };

  registerTile(teakDark, 'teakDark', 2, 2);
  registerTile(teakMid, 'teakMid', 2, 2);
  registerTile(teakLight, 'teakLight', 2, 2);
  registerTile(bamboo, 'bamboo', 3, 2);
  registerTile(zincRoof, 'zincRoof', 3, 2);
  registerTile(terracottaRoof, 'terracottaRoof', 3, 2);
  registerTile(grass, 'grass', 18, 18);
  registerTile(asphalt, 'asphalt', 1, 14);
  registerTile(tileFloor, 'tileFloor', 6, 4);
  // Subtle brick masonry multiplied by each plaster wall's exact existing color
  registerTile(plasterWarm, 'brick', 2, 2);
  registerTile(plasterSage, 'brick', 2, 2);
  registerTile(plasterTerracotta, 'brick', 2, 2);
  registerTile(plasterBlue, 'brick', 2, 2);

  const solidRect = rects.solidWhite;
  const atlasSolidTile: AtlasTileInfo = {
    u0: solidRect.u0,
    v0: solidRect.v0,
    rx: 1,
    ry: 1,
    roughness: 1,
    metalness: 0,
  };

  const atlasMaterial = regMat(createProceduralAtlasMaterial(atlasTex, tileSpan));
  const decalMaterial = regMat(createProceduralAtlasMaterial(atlasTex, tileSpan, true));

  return {
    teakDark,
    teakMid,
    teakLight,
    bamboo,
    plasterWarm,
    zincRoof,
    terracottaRoof,
    grass,
    dirt: regMat(new THREE.MeshStandardMaterial({ color: 0x9b7e57, roughness: 0.95, metalness: 0 })),
    asphalt,
    concrete: regMat(new THREE.MeshStandardMaterial({ color: 0xb3b0a6, roughness: 0.86, metalness: 0.02 })),
    freezerMetal: regMat(new THREE.MeshStandardMaterial({ color: 0xd9e6ea, roughness: 0.28, metalness: 0.35 })),
    boatHull: regMat(new THREE.MeshStandardMaterial({ color: 0x6b4226, roughness: 0.74, metalness: 0.02 })),
    awningGreen: regMat(new THREE.MeshStandardMaterial({ color: 0x266b63, roughness: 0.86, metalness: 0 })),
    awningAmber: regMat(new THREE.MeshStandardMaterial({ color: 0xc97b25, roughness: 0.84, metalness: 0 })),
    awningRed: regMat(new THREE.MeshStandardMaterial({ color: 0xa63c2d, roughness: 0.84, metalness: 0 })),
    lanternGlow: regMat(new THREE.MeshBasicMaterial({ color: 0xffdd94 })),
    lampShade: regMat(new THREE.MeshBasicMaterial({ color: 0xfff0c4 })),
    bikeRed: regMat(new THREE.MeshStandardMaterial({ color: 0xb6382c, roughness: 0.32, metalness: 0.35 })),
    tireRubber: regMat(new THREE.MeshStandardMaterial({ color: 0x242424, roughness: 0.92, metalness: 0.04 })),
    chrome: regMat(new THREE.MeshStandardMaterial({ color: 0xcdd4d9, roughness: 0.22, metalness: 0.85 })),
    palmTrunk: regMat(new THREE.MeshStandardMaterial({ color: 0x7a5c3c, roughness: 0.92, metalness: 0 })),
    palmLeaf: regMat(new THREE.MeshStandardMaterial({ color: 0x457d3b, roughness: 0.78, metalness: 0, side: THREE.DoubleSide })),
    reed: regMat(new THREE.MeshStandardMaterial({ color: 0x5f8540, roughness: 0.86, metalness: 0, side: THREE.DoubleSide })),
    crateWood: regMat(new THREE.MeshStandardMaterial({ color: 0xab7c46, roughness: 0.84, metalness: 0 })),
    tileFloor,
    shelfMetal: regMat(new THREE.MeshStandardMaterial({ color: 0xd8dfd8, roughness: 0.42, metalness: 0.25 })),
    chillerGlass: regMat(new THREE.MeshStandardMaterial({ color: 0x99d6e0, roughness: 0.14, metalness: 0.2, transparent: true, opacity: 0.55 })),
    windowWarm: regMat(new THREE.MeshBasicMaterial({ color: 0xf4dca4 })),
    plasterSage,
    plasterTerracotta,
    plasterBlue,
    atlasMaterial,
    atlasTiles,
    atlasSolidTile,
    decalMaterial,
    decalTiles,
    dispose: () => {
      textures.forEach((t) => t.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
