import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import i18n from '../i18n/index.js';
import { axeViolations } from '../test/axe.js';
import { clearTestQueryClients, makeWrapper } from '../test/providers.jsx';
import LayerChips, { textOn } from './LayerChips.jsx';
import LoadProgress from './LoadProgress.jsx';
import PlaceSearch from './PlaceSearch.jsx';
import PlaceSheet from './PlaceSheet.jsx';

afterEach(() => {
  clearTestQueryClients();
  return i18n.changeLanguage('es');
});

const HISTORY = { id: 1, slug: 'history', name: 'Historia', color: '#b4440e' };
const feature = (id, name, coordinates = [-71.8, -37.7]) => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates },
  properties: { id, name, layerId: 1 },
});

describe('PlaceSearch', () => {
  it('filters places ignoring accents and picks one', () => {
    const onPick = vi.fn();
    render(
      <PlaceSearch
        features={[feature(1, 'Playa Quilaco'), feature(2, 'Camping Los Notros')]}
        layers={new Map([[1, HISTORY]])}
        onPick={onPick}
        onClose={vi.fn()}
      />,
    );
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'CAMPING' } });
    expect(screen.queryByRole('button', { name: /Playa/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Camping Los Notros/ }));
    expect(onPick).toHaveBeenCalledWith(2);
  });
});

describe('PlaceSheet', () => {
  const loadPoint = async (id) => ({
    id,
    properties: {
      id,
      description: 'Lago artificial sobre el Biobío.',
      images: [
        { kind: 'photo', url: '/media/a.jpg', credit: 'Autora, CC BY 4.0', altText: 'Vista' },
      ],
    },
  });

  it('shows the story, photo credit, tour step and moves to the next stop', async () => {
    const onNext = vi.fn();
    const onClose = vi.fn();
    const { container } = render(
      <PlaceSheet
        feature={feature(7, 'Embalse Angostura')}
        layer={HISTORY}
        step={2}
        total={4}
        visited
        next={feature(8, 'Playa Quilaco')}
        onNext={onNext}
        onClose={onClose}
      />,
      { wrapper: makeWrapper({ api: { loadPoint } }) },
    );
    expect(screen.getByRole('dialog', { name: 'Embalse Angostura' })).toBeTruthy();
    expect(screen.getByText('Parada 2 de 4')).toBeTruthy();
    await screen.findByText('Lago artificial sobre el Biobío.');
    expect(screen.getByText(/Fotografía: Autora, CC BY 4.0/)).toBeTruthy();
    expect(screen.getByText('Visitado')).toBeTruthy();
    /* Cómo llegar: Google Maps con el lugar de destino (lat,lng), en otra pestaña. */
    const directions = screen.getByRole('link', { name: /Cómo llegar/ });
    const [lng, lat] = feature(7, 'x').geometry.coordinates;
    expect(directions.getAttribute('href')).toBe(
      `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`,
    );
    expect(directions.getAttribute('target')).toBe('_blank');
    fireEvent.click(screen.getByRole('button', { name: /Seguir a Playa Quilaco/ }));
    expect(onNext).toHaveBeenCalledWith(8);
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar ficha de Embalse Angostura' }));
    expect(onClose).toHaveBeenCalled();
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe('LayerChips', () => {
  const ECOLOGY = { id: 2, slug: 'ecology', name: 'Ecología', color: '#15803d' };
  it('shows one chip per layer plus «Todo», marks the active one and picks or clears it', async () => {
    const onPick = vi.fn();
    const { container, rerender } = render(
      <LayerChips
        layers={[HISTORY, ECOLOGY]}
        counts={
          new Map([
            [1, 5],
            [2, 3],
          ])
        }
        active={null}
        onPick={onPick}
      />,
    );
    expect(screen.getByRole('button', { name: 'Todo' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: /Ecología, 3 lugares/ }));
    expect(onPick).toHaveBeenLastCalledWith(2);
    rerender(
      <LayerChips
        layers={[HISTORY, ECOLOGY]}
        counts={
          new Map([
            [1, 5],
            [2, 3],
          ])
        }
        active={2}
        onPick={onPick}
      />,
    );
    const chip = screen.getByRole('button', { name: /Ecología, 3 lugares/ });
    expect(chip.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(chip);
    expect(onPick).toHaveBeenLastCalledWith(null);
    expect(await axeViolations(container)).toEqual([]);
  });

  it('writes ink on light layer colors and cream on dark ones (WCAG contrast)', () => {
    expect(textOn('#15803d')).toBe('#f3f9ff');
    expect(textOn('#1d4ed8')).toBe('#f3f9ff');
    expect(textOn('#f2c14e')).toBe('#14334d');
    expect(textOn('#8dc63f')).toBe('#14334d');
  });
});

describe('LoadProgress', () => {
  it('shows a real progress bar while loading and hides it when the 3D is ready', () => {
    const { rerender } = render(<LoadProgress ready={false} />);
    expect(screen.getByRole('progressbar')).toBeTruthy();
    rerender(<LoadProgress ready />);
    expect(screen.queryByRole('progressbar')).toBeNull();
  });
});
