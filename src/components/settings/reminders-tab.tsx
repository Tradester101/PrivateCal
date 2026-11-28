"use client";

import { useRef, useState } from "react";
import { Bell, BellOff, Play, Send, Trash2, Upload } from "lucide-react";
import { ActivityIcon } from "@/lib/icons";
import { BUILT_IN_SOUNDS, CUSTOM_SOUND_KEY, playSound } from "@/lib/sounds";
import { DEFAULT_TEMPLATE, useStore } from "@/lib/store";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase/client";
import { getCustomSoundUrl, removeCustomSound, uploadCustomSound } from "@/lib/supabase/sounds";
import { useSyncStatus } from "@/lib/sync/status";
import type { ReminderChannel } from "@/lib/types";
import { e164Schema, messageTemplateSchema } from "@/lib/validation";
import { renderTemplate } from "@/server/messaging/template";

const deviceZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Caracas";
  } catch {
    return "America/Caracas";
  }
};

const VARS = ["titulo", "tipo", "lugar", "hora", "fecha"] as const;
const SAMPLE = { titulo: "Colecistectomía", tipo: "Cirugías", lugar: "Quirófano Sur", hora: "08:00", fecha: "lun 2 mar" };

export default function RemindersTab() {
  return (
    <div className="flex flex-col gap-6" data-testid="reminders-tab">
      <DeviceNotifications />
      <SoundSection />
      <TypeSection />
      <MessagingSection />
    </div>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold">{title}</h3>
      {hint && <p className="text-xs muted">{hint}</p>}
      {children}
    </section>
  );
}

function DeviceNotifications() {
  const supported = typeof Notification !== "undefined";
  const [perm, setPerm] = useState<NotificationPermission | "unsupported">(supported ? Notification.permission : "unsupported");
  return (
    <Section title="Avisos en este dispositivo" hint="Los recordatorios del canal «App» suenan y se muestran mientras la app está abierta; con permiso también como notificación del sistema.">
      <div className="flex items-center gap-3" data-testid="notif-status">
        {perm === "granted" ? <Bell className="size-4 text-[var(--accent-primary)]" aria-hidden /> : <BellOff className="size-4" aria-hidden />}
        <span className="text-sm">
          {perm === "granted" ? "Notificaciones activadas" : perm === "denied" ? "Bloqueadas: actívalas en los ajustes del navegador" : perm === "unsupported" ? "Este navegador no admite notificaciones" : "Notificaciones desactivadas"}
        </span>
        {perm === "default" && (
          <button className="btn" onClick={async () => setPerm(await Notification.requestPermission())} data-testid="notif-enable">
            Activar
          </button>
        )}
      </div>
    </Section>
  );
}

function SoundSection() {
  const prefs = useStore((s) => s.prefs);
  const setPrefs = useStore((s) => s.setPrefs);
  const signedIn = useSyncStatus((s) => Boolean(s.email));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const options = [...BUILT_IN_SOUNDS.map((s) => ({ key: s.key, label: s.label })), ...(prefs.customSoundPath ? [{ key: CUSTOM_SOUND_KEY, label: "Mi sonido" }] : [])];
  const preview = async (key: string) => void (await playSound(key, key === CUSTOM_SOUND_KEY ? await getCustomSoundUrl(prefs.customSoundPath) : null));

  async function onFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    setBusy(true);
    const r = await uploadCustomSound(file);
    setBusy(false);
    if (fileRef.current) fileRef.current.value = "";
    if (!r.ok) return setError(r.error);
    setPrefs({ customSoundPath: r.path, defaultSound: CUSTOM_SOUND_KEY });
  }

  return (
    <Section title="Sonido predeterminado" hint="Se usa cuando el recordatorio y el tipo de actividad no tienen uno propio.">
      <div className="grid gap-1.5" role="radiogroup" aria-label="Sonido predeterminado">
        {options.map((o) => (
          <div key={o.key} className="flex items-center gap-2">
            <button role="radio" aria-checked={prefs.defaultSound === o.key} className="chip flex-1 !justify-start !py-2" onClick={() => setPrefs({ defaultSound: o.key })} data-testid={`sound-${o.key}`}>
              {o.label}
            </button>
            <button className="btn !min-h-9 !px-3" aria-label={`Escuchar ${o.label}`} onClick={() => void preview(o.key)} data-testid={`sound-play-${o.key}`}>
              <Play size={14} /> Escuchar
            </button>
          </div>
        ))}
      </div>

      <div className="surface flex flex-col gap-2 p-3">
        <p className="text-sm font-medium">Sonido propio</p>
        <p className="text-xs muted">MP3 o WAV de hasta 1 MB. Se guarda de forma privada en tu cuenta.</p>
        <div className="flex flex-wrap items-center gap-2">
          <input ref={fileRef} type="file" accept=".mp3,.wav,audio/mpeg,audio/wav" className="sr-only" id="sound-file" onChange={(e) => void onFile(e.target.files?.[0])} data-testid="sound-file" />
          <label htmlFor="sound-file" className={`btn ${!signedIn || busy ? "pointer-events-none opacity-50" : "cursor-pointer"}`} aria-disabled={!signedIn || busy}>
            <Upload size={15} /> {busy ? "Subiendo…" : prefs.customSoundPath ? "Reemplazar" : "Subir archivo"}
          </label>
          {prefs.customSoundPath && (
            <button
              className="btn btn-danger"
              onClick={async () => {
                await removeCustomSound(prefs.customSoundPath as string);
                setPrefs({ customSoundPath: null, defaultSound: prefs.defaultSound === CUSTOM_SOUND_KEY ? "minimal" : prefs.defaultSound });
              }}
              data-testid="sound-remove"
            >
              <Trash2 size={15} /> Quitar
            </button>
          )}
        </div>
        {!signedIn && <p className="text-xs muted">{isSupabaseConfigured ? "Inicia sesión para subir un sonido propio." : "Requiere configurar la nube (Supabase)."}</p>}
        {error && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400" data-testid="sound-error">
            {error}
          </p>
        )}
      </div>
    </Section>
  );
}

