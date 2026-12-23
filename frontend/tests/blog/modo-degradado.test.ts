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
      async findUnique() {
        fail()
        return packages[0]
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
  const mercadoPagoCalls: string[] = []
  globalThis.fetch = async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input)
    if (url.includes('mercadopago')) mercadoPagoCalls.push(url)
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
    // Compra con la BD caída: se para ANTES de crear la preferencia de MercadoPago (no se abre el checkout ni se cobra)
    const buyRoute = await import('../../src/app/api/credits/buy/route')
    mercadoPagoCalls.length = 0
    await expect503('Compra de créditos', await buyRoute.POST(new NextRequest('http://localhost/api/credits/buy', {
      method: 'POST',
      headers: { authorization: 'Bearer token-de-prueba', 'content-type': 'application/json' },
      body: JSON.stringify({ package_id: 1, back_urls: { success: 'http://localhost/credits?status=success', failure: 'http://localhost/credits?status=failure', cancel: 'http://localhost/credits?status=cancelled' } }),
    })))
    assert.deepEqual(mercadoPagoCalls, [], 'Con la BD caída la compra no llama a MercadoPago (ni preferencia ni checkout)')

    const { extractErrorInfo } = await import('../../src/lib/asesor-estilo/errors')
    const info = extractErrorInfo(new DbUnavailableError())
    assert.deepEqual([info.statusCode, info.code, info.message], [503, 'SERVICE_UNAVAILABLE', availability.DB_UNAVAILABLE_MESSAGE], 'Asesores: 503 con el mensaje')
    const { withDbUnavailable } = await import('../../src/lib/api/error-handler')
    await expect503('Ruta sin withErrorHandler (envuelta)', await withDbUnavailable(async () => { throw new DbUnavailableError() })())
    await assert.rejects(withDbUnavailable(async () => { throw new Error('otro fallo') })(), /otro fallo/, 'Otros errores siguen como antes')
    down = false

    // ---------- 5. Blog: sale del código, así que con la BD caída (build o ejecución) todo sale igual y sin 5xx ----------
    env.NODE_ENV = 'production'
    const service = await import('../../src/lib/blog/service')
    const { buildSitemap } = await import('../../src/lib/seo/sitemap')
    const { buildLlms } = await import('../../src/lib/seo/llms')
    const up = await service.getPublicBlogArticles()
    assert.ok(up.length === 30 && up.every((a) => a.source === 'static'), 'Los 30 artículos públicos salen del código')
    const sitemapUp = await buildSitemap()
    const llmsUp = await buildLlms({ full: true })
    const first = up[0]
    for (const phase of ['phase-production-build', undefined]) {
      down = true
      if (phase) env.NEXT_PHASE = phase
      else delete env.NEXT_PHASE
      const where = phase ? 'Build sin BD' : 'En ejecución sin BD'
      const list = await service.getPublicBlogArticlesWithStatus()
      assert.equal(list.degraded, false, `${where}: la lista no está degradada (es la de siempre)`)
      assert.deepEqual(list.articles.map((a) => a.slug), up.map((a) => a.slug), `${where}: la misma lista`)
      assert.ok((await service.getPublicBlogArticles(first.category_slug)).every((a) => a.category_slug === first.category_slug), `${where}: la categoría`)
      assert.equal((await service.getPublicBlogArticleBySlug(first.slug, first.category_slug))?.slug, first.slug, `${where}: el artículo`)
      assert.equal(await service.getPublicBlogArticleBySlug('solo-en-la-bd', first.category_slug), null, `${where}: lo que solo estaba en la BD no existe (404)`)
      assert.deepEqual(await buildSitemap(), sitemapUp, `${where}: el mismo sitemap, con su caché normal`)
      assert.deepEqual(await buildLlms({ full: true }), llmsUp, `${where}: el mismo llms-full`)
    }
    delete env.NEXT_PHASE
    down = false
  } finally {
    globalThis.fetch = originalFetch
  }

  console.log('Degraded mode: DB outage → APIs 503 with Retry-After (coach, credits, MP webhook); the blog comes from the code and is unaffected')
}

run().then(
  () => process.exit(0),
  (error) => {
    console.error(error)
    process.exit(1)
  },
)
