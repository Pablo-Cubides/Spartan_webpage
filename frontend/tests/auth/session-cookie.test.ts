import assert from 'node:assert/strict'
import { NextRequest } from 'next/server'

/**
 * auth-admin: criterios que citaban users/signup-bonus.test.ts (retirado en F2), que nunca los probó.
 * - Sin cookie de sesión, /admin y /dashboard redirigen a /?auth=required (middleware real).
 * - Al cerrar sesión (DELETE /api/auth/session) la cookie __session se borra.
 * Sin BD ni red.
 */
async function main() {
  const { middleware } = await import('../../src/middleware')
  const session = await import('../../src/app/api/auth/session/route')

  for (const path of ['/admin', '/admin/users', '/dashboard']) {
    const res = await middleware(new NextRequest(`http://localhost${path}`))
    assert.ok(res.status === 307 || res.status === 308, `${path} sin sesión redirige (dio ${res.status})`)
    const location = new URL(res.headers.get('location') as string)
    assert.equal(location.pathname, '/')
    assert.equal(location.searchParams.get('auth'), 'required', `${path}: ?auth=required`)
  }
  const withCookie = await middleware(new NextRequest('http://localhost/admin', { headers: { cookie: '__session=algo' } }))
  assert.equal(withCookie.headers.get('location'), null, 'Control: con cookie no redirige (el rol lo comprueba el layout)')
  const publicPage = await middleware(new NextRequest('http://localhost/blog'))
  assert.equal(publicPage.headers.get('location'), null, 'Control: una página pública no redirige')

  const out = await session.DELETE()
  const setCookie = out.headers.get('set-cookie') ?? ''
  assert.match(setCookie, /__session=;/, 'logout: __session vacía')
  assert.match(setCookie, /Expires=Thu, 01 Jan 1970|Max-Age=0/i, 'logout: __session caducada')

  console.log('Session cookie tests passed (redirect to /?auth=required without __session; logout deletes __session)')
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error)
    process.exit(1)
  },
)
