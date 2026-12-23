/**
 * Validador de los artículos del código (src/content/blog/*.md). Corre en la CI (tests/blog/validar-articulos.test.ts)
 * y a mano con `npm run blog:validate`. Si falla, el artículo no entra. Reglas (opción A, 23-dic-2026):
 * - cabecera con los campos obligatorios y ninguno desconocido; el slug es el nombre del archivo (minúsculas, números
 *   y guiones), único, y su URL no es una retirada o movida que redirige a otro sitio (lib/blog/retired.ts);
 * - una de las 4 categorías; estado «published» o «scheduled»;
 * - fecha con zona horaria («…Z», «…-05:00») o sin ella, que es hora de Bogotá (solo la fecha = 08:00 de Bogotá);
 * - portada https de Cloudinary o la portada por defecto; toda imagen del texto con alt;
 * - ningún enlace interno que dé 404 o pase por una redirección, ni a un artículo que todavía no ha salido y saldrá
 *   después que el que enlaza.
 */
import {
  ARTICLE_FIELDS,
  REQUIRED_FIELDS,
  parseArticleFile,
  splitKeywords,
} from "./articulo-md";
import { blogTime } from "./fecha";
import {
  EXTRA_REDIRECTS,
  STATIC_PATHS,
  extractLinks,
  toInternalPath,
} from "./internalLinks";
import { ARTICLE_MOVES, ARTICLE_REDIRECTS, TOOL_REDIRECTS } from "./retired";
import { DEFAULT_BLOG_COVER } from "./service";
import { AUTHORS } from "@/lib/seo/authors";

export const VALID_CATEGORIES = [
  "entrenamiento-y-energia-fisica",
  "estilo-y-presencia",
  "mentalidad-y-disciplina",
  "productividad-y-gestion-del-tiempo",
] as const;
export const VALID_STATUSES = ["published", "scheduled"] as const;

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const CLOUDINARY_COVER =
  /^https:\/\/res\.cloudinary\.com\/[^/\s]+\/image\/upload\/\S+$/;
/** Fecha sola, fecha y hora sin zona (hora de Bogotá) o con zona (Z u offset). */
const BLOG_DATE =
  /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?)?$/;

export interface ArticleSource {
  /** Nombre del archivo, p. ej. «mi-articulo.md». */
  file: string;
  raw: string;
}

export interface ArticleError {
  file: string;
  message: string;
}

