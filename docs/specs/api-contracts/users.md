# API Contract — Users Profile & Avatar

Implementation: `frontend/src/app/api/users/profile/route.ts`, `frontend/src/app/api/avatar/`

---

## GET /api/users/profile — Get own profile

```
Method: GET
Path:   /api/users/profile
Auth:   Bearer <Firebase ID Token>
```

### Response — Success

```
Status: 200
```
```json
{
  "id": 7,
  "uid": "firebase_uid",
  "name": "string",
  "email": "string",
  "avatar_id": "https://... | /path",
  "role": "user | editor | admin",
  "credits": 50,
  "is_active": true,
  "created_at": "ISO8601"
}
```

---

## PUT /api/users/profile — Update own profile

```
Method: PUT
Path:   /api/users/profile
Auth:   Bearer <Firebase ID Token>
```

### Request

```json
{
  "name": "string (optional)",
  "alias": "string (optional)"
}
```

- Solo se guardan `name` y `alias` (F1/S9). `avatar_id` ya no se acepta aquí.
- `email` no se puede cambiar: si llega distinto del guardado → `400 VALIDATION_ERROR` (`EMAIL_CHANGE_NOT_ALLOWED`); si es el mismo, se ignora. El email es el de la cuenta de Firebase.

### Response — Success

```
Status: 200
```
```json
{ "ok": true }
```

### Response — Errors

| Status | `error` code | Condition |
|--------|-------------|-----------|
| 400 | `missing_fields` | No updatable field provided |
| 401 | `unauthorized` | Token missing or invalid |
| 500 | `internal_error` | DB failure |

---

## POST /api/avatar/presign — RETIRADA (F1/S2, 2026-12-21)

Firmaba subidas a R2 sin autenticación, con cualquier nombre y tipo. Su único cliente (`AvatarSelector`) no estaba montado en ninguna página, así que se retiró junto con él. Hoy responde 404. Si vuelve a hacer falta: token obligatorio, clave `avatars/<uid>/<uuid>`, solo imagen y tamaño máximo en la firma.

---

## POST /api/avatar/upload — Direct upload (fallback)

```
Method:      POST
Path:        /api/avatar/upload
Auth:        Bearer <Firebase ID Token>
Body:        multipart/form-data, field: file
Max size:    5 MB
```

### Response — Success

```json
{ "url": "https://..." }
```

---

## POST /api/users/avatar/confirm — RETIRADA (F1 parte B, 2026-12-21)

Guardaba como avatar cualquier `object_key` recibido. Su único cliente era `AvatarSelector`, retirado en S2 junto con la firma de subidas; hoy responde 404.

---

## Responsibilities

| Responsibility | Owner |
|---|---|
| Auth | `lib/server/firebaseAdmin.ts:verifyIdToken()` |
| Cloudinary fallback | `lib/storage.ts` |
| Profile update | `prisma.user.update()` in route handler |
