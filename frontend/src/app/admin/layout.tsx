import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  SESSION_COOKIE_NAME,
  getAdminUidFromSessionCookie,
} from "@/lib/server/adminSession";

// Se evalúa en cada petición: depende de la cookie de sesión.
export const dynamic = "force-dynamic";

/**
 * Puerta de servidor de /admin (F1/S7): session cookie válida y rol "admin" en la BD. El middleware solo comprueba
 * que haya cookie (en Edge no se puede usar el Admin SDK). Las API de /api/admin vuelven a comprobar el rol en cada
 * llamada (verifyAdmin / verifyBlogAgent).
 */
export default async function AdminRootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const cookieStore = await cookies();
  const adminUid = await getAdminUidFromSessionCookie(
    cookieStore.get(SESSION_COOKIE_NAME)?.value,
  );
  if (!adminUid) {
    redirect("/?auth=required");
  }
  return <>{children}</>;
}
