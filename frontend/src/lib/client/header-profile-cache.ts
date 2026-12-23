/**
 * Caché en el navegador del perfil que pinta la cabecera (nombre, alias y rol), para no pedir /api/users/profile
 * (verificación de Firebase + consulta a la BD) en cada carga de página. Dura lo que la pestaña (sessionStorage),
 * va por uid y caduca a los 10 minutos; se borra al cerrar sesión y al editar el perfil.
 */
export interface HeaderProfile {
  role?: string;
  alias?: string;
  name?: string;
}

export const HEADER_PROFILE_TTL_MS = 10 * 60 * 1000;
const KEY_PREFIX = "triarvon:header-profile:";

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

export function readCachedHeaderProfile(
  uid: string,
  now: number = Date.now(),
): HeaderProfile | null {
  const store = storage();
  if (!store) return null;
  try {
    const raw = store.getItem(KEY_PREFIX + uid);
    if (!raw) return null;
    const entry = JSON.parse(raw) as { at?: number; profile?: HeaderProfile };
    if (
      typeof entry.at !== "number" ||
      now - entry.at > HEADER_PROFILE_TTL_MS ||
      now < entry.at
    )
      return null;
    return entry.profile ?? null;
  } catch {
    return null;
  }
}

export function writeCachedHeaderProfile(
  uid: string,
  profile: HeaderProfile,
  now: number = Date.now(),
): void {
  const store = storage();
  if (!store) return;
  // Solo lo que pinta la cabecera: nada de email, créditos ni otros datos del perfil
  const { role, alias, name } = profile;
  try {
    store.setItem(
      KEY_PREFIX + uid,
      JSON.stringify({ at: now, profile: { role, alias, name } }),
    );
  } catch {
    // sessionStorage lleno o bloqueado: sin caché, como antes
  }
}

export function clearCachedHeaderProfiles(): void {
  const store = storage();
  if (!store) return;
  try {
    for (let i = store.length - 1; i >= 0; i--) {
      const key = store.key(i);
      if (key?.startsWith(KEY_PREFIX)) store.removeItem(key);
    }
  } catch {
    // nada que borrar
  }
}
