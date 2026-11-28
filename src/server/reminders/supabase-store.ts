import type { SupabaseClient } from "@supabase/supabase-js";
import { activityTypeRowSchema, eventRowSchema, rowToActivityType, rowToEvent, rowToWorkplace, workplaceRowSchema } from "@/lib/sync/mappers";
import { MAX_ATTEMPTS, STUCK_PENDING_MS, type Claim, type ReminderStore, type ServerRule, type UserPrefs } from "./run";

const chunks = <T,>(list: T[], size: number) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size));

function must<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return (res.data ?? ([] as unknown)) as T;
}

/** Implementación de producción del acceso a datos del cron (usa la clave service_role: salta RLS). */
export function supabaseStore(sb: SupabaseClient): ReminderStore {
  return {
    async listRules() {
      const rows = must(await sb.from("reminders").select("id,event_id,user_id,offset_minutes,channel,sound_key").in("channel", ["whatsapp", "sms"]).limit(5000)) as Record<string, unknown>[];
      return rows.map((r) => ({
        id: r.id as string,
        eventId: r.event_id as string,
        userId: r.user_id as string,
        offsetMinutes: r.offset_minutes as number,
        channel: r.channel as ServerRule["channel"],
        sound: (r.sound_key as string | null) ?? null,
      }));
    },

    async loadEvents(ids) {
      const out = [];
      for (const group of chunks(ids, 100)) {
        for (const row of must(await sb.from("events").select("*").in("id", group)) as unknown[]) {
          const p = eventRowSchema.safeParse(row);
          if (p.success) out.push(rowToEvent(p.data));
        }
      }
      return out;
    },

    async loadPrefs(userIds) {
      const rows = must(await sb.from("user_preferences").select("user_id,phone_e164,whatsapp_enabled,sms_enabled,message_template,timezone").in("user_id", userIds)) as Record<string, unknown>[];
      return rows.map(
        (r): UserPrefs => ({
          userId: r.user_id as string,
          phone: (r.phone_e164 as string | null) ?? null,
          whatsappEnabled: Boolean(r.whatsapp_enabled),
          smsEnabled: Boolean(r.sms_enabled),
          template: (r.message_template as string) || "Recordatorio: {{titulo}} · {{fecha}} {{hora}}",
          timezone: (r.timezone as string) || "America/Caracas",
        }),
      );
    },

    async loadLookups(userIds) {
      const [w, t] = await Promise.all([sb.from("workplaces").select("*").in("user_id", userIds), sb.from("activity_types").select("*").in("user_id", userIds)]);
      return {
        workplaces: (must(w) as unknown[]).flatMap((r) => { const p = workplaceRowSchema.safeParse(r); return p.success ? [rowToWorkplace(p.data)] : []; }),
        types: (must(t) as unknown[]).flatMap((r) => { const p = activityTypeRowSchema.safeParse(r); return p.success ? [rowToActivityType(p.data)] : []; }),
      };
    },

    async claim(rule, channel, occurrenceStart, now): Promise<Claim | null> {
      // 1) ¿Es nuevo? El índice único (reminder_id, occurrence_start) hace atómica la reserva.
      const ins = await sb
        .from("notification_logs")
        .upsert({ reminder_id: rule.id, user_id: rule.userId, channel, status: "pending", occurrence_start: occurrenceStart, attempts: 1 }, { onConflict: "reminder_id,occurrence_start", ignoreDuplicates: true })
        .select("id");
      if (ins.error) throw new Error(ins.error.message);
      if (ins.data?.length) return { logId: ins.data[0].id as string, attempt: 1 };

      // 2) Ya existía: solo se reintenta si falló (con intentos disponibles) o quedó "pendiente" tras una caída.
      const prev = must(await sb.from("notification_logs").select("id,status,attempts,updated_at").eq("reminder_id", rule.id).eq("occurrence_start", occurrenceStart).maybeSingle()) as unknown as { id: string; status: string; attempts: number; updated_at: string } | null;
      if (!prev) return null;
      const stuck = prev.status === "pending" && now.getTime() - new Date(prev.updated_at).getTime() > STUCK_PENDING_MS;
      const retry = prev.status === "failed" && prev.attempts < MAX_ATTEMPTS;
      if (!stuck && !retry) return null;
      const upd = await sb
        .from("notification_logs")
        .update({ status: "pending", attempts: prev.attempts + 1 })
        .eq("id", prev.id)
        .eq("status", prev.status)
        .eq("attempts", prev.attempts) // si otro proceso ya lo tomó, no coincide y no devuelve filas
        .select("id");
      if (upd.error) throw new Error(upd.error.message);
      return upd.data?.length ? { logId: prev.id, attempt: prev.attempts + 1 } : null;
    },

    async finish(claim, result) {
      const patch = result.ok
        ? { status: "sent", provider_message_id: result.providerId, error_message: null }
        : { status: "failed", error_message: result.error, ...(result.final ? { attempts: MAX_ATTEMPTS } : {}) };
      const { error } = await sb.from("notification_logs").update(patch).eq("id", claim.logId);
      if (error) throw new Error(error.message);
    },
  };
}
