import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { NextRequest } from 'next/server'

/**
 * Chat del coach con mensajes simultáneos y conversaciones largas (propuesta pagos-propuesta-chat-concurrencia.md,
 * aprobada por Coordinación el 21-dic, encima de F2).
 * - 6 primeros mensajes simultáneos de un usuario sin conversación: ningún 500, una sola conversación.
 * - Conversación de 60 mensajes: el modelo recibe los ÚLTIMOS 50, en orden, empezando por "user" y alternando.
 *
 * Contra la ruta real y un Postgres desechable (TEST_DATABASE_URL). Simulado: identitytoolkit y generativelanguage
 * (se guarda el cuerpo que el SDK envía de verdad, para comprobar QUÉ recibe el modelo).
 */
const databaseUrl = process.env.TEST_DATABASE_URL
if (!databaseUrl) throw new Error('TEST_DATABASE_URL is required and must point to a disposable database')
Object.assign(process.env, { NODE_ENV: 'test' })
process.env.DATABASE_URL = databaseUrl
process.env.DIRECT_URL = databaseUrl
process.env.NEXT_PUBLIC_FIREBASE_API_KEY = 'local-test-only'
process.env.GEMINI_API_KEY_COACH = 'local-test-only'
process.env.COACH_ENCRYPTION_KEY = 'local-test-only-encryption-key'
for (const key of ['FIREBASE_PRIVATE_KEY', 'FIREBASE_CLIENT_EMAIL', 'UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN', 'GEMINI_COACH_MODEL']) {
  delete process.env[key]
}

type Content = { role: string; parts: Array<{ text: string }> }

