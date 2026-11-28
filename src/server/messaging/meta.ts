import { MessagingError, scrub, timedFetch, type ExternalMessagingProvider, type MessagingChannel, type SendInput, type SendResult } from "./provider";

export type MetaConfig = {
  token: string;
  phoneNumberId: string;
  /** Con plantilla aprobada se puede escribir fuera de la ventana de 24 h; sin ella solo funciona texto libre dentro de la ventana. */
  templateName?: string;
  templateLang?: string;
  apiVersion?: string;
};

export class MetaWhatsAppProvider implements ExternalMessagingProvider {
  readonly name = "meta";
  constructor(
    private readonly cfg: MetaConfig,
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  supports(channel: MessagingChannel): boolean {
    return channel === "whatsapp";
  }

  async send({ to, body, channel }: SendInput): Promise<SendResult> {
    if (!this.supports(channel)) throw new MessagingError("Meta WhatsApp Cloud solo envía por WhatsApp.", false);
    const payload = this.cfg.templateName
      ? {
          messaging_product: "whatsapp",
          to: to.replace(/^\+/, ""),
          type: "template",
          template: {
            name: this.cfg.templateName,
            language: { code: this.cfg.templateLang ?? "es" },
            components: [{ type: "body", parameters: [{ type: "text", text: body.replace(/\s*\n\s*/g, " ").slice(0, 1024) }] }],
          },
        }
      : { messaging_product: "whatsapp", to: to.replace(/^\+/, ""), type: "text", text: { body, preview_url: false } };

    const res = await timedFetch(
      `https://graph.facebook.com/${this.cfg.apiVersion ?? "v21.0"}/${encodeURIComponent(this.cfg.phoneNumberId)}/messages`,
      { method: "POST", headers: { Authorization: `Bearer ${this.cfg.token}`, "Content-Type": "application/json" }, body: JSON.stringify(payload) },
      10_000,
      this.fetcher,
    );
    const data = (await res.json().catch(() => ({}))) as { messages?: { id: string }[]; error?: { message?: string; code?: number } };
    const id = data.messages?.[0]?.id;
    if (!res.ok || !id) {
      throw new MessagingError(scrub(`Meta ${res.status}${data.error?.code ? ` (${data.error.code})` : ""}: ${data.error?.message ?? "error"}`), res.status === 429 || res.status >= 500);
    }
    return { id };
  }
}
