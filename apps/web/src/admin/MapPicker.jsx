import { useEffect, useMemo, useRef, useState } from 'react';
import { config } from '../config.js';

/*
 * El mapa abarca donde puede haber lugares (config.poiBounds): la maqueta detallada y un
 * borde de POI_MARGIN_KM. La foto de la maqueta (surface.webp) cubre la parte detallada;
 * el borde se ve con la foto del relieve de contexto (context.webp, 60 km alrededor).
 */
const [[WEST, SOUTH], [EAST, NORTH]] = config.poiBounds;
const PHOTO = '/diorama/surface.webp';
const CONTEXT_PHOTO = '/diorama/context.webp';
const KM_PER_LNG = 111.32 * Math.cos((((SOUTH + NORTH) / 2) * Math.PI) / 180);
/* Proporción en km (no en grados) para que el mapa no se vea estirado. */
const ASPECT = ((EAST - WEST) * KM_PER_LNG) / ((NORTH - SOUTH) * 111.32);

/** Rectángulo (%) que ocupa una zona [[oeste, sur], [este, norte]] dentro del mapa. */
const areaStyle = ([[w, s], [e, n]]) => ({
  left: `${((w - WEST) / (EAST - WEST)) * 100}%`,
  top: `${((NORTH - n) / (NORTH - SOUTH)) * 100}%`,
  width: `${((e - w) / (EAST - WEST)) * 100}%`,
  height: `${((n - s) / (NORTH - SOUTH)) * 100}%`,
});
const MIN_ZOOM = 1;
const MAX_ZOOM = 8;
/* Un toque que se mueve menos que esto (px) es un clic, no un arrastre. */
const CLICK_PX = 6;
/* Lugares a menos de esta distancia (m) se avisan: los pines se taparían en el kiosco. */
export const NEAR_M = 60;

/** Coordenada → fracción 0..1 sobre la foto. */
export const toFraction = (lng, lat) => ({
  x: (lng - WEST) / (EAST - WEST),
  y: (NORTH - lat) / (NORTH - SOUTH),
});
/** Fracción 0..1 sobre la foto → coordenada, recortada a los límites del mapa. */
export const toLngLat = (x, y) => ({
  lng: WEST + Math.min(1, Math.max(0, x)) * (EAST - WEST),
  lat: NORTH - Math.min(1, Math.max(0, y)) * (NORTH - SOUTH),
});

/** Distancia en metros entre dos coordenadas (aproximación plana, sobra a esta escala). */
export function metersBetween(a, b) {
  const k = Math.PI / 180;
  const x = (b.lng - a.lng) * k * Math.cos(((a.lat + b.lat) / 2) * k);
  const y = (b.lat - a.lat) * k;
  return Math.hypot(x, y) * 6_371_000;
}

/**
 * Encuadre (zoom y desplazamiento en fracciones de la caja) que mantiene el punto
 * `focus` (0..1) bajo el cursor al pasar de `from` a `zoom`, sin salirse de la foto.
 */
export function zoomAround(view, zoom, focus) {
  const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
  /* Punto de la foto bajo el cursor antes del zoom. */
  const px = (focus.x - view.x) / view.zoom;
  const py = (focus.y - view.y) / view.zoom;
  return clampView({ zoom: z, x: focus.x - px * z, y: focus.y - py * z });
}

/** Que la foto siempre cubra la caja (no se ve vacío al costado). */
export function clampView({ zoom, x, y }) {
  return { zoom, x: Math.min(0, Math.max(1 - zoom, x)), y: Math.min(0, Math.max(1 - zoom, y)) };
}

/**
 * Mapa 2D del panel para ubicar lugares (decisión con Corvy: 2D, liviano, sin el
 * motor 3D). Rueda o pellizco para acercar, arrastrar para moverse, clic para
 * ubicar el lugar que se edita y arrastrar su pin para ajustarlo. Buscar y los
 * filtros de capa centran el mapa en el lugar.
 *
 * @param {{ points: object[], layers: object[], selectedId: number | null,
 *   value: { lng: string, lat: string }, onPick: (lng: number, lat: number) => void,
 *   onSelect: (point: object) => void }} props
 */
