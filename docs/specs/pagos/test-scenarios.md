# Test Scenarios — Pagos

Test files: `frontend/tests/payments/flow.test.ts` and `frontend/tests/payments/certification.test.ts`
Implementation: `frontend/src/app/api/payments/webhook/route.ts`, `frontend/src/app/api/payments/stripe/webhook/route.ts`

---

## Scenario 1 — MercadoPago: webhook aprobado otorga créditos

**Given** una `Purchase` con `status: pending` en la DB  
**When** MercadoPago envía un webhook con `status: approved` y firma válida  
**Then** la `Purchase` se actualiza a `status: completed`  
**And** el `User.credits` se incrementa en `credits_received`  
**And** se envía email de confirmación via Brevo  
**And** el webhook responde `200 { ok: true, mp_status: "approved" }`  

Reference: `frontend/src/app/api/payments/webhook/route.ts:121–139`  
Test: `frontend/tests/payments/flow.test.ts`

---

## Scenario 2 — Idempotencia: webhook duplicado no duplica créditos

**Given** una `Purchase` ya en `status: completed`  
**When** MercadoPago reenvía el mismo webhook (retry)  
**Then** el `User.credits` NO se incrementa de nuevo  
**And** el webhook responde `200` (no falla — para que MP no reintente indefinidamente)  

Reference: `frontend/src/app/api/payments/webhook/route.ts:122` — guard `purchase.status !== 'completed'`

---

## Scenario 3 — Firma inválida es rechazada

**Given** un webhook entrante de MercadoPago  
**When** el header `X-Signature` no coincide con el HMAC calculado  
**Then** el webhook responde `403 { error: "invalid_signature" }`  
**And** ningún cambio se realiza en la DB  

Reference: `frontend/src/app/api/payments/webhook/route.ts:11–49`

---

## Scenario 4 — MercadoPago: pago fallido actualiza estado

**Given** una `Purchase` con `status: pending`  
**When** MercadoPago envía webhook con `status: rejected` (o similar)  
**Then** la `Purchase` se actualiza a `status: failed`  
**And** no se otorgan créditos  
**And** no se envía email de confirmación  

Reference: `frontend/src/app/api/payments/webhook/route.ts:148–154`

---

## Scenario 5 — Stripe desactivado: checkout.session.completed otorga créditos

> Stripe está apagado (`docs/adr/004-mercadopago-only.md`). Este escenario aplica solo si se vuelve a encender `PAYMENT_STRIPE_ENABLED`.

**Given** una `Purchase` con `status: pending` y `session.metadata.purchase_id` válido  
**When** Stripe envía evento `checkout.session.completed` con firma válida  
**Then** la `Purchase` se actualiza a `status: completed`  
**And** el `User.credits` se incrementa  
**And** se envía email de confirmación  
**And** el webhook responde `200 { received: true }`  

Reference: `frontend/src/app/api/payments/stripe/webhook/route.ts:38–103`  
Test: `frontend/tests/payments/flow.test.ts`

---

## Scenario 6 — Stripe desactivado: firma inválida rechazada

> El webhook de Stripe sigue desplegado aunque Stripe esté apagado: la firma inválida se sigue rechazando.

**Given** un webhook de Stripe con `stripe-signature` inválido  
**When** el SDK de Stripe no puede verificar la firma  
**Then** el webhook responde `403 { error: "invalid_signature" }`  

Reference: `frontend/src/app/api/payments/stripe/webhook/route.ts:30–34`

---

## Scenario 7 — Email falla pero pago se confirma

**Given** el servicio de email (Brevo) está caído  
**When** MercadoPago o Stripe envía webhook de pago aprobado  
**Then** la `Purchase` se actualiza a `completed` y los créditos se otorgan  
**And** el error de email se logea pero no se propaga  
**And** el webhook responde `200`  

Reference: `frontend/src/app/api/payments/webhook/route.ts:163–177` — try/catch en envío de email

---

## Scenario 8 — Stripe apagado: buy-stripe responde 404

**Given** `PAYMENT_STRIPE_ENABLED` en `false` (valor por defecto en `flags.ts`)  
**When** un cliente llama a `POST /api/credits/buy-stripe`, con o sin sesión  
**Then** la ruta responde `404` sin consultar la sesión ni la BD  
**And** con la bandera encendida la misma petición sin sesión responde `401` (control)  

Reference: `frontend/src/app/api/credits/buy-stripe/route.ts`  
Test: `frontend/tests/payments/mercadopago-only.test.ts`

---

## Scenario 9 — Checkout y preferencia solo en COP

**Given** un paquete de créditos con precio en COP  
**When** el usuario abre el checkout y paga  
**Then** `BuyCredits` solo ofrece MercadoPago y no muestra Stripe ni USD  
**And** la preferencia enviada a MercadoPago lleva `currency_id: 'COP'` en cada ítem  

Reference: `frontend/src/components/BuyCredits.tsx`, `frontend/src/lib/server/mercadopago.ts`  
Test: `frontend/tests/payments/mercadopago-only.test.ts`

---

## Scenario 10 — Reembolso o contracargo de MercadoPago descuenta una vez (D6)

**Given** una `Purchase` de MercadoPago en `status: completed` que abonó N créditos  
**When** MercadoPago notifica (una o varias veces, también en paralelo) que el pago está `refunded` o `charged_back`  
**Then** la `Purchase` pasa a `refunded` / `charged_back`  
**And** el saldo baja `min(saldo, N)` una sola vez y nunca queda negativo  
**And** se crea una sola fila `CreditUsage` (`purchase_refund` / `purchase_chargeback`) con `deducted` y `shortfall`  
**And** un `approved` posterior no reabre la compra ni vuelve a abonar  
**And** si la compra nunca se completó, se cierra con el nuevo estado sin tocar el saldo  

Reference: `frontend/src/lib/server/credits.ts` (`reversePurchaseCredits`), `frontend/src/app/api/payments/webhook/route.ts`  
Test: `frontend/tests/payments/certification.test.ts`

