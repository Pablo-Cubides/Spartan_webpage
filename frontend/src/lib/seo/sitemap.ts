import { getPublicBlogArticles } from "@/lib/blog/service";

const BASE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://www.triarvon.com";

type ChangeFrequency = "daily" | "weekly" | "monthly";

interface SitemapEntry {
  url: string;
  lastModified: Date;
  changeFrequency: ChangeFrequency;
  priority: number;
}

const STATIC_ROUTES: Array<
  [path: string, changeFrequency: ChangeFrequency, priority: number]
> = [
  ["", "daily", 1.0],
  ["/blog", "daily", 0.9],
  ["/blog/entrenamiento-y-energia-fisica", "weekly", 0.8],
  ["/blog/estilo-y-presencia", "weekly", 0.8],
  ["/blog/mentalidad-y-disciplina", "weekly", 0.8],
  ["/blog/productividad-y-gestion-del-tiempo", "weekly", 0.8],
  ["/herramientas", "weekly", 0.8],
  ["/herramientas/asesor-estilo", "weekly", 0.8],
  ["/herramientas/asesor-forma-cara", "weekly", 0.8],
  ["/herramientas/couch_triarvono", "weekly", 0.8],
  ["/links", "weekly", 0.9],
  ["/nosotros", "monthly", 0.7],
  ["/politica-de-privacidad", "monthly", 0.5],
  ["/terminos-y-condiciones", "monthly", 0.5],
];

/** Mismas URL que el antiguo app/sitemap.ts: paginas fijas, articulos publicados y pagina del autor. */
export async function getSitemapEntries(): Promise<SitemapEntry[]> {
  const now = new Date();
  const staticEntries = STATIC_ROUTES.map(
    ([path, changeFrequency, priority]) => ({
      url: `${BASE_URL}${path}`,
      lastModified: now,
      changeFrequency,
      priority,
    }),
  );
  try {
    const blogPosts = await getPublicBlogArticles();
    return [
      ...staticEntries,
      ...blogPosts.map((post) => ({
        url: `${BASE_URL}/blog/${post.category_slug}/${post.slug}`,
        lastModified: new Date(post.published_at),
        changeFrequency: "weekly" as const,
        priority: 0.8,
      })),
      {
        url: `${BASE_URL}/autor/andres-guerrero`,
        lastModified: now,
        changeFrequency: "monthly" as const,
        priority: 0.5,
      },
    ];
  } catch (error) {
    console.error("Error generating sitemap:", error);
    // Si falla la BD, al menos la portada (mismo comportamiento que antes)
    return [staticEntries[0]];
  }
}

const escapeXml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");

export async function buildSitemapXml(): Promise<string> {
  const entries = await getSitemapEntries();
  const urls = entries.map((entry) => {
    const lastmod = Number.isNaN(entry.lastModified.getTime())
      ? ""
      : `<lastmod>${entry.lastModified.toISOString()}</lastmod>`;
    return `<url><loc>${escapeXml(entry.url)}</loc>${lastmod}<changefreq>${entry.changeFrequency}</changefreq><priority>${entry.priority}</priority></url>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
}
