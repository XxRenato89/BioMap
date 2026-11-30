import { metersToY } from '../utils/projection.js';
import { config, POI_MARGIN_KM } from '../../config.js';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Quaternion, Vector3 } from 'three';
import { publishAnchors } from '../../store/anchorStore.js';
import { useClearingStore } from '../../store/clearingStore.js';
import { useAvatarStore } from '../../store/avatarStore.js';
import { useUserStore } from '../../store/userStore.js';
import { useDiorama } from './DioramaScene.jsx';
import { PoiModel } from './PoiModel.jsx';
import { PoiPin } from './PoiPin.jsx';
import { clusterPins, clusterZoom, declutter, fanOffsets } from '../utils/labels.js';
import {
  BRIDGE_DECK,
  BRIDGE_SPAN,
  modelKindFor,
  modelRadius,
  modelScale,
} from '../models/index.js';
import { isFootbridge } from '../terrain/roads.js';
import { cliffEdge, placeModels, riverCrossing, shoreSpot } from '../utils/placement.js';
import { RESERVOIR, within } from '../utils/reservoir.js';
import { isOccluded } from '../utils/occlusion.js';
import { waterTest } from '../utils/pathfinder.js';

/*
 * Puntos sin modelo propio: la Central queda sobre la presa (su casa de máquinas
 * es una caverna bajo el cerro), que ya se dibuja a escala real; el Mirador
 * Huequecura está en el mismo lugar que Parque Angostura y su plataforma es la
 * de ese modelo; el Centro de Visitantes son sus edificios de OpenStreetMap,
 * oscuros como en la foto.
 */
/* Modelos que van al borde del barranco más cercano, mirando al agua. */
const EDGE_KINDS = new Set(['forestTrail', 'meshDeck']);
/* Modelos que van en la orilla, con la playa tocando el agua. */
const SHORE_KINDS = new Set(['camping', 'beach']);
/* Separación mínima entre dos miradores al borde (km). */
const EDGE_SPACING_KM = 0.04;

const TERRAIN_ONLY =
  /^(Central Hidroel[eé]ctrica Angostura|Sendero y Mirador Huequecura|Centro de Visitantes Angostura)$/;

/**
 * Rumbo (rad) hacia el agua más cercana desde (x, z), para que playas y
 * miradores la miren; 0 si no hay agua a menos de ~400 m.
 */
function facingWater(x, z, inWater, projection) {
  for (const reach of [0.1, 0.2, 0.4]) {
    for (let k = 0; k < 24; k += 1) {
      const angle = (k / 24) * Math.PI * 2;
      const dx = Math.sin(angle) * reach;
      const dz = Math.cos(angle) * reach;
      if (inWater(projection.toLngLat(x + dx, z + dz))) return angle;
    }
  }
  return 0;
}

/*
 * Medidas del pin en pantalla (px) para que las etiquetas no se tapen.
 */
const DOT = 52;
/* La insignia queda justo sobre su ancla (la punta del poste). */
const STEM = 0;
const LABEL_GAP = 0;
/* Pines a menos de esto (px) en pantalla se juntan en uno con el número de lugares. */
const CLUSTER_PX = 58;
/* Bajo este factor de acercamiento (ver clusterZoom) un grupo se abre en abanico. */
const FAN_BELOW = 0.12;
const CHAR_WIDTH = 9.5;
const LABEL_PADDING = 30;
const projected = new Vector3();

/**
 * Puntos de interés de las capas visibles, apoyados sobre el relieve: el
 * modelo 3D del lugar y su pin con nombre. Los modelos solo responden a
 * toques sobre su propia vista (`viewId`), no a paneles que estén encima.
 *
 * @param {object} props
 * @param {{ features: Array<object> }} props.points
 * @param {Array<{ id: number, slug: string, color: string }>} props.layers
 * @param {Set<number>} props.visibleLayerIds
 * @param {number[]} [props.selectedIds]
 * @param {string} props.viewId
 * @param {(id: number, screen: { x: number, y: number }) => void} props.onSelectPoint
 * @param {(feature: object, fit: { center: [number, number], factor: number }) => void} [props.onOpenCluster]
 *   Toque en un grupo de pines: acerca la vista a su centro, lo justo para que se separen.
 * @param {number} [props.pinScale] Tamaño de los pines (1 en el kiosco; menos en el teléfono).
 */
