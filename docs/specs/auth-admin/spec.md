---
version: "1.7"
status: active
owner: engineering
last_changed: "2026-12-23"
---

# Spec: Auth & Admin

## Problem

Spartan Club necesita controlar el acceso a contenido y funcionalidades según el rol del usuario. Los administradores deben poder gestionar usuarios, roles y contenido desde un panel dedicado sin exponer esas capacidades a usuarios regulares.

## Goal

Proveer un sistema de autenticación basado en Firebase con roles en DB (user, editor, admin) que proteja rutas sensibles en el servidor y en el edge (middleware), y un panel de administración funcional.

## Scope

### In
- Login/Logout con Firebase Authentication (email + Google)
- 3 roles: `user`, `editor`, `admin`
- Protección de `/admin/**` y `/dashboard/**` en edge (middleware)
- Sincronización del usuario Firebase con la DB en cada login
- Panel admin: lista de usuarios, cambio de roles
- Panel admin: lista de compras/pagos
- Panel admin: gestión de blog posts
- Sesión via cookie `__session` (HttpOnly, Secure): session cookie de Firebase creada por el servidor con el Admin SDK, nunca el ID token crudo

### Out
- 2FA / MFA
- Recuperación de contraseña (delegado a Firebase)
- OAuth providers adicionales (por ahora solo Google + email)
- Permisos granulares por recurso (roles planos son suficientes)

## Roles y Permisos

| Capacidad | `user` | `editor` | `admin` |
|-----------|:------:|:--------:|:-------:|
| Ver blog público | ✅ | ✅ | ✅ |
| Comentar | ✅ | ✅ | ✅ |
| Acceder a herramientas IA | ✅ | ✅ | ✅ |
| Crear/editar posts | ❌ | ✅ | ✅ |
| Publicar posts | ❌ | ❌ | ✅ |
| Gestionar usuarios | ❌ | ❌ | ✅ |
| Ver compras | ❌ | ❌ | ✅ |
| Cambiar configuración | ❌ | ❌ | ✅ |

## Acceptance Criteria

