# ADR 004 — Pagos solo con MercadoPago (Stripe apagado tras bandera)

Status: Accepted
Date: 2026-12-14
Supersedes: `docs/adr/002-dual-payment-gateway.md`

---

## Context

ADR 002 decidió dos pasarelas: MercadoPago para Colombia/LATAM y Stripe para pagos internacionales.

El análisis de Pagos (encargo #2c, diciembre de 2026) concluye que Stripe no se puede usar de forma directa desde Colombia:

- La lista oficial de países de Stripe no incluye Colombia (<https://stripe.com/global>).
- Para países no soportados no se puede cobrar.
- La única vía legítima es crear una empresa en EE. UU. con Stripe Atlas (<https://stripe.com/atlas>). Eso cuesta 500 USD de entrada y 100 USD al año de agente registrado, más impuestos de Delaware, contabilidad en dos países y la incertidumbre del banco receptor.

Para paquetes de 10 000 a 100 000 COP no compensa.

Además, el checkout mostraba precios fijos en USD distintos de lo que cobraba `buy-stripe` (defecto D17). La preferencia de MercadoPago tampoco fijaba la moneda (defecto D11).

---

## Decision

- **Solo MercadoPago, solo COP.** La preferencia de MercadoPago envía `currency_id: 'COP'` en cada ítem (`frontend/src/lib/server/mercadopago.ts`).
- **Stripe se apaga, no se borra.** La bandera `FLAGS.PAYMENT_STRIPE_ENABLED` vale `false` por defecto (`frontend/src/lib/feature-flags/flags.ts`).
  - Con la bandera apagada, `POST /api/credits/buy-stripe` responde `404` antes de mirar la sesión o la BD.
  - `BuyCredits` no ofrece Stripe ni muestra precios en USD. El checkout tiene dos pasos: paquete → confirmar (MercadoPago, COP).
- **Se conserva** el código de Stripe (checkout, webhook y conversión COP→USD) para reabrirlo si hay ventas internacionales que lo justifiquen. El webhook de Stripe sigue desplegado: sin sesiones de checkout nuevas no recibirá eventos.
- La dependencia `stripe` se queda en `package.json` mientras exista ese código.

---

## Alternatives Considered

1. **Stripe Atlas (empresa en Delaware).** Descartado por coste fijo y complejidad operativa frente al volumen actual.
2. **Cuenta en EE. UU. vía Global66 u otro intermediario.** No hay fuente de que Stripe acepte esa cuenta. Descartado.
3. **Borrar el código de Stripe.** Descartado: apagarlo es reversible y no rehace trabajo si se reabre.

---

## Consequences

- Los usuarios fuera de Colombia solo pueden pagar con los medios que MercadoPago acepte en COP.
- `USD_COP_EXCHANGE_RATE` deja de influir en lo que se cobra: solo la usa `buy-stripe`, que está apagado.
- **Si Harness Feature Flags está activo** (`HARNESS_FF_SDK_KEY` configurada), manda el valor del flag en Harness, no el de `flags.ts`. `payment_stripe_enabled` debe estar en OFF allí también (`docs/runbooks/sentry-and-ff-activation.md`).
- **Textos legales:** Términos y Política de privacidad aún nombran a Stripe como procesador. Cambiarlos es decisión del dueño y queda fuera de este ADR.
- **Para reabrir Stripe:**
  1. Encender la bandera.
  2. Volver a mostrar la opción en `BuyCredits` con el precio que realmente cobra `buy-stripe` (resolver D17).
  3. Actualizar este ADR y la spec.
- **Pruebas:** `frontend/tests/payments/mercadopago-only.test.ts` cubre:
  - la ruta real `buy-stripe`: 404 con la bandera apagada, y como control 401 con la bandera encendida;
  - el render del checkout, solo en COP y sin Stripe;
  - la moneda COP de la preferencia de MercadoPago.
