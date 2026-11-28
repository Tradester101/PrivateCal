import { create } from "zustand";

export type SyncPhase = "disabled" | "signed-out" | "syncing" | "synced" | "offline" | "error";

type SyncStatus = {
  phase: SyncPhase;
  email: string | null;
  lastSyncedAt: string | null;
  error: string | null;
  /** Hay cambios locales aún sin subir. */
  pending: boolean;
  set: (patch: Partial<Omit<SyncStatus, "set">>) => void;
};

export const useSyncStatus = create<SyncStatus>((set) => ({
  phase: "disabled",
  email: null,
  lastSyncedAt: null,
  error: null,
  pending: false,
  set: (patch) => set(patch),
}));
