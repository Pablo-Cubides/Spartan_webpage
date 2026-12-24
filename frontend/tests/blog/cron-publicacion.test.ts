import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

/**
 * Cron diario de publicación (lib/blog/cron-publicacion.ts, /api/cron/publicar-programados, vercel.json «5 13 * * *»).
 * Con el reloj fijado: antes de que un artículo programado salga no hay nada que revalidar; en cuanto sale (y durante
 * 26 h) se revalidan exactamente su página, su categoría, /blog, la portada, su autor, el sitemap y los llms; después,
 * nada. La ruta exige CRON_SECRET. La revalidación se sustituye por un registro de llamadas.
 */
const FILE = `---
title: Artículo programado para el 11 de enero
category_slug: estilo-y-presencia
status: scheduled
published_at: 2027-01-11
excerpt: Extracto de un artículo que sale el 11 de enero de 2027 a las 08:00 de Bogotá, para la prueba del cron.
cover_image: /og/triarvon-default.jpg
author: Andrés Guerrero
---
Texto.
`
const SLUG = 'articulo-programado-cron'
const EXPECTED_PATHS = [
  '/',
  '/blog',
  '/seo/sitemap',
  '/seo/llms',
  '/seo/llms-full',
  '/blog/estilo-y-presencia',
  `/blog/estilo-y-presencia/${SLUG}`,
  '/autor/andres-guerrero',
]

