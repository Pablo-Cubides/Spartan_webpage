import assert from 'node:assert/strict'
import { AsyncLocalStorage } from 'node:async_hooks'

/**
 * Egress de la BD: desde el 23-dic-2026 lo público del blog (listados, artículo, llms, sitemap y GET /api/blog) sale del
 * código y no hace NINGUNA consulta; el panel y la API del agente leen la BD una vez y reutilizan la caché; el email del
 * autor no sale en ninguna respuesta pública.
 *
 * Se ejecuta el código real (service.ts, llms.ts y la ruta GET /api/blog). Se sustituyen:
 * - la BD: un almacén en memoria con la interfaz de prisma.blogPost que respeta `select` y `where` y anota cada consulta;
 * - la caché de datos de Next: un `globalThis.__incrementalCache` en memoria (la misma interfaz que usa unstable_cache
 *   fuera de un render), para que la caché funcione de verdad en el test.
 * La invalidación con revalidateTag necesita el servidor de Next: se comprueba con `next start` (cuerpo de la PR).
 */
type Row = Record<string, unknown> & { id: number; slug: string }
type Call = { op: string; args: Record<string, unknown> }

const AUTHOR_EMAIL = 'autor-privado@example.invalid'

function project(row: Row, select?: Record<string, unknown>): Record<string, unknown> {
  if (!select) return { ...row }
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(select)) {
    if (!(key in row)) continue
    const nested = (value as { select?: Record<string, unknown> })?.select
    out[key] = nested && row[key] && typeof row[key] === 'object' ? project(row[key] as Row, nested) : row[key]
  }
  return out
}

function createStore(rows: Row[]) {
  const calls: Call[] = []
  let bytes = 0
  const track = <T>(value: T) => {
    bytes += Buffer.byteLength(JSON.stringify(value ?? null), 'utf8')
    return value
  }
  return {
    calls,
    bytes: () => bytes,
    reset() {
      calls.length = 0
      bytes = 0
    },
    blogPost: {
      async findMany(args: Record<string, unknown> = {}) {
        calls.push({ op: 'findMany', args })
        const ids = (args.where as { id?: { in?: number[] } } | undefined)?.id?.in
        return track(rows.filter((r) => !ids || ids.includes(r.id)).map((r) => project(r, args.select as Record<string, unknown>)))
      },
      async findUnique(args: Record<string, unknown>) {
        calls.push({ op: 'findUnique', args })
        const row = rows.find((r) => r.slug === (args.where as { slug: string }).slug)
        return track(row ? project(row, args.select as Record<string, unknown>) : null)
      },
    },
  }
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
    /** Lo que hace revalidateTag en Next: borra las entradas con esa etiqueta (aquí se llama a mano). */
    dropTag(tag: string) {
      for (const [key, tags] of tagsByKey) if (tags.includes(tag)) entries.delete(key)
    },
  }
}

const CATEGORIES = ['entrenamiento-y-energia-fisica', 'estilo-y-presencia', 'mentalidad-y-disciplina', 'productividad-y-gestion-del-tiempo']

function makeRows(): Row[] {
  const day = 24 * 3600 * 1000
  return Array.from({ length: 50 }, (_, i) => ({
    id: i + 1,
    slug: `articulo-egress-${i + 1}`,
    title: `Artículo de prueba ${i + 1}`,
    content: `## Sección\n\n${'Texto largo de prueba para medir el egress. '.repeat(230)}`, // ~10 KB
    excerpt: i === 7 ? null : `Extracto ${i + 1}`, // uno sin extracto guardado
    cover_image: `https://res.cloudinary.com/demo/image/upload/v1/cover-${i + 1}.jpg`,
    category_slug: CATEGORIES[i % 4],
    keywords: ['prueba', 'egress'],
    author_id: 1,
    author: { name: 'Autor de prueba', email: AUTHOR_EMAIL },
    author_name: 'Andrés Guerrero',
    status: 'published',
    source: 'agent',
    reading_time: i === 7 ? null : '5 min',
    is_published: true,
    published_at: new Date(Date.now() - (i + 1) * day),
    created_at: new Date(Date.now() - (i + 1) * day),
    updated_at: new Date(),
    meta_title: null,
    meta_description: null,
  }))
}

