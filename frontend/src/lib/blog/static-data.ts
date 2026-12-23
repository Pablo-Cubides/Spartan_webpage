import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { toBlogInstant } from "@/lib/blog/fecha";
import { toStoredArticle } from "./articulo-md";

export interface StoredArticle {
  id: number;
  slug: string;
  category_slug: string;
  status: "published" | "scheduled" | "paused" | "draft";
  published_at: string;
  updated_at?: string;
  title: string;
  excerpt: string;
  cover_image?: string;
  keywords: string[];
  author: string;
  content: string;
}

export interface BlogCategory {
  id: number;
  slug: string;
  name: string;
  description: string;
  gradient: string;
  cover_image: string;
}

/**
 * Artículo del blog guardado en el código (un archivo src/content/blog/<slug>.md por artículo, ver articulo-md.ts). Desde el 23-dic-2026 el código es la
 * fuente de todo lo público del blog (Supabase corta el tráfico hasta el 18-ene-2027): los 30 artículos publicados
 * que había en el sitemap, copiados de la web pública (contenido, título, extracto, portada, fechas y keywords).
 * `id` es el de su fila en la BD; `status` decide si se ve («published» o «scheduled», con la fecha ya cumplida);
 * las fechas sin zona horaria son hora de Bogotá (ver lib/blog/fecha.ts) y aquí se pasan a ISO en UTC;
 * `updated_at` es la última modificación real (la del lastmod del sitemap de producción el 23-dic-2026).
 */
export interface BlogPost {
  id: number;
  slug: string;
  title: string;
  excerpt: string;
  content: string;
  cover_image?: string;
  published_at: string;
  updated_at?: string;
  category_slug: string;
  keywords: string[];
  status: "published" | "scheduled" | "paused" | "draft";
  author: {
    name: string;
    avatar?: string;
  };
}

export const categories: BlogCategory[] = [
  {
    id: 1,
    slug: "entrenamiento-y-energia-fisica",
    name: "Entrenamiento y Energía Física",
    description: "Rutinas, ejercicios y consejos para mantenerte en forma",
    gradient: "from-red-600 to-orange-500",
    cover_image:
      "https://res.cloudinary.com/lv3hwy1f/image/upload/v1793670778/articulos/triarvon/cat-entrenamiento-y-energia-fisica.jpg",
  },
  {
    id: 2,
    slug: "estilo-y-presencia",
    name: "Estilo y Presencia",
    description: "Moda masculina, grooming y presencia personal",
    gradient: "from-purple-600 to-pink-500",
    cover_image:
      "https://res.cloudinary.com/lv3hwy1f/image/upload/v1793670779/articulos/triarvon/cat-estilo-y-presencia.jpg",
  },
  {
    id: 3,
    slug: "mentalidad-y-disciplina",
    name: "Mentalidad y Disciplina",
    description: "Desarrollo personal, estoicismo y fortaleza mental",
    gradient: "from-blue-600 to-cyan-500",
    cover_image:
      "https://res.cloudinary.com/lv3hwy1f/image/upload/v1793670781/articulos/triarvon/cat-mentalidad-y-disciplina.jpg",
  },
  {
    id: 4,
    slug: "productividad-y-gestion-del-tiempo",
    name: "Productividad y Gestión del Tiempo",
    description: "Técnicas, herramientas y hábitos para ser más productivo",
    gradient: "from-green-600 to-teal-500",
    cover_image:
      "https://res.cloudinary.com/lv3hwy1f/image/upload/v1793670783/articulos/triarvon/cat-productividad-y-gestion-del-tiempo.jpg",
  },
];

/** Un artículo del código tal como lo usa la web (fechas sin zona = hora de Bogotá, pasadas a ISO UTC). */
export function toBlogPost(article: StoredArticle): BlogPost {
  return {
    id: article.id,
    slug: article.slug,
    title: article.title,
    excerpt: article.excerpt,
    content: article.content,
    ...(article.cover_image ? { cover_image: article.cover_image } : {}),
    published_at: toBlogInstant(article.published_at),
    ...(article.updated_at
      ? { updated_at: toBlogInstant(article.updated_at) }
      : {}),
    category_slug: article.category_slug,
    keywords: article.keywords,
    status: article.status,
    author: { name: article.author },
  };
}

