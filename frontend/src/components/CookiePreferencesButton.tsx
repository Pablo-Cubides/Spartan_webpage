"use client";

import { openCookiePreferences } from "@/components/CookieConsent";

/** Botón del pie para cambiar la elección de cookies (F5/U13). Es un botón, no un enlace: no navega. */
export default function CookiePreferencesButton({
  className,
}: {
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={openCookiePreferences}
      className={className}
    >
      Preferencias de cookies
    </button>
  );
}
