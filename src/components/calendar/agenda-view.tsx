"use client";

import { useMemo } from "react";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import { CalendarX } from "lucide-react";
import { formatTimeRange, isToday, occurrencesOnDay } from "@/lib/calendar";
import type { Occurrence } from "@/lib/types";
import { EventContent, eventColor, type Lookups } from "./shared";

type Props = {
  days: Date[];
  occurrences: Occurrence[];
  lookups: Lookups;
  onOpen: (occ: Occurrence) => void;
};

/** Lista cronológica agrupada por fecha; los días sin actividades se omiten. */
export default function AgendaView({ days, occurrences, lookups, onOpen }: Props) {
  const groups = useMemo(
    () => days.map((d) => ({ day: d, list: occurrencesOnDay(occurrences, d) })).filter((g) => g.list.length > 0),
    [days, occurrences],
  );

  if (groups.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center muted">
        <CalendarX size={36} />
        <p>No hay actividades en este período.</p>
      </div>
    );
  }

  return (
    <div className="h-full overflow-auto p-3 sm:p-0">
      {groups.map(({ day, list }) => (
        <section key={day.getTime()} className="mb-4" aria-label={format(day, "EEEE d 'de' MMMM", { locale: es })}>
          <h3 className="sticky top-0 z-10 mb-1.5 flex items-center gap-2 py-1 text-sm font-semibold first-letter:uppercase" style={{ background: "var(--bg-app)" }}>
            {format(day, "EEEE d 'de' MMMM", { locale: es })}
            {isToday(day) && (
              <span className="rounded-full px-2 py-0.5 text-[10px] font-medium normal-case" style={{ background: "var(--accent-primary)", color: "var(--accent-contrast)" }}>
                Hoy
              </span>
            )}
          </h3>
          <ul className="flex flex-col gap-1.5">
            {list.map((o) => (
              <li key={o.key} className="flex items-stretch gap-3">
                <div className="w-16 shrink-0 pt-1.5 text-right text-xs muted">
                  {o.event.allDay ? "Todo el día" : formatTimeRange(o.start, o.end).split(" – ")[0]}
                </div>
                <button
                  onClick={() => onOpen(o)}
                  className="event-block !relative block min-w-0 flex-1 !touch-auto"
                  style={{ "--ev": eventColor(o, lookups), minHeight: 56 } as React.CSSProperties}
                  data-status={o.event.status}
                  data-testid="agenda-item"
                >
                  <EventContent occ={o} l={lookups} height={90} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
