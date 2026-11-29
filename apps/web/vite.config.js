import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

/**
 * En desarrollo, Vite reenvía /api a la API para que todo salga
 * del mismo origen (sin CORS). En Docker, API_PROXY_TARGET apunta al servicio `api`.
 */
const apiTarget = process.env.API_PROXY_TARGET ?? 'http://localhost:3000';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    /* /media sale de public/media (mismas fotos que la API): así se ven aunque la API esté apagada. */
    proxy: { '/api': apiTarget },
  },
  build: {
    /*
     * El motor 3D (three.js y react-three) va en su propio archivo para que el
     * navegador lo guarde en caché aparte del código del visor.
     */
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        /*
         * Función y no lista: con la lista, Rollup mete también las dependencias
         * (React incluido) en ese archivo, y el teléfono y el panel admin terminaban
         * bajando todo el motor 3D aunque no lo usen.
         */
        manualChunks(id) {
          if (/[\\/]node_modules[\\/](three|@react-three)[\\/]/.test(id)) return 'three';
          /*
           * React (y sus stores) aparte, junto con el ayudante de precarga de Vite: si no,
           * Rollup los mete en `three` (react-three depende de ellos) y el index.html
           * precargaba el motor 3D (1,1 MB) para todos, panel admin incluido.
           */
          if (id.includes('vite/preload-helper')) return 'react';
          if (
            /[\\/]node_modules[\\/](react|react-dom|scheduler|zustand|use-sync-external-store)[\\/]/.test(
              id,
            )
          )
            return 'react';
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{js,jsx}'],
    setupFiles: ['src/test/setup.js'],
  },
});
