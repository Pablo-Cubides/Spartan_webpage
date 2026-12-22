import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { NextRequest } from 'next/server'

/**
 * F2 / P3 + P3b (pagos-f2-diseno.md): bienvenida del coach, 10 mensajes una sola vez por cuenta y con email verificado.
 * Sustituye a tests/users/signup-bonus.test.ts (hacía su propio upsert con credits: 2 y nunca llamaba al handler).
 *
 * Contra las rutas reales y un Postgres desechable (TEST_DATABASE_URL). Lo único simulado es lo externo, en fetch:
 * identitytoolkit (Firebase: qué usuario y si tiene el email verificado) y generativelanguage (Gemini).
 */
const databaseUrl = process.env.TEST_DATABASE_URL
if (!databaseUrl) throw new Error('TEST_DATABASE_URL is required and must point to a disposable database')
Object.assign(process.env, { NODE_ENV: 'test' })
process.env.DATABASE_URL = databaseUrl
process.env.DIRECT_URL = databaseUrl
process.env.NEXT_PUBLIC_FIREBASE_API_KEY = 'local-test-only'
process.env.GEMINI_API_KEY_COACH = 'local-test-only'
process.env.COACH_ENCRYPTION_KEY = 'local-test-only-encryption-key'
delete process.env.FIREBASE_PRIVATE_KEY
delete process.env.FIREBASE_CLIENT_EMAIL
delete process.env.UPSTASH_REDIS_REST_URL
delete process.env.UPSTASH_REDIS_REST_TOKEN
delete process.env.GEMINI_COACH_MODEL

