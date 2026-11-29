import { useFrame, useThree } from '@react-three/fiber';
import { memo, use, useEffect, useMemo, useRef } from 'react';
import { InstancedBufferAttribute, InstancedMesh, Quaternion, Vector3 } from 'three';
import { useClearingStore } from '../../store/clearingStore.js';
import { useViewerStore } from '../../store/viewerStore.js';
import { withoutTreesIn } from '../utils/placement.js';
import { TIERS, useRenderStore } from '../utils/quality.js';
import { loadDiorama } from '../terrain/resources.js';
import {
  IMPOSTOR_GEOMETRY,
  impostorMaterial,
  ROCK_MODELS,
  TREE_KINDS,
  TREE_MODELS,
  treeAtlas,
} from '../terrain/trees.js';
import Birds from './Birds.jsx';
import Wildlife from './Wildlife.jsx';
import PathPainter from './PathPainter.jsx';
import QuibarBoat from './QuibarBoat.jsx';
import { useDaylight } from '../../hooks/useDaylight.js';
import { nightGlowFor, setNightGlow } from '../models/materials.js';
import { reservoirDrain } from '../utils/reservoir.js';

/* Distancia del sol (km): la cámara de sombras abarca de 60 a 180 km desde él. */
const SUN_DISTANCE = 120;

/**
 * Recursos de la maqueta (se cargan una vez y se comparten entre vistas).
 */
export function useDiorama() {
  const gl = useThree((state) => state.gl);
  return use(
    loadDiorama({
      anisotropy: gl.capabilities.getMaxAnisotropy(),
      /* El nivel con que se abrió manda (no se recarga si después cambia). */
      maxTexture: Math.min(
        gl.capabilities.maxTextureSize,
        TIERS[useRenderStore.getState().tier].textureMax,
      ),
    }),
  );
}

/*
 * Los árboles se agrupan en mosaicos de N × N (N según el nivel, ver quality.js): los que
 * quedan fuera de la pantalla no se dibujan, y los que están más lejos que TREE_VIEW_KM
 * tampoco (a esa distancia un árbol mide menos de un píxel: el bosque lo muestra la textura).
 */
const TREE_VIEW_KM = 35;
const tileCenter = new Vector3();

/**
 * Una especie de árbol: todos sus árboles como impostores (imagen de su modelo, ver
 * impostorMaterial) en mosaicos fijos que se suben a la GPU una sola vez. Cerca de
 * donde mira la cámara, NearForest pone el modelo 3D y el impostor se oculta.
 */
