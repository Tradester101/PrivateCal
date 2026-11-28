"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { addDays, addMinutes, format, isSameDay, startOfDay } from "date-fns";
import { es } from "date-fns/locale";
import { MINUTES_PER_DAY, SNAP_MINUTES, formatTimeRange, isToday, segmentsForDay, snap } from "@/lib/calendar";
import type { Occurrence } from "@/lib/types";
import { EventContent, clickSuppressed, eventColor, gesture, suppressNextClick, type Lookups } from "./shared";

export const HOUR_PX = 56;
const PX_PER_MIN = HOUR_PX / 60;
const LONG_PRESS_MS = 350;
const MIN_DURATION = SNAP_MINUTES;
const HOURS = Array.from({ length: 24 }, (_, i) => i);

type Change = { start: Date; end: Date };
type Preview = { key: string; start: Date; end: Date };

type Props = {
  days: Date[];
  occurrences: Occurrence[];
  lookups: Lookups;
  onCreate: (start: Date) => void;
  onOpen: (occ: Occurrence) => void;
  onChange: (occ: Occurrence, change: Change) => void;
  onDayClick?: (day: Date) => void;
};

export default function TimeGrid({ days, occurrences, lookups, onCreate, onOpen, onChange, onDayClick }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const columnsRef = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [now, setNow] = useState(() => new Date());
  const cleanupRef = useRef<(() => void) | null>(null);

  const cols = days.length;
  const minWidth = cols > 3 ? 48 + cols * 92 : undefined;
  const template = `48px repeat(${cols}, minmax(0, 1fr))`;

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30000);
    return () => {
      clearInterval(t);
      cleanupRef.current?.();
    };
  }, []);

  // Posición inicial: cerca de la hora actual si el rango incluye hoy; si no, a las 7:00.
  const firstDay = days[0]?.getTime();
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const today = days.some((d) => isSameDay(d, new Date()));
    const minutes = today ? new Date().getHours() * 60 + new Date().getMinutes() - 90 : 7 * 60;
    el.scrollTop = Math.max(0, minutes * PX_PER_MIN);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstDay, cols]);

  // Ocurrencias con la vista previa del arrastre aplicada (las guardias se reparten bien entre días).
  const shown = useMemo(
    () => (preview ? occurrences.map((o) => (o.key === preview.key ? { ...o, start: preview.start, end: preview.end } : o)) : occurrences),
    [occurrences, preview],
  );

  const allDayByDay = useMemo(
    () =>
      days.map((d) => {
        const s = startOfDay(d);
        const e = addDays(s, 1);
        return shown.filter((o) => o.event.allDay && o.start < e && o.end > s);
      }),
    [days, shown],
  );
  const hasAllDay = allDayByDay.some((l) => l.length > 0);

  const startInteraction = useCallback(
    (e: React.PointerEvent, occ: Occurrence, mode: "move" | "resize") => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      e.stopPropagation();
      const scroller = scrollRef.current;
      const colsEl = columnsRef.current;
      if (!scroller || !colsEl) return;
      const isTouch = e.pointerType !== "mouse";
      const startX = e.clientX;
      const startY = e.clientY;
      const startScroll = scroller.scrollTop;
      const colsRect = colsEl.getBoundingClientRect();
      const colWidth = colsRect.width / cols;
      const clampCol = (x: number) => Math.min(cols - 1, Math.max(0, Math.floor((x - colsRect.left) / colWidth)));
      const startCol = clampCol(startX);
      const durationMs = occ.end.getTime() - occ.start.getTime();
      let active = false;
      let latest: Preview | null = null;
      let timer: ReturnType<typeof setTimeout> | undefined;

      const blockTouchScroll = (ev: TouchEvent) => {
        if (active && ev.cancelable) ev.preventDefault();
      };
      const activate = () => {
        active = true;
        gesture.locked = true;
        navigator.vibrate?.(8);
        latest = { key: occ.key, start: occ.start, end: occ.end };
        setPreview(latest);
      };
      const cleanup = () => {
        clearTimeout(timer);
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onCancel);
        window.removeEventListener("touchmove", blockTouchScroll);
        cleanupRef.current = null;
        gesture.locked = false;
        setPreview(null);
      };
      const onMove = (ev: PointerEvent) => {
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY + (scroller.scrollTop - startScroll);
        if (!active) {
          const dist = Math.hypot(dx, ev.clientY - startY);
          if (isTouch) {
            if (dist > 8) cleanup(); // el dedo se movió antes del toque largo: es un desplazamiento
            return;
          }
          if (dist < 4) return;
          activate();
        }
        // Auto-scroll al acercarse a los bordes del área visible.
        const r = scroller.getBoundingClientRect();
        if (ev.clientY < r.top + 48) scroller.scrollTop -= 14;
        else if (ev.clientY > r.bottom - 48) scroller.scrollTop += 14;

        const deltaMin = snap(dy / PX_PER_MIN);
        if (mode === "move") {
          const dayDelta = clampCol(ev.clientX) - startCol;
          const ns = addMinutes(addDays(occ.start, dayDelta), deltaMin);
          latest = { key: occ.key, start: ns, end: new Date(ns.getTime() + durationMs) };
        } else {
          let ne = addMinutes(occ.end, deltaMin);
          if (ne.getTime() - occ.start.getTime() < MIN_DURATION * 60000) ne = addMinutes(occ.start, MIN_DURATION);
          latest = { key: occ.key, start: occ.start, end: ne };
        }
        setPreview(latest);
      };
      const onUp = () => {
        const result = latest;
        const wasActive = active;
        cleanup();
        // El navegador dispara un `click` tras soltar; no debe abrir el editor ni crear actividades.
        if (wasActive) suppressNextClick();
        if (!wasActive) {
          onOpen(occ); // toque / clic sin arrastrar
          return;
        }
        if (result && (result.start.getTime() !== occ.start.getTime() || result.end.getTime() !== occ.end.getTime())) {
          onChange(occ, { start: result.start, end: result.end });
        }
      };
      const onCancel = () => cleanup();

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onCancel);
      window.addEventListener("touchmove", blockTouchScroll, { passive: false });
      cleanupRef.current = cleanup;
      if (isTouch) timer = setTimeout(activate, LONG_PRESS_MS);
    },
    [cols, onChange, onOpen],
  );

  const handleColumnClick = (e: React.MouseEvent<HTMLDivElement>, day: Date) => {
    if (clickSuppressed()) return;
    if ((e.target as HTMLElement).closest(".event-block")) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const minutes = Math.min(MINUTES_PER_DAY - 30, Math.floor((e.clientY - rect.top) / PX_PER_MIN / 30) * 30);
    onCreate(addMinutes(startOfDay(day), minutes));
  };

  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  return (
    <div ref={scrollRef} className="relative h-full overflow-auto" data-testid="time-grid">
      <div style={{ minWidth }}>
        {/* Encabezado de días */}
        <div
          className="sticky top-0 z-20 grid border-b"
          style={{ gridTemplateColumns: template, background: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
        >
          <div className="sticky left-0 z-30" style={{ background: "var(--bg-surface)" }} />
          {days.map((d) => {
            const today = isToday(d);
            return (
              <button
                key={d.toISOString()}
                onClick={() => onDayClick?.(d)}
                className="flex flex-col items-center gap-0.5 border-l py-1.5"
                style={{ borderColor: "var(--border-subtle)" }}
                aria-label={format(d, "EEEE d 'de' MMMM", { locale: es })}
              >
                <span className="text-[11px] uppercase tracking-wide muted">{format(d, "EEE", { locale: es })}</span>
                <span
                  className="flex h-8 w-8 items-center justify-center rounded-full text-base font-semibold"
                  style={today ? { background: "var(--accent-primary)", color: "var(--accent-contrast)" } : undefined}
                >
                  {format(d, "d")}
                </span>
              </button>
            );
          })}
        </div>

        {/* Todo el día */}
        {hasAllDay && (
          <div
            className="sticky top-[62px] z-10 grid border-b"
            style={{ gridTemplateColumns: template, background: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
          >
            <div className="sticky left-0 z-10 px-1 py-1 text-right text-[10px] muted" style={{ background: "var(--bg-surface)" }}>
              todo el día
            </div>
            {allDayByDay.map((list, i) => (
              <div key={i} className="flex min-w-0 flex-col gap-0.5 border-l p-0.5" style={{ borderColor: "var(--border-subtle)" }}>
                {list.map((o) => (
                  <button
                    key={o.key}
                    onClick={() => onOpen(o)}
                    className="truncate rounded-md border-l-4 px-1.5 py-0.5 text-left text-[11px] font-medium"
                    style={{
                      borderColor: eventColor(o, lookups),
                      background: `color-mix(in srgb, ${eventColor(o, lookups)} 20%, var(--bg-surface))`,
                    }}
                  >
                    {o.event.title}
                  </button>
                ))}
              </div>
            ))}
          </div>
        )}

        {/* Grilla horaria */}
        <div className="relative grid" style={{ gridTemplateColumns: template, height: 24 * HOUR_PX }}>
          <div className="sticky left-0 z-10" style={{ background: "var(--bg-surface)" }}>
            {HOURS.map((h) => (
              <div
                key={h}
                className="pr-1.5 text-right text-[10px] muted"
                style={{ height: HOUR_PX, transform: "translateY(-7px)" }}
              >
                {h === 0 ? "" : `${String(h).padStart(2, "0")}:00`}
              </div>
            ))}
          </div>
          <div ref={columnsRef} className="relative grid" style={{ gridColumn: "2 / -1", gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
            {days.map((day) => {
              const segs = segmentsForDay(shown, day);
              const today = isToday(day);
              return (
                <div
                  key={day.toISOString()}
                  data-testid="day-column"
                  data-day={format(day, "yyyy-MM-dd")}
                  onClick={(e) => handleColumnClick(e, day)}
                  className="relative border-l"
                  style={{
                    borderColor: "var(--border-subtle)",
                    backgroundImage: `repeating-linear-gradient(to bottom, transparent 0, transparent ${HOUR_PX - 1}px, var(--border-subtle) ${HOUR_PX - 1}px, var(--border-subtle) ${HOUR_PX}px)`,
                    backgroundColor: today ? "color-mix(in srgb, var(--accent-primary) 5%, transparent)" : undefined,
                  }}
                >
                  {segs.map((seg) => {
                    const height = Math.max(seg.height * PX_PER_MIN, 22);
                    const dragging = preview?.key === seg.occ.key;
                    return (
                      <div
                        key={seg.occ.key}
                        role="button"
                        tabIndex={0}
                        aria-label={`${seg.occ.event.title}, ${formatTimeRange(seg.occ.start, seg.occ.end)}`}
                        data-testid="event-block"
                        data-title={seg.occ.event.title}
                        data-status={seg.occ.event.status}
                        data-dragging={dragging}
                        className="event-block"
                        style={
                          {
                            "--ev": eventColor(seg.occ, lookups),
                            top: seg.top * PX_PER_MIN,
                            height: height - 1,
                            left: `calc(${(seg.col / seg.cols) * 100}% + 2px)`,
                            width: `calc(${100 / seg.cols}% - 4px)`,
                            cursor: dragging ? "grabbing" : "grab",
                            touchAction: "pan-y",
                            WebkitTouchCallout: "none",
                            zIndex: dragging ? 30 : 1,
                          } as React.CSSProperties
                        }
                        onContextMenu={(e) => e.preventDefault()}
                        onClick={(e) => e.stopPropagation()}
                        onPointerDown={(e) => startInteraction(e, seg.occ, "move")}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            onOpen(seg.occ);
                          }
                        }}
                      >
                        <EventContent
                          occ={seg.occ}
                          l={lookups}
                          height={height}
                          continuesBefore={seg.continuesBefore}
                          continuesAfter={seg.continuesAfter}
                        />
                        {!seg.continuesAfter && (
                          <div
                            data-testid="resize-handle"
                            className="absolute inset-x-0 bottom-0 flex h-3.5 cursor-ns-resize items-end justify-center pb-0.5"
                            style={{ touchAction: "pan-y" }}
                            onPointerDown={(e) => startInteraction(e, seg.occ, "resize")}
                          >
                            <span className="h-1 w-8 rounded-full" style={{ background: "var(--ev)", opacity: 0.55 }} />
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {today && (
                    <div
                      aria-hidden
                      data-testid="now-line"
                      className="pointer-events-none absolute inset-x-0 z-20"
                      style={{ top: nowMinutes * PX_PER_MIN, height: 2, background: "var(--accent-primary)" }}
                    >
                      <span className="absolute -left-1 -top-[3px] h-2 w-2 rounded-full" style={{ background: "var(--accent-primary)" }} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
