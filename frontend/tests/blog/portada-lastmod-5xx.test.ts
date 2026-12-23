import assert from 'node:assert/strict'
import { AsyncLocalStorage } from 'node:async_hooks'
import fs from 'node:fs'
import path from 'node:path'

/**
 * Portada por defecto, lastmod real del sitemap (de los artículos del código) y BD caída: lo público sigue igual (sale
 * del código) y la lista del panel da error (5xx), sin nada a medias en caché (docs/specs/blog-publish/spec.md). Código real del servicio y del sitemap; la BD es un almacén en memoria con la
 * interfaz de prisma.blogPost y la caché de datos de Next un __incrementalCache en memoria (como en egress.test.ts).
 * Proceso aparte (run-all) porque fija global.__prisma.
 */

type Row = Record<string, unknown> & { id: number; slug: string }

function project(row: Row, select?: Record<string, unknown>) {
  if (!select) return { ...row }
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(select)) if (key in row) out[key] = row[key]
  return out
}

function createIncrementalCache() {
  const entries = new Map<string, unknown>()
  const tagsByKey = new Map<string, string[]>()
  const counters = { gets: 0, sets: 0 }
  return {
    entries,
    counters,
    isOnDemandRevalidate: false,
    async generateSimpleCacheKey(key: string) {
      return key
    },
    async get(key: string) {
      counters.gets++
      return entries.has(key) ? { value: entries.get(key), isStale: false } : null
    },
    async set(key: string, value: unknown, ctx?: { tags?: string[] }) {
      counters.sets++
      entries.set(key, value)
      tagsByKey.set(key, ctx?.tags ?? [])
    },
    dropTag(tag: string) {
      for (const [key, tags] of tagsByKey) if (tags.includes(tag)) entries.delete(key)
    },
  }
}

const env = process.env as Record<string, string | undefined>

