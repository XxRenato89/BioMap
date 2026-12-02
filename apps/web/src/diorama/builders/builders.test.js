import { describe, expect, it } from 'vitest';
import {
  buildDamWall,
  plantationSpecies,
  plantBushes,
  plantForest,
  plantFringe,
  treeKind,
} from './index.js';
import { nativeSpecies } from './forest.js';
import { LANDCOVER } from '../terrain/landcover.js';
import { createHeightSampler, createProjection } from '../utils/projection.js';

const META = { columns: 64, rows: 48 };
const PROJECTION = createProjection([
  [-72, -37.8],
  [-71.9, -37.72],
]);
const HEIGHTS = new Uint16Array(META.columns * META.rows).fill(400);
const cover = (cls) => ({ data: new Uint8Array(32 * 24).fill(cls), columns: 32, rows: 24 });

describe('treeKind', () => {
  it.each([
    [500, 10, 'plantation'],
    [1200, 10, 'native'],
    [500, 30, 'native'],
  ])('a tree at %i m on a %i° slope is %s', (meters, slope, kind) => {
    expect(treeKind(meters, slope)).toBe(kind);
  });
});

describe('plantForest', () => {
  const area = { center: [0, 0], radius: 0.6, spacing: 0.03, max: 5000 };

  it('plants nothing outside tree or shrub cover', () => {
    const forest = plantForest(META, HEIGHTS, PROJECTION, cover(LANDCOVER.grassland), area);
    expect(forest.native.count + forest.pine.count + forest.eucalyptus.count).toBe(0);
  });

  it('plants real-size trees on tree cover, always in the same place', () => {
    const first = plantForest(META, HEIGHTS, PROJECTION, cover(LANDCOVER.tree), area);
    const planted = first.pine.count + first.eucalyptus.count;
    expect(planted).toBeGreaterThan(100);
    /* Terreno plano a 400 m: todo es plantación (pino o eucalipto), nada de nativo. */
    expect(first.native.count).toBe(0);
    /* La escala vertical de la matriz (índice 5) es el alto en km: árboles de menos de 45 m. */
    expect(first.pine.matrices[5]).toBeLessThan(0.045);
    const again = plantForest(META, HEIGHTS, PROJECTION, cover(LANDCOVER.tree), area);
    expect(Array.from(again.pine.matrices.slice(0, 16))).toEqual(
      Array.from(first.pine.matrices.slice(0, 16)),
    );
  });

  it('never plants on blocked cells (water)', () => {
    const forest = plantForest(META, HEIGHTS, PROJECTION, cover(LANDCOVER.tree), {
      ...area,
      blocked: () => true,
    });
    expect(forest.native.count + forest.pine.count + forest.eucalyptus.count).toBe(0);
  });

  it('groups plantations into stands of a single species', () => {
    const near = [0, 0.01, 0.02].map((dx) => plantationSpecies(dx, 0));
    expect(new Set(near).size).toBe(1);
  });
});

describe('buildDamWall', () => {
  it('builds a wall whose crest is at least as high as both ends of the line', () => {
    const valley = new Uint16Array(META.columns * META.rows);
    for (let row = 0; row < META.rows; row += 1)
      for (let col = 0; col < META.columns; col += 1)
        valley[row * META.columns + col] = 300 + Math.abs(col - 32) * 20;
    const heightAt = createHeightSampler(META, valley, PROJECTION);
    const line = [
      [-71.99, -37.76],
      [-71.91, -37.76],
    ];
    const geometry = buildDamWall(line, heightAt, PROJECTION);
    const ys = geometry.getAttribute('position').array.filter((_, k) => k % 3 === 1);
    const ends = line.map((point) => {
      const { x, z } = PROJECTION.toWorld(point);
      return heightAt(x, z);
    });
    expect(Math.max(...ys)).toBeGreaterThanOrEqual(Math.max(...ends) - 1e-4);
    expect(Math.min(...ys)).toBeLessThan(Math.min(...ends));
    expect(geometry.getAttribute('normal')).toBeDefined();
  });

  it('raises a closed dam outline to its real height above the riverbed', () => {
    const heightAt = createHeightSampler(META, HEIGHTS, PROJECTION);
    const ring = [
      [-71.97, -37.77],
      [-71.95, -37.77],
      [-71.95, -37.76],
      [-71.97, -37.76],
      [-71.97, -37.77],
    ];
    const geometry = buildDamWall(ring, heightAt, PROJECTION, 155);
    const ys = geometry.getAttribute('position').array.filter((_, k) => k % 3 === 1);
    /* Coronamiento a 155 m sobre el cauce con exageración 1.35, más la baranda de 2,5 m… */
    const parapet = (0.4 + 0.155) * 1.35 + 0.0025;
    expect(ys.some((y) => Math.abs(y - parapet) < 1e-4)).toBe(true);
    /* …y sobre ella, los postes de luz (7 m). */
    expect(Math.max(...ys)).toBeCloseTo(parapet + 0.007, 4);
  });
});

