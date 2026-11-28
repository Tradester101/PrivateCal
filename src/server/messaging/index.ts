import { MetaWhatsAppProvider } from "./meta";
import type { ExternalMessagingProvider, MessagingChannel } from "./provider";
import { TwilioProvider } from "./twilio";

type Env = Record<string, string | undefined>;

/** Devuelve el proveedor configurado para un canal, o null si falta configuración. */
export function getProvider(channel: MessagingChannel, env: Env = process.env, fetcher: typeof fetch = fetch): ExternalMessagingProvider | null {
  const twilio =
    env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN
      ? new TwilioProvider({ accountSid: env.TWILIO_ACCOUNT_SID, authToken: env.TWILIO_AUTH_TOKEN, smsFrom: env.TWILIO_SMS_FROM, whatsappFrom: env.TWILIO_WHATSAPP_FROM }, fetcher)
      : null;
  if (channel === "sms") return twilio?.supports("sms") ? twilio : null;

  const wanted = (env.WHATSAPP_PROVIDER ?? "twilio").toLowerCase();
  if (wanted === "meta") {
    if (!env.META_WHATSAPP_TOKEN || !env.META_WHATSAPP_PHONE_NUMBER_ID) return null;
    return new MetaWhatsAppProvider(
      { token: env.META_WHATSAPP_TOKEN, phoneNumberId: env.META_WHATSAPP_PHONE_NUMBER_ID, templateName: env.META_WHATSAPP_TEMPLATE_NAME || undefined, templateLang: env.META_WHATSAPP_TEMPLATE_LANG || undefined },
      fetcher,
    );
  }
  return twilio?.supports("whatsapp") ? twilio : null;
}

export { MessagingError } from "./provider";
export type { ExternalMessagingProvider, MessagingChannel } from "./provider";
