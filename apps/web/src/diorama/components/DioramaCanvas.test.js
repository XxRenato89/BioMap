import { describe, expect, it } from 'vitest';
import { FAST_FPS, qualityStep, SLOW_FPS } from './DioramaCanvas.jsx';

describe('qualityStep (nivel adaptativo medido con la cámara en movimiento)', () => {
  it('does nothing without measurements', () => {
    expect(qualityStep([], false)).toBe(0);
  });
  it('steps down as soon as a window is slow', () => {
    expect(qualityStep([60, 60, SLOW_FPS - 1], false)).toBe(-1);
  });
  it('steps up only after three comfortable windows', () => {
    expect(qualityStep([FAST_FPS, FAST_FPS], false)).toBe(0);
    expect(qualityStep([40, FAST_FPS, FAST_FPS, FAST_FPS], false)).toBe(1);
    expect(qualityStep([FAST_FPS, 50, FAST_FPS], false)).toBe(0);
  });
  it('never climbs back after lowering in the same session (no up-down cycles)', () => {
    expect(qualityStep([60, 60, 60], true)).toBe(0);
  });
});
