# API Contract — Auth Session

```
Method:     POST
Path:       /api/auth/session
Schema:     `none` (validated manually)
Auth:       Firebase ID Token (body) → sets __session cookie
Idempotent: yes
```

Implementation: `frontend/src/app/api/auth/session/route.ts`

---

## POST — Create session cookie

### Request

```
Content-Type: application/json
```

```json
{ "idToken": "<firebase_id_token>" }
```

### Response — Success

```
Status: 200
Set-Cookie: __session=<session_cookie>; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=43200
```

```json
{ "ok": true }
```

### Response — Errors

| Status | `error` code | Condition |
|--------|-------------|-----------|
| 400 | `missing_token` | `idToken` field absent |
| 401 | `invalid_token` | Firebase token invalid or expired, or Firebase Admin SDK not configured (no session cookie can be issued) |
| 500 | `internal_error` | Unexpected exception |

---

## DELETE — Clear session cookie

```
Method: DELETE
Path:   /api/auth/session
Auth:   None
```

### Response — Success

```
Status: 200
Set-Cookie: __session=; Max-Age=0; Path=/
```

```json
{ "ok": true }
```

---

## Middleware protection

Routes `/admin/**` and `/dashboard/**` require a `__session` cookie (presence check in `middleware.ts`, Edge runtime).
`/admin/**` is then checked on the server by `app/admin/layout.tsx`: `verifySessionCookie(cookie, checkRevoked)` with the
Admin SDK and role `admin` in the DB, otherwise redirect to `/?auth=required` (F1/S7).
API routes use `verifyIdToken()` from `lib/server/firebaseAdmin.ts` (Bearer ID token, Admin SDK preferred).

## Responsibilities

| Responsibility | Owner |
|---|---|
| Cookie presence (edge) | `middleware.ts` |
| Session cookie + admin role (server, `/admin/**`) | `app/admin/layout.tsx`, `lib/server/adminSession.ts` |
| Token validation (server) | `lib/server/firebaseAdmin.ts` (Admin SDK + REST fallback) |
| Cookie lifecycle | `api/auth/session/route.ts` |