describe('plantFringe', () => {
  it('plants only outside the zone, thinner the farther from it', () => {
    const zone = { width: 2, depth: 2 };
    const forest = plantFringe(
      zone,
      () => 0.4,
      () => LANDCOVER.tree,
      {
        band: 1,
        spacing: 0.02,
        max: 50_000,
      },
    );
    const xs = [];
    for (const kind of Object.keys(forest)) {
      const { matrices, count } = forest[kind];
      for (let k = 0; k < count; k += 1) xs.push([matrices[k * 16 + 12], matrices[k * 16 + 14]]);
    }
    expect(xs.length).toBeGreaterThan(100);
    expect(xs.every(([x, z]) => Math.abs(x) > 1 || Math.abs(z) > 1)).toBe(true);
    const near = xs.filter(([x]) => x > 1 && x < 1.3).length;
    const far = xs.filter(([x]) => x > 1.7 && x < 2).length;
    expect(near).toBeGreaterThan(far * 2);
  });
});

describe('nativeSpecies', () => {
  const count = (meters) => {
    const seen = {};
    for (let x = -4; x < 4; x += 0.03)
      for (let z = -5; z < 5; z += 0.03) {
        const kind = nativeSpecies(x, z, meters);
        seen[kind] = (seen[kind] ?? 0) + 1;
      }
    return seen;
  };

  it('mixes every native species, with roble still the most common up the slopes', () => {
    const high = count(550);
    for (const kind of ['native', 'coigue', 'peumo', 'rauli', 'canelo', 'olivillo'])
      expect(high[kind]).toBeGreaterThan(0);
    expect(high.native).toBeGreaterThan(high.canelo);
    expect(high.native).toBeGreaterThan(high.olivillo);
  });

  it('keeps raulí off the low ground and gives it more peumo', () => {
    const low = count(320);
    expect(low.rauli).toBeUndefined();
    expect(low.peumo).toBeGreaterThan(count(550).peumo);
  });
});

describe('plantBushes', () => {
  it('fills the scrub with diorama-scale bushes and leaves cleared cells empty', () => {
    const options = { spacing: 0.03, max: 5000 };
    const scrub = plantBushes(META, HEIGHTS, PROJECTION, cover(LANDCOVER.shrubland), options);
    expect(scrub.bush.count + scrub.berryBush.count).toBeGreaterThan(50);
    /* Alto (índice 5 de la matriz, km): unos 3–6 m, muy por debajo de los árboles. */
    expect(scrub.bush.matrices[5]).toBeLessThan(0.007);
    const cleared = plantBushes(META, HEIGHTS, PROJECTION, cover(LANDCOVER.shrubland), {
      ...options,
      blocked: () => true,
    });
    expect(cleared.bush.count + cleared.berryBush.count).toBe(0);
    const field = plantBushes(META, HEIGHTS, PROJECTION, cover(LANDCOVER.cropland), options);
    expect(field.bush.count).toBe(0);
  });
});

describe('plantForest cap', () => {
  it('thins the forest evenly when it hits the cap (the last rows are not left bare)', () => {
    const area = { center: [0, 0], radius: 0.6, spacing: 0.03, max: 200 };
    const forest = plantForest(META, HEIGHTS, PROJECTION, cover(LANDCOVER.tree), area);
    const zs = [];
    for (const set of Object.values(forest))
      for (let k = 0; k < set.count; k += 1) zs.push(set.matrices[k * 16 + 14]);
    expect(zs.length).toBeGreaterThan(100);
    /* Hay árboles tanto en la mitad norte como en la sur del círculo. */
    expect(zs.filter((z) => z < -0.2).length).toBeGreaterThan(20);
    expect(zs.filter((z) => z > 0.2).length).toBeGreaterThan(20);
  });
});

describe('buildBuildings band', () => {
  it('splits the walls into base, window band and top when the palette has a band', async () => {
    const { buildBuildings } = await import('./buildings.js');
    const ring = [
      [0, 0],
      [0.001, 0],
      [0.001, 0.001],
      [0, 0.001],
      [0, 0],
    ];
    const projection = { toWorld: ([x, z]) => ({ x, z }) };
    const plain = buildBuildings([{ ring, height: 6 }], () => 0, projection);
    const banded = buildBuildings(
      [{ ring, height: 6, palette: { band: { color: [0, 0, 1], from: 0.3, to: 0.8 } } }],
      () => 0,
      projection,
    );
    /* Techo (2 triángulos) + 4 muros: 1 tramo cada uno sin franja, 3 con franja. */
    expect(plain.getAttribute('position').count).toBe(6 + 4 * 6);
    expect(banded.getAttribute('position').count).toBe(6 + 4 * 18);
  });
});
