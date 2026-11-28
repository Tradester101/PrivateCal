"use client";

import { addDays, addMonths, format, isSameDay, isSameMonth, startOfMonth, startOfWeek, subMonths } from "date-fns";
import { es } from "date-fns/locale";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { ActivityIcon } from "@/lib/icons";
import { useStore } from "@/lib/store";

/** Mini calendario mensual para saltar a una fecha. */
export function MiniCalendar({ date, onSelect }: { date: Date; onSelect: (d: Date) => void }) {
  const first = startOfWeek(startOfMonth(date), { weekStartsOn: 1 });
  const days = Array.from({ length: 42 }, (_, i) => addDays(first, i));
  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <b className="text-sm capitalize">{format(date, "MMMM yyyy", { locale: es })}</b>
        <div className="flex">
          <button className="btn btn-ghost !min-h-8 !p-1.5" aria-label="Mes anterior" onClick={() => onSelect(subMonths(date, 1))}>
            <ChevronLeft size={16} />
          </button>
          <button className="btn btn-ghost !min-h-8 !p-1.5" aria-label="Mes siguiente" onClick={() => onSelect(addMonths(date, 1))}>
            <ChevronRight size={16} />
          </button>
        </div>
      </div>
      <div className="grid grid-cols-7 text-center text-[10px] muted">
        {["L", "M", "X", "J", "V", "S", "D"].map((x) => (
          <span key={x} className="py-1">{x}</span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-y-0.5">
        {days.map((d) => {
          const sel = isSameDay(d, date);
          const today = isSameDay(d, new Date());
          return (
            <button
              key={d.getTime()}
              onClick={() => onSelect(d)}
              className="mx-auto flex h-8 w-8 items-center justify-center rounded-full text-xs"
              style={{
                background: sel ? "var(--accent-primary)" : "transparent",
                color: sel ? "var(--accent-contrast)" : isSameMonth(d, date) ? "var(--text-primary)" : "var(--text-secondary)",
                fontWeight: today ? 700 : 400,
                outline: today && !sel ? "1px solid var(--accent-primary)" : undefined,
              }}
              aria-label={format(d, "d 'de' MMMM yyyy", { locale: es })}
              aria-current={today ? "date" : undefined}
            >
              {format(d, "d")}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Filtros por lugar de trabajo y tipo de actividad (lista vacía = todo visible). */
export function FilterLists() {
  const workplaces = useStore((s) => s.workplaces).filter((w) => !w.archived);
  const types = useStore((s) => s.activityTypes);
  const wf = useStore((s) => s.workplaceFilter);
  const tf = useStore((s) => s.typeFilter);
  const toggleW = useStore((s) => s.toggleWorkplaceFilter);
  const toggleT = useStore((s) => s.toggleTypeFilter);
  const clear = useStore((s) => s.clearFilters);
  const active = wf.length + tf.length > 0;

  return (
    <div className="flex flex-col gap-4" data-testid="filters">
      <div>
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide muted">Lugares de trabajo</h3>
        <div className="flex flex-wrap gap-1.5">
          {workplaces.map((w) => (
            <button key={w.id} className="chip" aria-pressed={wf.includes(w.id)} data-testid={`filter-place-${w.name}`} onClick={() => toggleW(w.id)}>
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: w.color }} />
              {w.name}
            </button>
          ))}
        </div>
      </div>
      <div>
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide muted">Tipos de actividad</h3>
        <div className="flex flex-wrap gap-1.5">
          {types.map((t) => (
            <button key={t.id} className="chip" aria-pressed={tf.includes(t.id)} data-testid={`filter-type-${t.name}`} onClick={() => toggleT(t.id)}>
              <ActivityIcon name={t.icon} size={13} />
              {t.name}
            </button>
          ))}
        </div>
      </div>
      {active && (
        <button className="btn !min-h-8 self-start text-xs" onClick={clear}>
          Quitar filtros
        </button>
      )}
    </div>
  );
}
