import fs from "fs";
import path from "path";
import { unstable_cache } from "next/cache";
import {
  posts as staticPosts,
  categories as staticCategories,
} from "./static-data";
import { prisma } from "../server/prisma";
import { isRetiredSlug } from "./retired";
import { rewriteRetiredLinks } from "./rewriteLinks";
import { BLOG_CACHE_TAG } from "./cache-tag";
import { isBuildPhase } from "../server/db-availability";

export interface BlogArticle {
  id: number | string;
  slug: string;
  title: string;
  content: string;
  excerpt?: string;
  cover_image?: string;
  category_slug: string;
  category_name?: string;
  keywords: string[];
  author: {
    name: string;
    avatar?: string;
  };
  published_at: string;
  created_at: string;
  /** Última modificación de la fila de la BD (los artículos del código no la tienen). */
  updated_at?: string;
  status: "published" | "scheduled" | "paused" | "draft";
  source: "agent" | "manual" | "static";
  reading_time: string;
}

export interface BlogMetrics {
  total: number;
  published: number;
  scheduled: number;
  paused: number;
  byAgent: number;
}

interface PrismaBlogPostDelegate {
  findMany: (
    args?: Record<string, unknown>,
  ) => Promise<Record<string, unknown>[]>;
  findUnique: (
    args: Record<string, unknown>,
  ) => Promise<Record<string, unknown> | null>;
  create: (args: { data: Record<string, unknown> }) => Promise<{ id: number }>;
  update: (args: {
    where: { id: number };
    data: Record<string, unknown>;
  }) => Promise<Record<string, unknown>>;
  delete: (args: { where: { id: number } }) => Promise<unknown>;
  upsert: (args: {
    where: { slug: string };
    create: Record<string, unknown>;
    update: Record<string, unknown>;
  }) => Promise<Record<string, unknown>>;
}

interface PrismaWithBlog {
  blogPost: PrismaBlogPostDelegate;
}

const prismaBlog = prisma as unknown as PrismaWithBlog;

/**
 * Egress de la BD (21-dic-2026): antes cada listado leía TODA la tabla BlogPost con el contenido completo, sin caché,
 * y un artículo hacía 3 lecturas así por render (también en cada build de Vercel y de cada Preview).
 * - Los listados públicos piden solo estos campos (sin `content` ni el email del autor).
 * - Un artículo se lee por slug (una fila).
 * - Los dos se guardan con `unstable_cache` y la etiqueta BLOG_CACHE_TAG; publicar, editar, pausar o borrar la invalida
 *   (lib/seo/revalidate.ts → revalidateTag). REVALIDATE_SECONDS es solo la red de seguridad.
 */
export { BLOG_CACHE_TAG };
const REVALIDATE_SECONDS = 3600;

const SUMMARY_SELECT = {
  id: true,
  slug: true,
  title: true,
  excerpt: true,
  cover_image: true,
  category_slug: true,
  keywords: true,
  author_name: true,
  status: true,
  source: true,
  reading_time: true,
  is_published: true,
  published_at: true,
  created_at: true,
  updated_at: true,
  author: { select: { name: true } },
} as const;

const FULL_SELECT = { ...SUMMARY_SELECT, content: true } as const;

/**
 * unstable_cache solo funciona dentro de Next (render, ruta o build). Fuera (scripts, tests sin caché) lanza
 * «incrementalCache missing»: entonces se llama a la función sin caché, como antes.
 */
function withBlogCache<A extends unknown[], R>(
  fn: (...args: A) => Promise<R>,
  key: string,
  revalidate: number = REVALIDATE_SECONDS,
): (...args: A) => Promise<R> {
  const cached = unstable_cache(fn, [key], {
    tags: [BLOG_CACHE_TAG],
    revalidate,
  });
  return async (...args: A) => {
    try {
      return await cached(...args);
    } catch (error) {
      if (
        error instanceof Error &&
        /incrementalCache missing/.test(error.message)
      ) {
        return fn(...args);
      }
      throw error;
    }
  };
}

/**
 * Portada de un artículo creado sin portada. La de antes (/images/blog/blog_default_cover.png) no existe: daba 404
 * (22-dic-2026, como-proyectar-seguridad-al-hablar). Las filas que ya la tienen guardada se leen con esta.
 */
export const DEFAULT_BLOG_COVER = "/og/triarvon-default.jpg";
const LEGACY_MISSING_COVER = "/images/blog/blog_default_cover.png";

