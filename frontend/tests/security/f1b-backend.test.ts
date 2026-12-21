import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { NextRequest } from 'next/server'

/**
 * F1 parte B (S8–S15, 1c y extras), sobre el código real.
 *
 * Sustituido, y solo esto:
 * - La BD: almacén en memoria con la interfaz de Prisma que usan estas rutas (global.__prisma); guarda de verdad, para
 *   comprobar el EFECTO (qué queda guardado), no solo el código de estado.
 * - Las respuestas externas, interceptando fetch: identitytoolkit (Firebase) y generativelanguage (Gemini).
 *   Cualquier otra petición externa hace fallar el test.
 * Corre en su propio proceso (run-all lo lanza aparte) porque fija global.__prisma.
 */

type Row = Record<string, unknown>

function memoryDb() {
  const users: Row[] = [
    { id: 1, uid: 'uid-admin', email: 'jefe@example.com', name: 'Jefe', alias: 'jefe', role: 'admin', avatar_id: '/avatar-original.png', credits: 0 },
    { id: 2, uid: 'uid-user', email: 'usuario@example.com', name: 'Usuario', alias: 'usuario', role: 'user', avatar_id: '/avatar-original.png', credits: 0 },
  ]
  const settings: Row[] = []
  const posts: Row[] = []
  const pick = (where: Row) => users.find((u) => Object.entries(where).every(([k, v]) => u[k] === v)) ?? null
  return {
    users,
    settings,
    posts,
    client: {
      user: {
        findUnique: async ({ where }: { where: Row }) => (pick(where) ? { ...pick(where) } : null),
        update: async ({ where, data }: { where: Row; data: Row }) => {
          const u = pick(where)
          if (!u) throw new Error('no user')
          Object.assign(u, data)
          return { ...u }
        },
      },
      appSetting: {
        findMany: async () => settings.map((s) => ({ ...s })),
        upsert: async ({ where, update, create }: { where: { key: string }; update: Row; create: Row }) => {
          const row = settings.find((s) => s.key === where.key)
          if (row) Object.assign(row, update)
          else settings.push({ ...create })
          return { ...(row ?? create) }
        },
      },
      blogPost: {
        findMany: async () => posts.map((p) => ({ ...p })),
        create: async ({ data }: { data: Row }) => {
          const row = { id: 500 + posts.length, created_at: new Date(), updated_at: new Date(), ...data }
          posts.push(row)
          return { ...row }
        },
      },
      $transaction: async (ops: Promise<unknown>[]) => Promise.all(ops),
    },
  }
}

const PNG_HEADER = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])

