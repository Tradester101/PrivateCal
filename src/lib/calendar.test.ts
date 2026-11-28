import { describe, expect, it } from "vitest";
import { expandOccurrences, formatTimeRange, segmentsForDay } from "./calendar";
import { applyDelete, applyTimeChange } from "./event-ops";
import { expandRule, fromRRule, toRRule, NO_RECURRENCE } from "./recurrence";
import type { CalendarEvent } from "./types";

const ev = (p: Partial<CalendarEvent>): CalendarEvent => ({
  id: "e1",
  title: "Test",
  description: "",
  location: "",
  workplaceId: null,
  activityTypeId: null,
  start: new Date(2026, 10, 27, 19).toISOString(),
  end: new Date(2026, 10, 28, 7).toISOString(),
  allDay: false,
  recurrence: null,
  exdates: [],
  checklist: [],
  status: "scheduled",
  createdAt: "",
  updatedAt: "",
  ...p,
});

describe("guardias nocturnas", () => {
  it("se dividen en dos días sin perder minutos", () => {
    const occs = expandOccurrences([ev({})], new Date(2026, 10, 26), new Date(2026, 10, 30));
    const d1 = segmentsForDay(occs, new Date(2026, 10, 27));
    const d2 = segmentsForDay(occs, new Date(2026, 10, 28));
    expect(d1[0].top).toBe(19 * 60);
    expect(d1[0].height).toBe(5 * 60);
    expect(d1[0].continuesAfter).toBe(true);
    expect(d2[0].top).toBe(0);
    expect(d2[0].height).toBe(7 * 60);
    expect(d2[0].continuesBefore).toBe(true);
    expect(d1[0].height + d2[0].height).toBe(12 * 60);
  });
  it("formatea el rango con (+1)", () => {
    expect(formatTimeRange(new Date(2026, 10, 27, 19), new Date(2026, 10, 28, 7))).toBe("19:00 – 07:00 (+1)");
  });
});

describe("recurrencias", () => {
  it("diaria: una guardia cada día aparece en el día siguiente por la cola", () => {
    const occs = expandOccurrences(
      [ev({ recurrence: "FREQ=DAILY" })],
      new Date(2026, 11, 3),
      new Date(2026, 11, 4),
    );
    // Cola de la guardia del 2 (00:00–07:00) + guardia del 3 (19:00–24:00)
    expect(occs).toHaveLength(2);
  });
  it("semanal L/X/V", () => {
    const e = ev({ start: new Date(2026, 10, 23, 6).toISOString(), end: new Date(2026, 10, 23, 7).toISOString(), recurrence: "FREQ=WEEKLY;BYDAY=MO,WE,FR" });
    const occs = expandOccurrences([e], new Date(2026, 10, 23), new Date(2026, 10, 30));
    expect(occs.map((o) => o.start.getDay())).toEqual([1, 3, 5]);
  });
  it("COUNT limita las repeticiones", () => {
    const starts = expandRule("FREQ=DAILY;COUNT=3", new Date(2026, 0, 1, 8), 3600000, new Date(2026, 0, 1), new Date(2026, 1, 1));
    expect(starts).toHaveLength(3);
  });
  it("cada N días", () => {
    const starts = expandRule("FREQ=DAILY;INTERVAL=4", new Date(2026, 0, 1, 8), 3600000, new Date(2026, 0, 1), new Date(2026, 0, 14));
    expect(starts.map((d) => d.getDate())).toEqual([1, 5, 9, 13]);
  });
  it("mensual omite meses sin ese día", () => {
    const starts = expandRule("FREQ=MONTHLY;BYMONTHDAY=31", new Date(2026, 0, 31, 8), 3600000, new Date(2026, 0, 1), new Date(2026, 4, 1));
    expect(starts.map((d) => d.getMonth())).toEqual([0, 2]);
  });
  it("ida y vuelta toRRule/fromRRule", () => {
    const start = new Date(2026, 10, 23, 8);
    for (const kind of ["daily", "weekly", "biweekly", "monthly"] as const) {
      const rule = toRRule({ ...NO_RECURRENCE, kind }, start);
      expect(fromRRule(rule, start).kind).toBe(kind);
    }
  });
});

describe("edición de series", () => {
  const series = ev({
    start: new Date(2026, 10, 23, 8).toISOString(),
    end: new Date(2026, 10, 23, 9).toISOString(),
    recurrence: "FREQ=DAILY",
  });
  const occ = expandOccurrences([series], new Date(2026, 10, 25), new Date(2026, 10, 26))[0];

  it("'solo esta' excluye la ocurrencia y crea un evento suelto", () => {
    const out = applyTimeChange([series], occ, { start: new Date(2026, 10, 25, 10), end: new Date(2026, 10, 25, 11) }, "this");
    expect(out).toHaveLength(2);
    expect(out[0].exdates).toHaveLength(1);
    expect(out[1].recurrence).toBeNull();
  });
  it("'toda la serie' desplaza todas", () => {
    const out = applyTimeChange([series], occ, { start: new Date(2026, 10, 25, 10), end: new Date(2026, 10, 25, 11) }, "all");
    expect(new Date(out[0].start).getHours()).toBe(10);
    expect(new Date(out[0].start).getDate()).toBe(23);
  });
  it("borrar 'solo esta' conserva la serie", () => {
    expect(applyDelete([series], occ, "this")[0].exdates).toHaveLength(1);
    expect(applyDelete([series], occ, "all")).toHaveLength(0);
  });
});

describe("solapes", () => {
  it("dos eventos simultáneos usan dos columnas", () => {
    const a = ev({ id: "a", start: new Date(2026, 10, 27, 9).toISOString(), end: new Date(2026, 10, 27, 10).toISOString() });
    const b = ev({ id: "b", start: new Date(2026, 10, 27, 9, 30).toISOString(), end: new Date(2026, 10, 27, 10, 30).toISOString() });
    const occs = expandOccurrences([a, b], new Date(2026, 10, 27), new Date(2026, 10, 28));
    const segs = segmentsForDay(occs, new Date(2026, 10, 27));
    expect(segs.map((s) => s.cols)).toEqual([2, 2]);
    expect(new Set(segs.map((s) => s.col)).size).toBe(2);
  });
});