export function PoiMarkers({
  points,
  layers,
  visibleLayerIds,
  selectedIds = [],
  viewId,
  onSelectPoint,
  onOpenCluster,
  pinScale = 1,
}) {
  const { t } = useTranslation();
  const { projection, heightAt, groundAt, surfaceAt, dams, waterPolygons, roadsData } =
    useDiorama();
  const inWater = useMemo(() => waterTest(waterPolygons ?? []), [waterPolygons]);
  const getPoiState = useUserStore((state) => state.getPoiState);
  /* Suscripciones para redibujar los candados al avanzar el recorrido. */
  useUserStore((state) => state.visitedPoints);
  /* Y para mostrar el lugar secreto apenas Quibar lo descubre. */
  useUserStore((state) => state.discoveredSecrets);
  const tour = useUserStore((state) => state.tour);
  const size = useThree((state) => state.size);
  const invalidate = useThree((state) => state.invalidate);
  const controls = useThree((state) => state.controls);
  const layerById = useMemo(() => new Map(layers.map((layer) => [layer.id, layer])), [layers]);
  const selected = new Set(selectedIds);

  /* Modelo de cada punto: las presas ya están levantadas a escala real desde OpenStreetMap. */
  const kindOf = (feature) => {
    const explicit = feature.properties.modelKind;
    /* Sin modelo elegido en sus datos, estos lugares ya están dibujados en el relieve. */
    if (!explicit && TERRAIN_ONLY.test(feature.properties.name)) return null;
    const kind = modelKindFor(
      feature.properties.name,
      layerById.get(feature.properties.layerId)?.slug,
      explicit,
    );
    return kind === 'dam' && dams.length > 0 ? null : kind;
  };
  /*
   * Dónde se apoya cada modelo (de todos los puntos, visibles o no, para que no
   * salten al prender o apagar capas): plano, fuera del agua y sin chocar.
   */
  const spots = useMemo(() => {
    const items = points.features.flatMap((feature) => {
      const kind = kindOf(feature);
      if (!kind) return [];
      const { x, z } = projection.toWorld(feature.geometry.coordinates);
      if (Math.abs(x) > projection.width / 2 || Math.abs(z) > projection.depth / 2) return [];
      return [{ id: feature.properties.id, kind, x, z, radius: modelRadius(kind) }];
    });
    const ground = { heightAt, isWater: (x, z) => inWater(projection.toLngLat(x, z)) };
    /* Primero los de la orilla (su lugar es fijo); el resto se reparte sin pisarlos. */
    const shoreSpots = new Map();
    const taken = [];
    for (const item of items.filter((i) => SHORE_KINDS.has(i.kind))) {
      const shore = shoreSpot(item.x, item.z, item.radius, ground);
      const spot = shore ? { ...shore, scale: 1 } : placeModels([item], ground, taken).get(item.id);
      if (!spot) continue;
      shoreSpots.set(item.id, spot);
      taken.push({ x: spot.x, z: spot.z, r: item.radius * spot.scale });
    }
    /*
     * Puente colgante: tendido de orilla a orilla sobre el eje de la pasarela
     * real de OpenStreetMap (a menos de 150 m de su punto), o en el cruce más
     * angosto del río si no hay una, con el largo justo y el tablero a la
     * altura de la orilla más baja.
     */
    const walkways = (roadsData ?? []).filter(isFootbridge).map((road) => {
      const a = projection.toWorld(road.line[0]);
      const b = projection.toWorld(road.line.at(-1));
      return { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, angle: Math.atan2(b.z - a.z, b.x - a.x) };
    });
    for (const item of items.filter((i) => i.kind === 'bridge')) {
      const walkway = walkways.find((w) => Math.hypot(w.x - item.x, w.z - item.z) < 0.15);
      const crossing =
        (walkway &&
          riverCrossing(walkway.x, walkway.z, ground.isWater, { angle: walkway.angle })) ||
        riverCrossing(item.x, item.z, ground.isWater);
      if (!crossing) continue;
      const { a, b } = crossing;
      const [dx, dz] = [b.x - a.x, b.z - a.z];
      const length = Math.hypot(dx, dz);
      const unit = modelScale('bridge');
      const scale = length / (BRIDGE_SPAN * unit);
      /*
       * Altura del tablero: la de las orillas un poco tierra adentro (en el borde mismo del
       * agua el relieve está a nivel del río) y nunca a menos de ~6 m sobre el agua; si no,
       * el tablero y las rocas quedaban bajo el agua y solo se veían los cables.
       */
      const [ux, uz] = [dx / length, dz / length];
      const reach = length * 0.15;
      const inland = Math.min(
        heightAt(a.x - ux * reach, a.z - uz * reach),
        heightAt(b.x + ux * reach, b.z + uz * reach),
      );
      const bank = Math.max(
        inland,
        Math.max(heightAt(a.x, a.z), heightAt(b.x, b.z)) + metersToY(6),
      );
      const spot = {
        x: (a.x + b.x) / 2,
        z: (a.z + b.z) / 2,
        /* El tablero queda ~2 m sobre la orilla. */
        y: bank - BRIDGE_DECK * unit * scale + 0.002,
        scale,
        /* El largo del modelo va en x: se gira para que siga la recta entre orillas. */
        angle: Math.atan2(-dz, dx),
        span: true,
      };
      shoreSpots.set(item.id, spot);
      taken.push({ x: spot.x, z: spot.z, r: length / 2 });
    }
    const spots = placeModels(
      items.filter(
        (item) =>
          !EDGE_KINDS.has(item.kind) && !SHORE_KINDS.has(item.kind) && item.kind !== 'bridge',
      ),
      ground,
      taken,
    );
    for (const [id, spot] of shoreSpots) spots.set(id, spot);
    /* Miradores: al borde del barranco, mirando al embalse (como en sus fotos). */
    for (const feature of points.features) {
      if (!EDGE_KINDS.has(kindOf(feature))) continue;
      const { x, z } = projection.toWorld(feature.geometry.coordinates);
      /* Miran al embalse (en sus fotos se ve la barrera flotante), no al río de abajo. */
      const edge = cliffEdge(
        x,
        z,
        {
          heightAt,
          isWater: (wx, wz) => {
            const lngLat = projection.toLngLat(wx, wz);
            return within(lngLat, RESERVOIR.bed) && inWater(lngLat);
          },
        },
        { taken: [...spots.values()], spacing: EDGE_SPACING_KM },
      );
      if (edge) spots.set(feature.properties.id, { ...edge, scale: 1, edge: true });
    }
    /*
     * Lugares en el borde de contexto (fuera de la maqueta detallada, p. ej. la Cervecería
     * Huequecura): el modelo va en su coordenada, sobre el suelo de contexto. Allá no hay
     * otros modelos con que chocar, así que no pasa por el reparto de arriba.
     */
    for (const feature of points.features) {
      const kind = kindOf(feature);
      if (!kind || spots.has(feature.properties.id)) continue;
      const { x, z } = projection.toWorld(feature.geometry.coordinates);
      if (Math.abs(x) <= projection.width / 2 && Math.abs(z) <= projection.depth / 2) continue;
      spots.set(feature.properties.id, { x, z, y: (groundAt ?? heightAt)(x, z), scale: 1 });
    }
    /* Rumbo de cada modelo, calculado una vez (son decenas de pruebas de polígono por modelo). */
    for (const spot of spots.values())
      spot.angle ??= facingWater(spot.x, spot.z, inWater, projection);
    return spots;
    // kindOf solo depende de layerById y dams.
  }, [points, layerById, dams, projection, heightAt, groundAt, inWater, roadsData]);
  /* El bosque se despeja donde va cada modelo (con un poco de holgura). */
  useEffect(() => {
    const kinds = new Map(points.features.map((f) => [f.properties.id, kindOf(f)]));
    const clearings = [...spots].map(([id, spot]) => ({
      x: spot.x,
      z: spot.z,
      r: modelRadius(kinds.get(id)) * (spot.scale ?? 1) * 1.15,
    }));
    useClearingStore.setState({ clearings });
    // kindOf solo depende de layerById y dams, ya incluidos en spots.
  }, [spots, points]);
  const registry = useRef(new Map()).current;
  /*
   * Un manejador por lugar que no cambia entre dibujos (así pines y modelos no
   * se redibujan sin motivo); lo que hace se lee al momento del toque.
   */
  const onTap = useRef(null);
  onTap.current = (id, event) => {
    const native = event.nativeEvent;
    const fromScene = Boolean(event.intersections);
    if (fromScene && native.target.closest?.('[data-view]')?.dataset.view !== viewId) return;
    event.stopPropagation();
    /* Pin que agrupa varios lugares: acerca la vista para que se separen. */
    const grouped = !fromScene && event.currentTarget?.dataset?.count;
    if (grouped && onOpenCluster) {
      const group = lastGroups.current.get(String(id)) ?? [];
      const byId = new Map(
        points.features.map((feature) => [String(feature.properties.id), feature]),
      );
      const members = group.map((item) => byId.get(String(item.id))).filter(Boolean);
      const center = members.length
        ? [0, 1].map(
            (k) => members.reduce((sum, f) => sum + f.geometry.coordinates[k], 0) / members.length,
          )
        : byId.get(String(id))?.geometry.coordinates;
      const factor = clusterZoom(group, CLUSTER_PX * pinScale);
      /*
       * Lugares casi encima uno del otro (p. ej. Parque Angostura y su sendero, a 3 m):
       * si separarlos pide acercarse más que el mínimo de la cámara, se abren en abanico
       * al instante, sin moverla. Se cierra solo cuando la cámara se mueve.
       */
      const distance = controls?.distance ?? Infinity;
      if (factor <= FAN_BELOW || distance * factor < (config.minRange / 1000) * 1.5) {
        const offsets = fanOffsets(group.length, CLUSTER_PX * pinScale * 1.1);
        fan.current = {
          offsets: new Map(group.map((item, k) => [String(item.id), offsets[k]])),
          /* La anota el próximo cuadro, con la cámara de esta vista. */
          from: null,
        };
        lastUpdate.current = -Infinity;
        invalidate();
        return;
      }
      onOpenCluster(byId.get(String(id)), { center, factor });
      return;
    }
    /* Lugar secreto sin descubrir: no se abre su ficha (se revelaría); solo una pista. */
    const tapped = points.features.find((feature) => feature.properties.id === id);
    if (tapped?.properties?.secret && !useUserStore.getState().isSecretDiscovered(id)) {
      useAvatarStore.getState().announceDiscovery(null, { hint: true });
      return;
    }
    /* Parada del recorrido aún bloqueada: no se abre. */
    if (getPoiState(id) === 'bloqueado') return;
    onSelectPoint(id, { x: native.clientX, y: native.clientY });
  };
  const handlers = useRef(new Map()).current;
  const handlerFor = (id) => {
    if (!handlers.has(id)) handlers.set(id, (event) => onTap.current(id, event));
    return handlers.get(id);
  };
  const lastUpdate = useRef(-Infinity);
  /* Último reparto: miembros de cada grupo (por id del líder) con su posición en pantalla. */
  const lastGroups = useRef(new Map());
  /* Grupo abierto en abanico: desplazamiento (px) de cada pin y dónde estaba la cámara. */
  const fan = useRef(null);
  const lastView = useRef({
    position: new Vector3(Infinity, 0, 0),
    quaternion: new Quaternion(),
    still: 0,
  });

  useFrame(({ camera }) => {
    /*
     * El reparto de insignias y etiquetas (grupos de pines y placas) se rehace
     * seguido, también en movimiento (ver isUpdateFrame).
     */
    const now = performance.now();
    const view = lastView.current;
    /*
     * «Quieta» con tolerancia: la cámara frena suave y sigue moviéndose fracciones de
     * metro un buen rato; esperar a que pare del todo hacía que los grupos tardaran en
     * separarse o juntarse. Un movimiento menor a 1/2000 de su altura ya no cuenta.
     */
    const tolerance = Math.max(camera.position.y, 0.05) / 2000;
    if (
      camera.position.distanceTo(view.position) > tolerance ||
      camera.quaternion.angleTo(view.quaternion) > 0.0005
    ) {
      view.position.copy(camera.position);
      view.quaternion.copy(camera.quaternion);
      view.still = now;
    }
    /* El abanico se cierra cuando la cámara se mueve de verdad. */
    if (fan.current && !fan.current.from) fan.current.from = camera.position.clone();
    if (fan.current && camera.position.distanceTo(fan.current.from) > tolerance * 20) {
      fan.current = null;
      lastUpdate.current = -Infinity;
    }
    /*
     * Con la cámara quieta, cada 100 ms; en movimiento también, cada 250 ms: antes se
     * esperaba a que parara del todo y, como frena suave por varios segundos, los
     * grupos tardaban mucho en separarse o juntarse.
     */
    const isUpdateFrame = now - lastUpdate.current > (now - view.still > 90 ? 100 : 250);
    if (isUpdateFrame) lastUpdate.current = now;
    /*
     * Paneles de la interfaz (data-obstacle: buscador, barra de hora, dock...): un pin
     * que queda debajo no se puede tocar ni leer, así que se oculta en vez de asomar.
     * Se miden ANTES de tocar el DOM de los pines: leer medidas después de escribir
     * obliga al navegador a recalcular el diseño (revisión de Corvy).
     */
    const panels = isUpdateFrame
      ? [...document.querySelectorAll('[data-obstacle]')].map((el) => {
          const r = el.getBoundingClientRect();
          return {
            x: r.left - (size.left ?? 0),
            y: r.top - (size.top ?? 0),
            width: r.width,
            height: r.height,
          };
        })
      : [];

    const anchors = {};
    let order = 0;
    const items = [];
    /* Escrituras al DOM juntas, después de medir (si se intercalan, cada medida recalcula el diseño). */
    const occludedWrites = [];

    for (const [id, entry] of registry) {
      order += 1;
      const { element } = entry;

      // Proyectar solo si es el seleccionado (para la ficha) o si es cuadro de actualización
      if (entry.selected || isUpdateFrame) {
        projected.copy(entry.anchor).project(camera);
        if (projected.z > 1) {
          if (isUpdateFrame) occludedWrites.push([element, 'true']);
          continue;
        }
        if (entry.selected)
          anchors[id] = {
            x: (projected.x * 0.5 + 0.5) * size.width,
            y: (-projected.y * 0.5 + 0.5) * size.height,
          };
        /* El reparto se hace desde la punta del poste sin escalón. */
        projected.copy(entry.base ?? entry.anchor).project(camera);
        const spread = fan.current?.offsets.get(String(id));
        const x = (projected.x * 0.5 + 0.5) * size.width + (spread?.dx ?? 0);
        const y = (-projected.y * 0.5 + 0.5) * size.height + (spread?.dy ?? 0);

        if (isUpdateFrame) {
          const occluded =
            !entry.selected &&
            isOccluded(camera.position, entry.anchor, heightAt, projection, 0.003);
          occludedWrites.push([element, String(occluded)]);

          /* Ancho real de la placa (medido cuando se ve); si está oculta, estimado por letras. */
          const measured = entry.label?.getBoundingClientRect().width;
          if (measured > 0) entry.labelWidth = measured;
          const labelWidth =
            entry.labelWidth ?? (entry.name.length * CHAR_WIDTH + LABEL_PADDING) * pinScale;
          const dot = DOT * pinScale;
          /* Mandan el elegido y las paradas del recorrido; después, el orden de llegada. */
          const tourRank = tour.includes(Number(id)) ? 1_000 : 0;
          items.push({
            id,
            x,
            y,
            solo: entry.selected || Boolean(spread),
            rank: entry.selected ? 1_000_000 : tourRank - order,
            /* Solo la placa del nombre: el círculo va aparte, como obstáculo para los demás. */
            rect: { x: x + dot / 2 + LABEL_GAP, y: y - STEM - dot, width: labelWidth, height: dot },
            /* Si a la derecha no cabe, la placa va a la izquierda del pin. */
            alt: { x: x - dot / 2 - labelWidth, y: y - STEM - dot, width: labelWidth, height: dot },
            dot: { x: x - dot / 2, y: y - STEM - dot, width: dot, height: dot },
          });
        }
      }
    }

    for (const [element, value] of occludedWrites)
      if (element.dataset.occluded !== value) element.dataset.occluded = value;

    if (isUpdateFrame && items.length > 0) {
      /*
       * Los pines que se pisan en pantalla se juntan en uno solo con el número
       * de lugares (se ve limpio); al acercarse se separan solos.
       */
      const groups = clusterPins(items, CLUSTER_PX * pinScale);
      const itemById = new Map(items.map((item) => [String(item.id), item]));
      const underPanel = (item) =>
        Boolean(item) &&
        panels.some(
          (p) =>
            item.dot.x < p.x + p.width &&
            item.dot.x + item.dot.width > p.x &&
            item.dot.y < p.y + p.height &&
            item.dot.y + item.dot.height > p.y,
        );
      lastGroups.current = new Map(
        [...groups].map(([leader, ids]) => [
          String(leader),
          ids.map((member) => itemById.get(String(member))),
        ]),
      );
      const leaderOf = new Map();
      for (const [leader, ids] of groups) for (const member of ids) leaderOf.set(member, leader);
      /* Una placa no tapa el círculo de otro pin ni se corta en el borde de la pantalla. */
      const withLabel = declutter(
        items.filter(({ id }) => groups.get(id)?.length === 1),
        {
          obstacles: items.filter(({ id }) => groups.has(id)).map((item) => item.dot),
          width: size.width,
        },
      );
      for (const [id, entry] of registry) {
        const { element } = entry;
        const ids = groups.get(id);
        const hidden = String(!ids && leaderOf.has(id));
        const count = ids && ids.length > 1 ? String(ids.length) : '';
        const compact = String(!withLabel.has(id));
        if (element.dataset.hidden !== hidden) element.dataset.hidden = hidden;
        /* React puede volver a dibujar el pin y vaciar el número: se reescribe siempre. */
        const badge = element.querySelector('.poi-pin__count');
        if (badge && badge.textContent !== count) badge.textContent = count;
        if ((element.dataset.count ?? '') !== count) {
          if (count) element.dataset.count = count;
          else delete element.dataset.count;
          /* Para lectores de pantalla: el líder y cuántos lugares más tiene junto. */
          element.dataset.label ??= element.getAttribute('aria-label') ?? '';
          element.setAttribute(
            'aria-label',
            count
              ? t('pin.more', { name: element.dataset.label, count: count - 1 })
              : element.dataset.label,
          );
        }
        if (element.dataset.compact !== compact) element.dataset.compact = compact;
        const under = String(underPanel(itemById.get(String(id))));
        if (element.dataset.under !== under) element.dataset.under = under;
        /* Abanico: el pin se corre en pantalla (zoom del teléfono ya escala el estilo). */
        const spread = fan.current?.offsets.get(String(id));
        const left = spread ? `${spread.dx / pinScale}px` : '';
        const top = spread ? `${spread.dy / pinScale}px` : '';
        if (element.style.left !== left) element.style.left = left;
        if (element.style.top !== top) element.style.top = top;
        const side = withLabel.get(id) === 'alt' ? 'left' : 'right';
        if (element.dataset.side !== side) element.dataset.side = side;
      }
    }

    if (Object.keys(anchors).length > 0) {
      publishAnchors(anchors);
    }
  });

  return (
    points.features
      .filter((feature) => visibleLayerIds.has(feature.properties.layerId))
      .filter((feature) => layerById.has(feature.properties.layerId))
      .map((feature) => ({ feature, ...projection.toWorld(feature.geometry.coordinates) }))
      /* Hasta el borde de contexto (POI_MARGIN_KM km): ahí también van lugares, como la cervecería. */
      .filter(
        ({ x, z }) =>
          Math.abs(x) <= projection.width / 2 + POI_MARGIN_KM &&
          Math.abs(z) <= projection.depth / 2 + POI_MARGIN_KM,
      )
      .map(({ feature, x, z }) => {
        const { id, layerId } = feature.properties;
        /* Sobre lo que se ve: un punto en un puente queda en su tablero, no en el fondo. */
        const y = surfaceAt(x, z);
        const kind = kindOf(feature);
        const spot = spots.get(id);

        const onSelect = handlerFor(id);

        const isSecret =
          Boolean(feature.properties?.secret) && !useUserStore.getState().isSecretDiscovered(id);

        return (
          <group key={id}>
            {/* El modelo se ve siempre (es parte del paisaje): lo secreto es el nombre y la ficha. */}
            {kind && spot && (
              <PoiModel
                kind={kind}
                position={[spot.x, spot.y - (spot.edge || spot.span ? 0 : 0.002), spot.z]}
                size={spot.scale}
                rotationY={spot.angle}
                onSelect={onSelect}
              />
            )}
            <PoiPin
              position={spot?.edge ? [spot.x, spot.y, spot.z] : [x, y, z]}
              layer={layerById.get(layerId)}
              id={id}
              name={feature.properties.name}
              icon={feature.properties.icon}
              registry={registry}
              selected={selected.has(id)}
              onSelect={onSelect}
              state={getPoiState(id)}
              stop={tour.indexOf(Number(id)) + 1}
              isSecret={isSecret}
              scale={pinScale}
            />
          </group>
        );
      })
  );
}
