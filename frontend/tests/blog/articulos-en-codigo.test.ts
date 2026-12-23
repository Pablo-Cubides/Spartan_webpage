import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import path from 'node:path'

/**
 * Artículos en el código (23-dic-2026; Supabase corta el tráfico hasta el 18-ene-2027; docs/specs/blog-publish/spec.md):
 * - src/content/blog/ tiene un archivo .md por artículo: los 30 publicados que estaban en el sitemap de producción;
 * - generateStaticParams, los listados, el artículo, el sitemap y llms salen de ahí sin consultar la BD;
 * - el estado y la fecha salen del código: un artículo con fecha futura queda fuera y aparece solo al llegar su fecha
 *   (dynamicParams y revalidación de 6 h como mucho), sin desplegar.
 * La BD es un objeto que falla en cualquier acceso: si algo público la consultara, el test fallaría.
 */
const EXPECTED = ["mentalidad-y-disciplina/como-usar-la-prima-de-diciembre","entrenamiento-y-energia-fisica/entrenar-en-diciembre-fiestas","mentalidad-y-disciplina/como-proyectar-liderazgo-primeros-90-dias","estilo-y-presencia/barba-segun-forma-de-rostro","mentalidad-y-disciplina/como-mejorar-la-postura-hombre","entrenamiento-y-energia-fisica/entrenamiento-de-fuerza-en-casa-sin-gimnasio","estilo-y-presencia/disfraces-halloween-hombre-ideas","estilo-y-presencia/estilo-masculino-bogota","estilo-y-presencia/guia-moda-masculina-colombia-estilo-elegancia-clima","mentalidad-y-disciplina/regla-7-38-55-comunicacion-seguridad-voz","entrenamiento-y-energia-fisica/entrenamiento-fuerza-hombres-40-anos","entrenamiento-y-energia-fisica/rutina-corta-ejercicios-hombres-sin-tiempo","entrenamiento-y-energia-fisica/mejores-suplementos-gimnasio-hombres-principiantes","estilo-y-presencia/ropa-oficina-hombre-casual-elegante","estilo-y-presencia/como-combinar-zapatillas-con-ropa-formal-hombre","productividad-y-gestion-del-tiempo/trabajo-profundo-deep-work-como-lograr-en-2-horas-lo-que-antes-hacias-en-8","productividad-y-gestion-del-tiempo/rutina-de-noche-para-dormir-mejor-el-protocolo-para-apagar-tu-cerebro","mentalidad-y-disciplina/la-soledad-masculina-por-que-necesitas-un-circulo-de-hierro-y-como-crearlo","mentalidad-y-disciplina/la-regla-de-los-5-segundos-para-controlar-la-ira-y-el-estres-en-el-trabajo","productividad-y-gestion-del-tiempo/como-usar-chatgpt-o-ia-para-hacer-tu-trabajo-aburrido-en-la-mitad-de-tiempo","estilo-y-presencia/barba-de-3-dias-vs-barba-completa-cual-te-favorece-segun-tu-tipo-de-cara","productividad-y-gestion-del-tiempo/rutina-matutina-inquebrantable","productividad-y-gestion-del-tiempo/productivo-trabajando-desde-casa","mentalidad-y-disciplina/habitos-diarios-hombres-exitosos","productividad-y-gestion-del-tiempo/gestion-del-tiempo-como-ceo","mentalidad-y-disciplina/disciplina-mental-como-espartano","mentalidad-y-disciplina/desarrollar-resiliencia-mental","mentalidad-y-disciplina/como-vencer-procrastinacion-hombres","estilo-y-presencia/color-cabello-hombre-segun-tono-piel","mentalidad-y-disciplina/coach-espartano-ia-coaching-personalizado-transformacion-masculina-mentalidad-y-disciplina"] as const

