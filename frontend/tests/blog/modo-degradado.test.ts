import assert from 'node:assert/strict'
import crypto from 'node:crypto'

/**
 * Modo degradado sin BD (docs/specs/blog-publish/spec.md; Supabase corta el tráfico hasta el 18-ene-2027).
 * Código real: clasificación y circuito (db-availability), manejador de errores de las API, rutas reales del coach,
 * de paquetes de créditos y del webhook de MercadoPago, servicio del blog, sitemap y llms. La BD es un almacén en
 * memoria (global.__prisma) que se puede «caer»: lanza lo mismo que el guardián de Prisma (DbUnavailableError).
 * Firebase (verificación del token por REST) y la API de MercadoPago se simulan con fetch. Proceso aparte (run-all).
 */

const env = process.env as Record<string, string | undefined>

async function run() {
  env.DATABASE_URL = 'postgresql://memory:memory@127.0.0.1:1/modo_degradado_test'
  env.NEXT_PUBLIC_FIREBASE_API_KEY = 'test-only-key'
  env.MERCADOPAGO_WEBHOOK_SECRET = 'mp_local_only'
  env.MERCADOPAGO_ACCESS_TOKEN = 'TEST-local-only'
  delete env.VERCEL
  delete env.NEXT_PHASE

  const availability = await import('../../src/lib/server/db-availability')
  const { DbUnavailableError } = availability

  // ---------- 1. Clasificación: «la BD no responde» frente a errores de la consulta ----------
  const pgTimeout = new Error('timeout exceeded when trying to connect')
  const refused = Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), { code: 'ECONNREFUSED' })
  const pooler = Object.assign(new Error('Tenant or user not found'), { code: 'XX000' })
  const p1001 = Object.assign(new Error("Can't reach database server"), { name: 'PrismaClientKnownRequestError', code: 'P1001' })
  const wrapped = Object.assign(new Error('Driver adapter error'), { cause: refused })
  const unique = Object.assign(new Error('Unique constraint failed'), { name: 'PrismaClientKnownRequestError', code: 'P2002' })
  const validation = Object.assign(new Error('Invalid `prisma.user.findUnique()` invocation'), { name: 'PrismaClientValidationError' })
  for (const [label, error] of [['pg: tiempo de conexión agotado', pgTimeout], ['ECONNREFUSED', refused], ['pooler de Supabase (XX000)', pooler], ['Prisma P1001', p1001], ['causa anidada', wrapped]] as const) {
    assert.equal(availability.isDbUnavailableError(error), true, `BD no disponible: ${label}`)
  }
  assert.equal(availability.isDbUnavailableError(unique), false, 'P2002 (único) es un error de la consulta')
  // Aunque el mensaje tenga palabras de los patrones de caída (aquí, el nombre de un campo), un P2xxx es de la consulta
  const uniqueOnEgressField = Object.assign(new Error('Unique constraint failed on the fields: (`egress_quota_id`)'), { name: 'PrismaClientKnownRequestError', code: 'P2002' })
  assert.equal(availability.isDbUnavailableError(uniqueOnEgressField), false, 'P2002 con «egress»/«quota» en el campo sigue siendo de la consulta')
  const poolTimeout = Object.assign(new Error('Timed out fetching a new connection from the connection pool.'), { name: 'PrismaClientKnownRequestError', code: 'P2024' })
  assert.equal(availability.isDbUnavailableError(poolTimeout), true, 'P2024 (pool agotado) es BD no disponible')
  assert.equal(availability.isDbUnavailableError(validation), false, 'Validación de Prisma es un error de la consulta')
  // Un error de otro servicio con palabras parecidas no es «BD caída» para las API (solo miran lo que sale del guardián)
  assert.equal(availability.isDbDown(new Error('Quota exceeded for Gemini')), false, 'La cuota de Gemini no es «BD caída»')

  // ---------- 2. Circuito: tras un fallo de BD, falla al instante 30 s; los errores de consulta no lo abren ----------
  availability.resetDbCircuit()
  const t0 = 1_000_000
  assert.equal(availability.toDbError(unique, t0), unique, 'Un error de consulta sale tal cual')
  assert.doesNotThrow(() => availability.assertDbCircuitClosed(t0 + 1), 'Un error de consulta no abre el circuito')
  const converted = availability.toDbError(pgTimeout, t0)
  assert.ok(converted instanceof DbUnavailableError && (converted as Error & { cause?: unknown }).cause === pgTimeout, 'Fallo de conexión → DbUnavailableError con la causa')
  assert.throws(() => availability.assertDbCircuitClosed(t0 + 29_000), DbUnavailableError, 'A los 29 s sigue abierto: falla sin consultar')
  assert.doesNotThrow(() => availability.assertDbCircuitClosed(t0 + 30_001), 'A los 30 s se vuelve a intentar')
  availability.resetDbCircuit()

  // ---------- 3. BD en memoria que se puede caer ----------
  let down = false
  const fail = () => {
    if (down) throw new DbUnavailableError('Database unavailable: timeout exceeded when trying to connect')
  }
  const user = { id: 1, uid: 'uid-1', email: 'test@example.invalid', credits: 3, triarvonProfile: null }
  const packages = [{ id: 1, name: 'Básico', credits: 10, price: 4000, currency: 'COP', is_active: true, sort_order: 1 }]
  ;(globalThis as { __prisma?: unknown }).__prisma = {
    blogPost: {
      async findMany() {
        fail()
        return []
      },
      async findUnique() {
        fail()
        return null
      },
    },
    user: {
      async findUnique() {
        fail()
        return user
      },
    },
    creditPackage: {
      async findMany() {
        fail()
        return packages
      },
    },
    purchase: {
      async findUnique() {
        fail()
        return null
      },
      async findFirst() {
        fail()
        return null
      },
    },
  }
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.startsWith('https://identitytoolkit.googleapis.com/')) return Response.json({ users: [{ localId: 'uid-1', email: user.email }] })
    if (url === 'https://api.mercadopago.com/v1/payments/123456') return Response.json({ status: 'approved', external_reference: '77', currency_id: 'COP', transaction_amount: 4000 })
    throw new Error(`fetch no esperado en la prueba: ${url}`)
  }

  try {
    // ---------- 4. API con la BD caída: 503 + Retry-After, sin caché, mensaje legible ----------
    const expect503 = async (label: string, response: Response) => {
      assert.equal(response.status, 503, `${label}: 503`)
      assert.equal(response.headers.get('retry-after'), String(availability.DB_RETRY_AFTER_SECONDS), `${label}: Retry-After`)
      assert.equal(response.headers.get('cache-control'), 'no-store', `${label}: sin caché`)
      const body = await response.json()
      assert.equal(body.message, availability.DB_UNAVAILABLE_MESSAGE, `${label}: mensaje para mostrar`)
    }
    const coaches = await import('../../src/app/herramientas/couch_triarvono/api/coaches/route')
    const packagesRoute = await import('../../src/app/api/credits/packages/route')
    const mpWebhook = await import('../../src/app/api/payments/webhook/route')
    const { NextRequest } = await import('next/server')
    const coachRequest = () => new NextRequest('http://localhost/herramientas/couch_triarvono/api/coaches', { headers: { authorization: 'Bearer token-de-prueba' } })
    const mpRequest = () => {
      const hash = crypto.createHmac('sha256', env.MERCADOPAGO_WEBHOOK_SECRET!).update('id:123456;request-id:request-1;ts:123;').digest('hex')
      return new Request('http://localhost/api/payments/webhook?data.id=123456', { method: 'POST', headers: { 'x-signature': `ts=123,v1=${hash}`, 'x-request-id': 'request-1', 'content-type': 'application/json' }, body: JSON.stringify({ data: { id: '123456' } }) })
    }

    // Control con la BD arriba: las mismas rutas responden con normalidad
    assert.equal((await coaches.GET(coachRequest())).status, 200, 'Coach con la BD arriba: 200')
    assert.equal((await packagesRoute.GET(new NextRequest('http://localhost/api/credits/packages'))).status, 200, 'Paquetes con la BD arriba: 200')

    down = true
    await expect503('Coach (lista de coaches)', await coaches.GET(coachRequest()))
    await expect503('Paquetes de créditos', await packagesRoute.GET(new NextRequest('http://localhost/api/credits/packages')))
    const webhook = await mpWebhook.POST(mpRequest())
    assert.ok(webhook.status >= 500, 'Webhook de MercadoPago con la BD caída: 5xx (MercadoPago reintenta)')
    await expect503('Webhook de MercadoPago', webhook)

    const { extractErrorInfo } = await import('../../src/lib/asesor-estilo/errors')
    const info = extractErrorInfo(new DbUnavailableError())
    assert.deepEqual([info.statusCode, info.code, info.message], [503, 'SERVICE_UNAVAILABLE', availability.DB_UNAVAILABLE_MESSAGE], 'Asesores: 503 con el mensaje')
    const { withDbUnavailable } = await import('../../src/lib/api/error-handler')
    await expect503('Ruta sin withErrorHandler (envuelta)', await withDbUnavailable(async () => { throw new DbUnavailableError() })())
    await assert.rejects(withDbUnavailable(async () => { throw new Error('otro fallo') })(), /otro fallo/, 'Otros errores siguen como antes')
    down = false

    // ---------- 5. Blog: build sin BD → artículos del código; en ejecución → error (Next conserva la copia buena) ----------
    env.NODE_ENV = 'production'
    const service = await import('../../src/lib/blog/service')
    const { buildSitemap } = await import('../../src/lib/seo/sitemap')
    const { buildLlms } = await import('../../src/lib/seo/llms')
    // Con la BD arriba y vacía, la lista pública son exactamente los artículos publicados del código
    const staticPublished = await service.getPublicBlogArticles()
    assert.ok(staticPublished.length > 0 && staticPublished.every((a) => a.source === 'static'), 'Control: hay artículos del código publicados')
    const staticSlug = staticPublished[0].slug
    const staticCategory = staticPublished[0].category_slug

    down = true
    env.NEXT_PHASE = 'phase-production-build'
    const degraded = await service.getPublicBlogArticlesWithStatus()
    assert.equal(degraded.degraded, true, 'Build sin BD: lista marcada como degradada')
    assert.ok(degraded.articles.length > 0, 'Build sin BD: la lista no está vacía')
    assert.ok(degraded.articles.every((a) => a.source === 'static'), 'Build sin BD: solo artículos del código')
    assert.deepEqual(degraded.articles.map((a) => a.slug), staticPublished.map((a) => a.slug), 'Build sin BD: exactamente los publicados del código')
    const byCategory = await service.getPublicBlogArticles(staticCategory)
    assert.ok(byCategory.length > 0 && byCategory.every((a) => a.category_slug === staticCategory), 'Build sin BD: la categoría se construye')
    assert.equal((await service.getPublicBlogArticleBySlug(staticSlug, staticCategory))?.slug, staticSlug, 'Build sin BD: el artículo del código se sirve')
    const sitemap = await buildSitemap()
    assert.equal(sitemap.degraded, true, 'Build sin BD: sitemap degradado (la ruta lo sirve con caché corta)')
    assert.ok(sitemap.xml.includes(`/blog/${staticCategory}/${staticSlug}</loc>`), 'Build sin BD: el sitemap lista los del código')
    const llms = await buildLlms()
    const llmsFull = await buildLlms({ full: true })
    assert.ok(llms.degraded && llmsFull.degraded, 'Build sin BD: llms y llms-full degradados')
    assert.ok(llms.text.includes(`/${staticSlug})`), 'Build sin BD: llms lista los del código')

    delete env.NEXT_PHASE
    await assert.rejects(service.getPublicBlogArticles(), DbUnavailableError, 'En ejecución sin BD: error (Next conserva la copia buena de la lista)')
    await assert.rejects(service.getPublicBlogArticleBySlug('solo-en-la-bd', staticCategory), DbUnavailableError, 'En ejecución, artículo solo de la BD: error (5xx sin caché), nunca null (404)')
    await assert.rejects(buildSitemap(), DbUnavailableError, 'En ejecución sin BD: el sitemap da error, no uno a medias')

    down = false
    const healthy = await service.getPublicBlogArticlesWithStatus()
    assert.equal(healthy.degraded, false, 'Con la BD arriba: lista completa, no degradada')
    assert.equal((await buildSitemap()).degraded, false, 'Con la BD arriba: sitemap normal (caché de 1 h)')
  } finally {
    globalThis.fetch = originalFetch
  }

  console.log('Degraded mode: DB outage → APIs 503 with Retry-After (coach, credits, MP webhook), build serves code articles, runtime keeps erroring so Next keeps good copies')
}

run().then(
  () => process.exit(0),
  (error) => {
    console.error(error)
    process.exit(1)
  },
)
