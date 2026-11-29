/*
 * Rutas de la mascota por la red de caminos de OpenStreetMap, sin cruzar el
 * agua salvo por puentes. Coordenadas [lng, lat]; distancias en km.
 */
const KM_PER_DEGREE = 111.32;
/* Paso al revisar si un tramo moja (km) y largo mojado tolerado: el borde
 * aproximado de los polígonos de agua roza caminos de orilla. */
const WATER_STEP_KM = 0.01;
const WET_TOLERANCE_KM = 0.03;
/* Extremos sueltos a menos de esto se unen (cortes de OSM y del recorte). */
const JOIN_KM = 0.015;
/* Hasta dónde se busca el camino más cercano a un punto. */
const MAX_SNAP_KM = 1.2;
const SNAP_CANDIDATES = 12;
/* Sin camino a pie hasta el lugar: hasta dónde se busca el punto más cercano de la red de la mascota. */
const FALLBACK_SNAP_KM = 3;
/* Para un destino en el agua, hasta dónde se busca el camino de la orilla. */
const MAX_SHORE_KM = 1.5;
const SHORE_SPREAD_KM = 0.1;
/* Último paso fuera del camino hasta el lugar: más lejos, se queda en el camino
 * (si no, cruzaba el bosque en línea recta hasta un lugar sin camino cargado). */
const LAST_STEP_KM = 0.15;

/**
 * Distancia aproximada (km) entre dos [lng, lat] cercanos.
 */
export function distanceKm(a, b) {
  const cos = Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180);
  return Math.hypot((a[0] - b[0]) * cos, a[1] - b[1]) * KM_PER_DEGREE;
}

function insideRing(point, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (
      yi > point[1] !== yj > point[1] &&
      point[0] < ((xj - xi) * (point[1] - yi)) / (yj - yi) + xi
    )
      inside = !inside;
  }
  return inside;
}

/**
 * Prueba "¿este punto está en el agua?" sobre polígonos { outer, holes }.
 *
 * @param {Array<{ outer: number[][], holes?: number[][][] }>} polygons
 * @returns {(point: number[]) => boolean}
 */
export function waterTest(polygons = []) {
  const indexed = polygons.map((polygon) => {
    const xs = polygon.outer.map((p) => p[0]);
    const ys = polygon.outer.map((p) => p[1]);
    const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    const exact = (point) =>
      insideRing(point, polygon.outer) &&
      !(polygon.holes ?? []).some((hole) => insideRing(point, hole));
    const rings = [polygon.outer, ...(polygon.holes ?? [])];
    const size = rings.reduce((n, ring) => n + ring.length, 0);
    return { box, exact, grid: size > GRID_FROM ? rasterize(rings, box) : null };
  });
  return (point) =>
    indexed.some(({ box, exact, grid }) => {
      if (point[0] < box[0] || point[0] > box[2] || point[1] < box[1] || point[1] > box[3])
        return false;
      if (!grid) return exact(point);
      const c = Math.min(GRID - 1, Math.floor(((point[0] - box[0]) / (box[2] - box[0])) * GRID));
      const r = Math.min(GRID - 1, Math.floor(((point[1] - box[1]) / (box[3] - box[1])) * GRID));
      const cell = grid[r * GRID + c];
      /* Celda cruzada por una orilla: prueba exacta; si no, la grilla ya sabe. */
      return cell === EDGE ? exact(point) : cell === 1;
    });
}

/* Polígonos con más vértices que esto llevan grilla (el embalse tiene miles). */
const GRID_FROM = 200;
const GRID = 256;
const EDGE = 2;

/**
 * Grilla GRID × GRID sobre la caja del polígono: 1 adentro, 0 afuera y EDGE donde
 * pasa una orilla. Se llena por filas (cruces de cada fila con todas las orillas,
 * regla par-impar, así los huecos quedan afuera) y después se marcan las celdas que
 * toca cada orilla. Hace que «¿es agua?» cueste una consulta en vez de recorrer miles
 * de vértices.
 */
