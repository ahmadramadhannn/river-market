import * as THREE from 'three';
import type { ModelBuild } from './shopBoat';
import { buildMergedStaticGroup, createBox, type StaticPartSpec } from '../geometryMerge';
import { createSignTexture, type MaterialPalette } from '../textures';
import { SUPPLIER_WORLD } from '../../../shared/supplierLocations';
import {
  FARMER_BARN,
  FARMER_CRATE_STACKS,
  FARMER_COUNTER_BOX,
  FARMER_FIELD_BOUNDS,
  FARMER_GATE,
  FARMER_SHADE_TREES,
  FARMER_SHED,
  FARMER_SHOP_TABLES,
  PASAR_COUNTER_BOX,
  PASAR_EAVE_POSTS,
  PASAR_HALL,
  PASAR_STALLS,
  buildSupplierCompoundColliders,
  buildSupplierShopInteraction,
} from './supplierPlan';

function makePlaceSign(
  parent: THREE.Group,
  title: string,
  subtitle: string,
  bg: string,
  accent: string,
  w: number,
  h: number,
  x: number,
  y: number,
  z: number
): () => void {
  const tex = createSignTexture(title, subtitle, bg, '#faf7f2', accent);
  tex.anisotropy = 4;
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.72, metalness: 0.0 });
  const mesh = new THREE.Mesh(createBox(w, h, 0.1), mat);
  mesh.position.set(x, y, z);
  mesh.name = `supplier_sign_${title}`;
  parent.add(mesh);
  return () => {
    mesh.geometry.dispose();
    tex.dispose();
    mat.dispose();
  };
}

function addGableRoof(
  parts: StaticPartSpec[],
  material: THREE.Material,
  trimMat: THREE.Material,
  cx: number,
  cz: number,
  halfSpanZ: number,
  ridgeY: number,
  eaveY: number,
  width: number,
  name: string
): void {
  const dz = halfSpanZ;
  const dy = ridgeY - eaveY;
  const slopeLen = Math.hypot(dz, dy) + 0.14;
  const angle = Math.atan2(dy, dz);
  parts.push(
    {
      name: `${name}_roof_s`,
      geometry: createBox(width, 0.14, slopeLen),
      material,
      position: [cx, (ridgeY + eaveY) / 2, cz + dz / 2],
      rotation: [angle, 0, 0],
    },
    {
      name: `${name}_roof_n`,
      geometry: createBox(width, 0.14, slopeLen),
      material,
      position: [cx, (ridgeY + eaveY) / 2, cz - dz / 2],
      rotation: [-angle, 0, 0],
    },
    { name: `${name}_ridge`, geometry: createBox(width + 0.06, 0.18, 0.24), material: trimMat, position: [cx, ridgeY, cz] }
  );
}

function addCounter(
  parts: StaticPartSpec[],
  mat: MaterialPalette,
  c: { x: number; z: number; w: number; d: number; h: number },
  frontMat: THREE.Material
): void {
  parts.push(
    { name: 'counter_body', geometry: createBox(c.w - 0.2, c.h - 0.14, c.d - 0.1), material: mat.teakDark, position: [c.x, (c.h - 0.14) / 2, c.z] },
    { name: 'counter_top', geometry: createBox(c.w, 0.08, c.d), material: mat.teakMid, position: [c.x, c.h - 0.04, c.z] },
    { name: 'counter_banner', geometry: createBox(c.w - 0.24, 0.42, 0.05), material: frontMat, position: [c.x, 0.5, c.z + (c.d - 0.1) / 2 + 0.024] }
  );
}

function goodsMatFor(mat: MaterialPalette, kind: 'fruit' | 'veg' | 'pantry', slot: number): THREE.Material {
  if (kind === 'fruit') return [mat.awningAmber, mat.bikeRed, mat.palmLeaf][slot % 3];
  if (kind === 'veg') return [mat.palmLeaf, mat.bikeRed, mat.awningGreen][slot % 3];
  return [mat.concrete, mat.plasterBlue, mat.plasterTerracotta][slot % 3];
}

