"use client";

import { useMemo } from "react";
import { format, isSameDay, isSameMonth } from "date-fns";
import { es } from "date-fns/locale";
import { Plus } from "lucide-react";
import { formatTimeRange, isToday, occurrencesOnDay } from "@/lib/calendar";
import type { Occurrence } from "@/lib/types";
import { EventContent, eventColor, type Lookups } from "./shared";

type Props = {
  days: Date[]; // 42 días
  selected: Date;
  occurrences: Occurrence[];
  lookups: Lookups;
  onSelect: (d: Date) => void;
  onOpenDay: (d: Date) => void;
  onOpen: (occ: Occurrence) => void;
  onCreate: (start: Date) => void;
};

const WEEKDAYS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

export default function MonthView({ days, selected, occurrences, lookups, onSelect, onOpenDay, onOpen, onCreate }: Props) {
  const perDay = useMemo(() => new Map(days.map((d) => [d.getTime(), occurrencesOnDay(occurrences, d)])), [days, occurrences]);
  const monthRef = days[10]; // un día del medio siempre pertenece al mes mostrado
  const selectedList = occurrencesOnDay(occurrences, selected);

  return (
    <div className="flex h-full flex-col overflow-auto">
      <div className="surface m-0 grid shrink-0 grid-cols-7 overflow-hidden rounded-none border-x-0 border-t-0 sm:rounded-2xl sm:border">
        {WEEKDAYS.map((w) => (
          <div key={w} className="py-1.5 text-center text-[11px] uppercase tracking-wide muted">
            {w}
          </div>
        ))}
        {days.map((d) => {
          const list = perDay.get(d.getTime()) ?? [];
          const isSel = isSameDay(d, selected);
          const today = isToday(d);
          const inMonth = isSameMonth(d, monthRef);
          return (
            <div
              key={d.getTime()}
              role="button"
              tabIndex={0}
              data-testid="month-cell"
              data-day={format(d, "yyyy-MM-dd")}
              onClick={() => onSelect(d)}
              onDoubleClick={() => onOpenDay(d)}
              onKeyDown={(e) => (e.key === "Enter" ? onSelect(d) : undefined)}
              className="flex min-h-[58px] cursor-pointer flex-col gap-0.5 border-t p-1 text-left sm:min-h-[104px] sm:p-1.5"
              style={{
                borderColor: "var(--border-subtle)",
                background: isSel ? "var(--accent-soft)" : undefined,
                opacity: inMonth ? 1 : 0.45,
              }}
            >
              <span
                className="flex h-6 w-6 items-center justify-center self-start rounded-full text-xs font-medium"
                style={today ? { background: "var(--accent-primary)", color: "var(--accent-contrast)" } : undefined}
              >
                {format(d, "d")}
              </span>
              {/* Móvil: puntos de color por lugar. Escritorio: barras con título. */}
              <div className="flex flex-wrap gap-0.5 sm:hidden">
                {list.slice(0, 6).map((o) => (
                  <span key={o.key} className="h-1.5 w-1.5 rounded-full" style={{ background: eventColor(o, lookups) }} />
                ))}
              </div>
              <div className="hidden min-w-0 flex-col gap-0.5 sm:flex">
                {list.slice(0, 3).map((o) => (
                  <button
                    key={o.key}
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpen(o);
                    }}
                    className="truncate rounded border-l-[3px] px-1 py-0.5 text-left text-[11px]"
                    style={{
                      borderColor: eventColor(o, lookups),
                      background: `color-mix(in srgb, ${eventColor(o, lookups)} 18%, var(--bg-surface))`,
                    }}
                  >
                    {o.event.title}
                  </button>
                ))}
                {list.length > 3 && <span className="px-1 text-[10px] muted">+{list.length - 3} más</span>}
              </div>
            </div>
          );
        })}
      </div>

      {/* Panel rápido del día seleccionado */}
      <section className="surface m-3 flex-1 p-3 sm:mx-0" aria-label="Actividades del día seleccionado">
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-sm font-semibold first-letter:uppercase">{format(selected, "EEEE d 'de' MMMM", { locale: es })}</h3>
          <button className="btn !min-h-8 !px-2 text-xs" onClick={() => {
              const d = new Date(selected);
              d.setHours(9, 0, 0, 0);
              onCreate(d);
            }}>
            <Plus size={14} /> Añadir
          </button>
        </div>
        {selectedList.length === 0 ? (
          <p className="py-4 text-center text-sm muted">Sin actividades este día.</p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {selectedList.map((o) => (
              <li key={o.key}>
                <button
                  onClick={() => onOpen(o)}
                  className="event-block !relative block w-full !touch-auto"
                  style={{ "--ev": eventColor(o, lookups), minHeight: 52 } as React.CSSProperties}
                  data-status={o.event.status}
                >
                  <EventContent occ={o} l={lookups} height={90} />
                  <span className="sr-only">{formatTimeRange(o.start, o.end, o.event.allDay)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
