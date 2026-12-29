import { revalidatePath, revalidateTag } from "next/cache";
import { BLOG_CACHE_TAG } from "@/lib/blog/cache-tag";
import { blogTime } from "@/lib/blog/fecha";
import { isLiveArticle } from "@/lib/blog/service";
import { posts, type BlogPost } from "@/lib/blog/static-data";
import { AUTHOR_SLUG } from "@/lib/seo/authors";
import { SEO_FEED_PATHS } from "@/lib/seo/revalidate";

/**
 * Cron diario de publicación (vercel.json, «5 13 * * *»: 13:05 UTC, 5 min después de las 08:00 de Bogotá, la hora de un artículo con solo la fecha; en Vercel Hobby, en cualquier minuto entre 13:00 y 13:59 UTC).
 *
 * Con `revalidate` de 6 h, una página solo se regenera cuando alguien la visita, y esa primera visita aún recibe la
 * copia vieja: con poco tráfico, un artículo programado podía tardar horas en salir en /blog, su categoría, la portada,
 * el sitemap y llms. El cron revalida esas páginas en cuanto el artículo pasa a ser público.
 *
 * Solo hace algo si algún artículo pasó a ser público en las últimas 26 h (Vercel Hobby lanza el cron en cualquier
 * minuto de la hora y no reintenta: 26 h cubren un día de retraso entre dos ejecuciones). Si no hay ninguno, no
 * revalida nada y no gasta CPU en regenerar. Repetirlo no hace daño (Vercel puede lanzarlo dos veces).
 *
 * No adelanta nada: la regla «fecha <= ahora» se aplica en cada render, así que aunque el cron falle el artículo sale
 * igual en la regeneración por visitas (6 h de revalidate; con pocas visitas, más).
 */
export const PUBLISH_WINDOW_MS = 26 * 60 * 60 * 1000;

/** Artículos que pasaron a ser públicos en (now − 26 h, now]. */
export function justPublished(
  articles: ReadonlyArray<BlogPost>,
  now: number,
): BlogPost[] {
  return articles.filter((article) => {
    if (!isLiveArticle(article, now)) return false;
    const time = blogTime(article.published_at);
    return time > now - PUBLISH_WINDOW_MS && time <= now;
  });
}

/**
 * Rutas que hay que regenerar: la del artículo, su categoría, /blog, la portada, la página de su autor, y el sitemap y
 * los llms (por la ruta real del handler, no por /sitemap.xml: ver lib/seo/revalidate.ts).
 * /api/blog no está: es dinámica y sin caché (no-store), cada petición ya lee los artículos del momento.
 */
export function pathsToRevalidate(articles: ReadonlyArray<BlogPost>): string[] {
  if (articles.length === 0) return [];
  const paths = new Set<string>(["/", "/blog", ...SEO_FEED_PATHS]);
  for (const article of articles) {
    paths.add(`/blog/${article.category_slug}`);
    paths.add(`/blog/${article.category_slug}/${article.slug}`);
    paths.add(`/autor/${AUTHOR_SLUG(article.author.name)}`);
  }
  return [...paths];
}

export interface PublishCronResult {
  published: string[];
  revalidated: string[];
}

export function runPublishCron(
  now: number = Date.now(),
  revalidate: { path: (path: string) => void; tag: (tag: string) => void } = {
    path: (path) => revalidatePath(path),
    tag: (tag) => revalidateTag(tag),
  },
): PublishCronResult {
  const articles = justPublished(posts, now);
  const paths = pathsToRevalidate(articles);
  if (paths.length > 0) {
    // Primero la caché de datos, para que las páginas no se regeneren con la lista vieja
    revalidate.tag(BLOG_CACHE_TAG);
    for (const path of paths) revalidate.path(path);
  }
  return {
    published: articles.map(
      (article) => `/blog/${article.category_slug}/${article.slug}`,
    ),
    revalidated: paths,
  };
}
