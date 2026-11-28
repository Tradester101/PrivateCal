import { describe, expect, it, vi } from "vitest";
import type { CalendarEvent } from "@/lib/types";
import { MessagingError, type ExternalMessagingProvider } from "../messaging/provider";
import { MAX_ATTEMPTS, runSendReminders, withTimezone, type Claim, type ReminderStore, type ServerRule, type UserPrefs } from "./run";

const USER = "u1";
const NOW = new Date("2026-03-02T12:31:00.000Z");

const event = (over: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id: "e1", title: "Cirugía", description: "", location: "", workplaceId: "w1", activityTypeId: "t1",
  start: "2026-03-02T13:00:00.000Z", end: "2026-03-02T15:00:00.000Z", allDay: false, recurrence: null, exdates: [],
  checklist: [], status: "scheduled", createdAt: "x", updatedAt: "x", ...over,
});
const rule = (over: Partial<ServerRule> = {}): ServerRule => ({ id: "r1", eventId: "e1", userId: USER, offsetMinutes: 30, channel: "whatsapp", sound: null, ...over });
const prefs = (over: Partial<UserPrefs> = {}): UserPrefs => ({
  userId: USER, phone: "+584121234567", whatsappEnabled: true, smsEnabled: true,
  template: "Recordatorio: {{titulo}} · {{tipo}} · {{lugar}} · {{fecha}} {{hora}}", timezone: "America/Caracas", ...over,
});

type Log = { status: "pending" | "sent" | "failed"; attempts: number; error?: string; providerId?: string };
function memoryStore(rules: ServerRule[], events: CalendarEvent[], p: UserPrefs[] = [prefs()]) {
  const logs = new Map<string, Log>();
  const store: ReminderStore = {
    listRules: async () => rules,
    loadEvents: async () => events,
    loadPrefs: async () => p,
    loadLookups: async () => ({
      workplaces: [{ id: "w1", name: "Quirófano Sur", color: "#000000", address: "", isDefault: false, archived: false, createdAt: "x" }],
      types: [{ id: "t1", name: "Cirugías", icon: "scissors", defaultDurationMin: 60, defaultChannels: { app: true, whatsapp: false, sms: false }, defaultSound: null, createdAt: "x" }],
    }),
    claim: async (r, _c, occ): Promise<Claim | null> => {
      const key = `${r.id}@${occ}`;
      const prev = logs.get(key);
      if (!prev) { logs.set(key, { status: "pending", attempts: 1 }); return { logId: key, attempt: 1 }; }
      if (prev.status === "failed" && prev.attempts < MAX_ATTEMPTS) { prev.status = "pending"; prev.attempts++; return { logId: key, attempt: prev.attempts }; }
      return null;
    },
    finish: async (c, res) => {
      const l = logs.get(c.logId)!;
      if (res.ok) { l.status = "sent"; l.providerId = res.providerId; }
      else { l.status = "failed"; l.error = res.error; if (res.final) l.attempts = MAX_ATTEMPTS; }
    },
  };
  return { store, logs };
}
const provider = (impl?: ExternalMessagingProvider["send"]): ExternalMessagingProvider & { send: ReturnType<typeof vi.fn> } => ({
  name: "fake", supports: () => true, send: vi.fn(impl ?? (async () => ({ id: "MSG1" }))),
});

