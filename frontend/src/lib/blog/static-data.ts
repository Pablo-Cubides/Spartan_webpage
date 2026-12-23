import articles from "@/content/blog/articulos.json";
import { toBlogInstant } from "@/lib/blog/fecha";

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
 * Artículo del blog guardado en el código (src/content/blog/articulos.json). Desde el 23-dic-2026 el código es la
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

/** Un artículo de articulos.json tal como lo usa la web (fechas sin zona = hora de Bogotá, pasadas a ISO UTC). */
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

export const posts: BlogPost[] = (articles as StoredArticle[]).map(toBlogPost);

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
