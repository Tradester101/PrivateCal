import { firesInWindow } from "@/lib/reminders";
import type { ActivityType, CalendarEvent, Reminder, Workplace } from "@/lib/types";
import { MessagingError, type ExternalMessagingProvider, type MessagingChannel } from "../messaging/provider";
import { e164Schema, formatInZone, isValidZone, renderTemplate } from "../messaging/template";

/** Avisos con hasta 20 min de retraso aún se envían (el planificador externo puede tardar). */
export const GRACE_MINUTES = 20;
export const MAX_ATTEMPTS = 3;
const STUCK_PENDING_MS = 10 * 60_000;

export type UserPrefs = {
  userId: string;
  phone: string | null;
  whatsappEnabled: boolean;
  smsEnabled: boolean;
  template: string;
  timezone: string;
};

export type ServerRule = Reminder & { userId: string };
export type Claim = { logId: string; attempt: number };

/** Acceso a datos que necesita el cron. En producción lo implementa Supabase; en las pruebas, memoria. */
export interface ReminderStore {
  listRules(): Promise<ServerRule[]>;
  loadEvents(ids: string[]): Promise<CalendarEvent[]>;
  loadPrefs(userIds: string[]): Promise<UserPrefs[]>;
  loadLookups(userIds: string[]): Promise<{ workplaces: Workplace[]; types: ActivityType[] }>;
  /** Reserva el aviso (reminder, ocurrencia). null si ya está enviado o en curso: así nunca se duplica. */
  claim(rule: ServerRule, channel: MessagingChannel, occurrenceStart: string, now: Date): Promise<Claim | null>;
  finish(claim: Claim, result: { ok: true; providerId: string } | { ok: false; error: string; final: boolean }): Promise<void>;
}

export type RunSummary = { rules: number; due: number; sent: number; failed: number; skipped: number; duplicates: number };

/** Ejecuta `fn` con la zona horaria del usuario: las recurrencias (BYDAY, etc.) se expanden en hora local. */
export function withTimezone<T>(tz: string, fn: () => T): T {
  const prev = process.env.TZ;
  process.env.TZ = isValidZone(tz) ? tz : "America/Caracas";
  try {
    return fn();
  } finally {
    if (prev === undefined) delete process.env.TZ;
    else process.env.TZ = prev;
  }
}

export async function runSendReminders(opts: {
  store: ReminderStore;
  providerFor: (channel: MessagingChannel) => ExternalMessagingProvider | null;
  now?: Date;
}): Promise<RunSummary> {
  const { store, providerFor } = opts;
  const now = opts.now ?? new Date();
  const from = new Date(now.getTime() - GRACE_MINUTES * 60_000);
  const summary: RunSummary = { rules: 0, due: 0, sent: 0, failed: 0, skipped: 0, duplicates: 0 };

  const rules = (await store.listRules()).filter((r) => r.channel !== "app");
  summary.rules = rules.length;
  if (!rules.length) return summary;

  const userIds = [...new Set(rules.map((r) => r.userId))];
  const [events, prefsList, lookups] = await Promise.all([store.loadEvents([...new Set(rules.map((r) => r.eventId))]), store.loadPrefs(userIds), store.loadLookups(userIds)]);
  const prefsByUser = new Map(prefsList.map((p) => [p.userId, p]));
  const eventsById = new Map(events.map((e) => [e.id, e]));
  const place = new Map(lookups.workplaces.map((w) => [w.id, w.name]));
  const type = new Map(lookups.types.map((t) => [t.id, t.name]));

  for (const userId of userIds) {
    const prefs = prefsByUser.get(userId);
    const userRules = rules.filter((r) => r.userId === userId);
    const userEvents = userRules.map((r) => eventsById.get(r.eventId)).filter((e): e is CalendarEvent => Boolean(e));
    if (!prefs || !userEvents.length) continue;

    const fires = withTimezone(prefs.timezone, () => firesInWindow(userEvents, userRules, from, now));
    for (const fire of fires) {
      summary.due++;
      const channel = fire.reminder.channel as MessagingChannel;
      const enabled = channel === "whatsapp" ? prefs.whatsappEnabled : prefs.smsEnabled;
      const phone = prefs.phone && e164Schema.safeParse(prefs.phone).success ? prefs.phone : null;
      const provider = providerFor(channel);
      if (!enabled || !phone || !provider) {
        summary.skipped++;
        continue;
      }

      const rule = fire.reminder as ServerRule;
      const claim = await store.claim(rule, channel, fire.occurrenceStart, now);
      if (!claim) {
        summary.duplicates++;
        continue;
      }

      const when = formatInZone(new Date(fire.occurrenceStart), prefs.timezone);
      const body = renderTemplate(prefs.template, {
        titulo: fire.event.title,
        tipo: (fire.event.activityTypeId && type.get(fire.event.activityTypeId)) || "",
        lugar: fire.event.location || (fire.event.workplaceId && place.get(fire.event.workplaceId)) || "",
        hora: when.hora,
        fecha: when.fecha,
      });
      try {
        const { id } = await provider.send({ to: phone, body, channel });
        await store.finish(claim, { ok: true, providerId: id });
        summary.sent++;
      } catch (e) {
        const err = e instanceof MessagingError ? e : new MessagingError(e instanceof Error ? e.message : "error", true);
        await store.finish(claim, { ok: false, error: err.message, final: !err.retryable || claim.attempt >= MAX_ATTEMPTS });
        summary.failed++;
      }
    }
  }
  return summary;
}

export { STUCK_PENDING_MS };
