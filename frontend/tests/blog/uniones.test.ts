import assert from 'node:assert/strict'

/**
 * Uniones del 22-dic-2026 (docs/specs/blog-publish/spec.md): 6 orígenes redirigen con 308 a su destino en un solo salto,
 * salen de listados, página, sitemap y llms, y los enlaces internos a URL retiradas se pintan ya apuntando al destino sin
 * tocar el texto guardado. Se ejecuta el código real del servicio, el sitemap, llms y next.config; solo la BD es un
 * almacén en memoria con la interfaz de prisma.blogPost (lo público ya no la lee: sale del código). Proceso aparte
 * (run-all) porque fija global.__prisma.
 */

type Row = Record<string, unknown> & { id: number; slug: string }

function project(row: Row, select?: Record<string, unknown>) {
  if (!select) return { ...row }
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(select)) if (key in row) out[key] = row[key]
  return out
}

const MERGES = [
  ['/blog/entrenamiento-y-energia-fisica/entrenamiento-de-fuerza-hombres-40-anos-guia-para-ganar-musculo-sin-lesionarte', '/blog/entrenamiento-y-energia-fisica/entrenamiento-fuerza-hombres-40-anos'],
  ['/blog/mentalidad-y-disciplina/como-construir-una-rutina-de-manana-masculina-en-5-pasos-que-si-puedas-cumplir', '/blog/productividad-y-gestion-del-tiempo/rutina-matutina-inquebrantable'],
  ['/blog/mentalidad-y-disciplina/rutina-matutina-hombres-productivos', '/blog/productividad-y-gestion-del-tiempo/rutina-matutina-inquebrantable'],
  ['/blog/mentalidad-y-disciplina/como-dejar-de-procrastinar-trabajo-remoto', '/blog/mentalidad-y-disciplina/como-vencer-procrastinacion-hombres'],
  ['/blog/mentalidad-y-disciplina/el-sistema-spartan-de-disciplina-como-ser-constante-cuando-se-acaba-la-motivacion', '/blog/mentalidad-y-disciplina/disciplina-mental-como-espartano'],
  ['/blog/mentalidad-y-disciplina/como-proyectar-seguridad-al-hablar', '/blog/mentalidad-y-disciplina/regla-7-38-55-comunicacion-seguridad-voz'],
] as const

// Redirecciones antiguas que apuntaban a un origen: ahora van directas al destino final
const OLD_CHAINS = [
  ['/blog/mentalidad-y-disciplina/como-ser-mas-disciplinado-en-la-vida', '/blog/mentalidad-y-disciplina/disciplina-mental-como-espartano'],
  ['/blog/mentalidad-y-disciplina/rutina-de-manana-para-hombres-exitosos', '/blog/productividad-y-gestion-del-tiempo/rutina-matutina-inquebrantable'],
  ['/blog/mentalidad-y-disciplina/c-mo-construir-una-rutina-de-ma-ana-masculina-en-5-pasos-que-s-puedas-cumplir', '/blog/productividad-y-gestion-del-tiempo/rutina-matutina-inquebrantable'],
  ['/blog/entrenamiento-y-energia-fisica/entrenamiento-de-fuerza-hombres-40-a-os-gu-a-para-ganar-m-sculo-sin-lesionarte', '/blog/entrenamiento-y-energia-fisica/entrenamiento-fuerza-hombres-40-anos'],
  ['/blog/mentalidad-y-disciplina/el-sistema-spartan-de-disciplina-c-mo-ser-constante-cuando-se-acaba-la-motivaci-n', '/blog/mentalidad-y-disciplina/disciplina-mental-como-espartano'],
] as const

const split = (url: string) => {
  const [, , category, slug] = url.split('/')
  return { category, slug }
}

