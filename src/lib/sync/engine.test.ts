import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { stableId } from "../ids";
import type { CalendarEvent } from "../types";

/* ---- Entorno de navegador mínimo (el motor usa window/document/localStorage) ---- */
const mem = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
});
vi.stubGlobal("window", { addEventListener() {}, removeEventListener() {} });
vi.stubGlobal("document", { addEventListener() {}, removeEventListener() {}, visibilityState: "visible" });
vi.stubGlobal("navigator", { onLine: true });

const { SyncEngine } = await import("./engine");
const { useStore } = await import("../store");
const { createSeedEvents, createSeedTypes, createSeedWorkplaces } = await import("../seed");
const { useSyncStatus } = await import("./status");

/* ---- Supabase simulado en memoria ---- */
type Row = Record<string, unknown> & { id?: string };
type Handler = { table: string; cb: (p: { eventType: string; new: Row; old: Row }) => void };

class FakeSb {
  tables: Record<string, Map<string, Row>> = { workplaces: new Map(), activity_types: new Map(), events: new Map(), reminders: new Map() };
  prefs: Row | null = null;
  ops: string[] = [];
  handlers: Handler[] = [];

  from = (table: string) => {
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- el simulador necesita su propia referencia dentro de los callbacks
    const sb = this;
    return {
      select: () => ({
        order: () => ({
          range: async (from: number, to: number) => ({ data: [...sb.tables[table].values()].slice(from, to + 1), error: null }),
        }),
        eq: () => ({ maybeSingle: async () => ({ data: sb.prefs, error: null }) }),
      }),
      upsert: async (rows: Row | Row[]) => {
        const list = Array.isArray(rows) ? rows : [rows];
        const now = new Date().toISOString();
        for (const r of list) {
          sb.ops.push(`upsert:${table}`);
          if (table === "user_preferences") sb.prefs = { ...r };
          else sb.tables[table].set(r.id as string, { created_at: now, updated_at: now, ...r });
        }
        return { error: null };
      },
      delete: () => ({
        in: async (_col: string, ids: string[]) => {
          for (const id of ids) {
            sb.ops.push(`delete:${table}`);
            sb.tables[table].delete(id);
          }
          return { error: null };
        },
      }),
    };
  };
  channel() {
    const ch = {
      on: (_t: string, cfg: { table: string }, cb: Handler["cb"]) => {
        this.handlers.push({ table: cfg.table, cb });
        return ch;
      },
      subscribe: () => ch,
    };
    return ch;
  }
  removeChannel() {
    return Promise.resolve("ok");
  }
  emit(table: string, eventType: "INSERT" | "UPDATE" | "DELETE", row: Row) {
    for (const h of this.handlers) if (h.table === table) h.cb({ eventType, new: row, old: row });
  }
}

const DEFAULT_PREFS = useStore.getState().prefs;
const USER = "99999999-9999-4999-8999-999999999999";
let sb: FakeSb;
let engine: InstanceType<typeof SyncEngine> | null;

const asClient = (f: FakeSb) => f as unknown as SupabaseClient;
const baseState = () => ({
  events: createSeedEvents(),
  workplaces: createSeedWorkplaces(),
  activityTypes: createSeedTypes(),
});

function ev(partial: Partial<CalendarEvent> & { id: string }): CalendarEvent {
  const t = "2026-03-02T10:00:00.000Z";
  return {
    title: "Consulta",
    description: "",
    location: "",
    workplaceId: null,
    activityTypeId: null,
    start: t,
    end: "2026-03-02T11:00:00.000Z",
    allDay: false,
    recurrence: null,
    exdates: [],
    checklist: [],
    status: "scheduled",
    createdAt: t,
    updatedAt: t,
    ...partial,
  };
}

/** Evento ya existente en la "nube" (con los campos de servidor). */
function seedRemoteEvent(e: CalendarEvent) {
  sb.tables.events.set(e.id, {
    id: e.id, title: e.title, description: e.description, location: e.location, workplace_id: e.workplaceId,
    activity_type_id: e.activityTypeId, start_at: e.start, end_at: e.end, is_all_day: e.allDay,
    recurrence_rule: e.recurrence, exdates: e.exdates, checklist: e.checklist, status: e.status,
    created_at: e.createdAt, updated_at: e.updatedAt, user_id: USER,
  });
}

async function boot() {
  engine = new SyncEngine(asClient(sb), USER);
  await engine.start();
  return engine;
}

beforeEach(() => {
  mem.clear();
  sb = new FakeSb();
  engine = null;
  useStore.setState({ ...baseState(), prefs: DEFAULT_PREFS, reminders: [] });
  useSyncStatus.setState({ phase: "disabled", pending: false, error: null, lastSyncedAt: null });
});
afterEach(() => engine?.stop());

