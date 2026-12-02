import { Home, Languages, Minus, Plus, Search } from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import Compass from '../components/Compass.jsx';
import ConfettiCanvas from '../components/ConfettiCanvas.jsx';
import PassportCard, { StampRow } from '../components/Passport.jsx';
import Postcard from '../components/Postcard.jsx';
import SkipWalkButton from '../components/SkipWalkButton.jsx';
import StatusPill from '../components/StatusPill.jsx';
import { config } from '../config.js';
import Avatar from '../diorama/components/Avatar.jsx';
import DioramaCanvas from '../diorama/components/DioramaCanvas.jsx';
import DioramaView from '../diorama/components/DioramaView.jsx';
import { PoiMarkers } from '../diorama/components/PoiMarkers.jsx';
import { fitView, isInside } from '../diorama/utils/cameraMath.js';
import AvatarNarrator from '../features/avatar/AvatarNarrator.jsx';
import DiscoveryToast from '../features/avatar/DiscoveryToast.jsx';
import { parseStamps } from '../features/passport/postcard.js';
import { useTour } from '../features/tour/useTour.js';
import { useLayersQuery, usePointsQuery } from '../hooks/useApi.js';
import { useDaylight } from '../hooks/useDaylight.js';
import { useVisibleLayers } from '../hooks/useLayers.js';
import { useUserStore } from '../store/userStore.js';
import { useViewerStore } from '../store/viewerStore.js';
import { publishMainView } from '../store/viewsStore.js';
import LayerChips from './LayerChips.jsx';
import LoadProgress from './LoadProgress.jsx';
import PlaceSearch from './PlaceSearch.jsx';
import PlaceSheet from './PlaceSheet.jsx';

const timing = { refreshMs: config.refreshMs, retryMs: config.retryMs };

/* En vertical cabe menos territorio a lo ancho: se parte más lejos y centrado entre la central y Playa Quilaco, para ver todo el recorrido. */
const PHONE_HOME = { ...config.initialView, center: [-71.807, -37.727], range: 9_800 };
/* Pines y placas más chicos que en el kiosco: caben más nombres sin taparse. */
const PIN_SCALE = 0.8;
/* Debe coincidir con la cámara de DioramaView. */
const FOV = 32;
/* Rumbos que prueba el inicio: en vertical, girar el mapa a lo largo de los lugares deja verlos más de cerca. */
const HEADINGS = [-45, -30, -15, 0, 15, 30, 45];
/* Con la ficha abajo, el lugar sube a la parte alta de la pantalla. */
const SHEET_SHIFT = { x: 0, y: 0.2 };

/**
 * BioMap Mobile: la misma maqueta 3D, la misma mascota y el mismo recorrido
 * que el kiosco, con una interfaz pensada para el teléfono: buscador arriba,
 * el recorrido y el zoom a mano, y la ficha del lugar como una hoja que sube
 * desde abajo.
 * Al tocar un lugar, Quibar camina hasta él y se abre su ficha. Si el código
 * QR trae `?point=ID`, abre directo ese lugar.
 */
