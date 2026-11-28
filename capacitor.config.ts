import type { CapacitorConfig } from "@capacitor/cli";

/**
 * El APK carga la app desplegada en Vercel (la app usa rutas /api/*, así que no
 * se exporta como sitio estático). Define CAP_SERVER_URL antes de `npx cap sync`,
 * por ejemplo: CAP_SERVER_URL=https://privatecal.vercel.app npx cap sync android
 */
const serverUrl = process.env.CAP_SERVER_URL;

const config: CapacitorConfig = {
  appId: "com.privatecal.app",
  appName: "PrivateCal",
  webDir: "public",
  ...(serverUrl
    ? { server: { url: serverUrl, cleartext: serverUrl.startsWith("http://") } }
    : {}),
  plugins: {
    LocalNotifications: {
      smallIcon: "ic_stat_icon_config_sample",
      iconColor: "#6D5BD0",
    },
  },
};

export default config;
