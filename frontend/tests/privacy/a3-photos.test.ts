import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { Writable } from 'node:stream'
import { NextRequest } from 'next/server'

/**
 * F3/A3 (fase 1): retención de 24 h de las fotos de los asesores, borrado por el usuario y etiqueta en la subida.
 * Cloudinary se sustituye por un cliente en memoria (Admin API básica: resources, resources_by_tag, delete_resources);
 * Firebase, por la respuesta de identitytoolkit interceptada en fetch. No se llama a ningún servicio real.
 */
type Res = { public_id: string; created_at: string; tags: string[] }

function fakeCloudinary(initial: Res[]) {
  const store = new Map(initial.map((r) => [r.public_id, r]))
  const deleteCalls: string[][] = []
  const listCalls: Array<Record<string, unknown>> = []
  const page = (items: Res[], cursor: unknown) => {
    const start = cursor ? Number(cursor) : 0
    const slice = items.slice(start, start + 2) // páginas de 2 para probar la paginación
    const next = start + 2 < items.length ? String(start + 2) : undefined
    return { resources: slice.map(({ public_id, created_at }) => ({ public_id, created_at })), next_cursor: next }
  }
  return {
    store,
    deleteCalls,
    listCalls,
    api: {
      resources: async (o: Record<string, unknown>) => {
        listCalls.push(o)
        const prefix = String(o.prefix ?? '')
        // Como Cloudinary: el prefijo filtra; añadimos uno ajeno para comprobar que el código no se fía solo del prefijo
        const items = [...store.values()].filter((r) => r.public_id.startsWith(prefix) || r.public_id === 'triarvon-uploads/blog_cover')
        return page(items, o.next_cursor)
      },
      resources_by_tag: async (tag: string, o: Record<string, unknown>) =>
        page([...store.values()].filter((r) => r.tags.includes(tag)), o.next_cursor),
      delete_resources: async (ids: string[], o: Record<string, unknown>) => {
        assert.ok(ids.length <= 100, 'lotes de 100 como máximo')
        assert.equal(o.invalidate, true, 'invalida la caché de la CDN')
        deleteCalls.push(ids)
        const deleted: Record<string, string> = {}
        for (const id of ids) deleted[id] = store.delete(id) ? 'deleted' : 'not_found'
        return { deleted }
      },
    },
  }
}

const H = 3600 * 1000
const now = new Date('2026-12-22T09:00:00Z')
const ago = (hours: number) => new Date(now.getTime() - hours * H).toISOString()

