import { buildLlms } from "@/lib/seo/llms";
import {
  SEO_FEED_CACHE_CONTROL,
  SEO_FEED_DEGRADED_CACHE_CONTROL,
} from "@/lib/seo/revalidate";

// Se sirve en /llms-full.txt por un rewrite (next.config.ts), con el mismo patron que el sitemap para poder invalidarla.
export const dynamic = "force-static";
// Cada 6 h como mucho (ver la página del artículo); publicar desde el panel invalida al momento.
export const revalidate = 21600;

export async function GET() {
  const { text: body, degraded } = await buildLlms({ full: true });
  return new Response(body, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      // Build sin BD: versión con solo los artículos del código, caché corta (lib/blog/service.ts, readOrDegrade)
      "Cache-Control": degraded
        ? SEO_FEED_DEGRADED_CACHE_CONTROL
        : SEO_FEED_CACHE_CONTROL,
    },
  });
}