const CHANNEL_LABELS: [ReminderChannel, string][] = [["app", "App"], ["whatsapp", "WhatsApp"], ["sms", "SMS"]];

function TypeSection() {
  const types = useStore((s) => s.activityTypes);
  const hasCustom = useStore((s) => Boolean(s.prefs.customSoundPath));
  const update = useStore((s) => s.updateActivityType);
  return (
    <Section title="Por tipo de actividad" hint="Sonido y canales que se proponen al crear una actividad de ese tipo.">
      <ul className="flex flex-col gap-2">
        {types.map((t) => (
          <li key={t.id} className="surface flex flex-col gap-2 p-2.5" data-testid={`type-row-${t.name}`}>
            <div className="flex items-center gap-2">
              <ActivityIcon name={t.icon} size={16} />
              <span className="flex-1 truncate text-sm font-medium">{t.name}</span>
              <select className="field !min-h-8 !w-auto !py-1 text-sm" aria-label={`Sonido de ${t.name}`} value={t.defaultSound ?? ""} onChange={(e) => update(t.id, { defaultSound: e.target.value || null })} data-testid="type-sound">
                <option value="">Predeterminado</option>
                {BUILT_IN_SOUNDS.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
                {hasCustom && <option value={CUSTOM_SOUND_KEY}>Mi sonido</option>}
              </select>
            </div>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Canales de ${t.name}`}>
              {CHANNEL_LABELS.map(([c, label]) => (
                <button key={c} className="chip" aria-pressed={t.defaultChannels[c]} onClick={() => update(t.id, { defaultChannels: { ...t.defaultChannels, [c]: !t.defaultChannels[c] } })} data-testid={`type-ch-${c}`}>
                  {label}
                </button>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function MessagingSection() {
  const prefs = useStore((s) => s.prefs);
  const setPrefs = useStore((s) => s.setPrefs);
  const email = useSyncStatus((s) => s.email);
  const [phone, setPhone] = useState(prefs.phone);
  const [tpl, setTpl] = useState(prefs.messageTemplate);
  const [test, setTest] = useState<{ ok: boolean; text: string } | null>(null);
  const [sending, setSending] = useState<"whatsapp" | "sms" | null>(null);
  const tplRef = useRef<HTMLTextAreaElement>(null);

  const phoneCheck = phone.trim() === "" ? null : e164Schema.safeParse(phone);
  const phoneError = phoneCheck && !phoneCheck.success ? phoneCheck.error.issues[0].message : null;
  const tplCheck = messageTemplateSchema.safeParse(tpl);
  const tplError = tplCheck.success ? null : tplCheck.error.issues[0].message;
  const validPhone = Boolean(prefs.phone) && e164Schema.safeParse(prefs.phone).success;

  const commitPhone = (v: string) => {
    setPhone(v);
    const ok = v.trim() === "" || e164Schema.safeParse(v).success;
    if (ok) setPrefs({ phone: v.trim(), ...(v.trim() === "" ? { whatsappEnabled: false, smsEnabled: false } : {}) });
  };
  const commitTpl = (v: string) => {
    setTpl(v);
    if (messageTemplateSchema.safeParse(v).success) setPrefs({ messageTemplate: v.trim() });
  };
  const insertVar = (name: string) => {
    const el = tplRef.current;
    const at = el?.selectionStart ?? tpl.length;
    const end = el?.selectionEnd ?? at;
    commitTpl(`${tpl.slice(0, at)}{{${name}}}${tpl.slice(end)}`);
    requestAnimationFrame(() => el?.focus());
  };

  async function sendTest(channel: "whatsapp" | "sms") {
    setSending(channel);
    setTest(null);
    try {
      const { data } = (await getSupabase()?.auth.getSession()) ?? { data: { session: null } };
      const res = await fetch("/api/messaging/test", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token ?? ""}` },
        body: JSON.stringify({ channel, phone: prefs.phone, template: prefs.messageTemplate, timeZone: prefs.timezone }),
      });
      const j = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      setTest(j.ok ? { ok: true, text: `Mensaje de prueba enviado por ${channel === "sms" ? "SMS" : "WhatsApp"}.` } : { ok: false, text: j.error ?? "No se pudo enviar." });
    } catch {
      setTest({ ok: false, text: "Sin conexión con el servidor." });
    } finally {
      setSending(null);
    }
  }

  return (
    <Section title="Recordatorios por WhatsApp y SMS" hint="Los envía el servidor aunque la app esté cerrada.">
      <label className="block text-sm">
        <span className="mb-1 block muted">Tu teléfono (formato internacional)</span>
        <input className="field" inputMode="tel" autoComplete="tel" placeholder="+584121234567" value={phone} aria-invalid={Boolean(phoneError)} onChange={(e) => commitPhone(e.target.value)} data-testid="phone-input" />
        {phoneError && (
          <span role="alert" className="mt-1 block text-xs text-red-600 dark:text-red-400" data-testid="phone-error">
            {phoneError}
          </span>
        )}
      </label>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Canales externos">
        <button className="chip" aria-pressed={prefs.whatsappEnabled} disabled={!validPhone} onClick={() => setPrefs({ whatsappEnabled: !prefs.whatsappEnabled })} data-testid="toggle-whatsapp">
          WhatsApp {prefs.whatsappEnabled ? "activado" : "desactivado"}
        </button>
        <button className="chip" aria-pressed={prefs.smsEnabled} disabled={!validPhone} onClick={() => setPrefs({ smsEnabled: !prefs.smsEnabled })} data-testid="toggle-sms">
          SMS {prefs.smsEnabled ? "activado" : "desactivado"}
        </button>
      </div>

      <p className="text-xs muted" data-testid="timezone-note">
        Zona horaria de los mensajes: <strong>{prefs.timezone}</strong>
        {prefs.timezone !== deviceZone() && (
          <button className="link ml-2 !p-0" onClick={() => setPrefs({ timezone: deviceZone() })} data-testid="timezone-use-device">
            Usar la de este dispositivo ({deviceZone()})
          </button>
        )}
      </p>

      <label className="block text-sm">
        <span className="mb-1 block muted">Plantilla del mensaje</span>
        <textarea ref={tplRef} className="field" rows={3} value={tpl} aria-invalid={Boolean(tplError)} onChange={(e) => commitTpl(e.target.value)} data-testid="template-input" />
      </label>
      <div className="flex flex-wrap gap-1.5" aria-label="Variables disponibles">
        {VARS.map((v) => (
          <button key={v} className="chip font-mono" onClick={() => insertVar(v)} data-testid={`var-${v}`}>
            {`{{${v}}}`}
          </button>
        ))}
        <button className="chip" onClick={() => commitTpl(DEFAULT_TEMPLATE)}>
          Restablecer
        </button>
      </div>
      {tplError && (
        <p role="alert" className="text-xs text-red-600 dark:text-red-400">
          {tplError}
        </p>
      )}
      <div className="surface p-2.5">
        <p className="text-xs muted">Vista previa</p>
        <p className="text-sm" data-testid="template-preview">
          {tplCheck.success ? renderTemplate(tpl, SAMPLE) : "—"}
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {(["whatsapp", "sms"] as const).map((c) => (
          <button key={c} className="btn" disabled={!validPhone || !email || sending !== null} onClick={() => void sendTest(c)} data-testid={`test-${c}`}>
            <Send size={15} /> {sending === c ? "Enviando…" : `Enviar prueba por ${c === "sms" ? "SMS" : "WhatsApp"}`}
          </button>
        ))}
      </div>
      {!email && <p className="text-xs muted">Para probar el envío inicia sesión: los mensajes los manda el servidor en nombre de tu cuenta.</p>}
      {test && (
        <p role={test.ok ? "status" : "alert"} className={`rounded-lg px-3 py-2 text-sm ${test.ok ? "bg-[var(--accent-soft)]" : "bg-red-500/10 text-red-600 dark:text-red-400"}`} data-testid="test-result">
          {test.text}
        </p>
      )}
    </Section>
  );
}
