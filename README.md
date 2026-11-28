# PrivateCal

Agenda personal y profesional: calendario multidispositivo para actividades médicas y personales.

## Requisitos
- Node.js 20.9 o superior
- npm
- Proyecto Supabase (para sincronización y autenticación, fase 2)

## Desarrollo local
```bash
npm install
cp .env.example .env.local
npm run dev
```
Abrir http://localhost:3000.

## Verificación
```bash
npm run typecheck
npm run build
```

## GitHub y Vercel
1. Crear un repositorio GitHub vacío llamado `PrivateCal`.
2. Descomprimir este proyecto y ejecutar `git init`, `git add .`, `git commit -m "chore: initial PrivateCal scaffold"`.
3. Conectar el repositorio desde Vercel e importar el proyecto como Next.js.
4. Configurar las variables de `.env.example` en Vercel.
5. Desplegar. El cron de Vercel requiere plan compatible y `CRON_SECRET` en producción.

## Android APK (fase de empaquetado)
```bash
npm install @capacitor/cli
npx cap add android
npm run build
npx cap sync android
npx cap open android
```
En Android Studio: Build > Generate Signed Bundle / APK > APK. La salida debug puede generarse desde Build > Build Bundle(s) / APK(s) > Build APK(s).

## Estado de implementación
- Fase 1 inicial: interfaz responsive, vistas Día/3 días/Semana/Mes/Agenda, alta/edición/eliminación de eventos, lugares, tipos, filtros, temas y persistencia local.
- Fase 2: migración SQL inicial preparada; autenticación y sincronización remota pendientes de configuración de credenciales.
- Fases 3–4: proveedores de mensajería y notificaciones nativas se incorporan tras configurar sus credenciales y probar despliegue.

No se envían mensajes externos ni se ejecutan recordatorios remotos en esta base inicial. No introduzcas secretos en el frontend.
