"use client";

import { useState, useEffect } from "react";
import { readConsent, saveConsent, type ConsentValue } from "@/lib/consent";

/**
 * Aviso de cookies (F3/A1). Guarda cookie_consent = "accepted" | "rejected" (src/lib/consent.ts).
 * Aceptar carga Google Analytics en ese momento; Rechazar no carga nada. El aspecto lo rehace Diseño en F5 (U5) y el
 * texto definitivo lo da Redacción: esta lógica y la clave se mantienen.
 */
export default function CookieConsent() {
  const [showConsent, setShowConsent] = useState(false);

  useEffect(() => {
    if (!readConsent()) {
      setShowConsent(true);
    }
  }, []);

  const choose = (value: ConsentValue) => {
    saveConsent(value);
    setShowConsent(false);
  };

  if (!showConsent) return null;

  return (
    <aside
      role="region"
      aria-label="Aviso de cookies"
      className="fixed bottom-0 left-0 right-0 z-50 bg-[#141414] border-t border-gray-800 p-4 shadow-lg animate-fade-in-up"
    >
      <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="flex-1 text-center sm:text-left">
          <p className="text-gray-300 text-sm">
            Usamos cookies analíticas (Google Analytics) solo si las aceptas.
            Más información en nuestra{" "}
            <a
              href="/politica-de-privacidad"
              className="text-red-400 hover:underline font-medium"
            >
              Política de Privacidad
            </a>
            .
          </p>
        </div>
        <div className="flex-shrink-0 flex gap-3">
          <button
            type="button"
            onClick={() => choose("rejected")}
            className="border border-gray-500 hover:border-gray-300 text-gray-200 px-6 py-2 rounded-lg font-medium text-sm transition-colors duration-200"
          >
            Rechazar
          </button>
          <button
            type="button"
            onClick={() => choose("accepted")}
            className="bg-[#D32F2F] hover:bg-[#b71c1c] text-white px-6 py-2 rounded-lg font-medium text-sm transition-colors duration-200 shadow-md hover:shadow-red-900/20"
          >
            Aceptar
          </button>
        </div>
      </div>
    </aside>
  );
}
