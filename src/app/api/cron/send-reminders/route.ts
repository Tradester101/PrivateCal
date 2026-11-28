import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { adminClient } from "@/server/env";
import { getProvider } from "@/server/messaging";
import { runSendReminders } from "@/server/reminders/run";
import { supabaseStore } from "@/server/reminders/supabase-store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

function authorized(req: NextRequest): boolean | null {
  const secret = process.env.CRON_SECRET;
  if (!secret) return null; // sin secreto configurado el endpoint queda cerrado
  const given = req.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function handle(req: NextRequest) {
  const ok = authorized(req);
  if (ok === null) return NextResponse.json({ error: "CRON_SECRET no está configurado en el servidor." }, { status: 503 });
  if (!ok) return NextResponse.json({ error: "No autorizado." }, { status: 401 });

  const sb = adminClient();
  if (!sb) return NextResponse.json({ error: "Faltan NEXT_PUBLIC_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY." }, { status: 503 });

  try {
    const summary = await runSendReminders({ store: supabaseStore(sb), providerFor: (c) => getProvider(c) });
    return NextResponse.json({ ok: true, ...summary });
  } catch (e) {
    console.error("[cron/send-reminders]", e instanceof Error ? e.message : e);
    return NextResponse.json({ ok: false, error: "Error interno al procesar recordatorios." }, { status: 500 });
  }
}

// Vercel Cron llama por GET; los planificadores externos pueden usar POST.
export const GET = handle;
export const POST = handle;
