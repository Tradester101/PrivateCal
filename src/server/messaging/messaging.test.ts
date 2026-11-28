import { describe, expect, it, vi } from "vitest";
import { getProvider } from "./index";
import { MetaWhatsAppProvider } from "./meta";
import { MessagingError, scrub } from "./provider";
import { e164Schema, formatInZone, renderTemplate } from "./template";
import { TwilioProvider } from "./twilio";

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("plantilla", () => {
  it("sustituye las 5 variables y limpia lo vacío", () => {
    const t = "Recordatorio: {{titulo}} · {{tipo}} · {{lugar}} · {{fecha}} {{hora}}";
    const full = { titulo: "Cirugía", tipo: "Cirugías", lugar: "Quirófano Sur", fecha: "lun 2 mar", hora: "08:00" };
    expect(renderTemplate(t, full)).toBe("Recordatorio: Cirugía · Cirugías · Quirófano Sur · lun 2 mar 08:00");
    expect(renderTemplate(t, { ...full, lugar: "", tipo: "" })).toBe("Recordatorio: Cirugía · lun 2 mar 08:00");
    expect(renderTemplate("{{titulo}} ({{tipo}}) {{desconocida}}fin", { titulo: "X" })).toBe("X fin");
    expect(renderTemplate("{{ titulo }}", { titulo: "Con espacios" })).toBe("Con espacios");
  });
  it("formatea hora y fecha en la zona del usuario, no la del servidor", () => {
    const d = new Date("2026-03-02T13:00:00Z"); // 09:00 en Caracas (UTC-4)
    expect(formatInZone(d, "America/Caracas").hora).toBe("09:00");
    expect(formatInZone(d, "Asia/Tokyo").hora).toBe("22:00");
    expect(formatInZone(d, "Zona/Invalida").hora).toBe("09:00");
  });
  it("valida E.164", () => {
    expect(e164Schema.safeParse("+584121234567").success).toBe(true);
    for (const bad of ["04121234567", "+0584121234567", "+58 412 123", "584121234567", "+5841212345678901"]) expect(e164Schema.safeParse(bad).success).toBe(false);
  });
  it("scrub oculta teléfonos y credenciales", () => {
    const s = scrub("fallo para +584121234567 con Bearer abc.def-123");
    expect(s).not.toContain("584121234567");
    expect(s).not.toContain("abc.def");
  });
});

describe("TwilioProvider", () => {
  const cfg = { accountSid: "AC123", authToken: "tok", smsFrom: "+15550001111", whatsappFrom: "whatsapp:+14155238886" };
  it("envía SMS con autenticación básica y devuelve el sid", async () => {
    const fetcher = vi.fn().mockResolvedValue(json(201, { sid: "SM1" }));
    const r = await new TwilioProvider(cfg, fetcher as unknown as typeof fetch).send({ to: "+584121234567", body: "Hola", channel: "sms" });
    expect(r.id).toBe("SM1");
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe("https://api.twilio.com/2010-04-01/Accounts/AC123/Messages.json");
    expect(init.headers.Authorization).toBe(`Basic ${Buffer.from("AC123:tok").toString("base64")}`);
    const form = new URLSearchParams(init.body as URLSearchParams);
    expect(form.get("To")).toBe("+584121234567");
    expect(form.get("From")).toBe("+15550001111");
  });
  it("WhatsApp antepone whatsapp: al destinatario", async () => {
    const fetcher = vi.fn().mockResolvedValue(json(201, { sid: "SM2" }));
    await new TwilioProvider(cfg, fetcher as unknown as typeof fetch).send({ to: "+584121234567", body: "Hola", channel: "whatsapp" });
    expect(new URLSearchParams(fetcher.mock.calls[0][1].body as URLSearchParams).get("To")).toBe("whatsapp:+584121234567");
  });
  it("distingue errores reintentables (429/5xx) de los de datos (400)", async () => {
    const bad = new TwilioProvider(cfg, vi.fn().mockResolvedValue(json(400, { code: 21211, message: "Invalid 'To' Phone Number" })) as unknown as typeof fetch);
    await expect(bad.send({ to: "+1", body: "x", channel: "sms" })).rejects.toMatchObject({ retryable: false });
    const busy = new TwilioProvider(cfg, vi.fn().mockResolvedValue(json(429, { message: "slow down" })) as unknown as typeof fetch);
    await expect(busy.send({ to: "+584121234567", body: "x", channel: "sms" })).rejects.toMatchObject({ retryable: true });
    const down = new TwilioProvider(cfg, vi.fn().mockRejectedValue(new Error("ECONNRESET")) as unknown as typeof fetch);
    await expect(down.send({ to: "+584121234567", body: "x", channel: "sms" })).rejects.toBeInstanceOf(MessagingError);
  });
  it("sin remitente no soporta el canal", () => {
    expect(new TwilioProvider({ accountSid: "a", authToken: "b" }).supports("sms")).toBe(false);
  });
});

