# API Contract — Cron

Implementation: `frontend/src/app/api/cron/`. Programación: `frontend/vercel.json` (`crons`).

---

## GET /api/cron/purge-asesor-images — Borrar fotos caducadas de los asesores (F3/A3)

```
Method:     GET
Path:       /api/cron/purge-asesor-images
Auth:       Authorization: Bearer <CRON_SECRET>   (lo añade Vercel Cron)
Schedule:   0 9 * * *  (diario, 09:00 UTC)
```

Borra de Cloudinary las fotos de `abstain/` con más de 24 h. Detalle en [asesor-estilo.md](asesor-estilo.md#retención-f3a3-fase-1).

| Status | Body |
|---|---|
| 200 | `{ "retentionHours": 24, "scanned": n, "deleted": n, "failed": 0 }` |
| 207 | Igual, con `failed > 0` |
| 200 | `{ "skipped": "CLOUDINARY_NOT_CONFIGURED" }` (sin `CLOUDINARY_URL`) |
| 401 | `{ "error": "UNAUTHORIZED" }` (cabecera ausente o secreto incorrecto; comparación en tiempo constante) |
| 500 | `{ "error": "CRON_SECRET_NOT_CONFIGURED" }` (sin `CRON_SECRET`: no hace nada) |

Variable nueva: `CRON_SECRET` (server, critical). La crea el dueño en Vercel antes de fusionar.

Test: `frontend/tests/privacy/a3-photos.test.ts`.
