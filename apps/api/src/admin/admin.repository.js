/**
 * Acceso SQL del panel de administración: el administrador, sus intentos de
 * ingreso, la edición de puntos, capas e imágenes, las visitas y el historial.
 *
 * @param {{ query: Function, connect?: Function }} db Pool de pg.
 */
export function createAdminRepository(db) {
  /* Varias escrituras que deben quedar todas o ninguna. */
  async function inTransaction(work) {
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  const toUser = (row) =>
    row && {
      id: row.id,
      username: row.username,
      passwordHash: row.password_hash,
      isActive: row.is_active,
      passwordChangedAt: row.password_changed_at,
      mustChangePassword: row.must_change_password,
      lastLoginAt: row.last_login_at,
    };

  const USER_COLUMNS = `id, username, password_hash, is_active, password_changed_at,
    must_change_password, last_login_at`;

  const POINT_SQL = `
    SELECT p.id, p.name, p.description, p.layer_id, p.tour_stop, p.is_secret,
           p.model_kind, p.icon,
           p.deleted_at, p.updated_at, ST_X(p.location) AS lng, ST_Y(p.location) AS lat,
           COALESCE(
             (SELECT json_agg(json_build_object(
                       'id', i.id, 'filePath', i.file_path, 'altText', i.alt_text,
                       'credit', i.credit, 'isMain', i.is_main, 'kind', i.kind,
                       'sortOrder', i.sort_order)
                     ORDER BY i.is_main DESC, i.sort_order, i.id)
                FROM images i WHERE i.point_id = p.id),
             '[]'::json) AS images
      FROM points_of_interest p`;

  const toPoint = (row) =>
    row && {
      id: row.id,
      name: row.name,
      description: row.description,
      layerId: row.layer_id,
      tourStop: row.tour_stop,
      isSecret: row.is_secret,
      modelKind: row.model_kind,
      icon: row.icon,
      lng: row.lng,
      lat: row.lat,
      deletedAt: row.deleted_at,
      updatedAt: row.updated_at,
      images: row.images,
    };

  return {
    async findUserByUsername(username) {
      const { rows } = await db.query(
        `SELECT ${USER_COLUMNS} FROM admin_users WHERE username = $1`,
        [username],
      );
      return toUser(rows[0]) ?? null;
    },

    async findUserById(id) {
      const { rows } = await db.query(`SELECT ${USER_COLUMNS} FROM admin_users WHERE id = $1`, [
        id,
      ]);
      return toUser(rows[0]) ?? null;
    },

    async recordLoginAttempt({ username, ip, succeeded }) {
      await db.query('INSERT INTO login_attempts (username, ip, succeeded) VALUES ($1, $2, $3)', [
        username,
        ip ?? null,
        succeeded,
      ]);
    },

    /** Intentos fallidos de ese usuario desde `since`. */
    async countFailures(username, since) {
      const { rows } = await db.query(
        `SELECT count(*)::int AS n FROM login_attempts
          WHERE lower(username) = lower($1) AND NOT succeeded AND attempted_at >= $2`,
        [username, since],
      );
      return rows[0].n;
    },

    async markLogin(id) {
      await db.query('UPDATE admin_users SET last_login_at = now() WHERE id = $1', [id]);
    },

    /** Guarda la contraseña nueva; devuelve la fecha del cambio. */
    async setPassword(id, passwordHash, { mustChange = false } = {}) {
      const { rows } = await db.query(
        `UPDATE admin_users
            SET password_hash = $2, password_changed_at = now(), must_change_password = $3
          WHERE id = $1
          RETURNING password_changed_at`,
        [id, passwordHash, mustChange],
      );
      return rows[0]?.password_changed_at ?? null;
    },

    /** Todos los puntos, también los eliminados, con sus imágenes. */
    async listPoints() {
      const { rows } = await db.query(`${POINT_SQL} ORDER BY p.deleted_at NULLS FIRST, p.name`);
      return rows.map(toPoint);
    },

    async findPoint(id) {
      const { rows } = await db.query(`${POINT_SQL} WHERE p.id = $1`, [id]);
      return toPoint(rows[0]) ?? null;
    },

    async createPoint(point, userId) {
      const { rows } = await db.query(
        `INSERT INTO points_of_interest
           (layer_id, name, description, location, tour_stop, is_secret, created_by, updated_by,
            model_kind, icon)
         VALUES ($1, $2, $3, ST_SetSRID(ST_MakePoint($4, $5), 4326), $6, $7, $8, $8, $9, $10)
         RETURNING id`,
        [
          point.layerId,
          point.name,
          point.description ?? '',
          point.lng,
          point.lat,
          point.tourStop ?? null,
          point.isSecret ?? false,
          userId,
          point.modelKind ?? null,
          point.icon ?? null,
        ],
      );
      return rows[0].id;
    },

    /** Cambia solo los campos enviados; false si el punto no existe. */
    async updatePoint(id, changes, userId) {
      const columns = {
        name: 'name',
        description: 'description',
        layerId: 'layer_id',
        tourStop: 'tour_stop',
        isSecret: 'is_secret',
        modelKind: 'model_kind',
        icon: 'icon',
      };
      const sets = [];
      const values = [id, userId];
      for (const [key, column] of Object.entries(columns)) {
        if (changes[key] === undefined) continue;
        values.push(changes[key]);
        sets.push(`${column} = $${values.length}`);
      }
      if (changes.lng !== undefined && changes.lat !== undefined) {
        values.push(changes.lng, changes.lat);
        sets.push(
          `location = ST_SetSRID(ST_MakePoint($${values.length - 1}, $${values.length}), 4326)`,
        );
      }
      const { rowCount } = await db.query(
        `UPDATE points_of_interest SET ${[...sets, 'updated_by = $2'].join(', ')} WHERE id = $1`,
        values,
      );
      return rowCount > 0;
    },

    /** Eliminación lógica (o su reversión). Libera su parada del recorrido. */
    async setPointDeleted(id, deleted, userId) {
      const { rowCount } = await db.query(
        `UPDATE points_of_interest
            SET deleted_at = CASE WHEN $2 THEN now() ELSE NULL END,
                tour_stop = CASE WHEN $2 THEN NULL ELSE tour_stop END,
                updated_by = $3
          WHERE id = $1 AND (deleted_at IS NULL) = $2`,
        [id, deleted, userId],
      );
      return rowCount > 0;
    },

    async listLayers() {
      const { rows } = await db.query(
        `SELECT id, slug, name, color, icon, sort_order, is_active
           FROM layers ORDER BY sort_order, id`,
      );
      return rows.map((row) => ({
        id: row.id,
        slug: row.slug,
        name: row.name,
        color: row.color,
        icon: row.icon,
        sortOrder: row.sort_order,
        isActive: row.is_active,
      }));
    },

    async updateLayer(id, changes) {
      const columns = {
        name: 'name',
        color: 'color',
        sortOrder: 'sort_order',
        isActive: 'is_active',
      };
      const sets = [];
      const values = [id];
      for (const [key, column] of Object.entries(columns)) {
        if (changes[key] === undefined) continue;
        values.push(changes[key]);
        sets.push(`${column} = $${values.length}`);
      }
      if (sets.length === 0) return true;
      const { rowCount } = await db.query(
        `UPDATE layers SET ${sets.join(', ')} WHERE id = $1`,
        values,
      );
      return rowCount > 0;
    },

    /** Agrega una imagen; si es la principal, la anterior deja de serlo. */
    addImage(image) {
      return inTransaction(async (client) => {
        if (image.isMain) {
          await client.query('UPDATE images SET is_main = false WHERE point_id = $1', [
            image.pointId,
          ]);
        }
        const { rows } = await client.query(
          `INSERT INTO images (point_id, file_path, alt_text, credit, is_main, kind, sort_order)
           VALUES ($1, $2, $3, $4, $5, $6,
                   (SELECT COALESCE(max(sort_order), 0) + 1 FROM images WHERE point_id = $1))
           RETURNING id`,
          [image.pointId, image.filePath, image.altText, image.credit, image.isMain, image.kind],
        );
        return rows[0].id;
      });
    },

    /** Cambia textos u orden de una imagen, o la vuelve principal. */
    updateImage(id, changes) {
      return inTransaction(async (client) => {
        const { rows } = await client.query('SELECT point_id FROM images WHERE id = $1', [id]);
        if (rows.length === 0) return false;
        if (changes.isMain) {
          await client.query('UPDATE images SET is_main = false WHERE point_id = $1', [
            rows[0].point_id,
          ]);
        }
        const columns = {
          altText: 'alt_text',
          credit: 'credit',
          sortOrder: 'sort_order',
          isMain: 'is_main',
        };
        const sets = [];
        const values = [id];
        for (const [key, column] of Object.entries(columns)) {
          if (changes[key] === undefined) continue;
          values.push(changes[key]);
          sets.push(`${column} = $${values.length}`);
        }
        if (sets.length > 0) {
          await client.query(`UPDATE images SET ${sets.join(', ')} WHERE id = $1`, values);
        }
        return true;
      });
    },

    /** Quita la imagen del punto (el archivo queda en disco); devuelve su punto. */
    async deleteImage(id) {
      const { rows } = await db.query('DELETE FROM images WHERE id = $1 RETURNING point_id', [id]);
      return rows[0]?.point_id ?? null;
    },

    /**
     * Abre una visita. Un dispositivo nuevo (deviceId null) recibe su id;
     * uno conocido actualiza su última vez visto.
     *
     * @returns {Promise<{ sessionId: string, deviceId: string }>}
     */
    async startSession({ deviceId = null, kind, language = null, source }) {
      const { rows } = await db.query(
        `WITH d AS (
           INSERT INTO devices (id, kind) VALUES (COALESCE($1::uuid, gen_random_uuid()), $2)
           ON CONFLICT (id) DO UPDATE SET last_seen_at = now(), kind = EXCLUDED.kind
           RETURNING id)
         INSERT INTO sessions (device_id, source, language) SELECT id, $4, $3 FROM d
         RETURNING id AS session_id, device_id`,
        [deviceId, kind, language, source],
      );
      return { sessionId: rows[0].session_id, deviceId: rows[0].device_id };
    },

    /**
     * Guarda un lote de eventos de una visita y alarga su duración. Un lugar
     * que no existe o fue eliminado queda como null; una sesión desconocida
     * no guarda nada.
     *
     * @param {string} sessionId
     * @param {{ type: string, target?: string | null, pointId?: number | null }[]} events
     */
    async recordEvents(sessionId, events) {
      await db.query(
        `WITH s AS (UPDATE sessions SET last_seen_at = now() WHERE id = $1 RETURNING id)
         INSERT INTO events (session_id, type, target, point_id)
         SELECT s.id, e.type, e.target, p.id
           FROM s
          CROSS JOIN jsonb_to_recordset($2::jsonb) AS e(type text, target text, "pointId" int)
           LEFT JOIN points_of_interest p ON p.id = e."pointId" AND p.deleted_at IS NULL`,
        [sessionId, JSON.stringify(events)],
      );
    },

    /**
     * Métricas entre `from` (incluido) y `to` (excluido): resumen y embudo de
     * visitas, lugares, días, origen, idioma, horario y lo más usado.
     */
    async stats(from, to) {
      const range = [from, to];
      const local = (column) => `${column} AT TIME ZONE 'America/Santiago'`;
      const [summary, byPoint, byDay, sources, languages, hours, targets] = await Promise.all([
        db.query(
          `SELECT count(*)::int AS sessions,
                  count(DISTINCT s.device_id)::int AS devices,
                  count(*) FILTER (WHERE d.kind = 'phone')::int AS "phoneSessions",
                  COALESCE(round(avg(extract(epoch FROM s.last_seen_at - s.started_at))), 0)::int
                    AS "avgSeconds",
                  count(*) FILTER (WHERE EXISTS (SELECT 1 FROM events e
                    WHERE e.session_id = s.id AND e.type = 'point_open'))::int AS "withPoint",
                  count(*) FILTER (WHERE EXISTS (SELECT 1 FROM events e
                    WHERE e.session_id = s.id AND e.type = 'tour_complete'))::int AS "withTour"
             FROM sessions s JOIN devices d ON d.id = s.device_id
            WHERE s.started_at >= $1 AND s.started_at < $2`,
          range,
        ),
        db.query(
          `SELECT p.id, p.name, count(e.id)::int AS visits
             FROM points_of_interest p
             LEFT JOIN events e
               ON e.point_id = p.id AND e.type = 'point_open'
              AND e.created_at >= $1 AND e.created_at < $2
            WHERE p.deleted_at IS NULL
            GROUP BY p.id, p.name
            ORDER BY visits DESC, p.name`,
          range,
        ),
        db.query(
          `SELECT to_char(date_trunc('day', ${local('at')}), 'YYYY-MM-DD') AS day,
                  sum(s)::int AS sessions, sum(v)::int AS visits, sum(t)::int AS tours
             FROM (SELECT started_at AS at, 1 AS s, 0 AS v, 0 AS t
                     FROM sessions WHERE started_at >= $1 AND started_at < $2
                   UNION ALL
                   SELECT created_at, 0, (type = 'point_open')::int, (type = 'tour_complete')::int
                     FROM events
                    WHERE created_at >= $1 AND created_at < $2
                      AND type IN ('point_open', 'tour_complete')) x
            GROUP BY 1 ORDER BY 1`,
          range,
        ),
        db.query(
          `SELECT source AS key, count(*)::int AS count FROM sessions
            WHERE started_at >= $1 AND started_at < $2 GROUP BY 1 ORDER BY 2 DESC`,
          range,
        ),
        db.query(
          `SELECT COALESCE(language, '?') AS key, count(*)::int AS count FROM sessions
            WHERE started_at >= $1 AND started_at < $2 GROUP BY 1 ORDER BY 2 DESC`,
          range,
        ),
        db.query(
          `SELECT extract(isodow FROM ${local('started_at')})::int AS dow,
                  extract(hour FROM ${local('started_at')})::int AS hour,
                  count(*)::int AS sessions
             FROM sessions WHERE started_at >= $1 AND started_at < $2 GROUP BY 1, 2`,
          range,
        ),
        db.query(
          `SELECT type, target AS key, count(*)::int AS count FROM events
            WHERE created_at >= $1 AND created_at < $2 AND target IS NOT NULL
              AND type IN ('button', 'search', 'search_empty')
            GROUP BY 1, 2 ORDER BY 3 DESC, 2`,
          range,
        ),
      ]);
      /* Los 15 más usados de cada tipo. */
      const top = {};
      for (const { type, key, count } of targets.rows) {
        top[type] ??= [];
        if (top[type].length < 15) top[type].push({ key, count });
      }
      return {
        summary: summary.rows[0],
        byPoint: byPoint.rows,
        byDay: byDay.rows,
        sources: sources.rows,
        languages: languages.rows,
        hours: hours.rows,
        buttons: top.button ?? [],
        searches: top.search ?? [],
        emptySearches: top.search_empty ?? [],
      };
    },

    /** Configuración guardada del visor, como objeto { clave: valor }. */
    async getSettings() {
      const { rows } = await db.query('SELECT key, value FROM settings');
      return Object.fromEntries(rows.map((row) => [row.key, row.value]));
    },

    /** Guarda claves de la configuración; una clave en null vuelve al valor del build. */
    async saveSettings(changes) {
      await inTransaction(async (client) => {
        for (const [key, value] of Object.entries(changes)) {
          if (value === null) await client.query('DELETE FROM settings WHERE key = $1', [key]);
          else
            await client.query(
              `INSERT INTO settings (key, value) VALUES ($1, $2)
               ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
              [key, JSON.stringify(value)],
            );
        }
      });
    },

    async listAudit(limit = 100) {
      const { rows } = await db.query(
        `SELECT a.id, a.action, a.entity, a.entity_id, a.details, a.created_at, u.username
           FROM audit_log a LEFT JOIN admin_users u ON u.id = a.user_id
          ORDER BY a.created_at DESC, a.id DESC
          LIMIT $1`,
        [limit],
      );
      return rows.map((row) => ({
        id: row.id,
        action: row.action,
        entity: row.entity,
        entityId: row.entity_id,
        details: row.details,
        createdAt: row.created_at,
        username: row.username,
      }));
    },
  };
}
