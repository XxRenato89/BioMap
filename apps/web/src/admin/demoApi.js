/**
 * Backend en memoria para el modo demo del panel (cuando se despliega en
 * Vercel sin API real). Carga los datos estáticos de /api/points.json y
 * /api/layers.json y permite probar las 5 pestañas durante la sesión.
 */
let state = null;

async function ensureState() {
  if (state) return state;
  const [pointsRes, layersRes] = await Promise.all([
    fetch('/api/points.json').then((r) => (r.ok ? r.json() : [])).catch(() => []),
    fetch('/api/layers.json').then((r) => (r.ok ? r.json() : [])).catch(() => []),
  ]);
  const points = Array.isArray(pointsRes) ? pointsRes : (pointsRes?.points ?? []);
  const layers = Array.isArray(layersRes) ? layersRes : (layersRes?.layers ?? []);

  state = {
    points: structuredClone(points),
    layers: structuredClone(layers),
    settings: {
      kioskIdleSeconds: 120,
      defaultLayer: layers[0]?.slug ?? 'turismo',
      welcomeMessage: 'Bienvenido a BioMap Angostura',
    },
    audit: [
      {
        id: 1,
        createdAt: new Date().toISOString(),
        username: 'admin',
        action: 'DEMO_SESSION',
        entity: 'session',
        detail: 'Sesión iniciada en modo demo',
      },
    ],
  };
  return state;
}

export async function demoAdminApi(method, path, body) {
  const db = await ensureState();
  const cleanPath = path.split('?')[0];

  if (cleanPath === '/points' && method === 'GET') {
    return db.points;
  }
  if (cleanPath === '/points' && method === 'POST') {
    const id = Math.max(0, ...db.points.map((p) => Number(p.id) || 0)) + 1;
    const created = { id, images: [], active: true, ...body };
    db.points.unshift(created);
    return created;
  }
  const pointMatch = cleanPath.match(/^\/points\/(\d+)$/);
  if (pointMatch) {
    const id = Number(pointMatch[1]);
    const idx = db.points.findIndex((p) => Number(p.id) === id);
    if (idx === -1) return null;
    if (method === 'PATCH') {
      db.points[idx] = { ...db.points[idx], ...body };
      return db.points[idx];
    }
    if (method === 'DELETE') {
      db.points[idx] = { ...db.points[idx], deletedAt: new Date().toISOString(), active: false };
      return db.points[idx];
    }
  }
  const restoreMatch = cleanPath.match(/^\/points\/(\d+)\/restore$/);
  if (restoreMatch && method === 'POST') {
    const id = Number(restoreMatch[1]);
    const idx = db.points.findIndex((p) => Number(p.id) === id);
    if (idx !== -1) {
      db.points[idx] = { ...db.points[idx], deletedAt: null, active: true };
      return db.points[idx];
    }
  }

  if (cleanPath === '/layers' && method === 'GET') {
    return db.layers;
  }
  const layerMatch = cleanPath.match(/^\/layers\/(\d+)$/);
  if (layerMatch && method === 'PATCH') {
    const id = Number(layerMatch[1]);
    const idx = db.layers.findIndex((l) => Number(l.id) === id);
    if (idx !== -1) {
      db.layers[idx] = { ...db.layers[idx], ...body };
      return db.layers[idx];
    }
  }

  if (cleanPath === '/stats' && method === 'GET') {
    return {
      totalViews: 1240,
      uniqueSessions: 412,
      avgDurationSeconds: 95,
      topPoints: db.points.slice(0, 5).map((p, i) => ({
        id: p.id,
        name: p.name,
        views: 180 - i * 25,
      })),
      byLayer: db.layers.map((l, i) => ({
        id: l.id,
        name: l.name,
        views: 300 - i * 40,
      })),
    };
  }

  if (cleanPath === '/settings' && method === 'GET') {
    return db.settings;
  }
  if (cleanPath === '/settings' && method === 'PUT') {
    db.settings = { ...db.settings, ...body };
    return db.settings;
  }

  if (cleanPath === '/audit' && method === 'GET') {
    return db.audit;
  }

  if (cleanPath === '/password' && method === 'PUT') {
    return { username: 'admin', mustChangePassword: false, passwordExpiresAt: '2027-12-31T00:00:00Z', demo: true };
  }

  return null;
}