- Un usuario no autenticado es redirigido a `/` con `?auth=required` al acceder a `/admin` o `/dashboard`. {@test: frontend/tests/users/signup-bonus.test.ts}
- Un usuario autenticado con `role: user` recibe `403` al llamar rutas de admin. {@test: frontend/tests/users/signup-bonus.test.ts}
- Un administrador puede ver la lista de usuarios paginada. {@test: frontend/tests/users/signup-bonus.test.ts}
- Un administrador puede cambiar el rol de cualquier usuario. {@test: frontend/tests/users/signup-bonus.test.ts}
- El cambio de rol es efectivo inmediatamente (no requiere logout/login del afectado en el servidor — el token se revalida en cada request). {@test: frontend/tests/users/signup-bonus.test.ts}
- Al hacer login, `POST /api/auth/sync` crea o actualiza el registro en DB. {@test: frontend/tests/users/signup-bonus.test.ts}
- Al hacer logout, la cookie `__session` es eliminada. {@test: frontend/tests/users/signup-bonus.test.ts}
- La clave del agente de publicación solo se acepta si `BLOG_AGENT_API_KEY` está definida y no es el valor que se publicó en el repositorio; se compara en tiempo constante. Sin variable, cualquier Bearer de agente recibe `401`. {@test: frontend/tests/auth/agent-key.test.ts}
- El rol de administrador sale solo de la BD. Si la consulta falla, se deniega el acceso (`401`), aunque el email del token contenga «admin». {@test: frontend/tests/auth/agent-key.test.ts}
- La clave del agente (`BLOG_AGENT_API_KEY`) solo abre las rutas del blog (`/api/admin/blog/**`, `verifyBlogAgent`) y recibe el rol `blog-agent`. Usuarios, cambio de rol, compras y ajustes (`verifyAdmin`) exigen ID token de Firebase y rol `admin` en la BD: con la clave del agente o con un usuario sin rol admin responden `401`/`403` y no cambian nada. {@test: frontend/tests/auth/admin-scope.test.ts}
- `POST /api/auth/session` guarda en `__session` una session cookie creada con el Admin SDK (`createSessionCookie`), nunca el ID token. Sin Admin SDK no crea sesión (`401`). {@test: frontend/tests/security/f1-backend.test.ts}
- `/admin/**` comprueba en el servidor (layout de `app/admin`) que la session cookie es válida y no revocada y que el usuario tiene rol `admin` en la BD; si no, redirige a `/?auth=required`. El middleware (Edge) solo comprueba que exista la cookie. {@test: frontend/tests/security/f1-backend.test.ts}
- El panel de blog solo envía el ID token de Firebase de la sesión; sin sesión pide iniciar sesión y no llama a la API. {@test: frontend/tests/auth/agent-key.test.ts} (comprobación sobre el código fuente del panel: no contiene la clave ni un respaldo cuando falta el token)
- `POST /api/admin/settings` solo acepta las claves de `AdminSettingsSchema` (`creditCostAnalysis`, `creditCostGeneration`, `appEnabled`, `maintenanceMode`) con su tipo; cualquier otra clave o tipo → `400` y no se guarda nada. {@test: frontend/tests/security/f1b-backend.test.ts}
- `PUT /api/users/profile` no cambia el email (es el de la cuenta de Firebase): un email distinto del actual → `400 EMAIL_CHANGE_NOT_ALLOWED` sin cambiar nada; el mismo email se ignora. Tampoco acepta `avatar_id`. {@test: frontend/tests/security/f1b-backend.test.ts}
- `prisma/seed.ts` (borra todos los `BlogPost`) se niega a ejecutarse en producción o en Vercel, y sin `SEED_CONFIRM_DELETE_BLOG_POSTS` igual al host de `DATABASE_URL`. {@test: frontend/tests/security/f1b-backend.test.ts}
- Las pruebas no leen `.env.local`: `DATABASE_URL` es una BD inexistente salvo que se defina `TEST_DATABASE_URL` (las pruebas que escriben en BD la exigen). `qa:security:deps` falla con vulnerabilidades high/critical de producción que no estén en `scripts/audit-exceptions.json` con motivo y fecha de revisión vigente. {@test: frontend/tests/security/f1b-backend.test.ts}
- Google Analytics solo se carga y envía datos si la persona pulsa «Aceptar» en el aviso de cookies (`localStorage.cookie_consent = "accepted"`). Con «Rechazar» (`"rejected"`) o sin elección no se pide gtag.js ni sale ninguna petición a Google. El valor antiguo `"true"` (el aviso solo tenía «Aceptar») cuenta como sin elección. Consent Mode v2: `analytics_storage` en denied hasta aceptar y las señales de publicidad siempre en denied. {@test: frontend/tests/privacy/consent.test.ts}
- Al guardar «Rechazar» (también después de haber aceptado, desde «Preferencias de cookies» en el pie), se borran las cookies `_ga` y `_ga_*` en el host y en cada dominio padre (p. ej. `.triarvon.com`), con path `/`, después de pasar `analytics_storage` a denied si gtag ya estaba cargado. Como gtag puede reescribir `_ga_<id>` al descargar la página, el script de arranque las vuelve a borrar en cada carga con «rejected». Las demás cookies no se tocan. {@test: frontend/tests/privacy/ga-cookies.test.ts}
- La CSP permite los dominios de GA4 sin funciones de publicidad de la guía de Google: `script-src` www.googletagmanager.com; `img-src` www.googletagmanager.com y `*.google-analytics.com`; `connect-src` los mismos más `*.google.com`. {@test: frontend/tests/privacy/consent.test.ts}
- El middleware solo se ejecuta en las rutas que protege (`/admin/:path*` y `/dashboard/:path*`): ni en el blog, la portada, las herramientas, las API ni los archivos estáticos. Sin la cookie `__session`, `/admin` y `/dashboard` siguen redirigiendo a `/?auth=required`; el rol lo comprueba el layout de `/admin` en el servidor. {@test: frontend/tests/perf/middleware-matcher.test.ts}
- La cabecera no pide `/api/users/profile` en cada carga de página: guarda nombre, alias y rol (nada más) en `sessionStorage` por uid durante 10 minutos, y los borra al cerrar sesión y al guardar el perfil. La cookie de sesión se sigue poniendo en cada carga. {@test: frontend/tests/perf/perfil-cabecera.test.ts}

