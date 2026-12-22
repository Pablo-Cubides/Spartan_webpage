import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

/**
 * Artículos estáticos (src/lib/blog/static-data.ts): retirada con 308 y estado de la BD (docs/specs/blog-publish/spec.md).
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
    llmsFull: (await buildLlmsTxt({ full: true })).includes(`/${slug}`),
  })
  const allTrue = { list: true, category: true, page: true, sitemap: true, llms: true, llmsFull: true }
  const allFalse = { list: false, category: false, page: false, sitemap: false, llms: false, llmsFull: false }

  // 1. Pausar un estático desde la API lo oculta en la página, los listados, el sitemap y llms
  const pausedSlug = 'ropa-oficina-hombre-casual-elegante'
  assert.deepEqual(await surfaces(pausedSlug), allTrue, 'Precondición: el estático está publicado en todas partes')
  const paused = await service.updateBlogArticle('static-4', { status: 'paused' })
  assert.ok(paused && typeof paused.id === 'number', 'El estado del estático se guarda en la BD (fila con id numérico)')
  assert.equal(store.rows.find((r) => r.slug === pausedSlug)?.status, 'paused')
  assert.equal(store.rows.find((r) => r.slug === pausedSlug)?.source, 'static')
  assert.deepEqual(await surfaces(pausedSlug), allFalse, 'Pausado: desaparece de página, listados, sitemap y llms')

  // Control: volver a publicar (ya por su id de la BD) lo devuelve
  await service.updateBlogArticle((paused as { id: number }).id, { status: 'published' })
  assert.deepEqual(await surfaces(pausedSlug), allTrue, 'Republicado: vuelve a todas partes')

  // 2. Borrar un estático desde la API lo deja pausado en la BD
  const deletedSlug = 'como-combinar-zapatillas-con-ropa-formal-hombre'
  assert.equal(await isPublic(deletedSlug), true, 'Precondición: publicado')
  assert.equal(await service.deleteBlogArticle('static-6'), true)
  assert.equal(store.rows.find((r) => r.slug === deletedSlug)?.status, 'paused')
  assert.deepEqual(await surfaces(deletedSlug), allFalse, 'Borrado: desaparece de todas partes')

  // Un borrador (draft) tampoco se publica
  assert.equal(await isPublic('entrenamiento-fuerza-hombres-40-anos'), true, 'Precondición: publicado')
  await service.updateBlogArticle('static-3', { status: 'draft' })
  assert.equal(await isPublic('entrenamiento-fuerza-hombres-40-anos'), false, 'En borrador no es público')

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
    const row = () => store.rows.find((r) => r.slug === slug) as Row
    assert.equal(row(), undefined, 'Precondición: el estático no tiene fila')
    const contenido = '## Rutina editada\n\nCONTENIDO EDITADO POR LA API. ' + 'palabra '.repeat(450)

    assert.equal((await call('PATCH', 'static-1', { content: contenido })).status, 200)
    assert.equal(row().content, contenido, '1.º PATCH por static-1: se guarda el contenido')
    assert.equal(row().reading_time, '3 min', 'El tiempo de lectura se recalcula con el contenido nuevo')
    const firstGet = await call('GET', 'static-1')
    assert.equal(firstGet.status, 200, 'GET por static-1 sigue encontrando el artículo cuando ya tiene fila')
    assert.equal(firstGet.json.id, row().id, 'y devuelve la fila de la BD')

    assert.equal((await call('PATCH', 'static-1', { title: 'Título editado por la API' })).status, 200)
    assert.equal(row().title, 'Título editado por la API', '2.º PATCH por static-1: se guarda el título')
    assert.equal(row().content, contenido, '2.º PATCH por static-1: el contenido del 1.º NO se pierde')

    assert.equal((await call('PATCH', String(row().id), { excerpt: 'Extracto editado' })).status, 200)
    assert.equal(row().content, contenido, 'PATCH por id numérico: conserva el contenido')
    assert.equal(row().title, 'Título editado por la API', 'PATCH por id numérico: conserva el título')

    const page = await service.getPublicBlogArticleBySlug(slug, 'entrenamiento-y-energia-fisica')
    assert.equal(page?.title, 'Título editado por la API', 'La página pública muestra el título editado')
    assert.equal(page?.content, contenido, 'La página pública muestra el contenido editado')

    assert.equal((await call('DELETE', 'static-1')).status, 200)
    assert.equal(row().status, 'paused', 'DELETE por static-1 lo pausa')
    assert.equal(row().content, contenido, 'DELETE por static-1 no devuelve el contenido al del código')
    assert.equal(row().title, 'Título editado por la API', 'DELETE por static-1 conserva el título')
    assert.equal(store.rows.filter((r) => r.slug === slug).length, 1, 'Una sola fila por slug')
    delete process.env.BLOG_AGENT_API_KEY
  }

  console.log('Static blog articles: DB status hides them everywhere; the 2 retired ones redirect with 308; repeated API edits add up')
}

runStaticOverrideTest().then(
  () => process.exit(0),
  (error) => {
    console.error(error)
    process.exit(1)
  },
)
