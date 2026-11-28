/**
 * Recurrencias como subconjunto de RRULE (RFC 5545):
 *   FREQ=DAILY|WEEKLY|MONTHLY, INTERVAL, BYDAY (semanal), BYMONTHDAY (mensual),
 *   UNTIL (UTC) y COUNT.
 * Las horas se calculan en hora local "de pared": una guardia a las 19:00 sigue a las
 * 19:00 en todas las repeticiones.
 */
import { differenceInCalendarDays, differenceInCalendarWeeks, startOfWeek } from "date-fns";

export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6; // 0 = domingo (como Date.getDay)

export type RecurrenceKind =
  | "none"
  | "daily"
  | "weekdays"
  | "weekly"
  | "biweekly"
  | "monthly"
  | "everyN";

export type RecurrenceEnd =
  | { type: "never" }
  | { type: "until"; date: string } // yyyy-MM-dd local, inclusive
  | { type: "count"; count: number };

export type RecurrenceSpec = {
  kind: RecurrenceKind;
  /** Para "everyN": cada cuántos días. */
  interval: number;
  /** Para "weekdays": días de la semana elegidos. */
  byDay: Weekday[];
  end: RecurrenceEnd;
};

export type ParsedRule = {
  freq: "DAILY" | "WEEKLY" | "MONTHLY";
  interval: number;
  byDay: Weekday[];
  byMonthDay: number | null;
  until: Date | null;
  count: number | null;
};

const DAY_CODES = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"] as const;
const MAX_ITERATIONS = 20000;

export const NO_RECURRENCE: RecurrenceSpec = {
  kind: "none",
  interval: 2,
  byDay: [],
  end: { type: "never" },
};

const pad = (n: number, len = 2) => String(n).padStart(len, "0");

function formatUntil(localDate: string): string {
  const [y, m, d] = localDate.split("-").map(Number);
  const endOfDay = new Date(y, m - 1, d, 23, 59, 59);
  return (
    `${endOfDay.getUTCFullYear()}${pad(endOfDay.getUTCMonth() + 1)}${pad(endOfDay.getUTCDate())}` +
    `T${pad(endOfDay.getUTCHours())}${pad(endOfDay.getUTCMinutes())}${pad(endOfDay.getUTCSeconds())}Z`
  );
}

function parseUntil(value: string): Date | null {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(value);
  if (!m) return null;
  const [, y, mo, d, h = "23", mi = "59", s = "59", z] = m;
  if (z) return new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi, +s));
  return new Date(+y, +mo - 1, +d, +h, +mi, +s);
}

/** Convierte la opción del editor a RRULE. Devuelve null si no se repite. */
export function toRRule(spec: RecurrenceSpec, dtstart: Date): string | null {
  const parts: string[] = [];
  const startDay = DAY_CODES[dtstart.getDay()];
  switch (spec.kind) {
    case "none":
      return null;
    case "daily":
      parts.push("FREQ=DAILY");
      break;
    case "everyN":
      parts.push("FREQ=DAILY", `INTERVAL=${Math.max(1, Math.round(spec.interval))}`);
      break;
    case "weekdays": {
      const days = spec.byDay.length ? [...new Set(spec.byDay)] : [dtstart.getDay() as Weekday];
      const ordered = days.sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
      parts.push("FREQ=WEEKLY", `BYDAY=${ordered.map((d) => DAY_CODES[d]).join(",")}`);
      break;
    }
    case "weekly":
      parts.push("FREQ=WEEKLY", `BYDAY=${startDay}`);
      break;
    case "biweekly":
      parts.push("FREQ=WEEKLY", "INTERVAL=2", `BYDAY=${startDay}`);
      break;
    case "monthly":
      parts.push("FREQ=MONTHLY", `BYMONTHDAY=${dtstart.getDate()}`);
      break;
  }
  if (spec.end.type === "until") parts.push(`UNTIL=${formatUntil(spec.end.date)}`);
  if (spec.end.type === "count") parts.push(`COUNT=${Math.max(1, Math.round(spec.end.count))}`);
  return parts.join(";");
}

