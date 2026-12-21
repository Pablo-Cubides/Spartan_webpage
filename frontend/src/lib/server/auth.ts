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

function bearerToken(request: Request): string | null {
  const authHeader = request.headers.get("authorization") || "";
  if (!authHeader.startsWith("Bearer ")) return null;
  const token = authHeader.slice("Bearer ".length).trim();
  return token || null;
}

/**
 * Administrador humano: idToken de Firebase valido y rol "admin" en la BD. La clave del agente NO sirve aqui.
 * Usar en todo lo que no sea el blog: usuarios, roles, compras, ajustes, comentarios, newsletter.
 */
export async function verifyAdmin(
  request: Request,
): Promise<AuthenticatedUser | null> {
  const token = bearerToken(request);
  if (!token) return null;

  try {
    const decoded = await verifyIdToken(token);
    // El rol sale solo de la BD. Si la consulta falla, se deniega (antes, un email que contuviera «admin» bastaba).
    try {
      const user = await prisma.user.findUnique({
        where: { uid: decoded.uid },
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

/**
 * Rutas del blog (api/admin/blog/**): la clave del agente que publica articulos (BLOG_AGENT_API_KEY) o un
 * administrador humano. El agente obtiene el rol "blog-agent", nunca "admin".
 */
export async function verifyBlogAgent(
  request: Request,
): Promise<AuthenticatedUser | null> {
  const token = bearerToken(request);
  if (!token) return null;

  // Sin BLOG_AGENT_API_KEY configurada, esta via se rechaza siempre.
  if (isAgentKey(token)) {
    return {
      role: "blog-agent",
      name: "Agente Autónomo Triarvon",
      isAgent: true,
    };
  }

  return verifyAdmin(request);
}
