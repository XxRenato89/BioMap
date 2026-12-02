import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import MapPicker, {
  clampView,
  metersBetween,
  NEAR_M,
  toFraction,
  toLngLat,
  zoomAround,
} from './MapPicker.jsx';

/* jsdom no tiene PointerEvent: sin esto los eventos llegan sin clientX. */
if (!window.PointerEvent) {
  window.PointerEvent = class PointerEvent extends MouseEvent {
    constructor(type, init = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 1;
    }
  };
}

const LAYERS = [
  { id: 1, name: 'Historia', color: '#b45309' },
  { id: 2, name: 'Turismo', color: '#1d4ed8' },
];
const POINTS = [
  { id: 1, name: 'Central Angostura', layerId: 1, lng: -71.81, lat: -37.72, images: [] },
  { id: 2, name: 'Playa Quilaco', layerId: 2, lng: -71.79, lat: -37.7, images: [] },
];

describe('MapPicker math', () => {
  it('converts coordinates to the photo and back', () => {
    const f = toFraction(-71.81, -37.72);
    const back = toLngLat(f.x, f.y);
    expect(back.lng).toBeCloseTo(-71.81, 9);
    expect(back.lat).toBeCloseTo(-37.72, 9);
  });

  it('keeps clicks outside the photo inside the map bounds', () => {
    const corner = toLngLat(-0.5, 1.7);
    expect(toFraction(corner.lng, corner.lat)).toEqual({ x: 0, y: 1 });
  });

  it('zooms around the cursor and never shows space beside the photo', () => {
    const view = zoomAround({ zoom: 1, x: 0, y: 0 }, 2, { x: 0.25, y: 0.25 });
    expect(view.zoom).toBe(2);
    /* El punto de la foto bajo el cursor (0.25) sigue bajo el cursor. */
    expect((0.25 - view.x) / view.zoom).toBeCloseTo(0.25);
    expect(zoomAround(view, 0.1, { x: 0.5, y: 0.5 })).toEqual({ zoom: 1, x: 0, y: 0 });
    expect(clampView({ zoom: 2, x: 0.4, y: -5 })).toEqual({ zoom: 2, x: 0, y: -1 });
  });

  it('measures distances in meters', () => {
    /* 0,001° de latitud son ~111 m. */
    expect(metersBetween({ lng: -71.8, lat: -37.7 }, { lng: -71.8, lat: -37.701 })).toBeCloseTo(
      111.2,
      0,
    );
  });
});

describe('MapPicker', () => {
  const setup = (value = { lng: '', lat: '' }, selectedId = null) => {
    const onPick = vi.fn();
    const onSelect = vi.fn();
    render(
      <MapPicker
        points={POINTS}
        layers={LAYERS}
        selectedId={selectedId}
        value={value}
        onPick={onPick}
        onSelect={onSelect}
      />,
    );
    return { onPick, onSelect };
  };

  it('finds a place by name ignoring accents and selects it', () => {
    const { onSelect } = setup();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'quilacó' } });
    fireEvent.click(screen.getByRole('button', { name: 'Playa Quilaco' }));
    expect(onSelect).toHaveBeenCalledWith(POINTS[1]);
  });

  it('hides a layer from the map with its chip', () => {
    setup();
    expect(screen.getByRole('button', { name: 'Editar Central Angostura' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Historia/ }));
    expect(screen.queryByRole('button', { name: 'Editar Central Angostura' })).toBeNull();
  });

  it('places the point with a click on the map', () => {
    const { onPick } = setup();
    const map = screen.getByRole('application');
    map.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 200 });
    fireEvent.pointerDown(map, { pointerId: 1, button: 0, clientX: 100, clientY: 50 });
    fireEvent.pointerUp(map, { pointerId: 1, button: 0, clientX: 100, clientY: 50 });
    const [lng, lat] = onPick.mock.calls[0];
    expect(toFraction(lng, lat).x).toBeCloseTo(0.5);
    expect(toFraction(lng, lat).y).toBeCloseTo(0.25);
  });

  it(`warns when the place is closer than ${NEAR_M} m to another one`, () => {
    setup({ lng: '-71.8101', lat: '-37.7201' });
    expect(screen.getByText(/Central Angostura/, { selector: 'p' })).toBeTruthy();
  });
});
