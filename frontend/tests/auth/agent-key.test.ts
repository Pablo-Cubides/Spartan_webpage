import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

/**
 * Efecto real sobre una ruta de administración: GET /api/admin/blog/articles con distintos Bearer.
 * - La BD está caída DE VERDAD: DATABASE_URL apunta a un puerto local cerrado (no hay mock de Prisma).
 * - Lo único simulado es la respuesta del proveedor de identidad de Firebase (identitytoolkit), para
 *   tener un token "válido" de xadmin@gmail.com sin credenciales reales. Cualquier otra petición externa falla el test.
 */
const OLD_PUBLISHED_KEY = ['triarvon', 'agent', 'key', '2026'].join('-')

export async function runAgentKeyTest() {
  const saved = {
    DATABASE_URL: process.env.DATABASE_URL,
    DIRECT_URL: process.env.DIRECT_URL,
    BLOG_AGENT_API_KEY: process.env.BLOG_AGENT_API_KEY,
    NEXT_PUBLIC_FIREBASE_API_KEY: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
    FIREBASE_PRIVATE_KEY: process.env.FIREBASE_PRIVATE_KEY,
    FIREBASE_CLIENT_EMAIL: process.env.FIREBASE_CLIENT_EMAIL,
  }
  process.env.DATABASE_URL = 'postgresql://nobody:nothing@127.0.0.1:1/auth_test_db_down'
  process.env.DIRECT_URL = process.env.DATABASE_URL
  process.env.NEXT_PUBLIC_FIREBASE_API_KEY = 'local-test-only'
  delete process.env.FIREBASE_PRIVATE_KEY
  delete process.env.FIREBASE_CLIENT_EMAIL

  const originalFetch = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    const url = String(input instanceof Request ? input.url : input)
    if (url.startsWith('https://identitytoolkit.googleapis.com/v1/accounts:lookup')) {
      const { idToken } = JSON.parse(String(init?.body || '{}'))
      if (idToken === 'firebase-token-xadmin') {
        return Response.json({ users: [{ localId: 'uid-xadmin', email: 'xadmin@gmail.com', emailVerified: true }] })
      }
      return Response.json({ error: { message: 'INVALID_ID_TOKEN' } }, { status: 400 })
    }
    throw new Error(`Unexpected external request in auth test: ${url}`)
  }

  try {
    const { prisma } = await import('../../src/lib/server/prisma')
    await assert.rejects(prisma.user.findFirst(), 'Precondición: la BD de esta prueba debe estar caída')

    const route = await import('../../src/app/api/admin/blog/articles/route')
    const call = (token: string) =>
      route.GET(new Request('http://localhost/api/admin/blog/articles', { headers: { authorization: `Bearer ${token}` } }) as never)

    delete process.env.BLOG_AGENT_API_KEY
    assert.equal((await call(OLD_PUBLISHED_KEY)).status, 401, 'Sin variable, la clave antigua publicada no entra')
    assert.equal((await call('cualquier-cosa')).status, 401, 'Sin variable, ninguna clave de agente entra')

    process.env.BLOG_AGENT_API_KEY = OLD_PUBLISHED_KEY
    assert.equal((await call(OLD_PUBLISHED_KEY)).status, 401, 'Aunque se configure, la clave publicada se rechaza')

    const realKey = crypto.randomBytes(24).toString('hex')
    process.env.BLOG_AGENT_API_KEY = realKey
    assert.equal((await call(OLD_PUBLISHED_KEY)).status, 401, 'Con otra clave configurada, la antigua no entra')
    assert.equal((await call(realKey.slice(0, -1) + 'x')).status, 401, 'Una clave casi igual no entra')
    assert.notEqual((await call(realKey)).status, 401, 'Control: la clave configurada sí entra')

    assert.equal((await call('firebase-token-xadmin')).status, 401, 'Email con «admin» y BD caída: se deniega')
    // Panel (componente de cliente, sin entorno de navegador en las pruebas): comprobación sobre el código que se envía al navegador.
    const panel = fs.readFileSync(path.join('src', 'app', 'admin', 'dashboard', 'blog', 'page.tsx'), 'utf8')
    assert.ok(!panel.includes(OLD_PUBLISHED_KEY), 'El panel no contiene la clave publicada')
    assert.ok(!/getIdToken\(\)\)?\s*\|\|/.test(panel), 'El panel no tiene respaldo cuando falta el ID token')
    console.log('Admin auth tests passed (agent key fails closed, no email fallback)')
  } finally {
    globalThis.fetch = originalFetch
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
}

// Se ejecuta en su propio proceso (run-all lo lanza aparte) para que el cliente Prisma con la BD caída
// no quede cacheado para las demás pruebas.
runAgentKeyTest().then(
  () => process.exit(0),
  (error) => {
    console.error(error)
    process.exit(1)
  },
)
