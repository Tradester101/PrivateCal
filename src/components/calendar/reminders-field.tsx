"use client";

import { Plus, Trash2 } from "lucide-react";
import { useStore, type ReminderDraft } from "@/lib/store";
import { OFFSET_OPTIONS } from "@/lib/reminders";
import { BUILT_IN_SOUNDS, CUSTOM_SOUND_KEY } from "@/lib/sounds";
import type { ReminderChannel } from "@/lib/types";

const CHANNELS: [ReminderChannel, string][] = [
  ["app", "App"],
  ["whatsapp", "WhatsApp"],
  ["sms", "SMS"],
];

/** Convierte las filas (una por canal) en tarjetas (un desfase con varios canales). */
export function groupReminders(rows: { offsetMinutes: number; channel: ReminderChannel; sound: string | null }[]): ReminderDraft[] {
  const map = new Map<number, ReminderDraft>();
  for (const r of rows) {
    const d = map.get(r.offsetMinutes) ?? { offsetMinutes: r.offsetMinutes, channels: { app: false, whatsapp: false, sms: false }, sound: null };
    d.channels[r.channel] = true;
    d.sound ??= r.sound;
    map.set(r.offsetMinutes, d);
  }
  return [...map.values()].sort((a, b) => b.offsetMinutes - a.offsetMinutes);
}

/** Recordatorio inicial según los canales por defecto del tipo de actividad. */
export function defaultDrafts(channels: Record<ReminderChannel, boolean> | undefined): ReminderDraft[] {
  const c = channels ?? { app: true, whatsapp: false, sms: false };
  return c.app || c.whatsapp || c.sms ? [{ offsetMinutes: 15, channels: { ...c }, sound: null }] : [];
}

export default function RemindersField({ value, onChange }: { value: ReminderDraft[]; onChange: (v: ReminderDraft[]) => void }) {
  const prefs = useStore((s) => s.prefs);
  const update = (i: number, patch: Partial<ReminderDraft>) => onChange(value.map((d, j) => (j === i ? { ...d, ...patch } : d)));
  const toggle = (i: number, c: ReminderChannel) => update(i, { channels: { ...value[i].channels, [c]: !value[i].channels[c] } });
  const add = () => {
    const used = new Set(value.map((d) => d.offsetMinutes));
    const next = OFFSET_OPTIONS.find((o) => !used.has(o.value));
    if (!next) return;
    onChange([...value, { offsetMinutes: next.value, channels: { app: true, whatsapp: false, sms: false }, sound: null }]);
  };
  const needsPhone = value.some((d) => (d.channels.whatsapp && !(prefs.whatsappEnabled && prefs.phone)) || (d.channels.sms && !(prefs.smsEnabled && prefs.phone)));

  return (
    <div className="flex flex-col gap-2" data-testid="reminders-field">
      {value.length === 0 && <p className="text-sm muted">Sin recordatorios.</p>}
      {value.map((d, i) => (
        <div key={d.offsetMinutes + ":" + i} className="surface flex flex-col gap-2 p-2.5" data-testid="reminder-row">
          <div className="flex items-center gap-2">
            <select
              className="field"
              aria-label="Cuándo avisar"
              value={d.offsetMinutes}
              onChange={(e) => update(i, { offsetMinutes: Number(e.target.value) })}
              data-testid="reminder-offset"
            >
              {OFFSET_OPTIONS.map((o) => (
                <option key={o.value} value={o.value} disabled={value.some((x, j) => j !== i && x.offsetMinutes === o.value)}>
                  {o.label}
                </option>
              ))}
              {!OFFSET_OPTIONS.some((o) => o.value === d.offsetMinutes) && <option value={d.offsetMinutes}>{d.offsetMinutes} min antes</option>}
            </select>
            <button type="button" className="btn btn-ghost !min-h-9 !p-2" aria-label="Quitar recordatorio" onClick={() => onChange(value.filter((_, j) => j !== i))} data-testid="reminder-remove">
              <Trash2 size={15} />
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Canales">
            {CHANNELS.map(([c, label]) => (
              <button key={c} type="button" className="chip" aria-pressed={d.channels[c]} onClick={() => toggle(i, c)} data-testid={`reminder-ch-${c}`}>
                {label}
              </button>
            ))}
            <select className="field !min-h-8 !w-auto !py-1 text-sm" aria-label="Sonido" value={d.sound ?? ""} onChange={(e) => update(i, { sound: e.target.value || null })} data-testid="reminder-sound">
              <option value="">Sonido predeterminado</option>
              {BUILT_IN_SOUNDS.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
              {prefs.customSoundPath && <option value={CUSTOM_SOUND_KEY}>Mi sonido</option>}
            </select>
          </div>
        </div>
      ))}
      <button type="button" className="btn self-start" onClick={add} disabled={value.length >= OFFSET_OPTIONS.length} data-testid="reminder-add">
        <Plus size={16} /> Añadir recordatorio
      </button>
      {needsPhone && (
        <p className="text-xs text-amber-700 dark:text-amber-300" role="note" data-testid="reminder-phone-hint">
          WhatsApp/SMS no están activos: configura tu teléfono en Ajustes → Recordatorios.
        </p>
      )}
    </div>
  );
}
