import { describe, expect, it } from 'vitest';
import { LANDCOVER } from './landcover.js';
import { prepareSites } from './sites.js';

/* Zona de 1 km × 1 km en 101 × 101 celdas (10 m), con una ladera que sube hacia el este. */
const meta = {
  bounds: { west: 0, south: 0, east: 0.01, north: 0.01 },
  columns: 101,
  rows: 101,
  widthKm: 1,
  depthKm: 1,
};
const slope = () => Uint16Array.from({ length: 101 * 101 }, (_, i) => 300 + (i % 101));

describe('prepareSites', () => {
  it('levels the site, eases into the slope, clears the trees and lays its ground', () => {
    const heights = slope();
    const shore = new Uint8Array(101 * 101);
    const landcover = {
      data: new Uint8Array(101 * 101).fill(LANDCOVER.tree),
      columns: 101,
      rows: 101,
    };
    const site = { center: [0.005, 0.005], radius: 0.1, ground: 'grass' };
    const cleared = prepareSites(meta, heights, shore, [site], { landcover });
    const at = (c, r) => heights[r * 101 + c];
    /* Dentro del círculo, plano a la mediana (la celda central de la ladera). */
    expect(at(45, 50)).toBe(350);
    expect(at(55, 50)).toBe(350);
    /* Lejos, la ladera queda igual. */
    expect(at(0, 50)).toBe(300);
    expect(at(100, 50)).toBe(400);
    expect(cleared.has(50 * 101 + 50)).toBe(true);
    expect(cleared.has(50 * 101 + 90)).toBe(false);
    expect(landcover.data[50 * 101 + 50]).toBe(LANDCOVER.grassland);
  });

  it('never touches the water and lays sand on beaches', () => {
    const heights = slope();
    const shore = new Uint8Array(101 * 101);
    shore[50 * 101 + 52] = 10;
    const beach = new Uint8Array(101 * 101);
    prepareSites(meta, heights, shore, [{ center: [0.005, 0.005], radius: 0.05, ground: 'sand' }], {
      beach,
    });
    expect(heights[50 * 101 + 52]).toBe(352);
    expect(beach[50 * 101 + 50]).toBe(255);
  });
});
