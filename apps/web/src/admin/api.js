import { demoAdminApi } from './demoApi.js';

const DEMO_KEY = 'biomap_admin_demo';
const DEMO_USER = {
  username: 'admin',
  mustChangePassword: false,
  passwordExpiresAt: '2027-12-31T00:00:00Z',
  demo: true,
};

/**
 * Llamadas del panel a /api/admin. La sesión viaja en una cookie HttpOnly que
 * el navegador manda solo; si no hay API disponible (p. ej. en Vercel), permite
 * iniciar sesión en modo demo con admin / admin123.
 */
export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/**
 * @param {string} method
 * @param {string} path Relativa a /api/admin.
 * @param {object | Blob} [body] JSON, o una imagen (Blob/File) para subir.
 */
export async function adminApi(method, path, body) {
  if (typeof sessionStorage !== 'undefined' && sessionStorage.getItem(DEMO_KEY) === '1') {
    if (path === '/me' && method === 'GET') return DEMO_USER;
    if (path === '/session' && method === 'DELETE') {
      sessionStorage.removeItem(DEMO_KEY);
      return null;
    }
    return demoAdminApi(method, path, body);
  }

  const isFile = body instanceof Blob;
  let response;
  let data = null;
  try {
    response = await fetch(`/api/admin${path}`, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? {} : { 'Content-Type': isFile ? body.type : 'application/json' },
      body: body === undefined ? undefined : isFile ? body : JSON.stringify(body),
    });
    if (response.status === 204) return null;
    data = await response.json().catch(() => null);
  } catch {
    response = null;
  }

  /* En Vercel sin backend, las rutas /api/admin/* devuelven HTML (data === null) o fallan. */
  const noBackend = !response || data === null;
  if (noBackend && path === '/session' && method === 'POST') {
    if (body?.username === 'admin' && body?.password === 'admin123') {
      if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(DEMO_KEY, '1');
      return DEMO_USER;
    }
    throw new ApiError(401, 'INVALID_CREDENTIALS', 'Usuario o contraseña incorrectos');
  }
  if (noBackend && path === '/me' && method === 'GET') {
    throw new ApiError(401, 'UNAUTHENTICATED', 'Inicia sesión');
  }

  if (!response?.ok) {
    throw new ApiError(
      response?.status ?? 503,
      data?.error?.code ?? 'ERROR',
      data?.error?.message ?? `Error ${response?.status ?? 503}`,
    );
  }
  return data;
}
