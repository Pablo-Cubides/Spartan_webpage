"use client";

import React, { useState } from "react";

type Status = "idle" | "sending" | "sent" | "already" | "limited" | "error";

const MESSAGES: Record<Exclude<Status, "idle" | "sending">, string> = {
  sent: "Listo, ya estás suscrito.",
  already: "Ese correo ya estaba suscrito.",
  limited: "Demasiados intentos. Prueba de nuevo en unos minutos.",
  error: "Ocurrió un error. Por favor, intenta de nuevo.",
};

/**
 * Formulario del boletín. Envía a /api/newsletter.
 * - variant "default": portada. "compact": pie de página (F5/U1), en columna y con los estilos del pie.
 * - El resultado se anuncia en una región role="status" que siempre está en el DOM.
 */
export default function NewsletterForm({
  variant = "default",
}: {
  variant?: "default" | "compact";
}) {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<Status>("idle");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email) return;
    setStatus("sending");
    try {
      const res = await fetch("/api/newsletter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });

      if (res.status === 429) {
        setStatus("limited");
        return;
      }
      if (!res.ok) throw new Error("Network error");

      const data = (await res.json().catch(() => ({}))) as {
        already?: boolean;
      };
      setStatus(data.already ? "already" : "sent");
      setEmail("");
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
    } catch (_) {
      setStatus("error");
    }
  };

  const message =
    status === "idle" || status === "sending" ? "" : MESSAGES[status];
  const isError = status === "error" || status === "limited";
  const compact = variant === "compact";

  return (
    <form
      onSubmit={handleSubmit}
      className={
        compact
          ? "flex flex-col gap-2"
          : "flex flex-col md:flex-row md:flex-wrap gap-4 max-w-lg mx-auto"
      }
    >
      <input
        type="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder={compact ? "Tu correo" : "Tu correo electrónico"}
        aria-label={
          compact ? "Correo electrónico para boletín" : "Tu correo electrónico"
        }
        autoComplete="email"
        className={
          compact
            ? "min-h-11 rounded-lg bg-[#1a1a1a] border border-gray-600 px-3 py-2 text-sm text-white placeholder-gray-300 focus:outline-none focus:border-red-500"
            : "flex-1 bg-black/50 border border-gray-700 text-white px-5 py-3 rounded-sm focus:outline-none focus:border-[#C62828] transition-colors placeholder-gray-500"
        }
        required
      />
      <button
        type="submit"
        disabled={status === "sending" || !email}
        className={
          compact
            ? "min-h-11 rounded-lg bg-[#C62828] px-3 py-2 font-bold text-white text-sm hover:bg-[#a21d1d] transition disabled:opacity-60"
            : "bg-[#C62828] hover:bg-[#a21d1d] text-white font-display font-bold px-8 py-3 rounded-sm uppercase tracking-wide disabled:opacity-60"
        }
      >
        {status === "sending"
          ? "Enviando..."
          : status === "sent" && !compact
            ? "¡Gracias!"
            : "Suscribirse"}
      </button>
      <p
        role="status"
        className={`text-sm ${message ? "" : "sr-only"} ${
          isError ? "text-red-400" : compact ? "text-gray-200" : "text-gray-300"
        } ${compact ? "" : "md:basis-full"}`}
      >
        {message}
      </p>
    </form>
  );
}
