import { describe, expect, it } from 'vitest';
import { checkTerrainMeta, fitTexture } from './resources.js';

describe('checkTerrainMeta', () => {
  it('throws mentioning build:diorama on invalid, empty or outdated metadata', () => {
    expect(() => checkTerrainMeta({})).toThrow(/build:diorama/);
    expect(() => checkTerrainMeta({ version: 1 })).toThrow(/build:diorama/);
    expect(() => checkTerrainMeta(null)).toThrow(/build:diorama/);
  });

  it('accepts valid version 2 meta', () => {
    expect(() => checkTerrainMeta({ version: 2 })).not.toThrow();
  });
});

describe('fitTexture', () => {
  it('shrinks the 4096 × 4868 surface to fit a 2048 limit, keeping its proportion', () => {
    expect(fitTexture(4096, 4868, 2048)).toEqual({ width: 1723, height: 2048 });
  });
  it('leaves textures that already fit, and respects the GPU limit', () => {
    expect(fitTexture(2048, 2434, 8192)).toEqual({ width: 2048, height: 2434 });
    expect(fitTexture(4096, 4868, 4096)).toEqual({ width: 3446, height: 4096 });
    expect(fitTexture(4096, 4096, Infinity)).toEqual({ width: 4096, height: 4096 });
  });
});
