-- Up Migration
/*
 * Analítica de uso, sin datos personales (ni IP ni nombre): cada navegador es
 * un dispositivo anónimo; cada visita, una sesión; cada acción, un evento.
 * Sirve para decidir qué contenido agregar o mejorar.
 */
CREATE TABLE devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('kiosk', 'phone')),
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now()
);

/*
 * Una visita. En el kiosco empieza otra en cada reinicio por inactividad
 * (próximo visitante). source: por dónde entró (código QR de qué pantalla);
 * language: el idioma con que empezó.
 * last_seen_at avanza con cada lote de eventos: da la duración.
 */
CREATE TABLE sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id uuid NOT NULL REFERENCES devices (id),
  source text NOT NULL
    CHECK (source IN ('kiosk', 'direct', 'qr_panel', 'qr_point', 'qr_passport', 'qr_attract')),
  language text CHECK (language ~ '^[a-z]{2}$'),
  started_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX sessions_started_at_idx ON sessions (started_at);

/*
 * Acciones del visitante. target: qué botón, capa o búsqueda (texto corto).
 * Reemplaza a visit_events, cuyas filas se copian sin sesión.
 */
CREATE TABLE events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  session_id uuid REFERENCES sessions (id),
  type text NOT NULL CHECK (type ~ '^[a-z_]{1,32}$'),
  target text CHECK (char_length(target) <= 80),
  point_id integer REFERENCES points_of_interest (id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX events_created_at_idx ON events (created_at);
CREATE INDEX events_session_idx ON events (session_id);

INSERT INTO events (type, point_id, created_at)
  SELECT type, point_id, created_at FROM visit_events ORDER BY id;
DROP TABLE visit_events;

/*
 * Configuración del visor editable desde el panel (tiempos del kiosco, URL
 * del código QR, Wi‑Fi). Lo que no está aquí toma el valor del build.
 */
CREATE TABLE settings (
  key text PRIMARY KEY CHECK (key ~ '^[a-zA-Z]{1,40}$'),
  value jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE audit_log DROP CONSTRAINT audit_log_entity_check;
ALTER TABLE audit_log
  ADD CONSTRAINT audit_log_entity_check CHECK (entity IN ('point', 'image', 'layer', 'settings'));

-- Down Migration
ALTER TABLE audit_log DROP CONSTRAINT audit_log_entity_check;
DELETE FROM audit_log WHERE entity = 'settings';
ALTER TABLE audit_log
  ADD CONSTRAINT audit_log_entity_check CHECK (entity IN ('point', 'image', 'layer'));

CREATE TABLE visit_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  point_id integer REFERENCES points_of_interest (id),
  type text NOT NULL CHECK (type IN ('point_open', 'tour_complete')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX visit_events_created_at_idx ON visit_events (created_at);
INSERT INTO visit_events (point_id, type, created_at)
  SELECT point_id, type, created_at FROM events WHERE type IN ('point_open', 'tour_complete');

DROP TABLE IF EXISTS settings, events, sessions, devices;
