---
version: "1.2"
status: active
owner: engineering
last_changed: "2026-12-14"
---

# Spec: Pagos — Sistema de Créditos

## Problem

Los usuarios de Spartan Club necesitan comprar créditos para acceder a herramientas IA premium (Coach Espartano, Asesor de Estilo). El sistema cobra en pesos colombianos con MercadoPago y necesita un flujo confiable de confirmación y anti-duplicación. Stripe no está disponible desde Colombia: queda apagado tras una bandera (ver `docs/adr/004-mercadopago-only.md`).

## Goal

Proveer un sistema de pagos con MercadoPago en COP que: crea una `Purchase` pendiente al iniciar el pago, confirma y otorga créditos via webhook cuando el proveedor notifica el éxito, y garantiza idempotencia ante reintentos de webhook.

## Scope

### In
- Paquetes de créditos con precio fijo (no suscripciones)
- Flujo de checkout via MercadoPago, en COP
- Stripe: código conservado pero apagado (`FLAGS.PAYMENT_STRIPE_ENABLED = false`)
- Confirmación por webhook con otorgamiento de créditos
- Email de confirmación de compra (Brevo)
- Panel admin para reconciliación de pagos

### Out
- Suscripciones o pagos recurrentes
- Iniciar reembolsos desde la app (el reembolso se hace en el panel de MercadoPago; la app solo reacciona a la notificación)
- Reembolsos parciales: MercadoPago mantiene `status: approved`; no se descuentan créditos (revisión manual)
- Pagos en efectivo (OXXO, Baloto) — backlog
- Multi-moneda en el mismo checkout
- Pagos internacionales con Stripe mientras la bandera esté apagada

## Acceptance Criteria

- Un usuario autenticado puede ver los paquetes de créditos disponibles. {@test: frontend/tests/payments/flow.test.ts}
- Al seleccionar un paquete, el sistema crea una `Purchase` con `status: pending` y redirige al checkout del proveedor. {@test: frontend/tests/payments/flow.test.ts}
- Cuando MercadoPago o Stripe notifica el pago aprobado, los créditos se otorgan **exactamente una vez** (idempotencia garantizada). {@test: frontend/tests/payments/certification.test.ts}
- El webhook retorna `200` aunque el email falle — el pago no se revierte por errores de email. {@test: frontend/tests/payments/certification.test.ts}
- El usuario recibe un email de confirmación con el nombre del paquete y los créditos comprados. {@test: frontend/tests/payments/flow.test.ts}
- Los webhooks con firma inválida son rechazados con `401/403` (no procesados). {@test: frontend/tests/payments/signature.test.ts}
- En admin, un administrador puede ver todas las `Purchase` con su estado y proveedor. {@test: frontend/tests/payments/flow.test.ts}
- La preferencia de MercadoPago cobra en COP (`currency_id: 'COP'` en cada ítem). {@test: frontend/tests/payments/mercadopago-only.test.ts}
- Con `PAYMENT_STRIPE_ENABLED` apagada (por defecto), `POST /api/credits/buy-stripe` responde `404` antes de mirar la sesión o la BD. {@test: frontend/tests/payments/mercadopago-only.test.ts}
- El checkout de créditos (`BuyCredits`) solo ofrece MercadoPago y solo muestra precios en COP. {@test: frontend/tests/payments/mercadopago-only.test.ts}
- Un reembolso total (`refunded`) o contracargo (`charged_back`) de MercadoPago descuenta los créditos de esa compra **una sola vez**, nunca deja el saldo en negativo y deja una fila en `CreditUsage` (`purchase_refund` / `purchase_chargeback`) con `deducted` y `shortfall` (créditos ya gastados). La compra pasa a `refunded` / `charged_back`, estados terminales. {@test: frontend/tests/payments/certification.test.ts}

## Payment State Machine

```
[User selects package]
        │
        ▼
   status: pending   ──── webhook: approved ────► status: completed
        │                                              (credits granted,
        │                                               email sent)
        └──── webhook: failed/rejected ──────► status: failed

completed ──── MercadoPago: refunded ─────► refunded      (créditos descontados una vez,
          └─── MercadoPago: charged_back ─► charged_back   saldo mínimo 0, fila en CreditUsage)
pending/failed ── MercadoPago: refunded/charged_back ──► refunded/charged_back (sin tocar saldo)
failed    ──── MercadoPago: another approved attempt ────► completed
refunded, charged_back ──── (terminal — un approved tardío no los reabre)
```

Política de créditos ya gastados (Pagos, 2026-12-14): se descuenta `min(saldo, credits_received)`. Lo que el usuario ya gastó no se convierte en deuda; queda como `shortfall` en `CreditUsage.metadata` para revisión manual (y como evidencia ante un contracargo).

