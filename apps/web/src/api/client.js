import staticLayers from '../../public/mock/layers.json';
import staticPoints from '../../public/mock/points.json';
import staticDetails from '../../public/mock/points-detail.json';
import { applySettings } from '../config.js';

/**
 * Pide un recurso JSON a la API. 'cache: no-cache' obliga al navegador a
 * revalidar con el ETag: si nada cambió, recibe un 304 vacío y reutiliza su copia.
 * Solo si no hay red (la API no responde: fetch lanza TypeError) usa los datos
 * estáticos incluidos en el build. Una respuesta de error (404 de un punto
 * borrado, 500 de la base) se propaga, para que el visor avise y no muestre
 * contenido viejo.
 */
async function getJson(path, fetchImpl = fetch, fallbackData = null) {
  let response;
  try {
    response = await fetchImpl(path, {
      cache: 'no-cache',
      headers: { Accept: 'application/json' },
    });
  } catch (err) {
    if (fallbackData !== null && err instanceof TypeError) {
      console.warn(`[BioMap] Sin conexión a ${path}. Usando datos estáticos locales.`);
      return fallbackData;
    }
    throw err;
  }
  /*
   * Un 5xx sin JSON no viene de la API (que siempre responde JSON) sino del
   * proxy delante (Vite, nginx) porque la API está caída: cuenta como sin red.
   */
  const fromProxy =
    response.status >= 500 && !response.headers?.get('content-type')?.includes('json');
  if (fromProxy && fallbackData !== null) {
    console.warn(`[BioMap] API caída (${response.status} en ${path}). Usando datos estáticos.`);
    return fallbackData;
  }
  if (!response.ok) throw new Error(`GET ${path} failed with ${response.status}`);
  return response.json();
}

/**
 * Capas tematicas activas.
 */
export function fetchLayers(fetchImpl = fetch) {
  return getJson('/api/layers', fetchImpl, staticLayers);
}

/**
 * Todos los puntos visibles como GeoJSON FeatureCollection.
 */
export function fetchPoints(fetchImpl = fetch) {
  return getJson('/api/points', fetchImpl, staticPoints);
}

/**
 * Ficha completa de un punto: descripcion e imagenes con su URL publica.
 */
export function fetchPoint(id, fetchImpl = fetch) {
  const fallback =
    staticDetails[String(id)] || staticPoints.features?.find((f) => f.id === Number(id)) || null;
  return getJson(`/api/points/${encodeURIComponent(id)}`, fetchImpl, fallback);
}

/**
 * Aplica sobre `target` la configuración guardada en el panel (tiempos del
 * kiosco, URL del QR, Wi‑Fi). Nunca falla ni espera más de 1,5 s: sin API
 * quedan los valores del build.
 *
 * @param {object} target La configuración del visor (config.js).
 */
export async function loadSettings(target, fetchImpl = fetch) {
  try {
    const response = await fetchImpl('/api/settings', { signal: AbortSignal.timeout(1_500) });
    if (response.ok) applySettings(target, await response.json());
  } catch {
    /* Sin API: valores del build. */
  }
}
