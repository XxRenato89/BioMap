import { useEffect } from 'react';

/**
 * Analítica anónima del visor (sin datos personales): cada navegador es un
 * dispositivo, cada visita una sesión y cada acción un evento. Los eventos se
 * juntan y viajan en lotes cada pocos segundos. Sin API (demo estática o
 * fuera del Wi‑Fi del kiosco) simplemente no se cuentan: nunca falla.
 */
const DEVICE_KEY = 'biomap.device';
const FLUSH_MS = 5_000;
const BATCH = 50;
/* Sin sesión (API caída), la cola no crece sin límite. */
const MAX_QUEUE = 200;

let session = null;
let current = null;
let queue = [];

const post = (fetchImpl, path, body) =>
  fetchImpl(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    keepalive: true,
  });

/**
 * Por dónde entró el teléfono, según la dirección del código QR que leyó.
 *
 * @param {string} search window.location.search
 */
export function sourceFromUrl(search) {
  const params = new URLSearchParams(search);
  if (params.has('sellos')) return 'qr_passport';
  if (params.get('src') === 'attract') return 'qr_attract';
  if (params.has('point')) return 'qr_point';
  if (params.get('src') === 'panel') return 'qr_panel';
  return 'direct';
}

/**
 * Abre una visita. El token del dispositivo queda en el navegador para
 * reconocerlo en su próxima visita.
 *
 * @param {{ kind: 'kiosk' | 'phone', source: string, language?: string }} visit
 */
export async function startSession(visit, fetchImpl = fetch) {
  current = visit;
  session = null;
  try {
    const device = localStorage.getItem(DEVICE_KEY) ?? undefined;
    const response = await post(fetchImpl, '/api/sessions', { ...visit, device });
    if (!response.ok) return;
    const data = await response.json();
    localStorage.setItem(DEVICE_KEY, data.device);
    session = data.session;
  } catch {
    /* Sin API: sin estadísticas. */
  }
}

/**
 * Anota una acción; viaja en el próximo lote.
 *
 * @param {'point_open' | 'tour_complete' | 'button' | 'search' | 'search_empty'} type
 * @param {string | null} [target] Qué botón o búsqueda (máx. 80 caracteres).
 * @param {number | null} [pointId]
 */
export function track(type, target = null, pointId = null) {
  queue.push({ type, target: target && target.slice(0, 80), pointId });
  if (queue.length > MAX_QUEUE) queue.shift();
  if (session && queue.length >= BATCH) flush();
}

/** Envía lo anotado. Si el servidor ya no reconoce la visita, abre otra. */
export async function flush(fetchImpl = fetch) {
  if (!session || queue.length === 0) return;
  const events = queue.splice(0, BATCH);
  const response = await post(fetchImpl, '/api/events', { session, events }).catch(() => null);
  if (response?.status === 401 && current) await startSession(current, fetchImpl);
}

/** Kiosco: tras el reinicio por inactividad empieza la visita de otra persona. */
export function newVisit(fetchImpl = fetch) {
  flush(fetchImpl);
  if (current) startSession(current, fetchImpl);
}

/*
 * Cada botón o enlace tocado cuenta como "button", con su data-track, su
 * aria-label o su texto.
 * shortcut: sin data-track se cuenta por el texto visible, así el mismo botón
 * suma aparte en español e inglés. Agregar data-track a los botones clave si importa.
 */
function onClick(event) {
  const element = event.target.closest?.('button, a, [role="button"]');
  if (!element) return;
  const label =
    element.dataset.track || element.getAttribute('aria-label') || element.textContent || '';
  const target = label.trim().replace(/\s+/g, ' ');
  if (target) track('button', target);
}

/**
 * Empieza a medir: abre la visita, escucha los toques y envía cada pocos segundos.
 *
 * @param {{ kind: 'kiosk' | 'phone', language?: string }} options
 */
export function initAnalytics({ kind, language }) {
  const source = kind === 'kiosk' ? 'kiosk' : sourceFromUrl(window.location.search);
  startSession({ kind, source, language: language?.slice(0, 2) });
  document.addEventListener('click', onClick, true);
  setInterval(flush, FLUSH_MS);
  window.addEventListener('pagehide', () => flush());
}

/**
 * Cuenta una búsqueda cuando la persona deja de escribir; las que no
 * encuentran nada dicen qué contenido falta.
 *
 * @param {string} query
 * @param {number} count Resultados encontrados.
 */
export function useSearchTracking(query, count) {
  useEffect(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 3) return undefined;
    const timer = setTimeout(() => track(count ? 'search' : 'search_empty', q), 1_500);
    return () => clearTimeout(timer);
  }, [query, count]);
}

/** Solo para tests: vuelve al estado inicial. */
export function resetAnalytics() {
  session = null;
  current = null;
  queue = [];
}