function TreeSet({ kind, trees, material, settings }) {
  const controls = useThree((state) => state.controls);
  const split = useRef(null);
  const meshes = useMemo(() => {
    const make = (geometry, material, capacity) => {
      const mesh = new InstancedMesh(geometry, material, Math.max(capacity, 1));
      mesh.instanceColor = new InstancedBufferAttribute(
        new Float32Array(Math.max(capacity, 1) * 3),
        3,
      );
      mesh.count = 0;
      return mesh;
    };
    const TILES = settings.tiles ?? 8;
    /* Mosaico de cada árbol según su posición. */
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let k = 0; k < trees.count; k += 1) {
      const x = trees.matrices[k * 16 + 12];
      const z = trees.matrices[k * 16 + 14];
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
    }
    const tileSize = { x: (maxX - minX || 1) / TILES, z: (maxZ - minZ || 1) / TILES };
    const tileOf = new Uint16Array(trees.count);
    const perTile = new Uint32Array(TILES * TILES);
    for (let k = 0; k < trees.count; k += 1) {
      const i = Math.min(TILES - 1, Math.floor((trees.matrices[k * 16 + 12] - minX) / tileSize.x));
      const j = Math.min(TILES - 1, Math.floor((trees.matrices[k * 16 + 14] - minZ) / tileSize.z));
      tileOf[k] = j * TILES + i;
      perTile[tileOf[k]] += 1;
    }
    /* Índices de los árboles de cada mosaico, y los mosaicos ya llenos. */
    const members = [...perTile].map((count) => new Uint32Array(count));
    const filled = new Uint32Array(TILES * TILES);
    const tiles = [...perTile].map((count) => make(IMPOSTOR_GEOMETRY, material, count));
    for (let k = 0; k < trees.count; k += 1) {
      const tile = tileOf[k];
      const slot = filled[tile]++;
      members[tile][slot] = k;
      tiles[tile].instanceMatrix.array.set(trees.matrices.subarray(k * 16, k * 16 + 16), slot * 16);
      tiles[tile].instanceColor.array.set(trees.colors.subarray(k * 3, k * 3 + 3), slot * 3);
    }
    for (const [index, tile] of tiles.entries()) {
      tile.count = perTile[index];
      tile.computeBoundingSphere();
    }
    split.current = null;
    return {
      origin: { x: minX, z: minZ },
      tileSize,
      members,
      tiles,
    };
  }, [kind, trees, material, settings]);

  useFrame(({ camera }) => {
    if (!controls) return;
    const { tiles } = meshes;
    /* Mosaicos lejanos: no se dibujan. */
    for (const tile of tiles) {
      if (!tile.boundingSphere || tile.count === 0) continue;
      tileCenter.copy(tile.boundingSphere.center);
      tile.visible =
        camera.position.distanceTo(tileCenter) - tile.boundingSphere.radius < TREE_VIEW_KM;
    }
  });

  return (
    <>
      {/* Sin sombra propia: el mapa de sombras no sabe que giran hacia la cámara. */}
      {meshes.tiles.map((tile) => (
        <primitive key={tile.uuid} object={tile} receiveShadow />
      ))}
    </>
  );
}

/**
 * Relieve de la maqueta: mallas optimizadas generadas una sola vez al inicio.
 * En el nivel bajo se dibuja la malla gruesa (~26 m entre vértices, un cuarto
 * de los triángulos): el mapa de normales mantiene el relieve a la vista.
 */
function Terrain({ terrain, material, castShadow }) {
  const coarse = useRenderStore((state) => state.tier === 'low');
  return (coarse && terrain.far ? terrain.far : terrain.near).map((geometry) => (
    <mesh
      key={geometry.uuid}
      geometry={geometry}
      material={material}
      castShadow={castShadow}
      receiveShadow
    />
  ));
}

/**
 * El bosque: las tres especies, y el viento que mueve su follaje.
 */
function Forest({ forest, materials, castShadow }) {
  const tier = useRenderStore((state) => state.tier);
  const gl = useThree((state) => state.gl);
  /* Un material de impostor por especie, sobre el atlas dibujado con sus modelos. */
  const impostors = useMemo(() => {
    const atlas = treeAtlas(gl);
    const { lod } = materials.detailed.userData;
    return Object.fromEntries(TREE_KINDS.map((kind) => [kind, impostorMaterial(atlas, kind, lod)]));
  }, [gl, materials]);
  const settings = TIERS[tier].forest;
  /* Sin árboles dentro de los modelos de los lugares. */
  const clearings = useClearingStore((state) => state.clearings);
  const cleared = useMemo(
    () =>
      Object.fromEntries(
        Object.keys(forest).map((kind) => [kind, withoutTreesIn(forest[kind], clearings)]),
      ),
    [forest, clearings],
  );
  useFrame(() => {
    materials.simple.userData.time.value = performance.now() / 1000;
  });
  return (
    <>
      {TREE_KINDS.map((kind) =>
        cleared[kind]?.count ? (
          <TreeSet
            key={kind}
            kind={kind}
            trees={cleared[kind]}
            material={impostors[kind]}
            settings={settings}
          />
        ) : null,
      )}
      <NearForest
        forest={cleared}
        material={materials.detailed}
        settings={settings}
        castShadow={castShadow}
      />
    </>
  );
}

