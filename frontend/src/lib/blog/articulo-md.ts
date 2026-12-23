/**
 * Formato de los artículos del blog en el código: un archivo `src/content/blog/<slug>.md` por artículo (opción A,
 * aprobada por Andrés el 23-dic-2026). Arriba, entre dos líneas `---`, una cabecera con un campo por línea
 * (`campo: valor`, sin comillas ni varias líneas); debajo, el texto en markdown tal cual.
 *
 * El slug es el nombre del archivo. La guía para quien escribe está en coordinacion/guia-articulos-socio.md y las
 * reglas que se comprueban en la CI, en lib/blog/validar-articulos.ts.
 */
import type { StoredArticle } from "./static-data";

/** Campos de la cabecera, en el orden en que se escriben. */
export const ARTICLE_FIELDS = [
  "id",
  "title",
  "category_slug",
  "status",
  "published_at",
  "updated_at",
  "excerpt",
  "cover_image",
  "keywords",
  "author",
] as const;
export type ArticleField = (typeof ARTICLE_FIELDS)[number];

export const REQUIRED_FIELDS: ReadonlyArray<ArticleField> = [
  "title",
  "category_slug",
  "status",
  "published_at",
  "excerpt",
  "cover_image",
  "author",
];

export interface ParsedArticleFile {
  /** Campos de la cabecera tal como vienen (texto, sin espacios a los lados). */
  fields: Partial<Record<string, string>>;
  content: string;
  /** Problemas de forma (sin cabecera, línea que no es `campo: valor`, campo repetido…). */
  problems: string[];
}

const FENCE = "---";

/** Separa cabecera y texto. Acepta finales de línea de Windows (se pasan a \n). No lanza. */
export function parseArticleFile(raw: string): ParsedArticleFile {
  const text = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const problems: string[] = [];
  const fields: Partial<Record<string, string>> = {};
  if (!text.startsWith(`${FENCE}\n`)) {
    return {
      fields,
      content: text,
      problems: [
        "El archivo tiene que empezar con una línea «---» (la cabecera).",
      ],
    };
  }
  const end = text.indexOf(`\n${FENCE}\n`, FENCE.length);
  if (end === -1) {
    return {
      fields,
      content: "",
      problems: ["Falta la línea «---» que cierra la cabecera."],
    };
  }
  const header = text.slice(FENCE.length + 1, end);
  const content = text.slice(end + FENCE.length + 2);
  header.split("\n").forEach((line, index) => {
    if (line.trim() === "") return;
    const match = line.match(/^([a-z_]+):(.*)$/);
    if (!match) {
      problems.push(
        `Cabecera, línea ${index + 2}: tiene que ser «campo: valor» («${line.slice(0, 60)}»).`,
      );
      return;
    }
    const [, key, value] = match;
    if (key in fields) problems.push(`El campo «${key}» está repetido.`);
    fields[key] = value.trim();
  });
  return { fields, content, problems };
}

/**
 * Lista de palabras clave, separadas por comas. Solo se quita un espacio tras cada coma: así una palabra clave que
 * empezaba por espacio en articulos.json («…Seguridad, » + « Dominar…») sale igual y la página no cambia.
 */
export function splitKeywords(value: string): string[] {
  return value.split(/,\s?/).filter((keyword) => keyword.trim() !== "");
}

/** Id estable para un artículo nuevo sin `id` (no choca con los de la BD, que van por debajo de 100.000). */
export function idFromSlug(slug: string): number {
  let hash = 0;
  for (const char of slug) hash = (hash * 31 + char.codePointAt(0)!) >>> 0;
  return 100_000 + (hash % 900_000);
}

/** El artículo que usa la web, a partir del archivo. Supone un archivo válido (lo garantiza la CI). */
export function toStoredArticle(slug: string, raw: string): StoredArticle {
  const { fields, content } = parseArticleFile(raw);
  const article: StoredArticle = {
    id: fields.id ? Number(fields.id) : idFromSlug(slug),
    slug,
    category_slug: fields.category_slug ?? "",
    status: (fields.status ?? "draft") as StoredArticle["status"],
    published_at: fields.published_at ?? "",
    title: fields.title ?? "",
    excerpt: fields.excerpt ?? "",
    keywords: splitKeywords(fields.keywords ?? ""),
    author: fields.author ?? "",
    content,
  };
  if (fields.cover_image) article.cover_image = fields.cover_image;
  if (fields.updated_at) article.updated_at = fields.updated_at;
  return article;
}

/** El archivo de un artículo (lo inverso de toStoredArticle). */
export function serializeArticle(article: StoredArticle): string {
  const values: Record<ArticleField, string | undefined> = {
    id: String(article.id),
    title: article.title,
    category_slug: article.category_slug,
    status: article.status,
    published_at: article.published_at,
    updated_at: article.updated_at,
    excerpt: article.excerpt,
    cover_image: article.cover_image,
    keywords: article.keywords.join(", "),
    author: article.author,
  };
  const header = ARTICLE_FIELDS.filter((field) => values[field] !== undefined)
    .map((field) => `${field}: ${values[field]}`)
    .join("\n");
  return `${FENCE}\n${header}\n${FENCE}\n${article.content}`;
}
