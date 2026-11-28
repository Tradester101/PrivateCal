import { MessagingError, scrub, timedFetch, type ExternalMessagingProvider, type MessagingChannel, type SendInput, type SendResult } from "./provider";

export type TwilioConfig = { accountSid: string; authToken: string; smsFrom?: string; whatsappFrom?: string };

export class TwilioProvider implements ExternalMessagingProvider {
  readonly name = "twilio";
  constructor(
    private readonly cfg: TwilioConfig,
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  supports(channel: MessagingChannel): boolean {
    return channel === "sms" ? Boolean(this.cfg.smsFrom) : Boolean(this.cfg.whatsappFrom);
  }

  async send({ to, body, channel }: SendInput): Promise<SendResult> {
    if (!this.supports(channel)) throw new MessagingError(`Twilio no tiene remitente configurado para ${channel}.`, false);
    const prefix = channel === "whatsapp" ? "whatsapp:" : "";
    const form = new URLSearchParams({
      To: `${prefix}${to}`,
      From: channel === "whatsapp" ? (this.cfg.whatsappFrom as string) : (this.cfg.smsFrom as string),
      Body: body,
    });
    const auth = Buffer.from(`${this.cfg.accountSid}:${this.cfg.authToken}`).toString("base64");
    const res = await timedFetch(
      `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(this.cfg.accountSid)}/Messages.json`,
      { method: "POST", headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded" }, body: form },
      10_000,
      this.fetcher,
    );
    const data = (await res.json().catch(() => ({}))) as { sid?: string; message?: string; code?: number };
    if (!res.ok || !data.sid) {
      throw new MessagingError(scrub(`Twilio ${res.status}${data.code ? ` (${data.code})` : ""}: ${data.message ?? "error"}`), res.status === 429 || res.status >= 500);
    }
    return { id: data.sid };
  }
}
