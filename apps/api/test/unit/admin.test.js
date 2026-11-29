import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { hashPassword, passwordProblem, verifyPassword } from '../../src/admin/password.js';
import {
  createSessionToken,
  readCookie,
  readSessionToken,
  readSignedId,
  SESSION_IDLE_MS,
  SESSION_TTL_MS,
  signId,
} from '../../src/admin/session.js';
import { buildTestApp } from './fakes.js';

const SECRET = 's'.repeat(40);
const BOUNDS = [
  [-71.855, -37.7672],
  [-71.75374, -37.672],
];

describe('passwords', () => {
  it('hashes with a random salt and verifies only the right password', async () => {
    const a = await hashPassword('clave-segura-123');
    expect(a).not.toBe(await hashPassword('clave-segura-123'));
    expect(await verifyPassword('clave-segura-123', a)).toBe(true);
    expect(await verifyPassword('otra-clave-1234', a)).toBe(false);
    expect(await verifyPassword('x', 'basura')).toBe(false);
  });

  it('rejects short, letter-only, username-based or repeated passwords', () => {
    expect(passwordProblem('corta1')).toMatch(/12/);
    expect(passwordProblem('solamenteletras')).toMatch(/números/);
    expect(passwordProblem('admin-angostura-1', { username: 'admin' })).toMatch(/usuario/);
    expect(passwordProblem('angostura-2026', { current: 'angostura-2026' })).toMatch(/distinta/);
    expect(passwordProblem('embalse-biobio-2026', { username: 'admin' })).toBeNull();
  });
});

describe('session tokens', () => {
  const user = { userId: 1, passwordChangedAt: new Date('2026-11-01T00:00:00Z') };

  it('round-trips, and rejects tampered, foreign or expired tokens', () => {
    const now = Date.UTC(2026, 10, 4);
    const token = createSessionToken(user, SECRET, now);
    expect(readSessionToken(token, SECRET, now)).toEqual({
      userId: 1,
      passwordChangedAt: user.passwordChangedAt.getTime(),
      expiresAt: now + SESSION_TTL_MS,
      lastActive: now,
    });
    expect(readSessionToken(`${token}x`, SECRET, now)).toBeNull();
    expect(readSessionToken(token, 'o'.repeat(40), now)).toBeNull();
    expect(readSessionToken(token, SECRET, now + 9 * 3600 * 1000)).toBeNull();
  });

  it('expires after SESSION_IDLE_MS without use (HU-04), but never past the 8 h cap', () => {
    const now = Date.UTC(2026, 10, 4);
    const token = createSessionToken(user, SECRET, now);
    expect(readSessionToken(token, SECRET, now + SESSION_IDLE_MS - 1)).not.toBeNull();
    expect(readSessionToken(token, SECRET, now + SESSION_IDLE_MS + 1)).toBeNull();
    /* Renovada por uso a las 7 h 50: vale hasta las 8 h, no 30 min más. */
    const later = now + SESSION_TTL_MS - 10 * 60 * 1000;
    const renewed = createSessionToken(user, SECRET, later, now + SESSION_TTL_MS);
    expect(readSessionToken(renewed, SECRET, now + SESSION_TTL_MS + 1)).toBeNull();
  });

  it('signs viewer ids so they cannot be forged', () => {
    const token = signId('7f9c0b6e-0000-4000-8000-000000000001', SECRET);
    expect(readSignedId(token, SECRET)).toBe('7f9c0b6e-0000-4000-8000-000000000001');
    expect(readSignedId(token.replace('0001.', '0002.'), SECRET)).toBeNull();
    expect(readSignedId(token, 'o'.repeat(40))).toBeNull();
    expect(readSignedId(undefined, SECRET)).toBeNull();
  });

  it('reads one cookie from the header', () => {
    expect(readCookie('a=1; biomap_admin=tok%3D; b=2', 'biomap_admin')).toBe('tok=');
    expect(readCookie(undefined, 'biomap_admin')).toBeUndefined();
  });
});

/**
 * Repositorio falso del panel: un administrador en memoria.
 */
