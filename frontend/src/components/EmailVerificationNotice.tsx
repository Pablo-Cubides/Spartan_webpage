"use client";

// P3b / D19 (F2): aviso para quien no ha verificado su correo. Lo usan el coach y los asesores cuando el servidor
// responde 403 EMAIL_NOT_VERIFIED (y, de entrada, si la cuenta no está verificada). Textos pendientes de Redacción.
import { useCallback, useEffect, useState } from "react";
import { auth } from "@/lib/firebase";
import {
  RESEND_COOLDOWN_MS,
  consumeVerifiedQueryParam,
  refreshVerifiedToken,
  sendVerificationEmail,
} from "@/lib/emailVerification";

interface EmailVerificationNoticeProps {
  /** Texto principal, p. ej. «Verifica tu correo para recibir tus 10 mensajes de bienvenida». */
  message: string;
  /** Se llama cuando la cuenta ya está verificada y el token renovado. */
  onVerified: () => void;
}

export function EmailVerificationNotice({
  message,
  onVerified,
}: EmailVerificationNoticeProps) {
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  const [lastSentAt, setLastSentAt] = useState(0);

  const check = useCallback(async () => {
    setBusy(true);
    setInfo(null);
    try {
      if (await refreshVerifiedToken()) {
        onVerified();
      } else {
        setInfo(
          "Tu correo todavía no aparece como verificado. Abre el enlace que te enviamos y vuelve a pulsar «Ya lo verifiqué».",
        );
      }
    } catch (error) {
      console.error("[verify-email] check failed:", error);
      setInfo("No hemos podido comprobarlo. Inténtalo de nuevo.");
    } finally {
      setBusy(false);
    }
  }, [onVerified]);

  // Vuelta desde el enlace del correo (?verificado=1): se comprueba sola
  useEffect(() => {
    if (consumeVerifiedQueryParam()) void check();
  }, [check]);

  const resend = async () => {
    const user = auth?.currentUser;
    if (!user) return;
    const wait = lastSentAt + RESEND_COOLDOWN_MS - Date.now();
    if (wait > 0) {
      setInfo(`Espera ${Math.ceil(wait / 1000)} s antes de pedir otro correo.`);
      return;
    }
    setBusy(true);
    setInfo(null);
    try {
      await sendVerificationEmail(user);
      setLastSentAt(Date.now());
      setInfo(
        "Te hemos enviado otro correo. Revisa también la carpeta de spam.",
      );
    } catch (error) {
      console.error("[verify-email] resend failed:", error);
      const code = (error as { code?: string })?.code ?? "";
      setInfo(
        code === "auth/too-many-requests"
          ? "Has pedido varios correos seguidos. Espera unos minutos y vuelve a intentarlo."
          : "No hemos podido enviar el correo. Inténtalo de nuevo en unos minutos.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="status"
      className="rounded-lg border border-yellow-600/60 bg-yellow-900/20 p-4 text-sm text-yellow-100"
    >
      <p className="font-semibold">{message}</p>
      <p className="mt-1 text-yellow-200/80">
        Te enviamos un enlace a tu correo al registrarte.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={check}
          disabled={busy}
          className="rounded bg-[#D32F2F] px-3 py-1.5 font-semibold text-white disabled:opacity-60"
        >
          Ya lo verifiqué
        </button>
        <button
          type="button"
          onClick={resend}
          disabled={busy}
          className="rounded border border-yellow-600/60 px-3 py-1.5 text-yellow-100 disabled:opacity-60"
        >
          Reenviar correo
        </button>
      </div>
      {info && <p className="mt-2 text-yellow-200">{info}</p>}
    </div>
  );
}
