import { useTranslation } from 'react-i18next';
import { useLoadProgress } from '../diorama/utils/loadProgress.js';

/* En public/: se sirve tal cual y el navegador la pide antes que el JS del 3D. */
const PREVIEW = '/diorama/preview-movil.webp';

/**
 * Entrada del teléfono sin pantalla de carga (diseño Forja «biomap-movil»): al
 * instante se ve una foto difusa de la maqueta (1,7 KB) con la barra, el
 * buscador y las capas ya usables; una línea fina muestra el avance real del
 * relieve y, al terminar, la foto se desvanece sobre el 3D.
 *
 * @param {{ ready: boolean }} props
 */
export default function LoadProgress({ ready }) {
  const { t } = useTranslation();
  const stage = useLoadProgress((state) => state.stage);
  const progress = useLoadProgress((state) => state.progress);
  const percent = Math.round(progress * 100);
  return (
    <>
      <img
        src={PREVIEW}
        alt=""
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 h-full w-full object-cover transition-opacity duration-700 ease-out ${ready ? 'opacity-0' : 'opacity-100 motion-safe:animate-[preview-breathe_6s_ease-in-out_infinite_alternate]'}`}
      />
      {!ready && (
        <div className="pointer-events-none absolute inset-x-6 top-[calc(max(12px,env(safe-area-inset-top))+64px)] z-20 flex flex-col items-center gap-2">
          <div
            className="h-1 w-full overflow-hidden rounded-full bg-cream/40"
            role="progressbar"
            aria-label={t('load.title')}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
          >
            <div
              className="h-full w-full origin-left rounded-full bg-ochre transition-transform duration-500 ease-out"
              style={{ transform: `scaleX(${Math.max(0.04, progress)})` }}
            />
          </div>
          <p className="m-0 flex items-center gap-2 rounded-full bg-forest-dark/80 px-4 py-2 text-sm text-cream">
            <span
              className="relative block h-2 w-10 overflow-hidden rounded-full bg-cream/25"
              aria-hidden="true"
            >
              <span className="absolute inset-y-0 left-0 w-1/3 rounded-full bg-ochre motion-safe:animate-[load-scan_1.6s_cubic-bezier(0.65,0,0.35,1)_infinite]" />
            </span>
            {t(`load.${stage}`)}
          </p>
        </div>
      )}
    </>
  );
}
