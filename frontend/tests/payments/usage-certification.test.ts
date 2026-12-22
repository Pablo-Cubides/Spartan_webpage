import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { NextRequest } from 'next/server'

/**
 * F2 / P2 + D18 + D14 (pagos-f2-diseno.md): cobro por uso con reserva antes de la IA y devolución si no hay resultado.
 *
 * Contra las rutas reales (analyze, analyze-clothing, iterate, chat del coach) y un Postgres desechable
 * (TEST_DATABASE_URL). Lo único simulado es lo externo, en fetch: identitytoolkit (Firebase), generativelanguage
 * (Gemini), el editor de imágenes (GEMINI_REST_URL) y las imágenes. Las rutas, el cobro y la BD son reales.
 */
const databaseUrl = process.env.TEST_DATABASE_URL
if (!databaseUrl) throw new Error('TEST_DATABASE_URL is required and must point to a disposable database')
Object.assign(process.env, { NODE_ENV: 'test' })
process.env.DATABASE_URL = databaseUrl
process.env.DIRECT_URL = databaseUrl
process.env.NEXT_PUBLIC_FIREBASE_API_KEY = 'local-test-only'
process.env.GEMINI_API_KEY_FACE = 'local-test-only' // análisis (asesor de cara)
process.env.GEMINI_API_KEY_COACH = 'local-test-only'
process.env.COACH_ENCRYPTION_KEY = 'local-test-only-encryption-key'
process.env.GEMINI_REST_URL = 'https://editor.example.test/edit' // editor de imágenes simulado (sin clave de Gemini de imagen)
process.env.MODERATION_ENABLED = 'false'
process.env.WATERMARK_ENABLED = 'false'
process.env.CREDIT_COST_ANALYSIS = '1'
process.env.CREDIT_COST_GENERATION = '1'
for (const key of ['GEMINI_API_KEY', 'GEMINI_API_KEY_CLOTHING', 'NANOBANANA_URL', 'NANOBANANA_API_KEY', 'GOOGLE_VISION_API_KEY', 'CLOUDINARY_URL', 'FIREBASE_PRIVATE_KEY', 'FIREBASE_CLIENT_EMAIL', 'UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN', 'GEMINI_COACH_MODEL', 'GEMINI_MODEL']) {
  delete process.env[key]
}

type Mode = 'ok' | 'fail'

