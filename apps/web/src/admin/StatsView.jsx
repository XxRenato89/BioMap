import { useCallback, useEffect, useState } from 'react';
import { adminApi } from './api.js';
import { Field, Notice, inputClass } from './ui.jsx';

/* Fecha local AAAA-MM-DD (la de Chile en el kiosco, no la UTC). */
const day = (date) => date.toLocaleDateString('sv-SE');

const SOURCES = {
  kiosk: 'Pantalla del kiosco',
  direct: 'Enlace directo',
  qr_panel: 'QR "Llévalo en tu celular"',
  qr_point: 'QR de un lugar',
  qr_passport: 'QR del pasaporte',
  qr_attract: 'QR del modo atracción',
};
const LANGUAGES = { es: 'Español', en: 'Inglés', '?': 'Sin dato' };
const DAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

const percent = (part, whole) => (whole ? Math.round((part / whole) * 100) : 0);
const duration = (seconds) =>
  seconds >= 60 ? `${Math.floor(seconds / 60)} min ${seconds % 60} s` : `${seconds} s`;

function Card({ title, hint, children, className = '' }) {
  return (
    <section className={`flex flex-col gap-3 rounded-xl bg-white p-4 ${className}`}>
      <div>
        <h3 className="m-0 text-base font-extrabold text-forest">{title}</h3>
        {hint && <p className="m-0 text-sm text-muted">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

function Kpi({ label, value, detail }) {
  return (
    <div className="rounded-xl bg-white p-4">
      <p className="m-0 text-sm text-muted">{label}</p>
      <p className="m-0 font-display text-3xl font-extrabold text-forest">{value}</p>
      {detail && <p className="m-0 text-sm text-muted">{detail}</p>}
    </div>
  );
}

/**
 * Ranking como barras horizontales: el nombre y el número van en texto, la
 * barra solo muestra la proporción.
 */
function Ranking({ rows, label = (key) => key, empty = 'Sin datos en el período' }) {
  if (!rows?.length) return <p className="m-0 text-sm text-muted">{empty}</p>;
  const max = Math.max(1, ...rows.map((row) => row.count));
  return (
    <table className="w-full border-collapse text-left text-sm">
      <tbody>
        {rows.map((row) => (
          <tr key={row.key} className="border-t border-forest/10 first:border-t-0">
            <td className="w-1/2 py-1.5 pr-3">{label(row.key)}</td>
            <td className="py-1.5">
              <div className="flex items-center gap-2" title={`${label(row.key)}: ${row.count}`}>
                <div
                  className="h-3 rounded-r bg-forest-light"
                  style={{ width: `${(row.count / max) * 100}%`, minWidth: row.count ? 4 : 0 }}
                />
                <span className="font-bold">{row.count}</span>
              </div>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Visitas por día: una barra por cada día del período (0 si no hubo), con el detalle al pasar el puntero. */
function DailyBars({ rows: data, from, to }) {
  if (!data?.length) return <p className="m-0 text-sm text-muted">Sin visitas en el período</p>;
  const byDay = new Map(data.map((row) => [row.day, row]));
  const rows = [];
  for (
    let d = new Date(`${from}T12:00:00Z`);
    d <= new Date(`${to}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 1)
  ) {
    const key = d.toISOString().slice(0, 10);
    rows.push(byDay.get(key) ?? { day: key, sessions: 0, visits: 0, tours: 0 });
  }
  const max = Math.max(1, ...rows.map((row) => row.sessions));
  return (
    <div>
      <div className="flex h-40 items-end gap-0.5 border-b border-forest/20" role="list">
        {rows.map((row) => (
          <div
            key={row.day}
            role="listitem"
            className="group relative flex h-full flex-1 items-end"
            aria-label={`${row.day}: ${row.sessions} visitas, ${row.visits} lugares abiertos, ${row.tours} recorridos`}
          >
            <div
              className="w-full rounded-t bg-forest-light group-hover:bg-forest"
              style={{ height: `${(row.sessions / max) * 100}%`, minHeight: row.sessions ? 2 : 0 }}
            />
            <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded bg-ink px-2 py-1 text-xs text-white group-hover:block">
              {row.day} · {row.sessions} visitas · {row.visits} lugares · {row.tours} recorridos
            </span>
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-xs text-muted">
        <span>{rows[0].day}</span>
        <span>máx. {max} visitas/día</span>
        <span>{rows.at(-1).day}</span>
      </div>
    </div>
  );
}

/** Horario: día de la semana × hora, más oscuro = más visitas. */
function Heatmap({ rows }) {
  const counts = new Map(rows?.map((row) => [`${row.dow}-${row.hour}`, row.sessions]));
  const max = Math.max(1, ...(rows?.map((row) => row.sessions) ?? []));
  /* Horario de atención probable; se amplía si hubo visitas fuera de él. */
  const hours = rows?.map((row) => row.hour) ?? [];
  const from = Math.min(8, ...hours);
  const to = Math.max(20, ...hours);
  const range = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  return (
    <div className="overflow-x-auto">
      <table className="border-separate border-spacing-0.5 text-xs">
        <thead>
          <tr>
            <th />
            {range.map((hour) => (
              <th key={hour} className="font-normal text-muted">
                {hour}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {DAYS.map((name, index) => (
            <tr key={name}>
              <th className="pr-1 text-right font-normal text-muted">{name}</th>
              {range.map((hour) => {
                const count = counts.get(`${index + 1}-${hour}`) ?? 0;
                return (
                  <td
                    key={hour}
                    title={`${name} ${hour}:00 · ${count} visitas`}
                    className="h-6 w-6 rounded bg-forest/5"
                    style={
                      count
                        ? {
                            backgroundColor: `color-mix(in srgb, var(--color-forest-light) ${Math.round(15 + 85 * (count / max))}%, transparent)`,
                          }
                        : undefined
                    }
                  >
                    <span className="sr-only">{count}</span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Métricas de uso en un período: visitas, dispositivos, embudo, lugares,
 * botones, búsquedas sin resultado, origen y horario. Descarga en CSV (Excel).
 */
export default function StatsView({ onAuthError }) {
  const today = new Date();
  const [from, setFrom] = useState(day(new Date(today.getTime() - 29 * 86_400_000)));
  const [to, setTo] = useState(day(today));
  const [stats, setStats] = useState(null);
  const [error, setError] = useState(null);

  const query = new URLSearchParams({ from, to }).toString();

  const load = useCallback(async () => {
    setError(null);
    try {
      setStats(await adminApi('GET', `/stats?${query}`));
    } catch (err) {
      onAuthError(err);
      setError(err.message);
    }
  }, [query, onAuthError]);

  useEffect(() => {
    load();
  }, [load]);

  const s = stats?.summary;
  const opened = stats?.byPoint.reduce((sum, row) => sum + row.visits, 0) ?? 0;
  const places = stats?.byPoint.map((row) => ({ key: row.name, count: row.visits }));

  return (
    <section className="flex max-w-6xl flex-col gap-4">
      <div className="flex flex-wrap items-end gap-4">
        <h2 className="m-0 mr-auto text-lg font-extrabold text-forest">Métricas de uso</h2>
        <Field label="Desde">
          <input
            className={inputClass}
            type="date"
            value={from}
            max={to}
            onChange={(e) => setFrom(e.target.value)}
          />
        </Field>
        <Field label="Hasta">
          <input
            className={inputClass}
            type="date"
            value={to}
            min={from}
            onChange={(e) => setTo(e.target.value)}
          />
        </Field>
        <a
          href={`/api/admin/stats.csv?${query}`}
          className="rounded-lg bg-forest px-4 py-2 font-bold text-cream no-underline hover:bg-forest-dark"
          download
        >
          Descargar CSV
        </a>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      {s && (
        <>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
            <Kpi label="Visitas" value={s.sessions} />
            <Kpi label="Dispositivos distintos" value={s.devices} />
            <Kpi label="Duración media" value={duration(s.avgSeconds)} />
            <Kpi
              label="Desde teléfono"
              value={`${percent(s.phoneSessions, s.sessions)} %`}
              detail={`${s.phoneSessions} visitas por QR o enlace`}
            />
            <Kpi label="Fichas de lugares abiertas" value={opened} />
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <Card title="Visitas por día" className="md:col-span-2">
              <DailyBars rows={stats.byDay} from={from} to={to} />
            </Card>
            <Card title="Embudo" hint="Cuántas visitas llegan a cada paso">
              <Ranking
                rows={[
                  { key: 'Entraron', count: s.sessions },
                  { key: 'Abrieron un lugar', count: s.withPoint },
                  { key: 'Completaron el recorrido', count: s.withTour },
                ]}
                label={(key) => key}
              />
              <p className="m-0 text-sm text-muted">
                {percent(s.withPoint, s.sessions)} % abre un lugar ·{' '}
                {percent(s.withTour, s.sessions)} % completa el recorrido
              </p>
            </Card>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <Card title="Lugares más vistos">
              <Ranking rows={places} />
            </Card>
            <Card title="Botones más presionados">
              <Ranking rows={stats.buttons} />
            </Card>
            <Card
              title="Búsquedas sin resultado"
              hint="Lo que la gente busca y no encuentra: candidatos a contenido nuevo"
            >
              <Ranking rows={stats.emptySearches} empty="Ninguna en el período" />
            </Card>
            <Card title="Búsquedas con resultado">
              <Ranking rows={stats.searches} />
            </Card>
            <Card title="Por dónde entraron">
              <Ranking rows={stats.sources} label={(key) => SOURCES[key] ?? key} />
            </Card>
            <Card title="Idioma">
              <Ranking rows={stats.languages} label={(key) => LANGUAGES[key] ?? key} />
            </Card>
          </div>

          <Card title="Horario de las visitas" hint="Más oscuro = más visitas (hora de Chile)">
            <Heatmap rows={stats.hours} />
          </Card>
        </>
      )}
    </section>
  );
}
