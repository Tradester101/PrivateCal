export type ViewMode = "day" | "three" | "week" | "month" | "agenda";
export type DefaultView = ViewMode | "auto";
export type ThemeMode = "system" | "light" | "dark";
export type PaletteId =
  | "proton-violet"
  | "clinical-teal"
  | "nordic-slate"
  | "warm-sand"
  | "midnight-indigo";
export type EventStatus = "scheduled" | "completed" | "cancelled";
export type ReminderChannel = "app" | "whatsapp" | "sms";

export type Workplace = {
  id: string;
  name: string;
  /** Color hexadecimal #RRGGBB. Define el color del bloque en el calendario. */
  color: string;
  address: string;
  isDefault: boolean;
  archived: boolean;
  createdAt: string;
};

export type ActivityType = {
  id: string;
  name: string;
  /** Clave de ícono de `src/lib/icons.tsx`. */
  icon: string;
  defaultDurationMin: number;
  defaultChannels: Record<ReminderChannel, boolean>;
  defaultSound: string | null;
  createdAt: string;
};

export type ChecklistItem = { id: string; text: string; done: boolean };

export type CalendarEvent = {
  id: string;
  title: string;
  description: string;
  location: string;
  workplaceId: string | null;
  activityTypeId: string | null;
  /** ISO 8601. Para eventos de todo el día: medianoche local del primer día. */
  start: string;
  /** ISO 8601, exclusivo. Para todo el día: medianoche local del día siguiente al último. */
  end: string;
  allDay: boolean;
  /** Subconjunto de RRULE iCalendar (ver `src/lib/recurrence.ts`), o null. */
  recurrence: string | null;
  /** Inicios (ISO) de ocurrencias excluidas de la serie (EXDATE). */
  exdates: string[];
  checklist: ChecklistItem[];
  status: EventStatus;
  createdAt: string;
  updatedAt: string;
};

export type Preferences = {
  themeMode: ThemeMode;
  palette: PaletteId;
  /** Color de acento personalizado #RRGGBB; null usa el de la paleta. */
  customAccent: string | null;
  defaultView: DefaultView;
};

/** Una aparición concreta de un evento (expande las recurrencias). */
export type Occurrence = {
  /** Única por ocurrencia: `${eventId}@${startISO}`. */
  key: string;
  event: CalendarEvent;
  start: Date;
  end: Date;
  isRecurring: boolean;
};
