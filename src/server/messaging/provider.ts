export type MessagingChannel = "whatsapp" | "sms";

export type SendInput = { to: string; body: string; channel: MessagingChannel };
export type SendResult = { id: string };

/** Contrato común de los proveedores de mensajería externa (Twilio, Meta WhatsApp Cloud, …). */
export interface ExternalMessagingProvider {
  readonly name: string;
  supports(channel: MessagingChannel): boolean;
  send(input: SendInput): Promise<SendResult>;
}

export class MessagingError extends Error {
  constructor(
    message: string,
    /** Reintentar tiene sentido (caída de red, 429, 5xx). Los errores 4xx de datos no se reintentan. */
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = "MessagingError";
  }
}

/** Evita que un token o teléfono aparezca completo en logs o en la tabla de registros. */
export const scrub = (text: string, max = 300) =>
  text
    .replace(/\+\d{8,15}/g, (m) => `${m.slice(0, 4)}•••${m.slice(-2)}`)
    .replace(/(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, "$1 •••")
    .slice(0, max);

export async function timedFetch(url: string, init: RequestInit, ms = 10_000, fetcher: typeof fetch = fetch): Promise<Response> {
  try {
    return await fetcher(url, { ...init, signal: AbortSignal.timeout(ms) });
  } catch (e) {
    throw new MessagingError(`Sin respuesta del proveedor: ${e instanceof Error ? e.message : "error de red"}`, true);
  }
}
