import assert from 'node:assert/strict'

/**
 * F3/P11: al rechazar las cookies analíticas (también después de haberlas aceptado, desde «Preferencias de cookies»)
 * se borran `_ga` y `_ga_*`. Se prueba con un tarro de cookies que imita al navegador (como Chrome: una cookie del
 * host y otra con `domain=` son distintas aunque el dominio coincida; una escritura caducada solo borra la que tiene
 * mismo nombre, dominio y path; un `domain=` ajeno al host se ignora).
 */
type Cookie = { name: string; value: string; key: string; domain: string; hostOnly: boolean; path: string }

function makeJar(host: string) {
  const jar = new Map<string, Cookie>()
  const doc = {
    get cookie() {
      return [...jar.values()]
        .filter((c) => (c.hostOnly ? c.domain === host : host === c.domain || host.endsWith(`.${c.domain}`)))
        .map((c) => `${c.name}=${c.value}`)
        .join('; ')
    },
    set cookie(raw: string) {
      const [pair, ...attrs] = raw.split(';').map((p) => p.trim())
      const eq = pair.indexOf('=')
      const name = pair.slice(0, eq)
      const value = pair.slice(eq + 1)
      let domain: string | null = null
      let path = '/'
      let expired = false
      for (const attr of attrs) {
        const [k, v = ''] = attr.split('=')
        const key = k.toLowerCase()
        if (key === 'domain') domain = v.replace(/^\./, '').toLowerCase()
        if (key === 'path') path = v
        if (key === 'max-age' && Number(v) <= 0) expired = true
        if (key === 'expires' && new Date(v).getTime() < Date.now()) expired = true
      }
      if (domain && !(host === domain || host.endsWith(`.${domain}`))) return // el navegador la rechaza
      const hostOnly = domain === null
      const cookieDomain = domain ?? host
      const id = `${name}|${hostOnly ? cookieDomain : `.${cookieDomain}`}|${path}`
      if (expired) jar.delete(id)
      else jar.set(id, { name, value, key: id, domain: cookieDomain, hostOnly, path })
    },
  }
  const set = (name: string, domain: string | null) =>
    (doc.cookie = `${name}=v; path=/${domain ? `; domain=${domain}` : ''}`)
  return { jar, doc, set }
}

async function main() {
  const consent = await import('../../src/lib/consent')

  // Dominios candidatos
  assert.deepEqual(consent.cookieDomainsFor('www.triarvon.com'), ['www.triarvon.com', 'triarvon.com'])
  assert.deepEqual(consent.cookieDomainsFor('localhost'), ['localhost'])
  assert.deepEqual(consent.cookieDomainsFor('127.0.0.1'), ['127.0.0.1'])

  // Efecto: producción (www), con cookies de GA en .triarvon.com y otra del host
  const host = 'www.triarvon.com'
  const { jar, doc, set } = makeJar(host)
  set('_ga', '.triarvon.com')
  set('_ga_W4EP5DLSPH', '.triarvon.com')
  set('_ga_HOSTONLY', null)
  set('auth_token', null)
  set('preferencia', '.triarvon.com')
  const events: string[] = []
  const store = new Map<string, string>()
  Object.assign(globalThis, {
    document: doc,
    window: { location: { hostname: host }, dispatchEvent: (e: CustomEvent) => events.push(String(e.detail)) },
    localStorage: { setItem: (k: string, v: string) => store.set(k, v), getItem: (k: string) => store.get(k) ?? null },
  })

  consent.saveConsent('accepted')
  assert.equal(consent.analyticsCookieNames(doc.cookie).length, 3, 'aceptar no borra nada')

  consent.saveConsent('rejected')
  const left = [...jar.values()].map((c) => c.name).sort()
  assert.deepEqual(left, ['auth_token', 'preferencia'], `al rechazar quedan solo las que no son de GA (quedan: ${left})`)
  assert.equal(store.get('cookie_consent'), 'rejected')
  assert.deepEqual(events, ['accepted', 'rejected'], 'el evento se sigue emitiendo')

  // localhost: cookie del host
  const local = makeJar('localhost')
  local.set('_ga', null)
  consent.clearAnalyticsCookies(local.doc, 'localhost')
  assert.equal(local.jar.size, 0, 'localhost: se borra la cookie del host')

  console.log('GA cookie tests passed (rejecting consent deletes _ga and _ga_* on the host and parent domains)')
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e)
    process.exit(1)
  },
)
