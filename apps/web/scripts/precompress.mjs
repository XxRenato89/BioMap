/**
 * Después de `vite build`: deja junto a cada archivo pesado del visor sus copias
 * comprimidas (`archivo.br` y `archivo.gz`). La API (apps/api/src/app.js) envía
 * la mejor que acepte el navegador, así el mini PC del kiosco no comprime 20 MB
 * de relieve por cada teléfono. Hacen falta las dos: los navegadores solo piden
 * brotli por https, y el kiosco y sus teléfonos usan http.
 *
 * Uso: node scripts/precompress.mjs [carpeta]   (por defecto, dist)
 */
import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';

const toBrotli = promisify(brotliCompress);
const toGzip = promisify(gzip);
/* Ya comprimidos (webp, woff2, png…) no ganan nada. index.html cambia en cada build y pesa 1 KB. */
const TYPES = new Set(['.js', '.css', '.json', '.bin', '.glb', '.svg', '.webmanifest']);
const MIN_BYTES = 4096;

const root = path.resolve(process.argv[2] ?? 'dist');
const files = (await readdir(root, { recursive: true }))
  .map((name) => path.join(root, name))
  .filter((file) => TYPES.has(path.extname(file)));

let before = 0;
let after = 0;
/* zlib asíncrono: los archivos se comprimen en paralelo en el pool de hilos. */
await Promise.all(
  files.map(async (file) => {
    if ((await stat(file)).size < MIN_BYTES) return;
    const data = await readFile(file);
    const [br, gz] = await Promise.all([
      toBrotli(data, {
        params: {
          [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY,
          [constants.BROTLI_PARAM_SIZE_HINT]: data.length,
        },
      }),
      toGzip(data, { level: constants.Z_BEST_COMPRESSION }),
    ]);
    /* Si no achica al menos un 10 %, no vale la pena. */
    if (gz.length > data.length * 0.9) return;
    await Promise.all([writeFile(`${file}.br`, br), writeFile(`${file}.gz`, gz)]);
    before += data.length;
    after += gz.length;
  }),
);
const mb = (bytes) => `${(bytes / 1e6).toFixed(1)} MB`;
console.log(`precompress: ${mb(before)} → ${mb(after)} con gzip (menos con brotli)`);
