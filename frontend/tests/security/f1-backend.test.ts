import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { NextRequest } from 'next/server'

/**
 * F1 (seguridad del backend), puntos S3–S7, sobre los handlers reales.
 *
 * Sustituido, y solo esto:
 * - La BD: almacén en memoria con la interfaz de Prisma que usan estas rutas (global.__prisma); guarda y devuelve filas.
 * - Las respuestas externas, interceptando fetch: identitytoolkit (Firebase), generativelanguage (Gemini) y una imagen.
 *   Se guarda el cuerpo que el SDK de Gemini envía de verdad, para comprobar el EFECTO (qué recibe el modelo).
 * - El contador de Upstash: un almacén con incr/pexpire inyectado en el limitador (el cliente HTTP de Upstash no se prueba).
 * Cualquier otra petición externa hace fallar el test. Corre en su propio proceso (run-all lo lanza aparte).
 */

type Row = Record<string, unknown>

function matches(row: Row, where: Row) {
  return Object.entries(where).every(([k, v]) => {
    if (v && typeof v === 'object' && 'gte' in (v as Row)) return Number(row[k] ?? 0) >= Number((v as Row).gte)
    if (v && typeof v === 'object' && 'gt' in (v as Row)) return Number(row[k] ?? 0) > Number((v as Row).gt)
    return row[k] === v
  })
}

function applyData(row: Row, data: Row) {
  for (const [k, v] of Object.entries(data)) {
    if (v && typeof v === 'object' && 'increment' in (v as Row)) row[k] = Number(row[k] ?? 0) + Number((v as Row).increment)
    else if (v && typeof v === 'object' && 'decrement' in (v as Row)) row[k] = Number(row[k] ?? 0) - Number((v as Row).decrement)
    else row[k] = v
  }
}

function memoryDb() {
  const profile = {
    id: 10,
    onboardingDone: true,
    enabledCoaches: ['general'],
    mainGoal: 'Ser constante',
    subGoals: [],
    levels: null,
    restrictions: null,
    preferences: null,
    currentFocuses: [],
    strategistPlan: null,
  }
  const users: Row[] = [
    { id: 1, uid: 'uid-coach', email: 'coach@example.com', role: 'user', credits: 100, triarvonProfile: profile },
    { id: 2, uid: 'uid-unverified', email: 'nuevo@example.com', role: 'user', credits: 0 },
    { id: 3, uid: 'uid-verified', email: 'ok@example.com', role: 'user', credits: 0 },
  ]
  const free: Row[] = []
  const usages: Row[] = []
  const conversations: Row[] = []
  const messages: Row[] = []
  const pick = (where: Row) => users.find((u) => Object.entries(where).every(([k, v]) => u[k] === v)) ?? null
  // F2: la reserva del coach usa $transaction, createMany, update/updateMany y creditUsage (P2 + P3)
  const client = {
      $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(client),
      creditUsage: {
        create: async ({ data }: { data: Row }) => {
          const u = { id: usages.length + 1, ...data }
          usages.push(u)
          return { ...u }
        },
      },
      user: {
        updateMany: async ({ where, data }: { where: Row; data: Row }) => {
          const hit = users.filter((u) => matches(u, where))
          for (const u of hit) applyData(u, data)
          return { count: hit.length }
        },
        findUniqueOrThrow: async ({ where }: { where: Row }) => {
          const u = pick(where)
          if (!u) throw new Error('no user')
          return { ...u }
        },
        findUnique: async ({ where }: { where: Row }) => {
          const u = pick(where)
          return u ? { ...u } : null
        },
        update: async ({ where, data }: { where: Row; data: Row }) => {
          const u = pick(where)
          if (!u) throw new Error('no user')
          applyData(u, data)
          return { ...u }
        },
      },
      coachFreeMessages: {
        findUnique: async ({ where }: { where: Row }) => free.find((f) => f.user_id === where.user_id) ?? null,
        createMany: async ({ data }: { data: Row[] }) => {
          let count = 0
          for (const d of data) {
            if (free.some((f) => f.user_id === d.user_id)) continue
            free.push({ count: 0, welcome_remaining: 10, paid_left: 0, ...d })
            count++
          }
          return { count }
        },
        update: async ({ where, data }: { where: Row; data: Row }) => {
          const f = free.find((r) => r.user_id === where.user_id)
          if (!f) throw new Error('no free row')
          applyData(f, data)
          return { ...f }
        },
        updateMany: async ({ where, data }: { where: Row; data: Row }) => {
          const hit = free.filter((r) => matches(r, where))
          for (const f of hit) applyData(f, data)
          return { count: hit.length }
        },
        upsert: async ({ where, update, create }: { where: Row; update: Row; create: Row }) => {
          const f = free.find((r) => r.user_id === where.user_id)
          if (f) {
            applyData(f, update)
            return { ...f }
          }
          free.push({ ...create })
          return { ...create }
        },
      },
      coachConversation: {
        createMany: async ({ data }: { data: Row[] }) => {
          let count = 0
          for (const d of data) {
            if (conversations.some((r) => r.profile_id === d.profile_id && r.coachType === d.coachType)) continue
            conversations.push({ id: conversations.length + 1, messageCount: 0, ...d })
            count++
          }
          return { count }
        },
        findUniqueOrThrow: async ({ where, include }: { where: { profile_id_coachType: Row }; include?: { messages?: { take?: number } } }) => {
          const c = conversations.find(
            (r) => r.profile_id === where.profile_id_coachType.profile_id && r.coachType === where.profile_id_coachType.coachType,
          )
          if (!c) throw new Error('no conversation')
          // Orden de la ruta: los más recientes primero (desc), limitados a take
          const own = messages.filter((m) => m.conversationId === c.id).reverse()
          return { ...c, messages: include?.messages?.take ? own.slice(0, include.messages.take) : own }
        },
        findUnique: async ({ where }: { where: { profile_id_coachType: Row } }) => {
          const c = conversations.find(
            (r) => r.profile_id === where.profile_id_coachType.profile_id && r.coachType === where.profile_id_coachType.coachType,
          )
          return c ? { ...c, messages: messages.filter((m) => m.conversationId === c.id) } : null
        },
        create: async ({ data }: { data: Row }) => {
          const c = { id: conversations.length + 1, messageCount: 0, ...data }
          conversations.push(c)
          return { ...c, messages: [] }
        },
        update: async ({ where, data }: { where: Row; data: Row }) => {
          const c = conversations.find((r) => r.id === where.id)
          if (!c) throw new Error('no conversation')
          applyData(c, data)
          return { ...c }
        },
      },
      coachMessage: {
        createMany: async ({ data }: { data: Row[] }) => {
          for (const m of data) messages.push({ ...m, created_at: new Date() })
          return { count: data.length }
        },
      },
  }
  return { messages, client }
}