async function main() {
  const { prisma } = await import('../../src/lib/server/prisma')
  const sync = await import('../../src/app/api/auth/sync/route')
  const chat = await import('../../src/app/herramientas/couch_triarvono/api/chat/route')
  const { COACH_SETTINGS } = await import('../../src/lib/coach-triarvon/config/coaches.config')
  const rateLimit = await import('../../src/lib/security/distributedRateLimit')
  // Sin límite de ritmo en esta prueba (se prueba aparte en F1): un almacén que nunca llega al tope
  rateLimit.__setRateLimitStoreForTests({ incr: async () => 1, pexpire: async () => 1 })

  const suffix = crypto.randomUUID()
  const uid = `welcome-${suffix}`
  const email = `${uid}@example.invalid`
  let verified = false
  let geminiCalls = 0
  let geminiFails = false
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    const url = String(input instanceof Request ? input.url : input)
    if (url.startsWith('https://identitytoolkit.googleapis.com/v1/accounts:lookup')) {
      const { idToken } = JSON.parse(String(init?.body || '{}'))
      if (idToken !== 'token-welcome') return Response.json({ error: { message: 'INVALID_ID_TOKEN' } }, { status: 400 })
      return Response.json({ users: [{ localId: uid, email, emailVerified: verified }] })
    }
    if (url.startsWith('https://generativelanguage.googleapis.com/')) {
      geminiCalls++
      if (geminiFails) return Response.json({ error: { code: 500, message: 'boom' } }, { status: 500 })
      return Response.json({ candidates: [{ content: { role: 'model', parts: [{ text: 'Respuesta del coach' }] }, finishReason: 'STOP' }] })
    }
    throw new Error(`Unexpected external request in welcome test: ${url}`)
  }

  const callSync = () =>
    sync.POST(new NextRequest('http://localhost/api/auth/sync', { method: 'POST', headers: { authorization: 'Bearer token-welcome' } }))
  const sendChat = (message = 'Hola coach') =>
    chat.POST(
      new NextRequest('http://localhost/herramientas/couch_triarvono/api/chat', {
        method: 'POST',
        headers: { authorization: 'Bearer token-welcome', 'content-type': 'application/json' },
        body: JSON.stringify({ coachType: 'general', message }),
      }),
    )
  const row = () => prisma.coachFreeMessages.findUnique({ where: { user_id: user.id } })

  // 1. El registro real crea al usuario con 0 créditos (no hay bono en créditos)
  const synced = await callSync()
  assert.ok(synced.status === 200 || synced.status === 201, `sync: ${synced.status} ${await synced.clone().text()}`)
  const user = await prisma.user.findUniqueOrThrow({ where: { uid } })
  assert.equal(user.credits, 0, 'P3: el registro no regala créditos')
  // El coach exige el onboarding hecho: se crea el perfil mínimo (no es parte del cobro)
  await prisma.triarvonProfile.create({ data: { user_id: user.id, onboardingDone: true, enabledCoaches: ['general'], mainGoal: 'Ser constante' } })

  // 6. Sin email verificado: 403 EMAIL_NOT_VERIFIED (no 402) y la bienvenida no se toca
  const unverified = await sendChat()
  assert.equal(unverified.status, 403, 'P3b: sin verificar y sin saldo, 403')
  assert.equal((await unverified.json()).error, 'EMAIL_NOT_VERIFIED')
  assert.equal(geminiCalls, 0, 'P3b: sin verificar no se llama a la IA')
  assert.equal((await row())?.welcome_remaining ?? 10, 10, 'P3b: la bienvenida sigue en 10')

  // 7. Ya verificado (token nuevo con email_verified: true): 200 y la bienvenida baja a 9
  verified = true
  const first = await sendChat()
  assert.equal(first.status, 200, `primer mensaje verificado: ${first.status} ${await first.clone().text()}`)
  const firstBody = await first.json()
  assert.equal(firstBody.credits.source, 'welcome')
  assert.equal(firstBody.credits.welcomeRemaining, 9)
  assert.equal((await row())?.welcome_remaining, 9)

  // Si la IA falla, el mensaje de bienvenida se devuelve (P2)
  geminiFails = true
  const failed = await sendChat()
  assert.ok(failed.status >= 500, `IA caída: ${failed.status}`)
  assert.equal((await row())?.welcome_remaining, 9, 'P2: con la IA caída la bienvenida no baja')
  geminiFails = false

  // 2. Hasta 10 mensajes de bienvenida en total, todos 200, y el saldo de créditos no cambia
  for (let i = 2; i <= 10; i++) {
    const r = await sendChat(`mensaje ${i}`)
    assert.equal(r.status, 200, `mensaje de bienvenida ${i}: ${r.status}`)
  }
  assert.equal((await row())?.welcome_remaining, 0, 'P3: welcome_remaining de 10 a 0')
  assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).credits, 0)

  // 3. El 11.º pide créditos (402)
  const eleventh = await sendChat('once')
  assert.equal(eleventh.status, 402, 'P3: agotada la bienvenida y sin créditos, 402')
  assert.equal((await eleventh.json()).error, 'INSUFFICIENT_CREDITS')

  // 4. Cambio de mes: la bienvenida NO se renueva (antes eran 5 gratis cada mes, D15)
  await prisma.coachFreeMessages.update({ where: { user_id: user.id }, data: { monthYear: '2020-01', count: 0 } })
  assert.equal((await sendChat('otro mes')).status, 402, 'P3: cambiar de mes no regala mensajes')

  // 5. Un segundo sync del mismo usuario no regala nada
  const resync = await callSync()
  assert.ok(resync.status < 300, `resync: ${resync.status}`)
  assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).credits, 0)
  assert.equal((await row())?.welcome_remaining, 0)
  assert.equal((await sendChat('tras resync')).status, 402, 'P3: volver a sincronizar no renueva la bienvenida')

  // Los mensajes pagados no exigen verificación: con 1 crédito y token sin verificar, 5 mensajes
  verified = false
  await prisma.user.update({ where: { id: user.id }, data: { credits: 1 } })
  for (let i = 1; i <= COACH_SETTINGS.MESSAGES_PER_CREDIT; i++) {
    const r = await sendChat(`pagado ${i}`)
    assert.equal(r.status, 200, `mensaje pagado ${i} sin verificar: ${r.status}`)
  }
  const after = await prisma.user.findUniqueOrThrow({ where: { id: user.id } })
  assert.equal(after.credits, 0, '1 crédito = 5 mensajes')
  assert.equal((await row())?.paid_left, 0)
  const noBalanceUnverified = await sendChat('sin saldo')
  assert.equal(noBalanceUnverified.status, 403, 'sin verificar y sin saldo: aviso de verificación, no compra')

  globalThis.fetch = originalFetch
  console.log('[evidence] P3 bienvenida: sync con 0 creditos; sin verificar 403 sin IA; 10 mensajes de bienvenida (10 -> 0) sin tocar creditos; IA caida no descuenta; 11.o 402; cambio de mes y resync no renuevan; 1 credito = 5 mensajes sin verificar')
  await prisma.$disconnect()
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
