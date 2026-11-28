export const TEMPLATE_VARS = ["titulo", "tipo", "lugar", "hora", "fecha"] as const;
export type TemplateVars = Record<(typeof TEMPLATE_VARS)[number], string>;

export const MAX_MESSAGE = 1000;

export { e164Schema } from "@/lib/validation";

/** Sustituye {{variable}}; las desconocidas se dejan vacías y los espacios sobrantes se limpian. */
export function renderTemplate(template: string, vars: Partial<TemplateVars>): string {
  const text = template.replace(/\{\{\s*([a-zA-Z]+)\s*\}\}/g, (_m, name: string) => vars[name as keyof TemplateVars] ?? "");
  return text
    .replace(/\(\s*\)/g, "") // "()" que deja un tipo vacío
    .replace(/[ \t]+/g, " ")
    .replace(/(?:\s*·\s*){2,}/g, " · ") // separadores que quedan juntos por un campo vacío
    .replace(/\s*·\s*$/g, "")
    .replace(/^\s*·\s*/g, "")
    .replace(/:\s*·\s*/g, ": ")
    .trim()
    .slice(0, MAX_MESSAGE);
}

/** Hora y fecha en la zona del usuario (el servidor corre en UTC). */
export function formatInZone(date: Date, timeZone: string): { hora: string; fecha: string } {
  const safe = isValidZone(timeZone) ? timeZone : "America/Caracas";
  const hora = new Intl.DateTimeFormat("es", { timeZone: safe, hour: "2-digit", minute: "2-digit", hour12: false }).format(date);
  const fecha = new Intl.DateTimeFormat("es", { timeZone: safe, weekday: "short", day: "numeric", month: "short" }).format(date).replace(/[.,]/g, "");
  return { hora, fecha };
}

export function isValidZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("es", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}