function rasterize(rings, [x0, y0, x1, y1]) {
  const grid = new Uint8Array(GRID * GRID);
  const w = (x1 - x0) / GRID;
  const h = (y1 - y0) / GRID;
  for (let r = 0; r < GRID; r += 1) {
    const y = y0 + (r + 0.5) * h;
    const cross = [];
    for (const ring of rings)
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
        const [xi, yi] = ring[i];
        const [xj, yj] = ring[j];
        if (yi > y !== yj > y) cross.push(((xj - xi) * (y - yi)) / (yj - yi) + xi);
      }
    cross.sort((a, b) => a - b);
    for (let k = 0; k + 1 < cross.length; k += 2) {
      const from = Math.max(0, Math.ceil((cross[k] - x0) / w - 0.5));
      const to = Math.min(GRID - 1, Math.floor((cross[k + 1] - x0) / w - 0.5));
      for (let c = from; c <= to; c += 1) grid[r * GRID + c] = 1;
    }
  }
  /* Cada orilla marca las celdas que atraviesa (pasos de media celda). */
  for (const ring of rings)
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
      const [ax, ay] = ring[j];
      const [bx, by] = ring[i];
      const steps = Math.max(
        1,
        Math.ceil(Math.max(Math.abs(bx - ax) / w, Math.abs(by - ay) / h) * 2),
      );
      for (let s = 0; s <= steps; s += 1) {
        const x = ax + ((bx - ax) * s) / steps;
        const y = ay + ((by - ay) * s) / steps;
        const c = Math.min(GRID - 1, Math.max(0, Math.floor((x - x0) / w)));
        const r = Math.min(GRID - 1, Math.max(0, Math.floor((y - y0) / h)));
        for (let dr = -1; dr <= 1; dr += 1)
          for (let dc = -1; dc <= 1; dc += 1) {
            const rr = r + dr;
            const cc = c + dc;
            if (rr >= 0 && rr < GRID && cc >= 0 && cc < GRID) grid[rr * GRID + cc] = EDGE;
          }
      }
    }
  return grid;
}

/**
 * Largo mojado continuo más largo (km) del tramo a–b.
 */
function longestWetRun(a, b, inWater) {
  const length = distanceKm(a, b);
  const steps = Math.max(1, Math.ceil(length / WATER_STEP_KM));
  let run = 0;
  let longest = 0;
  for (let k = 0; k <= steps; k += 1) {
    const t = k / steps;
    if (inWater([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])) {
      run += length / steps;
      longest = Math.max(longest, run);
    } else run = 0;
  }
  return longest;
}

/**
 * Punto del tramo a–b más cercano a p, con su fracción t ∈ [0, 1].
 */
function projectOnSegment(p, a, b) {
  const cos = Math.cos((p[1] * Math.PI) / 180);
  const ax = (b[0] - a[0]) * cos;
  const ay = b[1] - a[1];
  const px = (p[0] - a[0]) * cos;
  const py = p[1] - a[1];
  const lengthSq = ax * ax + ay * ay;
  const t = lengthSq === 0 ? 0 : Math.min(1, Math.max(0, (px * ax + py * ay) / lengthSq));
  return { t, point: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] };
}

export class Pathfinder {
  /**
   * @param {Array<{ line: number[][], bridge?: boolean }>} roads
   * @param {{ water?: Array<{ outer: number[][], holes?: number[][][] }> }} [options]
   */
  constructor(roads, { water = [] } = {}) {
    this.inWater = waterTest(water);
    this.nodes = [];
    this.adj = [];
    this.edges = [];
    this.buildGraph(roads ?? []);
    this.labelComponents();
  }

  nodeId(point, ids) {
    const key = `${point[0]},${point[1]}`;
    if (!ids.has(key)) {
      ids.set(key, this.nodes.length);
      this.nodes.push(point);
      this.adj.push([]);
    }
    return ids.get(key);
  }

  addEdge(u, v) {
    if (u === v) return;
    const weight = distanceKm(this.nodes[u], this.nodes[v]);
    this.adj[u].push({ node: v, weight });
    this.adj[v].push({ node: u, weight });
    this.edges.push([u, v]);
  }

  /**
   * Un tramo es transitable si es puente o casi no pisa agua.
   */
  walkable(a, b, bridge = false) {
    return bridge || longestWetRun(a, b, this.inWater) <= WET_TOLERANCE_KM;
  }

