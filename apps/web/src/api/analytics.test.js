import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, resetAnalytics, sourceFromUrl, startSession, track } from './analytics.js';

const json = (status, body) => ({ ok: status < 300, status, json: async () => body });

describe('analytics', () => {
  beforeEach(() => {
    resetAnalytics();
    /* Node 26 tapa el localStorage de jsdom: uno en memoria. */
    const items = new Map();
    vi.stubGlobal('localStorage', {
      getItem: (key) => items.get(key) ?? null,
      setItem: (key, value) => items.set(key, String(value)),
    });
  });

  it('tells which QR code brought the phone', () => {
    expect(sourceFromUrl('?sellos=1,6')).toBe('qr_passport');
    expect(sourceFromUrl('?src=attract')).toBe('qr_attract');
    expect(sourceFromUrl('?point=7')).toBe('qr_point');
    expect(sourceFromUrl('?src=panel')).toBe('qr_panel');
    expect(sourceFromUrl('')).toBe('direct');
  });

  it('keeps the device token and sends queued events in one batch', async () => {
    const fetchImpl = vi.fn(async (path) =>
      path === '/api/sessions' ? json(201, { device: 'dev.sig', session: 's1.sig' }) : json(204),
    );
    track('button', 'Recorrido');
    await startSession({ kind: 'phone', source: 'direct' }, fetchImpl);
    expect(localStorage.getItem('biomap.device')).toBe('dev.sig');
    track('point_open', null, 4);
    await flush(fetchImpl);
    const [path, request] = fetchImpl.mock.calls.at(-1);
    expect(path).toBe('/api/events');
    expect(JSON.parse(request.body)).toEqual({
      session: 's1.sig',
      events: [
        { type: 'button', target: 'Recorrido', pointId: null },
        { type: 'point_open', target: null, pointId: 4 },
      ],
    });
    /* La próxima visita reenvía el dispositivo. */
    await startSession({ kind: 'phone', source: 'direct' }, fetchImpl);
    expect(JSON.parse(fetchImpl.mock.calls.at(-1)[1].body).device).toBe('dev.sig');
  });

  it('opens a new session when the server no longer knows it, and never throws offline', async () => {
    let sessions = 0;
    const fetchImpl = vi.fn(async (path) => {
      if (path === '/api/sessions') return json(201, { device: 'd', session: `s${++sessions}` });
      return json(401);
    });
    await startSession({ kind: 'kiosk', source: 'kiosk' }, fetchImpl);
    track('button', 'x');
    await flush(fetchImpl);
    expect(sessions).toBe(2);
    const offline = () => Promise.reject(new TypeError('offline'));
    await expect(
      startSession({ kind: 'kiosk', source: 'kiosk' }, offline),
    ).resolves.toBeUndefined();
  });
});
