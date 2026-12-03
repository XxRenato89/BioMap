import { useCallback, useEffect, useState } from 'react';
import { Compass, Eye, EyeOff, Layers, Lock, MapPin, ShieldCheck, User } from 'lucide-react';
import { adminApi } from './api.js';
import AuditView from './AuditView.jsx';
import LayersView from './LayersView.jsx';
import PointsView from './PointsView.jsx';
import SettingsView from './SettingsView.jsx';
import StatsView from './StatsView.jsx';
import { Button, Field, Notice, inputClass } from './ui.jsx';

const TABS = [
  ['points', 'Lugares'],
  ['layers', 'Capas'],
  ['stats', 'Métricas'],
  ['settings', 'Configuración'],
  ['audit', 'Historial'],
];

/**
 * Panel de administración de BioMap (/admin): un único administrador edita
 * los lugares, sus fotos y las capas, ve las métricas de uso y ajusta el visor.
 */
export default function AdminApp() {
  /* undefined: cargando; null: sin sesión. */
  const [user, setUser] = useState(undefined);
  const [tab, setTab] = useState('points');
  const [changingPassword, setChangingPassword] = useState(false);

  useEffect(() => {
    document.title = 'BioMap · Administración';
    adminApi('GET', '/me')
      .then(setUser)
      .catch(() => setUser(null));
  }, []);

  const logout = useCallback(async () => {
    await adminApi('DELETE', '/session').catch(() => {});
    setUser(null);
  }, []);

  /* Si la sesión vence en medio del trabajo, vuelve al ingreso. */
  const onAuthError = useCallback((error) => {
    if (error?.status === 401) setUser(null);
    if (error?.code === 'PASSWORD_CHANGE_REQUIRED') setChangingPassword(true);
  }, []);

  let content;
  if (user === undefined) content = <p className="p-10 text-muted">Cargando…</p>;
  else if (user === null) content = <Login onLogin={setUser} />;
  else if (user.mustChangePassword || changingPassword) {
    content = (
      <ChangePassword
        forced={user.mustChangePassword}
        onDone={(next) => {
          setUser(next);
          setChangingPassword(false);
        }}
        onCancel={user.mustChangePassword ? logout : () => setChangingPassword(false)}
      />
    );
  } else {
    const View = {
      points: PointsView,
      layers: LayersView,
      stats: StatsView,
      settings: SettingsView,
      audit: AuditView,
    }[tab];
    content = (
      <>
        {/* En el teléfono: título y acciones arriba, pestañas debajo con desplazamiento lateral. */}
        <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-forest/10 bg-white px-4 py-3 sm:px-6">
          <h1 className="order-1 m-0 font-display text-xl font-extrabold text-forest">
            BioMap · Administración
          </h1>
          <nav
            className="order-3 -mx-4 flex w-[calc(100%+2rem)] gap-1 overflow-x-auto px-4 [scrollbar-width:none] lg:order-2 lg:mx-0 lg:w-auto lg:px-0"
            aria-label="Secciones"
          >
            {TABS.map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-current={tab === id ? 'page' : undefined}
                className={`min-h-11 flex-none rounded-lg px-4 py-2 font-bold cursor-pointer ${
                  tab === id ? 'bg-forest text-cream' : 'text-forest hover:bg-forest/10'
                }`}
                onClick={() => setTab(id)}
              >
                {label}
              </button>
            ))}
          </nav>
          <div className="order-2 ml-auto flex items-center gap-1 text-sm text-muted sm:gap-3 lg:order-3">
            <span className="hidden xl:inline">
              {user.username} · contraseña vigente hasta{' '}
              {new Date(user.passwordExpiresAt).toLocaleDateString('es-CL')}
            </span>
            <Button variant="ghost" onClick={() => setChangingPassword(true)}>
              <span className="sm:hidden">Contraseña</span>
              <span className="hidden sm:inline">Cambiar contraseña</span>
            </Button>
            <Button variant="ghost" onClick={logout}>
              Salir
            </Button>
          </div>
        </header>
        <main className="p-4 sm:p-6">
          <View onAuthError={onAuthError} />
        </main>
      </>
    );
  }

  return <div className="fixed inset-0 overflow-auto select-text bg-land text-ink">{content}</div>;
}

