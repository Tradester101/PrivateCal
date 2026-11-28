import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";
import { fingerprint, stableId } from "../ids";
import { isUntouchedSeedEvent } from "../seed";
import { useStore } from "../store";
import type { Preferences } from "../types";
import {
  activityTypePayload,
  activityTypeRowSchema,
  eventPayload,
  eventRowSchema,
  keyOf,
  prefsPayload,
  prefsRowSchema,
  reminderPayload,
  reminderRowSchema,
  rowToActivityType,
  rowToEvent,
  rowToPrefs,
  rowToReminder,
  rowToWorkplace,
  workplacePayload,
  workplaceRowSchema,
} from "./mappers";
import { useSyncStatus } from "./status";

type TableName = "workplaces" | "activity_types" | "events" | "reminders";
type Item = { id: string };

/** Huellas de lo último que sabemos que está en la nube (id → huella). Se guarda por usuario en este dispositivo. */
type Synced = { workplaces: Record<string, string>; activity_types: Record<string, string>; events: Record<string, string>; reminders: Record<string, string>; prefs: string | null };

type Spec = {
  table: TableName;
  stateKey: "workplaces" | "activityTypes" | "events" | "reminders";
  parse: (row: unknown) => Item | null;
  payload: (item: Item) => object;
  /** Elementos que nunca se suben (datos de ejemplo sin tocar). */
  exclude?: (item: Item) => boolean;
};

function spec<T extends Item>(cfg: {
  table: TableName;
  stateKey: Spec["stateKey"];
  parse: (row: unknown) => T | null;
  payload: (item: T) => object;
  exclude?: (item: T) => boolean;
}): Spec {
  return {
    table: cfg.table,
    stateKey: cfg.stateKey,
    parse: cfg.parse,
    payload: (i) => cfg.payload(i as T),
    exclude: cfg.exclude ? (i) => cfg.exclude!(i as T) : undefined,
  };
}

const SPECS: Spec[] = [
  spec({
    table: "workplaces",
    stateKey: "workplaces",
    parse: (r) => {
      const p = workplaceRowSchema.safeParse(r);
      return p.success ? rowToWorkplace(p.data) : null;
    },
    payload: workplacePayload,
  }),
  spec({
    table: "activity_types",
    stateKey: "activityTypes",
    parse: (r) => {
      const p = activityTypeRowSchema.safeParse(r);
      return p.success ? rowToActivityType(p.data) : null;
    },
    payload: activityTypePayload,
  }),
  spec({
    table: "events",
    stateKey: "events",
    parse: (r) => {
      const p = eventRowSchema.safeParse(r);
      return p.success ? rowToEvent(p.data) : null;
    },
    payload: eventPayload,
    exclude: isUntouchedSeedEvent,
  }),
  spec({
    table: "reminders",
    stateKey: "reminders",
    parse: (r) => {
      const p = reminderRowSchema.safeParse(r);
      return p.success ? rowToReminder(p.data) : null;
    },
    payload: reminderPayload,
  }),
];

const SEED_CATALOG_IDS = new Set(
  ["wp-clinica", "wp-hospital", "wp-consultorio", "wp-quirofano", "wp-casa", "at-consulta", "at-sedacion", "at-cirugia", "at-guardia", "at-rutina", "at-personal"].map(
    stableId,
  ),
);

const emptySynced = (): Synced => ({ workplaces: {}, activity_types: {}, events: {}, reminders: {}, prefs: null });
const storageKey = (userId: string) => `privatecal-sync-v1:${userId}`;
const fp = (payload: object) => fingerprint(keyOf(payload));
const chunks = <T,>(list: T[], size: number): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
};

class SyncError extends Error {
  constructor(message: string, readonly network: boolean) {
    super(message);
  }
}

function fail(error: { message: string }): never {
  throw new SyncError(error.message, /fetch|network|failed to|load failed/i.test(error.message));
}

export class SyncEngine {
  private synced: Synced = emptySynced();
  private initial = true;
  private channel: RealtimeChannel | null = null;
  private unsubStore: (() => void) | null = null;
  private debounce: ReturnType<typeof setTimeout> | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private retries = 0;
  private flushing = false;
  private again = false;
  private stopped = false;

  constructor(
    private readonly sb: SupabaseClient,
    private readonly userId: string,
  ) {}

  /* ---------------- ciclo de vida ---------------- */

