import { expandOccurrences } from "./calendar";
import type { CalendarEvent, Reminder } from "./types";

export type Fire = {
  reminder: Reminder;
  event: CalendarEvent;
  /** Inicio de la ocurrencia a la que avisa (ISO). Junto con el recordatorio identifica el aviso de forma única. */
  occurrenceStart: string;
  fireAt: Date;
};

/** Opciones del selector de la interfaz. */
export const OFFSET_OPTIONS: { value: number; label: string }[] = [
  { value: 0, label: "A la hora del evento" },
  { value: 5, label: "5 min antes" },
  { value: 10, label: "10 min antes" },
  { value: 15, label: "15 min antes" },
  { value: 30, label: "30 min antes" },
  { value: 60, label: "1 hora antes" },
  { value: 120, label: "2 horas antes" },
  { value: 360, label: "6 horas antes" },
  { value: 1440, label: "1 día antes" },
  { value: 2880, label: "2 días antes" },
];

export function describeOffset(minutes: number): string {
  const known = OFFSET_OPTIONS.find((o) => o.value === minutes);
  if (known) return known.label;
  if (minutes % 1440 === 0) return `${minutes / 1440} días antes`;
  if (minutes % 60 === 0) return `${minutes / 60} h antes`;
  return `${minutes} min antes`;
}

/**
 * Avisos cuyo momento de disparo (inicio − desfase) cae en (from, to].
 * Expande las recurrencias, respeta exclusiones y omite eventos cancelados o completados.
 * Es la ÚNICA fuente de verdad para la app (avisos locales) y para el cron del servidor.
 */
export function firesInWindow(events: CalendarEvent[], reminders: Reminder[], from: Date, to: Date): Fire[] {
  const byEvent = new Map<string, Reminder[]>();
  for (const r of reminders) byEvent.set(r.eventId, [...(byEvent.get(r.eventId) ?? []), r]);

  const out: Fire[] = [];
  for (const event of events) {
    const rules = byEvent.get(event.id);
    if (!rules?.length || event.status !== "scheduled") continue;
    const minOff = Math.min(...rules.map((r) => r.offsetMinutes));
    const maxOff = Math.max(...rules.map((r) => r.offsetMinutes));
    const rangeStart = new Date(from.getTime() + minOff * 60_000);
    const rangeEnd = new Date(to.getTime() + maxOff * 60_000 + 1);
    for (const occ of expandOccurrences([event], rangeStart, rangeEnd)) {
      for (const reminder of rules) {
        const fireAt = new Date(occ.start.getTime() - reminder.offsetMinutes * 60_000);
        if (fireAt > from && fireAt <= to) out.push({ reminder, event, occurrenceStart: occ.start.toISOString(), fireAt });
      }
    }
  }
  return out.sort((a, b) => a.fireAt.getTime() - b.fireAt.getTime());
}
