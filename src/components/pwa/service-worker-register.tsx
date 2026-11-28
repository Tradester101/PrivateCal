"use client";

import { useEffect } from "react";

/** Registra /sw.js solo en producción (en desarrollo el caché estorba al recargar en caliente). */
export default function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    // Dentro del APK (Capacitor) los avisos son nativos; el service worker no aporta nada.
    if (/\bwv\b|; wv\)/.test(navigator.userAgent)) return;
    const register = () => void navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => undefined);
    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });
  }, []);
  return null;
}
