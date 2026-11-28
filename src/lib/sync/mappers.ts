import { z } from "zod";
import type { ActivityType, CalendarEvent, Preferences, Workplace } from "../types";

const iso = (v: string) => new Date(v).toISOString();
const ts = z.string().refine((v) => !Number.isNaN(new Date(v).getTime()), "fecha inválida");
const channelsSchema = z.object({ app: z.boolean(), whatsapp: z.boolean(), sms: z.boolean() });

/* ---------- Filas tal como llegan de Postgres (validadas) ---------- */

export const workplaceRowSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  color_hex: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  address: z.string().nullable(),
  is_archived: z.boolean(),
  is_default: z.boolean(),
  created_at: ts,
});

export const activityTypeRowSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  icon: z.string(),
  default_duration_min: z.number().int(),
  default_sound: z.string().nullable(),
  default_channels: channelsSchema.catch({ app: true, whatsapp: false, sms: false }),
  created_at: ts,
});

export const eventRowSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  description: z.string().nullable(),
  location: z.string().nullable(),
  workplace_id: z.uuid().nullable(),
  activity_type_id: z.uuid().nullable(),
  start_at: ts,
  end_at: ts,
  is_all_day: z.boolean(),
  recurrence_rule: z.string().nullable(),
  exdates: z.array(ts).nullable(),
  checklist: z.array(z.object({ id: z.string(), text: z.string(), done: z.boolean() })).catch([]),
  status: z.enum(["scheduled", "completed", "cancelled"]),
  created_at: ts,
  updated_at: ts,
});

export const prefsRowSchema = z.object({
  theme_mode: z.enum(["system", "light", "dark"]).catch("system"),
  color_palette: z
    .enum(["proton-violet", "clinical-teal", "nordic-slate", "warm-sand", "midnight-indigo"])
    .catch("proton-violet"),
  custom_accent: z.string().regex(/^#[0-9A-Fa-f]{6}$/).nullable().catch(null),
  default_view: z.enum(["day", "three", "week", "month", "agenda", "auto"]).catch("auto"),
});

/* ---------- Fila → modelo local ---------- */

export const rowToWorkplace = (r: z.infer<typeof workplaceRowSchema>): Workplace => ({
  id: r.id,
  name: r.name,
  color: r.color_hex,
  address: r.address ?? "",
  isDefault: r.is_default,
  archived: r.is_archived,
  createdAt: iso(r.created_at),
});

export const rowToActivityType = (r: z.infer<typeof activityTypeRowSchema>): ActivityType => ({
  id: r.id,
  name: r.name,
  icon: r.icon,
  defaultDurationMin: r.default_duration_min,
  defaultChannels: r.default_channels,
  defaultSound: r.default_sound,
  createdAt: iso(r.created_at),
});

export const rowToEvent = (r: z.infer<typeof eventRowSchema>): CalendarEvent => ({
  id: r.id,
  title: r.title,
  description: r.description ?? "",
  location: r.location ?? "",
  workplaceId: r.workplace_id,
  activityTypeId: r.activity_type_id,
  start: iso(r.start_at),
  end: iso(r.end_at),
  allDay: r.is_all_day,
  recurrence: r.recurrence_rule,
  exdates: (r.exdates ?? []).map(iso),
  checklist: r.checklist,
  status: r.status,
  createdAt: iso(r.created_at),
  updatedAt: iso(r.updated_at),
});

export const rowToPrefs = (r: z.infer<typeof prefsRowSchema>): Preferences => ({
  themeMode: r.theme_mode,
  palette: r.color_palette,
  customAccent: r.custom_accent,
  defaultView: r.default_view,
});

/* ---------- Modelo local → carga útil para upsert ----------
 * Sin user_id ni marcas de tiempo del servidor: así la misma carga sirve de huella para detectar cambios. */

export const workplacePayload = (w: Workplace) => ({
  id: w.id,
  name: w.name,
  color_hex: w.color,
  address: w.address || null,
  is_archived: w.archived,
  is_default: w.isDefault,
});

export const activityTypePayload = (t: ActivityType) => ({
  id: t.id,
  name: t.name,
  icon: t.icon,
  default_duration_min: t.defaultDurationMin,
  default_sound: t.defaultSound,
  default_channels: t.defaultChannels,
});

export const eventPayload = (e: CalendarEvent) => ({
  id: e.id,
  title: e.title,
  description: e.description,
  location: e.location,
  workplace_id: e.workplaceId,
  activity_type_id: e.activityTypeId,
  start_at: iso(e.start),
  end_at: iso(e.end),
  is_all_day: e.allDay,
  recurrence_rule: e.recurrence,
  exdates: e.exdates.map(iso),
  checklist: e.checklist,
  status: e.status,
});

export const prefsPayload = (p: Preferences) => ({
  theme_mode: p.themeMode,
  color_palette: p.palette,
  custom_accent: p.customAccent,
  default_view: p.defaultView,
});

/** Huella estable de una carga útil (el orden de claves es fijo porque lo construyen las funciones de arriba). */
export const keyOf = (payload: unknown): string => JSON.stringify(payload);