  buildGraph(roads) {
    const ids = new Map();
    for (const road of roads) {
      const line = road.line ?? [];
      for (let i = 0; i < line.length - 1; i += 1) {
        if (!this.walkable(line[i], line[i + 1], road.bridge)) continue;
        this.addEdge(this.nodeId(line[i], ids), this.nodeId(line[i + 1], ids));
      }
    }
    /* Une extremos sueltos con el nodo más cercano, si no hay agua entre ellos. */
    const loose = this.adj.flatMap((edges, id) => (edges.length === 1 ? [id] : []));
    for (const u of loose) {
      let best = null;
      let bestDistance = JOIN_KM;
      for (let v = 0; v < this.nodes.length; v += 1) {
        if (v === u || this.adj[u].some((edge) => edge.node === v)) continue;
        const d = distanceKm(this.nodes[u], this.nodes[v]);
        if (d < bestDistance) {
          bestDistance = d;
          best = v;
        }
      }
      if (best !== null && this.walkable(this.nodes[u], this.nodes[best])) this.addEdge(u, best);
    }
  }

  labelComponents() {
    this.component = new Int32Array(this.nodes.length).fill(-1);
    let label = 0;
    for (let start = 0; start < this.nodes.length; start += 1) {
      if (this.component[start] !== -1) continue;
      const stack = [start];
      this.component[start] = label;
      while (stack.length > 0) {
        const u = stack.pop();
        for (const { node } of this.adj[u]) {
          if (this.component[node] === -1) {
            this.component[node] = label;
            stack.push(node);
          }
        }
      }
      label += 1;
    }
  }

  /**
   * Tramos de camino más cercanos a un punto, a los que se puede llegar a pie
   * sin cruzar agua.
   */
  snapCandidates(coord, { overWater = false, anyway = false, maxKm, components } = {}) {
    return this.edges
      .map(([u, v]) => {
        const { t, point } = projectOnSegment(coord, this.nodes[u], this.nodes[v]);
        return { u, v, t, point, distance: distanceKm(coord, point) };
      })
      .filter((c) => c.distance <= (maxKm ?? (overWater ? MAX_SHORE_KM : MAX_SNAP_KM)))
      .filter((c) => !components || components.has(this.component[c.u]))
      .sort((a, b) => a.distance - b.distance)
      .filter((c, k, all) =>
        /* Hacia el agua: puntos repartidos por la orilla (no todos en el mismo camino). */
        overWater
          ? all.slice(0, k).every((other) => distanceKm(other.point, c.point) >= SHORE_SPREAD_KM)
          : k < SNAP_CANDIDATES,
      )
      .slice(0, SNAP_CANDIDATES)
      .filter((c) => overWater || anyway || this.walkable(coord, c.point));
  }

  /**
   * Ruta de `startCoord` a `endCoord` por caminos, o null si no hay una que
   * evite el agua. Incluye los dos extremos.
   *
   * @param {number[]} startCoord
   * @param {number[]} endCoord
   * @returns {number[][] | null}
   */
  findPath(startCoord, endCoord) {
    /*
     * Partiendo sobre el agua (parado en un puente), solo desde la orilla más
     * cercana: si no, una orilla lejana con un camino más corto ganaba y el
     * primer tramo cruzaba el embalse en línea recta.
     */
    const startOnWater = this.inWater(startCoord);
    const starts = this.snapCandidates(startCoord, { overWater: startOnWater }).slice(
      0,
      startOnWater ? 1 : undefined,
    );
    /*
     * Un destino en el agua (el embalse) no se pisa: la ruta llega al camino
     * de la orilla más cercano y termina ahí.
     */
    const onWater = this.inWater(endCoord);
    let ends = this.snapCandidates(endCoord, { overWater: onWater });
    /*
     * Ningún camino de la red de la mascota llega a pie (p. ej. la Cervecería Huequecura:
     * su tramo de la Ruta Q-685 queda cortado al otro lado del río Huequecura, fuera de la
     * maqueta): la ruta llega al punto más cercano de esa red y se queda ahí. El último tramo no se agrega (no es caminable),
     * así que nunca cruza el agua.
     */
    if (
      !onWater &&
      !ends.some((end) => starts.some((s) => this.component[s.u] === this.component[end.u]))
    )
      ends = this.snapCandidates(endCoord, {
        anyway: true,
        maxKm: FALLBACK_SNAP_KM,
        components: new Set(starts.map((s) => this.component[s.u])),
      }).slice(0, 3);
    let best = null;
    for (const end of ends) {
      for (const start of starts) {
        if (this.component[start.u] !== this.component[end.u]) continue;
        const route = this.route(start, end);
        if (!route) continue;
        const total = route.length + start.distance;
        if (!best || total < best.total) best = { total, nodes: route.nodes, start, end };
      }
      /* Priorizar el punto de llegada más cercano al destino real */
      if (best) break;
    }
    if (!best) return null;
    const middle = best.nodes.map((id) => this.nodes[id]);
    const path = [startCoord, best.start.point, ...middle, best.end.point];
    const reachable = best.end.distance <= LAST_STEP_KM && this.walkable(best.end.point, endCoord);
    return reachable ? [...path, endCoord] : path;
  }

