"use client";

import { useMemo, useState } from "react";
import { addDays, addMinutes } from "date-fns";
import { Plus, Trash2 } from "lucide-react";
import { Sheet } from "@/components/ui/sheet";
import { fromLocalInput, toDateInput, toLocalInput, uid } from "@/lib/calendar";
import type { EventPatch } from "@/lib/event-ops";
import { ActivityIcon } from "@/lib/icons";
import {
  NO_RECURRENCE,
  describeRRule,
  fromRRule,
  toRRule,
  type RecurrenceKind,
  type RecurrenceSpec,
  type Weekday,
} from "@/lib/recurrence";
import { defaultWorkplaceId, useStore, type ReminderDraft } from "@/lib/store";
import RemindersField, { defaultDrafts, groupReminders } from "./reminders-field";
import type { ChecklistItem, EventStatus, Occurrence } from "@/lib/types";
import { eventFormSchema, fieldErrors } from "@/lib/validation";

export type EditorTarget = { kind: "create"; start: Date } | { kind: "edit"; occ: Occurrence };

type Props = {
  target: EditorTarget;
  onClose: () => void;
  onSave: (patch: EventPatch, reminders: ReminderDraft[]) => void;
  onDelete?: (occ: Occurrence) => void;
};

const KIND_OPTIONS: [RecurrenceKind, string][] = [
  ["none", "No se repite"],
  ["daily", "Todos los días"],
  ["weekdays", "Días específicos de la semana"],
  ["weekly", "Cada semana"],
  ["biweekly", "Cada 2 semanas (quincenal)"],
  ["monthly", "Cada mes"],
  ["everyN", "Cada N días"],
];
// Lunes primero, como en la grilla.
const WEEK_BUTTONS: [Weekday, string][] = [[1, "L"], [2, "M"], [3, "X"], [4, "J"], [5, "V"], [6, "S"], [0, "D"]];
const STATUS_OPTIONS: [EventStatus, string][] = [["scheduled", "Programada"], ["completed", "Completada"], ["cancelled", "Cancelada"]];