describe("MetaWhatsAppProvider", () => {
  it("texto libre sin plantilla", async () => {
    const fetcher = vi.fn().mockResolvedValue(json(200, { messages: [{ id: "wamid.1" }] }));
    const r = await new MetaWhatsAppProvider({ token: "T", phoneNumberId: "999" }, fetcher as unknown as typeof fetch).send({ to: "+584121234567", body: "Hola", channel: "whatsapp" });
    expect(r.id).toBe("wamid.1");
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe("https://graph.facebook.com/v21.0/999/messages");
    expect(init.headers.Authorization).toBe("Bearer T");
    expect(JSON.parse(init.body)).toMatchObject({ type: "text", to: "584121234567", text: { body: "Hola" } });
  });
  it("con plantilla aprobada usa el tipo template", async () => {
    const fetcher = vi.fn().mockResolvedValue(json(200, { messages: [{ id: "w2" }] }));
    await new MetaWhatsAppProvider({ token: "T", phoneNumberId: "999", templateName: "recordatorio", templateLang: "es" }, fetcher as unknown as typeof fetch).send({ to: "+584121234567", body: "Cita\nmañana", channel: "whatsapp" });
    const body = JSON.parse(fetcher.mock.calls[0][1].body);
    expect(body.type).toBe("template");
    expect(body.template).toMatchObject({ name: "recordatorio", language: { code: "es" } });
    expect(body.template.components[0].parameters[0].text).toBe("Cita mañana");
  });
  it("no envía SMS", async () => {
    await expect(new MetaWhatsAppProvider({ token: "T", phoneNumberId: "9" }, vi.fn() as unknown as typeof fetch).send({ to: "+1", body: "x", channel: "sms" })).rejects.toMatchObject({ retryable: false });
  });
  it("error de la API no reintentable (131030, número no permitido)", async () => {
    const p = new MetaWhatsAppProvider({ token: "T", phoneNumberId: "9" }, vi.fn().mockResolvedValue(json(400, { error: { code: 131030, message: "Recipient not in allowed list" } })) as unknown as typeof fetch);
    await expect(p.send({ to: "+584121234567", body: "x", channel: "whatsapp" })).rejects.toMatchObject({ retryable: false });
  });
});

describe("getProvider", () => {
  const twilioEnv = { TWILIO_ACCOUNT_SID: "AC", TWILIO_AUTH_TOKEN: "t", TWILIO_SMS_FROM: "+1555", TWILIO_WHATSAPP_FROM: "whatsapp:+1415" };
  it("SMS siempre por Twilio; WhatsApp según WHATSAPP_PROVIDER", () => {
    expect(getProvider("sms", twilioEnv)?.name).toBe("twilio");
    expect(getProvider("whatsapp", twilioEnv)?.name).toBe("twilio");
    expect(getProvider("whatsapp", { ...twilioEnv, WHATSAPP_PROVIDER: "meta", META_WHATSAPP_TOKEN: "t", META_WHATSAPP_PHONE_NUMBER_ID: "1" })?.name).toBe("meta");
  });
  it("sin configuración devuelve null (nunca falla en silencio)", () => {
    expect(getProvider("sms", {})).toBeNull();
    expect(getProvider("whatsapp", { WHATSAPP_PROVIDER: "meta" })).toBeNull();
  });
});
