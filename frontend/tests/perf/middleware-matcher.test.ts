import assert from 'node:assert/strict'

/**
 * El middleware solo corre en las rutas que protege (/admin y /dashboard): ni en el blog, ni en la portada, ni en las
 * herramientas, ni en las API ni en los archivos estáticos (consumo de Vercel, 23-dic-2026). Se comprueba con la
 * función de Next que aplica el matcher de verdad (unstable_doesMiddlewareMatch) y se ejecuta el middleware real para
 * ver que /admin y /dashboard siguen protegidos: sin la cookie __session, redirección a /?auth=required.
 */
async function run() {
  const { unstable_doesMiddlewareMatch } = await import('next/experimental/testing/server')
  const { NextRequest } = await import('next/server')
  const { middleware, config } = await import('../../src/middleware')
  const matches = (url: string) => unstable_doesMiddlewareMatch({ config, url })

  const protectedUrls = ['/admin', '/admin/', '/admin/dashboard', '/admin/dashboard/blog', '/admin/dashboard/blog/123', '/dashboard', '/dashboard/x/y']
  for (const url of protectedUrls) assert.equal(matches(url), true, `${url}: pasa por el middleware`)

  const freeUrls = [
    '/', '/blog', '/blog/mentalidad-y-disciplina', '/blog/mentalidad-y-disciplina/disciplina-mental-como-espartano',
    '/herramientas', '/herramientas/asesor-estilo', '/credits', '/perfil', '/nosotros', '/links', '/sitemap.xml', '/llms.txt',
    '/api/blog', '/api/admin/blog/articles', '/_next/image?url=%2Flogo.png&w=64&q=75', '/_next/static/chunks/main.js',
    '/favicon.ico', '/Triarvon/triarvon-logo-transparent.png', '/administracion', '/admins',
  ]
  for (const url of freeUrls) assert.equal(matches(url), false, `${url}: NO pasa por el middleware`)

  // Siguen protegidas: sin sesión, a la portada con ?auth=required; con la cookie, sigue (el rol lo mira el layout)
  for (const url of ['/admin', '/admin/dashboard/blog', '/dashboard']) {
    const res = await middleware(new NextRequest(`https://www.triarvon.com${url}`))
    assert.ok(res.status === 307 || res.status === 308, `${url} sin sesión: redirección (${res.status})`)
    const location = new URL(res.headers.get('location') ?? '')
    assert.equal(location.pathname, '/', `${url} sin sesión: a la portada`)
    assert.equal(location.searchParams.get('auth'), 'required')
    const withCookie = await middleware(new NextRequest(`https://www.triarvon.com${url}`, { headers: { cookie: '__session=valor-de-prueba' } }))
    assert.equal(withCookie.headers.get('location'), null, `${url} con la cookie: sin redirección`)
    assert.equal(withCookie.headers.get('x-middleware-next'), '1', `${url} con la cookie: sigue`)
  }

  console.log(`Middleware matcher: ${protectedUrls.length} protected paths run it, ${freeUrls.length} public/static/API paths do not; /admin and /dashboard still redirect without a session`)
}

run().then(
  () => process.exit(0),
  (error) => {
    console.error(error)
    process.exit(1)
  },
)