export default function EventEditor({ target, onClose, onSave, onDelete }: Props) {
  const workplaces = useStore((s) => s.workplaces);
  const types = useStore((s) => s.activityTypes);
  const reminderRows = useStore((s) => s.reminders);
  const editing = target.kind === "edit" ? target.occ : null;
  const ev = editing?.event;

  const init = useMemo(() => {
    if (editing && ev) {
      const allDay = ev.allDay;
      return {
        title: ev.title,
        description: ev.description,
        location: ev.location,
        workplaceId: ev.workplaceId,
        activityTypeId: ev.activityTypeId,
        allDay,
        start: allDay ? toDateInput(editing.start) : toLocalInput(editing.start),
        // En "todo el día" el fin guardado es exclusivo; el formulario muestra el último día incluido.
        end: allDay ? toDateInput(addDays(editing.end, -1)) : toLocalInput(editing.end),
        recurrence: fromRRule(ev.recurrence, new Date(ev.start)),
        status: ev.status,
        checklist: ev.checklist,
        reminders: groupReminders(reminderRows.filter((r) => r.eventId === ev.id)),
      };
    }
    const start = target.kind === "create" ? target.start : new Date();
    const type = types[0];
    return {
      title: "",
      description: "",
      location: "",
      workplaceId: defaultWorkplaceId(workplaces),
      activityTypeId: type?.id ?? null,
      allDay: false,
      start: toLocalInput(start),
      end: toLocalInput(addMinutes(start, type?.defaultDurationMin ?? 60)),
      recurrence: NO_RECURRENCE,
      status: "scheduled" as EventStatus,
      checklist: [] as ChecklistItem[],
      reminders: defaultDrafts(type?.defaultChannels),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [form, setForm] = useState(init);
  const [endTouched, setEndTouched] = useState(!!editing);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [newItem, setNewItem] = useState("");
  const [remindersTouched, setRemindersTouched] = useState(!!editing);
  const set = <K extends keyof typeof init>(key: K, value: (typeof init)[K]) => setForm((f) => ({ ...f, [key]: value }));
  const setRec = (patch: Partial<RecurrenceSpec>) => set("recurrence", { ...form.recurrence, ...patch });

  const pickType = (id: string) => {
    setForm((f) => {
      const t = types.find((x) => x.id === id);
      // Mientras no se hayan tocado, los recordatorios siguen los canales por defecto del tipo.
      const reminders = remindersTouched || !t ? f.reminders : defaultDrafts(t.defaultChannels);
      if (!t || endTouched || f.allDay) return { ...f, activityTypeId: id, reminders };
      return { ...f, activityTypeId: id, reminders, end: toLocalInput(addMinutes(fromLocalInput(f.start), t.defaultDurationMin)) };
    });
  };

  const toggleAllDay = (allDay: boolean) => {
    setForm((f) => {
      const s = fromLocalInput(f.start);
      const e = fromLocalInput(f.end);
      return allDay
        ? { ...f, allDay, start: toDateInput(s), end: toDateInput(e < s ? s : e) }
        : { ...f, allDay, start: toLocalInput(new Date(s.setHours(9, 0, 0, 0))), end: toLocalInput(new Date(s.setHours(10, 0, 0, 0))) };
    });
  };

  const submit = () => {
    const startDate = fromLocalInput(form.start);
    const endDate = form.allDay ? addDays(fromLocalInput(form.end), 1) : fromLocalInput(form.end);
    const parsed = eventFormSchema.safeParse({
      title: form.title,
      description: form.description,
      location: form.location,
      workplaceId: form.workplaceId,
      activityTypeId: form.activityTypeId,
      allDay: form.allDay,
      start: startDate,
      end: endDate,
      status: form.status,
      checklist: form.checklist,
    });
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    if (form.recurrence.kind === "everyN" && !(form.recurrence.interval >= 1)) {
      setErrors({ recurrence: "Indica cada cuántos días" });
      return;
    }
    if (form.recurrence.end.type === "count" && !(form.recurrence.end.count >= 1)) {
      setErrors({ recurrence: "Indica cuántas veces" });
      return;
    }
    const v = parsed.data;
    onSave({
      title: v.title,
      description: v.description,
      location: v.location,
      workplaceId: v.workplaceId,
      activityTypeId: v.activityTypeId,
      allDay: v.allDay,
      start: v.start.toISOString(),
      end: v.end.toISOString(),
      recurrence: toRRule(form.recurrence, v.start),
      checklist: v.checklist,
      status: v.status,
    }, form.reminders.filter((d) => d.channels.app || d.channels.whatsapp || d.channels.sms));
  };

  const activeWorkplaces = workplaces.filter((w) => !w.archived || w.id === form.workplaceId);
  const recurrenceText = describeRRule(toRRule(form.recurrence, fromLocalInput(form.start)), fromLocalInput(form.start));

  return (
    <Sheet
      open
      onOpenChange={(o) => !o && onClose()}
      title={editing ? "Editar actividad" : "Nueva actividad"}
      testId="event-editor"
      footer={
        <>
          {editing && onDelete ? (
            <button className="btn btn-danger" data-testid="delete-event" onClick={() => onDelete(editing)}>
              <Trash2 size={16} /> Eliminar
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button className="btn" onClick={onClose}>Cancelar</button>
            <button className="btn btn-primary" data-testid="save-event" onClick={submit}>
              Guardar
            </button>
          </div>
        </>
      }
    >
      <form
        className="flex flex-col gap-4 pt-1"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Field label="Título" error={errors.title}>
          <input
            autoFocus={!editing}
            className="field"
            data-testid="event-title"
            value={form.title}
            aria-invalid={!!errors.title}
            placeholder="Ej. Cirugía programada"
            onChange={(e) => set("title", e.target.value)}
          />
        </Field>

        <Field label="Lugar de trabajo">
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Lugar de trabajo">
            {activeWorkplaces.map((w) => (
              <button
                key={w.id}
                type="button"
                role="radio"
                aria-checked={form.workplaceId === w.id}
                className="chip"
                onClick={() => set("workplaceId", w.id)}
              >
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: w.color }} />
                {w.name}
              </button>
            ))}
          </div>
        </Field>

        <Field label="Tipo de actividad">
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Tipo de actividad">
            {types.map((t) => (
              <button
                key={t.id}
                type="button"
                role="radio"
                aria-checked={form.activityTypeId === t.id}
                className="chip"
                onClick={() => pickType(t.id)}
              >
                <ActivityIcon name={t.icon} size={13} />
                {t.name}
              </button>
            ))}
          </div>
        </Field>

        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={form.allDay} onChange={(e) => toggleAllDay(e.target.checked)} />
          Todo el día
        </label>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Inicio" error={errors.start}>
            <input
              type={form.allDay ? "date" : "datetime-local"}
              className="field"
              data-testid="event-start"
              value={form.start}
              aria-invalid={!!errors.start}
              onChange={(e) => {
                const value = e.target.value;
                setForm((f) => {
                  if (!value) return { ...f, start: value };
                  if (f.allDay || endTouched) return { ...f, start: value };
                  // Mantiene la duración mientras el usuario no haya tocado el fin.
                  const dur = fromLocalInput(f.end).getTime() - fromLocalInput(f.start).getTime();
                  return { ...f, start: value, end: toLocalInput(new Date(fromLocalInput(value).getTime() + dur)) };
                });
              }}
            />
          </Field>
          <Field label={form.allDay ? "Último día" : "Fin"} error={errors.end}>
            <input
              type={form.allDay ? "date" : "datetime-local"}
              className="field"
              data-testid="event-end"
              value={form.end}
              aria-invalid={!!errors.end}
              onChange={(e) => {
                setEndTouched(true);
                set("end", e.target.value);
              }}
            />
          </Field>
        </div>

        <Field label="Repetición" error={errors.recurrence}>
          <select
            className="field"
            data-testid="event-recurrence"
            value={form.recurrence.kind}
            onChange={(e) => setRec({ kind: e.target.value as RecurrenceKind, byDay: form.recurrence.byDay.length ? form.recurrence.byDay : [fromLocalInput(form.start).getDay() as Weekday] })}
          >
            {KIND_OPTIONS.map(([v, l]) => (
              <option key={v} value={v}>{l}</option>
            ))}
          </select>
          {form.recurrence.kind === "weekdays" && (
            <div className="mt-2 flex gap-1.5" role="group" aria-label="Días de la semana">
              {WEEK_BUTTONS.map(([d, label]) => {
                const on = form.recurrence.byDay.includes(d);
                return (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={on}
                    className="chip !h-9 !w-9 justify-center !px-0"
                    onClick={() => setRec({ byDay: on ? form.recurrence.byDay.filter((x) => x !== d) : [...form.recurrence.byDay, d] })}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}
          {form.recurrence.kind === "everyN" && (
            <label className="mt-2 flex items-center gap-2 text-sm">
              Cada
              <input
                type="number"
                min={1}
                max={365}
                className="field !w-24"
                value={form.recurrence.interval}
                onChange={(e) => setRec({ interval: Number(e.target.value) })}
              />
              días
            </label>
          )}
          {form.recurrence.kind !== "none" && (
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
              <select
                className="field !w-auto"
                aria-label="Fin de la repetición"
                value={form.recurrence.end.type}
                onChange={(e) => {
                  const t = e.target.value;
                  setRec({
                    end:
                      t === "never"
                        ? { type: "never" }
                        : t === "count"
                          ? { type: "count", count: 10 }
                          : { type: "until", date: toDateInput(addDays(fromLocalInput(form.start), 30)) },
                  });
                }}
              >
                <option value="never">Sin fecha de fin</option>
                <option value="until">Hasta una fecha</option>
                <option value="count">Un número de veces</option>
              </select>
              {form.recurrence.end.type === "until" && (
                <input type="date" className="field !w-auto" value={form.recurrence.end.date} onChange={(e) => setRec({ end: { type: "until", date: e.target.value } })} />
              )}
              {form.recurrence.end.type === "count" && (
                <input type="number" min={1} max={500} className="field !w-24" value={form.recurrence.end.count} onChange={(e) => setRec({ end: { type: "count", count: Number(e.target.value) } })} />
              )}
            </div>
          )}
          {form.recurrence.kind !== "none" && <p className="mt-1.5 text-xs muted">{recurrenceText}</p>}
        </Field>

        <Field label="Ubicación / sala" error={errors.location}>
          <input className="field" value={form.location} placeholder="Opcional" onChange={(e) => set("location", e.target.value)} />
        </Field>

        <Field label="Notas" error={errors.description}>
          <textarea className="field" rows={3} value={form.description} placeholder="Preparación, material necesario, detalles…" onChange={(e) => set("description", e.target.value)} />
        </Field>

        <Field label="Checklist" error={errors.checklist}>
          <ul className="flex flex-col gap-1.5">
            {form.checklist.map((item) => (
              <li key={item.id} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={item.done}
                  aria-label={`Marcar: ${item.text}`}
                  onChange={() => set("checklist", form.checklist.map((c) => (c.id === item.id ? { ...c, done: !c.done } : c)))}
                />
                <span className={`flex-1 text-sm ${item.done ? "line-through muted" : ""}`}>{item.text}</span>
                <button type="button" className="btn btn-ghost !min-h-8 !p-1.5" aria-label={`Quitar ${item.text}`} onClick={() => set("checklist", form.checklist.filter((c) => c.id !== item.id))}>
                  <Trash2 size={14} />
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-1.5 flex gap-2">
            <input
              className="field"
              value={newItem}
              placeholder="Añadir elemento…"
              onChange={(e) => setNewItem(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addItem();
                }
              }}
            />
            <button type="button" className="btn" aria-label="Añadir elemento" onClick={addItem}>
              <Plus size={16} />
            </button>
          </div>
        </Field>

        <Field label="Recordatorios">
          <RemindersField
            value={form.reminders}
            onChange={(v) => {
              setRemindersTouched(true);
              set("reminders", v);
            }}
          />
        </Field>

        {editing && (
          <Field label="Estado">
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Estado">
              {STATUS_OPTIONS.map(([v, l]) => (
                <button key={v} type="button" role="radio" aria-checked={form.status === v} className="chip" onClick={() => set("status", v)}>
                  {l}
                </button>
              ))}
            </div>
          </Field>
        )}
        <button type="submit" className="sr-only" tabIndex={-1}>Guardar</button>
      </form>
    </Sheet>
  );

  function addItem() {
    const text = newItem.trim();
    if (!text) return;
    set("checklist", [...form.checklist, { id: uid(), text, done: false }]);
    setNewItem("");
  }
}

function Field({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      {children}
      {error && (
        <span role="alert" className="text-xs" style={{ color: "#d64545" }}>
          {error}
        </span>
      )}
    </div>
  );
}
