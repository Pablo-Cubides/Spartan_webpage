"use client";

import { useState, useEffect, useRef } from "react";
import { readConsent, saveConsent, type ConsentValue } from "@/lib/consent";

/**
 * Evento que vuelve a abrir el aviso para cambiar la elección (F5/U13, botón «Preferencias de cookies» del pie).
 */
export const CONSENT_OPEN_EVENT = "triarvon:cookie-consent-open";

export function openCookiePreferences(): void {
  window.dispatchEvent(new Event(CONSENT_OPEN_EVENT));
}

/**
 * Aviso de cookies (F3/A1; aspecto en F5/U5). Guarda cookie_consent = "accepted" | "rejected" con saveConsent
 * (src/lib/consent.ts): esa lógica y la clave son de Ingeniería y no cambian aquí.
 * - Compacto: una línea de texto y dos botones del mismo peso, de 44 px. z-40, por debajo de los modales (z-50).
 * - Se vuelve a abrir con openCookiePreferences(); entonces marca la elección actual y lleva el foco al aviso.
 * - Pasar de «aceptadas» a «rechazadas» recarga la página: gtag.js ya está cargado y solo deja de enviar datos si la
 *   página arranca de nuevo sin consentimiento.
 */
export default function CookieConsent() {
  const [showConsent, setShowConsent] = useState(false);
  const [current, setCurrent] = useState<ConsentValue | null>(null);
  const [reopened, setReopened] = useState(0);
  const regionRef = useRef<HTMLElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!readConsent()) {
      setShowConsent(true);
    }
    const reopen = () => {
      openerRef.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      setCurrent(readConsent());
      setShowConsent(true);
      setReopened((n) => n + 1);
    };
    window.addEventListener(CONSENT_OPEN_EVENT, reopen);
    return () => window.removeEventListener(CONSENT_OPEN_EVENT, reopen);
  }, []);

  // Al reabrirlo desde el pie, el foco pasa al aviso (después de pintarlo).
  useEffect(() => {
    if (reopened > 0) regionRef.current?.focus();
  }, [reopened]);

  const choose = (value: ConsentValue) => {
    const previous = readConsent();
    saveConsent(value);
    if (previous === "accepted" && value === "rejected") {
      window.location.reload();
      return;
    }
    setShowConsent(false);
    setCurrent(null);
    openerRef.current?.focus();
    openerRef.current = null;
  };

  if (!showConsent) return null;

  const buttonClass =
    "flex-1 sm:flex-none min-h-11 sm:min-w-32 rounded-lg border px-5 text-sm font-bold text-white transition-colors";
  const idle = "border-gray-500 bg-transparent hover:border-gray-300";
  const marked = "border-white bg-[#303030]";

  return (
    <aside
      ref={regionRef}
      tabIndex={-1}
      role="region"
      aria-label="Aviso de cookies"
      className="fixed bottom-0 left-0 right-0 z-40 bg-[#141414] border-t border-[#303030] px-4 py-3 shadow-lg animate-fade-in-up focus:outline-none"
    >
      <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 sm:gap-6">
        <p className="text-gray-300 text-[13px] leading-snug">
          Usamos cookies analíticas (Google Analytics) solo si las aceptas.{" "}
          <a
            href="/politica-de-privacidad"
            className="text-red-400 underline-offset-2 hover:underline font-medium"
          >
            Política de privacidad
          </a>
          {current && (
            <span className="block text-gray-400">
              Ahora están {current === "accepted" ? "aceptadas" : "rechazadas"}.
            </span>
          )}
        </p>
        <div className="flex gap-2 sm:flex-shrink-0">
          <button
            type="button"
            onClick={() => choose("rejected")}
            aria-pressed={current ? current === "rejected" : undefined}
            className={`${buttonClass} ${current === "rejected" ? marked : idle}`}
          >
            Rechazar
          </button>
          <button
            type="button"
            onClick={() => choose("accepted")}
            aria-pressed={current ? current === "accepted" : undefined}
            className={`${buttonClass} ${current === "accepted" ? marked : idle}`}
          >
            Aceptar
          </button>
        </div>
      </div>
    </aside>
  );
}
