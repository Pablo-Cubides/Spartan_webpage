import { getPublicBlogArticles } from "./service";
import { ARTICLE_MOVES, ARTICLE_REDIRECTS, TOOL_REDIRECTS } from "./retired";
import { AUTHORS } from "@/lib/seo/authors";

/**
 * Enlaces internos de un artículo que no llevan a una página que exista (F1/S15).
 *
 * Se usa al publicar o editar por la API: el resultado se devuelve como aviso en la respuesta, sin bloquear la
 * publicación (no se rompe el flujo del agente). Comprueba rutas, no hace peticiones HTTP.
 * - "not_found": la ruta no existe (daría 404).
 * - "redirected": existe solo como redirección (funciona, pero conviene enlazar el destino).
 * No se comprueban rutas con extensión (imágenes, /llms.txt…).
 */

export interface InternalLinkIssue {
  href: string;
  path: string;
  reason: "not_found" | "redirected";
  redirectsTo?: string;
}

const SITE_HOSTS = new Set(["triarvon.com", "www.triarvon.com"]);

/** Páginas fijas de src/app (sin las de admin). */
export const STATIC_PATHS = new Set([
  "/",
  "/blog",
  "/credits",
  "/herramientas",
  "/herramientas/asesor-estilo",
  "/herramientas/asesor-forma-cara",
  "/herramientas/coach-triarvon",
  "/links",
  "/linktree",
  "/nosotros",
  "/perfil",
  "/politica-de-privacidad",
  "/redes",
  "/terminos-y-condiciones",
]);

const CATEGORY_PATHS = [
  "entrenamiento-y-energia-fisica",
  "estilo-y-presencia",
  "mentalidad-y-disciplina",
  "productividad-y-gestion-del-tiempo",
].map((slug) => `/blog/${slug}`);

/** Redirecciones de next.config.ts que no salen de retired.ts. */
export const EXTRA_REDIRECTS: ReadonlyArray<{ from: string; to: string }> = [
  "/herramientas/couch_spartano",
  "/herramientas/coach_spartano",
  "/herramientas/coach_triarvono",
  "/herramientas/couch_triarvono",
].map((from) => ({ from, to: "/herramientas/coach-triarvon" }));

/** Devuelve las URL de enlaces Markdown `[texto](url)` y HTML `href="url"` del contenido. */
export function extractLinks(content: string): string[] {
  const links: string[] = [];
  for (const match of content.matchAll(
    /\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g,
  ))
    links.push(match[1]);
  for (const match of content.matchAll(/href\s*=\s*["']([^"']+)["']/gi))
    links.push(match[1]);
  return links;
}

/** Ruta interna normalizada, o null si el enlace es externo, un ancla o un recurso con extensión. */
export function toInternalPath(href: string): string | null {
  const trimmed = href.trim();
  if (
    !trimmed ||
    trimmed.startsWith("#") ||
    trimmed.startsWith("mailto:") ||
    trimmed.startsWith("tel:")
  )
    return null;
  let pathname: string;
  if (/^https?:\/\//i.test(trimmed)) {
    let url: URL;
    try {
      url = new URL(trimmed);
    } catch {
      return null;
    }
    if (!SITE_HOSTS.has(url.hostname.toLowerCase())) return null;
    pathname = url.pathname;
  } else if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    pathname = trimmed.split(/[?#]/)[0];
  } else {
    return null; // relativo sin barra: no se puede resolver con seguridad
  }
  try {
    pathname = decodeURI(pathname);
  } catch {
    // se deja tal cual
  }
  if (pathname.length > 1) pathname = pathname.replace(/\/+$/, "");
  if (/\.[a-z0-9]{2,5}$/i.test(pathname)) return null;
  return pathname || "/";
}

export async function findInternalLinkIssues(
  content: string,
  options: { selfPath?: string } = {},
): Promise<InternalLinkIssue[]> {
  const candidates = extractLinks(content)
    .map((href) => ({ href, path: toInternalPath(href) }))
    .filter(
      (link): link is { href: string; path: string } => link.path !== null,
    );
  if (candidates.length === 0) return [];

  const existing = new Set<string>([...STATIC_PATHS, ...CATEGORY_PATHS]);
  for (const slug of Object.keys(AUTHORS)) existing.add(`/autor/${slug}`);
  for (const article of await getPublicBlogArticles()) {
    existing.add(`/blog/${article.category_slug}/${article.slug}`);
  }
  if (options.selfPath) existing.add(options.selfPath);

  const redirects = new Map<string, string>();
  for (const entry of [
    ...ARTICLE_REDIRECTS,
    ...ARTICLE_MOVES,
    ...TOOL_REDIRECTS,
    ...EXTRA_REDIRECTS,
  ]) {
    redirects.set(entry.from, entry.to);
  }

  const issues: InternalLinkIssue[] = [];
  const seen = new Set<string>();
  for (const { href, path } of candidates) {
    if (seen.has(path) || existing.has(path)) continue;
    seen.add(path);
    const target = redirects.get(path);
    issues.push(
      target
        ? { href, path, reason: "redirected", redirectsTo: target }
        : { href, path, reason: "not_found" },
    );
  }
  return issues;
}

/**
 * Aviso para la respuesta de la API (F1/S15). No bloquea: el artículo ya está guardado. Si la comprobación falla,
 * también se dice en la respuesta en vez de romper la publicación.
 */
export async function internalLinkWarnings(
  content: string,
  selfPath: string,
): Promise<{
  internal_link_issues: InternalLinkIssue[];
  internal_link_check_failed?: true;
}> {
  try {
    return {
      internal_link_issues: await findInternalLinkIssues(content, { selfPath }),
    };
  } catch (error) {
    console.error(
      "[blog] No se pudieron comprobar los enlaces internos:",
      error,
    );
    return { internal_link_issues: [], internal_link_check_failed: true };
  }
}