function fakeAdminRepository(user) {
  const state = { attempts: [], points: [], audit: [], sessions: [], events: [], settings: {} };
  return {
    state,
    async findUserByUsername(name) {
      return name === user.username ? user : null;
    },
    async findUserById(id) {
      return id === user.id ? user : null;
    },
    async recordLoginAttempt(attempt) {
      state.attempts.push(attempt);
    },
    async countFailures(name) {
      return state.attempts.filter((a) => a.username === name && !a.succeeded).length;
    },
    async markLogin() {},
    async setPassword(_id, hash) {
      user.passwordHash = hash;
      user.passwordChangedAt = new Date();
      user.mustChangePassword = false;
      return user.passwordChangedAt;
    },
    async createPoint(point) {
      state.points.push(point);
      return state.points.length;
    },
    async findPoint(id) {
      return { id, ...state.points[id - 1] };
    },
    async startSession(session) {
      state.sessions.push(session);
      return {
        sessionId: `00000000-0000-4000-8000-00000000000${state.sessions.length}`,
        deviceId: session.deviceId ?? '11111111-0000-4000-8000-000000000001',
      };
    },
    async recordEvents(sessionId, events) {
      state.events.push({ sessionId, events });
    },
    async stats() {
      return {
        summary: {
          sessions: 4,
          devices: 3,
          phoneSessions: 2,
          avgSeconds: 95,
          withPoint: 3,
          withTour: 1,
        },
        byPoint: [{ id: 1, name: '=HYPERLINK("x")', visits: 3 }],
        byDay: [{ day: '2026-11-03', sessions: 4, visits: 3, tours: 1 }],
        sources: [{ key: 'qr_panel', count: 2 }],
        languages: [{ key: 'es', count: 4 }],
        hours: [],
        buttons: [{ key: 'Recorrido', count: 5 }],
        searches: [],
        emptySearches: [{ key: 'baños', count: 2 }],
      };
    },
    async getSettings() {
      return state.settings;
    },
    async saveSettings(changes) {
      for (const [key, value] of Object.entries(changes)) {
        if (value === null) delete state.settings[key];
        else state.settings[key] = value;
      }
    },
  };
}

