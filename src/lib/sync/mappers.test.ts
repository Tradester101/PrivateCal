import { describe, expect, it } from "vitest";
import { isUuid, newUuid, normalizeIds, stableId } from "../ids";
import { createSeedEvents, createSeedTypes, createSeedWorkplaces } from "../seed";
import { eventPayload, eventRowSchema, rowToEvent } from "./mappers";

describe("ids", () => {
  it("newUuid y stableId producen UUID válidos", () => {
    expect(isUuid(newUuid())).toBe(true);
    expect(isUuid(stableId("wp-clinica"))).toBe(true);
  });
  it("stableId es determinista, distinto por entrada e idempotente", () => {
    expect(stableId("wp-clinica")).toBe(stableId("wp-clinica"));
    expect(stableId("wp-clinica")).not.toBe(stableId("wp-casa"));
    const id = newUuid();
    expect(stableId(id)).toBe(id);
    expect(stableId(stableId("x"))).toBe(stableId("x"));
  });
  it("normalizeIds convierte datos antiguos y mantiene las referencias", () => {
    const events = createSeedEvents().map((e) => ({ ...e, id: `id-${e.id}`, workplaceId: "wp-casa", activityTypeId: "at-rutina" }));
    const out = normalizeIds({ events, workplaces: [{ ...createSeedWorkplaces()[0], id: "wp-casa" }], activityTypes: [{ ...createSeedTypes()[0], id: "at-rutina" }] });
    expect(out.events.every((e) => isUuid(e.id) && e.workplaceId === out.workplaces[0].id && e.activityTypeId === out.activityTypes[0].id)).toBe(true);
  });
});

describe("mappers de eventos", () => {
  it("ida y vuelta conserva todos los campos", () => {
    const e = {
      ...createSeedEvents()[3],
      exdates: ["2026-03-09T19:00:00.000Z"],
      recurrence: "FREQ=WEEKLY;BYDAY=MO",
      checklist: [{ id: "1", text: "Ayuno", done: true }],
    };
    const p = eventPayload(e);
    const row = eventRowSchema.parse({ ...p, created_at: e.createdAt, updated_at: e.updatedAt });
    const back = rowToEvent(row);
    expect(back).toMatchObject({ id: e.id, title: e.title, start: e.start, end: e.end, exdates: e.exdates, recurrence: e.recurrence, checklist: e.checklist });
  });
  it("acepta el formato de fecha de PostgREST (+00:00)", () => {
    const e = createSeedEvents()[0];
    const row = eventRowSchema.parse({ ...eventPayload(e), start_at: "2026-03-02T10:00:00+00:00", created_at: "2026-03-01T00:00:00+00:00", updated_at: "2026-03-01T00:00:00+00:00" });
    expect(rowToEvent(row).start).toBe("2026-03-02T10:00:00.000Z");
  });
});
