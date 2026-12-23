import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

/**
 * Artículos del código (src/content/blog/articulos.json vía static-data.ts): el estado sale del código, la BD ya no
 * cambia lo público, retirada con 308 y ediciones del panel que se suman en la BD (docs/specs/blog-publish/spec.md).
 *
 * Se ejecuta el código real del servicio, la página pública, el sitemap y llms. Lo único sustituido es la BD:
 * un almacén en memoria con la misma interfaz de prisma.blogPost (findMany, upsert, update, create, delete) que
 * guarda y devuelve filas de verdad, de modo que lo que una llamada escribe lo leen las siguientes.
 * Corre en su propio proceso (run-all lo lanza aparte) porque fija global.__prisma.
 */

type Row = Record<string, unknown> & { id: number; slug: string }

// Como Prisma: con `select`, solo las claves pedidas (las relaciones, como author, no existen en este almacén).
function project(row: Row, select?: Record<string, unknown>) {
  if (!select) return { ...row }
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(select)) if (key in row) out[key] = row[key]
  return out
}

function createMemoryBlogStore() {
  const rows: Row[] = []
  let nextId = 1000
  return {
    rows,
    blogPost: {
      async findMany(args: { select?: Record<string, unknown>; where?: { id?: { in?: number[] } } } = {}) {
        const ids = args.where?.id?.in
        return rows.filter((row) => !ids || ids.includes(row.id)).map((row) => project(row, args.select))
      },
      async findUnique({ where, select }: { where: { slug: string }; select?: Record<string, unknown> }) {
        const row = rows.find((r) => r.slug === where.slug)
        return row ? project(row, select) : null
      },
      async create({ data }: { data: Record<string, unknown> }) {
        const row = { ...data, id: nextId++, created_at: new Date() } as unknown as Row
        rows.push(row)
        return { ...row }
      },
      async update({ where, data }: { where: { id: number }; data: Record<string, unknown> }) {
        const row = rows.find((r) => r.id === where.id)
        if (!row) throw new Error(`No BlogPost with id ${where.id}`)
        Object.assign(row, data)
        return { ...row }
      },
      async upsert({ where, create, update }: { where: { slug: string }; create: Record<string, unknown>; update: Record<string, unknown> }) {
        const row = rows.find((r) => r.slug === where.slug)
        if (row) {
          Object.assign(row, update)
          return { ...row }
        }
        const created = { ...create, id: nextId++, created_at: new Date() } as unknown as Row
        rows.push(created)
        return { ...created }
      },
      async delete({ where }: { where: { id: number } }) {
        const index = rows.findIndex((r) => r.id === where.id)
        if (index < 0) throw new Error(`No BlogPost with id ${where.id}`)
        return rows.splice(index, 1)[0]
      },
    },
  }
}

const RETIRED = [
  {
    from: '/blog/mentalidad-y-disciplina/hacer-amigos-hombres-adultos-valores',
    to: '/blog/mentalidad-y-disciplina/la-soledad-masculina-por-que-necesitas-un-circulo-de-hierro-y-como-crearlo',
  },
  {
    from: '/blog/mentalidad-y-disciplina/como-ser-mas-disciplinado-en-la-vida',
    // 22-dic-2026: el-sistema-spartan se unió a disciplina-mental-como-espartano; esta va directa al destino final
    to: '/blog/mentalidad-y-disciplina/disciplina-mental-como-espartano',
  },
]

