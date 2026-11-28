"use client";

import { useEffect, useRef, useState } from "react";
import { Bell, X } from "lucide-react";
import { firesInWindow, describeOffset } from "@/lib/reminders";
import { playSound, resolveSoundKey } from "@/lib/sounds";
import { useStore } from "@/lib/store";
import { getCustomSoundUrl } from "@/lib/supabase/sounds";
import { formatTimeRange } from "@/lib/calendar";
import { isNativeApp } from "@/lib/native/local-notifications";

type Toast = { id: string; title: string; body: string };

const FIRED_KEY = "privatecal-fired-v1";
const TICK_MS = 15_000;
/** Al abrir la app solo se recuperan avisos de los últimos minutos, no los de horas atrás. */
const CATCH_UP_MS = 2 * 60_000;

function loadFired(): string[] {
  try {
    return JSON.parse(localStorage.getItem(FIRED_KEY) ?? "[]") as string[];
  } catch {
    return [];
  }
}

export async function showSystemNotification(title: string, body: string, tag: string): Promise<void> {
  if (isNativeApp()) return; // en el APK avisa la notificación nativa programada
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  const options: NotificationOptions = { body, tag, icon: "/icons/icon-192.png", badge: "/icons/icon-192.png", silent: true };
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) return void (await reg.showNotification(title, options));
    new Notification(title, options);
  } catch {
    /* algunos navegadores móviles solo permiten notificaciones desde el service worker */
  }
}

/** Dispara los recordatorios del canal "app" mientras la aplicación está abierta. */
export default function ReminderRunner() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const last = useRef(0);

  useEffect(() => {
    last.current = Date.now() - CATCH_UP_MS;
    const fired = new Set(loadFired());
    const tick = async () => {
      const now = new Date();
      const from = new Date(last.current);
      last.current = now.getTime();
      const { events, reminders, activityTypes, prefs } = useStore.getState();
      const due = firesInWindow(events, reminders.filter((r) => r.channel === "app"), from, now).filter((f) => !fired.has(`${f.reminder.id}@${f.occurrenceStart}`));
      if (!due.length) return;

      for (const f of due) fired.add(`${f.reminder.id}@${f.occurrenceStart}`);
      try {
        localStorage.setItem(FIRED_KEY, JSON.stringify([...fired].slice(-300)));
      } catch {
        /* sin almacenamiento: puede repetirse tras recargar */
      }

      const items = due.map((f) => {
        const s = new Date(f.occurrenceStart);
        const end = new Date(s.getTime() + (new Date(f.event.end).getTime() - new Date(f.event.start).getTime()));
        const when = f.reminder.offsetMinutes === 0 ? "Ahora" : describeOffset(f.reminder.offsetMinutes).replace(" antes", "");
        return { f, toast: { id: `${f.reminder.id}@${f.occurrenceStart}`, title: f.event.title, body: `${when} · ${formatTimeRange(s, end)}` } };
      });
      setToasts((t) => [...t, ...items.map((i) => i.toast)].slice(-4));
      for (const { toast } of items) void showSystemNotification(toast.title, toast.body, toast.id);

      // Un solo sonido por tanda: el del primer aviso (evita una cacofonía si coinciden varios).
      const first = items[0].f;
      const type = activityTypes.find((t) => t.id === first.event.activityTypeId);
      const key = resolveSoundKey({ reminder: first.reminder.sound, type: type?.defaultSound, global: prefs.defaultSound, hasCustom: Boolean(prefs.customSoundPath) });
      void playSound(key, key === "custom" ? await getCustomSoundUrl(prefs.customSoundPath) : null);
    };
    const id = setInterval(() => void tick(), TICK_MS);
    void tick();
    return () => clearInterval(id);
  }, []);

  if (!toasts.length) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-3 z-[60] flex flex-col items-center gap-2 px-3" aria-live="polite" data-testid="toasts">
      {toasts.map((t) => (
        <div key={t.id} className="surface pointer-events-auto flex w-full max-w-sm items-start gap-3 p-3 shadow-lg" role="status" data-testid="reminder-toast">
          <Bell className="mt-0.5 size-4 shrink-0 text-[var(--accent-primary)]" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{t.title}</p>
            <p className="text-xs muted">{t.body}</p>
          </div>
          <button className="btn btn-ghost !min-h-8 !p-1.5" aria-label="Cerrar aviso" onClick={() => setToasts((l) => l.filter((x) => x.id !== t.id))}>
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
