import { revalidatePath, revalidateTag } from "next/cache";
import { BLOG_CACHE_TAG } from "@/lib/blog/cache-tag";

/**
 * Rutas que sirven /sitemap.xml, /llms.txt y /llms-full.txt. Son el DESTINO de los rewrites de next.config.ts:
 * revalidatePath debe recibir la ruta real del handler, no la URL publica con extension (en AquatechIA,
 * revalidatePath("/sitemap.xml") no invalidaba la copia de Vercel; sobre el destino del rewrite si).
 */
export const SEO_FEED_PATHS = [
  "/seo/sitemap",
  "/seo/llms",
  "/seo/llms-full",
] as const;

/** Cabeceras comunes de sitemap y llms: 1 h en CDN y hasta 1 dia sirviendo la copia anterior mientras se regenera. */
export const SEO_FEED_CACHE_CONTROL =
  "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400";

/** Versión degradada (build sin BD, solo los artículos del código): caché de 60 s, para que vuelva sola la completa. */
export const SEO_FEED_DEGRADED_CACHE_CONTROL =
  "public, max-age=60, s-maxage=60";

interface ArticleLocation {
  category_slug?: string | null;
  slug?: string | null;
}

/**
 * Invalida todo lo publico que lista un articulo: portada, indice del blog, su categoria, su pagina, el sitemap y los llms.
 * Pasar la ubicacion antigua y la nueva cuando un articulo cambia de slug o de categoria.
 * No lanza: un fallo de revalidacion no debe tumbar la publicacion (la copia caduca sola en 1 h).
 */
export function revalidateBlogSurfaces(
  ...articles: Array<ArticleLocation | null | undefined>
): void {
  const paths = new Set<string>(["/", "/blog", ...SEO_FEED_PATHS]);
  for (const article of articles) {
    if (!article?.category_slug) continue;
    paths.add(`/blog/${article.category_slug}`);
    if (article.slug)
      paths.add(`/blog/${article.category_slug}/${article.slug}`);
  }
  // Primero la caché de datos (listado y artículos por slug): si no, las páginas se regenerarían con datos viejos.
  try {
    revalidateTag(BLOG_CACHE_TAG);
  } catch (error) {
    console.error(
      `[revalidateBlogSurfaces] No se pudo invalidar la etiqueta ${BLOG_CACHE_TAG}:`,
      error,
    );
  }
  for (const path of paths) {
    try {
      revalidatePath(path);
    } catch (error) {
      console.error(
        `[revalidateBlogSurfaces] No se pudo revalidar ${path}:`,
        error,
      );
    }
  }
}