/**
 * En producción (Vercel) una lectura de la BD que falla se propaga: la página responde 5xx y Next no la guarda en
 * caché (ni unstable_cache ni el ISR guardan un error). Antes se seguía con el JSON local, que en Vercel no existe:
 * un artículo de la BD daba 404 y ese 404 quedaba en caché; la lista del panel quedaba en caché solo con los del código.
 * Sin DATABASE_URL (el build de CI y de qa:prepush, que no tienen BD) se sigue sin BD, como antes.
 */
function shouldPropagateDbError(): boolean {
  const production =
    process.env.NODE_ENV === "production" || Boolean(process.env.VERCEL);
  return production && Boolean(process.env.DATABASE_URL);
}

/**
 * Modo degradado sin BD (23-dic-2026; Supabase corta el tráfico hasta el 18-ene-2027).
 *
 * - Durante `next build`, si la BD no responde, lo público se construye con los artículos del código (static-data):
 *   el build pasa y el blog, el sitemap y llms no dan 5xx. Lo degradado NO se guarda en la caché de datos (el error
 *   sale de unstable_cache y se recoge fuera) y baja el revalidate de la página a DEGRADED_REVALIDATE_SECONDS, así que
 *   en cuanto vuelva la BD la siguiente regeneración trae la versión completa.
 * - En ejecución (regeneración ISR o petición), el error se propaga, como desde #44: Next sigue sirviendo la copia
 *   buena que ya tenía y no la pisa; si no tenía copia (un artículo que solo está en la BD), responde 500 sin caché.
 */
export const DEGRADED_REVALIDATE_SECONDS = 60;

/** Artículos del código, en una entrada de caché de 60 s: leerla baja el revalidate de la página que la usa. */
const getDegradedStaticArticles = withBlogCache(
  async () => sortByPublishedDesc(getStaticArticles()),
  "blog-degraded-static-v1",
  DEGRADED_REVALIDATE_SECONDS,
);

async function readOrDegrade<T>(
  where: string,
  load: () => Promise<T>,
  degraded: () => Promise<T>,
): Promise<{ value: T; degraded: boolean }> {
  try {
    return { value: await load(), degraded: false };
  } catch (error) {
    // En el build no hay copia buena que conservar: sin la versión del código, el build fallaría
    if (!isBuildPhase()) throw error;
    console.warn(
      `[BlogService:${where}] BD no disponible durante el build: se usan los artículos del código (revalidate ${DEGRADED_REVALIDATE_SECONDS} s).`,
      error instanceof Error ? error.message : error,
    );
    return { value: await degraded(), degraded: true };
  }
}

function sortByPublishedDesc(articles: BlogArticle[]): BlogArticle[] {
  return [...articles].sort((a, b) => {
    const timeA = new Date(a.published_at || a.created_at).getTime();
    const timeB = new Date(b.published_at || b.created_at).getTime();
    return timeB - timeA;
  });
}

const LOCAL_STORAGE_PATH = path.join(
  process.cwd(),
  "src/data/agent-articles.json",
);

// Helper to normalize category slugs (supports shortcuts like "cuerpo", "estilo", "mentalidad", "productividad")
export function normalizeCategorySlug(cat?: string): string {
  if (!cat) return "entrenamiento-y-energia-fisica";
  const lower = cat.toLowerCase().trim();

  if (
    lower.includes("cuerpo") ||
    lower.includes("entrenamiento") ||
    lower.includes("ejercicio") ||
    lower.includes("fitness")
  ) {
    return "entrenamiento-y-energia-fisica";
  }
  if (
    lower.includes("estilo") ||
    lower.includes("presencia") ||
    lower.includes("ropa") ||
    lower.includes("moda") ||
    lower.includes("barba")
  ) {
    return "estilo-y-presencia";
  }
  if (
    lower.includes("mentalidad") ||
    lower.includes("disciplina") ||
    lower.includes("estoicismo") ||
    lower.includes("habito")
  ) {
    return "mentalidad-y-disciplina";
  }
  if (
    lower.includes("productividad") ||
    lower.includes("tiempo") ||
    lower.includes("deep work") ||
    lower.includes("ia") ||
    lower.includes("chatgpt")
  ) {
    return "productividad-y-gestion-del-tiempo";
  }

  const matched = staticCategories.find((c) => c.slug === lower);
  return matched ? matched.slug : "entrenamiento-y-energia-fisica";
}

export function getCategoryEpicName(categorySlug: string): string {
  const cat = staticCategories.find((c) => c.slug === categorySlug);
  return cat ? cat.name : "Cuerpo Triarvon";
}