/** Carpeta de los artículos. En Vercel se incluye en las funciones con outputFileTracingIncludes (next.config.ts). */
export const ARTICLES_DIR = path.join(process.cwd(), "src", "content", "blog");

/**
 * Los archivos .md de la carpeta. Lanza si no hay ninguno: así un build o una regeneración sin los archivos falla
 * (y la web sigue sirviendo la copia anterior) en vez de publicar un blog vacío.
 */
export function readArticleFiles(
  dir: string = ARTICLES_DIR,
): Array<{ file: string; raw: string }> {
  const files = readdirSync(dir)
    .filter((file) => file.endsWith(".md"))
    .sort();
  if (files.length === 0)
    throw new Error(`No hay artículos (.md) en ${dir}: no se genera el blog.`);
  return files.map((file) => ({
    file,
    raw: readFileSync(path.join(dir, file), "utf8"),
  }));
}

/**
 * Desempate entre artículos con la misma fecha: los 18 de 2025-12-14 00:00 UTC (migrados todos con esa fecha) van en el
 * orden que tenían en articulos.json, para que listados, sitemap y llms no cambien al pasar a un archivo por artículo.
 * Cualquier otro empate se resuelve por slug.
 */
const LEGACY_TIE_ORDER: ReadonlyArray<string> = [
  "rutina-corta-ejercicios-hombres-sin-tiempo",
  "mejores-suplementos-gimnasio-hombres-principiantes",
  "ropa-oficina-hombre-casual-elegante",
  "como-combinar-zapatillas-con-ropa-formal-hombre",
  "trabajo-profundo-deep-work-como-lograr-en-2-horas-lo-que-antes-hacias-en-8",
  "rutina-de-noche-para-dormir-mejor-el-protocolo-para-apagar-tu-cerebro",
  "la-soledad-masculina-por-que-necesitas-un-circulo-de-hierro-y-como-crearlo",
  "la-regla-de-los-5-segundos-para-controlar-la-ira-y-el-estres-en-el-trabajo",
  "como-usar-chatgpt-o-ia-para-hacer-tu-trabajo-aburrido-en-la-mitad-de-tiempo",
  "barba-de-3-dias-vs-barba-completa-cual-te-favorece-segun-tu-tipo-de-cara",
  "rutina-matutina-inquebrantable",
  "productivo-trabajando-desde-casa",
  "habitos-diarios-hombres-exitosos",
  "gestion-del-tiempo-como-ceo",
  "disciplina-mental-como-espartano",
  "desarrollar-resiliencia-mental",
  "como-vencer-procrastinacion-hombres",
  "color-cabello-hombre-segun-tono-piel",
];

function byDateThenLegacyOrder(a: StoredArticle, b: StoredArticle): number {
  const byDate =
    new Date(toBlogInstant(b.published_at)).getTime() -
    new Date(toBlogInstant(a.published_at)).getTime();
  if (byDate !== 0) return byDate;
  const rank = (slug: string) => {
    const index = LEGACY_TIE_ORDER.indexOf(slug);
    return index === -1 ? LEGACY_TIE_ORDER.length : index;
  };
  return rank(a.slug) - rank(b.slug) || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0);
}

/** Los artículos del código, del más reciente al más antiguo. */
export const storedArticles: StoredArticle[] = readArticleFiles()
  .map(({ file, raw }) => toStoredArticle(file.slice(0, -3), raw))
  .sort(byDateThenLegacyOrder);

export const posts: BlogPost[] = storedArticles.map(toBlogPost);

// Helper functions
export function getPostsByCategory(categorySlug: string): BlogPost[] {
  return posts.filter((post) => post.category_slug === categorySlug);
}

export function getPostBySlug(slug: string): BlogPost | undefined {
  return posts.find((post) => post.slug === slug);
}

export function getCategoryBySlug(slug: string): BlogCategory | undefined {
  return categories.find((cat) => cat.slug === slug);
}

export function getAllPosts(): BlogPost[] {
  return [...posts].sort(
    (a, b) =>
      new Date(b.published_at).getTime() - new Date(a.published_at).getTime(),
  );
}

export function getRecentPosts(limit: number = 5): BlogPost[] {
  return getAllPosts().slice(0, limit);
}
