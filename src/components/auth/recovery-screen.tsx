"use client";

import { useState, type FormEvent } from "react";
import { KeyRound, Loader2 } from "lucide-react";
import { updatePassword, type AuthResult } from "@/lib/supabase/auth";

/** Se muestra tras abrir el enlace de "Olvidé mi contraseña". */
export default function RecoveryScreen({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<AuthResult | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await updatePassword({ password });
    setBusy(false);
    setResult(r);
    if (r.ok) setTimeout(onDone, 900);
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-[var(--bg-app)] p-4" data-testid="recovery-screen">
      <form onSubmit={submit} className="w-full max-w-sm space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-lg" noValidate>
        <h1 className="flex items-center gap-2 text-lg font-semibold">
          <KeyRound className="size-5" aria-hidden /> Crea una contraseña nueva
        </h1>
        <label className="block text-sm">
          <span className="mb-1 block text-[var(--text-secondary)]">Contraseña nueva</span>
          <input className="field" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Mínimo 8 caracteres" data-testid="recovery-password" />
        </label>
        {result && (
          <p role={result.ok ? "status" : "alert"} className={`rounded-lg px-3 py-2 text-sm ${result.ok ? "bg-[var(--accent-soft)]" : "bg-red-500/10 text-red-600 dark:text-red-400"}`} data-testid="recovery-message">
            {result.ok ? result.message : result.error}
          </p>
        )}
        <button className="btn btn-primary w-full" disabled={busy} data-testid="recovery-submit">
          {busy && <Loader2 className="size-4 animate-spin" aria-hidden />} Guardar contraseña
        </button>
      </form>
    </main>
  );
}
