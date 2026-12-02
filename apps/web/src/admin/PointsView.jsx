import { useCallback, useEffect, useState } from 'react';
import { adminApi } from './api.js';
import MapPicker from './MapPicker.jsx';
import { Button, Field, Notice, inputClass } from './ui.jsx';

const EMPTY = {
  name: '',
  description: '',
  layerId: '',
  lng: '',
  lat: '',
  tourStop: '',
  isSecret: false,
  modelKind: '',
  icon: '',
};

/*
 * Modelos e iconos que el visor sabe dibujar (ver diorama/models/registry.js y
 * map/poiIcon.jsx). Van escritos aquí para que el panel no cargue el motor 3D.
 */
const MODEL_OPTIONS = [
  ['none', 'Sin modelo (solo pin)'],
  ['beach', 'Playa'],
  ['camping', 'Camping con playa y muelle'],
  ['campsite', 'Camping de interior'],
  ['brewery', 'Cervecería con patio'],
  ['lookout', 'Mirador'],
  ['meshDeck', 'Mirador de malla'],
  ['forestTrail', 'Sendero de bosque con mirador'],
  ['trailhead', 'Inicio de sendero'],
  ['info', 'Informaciones turísticas'],
  ['visitors', 'Centro de visitantes'],
  ['arboretum', 'Arboreto'],
  ['sanctuary', 'Santuario en el cerro'],
  ['powerhouse', 'Casa de máquinas'],
  ['dam', 'Presa'],
  ['bridge', 'Puente colgante'],
  ['ruka', 'Ruka'],
  ['wetland', 'Humedal'],
  ['araucaria', 'Araucarias'],
  ['lenga', 'Lengas'],
];
const ICON_OPTIONS = [
  ['beach', 'Playa'],
  ['camping', 'Camping'],
  ['brewery', 'Cervecería'],
  ['lookout', 'Mirador'],
  ['trail', 'Sendero'],
  ['park', 'Parque o bosque'],
  ['arboretum', 'Arboreto'],
  ['hill', 'Cerro'],
  ['water', 'Agua'],
  ['power', 'Central o presa'],
  ['bridge', 'Puente'],
  ['info', 'Información'],
  ['history', 'Historia'],
  ['ecology', 'Naturaleza'],
  ['tourism', 'Turismo'],
];

/**
 * Lugares: mapa de la maqueta (foto satelital) para ubicarlos con un clic,
 * la lista y el formulario de cada uno, con sus fotos.
 */