/* Más lejos que esto (km de la cámara al punto que mira) no se ven los árboles de cerca. */
const NEAR_VIEW_KM = 3;

/**
 * Árboles y arbustos en 3D (Quaternius, ver trees.js) alrededor del punto que mira la
 * cámara: se eligen cuando la cámara se detiene, hasta `nearMax` dentro de `nearRadius`
 * km; ahí los impostores se ocultan y el 3D aparece, en el mismo anillo suave.
 */
function NearForest({ forest, material, settings, castShadow }) {
  const controls = useThree((state) => state.controls);
  const camera = useThree((state) => state.camera);
  const invalidate = useThree((state) => state.invalidate);
  /* Hacia dónde miraba la cámara en la última elección (al girar, se vuelve a elegir). */
  const lastView = useMemo(() => new Quaternion(), []);
  /* Última recarga, para renovar también en movimiento (la cámara que sigue a Quibar nunca para). */
  const refillRef = useRef(null);
  const lastRefill = useRef(0);
  const meshes = useMemo(
    () =>
      Object.keys(forest)
        .filter((kind) => forest[kind]?.count && TREE_MODELS[kind]?.detailed)
        .map((kind) => {
          const capacity = Math.max(1, Math.min(forest[kind].count, settings.nearMax));
          const mesh = new InstancedMesh(TREE_MODELS[kind].detailed, material, capacity);
          mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
          mesh.count = 0;
          return { kind, mesh };
        }),
    [forest, material, settings],
  );
  useEffect(() => {
    const { lod } = material.userData;
    if (!controls || !lod) return undefined;
    const target = new Vector3();
    /* Llena el círculo de radio `radius`; false si no cupieron todos sus árboles. */
    const seen = new Vector3();
    const fill = (radius) => {
      const r2 = radius ** 2;
      let budget = settings.nearMax;
      for (const { kind, mesh } of meshes) {
        const trees = forest[kind];
        let n = 0;
        for (let k = 0; k < trees.count; k += 1) {
          const dx = trees.matrices[k * 16 + 12] - target.x;
          const dz = trees.matrices[k * 16 + 14] - target.z;
          if (dx * dx + dz * dz > r2) continue;
          /*
           * Solo lo que ve la cámara (con un margen para girar sin huecos): los árboles
           * fuera de cuadro no se cargan en la GPU y el cupo rinde más en pantalla.
           */
          seen
            .set(
              trees.matrices[k * 16 + 12],
              trees.matrices[k * 16 + 13],
              trees.matrices[k * 16 + 14],
            )
            .project(camera);
          if (seen.z > 1 || seen.x < -1.35 || seen.x > 1.35 || seen.y < -1.35 || seen.y > 1.35)
            continue;
          if (n >= mesh.instanceMatrix.count || budget === 0) return false;
          mesh.instanceMatrix.array.set(trees.matrices.subarray(k * 16, k * 16 + 16), n * 16);
          mesh.instanceColor.array.set(trees.colors.subarray(k * 3, k * 3 + 3), n * 3);
          n += 1;
          budget -= 1;
        }
        mesh.count = n;
      }
      return true;
    };
    const refill = () => {
      controls.getTarget(target);
      camera.updateMatrixWorld();
      lastView.copy(camera.quaternion);
      let radius = controls.distance < NEAR_VIEW_KM ? settings.nearRadius : 0;
      /* Si no caben, el círculo se achica: nunca quedan árboles a medias (ni repetidos). */
      while (radius > 0.05 && !fill(radius)) radius *= 0.7;
      if (radius <= 0.05) {
        radius = 0.0001;
        for (const { mesh } of meshes) mesh.count = 0;
      }
      for (const { mesh } of meshes) {
        mesh.instanceMatrix.needsUpdate = true;
        mesh.instanceColor.needsUpdate = true;
        /* Esfera de los árboles elegidos: si quedan fuera de cuadro, no se dibujan. */
        mesh.computeBoundingSphere();
      }
      lod.focus.value.copy(target);
      lod.radius.value = radius;
      invalidate();
    };
    refillRef.current = refill;
    refill();
    controls.addEventListener('rest', refill);
    return () => {
      controls.removeEventListener('rest', refill);
      lod.radius.value = 0.0001;
    };
  }, [controls, camera, lastView, meshes, forest, material, settings, invalidate]);
  /*
   * En movimiento: si el punto que mira la cámara se alejó un tercio del radio del
   * círculo, se rehace (cada 0,4 s como mucho; recorre todos los árboles).
   */
  const lookAt = useMemo(() => new Vector3(), []);
  useFrame(() => {
    const { lod } = material.userData;
    const now = performance.now();
    if (!controls || !lod || !refillRef.current || now - lastRefill.current < 400) return;
    controls.getTarget(lookAt);
    const moved = Math.hypot(lookAt.x - lod.focus.value.x, lookAt.z - lod.focus.value.z);
    if (
      moved > settings.nearRadius / 3 ||
      camera.quaternion.angleTo(lastView) > 0.12 ||
      (lod.radius.value < 0.01 && controls.distance < NEAR_VIEW_KM)
    ) {
      lastRefill.current = now;
      refillRef.current();
    }
  });
  return meshes.map(({ kind, mesh }) => (
    <primitive key={kind} object={mesh} castShadow={castShadow} receiveShadow />
  ));
}

