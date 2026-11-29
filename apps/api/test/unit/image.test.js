import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { MAX_SIDE, optimizeImage } from '../../src/admin/image.js';
import { hashPassword } from '../../src/admin/password.js';
import { buildTestApp } from './fakes.js';

/* Foto de celular simulada: grande, con orientación EXIF y ubicación GPS. */
const phonePhoto = (width = 4000, height = 3000, orientation = 6) =>
  sharp({ create: { width, height, channels: 3, background: '#3a7d44' } })
    .jpeg({ quality: 95 })
    .withMetadata({
      orientation,
      exif: { IFD3: { GPSLatitudeRef: 'S', GPSLatitude: '37/1 43/1 0/1' } },
    })
    .toBuffer();

describe('optimizeImage (EDT 1.3.8: imágenes optimizadas al subirlas)', () => {
  it('shrinks a large photo to WebP, applies the EXIF rotation and drops the metadata', async () => {
    const input = await phonePhoto();
    const out = await optimizeImage(input, 'photo');
    const meta = await sharp(out.buffer).metadata();
    expect(meta.format).toBe('webp');
    /* Orientación 6 = rotada 90°: la foto queda vertical y su lado mayor en 2560. */
    expect([meta.width, meta.height]).toEqual([1920, MAX_SIDE.photo]);
    expect(meta.exif).toBeUndefined();
    expect(meta.orientation).toBeUndefined();
    expect(out.buffer.length).toBeLessThan(input.length);
  });

  it('keeps panoramas sharper and never enlarges small images', async () => {
    const pano = await optimizeImage(await phonePhoto(10000, 5000, 1), 'panorama');
    expect([pano.width, pano.height]).toEqual([MAX_SIDE.panorama, 4096]);
    const small = await optimizeImage(await phonePhoto(800, 600), 'photo');
    expect(small.height).toBe(800);
  });

  it('rejects data that is not an image', async () => {
    await expect(optimizeImage(Buffer.from('no soy una foto'))).rejects.toThrow();
  });
});

describe('POST /api/admin/points/:id/images', () => {
  const dirs = [];
  afterAll(() => Promise.all(dirs.map((d) => rm(d, { recursive: true, force: true }))));

  it('stores the optimized WebP, not the original upload', async () => {
    const mediaDir = await mkdtemp(path.join(os.tmpdir(), 'biomap-media-'));
    dirs.push(mediaDir);
    const user = {
      id: 1,
      username: 'admin',
      passwordHash: await hashPassword('inicial-angostura-1'),
      isActive: true,
      passwordChangedAt: new Date(),
      mustChangePassword: false,
    };
    const images = [];
    const repo = {
      findUserByUsername: async (name) => (name === 'admin' ? user : null),
      findUserById: async (id) => (id === 1 ? user : null),
      recordLoginAttempt: async () => {},
      countFailures: async () => 0,
      markLogin: async () => {},
      findPoint: async (id) => ({ id, name: 'Mirador' }),
      addImage: async (image) => images.push(image),
    };
    const app = buildTestApp({
      db: { query: async () => ({ rows: [{ id: '1' }] }) },
      mediaDir,
      admin: {
        adminRepository: repo,
        sessionSecret: 's'.repeat(40),
        passwordMaxAgeDays: 90,
        mapBounds: [
          [-72, -38],
          [-71, -37],
        ],
      },
    });
    const agent = request.agent(app);
    await agent
      .post('/api/admin/session')
      .send({ username: 'admin', password: 'inicial-angostura-1' });

    const original = await phonePhoto();
    const res = await agent
      .post('/api/admin/points/3/images?altText=Vista%20del%20embalse&credit=Colb%C3%BAn')
      .set('Content-Type', 'image/jpeg')
      .send(original);

    expect(res.status).toBe(201);
    expect(res.body.url).toMatch(/^\/media\/uploads\/3-.+\.webp$/);
    const [saved] = await readdir(path.join(mediaDir, 'uploads'));
    const stored = await readFile(path.join(mediaDir, 'uploads', saved));
    expect(stored.length).toBeLessThan(original.length);
    expect((await sharp(stored).metadata()).format).toBe('webp');
    expect(images[0].filePath).toBe(`uploads/${saved}`);
  });

  it('answers 415 when the bytes look like a JPG but are not a readable image', async () => {
    const mediaDir = await mkdtemp(path.join(os.tmpdir(), 'biomap-media-'));
    dirs.push(mediaDir);
    const user = {
      id: 1,
      username: 'admin',
      passwordHash: await hashPassword('inicial-angostura-1'),
      isActive: true,
      passwordChangedAt: new Date(),
      mustChangePassword: false,
    };
    const repo = {
      findUserByUsername: async () => user,
      findUserById: async () => user,
      recordLoginAttempt: async () => {},
      countFailures: async () => 0,
      markLogin: async () => {},
      findPoint: async (id) => ({ id }),
      addImage: async () => 1,
    };
    const app = buildTestApp({
      mediaDir,
      admin: {
        adminRepository: repo,
        sessionSecret: 's'.repeat(40),
        passwordMaxAgeDays: 90,
        mapBounds: [
          [-72, -38],
          [-71, -37],
        ],
      },
    });
    const agent = request.agent(app);
    await agent
      .post('/api/admin/session')
      .send({ username: 'admin', password: 'inicial-angostura-1' });
    const broken = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(200)]);
    const res = await agent
      .post('/api/admin/points/3/images?altText=x&credit=y')
      .set('Content-Type', 'image/jpeg')
      .send(broken);
    expect(res.status).toBe(415);
  });
});
