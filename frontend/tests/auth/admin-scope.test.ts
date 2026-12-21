import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { NextRequest } from 'next/server'

/**
 * S1 (F1): la clave del agente del blog abre SOLO las rutas del blog. Usuarios, cambio de rol, compras y ajustes
 * exigen un administrador humano (idToken de Firebase + rol "admin" en la BD).
 *
 * Se llaman los handlers reales de las rutas. Lo único sustituido:
 * - La BD: un almacén en memoria con la interfaz de Prisma que usan estas rutas (global.__prisma), que guarda de verdad,
 *   para comprobar el EFECTO (que el rol no cambia), no solo el código de estado.
 * - La respuesta del proveedor de identidad de Firebase (identitytoolkit). Cualquier otra petición externa falla el test.
 * Corre en su propio proceso (run-all lo lanza aparte) porque fija global.__prisma.
 */

type Row = Record<string, unknown>

function memoryDb() {
  const users: Row[] = [
    { id: 1, uid: 'uid-admin', email: 'jefe@example.com', name: 'Admin', role: 'admin', credits: 0 },
    { id: 2, uid: 'uid-user', email: 'usuario@example.com', name: 'Usuario', role: 'user', credits: 0 },
  ]
  const settings: Row[] = [{ key: 'maintenanceMode', value: 'false' }]
  const purchases: Row[] = [{ id: 1, user_id: 2, amount_paid: 1000, status: 'completed', created_at: new Date() }]
  const findUser = (where: Row) => users.find((u) => Object.entries(where).every(([k, v]) => u[k] === v)) ?? null
  return {
    users,
    settings,
    client: {
      user: {
        findUnique: async ({ where }: { where: Row }) => (findUser(where) ? { ...findUser(where) } : null),
        findFirst: async () => ({ ...users[0] }),
        count: async () => users.length,
        findMany: async () => users.map((u) => ({ ...u })),
        update: async ({ where, data }: { where: Row; data: Row }) => {
          const user = findUser(where)
          if (!user) throw new Error('not found')
          Object.assign(user, data)
          return { ...user }
        },
      },
      purchase: {
        count: async () => purchases.length,
        findMany: async () => purchases.map((p) => ({ ...p, user: { email: 'usuario@example.com', name: 'Usuario' } })),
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
      blogPost: { findMany: async () => [] },
      $transaction: async (ops: Promise<unknown>[]) => Promise.all(ops),
    },
  }
}

export async function runAdminScopeTest() {
  process.env.DATABASE_URL = 'postgresql://memory:memory@127.0.0.1:1/admin_scope_test'
  process.env.NEXT_PUBLIC_FIREBASE_API_KEY = 'local-test-only'
  delete process.env.FIREBASE_PRIVATE_KEY
  delete process.env.FIREBASE_CLIENT_EMAIL
  const agentKey = crypto.randomBytes(24).toString('hex')
  process.env.BLOG_AGENT_API_KEY = agentKey

  const db = memoryDb()
  ;(globalThis as { __prisma?: unknown }).__prisma = db.client

  globalThis.fetch = async (input, init) => {
    const url = String(input instanceof Request ? input.url : input)
    if (url.startsWith('https://identitytoolkit.googleapis.com/v1/accounts:lookup')) {
      const { idToken } = JSON.parse(String(init?.body || '{}'))
      const uid = { 'firebase-token-admin': 'uid-admin', 'firebase-token-user': 'uid-user' }[idToken as string]
      if (uid) return Response.json({ users: [{ localId: uid, email: `${uid}@example.com`, emailVerified: true }] })
      return Response.json({ error: { message: 'INVALID_ID_TOKEN' } }, { status: 400 })
    }
    throw new Error(`Unexpected external request in admin scope test: ${url}`)
  }

  const blog = await import('../../src/app/api/admin/blog/articles/route')
  const users = await import('../../src/app/api/admin/users/route')
  const role = await import('../../src/app/api/admin/users/[id]/role/route')
  const purchases = await import('../../src/app/api/admin/purchases/route')
  const settings = await import('../../src/app/api/admin/settings/route')

  const req = (path: string, token: string, init: { method?: string; body?: unknown } = {}) =>
    new NextRequest(`http://localhost${path}`, {
      method: init.method ?? 'GET',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    })
  const calls = (token: string) => ({
    blog: () => blog.GET(req('/api/admin/blog/articles', token)),
    users: () => users.GET(req('/api/admin/users', token)),
    role: () =>
      role.PUT(req('/api/admin/users/2/role', token, { method: 'PUT', body: { role: 'admin' } }), {
        params: Promise.resolve({ id: '2' }),
      }),
    purchases: () => purchases.GET(req('/api/admin/purchases', token)),
    settingsGet: () => settings.GET(req('/api/admin/settings', token)),
    settingsPost: () => settings.POST(req('/api/admin/settings', token, { method: 'POST', body: { maintenanceMode: true } })),
  })

  // 1. La clave del agente: blog sí; usuarios, rol, compras y ajustes no
  const agent = calls(agentKey)
  assert.equal((await agent.blog()).status, 200, 'La clave del agente abre el blog (Socio sigue publicando)')
  for (const [name, call] of Object.entries(agent)) {
    if (name === 'blog') continue
    const status = (await call()).status
    assert.ok(status === 401 || status === 403, `La clave del agente NO abre ${name} (dio ${status})`)
  }
  assert.equal(db.users.find((u) => u.id === 2)?.role, 'user', 'Efecto: el agente no pudo cambiar el rol')
  assert.equal(db.settings.find((s) => s.key === 'maintenanceMode')?.value, 'false', 'Efecto: el agente no pudo cambiar ajustes')

  // 2. Un usuario normal con token válido: nada
  const user = calls('firebase-token-user')
  for (const [name, call] of Object.entries(user)) {
    const status = (await call()).status
    assert.ok(status === 401 || status === 403, `Un usuario sin rol admin NO abre ${name} (dio ${status})`)
  }

  // 3. Control: el administrador humano entra en todo, y su cambio de rol sí se guarda
  const admin = calls('firebase-token-admin')
  for (const [name, call] of Object.entries(admin)) {
    if (name === 'role') continue
    assert.equal((await call()).status, 200, `El administrador abre ${name}`)
  }
  assert.equal((await admin.role()).status, 200)
  assert.equal(db.users.find((u) => u.id === 2)?.role, 'admin', 'Control: el administrador sí cambia el rol')

  console.log('Admin scope tests passed (agent key: blog only; users, role, purchases and settings: human admin only)')
}

runAdminScopeTest().then(
  () => process.exit(0),
  (error) => {
    console.error(error)
    process.exit(1)
  },
)
