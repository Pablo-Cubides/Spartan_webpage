import {
  getPublicBlogArticlesWithStatus,
  type BlogArticle,
} from "@/lib/blog/service";

const BASE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://www.triarvon.com";

type ChangeFrequency = "daily" | "weekly" | "monthly";

interface SitemapEntry {
  url: string;
  lastModified: Date;
  changeFrequency: ChangeFrequency;
  priority: number;
}

/**
 * Páginas fijas con la fecha de su última modificación real: el último commit que tocó su page.tsx/layout.tsx
 * (sacado con git log el 22-dic-2026). Al cambiar una de estas páginas, actualiza aquí su fecha. Antes llevaban la
 * fecha del momento en que se generaba el sitemap, que cambia sin que cambie la página.
 * `hub`: la página lista artículos; su fecha es la más reciente entre la suya y la de sus artículos
 * ("all" = todos; si no, solo los de esa categoría).
 */
const STATIC_ROUTES: Array<{
  path: string;
  changeFrequency: ChangeFrequency;
  priority: number;
  lastModified: string;
  hub?: "all" | string;
}> = [
  {
    path: "",
    changeFrequency: "daily",
    priority: 1.0,
    lastModified: "2026-12-21",
    hub: "all",
  },
  {
    path: "/blog",
    changeFrequency: "daily",
    priority: 0.9,
    lastModified: "2026-11-11",
    hub: "all",
  },
  ...[
    "entrenamiento-y-energia-fisica",
    "estilo-y-presencia",
    "mentalidad-y-disciplina",
    "productividad-y-gestion-del-tiempo",
  ].map((category) => ({
    path: `/blog/${category}`,
    changeFrequency: "weekly" as const,
    priority: 0.8,
    lastModified: "2026-12-21",
    hub: category,
  })),
  {
    path: "/herramientas",
    changeFrequency: "weekly",
    priority: 0.8,
    lastModified: "2026-12-21",
  },
  {
    path: "/herramientas/asesor-estilo",
    changeFrequency: "weekly",
    priority: 0.8,
    lastModified: "2026-12-22",
  },
  {
    path: "/herramientas/asesor-forma-cara",
    changeFrequency: "weekly",
    priority: 0.8,
    lastModified: "2026-12-22",
  },
  {
    path: "/herramientas/coach-triarvon",
    changeFrequency: "weekly",
    priority: 0.8,
    lastModified: "2026-12-21",
  },
  {
    path: "/links",
    changeFrequency: "weekly",
    priority: 0.9,
    lastModified: "2026-12-21",
  },
  {
    path: "/nosotros",
    changeFrequency: "monthly",
    priority: 0.7,
    lastModified: "2026-12-22",
  },
  {
    path: "/politica-de-privacidad",
    changeFrequency: "monthly",
    priority: 0.5,
    lastModified: "2026-12-22",
  },
  {
    path: "/terminos-y-condiciones",
    changeFrequency: "monthly",
    priority: 0.5,
    lastModified: "2026-12-21",
  },
];

/** Página del autor: lista todos los artículos (hub "all"). */
const AUTHOR_ROUTE = {
  path: "/autor/andres-guerrero",
  lastModified: "2026-12-21",
};

/** Última modificación real de un artículo: la más reciente entre su publicación y su última edición en la BD. */
export function articleLastModified(post: BlogArticle): Date {
  const published = new Date(post.published_at);
  const updated = post.updated_at ? new Date(post.updated_at) : null;
  if (!updated || Number.isNaN(updated.getTime())) return published;
  if (Number.isNaN(published.getTime())) return updated;
  return updated > published ? updated : published;
}

const latest = (dates: Date[]) =>
  dates.reduce((a, b) => (b.getTime() > a.getTime() ? b : a));

/**
 * Mismas URL que el antiguo app/sitemap.ts: páginas fijas, artículos publicados y página del autor.
 * Si la BD falla en ejecución, el error se propaga (lib/blog/service.ts): la ruta responde 5xx y se sigue sirviendo
 * el sitemap anterior de la caché, en vez de guardar uno con solo la portada. En el build sin BD, se construye con los
 * artículos del código (`degraded`) y la ruta lo sirve con caché corta.
 */
export async function getSitemapEntries(): Promise<SitemapEntry[]> {
  return (await getSitemapEntriesWithStatus()).entries;
}

async function getSitemapEntriesWithStatus(): Promise<{
  entries: SitemapEntry[];
  degraded: boolean;
}> {
  const { articles: blogPosts, degraded } =
    await getPublicBlogArticlesWithStatus();
  const postDates = blogPosts.map((post) => ({
    category: post.category_slug,
    date: articleLastModified(post),
  }));
  const hubDate = (fixed: Date, hub?: string) => {
    if (!hub) return fixed;
    const dates = postDates
      .filter((p) => hub === "all" || p.category === hub)
      .map((p) => p.date);
    return latest([fixed, ...dates]);
  };
  const staticEntries = STATIC_ROUTES.map((route) => ({
    url: `${BASE_URL}${route.path}`,
    lastModified: hubDate(
      new Date(`${route.lastModified}T00:00:00Z`),
      route.hub,
    ),
    changeFrequency: route.changeFrequency,
    priority: route.priority,
  }));
  const entries = [
    ...staticEntries,
    ...blogPosts.map((post) => ({
      url: `${BASE_URL}/blog/${post.category_slug}/${post.slug}`,
      lastModified: articleLastModified(post),
      changeFrequency: "weekly" as const,
      priority: 0.8,
    })),
    {
      url: `${BASE_URL}${AUTHOR_ROUTE.path}`,
      lastModified: hubDate(
        new Date(`${AUTHOR_ROUTE.lastModified}T00:00:00Z`),
        "all",
      ),
      changeFrequency: "monthly" as const,
      priority: 0.5,
    },
  ];
  return { entries, degraded };
}

const escapeXml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");

export async function buildSitemapXml(): Promise<string> {
  return (await buildSitemap()).xml;
}

/** El XML y si es la versión degradada (build sin BD: solo los artículos del código). */
export async function buildSitemap(): Promise<{
  xml: string;
  degraded: boolean;
}> {
  const { entries, degraded } = await getSitemapEntriesWithStatus();
  const urls = entries.map((entry) => {
    const lastmod = Number.isNaN(entry.lastModified.getTime())
      ? ""
      : `<lastmod>${entry.lastModified.toISOString()}</lastmod>`;
    return `<url><loc>${escapeXml(entry.url)}</loc>${lastmod}<changefreq>${entry.changeFrequency}</changefreq><priority>${entry.priority}</priority></url>`;
  });
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
  return { xml, degraded };
}