export default function MobileApp() {
  const { t, i18n } = useTranslation();
  const { layers, failing: layersFailing } = useLayersQuery(timing);
  const { points, failing: pointsFailing } = usePointsQuery(timing);
  const visibleLayerIds = useVisibleLayers(layers);
  const selectedPointIds = useViewerStore((state) => state.selectedPointIds);
  const drained = useViewerStore((state) => state.drained);
  const tour = useUserStore((state) => state.tour);
  const visitedPoints = useUserStore((state) => state.visitedPoints);
  const sky = useDaylight().sky.map((color) => `#${color.getHexString()}`);
  const mainRef = useRef(null);
  const viewerRef = useRef(null);
  const [panel, setPanel] = useState(null);
  /* Sin pantalla de carga: la interfaz se usa desde el primer instante (ver LoadProgress). */
  const [ready, setReady] = useState(false);
  const markReady = useCallback(() => setReady(true), []);
  const passportOpen = useUserStore((state) => state.passportOpen);
  const setPassportOpen = useUserStore((state) => state.setPassportOpen);
  const [postcardOpen, setPostcardOpen] = useState(false);
  /* Código QR del kiosco con `?sellos=1,6`: el teléfono parte con esos sellos ya ganados. */
  const carried = useRef(false);
  useEffect(() => {
    if (carried.current || tour.length === 0) return;
    carried.current = true;
    parseStamps(window.location.search, tour).forEach(useUserStore.getState().visitPoint);
  }, [tour]);
  /* Proporción de la pantalla: cambia al girar el teléfono y con ella el encuadre de inicio. */
  const [aspect, setAspect] = useState(() => window.innerWidth / window.innerHeight);
  useEffect(() => {
    const onResize = () => setAspect(window.innerWidth / window.innerHeight);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const { selectPoint, arrive, closePoint } = useTour({
    points,
    camera: mainRef,
    sheetShift: SHEET_SHIFT,
  });

  const layerById = useMemo(() => new Map(layers.map((layer) => [layer.id, layer])), [layers]);
  const onMap = useMemo(
    () =>
      points.features.filter(
        (feature) =>
          layerById.has(feature.properties.layerId) &&
          isInside(feature.geometry.coordinates, config.poiBounds),
      ),
    [points, layerById],
  );

  /* Chips de capas: cuántos lugares tiene cada una y cuál está sola a la vista. */
  const counts = useMemo(() => {
    const map = new Map();
    for (const f of onMap) map.set(f.properties.layerId, (map.get(f.properties.layerId) ?? 0) + 1);
    return map;
  }, [onMap]);
  const activeLayer =
    layers.length > 1 && visibleLayerIds.size === 1 ? [...visibleLayerIds][0] : null;

  /* Inicio: el encuadre justo para ver todos los lugares en esta pantalla. */
  const home = useMemo(
    () =>
      onMap.length > 1
        ? fitView(
            onMap.map((f) => f.geometry.coordinates),
            {
              aspect,
              fov: FOV,
              base: PHONE_HOME,
              headings: HEADINGS,
              maxRange: config.maxRange,
            },
          )
        : PHONE_HOME,
    [onMap, aspect],
  );
  /* Al girar el teléfono, la vista general se vuelve a encuadrar (si no hay una ficha abierta). */
  const lastAspect = useRef(aspect);
  useEffect(() => {
    if (lastAspect.current === aspect) return;
    lastAspect.current = aspect;
    if (useViewerStore.getState().selectedPointIds.length === 0) mainRef.current?.resetView();
  }, [aspect]);
  /* Toque en un grupo de pines: la cámara se acerca y los pines se separan solos. */
  const openCluster = (feature, fit) => {
    const view = mainRef.current?.view();
    if (!feature || !view) return;
    /* De un toque: al centro del grupo y lo justo para que sus pines se separen. */
    mainRef.current.flyTo({
      ...view,
      center: fit?.center ?? feature.geometry.coordinates,
      range: view.range * (fit?.factor ?? 0.45),
    });
  };
  /* Los lugares llegan después de la maqueta: la primera vez, la cámara va al nuevo inicio. */
  const fitted = useRef(false);
  useEffect(() => {
    if (fitted.current || onMap.length < 2) return;
    fitted.current = true;
    const hasPointLink = new URLSearchParams(window.location.search).has('point');
    if (!hasPointLink && useViewerStore.getState().selectedPointIds.length === 0)
      mainRef.current?.resetView();
  }, [onMap]);

  /* Un lugar por vez: la ficha abierta es la última. */
  const selectedId = selectedPointIds.at(-1) ?? null;
  const selected = points.features.find((f) => f.properties.id === selectedId) ?? null;
  const step = selected ? tour.indexOf(Number(selected.properties.id)) + 1 : 0;
  const next =
    step > 0 && step < tour.length
      ? (points.features.find((f) => Number(f.properties.id) === tour[step]) ?? null)
      : null;
  /* Barra de abajo: cuántas paradas lleva y cuál sigue (la primera sin visitar). */
  const isVisited = (id) => visitedPoints.some((v) => Number(v) === id);
  const done = tour.filter(isVisited).length;
  const pendingId = tour.find((id) => !isVisited(id));
  const pending = points.features.find((f) => Number(f.properties.id) === pendingId) ?? null;

  /* El idioma sigue al de la interfaz, y el teléfono no hereda el estado de otra visita. */
  useEffect(() => {
    document.documentElement.lang = i18n.language;
  }, [i18n.language]);
  useEffect(() => () => useViewerStore.getState().resetAll(), []);

  /* Código QR con `?point=ID`: abre ese lugar apenas la maqueta está lista. */
  const linked = useRef(false);
  useEffect(() => {
    const id = Number(new URLSearchParams(window.location.search).get('point'));
    const feature = points.features.find((f) => f.properties.id === id);
    if (linked.current || !feature) return undefined;
    const timer = setInterval(() => {
      if (!mainRef.current?.flyTo) return;
      linked.current = true;
      clearInterval(timer);
      arrive(feature);
    }, 500);
    return () => clearInterval(timer);
  }, [points, arrive]);

  /* Un chip deja sola su capa y el mapa se acomoda a sus lugares (todos, con «Todo»). */
  const pickLayer = (id) => {
    useViewerStore.getState().showOnlyLayer(
      id,
      layers.map((layer) => layer.id),
    );
    const coords = onMap
      .filter((f) => id === null || f.properties.layerId === id)
      .map((f) => f.geometry.coordinates);
    if (id === null || coords.length < 2) {
      if (id === null) mainRef.current?.resetView();
      else if (coords.length === 1)
        mainRef.current?.flyTo({ ...home, center: coords[0], range: home.range * 0.4 });
      return;
    }
    mainRef.current?.flyTo(
      fitView(coords, {
        aspect,
        fov: FOV,
        base: PHONE_HOME,
        headings: HEADINGS,
        maxRange: config.maxRange,
      }),
    );
  };

  const pick = (id) => {
    setPanel(null);
    selectPoint(id);
  };
  /* Época: «2000» vacía el embalse (igual que en el kiosco, parte desde la vista general). */
  const toggleEpoch = () => {
    if (!drained) mainRef.current?.resetView();
    useViewerStore.getState().toggleDrained();
  };

  const messages = layersFailing || pointsFailing ? [t('status.offline')] : [];
  const iconButton =
    'flex h-14 w-14 flex-none items-center justify-center rounded-full border-0 bg-cream text-forest shadow-[0_4px_14px_rgba(20,51,77,0.3)]';

  return (
    <main
      ref={viewerRef}
      className="fixed inset-0 overflow-hidden select-none"
      style={{ background: `linear-gradient(180deg, ${sky[0]}, ${sky[1]} 45%, ${sky[2]})` }}
    >
      <LoadProgress ready={ready} />
      <DioramaCanvas eventSource={viewerRef} />
      <DioramaView
        ref={mainRef}
        id="main"
        config={config}
        homeView={home}
        fog={[16, 38]}
        fogColor={sky[2]}
        label={t('mapLabel')}
        onView={publishMainView}
        onTiltChange={() => {}}
        onReady={markReady}
      >
        <Avatar points={points} onArrivedAtPoint={arrive} marker />
        <PoiMarkers
          points={points}
          layers={layers}
          visibleLayerIds={visibleLayerIds}
          selectedIds={selectedPointIds}
          viewId="main"
          onSelectPoint={selectPoint}
          onOpenCluster={openCluster}
          pinScale={PIN_SCALE}
        />
      </DioramaView>

      <div className="pointer-events-none absolute inset-0 z-10 [&>*]:pointer-events-auto">
        <header className="absolute inset-x-0 top-0 flex items-center gap-2 px-3 pt-[max(12px,env(safe-area-inset-top))]">
          <button
            type="button"
            className="flex h-14 min-w-0 flex-1 items-center gap-3 rounded-full border-0 bg-cream px-5 text-left text-forest shadow-[0_4px_14px_rgba(20,51,77,0.3)]"
            aria-label={t('search.label')}
            onClick={() => setPanel('search')}
          >
            <span className="font-display text-xl font-extrabold tracking-wide">BioMap</span>
            <span className="h-6 w-px bg-forest/20" aria-hidden="true" />
            <Search size={20} aria-hidden="true" className="flex-none" />
            <span className="truncate text-lg text-muted">{t('search.placeholder')}</span>
          </button>
          <button
            type="button"
            className={iconButton}
            aria-label={t('a11y.languageLabel')}
            onClick={() => i18n.changeLanguage(i18n.language === 'es' ? 'en' : 'es')}
          >
            <span className="flex flex-col items-center leading-none">
              <Languages size={16} aria-hidden="true" />
              <span className="mt-0.5 text-sm font-extrabold uppercase">
                {i18n.language.slice(0, 2)}
              </span>
            </span>
          </button>
        </header>

        {messages.length > 0 && (
          <div className="absolute inset-x-3 top-[84px] flex justify-center">
            <StatusPill messages={messages} />
          </div>
        )}

        <div className="absolute right-3 top-[88px]">
          <Compass onResetNorth={() => mainRef.current?.resetNorth()} />
        </div>

        {/* Es una reconstrucción ilustrativa: se dice en pantalla mientras el embalse está vacío. */}
        {drained && !selected && !panel && (
          <p
            className="absolute left-3 right-[72px] top-[88px] m-0 rounded-2xl bg-cream p-3 text-xs leading-snug text-forest shadow-[0_4px_14px_rgba(20,51,77,0.3)]"
            aria-live="polite"
          >
            {t('epoch.note')}
          </p>
        )}

        {!selected && !panel && (
          <>
            <div className="absolute inset-x-3 bottom-[max(16px,env(safe-area-inset-bottom))] flex items-center gap-2 rounded-[28px] bg-cream p-2 text-forest shadow-[0_6px_20px_rgba(20,51,77,0.35)]">
              {tour.length > 0 && (
                <button
                  type="button"
                  className="flex h-14 min-w-0 flex-1 flex-col justify-center rounded-[22px] border-0 bg-forest px-4 text-left text-white transition-transform duration-150 active:scale-[0.98]"
                  onClick={() => (pending ? pick(pending.properties.id) : setPassportOpen(true))}
                >
                  {/* Arriba la cuenta y los sellos chicos; abajo el lugar que sigue, a lo ancho
                      (antes los sellos le quitaban la mitad y el nombre quedaba cortado). */}
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-sm opacity-85 tabular-nums">
                      {t('m.passport', { name: t('passport.name'), done, total: tour.length })}
                    </span>
                    <StampRow size={18} />
                  </span>
                  <span className="block truncate text-base leading-tight font-extrabold">
                    {pending ? t('m.next', { name: pending.properties.name }) : t('m.tourDone')}
                  </span>
                </button>
              )}
              <button
                type="button"
                className="flex h-14 w-14 flex-none items-center justify-center rounded-[22px] border-0 bg-transparent text-forest"
                aria-label={t('controls.reset')}
                onClick={() => mainRef.current?.resetView()}
              >
                <Home size={24} aria-hidden="true" />
              </button>
            </div>
            {layers.length > 1 && (
              <LayerChips
                layers={layers}
                counts={counts}
                active={activeLayer}
                onPick={pickLayer}
                className="absolute inset-x-0 bottom-[calc(max(16px,env(safe-area-inset-bottom))+84px)] motion-safe:animate-[rise-in_420ms_cubic-bezier(0.16,1,0.3,1)_both]"
              />
            )}
            {/* En horizontal (pantalla baja) se corre a la izquierda de la brújula para no taparla. */}
            <div className="absolute bottom-[calc(max(16px,env(safe-area-inset-bottom))+148px)] right-3 flex flex-col overflow-hidden rounded-2xl bg-cream text-forest shadow-[0_4px_14px_rgba(20,51,77,0.3)] [@media(max-height:520px)]:right-[76px]">
              <button
                type="button"
                className={`flex h-12 w-12 items-center justify-center border-0 border-b border-forest/15 text-sm font-extrabold ${drained ? 'bg-forest text-white' : 'bg-transparent'}`}
                aria-label={`${t('dock.epoch')}: ${drained ? t('epoch.year2000') : t('epoch.today')}`}
                aria-pressed={drained}
                onClick={toggleEpoch}
              >
                {drained ? t('epoch.year2000') : t('epoch.today')}
              </button>
              <button
                type="button"
                className="flex h-12 w-12 items-center justify-center border-0 border-b border-forest/15 bg-transparent"
                aria-label={t('controls.zoomIn')}
                onClick={() => mainRef.current?.zoomBy(0.55)}
              >
                <Plus size={24} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="flex h-12 w-12 items-center justify-center border-0 bg-transparent"
                aria-label={t('controls.zoomOut')}
                onClick={() => mainRef.current?.zoomBy(1.8)}
              >
                <Minus size={24} aria-hidden="true" />
              </button>
            </div>
          </>
        )}
      </div>

      {selected && !panel && (
        <PlaceSheet
          key={selected.properties.id}
          feature={selected}
          layer={layerById.get(selected.properties.layerId)}
          step={step}
          total={tour.length}
          visited={visitedPoints.some((v) => Number(v) === Number(selected.properties.id))}
          next={next}
          onNext={pick}
          onClose={() => closePoint(selected.properties.id)}
        />
      )}
      {panel === 'search' && (
        <PlaceSearch
          features={onMap}
          layers={layerById}
          onPick={pick}
          onClose={() => setPanel(null)}
        />
      )}

      <AvatarNarrator />
      <DiscoveryToast />
      <SkipWalkButton />
      <ConfettiCanvas />
      <AnimatePresence>
        {passportOpen && (
          <PassportCard
            onClose={() => setPassportOpen(false)}
            onGo={(id) => {
              setPassportOpen(false);
              pick(id);
            }}
            onPostcard={() => {
              setPassportOpen(false);
              setPostcardOpen(true);
            }}
          />
        )}
        {postcardOpen && <Postcard onClose={() => setPostcardOpen(false)} />}
      </AnimatePresence>
    </main>
  );
}