  async start(): Promise<void> {
    this.loadSnapshot();
    this.unsubStore = useStore.subscribe((s, prev) => {
      if (s.events !== prev.events || s.workplaces !== prev.workplaces || s.activityTypes !== prev.activityTypes || s.prefs !== prev.prefs) {
        this.schedule();
      }
    });
    window.addEventListener("online", this.onOnline);
    window.addEventListener("offline", this.onOffline);
    document.addEventListener("visibilitychange", this.onVisible);
    await this.syncNow();
    if (!this.stopped) this.subscribeRealtime();
  }

  stop(): void {
    this.stopped = true;
    this.unsubStore?.();
    window.removeEventListener("online", this.onOnline);
    window.removeEventListener("offline", this.onOffline);
    document.removeEventListener("visibilitychange", this.onVisible);
    if (this.debounce) clearTimeout(this.debounce);
    if (this.retry) clearTimeout(this.retry);
    if (this.channel) void this.sb.removeChannel(this.channel);
    this.channel = null;
  }

  /** Trae lo remoto, lo mezcla con lo local y sube lo pendiente. */
  async syncNow(): Promise<void> {
    if (this.stopped) return;
    if (!navigator.onLine) return this.setOffline();
    useSyncStatus.getState().set({ phase: "syncing", error: null });
    try {
      await this.reconcile();
      await this.flush();
    } catch (e) {
      this.handleError(e);
    }
  }

  private onOnline = () => void this.syncNow();
  private onOffline = () => this.setOffline();
  private onVisible = () => {
    if (document.visibilityState === "visible") void this.syncNow();
  };

  private setOffline() {
    useSyncStatus.getState().set({ phase: "offline" });
  }

  private handleError(e: unknown) {
    if (this.stopped) return;
    const err = e instanceof SyncError ? e : new SyncError(e instanceof Error ? e.message : String(e), false);
    if (err.network || !navigator.onLine) {
      this.setOffline();
    } else {
      useSyncStatus.getState().set({ phase: "error", error: "No se pudo sincronizar. Reintentando…" });
      console.error("[sync]", err.message);
    }
    if (this.retry) clearTimeout(this.retry);
    const delay = Math.min(60_000, 2000 * 2 ** this.retries++);
    this.retry = setTimeout(() => void this.syncNow(), delay);
  }

  /* ---------------- instantánea persistente ---------------- */

  private loadSnapshot() {
    try {
      const raw = localStorage.getItem(storageKey(this.userId));
      if (raw) {
        const p = JSON.parse(raw) as Partial<Synced>;
        this.synced = { ...emptySynced(), ...p };
        this.initial = false;
      }
    } catch {
      this.synced = emptySynced();
      this.initial = true;
    }
  }

  private saveSnapshot() {
    try {
      localStorage.setItem(storageKey(this.userId), JSON.stringify(this.synced));
    } catch {
      /* almacenamiento lleno o bloqueado: se reconciliará en la próxima apertura */
    }
  }

  /* ---------------- bajar y mezclar ---------------- */

  private async selectAll(table: TableName): Promise<unknown[]> {
    const rows: unknown[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await this.sb.from(table).select("*").order("id").range(from, from + 999);
      if (error) fail(error);
      rows.push(...(data ?? []));
      if (!data || data.length < 1000) break;
    }
    return rows;
  }

