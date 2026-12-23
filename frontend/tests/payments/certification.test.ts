import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import Stripe from 'stripe'

const databaseUrl = process.env.TEST_DATABASE_URL
if (!databaseUrl) throw new Error('TEST_DATABASE_URL is required and must point to a disposable database')
const db = new URL(databaseUrl)
if (!['127.0.0.1', 'localhost', '::1'].includes(db.hostname) || !db.pathname.includes('test')) {
  throw new Error('Refusing to run against a database that is not explicitly local and named test')
}
Object.assign(process.env, { NODE_ENV: 'test' })
process.env.DATABASE_URL = databaseUrl
process.env.STRIPE_SECRET_KEY = 'sk_test_local_only'
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_local_only'
process.env.USD_COP_EXCHANGE_RATE = '4000'
process.env.MERCADOPAGO_WEBHOOK_SECRET = 'mp_local_only'
process.env.MERCADOPAGO_ACCESS_TOKEN = 'mp_test_local_only'
delete process.env.BREVO_API_KEY

async function main() {
  const { prisma } = await import('../../src/lib/server/prisma')
  const { consumeCredits } = await import('../../src/lib/server/credits')
  const stripeRoute = await import('../../src/app/api/payments/stripe/webhook/route')
  const mpRoute = await import('../../src/app/api/payments/webhook/route')
  const suffix = crypto.randomUUID()
  const user = await prisma.user.create({ data: { uid: suffix, email: `${suffix}@example.invalid`, credits: 0 } })
  const pack = await prisma.creditPackage.create({ data: { name: `test-${suffix}`, credits: 10, price: 4000 } })

  const stripePurchase = await prisma.purchase.create({ data: { user_id: user.id, package_id: pack.id, amount_paid: 4000, credits_received: 10, payment_method: 'stripe', payment_id: `cs_${suffix}`, status: 'pending' } })
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!)
  const event = JSON.stringify({ id: `evt_${suffix}`, object: 'event', type: 'checkout.session.completed', data: { object: { id: `cs_${suffix}`, object: 'checkout.session', payment_status: 'paid', currency: 'usd', amount_total: 100, metadata: { purchase_id: String(stripePurchase.id), amount_cents: '100' } } } })
  const signature = stripe.webhooks.generateTestHeaderString({ payload: event, secret: process.env.STRIPE_WEBHOOK_SECRET! })
  const stripeRequest = () => new Request('http://localhost/api/payments/stripe/webhook', { method: 'POST', headers: { 'stripe-signature': signature }, body: event })
  const invalidStripe = await stripeRoute.POST(new Request('http://localhost/api/payments/stripe/webhook', { method: 'POST', headers: { 'stripe-signature': 'invalid' }, body: event }))
  assert.equal(invalidStripe.status, 403)
  const unpaid = event.replace('"payment_status":"paid"', '"payment_status":"unpaid"')
  const unpaidSignature = stripe.webhooks.generateTestHeaderString({ payload: unpaid, secret: process.env.STRIPE_WEBHOOK_SECRET! })
  assert.equal((await stripeRoute.POST(new Request('http://localhost/api/payments/stripe/webhook', { method: 'POST', headers: { 'stripe-signature': unpaidSignature }, body: unpaid }))).status, 200)
  assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).credits, 0)
  const tampered = event.replace('"amount_total":100', '"amount_total":1')
  const tamperedSignature = stripe.webhooks.generateTestHeaderString({ payload: tampered, secret: process.env.STRIPE_WEBHOOK_SECRET! })
  const tamperedResult = await stripeRoute.POST(new Request('http://localhost/api/payments/stripe/webhook', { method: 'POST', headers: { 'stripe-signature': tamperedSignature }, body: tampered }))
  assert.equal(tamperedResult.status, 400)
  const stripeResponses = await Promise.all(Array.from({ length: 6 }, () => stripeRoute.POST(stripeRequest())))
  assert.ok(stripeResponses.every(response => response.status === 200))
  assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).credits, 10, 'Stripe retries must credit once')

  const legacyPurchase = await prisma.purchase.create({ data: { user_id: user.id, package_id: pack.id, amount_paid: 4000, credits_received: 10, payment_method: 'stripe', payment_id: `cs_legacy_${suffix}`, status: 'pending' } })
  const legacyEvent = JSON.stringify({ id: `evt_legacy_${suffix}`, object: 'event', type: 'checkout.session.completed', data: { object: { id: `cs_legacy_${suffix}`, object: 'checkout.session', payment_status: 'paid', currency: 'usd', amount_total: 100, metadata: { purchase_id: String(legacyPurchase.id) } } } })
  const legacySignature = stripe.webhooks.generateTestHeaderString({ payload: legacyEvent, secret: process.env.STRIPE_WEBHOOK_SECRET! })
  assert.equal((await stripeRoute.POST(new Request('http://localhost/api/payments/stripe/webhook', { method: 'POST', headers: { 'stripe-signature': legacySignature }, body: legacyEvent }))).status, 200)
  assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).credits, 20, 'Bound legacy Stripe sessions must still be credited')

  const mpPurchase = await prisma.purchase.create({ data: { user_id: user.id, package_id: pack.id, amount_paid: 4000, credits_received: 10, payment_method: 'mercadopago', status: 'pending' } })
  const originalFetch = globalThis.fetch
  let mpStatus = 'approved'
  let mpCurrency = 'COP'
  let mpAmount = 4000
  globalThis.fetch = async input => {
    assert.equal(String(input), 'https://api.mercadopago.com/v1/payments/123456')
    return Response.json({ status: mpStatus, external_reference: String(mpPurchase.id), currency_id: mpCurrency, transaction_amount: mpAmount })
  }
  const balance = async () => (await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).credits
  const evidence = (scenario: string, before: number, after: number, detail: string) => console.log(`[evidence] ${scenario}: saldo ${before} -> ${after}; ${detail}`)
  try {
    const hash = crypto.createHmac('sha256', process.env.MERCADOPAGO_WEBHOOK_SECRET!).update('id:123456;request-id:request-1;ts:123;').digest('hex')
    const mpRequest = () => new Request('http://localhost/api/payments/webhook?data.id=123456', { method: 'POST', headers: { 'x-signature': `ts=123,v1=${hash}`, 'x-request-id': 'request-1', 'content-type': 'application/json' }, body: JSON.stringify({ data: { id: '123456' } }) })
    const wrongBody = new Request('http://localhost/api/payments/webhook?data.id=123456', { method: 'POST', headers: { 'x-signature': `ts=123,v1=${hash}`, 'x-request-id': 'request-1', 'content-type': 'application/json' }, body: JSON.stringify({ data: { id: '999' } }) })
    assert.equal((await mpRoute.POST(wrongBody)).status, 400)

    // E6: invalid / missing MercadoPago signature is rejected and changes nothing.
    let before = await balance()
    const badHash = crypto.createHmac('sha256', 'wrong-secret').update('id:123456;request-id:request-1;ts:123;').digest('hex')
    const badSig = await mpRoute.POST(new Request('http://localhost/api/payments/webhook?data.id=123456', { method: 'POST', headers: { 'x-signature': `ts=123,v1=${badHash}`, 'x-request-id': 'request-1', 'content-type': 'application/json' }, body: JSON.stringify({ data: { id: '123456' } }) }))
    assert.equal(badSig.status, 403)
    const shortSig = await mpRoute.POST(new Request('http://localhost/api/payments/webhook?data.id=123456', { method: 'POST', headers: { 'x-signature': 'ts=123,v1=abcd', 'x-request-id': 'request-1', 'content-type': 'application/json' }, body: JSON.stringify({ data: { id: '123456' } }) }))
    assert.equal(shortSig.status, 403)
    const noSig = await mpRoute.POST(new Request('http://localhost/api/payments/webhook?data.id=123456', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ data: { id: '123456' } }) }))
    assert.equal(noSig.status, 401)
    assert.equal(await balance(), before)
    assert.equal((await prisma.purchase.findUniqueOrThrow({ where: { id: mpPurchase.id } })).status, 'pending')
    evidence('E6 firma MP invalida', before, await balance(), `HTTP ${badSig.status}/${shortSig.status}/${noSig.status}, compra sigue pending`)

    // E7: approved payment whose currency or amount does not match the purchase is not credited.
    before = await balance()
    mpCurrency = 'USD'
    const wrongCurrency = await mpRoute.POST(mpRequest())
    assert.equal(wrongCurrency.status, 400)
    mpCurrency = 'COP'
    mpAmount = 1
    const wrongAmount = await mpRoute.POST(mpRequest())
    assert.equal(wrongAmount.status, 400)
    mpAmount = 4000
    assert.equal(await balance(), before)
    assert.equal((await prisma.purchase.findUniqueOrThrow({ where: { id: mpPurchase.id } })).status, 'pending')
    evidence('E7 importe/moneda manipulados MP', before, await balance(), `HTTP ${wrongCurrency.status} (USD) y ${wrongAmount.status} (importe 1), compra sigue pending`)

    mpStatus = 'rejected'
    assert.equal((await mpRoute.POST(mpRequest())).status, 200)
    assert.equal((await prisma.purchase.findUniqueOrThrow({ where: { id: mpPurchase.id } })).status, 'failed')
    mpStatus = 'approved'
    const mpResponses = await Promise.all(Array.from({ length: 6 }, () => mpRoute.POST(mpRequest())))
    assert.ok(mpResponses.every(response => response.status === 200))
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).credits, 30, 'MercadoPago retries must credit once')
    evidence('E1b+E4b aprobado MP con 6 entregas simultaneas', before, await balance(), 'abono unico de 10 (antes: rechazado -> failed)')
    mpStatus = 'pending'
    assert.equal((await mpRoute.POST(mpRequest())).status, 200)
    assert.equal((await prisma.purchase.findUniqueOrThrow({ where: { id: mpPurchase.id } })).status, 'completed', 'Out-of-order notifications must not reopen purchases')
    mpStatus = 'approved'
    assert.equal((await mpRoute.POST(mpRequest())).status, 200)
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).credits, 30)
    evidence('E5 fuera de orden MP (pending tras approved, approved repetido)', 30, await balance(), 'compra sigue completed, sin segundo abono')

    // D6: full refund takes back this purchase's 10 credits exactly once, with a ledger row.
    mpStatus = 'refunded'
    const refundResponses = await Promise.all(Array.from({ length: 6 }, () => mpRoute.POST(mpRequest())))
    assert.ok(refundResponses.every(response => response.status === 200))
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).credits, 20, 'Refund retries must deduct once')
    assert.equal((await prisma.purchase.findUniqueOrThrow({ where: { id: mpPurchase.id } })).status, 'refunded')
    const refundRows = await prisma.creditUsage.findMany({ where: { user_id: user.id, operation: 'purchase_refund' } })
    assert.equal(refundRows.length, 1, 'Exactly one refund ledger row')
    assert.equal(refundRows[0].amount, 10)
    assert.equal(refundRows[0].balance_after, 20)
    evidence('E8 reembolso MP con 6 entregas simultaneas', 30, await balance(), 'compra refunded, una fila purchase_refund de 10')
    // A late "approved" notification cannot reopen a refunded purchase or credit it again.
    mpStatus = 'approved'
    assert.equal((await mpRoute.POST(mpRequest())).status, 200)
    assert.equal((await prisma.purchase.findUniqueOrThrow({ where: { id: mpPurchase.id } })).status, 'refunded')
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).credits, 20)

    // D6: chargeback after the user spent part of the credits: balance floors at 0, shortfall recorded.
    await prisma.user.update({ where: { id: user.id }, data: { credits: 3 } })
    await prisma.purchase.update({ where: { id: mpPurchase.id }, data: { status: 'completed' } })
    mpStatus = 'charged_back'
    const chargebackResponses = await Promise.all(Array.from({ length: 4 }, () => mpRoute.POST(mpRequest())))
    assert.ok(chargebackResponses.every(response => response.status === 200))
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).credits, 0, 'Balance must never go negative')
    assert.equal((await prisma.purchase.findUniqueOrThrow({ where: { id: mpPurchase.id } })).status, 'charged_back')
    const chargebackRows = await prisma.creditUsage.findMany({ where: { user_id: user.id, operation: 'purchase_chargeback' } })
    assert.equal(chargebackRows.length, 1, 'Exactly one chargeback ledger row')
    assert.equal(chargebackRows[0].amount, 3)
    assert.equal((chargebackRows[0].metadata as { shortfall: number }).shortfall, 7)
    evidence('E8b contracargo MP con creditos ya gastados', 3, await balance(), 'descontados 3, shortfall 7 registrado, compra charged_back')

    // D6: refund of a purchase that never completed closes it without touching the balance.
    await prisma.user.update({ where: { id: user.id }, data: { credits: 5 } })
    await prisma.purchase.update({ where: { id: mpPurchase.id }, data: { status: 'pending' } })
    mpStatus = 'refunded'
    assert.equal((await mpRoute.POST(mpRequest())).status, 200)
    assert.equal((await prisma.purchase.findUniqueOrThrow({ where: { id: mpPurchase.id } })).status, 'refunded')
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).credits, 5)
    assert.equal(await prisma.creditUsage.count({ where: { user_id: user.id, operation: 'purchase_refund' } }), 1)
    evidence('E8c reembolso de compra nunca completada', 5, await balance(), 'compra refunded sin tocar saldo')
  } finally { globalThis.fetch = originalFetch }

  process.env.NEXT_PUBLIC_FIREBASE_API_KEY = 'local-test-only'
  const statusRoute = await import('../../src/app/api/credits/status/route')
  globalThis.fetch = async (input, init) => {
    assert.ok(String(input).startsWith('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key='))
    const body = JSON.parse(String(init?.body))
    return Response.json({ users: [{ localId: body.idToken === 'owner-token' ? user.uid : 'another-user', emailVerified: true }] })
  }
  try {
    const statusRequest = (token: string) => new Request(`http://localhost/api/credits/status?purchase_id=${stripePurchase.id}`, { headers: { authorization: `Bearer ${token}` } })
    const ownerResponse = await statusRoute.GET(statusRequest('owner-token'))
    assert.equal(ownerResponse.status, 200)
    assert.equal((await ownerResponse.json()).status, 'completed')
    assert.equal((await statusRoute.GET(statusRequest('other-token'))).status, 404)
    assert.equal((await statusRoute.GET(new Request(`http://localhost/api/credits/status?purchase_id=${stripePurchase.id}`))).status, 401)
  } finally { globalThis.fetch = originalFetch }

  // Asesor de estilo (cobro solo si la operacion sale bien): se rescata con el grupo del asesor.

  await prisma.user.update({ where: { id: user.id }, data: { credits: 1 } })
  const consumed = await Promise.all(Array.from({ length: 6 }, () => consumeCredits(user.id, 1, 'test')))
  assert.equal(consumed.filter(Boolean).length, 1, 'Only one concurrent debit should succeed')
  assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).credits, 0)
  console.log(`[evidence] E11 seis usos simultaneos con 1 credito: saldo 1 -> 0; exitos ${consumed.filter(Boolean).length}`)

  // L1: el correo del comprador no llega a los registros de los webhooks, ni al enviar el correo de compra
  // ni cuando Brevo falla con un cuerpo que repite la dirección.
  {
    const buyer = await prisma.user.create({ data: { uid: `l1-${suffix}`, email: `l1-${suffix}@example.invalid`, credits: 0 } })
    const lines: string[] = []
    const originalLog = console.log
    const originalError = console.error
    const originalWarn = console.warn
    const capture = (...args: unknown[]) => { lines.push(args.map(a => (a instanceof Error ? `${a.message} ${a.stack}` : typeof a === 'string' ? a : JSON.stringify(a))).join(' ')) }
    const fetchBefore = globalThis.fetch
    let brevoStatus = 201
    let brevoCalls = 0
    let mpPurchaseId = 0
    globalThis.fetch = async (input, init) => {
      const url = String(input)
      if (url === 'https://api.brevo.com/v3/smtp/email') {
        brevoCalls++
        const sentBody = JSON.parse(String(init?.body))
        const to = sentBody.to[0].email
        assert.equal(to, buyer.email, 'el correo de compra va al comprador')
        assert.equal(sentBody.templateId, 9, 'usa BREVO_TEMPLATE_PURCHASE, sin plantilla fija')
        assert.equal(sentBody.sender?.name, 'Triarvon', 'remitente explícito')
        return brevoStatus < 300 ? Response.json({ messageId: 'm1' }, { status: brevoStatus }) : new Response(`{"code":"invalid_parameter","message":"email ${to} is not valid"}`, { status: brevoStatus })
      }
      assert.equal(url, 'https://api.mercadopago.com/v1/payments/777777')
      return Response.json({ status: 'approved', external_reference: String(mpPurchaseId), currency_id: 'COP', transaction_amount: 4000 })
    }
    process.env.BREVO_API_KEY = 'brevo_test_local_only'
    process.env.BREVO_TEMPLATE_PURCHASE = '9'
    console.log = capture; console.error = capture; console.warn = capture
    try {
      const l1Hash = crypto.createHmac('sha256', process.env.MERCADOPAGO_WEBHOOK_SECRET!).update('id:777777;request-id:request-l1;ts:123;').digest('hex')
      const l1Request = () => new Request('http://localhost/api/payments/webhook?data.id=777777', { method: 'POST', headers: { 'x-signature': `ts=123,v1=${l1Hash}`, 'x-request-id': 'request-l1', 'content-type': 'application/json' }, body: JSON.stringify({ data: { id: '777777' } }) })
      // Envío correcto
      mpPurchaseId = (await prisma.purchase.create({ data: { user_id: buyer.id, package_id: pack.id, amount_paid: 4000, credits_received: 10, payment_method: 'mercadopago', status: 'pending' } })).id
      assert.equal((await mpRoute.POST(l1Request())).status, 200)
      // Brevo rechaza y su respuesta repite la dirección
      brevoStatus = 400
      mpPurchaseId = (await prisma.purchase.create({ data: { user_id: buyer.id, package_id: pack.id, amount_paid: 4000, credits_received: 10, payment_method: 'mercadopago', status: 'pending' } })).id
      assert.equal((await mpRoute.POST(l1Request())).status, 200, 'un fallo del correo no tumba el webhook')
      // Webhook de Stripe con Brevo fallando
      const l1Stripe = await prisma.purchase.create({ data: { user_id: buyer.id, package_id: pack.id, amount_paid: 4000, credits_received: 10, payment_method: 'stripe', payment_id: `cs_l1_${suffix}`, status: 'pending' } })
      const l1Event = JSON.stringify({ id: `evt_l1_${suffix}`, object: 'event', type: 'checkout.session.completed', data: { object: { id: `cs_l1_${suffix}`, object: 'checkout.session', payment_status: 'paid', currency: 'usd', amount_total: 100, metadata: { purchase_id: String(l1Stripe.id), amount_cents: '100' } } } })
      const l1Signature = stripe.webhooks.generateTestHeaderString({ payload: l1Event, secret: process.env.STRIPE_WEBHOOK_SECRET! })
      assert.equal((await stripeRoute.POST(new Request('http://localhost/api/payments/stripe/webhook', { method: 'POST', headers: { 'stripe-signature': l1Signature }, body: l1Event }))).status, 200)
      // Sin BREVO_TEMPLATE_PURCHASE no hay plantilla fija: Stripe abona y no llama a Brevo
      delete process.env.BREVO_TEMPLATE_PURCHASE
      const l1NoTemplate = await prisma.purchase.create({ data: { user_id: buyer.id, package_id: pack.id, amount_paid: 4000, credits_received: 10, payment_method: 'stripe', payment_id: `cs_l1b_${suffix}`, status: 'pending' } })
      const l1NoTemplateEvent = JSON.stringify({ id: `evt_l1b_${suffix}`, object: 'event', type: 'checkout.session.completed', data: { object: { id: `cs_l1b_${suffix}`, object: 'checkout.session', payment_status: 'paid', currency: 'usd', amount_total: 100, metadata: { purchase_id: String(l1NoTemplate.id), amount_cents: '100' } } } })
      const l1NoTemplateSignature = stripe.webhooks.generateTestHeaderString({ payload: l1NoTemplateEvent, secret: process.env.STRIPE_WEBHOOK_SECRET! })
      assert.equal((await stripeRoute.POST(new Request('http://localhost/api/payments/stripe/webhook', { method: 'POST', headers: { 'stripe-signature': l1NoTemplateSignature }, body: l1NoTemplateEvent }))).status, 200)
    } finally {
      console.log = originalLog; console.error = originalError; console.warn = originalWarn
      globalThis.fetch = fetchBefore
      delete process.env.BREVO_API_KEY
      delete process.env.BREVO_TEMPLATE_PURCHASE
    }
    assert.equal(brevoCalls, 3, 'se intentaron los 3 correos de compra con plantilla, y ninguno sin ella')
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: buyer.id } })).credits, 40)
    assert.ok(lines.some(l => l.includes('[Stripe Webhook] BREVO_TEMPLATE_PURCHASE no está configurada')), 'sin plantilla queda el aviso')
    assert.ok(lines.some(l => l.includes('email sent for purchase')), 'se registra el envío (por id de compra)')
    assert.ok(lines.some(l => l.includes('Failed to send email for purchase') && l.includes('[email]')), 'se registra el fallo, con la dirección limpia')
    const leaked = lines.filter(l => l.includes(buyer.email))
    assert.deepEqual(leaked, [], 'ninguna línea de registro contiene el correo del comprador')
    console.log(`[evidence] L1 registros sin correo: ${lines.length} lineas capturadas (envio ok, Brevo 400 MP, Brevo 400 Stripe); 0 con la direccion`)
  }

  // Paquetes aprobados (scripts/seed-credit-packages.js): idempotente, nunca borra, dry-run no escribe.
  {
    const { spawnSync } = await import('node:child_process')
    const path = await import('node:path')
    const script = path.resolve(process.cwd(), 'scripts/seed-credit-packages.js')
    const approvedNames = ['Paquete Iniciación', 'Paquete Guerrero', 'Paquete Leónidas']
    const runSeed = (...args: string[]) => {
      const run = spawnSync(process.execPath, [script, ...args], { env: { ...process.env, DATABASE_URL: databaseUrl }, encoding: 'utf8' })
      assert.equal(run.status, 0, run.stderr)
      return run.stdout
    }
    const approvedCount = () => prisma.creditPackage.count({ where: { name: { in: approvedNames }, is_active: true } })
    const totalBefore = await prisma.creditPackage.count()
    assert.equal(await approvedCount(), 0)

    const dry = runSeed()
    assert.match(dry, /host 127\.0\.0\.1/)
    assert.doesNotMatch(dry, /test_only|postgresql:\/\//, 'never prints the full URL or password')
    assert.equal(await prisma.creditPackage.count(), totalBefore, '--dry-run must not write')

    runSeed('--apply')
    assert.equal(await approvedCount(), 3)
    runSeed('--apply')
    assert.equal(await approvedCount(), 3, 'second run must not duplicate')
    assert.equal(await prisma.creditPackage.count(), totalBefore + 3, 'nothing deleted, nothing duplicated')
    assert.ok(await prisma.creditPackage.findUnique({ where: { id: pack.id } }), 'existing packages are kept')

    const guerrero = await prisma.creditPackage.findFirstOrThrow({ where: { name: 'Paquete Guerrero' } })
    await prisma.creditPackage.update({ where: { id: guerrero.id }, data: { price: 1 } })
    runSeed('--apply')
    assert.equal((await prisma.creditPackage.findUniqueOrThrow({ where: { id: guerrero.id } })).price, 1, 'no update without --update-existing')
    runSeed('--dry-run', '--update-existing')
    assert.equal((await prisma.creditPackage.findUniqueOrThrow({ where: { id: guerrero.id } })).price, 1, 'dry-run wins over --update-existing')
    runSeed('--apply', '--update-existing')
    assert.equal((await prisma.creditPackage.findUniqueOrThrow({ where: { id: guerrero.id } })).price, 30000)
    assert.equal(await prisma.creditPackage.count(), totalBefore + 3)
    console.log(`[evidence] seed paquetes: total ${totalBefore} -> ${await prisma.creditPackage.count()} (+3 aprobados); 2.a ejecucion sin cambios; dry-run sin escrituras; nada borrado`)
  }

  // Coach (cobro atomico cada 5 mensajes y cifrado): se rescata con el grupo del coach.
  console.log('Payment and credit certification passed')
  await prisma.$disconnect()
}

main().catch(error => { console.error(error); process.exitCode = 1 })
