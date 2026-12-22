import assert from 'node:assert/strict'
import crypto from 'node:crypto'

/**
 * Vuelta del comprador desde MercadoPago (POST /api/credits/confirm) y su convivencia con el webhook.
 * Rutas reales contra un Postgres desechable (TEST_DATABASE_URL). Simulados: la API de pagos de MercadoPago
 * (/v1/payments/{id}) e identitytoolkit (sesión de Firebase).
 *
 * Demuestra: webhook y vuelta a la vez acreditan una sola vez; un pago de otro usuario u otra compra no completa
 * nada; pending y rejected no completan nada; monto o moneda distintos no completan nada.
 * NO demuestra: que MercadoPago real devuelva estos campos ni que añada payment_id a la URL de vuelta en
 * producción (no se ha probado con un pago real).
 */
const databaseUrl = process.env.TEST_DATABASE_URL
if (!databaseUrl) throw new Error('TEST_DATABASE_URL is required and must point to a disposable database')
const db = new URL(databaseUrl)
if (!['127.0.0.1', 'localhost', '::1'].includes(db.hostname) || !db.pathname.includes('test')) {
  throw new Error('Refusing to run against a database that is not explicitly local and named test')
}
Object.assign(process.env, { NODE_ENV: 'test' })
process.env.DATABASE_URL = databaseUrl
process.env.DIRECT_URL = databaseUrl
process.env.MERCADOPAGO_WEBHOOK_SECRET = 'mp_local_only'
process.env.MERCADOPAGO_ACCESS_TOKEN = 'mp_test_local_only'
process.env.NEXT_PUBLIC_FIREBASE_API_KEY = 'local-test-only'
for (const key of ['FIREBASE_PRIVATE_KEY', 'FIREBASE_CLIENT_EMAIL', 'BREVO_API_KEY']) delete process.env[key]

type Payment = { id: number; status: string; external_reference: string; currency_id: string; transaction_amount: number }

