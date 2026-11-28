"use client";

import { useEffect } from "react";
import { useStore } from "./store";
import type { PaletteId } from "./types";

export const PALETTES: { id: PaletteId; name: string; light: string; dark: string; hint: string }[] = [
  { id: "proton-violet", name: "Proton Violet", light: "#6d5bd0", dark: "#a99cf5", hint: "Violeta elegante" },
  { id: "clinical-teal", name: "Clinical Teal", light: "#12807a", dark: "#52cdc4", hint: "Verde azulado sereno" },
  { id: "nordic-slate", name: "Nordic Slate", light: "#4a6485", dark: "#8fb0d9", hint: "Azul pizarra sobrio" },
  { id: "warm-sand", name: "Warm Sand", light: "#9a6236", dark: "#e0a56f", hint: "Tonos tierra cálidos" },
  { id: "midnight-indigo", name: "Midnight Indigo", light: "#3f4fc7", dark: "#8b98ff", hint: "Índigo profundo" },
];

/** Luminancia relativa para elegir texto blanco/negro sobre el acento personalizado. */
function contrastOn(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const lum = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return lum > 0.4 ? "#14121f" : "#ffffff";
}

export function applyTheme(mode: "system" | "light" | "dark", palette: PaletteId, accent: string | null) {
  const root = document.documentElement;
  const dark = mode === "dark" || (mode === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  root.dataset.theme = dark ? "dark" : "light";
  root.dataset.palette = palette;
  if (accent) {
    root.style.setProperty("--accent-primary", accent);
    root.style.setProperty("--accent-soft", `color-mix(in srgb, ${accent} 16%, var(--bg-surface))`);
    root.style.setProperty("--accent-contrast", contrastOn(accent));
  } else {
    root.style.removeProperty("--accent-primary");
    root.style.removeProperty("--accent-soft");
    root.style.removeProperty("--accent-contrast");
  }
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#16171d" : "#f6f6fa");
}

/** Aplica el tema y reacciona al cambio de modo claro/oscuro del sistema en vivo. */
export function ThemeSync() {
  const { themeMode, palette, customAccent } = useStore((s) => s.prefs);
  useEffect(() => {
    applyTheme(themeMode, palette, customAccent);
    if (themeMode !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyTheme("system", palette, customAccent);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [themeMode, palette, customAccent]);
  return null;
}

/** Script inline: fija tema/paleta antes de pintar para evitar el parpadeo. */
export const NO_FLASH_SCRIPT = `(function(){try{var s=JSON.parse(localStorage.getItem("privatecal-v2")||"{}").state||{};var p=s.prefs||{};var m=p.themeMode||"system";var d=m==="dark"||(m==="system"&&matchMedia("(prefers-color-scheme: dark)").matches);var r=document.documentElement;r.dataset.theme=d?"dark":"light";r.dataset.palette=p.palette||"proton-violet";if(p.customAccent){r.style.setProperty("--accent-primary",p.customAccent)}}catch(e){}})();`;
