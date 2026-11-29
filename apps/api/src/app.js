import compression from 'compression';
import express from 'express';
import helmet from 'helmet';
import path from 'node:path';
import { pinoHttp } from 'pino-http';
import { createAdminRouter, createEventsRouter } from './admin/admin.routes.js';
import { createTtsRouter } from './tts/tts.routes.js';
import { createHealthRouter } from './health/health.routes.js';
import { createErrorHandler, notFoundHandler } from './http/error-handlers.js';
import { createLayersRouter } from './layers/layers.routes.js';
import { createPointsRouter } from './points/points.routes.js';

/**
 * Agrega `Cache-Control: no-cache` a las respuestas JSON: el navegador debe
 * revalidar siempre, pero con el ETag recibe un 304 vacío si nada cambió.
 */
function noCache(_req, res, next) {
  res.set('Cache-Control', 'no-cache');
  next();
}

/**
 * Construye la aplicación Express sin abrir ningún puerto.
 * Todas las dependencias se inyectan, para poder probarla con objetos falsos.
 *
 * @param {object} deps
 * @param {{ query: Function }} deps.db
 * @param {{ layers?: object, points?: object }} [deps.repositories]
 * @param {{ getOrLoad: Function, invalidate: Function }} [deps.cache]
 * @param {import('pino').Logger} [deps.logger]
 * @param {string} [deps.mediaDir]
 * @param {string} [deps.mediaBaseUrl]
 * @param {string} [deps.webDir] Build del visor que se sirve en la raíz (kiosco).
 * @param {boolean} [deps.exposeStack]
 * @param {object} [deps.admin] Panel de administración: { adminRepository, sessionSecret,
 *   passwordMaxAgeDays, mapBounds }. Sin él (modo de prueba sin base) responde 503.
 * @param {object} [deps.tts] Voz de Quibar: { apiKey, voiceId, cacheDir } (ver createTtsRouter).
 */
export function createApp({
  db,
  repositories = {},
  cache,
  logger,
  mediaDir,
  mediaBaseUrl = '/media',
  webDir,
  exposeStack = false,
  admin,
  tts,
}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(
    helmet({
      contentSecurityPolicy: {
        /*
         * El visor usa imágenes blob: (visor 360°) y data: (código QR). Los
         * teléfonos entran por http en el Wi‑Fi del kiosco, sin certificado:
         * forzar https dejaría el visor en blanco.
         */
        directives: {
          'img-src': ["'self'", 'data:', 'blob:'],
          /* La voz de Quibar llega como audio y se reproduce desde un blob:. */
          'media-src': ["'self'", 'blob:'],
          /* three.js descomprime los modelos 3D con WebAssembly; esto no habilita eval(). */
          'script-src': ["'self'", "'wasm-unsafe-eval'"],
          /* Y lee sus texturas (p. ej. la de Quibar) con fetch() desde un blob:. */
          'connect-src': ["'self'", 'blob:'],
          'upgrade-insecure-requests': null,
        },
      },
    }),
  );
  /*
   * El relieve de la maqueta (.bin, unos 20 MB) viaja como "octet-stream", que
   * la compresión omite por defecto: se incluye a mano, porque es lo que más
   * pesa al abrir el visor en un teléfono.
   */
  app.use(
    compression({
      filter: (req, res) => req.path.endsWith('.bin') || compression.filter(req, res),
    }),
  );
  if (logger) app.use(pinoHttp({ logger }));
  app.use(express.json({ limit: '100kb' }));

  const api = express.Router();
  api.use(noCache);
  api.use('/health', createHealthRouter({ db }));
  api.use('/layers', createLayersRouter({ layersRepository: repositories.layers, cache }));
  api.use(
    '/points',
    createPointsRouter({
      pointsRepository: repositories.points,
      layersRepository: repositories.layers,
      cache,
      mediaBaseUrl,
    }),
  );
  if (tts) api.use('/tts', createTtsRouter(tts));
  if (admin) {
    api.use(createEventsRouter(admin));
    api.use('/admin', createAdminRouter({ db, cache, mediaDir, mediaBaseUrl, ...admin }));
  } else {
    api.use(['/sessions', '/events', '/settings', '/admin'], (_req, res) =>
      res.status(503).json({
        error: { code: 'ADMIN_UNAVAILABLE', message: 'El panel necesita la base de datos' },
      }),
    );
  }
  app.use('/api', api);

  /*
   * Imágenes estáticas. En producción las sirve el proxy inverso; aquí quedan
   * para desarrollo. Llevan caché larga porque cada archivo tendrá un nombre único.
   */
  if (mediaDir) {
    app.use(mediaBaseUrl, express.static(mediaDir, { immutable: true, maxAge: '365d' }));
  }

  /*
   * El visor ya compilado (kiosco): archivos estáticos y, para cualquier otra
   * ruta que no sea de la API, su index.html.
   */
  if (webDir) {
    /*
     * Copia ya comprimida al compilar (apps/web/scripts/precompress.mjs): el
     * mini PC no comprime el relieve (20 MB) por cada teléfono. Brotli si el
     * navegador lo acepta (solo por https), si no gzip (http del kiosco); sin
     * copia, sigue el archivo normal.
     * Sin ruta en app.use: con una, Express recortaría req.path.
     */
    app.use((req, res, next) => {
      if (!/\.[a-z0-9]+$/i.test(req.path) || !['GET', 'HEAD'].includes(req.method)) return next();
      const accepted = req.get('accept-encoding') ?? '';
      const encodings = [
        ['br', '.br'],
        ['gzip', '.gz'],
      ].filter(([name]) => new RegExp(`\\b${name}\\b`).test(accepted));
      const immutable = req.path.startsWith('/assets/');
      res.vary('Accept-Encoding');
      const tryNext = () => {
        const [encoding, suffix] = encodings.shift() ?? [];
        if (!encoding) return next();
        res.type(path.extname(req.path)).set('Content-Encoding', encoding);
        /* `root` hace que send rechace rutas con "..": no sale de webDir. */
        res.sendFile(
          `${req.path}${suffix}`,
          { root: webDir, immutable, maxAge: immutable ? '365d' : '1h' },
          (error) => {
            if (!error || res.headersSent) return;
            res.removeHeader('Content-Encoding');
            res.removeHeader('Content-Type');
            tryNext();
          },
        );
      };
      tryNext();
    });
    /* Los archivos del build llevan su huella en el nombre: no cambian nunca. */
    app.use(
      '/assets',
      express.static(`${webDir}/assets`, { immutable: true, maxAge: '365d', fallthrough: false }),
    );
    app.use(express.static(webDir, { index: 'index.html', maxAge: '1h' }));
    app.get(/^\/(?!api\/|media\/).*/, (_req, res) => res.sendFile('index.html', { root: webDir }));
  }

  app.use(notFoundHandler);
  app.use(createErrorHandler({ exposeStack, logger }));
  return app;
}
