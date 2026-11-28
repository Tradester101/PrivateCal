"use client";

import { useState, type FormEvent } from "react";
import { CalendarCheck, Loader2, Mail, ShieldCheck } from "lucide-react";
import { sendMagicLink, sendPasswordReset, signInWithPassword, signUpWithPassword, type AuthResult } from "@/lib/supabase/auth";

type Mode = "login" | "signup" | "magic" | "reset";

const TITLES: Record<Mode, string> = { login: "Inicia sesión", signup: "Crea tu cuenta", magic: "Entra con un enlace", reset: "Recupera tu contraseña" };

export default function AuthScreen({ onGuest }: { onGuest: () => void }) {
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<AuthResult | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setResult(null);
    const r =
      mode === "login"
        ? await signInWithPassword({ email, password })
        : mode === "signup"
          ? await signUpWithPassword({ email, password })
          : mode === "magic"
            ? await sendMagicLink({ email })
            : await sendPasswordReset({ email });
    setBusy(false);
    setResult(r);
  }

  const switchMode = (m: Mode) => {
    setMode(m);
    setResult(null);
  };

  return (
    <main className="flex min-h-dvh items-center justify-center bg-[var(--bg-app)] p-4" data-testid="auth-screen">
      <div className="w-full max-w-sm rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-lg">
        <div className="mb-5 flex items-center gap-2.5">
          <span className="grid size-10 place-items-center rounded-xl bg-[var(--accent-primary)] text-[var(--accent-contrast)]">
            <CalendarCheck className="size-5" aria-hidden />
          </span>
          <div>
            <h1 className="text-lg font-semibold leading-tight">PrivateCal</h1>
            <p className="text-xs text-[var(--text-secondary)]">Tu agenda médica y personal, privada</p>
          </div>
        </div>

        <h2 className="mb-3 text-base font-semibold">{TITLES[mode]}</h2>

        <form onSubmit={submit} className="space-y-3" noValidate>
          <label className="block text-sm">
            <span className="mb-1 block text-[var(--text-secondary)]">Correo electrónico</span>
            <input
              className="field"
              type="email"
              autoComplete="email"
              inputMode="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="tu@correo.com"
              data-testid="auth-email"
              required
            />
          </label>
          {(mode === "login" || mode === "signup") && (
            <label className="block text-sm">
              <span className="mb-1 block text-[var(--text-secondary)]">Contraseña</span>
              <input
                className="field"
                type="password"
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Mínimo 8 caracteres"
                data-testid="auth-password"
                required
              />
            </label>
          )}

          {result && (
            <p
              role={result.ok ? "status" : "alert"}
              className={`rounded-lg px-3 py-2 text-sm ${result.ok ? "bg-[var(--accent-soft)] text-[var(--text-primary)]" : "bg-red-500/10 text-red-600 dark:text-red-400"}`}
              data-testid="auth-message"
            >
              {result.ok ? (result.message ?? "Listo.") : result.error}
            </p>
          )}

          <button type="submit" className="btn btn-primary w-full" disabled={busy} data-testid="auth-submit">
            {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : mode === "magic" ? <Mail className="size-4" aria-hidden /> : null}
            {mode === "login" ? "Entrar" : mode === "signup" ? "Crear cuenta" : mode === "reset" ? "Enviar enlace de recuperación" : "Enviar enlace"}
          </button>
        </form>

        <div className="mt-4 flex flex-col gap-1.5 text-center text-sm">
          {mode === "login" && (
            <button className="link" onClick={() => switchMode("reset")} data-testid="auth-forgot">
              Olvidé mi contraseña
            </button>
          )}
          {mode !== "login" && (
            <button className="link" onClick={() => switchMode("login")}>
              Ya tengo cuenta
            </button>
          )}
          {mode !== "signup" && (
            <button className="link" onClick={() => switchMode("signup")}>
              Crear una cuenta nueva
            </button>
          )}
          {mode !== "magic" && (
            <button className="link" onClick={() => switchMode("magic")} data-testid="auth-magic">
              Entrar sin contraseña (enlace por correo)
            </button>
          )}
        </div>

        <div className="mt-5 border-t border-[var(--border-subtle)] pt-4">
          <button className="btn btn-ghost w-full" onClick={onGuest} data-testid="auth-guest">
            <ShieldCheck className="size-4" aria-hidden />
            Usar solo en este dispositivo
          </button>
          <p className="mt-2 text-center text-xs text-[var(--text-secondary)]">Sin cuenta tus datos no se sincronizan ni se respaldan en la nube.</p>
        </div>
      </div>
    </main>
  );
}