async function main() {
  const { prisma } = await import('../../src/lib/server/prisma')
  const chat = await import('../../src/app/herramientas/couch_triarvono/api/chat/route')
  const { encryptMessage } = await import('../../src/lib/coach-triarvon/encryption')
  const { normalizeGeminiHistory } = await import('../../src/lib/coach-triarvon/gemini')
  // 0. Normalización sin BD: historial que empieza por el modelo y con dos "user" seguidos (como dejaban los
  //    mensajes simultáneos) -> empieza por user, alterna y no pierde texto
  {
    const t = (role: 'user' | 'model', text: string) => ({ role, parts: [{ text }] })
    const out = normalizeGeminiHistory([t('model', 'a'), t('user', 'b'), t('user', 'c'), t('model', 'd'), t('model', 'e'), t('user', 'f')])
    assert.deepEqual(
      out.map((c) => [c.role, c.parts[0].text]),
      [['user', 'b\n\nc'], ['model', 'd\n\ne'], ['user', 'f']],
      'normalizeGeminiHistory',
    )
    console.log('[evidence] chat normalizacion: model,user,user,model,model,user -> user,model,user (sin perder texto)')
  }
  const rateLimit = await import('../../src/lib/security/distributedRateLimit')
  rateLimit.__setRateLimitStoreForTests({ incr: async () => 1, pexpire: async () => 1 })

  const suffix = crypto.randomUUID().slice(0, 8)
  const tokens = new Map<string, string>()
  const chatBodies: Array<{ contents: Content[] }> = []
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    const url = String(input instanceof Request ? input.url : input)
    if (url.startsWith('https://identitytoolkit.googleapis.com/v1/accounts:lookup')) {
      const uid = tokens.get(JSON.parse(String(init?.body || '{}')).idToken)
      if (!uid) return Response.json({ error: { message: 'INVALID_ID_TOKEN' } }, { status: 400 })
      return Response.json({ users: [{ localId: uid, email: `${uid}@example.invalid`, emailVerified: true }] })
    }
    if (url.startsWith('https://generativelanguage.googleapis.com/')) {
      const body = JSON.parse(String(init?.body || '{}'))
      // El estratega (segundo plano) también llama: solo se guardan las llamadas del chat (llevan historial)
      if (Array.isArray(body.contents) && !String(body.contents[0]?.parts?.[0]?.text ?? '').startsWith('Coach: ')) chatBodies.push(body)
      return Response.json({ candidates: [{ content: { role: 'model', parts: [{ text: 'Respuesta del coach' }] }, finishReason: 'STOP' }] })
    }
    throw new Error(`Unexpected external request in coach chat test: ${url}`)
  }

  const makeUser = async (label: string) => {
    const uid = `${label}-${suffix}`
    const user = await prisma.user.create({ data: { uid, email: `${uid}@example.invalid`, credits: 0 } })
    const profile = await prisma.triarvonProfile.create({ data: { user_id: user.id, onboardingDone: true, enabledCoaches: ['general'], mainGoal: 'Ser constante' } })
    tokens.set(`token-${uid}`, uid)
    return { user, profile, token: `token-${uid}` }
  }
  const send = (token: string, message: string) =>
    chat.POST(
      new NextRequest('http://localhost/herramientas/couch_triarvono/api/chat', {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ coachType: 'general', message }),
      }),
    )

  try {
    // 1. Seis primeros mensajes simultáneos, sin conversación previa: ningún 500 y una sola conversación
    {
      const { user, profile, token } = await makeUser('sim')
      // Coincidencia forzada (determinista): las consultas que deciden si crear la conversación (createMany en la
      // ruta; findUnique en el código anterior, findUnique + create) esperan a que lleguen las 6 peticiones, así
      // que todas deciden antes de que exista ninguna fila. Con findUnique + create, 5 chocan con la clave única.
      const delegate = prisma.coachConversation as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>
      const originals = { findUnique: delegate.findUnique, createMany: delegate.createMany }
      let arrived = 0
      let release!: () => void
      const allArrived = new Promise<void>((resolve) => (release = resolve))
      const gate = (name: 'findUnique' | 'createMany') => async (...args: unknown[]) => {
        if (++arrived === 6) release()
        await Promise.race([allArrived, new Promise((r) => setTimeout(r, 5000))])
        return originals[name].apply(prisma.coachConversation, args)
      }
      delegate.findUnique = gate('findUnique')
      delegate.createMany = gate('createMany')
      const rs = await Promise.all(Array.from({ length: 6 }, (_, i) => send(token, `simultaneo ${i}`))).finally(() => {
        delegate.findUnique = originals.findUnique
        delegate.createMany = originals.createMany
      })
      assert.equal(arrived, 6, 'las 6 peticiones pasaron por la barrera (la coincidencia se forzó de verdad)')
      const statuses = rs.map((r) => r.status)
      assert.deepEqual(statuses, [200, 200, 200, 200, 200, 200], `6 mensajes simultáneos: ningún 500 (${statuses})`)
      const conversations = await prisma.coachConversation.findMany({ where: { profile_id: profile.id } })
      assert.equal(conversations.length, 1, 'una sola conversación')
      assert.equal(conversations[0].messageCount, 12, 'messageCount sin cuentas perdidas')
      assert.equal(await prisma.coachMessage.count({ where: { conversationId: conversations[0].id } }), 12)
      assert.equal((await prisma.coachFreeMessages.findUniqueOrThrow({ where: { user_id: user.id } })).welcome_remaining, 4, '6 mensajes de bienvenida')
      // Cada petición mandó un historial válido: empieza por user y alterna
      for (const b of chatBodies) {
        assert.equal(b.contents[0].role, 'user')
        for (let i = 1; i < b.contents.length; i++) assert.notEqual(b.contents[i].role, b.contents[i - 1].role, 'papeles alternos')
      }
      console.log(`[evidence] chat simultaneo: 6 primeros mensajes a la vez (coincidencia forzada en la creacion) -> ${statuses.join(',')}; 1 conversacion; messageCount 12`)
    }

    // 2. Conversación de 60 mensajes (pares guardados con el mismo created_at, como el createMany de la ruta):
    //    el modelo recibe los últimos 50, en orden, más el mensaje nuevo
    {
      const { profile, token } = await makeUser('largo')
      const conv = await prisma.coachConversation.create({ data: { profile_id: profile.id, coachType: 'general', messageCount: 60 } })
      const base = Date.now() - 3_600_000
      for (let pair = 0; pair < 30; pair++) {
        const at = new Date(base + pair * 1000)
        await prisma.coachMessage.createMany({
          data: [
            { conversationId: conv.id, role: 'user', content: encryptMessage(`m-${pair * 2}`), created_at: at },
            { conversationId: conv.id, role: 'assistant', content: encryptMessage(`m-${pair * 2 + 1}`), created_at: at },
          ],
        })
      }
      chatBodies.length = 0
      const r = await send(token, 'mensaje nuevo')
      assert.equal(r.status, 200, `conversación larga: ${r.status}`)
      assert.equal(chatBodies.length, 1)
      const texts = chatBodies[0].contents.map((c) => c.parts.map((p) => p.text).join(''))
      const roles = chatBodies[0].contents.map((c) => c.role)
      const expected = [...Array.from({ length: 50 }, (_, i) => `m-${i + 10}`), 'mensaje nuevo']
      assert.deepEqual(texts, expected, `el modelo recibe m-10..m-59 y el nuevo (recibió ${texts[0]}..${texts[texts.length - 2]})`)
      assert.equal(roles[0], 'user')
      for (let i = 1; i < roles.length; i++) assert.notEqual(roles[i], roles[i - 1], 'papeles alternos')
      console.log(`[evidence] chat largo: 60 mensajes guardados -> el modelo recibe ${texts[0]}..${texts[49]} + el nuevo (51 turnos, empieza por user, alterna)`)
    }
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