function addProduceCrates(
  parts: StaticPartSpec[],
  mat: MaterialPalette,
  cx: number,
  topY: number,
  cz: number,
  w: number,
  kind: 'fruit' | 'veg' | 'pantry',
  seed: number
): void {
  const count = w >= 2.4 ? 3 : 2;
  const spacing = (w - 0.6) / count;
  for (let i = 0; i < count; i++) {
    const x = cx - (w - 0.6) / 2 + spacing * (i + 0.5);
    parts.push(
      { name: `crate_${seed}_${i}`, geometry: createBox(spacing - 0.1, 0.2, 0.5), material: mat.crateWood, position: [x, topY + 0.1, cz] },
      { name: `produce_${seed}_${i}`, geometry: createBox(spacing - 0.18, 0.14, 0.42), material: goodsMatFor(mat, kind, i + seed), position: [x, topY + 0.24, cz] }
    );
  }
}

export function buildPasarPlace(mat: MaterialPalette): ModelBuild {
  const group = new THREE.Group();
  group.name = 'pasar_compound';
  const parts: StaticPartSpec[] = [];
  const { cx, cz, w, d, wallH } = PASAR_HALL;
  const leftX = cx - w / 2;
  const rightX = cx + w / 2;
  const backZ = cz - d / 2;
  const frontZ = cz + d / 2;

  // Open-front market pavilion walls (match supplierPlan colliders)
  parts.push(
    { name: 'pasar_wall_back', geometry: createBox(w, wallH, 0.3), material: mat.plasterWarm, position: [cx, wallH / 2, backZ] },
    { name: 'pasar_wall_left_low', geometry: createBox(0.3, 1.25, d), material: mat.plasterWarm, position: [leftX + 0.15, 0.625, cz] },
    { name: 'pasar_wall_right_low', geometry: createBox(0.3, 1.25, d), material: mat.plasterWarm, position: [rightX - 0.15, 0.625, cz] },
    { name: 'pasar_left_rail', geometry: createBox(0.16, 0.14, d), material: mat.teakDark, position: [leftX + 0.15, 3.35, cz] },
    { name: 'pasar_right_rail', geometry: createBox(0.16, 0.14, d), material: mat.teakDark, position: [rightX - 0.15, 3.35, cz] },
    { name: 'pasar_front_beam', geometry: createBox(w + 0.2, 0.2, 0.22), material: mat.teakDark, position: [cx, 3.62, -21.8] }
  );

  // Structural posts: front corners + mid-span eave posts + back corners
  for (const [px, pz] of [
    [leftX + 0.15, frontZ - 0.2],
    [rightX - 0.15, frontZ - 0.2],
    [leftX + 0.15, backZ + 0.2],
    [rightX - 0.15, backZ + 0.2],
    ...PASAR_EAVE_POSTS,
  ] as Array<[number, number]>) {
    parts.push({ name: `post_${px}_${pz}`, geometry: createBox(0.22, 3.65, 0.22), material: mat.teakDark, position: [px, 1.825, pz] });
  }

  addGableRoof(parts, mat.terracottaRoof, mat.teakDark, cx, cz, d / 2 + 0.5, 4.6, 3.45, w + 1.2, 'pasar_hall');
  // Red valance along front eave + rooftop billboard supports
  parts.push(
    { name: 'pasar_valance', geometry: createBox(w + 0.4, 0.3, 0.06), material: mat.awningRed, position: [cx, 3.38, -21.63] },
    { name: 'pasar_sign_back', geometry: createBox(6.9, 1.42, 0.12), material: mat.teakDark, position: [cx, 4.55, -21.78] },
    { name: 'pasar_sign_strut_l', geometry: createBox(0.16, 1.0, 0.16), material: mat.teakDark, position: [cx - 2.6, 3.85, -21.82] },
    { name: 'pasar_sign_strut_r', geometry: createBox(0.16, 1.0, 0.16), material: mat.teakDark, position: [cx + 2.6, 3.85, -21.82] }
  );

  addCounter(parts, mat, PASAR_COUNTER_BOX, mat.awningRed);
  addProduceCrates(parts, mat, PASAR_COUNTER_BOX.x, PASAR_COUNTER_BOX.h, PASAR_COUNTER_BOX.z, 3.6, 'fruit', 40);

  const canopyMat = (c: 'red' | 'amber' | 'green') =>
    c === 'red' ? mat.awningRed : c === 'amber' ? mat.awningAmber : mat.awningGreen;

  for (const s of PASAR_STALLS) {
    parts.push(
      { name: `${s.id}_top`, geometry: createBox(s.w, 0.08, s.d), material: mat.teakMid, position: [s.x, 0.86, s.z] },
      { name: `${s.id}_apron`, geometry: createBox(s.w - 0.14, 0.34, s.d - 0.14), material: mat.teakDark, position: [s.x, 0.66, s.z] }
    );
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        parts.push({
          name: `${s.id}_leg_${sx}_${sz}`,
          geometry: createBox(0.1, 0.82, 0.1),
          material: mat.teakDark,
          position: [s.x + sx * (s.w / 2 - 0.12), 0.41, s.z + sz * (s.d / 2 - 0.12)],
        });
      }
      // Canopy poles tucked inside table footprint (covered by table collider)
      parts.push({
        name: `${s.id}_pole_${sx}`,
        geometry: createBox(0.08, 2.55, 0.08),
        material: mat.bamboo,
        position: [s.x + sx * (s.w / 2 - 0.1), 1.275, s.z - s.d / 2 + 0.1],
      });
    }
    parts.push({
      name: `${s.id}_canopy`,
      geometry: createBox(s.w + 0.5, 0.09, s.d + 0.7),
      material: canopyMat(s.canopy),
      position: [s.x, 2.52, s.z - 0.05],
      rotation: [0.1, 0, 0],
    });
    addProduceCrates(parts, mat, s.x, 0.9, s.z, s.w - 0.1, s.goods, s.x * 10 + s.z);
  }

  // Sacks stacked against market back wall inside clerk area (non-blocking walkway decoration above slab? keep on floor along wall collider edge)
  for (let i = 0; i < 5; i++) {
    const sx = cx - 4.4 + i * 0.75;
    parts.push(
      { name: `rice_sack_a_${i}`, geometry: createBox(0.56, 0.52, 0.42), material: mat.concrete, position: [sx, 0.26, backZ + 0.42] },
      { name: `rice_sack_b_${i}`, geometry: createBox(0.48, 0.38, 0.38), material: mat.plasterWarm, position: [sx, 0.7, backZ + 0.4] }
    );
  }

  group.add(buildMergedStaticGroup('pasar_static', parts, true));
  const site = SUPPLIER_WORLD.pasar;
  const disposeSign = makePlaceSign(
    group,
    site.signTitle,
    site.signSubtitle,
    site.signBg,
    '#f4d35e',
    6.7,
    1.3,
    cx,
    4.55,
    -21.64
  );

  return {
    group,
    movingParts: [],
    colliders: buildSupplierCompoundColliders().filter(
      (c) => c.id.startsWith('pasar_')
    ),
    interactions: [buildSupplierShopInteraction('pasar')],
    dispose: disposeSign,
  };
}