function validDate(value: string): boolean {
  if (!BLOG_DATE.test(value)) return false;
  const time = blogTime(value);
  if (Number.isNaN(time)) return false;
  // Rechaza fechas que JavaScript «corrige» (2027-02-30 → 2-mar)
  const [year, month, day] = value.slice(0, 10).split("-").map(Number);
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

export function validateArticles(
  sources: ArticleSource[],
  now: number = Date.now(),
): ArticleError[] {
  const errors: ArticleError[] = [];
  const push = (file: string, message: string) =>
    errors.push({ file, message });

  const redirects = new Map<string, string>();
  for (const entry of [
    ...ARTICLE_REDIRECTS,
    ...ARTICLE_MOVES,
    ...TOOL_REDIRECTS,
    ...EXTRA_REDIRECTS,
  ])
    redirects.set(entry.from, entry.to);

  // Primera pasada: forma de cada archivo; guarda la URL y la fecha de los válidos para comprobar enlaces
  const parsed: Array<{
    file: string;
    slug: string;
    content: string;
    time: number;
  }> = [];
  const articlePaths = new Map<string, number>(); // /blog/cat/slug → instante en que sale
  const seenSlugs = new Map<string, string>();
  const seenIds = new Map<string, string>();

  for (const { file, raw } of sources) {
    if (!file.endsWith(".md")) {
      push(file, "Solo puede haber archivos .md en src/content/blog/.");
      continue;
    }
    const slug = file.slice(0, -3);
    if (!SLUG.test(slug))
      push(
        file,
        "El nombre del archivo es el slug: solo minúsculas sin tildes, números y guiones (p. ej. «mi-articulo.md»).",
      );
    const lower = slug.toLowerCase();
    if (seenSlugs.has(lower))
      push(file, `El slug está repetido (también en ${seenSlugs.get(lower)}).`);
    seenSlugs.set(lower, file);

    const { fields, content, problems } = parseArticleFile(raw);
    for (const problem of problems) push(file, problem);
    for (const key of Object.keys(fields)) {
      if (!(ARTICLE_FIELDS as readonly string[]).includes(key))
        push(
          file,
          `Campo desconocido «${key}». Los válidos son: ${ARTICLE_FIELDS.join(", ")}.`,
        );
    }
    for (const key of REQUIRED_FIELDS) {
      if (!fields[key]) push(file, `Falta el campo obligatorio «${key}».`);
    }
    if (fields.id !== undefined) {
      if (!/^[1-9]\d*$/.test(fields.id))
        push(file, "«id» tiene que ser un número entero (o no ponerlo).");
      else if (seenIds.has(fields.id))
        push(file, `«id» repetido (también en ${seenIds.get(fields.id)}).`);
      else seenIds.set(fields.id, file);
    }
    const category = fields.category_slug ?? "";
    const ownPath = `/blog/${category}/${slug}`;
    if (fields.category_slug && redirects.has(ownPath))
      push(
        file,
        `El slug choca con una URL retirada: ${ownPath} redirige a ${redirects.get(ownPath)}. Usa otro slug.`,
      );
    if (
      fields.category_slug &&
      !(VALID_CATEGORIES as readonly string[]).includes(category)
    )
      push(
        file,
        `Categoría «${category}» no válida. Tiene que ser una de: ${VALID_CATEGORIES.join(", ")}.`,
      );
    if (
      fields.status &&
      !(VALID_STATUSES as readonly string[]).includes(fields.status)
    )
      push(
        file,
        `Estado «${fields.status}» no válido: «published» o «scheduled».`,
      );
    for (const key of ["published_at", "updated_at"] as const) {
      const value = fields[key];
      if (value && !validDate(value))
        push(
          file,
          `«${key}: ${value}» no es una fecha válida. Escribe solo la fecha, p. ej. 2027-01-11 (sale a las 08:00 de Bogotá).`,
        );
    }
    if (
      fields.cover_image &&
      fields.cover_image !== DEFAULT_BLOG_COVER &&
      !CLOUDINARY_COVER.test(fields.cover_image)
    )
      push(
        file,
        `La portada tiene que ser una URL https de Cloudinary (https://res.cloudinary.com/…/image/upload/…) o la portada por defecto (${DEFAULT_BLOG_COVER}).`,
      );
    if (fields.keywords && splitKeywords(fields.keywords).length === 0)
      push(
        file,
        "«keywords»: separa las palabras clave con comas (o quita el campo).",
      );
    if (!content.trim())
      push(file, "El artículo no tiene texto debajo de la cabecera.");
    for (const match of content.matchAll(/!\[([^\]]*)\]\(([^)]*)\)/g)) {
      if (!match[1].trim())
        push(
          file,
          `Imagen sin texto alternativo: «${match[0].slice(0, 80)}». Escribe qué muestra entre los corchetes.`,
        );
    }

    const time = fields.published_at ? blogTime(fields.published_at) : NaN;
    parsed.push({ file, slug, content, time });
    if (fields.category_slug)
      articlePaths.set(`/blog/${category}/${slug}`, time);
  }

  // Segunda pasada: enlaces internos
  const fixedPaths = new Set<string>([
    ...STATIC_PATHS,
    ...VALID_CATEGORIES.map((slug) => `/blog/${slug}`),
    ...Object.keys(AUTHORS).map((slug) => `/autor/${slug}`),
  ]);
  for (const { file, content, time } of parsed) {
    const reported = new Set<string>();
    for (const href of extractLinks(
      content.replace(/!\[[^\]]*\]\([^)]*\)/g, ""),
    )) {
      const path = toInternalPath(href);
      if (!path || reported.has(path) || fixedPaths.has(path)) continue;
      const targetTime = articlePaths.get(path);
      if (targetTime !== undefined) {
        // Problema solo si el enlazado aún no ha salido y saldrá después que este (hasta entonces, 404)
        if (!(targetTime > time && targetTime > now)) continue;
        reported.add(path);
        push(
          file,
          `Enlace a ${path}, que sale después que este artículo: hasta entonces daría 404.`,
        );
        continue;
      }
      reported.add(path);
      const target = redirects.get(path);
      push(
        file,
        target
          ? `Enlace a ${path}, que redirige: enlaza directo a ${target}.`
          : `Enlace interno a ${path}, que no existe (daría 404).`,
      );
    }
  }
  return errors;
}
