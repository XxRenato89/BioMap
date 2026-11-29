import { PerspectiveCamera, View } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import { Suspense, useCallback, useEffect, useState } from 'react';
import CameraRig from './CameraRig.jsx';
import DioramaScene from './DioramaScene.jsx';
import Landmarks from './Landmarks.jsx';
import { DEBUG, SceneBreakdown } from './RenderStats.jsx';
import { stageDone } from '../utils/loadProgress.js';

/**
 * Avisa cuando la maqueta terminó de cargar (se monta al resolverse el Suspense).
 */
function Ready({ onReady }) {
  useEffect(() => {
    stageDone('ready');
    onReady();
  }, [onReady]);
  return null;
}

/**
 * Mantiene al día el tamaño de la vista para lo que va dentro (pines HTML y su reparto).
 * drei View le pasa al portal de R3F el rectángulo que medía al crearse, y R3F no lo
 * actualiza: al cambiar el tamaño de la ventana los globos se calculaban con el ancho
 * viejo y se despegaban de su poste. Se fija un momento después de cada cambio, cuando
 * el lienzo ya terminó de actualizarse (si no, su actualización lo pisa).
 */
function ViewSize({ element }) {
  const set = useThree((state) => state.set);
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => {
    if (!element) return undefined;
    let timer;
    const sync = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const { width, height, top, left } = element.getBoundingClientRect();
        set((state) => ({ size: { ...state.size, width, height, top, left } }));
        invalidate();
      }, 150);
    };
    const observer = new ResizeObserver(sync);
    observer.observe(element);
    return () => {
      observer.disconnect();
      clearTimeout(timer);
    };
  }, [element, set, invalidate]);
  return null;
}

/**
 * Una vista de la maqueta (la general o una ventana de exploración). Todas
 * se dibujan en un único canvas WebGL, cada una en su rectángulo de pantalla
 * y con su propia cámara: así cinco personas exploran a la vez sin multiplicar
 * el costo de la tarjeta gráfica. `children` son objetos 3D extra (marcadores).
 *
 * @param {object} props
 * @param {import('react').Ref<object>} [props.ref] Órdenes de cámara (ver CameraRig).
 * @param {string} props.id Identifica la vista para los toques.
 * @param {ReturnType<import('../../config.js').buildConfig>} props.config
 * @param {object} props.homeView
 * @param {object | null} [props.startView]
 * @param {boolean} [props.shadows]
 * @param {string | null} [props.background] Color de fondo; null deja ver el fondo de la página.
 * @param {[number, number]} props.fog Distancias de inicio y fin de la bruma.
 * @param {string} [props.fogColor] Color de la bruma (el del horizonte del cielo).
 * @param {boolean} [props.visible]
 * @param {string} props.label Nombre accesible.
 * @param {() => void} [props.onReady] Avisa cuando la maqueta terminó de armarse.
 */
export default function DioramaView({
  ref,
  id,
  config,
  homeView,
  startView = null,
  shadows = false,
  forest = true,
  background = null,
  fog,
  fogColor: horizon = '#dcd8c8',
  visible = true,
  label,
  onView,
  onTiltChange,
  onReady,
  children,
}) {
  const [element, setElement] = useState(null);
  /* Sin pantalla de espera: el mapa aparece apenas está armado. */
  const markReady = useCallback(() => onReady?.(), [onReady]);
  /* Bruma del color del cielo cerca del horizonte: el paisaje se funde con él. */
  const fogColor = background ?? horizon;
  return (
    <div
      ref={setElement}
      className="absolute inset-0 touch-none"
      data-view={id}
      role="region"
      aria-label={label}
    >
      <View className="absolute inset-0" visible={visible}>
        {background && <color attach="background" args={[background]} />}
        <fog attach="fog" args={[fogColor, ...fog]} />
        <PerspectiveCamera makeDefault fov={32} near={0.01} far={200} />
        <ViewSize element={element} />
        <Suspense fallback={null}>
          <DioramaScene shadows={shadows} forest={forest} />
          <Landmarks shadows={shadows} />
          {DEBUG && <SceneBreakdown />}
          {element && (
            <CameraRig
              ref={ref}
              config={config}
              homeView={homeView}
              startView={startView}
              domElement={element}
              onView={onView}
              onTiltChange={onTiltChange}
            />
          )}
          {children}
          <Ready onReady={markReady} />
        </Suspense>
      </View>
    </div>
  );
}
