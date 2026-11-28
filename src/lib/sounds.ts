/** Sonidos de recordatorio. Los 5 integrados viven en /public/sounds (los mismos que se copian a Android). */
export type BuiltInSound = { key: string; label: string; file: string };

export const BUILT_IN_SOUNDS: BuiltInSound[] = [
  { key: "minimal", label: "Minimal", file: "/sounds/minimal.wav" },
  { key: "campana", label: "Campana", file: "/sounds/campana.wav" },
  { key: "marimba", label: "Marimba", file: "/sounds/marimba.wav" },
  { key: "pulso", label: "Pulso", file: "/sounds/pulso.wav" },
  { key: "brisa", label: "Brisa", file: "/sounds/brisa.wav" },
];

export const CUSTOM_SOUND_KEY = "custom";
export const MAX_SOUND_BYTES = 1024 * 1024;
export const ALLOWED_SOUND_TYPES = ["audio/mpeg", "audio/mp3", "audio/wav", "audio/x-wav", "audio/wave"];

export const isBuiltIn = (key: string | null | undefined): key is string => BUILT_IN_SOUNDS.some((s) => s.key === key);

/**
 * Qué sonido suena: el del recordatorio → el del tipo de actividad → el global.
 * Las claves desconocidas (p. ej. "custom" sin archivo) caen al integrado "minimal".
 */
export function resolveSoundKey(opts: { reminder?: string | null; type?: string | null; global: string; hasCustom: boolean }): string {
  for (const k of [opts.reminder, opts.type, opts.global]) {
    if (!k) continue;
    if (isBuiltIn(k) || (k === CUSTOM_SOUND_KEY && opts.hasCustom)) return k;
  }
  return "minimal";
}

export function validateSoundFile(file: { size: number; type: string; name: string }): string | null {
  if (file.size > MAX_SOUND_BYTES) return "El archivo supera 1 MB. Elige uno más corto.";
  const okType = ALLOWED_SOUND_TYPES.includes(file.type) || /\.(mp3|wav)$/i.test(file.name);
  if (!okType) return "Formato no admitido. Usa MP3 o WAV.";
  return null;
}

let current: HTMLAudioElement | null = null;

/** Reproduce un sonido (integrado o una URL propia). Devuelve false si el navegador lo bloquea. */
export async function playSound(key: string, customUrl?: string | null): Promise<boolean> {
  if (typeof Audio === "undefined") return false;
  const src = key === CUSTOM_SOUND_KEY && customUrl ? customUrl : (BUILT_IN_SOUNDS.find((s) => s.key === key) ?? BUILT_IN_SOUNDS[0]).file;
  try {
    current?.pause();
    current = new Audio(src);
    await current.play();
    return true;
  } catch {
    return false; // autoplay bloqueado hasta que el usuario interactúe
  }
}
