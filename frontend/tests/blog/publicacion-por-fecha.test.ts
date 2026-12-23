import assert from 'node:assert/strict'

/**
 * Publicación por fecha, en hora de Bogotá y sin cron (docs/specs/blog-publish/spec.md), con los artículos del código
 * (src/content/blog/*.md, la fuente de lo público desde #50):
 * - una fecha sin zona horaria es hora de Bogotá (America/Bogota, UTC-5): «2027-01-11» sale a las 08:00 de Bogotá (13:00 UTC); con hora, a esa hora de Bogotá;
 * - «scheduled» con fecha pasada está en línea igual que «published»; con fecha futura, «paused» o «draft», no;
 * - en las métricas del panel, un «scheduled» con fecha pasada cuenta como publicado.
 * Código real del servicio, del sitemap y de llms; la BD falla en cualquier acceso (lo público no la consulta).
 * Proceso aparte (run-all) porque fija global.__prisma.
 */

async function run() {
  process.env.DATABASE_URL = 'postgresql://nadie:nada@127.0.0.1:1/sin_bd'
  delete process.env.VERCEL
  let dbCalls = 0
  ;(globalThis as { __prisma?: unknown }).__prisma = new Proxy({}, {
    get: () => new Proxy({}, { get: () => async () => { dbCalls++; throw new Error('BD inaccesible en el test') } }),
  })

  const { blogTime, toBlogInstant, BLOG_TIME_ZONE } = await import('../../src/lib/blog/fecha')
  const { posts, toBlogPost } = await import('../../src/lib/blog/static-data')
  const service = await import('../../src/lib/blog/service')
  const { buildSitemapXml } = await import('../../src/lib/seo/sitemap')
  const { buildLlmsTxt } = await import('../../src/lib/seo/llms')
  const { generateBlogPostingSchema } = await import('../../src/lib/blog/schema-generator')

  // 1. Hora de Bogotá. Solo la fecha: 11-ene-2027 08:00 en Bogotá = 13:00 UTC (la hora de las otras marcas)
  assert.equal(BLOG_TIME_ZONE, 'America/Bogota')
  const BOGOTA_8AM = Date.parse('2027-01-11T13:00:00.000Z')
  const BOGOTA_MIDNIGHT = Date.parse('2027-01-11T05:00:00.000Z')
  assert.equal(blogTime('2027-01-11'), BOGOTA_8AM, '«2027-01-11» = 08:00 de Bogotá')
  assert.equal(toBlogInstant('2027-01-11'), '2027-01-11T13:00:00.000Z')
  // Con hora y sin zona: esa hora de Bogotá
  for (const written of ['2027-01-11T00:00', '2027-01-11T00:00:00', '2027-01-11T00:00:00.000']) {
    assert.equal(blogTime(written), BOGOTA_MIDNIGHT, `«${written}» sin zona = 00:00 de Bogotá`)
    assert.equal(toBlogInstant(written), '2027-01-11T05:00:00.000Z')
  }
  // Con zona, se respeta tal cual; julio igual que enero (Colombia no tiene horario de verano)
  assert.equal(blogTime('2027-01-11T00:00:00Z'), Date.parse('2027-01-11T00:00:00Z'), 'Con Z: UTC tal cual')
  assert.equal(blogTime('2027-01-11T00:00:00-05:00'), BOGOTA_MIDNIGHT, 'Con -05:00: tal cual')
  assert.equal(toBlogInstant('2027-07-01T08:30'), '2027-07-01T13:30:00.000Z', 'Julio: también UTC-5')
  assert.equal(toBlogInstant('no es una fecha'), 'no es una fecha', 'Lo que no es fecha queda igual')

  // 2. Un artículo del archivo con «2027-01-11»: aparece exactamente a las 08:00 de Bogotá (13:00 UTC)
  const stored = {
    id: 990001, slug: 'articulo-11-enero-bogota', category_slug: 'estilo-y-presencia', status: 'published' as const,
    published_at: '2027-01-11', updated_at: '2027-01-11', title: 'Artículo del 11 de enero',
    excerpt: 'Extracto del artículo que sale el 11 de enero a las 08:00 de Bogotá, para la prueba.',
    keywords: [], author: 'Andrés Guerrero', content: '## Once de enero\n\nTexto.',
  }
  const post = toBlogPost(stored)
  assert.equal(post.published_at, '2027-01-11T13:00:00.000Z', 'Al cargar: published_at en ISO UTC (08:00 de Bogotá)')
  assert.equal(post.updated_at, '2027-01-11T13:00:00.000Z', 'Al cargar: updated_at en ISO UTC (08:00 de Bogotá)')
  const article = { ...post, status: post.status }
  assert.equal(service.isLiveArticle(article, Date.parse('2027-01-11T12:59:59Z')), false, '12:59:59Z (07:59:59 en Bogotá): todavía no')
  assert.equal(service.isLiveArticle(article, Date.parse('2027-01-11T13:00:00Z')), true, '13:00Z (08:00 en Bogotá): ya sale')
  assert.equal(service.isLiveArticle(article, BOGOTA_MIDNIGHT), false, '00:00 de Bogotá (la regla anterior): ya no sale a esa hora')
  assert.equal(service.isLiveArticle(article, Date.parse('2027-01-11T08:00:00Z')), false, '08:00 UTC (03:00 en Bogotá): no')
  // Aunque la fecha llegue sin convertir (p. ej. editada en memoria), isLiveArticle la lee en hora de Bogotá
  assert.equal(service.isLiveArticle({ ...article, published_at: '2027-01-11' }, BOGOTA_8AM - 1), false)
  assert.equal(service.isLiveArticle({ ...article, published_at: '2027-01-11' }, BOGOTA_8AM), true)
  // El schema lleva la fecha real en UTC
  const schema = generateBlogPostingSchema(post as unknown as Record<string, unknown>, { baseUrl: 'https://www.triarvon.com', siteName: 'Triarvon', siteImage: 'x' }) as unknown as { datePublished: string; dateModified: string }
  assert.equal(schema.datePublished, '2027-01-11T13:00:00.000Z', 'schema: datePublished 08:00 de Bogotá')
  assert.equal(schema.dateModified, '2027-01-11T13:00:00.000Z')

  // 3. Estados con los artículos del código: en todas partes o en ninguna
  const hour = 3600 * 1000
  const iso = (ms: number) => new Date(ms).toISOString()
  const add = (slug: string, status: 'published' | 'scheduled' | 'paused' | 'draft', publishedAt: string) =>
    posts.push(toBlogPost({ ...stored, id: 990100 + posts.length, slug, status, published_at: publishedAt, updated_at: undefined }))
  add('programado-fecha-pasada', 'scheduled', iso(Date.now() - 24 * hour))
  add('programado-fecha-futura', 'scheduled', iso(Date.now() + 24 * hour))
  add('publicado-fecha-futura', 'published', iso(Date.now() + 24 * hour))
  add('pausado-fecha-pasada', 'paused', iso(Date.now() - 24 * hour))
  add('borrador-fecha-pasada', 'draft', iso(Date.now() - 24 * hour))
  // Escrito sin zona, en hora de Bogotá, hace una hora: ya en línea (leído como UTC estaría 5 h en el futuro)
  const bogotaNow = new Date(Date.now() - 5 * hour - hour).toISOString().slice(0, 16)
  add('escrito-en-hora-de-bogota-hace-1h', 'published', bogotaNow)

  const surfaces = async (slug: string) => ({
    list: (await service.getPublicBlogArticles()).some((a) => a.slug === slug),
    category: (await service.getPublicBlogArticles('estilo-y-presencia')).some((a) => a.slug === slug),
    page: (await service.getPublicBlogArticleBySlug(slug, 'estilo-y-presencia')) !== null,
    sitemap: (await buildSitemapXml()).includes(`/${slug}<`),
    llms: (await buildLlmsTxt()).includes(`/${slug})`),
    llmsFull: (await buildLlmsTxt({ full: true })).includes(`/${slug}\n`),
  })
  const yes = { list: true, category: true, page: true, sitemap: true, llms: true, llmsFull: true }
  const no = { list: false, category: false, page: false, sitemap: false, llms: false, llmsFull: false }
  assert.deepEqual(await surfaces('programado-fecha-pasada'), yes, '«scheduled» con fecha pasada: en línea en todas partes')
  assert.deepEqual(await surfaces('escrito-en-hora-de-bogota-hace-1h'), yes, 'Fecha sin zona de hace 1 h en Bogotá: en línea')
  assert.deepEqual(await surfaces('programado-fecha-futura'), no, '«scheduled» con fecha futura: en ninguna parte')
  assert.deepEqual(await surfaces('publicado-fecha-futura'), no, '«published» con fecha futura: en ninguna parte')
  assert.deepEqual(await surfaces('pausado-fecha-pasada'), no, '«paused»: nunca, aunque la fecha haya pasado')
  assert.deepEqual(await surfaces('borrador-fecha-pasada'), no, '«draft»: nunca, aunque la fecha haya pasado')
  assert.equal(dbCalls, 0, 'Lo público no consultó la BD')

  // 4. Métricas del panel: el «scheduled» con fecha pasada cuenta como publicado
  const row = (status: string, ms: number) => ({ status, published_at: iso(ms), source: 'agent' }) as unknown as Parameters<typeof service.computeBlogMetrics>[0][number]
  const metrics = service.computeBlogMetrics([
    row('scheduled', Date.now() - hour), row('published', Date.now() - hour),
    row('scheduled', Date.now() + hour), row('published', Date.now() + hour),
    row('paused', Date.now() - hour), row('draft', Date.now() - hour),
  ])
  assert.deepEqual(
    { published: metrics.published, scheduled: metrics.scheduled, paused: metrics.paused },
    { published: 2, scheduled: 2, paused: 2 },
    'Métricas: publicados 2 (scheduled pasado + published pasado), programados 2 (fechas futuras), pausados 2',
  )

  console.log('Blog publish by date: date only = 08:00 Bogotá (2027-01-11 → 13:00 UTC), undated times are Bogotá time; scheduled with a past date is live; future, paused and draft are not')
}

run().then(
  () => process.exit(0),
  (error) => {
    console.error(error)
    process.exit(1)
  },
)
