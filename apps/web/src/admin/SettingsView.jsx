import { useEffect, useState } from 'react';
import { buildConfig } from '../config.js';
import { adminApi } from './api.js';
import { Button, Field, Notice, inputClass } from './ui.jsx';

/* Valores del build (VITE_*): lo que rige si el campo queda vacío. */
const BUILD = buildConfig(import.meta.env);

const FIELDS = [
  {
    key: 'restS',
    label: 'Vuelta a la vista inicial (segundos sin uso)',
    min: 10,
    max: 600,
    build: BUILD.restDelayMs / 1000,
  },
  {
    key: 'idleTimeoutS',
    label: 'Reinicio para el próximo visitante (segundos sin uso)',
    min: 30,
    max: 1800,
    build: BUILD.idleTimeoutMs / 1000,
  },
  {
    key: 'idleWarningS',
    label: 'Aviso antes del reinicio (segundos)',
    min: 5,
    max: 60,
    build: BUILD.idleWarningMs / 1000,
  },
  {
    key: 'attractDelayS',
    label: 'Modo atracción tras (segundos sin uso; 0 lo apaga)',
    min: 0,
    max: 1800,
    build: BUILD.attractDelayMs / 1000,
  },
  {
    key: 'publicUrl',
    label: 'Dirección del visor en el Wi‑Fi del kiosco (la de los códigos QR)',
    type: 'url',
    build: BUILD.publicUrl || '(sin definir: el QR no sirve fuera del kiosco)',
  },
  {
    key: 'kioskWifi',
    label: 'Nombre de la red Wi‑Fi del kiosco',
    type: 'text',
    build: BUILD.kioskWifi,
  },
];

/**
 * Configuración del visor sin recompilar: tiempos del kiosco, dirección de
 * los QR y Wi‑Fi. El kiosco la toma al empezar cada visita nueva.
 */
export default function SettingsView({ onAuthError }) {
  /* Texto de cada campo; vacío = valor del build. */
  const [form, setForm] = useState(null);
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  const fill = (settings) =>
    setForm(Object.fromEntries(FIELDS.map(({ key }) => [key, String(settings[key] ?? '')])));

  useEffect(() => {
    adminApi('GET', '/settings')
      .then(fill)
      .catch((err) => {
        onAuthError(err);
        setError(err.message);
      });
  }, [onAuthError]);

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const changes = Object.fromEntries(
        FIELDS.map(({ key, type }) => {
          const value = form[key].trim();
          return [key, value === '' ? null : type ? value : Number(value)];
        }),
      );
      fill(await adminApi('PUT', '/settings', changes));
      setSaved(true);
    } catch (err) {
      onAuthError(err);
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (!form)
    return error ? <Notice tone="error">{error}</Notice> : <p className="text-muted">Cargando…</p>;

  return (
    <form onSubmit={submit} className="flex max-w-2xl flex-col gap-4 rounded-xl bg-white p-6">
      <h2 className="m-0 text-lg font-extrabold text-forest">Configuración del visor</h2>
      <p className="m-0 text-sm text-muted">
        Un campo vacío usa el valor de fábrica. El kiosco aplica los cambios al empezar la próxima
        visita; los teléfonos, al abrir el visor.
      </p>
      {error && <Notice tone="error">{error}</Notice>}
      {saved && <Notice>Configuración guardada.</Notice>}
      {FIELDS.map(({ key, label, type, min, max, build }) => (
        <Field key={key} label={label} hint={`De fábrica: ${build}`}>
          <input
            className={inputClass}
            type={type ?? 'number'}
            min={min}
            max={max}
            step={type ? undefined : 1}
            value={form[key]}
            onChange={(e) => setForm({ ...form, [key]: e.target.value })}
          />
        </Field>
      ))}
      <div>
        <Button type="submit" disabled={busy}>
          {busy ? 'Guardando…' : 'Guardar'}
        </Button>
      </div>
    </form>
  );
}