  private async reconcile(): Promise<void> {
    const [wp, at, ev, rm, prefsRes] = await Promise.all([
      this.selectAll("workplaces"),
      this.selectAll("activity_types"),
      this.selectAll("events"),
      this.selectAll("reminders"),
      this.sb.from("user_preferences").select("*").eq("user_id", this.userId).maybeSingle(),
    ]);
    if (prefsRes.error) fail(prefsRes.error);
    if (this.stopped) return;

    const remoteByTable: Record<TableName, Item[]> = { workplaces: [], activity_types: [], events: [], reminders: [] };
    const raw: Record<TableName, unknown[]> = { workplaces: wp, activity_types: at, events: ev, reminders: rm };
    for (const s of SPECS) {
      for (const r of raw[s.table]) {
        const item = s.parse(r);
        if (item) remoteByTable[s.table].push(item);
        else console.warn("[sync] fila ignorada por formato inválido en", s.table);
      }
    }

    const remoteEmpty = SPECS.every((s) => remoteByTable[s.table].length === 0);
    // Primer enlace con una cuenta que ya tiene datos: el catálogo de ejemplo local no debe mezclarse con el suyo.
    const dropSeeds = this.initial && !remoteEmpty;

    const patch: Record<string, unknown> = {};
    for (const s of SPECS) {
      const state = useStore.getState();
      patch[s.stateKey] = this.mergeTable(s, state[s.stateKey] as Item[], remoteByTable[s.table], dropSeeds ? SEED_CATALOG_IDS : null);
    }

    // Referencias colgantes (p. ej. un evento que apuntaba a un lugar de ejemplo descartado).
    const wpIds = new Set((patch.workplaces as Item[]).map((i) => i.id));
    const atIds = new Set((patch.activityTypes as Item[]).map((i) => i.id));
    patch.events = (patch.events as { workplaceId: string | null; activityTypeId: string | null }[]).map((e) =>
      (e.workplaceId && !wpIds.has(e.workplaceId)) || (e.activityTypeId && !atIds.has(e.activityTypeId))
        ? { ...e, workplaceId: e.workplaceId && wpIds.has(e.workplaceId) ? e.workplaceId : null, activityTypeId: e.activityTypeId && atIds.has(e.activityTypeId) ? e.activityTypeId : null }
        : e,
    );

    // Recordatorios sin evento (p. ej. de un evento de ejemplo retirado) no se conservan.
    const evIds = new Set((patch.events as Item[]).map((i) => i.id));
    patch.reminders = (patch.reminders as { eventId: string }[]).filter((r) => evIds.has(r.eventId));

    const parsedPrefs = prefsRowSchema.safeParse(prefsRes.data);
    if (parsedPrefs.success) {
      const local = useStore.getState().prefs;
      const remote = rowToPrefs(parsedPrefs.data, local);
      const known = this.synced.prefs;
      const dirty = known !== null && fp(prefsPayload(local)) !== known;
      if (!dirty) {
        patch.prefs = { ...local, ...remote };
        this.synced.prefs = fp(prefsPayload(remote));
      }
    }

    useStore.setState(patch);
    this.initial = false;
    this.saveSnapshot();
  }

  private mergeTable(s: Spec, local: Item[], remote: Item[], dropIds: Set<string> | null): Item[] {
    const synced = this.synced[s.table];
    const remoteMap = new Map(remote.map((r) => [r.id, r]));
    const out: Item[] = [];
    const seen = new Set<string>();
    for (const l of local) {
      seen.add(l.id);
      if (s.exclude?.(l)) {
        if (!this.initial) out.push(l); // al enlazar la cuenta, los eventos de ejemplo sin tocar se retiran
        continue;
      }
      const r = remoteMap.get(l.id);
      const k = fp(s.payload(l));
      const known = synced[l.id];
      if (r) {
        const dirty = known !== undefined && k !== known; // sin historial: gana lo remoto
        if (dirty) out.push(l);
        else {
          out.push(r);
          synced[r.id] = fp(s.payload(r));
        }
      } else if (known !== undefined) {
        if (k !== known) out.push(l); // editado aquí pero borrado en otro dispositivo: se vuelve a subir
        else delete synced[l.id]; // borrado en otro dispositivo
      } else if (!dropIds?.has(l.id)) {
        out.push(l); // nuevo local, se subirá
      }
    }
    for (const r of remote) {
      if (seen.has(r.id)) continue;
      if (synced[r.id] !== undefined) continue; // lo borramos aquí sin conexión: el borrado se propagará
      out.push(r);
      synced[r.id] = fp(s.payload(r));
    }
    return out;
  }

  /* ---------------- subir ---------------- */

  private schedule() {
    if (this.stopped) return;
    useSyncStatus.getState().set({ pending: true });
    if (this.debounce) clearTimeout(this.debounce);
    this.debounce = setTimeout(() => void this.flush().catch((e) => this.handleError(e)), 800);
  }

  async flush(): Promise<void> {
    if (this.flushing) {
      this.again = true;
      return;
    }
    if (!navigator.onLine) return this.setOffline();
    this.flushing = true;
    try {
      do {
        this.again = false;
        await this.pushOnce();
      } while (this.again && !this.stopped);
      this.retries = 0;
      useSyncStatus.getState().set({ phase: "synced", pending: false, error: null, lastSyncedAt: new Date().toISOString() });
    } finally {
      this.flushing = false;
    }
  }

