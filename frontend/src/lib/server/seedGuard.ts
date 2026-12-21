/**
 * Guarda del seed destructivo (F1/S12). prisma/seed.ts borra TODOS los BlogPost antes de reimportar, y Prisma carga
 * .env.local con override, así que puede apuntar a producción sin que quien lo lanza lo note.
 *
 * Solo se permite si:
 *   - no es producción (NODE_ENV) ni Vercel, y
 *   - SEED_CONFIRM_DELETE_BLOG_POSTS es exactamente el host de DATABASE_URL (confirmación escrita a mano).
 * Devuelve el host confirmado o lanza un error que explica qué falta.
 */
export function assertDestructiveSeedAllowed(
  env: Record<string, string | undefined>,
): string {
  if (env.NODE_ENV === "production" || env.VERCEL) {
    throw new Error(
      "Seed destructivo bloqueado: entorno de producción o Vercel.",
    );
  }
  let host: string;
  try {
    host = new URL(env.DATABASE_URL ?? "").hostname;
  } catch {
    throw new Error(
      "Seed destructivo bloqueado: DATABASE_URL no es una URL válida.",
    );
  }
  if (!host) {
    throw new Error("Seed destructivo bloqueado: DATABASE_URL sin host.");
  }
  if (env.SEED_CONFIRM_DELETE_BLOG_POSTS !== host) {
    throw new Error(
      `Seed destructivo bloqueado: borra todos los BlogPost de la BD en «${host}». ` +
        `Para confirmarlo, define SEED_CONFIRM_DELETE_BLOG_POSTS=${host}.`,
    );
  }
  return host;
}