export default function PointsView({ onAuthError }) {
  const [points, setPoints] = useState([]);
  const [layers, setLayers] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [message, setMessage] = useState(null);
  const [showDeleted, setShowDeleted] = useState(false);

  const load = useCallback(async () => {
    try {
      const [p, l] = await Promise.all([adminApi('GET', '/points'), adminApi('GET', '/layers')]);
      setPoints(p);
      setLayers(l);
    } catch (error) {
      onAuthError(error);
      setMessage({ tone: 'error', text: error.message });
    }
  }, [onAuthError]);

  useEffect(() => {
    load();
  }, [load]);

  const select = (point) => {
    setSelectedId(point?.id ?? null);
    setMessage(null);
    setForm(
      point
        ? {
            name: point.name,
            description: point.description,
            layerId: String(point.layerId),
            lng: String(point.lng),
            lat: String(point.lat),
            tourStop: point.tourStop ? String(point.tourStop) : '',
            isSecret: point.isSecret,
            modelKind: point.modelKind ?? '',
            icon: point.icon ?? '',
          }
        : { ...EMPTY, layerId: String(layers[0]?.id ?? '') },
    );
  };

  const selected = points.find((p) => p.id === selectedId) ?? null;
  const set = (key) => (event) =>
    setForm({
      ...form,
      [key]: event.target.type === 'checkbox' ? event.target.checked : event.target.value,
    });

  const run = async (work, okText) => {
    setMessage(null);
    try {
      const result = await work();
      await load();
      setMessage({ tone: 'ok', text: okText });
      return result;
    } catch (error) {
      onAuthError(error);
      setMessage({ tone: 'error', text: error.message });
      return null;
    }
  };

  const save = async (event) => {
    event.preventDefault();
    const body = {
      name: form.name,
      description: form.description,
      layerId: Number(form.layerId),
      lng: Number(form.lng),
      lat: Number(form.lat),
      tourStop: form.tourStop ? Number(form.tourStop) : null,
      isSecret: form.isSecret,
      modelKind: form.modelKind || null,
      icon: form.icon || null,
    };
    const saved = await run(
      () =>
        selected
          ? adminApi('PATCH', `/points/${selected.id}`, body)
          : adminApi('POST', '/points', body),
      selected
        ? 'Cambios guardados. El kiosco los muestra en menos de un minuto.'
        : 'Lugar creado.',
    );
    if (saved && !selected) setSelectedId(saved.id);
  };

  const visible = points.filter((p) => showDeleted || !p.deletedAt);

  return (
    <div className="grid gap-6 lg:grid-cols-[auto_minmax(380px,1fr)]">
      <section
        className="flex flex-col gap-3"
        style={{ width: 'min(100%, calc(75vh * 2048 / 2434))' }}
      >
        <h2 className="m-0 text-lg font-extrabold text-forest">Mapa de la maqueta</h2>
        <MapPicker
          points={points}
          layers={layers}
          selectedId={selectedId}
          value={form}
          onPick={(lng, lat) =>
            setForm((f) => ({ ...f, lng: lng.toFixed(6), lat: lat.toFixed(6) }))
          }
          onSelect={select}
        />

        <div className="flex items-center justify-between">
          <h2 className="m-0 text-lg font-extrabold text-forest">Lugares ({visible.length})</h2>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={showDeleted}
              onChange={(e) => setShowDeleted(e.target.checked)}
            />
            Mostrar eliminados
          </label>
          <Button onClick={() => select(null)}>+ Nuevo lugar</Button>
        </div>
        <ul className="m-0 grid list-none gap-1 p-0 sm:grid-cols-2">
          {visible.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => select(p)}
                className={`w-full rounded-lg border px-3 py-2 text-left cursor-pointer ${
                  p.id === selectedId
                    ? 'border-forest bg-white'
                    : 'border-transparent bg-white/60 hover:bg-white'
                } ${p.deletedAt ? 'text-gray-400 line-through' : ''}`}
              >
                <span className="font-bold">{p.name}</span>
                <span className="block text-xs text-muted">
                  {layers.find((l) => l.id === p.layerId)?.name}
                  {p.tourStop ? ` · parada ${p.tourStop}` : ''}
                  {p.isSecret ? ' · secreto' : ''} · {p.images.length} fotos
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-4 self-start rounded-2xl bg-white p-6 shadow-sm lg:sticky lg:top-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="m-0 text-lg font-extrabold text-forest">
            {selected ? `Editar: ${selected.name}` : 'Nuevo lugar'}
          </h2>
          {/* El panel no carga el motor 3D: la vista 3D se abre aparte, ya en ese lugar. */}
          {selected && !selected.deletedAt && (
            <a
              href={`/?movil&point=${selected.id}`}
              target="_blank"
              rel="noreferrer"
              className="flex h-11 items-center gap-2 rounded-full border-2 border-forest px-4 text-sm font-bold text-forest no-underline transition-transform duration-150 hover:bg-cream active:scale-95"
            >
              Ver en 3D
            </a>
          )}
        </div>
        {message && <Notice tone={message.tone}>{message.text}</Notice>}
        <form onSubmit={save} className="flex flex-col gap-3">
          <Field label="Nombre">
            <input
              className={inputClass}
              value={form.name}
              onChange={set('name')}
              maxLength={120}
              required
            />
          </Field>
          <Field label="Historia (texto de la ficha)">
            <textarea
              className={`${inputClass} min-h-40`}
              value={form.description}
              onChange={set('description')}
              maxLength={5000}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Capa">
              <select
                className={inputClass}
                value={form.layerId}
                onChange={set('layerId')}
                required
              >
                <option value="" disabled>
                  Elige…
                </option>
                {layers.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Parada del recorrido" hint="Vacío: no está en el recorrido">
              <input
                className={inputClass}
                type="number"
                min={1}
                max={99}
                value={form.tourStop}
                onChange={set('tourStop')}
              />
            </Field>
            <Field label="Longitud">
              <input
                className={inputClass}
                inputMode="decimal"
                value={form.lng}
                onChange={set('lng')}
                required
              />
            </Field>
            <Field label="Latitud">
              <input
                className={inputClass}
                inputMode="decimal"
                value={form.lat}
                onChange={set('lat')}
                required
              />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Modelo 3D en la maqueta" hint="Automático: se elige por el nombre">
              <select className={inputClass} value={form.modelKind} onChange={set('modelKind')}>
                <option value="">Automático</option>
                {MODEL_OPTIONS.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Icono del pin" hint="Automático: se elige por el nombre">
              <select className={inputClass} value={form.icon} onChange={set('icon')}>
                <option value="">Automático</option>
                {ICON_OPTIONS.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.isSecret} onChange={set('isSecret')} />
            Lugar secreto (aparece cuando la mascota pasa cerca)
          </label>
          <div className="flex flex-wrap gap-3">
            <Button type="submit">{selected ? 'Guardar cambios' : 'Crear lugar'}</Button>
            {selected && !selected.deletedAt && (
              <Button
                variant="danger"
                onClick={() =>
                  window.confirm(`¿Eliminar "${selected.name}"? Podrás restaurarlo después.`) &&
                  run(() => adminApi('DELETE', `/points/${selected.id}`), 'Lugar eliminado.')
                }
              >
                Eliminar
              </Button>
            )}
            {selected?.deletedAt && (
              <Button
                onClick={() =>
                  run(() => adminApi('POST', `/points/${selected.id}/restore`), 'Lugar restaurado.')
                }
              >
                Restaurar
              </Button>
            )}
          </div>
        </form>
        {selected && !selected.deletedAt && <Images point={selected} run={run} />}
      </section>
    </div>
  );
}

/**
 * Fotos del lugar: subir, marcar la principal, editar el crédito y quitar.
 */
function Images({ point, run }) {
  const [file, setFile] = useState(null);
  const [altText, setAltText] = useState('');
  const [credit, setCredit] = useState('');
  const [kind, setKind] = useState('photo');

  const upload = async (event) => {
    event.preventDefault();
    const query = new URLSearchParams({
      altText,
      credit,
      kind,
      isMain: String(point.images.length === 0),
    });
    const done = await run(
      () => adminApi('POST', `/points/${point.id}/images?${query}`, file),
      'Foto agregada.',
    );
    if (done) {
      setFile(null);
      setAltText('');
      event.target.reset();
    }
  };

  return (
    <div className="flex flex-col gap-3 border-t border-forest/10 pt-4">
      <h3 className="m-0 font-extrabold text-forest">Fotos ({point.images.length})</h3>
      <ul className="m-0 grid list-none grid-cols-2 gap-3 p-0">
        {point.images.map((image) => (
          <li key={image.id} className="flex flex-col gap-1 rounded-lg bg-land p-2 text-xs">
            <img
              src={image.url}
              alt={image.altText}
              className="aspect-video w-full rounded object-cover"
            />
            <span className="font-bold">
              {image.isMain ? '★ Principal' : image.kind === 'panorama' ? '360°' : 'Foto'}
            </span>
            <span className="text-muted">{image.credit}</span>
            <div className="flex gap-1">
              {!image.isMain && image.kind === 'photo' && (
                <Button
                  variant="ghost"
                  className="px-2 py-1 text-xs"
                  onClick={() =>
                    run(
                      () => adminApi('PATCH', `/images/${image.id}`, { isMain: true }),
                      'Foto principal cambiada.',
                    )
                  }
                >
                  Hacer principal
                </Button>
              )}
              <Button
                variant="ghost"
                className="px-2 py-1 text-xs"
                onClick={() => {
                  const next = window.prompt('Crédito de la foto', image.credit);
                  if (next)
                    run(
                      () => adminApi('PATCH', `/images/${image.id}`, { credit: next }),
                      'Crédito actualizado.',
                    );
                }}
              >
                Crédito
              </Button>
              <Button
                variant="ghost"
                className="px-2 py-1 text-xs text-red-700"
                onClick={() =>
                  window.confirm('¿Quitar esta foto del lugar?') &&
                  run(() => adminApi('DELETE', `/images/${image.id}`), 'Foto quitada.')
                }
              >
                Quitar
              </Button>
            </div>
          </li>
        ))}
      </ul>
      <form
        onSubmit={upload}
        className="flex flex-col gap-2 rounded-lg border border-dashed border-forest/30 p-3"
      >
        <Field label="Nueva foto (JPG, PNG o WebP, hasta 10 MB)">
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => setFile(e.target.files[0] ?? null)}
            required
          />
        </Field>
        <Field label="Descripción para lectores de pantalla">
          <input
            className={inputClass}
            value={altText}
            onChange={(e) => setAltText(e.target.value)}
            maxLength={300}
            required
          />
        </Field>
        <Field label="Crédito (autor o fuente)">
          <input
            className={inputClass}
            value={credit}
            onChange={(e) => setCredit(e.target.value)}
            maxLength={200}
            required
          />
        </Field>
        <Field label="Tipo">
          <select className={inputClass} value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="photo">Foto</option>
            <option value="panorama">Panorama 360°</option>
          </select>
        </Field>
        <Button type="submit" disabled={!file}>
          Subir foto
        </Button>
      </form>
    </div>
  );
}
