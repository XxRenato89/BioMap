/**
 * Convierte árboles del «Ultimate Nature Pack» de Quaternius (CC0, OBJ + MTL) al
 * formato del bosque de la maqueta: src/diorama/terrain/treeModels.json.
 *
 *   node apps/web/scripts/diorama/convert-trees.mjs "<carpeta OBJ del pack>"
 *
 * Cada modelo queda tal cual (sin simplificar: la simplificación rompía troncos y copas), de 1 de alto
 * apoyado en y = 0, y sus vértices llevan color (el del MTL; en el follaje solo el
 * matiz relativo, el tono lo pone cada árbol) y `foliage` (1 hojas, 0 tronco).
 * Se corre una vez; el JSON resultante va en el repositorio (el pack no).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Box3 } from 'three';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';

/* Tipo de árbol de la maqueta → modelo del pack (ver TREE_KINDS en trees.js). */
const MODELS = {
  native: 'CommonTree_3',
  coigue: 'CommonTree_5',
  peumo: 'CommonTree_4',
  rauli: 'BirchTree_2',
  canelo: 'Willow_3',
  olivillo: 'CommonTree_4',
  pine: 'PineTree_5',
  eucalyptus: 'BirchTree_4',
  /* Arbustos (solo de cerca, ver plantBushes en builders/forest.js). */
  bush: 'Bush_1',
  berryBush: 'BushBerries_1',
};
/* Rocas: sin simplificar (ya son de ~100 triángulos), color relativo a la piedra. */
const ROCKS = ['Rock_1', 'Rock_6', 'Rock_Moss_2'];
/* Las bayas no son follaje: conservan su rojo. */
const FOLIAGE_RE = /green|leaf|leaves/i;

const dir = process.argv[2];
if (!dir) {
  console.error('Uso: node convert-trees.mjs "<carpeta OBJ del Ultimate Nature Pack>"');
  process.exit(1);
}

/** Colores difusos (Kd) de un archivo MTL. */
function readMtl(file) {
  const colors = {};
  let name = null;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const [key, ...rest] = line.trim().split(/\s+/);
    if (key === 'newmtl') name = rest.join(' ');
    if (key === 'Kd' && name) colors[name] = rest.map(Number);
  }
  return colors;
}

/* sRGB → lineal no: los Kd de Blender ya son lineales; se pasan a sRGB para el color por vértice. */
const toSrgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

const out = { kinds: MODELS, models: {}, rocks: [] };
for (const name of new Set(Object.values(MODELS))) {
  const kd = readMtl(path.join(dir, `${name}.mtl`));
  const group = new OBJLoader().parse(readFileSync(path.join(dir, `${name}.obj`), 'utf8'));
  const box = new Box3().setFromObject(group);
  const height = box.max.y - box.min.y;
  const cx = (box.min.x + box.max.x) / 2;
  const cz = (box.min.z + box.max.z) / 2;
  /* Triángulos totales, para repartir el recorte en proporción entre materiales. */
  const parts = [];
  group.traverse((mesh) => {
    if (!mesh.isMesh) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const groups = mesh.geometry.groups.length
      ? mesh.geometry.groups
      : [{ start: 0, count: mesh.geometry.attributes.position.count, materialIndex: 0 }];
    for (const { start, count, materialIndex } of groups) {
      const source = mesh.geometry;
      const slice = source.clone();
      slice.clearGroups();
      for (const attribute of Object.keys(slice.attributes)) {
        const a = source.getAttribute(attribute);
        slice.setAttribute(
          attribute,
          new a.constructor(
            a.array.slice(start * a.itemSize, (start + count) * a.itemSize),
            a.itemSize,
          ),
        );
      }
      parts.push({
        geometry: slice,
        material: materials[materialIndex]?.name ?? '',
        triangles: count / 3,
      });
    }
  });
  const total = parts.reduce((sum, p) => sum + p.triangles, 0);
  const foliageKd = parts
    .filter((p) => FOLIAGE_RE.test(p.material))
    .map((p) => kd[p.material])
    .filter(Boolean);
  const meanFoliage = [0, 1, 2].map(
    (k) => foliageKd.reduce((sum, c) => sum + toSrgb(c[k]), 0) / Math.max(foliageKd.length, 1),
  );
  /* El modelo completo, con su color y la marca de follaje por vértice. */
  const build = () => {
    const position = [];
    const color = [];
    const foliage = [];
    for (const part of parts) {
      let geometry = part.geometry.clone();
      geometry = geometry.index ? geometry.toNonIndexed() : geometry;
      const isFoliage = FOLIAGE_RE.test(part.material);
      const rgb = (kd[part.material] ?? [0.3, 0.25, 0.2]).map(toSrgb);
      /* Follaje: blanco con el matiz relativo de su material (hojas oscuras y claras). */
      const tint = isFoliage ? rgb.map((c, k) => Math.min(1.25, c / (meanFoliage[k] || 1))) : rgb;
      const p = geometry.attributes.position;
      for (let v = 0; v < p.count; v += 1) {
        position.push(
          (p.getX(v) - cx) / height,
          (p.getY(v) - box.min.y) / height,
          (p.getZ(v) - cz) / height,
        );
        color.push(...tint);
        foliage.push(isFoliage ? 1 : 0);
      }
    }
    const round = (values, digits) => values.map((x) => Number(x.toFixed(digits)));
    return { position: round(position, 4), color: round(color, 3), foliage };
  };
  /* El modelo lejano se arma en trees.js con la silueta de este (farTree). */
  const near = build();
  out.models[name] = near;
  console.log(`${name}: ${total} → ${near.position.length / 9} triángulos`);
}

/* Rocas: 1 de ancho y 1 de alto, centradas, con la base un poco enterrada (y = -0,15). */
for (const name of ROCKS) {
  const kd = readMtl(path.join(dir, `${name}.mtl`));
  const group = new OBJLoader().parse(readFileSync(path.join(dir, `${name}.obj`), 'utf8'));
  const box = new Box3().setFromObject(group);
  const width = Math.max(box.max.x - box.min.x, box.max.z - box.min.z);
  const height = box.max.y - box.min.y;
  const stone = (kd.Rock ?? [0.2, 0.2, 0.2]).map(toSrgb);
  const position = [];
  const color = [];
  group.traverse((mesh) => {
    if (!mesh.isMesh) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
    const p = geometry.attributes.position;
    const groups = geometry.groups.length
      ? geometry.groups
      : [{ start: 0, count: p.count, materialIndex: 0 }];
    for (const { start, count, materialIndex } of groups) {
      const rgb = (kd[materials[materialIndex]?.name] ?? kd.Rock ?? [0.2, 0.2, 0.2]).map(toSrgb);
      for (let v = start; v < start + count; v += 1) {
        position.push(
          (p.getX(v) - (box.min.x + box.max.x) / 2) / width,
          (p.getY(v) - box.min.y) / height - 0.15,
          (p.getZ(v) - (box.min.z + box.max.z) / 2) / width,
        );
        color.push(...rgb.map((c, k) => Math.min(1.3, c / stone[k])));
      }
    }
  });
  out.rocks.push({
    position: position.map((x) => Number(x.toFixed(4))),
    color: color.map((x) => Number(x.toFixed(3))),
  });
  console.log(`${name}: ${position.length / 9} triángulos (roca)`);
}

const target = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../src/diorama/terrain/treeModels.json',
);
writeFileSync(target, `${JSON.stringify(out)}\n`);
console.log(target);
