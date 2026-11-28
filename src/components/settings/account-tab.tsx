"use client";

import { useState } from "react";
import { Cloud, CloudOff, Loader2, LogOut, RefreshCw, TriangleAlert } from "lucide-react";
import { leaveGuestMode, signOutAndWipe, syncNow } from "@/components/auth/auth-gate";
import { isSupabaseConfigured } from "@/lib/supabase/client";
import { useSyncStatus, type SyncPhase } from "@/lib/sync/status";

const LABELS: Record<SyncPhase, string> = {
  disabled: "Modo local",
  "signed-out": "Sin cuenta",
  syncing: "Sincronizando…",
  synced: "Todo sincronizado",
  offline: "Sin conexión: se sincronizará al volver",
  error: "Error al sincronizar",
};

const fmt = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("es", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : null;

export default function AccountTab() {
  const { phase, email, lastSyncedAt, error, pending } = useSyncStatus();
  const [busy, setBusy] = useState(false);
  const [confirmOut, setConfirmOut] = useState(false);

  if (!isSupabaseConfigured) {
    return (
      <div className="flex flex-col gap-3" data-testid="account-local">
        <p className="flex items-center gap-2 text-sm font-medium">
          <CloudOff className="size-4" aria-hidden /> Modo local
        </p>
        <p className="text-sm muted">
          Tus datos se guardan solo en este dispositivo. Para sincronizar entre dispositivos y tener respaldo, el administrador debe configurar
          <code className="mx-1 rounded bg-[var(--accent-soft)] px-1">NEXT_PUBLIC_SUPABASE_URL</code> y
          <code className="mx-1 rounded bg-[var(--accent-soft)] px-1">NEXT_PUBLIC_SUPABASE_ANON_KEY</code> (ver README).
        </p>
      </div>
    );
  }

  if (!email) {
    return (
      <div className="flex flex-col gap-3" data-testid="account-guest">
        <p className="flex items-center gap-2 text-sm font-medium">
          <CloudOff className="size-4" aria-hidden /> Usando solo este dispositivo
        </p>
        <p className="text-sm muted">Inicia sesión para respaldar tus datos y verlos en tu teléfono, tablet y computadora.</p>
        <button className="btn btn-primary self-start" onClick={leaveGuestMode} data-testid="account-login">
          Iniciar sesión o crear cuenta
        </button>
      </div>
    );
  }

  async function out() {
    setBusy(true);
    await signOutAndWipe();
    setBusy(false);
  }

  const Icon = phase === "syncing" ? Loader2 : phase === "error" ? TriangleAlert : phase === "offline" ? CloudOff : Cloud;
  return (
    <div className="flex flex-col gap-4" data-testid="account-signed-in">
      <section className="surface p-3">
        <p className="text-xs muted">Cuenta</p>
        <p className="break-all text-sm font-medium" data-testid="account-email">
          {email}
        </p>
      </section>

      <section className="surface flex flex-col gap-1 p-3" aria-live="polite">
        <p className="flex items-center gap-2 text-sm font-medium" data-testid="sync-label">
          <Icon className={`size-4 ${phase === "syncing" ? "animate-spin" : ""}`} aria-hidden />
          {LABELS[phase]}
          {pending && phase !== "syncing" && <span className="text-xs muted">· cambios pendientes</span>}
        </p>
        {lastSyncedAt && <p className="text-xs muted">Última sincronización: {fmt(lastSyncedAt)}</p>}
        {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
      </section>

      <div className="flex flex-wrap gap-2">
        <button className="btn" onClick={() => void syncNow()} disabled={phase === "syncing"} data-testid="sync-now">
          <RefreshCw className="size-4" aria-hidden /> Sincronizar ahora
        </button>
        <button className="btn btn-danger" disabled={busy} onClick={() => (pending ? setConfirmOut(true) : void out())} data-testid="sign-out">
          <LogOut className="size-4" aria-hidden /> Cerrar sesión
        </button>
      </div>
      {confirmOut && (
        <div className="surface flex flex-col gap-2 p-3" role="alert">
          <p className="text-sm">Hay cambios que aún no se subieron a la nube. Si cierras sesión ahora se perderán. ¿Continuar?</p>
          <div className="flex gap-2">
            <button className="btn btn-danger" onClick={() => void out()} data-testid="sign-out-confirm">Cerrar sesión y descartar</button>
            <button className="btn" onClick={() => setConfirmOut(false)}>Cancelar</button>
          </div>
        </div>
      )}
      <p className="text-xs muted">Al cerrar sesión se borran los datos de este dispositivo (siguen en tu cuenta). Útil si el equipo es compartido.</p>
    </div>
  );
}