async function run() {
  process.env.DATABASE_URL = 'postgresql://nadie:nada@127.0.0.1:1/sin_bd'
  const dbAccesses: string[] = []
  ;(globalThis as { __prisma?: unknown }).__prisma = new Proxy({}, {
    get(_target, model) {
      return new Proxy({}, {
        get(_t, op) {
          return async () => {
            dbAccesses.push(`${String(model)}.${String(op)}`)
            throw new Error('BD inaccesible en el test')
          }
        },
      })
    },
  })

  // 1. El archivo: los 30 del sitemap, completos y coherentes
  const { categories, posts, storedArticles: file } = await import('../../src/lib/blog/static-data')
  const { isRetiredSlug } = await import('../../src/lib/blog/retired')
  assert.deepEqual(file.map((a) => `${a.category_slug}/${a.slug}`).sort(), [...EXPECTED].sort(), 'Exactamente los 30 artículos del sitemap de producción')
  // Y en el mismo orden que tenían en articulos.json (los 18 con fecha 2025-12-14 incluidos): listados, sitemap y llms no cambian
  assert.deepEqual(file.map((a) => `${a.category_slug}/${a.slug}`), EXPECTED, 'Mismo orden que en articulos.json')
  assert.equal(new Set(file.map((a) => a.id)).size, 30, 'ids únicos (los de su fila en la BD)')
  const categorySlugs = new Set(categories.map((c) => c.slug))
  for (const a of posts) {
    assert.equal(a.status, 'published', `${a.slug}: publicado (ni borradores ni pausados en el repositorio)`)
    assert.ok(categorySlugs.has(a.category_slug), `${a.slug}: categoría existente`)
    assert.equal(isRetiredSlug(a.slug), false, `${a.slug}: no es una URL retirada`)
    assert.ok(a.title.length > 10 && a.excerpt.length > 50, `${a.slug}: título y extracto (meta description)`)
    assert.ok(a.content.length > 2000, `${a.slug}: contenido completo`)
    assert.ok(!Number.isNaN(Date.parse(a.published_at)), `${a.slug}: fecha de publicación`)
    assert.ok(a.updated_at && Date.parse(a.updated_at) >= Date.parse(a.published_at), `${a.slug}: última modificación real, no anterior a la publicación`)
    assert.ok(a.cover_image && (a.cover_image.startsWith('https://res.cloudinary.com/') || a.cover_image === '/og/triarvon-default.jpg'), `${a.slug}: portada (la suya en Cloudinary o la por defecto)`)
    assert.equal(a.author.name, 'Andrés Guerrero')
  }

  // 2. Lo público sale del código sin tocar la BD (generateStaticParams incluido)
  const service = await import('../../src/lib/blog/service')
  const { buildSitemapXml } = await import('../../src/lib/seo/sitemap')
  const { buildLlmsTxt } = await import('../../src/lib/seo/llms')
  const articlePage = await import('../../src/app/blog/[category]/[slug]/page')
  const params = await articlePage.generateStaticParams()
  assert.deepEqual(params.map((p) => `${p.category}/${p.slug}`).sort(), [...EXPECTED].sort(), 'generateStaticParams: los 30')
  const sitemap = await buildSitemapXml()
  const llms = await buildLlmsTxt()
  for (const url of EXPECTED) {
    assert.ok(sitemap.includes(`<loc>https://www.triarvon.com/blog/${url}</loc>`), `${url} en el sitemap`)
    assert.ok(llms.includes(`(https://www.triarvon.com/blog/${url})`), `${url} en llms.txt`)
  }
  const [category, slug] = EXPECTED[0].split('/')
  assert.equal((await service.getPublicBlogArticleBySlug(slug, category))?.slug, slug)
  assert.deepEqual(dbAccesses, [], 'Ninguna lectura pública consultó la BD')
  // El artículo sin portada propia (decisión 23-dic): la por defecto, que existe, y en el schema como URL absoluta
  const coach = posts.find((p) => p.slug.startsWith('coach-espartano-ia-'))!
  assert.equal(coach.cover_image, service.DEFAULT_BLOG_COVER)
  assert.ok(existsSync(path.join(process.cwd(), 'public', service.DEFAULT_BLOG_COVER)), 'la portada por defecto existe en public/')
  const { generateBlogPostingSchema } = await import('../../src/lib/blog/schema-generator')
  const coachSchema = generateBlogPostingSchema((await service.getPublicBlogArticleBySlug(coach.slug, coach.category_slug)) as unknown as Record<string, unknown>, { baseUrl: 'https://www.triarvon.com', siteName: 'Triarvon', siteImage: 'x' }) as unknown as { image: string[] }
  assert.deepEqual(coachSchema.image, ['https://www.triarvon.com/og/triarvon-default.jpg'], 'schema: portada por defecto como URL absoluta')

  // 3. Fecha futura: fuera de todo hasta su fecha; al llegar, aparece solo (sin desplegar)
  const future = {
    id: 999001, slug: 'articulo-programado-prueba', title: 'Artículo programado de prueba', excerpt: 'Extracto de un artículo que todavía no se publica, para la prueba.',
    content: '## Programado\n\nTexto.', published_at: new Date(Date.now() + 2 * 3600 * 1000).toISOString(), category_slug: 'estilo-y-presencia',
    keywords: [], status: 'published' as const, author: { name: 'Andrés Guerrero' },
  }
  posts.push(future)
  const live = async () => ({
    params: (await articlePage.generateStaticParams()).some((p) => p.slug === future.slug),
    page: (await service.getPublicBlogArticleBySlug(future.slug, future.category_slug)) !== null,
    list: (await service.getPublicBlogArticles()).some((a) => a.slug === future.slug),
    sitemap: (await buildSitemapXml()).includes(`/${future.slug}<`),
    llms: (await buildLlmsTxt()).includes(`/${future.slug})`),
  })
  assert.deepEqual(await live(), { params: false, page: false, list: false, sitemap: false, llms: false }, 'Antes de su fecha no está en ningún sitio (la URL da 404)')
  future.published_at = new Date(Date.now() - 1000).toISOString()
  assert.deepEqual(await live(), { params: true, page: true, list: true, sitemap: true, llms: true }, 'Al llegar su fecha está en todas partes')
  // Sin desplegar: la URL nueva se genera a la primera petición (dynamicParams) y las páginas se regeneran en ≤ 6 h
  assert.equal(articlePage.dynamicParams, true, 'artículo: dynamicParams (una URL que no estaba en el build se genera al pedirla)')
  const pages = {
    'artículo': articlePage.revalidate,
    categoría: (await import('../../src/app/blog/[category]/page')).revalidate,
    '/blog': (await import('../../src/app/blog/page')).revalidate,
    portada: (await import('../../src/app/page')).revalidate,
    sitemap: (await import('../../src/app/seo/sitemap/route')).revalidate,
    llms: (await import('../../src/app/seo/llms/route')).revalidate,
    'llms-full': (await import('../../src/app/seo/llms-full/route')).revalidate,
  }
  for (const [name, seconds] of Object.entries(pages)) assert.ok(typeof seconds === 'number' && seconds === 21600, `${name}: se regenera cada 6 h (${seconds})`)
  // /autor: ISR (antes dinámica, se renderizaba en cada visita); se generan en el build las páginas de AUTHORS
  const authorPage = await import('../../src/app/autor/[slug]/page')
  const { AUTHORS } = await import('../../src/lib/seo/authors')
  assert.equal(authorPage.revalidate, 21600, '/autor: se regenera cada 6 h')
  assert.equal(typeof authorPage.generateStaticParams, 'function', '/autor: generateStaticParams (sin él Next la renderiza en cada visita)')
  assert.deepEqual(await authorPage.generateStaticParams(), Object.keys(AUTHORS).map((slug) => ({ slug })), '/autor: una página por autor')
  // Pausado o borrador en el código: fuera
  future.status = 'paused' as never
  assert.equal((await live()).page, false, 'Pausado en el código: fuera')
  posts.pop()
  assert.deepEqual(dbAccesses, [], 'Tampoco aquí se consultó la BD')

  console.log(`Code articles: ${posts.length} published from src/content/blog/*.md; static params, lists, sitemap and llms without the DB; scheduled ones appear on their date`)
}

run().then(
  () => process.exit(0),
  (error) => {
    console.error(error)
    process.exit(1)
  },
)
