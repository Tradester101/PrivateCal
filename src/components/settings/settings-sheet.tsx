"use client";

import { useState } from "react";
import { Archive, ArchiveRestore, Check, Monitor, Moon, Plus, Star, Sun, Trash2 } from "lucide-react";
import AccountTab from "./account-tab";
import RemindersTab from "./reminders-tab";
import { Sheet } from "@/components/ui/sheet";
import { ACTIVITY_ICONS, ActivityIcon } from "@/lib/icons";
import { useStore } from "@/lib/store";
import { PALETTES } from "@/lib/theme";
import type { ThemeMode } from "@/lib/types";
import { accentSchema, activityTypeFormSchema, fieldErrors, workplaceFormSchema } from "@/lib/validation";

const TABS = [
  ["apariencia", "Apariencia"],
  ["lugares", "Lugares"],
  ["tipos", "Tipos"],
  ["avisos", "Recordatorios"],
  ["cuenta", "Cuenta"],
  ["datos", "Datos"],
] as const;
type Tab = (typeof TABS)[number][0];

const CURATED = ["#5B8DEF", "#1FA387", "#E0913F", "#D9576B", "#9B7BD9", "#3FA7D6", "#8DB63C", "#D4A72C", "#C0507E", "#6C7A89"];

export default function SettingsSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [tab, setTab] = useState<Tab>("apariencia");
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Ajustes" size="lg" testId="settings">
      <div className="scroll-hide -mx-1 mb-4 flex gap-1 overflow-x-auto px-1" role="tablist">
        {TABS.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className="chip" onClick={() => setTab(id)} data-testid={`tab-${id}`}>
            {label}
          </button>
        ))}
      </div>
      {tab === "apariencia" && <AppearanceTab />}
      {tab === "lugares" && <WorkplacesTab />}
      {tab === "tipos" && <TypesTab />}
      {tab === "avisos" && <RemindersTab />}
      {tab === "cuenta" && <AccountTab />}
      {tab === "datos" && <DataTab />}
    </Sheet>
  );
}

function AppearanceTab() {
  const prefs = useStore((s) => s.prefs);
  const setPrefs = useStore((s) => s.setPrefs);
  const dark = typeof document !== "undefined" && document.documentElement.dataset.theme === "dark";
  const modes: [ThemeMode, string, typeof Sun][] = [
    ["system", "Sistema", Monitor],
    ["light", "Claro", Sun],
    ["dark", "Oscuro", Moon],
  ];
  return (
    <div className="flex flex-col gap-5">
      <section>
        <h3 className="mb-2 text-sm font-semibold">Modo</h3>
        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Modo de color">
          {modes.map(([id, label, Icon]) => (
            <button key={id} role="radio" aria-checked={prefs.themeMode === id} className="chip justify-center !py-2.5" onClick={() => setPrefs({ themeMode: id })} data-testid={`mode-${id}`}>
              <Icon size={15} /> {label}
            </button>
          ))}
        </div>
        <p className="mt-1.5 text-xs muted">“Sistema” sigue el modo claro u oscuro de tu teléfono o computadora.</p>
      </section>

      <section>
        <h3 className="mb-2 text-sm font-semibold">Paleta de colores</h3>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Paleta">
          {PALETTES.map((p) => {
            const selected = prefs.palette === p.id;
            return (
              <button
                key={p.id}
                role="radio"
                aria-checked={selected}
                data-testid={`palette-${p.id}`}
                onClick={() => setPrefs({ palette: p.id, customAccent: null })}
                className="surface flex items-center gap-3 p-3 text-left"
                style={selected && !prefs.customAccent ? { borderColor: "var(--accent-primary)", boxShadow: "0 0 0 1px var(--accent-primary)" } : undefined}
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-xl text-sm font-bold" style={{ background: dark ? p.dark : p.light, color: dark ? "#14121f" : "#fff" }}>
                  Aa
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{p.name}</span>
                  <span className="block text-xs muted">{p.hint}</span>
                </span>
                {selected && !prefs.customAccent && <Check size={16} style={{ color: "var(--accent-primary)" }} />}
              </button>
            );
          })}
        </div>
      </section>

      <section>
        <h3 className="mb-2 text-sm font-semibold">Color de acento personalizado</h3>
        <div className="flex items-center gap-3">
          <input
            type="color"
            aria-label="Color de acento"
            data-testid="accent-picker"
            className="h-10 w-14 cursor-pointer rounded-lg border bg-transparent p-1"
            style={{ borderColor: "var(--border-subtle)" }}
            value={prefs.customAccent ?? "#6d5bd0"}
            onChange={(e) => {
              const ok = accentSchema.safeParse(e.target.value);
              if (ok.success) setPrefs({ customAccent: ok.data });
            }}
          />
          <button className="btn" disabled={!prefs.customAccent} onClick={() => setPrefs({ customAccent: null })}>
            Usar el de la paleta
          </button>
        </div>
        <p className="mt-1.5 text-xs muted">Cambia los botones y el indicador de la hora actual.</p>
      </section>
    </div>
  );
}

