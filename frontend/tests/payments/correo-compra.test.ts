import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'

/**
 * Correo de contacto y correo de compra:
 * - ningún archivo del código usa ya la dirección antigua y la web muestra contacto@triarvon.com;
 * - el correo de compra solo sale con BREVO_TEMPLATE_PURCHASE: sin ella no hay plantilla por defecto, no se llama a
 *   Brevo y queda un aviso en los registros;
 * - el envío lleva el remitente explícito «Triarvon» con BREVO_SENDER_EMAIL (por defecto contacto@triarvon.com).
 * Sin BD ni red: BD en memoria (global.__prisma) y Brevo simulado con fetch.
 */
delete process.env.BREVO_SENDER_EMAIL
delete process.env.BREVO_TEMPLATE_PURCHASE
process.env.DATABASE_URL = 'postgresql://nadie:nada@127.0.0.1:1/test_sin_bd'
process.env.BREVO_API_KEY = 'brevo_test_local_only'

const BUYER = 'comprador@example.invalid'
const NEW_ADDRESS = 'contacto@triarvon.com'

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const full = path.join(dir, name)
    return statSync(full).isDirectory() ? sourceFiles(full) : [full]
  })
}

async function run() {
  // 1. La dirección antigua no queda en ningún archivo del código (incluye plantillas y README de Brevo).
  const src = path.resolve(process.cwd(), 'src')
  const files = sourceFiles(src)
  assert.ok(files.length > 100, 'se recorrió el código real')
  const old = files.filter(f => /triarvonmarket(col)?@gmail\.com/i.test(readFileSync(f, 'utf8')))
  assert.deepEqual(old.map(f => path.relative(src, f)), [], 'ningún archivo usa la dirección antigua')
  for (const page of ['app/politica-de-privacidad/page.tsx', 'app/terminos-y-condiciones/page.tsx', 'components/Footer.tsx']) {
    assert.ok(readFileSync(path.join(src, page), 'utf8').includes(NEW_ADDRESS), `${page} muestra ${NEW_ADDRESS}`)
  }
  assert.ok(readFileSync(path.join(src, 'components/Footer.tsx'), 'utf8').includes(`mailto:${NEW_ADDRESS}`), 'el pie enlaza el correo')

  // El formulario de contacto abre el correo con la dirección nueva.
  const contact = await import('../../src/app/api/contact/route')
  const contactRes = await contact.POST(new Request('http://localhost/api/contact', { method: 'POST', body: JSON.stringify({ message: 'Hola' }) }))
  const contactBody = await contactRes.json()
  assert.equal(contactRes.status, 200)
  assert.ok(contactBody.mailtoLink.startsWith(`mailto:${NEW_ADDRESS}?`), 'mailto con la dirección nueva')

  // 2. Correo de compra, con la BD en memoria y Brevo simulado.
  ;(globalThis as { __prisma?: unknown }).__prisma = {
    purchase: {
      findUnique: async () => ({ id: 41, credits_received: 10, amount_paid: 4000, user: { email: BUYER, name: 'Ana' }, package: { name: 'Paquete Guerrero' } }),
    },
  }
  const sent: Array<Record<string, unknown>> = []
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    assert.equal(String(input), 'https://api.brevo.com/v3/smtp/email', 'solo se llama a Brevo')
    sent.push(JSON.parse(String(init?.body)))
    return Response.json({ messageId: 'm1' }, { status: 201 })
  }
  const warnings: string[] = []
  const originalWarn = console.warn
  const originalLog = console.log
  console.warn = (...args: unknown[]) => { warnings.push(args.map(String).join(' ')) }
  console.log = () => {}
  try {
    const { purchaseTemplateId } = await import('../../src/lib/server/email')
    const { sendPurchaseConfirmationEmail } = await import('../../src/lib/server/mercadopago-payments')

    // Sin plantilla: nada se envía y queda el aviso (antes salía con la plantilla 2).
    await sendPurchaseConfirmationEmail(41, 'MP Webhook')
    assert.equal(sent.length, 0, 'sin BREVO_TEMPLATE_PURCHASE no se llama a Brevo')
    assert.ok(warnings.some(w => w.includes('[MP Webhook]') && w.includes('BREVO_TEMPLATE_PURCHASE')), 'aviso en los registros')
    assert.ok(!warnings.some(w => w.includes(BUYER)), 'el aviso no lleva el correo del comprador')

    // Valores que no son una plantilla válida tampoco envían.
    for (const bad of ['', '  ', 'abc', '0', '-3', '2.5']) {
      process.env.BREVO_TEMPLATE_PURCHASE = bad
      assert.equal(purchaseTemplateId('t'), null, `«${bad}» no es una plantilla`)
    }

    // Con plantilla: se envía con ella y con el remitente explícito.
    process.env.BREVO_TEMPLATE_PURCHASE = '7'
    await sendPurchaseConfirmationEmail(41, 'MP Webhook')
    assert.equal(sent.length, 1)
    assert.equal(sent[0].templateId, 7, 'usa la plantilla configurada')
    assert.deepEqual(sent[0].sender, { name: 'Triarvon', email: NEW_ADDRESS }, 'remitente Triarvon <contacto@triarvon.com>')
    assert.deepEqual(sent[0].to, [{ email: BUYER }])
    assert.deepEqual(sent[0].params, { NAME: 'Ana', PACKAGE_NAME: 'Paquete Guerrero', CREDITS: '10', AMOUNT: '4000' })
  } finally {
    globalThis.fetch = originalFetch
    console.warn = originalWarn
    console.log = originalLog
  }

  console.log(`✅ Correo de contacto ${NEW_ADDRESS} en ${files.length} archivos revisados; correo de compra solo con BREVO_TEMPLATE_PURCHASE y remitente explícito`)
}

run().catch(error => {
  console.error(error)
  process.exit(1)
})
