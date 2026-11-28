import { createClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getProvider, MessagingError } from "@/server/messaging";
import { e164Schema, formatInZone, isValidZone, renderTemplate } from "@/server/messaging/template";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const bodySchema = z.object({ channel: z.enum(["whatsapp", "sms"], { error: "Canal inválido: usa whatsapp o sms." }), phone: e164Schema, template: z.string().max(500).optional(), timeZone: z.string().max(60).optional() });

// Freno sencillo por usuario (por instancia): evita que se use como disparador de mensajes.
const lastSent = new Map<string, number>();
const COOLDOWN_MS = 15_000;

export async function POST(req: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return NextResponse.json({ ok: false, error: "La nube no está configurada." }, { status: 503 });

  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return NextResponse.json({ ok: false, error: "Inicia sesión para enviar un mensaje de prueba." }, { status: 401 });
  const { data, error } = await createClient(url, anon, { auth: { persistSession: false } }).auth.getUser(token);
  if (error || !data.user) return NextResponse.json({ ok: false, error: "Sesión inválida o vencida." }, { status: 401 });

  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos." }, { status: 400 });
  const { channel, phone, template, timeZone } = parsed.data;
  const zone = timeZone && isValidZone(timeZone) ? timeZone : "America/Caracas";
  const when = formatInZone(new Date(), zone);

  const now = Date.now();
  const prev = lastSent.get(data.user.id) ?? 0;
  if (now - prev < COOLDOWN_MS) return NextResponse.json({ ok: false, error: "Espera unos segundos antes de enviar otra prueba." }, { status: 429 });

  const provider = getProvider(channel);
  if (!provider) {
    return NextResponse.json({ ok: false, error: `El servidor no tiene configurado un proveedor de ${channel === "sms" ? "SMS" : "WhatsApp"} (ver README).` }, { status: 503 });
  }

  lastSent.set(data.user.id, now);
  const body = renderTemplate(template ?? "Recordatorio: {{titulo}} · {{fecha}} {{hora}}", { titulo: "Mensaje de prueba de PrivateCal", tipo: "Prueba", lugar: "", fecha: when.fecha, hora: when.hora });
  try {
    const { id } = await provider.send({ to: phone, body, channel });
    return NextResponse.json({ ok: true, id });
  } catch (e) {
    lastSent.delete(data.user.id);
    const msg = e instanceof MessagingError ? e.message : "No se pudo enviar el mensaje.";
    console.error("[messaging/test]", msg);
    return NextResponse.json({ ok: false, error: msg }, { status: 502 });
  }
}
