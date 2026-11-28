import { firesInWindow } from "@/lib/reminders";
import { resolveSoundKey } from "@/lib/sounds";
import { describeOffset } from "@/lib/reminders";
import { formatTimeRange } from "@/lib/calendar";
import type { ActivityType, CalendarEvent, Preferences, Reminder } from "@/lib/types";

export type NativeItem = {
  /** Entero positivo de 31 bits, estable para (recordatorio, ocurrencia): reprogramar no duplica. */
  id: number;
  title: string;
  body: string;
  at: Date;
  /** Canal de Android; el sonido va asociado al canal (Android 8+). */
  channelId: string;
};

export const NATIVE_HORIZON_DAYS = 14;
/** Android limita las alarmas pendientes por app (~500); nos quedamos muy por debajo. */
export const NATIVE_MAX_ITEMS = 60;

export const channelIdFor = (soundKey: string) => `pc_${soundKey}`;

/** Hash FNV-1a de 32 bits → entero positivo de 31 bits. */
export function nativeId(key: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) & 0x7fffffff || 1;
}

/**
 * Próximos avisos del canal "app" a programar como notificaciones nativas.
 * El sonido propio (subido a Storage) no puede empaquetarse en res/raw, así que usa el integrado "minimal".
 */
export function planNativeNotifications(
  input: { events: CalendarEvent[]; reminders: Reminder[]; activityTypes: ActivityType[]; prefs: Preferences },
  now: Date,
  horizonDays = NATIVE_HORIZON_DAYS,
  max = NATIVE_MAX_ITEMS,
): NativeItem[] {
  const to = new Date(now.getTime() + horizonDays * 86_400_000);
  const fires = firesInWindow(input.events, input.reminders.filter((r) => r.channel === "app"), now, to).slice(0, max);
  return fires.map((f) => {
    const start = new Date(f.occurrenceStart);
    const end = new Date(start.getTime() + (new Date(f.event.end).getTime() - new Date(f.event.start).getTime()));
    const type = input.activityTypes.find((t) => t.id === f.event.activityTypeId);
    const key = resolveSoundKey({ reminder: f.reminder.sound, type: type?.defaultSound, global: input.prefs.defaultSound, hasCustom: false });
    const when = f.reminder.offsetMinutes === 0 ? "Ahora" : describeOffset(f.reminder.offsetMinutes).replace(" antes", "");
    return {
      id: nativeId(`${f.reminder.id}@${f.occurrenceStart}`),
      title: f.event.title,
      body: `${when} · ${formatTimeRange(start, end)}`,
      at: f.fireAt,
      channelId: channelIdFor(key === "custom" ? "minimal" : key),
    };
  });
}
