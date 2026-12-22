// P3b (F2): verificación de correo con Firebase (pagos-f2-diseno.md).
// El correo lo envía Firebase (plantilla en la consola: Authentication > Templates). El enlace vuelve a la página
// donde estaba el usuario con ?verificado=1; su dominio tiene que estar en los dominios autorizados de Firebase.
import { sendEmailVerification, type User } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { setTokenCookie } from "@/lib/api";

export const VERIFIED_QUERY_PARAM = "verificado";

/** Espera entre reenvíos: Firebase limita los envíos seguidos. */
export const RESEND_COOLDOWN_MS = 60_000;

function continueUrl(): string | null {
  if (typeof window === "undefined") return null;
  return `${window.location.origin}${window.location.pathname}?${VERIFIED_QUERY_PARAM}=1`;
}

/**
 * Envía el correo de verificación. Si el dominio de vuelta no está autorizado en Firebase
 * (auth/unauthorized-continue-uri), lo reenvía sin URL de vuelta: el enlace sigue verificando la cuenta.
 */
export async function sendVerificationEmail(user: User): Promise<void> {
  const url = continueUrl();
  if (!url) return sendEmailVerification(user);
  try {
    await sendEmailVerification(user, { url });
  } catch (error) {
    const code = (error as { code?: string })?.code ?? "";
    if (
      code === "auth/unauthorized-continue-uri" ||
      code === "auth/invalid-continue-uri"
    ) {
      console.warn(
        "[verify-email] continue URL not authorized in Firebase, sending without it",
      );
      await sendEmailVerification(user);
      return;
    }
    throw error;
  }
}

/**
 * «Ya lo verifiqué»: recarga el usuario y, si ya está verificado, pide un token nuevo (el viejo sigue diciendo
 * email_verified: false hasta que se renueva) y lo guarda para las llamadas a la API.
 */
export async function refreshVerifiedToken(): Promise<boolean> {
  const user = auth?.currentUser;
  if (!user) return false;
  await user.reload();
  if (!user.emailVerified) return false;
  const token = await user.getIdToken(true);
  setTokenCookie(token);
  return true;
}

/** true si la URL trae ?verificado=1 (vuelta desde el enlace del correo). Lo quita de la barra de direcciones. */
export function consumeVerifiedQueryParam(): boolean {
  if (typeof window === "undefined") return false;
  const url = new URL(window.location.href);
  if (url.searchParams.get(VERIFIED_QUERY_PARAM) !== "1") return false;
  url.searchParams.delete(VERIFIED_QUERY_PARAM);
  window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  return true;
}
