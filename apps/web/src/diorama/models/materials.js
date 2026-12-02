import {
  BoxGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Mesh,
  MeshStandardMaterial,
  CanvasTexture,
  PlaneGeometry,
  SRGBColorSpace,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

const materials = new Map();

/**
 * Material compartido por color (y variante), para no multiplicar materiales en la GPU.
 *
 * @param {string} key
 * @param {number} color
 * @param {object} [extra={}]
 */
export function mat(key, color, extra = {}) {
  if (!materials.has(key)) {
    materials.set(
      key,
      withSurface(
        new MeshStandardMaterial({ color, roughness: 0.82, metalness: 0.03, ...extra }),
        key,
      ),
    );
  }
  return materials.get(key);
}

/*
 * Acabado de superficie de los modelos, calculado en la GPU sin texturas: tablas y
 * vetas en la madera, hileras en los techos, grano en el resto, y un oscurecido en
 * la base de las paredes (contacto con el suelo). Usa la posición del modelo, así
 * que funciona igual con piezas unidas (mergeByMaterial) o instanciadas.
 */
const SKIP_RE =
  /glass|water|pond|wake|foam|fire|ember|flag|animal|fox|pudu|swan|egret|skin|vest|bill|knob|cable/i;
const ROOF_RE = /roof|shingle|thatch|canopy/i;
const WOOD_RE = /wood|plank|deck|pier|log|trunk|stake|beam|seat|picket|bark/i;
export const PATTERNS = { none: -1, grain: 0, wood: 1, roof: 2 };

/**
 * Qué acabado lleva un material según su nombre y sus opciones.
 *
 * @param {string} key
 * @param {{transparent?: boolean, metalness?: number, emissive?: import('three').Color}} material
 * @returns {keyof typeof PATTERNS}
 */
export function surfacePattern(key, material) {
  if (material.transparent || material.metalness >= 0.5 || material.emissive?.getHex() > 0)
    return 'none';
  if (SKIP_RE.test(key)) return 'none';
  if (ROOF_RE.test(key)) return 'roof';
  if (WOOD_RE.test(key)) return 'wood';
  return 'grain';
}

const SURFACE_GLSL = /* glsl */ `
varying vec3 vModelPos;
varying vec3 vModelNormal;
float bmHash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float bmNoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(bmHash(i), bmHash(i + vec3(1, 0, 0)), f.x),
        mix(bmHash(i + vec3(0, 1, 0)), bmHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(bmHash(i + vec3(0, 0, 1)), bmHash(i + vec3(1, 0, 1)), f.x),
        mix(bmHash(i + vec3(0, 1, 1)), bmHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
`;

function withSurface(material, key, grounded = false) {
  registerLit(material, key);
  const pattern = PATTERNS[surfacePattern(key, material)];
  material.userData.surfaceKey = key;
  if (pattern < 0) return material;
  material.customProgramCacheKey = () => `surface${pattern}${grounded ? 'g' : ''}`;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vModelPos;
varying vec3 vModelNormal;
#if ${grounded ? 1 : 0}
attribute float ao;
varying float vAo;
#endif`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vModelPos = position;
vModelNormal = normal;
#if ${grounded ? 1 : 0}
vAo = ao;
#endif`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
#define SURFACE ${pattern}
#define GROUNDED ${grounded ? 1 : 0}
${SURFACE_GLSL}
#if GROUNDED
varying float vAo;
#endif`,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
vec3 sp = vModelPos;
float horiz = step(0.7, abs(normalize(vModelNormal).y));
float grain = bmNoise(sp * 9.0) * 0.6 + bmNoise(sp * 33.0) * 0.4;
#if SURFACE == 1
  /* Tablas: en paredes van horizontales; en pisos y mesas, a lo largo de x. */
  float along = mix(sp.y, sp.x, horiz) * 2.6;
  float board = fract(along + bmNoise(vec3(floor(along), 0.0, 0.0) * 7.0) * 0.5);
  float seam = smoothstep(0.0, 0.05, board) * smoothstep(1.0, 0.95, board);
  float fibre = bmNoise(vec3(mix(sp.x + sp.z, sp.z, horiz) * 2.0, along * 18.0, floor(along)));
  diffuseColor.rgb *= (0.74 + 0.26 * seam) * (0.86 + 0.22 * fibre)
    * (0.92 + 0.16 * bmNoise(vec3(floor(along) * 3.1)));
#elif SURFACE == 2
  /* Techos: hileras de tejas o planchas, con algo de variación entre hileras. */
  float row = fract(sp.y * 7.0);
  diffuseColor.rgb *= (0.8 + 0.2 * smoothstep(0.0, 0.18, row))
    * (0.9 + 0.2 * bmNoise(vec3(sp.xz * 6.0, floor(sp.y * 7.0)))) * (0.94 + 0.12 * grain);
#else
  diffuseColor.rgb *= 0.9 + 0.2 * grain;
#endif
#if GROUNDED
  diffuseColor.rgb *= vAo;
  /* Contacto con el suelo: la base de las paredes, un poco más oscura. */
  diffuseColor.rgb *= mix(1.0, mix(0.62, 1.0, smoothstep(0.0, 0.45, sp.y)), 1.0 - horiz);
#endif
`,
      );
  };
  return material;
}

/* Ventanas y vidrios: se encienden al anochecer (ver setNightGlow). */
const LIT_RE = /window|glass/i;
const lit = new Set();
const WARM = new Color(0xffc56b);
let glow = 0;

/**
 * Enciende las ventanas de todos los modelos: 0 de día, 1 de noche.
 * No crea materiales ni programas nuevos: solo cambia su brillo propio.
 *
 * @param {number} amount
 */
export function setNightGlow(amount) {
  glow = Math.min(Math.max(amount, 0), 1);
  for (const material of lit) {
    material.emissive.copy(WARM);
    material.emissiveIntensity = glow * 1.6;
  }
}

/**
 * Cuánto brillan las ventanas según la luz del sol (ver daylight.js): nada a
 * pleno día, un poco al atardecer y del todo de noche.
 *
 * @param {number} sunIntensity
 */
export const nightGlowFor = (sunIntensity) => Math.min(Math.max((2.6 - sunIntensity) / 0.7, 0), 1);

function registerLit(material, key) {
  if (!LIT_RE.test(key)) return;
  lit.add(material);
  material.emissive.copy(WARM);
  material.emissiveIntensity = glow * 1.6;
}

const groundedCache = new WeakMap();

/**
 * Copia del material que además oscurece la base de las paredes. Solo para modelos
 * ya unidos (mergeByMaterial), cuyas posiciones parten del suelo (y = 0); una pieza
 * suelta tiene su origen al centro y se oscurecería por la mitad.
 *
 * @param {import('three').Material} material
 */
export function groundedMaterial(material) {
  const key = material.userData?.surfaceKey;
  if (!key || !material.onBeforeCompile || !material.customProgramCacheKey().startsWith('surface'))
    return material;
  if (!groundedCache.has(material))
    groundedCache.set(material, withSurface(material.clone(), key, true));
  return groundedCache.get(material);
}

/**
 * Malla con sombra en una posición.
 */
export function part(geometry, material, x = 0, y = 0, z = 0) {
  const mesh = new Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/*
 * Cajas con el canto biselado (como una maqueta tallada): el borde atrapa la luz y
 * deja de verse de cartón. Las piezas muy delgadas (toallas, vidrios, tablas) quedan
 * rectas: el bisel no se notaría y costaría triángulos.
 */
const BEVEL_MIN = 0.08;
const boxGeometry = (w, h, d) => {
  const thin = Math.min(w, h, d);
  return thin < BEVEL_MIN
    ? new BoxGeometry(w, h, d)
    : new RoundedBoxGeometry(w, h, d, 1, Math.min(thin * 0.18, 0.12));
};
export const box = (w, h, d, m, x, y, z) => part(boxGeometry(w, h, d), m, x, y, z);
export const cyl = (rt, rb, h, seg, m, x, y, z) =>
  part(new CylinderGeometry(rt, rb, h, seg), m, x, y, z);
export const cone = (r, h, seg, m, x, y, z) => part(new ConeGeometry(r, h, seg), m, x, y, z);

/**
 * Generador pseudoaleatorio con semilla (mulberry32), para modelos repetibles.
 */
export function seeded(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const concrete = () => mat('concrete', 0xcfd3cf);
export const concreteDark = () => mat('concreteDark', 0x98a09c);
export const stone = () => mat('stone', 0x8c887f);
export const wood = () => mat('wood', 0x8a5b37);
export const thatch = () => mat('thatch', 0xd8b45c);
export const white = () => mat('white', 0xf2f0e9);
export const glass = () => mat('glass', 0x74bdd6, { roughness: 0.1, metalness: 0.3 });
export const red = () => mat('red', 0xb8523a);
export const teal = () => mat('teal', 0x2c6a6b);
export const dark = () => mat('dark', 0x2d3532);
export const trunk = () => mat('trunk', 0x5a4634);

/**
 * Prisma triangular apoyado en y = 0 con el eje a lo largo de z (carpas,
 * techos a dos aguas): `width` de base y `length` de largo; alto 0,87·width.
 */
export function prism(width, length, m, x = 0, y = 0, z = 0) {
  const r = width / Math.sqrt(3);
  return part(
    new CylinderGeometry(r, r, length, 3).rotateX(-Math.PI / 2).translate(0, r / 2, 0),
    m,
    x,
    y,
    z,
  );
}

export const sand = () => mat('sand', 0xe3cf9c);
export const grassPad = () => mat('grassPad', 0x8ea566);
export const metal = () => mat('metal', 0x9aa3a6, { metalness: 0.5, roughness: 0.4 });

/**
 * Letrero con texto de verdad: un plano con el texto dibujado en un lienzo,
 * mirando hacia +z (apoyarlo justo delante del panel). Sin navegador (pruebas)
 * es un plano del color del fondo.
 *
 * @param {string} text
 * @param {number} width
 * @param {number} height
 * @param {{ background?: string, color?: string }} [colors]
 */
export function signText(text, width, height, { background = '#2f5d43', color = '#f5f1e6' } = {}) {
  const material = new MeshStandardMaterial({ color: background, roughness: 0.7 });
  /* jsdom (pruebas) no dibuja en lienzos. */
  const canvas =
    typeof document !== 'undefined' && !/jsdom/.test(navigator.userAgent)
      ? document.createElement('canvas')
      : null;
  const ctx = canvas?.getContext('2d');
  if (ctx) {
    canvas.width = 512;
    canvas.height = Math.max(32, Math.round((512 * height) / width));
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    let size = canvas.height * 0.62;
    ctx.font = `700 ${size}px "Bricolage Grotesque Variable", system-ui, sans-serif`;
    const fit = (canvas.width * 0.9) / ctx.measureText(text).width;
    if (fit < 1) size *= fit;
    ctx.font = `700 ${size}px "Bricolage Grotesque Variable", system-ui, sans-serif`;
    ctx.fillText(text, canvas.width / 2, canvas.height / 2 + size * 0.04);
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    map.anisotropy = 4;
    material.color.set(0xffffff);
    material.map = map;
  }
  const mesh = new Mesh(new PlaneGeometry(width, height), material);
  mesh.receiveShadow = true;
  return mesh;
}
