"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { uid } from "./calendar";
import { applyDelete, applyEdit, applyTimeChange, type EventPatch, type Scope, type TimeChange } from "./event-ops";
import { normalizeIds, stableId } from "./ids";
import { createSeedEvents, createSeedTypes, createSeedWorkplaces } from "./seed";
import { persistedStateSchema } from "./validation";
import type { ActivityType, CalendarEvent, Occurrence, Preferences, Reminder, ReminderChannel, Workplace } from "./types";

export const STORAGE_KEY = "privatecal-v2";

export const DEFAULT_TEMPLATE = "Recordatorio: {{titulo}} · {{tipo}} · {{lugar}} · {{fecha}} {{hora}}";

function browserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Caracas";
  } catch {
    return "America/Caracas";
  }
}

/** Cómo se define un recordatorio en la interfaz: un desfase con los canales que lo reciben. */
export type ReminderDraft = { offsetMinutes: number; channels: Record<ReminderChannel, boolean>; sound: string | null };

export const defaultPrefs: Preferences = {
  themeMode: "system",
  palette: "proton-violet",
  customAccent: null,
  defaultView: "auto",
  defaultSound: "minimal",
  customSoundPath: null,
  phone: "",
  whatsappEnabled: false,
  smsEnabled: false,
  messageTemplate: DEFAULT_TEMPLATE,
  timezone: browserTimezone(),
};

type State = {
  events: CalendarEvent[];
  reminders: Reminder[];
  workplaces: Workplace[];
  activityTypes: ActivityType[];
  prefs: Preferences;
  /** Filtros: lista vacía = mostrar todo. No se persisten. */
  workplaceFilter: string[];
  typeFilter: string[];
  query: string;
  hydrated: boolean;

  addEvent: (patch: EventPatch) => string;
  editOccurrence: (occ: Occurrence, patch: EventPatch, scope: Scope) => void;
  changeTime: (occ: Occurrence, change: TimeChange, scope: Scope) => void;
  deleteOccurrence: (occ: Occurrence, scope: Scope) => void;
  setStatus: (eventId: string, status: CalendarEvent["status"]) => void;
  toggleChecklist: (eventId: string, itemId: string) => void;
  /** Reemplaza los recordatorios de un evento conservando los ids de los que no cambian. */
  setEventReminders: (eventId: string, drafts: ReminderDraft[]) => void;

  addWorkplace: (input: Pick<Workplace, "name" | "color" | "address">) => void;
  updateWorkplace: (id: string, input: Partial<Pick<Workplace, "name" | "color" | "address">>) => void;
  setDefaultWorkplace: (id: string) => void;
  archiveWorkplace: (id: string, archived: boolean) => void;

  addActivityType: (input: Pick<ActivityType, "name" | "icon" | "defaultDurationMin">) => void;
  updateActivityType: (id: string, input: Partial<Pick<ActivityType, "name" | "icon" | "defaultDurationMin" | "defaultSound" | "defaultChannels">>) => void;
  deleteActivityType: (id: string) => void;

  setPrefs: (patch: Partial<Preferences>) => void;
  toggleWorkplaceFilter: (id: string) => void;
  toggleTypeFilter: (id: string) => void;
  clearFilters: () => void;
  setQuery: (q: string) => void;
  resetAll: () => void;
};

const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

/** Los eventos sueltos que nacen al editar "solo esta" de una serie heredan los recordatorios de la serie. */
function withDetachedReminders(s: State, sourceId: string, events: CalendarEvent[]): Partial<State> {
  const before = new Set(s.events.map((e) => e.id));
  const added = events.filter((e) => !before.has(e.id));
  const inherited = added.flatMap((e) => s.reminders.filter((r) => r.eventId === sourceId).map((r) => ({ ...r, id: uid(), eventId: e.id })));
  return { events, reminders: [...dropOrphans(s.reminders, events), ...inherited] };
}

const dropOrphans = (reminders: Reminder[], events: CalendarEvent[]): Reminder[] => {
  const ids = new Set(events.map((e) => e.id));
  return reminders.filter((r) => ids.has(r.eventId));
};

