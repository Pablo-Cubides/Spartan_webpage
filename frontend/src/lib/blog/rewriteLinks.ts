import { ARTICLE_MOVES, ARTICLE_REDIRECTS, TOOL_REDIRECTS } from "./retired";

/**
 * Enlaces internos a URL retiradas o movidas, reescritos al destino AL PINTAR el contenido (22-dic-2026).
 *
 * Varios artículos de la BD enlazan a artículos que se unieron (p. ej. rutina-matutina-hombres-productivos) y Andrés los
 * quiere congelados: no se reescriben en la BD. La página pública y llms-full.txt muestran el enlace ya apuntando al
 * destino final (sin pasar por el 308). El contenido guardado y el que devuelve la API del agente no cambian.
 */

const SITE_ORIGIN = /^https?:\/\/(?:www\.)?triarvon\.com(?=\/|$)/i;

const REDIRECTS = new Map<string, string>(
  [...ARTICLE_REDIRECTS, ...ARTICLE_MOVES, ...TOOL_REDIRECTS].map((entry) => [
    entry.from,
    entry.to,
  ]),
);

/** Destino final de una ruta (sigue la cadena si la hubiera), o null si no se redirige. */
export function finalRedirectTarget(pathname: string): string | null {
  let current = pathname;
  for (let hops = 0; hops < 10 && REDIRECTS.has(current); hops++) {
    current = REDIRECTS.get(current) as string;
  }
  return current === pathname ? null : current;
}

/** Reescribe un href interno que lleva a una URL retirada o movida; cualquier otro href queda igual. */
export function rewriteRetiredHref(href: string): string {
  const originMatch = href.match(SITE_ORIGIN);
  const origin = originMatch ? originMatch[0] : "";
  const rest = href.slice(origin.length);
  if (!rest.startsWith("/") || rest.startsWith("//")) return href;
  const cut = rest.search(/[?#]/);
  const rawPath = cut === -1 ? rest : rest.slice(0, cut);
  const suffix = cut === -1 ? "" : rest.slice(cut);
  let pathname = rawPath.length > 1 ? rawPath.replace(/\/+$/, "") : rawPath;
  try {
    pathname = decodeURI(pathname);
  } catch {
    // se deja tal cual
  }
  const target = finalRedirectTarget(pathname);
  if (!target) return href;
  // El ancla del artículo viejo no existe en el destino: se conserva solo la query.
  const query = suffix.startsWith("?") ? suffix.split("#")[0] : "";
  return `${origin}${target}${query}`;
}

/** Reescribe los enlaces Markdown `[texto](url)` y HTML `href="url"` del contenido. */
export function rewriteRetiredLinks(content: string): string {
  if (!content) return content;
  return content
    .replace(
      /(\]\(\s*<?)([^)\s>]+)(>?(?:\s+"[^"]*")?\s*\))/g,
      (_match, before: string, href: string, after: string) =>
        `${before}${rewriteRetiredHref(href)}${after}`,
    )
    .replace(
      /(href\s*=\s*["'])([^"']+)(["'])/gi,
      (_match, before: string, href: string, after: string) =>
        `${before}${rewriteRetiredHref(href)}${after}`,
    );
}