function addShadeTree(parts: StaticPartSpec[], mat: MaterialPalette, x: number, z: number, seed: number): void {
  parts.push({
    name: `shade_trunk_${seed}`,
    geometry: new THREE.CylinderGeometry(0.22, 0.36, 3.2, 7),
    material: mat.palmTrunk,
    position: [x, 1.6, z],
  });
  const offsets: Array<[number, number, number, number]> = [
    [0, 4.3, 0, 2.35],
    [-1.35, 3.8, 0.6, 1.8],
    [1.3, 3.9, -0.5, 1.85],
    [0.2, 4.0, 1.3, 1.7],
  ];
  offsets.forEach(([ox, oy, oz, r], i) => {
    const crown = new THREE.IcosahedronGeometry(r, 1);
    parts.push({
      name: `shade_crown_${seed}_${i}`,
      geometry: crown,
      material: i % 2 === 0 ? mat.palmLeaf : mat.awningGreen,
      position: [x + ox, oy, z + oz],
      scale: [1, 0.78, 1],
    });
  });
}

export function buildFarmerPlace(mat: MaterialPalette): ModelBuild {
  const group = new THREE.Group();
  group.name = 'farmer_compound';
  const parts: StaticPartSpec[] = [];
  const { cx, cz, w, d, wallH } = FARMER_SHED;
  const leftX = cx - w / 2;
  const rightX = cx + w / 2;
  const backZ = cz - d / 2;
  const frontZ = cz + d / 2;

  parts.push(
    { name: 'farmer_wall_back', geometry: createBox(w, wallH, 0.3), material: mat.teakMid, position: [cx, wallH / 2, backZ] },
    { name: 'farmer_wall_left_low', geometry: createBox(0.3, 1.3, d), material: mat.teakMid, position: [leftX + 0.15, 0.65, cz] },
    { name: 'farmer_wall_right_low', geometry: createBox(0.3, 1.3, d), material: mat.teakMid, position: [rightX - 0.15, 0.65, cz] },
    { name: 'farmer_front_beam', geometry: createBox(w + 0.2, 0.22, 0.22), material: mat.teakDark, position: [cx, 3.35, frontZ - 0.15] },
    { name: 'farmer_green_valance', geometry: createBox(w + 0.8, 0.28, 0.06), material: mat.awningGreen, position: [cx, 3.2, -79.98] },
    { name: 'farmer_sign_back', geometry: createBox(7.1, 1.42, 0.12), material: mat.teakDark, position: [cx, 4.15, -80.36] },
    { name: 'farmer_sign_strut_l', geometry: createBox(0.16, 1.3, 0.16), material: mat.teakDark, position: [cx - 2.8, 3.5, -80.36] },
    { name: 'farmer_sign_strut_r', geometry: createBox(0.16, 1.3, 0.16), material: mat.teakDark, position: [cx + 2.8, 3.5, -80.36] }
  );

  for (const [px, pz] of [
    [leftX + 0.15, -80.85],
    [rightX - 0.15, -80.85],
    [leftX + 0.15, backZ + 0.2],
    [rightX - 0.15, backZ + 0.2],
  ] as Array<[number, number]>) {
    parts.push({ name: `farmer_post_${px}_${pz}`, geometry: createBox(0.22, 3.5, 0.22), material: mat.teakDark, position: [px, 1.75, pz] });
  }

  addGableRoof(parts, mat.zincRoof, mat.teakDark, cx, cz, d / 2 + 0.7, 4.35, 3.25, w + 1.2, 'farmer_shed');
  addCounter(parts, mat, FARMER_COUNTER_BOX, mat.awningGreen);
  addProduceCrates(parts, mat, FARMER_COUNTER_BOX.x, FARMER_COUNTER_BOX.h, FARMER_COUNTER_BOX.z, 3.2, 'veg', 71);

  for (const [idx, t] of FARMER_SHOP_TABLES.entries()) {
    parts.push(
      { name: `${t.id}_top`, geometry: createBox(t.w, 0.08, t.d), material: mat.teakMid, position: [t.x, 0.86, t.z] },
      { name: `${t.id}_base`, geometry: createBox(t.w - 0.2, 0.78, t.d - 0.2), material: mat.crateWood, position: [t.x, 0.39, t.z] }
    );
    for (let k = 0; k < 3; k++) {
      parts.push(
        { name: `${t.id}_box_${k}`, geometry: createBox(1.1, 0.22, 0.78), material: mat.crateWood, position: [t.x, 1.01, t.z - 0.95 + k * 0.95] },
        { name: `${t.id}_goods_${k}`, geometry: createBox(0.95, 0.16, 0.62), material: goodsMatFor(mat, idx === 0 ? 'fruit' : 'pantry', k + 1), position: [t.x, 1.19, t.z - 0.95 + k * 0.95] }
      );
    }
  }

  // Rice sacks behind counter along back wall
  for (let i = 0; i < 7; i++) {
    const sx = cx - 3.3 + i * 1.1;
    parts.push(
      { name: `farm_sack_${i}`, geometry: createBox(0.62, 0.6, 0.48), material: mat.concrete, position: [sx, 0.3, backZ + 0.46] },
      { name: `farm_sack_top_${i}`, geometry: createBox(0.52, 0.4, 0.42), material: mat.plasterWarm, position: [sx, 0.78, backZ + 0.46] }
    );
  }

  // Farm gate arch on farm road
  const gateMid = (FARMER_GATE.leftX + FARMER_GATE.rightX) / 2;
  parts.push(
    { name: 'gate_post_l', geometry: createBox(0.34, 4.0, 0.34), material: mat.teakDark, position: [FARMER_GATE.leftX, 2.0, FARMER_GATE.z] },
    { name: 'gate_post_r', geometry: createBox(0.34, 4.0, 0.34), material: mat.teakDark, position: [FARMER_GATE.rightX, 2.0, FARMER_GATE.z] },
    { name: 'gate_beam', geometry: createBox(FARMER_GATE.rightX - FARMER_GATE.leftX + 1.3, 0.3, 0.32), material: mat.teakMid, position: [gateMid, FARMER_GATE.beamY, FARMER_GATE.z] },
    { name: 'gate_cap', geometry: createBox(FARMER_GATE.rightX - FARMER_GATE.leftX + 1.8, 0.12, 0.72), material: mat.terracottaRoof, position: [gateMid, FARMER_GATE.beamY + 0.22, FARMER_GATE.z] },
    { name: 'gate_banner_l', geometry: createBox(0.95, 0.8, 0.05), material: mat.awningGreen, position: [gateMid - 2.2, 3.22, FARMER_GATE.z + 0.05] },
    { name: 'gate_banner_r', geometry: createBox(0.95, 0.8, 0.05), material: mat.awningAmber, position: [gateMid + 2.2, 3.22, FARMER_GATE.z + 0.05] }
  );

  // Cultivated field beds + crop rows (all inside field block colliders)
  const westSpan = FARMER_FIELD_BOUNDS.west;
  const eastSpan = FARMER_FIELD_BOUNDS.east;
  const bedCenters = [
    (westSpan.minX + westSpan.maxX) / 2 - 3.3,
    (westSpan.minX + westSpan.maxX) / 2,
    (westSpan.minX + westSpan.maxX) / 2 + 3.3,
    (eastSpan.minX + eastSpan.maxX) / 2 - 3.3,
    (eastSpan.minX + eastSpan.maxX) / 2,
    (eastSpan.minX + eastSpan.maxX) / 2 + 3.3,
  ];
  bedCenters.forEach((bx, bi) => {
    parts.push({
      name: `field_bed_${bi}`,
      geometry: createBox(2.3, 0.16, 15.8),
      material: mat.dirt,
      position: [bx, 0.08, -85.8],
    });
    for (let row = 0; row < 2; row++) {
      for (let k = 0; k < 11; k++) {
        const tuftX = bx + (row === 0 ? -0.48 : 0.48);
        const tuftZ = -92.6 + k * 1.38;
        parts.push({
          name: `crop_${bi}_${row}_${k}`,
          geometry: createBox(0.56, 0.44 + ((bi + k) % 3) * 0.06, 0.56),
          material: (bi + row + k) % 4 === 0 ? mat.awningGreen : mat.palmLeaf,
          position: [tuftX, 0.36, tuftZ],
          rotation: [0, 0.78, 0],
        });
      }
    }
    // Low bamboo rail along outer field edge of each bed row group
  });

  // Bamboo fence lines matching field block boundaries (visual edge markers)
  for (const span of [westSpan, eastSpan]) {
    const xInner = span === westSpan ? span.maxX - 0.06 : span.minX + 0.06;
    parts.push(
      { name: `field_rail_top_${xInner}`, geometry: createBox(0.08, 0.08, span.maxZ - span.minZ), material: mat.bamboo, position: [xInner, 0.95, (span.minZ + span.maxZ) / 2] },
      { name: `field_rail_mid_${xInner}`, geometry: createBox(0.08, 0.08, span.maxZ - span.minZ), material: mat.bamboo, position: [xInner, 0.52, (span.minZ + span.maxZ) / 2] }
    );
    for (let z = span.minZ + 1; z <= span.maxZ; z += 4) {
      parts.push({
        name: `field_fp_${xInner}_${z}`,
        geometry: createBox(0.12, 1.1, 0.12),
        material: mat.bamboo,
        position: [xInner, 0.55, z],
      });
    }
  }

  // Barn on east field block
  const b = FARMER_BARN;
  parts.push(
    { name: 'barn_plinth', geometry: createBox(b.w + 0.2, 0.3, b.d + 0.2), material: mat.concrete, position: [b.x, 0.15, b.z] },
    { name: 'barn_body', geometry: createBox(b.w, b.h - 0.15, b.d), material: mat.plasterTerracotta, position: [b.x, (b.h - 0.15) / 2 + 0.15, b.z] },
    { name: 'barn_door', geometry: createBox(1.9, 2.5, 0.08), material: mat.teakDark, position: [b.x, 1.45, b.z + b.d / 2 + 0.03] },
    { name: 'barn_trim', geometry: createBox(2.2, 0.14, 0.12), material: mat.plasterWarm, position: [b.x, 2.75, b.z + b.d / 2 + 0.05] }
  );
  addGableRoof(parts, mat.terracottaRoof, mat.teakDark, b.x, b.z, b.d / 2 + 0.5, 5.25, b.h, b.w + 1.0, 'barn');

  // Water tank tower on west field block
  const tx = -10.5;
  const tz = -99.0;
  for (const sx of [-0.95, 0.95]) {
    for (const sz of [-0.95, 0.95]) {
      parts.push({
        name: `tank_leg_${sx}_${sz}`,
        geometry: createBox(0.18, 3.2, 0.18),
        material: mat.teakDark,
        position: [tx + sx, 1.6, tz + sz],
      });
    }
  }
  parts.push(
    { name: 'tank_platform', geometry: createBox(2.4, 0.16, 2.4), material: mat.teakMid, position: [tx, 3.22, tz] },
    { name: 'tank_body', geometry: new THREE.CylinderGeometry(1.06, 1.06, 1.7, 12), material: mat.zincRoof, position: [tx, 4.15, tz] },
    { name: 'tank_lid', geometry: new THREE.ConeGeometry(1.14, 0.52, 12), material: mat.zincRoof, position: [tx, 5.26, tz] }
  );

  for (const c of FARMER_CRATE_STACKS) {
    parts.push(
      { name: `${c.id}_a`, geometry: createBox(c.w, 0.52, c.d), material: mat.crateWood, position: [c.x, 0.26, c.z] },
      { name: `${c.id}_b`, geometry: createBox(c.w - 0.12, 0.48, c.d - 0.12), material: mat.crateWood, position: [c.x, 0.76, c.z] },
      { name: `${c.id}_goods`, geometry: createBox(c.w - 0.26, 0.22, c.d - 0.26), material: mat.awningGreen, position: [c.x, 1.11, c.z] }
    );
  }

  FARMER_SHADE_TREES.forEach((t, i) => addShadeTree(parts, mat, t.x, t.z, i));

  group.add(buildMergedStaticGroup('farmer_static', parts, true));
  const site = SUPPLIER_WORLD.farmer;
  const disposeSign = makePlaceSign(
    group,
    site.signTitle,
    site.signSubtitle,
    site.signBg,
    '#f4d35e',
    6.9,
    1.3,
    cx,
    4.15,
    -80.24
  );

  return {
    group,
    movingParts: [],
    colliders: buildSupplierCompoundColliders().filter((c) => c.id.startsWith('farmer_')),
    interactions: [buildSupplierShopInteraction('farmer')],
    dispose: disposeSign,
  };
}

export function buildRoadSignStaticParts(mat: MaterialPalette): StaticPartSpec[] {
  const x = 3.0;
  const z = -17.6;
  return [
    { name: 'rsign_post', geometry: createBox(0.14, 3.3, 0.14), material: mat.teakDark, position: [x, 1.65, z] },
    // West arm -> red (Pasar), North arm -> green (Kebun), East arm -> blue (Grosir)
    { name: 'rsign_west', geometry: createBox(1.5, 0.28, 0.08), material: mat.awningRed, position: [x - 0.72, 2.95, z], rotation: [0, -0.25, 0] },
    { name: 'rsign_north', geometry: createBox(1.5, 0.28, 0.08), material: mat.awningGreen, position: [x + 0.05, 2.55, z - 0.72], rotation: [0, Math.PI / 2, 0] },
    { name: 'rsign_east', geometry: createBox(1.5, 0.28, 0.08), material: mat.plasterBlue, position: [x + 0.72, 2.15, z], rotation: [0, 0.25, 0] },
  ];
}
