import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";

// Next.js sustituye `process.env.NEXT_PUBLIC_*` en tiempo de compilación, por eso se leen con el nombre literal.
const URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

/** Sin variables de entorno la app funciona en modo local (solo este dispositivo). */
export const isSupabaseConfigured = Boolean(URL && KEY);

let client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient | null {
  if (!isSupabaseConfigured) return null;
  client ??= createBrowserClient(URL as string, KEY as string);
  return client;
}
