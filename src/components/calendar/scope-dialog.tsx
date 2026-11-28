"use client";

import { useCallback, useRef, useState } from "react";
import type { Scope } from "@/lib/event-ops";
import { Sheet } from "@/components/ui/sheet";

type Request = {
  title: string;
  description?: string;
  /** Si la actividad pertenece a una serie se ofrece "solo esta" / "toda la serie". */
  recurring: boolean;
  confirmLabel?: string;
  danger?: boolean;
};

/** Diálogo de alcance promisificado: `const scope = await ask({...})`; null = cancelado. */
export function useScopeDialog() {
  const [req, setReq] = useState<Request | null>(null);
  const resolver = useRef<((s: Scope | null) => void) | null>(null);

  const ask = useCallback((r: Request) => {
    return new Promise<Scope | null>((resolve) => {
      resolver.current = resolve;
      setReq(r);
    });
  }, []);

  const finish = (value: Scope | null) => {
    resolver.current?.(value);
    resolver.current = null;
    setReq(null);
  };

  const node = (
    <Sheet
      open={!!req}
      onOpenChange={(o) => !o && finish(null)}
      title={req?.title ?? ""}
      description={req?.description}
      size="sm"
      testId="scope-dialog"
    >
      <div className="flex flex-col gap-2 pb-2 pt-2">
        {req?.recurring ? (
          <>
            <button className="btn justify-start" data-testid="scope-this" onClick={() => finish("this")}>
              Solo esta actividad
            </button>
            <button className={`btn justify-start ${req.danger ? "btn-danger" : ""}`} data-testid="scope-all" onClick={() => finish("all")}>
              Toda la serie
            </button>
          </>
        ) : (
          <button
            className={`btn ${req?.danger ? "btn-danger" : "btn-primary"}`}
            data-testid="scope-confirm"
            onClick={() => finish("all")}
          >
            {req?.confirmLabel ?? "Confirmar"}
          </button>
        )}
        <button className="btn btn-ghost" onClick={() => finish(null)}>
          Cancelar
        </button>
      </div>
    </Sheet>
  );

  return { ask, node };
}
