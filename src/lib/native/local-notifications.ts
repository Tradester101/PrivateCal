import { BUILT_IN_SOUNDS } from "@/lib/sounds";
import { channelIdFor, planNativeNotifications, type NativeItem } from "./schedule";
import type { ActivityType, CalendarEvent, Preferences, Reminder } from "@/lib/types";

type Snapshot = { events: CalendarEvent[]; reminders: Reminder[]; activityTypes: ActivityType[]; prefs: Preferences };

/** true solo dentro del APK de Capacitor (WebView nativo). */
export function isNativeApp(): boolean {
  if (typeof window === "undefined") return false;
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return Boolean(cap?.isNativePlatform?.());
}

let channelsReady = false;

async function loadPlugin() {
  const { LocalNotifications } = await import("@capacitor/local-notifications");
  return LocalNotifications;
}

/** Un canal por sonido integrado; los archivos viven en android/app/src/main/res/raw. */
async function ensureChannels(): Promise<void> {
  if (channelsReady) return;
  const plugin = await loadPlugin();
  for (const s of BUILT_IN_SOUNDS) {
    await plugin.createChannel({
      id: channelIdFor(s.key),
      name: `Recordatorios · ${s.label}`,
      description: `Avisos de eventos con el sonido ${s.label}`,
      importance: 5,
      visibility: 1,
      sound: `${s.key}.wav`,
      vibration: true,
    });
  }
  channelsReady = true;
}

/** Pide permiso de notificaciones (Android 13+). Devuelve true si quedó concedido. */
export async function requestNativePermission(): Promise<boolean> {
  if (!isNativeApp()) return false;
  const plugin = await loadPlugin();
  const current = await plugin.checkPermissions();
  if (current.display === "granted") return true;
  return (await plugin.requestPermissions()).display === "granted";
}

/**
 * Reemplaza TODAS las notificaciones pendientes por el plan actual. Es idempotente: los ids son estables,
 * así que ejecutarla varias veces no duplica avisos y los eventos borrados o editados dejan de sonar.
 */
export async function syncNativeNotifications(snapshot: Snapshot, now = new Date()): Promise<NativeItem[]> {
  if (!isNativeApp()) return [];
  const plugin = await loadPlugin();
  if ((await plugin.checkPermissions()).display !== "granted") return [];
  await ensureChannels();

  const pending = await plugin.getPending();
  if (pending.notifications.length) await plugin.cancel({ notifications: pending.notifications.map((n) => ({ id: n.id })) });

  const items = planNativeNotifications(snapshot, now);
  if (items.length) {
    await plugin.schedule({
      notifications: items.map((i) => ({
        id: i.id,
        title: i.title,
        body: i.body,
        channelId: i.channelId,
        schedule: { at: i.at, allowWhileIdle: true },
        smallIcon: "ic_stat_privatecal",
        iconColor: "#6D5BD0",
      })),
    });
  }
  return items;
}
