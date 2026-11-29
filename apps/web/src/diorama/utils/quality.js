import { create } from 'zustand';
import { PHONE_QUERY } from '../../config.js';

/**
 * Niveles de calidad de la maqueta. El equipo del tótem no se conoce, así que
 * se parte en «medium» y se sube o baja según los cuadros por segundo reales.
 * - dprMoving / dprStill: densidad de dibujo mientras la cámara se mueve y
 *   cuando se detiene (el cuadro quieto se dibuja nítido para la pantalla 4K);
 * - finestStep / maxErrorPx / vertexBudget: detalle máximo del relieve;
 * - forest: bosque a escala real en toda la maqueta (separación entre árboles
 *   en km y árboles como máximo; de lejos son impostores de 2 triángulos), radio (km)
 *   y cantidad máxima de árboles y arbustos en 3D (modelo completo, ~1.000–2.300 triángulos) cerca de donde
 *   mira la cámara, y `tiles`: mosaicos por lado
 *   (menos mosaicos = menos llamadas de dibujo; más = se descartan mejor los lejanos);
 * - shadows: sombras dinámicas;
 * - ambientFps: cuadros por segundo de lo que se anima solo (agua, Quibar caminando);
 *   al tocar, la cámara se dibuja a fps completos;
 * - textureMax: lado máximo de las texturas del relieve (px); con 2048 la memoria
 *   de video baja de ~210 MB a ~55 MB, lo que evita que un teléfono pierda el contexto WebGL.
 */
export const TIERS = {
  low: {
    dprMoving: 1,
    dprStill: 1.5,
    finestStep: 2,
    maxErrorPx: 3,
    vertexBudget: 1_500_000,
    forest: { spacing: 0.025, max: 70_000, nearRadius: 0.6, nearMax: 1_500, tiles: 4 },
    shadows: false,
    ambientFps: 15,
    textureMax: 2048,
  },
  medium: {
    dprMoving: 1,
    dprStill: 2,
    finestStep: 1,
    maxErrorPx: 2,
    vertexBudget: 3_000_000,
    forest: { spacing: 0.018, max: 160_000, nearRadius: 0.9, nearMax: 3_000, tiles: 6 },
    shadows: false,
    ambientFps: 24,
    textureMax: 4096,
  },
  high: {
    dprMoving: 1.5,
    dprStill: 2,
    finestStep: 1,
    maxErrorPx: 1.5,
    vertexBudget: 6_000_000,
    forest: { spacing: 0.014, max: 260_000, nearRadius: 1.3, nearMax: 6_000, tiles: 8 },
    shadows: true,
    ambientFps: 30,
    textureMax: 8192,
  },
};

const ORDER = ['low', 'medium', 'high'];
const DEFAULT_TIER = 'medium';
const STORAGE_KEY = 'biomap.quality';

/**
 * Nivel fijado por configuración (VITE_QUALITY), o null si no hay uno válido.
 *
 * @param {string | undefined} value
 */
export function parseQuality(value) {
  return ORDER.includes(value) ? value : null;
}

/**
 * Nivel vecino: `direction` +1 sube, −1 baja; se queda en los extremos.
 *
 * @param {string} name
 * @param {1 | -1} direction
 */
export function stepTier(name, direction) {
  const index = Math.min(Math.max(ORDER.indexOf(name) + direction, 0), ORDER.length - 1);
  return ORDER[index];
}

/**
 * Nivel recordado en este equipo; «medium» si no hay o no se puede leer.
 *
 * @param {Storage | null} storage
 */
export function loadTier(storage, fallback = DEFAULT_TIER) {
  try {
    return parseQuality(storage?.getItem(STORAGE_KEY) ?? undefined) ?? fallback;
  } catch {
    return fallback;
  }
}

/**
 * Nivel de partida si este equipo nunca midió: «low» en equipos modestos (4 núcleos
 * o menos, 4 GB o menos, o un teléfono), donde empezar alto se nota como tirones al
 * primer toque; «medium» en el resto. Después sube o baja según lo medido.
 *
 * @param {{ hardwareConcurrency?: number, deviceMemory?: number } | undefined} nav
 * @param {boolean} phone
 */
export function guessTier(nav, phone = false) {
  const cores = nav?.hardwareConcurrency ?? 8;
  const memory = nav?.deviceMemory ?? 8;
  return phone || cores <= 4 || memory <= 4 ? 'low' : 'medium';
}

/**
 * Recuerda el nivel en este equipo (si el navegador lo permite).
 *
 * @param {Storage | null} storage
 * @param {string} name
 */
export function saveTier(storage, name) {
  try {
    storage?.setItem(STORAGE_KEY, name);
  } catch {
    /* Sin almacenamiento (modo privado): se vuelve a medir en cada inicio. */
  }
}

/**
 * Almacenamiento local del navegador, o null si no está disponible.
 */
export function browserStorage() {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

/* ?calidad=low|medium|high en la URL fija el nivel (para medir en el equipo real); si no, VITE_QUALITY. */
const fromUrl =
  typeof window === 'undefined'
    ? null
    : parseQuality(new URLSearchParams(window.location.search).get('calidad') ?? undefined);
const pinned = fromUrl ?? parseQuality(import.meta.env?.VITE_QUALITY);

/**
 * Estado del dibujo: nivel de calidad, si está fijado por configuración, si
 * la cámara se está moviendo (define la densidad de dibujo) y las cifras del
 * panel de diagnóstico (?debug).
 */
export const useRenderStore = create((set, get) => ({
  tier:
    pinned ??
    loadTier(
      browserStorage(),
      typeof window === 'undefined'
        ? DEFAULT_TIER
        : guessTier(
            navigator,
            window.matchMedia?.(PHONE_QUERY).matches ||
              new URLSearchParams(window.location.search).has('movil'),
          ),
    ),
  pinned: pinned !== null,
  moving: false,
  stats: null,
  setMoving: (moving) => {
    if (get().moving !== moving) set({ moving });
  },
  /*
   * Sube o baja un nivel según el rendimiento medido (salvo que esté fijado).
   */
  stepTier: (direction) => {
    const { tier, pinned: isPinned } = get();
    if (isPinned) return;
    const next = stepTier(tier, direction);
    if (next === tier) return;
    saveTier(browserStorage(), next);
    set({ tier: next });
  },
  setStats: (stats) => set({ stats }),
}));
