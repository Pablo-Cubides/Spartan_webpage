import { buildLlmsTxt } from "@/lib/seo/llms";
import { SEO_FEED_CACHE_CONTROL } from "@/lib/seo/revalidate";

// Se sirve en /llms-full.txt por un rewrite (next.config.ts), con el mismo patron que el sitemap para poder invalidarla.
export const dynamic = "force-static";
export const revalidate = 3600;

export async function GET() {
  return new Response(await buildLlmsTxt({ full: true }), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": SEO_FEED_CACHE_CONTROL,
    },
  });
}
