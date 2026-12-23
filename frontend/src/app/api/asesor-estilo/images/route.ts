import { NextResponse } from "next/server";
import { verifyIdToken } from "@/lib/server/firebaseAdmin";
import {
  deleteUserPhotos,
  getCloudinaryAdmin,
} from "@/lib/asesor-estilo/photoRetention";
import { withDbUnavailable } from "@/lib/api/error-handler";

/** «Borrar mis fotos» (F3/A3): borra todas las fotos del asesor con la etiqueta del usuario. Requiere sesión. */
async function handleDELETE(req: Request) {
  const auth = req.headers.get("authorization") || "";
  const idToken = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  let uid: string | undefined;
  if (idToken) {
    try {
      uid = (await verifyIdToken(idToken)).uid;
    } catch {
      uid = undefined;
    }
  }
  if (!uid) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }
  const cld = await getCloudinaryAdmin();
  if (!cld) {
    return NextResponse.json({ found: 0, deleted: 0, failed: 0 });
  }
  const result = await deleteUserPhotos(cld, uid);
  return NextResponse.json(result, { status: result.failed ? 502 : 200 });
}

// BD no disponible (modo degradado): 503 con Retry-After, sin caché
export const DELETE = withDbUnavailable(handleDELETE);
