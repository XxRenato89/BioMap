import { describe, expect, it } from 'vitest';
import { cliffEdge, placeModels, riverCrossing, shoreSpot, withoutTreesIn } from './placement.js';

const flat = { heightAt: () => 0, isWater: () => false };

describe('placeModels', () => {
  it('keeps a model on its point when the ground is flat and free', () => {
    const spots = placeModels([{ id: 1, x: 0, z: 0, radius: 0.1 }], flat);
    expect(spots.get(1)).toEqual({ x: 0, y: 0, z: 0, scale: 1 });
  });

  it('moves a model off the water and rests it on the lowest ground of its footprint', () => {
    const ground = { heightAt: (x) => x * 0.05, isWater: (x) => x < 0.05 };
    const spot = placeModels([{ id: 1, x: 0, z: 0, radius: 0.1 }], ground).get(1);
    expect(spot.x - 0.1 * 0.95 * spot.scale).toBeGreaterThanOrEqual(0.05 - 1e-9);
    expect(spot.y).toBeCloseTo((spot.x - 0.1 * 0.95 * spot.scale) * 0.05, 6);
  });

  it('never lets two models overlap', () => {
    const items = [
      { id: 1, x: 0, z: 0, radius: 0.2 },
      { id: 2, x: 0.25, z: 0, radius: 0.15 },
      { id: 3, x: 0, z: 0.25, radius: 0.1 },
    ];
    const spots = [...placeModels(items, flat).entries()];
    expect(spots).toHaveLength(3);
    for (const [idA, a] of spots) {
      for (const [idB, b] of spots) {
        if (idA >= idB) continue;
        const ra = items.find((i) => i.id === idA).radius * a.scale;
        const rb = items.find((i) => i.id === idB).radius * b.scale;
        expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(ra + rb - 1e-9);
      }
    }
  });

  it('keeps clear of footprints already taken (models on the shore)', () => {
    const taken = [{ x: -0.15, z: 0, r: 0.1 }];
    const spot = placeModels([{ id: 1, x: 0, z: 0, radius: 0.1 }], flat, taken).get(1);
    expect(spot.x).not.toBe(0);
    expect(Math.hypot(spot.x + 0.15, spot.z)).toBeGreaterThanOrEqual(0.1 + 0.1 * spot.scale - 1e-9);
  });

  it('leaves out a model with nowhere to stand', () => {
    const steep = { heightAt: (x) => x * 10, isWater: () => false };
    expect(placeModels([{ id: 1, x: 0, z: 0, radius: 0.1 }], steep).size).toBe(0);
  });
});

describe('cliffEdge', () => {
  it('finds the brink between a point and the nearest water, facing the water', () => {
    /* Meseta plana hasta x = 0.1, barranco hasta el agua en x ≥ 0.15. */
    const heightAt = (x) => (x < 0.1 ? 0.4 : 0.4 - (x - 0.1) * 2);
    const isWater = (x) => x >= 0.15;
    const edge = cliffEdge(0, 0, { heightAt, isWater });
    expect(edge.x).toBeGreaterThan(0.09);
    expect(edge.x).toBeLessThan(0.11);
    expect(Math.sin(edge.angle)).toBeCloseTo(1);
    expect(cliffEdge(0, 0, { heightAt, isWater: () => false })).toBeNull();
  });
});

describe('shoreSpot', () => {
  /* Agua al este de x = 1 (plano). */
  const ground = { heightAt: () => 0, isWater: (x) => x > 1 };

  it('moves a shore model from its inland point to the water, facing it', () => {
    const spot = shoreSpot(0.8, 0, 0.1, ground);
    expect(spot.angle).toBeCloseTo(Math.PI / 2, 5);
    /* Su centro queda a 0,7 radios de la orilla, en tierra. */
    expect(spot.x).toBeCloseTo(1 - 0.07, 1);
    expect(ground.isWater(spot.x, spot.z)).toBe(false);
  });

  it('returns null with no water nearby', () => {
    expect(shoreSpot(0, 0, 0.1, { heightAt: () => 0, isWater: () => false })).toBeNull();
  });
});

describe('withoutTreesIn', () => {
  const trees = (...xs) => {
    const matrices = new Float32Array(xs.length * 16);
    xs.forEach((x, k) => {
      matrices[k * 16 + 12] = x;
      matrices[k * 16 + 14] = 0;
    });
    return {
      matrices,
      colors: new Float32Array(xs.map((x) => [x, x, x]).flat()),
      count: xs.length,
    };
  };

  it('removes the trees inside a model footprint and keeps their colors in step', () => {
    const out = withoutTreesIn(trees(0, 0.05, 0.5), [{ x: 0, z: 0, r: 0.1 }]);
    expect(out.count).toBe(1);
    expect(out.matrices[12]).toBe(0.5);
    expect(out.colors[0]).toBe(0.5);
  });

  it('returns the same trees when nothing is cleared', () => {
    const set = trees(1, 2);
    expect(withoutTreesIn(set, [])).toBe(set);
    expect(withoutTreesIn(set, [{ x: 9, z: 9, r: 0.1 }])).toBe(set);
  });
});

describe('riverCrossing', () => {
  /* Río de 60 m de ancho que corre a lo largo de x, entre z = 0,02 y z = 0,08. */
  const river = (x, z) => z > 0.02 && z < 0.08;

  it('spans the river straight across, from bank to bank, next to a point on the shore', () => {
    const { a, b } = riverCrossing(0, 0, river);
    expect(Math.abs(a.x - b.x)).toBeLessThan(0.005);
    expect(Math.min(a.z, b.z)).toBeLessThanOrEqual(0.02);
    expect(Math.max(a.z, b.z)).toBeGreaterThanOrEqual(0.08);
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(0.07);
  });

  it('returns null with no water in reach', () => {
    expect(riverCrossing(0, 0, () => false)).toBeNull();
  });

  it('follows a given axis instead of the narrowest crossing', () => {
    /* A 45°, el mismo río de 60 m se cruza en ~85 m. */
    const { a, b } = riverCrossing(0, 0.05, river, { angle: Math.PI / 4 });
    expect(Math.abs(a.x - b.x)).toBeCloseTo(Math.abs(a.z - b.z), 3);
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(0.08);
  });
});

describe('shoreSpot on a peninsula tip', () => {
  it('slides the model along the shore until its whole footprint is on land', () => {
    /* Península angosta hacia +x (tierra solo donde |z| < 0,06 y x < 1): agua alrededor. */
    const ground = {
      heightAt: () => 0,
      isWater: (wx, wz) => !(Math.abs(wz) < 0.06 && wx < 1),
    };
    const spot = shoreSpot(0.98, 0, 0.05, ground);
    expect(spot).not.toBeNull();
    const [sin, cos] = [Math.sin(spot.angle), Math.cos(spot.angle)];
    for (const lx of [-0.045, 0, 0.045])
      for (const lz of [-0.035, 0])
        expect(ground.isWater(spot.x + cos * lx + sin * lz, spot.z - sin * lx + cos * lz)).toBe(
          false,
        );
  });
});
