import type { ActivityType, CalendarEvent, Workplace } from "./types";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const isUuid = (v: string): boolean => UUID_RE.test(v);

const hex = (n: number, len: number) => (n >>> 0).toString(16).padStart(len, "0").slice(-len);

function formatUuid(bytes: number[]): string {
  const b = bytes.map((x) => x & 0xff);
  b[6] = (b[6] & 0x0f) | 0x40; // versión 4
  b[8] = (b[8] & 0x3f) | 0x80; // variante RFC 4122
  const h = b.map((x) => hex(x, 2)).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** UUID v4 aleatorio. Funciona también en http sin TLS (donde randomUUID no existe). */
export function newUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = new Array<number>(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const a = new Uint8Array(16);
    crypto.getRandomValues(a);
    a.forEach((x, i) => (bytes[i] = x));
  } else {
    for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return formatUuid(bytes);
}

/** Hash de 128 bits (cyrb128) → bytes. Determinista: misma entrada, mismo UUID. */
function hash128(str: string): number[] {
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
  for (let i = 0; i < str.length; i++) {
    const k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  const out: number[] = [];
  for (const h of [h1 ^ h2 ^ h3 ^ h4, h2 ^ h1, h3 ^ h1, h4 ^ h1]) {
    out.push((h >>> 24) & 0xff, (h >>> 16) & 0xff, (h >>> 8) & 0xff, h & 0xff);
  }
  return out;
}

/** Devuelve el mismo id si ya es UUID; si no (ids antiguos como "wp-clinica"), un UUID estable derivado. */
export function stableId(id: string): string {
  return isUuid(id) ? id : formatUuid(hash128(id));
}

type Snapshot = { events: CalendarEvent[]; workplaces: Workplace[]; activityTypes: ActivityType[] };

/** Convierte todos los ids de un estado local a UUID (Postgres exige uuid). Idempotente. */
export function normalizeIds<T extends Snapshot>(state: T): T {
  const ref = (id: string | null) => (id ? stableId(id) : null);
  return {
    ...state,
    workplaces: state.workplaces.map((w) => ({ ...w, id: stableId(w.id) })),
    activityTypes: state.activityTypes.map((t) => ({ ...t, id: stableId(t.id) })),
    events: state.events.map((e) => ({
      ...e,
      id: stableId(e.id),
      workplaceId: ref(e.workplaceId),
      activityTypeId: ref(e.activityTypeId),
    })),
  };
}

/** Huella corta (128 bits en hexadecimal) de un texto. No es criptográfica: solo detecta cambios. */
export function fingerprint(text: string): string {
  return hash128(text).map((b) => hex(b, 2)).join("");
}