/**
 * Rocas de las laderas: una sola malla instanciada, armada una vez.
 */
function Rocks({ rocks, material, castShadow }) {
  /* Una malla por forma de roca; cada roca toma la forma según su número. */
  const meshes = useMemo(
    () =>
      ROCK_MODELS.map((model, shape) => {
        const mine = [];
        for (let k = shape; k < rocks.count; k += ROCK_MODELS.length) mine.push(k);
        const instanced = new InstancedMesh(model, material, Math.max(mine.length, 1));
        instanced.instanceColor = new InstancedBufferAttribute(
          new Float32Array(Math.max(mine.length, 1) * 3),
          3,
        );
        mine.forEach((k, slot) => {
          instanced.instanceMatrix.array.set(
            rocks.matrices.subarray(k * 16, k * 16 + 16),
            slot * 16,
          );
          instanced.instanceColor.array.set(rocks.colors.subarray(k * 3, k * 3 + 3), slot * 3);
        });
        instanced.count = mine.length;
        instanced.computeBoundingSphere();
        return instanced;
      }),
    [rocks, material],
  );
  return meshes.map((mesh) => (
    <primitive key={mesh.uuid} object={mesh} castShadow={castShadow} receiveShadow />
  ));
}

/**
 * Agua animada: avanza el tiempo de sus olas y pide un cuadro nuevo
 * `ambientFps` veces por segundo según el nivel (ver quality.js). Es el único
 * reloj de lo que se anima solo: Quibar, la fauna y el sendero avanzan con
 * estos mismos cuadros; al tocar, la cámara pide los suyos a fps completos.
 */
function Water({ geometry, material }) {
  const invalidate = useThree((state) => state.invalidate);
  const fps = useRenderStore((state) => TIERS[state.tier].ambientFps);
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) invalidate();
    }, 1000 / fps);
    return () => clearInterval(timer);
  }, [invalidate, fps]);
  /* «Bajo el embalse»: el agua baja o sube en unos segundos, sin saltos. */
  const drained = useViewerStore((state) => state.drained);
  useFrame((_, delta) => {
    material.userData.time.value = performance.now() / 1000;
    const goal = drained ? 1 : 0;
    reservoirDrain.value += (goal - reservoirDrain.value) * Math.min(1, delta * 0.6);
    if (Math.abs(goal - reservoirDrain.value) < 0.001) reservoirDrain.value = goal;
  });
  return <mesh geometry={geometry} material={material} renderOrder={1} />;
}

