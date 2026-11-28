# PrivateCal

Agenda personal y calendario profesional (estilo Proton Calendar) pensado para guardias, consultas, quirófano y vida personal.
Interfaz 100 % en español, responsiva, instalable como PWA y empaquetable como APK de Android.

**Stack:** Next.js (App Router) + TypeScript estricto · Tailwind · Radix · Lucide · Framer Motion · date-fns · Zustand · Zod · Supabase (Postgres, Auth, Storage, RLS, Realtime) · Capacitor 7.

## Qué hace

- Calendario con vistas Mes / Semana / Día / Agenda, arrastrar y redimensionar eventos, recurrencias (RRULE), "solo esta / toda la serie", eventos que cruzan la medianoche, lugares de trabajo y tipos de actividad con color.
- **Modo local** (sin cuenta): todo se guarda en el dispositivo.
- **Modo nube** (con cuenta): sincronización offline-first con Supabase, Realtime y RLS por usuario.
- **Recordatorios** por evento, en tres canales: `app` (aviso local con sonido), `whatsapp` y `sms` (los envía el servidor).
- 5 sonidos integrados, sonido por tipo de actividad y sonido propio (mp3/wav ≤ 1 MB).
- **PWA** con service worker (abre sin conexión) y **APK** con notificaciones nativas programadas.

> Cerrar sesión borra los datos locales del dispositivo (están en la nube). Es intencional, para no mezclar cuentas.
> En el teléfono la vista Mes no admite arrastrar eventos; usa Semana o Día.

---

## 1. Requisitos