export async function runF1BackendTest() {
  // iterate escribe en frontend/logs (appendLog, sin interruptor): se borra al final si no existía (ver F3/A4)
  const logsDir = path.join(process.cwd(), 'logs')
  const logsExisted = fs.existsSync(logsDir)
  // Imagen válida para el validador de iterate (mínimo 512×512)
  const sharp = (await import('sharp')).default
  const PNG_512 = await sharp({ create: { width: 512, height: 512, channels: 3, background: '#808080' } }).png().toBuffer()
  process.env.DATABASE_URL = 'postgresql://memory:memory@127.0.0.1:1/f1_backend_test'
  process.env.NEXT_PUBLIC_FIREBASE_API_KEY = 'local-test-only'
  process.env.GEMINI_API_KEY_COACH = 'local-test-only'
  process.env.COACH_ENCRYPTION_KEY = 'local-test-only-encryption-key'
  process.env.MODERATION_ENABLED = 'false'
  delete process.env.GEMINI_COACH_MODEL
  delete process.env.FIREBASE_PRIVATE_KEY
  delete process.env.FIREBASE_CLIENT_EMAIL
  delete process.env.UPSTASH_REDIS_REST_URL
  delete process.env.UPSTASH_REDIS_REST_TOKEN

  const db = memoryDb()
  ;(globalThis as { __prisma?: unknown }).__prisma = db.client

  const geminiCalls: Array<{ url: string; body: Row }> = []
  const tokens: Record<string, { localId: string; emailVerified: boolean }> = {
    'token-coach': { localId: 'uid-coach', emailVerified: true },
    'token-unverified': { localId: 'uid-unverified', emailVerified: false },
    'token-verified': { localId: 'uid-verified', emailVerified: true },
  }
  globalThis.fetch = async (input, init) => {
    const url = String(input instanceof Request ? input.url : input)
    if (url.startsWith('https://identitytoolkit.googleapis.com/v1/accounts:lookup')) {
      const { idToken } = JSON.parse(String(init?.body || '{}'))
      const user = tokens[idToken as string]
      if (user) return Response.json({ users: [{ ...user, email: `${user.localId}@example.com` }] })
      return Response.json({ error: { message: 'INVALID_ID_TOKEN' } }, { status: 400 })
    }
    if (url.startsWith('https://generativelanguage.googleapis.com/')) {
      geminiCalls.push({ url, body: JSON.parse(String(init?.body || '{}')) })
      return Response.json({ candidates: [{ content: { role: 'model', parts: [{ text: 'Respuesta del coach' }] }, finishReason: 'STOP' }] })
    }
    if (url === 'https://images.example.test/foto.png') {
      return new Response(new Uint8Array(PNG_512), { headers: { 'content-type': 'image/png', 'content-length': String(PNG_512.length) } })
    }
    throw new Error(`Unexpected external request in F1 backend test: ${url}`)
  }

  const chat = await import('../../src/app/herramientas/couch_triarvono/api/chat/route')
  const rateLimit = await import('../../src/lib/security/distributedRateLimit')
  const { COACH_SETTINGS, COACHES } = await import('../../src/lib/coach-triarvon/config/coaches.config')
  const sendChat = (message: unknown, token = 'token-coach') =>
    chat.POST(
      new NextRequest('http://localhost/herramientas/couch_triarvono/api/chat', {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ coachType: 'general', message }),
      }),
    )

  // Reloj fijo a mitad de una ventana: el límite usa ventanas fijas de 1 minuto y el test no debe cruzar de una a otra
  const realNow = Date.now
  const fixedNow = Math.floor(realNow() / COACH_SETTINGS.RATE_LIMIT_WINDOW_MS) * COACH_SETTINGS.RATE_LIMIT_WINDOW_MS + 30_000
  Date.now = () => fixedNow

  // Contador compartido de Upstash (en memoria, misma interfaz incr/pexpire)
  const counters = new Map<string, number>()
  rateLimit.__setRateLimitStoreForTests({
    incr: async (key: string) => {
      counters.set(key, (counters.get(key) ?? 0) + 1)
      return counters.get(key) as number
    },
    pexpire: async () => 1,
  })

  // S5 + S6: lo que recibe el modelo
  const userText = 'Hola, ¿por dónde empiezo con la disciplina?'
  const first = await sendChat(userText)
  assert.equal(first.status, 200, 'Control: un mensaje normal funciona')
  assert.equal(geminiCalls.length, 1)
  const sent = geminiCalls[0]
  assert.ok(sent.url.includes('/models/gemini-3.5-flash-lite:'), `S6: modelo por defecto vigente (${sent.url.split('?')[0]})`)
  const systemText = JSON.stringify((sent.body as { systemInstruction?: unknown }).systemInstruction ?? '')
  assert.ok(systemText.includes(COACHES.general.systemPrompt.slice(0, 40).replace(/\n/g, '\\n')), 'S5: las instrucciones del coach van en systemInstruction')
  const contents = sent.body.contents as Array<{ role: string; parts: Array<{ text: string }> }>
  const lastUser = contents[contents.length - 1]
  assert.equal(lastUser.role, 'user')
  assert.equal(lastUser.parts[0].text, userText, 'S5: el mensaje del usuario llega tal cual, sin instrucciones dentro')
  assert.ok(!JSON.stringify(contents).includes('CONTEXTO DEL SISTEMA'), 'S5: ningún mensaje lleva el prompt de sistema')

  // S3: longitud máxima, antes de gastar IA o créditos
  const tooLong = await sendChat('a'.repeat(COACH_SETTINGS.MAX_MESSAGE_CHARS + 1))
  assert.equal(tooLong.status, 400)
  assert.equal((await tooLong.json()).error, 'MESSAGE_TOO_LONG')
  assert.equal(geminiCalls.length, 1, 'S3: un mensaje demasiado largo no llega a la IA')
  assert.equal((await sendChat('a'.repeat(COACH_SETTINGS.MAX_MESSAGE_CHARS))).status, 200, 'Control: justo en el máximo sí pasa')

  // S3: rate limit compartido. Ya van 3 peticiones en la ventana; hasta el límite pasan, la siguiente da 429
  let status = 200
  let sentInWindow = 3
  while (sentInWindow < COACH_SETTINGS.RATE_LIMIT_MESSAGES) {
    status = (await sendChat('otro mensaje')).status
    sentInWindow++
    assert.equal(status, 200, `Mensaje ${sentInWindow} dentro del límite`)
  }
  const callsBeforeLimit = geminiCalls.length
  const limited = await sendChat('uno de más')
  assert.equal(limited.status, 429, 'S3: pasado el límite, 429')
  assert.ok(Number(limited.headers.get('retry-after')) >= 1, 'S3: con Retry-After')
  assert.equal(geminiCalls.length, callsBeforeLimit, 'S3: la petición limitada no llega a la IA')
  const sharedCount = [...counters.entries()].find(([k]) => k.startsWith('rl:coach:chat:1:'))?.[1]
  assert.equal(sharedCount, COACH_SETTINGS.RATE_LIMIT_MESSAGES + 1, 'S3: el contador vive en el almacén compartido')

  // S3: si Upstash falla o falta, se degrada al Map en memoria: no se cierra para todos
  rateLimit.__setRateLimitStoreForTests({
    incr: async () => {
      throw new Error('upstash caído')
    },
    pexpire: async () => 1,
  })
  assert.equal((await sendChat('con Upstash caído')).status, 200, 'S3: Upstash caído no bloquea a todos')
  rateLimit.__setRateLimitStoreForTests(undefined) // sin variables UPSTASH_*: Map en memoria
  const memory = await rateLimit.enforceDistributedRateLimit('test:memoria', 1, 60_000)
  assert.equal(memory.backend, 'memory')
  assert.equal(memory.allowed, true)
  assert.equal((await rateLimit.enforceDistributedRateLimit('test:memoria', 1, 60_000)).allowed, false, 'El Map en memoria también limita')

  Date.now = realNow

  // S4: iterate exige email verificado, como analyze
  // Se carga con require: src/lib/asesor-estilo/cache tiene un package.json con main ./index.ts y, importado como ESM,
  // tsx no ve sus exportaciones con nombre (Next lo compila bien; es un problema solo del cargador de las pruebas).
  const iterate = createRequire(import.meta.url)('../../src/app/api/asesor-estilo/iterate/route.ts') as typeof import('../../src/app/api/asesor-estilo/iterate/route')
  const callIterate = (token: string) =>
    iterate.POST(
      new Request('http://localhost/api/asesor-estilo/iterate', {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ originalImageUrl: 'https://images.example.test/foto.png', userText: 'pelo más corto' }),
      }),
    )
  const unverified = await callIterate('token-unverified')
  assert.equal(unverified.status, 403, 'S4: sin email verificado, 403')
  assert.equal((await unverified.json()).error, 'EMAIL_NOT_VERIFIED')
  const verified = await callIterate('token-verified')
  const verifiedBody = await verified.json()
  assert.notEqual(verifiedBody.error, 'EMAIL_NOT_VERIFIED', 'Control: con email verificado pasa esa puerta')
  assert.equal(verified.status, 402, `Control: con email verificado llega al control de créditos (dio ${verified.status} ${verifiedBody.error})`)

  // S7: la cookie de sesión ya no es el idToken crudo
  const session = await import('../../src/app/api/auth/session/route')
  const sessionRes = await session.POST(
    new NextRequest('http://localhost/api/auth/session', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ idToken: 'token-coach' }),
    }),
  )
  assert.equal(sessionRes.status, 401, 'S7: sin Admin SDK no se crea sesión')
  assert.ok(!(sessionRes.headers.get('set-cookie') ?? '').includes('token-coach'), 'S7: el idToken nunca se guarda como cookie')

  const { getAdminUidFromSessionCookie } = await import('../../src/lib/server/adminSession')
  const roles: Record<string, string> = { 'uid-admin': 'admin', 'uid-user': 'user' }
  const verify = async (cookie: string) => {
    if (cookie === 'session-admin') return { uid: 'uid-admin' }
    if (cookie === 'session-user') return { uid: 'uid-user' }
    throw new Error('auth/argument-error') // p. ej. un idToken crudo o una cookie revocada
  }
  const lookupRole = async (uid: string) => (roles[uid] ? { role: roles[uid] } : null)
  assert.equal(await getAdminUidFromSessionCookie(undefined, { verify, lookupRole }), null)
  assert.equal(await getAdminUidFromSessionCookie('token-coach', { verify, lookupRole }), null, 'S7: un idToken crudo no abre /admin')
  assert.equal(await getAdminUidFromSessionCookie('session-user', { verify, lookupRole }), null, 'S7: sesión válida sin rol admin no abre /admin')
  assert.equal(await getAdminUidFromSessionCookie('session-admin', { verify, lookupRole }), 'uid-admin', 'Control: admin con sesión válida')
  assert.equal(
    await getAdminUidFromSessionCookie('session-admin', { verify, lookupRole: async () => { throw new Error('BD caída') } }),
    null,
    'S7: si la BD falla, se deniega',
  )
  // Sin dependencias inyectadas (Admin SDK real, sin credenciales en la prueba): falla cerrado
  assert.equal(await getAdminUidFromSessionCookie('session-admin'), null, 'S7: sin Admin SDK, /admin se deniega')

  if (!logsExisted) fs.rmSync(logsDir, { recursive: true, force: true })

  console.log('F1 backend tests passed (S3 length + shared rate limit, S4 verified email, S5 systemInstruction, S6 model, S7 session)')
}

runF1BackendTest().then(
  () => process.exit(0),
  (error) => {
    console.error(error)
    process.exit(1)
  },
)
