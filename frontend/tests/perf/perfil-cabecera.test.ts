import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

/**
 * La cabecera no pide /api/users/profile (Firebase + BD) en cada carga de página: guarda nombre, alias y rol en la
 * pestaña (sessionStorage) por uid, 10 minutos; se borra al cerrar sesión y al editar el perfil. Se ejecuta el módulo
 * real con un sessionStorage en memoria, y se comprueba en el código de Header que lee la caché antes de pedir.
 */
function memoryStorage(): Storage {
  const data = new Map<string, string>()
  return {
    get length() { return data.size },
    key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
    setItem: (k: string, v: string) => { data.set(k, String(v)) },
    removeItem: (k: string) => { data.delete(k) },
    clear: () => data.clear(),
  }
}

async function run() {
  const store = memoryStorage()
  ;(globalThis as { window?: unknown }).window = { sessionStorage: store }
  const cache = await import('../../src/lib/client/header-profile-cache')
  const t0 = 1_800_000_000_000

  assert.equal(cache.readCachedHeaderProfile('uid-a', t0), null, 'Vacía: hay que pedirlo')
  cache.writeCachedHeaderProfile('uid-a', { role: 'admin', alias: 'Andrés', name: 'Andrés G.', email: 'no-guardar@example.invalid', credits: 7 } as never, t0)
  assert.deepEqual(cache.readCachedHeaderProfile('uid-a', t0 + 1000), { role: 'admin', alias: 'Andrés', name: 'Andrés G.' }, 'Segunda carga: sale de la caché')
  assert.ok(!JSON.stringify([...Array(store.length)].map((_, i) => store.getItem(store.key(i)!))).match(/no-guardar|credits/), 'Solo guarda nombre, alias y rol (ni email ni créditos)')
  assert.equal(cache.readCachedHeaderProfile('uid-b', t0 + 1000), null, 'Otro usuario: no ve el perfil del anterior')
  assert.ok(cache.readCachedHeaderProfile('uid-a', t0 + cache.HEADER_PROFILE_TTL_MS) !== null, 'A los 10 min justos: todavía vale')
  assert.equal(cache.readCachedHeaderProfile('uid-a', t0 + cache.HEADER_PROFILE_TTL_MS + 1), null, 'Pasados 10 min: se vuelve a pedir (un cambio de rol se ve como mucho 10 min después)')
  assert.equal(cache.readCachedHeaderProfile('uid-a', t0 - 1), null, 'Reloj hacia atrás: no se fía')
  store.setItem('triarvon:header-profile:uid-a', '{roto')
  assert.equal(cache.readCachedHeaderProfile('uid-a', t0), null, 'Entrada rota: se vuelve a pedir')
  cache.writeCachedHeaderProfile('uid-a', { role: 'user' }, t0)
  store.setItem('otra-clave', 'x')
  cache.clearCachedHeaderProfiles()
  assert.equal(cache.readCachedHeaderProfile('uid-a', t0), null, 'Al cerrar sesión o editar el perfil: se borra')
  assert.equal(store.getItem('otra-clave'), 'x', 'Y solo lo suyo')
  // Sin sessionStorage (modo privado estricto, servidor): sin caché, sin errores
  ;(globalThis as { window?: unknown }).window = { get sessionStorage(): Storage { throw new Error('bloqueado') } }
  assert.equal(cache.readCachedHeaderProfile('uid-a', t0), null)
  assert.doesNotThrow(() => cache.writeCachedHeaderProfile('uid-a', { role: 'user' }, t0))

  // Header: lee la caché antes de pedir, guarda lo que recibe y borra al cerrar sesión; la cookie de sesión se sigue
  // poniendo en cada carga (el middleware de /admin la necesita); editar el perfil borra la caché
  const header = fs.readFileSync(path.join(process.cwd(), 'src/components/Header.tsx'), 'utf8')
  const iCookie = header.indexOf('setTokenCookie(token)')
  const iRead = header.indexOf('readCachedHeaderProfile(user.uid)')
  const iFetch = header.indexOf('fetch("/api/users/profile"')
  assert.ok(iCookie > 0 && iRead > iCookie && iFetch > iRead, 'Header: cookie, luego caché, luego la petición')
  assert.ok(/if \(cached\) \{\s*setUserProfile\(cached\);\s*return;\s*\}/.test(header), 'Con caché, no pide')
  assert.ok(header.includes('writeCachedHeaderProfile(user.uid, data.user)'), 'Guarda lo recibido')
  assert.ok(/removeTokenCookie\(\);\s*clearCachedHeaderProfiles\(\);/.test(header), 'Al cerrar sesión, borra')
  const edit = fs.readFileSync(path.join(process.cwd(), 'src/app/perfil/edit/page.tsx'), 'utf8')
  assert.ok(/if \(res\.ok\) \{[\s\S]{0,200}clearCachedHeaderProfiles\(\);/.test(edit), 'Al guardar el perfil, borra')

  console.log('Header profile cache: one /api/users/profile per user and tab every 10 min (not per page); only name, alias and role; cleared on sign-out and profile edit')
}

run().then(
  () => process.exit(0),
  (error) => {
    console.error(error)
    process.exit(1)
  },
)