function WorkplacesTab() {
  const workplaces = useStore((s) => s.workplaces);
  const add = useStore((s) => s.addWorkplace);
  const update = useStore((s) => s.updateWorkplace);
  const setDefault = useStore((s) => s.setDefaultWorkplace);
  const archive = useStore((s) => s.archiveWorkplace);
  const [draft, setDraft] = useState({ name: "", color: CURATED[0], address: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});

  const create = () => {
    const parsed = workplaceFormSchema.safeParse(draft);
    if (!parsed.success) return setErrors(fieldErrors(parsed.error));
    add(parsed.data);
    setDraft({ name: "", color: CURATED[(workplaces.length + 1) % CURATED.length], address: "" });
    setErrors({});
  };

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm muted">El color del lugar de trabajo es el color de cada actividad en el calendario.</p>
      <ul className="flex flex-col gap-2">
        {workplaces.map((w) => (
          <li key={w.id} className="surface flex flex-col gap-2 p-3" style={w.archived ? { opacity: 0.6 } : undefined} data-testid="workplace-row">
            <div className="flex items-center gap-2">
              <input type="color" aria-label={`Color de ${w.name}`} className="h-9 w-9 shrink-0 cursor-pointer rounded-lg border bg-transparent p-0.5" style={{ borderColor: "var(--border-subtle)" }} value={w.color} onChange={(e) => update(w.id, { color: e.target.value })} />
              <input
                className="field"
                aria-label="Nombre del lugar"
                defaultValue={w.name}
                onBlur={(e) => {
                  const r = workplaceFormSchema.shape.name.safeParse(e.target.value);
                  if (r.success) update(w.id, { name: r.data });
                  else e.target.value = w.name;
                }}
              />
              <button className="btn btn-ghost !p-2" aria-label={w.isDefault ? "Lugar por defecto" : "Usar por defecto"} title={w.isDefault ? "Por defecto" : "Usar por defecto"} disabled={w.archived} onClick={() => setDefault(w.id)}>
                <Star size={16} fill={w.isDefault ? "currentColor" : "none"} style={{ color: w.isDefault ? "var(--accent-primary)" : undefined }} />
              </button>
              <button className="btn btn-ghost !p-2" aria-label={w.archived ? `Restaurar ${w.name}` : `Archivar ${w.name}`} title={w.archived ? "Restaurar" : "Archivar"} onClick={() => archive(w.id, !w.archived)}>
                {w.archived ? <ArchiveRestore size={16} /> : <Archive size={16} />}
              </button>
            </div>
            <input className="field" aria-label="Dirección" placeholder="Dirección (opcional)" defaultValue={w.address} onBlur={(e) => update(w.id, { address: e.target.value.trim().slice(0, 200) })} />
          </li>
        ))}
      </ul>

      <div className="surface flex flex-col gap-2 p-3">
        <h3 className="text-sm font-semibold">Nuevo lugar de trabajo</h3>
        <div className="flex flex-wrap gap-1.5">
          {CURATED.map((c) => (
            <button key={c} type="button" aria-label={`Color ${c}`} aria-pressed={draft.color === c} onClick={() => setDraft({ ...draft, color: c })} className="h-7 w-7 rounded-full" style={{ background: c, outline: draft.color === c ? "2px solid var(--text-primary)" : "none", outlineOffset: 2 }} />
          ))}
          <input type="color" aria-label="Color libre" value={draft.color} onChange={(e) => setDraft({ ...draft, color: e.target.value })} className="h-7 w-9 cursor-pointer rounded border bg-transparent p-0" style={{ borderColor: "var(--border-subtle)" }} />
        </div>
        <input className="field" placeholder="Nombre" aria-label="Nombre del nuevo lugar" aria-invalid={!!errors.name} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} onKeyDown={(e) => e.key === "Enter" && create()} />
        {errors.name && <span role="alert" className="text-xs" style={{ color: "#d64545" }}>{errors.name}</span>}
        <input className="field" placeholder="Dirección (opcional)" value={draft.address} onChange={(e) => setDraft({ ...draft, address: e.target.value })} />
        <button className="btn btn-primary self-start" data-testid="add-workplace" onClick={create}>
          <Plus size={16} /> Añadir lugar
        </button>
      </div>
    </div>
  );
}

