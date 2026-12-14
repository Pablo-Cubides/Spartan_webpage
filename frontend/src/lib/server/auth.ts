import { verifyIdToken } from "./firebaseAdmin";
import { prisma } from "./prisma";
import { createHash, timingSafeEqual } from "crypto";

// SHA-256 de la clave que estuvo escrita en el codigo (repo publico) y sigue en .env.example. Si alguien la
// configura como BLOG_AGENT_API_KEY, se trata como no configurada: es publica y no protege nada.
const PUBLISHED_AGENT_KEY_SHA256 =
  "14daa6b022547db63a05a28def6ed86f22b388f516182c8a877eab0a6bc4affc";

export interface AuthenticatedUser {
  id?: number;
  uid?: string;
  name?: string | null;
  email?: string;
  role: string;
  isAgent?: boolean;
}

/**
 * Compara el token con BLOG_AGENT_API_KEY en tiempo constante. Falla cerrado: sin variable (o vacia), nunca coincide.
 */
export function isAgentKey(token: string): boolean {
  const configured = process.env.BLOG_AGENT_API_KEY?.trim();
  if (!configured || !token) return false;
  if (
    createHash("sha256").update(configured).digest("hex") ===
    PUBLISHED_AGENT_KEY_SHA256
  ) {
    console.error(
      "[auth] BLOG_AGENT_API_KEY tiene el valor publicado en el repositorio: clave de agente desactivada.",
    );
    return false;
  }
  const expected = Buffer.from(configured, "utf8");
  const received = Buffer.from(token, "utf8");
  if (expected.length !== received.length) return false;
  return timingSafeEqual(expected, received);
}

/**
 * Verifies either Firebase Admin Session or Blog Agent API Key
 */
export async function verifyAdminOrAgentKey(
  request: Request,
): Promise<AuthenticatedUser | null> {
  const authHeader = request.headers.get("authorization") || "";
  if (!authHeader.startsWith("Bearer ")) {
    return null;
  }

  const token = authHeader.split("Bearer ")[1]?.trim();
  if (!token) return null;

  // Clave del agente que publica articulos. Sin BLOG_AGENT_API_KEY configurada, esta via se rechaza siempre.
  if (isAgentKey(token)) {
    return {
      role: "admin",
      name: "Agente Autónomo Triarvon",
      isAgent: true,
    };
  }

  // Check Firebase ID Token
  try {
    const decoded = await verifyIdToken(token);
    const uid = decoded.uid;

    // El rol sale solo de la BD. Si la consulta falla, se deniega (antes, un email que contuviera «admin» bastaba).
    try {
      const user = await prisma.user.findUnique({
        where: { uid },
      });

      if (user && user.role === "admin") {
        return user;
      }
    } catch (error) {
      console.error(
        "[auth] No se pudo comprobar el rol en la BD; acceso denegado:",
        error instanceof Error ? error.message : "error desconocido",
      );
    }

    return null;
  } catch {
    return null;
  }
}

export async function verifyAdmin(
  request: Request,
): Promise<AuthenticatedUser | null> {
  return verifyAdminOrAgentKey(request);
}
