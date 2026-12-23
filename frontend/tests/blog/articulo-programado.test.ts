import assert from 'node:assert/strict'

/**
 * Un artículo con fecha futura, escrito como lo hará Socio (un .md con solo la fecha, «published_at: 2027-01-11»), no
 * aparece en NINGUNA parte antes de las 08:00 de Bogotá de ese día (13:00 UTC) y aparece en todas a partir de esa hora,
 * sin desplegar: la URL se genera al pedirla (dynamicParams) y las páginas se regeneran cada 6 h como mucho.
 * Superficies: la URL del artículo (404), generateStaticParams, el listado de /blog y la portada, la categoría, los
 * relacionados de otro artículo de la misma categoría, el sitemap, llms.txt, llms-full.txt y GET /api/blog.
 * El reloj se fija con Date.now; la BD es un objeto que falla en cualquier acceso.
 */
const FILE = `---
title: Artículo programado para el 11 de enero
category_slug: estilo-y-presencia
status: scheduled
published_at: 2027-01-11
excerpt: Extracto de un artículo que sale el 11 de enero de 2027 a las 08:00 de Bogotá, para la prueba.
cover_image: https://res.cloudinary.com/lv3hwy1f/image/upload/v1/articulos/triarvon/prueba.jpg
keywords: prueba programada
author: Andrés Guerrero
---
## Once de enero

Texto del artículo programado.
`
const SLUG = 'articulo-programado-11-enero'
const CATEGORY = 'estilo-y-presencia'

async function run() {
  process.env.DATABASE_URL = 'postgresql://nadie:nada@127.0.0.1:1/sin_bd'
  ;(globalThis as { __prisma?: unknown }).__prisma = new Proxy({}, {
    get: () => new Proxy({}, { get: () => async () => { throw new Error('BD inaccesible en el test') } }),
  })
  const realNow = Date.now
  const setNow = (iso: string) => { Date.now = () => Date.parse(iso) }

  const { posts, toBlogPost } = await import('../../src/lib/blog/static-data')
  const { toStoredArticle } = await import('../../src/lib/blog/articulo-md')
  const { validateArticles } = await import('../../src/lib/blog/validar-articulos')
  const service = await import('../../src/lib/blog/service')
  const { buildSitemapXml } = await import('../../src/lib/seo/sitemap')
  const { buildLlmsTxt } = await import('../../src/lib/seo/llms')
  const articlePage = await import('../../src/app/blog/[category]/[slug]/page')
  const apiBlog = await import('../../src/app/api/blog/route')
  const { NextRequest } = await import('next/server')

  assert.deepEqual(validateArticles([{ file: `${SLUG}.md`, raw: FILE }]), [], 'El archivo de prueba pasa el validador')
  posts.push(toBlogPost(toStoredArticle(SLUG, FILE)))
  const neighbour = posts.find((p) => p.category_slug === CATEGORY && p.slug !== SLUG)!

  const apiSlugs = async (query: string) => {
    const response = await apiBlog.GET(new NextRequest(`http://localhost/api/blog?${query}`))
    assert.equal(response.status, 200)
    return ((await response.json()) as { posts: Array<{ slug: string }> }).posts.map((p) => p.slug)
  }
  const surfaces = async () => {
    const related = (await service.getPublicBlogArticles(CATEGORY)).filter((p) => p.slug !== neighbour.slug).slice(0, 3)
    return {
      url: (await service.getPublicBlogArticleBySlug(SLUG, CATEGORY)) !== null,
      staticParams: (await articlePage.generateStaticParams()).some((p) => p.slug === SLUG),
      blogList: (await service.getPublicBlogArticles()).some((a) => a.slug === SLUG),
      category: (await service.getPublicBlogArticles(CATEGORY)).some((a) => a.slug === SLUG),
      related: related.some((a) => a.slug === SLUG),
      sitemap: (await buildSitemapXml()).includes(`/${SLUG}<`),
      llms: (await buildLlmsTxt()).includes(`/${SLUG})`),
      llmsFull: (await buildLlmsTxt({ full: true })).includes(`/${SLUG}\n`),
      apiBlog: (await apiSlugs('limit=50')).includes(SLUG),
      apiBlogCategory: (await apiSlugs(`category=${CATEGORY}&limit=50`)).includes(SLUG),
    }
  }
  const everywhere = (value: boolean) => ({
    url: value, staticParams: value, blogList: value, category: value, related: value,
    sitemap: value, llms: value, llmsFull: value, apiBlog: value, apiBlogCategory: value,
  })

  try {
    setNow('2026-12-23T15:00:00Z')
    assert.deepEqual(await surfaces(), everywhere(false), 'Hoy (23-dic-2026): en ninguna parte; su URL da 404')
    setNow('2027-01-11T12:59:59Z')
    assert.deepEqual(await surfaces(), everywhere(false), '11-ene 07:59:59 en Bogotá (12:59:59Z): todavía en ninguna parte')
    setNow('2027-01-11T13:00:00Z')
    assert.deepEqual(await surfaces(), everywhere(true), '11-ene 08:00 en Bogotá (13:00Z): en todas partes')
    // Es el más reciente: encabeza el listado y los relacionados de su categoría
    assert.equal((await service.getPublicBlogArticles())[0].slug, SLUG, 'Encabeza el listado del blog')
  } finally {
    Date.now = realNow
  }

  // Sin desplegar: la URL nueva se genera a la primera petición y todo se regenera cada 6 h como mucho
  assert.equal(articlePage.dynamicParams, true, 'artículo: dynamicParams')
  assert.equal(articlePage.revalidate, 21600, 'artículo: cada 6 h')

  console.log('Scheduled article (date only): absent everywhere until 2027-01-11 13:00Z (08:00 Bogotá), present everywhere from then; no deploy needed')
}

run().then(
  () => process.exit(0),
  (error) => {
    console.error(error)
    process.exit(1)
  },
)
