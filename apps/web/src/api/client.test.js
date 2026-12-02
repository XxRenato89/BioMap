import { describe, expect, it, vi } from 'vitest';
import { fetchLayers, fetchPoint, fetchPoints, loadSettings } from './client.js';

/**
 * fetch falso que responde con el estado y el cuerpo indicados.
 */
function fakeFetch(status, body, contentType = 'application/json') {
  return vi.fn(async () => ({
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers({ 'content-type': contentType }),
    json: async () => body,
  }));
}

describe('api client', () => {
  it('fetchLayers requests /api/layers with revalidation and returns the JSON', async () => {
    const fetchImpl = fakeFetch(200, [{ id: 1 }]);
    expect(await fetchLayers(fetchImpl)).toEqual([{ id: 1 }]);
    expect(fetchImpl).toHaveBeenCalledWith('/api/layers', {
      cache: 'no-cache',
      headers: { Accept: 'application/json' },
    });
  });

  it('fetchPoints requests /api/points', async () => {
    const fetchImpl = fakeFetch(200, { type: 'FeatureCollection', features: [] });
    expect(await fetchPoints(fetchImpl)).toEqual({ type: 'FeatureCollection', features: [] });
    expect(fetchImpl.mock.calls[0][0]).toBe('/api/points');
  });

  it('fetchPoint requests the point detail', async () => {
    const fetchImpl = fakeFetch(200, { id: 7 });
    expect(await fetchPoint(7, fetchImpl)).toEqual({ id: 7 });
    expect(fetchImpl.mock.calls[0][0]).toBe('/api/points/7');
  });

  it('throws on a non-2xx response', async () => {
    await expect(fetchLayers(fakeFetch(503, {}))).rejects.toThrow(
      'GET /api/layers failed with 503',
    );
  });

  it('a deleted point (404) is an error, never the old bundled copy', async () => {
    await expect(fetchPoint(1, fakeFetch(404, {}))).rejects.toThrow('failed with 404');
  });

  it('a proxy error with the API down (5xx without JSON) uses the bundled data', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const points = await fetchPoints(fakeFetch(500, null, 'text/plain'));
    expect(points.features.length).toBeGreaterThan(0);
  });

  it('with no network it falls back to the bundled data', async () => {
    const offline = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const points = await fetchPoints(offline);
    expect(points.type).toBe('FeatureCollection');
    expect(points.features.length).toBeGreaterThan(0);
  });

  it('loadSettings applies the panel settings and keeps the build values without an API', async () => {
    const target = { idleTimeoutMs: 120_000, publicUrl: '', kioskWifi: 'BioMap' };
    await loadSettings(
      target,
      fakeFetch(200, { idleTimeoutS: 180, publicUrl: 'http://biomap.local' }),
    );
    expect(target).toEqual({
      idleTimeoutMs: 180_000,
      publicUrl: 'http://biomap.local',
      kioskWifi: 'BioMap',
    });
    await expect(
      loadSettings(target, () => Promise.reject(new TypeError())),
    ).resolves.toBeUndefined();
    expect(target.idleTimeoutMs).toBe(180_000);
  });
});