  private async pushOnce(): Promise<void> {
    const state = useStore.getState();

    // 1) Altas y cambios: primero lugares y tipos (los eventos los referencian).
    for (const s of SPECS) {
      const synced = this.synced[s.table];
      const dirty = (state[s.stateKey] as Item[])
        .filter((i) => !s.exclude?.(i))
        .map((i) => ({ i, payload: s.payload(i) }))
        .filter(({ i, payload }) => synced[i.id] !== fp(payload));
      for (const group of chunks(dirty, 200)) {
        const rows = group.map(({ payload }) => ({ ...payload, user_id: this.userId }));
        const { error } = await this.sb.from(s.table).upsert(rows, { onConflict: "id" });
        if (error) fail(error);
        for (const { i, payload } of group) synced[i.id] = fp(payload);
        this.saveSnapshot();
      }
    }

    const prefs: Preferences = state.prefs;
    const prefsFp = fp(prefsPayload(prefs));
    if (this.synced.prefs !== prefsFp) {
      const { error } = await this.sb.from("user_preferences").upsert({ user_id: this.userId, ...prefsPayload(prefs) }, { onConflict: "user_id" });
      if (error) fail(error);
      this.synced.prefs = prefsFp;
      this.saveSnapshot();
    }

    // 2) Borrados: primero eventos, al final lugares.
    for (const s of [...SPECS].reverse()) {
      const synced = this.synced[s.table];
      const live = new Set((state[s.stateKey] as Item[]).map((i) => i.id));
      const gone = Object.keys(synced).filter((id) => !live.has(id));
      for (const group of chunks(gone, 100)) {
        const { error } = await this.sb.from(s.table).delete().in("id", group);
        if (error) fail(error);
        for (const id of group) delete synced[id];
        this.saveSnapshot();
      }
    }

    // Si cambió algo mientras subíamos, otra vuelta.
    const now = useStore.getState();
    if (now.events !== state.events || now.workplaces !== state.workplaces || now.activityTypes !== state.activityTypes || now.prefs !== state.prefs) {
      this.again = true;
    }
  }

  /* ---------------- tiempo real ---------------- */

  private subscribeRealtime() {
    let ch = this.sb.channel(`privatecal:${this.userId}`);
    for (const s of SPECS) {
      ch = ch.on("postgres_changes", { event: "*", schema: "public", table: s.table, filter: `user_id=eq.${this.userId}` }, (p) => {
        if (p.eventType === "DELETE") this.applyRemoteDelete(s, (p.old as { id?: string }).id);
        else this.applyRemoteUpsert(s, p.new);
      });
    }
    ch = ch.on("postgres_changes", { event: "*", schema: "public", table: "user_preferences", filter: `user_id=eq.${this.userId}` }, (p) => {
      if (p.eventType === "DELETE") return;
      const parsed = prefsRowSchema.safeParse(p.new);
      if (!parsed.success) return;
      const local = useStore.getState().prefs;
      const remote = rowToPrefs(parsed.data, local);
      const remoteFp = fp(prefsPayload(remote));
      if (remoteFp === this.synced.prefs) return;
      if (this.synced.prefs !== null && fp(prefsPayload(local)) !== this.synced.prefs) return; // cambio local pendiente
      this.synced.prefs = remoteFp;
      useStore.setState({ prefs: { ...local, ...remote } });
      this.saveSnapshot();
    });
    ch.subscribe();
    this.channel = ch;
  }

  private applyRemoteUpsert(s: Spec, row: unknown) {
    const item = s.parse(row);
    if (!item) return;
    const synced = this.synced[s.table];
    const remoteFp = fp(s.payload(item));
    if (synced[item.id] === remoteFp) return; // eco de nuestro propio cambio
    const list = useStore.getState()[s.stateKey] as Item[];
    const local = list.find((i) => i.id === item.id);
    if (local && synced[item.id] !== undefined && fp(s.payload(local)) !== synced[item.id]) return; // hay un cambio local pendiente
    synced[item.id] = remoteFp;
    useStore.setState({ [s.stateKey]: local ? list.map((i) => (i.id === item.id ? item : i)) : [...list, item] });
    this.saveSnapshot();
  }

  private applyRemoteDelete(s: Spec, id: string | undefined) {
    if (!id) return;
    const synced = this.synced[s.table];
    if (synced[id] === undefined) return;
    const list = useStore.getState()[s.stateKey] as Item[];
    const local = list.find((i) => i.id === id);
    if (local && fp(s.payload(local)) !== synced[id]) return; // editado aquí: se conserva y se vuelve a subir
    delete synced[id];
    useStore.setState({ [s.stateKey]: list.filter((i) => i.id !== id) });
    this.saveSnapshot();
  }
}