  /**
   * A* entre dos puntos sobre tramos (u–v en la fracción t).
   */
  route(start, end) {
    const START = -1;
    const END = -2;
    const edgeCost = (snap, id) => distanceKm(snap.point, this.nodes[id]);
    const sameEdge =
      (start.u === end.u && start.v === end.v) || (start.u === end.v && start.v === end.u);
    if (sameEdge) return { length: distanceKm(start.point, end.point), nodes: [] };

    const target = end.point;
    const h = (id) => distanceKm(this.nodes[id], target);
    const dist = new Map();
    const prev = new Map();
    const open = new MinHeap();
    for (const id of [start.u, start.v]) {
      const d = edgeCost(start, id);
      if (d < (dist.get(id) ?? Infinity)) {
        dist.set(id, d);
        prev.set(id, START);
        open.push(id, d + h(id));
      }
    }
    const endIds = new Map([
      [end.u, edgeCost(end, end.u)],
      [end.v, edgeCost(end, end.v)],
    ]);
    let bestEnd = null;
    let bestLength = Infinity;
    const closed = new Set();
    while (open.size > 0) {
      const u = open.pop();
      if (closed.has(u)) continue;
      closed.add(u);
      const du = dist.get(u);
      if (du >= bestLength) break;
      if (endIds.has(u) && du + endIds.get(u) < bestLength) {
        bestLength = du + endIds.get(u);
        bestEnd = u;
      }
      for (const { node, weight } of this.adj[u]) {
        const alt = du + weight;
        if (alt < (dist.get(node) ?? Infinity)) {
          dist.set(node, alt);
          prev.set(node, u);
          open.push(node, alt + h(node));
        }
      }
    }
    if (bestEnd === null) return null;
    const nodes = [];
    for (let id = bestEnd; id !== START && id !== END; id = prev.get(id)) nodes.push(id);
    return { length: bestLength, nodes: nodes.reverse() };
  }
}

class MinHeap {
  constructor() {
    this.items = [];
  }

  get size() {
    return this.items.length;
  }

  push(value, priority) {
    const items = this.items;
    items.push({ value, priority });
    let i = items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (items[parent].priority <= items[i].priority) break;
      [items[parent], items[i]] = [items[i], items[parent]];
      i = parent;
    }
  }

  pop() {
    const items = this.items;
    const top = items[0];
    const last = items.pop();
    if (items.length > 0) {
      items[0] = last;
      let i = 0;
      for (;;) {
        const left = i * 2 + 1;
        const right = left + 1;
        let smallest = i;
        if (left < items.length && items[left].priority < items[smallest].priority) smallest = left;
        if (right < items.length && items[right].priority < items[smallest].priority)
          smallest = right;
        if (smallest === i) break;
        [items[smallest], items[i]] = [items[i], items[smallest]];
        i = smallest;
      }
    }
    return top.value;
  }
}

/**
 * Redondea las esquinas de una ruta (corte de esquinas de Chaikin) para que
 * quien la sigue tome las curvas sin quiebres. Conserva el primer y el último punto.
 *
 * @param {number[][]} path [lng, lat].
 * @param {number} [rounds]
 * @returns {number[][]}
 */
export function smoothPath(path, rounds = 2) {
  let points = path;
  for (let r = 0; r < rounds && points.length > 2; r += 1) {
    const next = [points[0]];
    for (let i = 0; i < points.length - 1; i += 1) {
      const [a, b] = [points[i], points[i + 1]];
      next.push(
        [a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25],
        [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75],
      );
    }
    next.push(points.at(-1));
    points = next;
  }
  return points;
}