export async function runStaticOverrideTest() {
  process.env.DATABASE_URL = 'postgresql://memory:memory@127.0.0.1:1/blog_static_override_test'
  delete process.env.VERCEL
  const store = createMemoryBlogStore()
  ;(globalThis as { __prisma?: unknown }).__prisma = { blogPost: store.blogPost }
  const localJson = path.join(process.cwd(), 'src', 'data', 'agent-articles.json')
  const localJsonExisted = fs.existsSync(localJson)

  const service = await import('../../src/lib/blog/service')
  const { buildSitemapXml } = await import('../../src/lib/seo/sitemap')
  const { buildLlmsTxt } = await import('../../src/lib/seo/llms')
  const { ARTICLE_REDIRECTS } = await import('../../src/lib/blog/retired')
  const nextConfig = (await import('../../next.config')).default

  const isPublic = async (slug: string) => (await service.getPublicBlogArticles()).some((a) => a.slug === slug)
  const surfaces = async (slug: string) => ({
    list: await isPublic(slug),
    category: (await service.getPublicBlogArticles('estilo-y-presencia')).some((a) => a.slug === slug),
    page: (await service.getPublicBlogArticleBySlug(slug, 'estilo-y-presencia')) !== null,
    sitemap: (await buildSitemapXml()).includes(`/${slug}<`),
    llms: (await buildLlmsTxt()).includes(`/${slug})`),
    // Su propio bloque (otros artículos pueden enlazarlo en el texto)
    llmsFull: new RegExp(`\nURL: \\S+/${slug}\n`).test(await buildLlmsTxt({ full: true })),
  })
  const allTrue = { list: true, category: true, page: true, sitemap: true, llms: true, llmsFull: true }
  const allFalse = { list: false, category: false, page: false, sitemap: false, llms: false, llmsFull: false }

  const { posts } = await import('../../src/lib/blog/static-data')
  const codeArticle = (slug: string) => {
    const found = posts.find((p) => p.slug === slug)
    assert.ok(found, `${slug} está en el código`)
    return found
  }

  // 1. El estado sale del código: pausado, borrador o con fecha futura, fuera de página, listados, sitemap y llms
  const pausedSlug = 'ropa-oficina-hombre-casual-elegante'
  const pausedArticle = codeArticle(pausedSlug)
  assert.deepEqual(await surfaces(pausedSlug), allTrue, 'Precondición: el artículo está publicado en todas partes')
  pausedArticle.status = 'paused'
  assert.deepEqual(await surfaces(pausedSlug), allFalse, 'Pausado en el código: desaparece de todas partes')
  pausedArticle.status = 'draft'
  assert.deepEqual(await surfaces(pausedSlug), allFalse, 'En borrador en el código: desaparece de todas partes')
  pausedArticle.status = 'published'
  const realDate = pausedArticle.published_at
  pausedArticle.published_at = new Date(Date.now() + 60 * 60 * 1000).toISOString()
  assert.deepEqual(await surfaces(pausedSlug), allFalse, 'Con fecha futura: todavía no se ve en ningún sitio')
  pausedArticle.published_at = new Date(Date.now() - 1000).toISOString()
  assert.deepEqual(await surfaces(pausedSlug), allTrue, 'Al llegar su fecha aparece solo, sin desplegar')
  pausedArticle.published_at = realDate
  // La frontera exacta: visible desde el instante de su fecha, no antes
  const at = new Date('2027-01-11T05:00:00.000Z').getTime() // 11-ene-2027 00:00 en Bogotá
  const scheduled = { slug: pausedSlug, status: 'published' as const, published_at: '2027-01-11T05:00:00.000Z' }
  assert.equal(service.isLiveArticle(scheduled, at - 1), false, 'Un milisegundo antes de su fecha no se ve')
  assert.equal(service.isLiveArticle(scheduled, at), true, 'Desde su fecha se ve')

  // 2. Pausar, borrar o dejar en borrador desde el panel o la API guarda el estado en la BD (lo ve el panel), pero ya no
  // cambia lo público: la fuente es el código (sin BD, un pausado no puede volver a verse)
  const pausedViaApi = await service.updateBlogArticle(`static-${pausedArticle.id}`, { status: 'paused' })
  assert.ok(pausedViaApi && typeof pausedViaApi.id === 'number', 'El estado se guarda en la BD (fila con id numérico)')
  assert.equal(store.rows.find((r) => r.slug === pausedSlug)?.status, 'paused')
  assert.equal(store.rows.find((r) => r.slug === pausedSlug)?.source, 'static')
  assert.equal(
    (await service.getAdminArticles()).find((a) => a.slug === pausedSlug)?.status,
    'paused',
    'El panel ve el estado de la BD',
  )
  assert.deepEqual(await surfaces(pausedSlug), allTrue, 'Lo público no cambia: sale del código')

  const deletedSlug = 'como-combinar-zapatillas-con-ropa-formal-hombre'
  assert.equal(await service.deleteBlogArticle(`static-${codeArticle(deletedSlug).id}`), true)
  assert.equal(store.rows.find((r) => r.slug === deletedSlug)?.status, 'paused', 'Borrar lo deja pausado en la BD')
  assert.deepEqual(await surfaces(deletedSlug), allTrue, 'Lo público no cambia: sale del código')

  const draftSlug = 'entrenamiento-fuerza-hombres-40-anos'
  await service.updateBlogArticle(`static-${codeArticle(draftSlug).id}`, { status: 'draft' })
  assert.equal(store.rows.find((r) => r.slug === draftSlug)?.status, 'draft')
  assert.equal(await isPublic(draftSlug), true, 'Un borrador en la BD no oculta el artículo del código')

  // Ni una fila nueva publicada en la BD aparece en lo público
  await service.createBlogArticle({ title: 'Solo en la BD', content: '## Hola\n\nTexto.', slug: 'solo-en-la-bd', category_slug: 'estilo-y-presencia', status: 'published', published_at: '2026-01-01T00:00:00.000Z' })
  assert.ok(store.rows.some((r) => r.slug === 'solo-en-la-bd'), 'El panel sigue escribiendo en la BD')
  assert.equal(await isPublic('solo-en-la-bd'), false, 'Un artículo que solo está en la BD no es público')
  assert.equal(await service.getPublicBlogArticleBySlug('solo-en-la-bd', 'estilo-y-presencia'), null)

  assert.equal(
    fs.existsSync(localJson),
    localJsonExisted,
    'No se escribe el override en src/data/agent-articles.json (no persiste en Vercel)',
  )

  // 3. Los dos estáticos retirados: fuera de todo y 308 directo a su destino
  const sitemap = await buildSitemapXml()
  const llms = await buildLlmsTxt()
  const llmsFull = await buildLlmsTxt({ full: true })
  const redirects = await (nextConfig.redirects as () => Promise<Array<{ source: string; destination: string; permanent?: boolean }>>)()
  const sources = new Set(redirects.map((r) => r.source))
  for (const { from, to } of RETIRED) {
    const slug = from.split('/').pop() as string
    assert.equal(await isPublic(slug), false, `${slug} no es público`)
    assert.equal(await service.getPublicBlogArticleBySlug(slug, 'mentalidad-y-disciplina'), null, `${slug} no tiene página`)
    assert.equal((await service.getPublicBlogArticles('mentalidad-y-disciplina')).some((a) => a.slug === slug), false)
    assert.ok(!sitemap.includes(slug), `${slug} no está en el sitemap`)
    assert.ok(!llms.includes(slug) && !llmsFull.includes(slug), `${slug} no está en llms`)

    assert.ok(ARTICLE_REDIRECTS.some((r) => r.from === from && r.to === to), `${from} está en ARTICLE_REDIRECTS`)
    const redirect = redirects.find((r) => r.source === from)
    assert.ok(redirect, `next.config redirige ${from}`)
    assert.equal(redirect.destination, to)
    assert.equal(redirect.permanent, true, 'permanent: true (Next responde 308)')
    assert.ok(!sources.has(to), `Sin cadena: el destino ${to} no se redirige otra vez`)
    assert.ok(!to.endsWith('/'), 'Destino sin barra final')
  }
  // Los destinos son artículos de la BD (ids 37 y 31): no deben estar retirados
  for (const { to } of RETIRED) {
    const { isRetiredSlug } = await import('../../src/lib/blog/retired')
    assert.equal(isRetiredSlug(to.split('/').pop() as string), false, `El destino ${to} no está retirado`)
  }

  // 4. Editar un estático varias veces por la API (PATCH /api/admin/blog/articles/static-N): cada cambio se suma al
  // anterior. Antes, el segundo PATCH por «static-N» partía otra vez del código y borraba el primero (respondiendo 200).
  {
    const { NextRequest } = await import('next/server')
    const byId = await import('../../src/app/api/admin/blog/articles/[id]/route')
    const agentKey = 'static-override-test-key-0123456789abcdef'
    process.env.BLOG_AGENT_API_KEY = agentKey
    const call = async (method: 'GET' | 'PATCH' | 'DELETE', id: string, body?: unknown) => {
      const req = new NextRequest(`http://localhost/api/admin/blog/articles/${id}`, {
        method,
        headers: { Authorization: `Bearer ${agentKey}`, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      const res = await byId[method](req, { params: Promise.resolve({ id }) })
      return { status: res.status, json: (await res.json()) as Record<string, unknown> }
    }
    const slug = 'rutina-corta-ejercicios-hombres-sin-tiempo'
    const staticId = `static-${codeArticle(slug).id}`
    const row = () => store.rows.find((r) => r.slug === slug) as Row
    assert.equal(row(), undefined, 'Precondición: el estático no tiene fila')
    const contenido = '## Rutina editada\n\nCONTENIDO EDITADO POR LA API. ' + 'palabra '.repeat(450)

    assert.equal((await call('PATCH', staticId, { content: contenido })).status, 200)
    assert.equal(row().content, contenido, '1.º PATCH por static-1: se guarda el contenido')
    assert.equal(row().reading_time, '3 min', 'El tiempo de lectura se recalcula con el contenido nuevo')
    const firstGet = await call('GET', staticId)
    assert.equal(firstGet.status, 200, 'GET por static-1 sigue encontrando el artículo cuando ya tiene fila')
    assert.equal(firstGet.json.id, row().id, 'y devuelve la fila de la BD')

    assert.equal((await call('PATCH', staticId, { title: 'Título editado por la API' })).status, 200)
    assert.equal(row().title, 'Título editado por la API', '2.º PATCH por static-1: se guarda el título')
    assert.equal(row().content, contenido, '2.º PATCH por static-1: el contenido del 1.º NO se pierde')

    assert.equal((await call('PATCH', String(row().id), { excerpt: 'Extracto editado' })).status, 200)
    assert.equal(row().content, contenido, 'PATCH por id numérico: conserva el contenido')
    assert.equal(row().title, 'Título editado por la API', 'PATCH por id numérico: conserva el título')

    const page = await service.getPublicBlogArticleBySlug(slug, 'entrenamiento-y-energia-fisica')
    assert.equal(page?.title, codeArticle(slug).title, 'La página pública sigue mostrando el título del código')
    assert.notEqual(page?.content, contenido, 'La página pública sigue mostrando el contenido del código')

    assert.equal((await call('DELETE', staticId)).status, 200)
    assert.equal(row().status, 'paused', 'DELETE por static-1 lo pausa')
    assert.equal(row().content, contenido, 'DELETE por static-1 no devuelve el contenido al del código')
    assert.equal(row().title, 'Título editado por la API', 'DELETE por static-1 conserva el título')
    assert.equal(store.rows.filter((r) => r.slug === slug).length, 1, 'Una sola fila por slug')
    delete process.env.BLOG_AGENT_API_KEY
  }

  console.log('Code blog articles: status and date come from the code (DB changes no longer reach public pages); the 2 retired ones redirect with 308; repeated API edits add up in the DB')
}

runStaticOverrideTest().then(
  () => process.exit(0),
  (error) => {
    console.error(error)
    process.exit(1)
  },
)