export default function MapPicker({ points, layers, selectedId, value, onPick, onSelect }) {
  const box = useRef(null);
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0 });
  const [query, setQuery] = useState('');
  const [hiddenLayers, setHiddenLayers] = useState(() => new Set());
  const gesture = useRef(null);
  const pointers = useRef(new Map());
  const layerById = useMemo(() => new Map(layers.map((l) => [l.id, l])), [layers]);
  /* Límites de la foto de contexto (vienen en terrain.json, el mismo que usa el visor). */
  const [context, setContext] = useState(null);
  useEffect(() => {
    let alive = true;
    fetch('/diorama/terrain.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((meta) => {
        const b = meta?.context?.bounds;
        if (alive && b)
          setContext([
            [b.west, b.south],
            [b.east, b.north],
          ]);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const shown = points.filter((p) => !p.deletedAt && !hiddenLayers.has(p.layerId));
  const matches = query.trim()
    ? shown.filter((p) =>
        p.name
          .normalize('NFD')
          .replace(/[̀-ͯ]/g, '')
          .toLowerCase()
          .includes(query.trim().normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()),
      )
    : [];

  const here = value.lng && value.lat ? { lng: Number(value.lng), lat: Number(value.lat) } : null;
  const crowded = here
    ? points.find((p) => p.id !== selectedId && !p.deletedAt && metersBetween(here, p) < NEAR_M)
    : null;

  /* Fracción de la caja bajo un evento del puntero. */
  const boxFraction = (event) => {
    const rect = box.current.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) / rect.width,
      y: (event.clientY - rect.top) / rect.height,
    };
  };
  /* Fracción de la foto bajo un punto de la caja, según el encuadre. */
  const photoFraction = (f, v = view) => ({ x: (f.x - v.x) / v.zoom, y: (f.y - v.y) / v.zoom });

  /* Centra la foto en un lugar (acercando al menos a ×3). */
  const centerOn = (lng, lat) => {
    const p = toFraction(lng, lat);
    setView((v) => {
      const zoom = Math.max(v.zoom, 3);
      return clampView({ zoom, x: 0.5 - p.x * zoom, y: 0.5 - p.y * zoom });
    });
  };

  /* La rueda se escucha a mano (pasiva = false) para que no desplace la página. */
  useEffect(() => {
    const el = box.current;
    const onWheel = (event) => {
      event.preventDefault();
      const f = boxFraction(event);
      setView((v) => zoomAround(v, v.zoom * (event.deltaY < 0 ? 1.25 : 0.8), f));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  });

  const onPointerDown = (event) => {
    if (event.button !== undefined && event.button !== 0) return;
    pointers.current.set(event.pointerId, boxFraction(event));
    const onPin = event.target.closest?.('[data-drag-pin]');
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      gesture.current = {
        kind: 'pinch',
        dist: Math.hypot(a.x - b.x, a.y - b.y),
        mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        view,
      };
      return;
    }
    gesture.current = {
      kind: onPin ? 'pin' : 'pan',
      start: boxFraction(event),
      startPx: { x: event.clientX, y: event.clientY },
      view,
      moved: false,
    };
  };

  const onPointerMove = (event) => {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, boxFraction(event));
    const g = gesture.current;
    if (!g) return;
    if (g.kind === 'pinch' && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      setView(zoomAround(g.view, (g.view.zoom * dist) / g.dist, g.mid));
      return;
    }
    if (
      !g.moved &&
      Math.hypot(event.clientX - g.startPx.x, event.clientY - g.startPx.y) > CLICK_PX
    ) {
      g.moved = true;
      /* Recién al arrastrar se captura el puntero: así un clic simple llega a su pin. */
      box.current.setPointerCapture?.(event.pointerId);
    }
    if (!g.moved) return;
    const f = boxFraction(event);
    if (g.kind === 'pin') {
      const p = photoFraction(f);
      const { lng, lat } = toLngLat(p.x, p.y);
      onPick(lng, lat);
    } else {
      setView(
        clampView({
          zoom: g.view.zoom,
          x: g.view.x + f.x - g.start.x,
          y: g.view.y + f.y - g.start.y,
        }),
      );
    }
  };

  const onPointerUp = (event) => {
    pointers.current.delete(event.pointerId);
    const g = gesture.current;
    if (pointers.current.size > 0) return;
    gesture.current = null;
    if (!g || g.kind === 'pinch' || g.moved) return;
    /* Clic sin arrastre sobre el mapa (no sobre un pin): ahí va el lugar. */
    if (event.target.closest?.('[data-pin]')) return;
    const p = photoFraction(boxFraction(event));
    const { lng, lat } = toLngLat(p.x, p.y);
    onPick(lng, lat);
  };

  const zoomBy = (k) => setView((v) => zoomAround(v, v.zoom * k, { x: 0.5, y: 0.5 }));
  /* Los pines no crecen con el zoom: se leen igual de cerca o de lejos. */
  const pinScale = 1 / view.zoom;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <input
            type="search"
            className="h-11 w-full rounded-full border border-cream-shade bg-white px-4 text-base text-forest placeholder:text-muted focus:border-forest-light focus:outline-none focus-visible:outline-4 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[var(--focus)]"
            placeholder="Buscar un lugar en el mapa"
            aria-label="Buscar un lugar en el mapa"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {matches.length > 0 && (
            <ul className="absolute inset-x-0 top-12 z-20 m-0 max-h-64 list-none overflow-y-auto rounded-2xl bg-white p-1 shadow-[0_10px_30px_rgba(16,32,26,0.22)]">
              {matches.slice(0, 8).map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    className="flex min-h-11 w-full items-center gap-2 rounded-xl border-0 bg-transparent px-3 text-left text-forest hover:bg-cream"
                    onClick={() => {
                      setQuery('');
                      onSelect(p);
                      centerOn(p.lng, p.lat);
                    }}
                  >
                    <span
                      className="h-3 w-3 flex-none rounded-full"
                      style={{ background: layerById.get(p.layerId)?.color }}
                      aria-hidden="true"
                    />
                    {p.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="flex flex-wrap gap-1" role="group" aria-label="Capas en el mapa">
          {layers.map((layer) => {
            const on = !hiddenLayers.has(layer.id);
            return (
              <button
                key={layer.id}
                type="button"
                aria-pressed={on}
                className={`flex h-11 items-center gap-2 rounded-full border px-3 text-sm font-bold transition-transform duration-150 active:scale-95 ${on ? 'border-forest bg-white text-forest' : 'border-cream-shade bg-cream text-muted line-through'}`}
                onClick={() =>
                  setHiddenLayers((prev) => {
                    const next = new Set(prev);
                    if (next.has(layer.id)) next.delete(layer.id);
                    else next.add(layer.id);
                    return next;
                  })
                }
              >
                <span
                  className="h-3 w-3 rounded-full"
                  style={{ background: layer.color }}
                  aria-hidden="true"
                />
                {layer.name}
              </button>
            );
          })}
        </div>
      </div>

      <div
        ref={box}
        className="relative w-full touch-none select-none overflow-hidden rounded-2xl bg-forest/20 shadow-[inset_0_0_0_1px_rgba(20,51,77,0.12)]"
        style={{ aspectRatio: `${ASPECT}`, cursor: 'crosshair' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        role="application"
        aria-label="Mapa de la maqueta. Clic para ubicar el lugar; rueda o pellizco para acercar; arrastra para moverte. También puedes escribir las coordenadas en el formulario."
      >
        <div
          className="absolute inset-0 origin-top-left"
          style={{ transform: `translate(${view.x * 100}%, ${view.y * 100}%) scale(${view.zoom})` }}
        >
          {context && (
            <img
              src={CONTEXT_PHOTO}
              alt=""
              className="absolute max-w-none"
              style={areaStyle(context)}
              draggable={false}
            />
          )}
          {/* Borde de contexto atenuado: se puede ubicar ahí, pero se ve que es el entorno. */}
          <div className="absolute inset-0 bg-forest-dark/35" aria-hidden="true" />
          <img
            src={PHOTO}
            alt=""
            className="absolute max-w-none shadow-[0_0_0_2px_rgba(243,249,255,0.9)]"
            style={areaStyle(config.maxBounds)}
            draggable={false}
          />
          {shown.map((p) => {
            const f = toFraction(p.lng, p.lat);
            const isSel = p.id === selectedId;
            const layer = layerById.get(p.layerId);
            return (
              <button
                key={p.id}
                type="button"
                data-pin
                title={p.name}
                aria-label={`Editar ${p.name}`}
                onClick={(event) => {
                  event.stopPropagation();
                  onSelect(p);
                }}
                className="absolute flex items-center gap-1 border-0 bg-transparent p-0"
                style={{
                  left: `${f.x * 100}%`,
                  top: `${f.y * 100}%`,
                  transform: `translate(-50%, -50%) scale(${pinScale})`,
                  zIndex: isSel ? 3 : 2,
                }}
              >
                <span
                  className={`block rounded-full border-2 border-white shadow-[0_2px_6px_rgba(0,0,0,0.45)] ${isSel ? 'h-5 w-5 opacity-40' : 'h-4 w-4'}`}
                  style={{ background: layer?.color ?? '#1c75bc' }}
                />
                {view.zoom >= 2.5 && !isSel && (
                  <span className="whitespace-nowrap rounded-full bg-white/90 px-2 py-0.5 text-xs font-bold text-forest">
                    {p.name}
                  </span>
                )}
              </button>
            );
          })}
          {here && (
            <span
              data-drag-pin
              data-pin
              className="absolute z-[4] flex cursor-grab items-center gap-2 active:cursor-grabbing"
              style={{
                left: `${toFraction(here.lng, here.lat).x * 100}%`,
                top: `${toFraction(here.lng, here.lat).y * 100}%`,
                transform: `translate(-50%, -100%) scale(${pinScale})`,
                transformOrigin: '50% 100%',
              }}
            >
              <svg
                viewBox="0 0 24 32"
                className="h-9 w-7 drop-shadow-[0_3px_4px_rgba(0,0,0,0.45)]"
                aria-hidden="true"
              >
                <path
                  d="M12 31C6 22 2 17 2 11a10 10 0 0 1 20 0c0 6-4 11-10 20z"
                  fill="#8dc63f"
                  stroke="#14334d"
                  strokeWidth="2"
                />
                <circle cx="12" cy="11" r="4" fill="#14334d" />
              </svg>
            </span>
          )}
        </div>

        <div className="absolute right-2 top-2 flex flex-col overflow-hidden rounded-2xl bg-white shadow-[0_4px_14px_rgba(20,51,77,0.3)]">
          <button
            type="button"
            aria-label="Acercar"
            className="flex h-11 w-11 items-center justify-center border-0 border-b border-cream-shade bg-transparent text-xl font-bold text-forest"
            onClick={(e) => {
              e.stopPropagation();
              zoomBy(1.6);
            }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            +
          </button>
          <button
            type="button"
            aria-label="Alejar"
            className="flex h-11 w-11 items-center justify-center border-0 border-b border-cream-shade bg-transparent text-xl font-bold text-forest"
            onClick={(e) => {
              e.stopPropagation();
              zoomBy(1 / 1.6);
            }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            −
          </button>
          <button
            type="button"
            aria-label="Ver la maqueta entera"
            className="flex h-11 w-11 items-center justify-center border-0 bg-transparent text-sm font-bold text-forest"
            onClick={(e) => {
              e.stopPropagation();
              setView({ zoom: 1, x: 0, y: 0 });
            }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            1:1
          </button>
        </div>
      </div>

      <p className="m-0 text-sm text-muted" aria-live="polite">
        {crowded
          ? `Ojo: queda a menos de ${NEAR_M} m de «${crowded.name}»; en el kiosco los pines se taparían.`
          : here
            ? 'Arrastra el pin verde para ajustar, o haz clic en otro lugar del mapa.'
            : 'Haz clic en el mapa para ubicar el lugar.'}
      </p>
    </div>
  );
}
