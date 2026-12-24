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

---

## GET /api/cron/publicar-programados — Regenerar las páginas de un artículo recién publicado (blog-publish 1.18)

```
Method:     GET
Path:       /api/cron/publicar-programados
Auth:       Authorization: Bearer <CRON_SECRET>   (lo añade Vercel Cron)
Schedule:   5 13 * * *  (diario, 13:05 UTC = 08:05 de Bogotá; en Vercel Hobby, en cualquier minuto de 13:00 a 13:59 UTC)
```

Si algún artículo del código pasó a ser público en las últimas 26 h, invalida la etiqueta `blog` y hace `revalidatePath` de su URL, su categoría, `/blog`, `/`, `/autor/<autor>`, `/seo/sitemap`, `/seo/llms` y `/seo/llms-full`. Si no hay ninguno, no hace nada. Detalle en [blog-publish](../blog-publish/spec.md).

| Status | Body |
|---|---|
| 200 | `{ "published": ["/blog/<categoría>/<slug>"], "revalidated": ["/", "/blog", ...] }` |
| 200 | `{ "published": [], "revalidated": [] }` (ningún artículo nuevo: no revalida nada) |
| 401 | `{ "error": "UNAUTHORIZED" }` (cabecera ausente o secreto incorrecto; comparación en tiempo constante) |
| 500 | `{ "error": "CRON_SECRET_NOT_CONFIGURED" }` (sin `CRON_SECRET`: no hace nada) |

Usa la misma `CRON_SECRET` que `purge-asesor-images`.

Test: `frontend/tests/blog/cron-publicacion.test.ts`.
