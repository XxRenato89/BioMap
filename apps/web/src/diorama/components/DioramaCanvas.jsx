import { View } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef, useState } from 'react';
import { ACESFilmicToneMapping } from 'three';
import { setFrameRequester } from '../utils/frame.js';
import { browserStorage, saveTier, TIERS, useRenderStore } from '../utils/quality.js';
import RenderStats, { DEBUG } from './RenderStats.jsx';

/**
 * Deja disponible `requestFrame()` fuera del canvas (por ejemplo, al
 * arrastrar una ventana, para que su vista se redibuje en el nuevo lugar).
 */
function FrameBridge() {
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => setFrameRequester(invalidate), [invalidate]);
  return null;
}

/**
 * Exposición y sombras estáticas: el mapa de sombras (4096 px) se dibuja una
 * vez y solo se rehace cuando algo lo pide (`gl.shadowMap.needsUpdate`), no
 * en cada cuadro de la animación del agua.
 */
function RendererSetup() {
  const gl = useThree((state) => state.gl);
  useEffect(() => {
    gl.toneMappingExposure = 1.2;
    gl.shadowMap.autoUpdate = false;
    gl.shadowMap.needsUpdate = true;
  }, [gl]);
  return null;
}

/*
 * Medición: solo cuenta los cuadros mientras la cámara se mueve (quieta, la
 * maqueta se dibuja a propósito a pocos fps y eso no dice nada del equipo).
 * Cada ventana son WINDOW cuadros en movimiento.
 */
const WINDOW = 45;
export const SLOW_FPS = 28;
export const FAST_FPS = 55;

/**
 * Decide si cambiar de nivel según las últimas ventanas medidas (fps promedio):
 * −1 si la última fue lenta; +1 si las tres últimas fueron holgadas y nunca se
 * bajó en esta sesión (evita subir y bajar en ciclo); 0 en otro caso.
 *
 * @param {number[]} windows fps de cada ventana, de la más vieja a la más nueva.
 * @param {boolean} loweredThisSession
 * @returns {-1 | 0 | 1}
 */
export function qualityStep(windows, loweredThisSession) {
  const last = windows.at(-1);
  if (last === undefined) return 0;
  if (last < SLOW_FPS) return -1;
  if (!loweredThisSession && windows.length >= 3 && windows.slice(-3).every((f) => f >= FAST_FPS))
    return 1;
  return 0;
}

/**
 * Densidad de dibujo y nivel adaptativos (ver TIERS en quality.js): al mover la
 * cámara se dibuja a `dprMoving` y, 300 ms después de que se detiene, una vez
 * nítido a `dprStill` (nunca más que la pantalla). Con la cámara en movimiento
 * mide los fps y baja o sube el nivel; el nivel queda guardado en el equipo.
 */
function AdaptiveQuality({ onDpr }) {
  const invalidate = useThree((state) => state.invalidate);
  const tier = useRenderStore((state) => state.tier);
  const moving = useRenderStore((state) => state.moving);
  const measure = useRef({ frames: 0, start: 0, windows: [], lowered: false });

  useEffect(() => {
    const device = window.devicePixelRatio || 1;
    const { dprMoving, dprStill } = TIERS[tier];
    if (moving) {
      onDpr(Math.min(device, dprMoving));
      return undefined;
    }
    const timer = setTimeout(() => {
      onDpr(Math.min(device, dprStill));
      invalidate();
    }, 300);
    return () => clearTimeout(timer);
  }, [moving, tier, onDpr, invalidate]);

  useFrame(() => {
    const m = measure.current;
    const now = performance.now();
    if (!useRenderStore.getState().moving) {
      m.frames = 0;
      return;
    }
    if (m.frames === 0) m.start = now;
    m.frames += 1;
    if (m.frames < WINDOW) return;
    m.windows.push(((m.frames - 1) * 1000) / (now - m.start));
    m.frames = 0;
    const step = qualityStep(m.windows, m.lowered);
    if (step === 0) return;
    const before = useRenderStore.getState().tier;
    useRenderStore.getState().stepTier(step);
    if (useRenderStore.getState().tier !== before) {
      if (step < 0) m.lowered = true;
      m.windows = [];
    }
  });
  return null;
}

/**
 * Si la GPU se queda sin memoria (típico en teléfonos con texturas grandes),
 * el navegador pierde el contexto WebGL y la maqueta queda en blanco. Se baja
 * al nivel mínimo (texturas de 2048) y se recarga la página.
 */
function ContextGuard() {
  const gl = useThree((state) => state.gl);
  useEffect(() => {
    const canvas = gl.domElement;
    const lost = (event) => {
      event.preventDefault();
      saveTier(browserStorage(), 'low');
      setTimeout(() => window.location.reload(), 1200);
    };
    canvas.addEventListener('webglcontextlost', lost);
    return () => canvas.removeEventListener('webglcontextlost', lost);
  }, [gl]);
  return null;
}

/**
 * Único canvas WebGL del visor. Dibuja "a pedido" (solo cuando algo cambia):
 * a fps completos mientras se toca, y al ritmo de `ambientFps` del nivel para
 * lo que se anima solo (agua, Quibar), así la GPU descansa entre toques.
 *
 * @param {{ eventSource: import('react').RefObject<HTMLElement> }} props
 */
export default function DioramaCanvas({ eventSource }) {
  const [dpr, setDpr] = useState(() => Math.min(window.devicePixelRatio || 1, 1.5));
  /* El antialias multimuestra se elige al crear el contexto: en el nivel bajo no
     se pide (en 4K cuesta mucho en gráficos integrados; el cuadro quieto ya se
     dibuja a 1,5× y se ve suave). */
  const [antialias] = useState(() => useRenderStore.getState().tier !== 'low');
  return (
    <Canvas
      className="!absolute inset-0 z-0 pointer-events-none"
      eventSource={eventSource}
      eventPrefix="client"
      frameloop="demand"
      dpr={dpr}
      shadows
      gl={{
        antialias,
        powerPreference: 'high-performance',
        toneMapping: ACESFilmicToneMapping,
        logarithmicDepthBuffer: true,
      }}
    >
      <RendererSetup />
      <FrameBridge />
      <ContextGuard />
      <AdaptiveQuality onDpr={setDpr} />
      {DEBUG && <RenderStats />}
      <View.Port />
    </Canvas>
  );
}
