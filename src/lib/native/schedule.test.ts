import { describe, expect, it } from "vitest";
import { nativeId, planNativeNotifications, channelIdFor, NATIVE_MAX_ITEMS } from "./schedule";
import { defaultPrefs } from "@/lib/store";
import type { CalendarEvent, Reminder } from "@/lib/types";

const base = (o: Partial<CalendarEvent>): CalendarEvent =>
  ({ id: "e1", title: "Consulta", start: "2026-12-01T14:00:00.000Z", end: "2026-12-01T15:00:00.000Z", status: "scheduled", recurrence: null, exdates: [], activityTypeId: null, ...o }) as CalendarEvent;
const rem = (o: Partial<Reminder>): Reminder => ({ id: "r1", eventId: "e1", offsetMinutes: 30, channel: "app", sound: null, ...o });
const prefs = { ...defaultPrefs, defaultSound: "campana" };
const now = new Date("2026-11-30T00:00:00.000Z");

describe("planificador de notificaciones nativas", () => {
  it("programa solo el canal 'app', a la hora correcta y con el sonido global", () => {
    const items = planNativeNotifications({ events: [base({})], reminders: [rem({}), rem({ id: "r2", channel: "whatsapp" })], activityTypes: [], prefs }, now);
    expect(items).toHaveLength(1);
    expect(items[0].at.toISOString()).toBe("2026-12-01T13:30:00.000Z");
    expect(items[0].channelId).toBe(channelIdFor("campana"));
    expect(items[0].title).toBe("Consulta");
  });
  it("el sonido del recordatorio gana; 'custom' cae a minimal (no se puede empaquetar)", () => {
    const a = planNativeNotifications({ events: [base({})], reminders: [rem({ sound: "pulso" })], activityTypes: [], prefs }, now);
    expect(a[0].channelId).toBe("pc_pulso");
    const b = planNativeNotifications({ events: [base({})], reminders: [rem({ sound: "custom" })], activityTypes: [], prefs: { ...prefs, defaultSound: "custom", customSoundPath: "u/custom.wav" } }, now);
    expect(b[0].channelId).toBe("pc_minimal");
  });
  it("omite eventos cancelados, pasados o fuera del horizonte", () => {
    const events = [base({ status: "cancelled" }), base({ id: "e2", start: "2026-11-29T10:00:00.000Z", end: "2026-11-29T11:00:00.000Z" }), base({ id: "e3", start: "2027-03-01T10:00:00.000Z", end: "2027-03-01T11:00:00.000Z" })];
    const reminders = ["e1", "e2", "e3"].map((id) => rem({ id: `r-${id}`, eventId: id }));
    expect(planNativeNotifications({ events, reminders, activityTypes: [], prefs }, now)).toHaveLength(0);
  });
  it("expande recurrencias y respeta el tope", () => {
    const ev = base({ recurrence: "FREQ=DAILY" });
    const items = planNativeNotifications({ events: [ev], reminders: [rem({})], activityTypes: [], prefs }, now, 365, 5);
    expect(items).toHaveLength(5);
    expect(NATIVE_MAX_ITEMS).toBeLessThanOrEqual(64);
    expect(new Set(items.map((i) => i.id)).size).toBe(5);
  });
  it("nativeId es estable, positivo y cabe en 31 bits", () => {
    expect(nativeId("a@b")).toBe(nativeId("a@b"));
    for (const k of ["x", "r1@2026-12-01T14:00:00.000Z", "😀"]) {
      const id = nativeId(k);
      expect(id).toBeGreaterThan(0);
      expect(id).toBeLessThanOrEqual(0x7fffffff);
    }
  });
});
