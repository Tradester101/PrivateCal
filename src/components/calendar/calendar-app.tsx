"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { addMinutes, setMinutes, startOfDay } from "date-fns";
import {
  CalendarDays,
  CalendarRange,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  List,
  Plus,
  Search,
  Settings,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { Sheet } from "@/components/ui/sheet";
import SettingsSheet from "@/components/settings/settings-sheet";
import { expandOccurrences, isToday, periodTitle, periodTitleShort, shiftPeriod, viewRange } from "@/lib/calendar";
import type { EventPatch, TimeChange } from "@/lib/event-ops";
import { useStore, type ReminderDraft } from "@/lib/store";
import { ThemeSync } from "@/lib/theme";
import type { Occurrence, ViewMode } from "@/lib/types";
import AgendaView from "./agenda-view";
import EventEditor, { type EditorTarget } from "./event-editor";
import { FilterLists, MiniCalendar } from "./filters";
import MonthView from "./month-view";
import { useScopeDialog } from "./scope-dialog";
import { gesture, useLookups } from "./shared";
import ReminderRunner from "./reminder-runner";
import NativeBridge from "@/components/pwa/native-bridge";
import TimeGrid from "./time-grid";

const VIEWS: { id: ViewMode; label: string; icon: typeof CalendarIcon; key: string }[] = [
  { id: "day", label: "Día", icon: CalendarIcon, key: "d" },
  { id: "three", label: "3 días", icon: CalendarRange, key: "3" },
  { id: "week", label: "Semana", icon: CalendarDays, key: "w" },
  { id: "month", label: "Mes", icon: LayoutGrid, key: "m" },
  { id: "agenda", label: "Agenda", icon: List, key: "a" },
];

export default function CalendarApp() {
  const hydrated = useStore((s) => s.hydrated);
  const defaultView = useStore((s) => s.prefs.defaultView);

  useEffect(() => {
    useStore.persist.rehydrate();
  }, []);

  const [view, setView] = useState<ViewMode>("week");
  const [date, setDate] = useState(() => new Date());
  const viewInit = useRef(false);

  // Vista inicial: 3 días en teléfono, semana en pantallas grandes (o la elegida en Ajustes).
  useEffect(() => {
    if (!hydrated || viewInit.current) return;
    viewInit.current = true;
    setView(defaultView !== "auto" ? defaultView : window.matchMedia("(max-width: 767px)").matches ? "three" : "week");
  }, [hydrated, defaultView]);

  if (!hydrated) {
    return (
      <div className="flex h-dvh items-center justify-center muted" role="status" aria-live="polite">
        Cargando agenda…
      </div>
    );
  }
  return <Shell view={view} setView={setView} date={date} setDate={setDate} />;
}

function Shell({
  view,
  setView,
  date,
  setDate,
}: {
  view: ViewMode;
  setView: (v: ViewMode) => void;
  date: Date;
  setDate: (d: Date) => void;
}) {
  const events = useStore((s) => s.events);
  const wf = useStore((s) => s.workplaceFilter);
  const tf = useStore((s) => s.typeFilter);
  const query = useStore((s) => s.query);
  const setQuery = useStore((s) => s.setQuery);
  const addEvent = useStore((s) => s.addEvent);
  const setEventReminders = useStore((s) => s.setEventReminders);
  const editOccurrence = useStore((s) => s.editOccurrence);
  const changeTime = useStore((s) => s.changeTime);
  const deleteOccurrence = useStore((s) => s.deleteOccurrence);
  const lookups = useLookups();
  const { ask, node: scopeNode } = useScopeDialog();

  const [editor, setEditor] = useState<EditorTarget | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [selected, setSelected] = useState(() => new Date());

  const range = useMemo(() => viewRange(view, date), [view, date]);

  const occurrences = useMemo(() => {
    const q = query.trim().toLowerCase();
    return expandOccurrences(events, range.start, range.end).filter((o) => {
      const e = o.event;
      if (wf.length && !(e.workplaceId && wf.includes(e.workplaceId))) return false;
      if (tf.length && !(e.activityTypeId && tf.includes(e.activityTypeId))) return false;
      if (q) {
        const wpName = e.workplaceId ? (lookups.workplaces.get(e.workplaceId)?.name ?? "") : "";
        const typeName = e.activityTypeId ? (lookups.types.get(e.activityTypeId)?.name ?? "") : "";
        if (!`${e.title} ${e.description} ${e.location} ${wpName} ${typeName}`.toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }, [events, range, wf, tf, query, lookups]);

  const go = useCallback(
    (dir: 1 | -1) => {
      const next = shiftPeriod(view, date, dir);
      setDate(next);
      setSelected(next);
    },
    [view, date, setDate],
  );
  const goToday = () => {
    setDate(new Date());
    setSelected(new Date());
  };

  const openCreate = useCallback((start: Date) => setEditor({ kind: "create", start }), []);
  const openOccurrence = useCallback((occ: Occurrence) => setEditor({ kind: "edit", occ }), []);

  const quickCreate = () => {
    const base = isToday(date) ? new Date() : startOfDay(date);
    if (isToday(date)) {
      const m = Math.ceil((base.getMinutes() + 1) / 30) * 30;
      openCreate(setMinutes(new Date(base.getFullYear(), base.getMonth(), base.getDate(), base.getHours()), m));
    } else {
      openCreate(addMinutes(base, 9 * 60));
    }
  };

  const handleChange = useCallback(
    async (occ: Occurrence, change: TimeChange) => {
      let scope: "this" | "all" | null = "all";
      if (occ.isRecurring) {
        scope = await ask({ title: "Mover actividad recurrente", description: "¿A cuál aplicas el cambio de horario?", recurring: true });
      }
      if (scope) changeTime(occ, change, scope);
    },
    [ask, changeTime],
  );

  const handleSave = async (patch: EventPatch, drafts: ReminderDraft[]) => {
    if (!editor) return;
    if (editor.kind === "create") {
      setEventReminders(addEvent(patch), drafts);
      setEditor(null);
      return;
    }
    const occ = editor.occ;
    let scope: "this" | "all" | null = "all";
    // Si cambió la regla de repetición, el cambio siempre aplica a toda la serie.
    if (occ.event.recurrence && patch.recurrence === occ.event.recurrence) {
      scope = await ask({ title: "Guardar cambios", description: "Esta actividad forma parte de una serie.", recurring: true });
    }
    if (!scope) return;
    const before = new Set(useStore.getState().events.map((e) => e.id));
    editOccurrence(occ, patch, scope);
    // "Solo esta" crea un evento suelto: los recordatorios editados son los de ese evento, no los de la serie.
    const added = useStore.getState().events.filter((e) => !before.has(e.id));
    for (const id of scope === "this" && added.length ? added.map((e) => e.id) : [occ.event.id]) setEventReminders(id, drafts);
    setEditor(null);
  };

  const handleDelete = async (occ: Occurrence) => {
    const scope = await ask({
      title: occ.isRecurring ? "Eliminar actividad recurrente" : "¿Eliminar esta actividad?",
      description: occ.isRecurring ? undefined : occ.event.title,
      recurring: occ.isRecurring,
      confirmLabel: "Eliminar",
      danger: true,
    });
    if (!scope) return;
    deleteOccurrence(occ, scope);
    setEditor(null);
  };

  // Atajos de teclado en escritorio.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select, [role=dialog]") || e.metaKey || e.ctrlKey || e.altKey) return;
      const v = VIEWS.find((x) => x.key === e.key.toLowerCase());
      if (v) setView(v.id);
      else if (e.key === "t") goToday();
      else if (e.key === "n") quickCreate();
      else if (e.key === "ArrowLeft") go(-1);
      else if (e.key === "ArrowRight") go(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Deslizar horizontalmente para cambiar de período (ignorado mientras se arrastra un evento).
  const touch = useRef<{ x: number; y: number } | null>(null);
  const onTouchStart = (e: React.TouchEvent) => {
    touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const s = touch.current;
    touch.current = null;
    if (!s || gesture.locked || view === "agenda") return;
    // Si la grilla se desplaza horizontalmente (semana en teléfono), el gesto es un scroll, no un cambio de período.
    const scroller = (e.target as HTMLElement).closest<HTMLElement>('[data-testid="time-grid"]');
    if (scroller && scroller.scrollWidth > scroller.clientWidth + 2) return;
    const dx = e.changedTouches[0].clientX - s.x;
    const dy = e.changedTouches[0].clientY - s.y;
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 2) go(dx < 0 ? 1 : -1);
  };

  const activeFilters = wf.length + tf.length;
  const title = periodTitle(view, date);
  const shortTitle = periodTitleShort(view, date);

  return (
    <div className="flex h-dvh flex-col" data-testid="app-shell">
      <ThemeSync />

      {/* Encabezado */}
      <header className="flex shrink-0 flex-col gap-2 border-b px-3 py-2 sm:px-5" style={{ background: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}>
        <div className="flex items-center gap-2">
          <div className="hidden items-center gap-2 pr-3 sm:flex">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl" style={{ background: "var(--accent-soft)", color: "var(--accent-primary)" }}>
              <CalendarDays size={20} />
            </span>
            <span className="text-lg font-semibold tracking-tight">PrivateCal</span>
          </div>
          <button className="btn !px-2.5 sm:!px-3" onClick={goToday} data-testid="today">Hoy</button>
          <div className="flex">
            <button className="btn btn-ghost !p-2" aria-label="Anterior" onClick={() => go(-1)} data-testid="prev"><ChevronLeft size={19} /></button>
            <button className="btn btn-ghost !p-2" aria-label="Siguiente" onClick={() => go(1)} data-testid="next"><ChevronRight size={19} /></button>
          </div>
          <h1 className="min-w-0 flex-1 truncate whitespace-nowrap text-base font-semibold sm:text-lg" data-testid="period-title" title={title}>
            <span className="sm:hidden">{shortTitle}</span>
            <span className="hidden sm:inline">{title}</span>
          </h1>

          <div className="hidden items-center gap-1 md:flex" role="tablist" aria-label="Vista">
            {VIEWS.map((v) => (
              <button key={v.id} role="tab" aria-selected={view === v.id} className="chip" onClick={() => setView(v.id)} data-testid={`view-${v.id}`}>
                {v.label}
              </button>
            ))}
          </div>

          <div className="relative hidden lg:block">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 muted" />
            <input className="field !min-h-9 !w-44 !pl-9 xl:!w-56" placeholder="Buscar actividades…" aria-label="Buscar actividades" value={query} onChange={(e) => setQuery(e.target.value)} data-testid="search-desktop" />
          </div>
          <button className="btn btn-ghost !p-2 lg:hidden" aria-label="Buscar" onClick={() => setSearchOpen((o) => !o)}><Search size={19} /></button>
          <button className="btn btn-ghost relative !p-2 lg:hidden" aria-label="Filtros" onClick={() => setFiltersOpen(true)} data-testid="open-filters">
            <SlidersHorizontal size={19} />
            {activeFilters > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px]" style={{ background: "var(--accent-primary)", color: "var(--accent-contrast)" }}>
                {activeFilters}
              </span>
            )}
          </button>
          <button className="btn btn-ghost !p-2" aria-label="Ajustes" onClick={() => setSettingsOpen(true)} data-testid="open-settings"><Settings size={19} /></button>
          <button className="btn btn-primary hidden sm:inline-flex" onClick={quickCreate} data-testid="new-event"><Plus size={17} /> Nueva actividad</button>
        </div>
        {searchOpen && (
          <div className="flex items-center gap-2 lg:hidden">
            <input autoFocus className="field !min-h-9" placeholder="Buscar actividades…" aria-label="Buscar actividades" value={query} onChange={(e) => setQuery(e.target.value)} />
            <button className="btn btn-ghost !p-2" aria-label="Cerrar búsqueda" onClick={() => { setQuery(""); setSearchOpen(false); }}><X size={18} /></button>
          </div>
        )}
      </header>

      <div className="flex min-h-0 flex-1">
        {/* Barra lateral (escritorio) */}
        <aside className="hidden w-64 shrink-0 flex-col gap-5 overflow-y-auto border-r p-4 lg:flex" style={{ background: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}>
          <MiniCalendar date={date} onSelect={(d) => { setDate(d); setSelected(d); }} />
          <FilterLists />
        </aside>

        <main className="min-h-0 min-w-0 flex-1 pb-[60px] md:pb-0" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
          {view === "month" ? (
            <MonthView
              days={range.days}
              selected={selected}
              occurrences={occurrences}
              lookups={lookups}
              onSelect={(d) => { setSelected(d); if (!isSameMonthAs(d, date)) setDate(d); }}
              onOpenDay={(d) => { setDate(d); setView("day"); }}
              onOpen={openOccurrence}
              onCreate={openCreate}
            />
          ) : view === "agenda" ? (
            <AgendaView days={range.days} occurrences={occurrences} lookups={lookups} onOpen={openOccurrence} />
          ) : (
            <TimeGrid
              key={view}
              days={range.days}
              occurrences={occurrences}
              lookups={lookups}
              onCreate={openCreate}
              onOpen={openOccurrence}
              onChange={handleChange}
              onDayClick={view === "day" ? undefined : (d) => { setDate(d); setView("day"); }}
            />
          )}
        </main>
      </div>

      {/* Botón flotante + barra inferior (móvil) */}
      <button
        className="btn btn-primary fixed bottom-[76px] right-4 z-30 !h-14 !w-14 !rounded-full !p-0 shadow-lg sm:hidden"
        aria-label="Nueva actividad"
        data-testid="fab"
        onClick={quickCreate}
      >
        <Plus size={26} />
      </button>
      <nav className="safe-bottom fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t md:hidden" style={{ background: "var(--bg-surface)", borderColor: "var(--border-subtle)" }} aria-label="Vistas">
        {VIEWS.map((v) => {
          const on = view === v.id;
          return (
            <button key={v.id} onClick={() => setView(v.id)} aria-current={on ? "page" : undefined} data-testid={`nav-${v.id}`} className="flex h-[56px] flex-col items-center justify-center gap-0.5 text-[11px]" style={{ color: on ? "var(--accent-primary)" : "var(--text-secondary)", fontWeight: on ? 600 : 400 }}>
              <v.icon size={20} />
              {v.label}
            </button>
          );
        })}
      </nav>

      {editor && (
        <EventEditor
          key={editor.kind === "edit" ? editor.occ.key : `new-${editor.start.getTime()}`}
          target={editor}
          onClose={() => setEditor(null)}
          onSave={handleSave}
          onDelete={handleDelete}
        />
      )}
      {scopeNode}
      <ReminderRunner />
      <NativeBridge />
      <SettingsSheet open={settingsOpen} onOpenChange={setSettingsOpen} />
      <Sheet open={filtersOpen} onOpenChange={setFiltersOpen} title="Filtros" size="sm">
        <div className="pt-1"><FilterLists /></div>
      </Sheet>
    </div>
  );
}

const isSameMonthAs = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth();