describe("runSendReminders", () => {
  it("envía el mensaje con la plantilla y registra 'sent'", async () => {
    const { store, logs } = memoryStore([rule()], [event()]);
    const p = provider();
    const s = await runSendReminders({ store, providerFor: () => p, now: NOW });
    expect(s).toMatchObject({ due: 1, sent: 1, failed: 0 });
    expect(p.send).toHaveBeenCalledWith({ to: "+584121234567", channel: "whatsapp", body: "Recordatorio: Cirugía · Cirugías · Quirófano Sur · lun 2 mar 09:00" });
    expect([...logs.values()][0]).toMatchObject({ status: "sent", providerId: "MSG1" });
  });

  it("no duplica: una segunda ejecución del cron no reenvía", async () => {
    const { store } = memoryStore([rule()], [event()]);
    const p = provider();
    await runSendReminders({ store, providerFor: () => p, now: NOW });
    const again = await runSendReminders({ store, providerFor: () => p, now: new Date(NOW.getTime() + 60_000) });
    expect(p.send).toHaveBeenCalledTimes(1);
    expect(again).toMatchObject({ sent: 0, duplicates: 1 });
  });

  it("un fallo reintentable se reintenta hasta el máximo y luego se rinde", async () => {
    const { store, logs } = memoryStore([rule()], [event()]);
    const p = provider(async () => { throw new MessagingError("502", true); });
    for (let i = 0; i < 5; i++) await runSendReminders({ store, providerFor: () => p, now: new Date(NOW.getTime() + i * 60_000) });
    expect(p.send).toHaveBeenCalledTimes(MAX_ATTEMPTS);
    expect([...logs.values()][0].status).toBe("failed");
  });

  it("un fallo de datos (no reintentable) no se repite", async () => {
    const { store } = memoryStore([rule()], [event()]);
    const p = provider(async () => { throw new MessagingError("número inválido", false); });
    await runSendReminders({ store, providerFor: () => p, now: NOW });
    await runSendReminders({ store, providerFor: () => p, now: new Date(NOW.getTime() + 60_000) });
    expect(p.send).toHaveBeenCalledTimes(1);
  });

  it("omite si el canal está apagado, falta el teléfono o no hay proveedor", async () => {
    for (const [p, prov] of [[prefs({ whatsappEnabled: false }), true], [prefs({ phone: null }), true], [prefs({ phone: "0412" }), true], [prefs(), false]] as const) {
      const { store } = memoryStore([rule()], [event()], [p]);
      const fake = provider();
      const s = await runSendReminders({ store, providerFor: () => (prov ? fake : null), now: NOW });
      expect(s.skipped).toBe(1);
      expect(fake.send).not.toHaveBeenCalled();
    }
  });

  it("ignora recordatorios fuera de la ventana y los de canal 'app'", async () => {
    const { store } = memoryStore([rule({ offsetMinutes: 120 }), rule({ id: "r2", channel: "app" })], [event()]);
    const p = provider();
    const s = await runSendReminders({ store, providerFor: () => p, now: NOW });
    expect(s.due).toBe(0);
    expect(p.send).not.toHaveBeenCalled();
  });

  it("recupera avisos atrasados dentro de la gracia (el cron tardó)", async () => {
    const { store } = memoryStore([rule()], [event()]);
    const p = provider();
    const s = await runSendReminders({ store, providerFor: () => p, now: new Date("2026-03-02T12:45:00Z") }); // 15 min tarde
    expect(s.sent).toBe(1);
    const late = await runSendReminders({ store: memoryStore([rule()], [event()]).store, providerFor: () => p, now: new Date("2026-03-02T13:10:00Z") }); // 40 min tarde
    expect(late.sent).toBe(0);
  });

  it("las series se expanden en la zona horaria del usuario (BYDAY en hora local)", async () => {
    // Lunes 20:00 en Caracas = martes 00:00 UTC: expandido en UTC caería en martes.
    const serie = event({ start: "2026-03-03T00:00:00.000Z", end: "2026-03-03T01:00:00.000Z", recurrence: "FREQ=WEEKLY;BYDAY=MO" });
    const { store } = memoryStore([rule({ offsetMinutes: 0 })], [serie]);
    const p = provider();
    const s = await runSendReminders({ store, providerFor: () => p, now: new Date("2026-03-10T00:00:30Z") });
    expect(s.sent).toBe(1);
    expect(p.send.mock.calls[0][0].body).toContain("20:00");
  });

  it("aísla a los usuarios: cada uno recibe en su teléfono", async () => {
    const rules = [rule(), rule({ id: "r9", userId: "u2", eventId: "e2" })];
    const { store } = memoryStore(rules, [event(), event({ id: "e2", title: "Guardia" })], [prefs(), prefs({ userId: "u2", phone: "+573001234567" })]);
    const p = provider();
    await runSendReminders({ store, providerFor: () => p, now: NOW });
    expect(p.send.mock.calls.map((c) => c[0].to).sort()).toEqual(["+573001234567", "+584121234567"]);
  });
});

describe("withTimezone", () => {
  it("cambia la zona dentro del callback y la restaura", () => {
    const before = new Date("2026-03-02T12:00:00Z").getHours();
    const tokyo = withTimezone("Asia/Tokyo", () => new Date("2026-03-02T12:00:00Z").getHours());
    expect(tokyo).toBe(21);
    expect(new Date("2026-03-02T12:00:00Z").getHours()).toBe(before);
  });
});
