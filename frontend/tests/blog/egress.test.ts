import assert from 'node:assert/strict'
import { AsyncLocalStorage } from 'node:async_hooks'

/**
 * Egress de la BD (21-dic-2026): el blog público no lee el contenido de todos los artículos, lee un artículo por slug
 * (una fila) y reutiliza la caché; el email del autor no se pide ni sale en ninguna respuesta pública.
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

  // 2) Listado: una consulta sin content ni email; el que no tiene extracto pide solo su contenido
  const list = await service.getPublicBlogArticles()
  const listing = store.calls.filter((c) => c.op === 'findMany')
  assert.equal(listing.length, 2, 'una consulta del resumen y otra solo para las filas sin extracto')
  const select = listing[0].args.select as Record<string, unknown>
  assert.ok(select && !('content' in select), 'el listado no pide content')
  assert.ok(!('include' in listing[0].args), 'sin include completo del autor')
  assert.deepEqual(select.author, { select: { name: true } }, 'del autor solo el nombre, nunca el email')
  assert.deepEqual(listing[1].args, { where: { id: { in: [8] } }, select: { id: true, content: true } })
  const listingBytes = store.bytes()
  const fromDb = list.filter((a) => String(a.slug).startsWith('articulo-egress-'))
  assert.equal(fromDb.length, 50)
  assert.ok(fromDb.every((a) => a.slug === 'articulo-egress-8' || a.content === ''), 'los listados no llevan el contenido')
  const eight = fromDb.find((a) => a.slug === 'articulo-egress-8')!
  assert.ok(eight.excerpt && eight.excerpt.length > 20 && eight.reading_time.endsWith('min'), 'extracto y lectura calculados')

  // 3) Caché: el resto de los listados del mismo build o regeneración no vuelve a la BD
  store.reset()
  await service.getPublicBlogArticles()
  await service.getPublicBlogArticles('estilo-y-presencia')
  await buildLlmsTxt()
  const apiRes = await GET(new NextRequest('http://localhost/api/blog?limit=50'))
  assert.equal(apiRes.status, 200)
  const apiBody = await apiRes.text()
  assert.equal(store.calls.length, 0, 'listados, llms.txt y /api/blog salen de la caché')

  // 4) Un artículo: una fila por slug, con su contenido; metadatos y página comparten la caché
  const post = await service.getPublicBlogArticleBySlug('articulo-egress-3', CATEGORIES[2])
  assert.ok(post && post.content.length > 9000, 'el artículo trae su contenido completo')
  assert.deepEqual(store.calls.map((c) => c.op), ['findUnique'])
  assert.deepEqual(store.calls[0].args.where, { slug: 'articulo-egress-3' })
  assert.ok('content' in (store.calls[0].args.select as object), 'pide content de esa fila')
  const articleBytes = store.bytes()
  await service.getPublicBlogArticleBySlug('articulo-egress-3', CATEGORIES[2])
  assert.equal(store.calls.length, 1, 'la segunda llamada (página tras generateMetadata) no consulta')
  assert.equal(await service.getPublicBlogArticleBySlug('articulo-egress-3', 'otra-categoria'), null, 'la categoría se sigue comprobando')
  assert.equal(await service.getPublicBlogArticleBySlug('no-existe'), null)

  // 5) llms-full.txt sí lee el contenido de todos
  store.reset()
  const full = await buildLlmsTxt({ full: true })
  assert.equal(store.calls.length, 1)
  assert.ok('content' in (store.calls[0].args.select as object), 'llms-full pide el contenido')
  assert.ok(full.includes('Texto largo de prueba'), 'llms-full incluye el texto')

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

  // 8) Sin caché de Next (scripts, tests antiguos): funciona igual, sin caché
  delete (globalThis as { __incrementalCache?: unknown }).__incrementalCache
  store.reset()
  assert.equal((await service.getPublicBlogArticles()).filter((a) => String(a.slug).startsWith('articulo-egress-')).length, 50)
  assert.ok(store.calls.length >= 1, 'sin caché consulta la BD')

  const kb = (n: number) => `${(n / 1024).toFixed(0)} KB`
  console.log(
    `Blog egress tests passed (listing ${kb(listingBytes)} vs full table ${kb(fullReadBytes)}; article ${kb(articleBytes)}; cached listings 0 queries; admin/agent 9 calls = 1 query of ${kb(adminBytes)}; no author email)`,
  )
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e)
    process.exit(1)
  },
)
