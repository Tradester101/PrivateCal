import { describe, expect, it } from "vitest";
import { firesInWindow } from "./reminders";
import type { CalendarEvent, Reminder } from "./types";

const base: CalendarEvent = {
  id: "e1", title: "Cirugía", description: "", location: "", workplaceId: null, activityTypeId: null,
  start: "2026-03-02T13:00:00.000Z", end: "2026-03-02T15:00:00.000Z", allDay: false, recurrence: null, exdates: [],
  checklist: [], status: "scheduled", createdAt: "x", updatedAt: "x",
};
const rule = (offset: number, id = `r${offset}`, channel: Reminder["channel"] = "whatsapp"): Reminder => ({ id, eventId: "e1", offsetMinutes: offset, channel, sound: null });
const T = (s: string) => new Date(s);

describe("firesInWindow", () => {
  it("dispara en (from, to] según el desfase", () => {
    const f = firesInWindow([base], [rule(30)], T("2026-03-02T12:20:00Z"), T("2026-03-02T12:31:00Z"));
    expect(f).toHaveLength(1);
    expect(f[0].fireAt.toISOString()).toBe("2026-03-02T12:30:00.000Z");
    expect(f[0].occurrenceStart).toBe("2026-03-02T13:00:00.000Z");
  });
  it("los límites son (abierto, cerrado]", () => {
    expect(firesInWindow([base], [rule(30)], T("2026-03-02T12:30:00Z"), T("2026-03-02T12:40:00Z"))).toHaveLength(0);
    expect(firesInWindow([base], [rule(30)], T("2026-03-02T12:00:00Z"), T("2026-03-02T12:30:00Z"))).toHaveLength(1);
  });
  it("varios desfases de un mismo evento", () => {
    const f = firesInWindow([base], [rule(0), rule(60), rule(1440)], T("2026-03-01T00:00:00Z"), T("2026-03-02T14:00:00Z"));
    expect(f.map((x) => x.reminder.offsetMinutes)).toEqual([1440, 60, 0]);
  });
  it("series: una ocurrencia por semana, respetando exclusiones", () => {
    const serie = { ...base, recurrence: "FREQ=WEEKLY;BYDAY=MO", exdates: ["2026-03-09T13:00:00.000Z"] };
    const f = firesInWindow([serie], [rule(15)], T("2026-03-01T00:00:00Z"), T("2026-03-24T00:00:00Z"));
    expect(f.map((x) => x.occurrenceStart)).toEqual(["2026-03-02T13:00:00.000Z", "2026-03-16T13:00:00.000Z", "2026-03-23T13:00:00.000Z"]);
  });
  it("omite eventos cancelados y completados", () => {
    for (const status of ["cancelled", "completed"] as const) {
      expect(firesInWindow([{ ...base, status }], [rule(0)], T("2026-03-02T12:00:00Z"), T("2026-03-02T14:00:00Z"))).toHaveLength(0);
    }
  });
  it("un evento largo que ya empezó no vuelve a avisar", () => {
    expect(firesInWindow([base], [rule(0)], T("2026-03-02T13:05:00Z"), T("2026-03-02T14:00:00Z"))).toHaveLength(0);
  });
});