## API Contracts

- `POST /api/auth/session` — crear/eliminar cookie de sesión — ver `docs/specs/api-contracts/auth-session.md`
- `POST /api/auth/sync` — sincronizar usuario Firebase ↔ DB — ver `docs/specs/api-contracts/auth-sync.md`
- `GET  /api/admin/users` — listar usuarios — ver `docs/specs/api-contracts/admin-users.md`
- `PUT  /api/admin/users/[id]/role` — cambiar rol — ver `docs/specs/api-contracts/admin-users.md`
- `GET  /api/admin/purchases` — ver compras — ver `docs/specs/api-contracts/admin-purchases.md`
- `GET/PUT /api/admin/settings` — configuración del sitio — ver `docs/specs/api-contracts/admin-settings.md`

## Implementation

| Spec requirement | Code location |
|-----------------|---------------|
| Cookie de sesión (crear/eliminar) | `frontend/src/app/api/auth/session/route.ts` |
| Sync Firebase → DB | `frontend/src/app/api/auth/sync/route.ts` |
| Edge protection (middleware) | `frontend/src/middleware.ts` |
| Presencia de cookie (edge) | `frontend/src/middleware.ts` |
| Rol admin en el servidor para `/admin/**` | `frontend/src/app/admin/layout.tsx`, `frontend/src/lib/server/adminSession.ts` |
| Session cookie (crear/verificar) | `frontend/src/lib/server/firebaseAdmin.ts:createSessionCookie()/verifySessionCookie()` |
| Token verification (server) | `frontend/src/lib/server/firebaseAdmin.ts:verifyIdToken()` |
| Admin SDK init | `frontend/src/lib/server/firebaseAdmin.ts:1–29` |
| Role check en server routes | `frontend/src/lib/server/auth.ts` (`verifyAdmin`: humano admin; `verifyBlogAgent`: clave del agente o admin, solo blog) |
| Lista usuarios (admin) | `frontend/src/app/api/admin/users/route.ts` |
| Cambio de rol | `frontend/src/app/api/admin/users/[id]/role/route.ts` |
| User model con role | `frontend/prisma/schema.prisma` |

## Constraints
- El middleware corre en Edge runtime — no puede usar `firebase-admin` (Node.js only).
- Los tokens no se almacenan en `localStorage` — solo en cookies HttpOnly para prevenir XSS.
- El campo `role` en DB es la fuente de verdad — no se usan custom claims de Firebase.

## Non-Functional Requirements
- Disponibilidad: Firebase Auth como proveedor externo altamente disponible.

## Test Scenarios

`frontend/tests/users/signup-bonus.test.ts`

### Scenario 1 — Unauthenticated redirect
- GET `/admin` sin cookie → redirect a `/?auth=required`

### Scenario 2 — User role blocked
- GET `/api/admin/users` con token de `role: user` → `403 forbidden`

### Scenario 3 — Admin role allowed
- GET `/api/admin/users` con token de `role: admin` → `200` con lista de usuarios

### Scenario 4 — Role change effective
- PUT `/api/admin/users/7/role` `{ role: "editor" }` → `200`
- GET `/api/admin/users/7` → role is now `editor`

### Scenario 5 — First login creates user
- POST `/api/auth/sync` con token de usuario nuevo → `200 { isNew: true }`
- Usuario aparece en DB con `role: user`, `credits: 0`

## Definition of Done

- [x] Login/Logout funcional con Firebase
- [x] Middleware protege `/admin` y `/dashboard`
- [x] Roles en DB con enforcement en rutas server
- [x] Panel admin: lista de usuarios y cambio de roles
- [x] API contracts documentados
- [ ] End-to-end tests login + role enforcement completos
- [x] Runbook — `docs/runbooks/auth-admin-runbook.md`
