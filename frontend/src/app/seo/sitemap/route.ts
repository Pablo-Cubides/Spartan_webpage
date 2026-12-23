import { buildSitemap } from "@/lib/seo/sitemap";
import {
  SEO_FEED_CACHE_CONTROL,
  SEO_FEED_DEGRADED_CACHE_CONTROL,
} from "@/lib/seo/revalidate";

// Se sirve en /sitemap.xml por un rewrite (next.config.ts). Ruta normal y no app/sitemap.ts para poder invalidarla
// con revalidatePath("/seo/sitemap") al publicar, pausar o borrar (ver lib/seo/revalidate.ts).
export const dynamic = "force-static";
// Cada 6 h como mucho (ver la página del artículo); publicar desde el panel invalida al momento.
export const revalidate = 21600;

export async function GET() {
  const { xml: body, degraded } = await buildSitemap();
  return new Response(body, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      // Build sin BD: versión con solo los artículos del código, caché corta (lib/blog/service.ts, readOrDegrade)
      "Cache-Control": degraded
        ? SEO_FEED_DEGRADED_CACHE_CONTROL
        : SEO_FEED_CACHE_CONTROL,
    },
  });
}