- Node.js **20.9 o superior** (recomendado 22) y npm.
- Cuenta gratuita en [Supabase](https://supabase.com) y en [Vercel](https://vercel.com).
- Opcional: Twilio o Meta (WhatsApp Cloud API) para mensajes; JDK 21 + Android SDK para compilar el APK en tu equipo.

## 2. Ejecutar en local

```bash
git clone https://github.com/Tradester101/PrivateCal.git
cd PrivateCal
npm install
cp .env.example .env.local     # en Windows: copy .env.example .env.local
npm run dev                    # http://localhost:3000
```

Sin variables de Supabase la app corre en **modo local**, sin login. Para la nube sigue la sección 3.

Verificación completa (tipos, lint, pruebas unitarias y pruebas de migraciones con PGlite):

```bash
npm run check
```

## 3. Configurar Supabase

1. En Supabase crea un proyecto nuevo (*New project*) y guarda la contraseña de la base.
2. **Aplica las migraciones en orden** (SQL Editor → pega cada archivo → *Run*):
   1. `supabase/migrations/0001_initial_schema.sql`
   2. `supabase/migrations/0002_sync_columns.sql`
   3. `supabase/migrations/0003_reminders.sql`

   Con la CLI de Supabase es equivalente:

   ```bash
   npx supabase login
   npx supabase link --project-ref TU_PROJECT_REF
   npx supabase db push
   ```

   Son idempotentes: puedes volver a ejecutarlas sin romper nada. La 0003 también crea el bucket privado `custom-sounds` (1 MB, mp3/wav, una carpeta por usuario con RLS).
3. **Authentication → URL Configuration:** en *Site URL* pon tu URL de Vercel (o `http://localhost:3000` en desarrollo) y agrega la misma en *Redirect URLs*. Esto lo usan el enlace mágico y la recuperación de contraseña.
4. **Project Settings → API:** copia *Project URL*, la clave *anon/publishable* y la *service_role*.
5. Pega los valores en `.env.local` (ver sección 4).

## 4. Variables de entorno

Copia `.env.example` y completa. Las `NEXT_PUBLIC_*` son públicas; **las demás solo existen en el servidor**.

| Variable | Para qué |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | URL del proyecto Supabase |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Clave anon/publishable (la seguridad la da RLS) |
| `SUPABASE_SERVICE_ROLE_KEY` | Solo servidor: el cron lee recordatorios de todos los usuarios |
| `CRON_SECRET` | Protege `/api/cron/send-reminders`. Genera uno: `openssl rand -hex 32` |
| `WHATSAPP_PROVIDER` | `twilio` o `meta` |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` | Credenciales de Twilio |
| `TWILIO_SMS_FROM` | Remitente SMS en E.164 (`+15551234567`) |
| `TWILIO_WHATSAPP_FROM` | Remitente WhatsApp (`whatsapp:+14155238886` en sandbox) |
| `META_WHATSAPP_TOKEN`, `META_WHATSAPP_PHONE_NUMBER_ID` | WhatsApp Cloud API |
| `META_WHATSAPP_TEMPLATE_NAME`, `META_WHATSAPP_TEMPLATE_LANG` | Plantilla aprobada (obligatoria fuera de la ventana de 24 h) |
| `CAP_SERVER_URL` | URL de Vercel que cargará el APK |

Si falta el proveedor configurado, el envío de prueba responde con un mensaje claro en español en lugar de fallar en silencio.

## 5. Desplegar en Vercel

1. Sube el repo a GitHub (ya está en `Tradester101/PrivateCal`).
2. En Vercel: *Add New → Project → Import* el repositorio. Framework: Next.js (se detecta solo).
3. En *Settings → Environment Variables* agrega las variables de la sección 4 para *Production* y *Preview*.
4. *Deploy*. Cada `git push` a la rama principal vuelve a desplegar.

Por CLI, si prefieres:

```bash
npm i -g vercel
vercel link
vercel env add CRON_SECRET production
vercel --prod
```

`vercel.json` ya sirve `/sw.js` sin caché (para que las actualizaciones del service worker lleguen) y el manifest con su tipo correcto.

## 6. Recordatorios por WhatsApp y SMS

El servidor decide qué avisos tocan con la misma función que usa la app (`firesInWindow`), expande las recurrencias en la zona horaria del usuario y registra cada envío en `notification_logs` con `UNIQUE(reminder_id, occurrence_start)`: **nunca se envía dos veces el mismo aviso**, aunque el cron se ejecute en paralelo. Los fallos se reintentan hasta 3 veces y los envíos atascados se recuperan a los 10 minutos. Ventana de gracia: 20 min.

Necesitas **algo que llame al endpoint cada pocos minutos**. Elige una opción:

### Opción A · GitHub Actions (gratis, recomendada con Vercel Hobby)

Vercel Hobby solo permite crons diarios, por eso el repo trae `.github/workflows/send-reminders.yml` (cada 5 minutos). En GitHub → *Settings → Secrets and variables → Actions* crea:

- `APP_URL` → `https://tu-app.vercel.app` (sin barra final)
- `CRON_SECRET` → el mismo valor que en Vercel

Prueba manual: pestaña *Actions → Enviar recordatorios → Run workflow*. Nota: GitHub puede retrasar los crons programados unos minutos en horas de mucha carga.

### Opción B · Cron de Vercel (plan Pro)

Agrega a `vercel.json`:

```json
{
  "crons": [{ "path": "/api/cron/send-reminders", "schedule": "* * * * *" }]
}
```

Vercel envía solo `Authorization: Bearer $CRON_SECRET` si la variable `CRON_SECRET` existe. En Hobby, un cron más frecuente que una vez al día **rompe el despliegue**: no lo agregues allí.

### Opción C · `pg_cron` en Supabase

Activa las extensiones `pg_cron` y `pg_net` (*Database → Extensions*) y ejecuta:

```sql
select cron.schedule(
  'privatecal-send-reminders',
  '*/5 * * * *',
  $$ select net.http_post(
       url     := 'https://tu-app.vercel.app/api/cron/send-reminders',
       headers := jsonb_build_object('Authorization', 'Bearer TU_CRON_SECRET')
     ); $$
);
```

El secreto queda guardado en la tabla `cron.job`; úsala solo si estás cómodo con eso.

Probar el endpoint a mano:

```bash
curl -i -X POST -H "Authorization: Bearer $CRON_SECRET" https://tu-app.vercel.app/api/cron/send-reminders
```

(`401` sin token o con token incorrecto, `503` si el servidor no está configurado, `200` con el resumen si todo va bien.)

### Twilio

1. Crea una cuenta en [twilio.com](https://www.twilio.com) y copia *Account SID* y *Auth Token*.
2. **SMS:** compra o usa un número con SMS y ponlo en `TWILIO_SMS_FROM`.
3. **WhatsApp:** activa el *Sandbox* (*Messaging → Try it out → WhatsApp*), envía el código de unión desde tu teléfono y pon `TWILIO_WHATSAPP_FROM=whatsapp:+14155238886`. Para producción, registra tu remitente.
4. `WHATSAPP_PROVIDER=twilio`.

### Meta WhatsApp Cloud API

1. En [developers.facebook.com](https://developers.facebook.com) crea una app tipo *Business* y agrega el producto *WhatsApp*.
2. Copia el token (usa uno permanente de *System User* en producción) y el *Phone number ID*.
3. Crea y aprueba una plantilla de mensaje; ponla en `META_WHATSAPP_TEMPLATE_NAME` e idioma en `META_WHATSAPP_TEMPLATE_LANG`.
4. `WHATSAPP_PROVIDER=meta`.

### En la app

*Ajustes → Recordatorios:* escribe tu teléfono en formato **E.164** (`+584121234567`), activa WhatsApp y/o SMS, edita la plantilla (variables `{{titulo}} {{tipo}} {{lugar}} {{hora}} {{fecha}}`) y pulsa **Enviar prueba**. La hora de los mensajes usa la zona horaria que muestra esa misma pantalla.

## 7. PWA

La app es instalable (manifest + íconos + service worker). El service worker se registra **solo en producción** y:

- guarda el *shell*, los estáticos de Next, los íconos y los sonidos;
- abre la última página conocida sin conexión (y `/offline.html` si nunca se cargó);
- **nunca** intercepta `/api/*` ni peticiones que no sean GET.

Para probarlo: `npm run build && npm start`, abre `http://localhost:3000`, instala desde el menú del navegador y pon el modo avión.

## 8. APK de Android (Capacitor)

El APK **carga la app desplegada en Vercel** (usa rutas `/api/*`, así que no se exporta como sitio estático) y programa notificaciones **nativas** con sonido para los próximos 14 días, también con la app cerrada y tras reiniciar el teléfono.

### Opción A · Compilar en GitHub (sin instalar nada)

*Actions → APK Android (debug) → Run workflow* e ingresa tu URL de Vercel. Descarga `privatecal-debug-apk` de los artefactos e instala `app-debug.apk` (habilita "instalar apps desconocidas").

### Opción B · Compilar en tu equipo

Requiere JDK 21 y Android SDK (Android Studio los instala).

```bash
npm install
export CAP_SERVER_URL=https://tu-app.vercel.app     # Windows PowerShell: $env:CAP_SERVER_URL="https://tu-app.vercel.app"
npm run cap:sync        # cap sync + copia public/sounds → android/app/src/main/res/raw
npm run apk:debug       # genera android/app/build/outputs/apk/debug/app-debug.apk
# o abre Android Studio:
npm run cap:open
```

Detalles útiles:

- La carpeta `android/` ya está en el repo. Si la regeneras: `npx cap add android` y luego `npm run cap:sounds`.
- Los 5 sonidos se copian con nombre en minúsculas a `res/raw`; cada uno tiene su **canal de notificación** (Android fija el sonido por canal). Si cambias un sonido, desinstala y reinstala la app para que Android recree el canal.
- El **sonido propio** (subido a Supabase) no puede empaquetarse en el APK: los avisos nativos usan *Minimal* en ese caso. Con la app abierta sí suena el tuyo.
- Android 13+ pide permiso de notificaciones la primera vez. Android 12+ puede requerir *Alarmas y recordatorios* para avisos exactos (la app declara `USE_EXACT_ALARM`).
- Para publicar en Play Store firma un `bundleRelease`; el APK debug solo sirve para pruebas.

## 9. Estructura

```
src/app/                    páginas y rutas API (/api/cron/send-reminders, /api/messaging/test)
src/components/calendar/    calendario, editor de eventos, recordatorios
src/components/settings/    ajustes (apariencia, lugares, tipos, recordatorios, cuenta, datos)
src/components/auth/        login, registro, enlace mágico, recuperación
src/components/pwa/         registro del service worker y puente nativo
src/lib/                    dominio: tipos, recurrencia, store, sincronización, sonidos, native/
src/server/                 mensajería (Twilio, Meta) y ejecutor de recordatorios
supabase/migrations/        0001 → 0003 (RLS en todas las tablas)
supabase/tests/             pruebas de migraciones con PGlite
public/sw.js, sounds/       service worker y 5 sonidos integrados
android/                    proyecto Capacitor
```

## 10. Solución de problemas

- **No llegan WhatsApp/SMS:** revisa que el cron esté corriendo (pestaña *Actions*), que `CRON_SECRET` coincida en ambos lados y mira `notification_logs` (columna `error_message`) en Supabase.
- **El enlace mágico vuelve a `localhost`:** corrige *Site URL* en Supabase (paso 3.3).
- **Los cambios no se ven tras desplegar:** recarga dos veces; el service worker nuevo toma el control en la siguiente carga.
- **`npm run check` falla en `test:db`:** usa Node ≥ 20.9 y ejecuta `npm install` otra vez.
