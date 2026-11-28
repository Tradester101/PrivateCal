"use client";

import { useMemo } from "react";
import { formatTimeRange } from "@/lib/calendar";
import { ActivityIcon } from "@/lib/icons";
import { useStore } from "@/lib/store";
import type { ActivityType, Occurrence, Workplace } from "@/lib/types";

export const FALLBACK_COLOR = "#8A8FA3";

/** Marca global: mientras se arrastra un evento, los gestos de deslizar entre días se ignoran. */
export const gesture = { locked: false, suppressClickUntil: 0 };

/** True justo después de soltar un arrastre: el `click` residual debe ignorarse. */
export const clickSuppressed = () => Date.now() < gesture.suppressClickUntil;
export const suppressNextClick = (ms = 450) => {
  gesture.suppressClickUntil = Date.now() + ms;
};

export type Lookups = {
  workplaces: Map<string, Workplace>;
  types: Map<string, ActivityType>;
};

export function useLookups(): Lookups {
  const workplaces = useStore((s) => s.workplaces);
  const types = useStore((s) => s.activityTypes);
  return useMemo(
    () => ({
      workplaces: new Map(workplaces.map((w) => [w.id, w])),
      types: new Map(types.map((t) => [t.id, t])),
    }),
    [workplaces, types],
  );
}

export const eventColor = (occ: Occurrence, l: Lookups) =>
  (occ.event.workplaceId && l.workplaces.get(occ.event.workplaceId)?.color) || FALLBACK_COLOR;

/** Etiqueta compacta con ícono y nombre del tipo de actividad. */
export function TypeBadge({ occ, l, iconOnly = false }: { occ: Occurrence; l: Lookups; iconOnly?: boolean }) {
  const type = occ.event.activityTypeId ? l.types.get(occ.event.activityTypeId) : undefined;
  if (!type) return null;
  return (
    <span
      className="inline-flex max-w-full items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-medium leading-none"
      style={{ background: "color-mix(in srgb, var(--ev) 22%, transparent)" }}
      title={type.name}
    >
      <ActivityIcon name={type.icon} size={11} className="shrink-0" />
      {!iconOnly && <span className="truncate">{type.name}</span>}
    </span>
  );
}

/** Contenido de una tarjeta: título, hora, lugar y etiqueta de tipo. */
export function EventContent({
  occ,
  l,
  height,
  continuesBefore,
  continuesAfter,
}: {
  occ: Occurrence;
  l: Lookups;
  /** Alto disponible en px; decide cuánto detalle mostrar. */
  height: number;
  continuesBefore?: boolean;
  continuesAfter?: boolean;
}) {
  const wp = occ.event.workplaceId ? l.workplaces.get(occ.event.workplaceId) : undefined;
  const showTime = height >= 34;
  const showBadge = height >= 58;
  const showPlace = height >= 76;
  return (
    <div className="flex h-full min-w-0 flex-col gap-0.5 px-2 py-1">
      <div className="flex items-start gap-1">
        {continuesBefore && <span aria-hidden className="text-[10px] opacity-60">◂</span>}
        <b className="min-w-0 flex-1 truncate text-xs leading-tight">{occ.event.title}</b>
        {continuesAfter && <span aria-hidden className="text-[10px] opacity-60">▸</span>}
      </div>
      {showTime && (
        <span className="truncate text-[11px] leading-tight text-[var(--text-secondary)]">
          {formatTimeRange(occ.start, occ.end, occ.event.allDay)}
        </span>
      )}
      {showBadge && <TypeBadge occ={occ} l={l} />}
      {showPlace && wp && <span className="truncate text-[10px] text-[var(--text-secondary)]">{wp.name}</span>}
    </div>
  );
}
