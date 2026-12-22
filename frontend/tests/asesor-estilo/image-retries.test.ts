import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

/**
 * F2 / P4 (pagos-f2-diseno.md): como mucho 2 llamadas de generación de imagen de pago por petición, y la segunda
 * solo tras un fallo transitorio (429, 5xx, timeout). Sobre editWithNanoBanana real; lo único simulado es fetch
 * (la imagen original y generativelanguage). Sin BD. Corre en su propio proceso (las constantes del módulo se leen
 * del entorno al importarlo).
 */
process.env.GEMINI_API_KEY = 'local-test-only'
for (const key of ['GEMINI_API_KEY_CLOTHING', 'GEMINI_REST_URL', 'NANOBANANA_URL', 'NANOBANANA_API_KEY', 'GEMINI_IMAGE_MODEL', 'CLOUDINARY_URL']) {
  delete process.env[key]
}

type Reply = () => Response

async function main() {
  const logsDir = path.join(process.cwd(), 'logs')
  const logsExisted = fs.existsSync(logsDir)
  const { editWithNanoBanana, MAX_GENERATION_CALLS } = await import('../../src/lib/asesor-estilo/ai/nanobanana')
  assert.equal(MAX_GENERATION_CALLS, 2)

  let calls: string[] = []
  let replies: Reply[] = []
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (input) => {
    const url = String(input instanceof Request ? input.url : input)
    if (url === 'https://images.example.test/foto.png') {
      return new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/png' } })
    }
    if (url.startsWith('https://generativelanguage.googleapis.com/')) {
      calls.push(url.split('/models/')[1].split(':')[0])
      const next = replies.shift()
      if (!next) throw new Error('more generation calls than replies')
      return next()
    }
    throw new Error(`Unexpected external request in P4 test: ${url}`)
  }

  const run = async (label: string, r: Reply[]) => {
    calls = []
    replies = r
    const error = await editWithNanoBanana('https://images.example.test/foto.png', { instruction: 'pelo más corto', locale: 'es' } as never).then(
      () => null,
      (e: Error & { status?: number; retryable?: boolean }) => e,
    )
    assert.ok(error, `${label}: debe fallar`)
    assert.equal(error.status, 503, `${label}: la ruta lo convierte en 503`)
    return { calls: [...calls], retryable: error.retryable }
  }

  const unavailable: Reply = () => Response.json({ error: { code: 503 } }, { status: 503 })
  const tooMany: Reply = () => Response.json({ error: { code: 429 } }, { status: 429 })
  const badRequest: Reply = () => Response.json({ error: { code: 400 } }, { status: 400 })
  const noImage: Reply = () => Response.json({ candidates: [{ content: { parts: [{ text: 'No puedo editar esta imagen' }] } }] })

  // Siempre 503: 2 llamadas (modelo principal y de respaldo), ni una más; retryable porque fue transitorio
  const a = await run('503 siempre', [unavailable, unavailable, unavailable, unavailable, unavailable, unavailable])
  assert.equal(a.calls.length, 2, `P4: como mucho 2 llamadas (hubo ${a.calls.length}: ${a.calls})`)
  assert.notEqual(a.calls[0], a.calls[1], 'la segunda es el modelo de respaldo')
  assert.equal(a.retryable, true)

  // 429 y luego 503: también 2
  const b = await run('429 + 503', [tooMany, unavailable, unavailable])
  assert.equal(b.calls.length, 2)

  // «No image data» (200 sin imagen): 1 sola llamada y no retryable
  const c = await run('sin imagen', [noImage, noImage])
  assert.equal(c.calls.length, 1, 'P4: un 200 sin imagen no gasta otra llamada')
  assert.equal(c.retryable, false)

  // 4xx: 1 sola llamada y no retryable
  const d = await run('400', [badRequest, badRequest])
  assert.equal(d.calls.length, 1, 'P4: un 4xx no se reintenta')
  assert.equal(d.retryable, false)

  // 503 y luego sin imagen: 2 llamadas, y el último fallo (no transitorio) decide: no retryable
  const e = await run('503 + sin imagen', [unavailable, noImage])
  assert.equal(e.calls.length, 2)
  assert.equal(e.retryable, false)

  globalThis.fetch = originalFetch
  if (!logsExisted) fs.rmSync(logsDir, { recursive: true, force: true })
  console.log('P4 image retry tests passed (503 siempre -> 2 llamadas, retryable; 429+503 -> 2; sin imagen -> 1; 400 -> 1; 503+sin imagen -> 2, no retryable)')
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error)
    process.exit(1)
  },
)
