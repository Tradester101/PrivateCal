// Copia los 5 sonidos integrados de public/sounds a res/raw de Android (nombres en minúscula, solo [a-z0-9_]).
import { copyFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";

const src = "public/sounds";
const dst = "android/app/src/main/res/raw";
if (!existsSync("android")) {
  console.error("No existe la carpeta android/. Ejecuta primero: npx cap add android");
  process.exit(1);
}
mkdirSync(dst, { recursive: true });
let n = 0;
for (const f of readdirSync(src)) {
  if (!f.toLowerCase().endsWith(".wav")) continue;
  const name = f.toLowerCase();
  if (!/^[a-z0-9_]+\.wav$/.test(name)) throw new Error(`Nombre no válido para Android res/raw: ${f}`);
  copyFileSync(join(src, f), join(dst, name));
  n++;
}
console.log(`✔ ${n} sonidos copiados a ${dst}`);
