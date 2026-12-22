# Pagos Runbook

Sistema: MercadoPago (COP); Stripe apagado tras `PAYMENT_STRIPE_ENABLED`, ver `docs/adr/004-mercadopago-only.md` | Modelo: `Purchase` | Env: `MERCADOPAGO_*`, `STRIPE_*`

## Sesiones Stripe creadas antes de registrar el importe en metadata

El webhook acepta una sesión anterior si el `payment_id` guardado coincide con la sesión, el pago está confirmado y el importe USD coincide con la conversión COP/USD configurada. Si cambió `USD_COP_EXCHANGE_RATE` desde la compra, no se puede reconstruir el importe pactado con certeza: verifica manualmente la sesión y la compra en Stripe y en la base, y utiliza el procedimiento de reconciliación autorizado. No modifiques la tasa ni acredites créditos sin confirmar que no hayan sido abonados.

Los eventos aprobados posteriores a un intento rechazado en MercadoPago pueden completar la compra. `completed` nunca vuelve a `pending` o `failed`.

---

## 1. Webhook no llega / pago queda en `pending`

### Síntomas
- Usuario reporta que pagó pero no tiene créditos.
- `Purchase.status` sigue en `pending` en DB.

### Diagnóstico

```sql
-- Ver purchases pendientes recientes
SELECT id, user_id, payment_id, status, payment_method, created_at
FROM "Purchase"
WHERE status = 'pending'
ORDER BY created_at DESC
LIMIT 20;
```

Verifica logs del servidor (Vercel → Functions → `/api/payments/webhook`):
- ¿Aparece el intento del webhook?
- ¿Hay error de firma (`invalid_signature`)?
- ¿Hay error de configuración (`webhook_not_configured`)?

### Pasos

