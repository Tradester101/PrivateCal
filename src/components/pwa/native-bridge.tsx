"use client";

import { useEffect } from "react";
import { useStore } from "@/lib/store";
import { isNativeApp, requestNativePermission, syncNativeNotifications } from "@/lib/native/local-notifications";

const DEBOUNCE_MS = 1500;

/** Dentro del APK mantiene programadas las notificaciones nativas (con su sonido) de los próximos 14 días. */
export default function NativeBridge() {
  useEffect(() => {
    if (!isNativeApp()) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;

    const run = () => {
      const { events, reminders, activityTypes, prefs } = useStore.getState();
      void syncNativeNotifications({ events, reminders, activityTypes, prefs }).catch(() => undefined);
    };
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(() => !cancelled && run(), DEBOUNCE_MS);
    };

    void requestNativePermission().then((ok) => ok && !cancelled && run()).catch(() => undefined);
    const unsubscribe = useStore.subscribe(schedule);
    const onVisible = () => document.visibilityState === "visible" && schedule();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      unsubscribe();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  return null;
}
