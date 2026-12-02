import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { createAdminRepository } from '../../src/admin/admin.repository.js';
import { createTestPool, describeWithDb, resetDatabase, truncateAll } from './db-helper.js';

describeWithDb('admin repository (database)', () => {
  let pool;
  let repo;
  let layerId;
  let userId;

  beforeAll(async () => {
    pool = createTestPool();
    await resetDatabase(pool);
    repo = createAdminRepository(pool);
  });
  afterAll(async () => {
    await pool?.end();
  });
  beforeEach(async () => {
    await truncateAll(pool);
    ({
      rows: [{ id: layerId }],
    } = await pool.query(
      "INSERT INTO layers (slug, name, color) VALUES ('tourism', 'Turismo', '#1d4ed8') RETURNING id",
    ));
    ({
      rows: [{ id: userId }],
    } = await pool.query(
      "INSERT INTO admin_users (username, password_hash) VALUES ('admin', 'x') RETURNING id",
    ));
  });

  it('allows a single administrator', async () => {
    await expect(
      pool.query("INSERT INTO admin_users (username, password_hash) VALUES ('otro', 'y')"),
    ).rejects.toThrow(/admin_users_single_idx/);
  });

  it('starts with a forced password change, cleared by setPassword', async () => {
    expect((await repo.findUserByUsername('ADMIN')).mustChangePassword).toBe(true);
    const changedAt = await repo.setPassword(userId, 'nuevo');
    const user = await repo.findUserById(userId);
    expect(user).toMatchObject({ passwordHash: 'nuevo', mustChangePassword: false });
    expect(user.passwordChangedAt).toEqual(changedAt);
  });

  it('counts recent failures per username', async () => {
    await repo.recordLoginAttempt({ username: 'admin', ip: '10.0.0.2', succeeded: false });
    await repo.recordLoginAttempt({ username: 'Admin', ip: null, succeeded: false });
    await repo.recordLoginAttempt({ username: 'admin', ip: null, succeeded: true });
    expect(await repo.countFailures('admin', new Date(Date.now() - 60_000))).toBe(2);
  });

  it('creates, edits, deletes and restores a point; deleting frees its tour stop', async () => {
    const id = await repo.createPoint(
      { name: 'Mirador', layerId, lng: -71.8, lat: -37.72, tourStop: 5 },
      userId,
    );
    await repo.updatePoint(id, { name: 'Mirador Sur', lng: -71.81, lat: -37.73 }, userId);
    expect(await repo.findPoint(id)).toMatchObject({
      name: 'Mirador Sur',
      lng: -71.81,
      lat: -37.73,
      tourStop: 5,
      isSecret: false,
    });
    expect(await repo.setPointDeleted(id, true, userId)).toBe(true);
    expect(await repo.setPointDeleted(id, true, userId)).toBe(false);
    expect((await repo.findPoint(id)).tourStop).toBeNull();
    expect(await repo.setPointDeleted(id, false, userId)).toBe(true);
    expect((await repo.findPoint(id)).deletedAt).toBeNull();
  });

  it('keeps a single main image per point', async () => {
    const pointId = await repo.createPoint(
      { name: 'Playa', layerId, lng: -71.8, lat: -37.72 },
      userId,
    );
    const image = (filePath, isMain) => ({
      pointId,
      filePath,
      altText: 'Foto',
      credit: 'Colbún',
      kind: 'photo',
      isMain,
    });
    const first = await repo.addImage(image('a.jpg', true));
    const second = await repo.addImage(image('b.jpg', true));
    let { images } = await repo.findPoint(pointId);
    expect(images.filter((i) => i.isMain).map((i) => i.id)).toEqual([second]);
    await repo.updateImage(first, { isMain: true, credit: 'Parque Angostura' });
    ({ images } = await repo.findPoint(pointId));
    expect(images[0]).toMatchObject({ id: first, isMain: true, credit: 'Parque Angostura' });
    expect(await repo.deleteImage(second)).toBe(pointId);
  });

  it('counts visits per point and per day', async () => {
    const pointId = await repo.createPoint(
      { name: 'Central', layerId, lng: -71.8, lat: -37.72 },
      userId,
    );
    const kiosk = await repo.startSession({ kind: 'kiosk', language: 'es', source: 'kiosk' });
    const phone = await repo.startSession({ kind: 'phone', source: 'qr_panel' });
    /* El mismo teléfono vuelve: mismo dispositivo, otra visita. */
    const again = await repo.startSession({
      deviceId: phone.deviceId,
      kind: 'phone',
      language: 'en',
      source: 'direct',
    });
    expect(again.deviceId).toBe(phone.deviceId);
    await repo.recordEvents(kiosk.sessionId, [
      { type: 'point_open', pointId },
      { type: 'point_open', pointId: 999_999 },
      { type: 'tour_complete' },
      { type: 'button', target: 'Recorrido' },
      { type: 'search_empty', target: 'baños' },
    ]);
    await repo.recordEvents(phone.sessionId, [
      { type: 'point_open', pointId },
      { type: 'button', target: 'Recorrido' },
    ]);
    /* Una visita que no existe no guarda nada. */
    await repo.recordEvents('00000000-0000-4000-8000-000000000000', [
      { type: 'button', target: 'x' },
    ]);

    const now = Date.now();
    const stats = await repo.stats(new Date(now - 86_400_000), new Date(now + 60_000));
    expect(stats.summary).toMatchObject({
      sessions: 3,
      devices: 2,
      phoneSessions: 2,
      withPoint: 2,
      withTour: 1,
    });
    expect(stats.byPoint).toEqual([{ id: pointId, name: 'Central', visits: 2 }]);
    expect(stats.byDay).toEqual([{ day: expect.any(String), sessions: 3, visits: 3, tours: 1 }]);
    expect(stats.buttons).toEqual([{ key: 'Recorrido', count: 2 }]);
    expect(stats.emptySearches).toEqual([{ key: 'baños', count: 1 }]);
    expect(stats.sources).toHaveLength(3);
    expect(stats.hours.reduce((sum, h) => sum + h.sessions, 0)).toBe(3);
  });

  it('saves and resets viewer settings', async () => {
    await repo.saveSettings({ idleTimeoutS: 180, kioskWifi: 'Angostura' });
    await repo.saveSettings({ kioskWifi: null, publicUrl: 'http://biomap.local' });
    expect(await repo.getSettings()).toEqual({
      idleTimeoutS: 180,
      publicUrl: 'http://biomap.local',
    });
  });
});
