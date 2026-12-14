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
  globalThis.fetch = async input => {
    assert.equal(String(input), 'https://api.mercadopago.com/v1/payments/123456')
    return Response.json({ status: mpStatus, external_reference: String(mpPurchase.id), currency_id: 'COP', transaction_amount: 4000 })
  }
  try {
    const hash = crypto.createHmac('sha256', process.env.MERCADOPAGO_WEBHOOK_SECRET!).update('id:123456;request-id:request-1;ts:123;').digest('hex')
    const mpRequest = () => new Request('http://localhost/api/payments/webhook?data.id=123456', { method: 'POST', headers: { 'x-signature': `ts=123,v1=${hash}`, 'x-request-id': 'request-1', 'content-type': 'application/json' }, body: JSON.stringify({ data: { id: '123456' } }) })
    const wrongBody = new Request('http://localhost/api/payments/webhook?data.id=123456', { method: 'POST', headers: { 'x-signature': `ts=123,v1=${hash}`, 'x-request-id': 'request-1', 'content-type': 'application/json' }, body: JSON.stringify({ data: { id: '999' } }) })
    assert.equal((await mpRoute.POST(wrongBody)).status, 400)
    mpStatus = 'rejected'
    assert.equal((await mpRoute.POST(mpRequest())).status, 200)
    assert.equal((await prisma.purchase.findUniqueOrThrow({ where: { id: mpPurchase.id } })).status, 'failed')
    mpStatus = 'approved'
    const mpResponses = await Promise.all(Array.from({ length: 6 }, () => mpRoute.POST(mpRequest())))
    assert.ok(mpResponses.every(response => response.status === 200))
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).credits, 30, 'MercadoPago retries must credit once')
    mpStatus = 'pending'
    assert.equal((await mpRoute.POST(mpRequest())).status, 200)
    assert.equal((await prisma.purchase.findUniqueOrThrow({ where: { id: mpPurchase.id } })).status, 'completed', 'Out-of-order notifications must not reopen purchases')
    mpStatus = 'approved'
    assert.equal((await mpRoute.POST(mpRequest())).status, 200)
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).credits, 30)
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

  // Coach (cobro atomico cada 5 mensajes y cifrado): se rescata con el grupo del coach.
  console.log('Payment and credit certification passed')
  await prisma.$disconnect()
}

main().catch(error => { console.error(error); process.exitCode = 1 })
