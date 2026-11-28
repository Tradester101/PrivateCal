"use client";

import { useEffect, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase/client";
import { SyncEngine } from "@/lib/sync/engine";
import { useSyncStatus } from "@/lib/sync/status";
import { useStore } from "@/lib/store";
import AuthScreen from "./auth-screen";
import RecoveryScreen from "./recovery-screen";

const GUEST_KEY = "privatecal-guest";
const OWNER_KEY = "privatecal-owner";
const SNAPSHOT_PREFIX = "privatecal-sync-v1:";

const read = (k: string): string | null => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const write = (k: string, v: string | null) => {
  try {
    if (v === null) localStorage.removeItem(k);
    else localStorage.setItem(k, v);
  } catch {
    /* sin almacenamiento */
  }
};

/** Borra los datos locales y la huella de sincronización (dispositivo compartido o cambio de cuenta). */
function wipeLocalData(userId: string | null) {
  if (userId) write(SNAPSHOT_PREFIX + userId, null);
  write(OWNER_KEY, null);
  useStore.getState().resetAll();
}

/** Cierra sesión y deja el dispositivo sin datos de la cuenta (la nube conserva todo). */
export async function signOutAndWipe(): Promise<void> {
  const sb = getSupabase();
  const { data } = (await sb?.auth.getSession()) ?? { data: { session: null } };
  const id = data.session?.user.id ?? read(OWNER_KEY);
  activeEngine?.stop();
  activeEngine = null;
  await sb?.auth.signOut();
  wipeLocalData(id);
}

/** Motor activo, accesible desde Ajustes para "Sincronizar ahora". */
let activeEngine: SyncEngine | null = null;
export const syncNow = () => activeEngine?.syncNow();

const readGuest = (): boolean => read(GUEST_KEY) === "1";

/**
 * Si Supabase está configurado pide iniciar sesión (o elegir modo local) y sincroniza mientras haya sesión.
 * Sin variables de entorno la app funciona completa en modo local.
 */
export default function AuthGate({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(!isSupabaseConfigured);
  const [session, setSession] = useState<Session | null>(null);
  const [guest, setGuest] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const hydrated = useStore((s) => s.hydrated);
  const set = useSyncStatus((s) => s.set);

  useEffect(() => {
    const sb = getSupabase();
    if (!sb) return;
    let alive = true;
    sb.auth.getSession().then(({ data }) => {
      if (!alive) return;
      setGuest(readGuest());
      setSession(data.session);
      setReady(true);
    });
    const { data } = sb.auth.onAuthStateChange((event, s) => {
      if (event === "PASSWORD_RECOVERY") setRecovering(true);
      setSession(s);
      setReady(true);
    });
    return () => {
      alive = false;
      data.subscription.unsubscribe();
    };
  }, []);

  // El estado local debe estar hidratado antes de mezclarlo con la nube.
  const userId = session?.user.id ?? null;
  const email = session?.user.email ?? null;
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    if (!userId) {
      set({ phase: "signed-out", email: null, pending: false, error: null });
      return;
    }
    const sb = getSupabase();
    if (!sb || !hydrated) return;
    // Si otra cuenta usó antes este dispositivo, no se mezclan sus datos con los de esta.
    const owner = read(OWNER_KEY);
    if (owner && owner !== userId) wipeLocalData(owner);
    write(OWNER_KEY, userId);
    set({ phase: "syncing", email });
    const engine = new SyncEngine(sb, userId);
    activeEngine = engine;
    void engine.start();
    return () => {
      engine.stop();
      if (activeEngine === engine) activeEngine = null;
    };
  }, [userId, email, hydrated, set]);

  if (!ready) {
    return (
      <div className="grid min-h-dvh place-items-center text-[var(--text-secondary)]" aria-busy="true">
        Cargando…
      </div>
    );
  }

  if (recovering && session) return <RecoveryScreen onDone={() => setRecovering(false)} />;

  if (isSupabaseConfigured && !session && !guest) {
    return (
      <AuthScreen
        onGuest={() => {
          write(GUEST_KEY, "1");
          setGuest(true);
        }}
      />
    );
  }

  return <>{children}</>;
}

/** Vuelve a mostrar la pantalla de acceso (para pasar de modo local a cuenta). */
export function leaveGuestMode() {
  write(GUEST_KEY, null);
  window.location.reload();
}
