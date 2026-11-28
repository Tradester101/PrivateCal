import { addDays, startOfDay } from "date-fns";
import { uid } from "./calendar";
import { stableId } from "./ids";
import type { ActivityType, CalendarEvent, Workplace } from "./types";

const now = () => new Date().toISOString();

export function createSeedWorkplaces(): Workplace[] {
  const created = now();
  return [
    { id: stableId("wp-clinica"), name: "Clínica Central", color: "#5B8DEF", address: "", isDefault: true, archived: false, createdAt: created },
    { id: stableId("wp-hospital"), name: "Hospital Universitario", color: "#1FA387", address: "", isDefault: false, archived: false, createdAt: created },
    { id: stableId("wp-consultorio"), name: "Consultorio Privado", color: "#E0913F", address: "", isDefault: false, archived: false, createdAt: created },
    { id: stableId("wp-quirofano"), name: "Quirófano Sur", color: "#D9576B", address: "", isDefault: false, archived: false, createdAt: created },
    { id: stableId("wp-casa"), name: "Casa / Personal", color: "#9B7BD9", address: "", isDefault: false, archived: false, createdAt: created },
  ];
}

const channels = (whatsapp = false) => ({ app: true, whatsapp, sms: false });

export function createSeedTypes(): ActivityType[] {
  const created = now();
  return [
    { id: stableId("at-consulta"), name: "Consultas médicas", icon: "stethoscope", defaultDurationMin: 30, defaultChannels: channels(), defaultSound: null, createdAt: created },
    { id: stableId("at-sedacion"), name: "Sedaciones", icon: "syringe", defaultDurationMin: 60, defaultChannels: channels(), defaultSound: null, createdAt: created },
    { id: stableId("at-cirugia"), name: "Cirugías", icon: "scissors", defaultDurationMin: 180, defaultChannels: channels(true), defaultSound: null, createdAt: created },
    { id: stableId("at-guardia"), name: "Guardias", icon: "shield", defaultDurationMin: 720, defaultChannels: channels(true), defaultSound: null, createdAt: created },
    { id: stableId("at-rutina"), name: "Rutinas", icon: "repeat", defaultDurationMin: 45, defaultChannels: channels(), defaultSound: null, createdAt: created },
    { id: stableId("at-personal"), name: "Personal / Otros", icon: "calendar", defaultDurationMin: 60, defaultChannels: channels(), defaultSound: null, createdAt: created },
  ];
}

function at(dayOffset: number, hour: number, minute = 0): Date {
  const d = addDays(startOfDay(new Date()), dayOffset);
  d.setHours(hour, minute, 0, 0);
  return d;
}

function event(partial: Partial<CalendarEvent> & Pick<CalendarEvent, "title" | "start" | "end">): CalendarEvent {
  const created = now();
  return {
    id: uid(),
    description: "",
    location: "",
    workplaceId: null,
    activityTypeId: null,
    allDay: false,
    recurrence: null,
    exdates: [],
    checklist: [],
    status: "scheduled",
    createdAt: created,
    updatedAt: created,
    ...partial,
  };
}

/** Actividades de ejemplo alrededor de hoy para que la agenda no arranque vacía. */
/** Los eventos de ejemplo no se suben a la nube a menos que el usuario los edite. */
export const isUntouchedSeedEvent = (e: CalendarEvent): boolean =>
  /* ids derivados de "seed-ev-N" */ SEED_EVENT_IDS.has(e.id) && e.updatedAt === e.createdAt;

export const SEED_EVENT_IDS = new Set([1, 2, 3, 4, 5].map((n) => stableId(`seed-ev-${n}`)));

export function createSeedEvents(): CalendarEvent[] {
  return [
    event({
      id: stableId("seed-ev-1"),
      title: "Consulta preanestésica",
      description: "Revisar laboratorios y ECG.",
      workplaceId: stableId("wp-consultorio"),
      activityTypeId: stableId("at-consulta"),
      start: at(0, 9).toISOString(),
      end: at(0, 10).toISOString(),
    }),
    event({
      id: stableId("seed-ev-2"),
      title: "Sedación – endoscopia",
      workplaceId: stableId("wp-clinica"),
      activityTypeId: stableId("at-sedacion"),
      start: at(0, 11).toISOString(),
      end: at(0, 12, 30).toISOString(),
      checklist: [
        { id: uid(), text: "Confirmar ayuno", done: false },
        { id: uid(), text: "Consentimiento firmado", done: false },
      ],
    }),
    event({
      id: stableId("seed-ev-3"),
      title: "Colecistectomía laparoscópica",
      workplaceId: stableId("wp-quirofano"),
      activityTypeId: stableId("at-cirugia"),
      start: at(1, 8).toISOString(),
      end: at(1, 11).toISOString(),
    }),
    event({
      id: stableId("seed-ev-4"),
      title: "Guardia nocturna",
      description: "Turno de 12 h.",
      workplaceId: stableId("wp-hospital"),
      activityTypeId: stableId("at-guardia"),
      start: at(2, 19).toISOString(),
      end: at(3, 7).toISOString(),
    }),
    event({
      id: stableId("seed-ev-5"),
      title: "Ejercicio",
      workplaceId: stableId("wp-casa"),
      activityTypeId: stableId("at-rutina"),
      start: at(0, 6).toISOString(),
      end: at(0, 6, 45).toISOString(),
      recurrence: "FREQ=WEEKLY;BYDAY=MO,WE,FR",
    }),
  ];
}
