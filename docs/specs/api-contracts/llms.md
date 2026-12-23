# API Contract — llms.txt

---

## GET /llms.txt — Mapa del sitio para modelos de lenguaje

```
Method:     GET
Path:       /llms.txt
Auth:       None (public)
Rate:       none (cached, revalidate 21600 s; invalidated on publish/edit/pause/delete)
Idempotent: yes
```

Implementation: `frontend/src/app/seo/llms/route.ts`, servido en `/llms.txt` por un rewrite de `frontend/next.config.ts` (contenido en `frontend/src/lib/seo/llms.ts`)

Lista las herramientas, las cuatro categorias del blog y cada articulo publicado (titulo, enlace y resumen corto), generado
desde `getPublicBlogArticles()`. Reemplaza al archivo fijo `public/llms.txt`, que listaba solo 4 de 56 articulos.

### Response — Success

```
Status: 200
Content-Type: text/plain; charset=utf-8
Cache-Control: public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400
```

---

## GET /llms-full.txt — Version extendida

```
Method:     GET
Path:       /llms-full.txt
Auth:       None (public)
Rate:       none (cached, revalidate 21600 s; invalidated on publish/edit/pause/delete)
Idempotent: yes
```

Implementation: `frontend/src/app/seo/llms-full/route.ts`, servido en `/llms-full.txt` por un rewrite de `frontend/next.config.ts`

El mismo indice que `/llms.txt` (con resumenes de hasta 400 caracteres) y, despues, la seccion «Artículos completos»:
por cada articulo publicado, titulo, URL canonica, fecha de publicacion, categoria y el cuerpo completo en markdown, sin
HTML (etiquetas y comentarios retirados; encabezados bajados tres niveles). Limites: 60 000 caracteres por cuerpo y
2 MiB en total; si se supera, se omiten los articulos que no caben y se indica cuantos (siguen enlazados en el indice).

### Response — Success

```
Status: 200
Content-Type: text/plain; charset=utf-8
Cache-Control: public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400
```

---

## Invalidacion

`/sitemap.xml`, `/llms.txt` y `/llms-full.txt` son rewrites (`beforeFiles`) a `/seo/sitemap`, `/seo/llms` y
`/seo/llms-full` (route handlers `force-static`, `revalidate = 21600`). Al publicar, editar, pausar o borrar un articulo
(`/api/admin/blog/articles`, `/api/admin/blog/articles/[id]`, `/api/admin/blog`, `/api/admin/blog/[id]`) se llama a
`revalidateBlogSurfaces` (`frontend/src/lib/seo/revalidate.ts`), que hace `revalidatePath` sobre esos DESTINOS, sobre
`/blog` y sobre la categoria y la pagina del articulo (la ubicacion anterior y la nueva).
