import { Sparkles } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useAvatarStore } from '../../store/avatarStore.js';
import { speakAsQuibar } from './voice.js';

/* Cuánto queda a la vista el aviso (ms): después se va solo. */
export const DISCOVERY_MS = 5500;

/**
 * Aviso de un lugar secreto que Quibar encontró al pasar: entra con un destello,
 * una barra muestra cuánto le queda y se va solo. No detiene a Quibar ni se queda
 * esperando que lo cierren (la ficha del lugar ya quedó disponible en el mapa).
 */
export default function DiscoveryToast() {
  const { t } = useTranslation();
  const discovery = useAvatarStore((state) => state.discovery);
  const muted = useAvatarStore((state) => state.muted);
  const clearDiscovery = useAvatarStore((state) => state.clearDiscovery);

  useEffect(() => {
    if (!discovery) return undefined;
    let stopVoice;
    try {
      if (!muted && !discovery.hint)
        stopVoice = speakAsQuibar(t('avatar.secret', { name: discovery.name }));
    } catch {
      /* Sin voz en este navegador: el aviso igual se muestra. */
    }
    const timer = setTimeout(clearDiscovery, DISCOVERY_MS);
    return () => {
      clearTimeout(timer);
      stopVoice?.();
    };
  }, [discovery, muted, clearDiscovery, t]);

  return (
    <AnimatePresence>
      {discovery && (
        <motion.div
          key={discovery.at}
          role="status"
          className="pointer-events-none fixed left-1/2 top-[96px] z-40 w-[min(420px,calc(100vw-32px))] -translate-x-1/2 overflow-hidden rounded-[22px] border border-white/25 bg-forest/95 px-5 py-4 text-white shadow-[0_18px_40px_rgba(0,0,0,0.35)]"
          initial={{ opacity: 0, y: -24, scale: 0.9 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -16, scale: 0.96 }}
          transition={{ type: 'spring', damping: 20, stiffness: 260 }}
        >
          <div className="flex items-center gap-3.5">
            <motion.span
              className="flex h-11 w-11 flex-none items-center justify-center rounded-2xl bg-warning text-forest"
              initial={{ rotate: -40, scale: 0.4 }}
              animate={{ rotate: 0, scale: [0.4, 1.25, 1] }}
              transition={{ duration: 0.6, ease: 'easeOut' }}
              aria-hidden="true"
            >
              <Sparkles size={24} strokeWidth={2.4} />
            </motion.span>
            <div className="min-w-0">
              <p className="m-0 text-xs font-bold uppercase tracking-wider text-mint">
                {discovery.hint ? t('pin.secret') : t('avatar.found')}
              </p>
              {/* Pista (al tocar un «?»): el nombre sigue oculto hasta descubrirlo. */}
              {!discovery.hint && (
                <p className="m-0 truncate text-lg font-extrabold">{discovery.name}</p>
              )}
              <p className="m-0 text-sm text-white/80">
                {discovery.hint ? t('avatar.hint') : t('avatar.foundBy')}
              </p>
            </div>
          </div>
          {/* Cuánto le queda al aviso antes de irse solo. */}
          <motion.span
            className="absolute bottom-0 left-0 h-1 bg-warning"
            initial={{ width: '100%' }}
            animate={{ width: '0%' }}
            transition={{ duration: DISCOVERY_MS / 1000, ease: 'linear' }}
            aria-hidden="true"
          />
        </motion.div>
      )}
    </AnimatePresence>
  );
}
