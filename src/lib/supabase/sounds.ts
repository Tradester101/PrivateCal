import { getSupabase } from "./client";
import { MAX_SOUND_BYTES, validateSoundFile } from "../sounds";

const BUCKET = "custom-sounds";
let cache: { path: string; url: string; expires: number } | null = null;

export type SoundResult = { ok: true; path: string } | { ok: false; error: string };

/** Sube el sonido propio (≤ 1 MB, mp3/wav) a `custom-sounds/<user_id>/custom.<ext>`. */
export async function uploadCustomSound(file: File): Promise<SoundResult> {
  const invalid = validateSoundFile(file);
  if (invalid) return { ok: false, error: invalid };
  if (file.size > MAX_SOUND_BYTES) return { ok: false, error: "El archivo supera 1 MB." };
  const sb = getSupabase();
  if (!sb) return { ok: false, error: "El sonido propio requiere iniciar sesión en la nube." };
  const { data: sess } = await sb.auth.getSession();
  const uid = sess.session?.user.id;
  if (!uid) return { ok: false, error: "Inicia sesión para subir un sonido." };

  const ext = /\.wav$/i.test(file.name) || file.type.includes("wav") ? "wav" : "mp3";
  const path = `${uid}/custom.${ext}`;
  // Si antes había uno con otra extensión, se elimina para no dejar archivos huérfanos.
  await sb.storage.from(BUCKET).remove([`${uid}/custom.mp3`, `${uid}/custom.wav`]);
  const { error } = await sb.storage.from(BUCKET).upload(path, file, { upsert: true, contentType: ext === "wav" ? "audio/wav" : "audio/mpeg", cacheControl: "3600" });
  if (error) return { ok: false, error: "No se pudo subir el archivo. Inténtalo de nuevo." };
  cache = null;
  return { ok: true, path };
}

export async function removeCustomSound(path: string): Promise<void> {
  await getSupabase()?.storage.from(BUCKET).remove([path]);
  cache = null;
}

/** URL firmada (el bucket es privado) con caché en memoria. */
export async function getCustomSoundUrl(path: string | null): Promise<string | null> {
  if (!path) return null;
  if (cache && cache.path === path && cache.expires > Date.now() + 60_000) return cache.url;
  const sb = getSupabase();
  if (!sb) return null;
  const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(path, 3600);
  if (error || !data?.signedUrl) return null;
  cache = { path, url: data.signedUrl, expires: Date.now() + 3_600_000 };
  return data.signedUrl;
}
