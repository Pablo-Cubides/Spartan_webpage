import Link from "next/link";

/**
 * Llamada a la herramienta al final de cada artículo (F5/U7). Sustituye al recuadro «¿Te gustó este artículo?».
 * Elige la herramienta por la categoría y, en Estilo, por el slug (barba, rostro, cabello → asesor de rostro).
 * Los botones usan el mismo texto que la portada aprobada (U6). Textos provisionales de Diseño hasta que Redacción dé los definitivos. Sin precio ni «gratis».
 */

type Tool = {
  href: string;
  name: string;
  cta: string;
  heading: string;
  body: string;
};

const FACE: Tool = {
  href: "/herramientas/asesor-forma-cara",
  name: "Asesor de forma de rostro",
  cta: "Probar el asesor de rostro",
  heading: "¿Qué barba y qué corte te favorecen a ti?",
  body: "Sube una foto y el asesor analiza la forma de tu rostro para proponerte cortes y estilos de barba.",
};

const STYLE: Tool = {
  href: "/herramientas/asesor-estilo",
  name: "Asesor de estilo",
  cta: "Probar el asesor de estilo",
  heading: "¿Qué te queda bien a ti?",
  body: "Recibe recomendaciones de estilo según tus preferencias y tu tipo de cuerpo.",
};

const COACH: Tool = {
  href: "/herramientas/couch_triarvono",
  name: "Coach Triarvon",
  cta: "Hablar con el coach",
  heading: "Convierte esto en un plan para tu semana",
  body: "Habla con el coach de IA de Triarvon sobre cuerpo, mentalidad, estilo o productividad.",
};

const FACE_SLUG = /barba|rostro|cara|cabello|pelo|corte/;

export function pickTool(category: string, slug: string): Tool {
  if (category === "estilo-y-presencia") {
    return FACE_SLUG.test(slug) ? FACE : STYLE;
  }
  return COACH;
}

export default function ToolCta({
  category,
  slug,
  categoryName,
}: {
  category: string;
  slug: string;
  categoryName: string;
}) {
  const tool = pickTool(category, slug);
  return (
    <div className="bg-linear-to-r from-red-900/30 to-transparent p-6 rounded-xl border border-red-500/20">
      <p className="text-white font-bold text-lg mb-2">{tool.heading}</p>
      <p className="text-gray-300 mb-4">{tool.body}</p>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <Link
          href={tool.href}
          className="inline-flex min-h-11 items-center gap-2 bg-[#C62828] hover:bg-[#a21d1d] text-white px-5 py-2.5 rounded-lg font-semibold transition-colors"
        >
          {tool.cta}
        </Link>
        <Link
          href={`/blog/${category}`}
          className="inline-flex min-h-11 items-center text-gray-300 underline underline-offset-4 hover:text-white"
        >
          Ver más en {categoryName}
        </Link>
      </div>
    </div>
  );
}
