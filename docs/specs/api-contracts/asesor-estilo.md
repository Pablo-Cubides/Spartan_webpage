# API Contract — Asesor de Estilo

Implementation: `frontend/src/app/api/asesor-estilo/`

---

## POST /api/asesor-estilo/upload — Upload image

```
Method:     POST
Path:       /api/asesor-estilo/upload
Auth:       Bearer <Firebase ID Token>
Body:       multipart/form-data
Rate:       Per-user, enforced by credit system
```

### Request

```
Content-Type: multipart/form-data
Authorization: Bearer <id_token>

file: <binary image> (JPEG | PNG | WEBP, max 10 MB)
```

### Response — Success

```
Status: 200
```
```json
{
  "url": "https://res.cloudinary.com/...",
  "publicId": "asesor/abc123",
  "width": 1024,
  "height": 768
}
```

### Response — Errors

| Status | `error` code | Condition |
|--------|-------------|-----------|
| 400 | `missing_file` | No file in request |
| 401 | `unauthorized` | Token missing or invalid |
| 413 | `file_too_large` | File exceeds 10 MB |
| 422 | `invalid_file_type` | Not JPEG, PNG, or WEBP |
| 422 | `moderation_rejected` | Content policy violation |
| 500 | `upload_error` | Cloudinary or storage failure |

---

## POST /api/asesor-estilo/analyze — Analyze outfit

```
Method:     POST
Path:       /api/asesor-estilo/analyze
Auth:       Bearer <Firebase ID Token>
Idempotent: no (consumes credits)
```

### Request

```json
{
  "imageUrl": "https://res.cloudinary.com/...",
  "context": "optional user context string"
}
```

### Response — Success

```
Status: 200
```
```json
{
  "analysis": "string (Gemini Vision response)",
  "creditsUsed": 2,
  "creditsRemaining": 48,
  "analysisId": "uuid"
}
```

### Response — Errors

| Status | `error` code | Condition |
|--------|-------------|-----------|
| 400 | `missing_image_url` | `imageUrl` absent |
| 401 | `unauthorized` | Token missing or invalid |
| 402 | `INSUFFICIENT_CREDITS` | Not enough credits |
| 422 | `moderation_rejected` | Image rejected by safety filter |
| 502 | `ai_error` | Gemini API failure |
| 500 | `internal_error` | Unexpected failure |

---

## POST /api/asesor-estilo/analyze-clothing — Clothing-specific analysis

```
Method: POST
Path:   /api/asesor-estilo/analyze-clothing
Auth:   Bearer <Firebase ID Token>
```

Same request/response shape as `/analyze` but uses a clothing-specific prompt.

---

## POST /api/asesor-estilo/iterate — Follow-up on analysis

```
Method:     POST
Path:       /api/asesor-estilo/iterate
Schema:     IterateImageSchema
Auth:       Bearer <Firebase ID Token>
Idempotent: no (consumes credits)
```

### Request

```json
{
  "analysisId": "uuid",
  "message": "string (follow-up question or instruction)"
}
```

### Response — Success

```json
{
  "response": "string (AI response to follow-up)",
  "creditsUsed": 1,
  "creditsRemaining": 47
}
```
### Response — Errors (extracto)

| Status | `error` code | Condition |
|--------|-------------|-----------|
| 403 | `EMAIL_NOT_VERIFIED` | Signed in with an unverified email (same rule as `analyze`, F1/S4) |
| 402 | `INSUFFICIENT_CREDITS` | Not enough credits |

---

## Data Contract

| Field | Description |
|-------|-------------|
| `imageUrl` | Cloudinary CDN URL (permanent, served via HTTPS) |
| `analysisId` | UUID linking upload → analysis → iterate sessions |
| `creditsUsed` | Credits deducted for this request (configurable per operation) |

## Responsibilities

| Responsibility | Owner |
|---|---|
| Auth | `lib/server/firebaseAdmin.ts:verifyIdToken()` |
| Image validation | `lib/asesor-estilo/validation/image.ts` |
| Moderation | `lib/asesor-estilo/moderation.ts` |
| Storage (Cloudinary) | `lib/storage.ts` |
| AI analysis | `lib/asesor-estilo/ai/gemini.ts` |
| Credit gate | `lib/asesor-estilo/credits.ts` |

---

## F2 — Cobro por uso (vigente; prevalece sobre lo anterior)

Diseño: `pagos-f2-diseno.md` (Pagos, P2, D14, D18, D19, P4). Aplica a `analyze`, `analyze-clothing` e `iterate`.

**Orden en el servidor:** sesión → validación de la imagen → email verificado → caché → **reserva** → IA → resultado.

- Sin sesión válida: **401 `UNAUTHENTICATED`**, antes de validar, mirar la caché o llamar a la IA.
- Sin email verificado: **403 `EMAIL_NOT_VERIFIED`** (el cliente muestra el aviso de verificación con «Reenviar correo» y «Ya lo verifiqué»).
- **Caché por usuario (D14):** la clave incluye el `uid`. Un acierto del mismo usuario es gratis (`cached: true`); otro usuario con la misma foto paga.
- **Reserva (P2):** el crédito se descuenta de forma atómica (`credits >= coste`) y se crea la fila de `CreditUsage` (`operation` = `analyze` o `generate`) ANTES de llamar a la IA. Con peticiones simultáneas solo pasan las que cubre el saldo; las demás reciben **402 `INSUFFICIENT_CREDITS`**.
- **Devolución:** si no se entrega resultado (error de la IA, 503/502 del editor, excepción), se devuelve el crédito: `credits += coste` y fila `CreditUsage` con `operation: "refund"`, `amount` negativo y `metadata.refund_of = <id de la reserva>`. Una reserva se devuelve como mucho una vez.

**IA no disponible (D18):** `analyze` y `analyze-clothing` ya no entregan un texto fijo ni el resultado de la API de Vision como si fueran un análisis.

```
Status: 503
```
```json
{
  "error": "ANALYSIS_UNAVAILABLE",
  "message": "No hemos podido analizar tu foto ahora mismo. No se te ha cobrado ningún crédito. Inténtalo de nuevo en unos minutos.",
  "retryable": true
}
```

**Edición de imagen (`iterate`, P4):**
- Como mucho **2 llamadas de generación de pago por petición**, entre todos los modelos y proveedores. La segunda solo tras un fallo transitorio (429, 5xx, timeout o red). Un 4xx, un 200 sin imagen o un bloqueo paran en seco.
- Editor no disponible: **503 `IMAGE_SERVICE_UNAVAILABLE`** con `retryable: true` si el último fallo fue transitorio, `false` si no. Sin cobro.
- `GENERATION_FAILED` (503) lleva `retryable: false`.
- El cliente reintenta **como máximo una vez**, y solo con 503 y `retryable: true`. Los errores de red no se reintentan.

Pruebas: `tests/payments/usage-certification.test.ts` (job de certificación, Postgres real) y `tests/asesor-estilo/image-retries.test.ts`.