function TypesTab() {
  const types = useStore((s) => s.activityTypes);
  const add = useStore((s) => s.addActivityType);
  const update = useStore((s) => s.updateActivityType);
  const remove = useStore((s) => s.deleteActivityType);
  const [draft, setDraft] = useState({ name: "", icon: "calendar", defaultDurationMin: 60 });
  const [errors, setErrors] = useState<Record<string, string>>({});

  const create = () => {
    const parsed = activityTypeFormSchema.safeParse(draft);
    if (!parsed.success) return setErrors(fieldErrors(parsed.error));
    add(parsed.data);
    setDraft({ name: "", icon: "calendar", defaultDurationMin: 60 });
    setErrors({});
  };

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm muted">Cada actividad muestra una etiqueta con el ícono de su tipo. La duración se usa al crear una actividad.</p>
      <ul className="flex flex-col gap-2">
        {types.map((t) => (
          <li key={t.id} className="surface flex flex-col gap-2 p-3" data-testid="type-row">
            <div className="flex items-center gap-2">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg" style={{ background: "var(--accent-soft)", color: "var(--accent-primary)" }}>
                <ActivityIcon name={t.icon} size={17} />
              </span>
              <input
                className="field"
                aria-label="Nombre del tipo"
                defaultValue={t.name}
                onBlur={(e) => {
                  const r = activityTypeFormSchema.shape.name.safeParse(e.target.value);
                  if (r.success) update(t.id, { name: r.data });
                  else e.target.value = t.name;
                }}
              />
              <input
                type="number"
                className="field !w-20"
                aria-label="Duración en minutos"
                min={5}
                max={1440}
                defaultValue={t.defaultDurationMin}
                onBlur={(e) => {
                  const r = activityTypeFormSchema.shape.defaultDurationMin.safeParse(Number(e.target.value));
                  if (r.success) update(t.id, { defaultDurationMin: r.data });
                  else e.target.value = String(t.defaultDurationMin);
                }}
              />
              <span className="text-xs muted">min</span>
              <button className="btn btn-ghost btn-danger !p-2" aria-label={`Eliminar ${t.name}`} onClick={() => remove(t.id)}>
                <Trash2 size={16} />
              </button>
            </div>
            <IconPicker value={t.icon} onChange={(icon) => update(t.id, { icon })} />
          </li>
        ))}
      </ul>

      <div className="surface flex flex-col gap-2 p-3">
        <h3 className="text-sm font-semibold">Nuevo tipo de actividad</h3>
        <input className="field" placeholder="Nombre" aria-label="Nombre del nuevo tipo" aria-invalid={!!errors.name} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} onKeyDown={(e) => e.key === "Enter" && create()} />
        {errors.name && <span role="alert" className="text-xs" style={{ color: "#d64545" }}>{errors.name}</span>}
        <IconPicker value={draft.icon} onChange={(icon) => setDraft({ ...draft, icon })} />
        <label className="flex items-center gap-2 text-sm">
          Duración por defecto
          <input type="number" className="field !w-24" min={5} max={1440} value={draft.defaultDurationMin} onChange={(e) => setDraft({ ...draft, defaultDurationMin: Number(e.target.value) })} />
          min
        </label>
        {errors.defaultDurationMin && <span role="alert" className="text-xs" style={{ color: "#d64545" }}>{errors.defaultDurationMin}</span>}
        <button className="btn btn-primary self-start" data-testid="add-type" onClick={create}>
          <Plus size={16} /> Añadir tipo
        </button>
      </div>
    </div>
  );
}

function IconPicker({ value, onChange }: { value: string; onChange: (icon: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1" role="radiogroup" aria-label="Ícono">
      {Object.entries(ACTIVITY_ICONS).map(([key, { label }]) => (
        <button key={key} type="button" role="radio" aria-checked={value === key} title={label} aria-label={label} className="chip !h-8 !w-8 justify-center !px-0" onClick={() => onChange(key)}>
          <ActivityIcon name={key} size={15} />
        </button>
      ))}
    </div>
  );
}

function DataTab() {
  const reset = useStore((s) => s.resetAll);
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm muted">Los datos se guardan en este dispositivo y, si iniciaste sesión, también en tu cuenta. Restaurar los datos de ejemplo borra también tus datos de la nube.</p>
      {confirm ? (
        <div className="surface flex flex-col gap-2 p-3">
          <p className="text-sm">Se borrarán tus actividades, lugares y tipos y se restaurarán los de ejemplo. ¿Continuar?</p>
          <div className="flex gap-2">
            <button className="btn btn-danger" data-testid="confirm-reset" onClick={() => { reset(); setConfirm(false); }}>Sí, restaurar</button>
            <button className="btn" onClick={() => setConfirm(false)}>Cancelar</button>
          </div>
        </div>
      ) : (
        <button className="btn btn-danger self-start" onClick={() => setConfirm(true)}>Restaurar datos de ejemplo</button>
      )}
    </div>
  );
}