async function run() {
  process.env.DATABASE_URL = 'postgresql://nadie:nada@127.0.0.1:1/sin_bd'
  ;(globalThis as { __prisma?: unknown }).__prisma = new Proxy({}, {
    get: () => new Proxy({}, { get: () => async () => { throw new Error('BD inaccesible en el test') } }),
  })
  const { posts, toBlogPost } = await import('../../src/lib/blog/static-data')
  const { toStoredArticle } = await import('../../src/lib/blog/articulo-md')
  const cron = await import('../../src/lib/blog/cron-publicacion')

  const spy = () => {
    const calls = { paths: [] as string[], tags: [] as string[] }
    return { calls, revalidate: { path: (p: string) => calls.paths.push(p), tag: (t: string) => calls.tags.push(t) } }
  }
  const at = (iso: string) => {
    const s = spy()
    return { result: cron.runPublishCron(Date.parse(iso), s.revalidate), calls: s.calls }
  }

  // 1. Con los artículos de hoy (el más reciente es del 14-dic): nada que revalidar, ni una llamada
  const today = at('2026-12-24T13:05:00Z')
  assert.deepEqual(today.result, { published: [], revalidated: [] }, 'Sin artículos nuevos: no hace nada')
  assert.deepEqual(today.calls, { paths: [], tags: [] }, 'Sin artículos nuevos: no revalida nada (no gasta CPU)')

  // 2. Un artículo con solo la fecha (2027-01-11 = 13:00Z)
  posts.push(toBlogPost(toStoredArticle(SLUG, FILE)))
  const before = at('2027-01-11T12:59:59Z')
  assert.deepEqual(before.calls, { paths: [], tags: [] }, '12:59:59Z (07:59:59 en Bogotá): todavía no ha salido, nada que revalidar')
  for (const iso of ['2027-01-11T13:00:00Z', '2027-01-11T13:05:00Z', '2027-01-11T13:59:59Z']) {
    const after = at(iso)
    assert.deepEqual(after.result.published, [`/blog/estilo-y-presencia/${SLUG}`], `${iso}: el artículo acaba de salir`)
    assert.deepEqual([...after.calls.paths].sort(), [...EXPECTED_PATHS].sort(), `${iso}: revalida exactamente esas rutas`)
    assert.equal(after.calls.paths.length, EXPECTED_PATHS.length, `${iso}: cada ruta una vez`)
    assert.deepEqual(after.calls.tags, ['blog'], `${iso}: y la caché de datos del blog, una vez`)
  }
  // El cron de Hobby puede saltarse un día: 26 h de margen; pasado eso, ya no
  assert.equal(at('2027-01-12T14:59:59Z').calls.paths.length, EXPECTED_PATHS.length, '25 h 59 min después: todavía revalida')
  assert.deepEqual(at('2027-01-12T15:00:00Z').calls, { paths: [], tags: [] }, '26 h después: ya no')
  // Un pausado o borrador con fecha cumplida no cuenta
  const paused = posts.find((p) => p.slug === SLUG)!
  paused.status = 'paused'
  assert.deepEqual(at('2027-01-11T13:05:00Z').calls, { paths: [], tags: [] }, 'Pausado: nada')
  paused.status = 'scheduled'

  // 404 de un artículo que aún no ha salido: se guarda 60 s y no 6 h (solo para artículos que van a salir)
  const service = await import('../../src/lib/blog/service')
  const before13 = Date.parse('2027-01-11T12:59:59Z')
  assert.equal(service.UPCOMING_NOT_FOUND_REVALIDATE, 60)
  assert.equal(service.isUpcomingArticle(SLUG, 'estilo-y-presencia', before13), true, 'Programado antes de su hora: sí')
  assert.equal(service.isUpcomingArticle(SLUG, 'estilo-y-presencia', Date.parse('2027-01-11T13:00:00Z')), false, 'Ya salió: no')
  assert.equal(service.isUpcomingArticle(SLUG, 'disciplina-y-mentalidad', before13), false, 'Otra categoría: no (404 normal)')
  assert.equal(service.isUpcomingArticle('no-existe', 'estilo-y-presencia', before13), false, 'URL que no existe: no (404 de 6 h)')
  paused.status = 'paused'
  assert.equal(service.isUpcomingArticle(SLUG, 'estilo-y-presencia', before13), false, 'Pausado: no')
  paused.status = 'scheduled'
  const page = readFileSync(path.join(process.cwd(), 'src/app/blog/[category]/[slug]/page.tsx'), 'utf8')
  assert.match(page, /await shortenUpcomingNotFoundCache\(slug, category\);\s*notFound\(\);/, 'La página acorta la caché justo antes del 404')

  // 3. La ruta: sin CRON_SECRET, 500; sin la cabecera o con otra, 401; con ella, 200 y el resultado
  const { GET } = await import('../../src/app/api/cron/publicar-programados/route')
  const call = (auth?: string) => GET(new Request('http://localhost/api/cron/publicar-programados', { headers: auth ? { authorization: auth } : {} }))
  const realNow = Date.now
  Date.now = () => Date.parse('2026-12-24T13:05:00Z')
  try {
    delete process.env.CRON_SECRET
    assert.equal((await call('Bearer x')).status, 500, 'Sin CRON_SECRET: 500 y no hace nada')
    // Secretos generados en cada ejecución: ningún valor fijo en el repositorio
    const secret = randomBytes(24).toString('hex')
    const other = randomBytes(24).toString('hex')
    process.env.CRON_SECRET = secret
    assert.equal((await call()).status, 401, 'Sin cabecera: 401')
    assert.equal((await call(`Bearer ${other}`)).status, 401, 'Otro secreto: 401')
    assert.equal((await call(secret)).status, 401, 'Sin «Bearer»: 401')
    const ok = await call(`Bearer ${secret}`)
    assert.equal(ok.status, 200, 'Con el secreto: 200')
    assert.deepEqual(await ok.json(), { published: [], revalidated: [] })
  } finally {
    Date.now = realNow
    delete process.env.CRON_SECRET
  }

  // 4. vercel.json: el cron diario, junto al que ya había (Hobby: hasta 100 por proyecto, uno al día cada uno)
  const vercel = JSON.parse(readFileSync(path.join(process.cwd(), 'vercel.json'), 'utf8')) as { crons: Array<{ path: string; schedule: string }> }
  assert.deepEqual(vercel.crons.find((c) => c.path === '/api/cron/publicar-programados'), { path: '/api/cron/publicar-programados', schedule: '5 13 * * *' })
  assert.ok(vercel.crons.some((c) => c.path === '/api/cron/purge-asesor-images'), 'El cron que ya había sigue')
  for (const c of vercel.crons) assert.ok(existsSync(path.join(process.cwd(), 'src/app', c.path, 'route.ts')), `${c.path}: la ruta existe`)

  console.log('Publish cron: nothing to revalidate before 13:00Z; exactly the article, its category, /blog, /, its author, sitemap and llms from 13:00Z for 26 h; route needs CRON_SECRET')
}

run().then(
  () => process.exit(0),
  (error) => {
    console.error(error)
    process.exit(1)
  },
)
