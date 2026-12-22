# API Contract — Credits

Implementation: `frontend/src/app/api/credits/`

`GET /api/credits/status?purchase_id=<id>` requires a Firebase bearer token and returns the owner's purchase status, current balance and purchased credits. Other users receive 404. Responses are not cached.

`POST /api/credits/confirm` — vuelta del comprador desde MercadoPago (`/credits?status=success&payment_id=…`). Requiere token bearer de Firebase. Cuerpo: `{ "payment_id": "<id numérico del pago>", "purchase_id"?: <id> }`. El servidor consulta `GET /v1/payments/{payment_id}` con su token y completa la compra con la misma función que el webhook (`completeApprovedPurchase`, `frontend/src/lib/server/mercadopago-payments.ts`) solo si el pago está `approved`, su `external_reference` es una compra de MercadoPago del usuario con sesión (y coincide con `purchase_id` si se envía), y monto y moneda (`COP`) coinciden. Idempotente: con el webhook a la vez se acredita una sola vez. Respuestas: `200 { status, credits, credits_received }` (también si el pago está `pending`/`rejected`: la compra no cambia); `400 invalid_payment_id` (no numérico, sin consultar a MercadoPago); `401`; `404` pago inexistente o de otro usuario; `409 purchase_mismatch` (otra compra, monto o moneda); `502 mp_unavailable`. Sin caché.

`GET /api/credits/packages` returns active packages (`price` in COP; MercadoPago charges in COP), plus `costs.analysis` and `costs.generation` for the current deployment. Final debits remain enforced by the operation endpoints.

---

## GET /api/credits/packages — List credit packages

```
Method: GET
Path:   /api/credits/packages
Auth:   None (public)
```

### Response — Success

```
Status: 200
```
```json
{
  "packages": [
    {
      "id": 1,
      "name": "Paquete Iniciación",
      "credits": 5,
      "price": 10000,
      "is_active": true,
      "created_at": "2026-01-01T00:00:00.000Z",
      "updated_at": null
    }
  ],
  "costs": { "analysis": 1, "generation": 1 }
}
```

---

## POST /api/credits/buy — Initiate MercadoPago purchase

```
Method: POST
Path:   /api/credits/buy
Auth:   Bearer <Firebase ID Token>
```

### Request

```json
{ "packageId": 1 }
```

### Response — Success

```
Status: 200
```
```json
{
  "preferenceId": "mp_preference_id",
  "initPoint": "https://www.mercadopago.com.co/checkout/v1/redirect?pref_id=...",
  "purchaseId": 42
}
```

### Response — Errors

| Status | `error` code | Condition |
|--------|-------------|-----------|
| 400 | `missing_package_id` | `packageId` absent |
| 401 | `unauthorized` | Token missing or invalid |
| 404 | `package_not_found` | No package with given ID |
| 500 | `mp_error` | MercadoPago API failure |
| 500 | `internal_error` | DB or unexpected error |

**back_urls**: el servidor las construye siempre como `<base>/credits?status=success|failure|pending`, con `<base>` = origen de `NEXT_PUBLIC_SITE_URL` (si falta o no es una URL http(s) válida, `https://www.triarvon.com`). Nunca salen del Host de la petición (`Host`, `X-Forwarded-Host`) ni de las `back_urls` que mande el cliente en el cuerpo, que se ignoran. Implementación: `frontend/src/lib/server/site-url.ts`.

---

## POST /api/credits/buy-stripe — Initiate Stripe checkout (apagado)

> **Stripe está apagado** (`docs/adr/004-mercadopago-only.md`). Mientras `FLAGS.PAYMENT_STRIPE_ENABLED` sea `false` (por defecto), la ruta responde `404 { "error": "Not found" }` antes de comprobar la sesión o la BD. El resto de este contrato aplica solo con la bandera encendida.

```
Method:   POST
Path:     /api/credits/buy | /api/credits/buy-stripe
Schema:   `BuyCreditSchema`
Auth:     Authenticated user
Idempotent: yes
```

### Request

```json
{ "packageId": 1 }
```

### Response — Success

```
Status: 200
```
```json
{
  "url": "https://checkout.stripe.com/pay/cs_...",
  "purchaseId": 43
}
```

### Response — Errors

| Status | `error` code | Condition |
|--------|-------------|-----------|
| 404 | `Not found` | `PAYMENT_STRIPE_ENABLED` apagada (por defecto) |
| 400 | `missing_package_id` | `packageId` absent |
| 401 | `unauthorized` | Token missing or invalid |
| 404 | `package_not_found` | No package with given ID |
| 500 | `stripe_error` | Stripe API failure |
| 500 | `internal_error` | Unexpected error |

---

## Data Contract

```
Model: CreditPackage  (frontend/prisma/schema.prisma)
Model: Purchase       (frontend/prisma/schema.prisma)
```

### Purchase lifecycle

```
POST /api/credits/buy        → Purchase created (status: pending)
POST /api/payments/webhook   → status: completed | failed  (MercadoPago)
POST /api/payments/stripe/webhook → status: completed | failed (Stripe)
```

| Purchase Field | Type | Description |
|---------------|------|-------------|
| `id` | Int | Auto PK, used as `external_reference` in MP |
| `user_id` | Int | FK → User |
| `package_id` | Int | FK → CreditPackage |
| `status` | String | `pending` \| `completed` \| `failed` |
| `payment_id` | String? | Gateway-provided payment/session ID |
| `credits_received` | Int | Credits to grant (copied from package at purchase time) |
| `amount_paid` | Decimal | Amount charged |
| `gateway` | String | `mercadopago` \| `stripe` |
| `completed_at` | DateTime? | Set on completion |