export function calculateReadingTime(content: string): string {
  const words = content.trim().split(/\s+/).length;
  const minutes = Math.max(1, Math.ceil(words / 200));
  return `${minutes} min`;
}

export function generateSlug(title: string): string {
  return title
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)+/g, "");
}

export function extractExcerpt(
  content: string,
  maxLength: number = 180,
): string {
  const clean = content
    .replace(/#{1,6}\s+.+/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_`]/g, "")
    .replace(/\n+/g, " ")
    .trim();
  if (clean.length <= maxLength) return clean;
  return clean.slice(0, maxLength).trim() + "...";
}

// Read from JSON fallback safely
function readLocalArticles(): BlogArticle[] {
  try {
    if (fs.existsSync(LOCAL_STORAGE_PATH)) {
      const data = fs.readFileSync(LOCAL_STORAGE_PATH, "utf-8");
      return JSON.parse(data || "[]");
    }
  } catch (err) {
    console.warn("Could not read local agent-articles.json:", err);
  }
  return [];
}

// Write to JSON fallback safely
function writeLocalArticles(articles: BlogArticle[]): void {
  try {
    const dir = path.dirname(LOCAL_STORAGE_PATH);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(
      LOCAL_STORAGE_PATH,
      JSON.stringify(articles, null, 2),
      "utf-8",
    );
  } catch (err) {
    console.error("Failed to write to local agent-articles.json:", err);
  }
}

/**
 * Guarda en la BD el estado de un artículo estático (static-data.ts) para que se respete en producción.
 *
 * Antes, pausar o borrar un estático solo escribía un "override" en src/data/agent-articles.json: ese archivo
 * no persiste en Vercel y además solo se lee si la BD falla, así que la API respondía bien pero el estático
 * seguía publicado. Ahora se crea (o actualiza) una fila de BlogPost con el mismo slug y source "static";
 * getAllUnifiedArticles ya hace que la fila de la BD sustituya al estático, de modo que un estado
 * paused/draft lo oculta en la página, los listados, el sitemap y llms.
 */
async function persistStaticOverride(
  base: BlogArticle,
  updates: Partial<BlogArticle>,
): Promise<BlogArticle> {
  const merged: BlogArticle = { ...base, ...updates, slug: base.slug };
  const status = merged.status;
  const isPublished = status === "published" || status === "scheduled";
  const category = normalizeCategorySlug(merged.category_slug);
  const fields = {
    title: merged.title,
    content: merged.content,
    excerpt: merged.excerpt ?? null,
    cover_image: merged.cover_image ?? null,
    category_slug: category,
    keywords: merged.keywords || [],
    author_name: merged.author?.name || "Andrés Guerrero",
    status,
    is_published: isPublished,
    reading_time:
      updates.content !== undefined || !merged.reading_time
        ? calculateReadingTime(merged.content)
        : merged.reading_time,
    published_at: new Date(merged.published_at),
  };
  const row = await prismaBlog.blogPost.upsert({
    where: { slug: base.slug },
    create: { slug: base.slug, source: "static", ...fields },
    update: fields,
  });
  return {
    ...merged,
    id: row.id as number | string,
    category_slug: category,
    category_name: getCategoryEpicName(category),
  };
}

/**
 * Base para guardar un estático en la BD: si ya tiene fila (un cambio anterior por la API), esa fila; si no, el artículo
 * del código. Antes se partía SIEMPRE del código, así que un segundo PATCH por «static-N» devolvía 200 pero borraba los
 * cambios del primero (comprobado en local el 22-dic-2026).
 */
async function staticOverrideBase(
  foundStatic: BlogArticle,
): Promise<BlogArticle> {
  const existing = await prismaBlog.blogPost.findUnique({
    where: { slug: foundStatic.slug },
    select: FULL_SELECT,
  });
  return existing ? dbRowToArticle(existing) : foundStatic;
}

/** «static-N» (id del artículo en static-data.ts) → su slug; null si no es un id de estático. */
export function staticSlugForId(id: string): string | null {
  if (!/^static-\d+$/.test(id)) return null;
  return getStaticArticles().find((s) => s.id === id)?.slug ?? null;
}

/**
 * Busca un artículo de la lista del panel por id, slug o «static-N». Cuando un estático ya tiene fila en la BD, la lista
 * lo trae con el id numérico de la fila; «static-N» sigue llevando a él.
 */
export function findAdminArticle(
  articles: BlogArticle[],
  id: string,
): BlogArticle | undefined {
  const staticSlug = staticSlugForId(id);
  return articles.find(
    (a) => String(a.id) === id || a.slug === id || a.slug === staticSlug,
  );
}

// Transform static posts to unified BlogArticle format
function getStaticArticles(): BlogArticle[] {
  return staticPosts.map((post) => ({
    id: `static-${post.id}`,
    slug: post.slug,
    title: post.title,
    content: post.content,
    excerpt: post.excerpt,
    cover_image: post.cover_image,
    category_slug: post.category_slug,
    category_name: getCategoryEpicName(post.category_slug),
    keywords: post.keywords || [],
    author: {
      name: post.author?.name || "Triarvon",
      avatar: post.author?.avatar,
    },
    published_at: post.published_at,
    created_at: post.published_at,
    status: "published",
    source: "static",
    reading_time: calculateReadingTime(post.content),
  }));
}

/**
 * Fetch dynamic articles either from PostgreSQL (Prisma) or fallback to JSON
 */
function dbRowToArticle(p: Record<string, unknown>): BlogArticle {
  const publishedAtStr =
    typeof p.published_at === "string" || p.published_at instanceof Date
      ? new Date(p.published_at as string | Date)
      : null;
  const isScheduled = Boolean(publishedAtStr && publishedAtStr > new Date());
  const derivedStatus = p.status
    ? (p.status as BlogArticle["status"])
    : !p.is_published
      ? "paused"
      : isScheduled
        ? "scheduled"
        : "published";

  const categorySlug =
    (p.category_slug as string) || "entrenamiento-y-energia-fisica";
  const authorObj = p.author as { name?: string } | undefined;
  const authorName =
    (p.author_name as string) || authorObj?.name || "Andrés Guerrero";
  const contentStr = (p.content as string) || "";
  const createdAtStr = p.created_at
    ? new Date(p.created_at as string | Date).toISOString()
    : new Date().toISOString();

  return {
    id: p.id as number | string,
    slug: (p.slug as string) || "",
    title: (p.title as string) || "",
    content: contentStr,
    excerpt: (p.excerpt as string) || extractExcerpt(contentStr),
    cover_image:
      p.cover_image === LEGACY_MISSING_COVER
        ? DEFAULT_BLOG_COVER
        : (p.cover_image as string | undefined),
    category_slug: categorySlug,
    category_name: getCategoryEpicName(categorySlug),
    keywords: Array.isArray(p.keywords) ? (p.keywords as string[]) : [],
    author: {
      name: authorName,
    },
    published_at: publishedAtStr ? publishedAtStr.toISOString() : createdAtStr,
    created_at: createdAtStr,
    ...(p.updated_at
      ? { updated_at: new Date(p.updated_at as string | Date).toISOString() }
      : {}),
    status: derivedStatus,
    source: (p.source as string as BlogArticle["source"]) || "agent",
    reading_time:
      (p.reading_time as string) || calculateReadingTime(contentStr),
  };
}

async function getDynamicArticles({
  withContent = true,
}: { withContent?: boolean } = {}): Promise<BlogArticle[]> {
  try {
    const dbPosts = await prismaBlog.blogPost.findMany({
      orderBy: { created_at: "desc" },
      select: withContent ? FULL_SELECT : SUMMARY_SELECT,
    });

    if (Array.isArray(dbPosts)) {
      if (!withContent) {
        // Sin contenido no se pueden calcular el extracto ni el tiempo de lectura: solo para las filas que no los
        // tengan guardados, se pide su contenido (normalmente ninguna).
        const missing = dbPosts
          .filter((p) => !p.excerpt || !p.reading_time)
          .map((p) => p.id);
        if (missing.length > 0) {
          const extra = await prismaBlog.blogPost.findMany({
            where: { id: { in: missing } },
            select: { id: true, content: true },
          });
          const byId = new Map(extra.map((e) => [e.id, e.content]));
          for (const p of dbPosts)
            if (byId.has(p.id)) p.content = byId.get(p.id);
        }
      }
      return dbPosts.map(dbRowToArticle);
    }
  } catch (error: unknown) {
    console.error(
      "[BlogService:getDynamicArticles] Error al consultar artículos en PostgreSQL (Prisma):",
      error,
    );
    if (shouldPropagateDbError()) throw error;
    // Solo en desarrollo: JSON local si la BD no está
  }

  return readLocalArticles();
}

/**
 * Get ALL articles combined (Static + Dynamic) for Admin Dashboard
 */
export async function getAllUnifiedArticles({
  withContent = true,
}: { withContent?: boolean } = {}): Promise<BlogArticle[]> {
  const [staticList, dynamicList] = await Promise.all([
    Promise.resolve(getStaticArticles()),
    getDynamicArticles({ withContent }),
  ]);

  // Combine and deduplicate by slug (dynamic overrides static if modified)
  const map = new Map<string, BlogArticle>();

  // Add static first
  for (const item of staticList) {
    map.set(item.slug, item);
  }

  // Add/override with dynamic
  for (const item of dynamicList) {
    map.set(item.slug, item);
  }

  // Sort: most recently published or created first
  return sortByPublishedDesc(Array.from(map.values()));
}

/**
 * Get PUBLIC articles (only status === 'published' and date <= NOW)
 */
/** Listado público en caché: sin `content` en los artículos de la BD (los estáticos lo traen de memoria, sin BD). */
const getCachedPublicSummaries = withBlogCache(
  () => getAllUnifiedArticles({ withContent: false }),
  "blog-public-summaries-v2",
);

/** Artículo de la BD por slug, en caché: una fila con su contenido, o null si no está en la BD. */
const getCachedDbArticleBySlug = withBlogCache(
  async (slug: string): Promise<BlogArticle | null> => {
    const row = await prismaBlog.blogPost.findUnique({
      where: { slug },
      select: FULL_SELECT,
    });
    return row ? dbRowToArticle(row) : null;
  },
  "blog-article-by-slug-v2",
);

/**
 * Lista COMPLETA (con contenido, todos los estados) para el panel y la API del agente, en caché con la misma etiqueta
 * BLOG_CACHE_TAG: N llamadas = 0 consultas hasta la siguiente escritura (POST/PATCH/DELETE llaman a
 * revalidateBlogSurfaces → revalidateTag). Nada de lo guardado depende de quién llama: la autenticación la hace cada
 * ruta ANTES de llamar aquí. Ojo: la caché de datos de Vercel no guarda entradas de más de 2 MB.
 */
export const getAdminArticles = withBlogCache(
  () => getAllUnifiedArticles({ withContent: true }),
  "blog-admin-all-v2",
);

/**
 * Artículos públicos. Sin opciones, los de la BD llegan SIN `content` (los listados no lo usan).
 * `withContent: true` solo para llms-full.txt (lee todo, sin caché; su ruta ya se revalida cada hora).
 */
export async function getPublicBlogArticles(
  categorySlug?: string,
  options: { withContent?: boolean } = {},
): Promise<BlogArticle[]> {
  return (await getPublicBlogArticlesWithStatus(categorySlug, options))
    .articles;
}

/** Como getPublicBlogArticles, y dice si la lista es la degradada (solo los del código, por no haber BD en el build). */
export async function getPublicBlogArticlesWithStatus(
  categorySlug?: string,
  { withContent = false }: { withContent?: boolean } = {},
): Promise<{ articles: BlogArticle[]; degraded: boolean }> {
  const { value: all, degraded } = await readOrDegrade(
    "getPublicBlogArticles",
    () =>
      withContent
        ? getAllUnifiedArticles({ withContent: true })
        : getCachedPublicSummaries(),
    () => getDegradedStaticArticles(),
  );
  const now = new Date().getTime();

  const visible = all.filter((article) => {
    // Copias retiradas (redirigen con 301 a la version que se conserva)
    if (isRetiredSlug(article.slug)) return false;

    // Status must be published
    if (article.status !== "published") return false;

    // Published date must be past or present
    const pubTime = new Date(article.published_at).getTime();
    if (pubTime > now) return false;

    // Optional category filter
    if (categorySlug && article.category_slug !== categorySlug) return false;

    return true;
  });
  // llms-full.txt: los enlaces a URL retiradas salen ya apuntando al destino (ver rewriteLinks.ts)
  const articles = withContent
    ? visible.map((article) => ({
        ...article,
        content: rewriteRetiredLinks(article.content),
      }))
    : visible;
  return { articles, degraded };
}

/**
 * Get a single public article by slug
 */
export async function getPublicBlogArticleBySlug(
  slug: string,
  categorySlug?: string,
): Promise<BlogArticle | null> {
  let found: BlogArticle | null | undefined;
  try {
    found = await getCachedDbArticleBySlug(slug);
  } catch (error: unknown) {
    console.error(
      "[BlogService:getPublicBlogArticleBySlug] Error al consultar el artículo en PostgreSQL (Prisma):",
      error,
    );
    if (isBuildPhase()) {
      // Build sin BD: el artículo del código (si lo hay), con revalidate corto (ver readOrDegrade)
      await getDegradedStaticArticles();
      found = undefined;
    } else {
      // En ejecución: sin la BD no se sabe si hay una fila que sustituye al estático (p. ej. pausada). 5xx: Next
      // conserva la copia buena que tuviera; nunca un 404 ni el estático en su lugar
      if (shouldPropagateDbError()) throw error;
      found = readLocalArticles().find((p) => p.slug === slug);
    }
  }
  // La fila de la BD sustituye al estático con el mismo slug; si no hay fila, el estático.
  if (!found) found = getStaticArticles().find((p) => p.slug === slug);

  if (!found) return null;
  if (isRetiredSlug(found.slug)) return null;
  if (found.status !== "published") return null;

  const now = new Date().getTime();
  if (new Date(found.published_at).getTime() > now) return null;

  if (categorySlug && found.category_slug !== categorySlug) return null;

  // Enlaces a URL retiradas, reescritos al destino al pintar (la BD no cambia; ver rewriteLinks.ts)
  return { ...found, content: rewriteRetiredLinks(found.content) };
}

/**
 * Métricas del panel, calculadas sobre una lista ya leída (sin otra consulta).
 */
export function computeBlogMetrics(articles: BlogArticle[]): BlogMetrics {
  const now = new Date().getTime();

  let published = 0;
  let scheduled = 0;
  let paused = 0;
  let byAgent = 0;

  for (const art of articles) {
    const pubTime = new Date(art.published_at).getTime();
    if (art.status === "paused" || art.status === "draft") {
      paused++;
    } else if (art.status === "scheduled" || pubTime > now) {
      scheduled++;
    } else if (art.status === "published") {
      published++;
    }

    if (art.source === "agent") {
      byAgent++;
    }
  }

  return {
    total: articles.length,
    published,
    scheduled,
    paused,
    byAgent,
  };
}

/**
 * Get metrics for the Admin Dashboard (desde la lista del panel en caché)
 */
export async function getBlogMetrics(): Promise<BlogMetrics> {
  return computeBlogMetrics(await getAdminArticles());
}

/**
 * Create a new article (from Agent API or Manual Admin)
 */
export async function createBlogArticle(data: {
  title: string;
  content: string;
  slug?: string;
  excerpt?: string;
  category_slug?: string;
  cover_image?: string;
  published_at?: string | null;
  status?: "published" | "scheduled" | "paused" | "draft";
  source?: "agent" | "manual";
  author_name?: string;
  keywords?: string[];
}): Promise<BlogArticle> {
  const category_slug = normalizeCategorySlug(data.category_slug);
  const slug = data.slug ? generateSlug(data.slug) : generateSlug(data.title);
  const excerpt = data.excerpt || extractExcerpt(data.content);
  const reading_time = calculateReadingTime(data.content);
  const now = new Date();

  const published_at = data.published_at ? new Date(data.published_at) : now;
  let status = data.status || "published";

  if (published_at.getTime() > now.getTime() && status === "published") {
    status = "scheduled";
  }

  const newArticle: BlogArticle = {
    id: Date.now(),
    slug,
    title: data.title,
    content: data.content,
    excerpt,
    cover_image: data.cover_image || DEFAULT_BLOG_COVER,
    category_slug,
    category_name: getCategoryEpicName(category_slug),
    keywords: data.keywords || [],
    author: {
      name: data.author_name || "Andrés Guerrero",
    },
    published_at: published_at.toISOString(),
    created_at: now.toISOString(),
    status,
    source: data.source || "agent",
    reading_time,
  };

  // Try saving to Prisma DB first
  try {
    const created = await prismaBlog.blogPost.create({
      data: {
        title: newArticle.title,
        slug: newArticle.slug,
        content: newArticle.content,
        excerpt: newArticle.excerpt,
        cover_image: newArticle.cover_image,
        category_slug: newArticle.category_slug,
        keywords: newArticle.keywords,
        author_name: newArticle.author.name,
        source: newArticle.source,
        status: newArticle.status,
        reading_time: newArticle.reading_time,
        is_published:
          newArticle.status === "published" ||
          newArticle.status === "scheduled",
        published_at: new Date(newArticle.published_at),
      },
    });
    newArticle.id = created.id;
    return newArticle;
  } catch (error: unknown) {
    console.error(
      "[BlogService:createBlogArticle] Error al crear artículo en PostgreSQL (Prisma):",
      error,
    );

    // En producción (o Vercel), el disco de las lambdas es efímero.
    // Fallar silenciosamente finge éxito pero destruye el artículo tras milisegundos.
    if (process.env.NODE_ENV === "production" || process.env.VERCEL) {
      const errMsg = error instanceof Error ? error.message : String(error);
      throw new Error(
        `Error al persistir el artículo en la base de datos: ${errMsg}`,
      );
    }

    console.warn(
      "[BlogService:createBlogArticle] Entorno local: usando fallback en agent-articles.json",
    );
  }

  // Save to local JSON fallback
  const locals = readLocalArticles();
  const existingIdx = locals.findIndex((a) => a.slug === slug);
  if (existingIdx >= 0) {
    locals[existingIdx] = newArticle;
  } else {
    locals.unshift(newArticle);
  }
  writeLocalArticles(locals);

  return newArticle;
}

/**
 * Update an existing article (Toggle publish/pause, edit date, etc.)
 */
export async function updateBlogArticle(
  idOrSlug: string | number,
  updates: Partial<BlogArticle>,
): Promise<BlogArticle | null> {
  const idNum =
    typeof idOrSlug === "number" ? idOrSlug : parseInt(idOrSlug as string);

  // Try Prisma update
  if (!isNaN(idNum)) {
    try {
      const dataToUpdate: Record<string, unknown> = {};
      if (updates.status !== undefined) {
        dataToUpdate.status = updates.status;
        dataToUpdate.is_published =
          updates.status === "published" || updates.status === "scheduled";
      }
      if (updates.title !== undefined) dataToUpdate.title = updates.title;
      // Autor y slug editables por la API de agente (2026-10-19): firma de marca y slugs limpios
      const extra = updates as unknown as {
        author_name?: string;
        slug?: string;
      };
      if (typeof extra.author_name === "string" && extra.author_name.trim())
        dataToUpdate.author_name = extra.author_name.trim().slice(0, 120);
      if (
        typeof extra.slug === "string" &&
        /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(extra.slug)
      )
        dataToUpdate.slug = extra.slug;
      if (updates.content !== undefined) {
        dataToUpdate.content = updates.content;
        dataToUpdate.reading_time = calculateReadingTime(updates.content);
      }
      if (updates.excerpt !== undefined) dataToUpdate.excerpt = updates.excerpt;
      if (updates.cover_image !== undefined)
        dataToUpdate.cover_image = updates.cover_image;
      if (updates.category_slug !== undefined)
        dataToUpdate.category_slug = normalizeCategorySlug(
          updates.category_slug,
        );
      if (updates.published_at !== undefined)
        dataToUpdate.published_at = new Date(updates.published_at);

      const updated = await prismaBlog.blogPost.update({
        where: { id: idNum },
        data: dataToUpdate,
      });

      const updatedCategory =
        (updated.category_slug as string) || "entrenamiento-y-energia-fisica";
      const updatedContent = (updated.content as string) || "";
      const updatedPubAt = updated.published_at
        ? new Date(updated.published_at as string | Date).toISOString()
        : new Date().toISOString();
      const updatedCreatedAt = updated.created_at
        ? new Date(updated.created_at as string | Date).toISOString()
        : new Date().toISOString();

      return {
        id: updated.id as number | string,
        slug: (updated.slug as string) || "",
        title: (updated.title as string) || "",
        content: updatedContent,
        excerpt: (updated.excerpt as string) || extractExcerpt(updatedContent),
        cover_image: updated.cover_image as string | undefined,
        category_slug: updatedCategory,
        category_name: getCategoryEpicName(updatedCategory),
        keywords: Array.isArray(updated.keywords)
          ? (updated.keywords as string[])
          : [],
        author: { name: (updated.author_name as string) || "Andrés Guerrero" },
        published_at: updatedPubAt,
        created_at: updatedCreatedAt,
        status:
          (updated.status as BlogArticle["status"]) ||
          (updated.is_published ? "published" : "paused"),
        source: (updated.source as string as BlogArticle["source"]) || "manual",
        reading_time:
          (updated.reading_time as string) ||
          calculateReadingTime(updatedContent),
      };
    } catch (error: unknown) {
      console.error(
        "[BlogService:updateBlogArticle] Error al actualizar artículo en PostgreSQL (Prisma):",
        error,
      );
      if (process.env.NODE_ENV === "production" || process.env.VERCEL) {
        const errMsg = error instanceof Error ? error.message : String(error);
        throw new Error(
          `Error al actualizar el artículo en la base de datos: ${errMsg}`,
        );
      }
      // Continuar a fallback local solo en desarrollo
    }
  }

  // Update in local JSON fallback
  const locals = readLocalArticles();
  const idx = locals.findIndex(
    (a) =>
      a.id === idOrSlug ||
      a.slug === idOrSlug ||
      String(a.id) === String(idOrSlug),
  );

  if (idx >= 0) {
    const current = locals[idx];
    const updated: BlogArticle = {
      ...current,
      ...updates,
      category_slug: updates.category_slug
        ? normalizeCategorySlug(updates.category_slug)
        : current.category_slug,
      category_name: updates.category_slug
        ? getCategoryEpicName(updates.category_slug)
        : current.category_name,
    };
    locals[idx] = updated;
    writeLocalArticles(locals);
    return updated;
  }

  // Artículo estático: su estado se guarda en la BD (ver persistStaticOverride)
  const statics = getStaticArticles();
  const foundStatic = statics.find(
    (s) => s.id === idOrSlug || s.slug === idOrSlug,
  );
  if (foundStatic) {
    try {
      return await persistStaticOverride(
        await staticOverrideBase(foundStatic),
        updates,
      );
    } catch (error: unknown) {
      console.error(
        "[BlogService:updateBlogArticle] Error al guardar el estado del artículo estático en PostgreSQL (Prisma):",
        error,
      );
      if (process.env.NODE_ENV === "production" || process.env.VERCEL) {
        const errMsg = error instanceof Error ? error.message : String(error);
        throw new Error(
          `Error al actualizar el artículo estático en la base de datos: ${errMsg}`,
        );
      }
      // Solo en desarrollo: override en el JSON local
    }
    const overridden: BlogArticle = {
      ...foundStatic,
      ...updates,
      id: `override-${foundStatic.id}`,
    };
    locals.unshift(overridden);
    writeLocalArticles(locals);
    return overridden;
  }

  return null;
}

/**
 * Delete an article
 */
export async function deleteBlogArticle(
  idOrSlug: string | number,
): Promise<boolean> {
  const idNum =
    typeof idOrSlug === "number" ? idOrSlug : parseInt(idOrSlug as string);

  if (!isNaN(idNum)) {
    try {
      await prismaBlog.blogPost.delete({
        where: { id: idNum },
      });
      return true;
    } catch (error: unknown) {
      console.error(
        "[BlogService:deleteBlogArticle] Error al eliminar artículo en PostgreSQL (Prisma):",
        error,
      );
      if (process.env.NODE_ENV === "production" || process.env.VERCEL) {
        const errMsg = error instanceof Error ? error.message : String(error);
        throw new Error(
          `Error al eliminar el artículo de la base de datos: ${errMsg}`,
        );
      }
      // Fall through to local delete in development
    }
  }

  const locals = readLocalArticles();
  const initialLength = locals.length;
  const filtered = locals.filter(
    (a) =>
      a.id !== idOrSlug &&
      a.slug !== idOrSlug &&
      String(a.id) !== String(idOrSlug),
  );

  if (filtered.length !== initialLength) {
    writeLocalArticles(filtered);
    return true;
  }

  // Artículo estático: no se puede borrar del código; se pausa en la BD (ver persistStaticOverride)
  const statics = getStaticArticles();
  const foundStatic = statics.find(
    (s) => s.id === idOrSlug || s.slug === idOrSlug,
  );
  if (foundStatic) {
    try {
      await persistStaticOverride(await staticOverrideBase(foundStatic), {
        status: "paused",
      });
      return true;
    } catch (error: unknown) {
      console.error(
        "[BlogService:deleteBlogArticle] Error al pausar el artículo estático en PostgreSQL (Prisma):",
        error,
      );
      if (process.env.NODE_ENV === "production" || process.env.VERCEL) {
        const errMsg = error instanceof Error ? error.message : String(error);
        throw new Error(
          `Error al retirar el artículo estático en la base de datos: ${errMsg}`,
        );
      }
      // Solo en desarrollo: override en el JSON local
    }
    const hidden: BlogArticle = {
      ...foundStatic,
      id: `override-${foundStatic.id}`,
      status: "paused",
    };
    filtered.unshift(hidden);
    writeLocalArticles(filtered);
    return true;
  }

  return false;
}