async function run() {
  process.env.DATABASE_URL = 'postgresql://memory:memory@127.0.0.1:1/blog_uniones_test'
  delete process.env.VERCEL
  const rows: Row[] = []
  let nextId = 2000
  const blogPost = {
    async findMany(args: { select?: Record<string, unknown>; where?: { id?: { in?: number[] } } } = {}) {
      const ids = args.where?.id?.in
      return rows.filter((row) => !ids || ids.includes(row.id)).map((row) => project(row, args.select))
    },
    async findUnique({ where, select }: { where: { slug: string }; select?: Record<string, unknown> }) {
      const row = rows.find((r) => r.slug === where.slug)
      return row ? project(row, select) : null
    },
  }
  ;(globalThis as { __prisma?: unknown }).__prisma = { blogPost }
  const addRow = (url: string, content: string) => {
    const { category, slug } = split(url)
    rows.push({
      id: nextId++, slug, title: `Título ${slug}`, content, excerpt: 'Extracto', category_slug: category,
      keywords: [], author_name: 'Andrés Guerrero', source: 'agent', status: 'published', reading_time: '5 min',
      is_published: true, published_at: new Date('2026-01-10T00:00:00Z'), created_at: new Date('2026-01-10T00:00:00Z'),
    })
  }

  // Un artículo "congelado" que enlaza a orígenes de varias formas
  const frozenUrl = '/blog/mentalidad-y-disciplina/articulo-congelado-con-enlaces'
  const frozenContent = [
    '## Enlaces',
    'Relativo: [rutina](/blog/mentalidad-y-disciplina/rutina-matutina-hombres-productivos).',
    'Absoluto con barra y ancla: [rutina 2](https://www.triarvon.com/blog/mentalidad-y-disciplina/rutina-matutina-hombres-productivos/#paso-1).',
    'Con título y query: [spartan](/blog/mentalidad-y-disciplina/el-sistema-spartan-de-disciplina-como-ser-constante-cuando-se-acaba-la-motivacion?utm=x "Sistema").',
    'HTML: <a href="/blog/mentalidad-y-disciplina/como-proyectar-seguridad-al-hablar">voz</a>.',
    'Cadena antigua: [disciplina](/blog/mentalidad-y-disciplina/como-ser-mas-disciplinado-en-la-vida).',
    'Normal: [procrastinación](/blog/mentalidad-y-disciplina/como-vencer-procrastinacion-hombres).',
    'Externo con la misma ruta: [otro](https://ejemplo.com/blog/mentalidad-y-disciplina/rutina-matutina-hombres-productivos).',
    'Ancla local: [arriba](#enlaces).',
  ].join('\n\n')
  for (const [from, to] of MERGES) {
    if (!rows.some((r) => r.slug === split(from).slug)) addRow(from, `Origen ${from}`)
    if (!rows.some((r) => r.slug === split(to).slug) && split(to).slug !== 'entrenamiento-fuerza-hombres-40-anos') addRow(to, `Destino ${to}`)
  }

  const service = await import('../../src/lib/blog/service')
  // El artículo congelado es uno del código (la fuente de lo público), añadido en memoria
  const { posts } = await import('../../src/lib/blog/static-data')
  posts.push({
    id: 999999, slug: split(frozenUrl).slug, title: 'Artículo congelado', excerpt: 'Extracto', content: frozenContent,
    published_at: '2026-01-10T00:00:00.000Z', category_slug: 'mentalidad-y-disciplina', keywords: [], status: 'published',
    author: { name: 'Andrés Guerrero' },
  })
  const { ARTICLE_REDIRECTS, isRetiredSlug } = await import('../../src/lib/blog/retired')
  const { buildSitemapXml } = await import('../../src/lib/seo/sitemap')
  const { buildLlmsTxt } = await import('../../src/lib/seo/llms')
  const nextConfig = (await import('../../next.config')).default
  const redirects = await (nextConfig.redirects as () => Promise<Array<{ source: string; destination: string; permanent?: boolean }>>)()
  const bySource = new Map(redirects.map((r) => [r.source, r]))

  // 1. Las 6 uniones y las cadenas antiguas: 308 directo al destino final
  for (const [from, to] of [...MERGES, ...OLD_CHAINS]) {
    assert.ok(ARTICLE_REDIRECTS.some((r) => r.from === from && r.to === to), `${from} → ${to} está en ARTICLE_REDIRECTS`)
    const redirect = bySource.get(from)
    assert.equal(redirect?.destination, to, `next.config redirige ${from} a ${to}`)
    assert.equal(redirect?.permanent, true, `${from}: permanent (308)`)
  }
  // 2. Ninguna redirección de next.config lleva a otra redirección (ni 308→308 en todo el sitio)
  for (const r of redirects) {
    assert.ok(!bySource.has(r.destination), `Sin cadena: ${r.source} → ${r.destination} → ${bySource.get(r.destination)?.destination}`)
  }
  // 3. Los destinos siguen publicados (no están retirados)
  for (const [, to] of MERGES) assert.equal(isRetiredSlug(split(to).slug), false, `${to} no está retirado`)

  // 4. Los orígenes salen de listados, categoría, página, sitemap y llms; los destinos siguen
  const publicSlugs = new Set((await service.getPublicBlogArticles()).map((a) => a.slug))
  const sitemap = await buildSitemapXml()
  const llms = await buildLlmsTxt()
  const llmsFull = await buildLlmsTxt({ full: true })
  for (const [from, to] of MERGES) {
    const o = split(from)
    const d = split(to)
    assert.equal(publicSlugs.has(o.slug), false, `${o.slug} no está en el listado`)
    assert.equal((await service.getPublicBlogArticles(o.category)).some((a) => a.slug === o.slug), false, `${o.slug} no está en su categoría`)
    assert.equal(await service.getPublicBlogArticleBySlug(o.slug, o.category), null, `${o.slug} no tiene página`)
    assert.ok(!sitemap.includes(`/${o.slug}<`), `${o.slug} no está en el sitemap`)
    assert.ok(!llms.includes(`/${o.slug})`), `${o.slug} no está en llms.txt`)
    assert.ok(!llmsFull.includes(`triarvon.com${from}`) && !llmsFull.includes(`(${from})`), `${o.slug} no está en llms-full.txt`)
    assert.equal(publicSlugs.has(d.slug), true, `${d.slug} sigue en el listado`)
    assert.ok(sitemap.includes(`${to}<`), `${d.slug} sigue en el sitemap`)
  }

  // 5. Enlaces internos a URL retiradas: reescritos al pintar, la BD y la API del agente sin cambios
  const { slug: frozenSlug } = split(frozenUrl)
  const page = await service.getPublicBlogArticleBySlug(frozenSlug, 'mentalidad-y-disciplina')
  assert.ok(page, 'El artículo congelado se publica')
  const html = page.content
  const RM = '/blog/productividad-y-gestion-del-tiempo/rutina-matutina-inquebrantable'
  assert.ok(html.includes(`[rutina](${RM})`), 'Relativo → destino')
  assert.ok(html.includes(`[rutina 2](https://www.triarvon.com${RM})`), 'Absoluto con barra y ancla → destino (mismo origen, sin el ancla vieja)')
  assert.ok(html.includes('[spartan](/blog/mentalidad-y-disciplina/disciplina-mental-como-espartano?utm=x "Sistema")'), 'Con título y query → destino (conserva query y título)')
  assert.ok(html.includes('<a href="/blog/mentalidad-y-disciplina/regla-7-38-55-comunicacion-seguridad-voz">'), 'href HTML → destino')
  assert.ok(html.includes('[disciplina](/blog/mentalidad-y-disciplina/disciplina-mental-como-espartano)'), 'Redirección antigua → destino final')
  assert.ok(html.includes('[procrastinación](/blog/mentalidad-y-disciplina/como-vencer-procrastinacion-hombres)'), 'Enlace normal sin cambios')
  assert.ok(html.includes('[otro](https://ejemplo.com/blog/mentalidad-y-disciplina/rutina-matutina-hombres-productivos)'), 'Otro dominio sin cambios')
  assert.ok(html.includes('[arriba](#enlaces)'), 'Ancla local sin cambios')
  for (const [from] of MERGES) assert.ok(!html.includes(`(${from})`), `La página no enlaza a ${from}`)

  assert.equal(posts.find((p) => p.slug === frozenSlug)?.content, frozenContent, 'El texto guardado en el código no cambia')
  const admin = await service.getAdminArticles()
  assert.equal(admin.find((a) => a.slug === frozenSlug)?.content, frozenContent, 'La API del agente devuelve el contenido guardado, sin reescribir')
  assert.ok(llmsFull.includes(`[rutina](${RM})`), 'llms-full.txt también lleva el enlace al destino')
  assert.ok(!llmsFull.includes('(/blog/mentalidad-y-disciplina/rutina-matutina-hombres-productivos)'), 'llms-full.txt sin el enlace viejo')

  console.log('Blog merges (22-dic): 6 redirects 308 in one hop, origins out of lists/sitemap/llms, retired links rewritten on render')
}

run().then(
  () => process.exit(0),
  (error) => {
    console.error(error)
    process.exit(1)
  },
)