export function parseRRule(rule: string): ParsedRule | null {
  const map = new Map<string, string>();
  for (const part of rule.replace(/^RRULE:/i, "").split(";")) {
    const [k, v] = part.split("=");
    if (k && v) map.set(k.trim().toUpperCase(), v.trim().toUpperCase());
  }
  const freq = map.get("FREQ");
  if (freq !== "DAILY" && freq !== "WEEKLY" && freq !== "MONTHLY") return null;
  const interval = Math.max(1, Number.parseInt(map.get("INTERVAL") ?? "1", 10) || 1);
  const byDay = (map.get("BYDAY") ?? "")
    .split(",")
    .map((c) => DAY_CODES.indexOf(c.slice(-2) as (typeof DAY_CODES)[number]))
    .filter((d): d is Weekday => d >= 0);
  const byMonthDayRaw = map.get("BYMONTHDAY");
  const byMonthDay = byMonthDayRaw ? Number.parseInt(byMonthDayRaw, 10) || null : null;
  const untilRaw = map.get("UNTIL");
  const countRaw = map.get("COUNT");
  return {
    freq,
    interval,
    byDay,
    byMonthDay,
    until: untilRaw ? parseUntil(untilRaw) : null,
    count: countRaw ? Math.max(1, Number.parseInt(countRaw, 10) || 1) : null,
  };
}

/** Convierte una RRULE guardada a la opción del editor. */
export function fromRRule(rule: string | null, dtstart: Date): RecurrenceSpec {
  if (!rule) return NO_RECURRENCE;
  const p = parseRRule(rule);
  if (!p) return NO_RECURRENCE;
  let end: RecurrenceEnd = { type: "never" };
  if (p.count) end = { type: "count", count: p.count };
  else if (p.until) {
    const u = p.until;
    end = { type: "until", date: `${u.getFullYear()}-${pad(u.getMonth() + 1)}-${pad(u.getDate())}` };
  }
  const base = { interval: 2, byDay: [] as Weekday[], end };
  if (p.freq === "DAILY") {
    return p.interval === 1 ? { ...base, kind: "daily" } : { ...base, kind: "everyN", interval: p.interval };
  }
  if (p.freq === "MONTHLY") return { ...base, kind: "monthly" };
  const startDay = dtstart.getDay() as Weekday;
  const onlyStartDay = p.byDay.length === 0 || (p.byDay.length === 1 && p.byDay[0] === startDay);
  if (onlyStartDay && p.interval === 1) return { ...base, kind: "weekly" };
  if (onlyStartDay && p.interval === 2) return { ...base, kind: "biweekly" };
  return { ...base, kind: "weekdays", byDay: p.byDay.length ? p.byDay : [startDay] };
}

/** Ajusta BYDAY/BYMONTHDAY cuando toda la serie se mueve a otro día. */
export function shiftRRule(rule: string, oldStart: Date, newStart: Date): string {
  const dayShift = (((newStart.getDay() - oldStart.getDay()) % 7) + 7) % 7;
  return rule
    .split(";")
    .map((part) => {
      const [k, v] = part.split("=");
      if (k?.toUpperCase() === "BYDAY" && v && dayShift) {
        const shifted = v
          .split(",")
          .map((c) => DAY_CODES.indexOf(c.slice(-2).toUpperCase() as (typeof DAY_CODES)[number]))
          .filter((d) => d >= 0)
          .map((d) => (d + dayShift) % 7)
          .sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))
          .map((d) => DAY_CODES[d]);
        return `BYDAY=${shifted.join(",")}`;
      }
      if (k?.toUpperCase() === "BYMONTHDAY") return `BYMONTHDAY=${newStart.getDate()}`;
      return part;
    })
    .join(";");
}

const atTimeOf = (y: number, m: number, d: number, t: Date) =>
  new Date(y, m, d, t.getHours(), t.getMinutes(), t.getSeconds(), t.getMilliseconds());

/**
 * Genera los inicios de las ocurrencias que se solapan con [rangeStart, rangeEnd).
 * `durationMs` permite incluir eventos que empezaron antes del rango (p. ej. una guardia
 * nocturna que inicia el día anterior).
 */
