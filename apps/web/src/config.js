import { expandBounds } from './diorama/utils/cameraMath.js';

/**
 * Valores por defecto del visor. Los límites del territorio son provisionales
 * (pendientes con el cliente) y deben coincidir con los del relieve de la
 * maqueta (public/diorama/terrain.json). Todo se puede cambiar por variables VITE_*.
 */
const DEFAULT_BOUNDS = [
  [-71.855, -37.7672],
  [-71.725, -37.672],
];

/**
 * Convierte un texto en número; si falta o no es válido, usa el valor por defecto.
 */
function toNumber(value, fallback) {
  const number = Number(value);
  return value === undefined || value === '' || Number.isNaN(number) ? fallback : number;
}

/**
 * Lee límites con el formato "oeste,sur,este,norte"; si el formato no es válido, devuelve null.
 */
function toBounds(value) {
  if (!value) return null;
  const parts = value.split(',').map(Number);
  if (parts.length !== 4 || parts.some(Number.isNaN)) return null;
  const [west, south, east, north] = parts;
  return [
    [west, south],
    [east, north],
  ];
}

/**
 * Construye la configuración del visor a partir de las variables de entorno.
 *
 * @param {Record<string, string | undefined>} env
 */
/* Margen (km) alrededor de la maqueta detallada donde también se aceptan lugares. */
export const POI_MARGIN_KM = 2;

export function buildConfig(env) {
  return {
    /*
     * Vista inicial: el embalse Angostura con el norte arriba, a una distancia
     * que deja ver agua, relieve, bosque y riberas. `range` es la distancia de la cámara al
     * centro (m) y `pitch` su inclinación (grados).
     */
    initialView: { center: [-71.801, -37.724], range: 5_200, heading: 0, pitch: -33 },
    maxBounds: toBounds(env.VITE_MAP_BOUNDS) ?? DEFAULT_BOUNDS,
    /*
     * Dónde puede haber lugares: la maqueta detallada más un borde de POI_MARGIN_KM sobre
     * el relieve de contexto (un lugar a pocos pasos del borde no queda fuera).
     * Debe coincidir con el margen de la API (admin.routes.js).
     */
    poiBounds: expandBounds(toBounds(env.VITE_MAP_BOUNDS) ?? DEFAULT_BOUNDS, POI_MARGIN_KM),
    minRange: 150,
    maxRange: 12_000,
    /*
     * Niveles «Región · Zona · Detalle» como distancia de la cámara (m).
     */
    zoomLevels: { region: 8_500, zone: 5_200, detail: 1_400 },
    /*
     * Modo de reposo: la cámara vuelve sola a la vista de inicio tras este
     * tiempo sin uso. El reinicio completo (idioma, capas) llega después, con aviso.
     */
    restDelayMs: toNumber(env.VITE_REST_S, 45) * 1000,
    idleTimeoutMs: toNumber(env.VITE_IDLE_TIMEOUT_S, 120) * 1000,
    idleWarningMs: toNumber(env.VITE_IDLE_WARNING_S, 10) * 1000,
    attractDelayMs: toNumber(env.VITE_ATTRACT_DELAY_S, 60) * 1000,
    refreshMs: toNumber(env.VITE_REFRESH_S, 60) * 1000,
    retryMs: 10_000,
    publicUrl: env.VITE_PUBLIC_URL || '',
    kioskWifi: env.VITE_KIOSK_WIFI || 'BioMap-Angostura',
  };
}

/**
 * Pone sobre `target` la configuración guardada en el panel (segundos y
 * textos, ver /api/settings). Las claves ausentes conservan el valor del build.
 *
 * @param {ReturnType<typeof buildConfig>} target
 * @param {{ restS?: number, idleTimeoutS?: number, idleWarningS?: number,
 *   attractDelayS?: number, publicUrl?: string, kioskWifi?: string }} saved
 */
export function applySettings(target, saved) {
  const ms = (seconds) => (Number.isFinite(seconds) ? seconds * 1000 : undefined);
  const values = {
    restDelayMs: ms(saved.restS),
    idleTimeoutMs: ms(saved.idleTimeoutS),
    idleWarningMs: ms(saved.idleWarningS),
    attractDelayMs: ms(saved.attractDelayS),
    publicUrl: typeof saved.publicUrl === 'string' ? saved.publicUrl : undefined,
    kioskWifi: typeof saved.kioskWifi === 'string' ? saved.kioskWifi : undefined,
  };
  for (const [key, value] of Object.entries(values)) if (value !== undefined) target[key] = value;
}

export const config = buildConfig(import.meta.env);

/*
 * Pantalla de teléfono: angosta (vertical) o táctil y baja (un teléfono en horizontal,
 * 844 × 390). Sin la segunda parte, un teléfono girado cargaba la interfaz del kiosco.
 * El kiosco de 55" es táctil pero alto, así que no entra.
 */
export const PHONE_QUERY = '(max-width: 820px), (pointer: coarse) and (max-height: 600px)';
