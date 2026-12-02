import { LANDCOVER } from './landcover.js';

/*
 * Terreno preparado para los sitios (ver data/sites.js): relieve parejo, sin
 * árboles y con su suelo, para que un camping sea un claro y no unas carpas
 * entre los troncos de una ladera.
 */

/* Hasta dónde llega el empalme con la ladera, como múltiplo del radio. */
const BLEND = 1.8;

/** Suelo de cada material: clase de cobertura (el detalle de cerca) y color de lejos. */
export const GROUNDS = {
  grass: { cover: LANDCOVER.grassland, color: [139, 156, 92] },
  sand: { cover: LANDCOVER.bare, color: [196, 180, 140] },
  gravel: { cover: LANDCOVER.bare, color: [176, 166, 138] },
};

const smooth = (t) => t * t * (3 - 2 * t);

/**
 * Celda (columna y fila fraccionarias) de un punto y tamaño de la celda en km.
 */
function cellOf(meta, [lng, lat]) {
  const { west, south, east, north } = meta.bounds;
  return {
    col: ((lng - west) / (east - west)) * (meta.columns - 1),
    row: ((north - lat) / (north - south)) * (meta.rows - 1),
    kmX: meta.widthKm / (meta.columns - 1),
    kmZ: meta.depthKm / (meta.rows - 1),
  };
}

/**
 * Empareja el relieve de cada sitio a la mediana de su círculo (sin tocar el agua),
 * empalmando suave con la ladera hasta BLEND·radio. Las playas quedan al nivel del
 * cuarto más bajo, para que bajen hacia la orilla en vez de quedar en un escalón.
 *
 * @param {{ bounds: object, columns: number, rows: number, widthKm: number, depthKm: number }} meta
 * @param {Uint16Array} heights Se modifica.
 * @param {Uint8Array} shore Distancia a la orilla (> 0 en el agua).
 * @param {Array<{ center: [number, number], radius: number, ground: string }>} sites
 * @param {{ landcover?: { data: Uint8Array, columns: number, rows: number } | null,
 *   beach?: Uint8Array }} [layers] Cobertura y franja de arena a pintar (se modifican).
 * @returns {Set<number>} Celdas sin árboles ni rocas.
 */
export function prepareSites(meta, heights, shore, sites, { landcover, beach } = {}) {
  const { columns, rows } = meta;
  const clearing = new Set();
  for (const site of sites) {
    const { col, row, kmX, kmZ } = cellOf(meta, site.center);
    const reach = site.radius * BLEND;
    const c0 = Math.max(0, Math.floor(col - reach / kmX));
    const c1 = Math.min(columns - 1, Math.ceil(col + reach / kmX));
    const r0 = Math.max(0, Math.floor(row - reach / kmZ));
    const r1 = Math.min(rows - 1, Math.ceil(row + reach / kmZ));
    if (c0 > c1 || r0 > r1) continue;
    const distance = (c, r) => Math.hypot((c - col) * kmX, (r - row) * kmZ);
    const inside = [];
    for (let r = r0; r <= r1; r += 1)
      for (let c = c0; c <= c1; c += 1)
        if (!shore[r * columns + c] && distance(c, r) <= site.radius)
          inside.push(heights[r * columns + c]);
    if (inside.length === 0) continue;
    inside.sort((a, b) => a - b);
    const level = inside[Math.floor(inside.length * (site.ground === 'sand' ? 0.25 : 0.5))];
    const ground = GROUNDS[site.ground] ?? GROUNDS.grass;
    for (let r = r0; r <= r1; r += 1)
      for (let c = c0; c <= c1; c += 1) {
        const i = r * columns + c;
        if (shore[i]) continue;
        const d = distance(c, r);
        if (d > reach) continue;
        const weight = d <= site.radius ? 1 : smooth(1 - (d - site.radius) / (reach - site.radius));
        heights[i] = Math.round(heights[i] + (level - heights[i]) * weight);
        if (d <= site.radius * 1.15) clearing.add(i);
        if (d > site.radius) continue;
        if (beach && site.ground === 'sand') beach[i] = 255;
        if (landcover) {
          const lc = Math.min(
            Math.floor((r / rows) * landcover.rows) * landcover.columns +
              Math.floor((c / columns) * landcover.columns),
            landcover.data.length - 1,
          );
          landcover.data[lc] = ground.cover;
        }
      }
  }
  return clearing;
}

/**
 * Pinta los sitios sobre una textura del relieve (color o normales), con borde
 * difuminado. Devuelve la textura con un lienzo en vez de la imagen original.
 *
 * @param {import('three').Texture} texture Cubre la zona entera (flipY = false).
 * @param {object} meta Límites de la zona.
 * @param {Array<{ center: [number, number], radius: number, ground: string }>} sites
 * @param {(site: object) => [number, number, number]} colorOf Color de cada sitio.
 */
export function paintSites(texture, meta, sites, colorOf) {
  const { image } = texture;
  let canvas = image;
  if (typeof image.getContext !== 'function') {
    canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    canvas.getContext('2d').drawImage(image, 0, 0);
  }
  const ctx = canvas.getContext('2d');
  const { west, south, east, north } = meta.bounds;
  const pxPerKm = canvas.width / meta.widthKm;
  for (const site of sites) {
    const x = ((site.center[0] - west) / (east - west)) * canvas.width;
    const y = ((north - site.center[1]) / (north - south)) * canvas.height;
    const outer = site.radius * 1.25 * pxPerKm;
    const [red, green, blue] = colorOf(site);
    const gradient = ctx.createRadialGradient(x, y, site.radius * 0.8 * pxPerKm, x, y, outer);
    gradient.addColorStop(0, `rgba(${red},${green},${blue},0.92)`);
    gradient.addColorStop(1, `rgba(${red},${green},${blue},0)`);
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(x, y, outer, 0, Math.PI * 2);
    ctx.fill();
  }
  texture.image = canvas;
  texture.needsUpdate = true;
  return texture;
}

/* Normal «hacia arriba» en el espacio del objeto, codificada como en normal.webp. */
export const FLAT_NORMAL = [128, 255, 128];
