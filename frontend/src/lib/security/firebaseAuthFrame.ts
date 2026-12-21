/**
 * Origen del authDomain de Firebase para la directiva frame-src de la CSP.
 *
 * signInWithPopup necesita el iframe `https://<authDomain>/__/auth/iframe` en la página para recibir el resultado del
 * popup. Si la CSP no lo permite, el popup se cierra sin devolver nada y Firebase da auth/popup-closed-by-user (en
 * producción hasta el 21-dic-2026). Se lee de la misma variable que usa src/lib/firebase.ts; si falta o no es un
 * nombre de host válido, se usa el del proyecto actual.
 */
export const DEFAULT_FIREBASE_AUTH_DOMAIN = "spartan-abf01.firebaseapp.com";

const HOSTNAME =
  /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

export function firebaseAuthFrameOrigin(
  env: Record<string, string | undefined> = process.env,
): string {
  const raw = env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN?.trim()
    .replace(/^https:\/\//i, "")
    .replace(/\/+$/, "");
  const host =
    raw && HOSTNAME.test(raw)
      ? raw.toLowerCase()
      : DEFAULT_FIREBASE_AUTH_DOMAIN;
  return `https://${host}`;
}
