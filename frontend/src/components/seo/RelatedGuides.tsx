import Link from "next/link";
import { getPublicBlogArticles } from "@/lib/blog/service";
import {
  resolveToolGuides,
  type RelatedGuide,
  type ToolGuideKey,
} from "@/lib/blog/related-guides";

/**
 * Bloque «Guías relacionadas» de una herramienta, renderizado en el servidor (los enlaces están en el HTML inicial).
 * Los artículos salen de la lista pública en caché (lib/blog/service.ts): normalmente 0 consultas a la BD.
 * Si la lista no se puede leer, no se pinta el bloque (la herramienta sigue funcionando).
 */
export default async function RelatedGuides({ tool }: { tool: ToolGuideKey }) {
  let guides: RelatedGuide[] = [];
  try {
    guides = resolveToolGuides(tool, await getPublicBlogArticles());
  } catch (error) {
    console.error(
      `[RelatedGuides] No se pudieron leer los artículos (${tool}):`,
      error,
    );
    return null;
  }
  if (guides.length === 0) return null;
  return (
    <section
      aria-labelledby="guias-relacionadas"
      className="mx-auto max-w-3xl px-4 pb-12 text-gray-300"
    >
      <h2 id="guias-relacionadas" className="text-2xl font-bold text-white">
        Guías relacionadas
      </h2>
      <ul className="mt-4 space-y-3">
        {guides.map((guide) => (
          <li key={guide.href}>
            <Link
              href={guide.href}
              className="text-lg font-semibold text-white underline decoration-red-600 underline-offset-4 hover:text-red-400"
            >
              {guide.title}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
