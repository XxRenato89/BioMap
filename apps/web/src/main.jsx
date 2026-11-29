import '@fontsource/atkinson-hyperlegible/400.css';
import '@fontsource/atkinson-hyperlegible/700.css';
import '@fontsource-variable/bricolage-grotesque';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'motion/react';
import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { initAnalytics } from './api/analytics.js';
import { loadSettings } from './api/client.js';
import { config, PHONE_QUERY } from './config.js';
import i18n from './i18n/index.js';
import './styles/index.css';

/**
 * Cliente de datos del visor. En un kiosco la ventana casi nunca pierde ni
 * recupera el foco, así que el refresco depende solo del sondeo periódico.
 */
const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: false, refetchOnReconnect: true } },
});

/*
 * Teléfono (pantalla angosta) o `?movil`: BioMap Mobile, una pantalla distinta y
 * liviana. Cada vista se carga por separado, así el teléfono no baja la maqueta 3D
 * ni el kiosco el mapa móvil.
 */
const isPhone =
  window.matchMedia(PHONE_QUERY).matches ||
  new URLSearchParams(window.location.search).has('movil');
/* /admin: el panel de administración (no carga la maqueta). */
const isAdmin = window.location.pathname.startsWith('/admin');
const Viewer = lazy(() =>
  isAdmin
    ? import('./admin/AdminApp.jsx')
    : isPhone
      ? import('./mobile/MobileApp.jsx')
      : import('./App.jsx'),
);

/*
 * En el teléfono, un service worker guarda el visor y sus datos para seguir
 * usándolo fuera del Wi‑Fi del kiosco. El navegador solo lo permite por https
 * (o localhost): por http simplemente no se registra. El kiosco no lo usa: su
 * servidor es local y una copia guardada podría dejarlo con una versión vieja.
 */
if (isPhone && !isAdmin && import.meta.env.PROD && 'serviceWorker' in navigator)
  navigator.serviceWorker.register('/sw.js').catch(() => {});

/*
 * Kiosco táctil: mantener el dedo presionado no abre el menú del navegador.
 */
if (!isPhone && !isAdmin) window.addEventListener('contextmenu', (event) => event.preventDefault());

/*
 * Pantalla completa (teléfono y navegador): el navegador solo la permite tras
 * un toque, así que se pide en cada toque mientras no lo esté. Si la persona
 * sale (gesto atrás, Esc), el siguiente toque la recupera. En iPhone Safari no
 * existe: allí se logra con "Agregar a pantalla de inicio" (ver manifest).
 */
if (!isAdmin && document.documentElement.requestFullscreen) {
  window.addEventListener('pointerup', () => {
    if (!document.fullscreenElement)
      document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
  });
}

/*
 * Visor: mide el uso (anónimo) y toma la configuración guardada en el panel
 * antes de montar, para que los tiempos del kiosco y el QR ya vengan con ella.
 */
if (!isAdmin) initAnalytics({ kind: isPhone ? 'phone' : 'kiosk', language: i18n.language });
const ready = isAdmin ? Promise.resolve() : loadSettings(config);

/**
 * Monta el visor en el elemento #root de index.html. Fuentes, íconos y el
 * relieve de la maqueta van dentro del build: el visor no pide nada a internet.
 */
ready.then(() =>
  createRoot(document.getElementById('root')).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        {/* Las animaciones de motion respetan «reducir movimiento» del sistema. */}
        <MotionConfig reducedMotion="user">
          <Suspense fallback={null}>
            <Viewer />
          </Suspense>
        </MotionConfig>
      </QueryClientProvider>
    </StrictMode>,
  ),
);