async function main() {
  process.env.DATABASE_URL = 'postgresql://memory:memory@127.0.0.1:1/a3_test'
  process.env.NEXT_PUBLIC_FIREBASE_API_KEY = 'local-test-only'
  delete process.env.FIREBASE_PRIVATE_KEY
  delete process.env.FIREBASE_CLIENT_EMAIL
  const retention = await import('../../src/lib/asesor-estilo/photoRetention')

  // Etiqueta: seudónimo estable, sin el uid
  const tagA = retention.userPhotoTag('uid-ana')
  assert.equal(tagA, retention.userPhotoTag('uid-ana'))
  assert.ok(/^u_[0-9a-f]{32}$/.test(tagA) && !tagA.includes('uid-ana'))
  assert.deepEqual(retention.photoTags('uid-ana'), ['asesor', tagA])
  assert.deepEqual(retention.photoTags(undefined), ['asesor'])
  const tagB = retention.userPhotoTag('uid-beto')

  // Purga: solo abstain/ y solo lo de más de 24 h (con o sin etiqueta); 150 caducadas → 2 lotes; paginación completa
  const many: Res[] = Array.from({ length: 150 }, (_, i) => ({ public_id: `abstain/vieja_${i}`, created_at: ago(30), tags: [] }))
  const cld = fakeCloudinary([
    ...many,
    { public_id: 'abstain/upload_ana_reciente', created_at: ago(2), tags: ['asesor', tagA] },
    { public_id: 'abstain/upload_ana_vieja', created_at: ago(25), tags: ['asesor', tagA] },
    { public_id: 'abstain/justo_23h', created_at: ago(23), tags: ['asesor'] },
    { public_id: 'triarvon-uploads/blog_cover', created_at: ago(500), tags: [] },
  ])
  const purge = await retention.purgeExpiredPhotos(cld, now)
  assert.equal(purge.deleted, 151, 'borra las 150 sin etiqueta y la de Ana de hace 25 h')
  assert.equal(purge.failed, 0)
  assert.equal(cld.deleteCalls.length, 2, 'dos lotes')
  assert.ok(cld.store.has('abstain/upload_ana_reciente') && cld.store.has('abstain/justo_23h'), 'lo reciente se queda')
  assert.ok(cld.store.has('triarvon-uploads/blog_cover'), 'nunca borra fuera de abstain/ (imágenes del blog)')
  assert.ok(cld.listCalls.every((c) => c.prefix === 'abstain/' && c.type === 'upload'), 'lista solo por prefijo abstain/')

  // Borrado por el usuario: solo las suyas
  const cld2 = fakeCloudinary([
    { public_id: 'abstain/a1', created_at: ago(1), tags: ['asesor', tagA] },
    { public_id: 'abstain/a2', created_at: ago(1), tags: ['asesor', tagA] },
    { public_id: 'abstain/a3', created_at: ago(1), tags: ['asesor', tagA] },
    { public_id: 'abstain/b1', created_at: ago(1), tags: ['asesor', tagB] },
    { public_id: 'otra-carpeta/a_fuera', created_at: ago(1), tags: [tagA] },
  ])
  const mine = await retention.deleteUserPhotos(cld2, 'uid-ana')
  assert.deepEqual([mine.found, mine.deleted, mine.failed], [3, 3, 0])
  assert.deepEqual([...cld2.store.keys()].sort(), ['abstain/b1', 'otra-carpeta/a_fuera'], 'las de otro usuario y las de fuera de abstain/ se quedan')

  // Rutas reales
  globalThis.fetch = async (input, init) => {
    const url = String(input instanceof Request ? input.url : input)
    if (url.startsWith('https://identitytoolkit.googleapis.com/v1/accounts:lookup')) {
      const { idToken } = JSON.parse(String(init?.body ?? '{}'))
      if (idToken === 'token-ana') return Response.json({ users: [{ localId: 'uid-ana', email: 'ana@example.com', emailVerified: true }] })
      return Response.json({ error: { message: 'INVALID_ID_TOKEN' } }, { status: 400 })
    }
    throw new Error(`fetch inesperado: ${url}`)
  }
  const cron = await import('../../src/app/api/cron/purge-asesor-images/route')
  const images = await import('../../src/app/api/asesor-estilo/images/route')
  const cronReq = (auth?: string) =>
    new Request('http://localhost/api/cron/purge-asesor-images', { headers: auth ? { authorization: auth } : {} })

  const cld3 = fakeCloudinary([
    { public_id: 'abstain/vieja', created_at: ago(48), tags: [] },
    { public_id: 'abstain/nueva', created_at: new Date().toISOString(), tags: ['asesor', tagA] },
    { public_id: 'abstain/de_beto', created_at: new Date().toISOString(), tags: ['asesor', tagB] },
  ])
  ;(globalThis as { __cloudinaryAdmin?: unknown }).__cloudinaryAdmin = cld3

  delete process.env.CRON_SECRET
  assert.equal((await cron.GET(cronReq('Bearer x'))).status, 500, 'sin CRON_SECRET no hace nada')
  assert.ok(cld3.store.has('abstain/vieja'))
  process.env.CRON_SECRET = 'secreto-de-prueba-largo'
  assert.equal((await cron.GET(cronReq())).status, 401, 'sin cabecera: 401')
  assert.equal((await cron.GET(cronReq('Bearer otro-secreto-de-prueba'))).status, 401, 'secreto incorrecto: 401')
  assert.ok(cld3.store.has('abstain/vieja'), 'sin autorización no borra')
  const ok = await cron.GET(cronReq('Bearer secreto-de-prueba-largo'))
  assert.equal(ok.status, 200)
  assert.equal((await ok.json()).deleted, 1)
  assert.ok(!cld3.store.has('abstain/vieja') && cld3.store.has('abstain/nueva'), 'el cron borra solo lo caducado')

  const del = (token?: string) =>
    images.DELETE(new NextRequest('http://localhost/api/asesor-estilo/images', { method: 'DELETE', headers: token ? { authorization: `Bearer ${token}` } : {} }))
  assert.equal((await del()).status, 401, 'sin sesión: 401')
  assert.equal((await del('token-falso')).status, 401, 'token inválido: 401')
  assert.equal(cld3.store.size, 2)
  const r = await del('token-ana')
  assert.equal(r.status, 200)
  assert.deepEqual(await r.json(), { found: 1, deleted: 1, failed: 0 })
  assert.deepEqual([...cld3.store.keys()], ['abstain/de_beto'], 'Ana borra las suyas, no las de Beto')

  // Subida: storage.ts (real) envía las etiquetas a Cloudinary
  process.env.CLOUDINARY_URL = 'cloudinary://key:secret@demo-test'
  const require = createRequire(import.meta.url)
  const v2 = require('cloudinary').v2
  let captured: Record<string, unknown> | null = null
  v2.uploader.upload_stream = (opts: Record<string, unknown>, cb: (e: unknown, r: unknown) => void) => {
    captured = opts
    return new Writable({
      write(_c, _e, next) { next() },
      final(done) { cb(null, { secure_url: 'https://res.cloudinary.com/demo-test/x.jpg', public_id: `abstain/${String(opts.public_id)}` }); done() },
    })
  }
  const storage = await import('../../src/lib/asesor-estilo/storage')
  await new Promise((resolve) => setTimeout(resolve, 50)) // storage.ts importa cloudinary de forma asíncrona
  const up = await storage.uploadToStorage(Buffer.from('img'), 'upload_test.jpg', retention.photoTags('uid-ana'))
  assert.ok(captured, 'se llamó a upload_stream')
  assert.equal((captured as Record<string, unknown>).folder, 'abstain')
  assert.deepEqual((captured as Record<string, unknown>).tags, ['asesor', tagA], 'la subida lleva las etiquetas')
  assert.ok(up.public_id.startsWith('abstain/'))

  console.log('A3 photo retention tests passed (24 h purge only in abstain/, per-user delete by tag, cron secret, upload tags)')
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e)
    process.exit(1)
  },
)
