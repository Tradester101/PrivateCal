import { z } from "zod";

const hex = z.string().regex(/^#[0-9A-Fa-f]{6}$/, "Color inválido");

export const eventFormSchema = z
  .object({
    title: z.string().trim().min(1, "Escribe un título").max(180, "Máximo 180 caracteres"),
    description: z.string().max(4000, "Máximo 4000 caracteres"),
    location: z.string().trim().max(200, "Máximo 200 caracteres"),
    workplaceId: z.string().nullable(),
    activityTypeId: z.string().nullable(),
    allDay: z.boolean(),
    start: z.date({ error: "Fecha de inicio inválida" }),
    end: z.date({ error: "Fecha de fin inválida" }),
    status: z.enum(["scheduled", "completed", "cancelled"]),
    checklist: z
      .array(z.object({ id: z.string(), text: z.string().trim().min(1).max(200), done: z.boolean() }))
      .max(50, "Máximo 50 elementos"),
  })
  .refine((v) => !Number.isNaN(v.start.getTime()), { path: ["start"], error: "Fecha de inicio inválida" })
  .refine((v) => !Number.isNaN(v.end.getTime()), { path: ["end"], error: "Fecha de fin inválida" })
  .refine((v) => v.end.getTime() > v.start.getTime(), {
    path: ["end"],
    error: "El fin debe ser posterior al inicio",
  })
  .refine((v) => v.end.getTime() - v.start.getTime() <= 14 * 86400000, {
    path: ["end"],
    error: "La actividad no puede durar más de 14 días",
  });

export type EventFormValues = z.infer<typeof eventFormSchema>;

export const workplaceFormSchema = z.object({
  name: z.string().trim().min(1, "Escribe un nombre").max(80, "Máximo 80 caracteres"),
  color: hex,
  address: z.string().trim().max(200, "Máximo 200 caracteres"),
});

export const activityTypeFormSchema = z.object({
  name: z.string().trim().min(1, "Escribe un nombre").max(60, "Máximo 60 caracteres"),
  icon: z.string().min(1),
  defaultDurationMin: z
    .number({ error: "Duración inválida" })
    .int("Usa minutos enteros")
    .min(5, "Mínimo 5 minutos")
    .max(1440, "Máximo 24 horas"),
});

export const accentSchema = hex;

/** Teléfono internacional E.164: "+" y 8–15 dígitos, sin ceros iniciales. */
export const e164Schema = z.string().trim().regex(/^\+[1-9]\d{7,14}$/, "Usa el formato internacional, p. ej. +584121234567");

export const messageTemplateSchema = z.string().trim().min(1, "La plantilla no puede estar vacía").max(500, "Máximo 500 caracteres");

/** Estructura mínima esperada del estado persistido; protege contra datos corruptos en localStorage. */
export const persistedStateSchema = z.object({
  events: z.array(z.object({ id: z.string(), title: z.string(), start: z.string(), end: z.string() }).loose()),
  workplaces: z.array(z.object({ id: z.string(), name: z.string(), color: z.string() }).loose()),
  activityTypes: z.array(z.object({ id: z.string(), name: z.string() }).loose()),
  prefs: z.object({ themeMode: z.enum(["system", "light", "dark"]) }).loose(),
});

/** Primer mensaje de error de un resultado zod, indexado por campo. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    if (!(key in out)) out[key] = issue.message;
  }
  return out;
}
