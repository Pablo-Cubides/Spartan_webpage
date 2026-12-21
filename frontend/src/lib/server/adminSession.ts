import { prisma } from "./prisma";
import { verifySessionCookie } from "./firebaseAdmin";

export const SESSION_COOKIE_NAME = "__session";
/** 12 horas: limita el daño si se roba la cookie. Firebase acepta de 5 minutos a 14 días. */
export const SESSION_COOKIE_MAX_AGE_MS = 12 * 60 * 60 * 1000;

type SessionVerifier = (cookie: string) => Promise<{ uid: string }>;
type RoleLookup = (uid: string) => Promise<{ role: string } | null>;

const defaultRoleLookup: RoleLookup = (uid) =>
  prisma.user.findUnique({ where: { uid }, select: { role: true } });

/**
 * ¿La cookie __session es una session cookie válida (Admin SDK, no revocada) de un usuario con rol "admin" en la BD?
 * La usa el layout de /admin (F1/S7). Falla cerrado: cualquier error devuelve null.
 */
export async function getAdminUidFromSessionCookie(
  sessionCookie: string | undefined,
  deps: { verify?: SessionVerifier; lookupRole?: RoleLookup } = {},
): Promise<string | null> {
  if (!sessionCookie) return null;
  const verify = deps.verify ?? verifySessionCookie;
  const lookupRole = deps.lookupRole ?? defaultRoleLookup;
  try {
    const { uid } = await verify(sessionCookie);
    const user = await lookupRole(uid);
    return user?.role === "admin" ? uid : null;
  } catch (error) {
    console.warn(
      "[adminSession] Sesión de administrador rechazada:",
      error instanceof Error ? error.message : "error desconocido",
    );
    return null;
  }
}
