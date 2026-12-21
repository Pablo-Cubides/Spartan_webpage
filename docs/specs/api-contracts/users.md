# API Contract — Users Profile & Avatar

Implementation: `frontend/src/app/api/users/profile/route.ts`, `frontend/src/app/api/users/avatar/confirm/route.ts`, `frontend/src/app/api/avatar/`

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

## PATCH /api/users/profile — Update own profile

```
Method: PATCH
Path:   /api/users/profile
Auth:   Bearer <Firebase ID Token>
```

### Request

```json
{
  "name": "string (optional)",
  "avatar_id": "string URL (optional)"
}
```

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

## POST /api/users/avatar/confirm — Confirm avatar after S3 upload

```
Method: POST
Path:   /api/users/avatar/confirm
Auth:   Bearer <Firebase ID Token>
```

### Request

```json
{ "key": "avatars/user_7_abc123.jpg", "publicUrl": "https://..." }
```

### Response — Success

```json
{ "ok": true, "avatar_id": "https://..." }
```

Updates `User.avatar_id` in DB after the client confirms the S3 upload completed.

---

## Responsibilities

| Responsibility | Owner |
|---|---|
| Auth | `lib/server/firebaseAdmin.ts:verifyIdToken()` |
| Cloudinary fallback | `lib/storage.ts` |
| Profile update | `prisma.user.update()` in route handler |
