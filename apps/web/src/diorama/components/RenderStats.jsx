import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { useRenderStore } from '../utils/quality.js';

/* Solo con ?debug en la URL: no se monta ni cuesta nada en el uso normal. */
export const DEBUG =
  typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('debug');

/**
 * Desglose de la escena (?debug): mallas visibles por parte, para saber qué
 * genera las llamadas de dibujo. Va dentro de la vista (su escena propia).
 */
export function SceneBreakdown() {
  const scene = useThree((state) => state.scene);
  const get = useThree((state) => state.get);
  useEffect(() => {
    const el = document.createElement('pre');
    el.setAttribute('aria-hidden', 'true');
    el.style.cssText =
      'position:fixed;left:8px;top:80px;z-index:99;margin:0;padding:6px 8px;border-radius:8px;' +
      'background:rgba(13,36,56,.85);color:#f3f9ff;font:11px/1.3 ui-monospace,monospace;pointer-events:none';
    document.body.append(el);
    const update = () => {
      const parts = new Map();
      scene.traverseVisible((o) => {
        if (!o.isMesh && !o.isLine && !o.isPoints) return;
        /* Ruta hasta el segundo nivel bajo la escena (las partes de DioramaScene y Landmarks). */
        const chain = [];
        for (let a = o; a && a !== scene; a = a.parent) chain.unshift(a);
        const part = chain[1] ?? chain[0];
        const mat = Array.isArray(o.material)
          ? 'multi'
          : o.material?.name || o.material?.type || '';
        const label = `${part.name || part.type}>${o.isInstancedMesh ? 'inst' : o.type} ${mat}`;
        const p = parts.get(label) ?? { n: 0, tri: 0 };
        p.n += 1;
        const idx = o.geometry?.index?.count ?? o.geometry?.attributes?.position?.count ?? 0;
        p.tri += (idx / 3) * (o.isInstancedMesh ? o.count : 1);
        parts.set(label, p);
      });
      const { x, y, z } = get().camera.position;
      el.textContent =
        `cámara ${x.toFixed(2)} ${y.toFixed(3)} ${z.toFixed(2)} km
` +
        [...parts]
          .sort((a, b) => b[1].n - a[1].n)
          .slice(0, 12)
          .map(([k, v]) => `${String(v.n).padStart(4)} ${(v.tri / 1e6).toFixed(2)}M ${k}`)
          .join('\n');
    };
    const timer = setInterval(update, 2000);
    return () => {
      clearInterval(timer);
      el.remove();
    };
  }, [scene, get]);
  return null;
}

/**
 * Panel de diagnóstico (?debug) para medir en el equipo real del kiosco o en un
 * teléfono: cuadros por segundo, ms del último segundo, llamadas de dibujo,
 * triángulos, texturas y geometrías en la GPU, nivel de calidad y densidad.
 * Escribe directo en el DOM (sin estado de React) para no medirse a sí mismo.
 */
export default function RenderStats() {
  const gl = useThree((state) => state.gl);
  const node = useRef(null);
  const frames = useRef({ count: 0, start: performance.now(), worst: 0, last: performance.now() });

  useEffect(() => {
    const el = document.createElement('pre');
    el.setAttribute('aria-hidden', 'true');
    el.style.cssText =
      'position:fixed;left:8px;bottom:8px;z-index:99;margin:0;padding:6px 8px;border-radius:8px;' +
      'background:rgba(13,36,56,.85);color:#f3f9ff;font:12px/1.35 ui-monospace,monospace;pointer-events:none';
    document.body.append(el);
    node.current = el;
    return () => el.remove();
  }, []);

  useFrame(() => {
    const f = frames.current;
    const now = performance.now();
    f.worst = Math.max(f.worst, now - f.last);
    f.last = now;
    f.count += 1;
    if (now - f.start < 1000 || !node.current) return;
    const { render, memory } = gl.info;
    const { tier } = useRenderStore.getState();
    node.current.textContent =
      `${Math.round((f.count * 1000) / (now - f.start))} fps · peor ${f.worst.toFixed(0)} ms\n` +
      `draw ${render.calls} · tri ${(render.triangles / 1e6).toFixed(2)} M\n` +
      `tex ${memory.textures} · geo ${memory.geometries} · prog ${gl.info.programs?.length ?? 0}\n` +
      `nivel ${tier} · dpr ${gl.getPixelRatio().toFixed(2)}`;
    f.count = 0;
    f.worst = 0;
    f.start = now;
  });
  return null;
}
