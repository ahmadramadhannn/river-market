import * as THREE from 'three';
import { computeAtlasTileRect, type AtlasTileRect } from '../../shared/baking';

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
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  maxAniso: number
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = Math.min(8, maxAniso);
  tex.needsUpdate = true;
  return tex;
}

function createWoodTexture(base: string, line: string, knot: string, planks = 6): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 256, 256);
  const h = 256 / planks;
  for (let i = 0; i < planks; i++) {
    const y = i * h;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.045)';
    ctx.fillRect(0, y, 256, h);
    ctx.fillStyle = line;
    ctx.fillRect(0, y, 256, 2);
    // Grain streaks
    ctx.strokeStyle = 'rgba(0,0,0,0.08)';
    ctx.lineWidth = 1;
    for (let g = 0; g < 6; g++) {
      ctx.beginPath();
      const gy = y + 5 + g * (h / 7);
      ctx.moveTo(0, gy);
      ctx.bezierCurveTo(85, gy + (g % 2 === 0 ? 2 : -2), 170, gy - 2, 256, gy);
      ctx.stroke();
    }
    // Occasional knot
    ctx.fillStyle = knot;
    ctx.beginPath();
    ctx.ellipse(((i * 67 + 40) % 210) + 20, y + h * 0.5, 5, 2.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  return c;
}

function createBambooTexture(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(128, 128);
  ctx.fillStyle = '#c8aa74';
  ctx.fillRect(0, 0, 128, 128);
  const step = 16;
  for (let y = 0; y < 128; y += step) {
    for (let x = 0; x < 128; x += step) {
      const alt = ((x + y) / step) % 2 === 0;
      ctx.fillStyle = alt ? '#d5b984' : '#b89861';
      ctx.fillRect(x + 1, y + 1, step - 2, step - 2);
      ctx.strokeStyle = 'rgba(72,49,21,0.3)';
      ctx.strokeRect(x, y, step, step);
    }
  }
  return c;
}

function createCorrugatedTexture(base: string, dark: string): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(128, 128);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 128, 128);
  for (let x = 0; x < 128; x += 8) {
    ctx.fillStyle = dark;
    ctx.fillRect(x, 0, 3, 128);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(x + 4, 0, 2, 128);
  }
  return c;
}

function createGrassTexture(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#628a49';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 480; i++) {
    const x = (i * 53) % 256;
    const y = (i * 97) % 256;
    ctx.fillStyle = i % 3 === 0 ? '#557b3e' : i % 3 === 1 ? '#6f9653' : '#7ea15b';
    ctx.fillRect(x, y, 4 + (i % 5), 4 + (i % 4));
  }
  return c;
}

function createRoadTexture(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#4e5256';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 400; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.07)';
    ctx.fillRect((i * 71) % 256, (i * 43) % 256, 3, 3);
  }
  // Subtle worn dashed line
  ctx.fillStyle = 'rgba(235, 224, 192, 0.55)';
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
  const [c, ctx] = makeCanvas(128, 128);
  ctx.fillStyle = '#ebe4d6';
  ctx.fillRect(0, 0, 128, 128);
  const s = 32;
  for (let y = 0; y < 128; y += s) {
    for (let x = 0; x < 128; x += s) {
      ctx.fillStyle = ((x + y) / s) % 2 === 0 ? '#f2ece1' : '#e4dccb';
      ctx.fillRect(x + 1, y + 1, s - 2, s - 2);
      ctx.strokeStyle = 'rgba(110,95,78,0.22)';
      ctx.strokeRect(x, y, s, s);
    }
  }
  return c;
}

const ATLAS_SIZE = 1024;
const ATLAS_GRID = 4;
const ATLAS_PADDING = 16;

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

function createProceduralAtlasMaterial(
  atlasTex: THREE.CanvasTexture,
  tileSpan: number
): THREE.MeshStandardMaterial {
  const spanLit = tileSpan.toFixed(8);
  const maxGradLit = ((ATLAS_PADDING - 1) / ATLAS_SIZE).toFixed(8);

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: atlasTex,
    vertexColors: true,
    roughness: 1.0,
    metalness: 1.0,
  });

  mat.customProgramCacheKey = () => 'river-market-procedural-atlas-v1';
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

