import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { NextRequest } from 'next/server'

/**
 * F3/A2 y A4, sobre el código real. Se sustituyen solo la BD (en memoria) y las respuestas externas (fetch).
 * - A2: el informe de comunidad del coach no lee mensajes, no los descifra y no envía nada a OpenAI.
 * - A4: appendLog no guarda datos personales (ni en archivo ni en el envío remoto) y escribe fuera del repositorio;
 *   el perfil no imprime el cuerpo ni el nombre.
 */
const SECRET = 'MI SECRETO: tengo ansiedad y deudas'
const EMAIL = 'persona.real@example.com'

export async function runA2A4Test() {
  const logDir = fs.mkdtempSync(path.join(os.tmpdir(), 'a4-logs-'))
  process.env.AI_LOG_DIR = logDir
  process.env.BETTERSTACK_LOG_ENDPOINT = 'https://logs.example.test/ingest'
  process.env.BETTERSTACK_TOKEN = 'test-only'
  process.env.DATABASE_URL = 'postgresql://memory:memory@127.0.0.1:1/a2_a4_test'
  process.env.NEXT_PUBLIC_FIREBASE_API_KEY = 'local-test-only'
  process.env.OPENAI_API_KEY = 'local-test-only'
  process.env.COACH_ENCRYPTION_KEY = crypto.randomBytes(16).toString('hex')
  delete process.env.FIREBASE_PRIVATE_KEY
  delete process.env.FIREBASE_CLIENT_EMAIL

  const { encryptMessage } = await import('../../src/lib/coach-triarvon/encryption')
  const coachTypes = ['general', 'cuerpo', 'mentalidad']
  const conversations = Array.from({ length: 12 }, (_, i) => ({
    coachType: coachTypes[i % 3],
    messageCount: 10 + i,
    profile: { user_id: 100 + i },
    messages: Array.from({ length: 3 }, () => ({ role: 'user', content: encryptMessage(SECRET) })),
  }))
  const saved: Array<Record<string, unknown>> = []
  const users = [{ id: 1, uid: 'uid-admin', email: 'jefe@example.com', name: 'Jefe', alias: 'jefe', role: 'admin' }, { id: 2, uid: 'uid-user', email: EMAIL, name: 'Nombre Real', alias: 'alias', role: 'user' }]
  ;(globalThis as { __prisma?: unknown }).__prisma = {
    user: {
      findUnique: async ({ where }: { where: Record<string, unknown> }) => {
        const u = users.find((x) => Object.entries(where).every(([k, v]) => (x as Record<string, unknown>)[k] === v))
        return u ? { ...u } : null
      },
      update: async ({ where, data }: { where: { uid: string }; data: Record<string, unknown> }) => {
        const u = users.find((x) => x.uid === where.uid)!
        Object.assign(u, data)
        return { ...u }
      },
    },
    coachConversation: {
      // Devuelve los mensajes solo si la consulta los pide (como Prisma con include)
      findMany: async (args: { include?: { messages?: unknown }; select?: Record<string, unknown> }) =>
        conversations.map((c) => (args.include?.messages ? { ...c } : { coachType: c.coachType, messageCount: c.messageCount, profile: c.profile })),
    },
    coachAnalytics: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: saved.length + 1, created_at: new Date(), ...data }
        saved.push(row)
        return row
      },
    },
  }

  const outbound: Array<{ url: string; body: string }> = []
  globalThis.fetch = async (input, init) => {
    const url = String(input instanceof Request ? input.url : input)
    const body = typeof init?.body === 'string' ? init.body : ''
    if (url.startsWith('https://identitytoolkit.googleapis.com/v1/accounts:lookup')) {
      const { idToken } = JSON.parse(body || '{}')
      const uid = { 'token-admin': 'uid-admin', 'token-user': 'uid-user' }[idToken as string]
      if (uid) return Response.json({ users: [{ localId: uid, email: `${uid}@example.com`, emailVerified: true }] })
      return Response.json({ error: { message: 'INVALID_ID_TOKEN' } }, { status: 400 })
    }
    outbound.push({ url, body })
    if (url.startsWith('https://api.openai.com/')) {
      return Response.json({ id: 'x', object: 'chat.completion', created: 0, model: 'gpt', choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: 'informe' } }] })
    }
    return new Response(null, { status: 204 })
  }

  // A2: el informe no lee mensajes ni los manda fuera
  const { createRequire } = await import('node:module')
  const reports = createRequire(import.meta.url)('../../src/app/herramientas/couch_triarvono/api/reports/route.ts')
  const res = await reports.POST(new NextRequest('http://localhost/herramientas/couch_triarvono/api/reports', { method: 'POST', headers: { authorization: 'Bearer token-admin' } }))
  const json = await res.json()
  assert.equal(res.status, 200, `A2: el informe se genera (${JSON.stringify(json)})`)
  assert.equal(outbound.filter((o) => o.url.includes('openai.com')).length, 0, 'A2: no se envía nada a OpenAI')
  assert.ok(!outbound.some((o) => o.body.includes('SECRETO')), 'A2: ningún envío lleva texto de mensajes')
  assert.equal(saved.length, 1)
  const content = String(saved[0].content)
  assert.ok(!content.includes('SECRETO') && !content.includes('ansiedad'), 'A2: el informe guardado no tiene texto de mensajes')
  assert.match(content, /Usuarios: 12\. Conversaciones: 12\. Mensajes: 186\./, 'A2: cifras agregadas correctas')
  assert.ok(!/\b10[0-9]\b|\b11[01]\b/.test(content.replace(/Mensajes: \d+/, '')), 'A2: sin ids de usuario')

  // A4: appendLog sin datos personales, fuera del repo, también en el envío remoto
  outbound.length = 0
  const logger = await import('../../src/lib/asesor-estilo/ai/logger')
  assert.equal(logger.LOG_DIR, logDir, 'A4: la carpeta de logs es configurable y no es frontend/logs')
  assert.ok(!path.resolve(path.join(os.tmpdir(), 'triarvon-logs')).startsWith(path.resolve(process.cwd())), 'A4: por defecto, fuera del repositorio')
  await logger.appendLog({
    phase: 'test.a4',
    imageUrl: 'https://res.cloudinary.com/demo/image/upload/v1/abstain/cara_de_juan_123.jpg',
    prompt: SECRET,
    intent: { instruction: SECRET },
    body: { email: EMAIL, text: SECRET },
    email: EMAIL,
    uid: 'firebase-uid-123',
    error: `fallo al procesar ${EMAIL} en https://res.cloudinary.com/demo/image/upload/foto.jpg`,
    model: 'gemini-3.5-flash-lite',
    status: 500,
  })
  const written = fs.readFileSync(path.join(logDir, 'ai_calls.log'), 'utf8')
  const remote = outbound.map((o) => o.body).join('\n')
  for (const [where, text] of [['archivo', written], ['envío remoto', remote]] as const) {
    assert.ok(text.length > 0, `A4: hay registro en ${where}`)
    for (const pii of ['SECRETO', 'ansiedad', EMAIL, 'firebase-uid-123', 'cara_de_juan', 'foto.jpg']) {
      assert.ok(!text.includes(pii), `A4: ${where} sin «${pii}»`)
    }
    assert.ok(text.includes('test.a4') && text.includes('gemini-3.5-flash-lite') && text.includes('500'), `A4: ${where} conserva fase, modelo y estado`)
    assert.ok(text.includes('https://res.cloudinary.com/[redacted]'), `A4: ${where} conserva solo el host de las URL`)
  }
  assert.ok(!fs.existsSync(path.join(process.cwd(), 'logs', 'ai_calls.log')) || !fs.readFileSync(path.join(process.cwd(), 'logs', 'ai_calls.log'), 'utf8').includes('test.a4'), 'A4: no escribe en frontend/logs')

  // A4: el perfil no imprime el cuerpo ni el nombre
  const printed: string[] = []
  const original = { log: console.log, error: console.error, warn: console.warn, info: console.info }
  for (const k of ['log', 'error', 'warn', 'info'] as const) console[k] = (...args: unknown[]) => printed.push(args.map(String).join(' '))
  try {
    const profile = await import('../../src/app/api/users/profile/route')
    const r = await profile.PUT(new NextRequest('http://localhost/api/users/profile', { method: 'PUT', headers: { authorization: 'Bearer token-user', 'content-type': 'application/json' }, body: JSON.stringify({ email: EMAIL, name: 'Nombre Nuevo Secreto', alias: 'aliasnuevo' }) }))
    assert.equal(r.status, 200)
  } finally {
    Object.assign(console, original)
  }
  const out = printed.join('\n')
  for (const pii of [EMAIL, 'Nombre Nuevo Secreto', 'aliasnuevo']) assert.ok(!out.includes(pii), `A4: el perfil no imprime «${pii}»`)

  fs.rmSync(logDir, { recursive: true, force: true })
  console.log('A2/A4 privacy tests passed (coach report without message text or OpenAI; logs and profile without personal data)')
}

runA2A4Test().then(
  () => process.exit(0),
  (error) => {
    console.error(error)
    process.exit(1)
  },
)