async function main() {
  const { prisma } = await import('../../src/lib/server/prisma')
  const confirm = await import('../../src/app/api/credits/confirm/route')
  const webhook = await import('../../src/app/api/payments/webhook/route')

  const suffix = crypto.randomUUID().slice(0, 8)
  const tokens = new Map<string, string>()
  const payments = new Map<string, Payment>()
  let mpCalls = 0
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    const url = String(input instanceof Request ? input.url : input)
    if (url.startsWith('https://identitytoolkit.googleapis.com/v1/accounts:lookup')) {
      const uid = tokens.get(JSON.parse(String(init?.body || '{}')).idToken)
      if (!uid) return Response.json({ error: { message: 'INVALID_ID_TOKEN' } }, { status: 400 })
      return Response.json({ users: [{ localId: uid, email: `${uid}@example.invalid`, emailVerified: true }] })
    }
    const mp = url.match(/^https:\/\/api\.mercadopago\.com\/v1\/payments\/(.+)$/)
    if (mp) {
      mpCalls++
      assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer mp_test_local_only', 'consulta con el token del servidor')
      // Un poco de espera para que webhook y vuelta se solapen de verdad
      await new Promise((r) => setTimeout(r, 20))
      const p = payments.get(decodeURIComponent(mp[1]))
      return p ? Response.json(p) : Response.json({ message: 'not found' }, { status: 404 })
    }
    throw new Error(`Unexpected external request in return confirmation test: ${url}`)
  }

  const pack = await prisma.creditPackage.create({ data: { name: `Paquete vuelta ${suffix}`, credits: 5, price: 20000, is_active: true } })
  const makeUser = async (label: string) => {
    const uid = `${label}-${suffix}`
    const user = await prisma.user.create({ data: { uid, email: `${uid}@example.invalid`, credits: 0 } })
    tokens.set(`token-${uid}`, uid)
    return { user, token: `token-${uid}` }
  }
  const makePurchase = (userId: number) =>
    prisma.purchase.create({
      data: { user_id: userId, package_id: pack.id, amount_paid: 20000, credits_received: 5, payment_method: 'mercadopago', status: 'pending' },
    })
  let nextPaymentId = 900000 + Math.floor(Math.random() * 90000)
  const addPayment = (purchaseId: number, over: Partial<Payment> = {}) => {
    const p: Payment = { id: nextPaymentId++, status: 'approved', external_reference: String(purchaseId), currency_id: 'COP', transaction_amount: 20000, ...over }
    payments.set(String(p.id), p)
    return String(p.id)
  }
  const confirmReq = (token: string | null, body: unknown) =>
    confirm.POST(
      new Request('http://localhost/api/credits/confirm', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify(body),
      }),
    )
  const webhookReq = (paymentId: string) => {
    const requestId = crypto.randomUUID()
    const ts = String(Date.now())
    const v1 = crypto.createHmac('sha256', 'mp_local_only').update(`id:${paymentId};request-id:${requestId};ts:${ts};`).digest('hex')
    return webhook.POST(
      new Request(`http://localhost/api/payments/webhook?data.id=${paymentId}&type=payment`, {
        method: 'POST',
        headers: { 'x-signature': `ts=${ts},v1=${v1}`, 'x-request-id': requestId, 'content-type': 'application/json' },
        body: JSON.stringify({ type: 'payment', data: { id: paymentId } }),
      }),
    )
  }
  const state = async (purchaseId: number, userId: number) => ({
    purchase: await prisma.purchase.findUniqueOrThrow({ where: { id: purchaseId } }),
    credits: (await prisma.user.findUniqueOrThrow({ where: { id: userId } })).credits,
  })

  try {
    // 1. Sin sesión: 401, sin consultar a MercadoPago
    {
      const before = mpCalls
      assert.equal((await confirmReq(null, { payment_id: '1' })).status, 401)
      assert.equal(mpCalls, before)
    }

    // 2. Vuelta sola: completa la compra (lo que faltaba cuando el webhook no llega)
    {
      const { user, token } = await makeUser('sola')
      const purchase = await makePurchase(user.id)
      const paymentId = addPayment(purchase.id)
      const res = await confirmReq(token, { payment_id: paymentId, purchase_id: purchase.id })
      assert.equal(res.status, 200)
      const body = await res.json()
      assert.deepEqual(body, { status: 'completed', credits: 5, credits_received: 5 })
      const s = await state(purchase.id, user.id)
      assert.equal(s.purchase.status, 'completed')
      assert.equal(s.purchase.payment_id, paymentId, 'payment_id = id del pago real')
      // Repetir la vuelta (recargar la página) no acredita otra vez
      assert.equal((await confirmReq(token, { payment_id: paymentId })).status, 200)
      assert.equal((await state(purchase.id, user.id)).credits, 5)
      console.log('[evidence] vuelta: pago approved -> compra completed, +5 creditos, payment_id = id del pago; repetir no acredita')
    }

    // 3. Webhook y vuelta a la vez (3 + 3 simultáneos): una sola acreditación
    {
      const { user, token } = await makeUser('ambos')
      const purchase = await makePurchase(user.id)
      const paymentId = addPayment(purchase.id)
      const results = await Promise.all([
        webhookReq(paymentId), confirmReq(token, { payment_id: paymentId }), webhookReq(paymentId),
        confirmReq(token, { payment_id: paymentId, purchase_id: purchase.id }), webhookReq(paymentId), confirmReq(token, { payment_id: paymentId }),
      ])
      assert.deepEqual(results.map((r) => r.status), [200, 200, 200, 200, 200, 200])
      const s = await state(purchase.id, user.id)
      assert.equal(s.purchase.status, 'completed')
      assert.equal(s.credits, 5, 'una sola acreditación')
      console.log('[evidence] webhook + vuelta simultaneos (3+3): todos 200; creditos 0 -> 5 (una vez)')
    }

    // 4. Pago ajeno: de otro usuario, o de otra compra distinta de la que dice el cliente
    {
      const a = await makeUser('duena')
      const b = await makeUser('ajeno')
      const purchaseA = await makePurchase(a.user.id)
      const paymentA = addPayment(purchaseA.id)
      const otherUser = await confirmReq(b.token, { payment_id: paymentA })
      assert.equal(otherUser.status, 404, 'el pago de otro usuario responde como inexistente')
      const purchaseB1 = await makePurchase(b.user.id)
      const purchaseB2 = await makePurchase(b.user.id)
      const paymentB2 = addPayment(purchaseB2.id)
      const otherPurchase = await confirmReq(b.token, { payment_id: paymentB2, purchase_id: purchaseB1.id })
      assert.equal(otherPurchase.status, 409, 'un pago de otra compra no completa la que dice el cliente')
      assert.equal((await confirmReq(b.token, { payment_id: '555', purchase_id: purchaseB1.id })).status, 404, 'pago inexistente')
      for (const [p, u] of [[purchaseA, a.user], [purchaseB1, b.user], [purchaseB2, b.user]] as const) {
        const s = await state(p.id, u.id)
        assert.equal(s.purchase.status, 'pending')
        assert.equal(s.purchase.payment_id, null)
      }
      assert.equal((await state(purchaseA.id, a.user.id)).credits, 0)
      assert.equal((await state(purchaseB1.id, b.user.id)).credits, 0)
      console.log('[evidence] pago ajeno: de otro usuario -> 404; de otra compra -> 409; inexistente -> 404; nada completado, creditos 0')
    }

    // 5. pending y rejected no completan nada
    {
      const { user, token } = await makeUser('estados')
      for (const status of ['pending', 'in_process', 'rejected', 'cancelled']) {
        const purchase = await makePurchase(user.id)
        const paymentId = addPayment(purchase.id, { status })
        const res = await confirmReq(token, { payment_id: paymentId })
        assert.equal(res.status, 200)
        assert.equal((await res.json()).status, 'pending', `${status}: la compra sigue pending`)
        const s = await state(purchase.id, user.id)
        assert.equal(s.purchase.status, 'pending')
        assert.equal(s.purchase.payment_id, null)
      }
      assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).credits, 0)
      console.log('[evidence] pending, in_process, rejected, cancelled -> la compra sigue pending, creditos 0')
    }

    // 6. Monto o moneda distintos no completan nada
    {
      const { user, token } = await makeUser('monto')
      for (const over of [{ transaction_amount: 19999 }, { transaction_amount: 200 }, { currency_id: 'USD' }]) {
        const purchase = await makePurchase(user.id)
        const paymentId = addPayment(purchase.id, over)
        assert.equal((await confirmReq(token, { payment_id: paymentId })).status, 409, JSON.stringify(over))
        assert.equal((await webhookReq(paymentId)).status, 400, `webhook también rechaza ${JSON.stringify(over)}`)
        assert.equal((await state(purchase.id, user.id)).purchase.status, 'pending')
      }
      assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).credits, 0)
      console.log('[evidence] monto 19999 / 200 o moneda USD -> vuelta 409 y webhook 400; nada completado, creditos 0')
    }

    // 7. payment_id que no es un número: 400 sin consultar a MercadoPago
    {
      const { token } = await makeUser('formato')
      const before = mpCalls
      for (const bad of ['../users/me', '12a', '', '1'.repeat(21)]) {
        assert.equal((await confirmReq(token, { payment_id: bad })).status, 400, bad)
      }
      assert.equal(mpCalls, before)
      console.log('[evidence] payment_id no numerico -> 400 sin llamar a MercadoPago')
    }
  } finally {
    globalThis.fetch = originalFetch
  }
  await prisma.$disconnect()
}

main().then(
  () => process.exit(process.exitCode ?? 0),
  (error) => {
    console.error(error)
    process.exit(1)
  },
)