export function createMaterialPalette(maxAniso: number): MaterialPalette {
  const textures: THREE.Texture[] = [];
  const materials: THREE.Material[] = [];

  const regTex = (canvas: HTMLCanvasElement, rx: number, ry: number) => {
    const t = finalizeTexture(canvas, rx, ry, maxAniso);
    textures.push(t);
    return t;
  };
  const regMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const teakDarkCanvas = createWoodTexture('#5e3d24', '#3b2413', '#432814', 6);
  const teakMidCanvas = createWoodTexture('#8a5c36', '#5e3b1f', '#6b4425', 6);
  const teakLightCanvas = createWoodTexture('#b88b5a', '#8c6438', '#996f40', 8);
  const bambooCanvas = createBambooTexture();
  const zincCanvas = createCorrugatedTexture('#859298', '#66737a');
  const terraCanvas = createCorrugatedTexture('#a84d32', '#7d341f');
  const grassCanvas = createGrassTexture();
  const roadCanvas = createRoadTexture();
  const tileCanvas = createTileTexture();

  const teakDarkTex = regTex(teakDarkCanvas, 2, 2);
  const teakMidTex = regTex(teakMidCanvas, 2, 2);
  const teakLightTex = regTex(teakLightCanvas, 2, 2);
  const bambooTex = regTex(bambooCanvas, 3, 2);
  const zincTex = regTex(zincCanvas, 3, 2);
  const terraTex = regTex(terraCanvas, 3, 2);
  const grassTex = regTex(grassCanvas, 18, 18);
  const roadTex = regTex(roadCanvas, 1, 14);
  const tileTex = regTex(tileCanvas, 6, 4);

  const teakDark = regMat(new THREE.MeshStandardMaterial({ color: 0xffffff, map: teakDarkTex, roughness: 0.85, metalness: 0.02 }));
  const teakMid = regMat(new THREE.MeshStandardMaterial({ color: 0xffffff, map: teakMidTex, roughness: 0.8, metalness: 0.02 }));
  const teakLight = regMat(new THREE.MeshStandardMaterial({ color: 0xffffff, map: teakLightTex, roughness: 0.78, metalness: 0.02 }));
  const bamboo = regMat(new THREE.MeshStandardMaterial({ color: 0xffffff, map: bambooTex, roughness: 0.88, metalness: 0 }));
  const zincRoof = regMat(new THREE.MeshStandardMaterial({ color: 0xffffff, map: zincTex, roughness: 0.45, metalness: 0.42 }));
  const terracottaRoof = regMat(new THREE.MeshStandardMaterial({ color: 0xffffff, map: terraTex, roughness: 0.76, metalness: 0.05 }));
  const grass = regMat(new THREE.MeshStandardMaterial({ color: 0xffffff, map: grassTex, roughness: 0.95, metalness: 0 }));
  const asphalt = regMat(new THREE.MeshStandardMaterial({ color: 0xffffff, map: roadTex, roughness: 0.88, metalness: 0.04 }));
  const tileFloor = regMat(new THREE.MeshStandardMaterial({ color: 0xffffff, map: tileTex, roughness: 0.55, metalness: 0.04 }));

  // Pack all 9 static world/interior textures into one 1024x1024 4x4 padded atlas
  const [atlasCanvas, atlasCtx] = makeCanvas(ATLAS_SIZE, ATLAS_SIZE);
  const atlasTiles = new Map<THREE.Material, AtlasTileInfo>();
  const atlasEntries: Array<[THREE.MeshStandardMaterial, HTMLCanvasElement, number, number]> = [
    [teakDark, teakDarkCanvas, 2, 2],
    [teakMid, teakMidCanvas, 2, 2],
    [teakLight, teakLightCanvas, 2, 2],
    [bamboo, bambooCanvas, 3, 2],
    [zincRoof, zincCanvas, 3, 2],
    [terracottaRoof, terraCanvas, 3, 2],
    [grass, grassCanvas, 18, 18],
    [asphalt, roadCanvas, 1, 14],
    [tileFloor, tileCanvas, 6, 4],
  ];

  let tileSpan = (ATLAS_SIZE / ATLAS_GRID - ATLAS_PADDING * 2) / ATLAS_SIZE;
  atlasEntries.forEach(([mat, canvas, rx, ry], index) => {
    const rect = computeAtlasTileRect(index, ATLAS_GRID, ATLAS_SIZE, ATLAS_PADDING);
    tileSpan = rect.span;
    drawPaddedAtlasTile(atlasCtx, canvas, rect);
    atlasTiles.set(mat, {
      u0: rect.u0,
      v0: rect.v0,
      rx,
      ry,
      roughness: mat.roughness,
      metalness: mat.metalness,
    });
  });

  // Solid white tile lets flat-colored PBR materials share the same atlas batch as textured ones
  const [whiteCanvas, whiteCtx] = makeCanvas(64, 64);
  whiteCtx.fillStyle = '#ffffff';
  whiteCtx.fillRect(0, 0, 64, 64);
  const solidRect = computeAtlasTileRect(atlasEntries.length, ATLAS_GRID, ATLAS_SIZE, ATLAS_PADDING);
  tileSpan = solidRect.span;
  drawPaddedAtlasTile(atlasCtx, whiteCanvas, solidRect);
  const atlasSolidTile: AtlasTileInfo = {
    u0: solidRect.u0,
    v0: solidRect.v0,
    rx: 1,
    ry: 1,
    roughness: 1,
    metalness: 0,
  };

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

  const atlasMaterial = regMat(createProceduralAtlasMaterial(atlasTex, tileSpan));

  return {
    teakDark,
    teakMid,
    teakLight,
    bamboo,
    plasterWarm: regMat(new THREE.MeshStandardMaterial({ color: 0xeadfce, roughness: 0.9, metalness: 0 })),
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
    plasterSage: regMat(new THREE.MeshStandardMaterial({ color: 0xc6d3be, roughness: 0.9, metalness: 0 })),
    plasterTerracotta: regMat(new THREE.MeshStandardMaterial({ color: 0xdcb49a, roughness: 0.9, metalness: 0 })),
    plasterBlue: regMat(new THREE.MeshStandardMaterial({ color: 0xb7ccd6, roughness: 0.9, metalness: 0 })),
    atlasMaterial,
    atlasTiles,
    atlasSolidTile,
    dispose: () => {
      textures.forEach((t) => t.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
