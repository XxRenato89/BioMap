import { describe, expect, it } from 'vitest';
import { curiosityFor, factsFor } from './curiosities.js';

describe('factsFor', () => {
  it('gives the power plant its figures, and not to the Mirador Central', () => {
    expect(factsFor('Central Hidroeléctrica Angostura', 'es')?.length).toBeGreaterThan(0);
    expect(factsFor('Mirador Central Angostura', 'es')).toEqual([]);
    expect(curiosityFor('Mirador Central Angostura', 'es')).toBeFalsy();
  });
});
