import { z } from "zod";
import { getSupabase } from "./client";

export const credentialsSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email("Correo inválido")),
  password: z.string().min(8, "Mínimo 8 caracteres").max(72, "Máximo 72 caracteres"),
});
export const emailSchema = credentialsSchema.pick({ email: true });

export type AuthResult = { ok: true; message?: string } | { ok: false; error: string };

const MESSAGES: [RegExp, string][] = [
  [/invalid login credentials/i, "Correo o contraseña incorrectos."],
  [/email not confirmed/i, "Confirma tu correo: te enviamos un enlace al registrarte."],
  [/already registered|already been registered/i, "Ese correo ya tiene una cuenta. Inicia sesión."],
  [/rate limit|too many/i, "Demasiados intentos. Espera unos minutos e inténtalo de nuevo."],
  [/password should be|weak password/i, "La contraseña es demasiado débil. Usa al menos 8 caracteres."],
  [/signups? not allowed|signup is disabled/i, "El registro está desactivado en este proyecto."],
  [/fetch|network|failed to/i, "Sin conexión con el servidor. Revisa tu internet."],
];

export function translateAuthError(message: string): string {
  return MESSAGES.find(([re]) => re.test(message))?.[1] ?? "No se pudo completar la operación. Inténtalo de nuevo.";
}

const redirectTo = () => (typeof window === "undefined" ? undefined : window.location.origin);

async function run(fn: () => Promise<{ error: { message: string } | null }>, ok?: string): Promise<AuthResult> {
  try {
    const { error } = await fn();
    return error ? { ok: false, error: translateAuthError(error.message) } : { ok: true, message: ok };
  } catch (e) {
    return { ok: false, error: translateAuthError(e instanceof Error ? e.message : "") };
  }
}

function parse<T extends z.ZodType>(schema: T, input: unknown): { data: z.infer<T> } | { error: string } {
  const r = schema.safeParse(input);
  return r.success ? { data: r.data } : { error: r.error.issues[0]?.message ?? "Datos inválidos" };
}

const NOT_CONFIGURED: AuthResult = { ok: false, error: "La nube no está configurada en esta instalación." };

export async function signInWithPassword(input: unknown): Promise<AuthResult> {
  const sb = getSupabase();
  if (!sb) return NOT_CONFIGURED;
  const p = parse(credentialsSchema, input);
  if ("error" in p) return { ok: false, error: p.error };
  return run(() => sb.auth.signInWithPassword(p.data));
}

export async function signUpWithPassword(input: unknown): Promise<AuthResult> {
  const sb = getSupabase();
  if (!sb) return NOT_CONFIGURED;
  const p = parse(credentialsSchema, input);
  if ("error" in p) return { ok: false, error: p.error };
  try {
    const { data, error } = await sb.auth.signUp({ ...p.data, options: { emailRedirectTo: redirectTo() } });
    if (error) return { ok: false, error: translateAuthError(error.message) };
    // Con la confirmación de correo activada no hay sesión hasta abrir el enlace.
    return { ok: true, message: data.session ? undefined : "Te enviamos un correo de confirmación. Ábrelo para activar tu cuenta." };
  } catch (e) {
    return { ok: false, error: translateAuthError(e instanceof Error ? e.message : "") };
  }
}

export async function sendMagicLink(input: unknown): Promise<AuthResult> {
  const sb = getSupabase();
  if (!sb) return NOT_CONFIGURED;
  const p = parse(emailSchema, input);
  if ("error" in p) return { ok: false, error: p.error };
  return run(
    () => sb.auth.signInWithOtp({ email: p.data.email, options: { emailRedirectTo: redirectTo() } }),
    "Revisa tu correo: te enviamos un enlace para entrar.",
  );
}

export async function sendPasswordReset(input: unknown): Promise<AuthResult> {
  const sb = getSupabase();
  if (!sb) return NOT_CONFIGURED;
  const p = parse(emailSchema, input);
  if ("error" in p) return { ok: false, error: p.error };
  return run(() => sb.auth.resetPasswordForEmail(p.data.email, { redirectTo: redirectTo() }), "Si el correo tiene cuenta, te enviamos un enlace para crear una contraseña nueva.");
}

export async function updatePassword(input: unknown): Promise<AuthResult> {
  const sb = getSupabase();
  if (!sb) return NOT_CONFIGURED;
  const p = parse(credentialsSchema.pick({ password: true }), input);
  if ("error" in p) return { ok: false, error: p.error };
  return run(() => sb.auth.updateUser({ password: p.data.password }), "Contraseña actualizada.");
}

export async function signOut(): Promise<void> {
  await getSupabase()?.auth.signOut();
}