async function main() {
  // Lo instala el runtime de Next; unstable_cache y next/server lo necesitan
  ;(globalThis as { AsyncLocalStorage?: unknown }).AsyncLocalStorage = AsyncLocalStorage
  process.env.DATABASE_URL = 'postgresql://memory:memory@127.0.0.1:1/egress_test'
  delete process.env.NEXT_PUBLIC_FIREBASE_API_KEY
  // Ninguna petición sale a la red (la verificación de Firebase por REST incluida): se registra y falla.
  const outbound: string[] = []
  globalThis.fetch = (async (input: unknown) => {
    outbound.push(String(input instanceof Request ? input.url : input))
    throw new Error('red bloqueada en el test')
  }) as typeof fetch
  delete process.env.VERCEL
  const rows = makeRows()
  const store = createStore(rows)
  ;(globalThis as { __prisma?: unknown }).__prisma = { blogPost: store.blogPost }

  // 1) Referencia: lo que costaba una lectura completa de la tabla (lo que hacía cada listado antes)
  await store.blogPost.findMany({ include: { author: { select: { name: true, email: true } } } })
  const fullReadBytes = store.bytes()
  store.reset()

  const cache = createIncrementalCache()
  ;(globalThis as { __incrementalCache?: unknown }).__incrementalCache = cache
  const service = await import('../../src/lib/blog/service')
  const { buildLlmsTxt } = await import('../../src/lib/seo/llms')
  const { GET } = await import('../../src/app/api/blog/route')
  const { NextRequest } = await import('next/server')
  const adminArticles = await import('../../src/app/api/admin/blog/articles/route')
  const adminBlog = await import('../../src/app/api/admin/blog/route')
  const adminById = await import('../../src/app/api/admin/blog/articles/[id]/route')

  // 2-5) Lo público sale del código: cero consultas a la BD, y lo que solo está en la BD no se publica
  const { buildSitemapXml } = await import('../../src/lib/seo/sitemap')
  const list = await service.getPublicBlogArticles()
  await service.getPublicBlogArticles('estilo-y-presencia')
  const apiRes = await GET(new NextRequest('http://localhost/api/blog?limit=50'))
  assert.equal(apiRes.status, 200)
  const apiBody = await apiRes.text()
  const full = await buildLlmsTxt({ full: true })
  const sitemap = await buildSitemapXml()
  const codeSlug = list[0]?.slug
  assert.ok(codeSlug, 'hay artículos públicos (los del código)')
  const post = await service.getPublicBlogArticleBySlug(codeSlug, list[0].category_slug)
  assert.ok(post && post.content.length > 1000, 'el artículo trae su contenido completo, del código')
  assert.equal(await service.getPublicBlogArticleBySlug(codeSlug, 'otra-categoria'), null, 'la categoría se sigue comprobando')
  assert.equal(await service.getPublicBlogArticleBySlug('no-existe'), null)
  assert.equal(store.calls.length, 0, 'ninguna lectura pública consulta la BD (listados, artículo, llms, sitemap, /api/blog)')
  assert.equal(list.filter((a) => String(a.slug).startsWith('articulo-egress-')).length, 0, 'un artículo solo de la BD no es público')
  assert.equal(await service.getPublicBlogArticleBySlug('articulo-egress-3', CATEGORIES[2]), null)
  assert.ok(!apiBody.includes('articulo-egress-') && !full.includes('articulo-egress-') && !sitemap.includes('articulo-egress-'))
  assert.ok(full.includes(`/${codeSlug}`), 'llms-full incluye los del código')
  const listingBytes = 0
  const articleBytes = 0

  // 6) El email del autor no sale en ninguna respuesta pública
  const publicOutputs = [JSON.stringify(list), JSON.stringify(post), apiBody, await buildLlmsTxt(), full]
  for (const out of publicOutputs) assert.ok(!out.includes(AUTHOR_EMAIL), 'sin el email del autor')

  // 7) Panel y API del agente: misma respuesta (con content), pero de la caché con la etiqueta "blog"
  const agentKey = 'clave-de-prueba-egress-' + Date.now()
  process.env.BLOG_AGENT_API_KEY = agentKey
  const auth = { Authorization: `Bearer ${agentKey}` }
  const adminReq = (url: string, headers: Record<string, string> = {}) => new NextRequest(`http://localhost${url}`, { headers })
  cache.dropTag('blog')
  store.reset()
  const gets0 = cache.counters.gets
  // 7a) Sin autenticación (o con otra clave): 401 sin tocar la BD ni la caché
  assert.equal((await adminArticles.GET(adminReq('/api/admin/blog/articles'))).status, 401)
  assert.equal((await adminArticles.GET(adminReq('/api/admin/blog/articles', { Authorization: 'Bearer otra' }))).status, 401)
  assert.equal((await adminById.GET(adminReq('/api/admin/blog/articles/1'), { params: Promise.resolve({ id: '1' }) })).status, 401)
  assert.ok([401, 403].includes((await adminBlog.GET(adminReq('/api/admin/blog'))).status))
  assert.equal(store.calls.length, 0, 'sin auth no se consulta la BD')
  assert.equal(cache.counters.gets, gets0, 'sin auth no se lee la caché')

  // 7b) N llamadas autenticadas a las tres rutas = 1 consulta
  const bodies: Array<{ articles: Array<{ slug: string; content: string }>; metrics: { total: number }; total: number }> = []
  for (let i = 0; i < 5; i++) {
    const res = await adminArticles.GET(adminReq('/api/admin/blog/articles', auth))
    assert.equal(res.status, 200)
    bodies.push(await res.json())
  }
  const filtered = await (await adminArticles.GET(adminReq('/api/admin/blog/articles?category=estilo-y-presencia', auth))).json()
  for (let i = 0; i < 2; i++) assert.equal((await adminBlog.GET(adminReq('/api/admin/blog?limit=100', auth))).status, 200)
  const byId = await adminById.GET(adminReq('/api/admin/blog/articles/articulo-egress-5', auth), { params: Promise.resolve({ id: 'articulo-egress-5' }) })
  assert.equal(byId.status, 200)
  const byIdBody = await byId.json()
  assert.equal(store.calls.length, 1, `9 llamadas del panel/agente = 1 consulta (hubo ${store.calls.length})`)
  assert.ok('content' in (store.calls[0].args.select as object), 'esa consulta trae el contenido (mismo contrato)')
  const adminBytes = store.bytes()

  // 7c) Mismo contrato: lista completa con content; métricas de la lista sin filtrar; el filtro sigue funcionando
  const direct = JSON.parse(JSON.stringify(await service.getAllUnifiedArticles()))
  assert.deepEqual(bodies[0].articles, direct, 'la respuesta es la misma que la lectura directa sin caché')
  const db = bodies[0].articles.filter((a) => a.slug.startsWith('articulo-egress-'))
  assert.equal(db.length, 50)
  assert.ok(db.every((a) => a.content.length > 9000), 'cada artículo de la BD trae su contenido')
  assert.equal(bodies[0].metrics.total, bodies[0].articles.length, 'métricas de la misma lista')
  assert.equal(filtered.metrics.total, bodies[0].articles.length, 'las métricas no dependen del filtro')
  assert.ok(filtered.total < bodies[0].total && filtered.total > 0)
  assert.ok(byIdBody.content.length > 9000 && byIdBody.slug === 'articulo-egress-5')
  assert.ok(!JSON.stringify(bodies[0]).includes(AUTHOR_EMAIL), 'tampoco aquí sale el email del autor')

  // 7d) Tras una escritura (revalidateTag("blog"), aquí a mano), la siguiente llamada lee una vez y ve el cambio
  rows.push({ ...rows[0], id: 999, slug: 'articulo-egress-nuevo', title: 'Nuevo tras escribir' })
  store.reset()
  const stale = await (await adminArticles.GET(adminReq('/api/admin/blog/articles', auth))).json()
  assert.ok(!stale.articles.some((a: { slug: string }) => a.slug === 'articulo-egress-nuevo'), 'sin invalidar, sigue la caché')
  assert.equal(store.calls.length, 0)
  cache.dropTag('blog')
  const fresh = await (await adminArticles.GET(adminReq('/api/admin/blog/articles', auth))).json()
  assert.ok(fresh.articles.some((a: { slug: string }) => a.slug === 'articulo-egress-nuevo'), 'tras invalidar, aparece')
  assert.equal(store.calls.length, 1)
  rows.pop()
  delete process.env.BLOG_AGENT_API_KEY
  assert.deepEqual(outbound, [], 'ninguna petición a la red')

  // 8) Sin caché de Next (scripts, tests antiguos): lo público sigue sin consultar la BD
  delete (globalThis as { __incrementalCache?: unknown }).__incrementalCache
  store.reset()
  assert.ok((await service.getPublicBlogArticles()).length > 0)
  assert.equal(store.calls.length, 0, 'sin caché, lo público tampoco consulta la BD')

  const kb = (n: number) => `${(n / 1024).toFixed(0)} KB`
  console.log(
    `Blog egress tests passed (public pages: 0 queries, ${kb(listingBytes + articleBytes)} from the DB vs full table ${kb(fullReadBytes)}; admin/agent 9 calls = 1 query of ${kb(adminBytes)}; no author email)`,
  )
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e)
    process.exit(1)
  },
)