**MercadoPago:**
1. Ir a [Mercado Pago Developers](https://www.mercadopago.com.co/developers) → Webhooks → ver historial de intentos.
2. Identificar el evento por `payment_id`. Verificar que apuntó a `https://<dominio>/api/payments/webhook`.
3. Si falló por firma: verificar que `MERCADOPAGO_WEBHOOK_SECRET` en Vercel coincide con el configurado en el portal de MP.
4. Reintento manual: desde el portal de MP → botón "Reenviar notificación".

**Stripe:**
1. Ir a [Stripe Dashboard](https://dashboard.stripe.com) → Developers → Webhooks → ver eventos fallidos.
2. Click en el evento `checkout.session.completed` → "Reenviar evento".
3. Verificar que `STRIPE_WEBHOOK_SECRET` en Vercel comienza con `whsec_` y coincide con el configurado en el dashboard.

### Resolución manual (último recurso)

Si el pago está confirmado en el portal del proveedor pero el webhook no llega, verifica proveedor, moneda, importe, referencia y que la compra no haya sido abonada. Registra la autorización y el ID del pago antes de actuar. La siguiente sentencia actualiza el saldo solo si consigue completar la compra; repetirla no vuelve a abonar:

```sql
-- Solo ejecutar tras verificar el pago y el importe con el proveedor.
WITH completed AS (
  UPDATE "Purchase"
  SET status = 'completed', completed_at = NOW(), payment_id = '<id_del_proveedor>'
  WHERE id = <purchase_id> AND status IN ('pending', 'failed')
  RETURNING user_id, credits_received
)
UPDATE "User"
SET credits = "User".credits + completed.credits_received
FROM completed
WHERE "User".id = completed.user_id
RETURNING "User".id, "User".credits;
```

Documentar el ajuste manual en el canal de operaciones.

---

## 2. Créditos otorgados dos veces (doble webhook)

### Síntomas
- Usuario tiene más créditos de los esperados.
- `CreditUsage` muestra registros duplicados o `Purchase.completed_at` fue actualizado dos veces.

### Diagnóstico

```sql
-- Verificar si hubo actualización doble
SELECT id, status, completed_at, credits_received FROM "Purchase" WHERE id = <id>;
SELECT credits FROM "User" WHERE id = <user_id>;
```

Si los créditos son exactamente el doble: el guard `purchase.status !== 'completed'` falló (race condition en alta concurrencia).

### Corrección

```sql
-- Revertir créditos extra
UPDATE "User"
SET credits = credits - <credits_received>
WHERE id = <user_id>;
```

Documentar y abrir issue para añadir lock de base de datos en la actualización.

---

## 3. Firma de webhook inválida

### Síntomas
- Logs muestran `[Webhook] Invalid MercadoPago signature` → `403`.
- Pagos válidos del proveedor son rechazados.

### Causas comunes
- `MERCADOPAGO_WEBHOOK_SECRET` en Vercel no coincide con el del portal de MP.
- El webhook fue creado con un secret diferente al de producción.
- El cuerpo del request fue modificado en tránsito (proxy/CDN).

### Pasos
1. En Vercel → Settings → Environment Variables: copiar el valor de `MERCADOPAGO_WEBHOOK_SECRET`.
2. En portal de MP → Webhooks → ver el secret configurado para ese endpoint.
3. Si no coinciden: actualizar en Vercel y hacer redeploy.
4. Para Stripe: regenerar el signing secret en Dashboard → Webhooks → endpoint → "Roll secret".

---

## 4. Rotación de secrets de webhook

**Frecuencia recomendada:** cada 90 días o ante sospecha de compromiso.

### MercadoPago
1. Portal MP → Developers → Webhooks → editar endpoint → regenerar secret.
2. Actualizar `MERCADOPAGO_WEBHOOK_SECRET` en Vercel (Settings → Environment Variables).
3. Redeploy en Vercel.
4. Verificar con un pago de prueba que los webhooks se procesan correctamente.

### Stripe
1. Dashboard Stripe → Developers → Webhooks → seleccionar endpoint → "Roll secret".
2. Actualizar `STRIPE_WEBHOOK_SECRET` en Vercel.
3. Redeploy.
4. Verificar en Stripe Dashboard → Events que el próximo evento llega con `200`.

---

## 5. Reconciliación de pagos

Ejecutar mensualmente o ante discrepancias reportadas.

```sql
-- Compras completadas sin créditos (user.credits debería reflejar el total)
SELECT p.id, p.user_id, p.credits_received, p.completed_at, u.credits
FROM "Purchase" p
JOIN "User" u ON u.id = p.user_id
WHERE p.status = 'completed'
AND p.completed_at > NOW() - INTERVAL '30 days'
ORDER BY p.completed_at DESC;

-- Compras pending de más de 24h (posible webhook perdido)
SELECT id, user_id, payment_id, payment_method, created_at
FROM "Purchase"
WHERE status = 'pending'
AND created_at < NOW() - INTERVAL '24 hours';
```

Para cada `pending` de más de 24h: verificar manualmente en el portal del proveedor y aplicar el paso de "resolución manual" si el pago fue aprobado.

---

## 5b. Reembolsos y contracargos (MercadoPago)

El reembolso se hace **en el panel de MercadoPago** (total). La app reacciona a la notificación:
la compra pasa a `refunded` (o `charged_back` si es contracargo) y se descuentan sus créditos una
sola vez, sin bajar de 0. Los reembolsos **parciales** no descuentan créditos (MP mantiene `approved`):
ajustar a mano si procede.

```sql
-- Reversiones con créditos ya gastados (shortfall > 0): revisar caso a caso
SELECT cu.created_at, cu.user_id, cu.operation, cu.amount AS deducted,
       cu.metadata->>'purchase_id' AS purchase_id, cu.metadata->>'shortfall' AS shortfall
FROM "CreditUsage" cu
WHERE cu.operation IN ('purchase_refund', 'purchase_chargeback')
  AND (cu.metadata->>'shortfall')::int > 0
ORDER BY cu.created_at DESC;
```

Política: lo ya gastado no se convierte en deuda. En un contracargo, la fila de `CreditUsage` y el
historial de uso del usuario sirven de evidencia para disputarlo en MercadoPago.

---

## 6. Variables de entorno requeridas

| Variable | Descripción | Quién la configura |
|----------|------------|-------------------|
| `MERCADOPAGO_ACCESS_TOKEN` | Bearer token para API de MP | Portal MP → Credenciales |
| `MERCADOPAGO_WEBHOOK_SECRET` | Secret HMAC para validar webhooks | Portal MP → Webhooks |
| `STRIPE_SECRET_KEY` | API key de Stripe (`sk_live_...`) | Dashboard Stripe → API Keys |
| `STRIPE_WEBHOOK_SECRET` | Secret para validar webhooks Stripe (`whsec_...`) | Dashboard Stripe → Webhooks |
| `BREVO_TEMPLATE_PURCHASE` | ID de template de email de compra (default: 2) | Brevo → Templates |

---

## 7. Crear los paquetes de créditos (producción vacía)

Síntoma: `GET /api/credits/packages` devuelve `{"packages":[]}` y la página de créditos no ofrece
nada que comprar. La ruta solo lista paquetes con `is_active = true`.

Usa **`frontend/scripts/seed-credit-packages.js`**. **No** uses `scripts/update-packages.js`: borra todos
los paquetes (`deleteMany`) y lee `.env.local` sin decir a qué BD apunta.

Paquetes aprobados por el dueño (2026-12-14): 5 créditos por 10 000 COP, 20 por 30 000 y 100 por 100 000.

El script:
- crea solo los que falten, buscando por nombre;
- nunca borra;
- por defecto no escribe (dry-run);
- lee `DATABASE_URL` solo del entorno del proceso, sin cargar `.env`;
- imprime solo el host de la BD.

Lo ejecuta el dueño desde `frontend/` en **su** terminal (PowerShell), con la cadena de conexión de
producción. Esa cadena está en Vercel: Project, Settings, Environment Variables, `DATABASE_URL`, entorno Production.
**No la pegues en el chat.**

```powershell
cd frontend
$env:DATABASE_URL = Read-Host "DATABASE_URL de produccion"   # pega la cadena; no queda en el historial
node scripts/seed-credit-packages.js                         # 1) DRY-RUN: revisa el host y la lista
```

Comprueba que el host impreso es el de producción y que la lista dice «crear» los 3 paquetes. Entonces:

```powershell
node scripts/seed-credit-packages.js --apply                 # 2) crea los que falten
node scripts/seed-credit-packages.js                         # 3) comprobación: los 3 «sin cambios»
Remove-Item Env:DATABASE_URL
```

Si un paquete ya existe con otros créditos o precio, el script lo dice y no lo toca. Para corregirlo,
repite con `--apply --update-existing`, después de un dry-run con `--update-existing`.
Si hay nombres duplicados, no toca nada: hay que revisarlo a mano.

Verificación: `curl.exe -s https://www.triarvon.com/api/credits/packages` debe listar los 3 paquetes
con `is_active: true`. Ojo: hasta que se publique R1, producción usa la ruta antigua, que lista **todos**
los paquetes, activos o no.

## 8. F2: migración de la bienvenida del coach (antes de fusionar F2)

El código de F2 lee `CoachFreeMessages.welcome_remaining` y `paid_left`. **Si las columnas no existen, el chat del coach falla.** Por eso la migración se aplica en producción ANTES de fusionar, y solo cuando el baseline (`0_baseline` + `20261222000001_alinear_con_schema`) ya está en main y aplicado.

Desde una copia de la rama de F2, **sin `.env.local`** (`prisma.config.ts` lo carga con override y, si no hay URL, usa localhost):

```powershell
cd frontend
$env:DATABASE_URL = Read-Host "DATABASE_URL de produccion"
npx prisma migrate status
```

- Comprueba que el host que muestra es el de producción y que la única pendiente es `20261222000002_coach_welcome`.

```powershell
npx prisma migrate deploy
npx prisma migrate status
```

- Debe decir «Database schema is up to date!».
- Comprobación opcional, sin cambios: `npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` debe terminar con código 0.
- Al terminar: `Remove-Item Env:DATABASE_URL`.

**Qué hace:** `ALTER TABLE "CoachFreeMessages" ADD COLUMN "paid_left" INTEGER NOT NULL DEFAULT 0, ADD COLUMN "welcome_remaining" INTEGER NOT NULL DEFAULT 10;`. Las filas existentes reciben 10 de bienvenida (decisión (a) del dueño, 21-dic). No toca otras tablas. El código actual de main no lee esas columnas, así que aplicarla antes de fusionar no cambia nada visible.

**Marcha atrás** (solo si se revierte F2): `ALTER TABLE "CoachFreeMessages" DROP COLUMN "paid_left", DROP COLUMN "welcome_remaining";` y borrar la fila `20261222000002_coach_welcome` de `_prisma_migrations`.

**Configuración de Firebase para F2 (la hace el dueño):**
- `www.triarvon.com` (y el dominio de cualquier preview que se pruebe) en los dominios autorizados de Authentication. Si falta, el correo de verificación sale igual, pero sin el enlace de vuelta a Triarvon.
- Plantilla del correo de verificación en español: Authentication > Templates.

**Consultas útiles (F2):**

```sql
-- Bienvenida y mensajes pagados de un usuario
SELECT u.email, u.credits, f.welcome_remaining, f.paid_left
FROM "User" u LEFT JOIN "CoachFreeMessages" f ON f.user_id = u.id
WHERE u.email = '<correo>';

-- Reservas del asesor de las últimas 24 h y su devolución, si la hubo (cada refund apunta a su reserva con refund_of)
SELECT r.id AS reserva, r.operation, r.created_at, d.id AS devolucion
FROM "CreditUsage" r
LEFT JOIN "CreditUsage" d ON d.operation = 'refund' AND (d.metadata->>'refund_of')::int = r.id
WHERE r.operation IN ('analyze', 'generate') AND r.created_at > now() - interval '24 hours'
ORDER BY r.id DESC LIMIT 50;
```