export const useStore = create<State>()(
  persist(
    (set) => ({
      events: createSeedEvents(),
      reminders: [],
      workplaces: createSeedWorkplaces(),
      activityTypes: createSeedTypes(),
      prefs: defaultPrefs,
      workplaceFilter: [],
      typeFilter: [],
      query: "",
      hydrated: false,

      addEvent: (patch) => {
        const now = new Date().toISOString();
        const id = uid();
        set((s) => ({ events: [...s.events, { ...patch, id, exdates: [], createdAt: now, updatedAt: now }] }));
        return id;
      },
      editOccurrence: (occ, patch, scope) =>
        set((s) => withDetachedReminders(s, occ.event.id, applyEdit(s.events, occ, patch, scope))),
      changeTime: (occ, change, scope) =>
        set((s) => withDetachedReminders(s, occ.event.id, applyTimeChange(s.events, occ, change, scope))),
      deleteOccurrence: (occ, scope) =>
        set((s) => {
          const events = applyDelete(s.events, occ, scope);
          return { events, reminders: dropOrphans(s.reminders, events) };
        }),
      setStatus: (eventId, status) =>
        set((s) => ({ events: s.events.map((e) => (e.id === eventId ? { ...e, status, updatedAt: new Date().toISOString() } : e)) })),
      toggleChecklist: (eventId, itemId) =>
        set((s) => ({
          events: s.events.map((e) =>
            e.id === eventId
              ? { ...e, checklist: e.checklist.map((c) => (c.id === itemId ? { ...c, done: !c.done } : c)), updatedAt: new Date().toISOString() }
              : e,
          ),
        })),

      setEventReminders: (eventId, drafts) =>
        set((s) => {
          const wanted = drafts.flatMap((d) =>
            (["app", "whatsapp", "sms"] as const).filter((c) => d.channels[c]).map((channel) => ({ offsetMinutes: d.offsetMinutes, channel, sound: d.sound })),
          );
          const seen = new Set<string>();
          const current = s.reminders.filter((r) => r.eventId === eventId);
          const next: Reminder[] = [];
          for (const w of wanted) {
            const k = `${w.offsetMinutes}:${w.channel}`;
            if (seen.has(k)) continue; // la base impide duplicados (evento, desfase, canal)
            seen.add(k);
            const same = current.find((r) => r.offsetMinutes === w.offsetMinutes && r.channel === w.channel);
            next.push(same ? { ...same, sound: w.sound } : { id: uid(), eventId, ...w });
          }
          return { reminders: [...s.reminders.filter((r) => r.eventId !== eventId), ...next] };
        }),

      addWorkplace: (input) =>
        set((s) => ({
          workplaces: [
            ...s.workplaces,
            { id: uid(), ...input, isDefault: s.workplaces.length === 0, archived: false, createdAt: new Date().toISOString() },
          ],
        })),
      updateWorkplace: (id, input) => set((s) => ({ workplaces: s.workplaces.map((w) => (w.id === id ? { ...w, ...input } : w)) })),
      setDefaultWorkplace: (id) => set((s) => ({ workplaces: s.workplaces.map((w) => ({ ...w, isDefault: w.id === id })) })),
      archiveWorkplace: (id, archived) =>
        set((s) => {
          const workplaces = s.workplaces.map((w) => (w.id === id ? { ...w, archived, isDefault: archived ? false : w.isDefault } : w));
          // Garantiza que siempre haya un lugar por defecto activo.
          if (!workplaces.some((w) => w.isDefault && !w.archived)) {
            const first = workplaces.find((w) => !w.archived);
            if (first) first.isDefault = true;
          }
          return { workplaces, workplaceFilter: archived ? s.workplaceFilter.filter((x) => x !== id) : s.workplaceFilter };
        }),

      addActivityType: (input) =>
        set((s) => ({
          activityTypes: [
            ...s.activityTypes,
            {
              id: uid(),
              ...input,
              defaultChannels: { app: true, whatsapp: false, sms: false },
              defaultSound: null,
              createdAt: new Date().toISOString(),
            },
          ],
        })),
      updateActivityType: (id, input) =>
        set((s) => ({ activityTypes: s.activityTypes.map((t) => (t.id === id ? { ...t, ...input } : t)) })),
      deleteActivityType: (id) =>
        set((s) => ({
          activityTypes: s.activityTypes.filter((t) => t.id !== id),
          events: s.events.map((e) => (e.activityTypeId === id ? { ...e, activityTypeId: null } : e)),
          typeFilter: s.typeFilter.filter((x) => x !== id),
        })),

      setPrefs: (patch) => set((s) => ({ prefs: { ...s.prefs, ...patch } })),
      toggleWorkplaceFilter: (id) => set((s) => ({ workplaceFilter: toggle(s.workplaceFilter, id) })),
      toggleTypeFilter: (id) => set((s) => ({ typeFilter: toggle(s.typeFilter, id) })),
      clearFilters: () => set({ workplaceFilter: [], typeFilter: [], query: "" }),
      setQuery: (query) => set({ query }),
      resetAll: () =>
        set({
          events: createSeedEvents(),
          reminders: [],
          workplaces: createSeedWorkplaces(),
          activityTypes: createSeedTypes(),
          prefs: defaultPrefs,
          workplaceFilter: [],
          typeFilter: [],
          query: "",
        }),
    }),
    {
      name: STORAGE_KEY,
      version: 2,
      storage: createJSONStorage(() => localStorage),
      // Se hidrata a mano en el cliente para evitar diferencias con el HTML del servidor.
      skipHydration: true,
      partialize: (s) => ({ events: s.events, reminders: s.reminders, workplaces: s.workplaces, activityTypes: s.activityTypes, prefs: s.prefs }),
      merge: (persisted, current) => {
        const parsed = persistedStateSchema.safeParse(persisted);
        if (!parsed.success) return current; // datos corruptos: conservar los de fábrica
        const p = persisted as Partial<State>;
        // Los ids antiguos ("wp-clinica", "id-…") se convierten a UUID: Postgres los exige para sincronizar.
        const ids = normalizeIds({
          events: p.events ?? current.events,
          workplaces: p.workplaces ?? current.workplaces,
          activityTypes: p.activityTypes ?? current.activityTypes,
        });
        const eventIds = new Set(ids.events.map((e) => e.id));
        const reminders = (p.reminders ?? []).map((r) => ({ ...r, id: stableId(r.id), eventId: stableId(r.eventId) })).filter((r) => eventIds.has(r.eventId));
        return { ...current, ...ids, reminders, prefs: { ...defaultPrefs, ...p.prefs } };
      },
      onRehydrateStorage: () => () => useStore.setState({ hydrated: true }),
    },
  ),
);

/** Lugar por defecto para nuevas actividades. */
export function defaultWorkplaceId(workplaces: Workplace[]): string | null {
  return (workplaces.find((w) => w.isDefault && !w.archived) ?? workplaces.find((w) => !w.archived))?.id ?? null;
}
