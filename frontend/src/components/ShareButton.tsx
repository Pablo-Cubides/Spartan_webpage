"use client";
import React, { useEffect, useRef, useState } from "react";

type ShareNavigator = Navigator & {
  share?: (data: { title?: string; url?: string }) => Promise<void>;
};

/** Copia con la API del portapapeles y, si el navegador la niega, con execCommand. */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Permiso denegado (p. ej. dentro de un iframe): se prueba el método antiguo.
  }
  const previous =
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
  const input = document.createElement("input");
  input.value = text;
  input.setAttribute("readonly", "");
  input.style.position = "fixed";
  input.style.opacity = "0";
  document.body.appendChild(input);
  input.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  document.body.removeChild(input);
  previous?.focus(); // select() movió el foco al campo oculto
  return ok;
}

/**
 * Botón «Compartir» (F5/U2). Usa la hoja de compartir del sistema si existe; si no, copia el enlace.
 * El resultado se anuncia en una región role="status" que siempre está en el DOM, para que el lector de pantalla
 * lo lea al cambiar.
 */
export default function ShareButton({
  title,
  url,
  className,
  children,
}: {
  title?: string;
  url?: string;
  className?: string;
  children?: React.ReactNode;
}) {
  const [msg, setMsg] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const show = (text: string) => {
    setMsg(text);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setMsg(""), 3000);
  };

  const handleShare = async () => {
    const shareData = {
      title: title || document.title,
      url: url || window.location.href,
    };
    const nav = navigator as ShareNavigator;
    try {
      if (nav.share) {
        await nav.share(shareData);
        return; // El sistema ya confirma; no repetimos el aviso.
      }
      if (await copyText(shareData.url)) {
        show("Enlace copiado");
      } else {
        show("No se pudo copiar. Copia el enlace de la barra de direcciones.");
      }
    } catch (err) {
      // Cerrar la hoja de compartir sin elegir nada no es un error.
      if (err instanceof DOMException && err.name === "AbortError") return;
      show("No se pudo compartir. Copia el enlace de la barra de direcciones.");
    }
  };

  return (
    <div className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={handleShare}
        className={
          className ??
          "min-h-11 rounded-md bg-[#C62828] px-3 py-2 text-sm text-white"
        }
      >
        {children ?? "Compartir"}
      </button>
      <span role="status" className="text-sm text-[#D1D5DB]">
        {msg}
      </span>
    </div>
  );
}