/**
 * Iluminación de vitrina de museo: un foco principal cálido desde el
 * poniente alto (sombras suaves que marcan cerros y quebradas), luz de cielo
 * y suelo para rellenar, y un contraluz frío que recorta el borde de la cordillera.
 *
 * @param {{ shadows: boolean, size: { width: number, depth: number } }} props
 */
function ShowcaseLights({ shadows, size, water }) {
  /* Mapa de sombras a 4096 px solo en el nivel alto: a 2048 ocupa la cuarta parte de memoria. */
  const shadowMap = useRenderStore((state) => (state.tier === 'high' ? 4096 : 2048));
  const half = Math.max(size.width, size.depth) * 0.62;
  /* El sol y el cielo siguen la hora del kiosco (ver daylight.js). */
  const light = useDaylight();
  const gl = useThree((state) => state.gl);
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => {
    water?.userData.sky?.value.copy(light.sky[1]);
    water?.userData.sun?.value.set(...light.sun);
    setNightGlow(nightGlowFor(light.sunIntensity));
    gl.shadowMap.needsUpdate = true;
    invalidate();
  }, [light, water, gl, invalidate]);
  return (
    <>
      <hemisphereLight args={[light.hemiSky, light.hemiGround, light.hemiIntensity]} />
      <directionalLight
        position={light.sun.map((value) => value * SUN_DISTANCE)}
        intensity={light.sunIntensity}
        color={light.sunColor}
        castShadow={shadows}
        shadow-mapSize={[shadowMap, shadowMap]}
        shadow-bias={-0.0002}
        shadow-normalBias={0.002}
        shadow-radius={4}
        shadow-camera-left={-half}
        shadow-camera-right={half}
        shadow-camera-top={half}
        shadow-camera-bottom={-half}
        shadow-camera-near={60}
        shadow-camera-far={180}
      />
      <directionalLight position={[80, 40, 70]} intensity={0.35} color="#cfe0ff" />
    </>
  );
}

/**
 * La maqueta: relieve con curvas de nivel, paisaje de contexto alrededor,
 * agua animada, bosque, caminos y edificios.
 *
 * @param {{ shadows?: boolean, forest?: boolean }} props
 */
export default memo(function DioramaScene({ shadows = false, forest = false }) {
  const diorama = useDiorama();
  const { projection, materials } = diorama;
  const contours = useViewerStore((state) => state.contours);
  const forestMaterials = useMemo(
    () => ({ simple: materials.forest, detailed: materials.forestDetailed }),
    [materials],
  );
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => {
    materials.terrain.userData.contours.value = contours ? 1 : 0;
    invalidate();
  }, [contours, materials, invalidate]);
  return (
    <group>
      <ShowcaseLights shadows={shadows} size={projection} water={materials.water} />
      <Terrain terrain={diorama.terrain} material={materials.terrain} castShadow={shadows} />
      {diorama.context && (
        <mesh
          geometry={diorama.context.geometry}
          material={diorama.context.material}
          receiveShadow
        />
      )}
      {diorama.water && <Water geometry={diorama.water} material={materials.water} />}
      {forest && diorama.forest && (
        <Forest forest={diorama.forest} materials={forestMaterials} castShadow={shadows} />
      )}
      {forest && diorama.rocks?.count > 0 && (
        <Rocks rocks={diorama.rocks} material={materials.rock} castShadow={shadows} />
      )}
      <mesh geometry={diorama.roads} material={materials.road} receiveShadow />
      <mesh
        geometry={diorama.bridges}
        material={materials.bridge}
        castShadow={shadows}
        receiveShadow
      />
      <mesh
        geometry={diorama.buildings}
        material={materials.building}
        castShadow={shadows}
        receiveShadow
      />
      <PathPainter />
      {forest && <Birds />}
      {forest && <Wildlife />}
      <QuibarBoat />
    </group>
  );
});