export function expandRule(
  rule: string,
  dtstart: Date,
  durationMs: number,
  rangeStart: Date,
  rangeEnd: Date,
): Date[] {
  const p = parseRRule(rule);
  if (!p) return [dtstart];
  const out: Date[] = [];
  const earliest = rangeStart.getTime() - durationMs;
  let produced = 0;
  let iterations = 0;

  // Devuelve false cuando hay que detener la generación.
  const consider = (s: Date): boolean => {
    if (s < dtstart) return true;
    if (p.until && s > p.until) return false;
    if (p.count !== null && produced >= p.count) return false;
    if (s >= rangeEnd) return false;
    produced++;
    if (s.getTime() > earliest) out.push(s);
    return true;
  };

  if (p.freq === "DAILY") {
    const durDays = Math.ceil(durationMs / 86400000);
    const diff = differenceInCalendarDays(rangeStart, dtstart) - durDays - 1;
    // Cada paso produce exactamente una ocurrencia, así que se puede saltar adelante.
    const k0 = Math.max(0, Math.floor(diff / p.interval));
    produced = k0;
    for (let k = k0; iterations++ < MAX_ITERATIONS; k++) {
      const s = atTimeOf(dtstart.getFullYear(), dtstart.getMonth(), dtstart.getDate() + k * p.interval, dtstart);
      if (!consider(s)) break;
    }
    return out;
  }

  if (p.freq === "WEEKLY") {
    const days = (p.byDay.length ? p.byDay : [dtstart.getDay() as Weekday])
      .map((d) => (d + 6) % 7) // lunes = 0
      .sort((a, b) => a - b);
    const week0 = startOfWeek(dtstart, { weekStartsOn: 1 });
    let w0 = 0;
    if (p.count === null) {
      const durWeeks = Math.ceil(durationMs / (7 * 86400000));
      const diffWeeks = differenceInCalendarWeeks(rangeStart, week0, { weekStartsOn: 1 }) - durWeeks - 1;
      w0 = Math.max(0, Math.floor(diffWeeks / p.interval));
    }
    for (let w = w0; iterations < MAX_ITERATIONS; w++) {
      for (const offset of days) {
        iterations++;
        const s = atTimeOf(week0.getFullYear(), week0.getMonth(), week0.getDate() + w * p.interval * 7 + offset, dtstart);
        if (!consider(s)) return out;
      }
    }
    return out;
  }

  // MONTHLY
  const monthDay = p.byMonthDay ?? dtstart.getDate();
  for (let m = 0; iterations++ < MAX_ITERATIONS; m++) {
    const month = dtstart.getMonth() + m * p.interval;
    const s = atTimeOf(dtstart.getFullYear(), month, monthDay, dtstart);
    // Meses sin ese día (p. ej. 31 en abril) se omiten, como indica RFC 5545.
    if (s.getDate() !== monthDay) continue;
    if (!consider(s)) break;
  }
  return out;
}

const WEEKDAY_NAMES = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

/** Texto legible en español, p. ej. "Cada semana los lunes y miércoles". */
export function describeRRule(rule: string | null, dtstart: Date): string {
  if (!rule) return "No se repite";
  const spec = fromRRule(rule, dtstart);
  const names = (days: Weekday[]) => {
    const list = [...days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => WEEKDAY_NAMES[d]);
    return list.length > 1 ? `${list.slice(0, -1).join(", ")} y ${list.at(-1)}` : (list[0] ?? "");
  };
  let text: string;
  switch (spec.kind) {
    case "daily":
      text = "Todos los días";
      break;
    case "everyN":
      text = `Cada ${spec.interval} días`;
      break;
    case "weekdays":
      text = `Cada semana: ${names(spec.byDay)}`;
      break;
    case "weekly":
      text = `Cada semana el ${WEEKDAY_NAMES[dtstart.getDay()]}`;
      break;
    case "biweekly":
      text = `Cada 2 semanas el ${WEEKDAY_NAMES[dtstart.getDay()]}`;
      break;
    case "monthly":
      text = `Cada mes el día ${dtstart.getDate()}`;
      break;
    default:
      return "No se repite";
  }
  if (spec.end.type === "count") text += `, ${spec.end.count} veces`;
  if (spec.end.type === "until") {
    const [y, m, d] = spec.end.date.split("-");
    text += `, hasta el ${d}/${m}/${y}`;
  }
  return text;
}
