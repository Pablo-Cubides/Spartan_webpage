import type { BlogArticle } from "./service";

/**
 * «Guías relacionadas» al pie de cada herramienta (22-dic-2026): enlaces a artículos del blog que ya existen.
 *
 * Para sumar un artículo, añade su slug a la lista de la herramienta (el orden de la lista es el orden en pantalla).
 * El título y la categoría salen del propio artículo; si un slug no está publicado (pausado, retirado o mal escrito),
 * simplemente no se muestra: nunca queda un enlace roto.
 */
export const TOOL_GUIDES = {
  "asesor-forma-cara": [
    "barba-segun-forma-de-rostro",
    "color-cabello-hombre-segun-tono-piel",
  ],
  "asesor-estilo": [
    "ropa-oficina-hombre-casual-elegante",
    "guia-moda-masculina-colombia-estilo-elegancia-clima",
    "color-cabello-hombre-segun-tono-piel",
  ],
  "coach-triarvon": [
    "rutina-corta-ejercicios-hombres-sin-tiempo",
    "como-mejorar-la-postura-hombre",
  ],
} as const satisfies Record<string, readonly string[]>;

export type ToolGuideKey = keyof typeof TOOL_GUIDES;

export interface RelatedGuide {
  href: string;
  title: string;
}

/** Las guías de la herramienta que están publicadas, en el orden de TOOL_GUIDES. */
export function resolveToolGuides(
  tool: ToolGuideKey,
  publishedArticles: BlogArticle[],
): RelatedGuide[] {
  const bySlug = new Map(publishedArticles.map((a) => [a.slug, a]));
  const guides: RelatedGuide[] = [];
  for (const slug of TOOL_GUIDES[tool]) {
    const article = bySlug.get(slug);
    if (!article) continue;
    guides.push({
      href: `/blog/${article.category_slug}/${article.slug}`,
      title: article.title,
    });
  }
  return guides;
}
