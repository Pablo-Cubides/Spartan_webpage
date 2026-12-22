import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { NextRequest } from 'next/server'

/**
 * POST /api/credits/buy construye las back_urls de MercadoPago desde la base fija del servidor (NEXT_PUBLIC_SITE_URL),
 * no desde el Host de la petición ni desde las back_urls que mande el cliente.
 * Ruta real contra un Postgres desechable (TEST_DATABASE_URL); se captura el cuerpo que se envía a
 * api.mercadopago.com/checkout/preferences. Simulados: MercadoPago e identitytoolkit.
 */
const databaseUrl = process.env.TEST_DATABASE_URL
if (!databaseUrl) throw new Error('TEST_DATABASE_URL is required and must point to a disposable database')
const db = new URL(databaseUrl)
if (!['127.0.0.1', 'localhost', '::1'].includes(db.hostname) || !db.pathname.includes('test')) {
  throw new Error('Refusing to run against a database that is not explicitly local and named test')
}
Object.assign(process.env, { NODE_ENV: 'test' })
process.env.DATABASE_URL = databaseUrl
process.env.DIRECT_URL = databaseUrl
process.env.MERCADOPAGO_ACCESS_TOKEN = 'mp_test_local_only'
process.env.NEXT_PUBLIC_FIREBASE_API_KEY = 'local-test-only'
for (const key of ['FIREBASE_PRIVATE_KEY', 'FIREBASE_CLIENT_EMAIL', 'BREVO_API_KEY', 'NEXT_PUBLIC_SITE_URL']) delete process.env[key]

type Preference = { back_urls: { success: string; failure: string; pending: string }; external_reference: string }

async function main() {
  const { prisma } = await import('../../src/lib/server/prisma')
  const buy = await import('../../src/app/api/credits/buy/route')

  const suffix = crypto.randomUUID().slice(0, 8)
  const uid = `backurls-${suffix}`
  const preferences: Preference[] = []
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    const url = String(input instanceof Request ? input.url : input)
    if (url.startsWith('https://identitytoolkit.googleapis.com/v1/accounts:lookup')) {
      const ok = JSON.parse(String(init?.body || '{}')).idToken === `token-${uid}`
      if (!ok) return Response.json({ error: { message: 'INVALID_ID_TOKEN' } }, { status: 400 })
      return Response.json({ users: [{ localId: uid, email: `${uid}@example.invalid`, emailVerified: true }] })
    }
    if (url === 'https://api.mercadopago.com/checkout/preferences') {
      preferences.push(JSON.parse(String(init?.body)))
      return Response.json({ id: `pref-${preferences.length}`, init_point: 'https://www.mercadopago.com.co/checkout/v1/redirect?pref_id=x' })
    }
    throw new Error(`Unexpected external request in back_urls test: ${url}`)
  }

  const pack = await prisma.creditPackage.create({ data: { name: `Paquete back_urls ${suffix}`, credits: 5, price: 20000, is_active: true } })
  await prisma.user.create({ data: { uid, email: `${uid}@example.invalid`, credits: 0 } })

  const buyFrom = (requestUrl: string, headers: Record<string, string> = {}, extraBody: Record<string, unknown> = {}) =>
    buy.POST(
      new NextRequest(requestUrl, {
        method: 'POST',
        headers: { authorization: `Bearer token-${uid}`, 'content-type': 'application/json', ...headers },
        body: JSON.stringify({ package_id: pack.id, ...extraBody }),
      }),
    )
  const expectBackUrls = (p: Preference, base: string, label: string) =>
    assert.deepEqual(
      p.back_urls,
      { success: `${base}/credits?status=success`, failure: `${base}/credits?status=failure`, pending: `${base}/credits?status=pending` },
      label,
    )
  const evilBody = { back_urls: { success: 'https://evil.example/ok', failure: 'https://evil.example/ko', cancel: 'https://evil.example/c' } }

  try {
    // 1. Sin NEXT_PUBLIC_SITE_URL: el dominio público, aunque la petición llegue con un Host falso
    for (const [requestUrl, headers] of [
      ['http://localhost/api/credits/buy', {}],
      ['https://evil.example/api/credits/buy', {}],
      ['https://www.triarvon.com/api/credits/buy', { host: 'evil.example', 'x-forwarded-host': 'evil.example', 'x-forwarded-proto': 'http' }],
    ] as const) {
      const res = await buyFrom(requestUrl, headers, evilBody)
      assert.equal(res.status, 200, `${requestUrl} ${JSON.stringify(headers)}`)
      expectBackUrls(preferences[preferences.length - 1], 'https://www.triarvon.com', `Host falso ${requestUrl}`)
    }

    // 2. Con NEXT_PUBLIC_SITE_URL: esa base (con ruta y barra final normalizadas al origen), nunca el Host
    process.env.NEXT_PUBLIC_SITE_URL = 'https://preview.triarvon.test/algo/'
    assert.equal((await buyFrom('https://evil.example/api/credits/buy', { host: 'evil.example' }, evilBody)).status, 200)
    expectBackUrls(preferences[preferences.length - 1], 'https://preview.triarvon.test', 'NEXT_PUBLIC_SITE_URL')

    // 3. Variable mal formada o con otro protocolo: el dominio público
    for (const bad of ['no es una url', 'javascript:alert(1)', 'ftp://triarvon.test']) {
      process.env.NEXT_PUBLIC_SITE_URL = bad
      assert.equal((await buyFrom('https://evil.example/api/credits/buy', { host: 'evil.example' })).status, 200)
      expectBackUrls(preferences[preferences.length - 1], 'https://www.triarvon.com', `variable inválida: ${bad}`)
    }
    delete process.env.NEXT_PUBLIC_SITE_URL

    assert.ok(preferences.every((p) => !JSON.stringify(p.back_urls).includes('evil')), 'ninguna back_url apunta al Host falso ni al cuerpo')
    console.log(
      `[evidence] back_urls: ${preferences.length} compras con Host falso (URL, host, x-forwarded-host) y back_urls de evil.example en el cuerpo -> siempre https://www.triarvon.com/credits?status=...; con NEXT_PUBLIC_SITE_URL, su origen; variable invalida -> dominio publico`,
    )
  } finally {
    globalThis.fetch = originalFetch
  }
  await prisma.$disconnect()
}

main().then(
  () => process.exit(process.exitCode ?? 0),
  (error) => {
    console.error(error)
    process.exit(1)
  },
)
