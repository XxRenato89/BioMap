import { createHmac, timingSafeEqual } from 'node:crypto';

export const SESSION_COOKIE = 'biomap_admin';
/* La sesión dura como máximo una jornada de trabajo... */
export const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
/* ...y se cierra antes si el panel queda 30 min sin usarse (HU-04: expira por inactividad). */
export const SESSION_IDLE_MS = 30 * 60 * 1000;

const sign = (payload, secret) => createHmac('sha256', secret).update(payload).digest('base64url');

/**
 * Token de sesión firmado (HMAC-SHA256): id del usuario, cuándo cambió su
 * contraseña (al cambiarla, las sesiones viejas dejan de valer) y vencimiento.
 *
 * @param {{ userId: number, passwordChangedAt: Date }} user
 * @param {string} secret
 * @param {number} [now]
 */
export function createSessionToken(
  { userId, passwordChangedAt },
  secret,
  now = Date.now(),
  expiresAt = now + SESSION_TTL_MS,
) {
  const payload = Buffer.from(
    JSON.stringify({
      u: userId,
      p: new Date(passwordChangedAt).getTime(),
      e: expiresAt,
      a: now,
    }),
  ).toString('base64url');
  return `${payload}.${sign(payload, secret)}`;
}

/**
 * Datos del token si la firma es válida, no venció y no lleva más de SESSION_IDLE_MS sin
 * usarse (`a`: último uso); si no, null.
 *
 * @param {string | undefined} token
 * @param {string} secret
 * @param {number} [now]
 * @returns {{ userId: number, passwordChangedAt: number, expiresAt: number, lastActive: number } | null}
 */
export function readSessionToken(token, secret, now = Date.now()) {
  if (typeof token !== 'string') return null;
  const [payload, signature] = token.split('.');
  if (!payload || !signature) return null;
  const expected = Buffer.from(sign(payload, secret));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const { u, p, e, a } = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (!Number.isInteger(u) || typeof e !== 'number' || e <= now) return null;
    if (typeof a !== 'number' || now - a > SESSION_IDLE_MS) return null;
    return { userId: u, passwordChangedAt: p, expiresAt: e, lastActive: a };
  } catch {
    return null;
  }
}

/**
 * Token de un id (dispositivo o visita del visor): el id y su firma. Así el
 * visor no puede inventar ids ni escribir en la visita de otro.
 *
 * @param {string} id
 * @param {string} secret
 */
export const signId = (id, secret) => `${id}.${sign(`id:${id}`, secret)}`;

/**
 * Id del token si la firma es válida; si no, null.
 *
 * @param {unknown} token
 * @param {string} secret
 */
export function readSignedId(token, secret) {
  if (typeof token !== 'string') return null;
  const [id, signature] = token.split('.');
  if (!id || !signature) return null;
  const expected = Buffer.from(sign(`id:${id}`, secret));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given) ? id : null;
}

/**
 * Valor de una cookie de la cabecera Cookie (sin dependencias).
 *
 * @param {string | undefined} header
 * @param {string} name
 */
export function readCookie(header, name) {
  for (const part of String(header ?? '').split(';')) {
    const index = part.indexOf('=');
    if (index > 0 && part.slice(0, index).trim() === name) {
      return decodeURIComponent(part.slice(index + 1).trim());
    }
  }
  return undefined;
}
