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
  return {
    entries,
    isOnDemandRevalidate: false,
    async generateSimpleCacheKey(key: string) {
      return key
    },
    async get(key: string) {
      return entries.has(key) ? { value: entries.get(key), isStale: false } : null
    },
    async set(key: string, value: unknown) {
      entries.set(key, value)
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

  // 7) Sin caché de Next (scripts, tests antiguos): funciona igual, sin caché
  delete (globalThis as { __incrementalCache?: unknown }).__incrementalCache
  store.reset()
  assert.equal((await service.getPublicBlogArticles()).filter((a) => String(a.slug).startsWith('articulo-egress-')).length, 50)
  assert.ok(store.calls.length >= 1, 'sin caché consulta la BD')

  const kb = (n: number) => `${(n / 1024).toFixed(0)} KB`
  console.log(
    `Blog egress tests passed (listing ${kb(listingBytes)} vs full table ${kb(fullReadBytes)}; article ${kb(articleBytes)}; cached listings 0 queries; no author email)`,
  )
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e)
    process.exit(1)
  },
)