async function main() {
  // appendLog escribe en frontend/logs y el almacenamiento local en public/uploads: se limpian al final
  const logsDir = path.join(process.cwd(), 'logs')
  const logsExisted = fs.existsSync(logsDir)
  const uploadsDir = path.join(process.cwd(), 'public', 'uploads')
  const uploadsBefore = new Set(fs.existsSync(uploadsDir) ? fs.readdirSync(uploadsDir) : [])
  const uploadsExisted = fs.existsSync(uploadsDir)

  const { prisma } = await import('../../src/lib/server/prisma')
  const require = createRequire(import.meta.url)
  // Igual que en F1: la caché del asesor se carga con require (ver f1-backend.test.ts)
  const analyze = require('../../src/app/api/asesor-estilo/analyze/route.ts') as typeof import('../../src/app/api/asesor-estilo/analyze/route')
  const analyzeClothing = require('../../src/app/api/asesor-estilo/analyze-clothing/route.ts') as typeof import('../../src/app/api/asesor-estilo/analyze-clothing/route')
  const iterate = require('../../src/app/api/asesor-estilo/iterate/route.ts') as typeof import('../../src/app/api/asesor-estilo/iterate/route')
  const chat = await import('../../src/app/herramientas/couch_triarvono/api/chat/route')
  const rateLimit = await import('../../src/lib/security/distributedRateLimit')
  rateLimit.__setRateLimitStoreForTests({ incr: async () => 1, pexpire: async () => 1 })

  const sharp = (await import('sharp')).default
  const pngCache = new Map<string, Buffer>()
  const png = async (name: string) => {
    if (!pngCache.has(name)) {
      const n = [...name].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 256, 7)
      pngCache.set(name, await sharp({ create: { width: 512, height: 512, channels: 3, background: { r: n, g: 255 - n, b: (n * 7) % 256 } } }).png().toBuffer())
    }
    return pngCache.get(name) as Buffer
  }

  const suffix = crypto.randomUUID().slice(0, 8)
  const tokens = new Map<string, string>() // token -> uid
  let geminiMode: Mode = 'ok'
  let editorMode: Mode = 'ok'
  let geminiCalls = 0
  const analysisJson = JSON.stringify({
    faceOk: true,
    pose: 'frontal',
    hair: { length: 'corto', color: 'castaño', density: 'media' },
    beard: { present: false },
    lighting: 'buena',
    haircutRecommendation: 'Recomendación de la IA simulada',
    beardRecommendation: 'Barba simulada',
    suggestedActionText: 'pelo más corto',
    bodyOk: true,
    styleRecommendation: 'Estilo simulado',
  })

  const originalFetch = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    const url = String(input instanceof Request ? input.url : input)
    if (url.startsWith('https://identitytoolkit.googleapis.com/v1/accounts:lookup')) {
      const { idToken } = JSON.parse(String(init?.body || '{}'))
      const uid = tokens.get(idToken)
      if (!uid) return Response.json({ error: { message: 'INVALID_ID_TOKEN' } }, { status: 400 })
      return Response.json({ users: [{ localId: uid, email: `${uid}@example.invalid`, emailVerified: true }] })
    }
    if (url.startsWith('https://images.example.test/')) {
      const buf = await png(url)
      return new Response(new Uint8Array(buf), { headers: { 'content-type': 'image/png', 'content-length': String(buf.length) } })
    }
    if (url.startsWith('https://generativelanguage.googleapis.com/')) {
      geminiCalls++
      if (geminiMode === 'fail') return Response.json({ error: { code: 500, message: 'boom' } }, { status: 500 })
      const isCoach = url.includes('flash-lite') && !String(init?.body || '').includes('inlineData')
      const text = isCoach ? 'Respuesta del coach' : analysisJson
      return Response.json({ candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason: 'STOP' }] })
    }
    if (url === 'https://editor.example.test/edit') {
      if (editorMode === 'fail') return new Response('unavailable', { status: 503 })
      return Response.json({ url: `https://images.example.test/edited-${crypto.randomUUID()}.png`, note: 'editada' })
    }
    throw new Error(`Unexpected external request in usage certification: ${url}`)
  }

  const makeUser = async (label: string, credits: number) => {
    const uid = `${label}-${suffix}`
    const user = await prisma.user.create({ data: { uid, email: `${uid}@example.invalid`, credits } })
    tokens.set(`token-${uid}`, uid)
    return { ...user, token: `token-${uid}` }
  }
  const credits = async (id: number) => (await prisma.user.findUniqueOrThrow({ where: { id } })).credits
  const usages = (id: number) => prisma.creditUsage.findMany({ where: { user_id: id }, orderBy: { id: 'asc' } })
  const post = (url: string, token: string, body: unknown) =>
    new Request(url, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const callAnalyze = (token: string, img: string) => analyze.POST(post('http://localhost/api/asesor-estilo/analyze', token, { imageUrl: `https://images.example.test/${img}.png`, locale: 'es' }))
  const callClothing = (token: string, img: string) => analyzeClothing.POST(post('http://localhost/api/asesor-estilo/analyze-clothing', token, { imageUrl: `https://images.example.test/${img}.png`, locale: 'es' }))
  const callIterate = (token: string, img: string) => iterate.POST(post('http://localhost/api/asesor-estilo/iterate', token, { originalImageUrl: `https://images.example.test/${img}.png`, userText: 'pelo más corto', analysisType: 'face' }))
  const statuses = (rs: Response[]) => rs.map((r) => r.status).sort()

  try {
    // Sin sesión: 401 antes de tocar nada
    assert.equal((await callAnalyze('sin-token', 'anon')).status, 401, 'P2: sin sesión, 401')

    // 1. analyze: 1 crédito y 6 POST simultáneos con imágenes distintas → un 200, cinco 402, saldo 0, una fila
    {
      const u = await makeUser('an', 1)
      const rs = await Promise.all(Array.from({ length: 6 }, (_, i) => callAnalyze(u.token, `an-${suffix}-${i}`)))
      assert.deepEqual(statuses(rs), [200, 402, 402, 402, 402, 402], 'P2: con 1 crédito solo pasa un análisis')
      assert.equal(await credits(u.id), 0)
      const rows = await usages(u.id)
      assert.equal(rows.filter((r) => r.operation === 'analyze').length, 1, 'una sola fila de consumo')
      assert.equal(rows.filter((r) => r.operation === 'refund').length, 0)
      console.log(`[evidence] P2 analyze: 6 simultaneos con 1 credito -> ${statuses(rs).join(',')}; saldo 0; 1 consumo`)
    }

    // 2. iterate: lo mismo con el editor de imágenes simulado
    {
      const u = await makeUser('it', 1)
      const rs = await Promise.all(Array.from({ length: 6 }, (_, i) => callIterate(u.token, `it-${suffix}-${i}`)))
      assert.deepEqual(statuses(rs), [200, 402, 402, 402, 402, 402], `P2: con 1 crédito solo pasa una edición (${statuses(rs)})`)
      assert.equal(await credits(u.id), 0)
      assert.equal((await usages(u.id)).filter((r) => r.operation === 'generate').length, 1)
      console.log(`[evidence] P2 iterate: 6 simultaneos con 1 credito -> ${statuses(rs).join(',')}; saldo 0; 1 consumo`)
    }

    // 3. Fallo de la IA: 503 sin cobro, una fila de consumo y otra de refund; sin texto fijo (D18)
    {
      const u = await makeUser('fail', 2)
      geminiMode = 'fail'
      const r = await callAnalyze(u.token, `fail-${suffix}`)
      const body = await r.json()
      assert.equal(r.status, 503, 'D18: la IA caída da 503')
      assert.equal(body.error, 'ANALYSIS_UNAVAILABLE')
      assert.equal(body.retryable, true)
      assert.match(body.message, /No se te ha cobrado/)
      assert.ok(!JSON.stringify(body).includes('Perfecto') && !('analysis' in body), 'D18: no se entrega ningún texto fijo')
      assert.equal(await credits(u.id), 2, 'P2: el crédito se devuelve')
      const rows = await usages(u.id)
      assert.deepEqual(rows.map((x) => [x.operation, x.amount]), [['analyze', 1], ['refund', -1]])
      assert.equal((rows[1].metadata as { refund_of?: number }).refund_of, rows[0].id, 'refund_of apunta a la reserva')

      const rc = await callClothing(u.token, `fail-cl-${suffix}`)
      assert.equal(rc.status, 503, 'D18: analyze-clothing también da 503')
      assert.equal((await rc.json()).error, 'ANALYSIS_UNAVAILABLE')
      assert.equal(await credits(u.id), 2)
      geminiMode = 'ok'

      editorMode = 'fail'
      const ri = await callIterate(u.token, `fail-it-${suffix}`)
      const bi = await ri.json()
      assert.equal(ri.status, 503, 'editor caído: 503')
      assert.equal(bi.retryable, true, 'P4: un 503 del editor es transitorio')
      assert.equal(await credits(u.id), 2, 'P2: la edición fallida no cobra')
      editorMode = 'ok'
      const all = await usages(u.id)
      assert.equal(all.filter((x) => x.operation === 'refund').length, 3)
      assert.equal(all.reduce((s, x) => s + x.amount, 0), 0, 'cada reserva tiene su devolución')
      console.log('[evidence] P2/D18 IA caida: analyze 503 ANALYSIS_UNAVAILABLE, clothing 503, iterate 503 retryable; saldo 2 -> 2; 3 reservas y 3 refunds; sin texto fijo')
    }

    // 4. Caché por usuario (D14): el mismo usuario repite gratis; otro usuario con la misma foto paga
    {
      const a = await makeUser('ca', 1)
      const b = await makeUser('cb', 0)
      const img = `cache-${suffix}`
      assert.equal((await callAnalyze(a.token, img)).status, 200)
      assert.equal(await credits(a.id), 0)
      const again = await callAnalyze(a.token, img)
      assert.equal(again.status, 200)
      assert.equal((await again.json()).cached, true, 'D14: el mismo usuario recibe su caché')
      assert.equal(await credits(a.id), 0, 'D14: la caché propia no cobra')
      const other = await callAnalyze(b.token, img)
      assert.equal(other.status, 402, 'D14: otro usuario con 0 créditos no recibe la caché ajena')
      console.log('[evidence] D14 cache: mismo usuario cached sin cobro; otro usuario con 0 creditos -> 402')
    }

    // 5. Coach: concurrencia de la bienvenida y de los mensajes pagados
    {
      const chatOf = (token: string, message: string) =>
        chat.POST(
          new NextRequest('http://localhost/herramientas/couch_triarvono/api/chat', {
            method: 'POST',
            headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
            body: JSON.stringify({ coachType: 'general', message }),
          }),
        )
      const withProfile = async (label: string, creditsStart: number) => {
        const u = await makeUser(label, creditsStart)
        const profile = await prisma.triarvonProfile.create({ data: { user_id: u.id, onboardingDone: true, enabledCoaches: ['general'], mainGoal: 'Ser constante' } })
        // La conversación ya existe: la creación simultánea de la primera conversación es otro defecto (ver bitácora)
        await prisma.coachConversation.create({ data: { profile_id: profile.id, coachType: 'general' } })
        return u
      }

      const { reserveCoachMessage } = await import('../../src/lib/coach-triarvon/credits')

      // 5a. Atomicidad de la reserva (la unidad de cobro), con peticiones realmente simultáneas
      const rw0 = await withProfile('rw', 0)
      const resW = await Promise.all(Array.from({ length: 12 }, () => reserveCoachMessage(rw0.id, true)))
      assert.equal(resW.filter((r) => r.ok).length, 10, 'P3: 12 reservas simultáneas con 10 de bienvenida -> 10')
      assert.equal(resW.filter((r) => !r.ok && r.reason === 'INSUFFICIENT_CREDITS').length, 2)
      assert.equal((await prisma.coachFreeMessages.findUniqueOrThrow({ where: { user_id: rw0.id } })).welcome_remaining, 0)
      assert.equal(await credits(rw0.id), 0, 'la bienvenida no toca los créditos')

      const rp0 = await withProfile('rp', 1)
      await prisma.coachFreeMessages.create({ data: { user_id: rp0.id, monthYear: '2026-12', welcome_remaining: 0 } })
      const resP = await Promise.all(Array.from({ length: 6 }, () => reserveCoachMessage(rp0.id, true)))
      assert.equal(resP.filter((r) => r.ok).length, 5, 'P2: 1 crédito y 6 reservas simultáneas -> 5')
      assert.equal(await credits(rp0.id), 0)
      assert.equal((await prisma.coachFreeMessages.findUniqueOrThrow({ where: { user_id: rp0.id } })).paid_left, 0)
      assert.equal((await usages(rp0.id)).filter((x) => x.operation === 'coach_messages').length, 1)

      // 5b. Por la ruta real, 12 mensajes simultáneos: nunca se entregan más de 10 y lo no entregado vuelve.
      // (Con mensajes simultáneos del mismo usuario el historial puede quedar intercalado y el SDK de Gemini rechaza
      // alguna petición antes de llamar: 500. Es un defecto previo del chat, anotado en la bitácora.)
      const w = await withProfile('cw', 0)
      const rw = await Promise.all(Array.from({ length: 12 }, (_, i) => chatOf(w.token, `hola ${i}`)))
      const ok = rw.filter((r) => r.status === 200).length
      assert.ok(rw.every((r) => r.status === 200 || r.status === 402 || r.status >= 500), `estados: ${statuses(rw)}`)
      assert.ok(ok <= 10, `P3: como mucho 10 respuestas con la bienvenida (${statuses(rw)})`)
      assert.equal((await prisma.coachFreeMessages.findUniqueOrThrow({ where: { user_id: w.id } })).welcome_remaining, 10 - ok, 'solo se descuentan los mensajes entregados')
      assert.equal(await credits(w.id), 0)

      const p = await withProfile('cp', 0)
      await prisma.coachFreeMessages.create({ data: { user_id: p.id, monthYear: '2026-12', welcome_remaining: 0 } })
      // IA caída en un mensaje pagado: se devuelve un mensaje (paid_left + 1), no el crédito
      await prisma.user.update({ where: { id: p.id }, data: { credits: 1 } })
      geminiMode = 'fail'
      const rf = await chatOf(p.token, 'falla')
      assert.ok(rf.status >= 500, `coach con IA caída: ${rf.status}`)
      geminiMode = 'ok'
      assert.equal(await credits(p.id), 0)
      assert.equal((await prisma.coachFreeMessages.findUniqueOrThrow({ where: { user_id: p.id } })).paid_left, 5, 'el crédito queda como 5 mensajes: 4 + 1 devuelto')
      console.log(`[evidence] P2/P3 coach: 12 reservas simultaneas con bienvenida -> 10 ok, 2 sin saldo; 1 credito y 6 reservas -> 5 ok, saldo 0, paid_left 0, 1 consumo; ruta con 12 simultaneos -> ${ok} entregados, bienvenida 10 -> ${10 - ok}; IA caida devuelve el mensaje`)
    }
  } finally {
    globalThis.fetch = originalFetch
    if (!logsExisted) fs.rmSync(logsDir, { recursive: true, force: true })
    if (fs.existsSync(uploadsDir)) {
      for (const f of fs.readdirSync(uploadsDir)) if (!uploadsBefore.has(f)) fs.rmSync(path.join(uploadsDir, f), { force: true })
      if (!uploadsExisted) fs.rmSync(uploadsDir, { recursive: true, force: true })
    }
  }

  console.log(`[evidence] llamadas a Gemini simuladas: ${geminiCalls}`)
  await prisma.$disconnect()
}

// La caché en memoria del asesor deja un temporizador vivo: se sale explícitamente, como en F1
main().then(
  () => process.exit(process.exitCode ?? 0),
  (error) => {
    console.error(error)
    process.exit(1)
  },
)