describe('admin panel routes', () => {
  let hash;
  beforeAll(async () => {
    hash = await hashPassword('inicial-angostura-1');
  });

  function setup({ mustChange = false, now } = {}) {
    const user = {
      id: 1,
      username: 'admin',
      passwordHash: hash,
      isActive: true,
      passwordChangedAt: new Date(),
      mustChangePassword: mustChange,
    };
    const repo = fakeAdminRepository(user);
    const audit = [];
    const db = {
      async query(_sql, params) {
        audit.push(params);
        return { rows: [{ id: '1' }] };
      },
    };
    const app = buildTestApp({
      db,
      admin: {
        adminRepository: repo,
        sessionSecret: SECRET,
        passwordMaxAgeDays: 90,
        mapBounds: BOUNDS,
        ...(now ? { now } : {}),
      },
    });
    return { app, repo, audit, agent: request.agent(app) };
  }

  it('closes the session after 30 min idle, while regular use keeps it open (HU-04)', async () => {
    let clock = Date.now();
    const { agent } = setup({ now: () => clock });
    await login(agent);
    /* Usándolo cada 20 min sigue abierto, aunque ya pasaron 40 desde el ingreso. */
    clock += 20 * 60 * 1000;
    expect((await agent.get('/api/admin/me')).status).toBe(200);
    clock += 20 * 60 * 1000;
    expect((await agent.get('/api/admin/me')).status).toBe(200);
    /* 31 min sin tocarlo: se cerró. */
    clock += 31 * 60 * 1000;
    expect((await agent.get('/api/admin/me')).status).toBe(401);
  });

  const login = (agent, password = 'inicial-angostura-1') =>
    agent.post('/api/admin/session').send({ username: 'admin', password });

  it('needs a session for everything but the login', async () => {
    const { app } = setup();
    expect((await request(app).get('/api/admin/points')).status).toBe(401);
  });

  it('logs in with an HttpOnly, SameSite=Strict cookie, and rejects a wrong password', async () => {
    const { agent } = setup();
    expect((await login(agent, 'mala-clave-0000')).status).toBe(401);
    const res = await login(agent);
    expect(res.status).toBe(200);
    expect(res.headers['set-cookie'][0]).toMatch(/HttpOnly/);
    expect(res.headers['set-cookie'][0]).toMatch(/SameSite=Strict/);
    expect((await agent.get('/api/admin/me')).body.username).toBe('admin');
  });

  it('locks the account after 5 failed attempts, even with the right password', async () => {
    const { agent } = setup();
    for (let i = 0; i < 5; i += 1) await login(agent, `mala-clave-000${i}`);
    expect((await login(agent)).status).toBe(429);
  });

  it('with the initial password, only allows changing it', async () => {
    const { agent } = setup({ mustChange: true });
    await login(agent);
    expect((await agent.get('/api/admin/points')).body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
    const weak = await agent
      .put('/api/admin/password')
      .send({ current: 'inicial-angostura-1', next: 'corta' });
    expect(weak.status).toBe(400);
    const ok = await agent
      .put('/api/admin/password')
      .send({ current: 'inicial-angostura-1', next: 'embalse-biobio-2026' });
    expect(ok.status).toBe(200);
    expect(ok.body.mustChangePassword).toBe(false);
  });

  it('accepts places up to 2 km outside the detailed map (Cervecería Huequecura) but not farther', async () => {
    const { agent } = setup();
    await login(agent);
    /* Ruta Q-685, Fundo Lo Nieve: ~1 km al este del borde viejo de la maqueta (los límites de esta prueba). */
    const brewery = await agent
      .post('/api/admin/points')
      .send({ name: 'Cervecería Huequecura', layerId: 1, lng: -71.741954, lat: -37.681863 });
    expect(brewery.status).toBe(201);
    const far = await agent
      .post('/api/admin/points')
      .send({ name: 'Muy lejos', layerId: 1, lng: -71.69, lat: -37.68 });
    expect(far.status).toBe(400);
  });

  it('validates new points against the map bounds and records them in the audit log', async () => {
    const { agent, repo, audit } = setup();
    await login(agent);
    const outside = await agent
      .post('/api/admin/points')
      .send({ name: 'Lejos', layerId: 1, lng: -70, lat: -37.7 });
    expect(outside.status).toBe(400);
    const res = await agent
      .post('/api/admin/points')
      .send({ name: 'Mirador nuevo', layerId: 1, lng: -71.8, lat: -37.72 });
    expect(res.status).toBe(201);
    expect(repo.state.points).toHaveLength(1);
    expect(audit.at(-1)).toEqual([
      1,
      'create',
      'point',
      1,
      JSON.stringify({ name: 'Mirador nuevo' }),
    ]);
  });

  it('opens anonymous sessions and keeps the device on the next visit', async () => {
    const { app, repo } = setup();
    const first = await request(app)
      .post('/api/sessions')
      .send({ kind: 'phone', language: 'es', source: 'qr_panel' });
    expect(first.status).toBe(201);
    expect(readSignedId(first.body.session, SECRET)).toMatch(/^0{8}-/);
    await request(app)
      .post('/api/sessions')
      .send({ device: first.body.device, kind: 'phone', source: 'direct' });
    /* Un token de dispositivo falso cuenta como dispositivo nuevo. */
    await request(app)
      .post('/api/sessions')
      .send({ device: 'falso.firma', kind: 'kiosk', source: 'kiosk' });
    expect(repo.state.sessions.map((s) => s.deviceId)).toEqual([
      null,
      '11111111-0000-4000-8000-000000000001',
      null,
    ]);
    expect(
      (await request(app).post('/api/sessions').send({ kind: 'robot', source: 'kiosk' })).status,
    ).toBe(400);
  });

  it('records batches of events only for signed sessions', async () => {
    const { app, repo } = setup();
    const { body } = await request(app)
      .post('/api/sessions')
      .send({ kind: 'kiosk', source: 'kiosk' });
    const events = [
      { type: 'point_open', pointId: 3 },
      { type: 'button', target: 'Recorrido' },
    ];
    expect(
      (await request(app).post('/api/events').send({ session: body.session, events })).status,
    ).toBe(204);
    expect(repo.state.events).toEqual([{ sessionId: readSignedId(body.session, SECRET), events }]);
    const send = (payload) => request(app).post('/api/events').send(payload);
    expect((await send({ session: 'x.y', events })).status).toBe(401);
    expect((await send({ session: body.session, events: [{ type: 'hack' }] })).status).toBe(400);
    expect((await send({ session: body.session, events: [] })).status).toBe(400);
    const tooMany = Array.from({ length: 51 }, () => ({ type: 'button', target: 'x' }));
    expect((await send({ session: body.session, events: tooMany })).status).toBe(400);
  });

  it('saves the viewer settings, validates them and serves them publicly', async () => {
    const { app, agent, audit } = setup();
    await login(agent);
    const bad = await agent.put('/api/admin/settings').send({ idleTimeoutS: 5 });
    expect(bad.status).toBe(400);
    expect((await agent.put('/api/admin/settings').send({ hack: 1 })).status).toBe(400);
    const ok = await agent
      .put('/api/admin/settings')
      .send({ idleTimeoutS: 180, publicUrl: 'http://biomap.local' });
    expect(ok.body).toEqual({ idleTimeoutS: 180, publicUrl: 'http://biomap.local' });
    expect(audit.at(-1).slice(1, 4)).toEqual(['update', 'settings', 1]);
    await agent.put('/api/admin/settings').send({ publicUrl: null });
    expect((await request(app).get('/api/settings')).body).toEqual({ idleTimeoutS: 180 });
  });

  it('answers 503 without a database (mock mode)', async () => {
    const res = await request(buildTestApp()).get('/api/admin/me');
    expect(res.status).toBe(503);
  });

  it('exports the stats as an Excel-safe CSV', async () => {
    const { agent } = setup();
    await login(agent);
    const res = await agent.get('/api/admin/stats.csv?from=2026-11-01&to=2026-11-03');
    expect(res.headers['content-disposition']).toMatch(
      /biomap-estadisticas-2026-11-01-a-2026-11-03\.csv/,
    );
    /* Una fórmula en un nombre no se ejecuta al abrir el archivo. */
    expect(res.text).toContain(`"'=HYPERLINK(""x"")";"3"`);
    expect(res.text.charCodeAt(0)).toBe(0xfeff);
    expect(res.text).toContain('"Búsqueda sin resultado";"Veces"\r\n"baños";"2"');
  });
});
