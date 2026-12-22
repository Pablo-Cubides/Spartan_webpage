"use client";

import { useState } from "react";
import { getTokenCookie } from "@/lib/api";

/**
 * «Borrar mis fotos» (F3/A3, fase 1). Borra las fotos que el usuario subió o generó en los asesores. Sin sesión no se
 * muestra. Aspecto mínimo: lo ajusta Diseño.
 */
export default function DeleteMyPhotosButton({
  signedIn,
}: {
  signedIn: boolean;
}) {
  const [state, setState] = useState<"idle" | "working" | "done" | "error">(
    "idle",
  );
  if (!signedIn) return null;

  async function onClick() {
    if (
      !window.confirm(
        "¿Borrar todas las fotos que has subido o generado en los asesores? No se puede deshacer.",
      )
    )
      return;
    setState("working");
    try {
      const res = await fetch("/api/asesor-estilo/images", {
        method: "DELETE",
        headers: { Authorization: `Bearer ${getTokenCookie() ?? ""}` },
      });
      setState(res.ok ? "done" : "error");
    } catch {
      setState("error");
    }
  }

  return (
    <p className="mt-6 text-center text-xs text-gray-400">
      Tus fotos se borran solas en un plazo máximo de 48 horas.{" "}
      <button
        type="button"
        onClick={onClick}
        disabled={state === "working"}
        className="underline hover:text-white disabled:opacity-50"
      >
        {state === "working" ? "Borrando…" : "Borrar mis fotos ahora"}
      </button>
      <span role="status" aria-live="polite">
        {state === "done" && " Listo: tus fotos se han borrado."}
        {state === "error" && " No se pudieron borrar. Inténtalo de nuevo."}
      </span>
    </p>
  );
}
