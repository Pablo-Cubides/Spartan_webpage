import { buildSitemapXml } from "@/lib/seo/sitemap";
import { SEO_FEED_CACHE_CONTROL } from "@/lib/seo/revalidate";

// Se sirve en /sitemap.xml por un rewrite (next.config.ts). Ruta normal y no app/sitemap.ts para poder invalidarla
// con revalidatePath("/seo/sitemap") al publicar, pausar o borrar (ver lib/seo/revalidate.ts).
export const dynamic = "force-static";
export const revalidate = 3600;

export async function GET() {
  return new Response(await buildSitemapXml(), {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": SEO_FEED_CACHE_CONTROL,
    },
  });
}