function Login({ onLogin }) {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onLogin(await adminApi('POST', '/session', { username, password }));
    } catch (err) {
      setError(err.message);
      setPassword('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen bg-[#f3f9ff]">
      <div className="relative hidden w-1/2 flex-col justify-between overflow-hidden bg-gradient-to-br from-[#14334d] via-[#163d5c] to-[#0d2235] p-12 text-white lg:flex">
        <div
          className="pointer-events-none absolute inset-0 opacity-15"
          style={{
            backgroundImage:
              'radial-gradient(circle at 20% 20%, #8dc63f 0%, transparent 45%), radial-gradient(circle at 85% 80%, #1c75bc 0%, transparent 50%)',
          }}
        />
        <div className="relative z-10 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/20 backdrop-blur-sm">
            <Compass className="h-6 w-6 text-[#8dc63f]" />
          </div>
          <div>
            <span className="block font-display text-xl font-bold tracking-tight">BioMap</span>
            <span className="block text-xs text-white/70">Colbún · Cuenca del Maule</span>
          </div>
        </div>

        <div className="relative z-10 max-w-md space-y-6">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-medium text-[#8dc63f]">
            Panel de Gestión Territorial
          </span>
          <h2 className="m-0 font-display text-4xl font-extrabold leading-tight tracking-tight">
            Administra el mapa 3D de Angostura y Colbún
          </h2>
          <p className="m-0 text-sm leading-relaxed text-white/75">
            Gestiona puntos de interés, galerías fotográficas, capas temáticas y recorridos del visor interactivo en tiempo real.
          </p>

          <div className="space-y-3 pt-2">
            <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/5 px-4 py-3 backdrop-blur-sm">
              <MapPin className="h-5 w-5 shrink-0 text-[#8dc63f]" />
              <span className="text-sm text-white/90">Edición de lugares, coordenadas y paradas</span>
            </div>
            <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/5 px-4 py-3 backdrop-blur-sm">
              <Layers className="h-5 w-5 shrink-0 text-[#1c75bc]" />
              <span className="text-sm text-white/90">Control de capas de historia, ecología y turismo</span>
            </div>
            <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/5 px-4 py-3 backdrop-blur-sm">
              <ShieldCheck className="h-5 w-5 shrink-0 text-[#8dc63f]" />
              <span className="text-sm text-white/90">Auditoría de cambios y métricas del kiosco</span>
            </div>
          </div>
        </div>

        <div className="relative z-10 text-xs text-white/50">
          BioMap · Uso exclusivo para administradores autorizados
        </div>
      </div>

      <div className="flex flex-1 flex-col items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md rounded-2xl border border-[#14334d]/10 bg-white p-8 shadow-xl shadow-[#14334d]/5">
          <div className="mb-6 flex items-center gap-3 lg:hidden">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#14334d] text-[#8dc63f]">
              <Compass className="h-5 w-5" />
            </div>
            <div>
              <h1 className="m-0 font-display text-xl font-extrabold text-[#14334d]">BioMap</h1>
              <p className="m-0 text-xs text-muted">Colbún · Panel de administración</p>
            </div>
          </div>

          <div className="mb-6">
            <h1 className="m-0 font-display text-2xl font-extrabold text-[#14334d]">
              Iniciar sesión
            </h1>
            <p className="mt-1 text-sm text-muted">
              Ingresa tus credenciales para acceder al panel.
            </p>
          </div>

          <form onSubmit={submit} className="flex flex-col gap-4">
            {error && <Notice tone="error">{error}</Notice>}

            <Field label="Usuario">
              <div className="relative">
                <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  className={`${inputClass} pl-9`}
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                />
              </div>
            </Field>

            <Field label="Contraseña">
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  className={`${inputClass} pl-9 pr-10`}
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 transition hover:text-[#14334d]"
                  aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </Field>

            <Button
              type="submit"
              disabled={busy}
              className="mt-2 w-full bg-[#14334d] py-2.5 text-white hover:bg-[#1c75bc]"
            >
              {busy ? 'Entrando…' : 'Entrar'}
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}

function ChangePassword({ forced, onDone, onCancel }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    if (next !== repeat) {
      setError('Las contraseñas nuevas no coinciden');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      onDone(await adminApi('PUT', '/password', { current, next }));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      onSubmit={submit}
      className="mx-auto mt-16 flex max-w-md flex-col gap-4 rounded-2xl bg-white p-8 shadow-lg"
    >
      <h1 className="m-0 font-display text-2xl font-extrabold text-forest">Cambiar contraseña</h1>
      {forced && (
        <Notice tone="warning">
          Tu contraseña es temporal o venció. Elige una nueva para continuar.
        </Notice>
      )}
      <p className="m-0 text-sm text-muted">
        Al menos 12 caracteres, con letras y números, sin tu nombre de usuario.
      </p>
      {error && <Notice tone="error">{error}</Notice>}
      <Field label="Contraseña actual">
        <input
          className={inputClass}
          type="password"
          autoComplete="current-password"
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
          required
        />
      </Field>
      <Field label="Contraseña nueva">
        <input
          className={inputClass}
          type="password"
          autoComplete="new-password"
          minLength={12}
          value={next}
          onChange={(e) => setNext(e.target.value)}
          required
        />
      </Field>
      <Field label="Repite la contraseña nueva">
        <input
          className={inputClass}
          type="password"
          autoComplete="new-password"
          value={repeat}
          onChange={(e) => setRepeat(e.target.value)}
          required
        />
      </Field>
      <div className="flex gap-3">
        <Button type="submit" disabled={busy}>
          Guardar
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          {forced ? 'Salir' : 'Cancelar'}
        </Button>
      </div>
    </form>
  );
}
