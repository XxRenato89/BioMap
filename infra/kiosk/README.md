# Kiosco (Windows)

Puesta en marcha del mini PC del Centro de Visitantes.

1. Instalar Node.js 24 y PostgreSQL con PostGIS **sin Docker** (ver
   [Base de datos sin Docker](#base-de-datos-sin-docker)). Docker Desktop también sirve
   (`docker compose up db`), pero en empresas de más de 250 personas exige licencia
   pagada y consume más memoria.
2. Abrir el puerto de la API a la red del kiosco (PowerShell **como administrador**, una vez).
   Sin esta regla Windows pregunta con un diálogo la primera vez y, si nadie responde,
   los teléfonos no llegan al visor:

   ```powershell
   New-NetFirewallRule -DisplayName 'BioMap API' -Direction Inbound -Protocol TCP `
     -LocalPort 3000 -Profile Private,Domain -Action Allow
   ```

   La red Wi‑Fi del kiosco debe estar marcada como **Privada**. PostgreSQL (5432) no se
   abre: solo la usa la API en el mismo equipo.

3. Copiar el proyecto, crear `.env` desde `.env.example` con `NODE_ENV=production` y la
   `DATABASE_URL` real, y ejecutar:

   ```powershell
   npm ci
   npm run db:migrate
   npm run build -w apps/web
   npm run admin:password     # crea el administrador con una contraseña temporal
   ```

   En `.env` va también `SESSION_SECRET` (32+ caracteres al azar; ver `.env.example`).

4. Probar: `powershell -ExecutionPolicy Bypass -File infra\kiosk\start-kiosk.ps1`
5. Arranque y respaldo automático: `powershell -ExecutionPolicy Bypass -File infra\kiosk\install-autostart.ps1`

`start-kiosk.ps1` (tarea `BioMapKiosk`) levanta la API, que también sirve el visor compilado
(`WEB_DIR=apps/web/dist`), y abre Chrome (o Edge) en modo kiosco: pantalla completa,
sin zoom con gestos ni navegación por historial. Si el navegador o la API se cierran,
los vuelve a abrir. Deja un registro en `kiosk.log`.

`backup.ps1` (tarea `BioMapBackup`, todos los días a las 19:00) vuelca PostgreSQL con
`pg_dump`, comprime la carpeta `/media` en el disco externo USB (`D:\BioMapBackups` o
`BIOMAP_BACKUP_DIR`), verifica que el volcado no esté vacío, elimina respaldos con más de
14 días de antigüedad y registra el resultado en `backup.log`.

Para salir del modo kiosco: `Alt+F4` (el script lo vuelve a abrir en 3 s; detener
antes la tarea con `Stop-ScheduledTask BioMapKiosk`).

Recomendado en Windows:

- Usuario dedicado con inicio de sesión automático.
- Desactivar suspensión de pantalla y equipo (Configuración → Sistema → Energía).
- Desactivar notificaciones y actualizaciones automáticas en horario de atención.
- Gestos de borde de la pantalla táctil desactivados (directiva de grupo
  "Allow edge swipe" = deshabilitado).

## Panel de administración

En el navegador: `http://<kiosco>:3000/admin`. Hay un solo administrador.

- La primera vez, y cada `PASSWORD_MAX_AGE_DAYS` días (90 por defecto), el panel
  obliga a cambiar la contraseña: al menos 12 caracteres, con letras y números.
- Tras 5 intentos fallidos el ingreso se bloquea 15 minutos.
- Si se olvida la contraseña o queda bloqueado: `npm run admin:password` en el
  mini PC pone una temporal y desbloquea.
- Desde el panel se editan los lugares (texto, capa, ubicación con un clic en el
  mapa, parada del recorrido, secreto), sus fotos y las capas, y se ve el historial
  de cambios. El kiosco toma los cambios en menos de un minuto.
- **Métricas**: visitas, dispositivos distintos, duración media, kiosco vs. teléfono,
  embudo (entró → abrió un lugar → completó el recorrido), lugares más vistos, botones
  más presionados, búsquedas con y sin resultado, por qué código QR entraron, idioma y
  horario. Todo se descarga en CSV. Sin datos personales: cada navegador es un
  dispositivo anónimo y no se guarda la IP.
- **Configuración**: tiempos de reposo, reinicio y modo atracción, la dirección de los
  códigos QR y el nombre del Wi‑Fi, sin recompilar. El kiosco los toma al empezar la
  próxima visita.

## Voz de Quibar (ElevenLabs)

Quibar habla con la voz de ElevenLabs `tbfu7H6JPPlpF9clW89V`. **Hoy no está activa:
falta la clave**, y Quibar usa la voz del navegador. Para activarla:

1. En ElevenLabs: perfil → API Keys → crear una clave. Revisar que el plan permita
   usar esa voz de la biblioteca por API (algunas tienen restricciones o recargo).
2. Agregar la clave al `.env` de la raíz del proyecto (ver abajo).
3. Reiniciar la API (en desarrollo, `npm run dev` en `apps/api`: `--watch` vigila el
   código, no el `.env`; en el kiosco, reiniciar `start-kiosk.ps1`).
4. Recargar el visor. Para comprobar: `POST /api/tts` con `{"text":"hola"}` debe
   responder audio (sin clave responde 503 `TTS_UNAVAILABLE`).

En `.env`:

```
ELEVENLABS_API_KEY=<clave de la cuenta de ElevenLabs>
```

- La clave solo vive en el mini PC: el navegador pide el audio a la API (`POST /api/tts`).
- Cada frase se genera una sola vez y queda en `MEDIA_DIR/tts`: las que se repiten
  no gastan créditos y suenan aunque se corte internet. Para regenerarlas (por
  ejemplo, al cambiar de voz), borrar esa carpeta.
- Como máximo 20 frases nuevas por minuto, para cuidar los créditos.
- **Kiosco sin internet:** con internet y la API corriendo, ejecutar una vez
  `npm run tts:warm` en `apps/api`. Genera todas las frases de Quibar (llegada a cada
  punto en español e inglés y los hallazgos secretos) y las deja en caché. Después
  suenan sin red. Repetirlo al agregar o renombrar puntos.
- Sin internet y sin la frase en caché, se usa una voz instalada en Windows
  (Sabina, Helena, Laura...). Las voces "Online" de Edge y las de Google no
  funcionan sin red. Para instalar voces: Configuración → Hora e idioma → Voz →
  Agregar voces → Español.
- Sin clave, sin internet o sin créditos, Quibar usa la voz del navegador.

## Base de datos sin Docker

PostgreSQL corre como servicio de Windows: arranca solo con el equipo y no necesita
Docker. Todo funciona sin internet; solo la descarga de los instaladores la necesita.

1. **Antes de ir al kiosco** (con internet), bajar a un pendrive:
   - El instalador de PostgreSQL 17 para Windows x64 (EDB, desde postgresql.org/download/windows).
   - El paquete de PostGIS 3.5 para PostgreSQL 17 (`postgis-bundle-pg17-…x64.zip`,
     desde postgis.net/windows_downloads). El instalador de EDB ofrece PostGIS por
     "Stack Builder", pero eso descarga de internet: en el kiosco no sirve.
2. Instalar PostgreSQL: puerto **5432**, una contraseña para el usuario `postgres`
   (guardarla fuera del equipo) y **sin** Stack Builder al final.
3. Descomprimir el paquete de PostGIS y copiar sus carpetas `bin`, `lib`, `share` sobre
   `C:\Program Files\PostgreSQL\17\` (o ejecutar el `.exe` del paquete si trae uno).
4. Que escuche solo en el propio equipo: en
   `C:\Program Files\PostgreSQL\17\data\postgresql.conf` dejar
   `listen_addresses = 'localhost'` y reiniciar el servicio (`Restart-Service postgresql-x64-17`).
   El instalador deja `'*'`, que expone la base a toda la red.
5. Crear el usuario, la base y las extensiones (en `C:\Program Files\PostgreSQL\17\bin`):

   ```powershell
   .\psql -U postgres -c "CREATE ROLE biomap LOGIN PASSWORD 'una-clave-larga'"
   .\psql -U postgres -c "CREATE DATABASE biomap OWNER biomap"
   .\psql -U postgres -d biomap -c "CREATE EXTENSION postgis; CREATE EXTENSION citext;"
   ```

   Las extensiones las crea `postgres` porque `biomap` no es superusuario; las
   migraciones las encuentran ya creadas.

6. En `.env`: `DATABASE_URL=postgres://biomap:una-clave-larga@localhost:5432/biomap`.
   Seguir con el paso 3 de la puesta en marcha (`npm run db:migrate`, …).
7. Para el respaldo diario, agregar `C:\Program Files\PostgreSQL\17\bin` al `PATH` del
   usuario del kiosco: `backup.ps1` usa `pg_dump` y solo recurre a Docker si no lo encuentra.

Para comprobar: `.\psql -U biomap -d biomap -c "SELECT postgis_version()"`.