An approved MercadoPago payment may follow a rejected attempt for the same checkout. A completed purchase is terminal; crediting and completion are committed atomically. Stripe expired or asynchronous-failure sessions are terminal.

## API Contracts

- `GET  /api/credits/packages` — ver `docs/specs/api-contracts/credits.md`
- `POST /api/credits/buy` — MercadoPago checkout
- `POST /api/credits/buy-stripe` — Stripe checkout (apagado: `404` mientras `PAYMENT_STRIPE_ENABLED` esté en `false`)
- `POST /api/payments/webhook` — MercadoPago webhook — ver `docs/specs/api-contracts/payments-mercadopago-webhook.md`
- `POST /api/payments/stripe/webhook` — Stripe webhook — ver `docs/specs/api-contracts/payments-stripe-webhook.md`

## Implementation

| Spec requirement | Code location |
|-----------------|---------------|
| Crear Purchase pendiente (MP) | `frontend/src/app/api/credits/buy/route.ts` |
| Crear Purchase pendiente (Stripe, apagado tras bandera) | `frontend/src/app/api/credits/buy-stripe/route.ts` |
| Bandera de Stripe (por defecto `false`) | `frontend/src/lib/feature-flags/flags.ts` |
| Moneda COP en la preferencia MP | `frontend/src/lib/server/mercadopago.ts` |
| Checkout solo MP/COP | `frontend/src/components/BuyCredits.tsx`, `frontend/src/components/buy-credits/checkout-parts.tsx` |
| Webhook MP — verificar firma HMAC | `frontend/src/app/api/payments/webhook/route.ts:11–49` |
| Webhook MP — state machine | `frontend/src/app/api/payments/webhook/route.ts:121–155` |
| Webhook Stripe — verificar firma | `frontend/src/app/api/payments/stripe/webhook/route.ts:30` |
| Webhook Stripe — otorgar créditos | `frontend/src/app/api/payments/stripe/webhook/route.ts:64–80` |
| Email confirmación | `frontend/src/lib/server/email.ts` |
| Modelo Purchase | `frontend/prisma/schema.prisma:~60` |

## Constraints
- Idempotencia: verificar `purchase.status !== 'completed'` antes de otorgar créditos.
- Seguridad: validar firma de webhook antes de procesar payload (timing-safe comparison).
- Trazabilidad: el campo `payment_method` en `Purchase` identifica qué proveedor procesó el pago.

## Non-Functional Requirements
- Resiliencia: errores de email no deben fallar el webhook — proveedores reintentarán en 5xx.

## Test Scenarios

See `docs/specs/pagos/test-scenarios.md`.

## Definition of Done

- [x] Tests para webhook processing (MP y Stripe) — `frontend/tests/payments/flow.test.ts`
- [x] Runbook para debugging de webhooks y reconciliación — `docs/runbooks/pagos-runbook.md` (pendiente de crear)
- [x] Contratos de webhook documentados — `docs/specs/api-contracts/payments-mercadopago-webhook.md` y `docs/specs/api-contracts/payments-stripe-webhook.md`
- [x] ADR sobre decisión de dual gateway — `docs/adr/002-dual-payment-gateway.md` (sustituido por `docs/adr/004-mercadopago-only.md`)

## F2 — Cobro por uso (21-dic-2026)

Diseño completo: `pagos-f2-diseno.md` (coordinación). Contratos: `api-contracts/asesor-estilo.md` y `api-contracts/coach-chat.md`, sección «F2».

- **P2:** cada uso se reserva ANTES de llamar a la IA (descuento atómico) y se devuelve si no hay resultado (`CreditUsage` `refund`, `metadata.refund_of`). Aplica al asesor (`analyze`, `analyze-clothing`, `iterate`) y al coach.
- **D14:** la caché del asesor es por usuario.
- **D18:** si la IA falla, 503 `ANALYSIS_UNAVAILABLE` sin cobro; no se entrega texto fijo ni Vision.
- **P3:** 10 mensajes de bienvenida del coach, una sola vez por cuenta y con email verificado. El registro no regala créditos.
- **P3b / D19:** el registro con email y contraseña envía el correo de verificación de Firebase; el coach y los asesores tratan `EMAIL_NOT_VERIFIED` con un aviso («Reenviar correo», «Ya lo verifiqué»).
- **P4:** como mucho 2 llamadas de generación de imagen por petición; el cliente reintenta una vez solo si `retryable`.
- **P5:** `seed-credit-packages.js` rechaza precios no enteros. `amount_paid` sigue siendo Float (paso a Int en F6).
- **Esquema:** migración `20261222000002_coach_welcome`, escrita a mano y aditiva. El código NO tolera que falten las columnas: el dueño la aplica antes de fusionar (runbook, §8).