export async function runF1bBackendTest() {
  const { prepareTestEnv, NO_DATABASE_URL } = await import('../test-env')
  // 1c: aunque el entorno traiga una DATABASE_URL (p. ej. de .env.local), sin TEST_DATABASE_URL se sustituye
  const fakeEnv: Record<string, string | undefined> = { DATABASE_URL: 'postgresql://real:secret@db.example.com/prod' }
  assert.equal(prepareTestEnv(fakeEnv).hasTestDatabase, false)
  assert.equal(fakeEnv.DATABASE_URL, NO_DATABASE_URL, '1c: sin TEST_DATABASE_URL, la BD de .env.local no se usa')
  const withTestDb: Record<string, string | undefined> = { DATABASE_URL: 'postgresql://real/prod', TEST_DATABASE_URL: 'postgresql://t/test' }
  assert.equal(prepareTestEnv(withTestDb).hasTestDatabase, true)
  assert.equal(withTestDb.DATABASE_URL, 'postgresql://t/test', '1c: con TEST_DATABASE_URL, esa y solo esa')

  process.env.DATABASE_URL = 'postgresql://memory:memory@127.0.0.1:1/f1b_backend_test'
  process.env.NEXT_PUBLIC_FIREBASE_API_KEY = 'local-test-only'
  process.env.GEMINI_API_KEY = 'local-test-only'
  process.env.BLOG_AGENT_API_KEY = crypto.randomBytes(24).toString('hex')
  delete process.env.GEMINI_MODEL
  delete process.env.FIREBASE_PRIVATE_KEY
  delete process.env.FIREBASE_CLIENT_EMAIL
  const db = memoryDb()
  ;(globalThis as { __prisma?: unknown }).__prisma = db.client

  const geminiUrls: string[] = []
  globalThis.fetch = async (input, init) => {
    const url = String(input instanceof Request ? input.url : input)
    if (url.startsWith('https://identitytoolkit.googleapis.com/v1/accounts:lookup')) {
      const { idToken } = JSON.parse(String(init?.body || '{}'))
      const uid = { 'token-admin': 'uid-admin', 'token-user': 'uid-user' }[idToken as string]
      if (uid) return Response.json({ users: [{ localId: uid, email: `${uid}@example.com`, emailVerified: true }] })
      return Response.json({ error: { message: 'INVALID_ID_TOKEN' } }, { status: 400 })
    }
    if (url.startsWith('https://generativelanguage.googleapis.com/')) {
      geminiUrls.push(url)
      return Response.json({ error: { message: 'test stops here' } }, { status: 500 })
    }
    if (url === 'https://images.example.test/cara.png') {
      return new Response(PNG_HEADER, { headers: { 'content-type': 'image/png' } })
    }
    throw new Error(`Unexpected external request in F1b test: ${url}`)
  }
  const json = (method: string, url: string, token: string, body: unknown) =>
    new NextRequest(url, {
      method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })

  // S8: lista blanca de ajustes
  const settings = await import('../../src/app/api/admin/settings/route')
  const postSettings = (body: unknown) => settings.POST(json('POST', 'http://localhost/api/admin/settings', 'token-admin', body))
  assert.equal((await postSettings({ isAdminBypass: true })).status, 400, 'S8: clave desconocida → 400')
  assert.equal((await postSettings({ maintenanceMode: 'yes' })).status, 400, 'S8: tipo incorrecto → 400')
  assert.equal((await postSettings({ creditCostAnalysis: 1, extra: 1 })).status, 400, 'S8: una clave válida no cuela una desconocida')
  assert.equal(db.settings.length, 0, 'S8: nada de lo rechazado se guardó')
  assert.equal((await postSettings({ maintenanceMode: true })).status, 200, 'Control: clave conocida → 200')
  assert.deepEqual(db.settings, [{ key: 'maintenanceMode', value: 'true' }])

  // S9: el perfil no cambia el email (ni avatar_id)
  const profile = await import('../../src/app/api/users/profile/route')
  const putProfile = (body: unknown) => profile.PUT(json('PUT', 'http://localhost/api/users/profile', 'token-user', body))
  const changed = await putProfile({ email: 'otro@example.com', name: 'Nuevo nombre' })
  assert.equal(changed.status, 400, 'S9: email distinto → 400')
  assert.equal(db.users[1].email, 'usuario@example.com', 'S9: el email no cambió')
  assert.equal(db.users[1].name, 'Usuario', 'S9: la petición rechazada no cambió nada')
  const same = await putProfile({ email: 'USUARIO@example.com', name: 'Nuevo nombre', avatar_id: 'https://evil.example/x.png' })
  assert.equal(same.status, 200, 'Control: el mismo email (el formulario lo reenvía) no bloquea')
  assert.equal(db.users[1].name, 'Nuevo nombre', 'Control: el nombre sí se guarda')
  assert.equal(db.users[1].avatar_id, '/avatar-original.png', 'S9: avatar_id ya no se acepta en el perfil')

  // S10: tipo real por los bytes
  const { detectImageType } = await import('../../src/lib/security/imageSignature')
  assert.equal(detectImageType(PNG_HEADER)?.mime, 'image/png')
  assert.equal(detectImageType(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]))?.mime, 'image/jpeg')
  assert.equal(detectImageType(new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 '))?.mime, 'image/webp')
  assert.equal(detectImageType(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>')), null)
  assert.equal(detectImageType(new TextEncoder().encode('<?php echo 1; ?>')), null)
  const upload = await import('../../src/app/api/asesor-estilo/upload/route')
  const form = new FormData()
  form.append('file', new File(['<html><script>alert(1)</script></html>'], 'foto.png', { type: 'image/png' }))
  const disguised = await upload.POST(
    new Request('http://localhost/api/asesor-estilo/upload', { method: 'POST', headers: { authorization: 'Bearer token-user' }, body: form }),
  )
  assert.equal(disguised.status, 415, 'S10: HTML con file.type image/png → 415 (no llega al almacenamiento)')

  // S11: archivos crudos fuera de public; la clave de IndexNow se queda
  const publicDir = path.join(process.cwd(), 'public')
  const servedTxt = fs.readdirSync(publicDir, { recursive: true }).map(String).filter((f) => f.toLowerCase().endsWith('.txt')).sort()
  assert.deepEqual(servedTxt, ['e34badb8a811325e124a934be30b88e9.txt', 'robots.txt'], 'S11: solo quedan la clave de IndexNow y robots.txt')
  assert.equal(fs.readFileSync(path.join(publicDir, 'e34badb8a811325e124a934be30b88e9.txt'), 'utf8').trim(), 'e34badb8a811325e124a934be30b88e9', 'S11: clave IndexNow intacta')
  assert.ok(fs.existsSync(path.join(process.cwd(), '..', 'docs', 'content-sources', 'blog', 'Articulos categoria 1 Triarvon.txt')), 'S11: los textos siguen en el repo, fuera de public')

  // S12: el seed se niega a escribir sin confirmación, y nunca en producción
  const { assertDestructiveSeedAllowed } = await import('../../src/lib/server/seedGuard')
  const url = 'postgresql://u:p@db.example.com:5432/app'
  assert.throws(() => assertDestructiveSeedAllowed({ DATABASE_URL: url }), /SEED_CONFIRM_DELETE_BLOG_POSTS=db\.example\.com/)
  assert.throws(() => assertDestructiveSeedAllowed({ DATABASE_URL: url, SEED_CONFIRM_DELETE_BLOG_POSTS: 'otro-host' }), /bloqueado/)
  assert.throws(() => assertDestructiveSeedAllowed({ DATABASE_URL: url, SEED_CONFIRM_DELETE_BLOG_POSTS: 'db.example.com', VERCEL: '1' }), /producción/)
  assert.throws(() => assertDestructiveSeedAllowed({ DATABASE_URL: url, SEED_CONFIRM_DELETE_BLOG_POSTS: 'db.example.com', NODE_ENV: 'production' }), /producción/)
  assert.equal(assertDestructiveSeedAllowed({ DATABASE_URL: url, SEED_CONFIRM_DELETE_BLOG_POSTS: 'db.example.com' }), 'db.example.com')
  // Efecto: el seed real termina con error antes de conectar (BD en un puerto cerrado, sin confirmación)
  const seedEnv: NodeJS.ProcessEnv = { ...process.env, DATABASE_URL: 'postgresql://u:p@127.0.0.1:1/seed_guard_test', NODE_ENV: 'development' }
  delete seedEnv.SEED_CONFIRM_DELETE_BLOG_POSTS
  const seed = spawnSync(process.execPath, ['--import', 'tsx', path.join('prisma', 'seed.ts')], { env: seedEnv, encoding: 'utf8' })
  assert.notEqual(seed.status, 0, 'S12: el seed sin confirmación termina con error')
  assert.match(`${seed.stderr}${seed.stdout}`, /Seed destructivo bloqueado/, 'S12: y dice por qué')
  assert.doesNotMatch(`${seed.stderr}${seed.stdout}`, /Seeding blog categories|ECONNREFUSED/, 'S12: sin llegar a escribir ni a conectar')

  // S13: la clave del cifrado se deriva una vez; los mensajes antiguos se siguen descifrando
  const testEncryptionKey = crypto.randomBytes(16).toString('hex')
  process.env.COACH_ENCRYPTION_KEY = testEncryptionKey
  const realScrypt = crypto.scryptSync
  let scryptCalls = 0
  ;(crypto as { scryptSync: typeof crypto.scryptSync }).scryptSync = ((...args: Parameters<typeof crypto.scryptSync>) => {
    scryptCalls++
    return realScrypt(...args)
  }) as typeof crypto.scryptSync
  const encryption = await import('../../src/lib/coach-triarvon/encryption')
  for (let i = 0; i < 25; i++) assert.equal(encryption.decryptMessage(encryption.encryptMessage(`mensaje ${i}`)), `mensaje ${i}`)
  assert.equal(scryptCalls, 1, `S13: 50 operaciones, una sola derivación (hubo ${scryptCalls})`)
  ;(crypto as { scryptSync: typeof crypto.scryptSync }).scryptSync = realScrypt
  const legacyKey = realScrypt(testEncryptionKey, 'triarvon-salt', 32)
  const iv = crypto.randomBytes(16)
  const cipher = crypto.createCipheriv('aes-256-gcm', legacyKey, iv)
  const encrypted = cipher.update('mensaje guardado antes', 'utf8', 'hex') + cipher.final('hex')
  const stored = `${iv.toString('hex')}:${cipher.getAuthTag().toString('hex')}:${encrypted}`
  assert.equal(encryption.decryptMessage(stored), 'mensaje guardado antes', 'S13: misma derivación, los mensajes guardados se leen')

  // S14: la tarea en segundo plano se ejecuta y sus errores no se propagan
  const { runAfterResponse } = await import('../../src/lib/server/background')
  let ran = false
  runAfterResponse(async () => {
    ran = true
  }, 'test')
  runAfterResponse(async () => {
    throw new Error('fallo del estratega')
  }, 'test')
  await new Promise((resolve) => setTimeout(resolve, 10))
  assert.equal(ran, true, 'S14: la tarea se ejecuta')

  // S15: aviso de enlaces internos en la respuesta de publicación (sin bloquear)
  const { findInternalLinkIssues } = await import('../../src/lib/blog/internalLinks')
  const content = [
    '[Fuerza a los 40](/blog/entrenamiento-y-energia-fisica/entrenamiento-fuerza-hombres-40-anos)',
    '[Categoría](https://www.triarvon.com/blog/mentalidad-y-disciplina/)',
    '[Coach](/herramientas/couch_triarvono#chat)',
    '[Roto](/blog/mentalidad-y-disciplina/disciplina-masculina-habitos-guia-imparable)',
    '<a href="https://triarvon.com/blog/mentalidad-y-disciplina/como-ser-mas-disciplinado-en-la-vida">viejo</a>',
    '[Externo](https://example.com/blog/x) ![img](/images/foto.png) [Autor](/autor/andres-guerrero)',
  ].join('\n\n')
  const issues = await findInternalLinkIssues(content)
  assert.deepEqual(
    issues.map((i) => [i.path, i.reason]),
    [
      ['/blog/mentalidad-y-disciplina/disciplina-masculina-habitos-guia-imparable', 'not_found'],
      ['/blog/mentalidad-y-disciplina/como-ser-mas-disciplinado-en-la-vida', 'redirected'],
    ],
    'S15: solo el enlace roto y el redirigido',
  )
  const articles = await import('../../src/app/api/admin/blog/articles/route')
  const published = await articles.POST(
    json('POST', 'http://localhost/api/admin/blog/articles', process.env.BLOG_AGENT_API_KEY as string, {
      title: 'Artículo de prueba con enlaces',
      content: `Texto del artículo de prueba.\n\n${content}\n\n[A sí mismo](/blog/mentalidad-y-disciplina/articulo-de-prueba-con-enlaces)`,
      slug: 'articulo-de-prueba-con-enlaces',
      category_slug: 'mentalidad-y-disciplina',
      status: 'draft',
    }),
  )
  const publishedBody = await published.json()
  assert.equal(published.status, 201, 'S15: la publicación no se bloquea (flujo del agente intacto)')
  assert.equal(db.posts.length, 1, 'S15: el artículo se guardó')
  assert.ok(Array.isArray(publishedBody.internal_link_issues), 'S15: la respuesta de publicación trae internal_link_issues')
  assert.deepEqual(
    publishedBody.internal_link_issues.map((i: { reason: string }) => i.reason),
    ['not_found', 'redirected'],
    'S15: la respuesta avisa de los enlaces rotos (y no del enlace a sí mismo)',
  )

  // Extra: el asesor ya no usa el modelo retirado por defecto
  const asesor = await import('../../src/lib/asesor-estilo/ai/gemini')
  await asesor.analyzeImageWithGemini('https://images.example.test/cara.png').catch(() => null)
  assert.ok(geminiUrls.length > 0, 'Control: el análisis llamó a Gemini')
  assert.ok(geminiUrls.every((u) => u.includes('/models/gemini-3.5-flash-lite:')), `Extra: modelo por defecto vigente (${geminiUrls[0]?.split('?')[0]})`)

  console.log('F1b backend tests passed (S8 settings whitelist, S9 profile email, S10 magic bytes, S11 public files, S12 seed guard, S13 key derivation, S14 background, S15 link warnings, 1c test env, asesor model)')
}

const logsDir = path.join(process.cwd(), 'logs')
const logsExisted = fs.existsSync(logsDir)
runF1bBackendTest().then(
  () => {
    if (!logsExisted) fs.rmSync(logsDir, { recursive: true, force: true })
    process.exit(0)
  },
  (error) => {
    if (!logsExisted) fs.rmSync(logsDir, { recursive: true, force: true })
    console.error(error)
    process.exit(1)
  },
)