describe("SyncEngine", () => {
  it("cuenta nueva: sube lugares/tipos/preferencias y retira los eventos de ejemplo", async () => {
    await boot();
    expect(sb.tables.workplaces.size).toBe(5);
    expect(sb.tables.activity_types.size).toBe(6);
    expect(sb.tables.events.size).toBe(0); // los de ejemplo nunca se suben
    expect(sb.prefs).toMatchObject({ user_id: USER, theme_mode: "system" });
    expect(useStore.getState().events).toHaveLength(0);
    expect(useSyncStatus.getState().phase).toBe("synced");
  });

  it("sube un evento nuevo y luego solo el que cambia", async () => {
    const e = await boot();
    const a = ev({ id: stableId("a"), workplaceId: stableId("wp-clinica") });
    const b = ev({ id: stableId("b") });
    useStore.setState((s) => ({ events: [...s.events, a, b] }));
    await e.flush();
    expect(sb.tables.events.size).toBe(2);
    expect(sb.tables.events.get(a.id)).toMatchObject({ user_id: USER, workplace_id: stableId("wp-clinica") });

    sb.ops.length = 0;
    useStore.setState((s) => ({ events: s.events.map((x) => (x.id === a.id ? { ...x, title: "Editada" } : x)) }));
    await e.flush();
    expect(sb.ops).toEqual(["upsert:events"]);
    expect(sb.tables.events.get(a.id)?.title).toBe("Editada");
  });

  it("propaga borrados locales a la nube", async () => {
    const e = await boot();
    const a = ev({ id: stableId("a") });
    useStore.setState((s) => ({ events: [...s.events, a] }));
    await e.flush();
    useStore.setState((s) => ({ events: s.events.filter((x) => x.id !== a.id) }));
    await e.flush();
    expect(sb.tables.events.has(a.id)).toBe(false);
  });

  it("cuenta con datos: gana lo remoto, se descarta el catálogo de ejemplo y se conserva lo local nuevo", async () => {
    const remoteWp = stableId("wp-remoto");
    sb.tables.workplaces.set(remoteWp, {
      id: remoteWp, name: "Mi clínica", color_hex: "#112233", address: null, is_archived: false, is_default: true, created_at: "2026-01-01T00:00:00Z",
    });
    seedRemoteEvent(ev({ id: stableId("remoto"), title: "Del servidor", workplaceId: remoteWp }));
    const localNew = ev({ id: stableId("local-nuevo"), title: "Solo aquí", workplaceId: stableId("wp-clinica") });
    useStore.setState((s) => ({ events: [...s.events, localNew] }));

    await boot();
    const st = useStore.getState();
    expect(st.workplaces.map((w) => w.name)).toEqual(["Mi clínica"]);
    expect(st.activityTypes).toHaveLength(0);
    expect(st.events.map((x) => x.title).sort()).toEqual(["Del servidor", "Solo aquí"]);
    // la referencia al lugar de ejemplo descartado queda limpia
    expect(st.events.find((x) => x.title === "Solo aquí")?.workplaceId).toBeNull();
    expect(sb.tables.events.has(localNew.id)).toBe(true);
    expect(sb.tables.workplaces.size).toBe(1); // no se re-subió el catálogo de ejemplo
  });

  it("detecta borrados hechos en otro dispositivo (y no resucita lo borrado)", async () => {
    const e = await boot();
    const a = ev({ id: stableId("a") });
    useStore.setState((s) => ({ events: [...s.events, a] }));
    await e.flush();
    e.stop();

    sb.tables.events.delete(a.id); // otro dispositivo lo borró
    await boot();
    expect(useStore.getState().events.find((x) => x.id === a.id)).toBeUndefined();
    expect(sb.tables.events.has(a.id)).toBe(false);
  });

  it("un borrado hecho sin conexión se aplica al reconectar", async () => {
    const e = await boot();
    const a = ev({ id: stableId("a") });
    useStore.setState((s) => ({ events: [...s.events, a] }));
    await e.flush();
    e.stop();

    useStore.setState((s) => ({ events: s.events.filter((x) => x.id !== a.id) })); // borrado offline
    await boot();
    expect(sb.tables.events.has(a.id)).toBe(false);
    expect(useStore.getState().events.find((x) => x.id === a.id)).toBeUndefined();
  });

  it("tiempo real: aplica cambios ajenos e ignora el eco propio", async () => {
    const e = await boot();
    const a = ev({ id: stableId("a") });
    useStore.setState((s) => ({ events: [...s.events, a] }));
    await e.flush();

    const row = sb.tables.events.get(a.id)!;
    sb.ops.length = 0;
    sb.emit("events", "UPDATE", row); // eco: mismo contenido
    expect(sb.ops).toEqual([]);

    sb.emit("events", "UPDATE", { ...row, title: "Cambiada en el teléfono" });
    expect(useStore.getState().events.find((x) => x.id === a.id)?.title).toBe("Cambiada en el teléfono");
    await e.flush();
    expect(sb.ops).toEqual([]); // aplicar lo remoto no provoca una subida de vuelta

    sb.emit("events", "DELETE", { id: a.id });
    expect(useStore.getState().events.find((x) => x.id === a.id)).toBeUndefined();
  });

  it("tiempo real: no pisa un cambio local pendiente", async () => {
    const e = await boot();
    const a = ev({ id: stableId("a") });
    useStore.setState((s) => ({ events: [...s.events, a] }));
    await e.flush();
    const row = sb.tables.events.get(a.id)!;

    useStore.setState((s) => ({ events: s.events.map((x) => (x.id === a.id ? { ...x, title: "Local sin subir" } : x)) }));
    sb.emit("events", "UPDATE", { ...row, title: "Remoto" });
    expect(useStore.getState().events.find((x) => x.id === a.id)?.title).toBe("Local sin subir");
    await e.flush();
    expect(sb.tables.events.get(a.id)?.title).toBe("Local sin subir");
  });

  it("filas remotas con formato inválido se ignoran sin romper la sincronización", async () => {
    sb.tables.events.set("x", { id: "no-es-uuid", title: 5 });
    await boot();
    expect(useSyncStatus.getState().phase).toBe("synced");
  });

  it("preferencias remotas se aplican al enlazar y las locales se suben después", async () => {
    sb.prefs = { user_id: USER, theme_mode: "dark", color_palette: "clinical-teal", custom_accent: null, default_view: "month" };
    const e = await boot();
    expect(useStore.getState().prefs).toMatchObject({ themeMode: "dark", palette: "clinical-teal", defaultView: "month" });
    useStore.getState().setPrefs({ themeMode: "light" });
    await e.flush();
    expect(sb.prefs).toMatchObject({ theme_mode: "light" });
  });
});

