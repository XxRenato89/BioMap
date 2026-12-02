import { useTranslation } from 'react-i18next';
import { layerName } from '../i18n/index.js';

/**
 * Texto legible sobre el color de una capa (lo elige el administrador): tinta
 * sobre colores claros, crema sobre oscuros (luminancia relativa WCAG).
 *
 * @param {string} hex `#rrggbb`
 */
export function textOn(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.18 ? '#14334d' : '#f3f9ff';
}

/**
 * Capas como chips (diseño Forja «biomap-movil»): «Todo» y una por capa, con su
 * color y cuántos lugares tiene. Un toque deja solo esa capa a la vista; el
 * mapa se acomoda a sus lugares (lo hace quien la usa con `onPick`).
 *
 * @param {{ layers: Array<{ id: number, slug: string, name: string, color: string }>,
 *   counts: Map<number, number>, active: number | null,
 *   onPick: (id: number | null) => void, className?: string }} props
 */
export default function LayerChips({ layers, counts, active, onPick, className = '' }) {
  const { t } = useTranslation();
  const chip =
    'flex h-11 flex-none items-center gap-2 rounded-full border-0 px-4 text-base font-bold shadow-[0_4px_14px_rgba(20,51,77,0.25)] transition-transform duration-150 active:scale-95';
  return (
    <div
      role="group"
      aria-label={t('m.layers')}
      className={`flex gap-2 overflow-x-auto px-3 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${className}`}
    >
      <button
        type="button"
        aria-pressed={active === null}
        className={`${chip} ${active === null ? 'bg-forest text-cream' : 'bg-cream text-forest'}`}
        onClick={() => onPick(null)}
      >
        {t('m.all')}
      </button>
      {layers.map((layer) => {
        const on = active === layer.id;
        const name = layerName(t, layer);
        const count = counts.get(layer.id) ?? 0;
        return (
          <button
            key={layer.id}
            type="button"
            aria-pressed={on}
            aria-label={t('m.count', { name, count })}
            className={`${chip} ${on ? '' : 'bg-cream text-forest'}`}
            style={on ? { background: layer.color, color: textOn(layer.color) } : undefined}
            onClick={() => onPick(on ? null : layer.id)}
          >
            <span
              className="h-3 w-3 flex-none rounded-full border-2 border-cream"
              style={{ background: on ? 'transparent' : layer.color }}
              aria-hidden="true"
            />
            {name}
            {on && <span className="tabular-nums opacity-90">{count}</span>}
          </button>
        );
      })}
    </div>
  );
}
