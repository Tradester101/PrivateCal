import {
  addDays,
  addMonths,
  addWeeks,
  format,
  isSameDay,
  isSameMonth,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import { es } from "date-fns/locale";
import { expandRule } from "./recurrence";
import type { CalendarEvent, Occurrence, ViewMode } from "./types";

export const MINUTES_PER_DAY = 24 * 60;
export const SNAP_MINUTES = 15;
const WEEK = { weekStartsOn: 1 as const };

/* ------------------------------------------------------------------ */
/* Rango visible por vista                                              */
/* ------------------------------------------------------------------ */

export const AGENDA_DAYS = 14;

export function viewRange(view: ViewMode, date: Date): { start: Date; end: Date; days: Date[] } {
  let start: Date;
  let count: number;
  switch (view) {
    case "day":
      start = startOfDay(date);
      count = 1;
      break;
    case "three":
      start = startOfDay(date);
      count = 3;
      break;
    case "week":
      start = startOfWeek(date, WEEK);
      count = 7;
      break;
    case "month":
      start = startOfWeek(startOfMonth(date), WEEK);
      count = 42;
      break;
    case "agenda":
      start = startOfDay(date);
      count = AGENDA_DAYS;
      break;
  }
  const days = Array.from({ length: count }, (_, i) => addDays(start, i));
  return { start, end: addDays(start, count), days };
}

export function shiftPeriod(view: ViewMode, date: Date, dir: 1 | -1): Date {
  switch (view) {
    case "day":
      return addDays(date, dir);
    case "three":
      return addDays(date, 3 * dir);
    case "week":
      return addWeeks(date, dir);
    case "month":
      return addMonths(date, dir);
    case "agenda":
      return addDays(date, AGENDA_DAYS * dir);
  }
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Título sin año para espacios estrechos (móvil). */
export function periodTitleShort(view: ViewMode, date: Date): string {
  const { days } = viewRange(view, date);
  const first = days[0];
  const last = days[days.length - 1];
  if (view === "day") return cap(format(date, "EEE d MMM", { locale: es }));
  if (view === "month") return cap(format(date, "MMMM", { locale: es }));
  if (isSameMonth(first, last)) return `${format(first, "d")}–${format(last, "d")} ${format(last, "MMM", { locale: es })}`;
  return `${format(first, "d MMM", { locale: es })} – ${format(last, "d MMM", { locale: es })}`;
}

export function periodTitle(view: ViewMode, date: Date): string {
  const { days } = viewRange(view, date);
  const first = days[0];
  const last = days[days.length - 1];
  if (view === "day") return cap(format(date, "EEEE d 'de' MMMM", { locale: es }));
  if (view === "month") return cap(format(date, "MMMM yyyy", { locale: es }));
  if (isSameMonth(first, last)) {
    return `${format(first, "d")}–${format(last, "d")} ${format(last, "MMM yyyy", { locale: es })}`;
  }
  return `${format(first, "d MMM", { locale: es })} – ${format(last, "d MMM yyyy", { locale: es })}`;
}

/* ------------------------------------------------------------------ */
/* Ocurrencias                                                          */
/* ------------------------------------------------------------------ */

export const occurrenceKey = (eventId: string, start: Date | string) =>
  `${eventId}@${typeof start === "string" ? start : start.toISOString()}`;

/** Expande eventos (y sus recurrencias) a ocurrencias que tocan [rangeStart, rangeEnd). */
export function expandOccurrences(events: CalendarEvent[], rangeStart: Date, rangeEnd: Date): Occurrence[] {
  const out: Occurrence[] = [];
  for (const event of events) {
    const start = new Date(event.start);
    const end = new Date(event.end);
    const duration = Math.max(0, end.getTime() - start.getTime());
    if (!event.recurrence) {
      if (start < rangeEnd && end > rangeStart) {
        out.push({ key: occurrenceKey(event.id, start), event, start, end, isRecurring: false });
      }
      continue;
    }
    const excluded = new Set(event.exdates);
    for (const s of expandRule(event.recurrence, start, duration, rangeStart, rangeEnd)) {
      const iso = s.toISOString();
      if (excluded.has(iso)) continue;
      const e = new Date(s.getTime() + duration);
      if (s < rangeEnd && e > rangeStart) {
        out.push({ key: occurrenceKey(event.id, iso), event, start: s, end: e, isRecurring: true });
      }
    }
  }
  return out.sort((a, b) => a.start.getTime() - b.start.getTime() || b.end.getTime() - a.end.getTime());
}

/** Ocurrencias que tocan un día concreto (incluye guardias que vienen del día anterior). */
export function occurrencesOnDay(occs: Occurrence[], day: Date): Occurrence[] {
  const dayStart = startOfDay(day);
  const dayEnd = addDays(dayStart, 1);
  return occs.filter((o) => o.start < dayEnd && o.end > dayStart);
}

/* ------------------------------------------------------------------ */
/* Segmentos de la grilla horaria                                       */
/* ------------------------------------------------------------------ */

export type DaySegment = {
  occ: Occurrence;
  /** Minutos desde la medianoche del día. */
  top: number;
  height: number;
  /** El evento empezó el día anterior (p. ej. guardia de 19:00 a 07:00). */
  continuesBefore: boolean;
  /** El evento sigue al día siguiente. */
  continuesAfter: boolean;
  col: number;
  cols: number;
};

const MIN_VISUAL_MINUTES = 20;

/**
 * Corta cada ocurrencia con hora al día indicado y calcula columnas para eventos
 * que se solapan. Un evento de 19:00 a 07:00 produce un segmento 19:00–24:00 hoy
 * y otro 00:00–07:00 mañana.
 */
export function segmentsForDay(occs: Occurrence[], day: Date): DaySegment[] {
  const dayStart = startOfDay(day);
  const dayEnd = addDays(dayStart, 1);
  const segs: DaySegment[] = [];
  for (const occ of occs) {
    if (occ.event.allDay) continue;
    if (!(occ.start < dayEnd && occ.end > dayStart)) continue;
    const s = occ.start < dayStart ? dayStart : occ.start;
    const e = occ.end > dayEnd ? dayEnd : occ.end;
    const top = (s.getTime() - dayStart.getTime()) / 60000;
    const height = Math.max(0, (e.getTime() - s.getTime()) / 60000);
    if (height === 0) continue;
    segs.push({
      occ,
      top,
      height,
      continuesBefore: occ.start < dayStart,
      continuesAfter: occ.end > dayEnd,
      col: 0,
      cols: 1,
    });
  }
  return layoutColumns(segs);
}

export function layoutColumns(segs: DaySegment[]): DaySegment[] {
  const sorted = [...segs].sort((a, b) => a.top - b.top || b.height - a.height);
  let cluster: DaySegment[] = [];
  let columnEnds: number[] = [];
  let clusterEnd = -Infinity;
  const flush = () => {
    for (const s of cluster) s.cols = columnEnds.length;
    cluster = [];
    columnEnds = [];
  };
  for (const seg of sorted) {
    const visualEnd = seg.top + Math.max(seg.height, MIN_VISUAL_MINUTES);
    if (seg.top >= clusterEnd) {
      flush();
      clusterEnd = -Infinity;
    }
    let col = columnEnds.findIndex((end) => end <= seg.top);
    if (col === -1) {
      col = columnEnds.length;
      columnEnds.push(visualEnd);
    } else {
      columnEnds[col] = visualEnd;
    }
    seg.col = col;
    cluster.push(seg);
    clusterEnd = Math.max(clusterEnd, visualEnd);
  }
  flush();
  return sorted;
}

/* ------------------------------------------------------------------ */
/* Utilidades                                                           */
/* ------------------------------------------------------------------ */

export const snap = (minutes: number, step = SNAP_MINUTES) => Math.round(minutes / step) * step;

export const toLocalInput = (d: Date) => format(d, "yyyy-MM-dd'T'HH:mm");
export const toDateInput = (d: Date) => format(d, "yyyy-MM-dd");

/** Interpreta "yyyy-MM-ddTHH:mm" o "yyyy-MM-dd" como hora local. */
export function fromLocalInput(value: string): Date {
  const [datePart, timePart = "00:00"] = value.split("T");
  const [y, m, d] = datePart.split("-").map(Number);
  const [h, mi] = timePart.split(":").map(Number);
  return new Date(y, m - 1, d, h || 0, mi || 0, 0, 0);
}

export function formatTime(d: Date) {
  return format(d, "HH:mm");
}

/** "19:00 – 07:00 (+1)" para eventos que terminan otro día. */
export function formatTimeRange(start: Date, end: Date, allDay = false): string {
  if (allDay) return "Todo el día";
  const days = Math.round((startOfDay(end).getTime() - startOfDay(start).getTime()) / 86400000);
  const endsAtMidnight = end.getHours() === 0 && end.getMinutes() === 0 && days === 1;
  const suffix = days > 0 && !endsAtMidnight ? ` (+${days})` : "";
  return `${formatTime(start)} – ${endsAtMidnight ? "24:00" : formatTime(end)}${suffix}`;
}

export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

export const isToday = (d: Date) => isSameDay(d, new Date());

export function uid(): string {
  // crypto.randomUUID no existe en contextos http sin TLS (p. ej. probar desde el teléfono por IP local).
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
