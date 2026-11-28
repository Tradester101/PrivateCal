/**
 * Operaciones puras sobre eventos y series. Separadas del store para poder probarlas.
 * "scope" indica si un cambio aplica solo a una ocurrencia o a toda la serie.
 */
import { shiftRRule } from "./recurrence";
import { uid } from "./calendar";
import type { CalendarEvent, Occurrence } from "./types";

export type Scope = "this" | "all";

export type TimeChange = { start: Date; end: Date };

/** El evento original (de la serie) puede estar en otro día que la ocurrencia tocada. */
const seriesStart = (e: CalendarEvent) => new Date(e.start);

/**
 * Mueve/redimensiona una ocurrencia.
 * - Evento simple: cambia directamente.
 * - Serie + "all": desplaza la serie entera por el mismo delta (y ajusta BYDAY/BYMONTHDAY).
 * - Serie + "this": excluye la ocurrencia (EXDATE) y crea un evento suelto con el nuevo horario.
 */
export function applyTimeChange(
  events: CalendarEvent[],
  occ: Occurrence,
  change: TimeChange,
  scope: Scope,
  nowIso = new Date().toISOString(),
): CalendarEvent[] {
  const { event } = occ;
  if (!event.recurrence) {
    return events.map((e) =>
      e.id === event.id ? { ...e, start: change.start.toISOString(), end: change.end.toISOString(), updatedAt: nowIso } : e,
    );
  }
  if (scope === "all") {
    const origStart = seriesStart(event);
    const startDelta = change.start.getTime() - occ.start.getTime();
    const newSeriesStart = new Date(origStart.getTime() + startDelta);
    const newDuration = change.end.getTime() - change.start.getTime();
    const newEnd = new Date(newSeriesStart.getTime() + newDuration);
    const exShift = (iso: string) => new Date(new Date(iso).getTime() + startDelta).toISOString();
    return events.map((e) =>
      e.id === event.id
        ? {
            ...e,
            start: newSeriesStart.toISOString(),
            end: newEnd.toISOString(),
            recurrence: shiftRRule(event.recurrence!, origStart, newSeriesStart),
            exdates: e.exdates.map(exShift),
            updatedAt: nowIso,
          }
        : e,
    );
  }
  const detached: CalendarEvent = {
    ...event,
    id: uid(),
    start: change.start.toISOString(),
    end: change.end.toISOString(),
    recurrence: null,
    exdates: [],
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  return [
    ...events.map((e) =>
      e.id === event.id ? { ...e, exdates: [...e.exdates, occ.start.toISOString()], updatedAt: nowIso } : e,
    ),
    detached,
  ];
}

/** Borra una ocurrencia (EXDATE) o toda la serie / el evento. */
export function applyDelete(events: CalendarEvent[], occ: Occurrence, scope: Scope, nowIso = new Date().toISOString()): CalendarEvent[] {
  const { event } = occ;
  if (!event.recurrence || scope === "all") return events.filter((e) => e.id !== event.id);
  return events.map((e) =>
    e.id === event.id ? { ...e, exdates: [...e.exdates, occ.start.toISOString()], updatedAt: nowIso } : e,
  );
}

/**
 * Guarda los cambios del editor sobre una ocurrencia.
 * `patch` trae todos los campos editables (incluidos start/end de la ocurrencia y la nueva recurrencia).
 */
export type EventPatch = Omit<CalendarEvent, "id" | "exdates" | "createdAt" | "updatedAt">;

export function applyEdit(
  events: CalendarEvent[],
  occ: Occurrence,
  patch: EventPatch,
  scope: Scope,
  nowIso = new Date().toISOString(),
): CalendarEvent[] {
  const { event } = occ;
  if (!event.recurrence || scope === "all") {
    // Si se edita una ocurrencia de una serie con "toda la serie", el cambio de horario se aplica como delta.
    if (event.recurrence) {
      const origStart = seriesStart(event);
      const delta = patch.start.localeCompare(occ.start.toISOString()) === 0 ? 0 : new Date(patch.start).getTime() - occ.start.getTime();
      const newStart = new Date(origStart.getTime() + delta);
      const duration = new Date(patch.end).getTime() - new Date(patch.start).getTime();
      const recurrenceChanged = patch.recurrence !== event.recurrence;
      return events.map((e) =>
        e.id === event.id
          ? {
              ...e,
              ...patch,
              start: newStart.toISOString(),
              end: new Date(newStart.getTime() + duration).toISOString(),
              recurrence: recurrenceChanged ? patch.recurrence : delta ? shiftRRule(event.recurrence!, origStart, newStart) : event.recurrence,
              exdates: recurrenceChanged ? [] : e.exdates.map((x) => new Date(new Date(x).getTime() + delta).toISOString()),
              updatedAt: nowIso,
            }
          : e,
      );
    }
    return events.map((e) => (e.id === event.id ? { ...e, ...patch, updatedAt: nowIso } : e));
  }
  const detached: CalendarEvent = {
    ...patch,
    recurrence: null,
    id: uid(),
    exdates: [],
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  return [
    ...events.map((e) =>
      e.id === event.id ? { ...e, exdates: [...e.exdates, occ.start.toISOString()], updatedAt: nowIso } : e,
    ),
    detached,
  ];
}