async function run() {
  // Antes de cargar Next: unstable_cache lo necesita (sin __incrementalCache, el servicio llama sin caché)
  ;(globalThis as { AsyncLocalStorage?: unknown }).AsyncLocalStorage = AsyncLocalStorage
  env.DATABASE_URL = 'postgresql://memory:memory@127.0.0.1:1/blog_portada_lastmod_test'
  env.NODE_ENV = 'test'
  delete env.VERCEL
  const rows: Row[] = []
  let nextId = 4000
  let down = false
  const fail = () => {
    if (down) throw new Error('BD caída (simulada)')
  }
  ;(globalThis as { __prisma?: unknown }).__prisma = {
    blogPost: {
      async findMany(args: { select?: Record<string, unknown>; where?: { id?: { in?: number[] } } } = {}) {
        fail()
        const ids = args.where?.id?.in
        return rows.filter((row) => !ids || ids.includes(row.id)).map((row) => project(row, args.select))
      },
      async findUnique({ where, select }: { where: { slug: string }; select?: Record<string, unknown> }) {
        fail()
        const row = rows.find((r) => r.slug === where.slug)
        return row ? project(row, select) : null
      },
      async create({ data }: { data: Record<string, unknown> }) {
        fail()
        const row = { ...data, id: nextId++, created_at: new Date(), updated_at: new Date() } as unknown as Row
        rows.push(row)
        return { ...row }
      },
    },
  }
  const addRow = (slug: string, category: string, published: string, updated: string, extra: Record<string, unknown> = {}) =>
    rows.push({
      id: nextId++, slug, title: `Título ${slug}`, content: 'Contenido.', excerpt: 'Extracto', category_slug: category,
      keywords: [], author_name: 'Andrés Guerrero', source: 'agent', status: 'published', reading_time: '1 min',
      is_published: true, published_at: new Date(published), created_at: new Date(published), updated_at: new Date(updated),
      ...extra,
    })

  const service = await import('../../src/lib/blog/service')
  const { buildSitemapXml } = await import('../../src/lib/seo/sitemap')

  // 1. Portada por defecto: un archivo que existe; las filas con la portada vieja (que no existe) se leen con la nueva
  const coverFile = path.join(process.cwd(), 'public', service.DEFAULT_BLOG_COVER)
  assert.ok(fs.existsSync(coverFile), `${service.DEFAULT_BLOG_COVER} existe en public/`)
  assert.ok(!fs.existsSync(path.join(process.cwd(), 'public', 'images/blog/blog_default_cover.png')), 'La portada vieja no existe (por eso se cambia)')
  const created = await service.createBlogArticle({ title: 'Artículo sin portada', content: 'Contenido del artículo sin portada.', category_slug: 'estilo-y-presencia' })
  assert.equal(created.cover_image, service.DEFAULT_BLOG_COVER, 'createBlogArticle sin portada usa la portada por defecto')
  assert.equal(rows.find((r) => r.slug === created.slug)?.cover_image, service.DEFAULT_BLOG_COVER, 'y es la que se guarda en la BD')
  addRow('articulo-con-portada-vieja', 'mentalidad-y-disciplina', '2026-02-01T00:00:00Z', '2026-02-01T00:00:00Z', { cover_image: '/images/blog/blog_default_cover.png' })
  const legacy = (await service.getAdminArticles()).find((a) => a.slug === 'articulo-con-portada-vieja')
  assert.equal(legacy?.cover_image, service.DEFAULT_BLOG_COVER, 'Una fila con la portada vieja se pinta con la que existe (panel)')
  rows.splice(0, rows.length)

  // 2. lastmod real, de los artículos del código: la última modificación real (o la publicación si no la hay)
  const { posts } = await import('../../src/lib/blog/static-data')
  const lastmodOf = (xml: string, urlPath: string) => {
    const m = xml.match(new RegExp(`<loc>https://www\\.triarvon\\.com${urlPath.replace(/[/.-]/g, (c) => '\\' + c)}</loc><lastmod>([^<]+)</lastmod>`))
    return m ? m[1] : null
  }
  const xml0 = await buildSitemapXml()
  assert.equal(lastmodOf(xml0, '/blog/mentalidad-y-disciplina/como-usar-la-prima-de-diciembre'), '2026-12-14T13:04:47.315Z', 'Artículo: su updated_at real (el de producción el 23-dic)')
  const edited = posts.find((p) => p.slug === 'entrenar-en-diciembre-fiestas')!
  const unedited = posts.find((p) => p.slug === 'barba-segun-forma-de-rostro')!
  edited.updated_at = '2027-06-30T08:00:00.000Z'
  delete unedited.updated_at
  addRow('solo-en-la-bd', 'estilo-y-presencia', '2025-12-14T00:00:00Z', '2028-01-01T00:00:00Z')
  const xml1 = await buildSitemapXml()
  assert.equal(lastmodOf(xml1, '/blog/entrenamiento-y-energia-fisica/entrenar-en-diciembre-fiestas'), '2027-06-30T08:00:00.000Z', 'Artículo editado: su updated_at')
  assert.equal(lastmodOf(xml1, '/blog/estilo-y-presencia/barba-segun-forma-de-rostro'), new Date(unedited.published_at).toISOString(), 'Sin updated_at: su publicación')
  assert.equal(lastmodOf(xml1, '/links'), '2026-12-21T00:00:00.000Z', 'Página fija: su fecha fija')
  assert.equal(lastmodOf(xml1, '/nosotros'), '2026-12-22T00:00:00.000Z', 'Página fija: su fecha fija')
  assert.equal(lastmodOf(xml1, '/blog/entrenamiento-y-energia-fisica'), '2027-06-30T08:00:00.000Z', 'Categoría: su artículo más reciente')
  assert.equal(lastmodOf(xml1, ''), '2027-06-30T08:00:00.000Z', 'Portada: el artículo más reciente de todos')
  assert.equal(lastmodOf(xml1, '/autor/andres-guerrero'), '2027-06-30T08:00:00.000Z', 'Autor: el artículo más reciente')
  assert.equal(lastmodOf(xml1, '/blog/estilo-y-presencia/solo-en-la-bd'), null, 'Una fila que solo está en la BD no entra en el sitemap')
  assert.notEqual(lastmodOf(xml1, '/blog/estilo-y-presencia'), '2028-01-01T00:00:00.000Z', 'ni cambia el lastmod de su categoría')
  await new Promise((r) => setTimeout(r, 1100))
  assert.equal(await buildSitemapXml(), xml1, 'Sin cambios, el sitemap es idéntico al generarlo otra vez (ninguna fecha es «ahora»)')

  // 3. Producción con la BD caída: lo público no la consulta y sale igual; la lista del panel da error (5xx) y nada
  // a medias se guarda en la caché
  const cache = createIncrementalCache()
  ;(globalThis as { __incrementalCache?: unknown }).__incrementalCache = cache
  env.NODE_ENV = 'production'
  const listedUp = (await service.getPublicBlogArticles()).map((a) => a.slug)
  down = true
  assert.deepEqual((await service.getPublicBlogArticles()).map((a) => a.slug), listedUp, 'Listado: igual con la BD caída')
  assert.ok(listedUp.length === 30, 'los 30 artículos del código')
  assert.equal((await service.getPublicBlogArticleBySlug('entrenar-en-diciembre-fiestas', 'entrenamiento-y-energia-fisica'))?.slug, 'entrenar-en-diciembre-fiestas', 'Artículo: sale con la BD caída')
  assert.equal(await buildSitemapXml(), xml1, 'Sitemap: igual con la BD caída')
  await assert.rejects(service.getAdminArticles(), /BD caída/, 'Lista del panel: error, no solo los del código')
  assert.equal(cache.counters.sets, 0, 'Nada se guarda en la caché mientras la BD falla')
  down = false
  assert.ok((await service.getAdminArticles()).some((a) => a.slug === 'solo-en-la-bd'), 'Al volver la BD: la lista del panel está completa')

  console.log('Blog: default cover exists, sitemap lastmod is real (from the code), public pages ignore a DB outage; the admin list errors (5xx) and is not cached')
}

run().then(
  () => process.exit(0),
  (error) => {
    console.error(error)
    process.exit(1)
  },
)