describe("SyncEngine · recordatorios y preferencias de mensajería", () => {
  it("sube las reglas de recordatorio después de su evento y las borra con él", async () => {
    const e = await boot();
    const a = ev({ id: stableId("a") });
    useStore.setState((s) => ({ events: [...s.events, a] }));
    useStore.getState().setEventReminders(a.id, [{ offsetMinutes: 30, channels: { app: true, whatsapp: true, sms: false }, sound: "campana" }]);
    await e.flush();
    const rows = [...sb.tables.reminders.values()];
    expect(rows.map((r) => r.channel).sort()).toEqual(["app", "whatsapp"]);
    expect(rows[0]).toMatchObject({ event_id: a.id, offset_minutes: 30, sound_key: "campana", user_id: USER });
    expect(sb.ops.indexOf("upsert:events")).toBeLessThan(sb.ops.indexOf("upsert:reminders"));

    useStore.getState().setEventReminders(a.id, [{ offsetMinutes: 30, channels: { app: true, whatsapp: false, sms: false }, sound: "campana" }]);
    await e.flush();
    expect([...sb.tables.reminders.values()].map((r) => r.channel)).toEqual(["app"]);
  });

  it("editar solo una ocurrencia de una serie copia los recordatorios al evento suelto", async () => {
    const serie = ev({ id: stableId("serie"), recurrence: "FREQ=DAILY" });
    useStore.setState((s) => ({ events: [...s.events, serie] }));
    useStore.getState().setEventReminders(serie.id, [{ offsetMinutes: 15, channels: { app: true, whatsapp: false, sms: false }, sound: null }]);
    const occ = { key: "k", event: serie, start: new Date(serie.start), end: new Date(serie.end), isRecurring: true };
    useStore.getState().editOccurrence(occ, { title: "Solo hoy" } as never, "this");
    const st = useStore.getState();
    const detached = st.events.find((x) => x.title === "Solo hoy");
    expect(detached).toBeTruthy();
    expect(st.reminders.filter((r) => r.eventId === detached!.id)).toHaveLength(1);
    expect(st.reminders.filter((r) => r.eventId === serie.id)).toHaveLength(1);
  });

  it("las preferencias de mensajería viajan en la fila de preferencias", async () => {
    const e = await boot();
    useStore.getState().setPrefs({ phone: "+584121234567", whatsappEnabled: true, defaultSound: "campana" });
    await e.flush();
    expect(sb.prefs).toMatchObject({ phone_e164: "+584121234567", whatsapp_enabled: true, default_sound: "campana", timezone: expect.any(String) });
  });
});
