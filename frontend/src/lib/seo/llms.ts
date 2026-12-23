import { getPublicBlogArticlesWithStatus } from "@/lib/blog/service";

const BASE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL || "https://www.triarvon.com"
).replace(/\/+$/, "");

const CATEGORIES: Array<{ slug: string; name: string; description: string }> = [
  {
    slug: "entrenamiento-y-energia-fisica",
    name: "Entrenamiento y Energía Física",
    description: "Rutinas de fuerza, suplementación, nutrición e hipertrofia.",
  },
  {
    slug: "estilo-y-presencia",
    name: "Estilo y Presencia",
    description:
      "Cuidado personal, vestimenta masculina, higiene y lenguaje corporal.",
  },
  {
    slug: "mentalidad-y-disciplina",
    name: "Mentalidad y Disciplina",
    description:
      "Estoicismo, control emocional, desarrollo de hábitos y relaciones sociales.",
  },
  {
    slug: "productividad-y-gestion-del-tiempo",
    name: "Productividad y Gestión del Tiempo",
    description:
      "Optimización del trabajo, herramientas de IA y rutinas de rendimiento.",
  },
];

const TOOLS = [
  {
    name: "Coach Triarvon",
    path: "/herramientas/coach-triarvon",
    description:
      "Asistente de inteligencia artificial personal para entrenamiento, nutrición, mentalidad y productividad masculina.",
  },
  {
    name: "Asesor de Forma de Rostro",
    path: "/herramientas/asesor-forma-cara",
    description:
      "Herramienta de IA para analizar la estructura facial y recomendar cortes de cabello, barba y accesorios.",
  },
  {
    name: "Asesor Personal de Estilo",
    path: "/herramientas/asesor-estilo",
    description:
      "Recomendaciones de vestimenta y estilo masculino según tu morfología.",
  },
];

const oneLine = (text: string | undefined, max = 200) =>
  String(text || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

/** llms.txt generado desde los articulos publicados: lo lista cada vez, asi nunca queda desactualizado. */
export async function buildLlmsTxt(
  options: { full?: boolean } = {},
): Promise<string> {
  return (await buildLlms(options)).text;
}

/** El texto y si es la versión degradada (build sin BD: solo los artículos del código). */
export async function buildLlms({
  full = false,
}: { full?: boolean } = {}): Promise<{ text: string; degraded: boolean }> {
  // llms-full.txt necesita el texto completo; llms.txt, solo el índice (listado en caché, sin contenido).
  const { articles, degraded } = await getPublicBlogArticlesWithStatus(
    undefined,
    { withContent: full },
  );
  return { text: renderLlms(articles, full), degraded };
}

function renderLlms(
  articles: Awaited<
    ReturnType<typeof getPublicBlogArticlesWithStatus>
  >["articles"],
  full: boolean,
): string {
  const lines: string[] = [
    "# Triarvon",
    "",
    "> Triarvon es un blog y plataforma en español (con foco en Colombia y Latinoamérica) de desarrollo personal masculino: fuerza y entrenamiento, estilo y presencia, mentalidad y disciplina, y productividad.",
    "",
    "## Herramientas de IA",
    ...TOOLS.map(
      (tool) =>
        `- [${tool.name}](${BASE_URL}${tool.path}): ${tool.description}`,
    ),
    "",
  ];
  for (const category of CATEGORIES) {
    lines.push(`## ${category.name}`, `${category.description}`, "");
    const inCategory = articles.filter(
      (article) => article.category_slug === category.slug,
    );
    for (const article of inCategory) {
      lines.push(
        `- [${oneLine(article.title, 120)}](${BASE_URL}/blog/${article.category_slug}/${article.slug}): ${oneLine(article.excerpt, full ? 400 : 160)}`,
      );
    }
    lines.push("");
  }
  lines.push(
    "## Información",
    `- [Sobre Nosotros](${BASE_URL}/nosotros): Misión, visión y código de Triarvon.`,
    `- [Términos y Condiciones](${BASE_URL}/terminos-y-condiciones): Términos legales de uso.`,
    `- [Política de Privacidad](${BASE_URL}/politica-de-privacidad): Tratamiento de datos personales y cookies.`,
    "",
  );
  if (!full) return lines.join("\n");

  // llms-full.txt: despues del indice, el texto completo de cada articulo publicado (markdown, sin HTML).
  const CATEGORY_NAMES = new Map(CATEGORIES.map((c) => [c.slug, c.name]));
  lines.push(
    "## Artículos completos",
    "",
    "Texto completo de cada artículo publicado, en markdown. La versión canónica es la URL indicada en cada uno.",
    "",
  );
  let size = Buffer.byteLength(lines.join("\n"), "utf8");
  let omitted = 0;
  for (const category of CATEGORIES) {
    for (const article of articles.filter(
      (a) => a.category_slug === category.slug,
    )) {
      const url = `${BASE_URL}/blog/${article.category_slug}/${article.slug}`;
      const date = new Date(article.published_at);
      const block = [
        "---",
        "",
        `### ${oneLine(article.title, 200)}`,
        "",
        `URL: ${url}`,
        `Publicado: ${Number.isNaN(date.getTime()) ? "sin fecha" : date.toISOString().slice(0, 10)}`,
        `Categoría: ${CATEGORY_NAMES.get(article.category_slug) || article.category_slug}`,
        "",
        articleBodyMarkdown(article.content),
        "",
      ].join("\n");
      const blockSize = Buffer.byteLength(block, "utf8") + 1;
      if (size + blockSize > LLMS_FULL_MAX_BYTES) {
        omitted++;
        continue;
      }
      lines.push(block);
      size += blockSize;
    }
  }
  if (omitted > 0) {
    lines.push(
      "---",
      "",
      `Se omitieron ${omitted} artículos por el límite de tamaño de este archivo; están enlazados en el índice de arriba.`,
      "",
    );
  }
  return lines.join("\n");
}

/** Limite de tamano de llms-full.txt (y de cada cuerpo) para que siga siendo un archivo razonable de leer. */
export const LLMS_FULL_MAX_BYTES = 2 * 1024 * 1024;
const ARTICLE_BODY_MAX_CHARS = 60_000;

/**
 * Cuerpo del articulo en markdown limpio: sin etiquetas ni comentarios HTML, y con los encabezados bajados tres niveles
 * para que queden dentro de la seccion "### Titulo" del articulo.
 */
export function articleBodyMarkdown(content: string | undefined): string {
  const text = String(content || "")
    .replace(/\r\n?/g, "\n")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h[1-6]|li|ul|ol|blockquote|section|article)>/gi, "\n\n")
    // Solo etiquetas HTML (<p>, </div>, <img ...>); los enlaces automaticos <https://...> se conservan.
    .replace(/<\/?[a-zA-Z][a-zA-Z0-9-]*(\s[^>\n]*)?\/?>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(
      /^(#{1,6})(\s)/gm,
      (_match, hashes: string, space: string) =>
        `${"#".repeat(Math.min(6, hashes.length + 3))}${space}`,
    )
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return text.length > ARTICLE_BODY_MAX_CHARS
    ? `${text.slice(0, ARTICLE_BODY_MAX_CHARS)}\n\n[…artículo recortado; texto completo en la URL]`
    : text;
}
