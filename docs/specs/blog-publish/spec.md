---
version: "1.18"
status: active
owner: engineering
last_changed: "2026-12-23"
---

# Spec: Blog Publish

## Problem

Los posts del blog se crean en Markdown en `blog-posts/` y deben pasar por validaciones antes de ser publicados. Sin un proceso definido, posts con metadata inválida, slugs duplicados o imágenes rotas pueden llegar a producción y dañar el SEO o la experiencia del usuario.

## Goal

Definir un flujo de publicación de posts que garantice: metadata completa y válida, slug único, imágenes accesibles, y sincronización entre los archivos Markdown (fuente de verdad) y la DB.

## Scope

### In
- Validación de frontmatter (título, slug, fecha, categoría, cover image)
- Validación de unicidad de slug
- Verificación de URLs de imágenes accesibles
- Publicación via panel admin (`is_published: true`)
- Datos estáticos servidos en build time (ver ADR 003)
- Sitemap dinámico actualizado en cada build

### Out
- Programación de publicación (scheduling) — backlog
- Preview de posts antes de publicar — backlog
- Versionado de borradores
- Workflow de aprobación multi-usuario (editor → admin)

## Acceptance Criteria

- Un post con frontmatter incompleto (sin `title`, `slug`, `date` o `category`) falla la validación en CI y no llega a producción. {@test: frontend/tests/production-checklist.ts}
- Un post con slug duplicado falla la validación. {@test: frontend/tests/production-checklist.ts}
- Un post con `cover_image` que devuelve 4xx/5xx falla la validación de imágenes en CI. {@test: frontend/tests/production-checklist.ts}
- Un post marcado como `is_published: true` en el panel admin aparece en `GET /api/blog` y en el sitemap. {@test: frontend/tests/production-checklist.ts}
- Los datos estáticos del blog (`static-data.ts`) se regeneran en cada build. {@test: frontend/tests/production-checklist.ts}
- `qa:content:validate` y `qa:images:validate` pasan sin errores en main. {@test: frontend/tests/production-checklist.ts}
- La página de artículo no añade ningún bloque genérico de «Fuentes y Referencias» por categoría: las fuentes de cada artículo van dentro de su contenido y el resto del artículo no cambia. {@test: frontend/tests/blog/no-generic-sources.test.ts}
- Artículos en el código (23-dic-2026, por el corte de Supabase): lo público del blog (portada, `/blog`, categorías, artículo, autor, `GET /api/blog`, sitemap y `llms*.txt`) sale solo de la carpeta `frontend/src/content/blog/`, un archivo `<slug>.md` por artículo (opción A, 23-dic-2026: los 30 publicados del sitemap de producción, con su `updated_at` real; antes, un único `articulos.json`), sin ninguna consulta a la BD, también en `generateStaticParams`. El estado y la fecha salen del código: un artículo pausado o borrador no se publica; uno con fecha futura (`isLiveArticle`) queda fuera de `generateStaticParams`, listados, sitemap y `llms*.txt` y aparece solo al llegar su fecha, sin desplegar (`dynamicParams` y `revalidate = 21600` en artículo, categoría, `/blog`, portada, `/autor`, sitemap y llms: sin el cron, **retraso de hasta 6 h** desde la primera visita; con el cron diario, ver el criterio del cron. Se eligió 6 h y no 1 h por la CPU de Vercel: unos 50 min/mes de regeneraciones en el peor caso con 1 h frente a unos 8 con 6 h). `/autor/[slug]` es ISR con `generateStaticParams` sobre `AUTHORS`, no dinámica. Lo que solo está en la BD (creado o editado desde el panel o la API del agente) no se publica hasta que se elija cómo pasa al código. {@test: frontend/tests/blog/articulos-en-codigo.test.ts}
- Publicación por fecha, en hora de Bogotá (la regla se aplica en cada render; el cron solo adelanta la regeneración): una fecha de publicación o de modificación escrita sin zona horaria es hora de Bogotá (America/Bogota, UTC-5 todo el año): un artículo con solo la fecha `2027-01-11` sale a las **08:00** del 11-ene en Bogotá (13:00 UTC; aprobado por Andrés el 23-dic-2026, la hora de las otras marcas; antes, las 00:00): a las 12:59:59 UTC aún no está y a las 13:00 UTC sí; con hora y sin zona (`2027-01-11T06:30`), a esa hora de Bogotá; las fechas con zona se respetan; al cargar los artículos se pasan a ISO en UTC (sitemap, schema y orden). Un artículo «scheduled» con fecha pasada está en línea igual que uno «published» (listados, categoría, página, sitemap y `llms*.txt`) y cuenta como publicado en las métricas del panel; con fecha futura (sea «scheduled» o «published») no sale en ninguna parte; «paused» y «draft» nunca salen. {@test: frontend/tests/blog/publicacion-por-fecha.test.ts}
- Cron diario de publicación (24-dic-2026): con `revalidate` de 6 h una página solo se regenera cuando alguien la visita, y la primera visita aún recibe la copia vieja. `vercel.json` llama cada día a `GET /api/cron/publicar-programados` («5 13 * * *»: 13:05 UTC, 08:05 de Bogotá; en Vercel Hobby, en cualquier minuto entre 13:00 y 13:59 UTC; junto al cron diario `purge-asesor-images`). Exige `Authorization: Bearer <CRON_SECRET>` (sin la variable, 500; con otra, 401). Solo si algún artículo pasó a ser público en las últimas 26 h (margen para un día en que el cron falle, Vercel no reintenta) invalida la etiqueta `blog` y hace `revalidatePath` de su URL, su categoría, `/blog`, `/`, `/autor/<autor>`, y las rutas reales de sitemap y llms (`/seo/sitemap`, `/seo/llms`, `/seo/llms-full`, destino de los rewrites); `/api/blog` no hace falta (es dinámica y `no-store`). Si no hay ninguno, no revalida nada. Con eso, un artículo con solo la fecha está en listados, categoría, portada, sitemap y llms como tarde a las 09:00 de Bogotá; si el cron falla, sale igual en la regeneración siguiente. {@test: frontend/tests/blog/cron-publicacion.test.ts}
- 404 de un artículo que aún no ha salido: el 404 de una página ISR se guarda como cualquier copia (6 h; comprobado en un build local: `x-nextjs-cache: HIT`, `s-maxage=21600`). Si la URL de un artículo programado se visita antes de su hora, ese 404 se guarda solo 60 s (`shortenUpcomingNotFoundCache`: una entrada de `unstable_cache` con `revalidate: 60` baja el revalidate de esa respuesta). No puede ser `no-store`: una página ISR que pasa a dinámica al regenerarse da 500 en Next 15. El 404 de una URL que no existe se sigue guardando 6 h. {@test: frontend/tests/blog/cron-publicacion.test.ts}
- Formato de los artículos (opción A): un archivo `<slug>.md` por artículo en `frontend/src/content/blog/`, el slug es el nombre del archivo; cabecera entre dos líneas `---` con un campo por línea (`title`, `category_slug`, `status`, `published_at`, `excerpt`, `cover_image`, `author` obligatorios; `id`, `updated_at` y `keywords` opcionales) y debajo el texto en markdown, que se publica tal cual (Prettier no lo toca: `.prettierignore`). Partir `articulos.json` en 30 archivos no cambió ninguna página: el HTML de los 30 artículos, `/`, `/blog`, las 4 categorías, `/autor`, sitemap, `llms.txt`, `llms-full.txt` y `GET /api/blog` es idéntico al de antes (salvo los enlaces `/herramientas/couch_triarvono`, que ahora apuntan directo a `/herramientas/coach-triarvon`); los 18 artículos con la misma fecha (2025-12-14) conservan su orden. En Vercel los `.md` van en las funciones con `outputFileTracingIncludes`; si faltaran, el build o la regeneración fallan (se sigue sirviendo la copia anterior) en vez de publicar un blog vacío. Guía para quien redacta: `coordinacion/guia-articulos-socio.md`. {@test: frontend/tests/blog/articulos-en-codigo.test.ts}
- Validador en la CI (`npm run blog:validate`, y en `npm run test`): campos obligatorios y ninguno desconocido; categoría una de las 4; slug en minúsculas, números y guiones, único, cuya URL no sea una retirada o movida; fecha válida (solo la fecha, con hora en Bogotá, o con zona); estado `published` o `scheduled`; portada https de Cloudinary o la portada por defecto (`/og/triarvon-default.jpg`); toda imagen del texto con alt (el alt de la portada lo genera la web a partir del título); ningún enlace interno a una página que no existe, a una redirección o a un artículo que aún no ha salido y saldrá después. {@test: frontend/tests/blog/validar-articulos.test.ts}
- Un artículo con fecha futura escrito con solo la fecha no aparece en ninguna parte (su URL da 404, `generateStaticParams`, listado, categoría, relacionados, sitemap, `llms.txt`, `llms-full.txt` y `GET /api/blog`) hasta las 08:00 de Bogotá de ese día, y desde entonces aparece en todas sin desplegar. {@test: frontend/tests/blog/articulo-programado.test.ts}
- Las imágenes que pueden venir de fuera (portadas en la portada y en `/blog`, fotos subidas a los asesores, avatar del perfil, QR de `/links`) usan `SiteImage`: las de Cloudinary con su loader (`f_auto,q_auto,w_<ancho>`, los mismos anchos del srcset), las de otros dominios sin optimizar, y las locales con el optimizador de Next (pesan hasta 2 MB). Ninguna URL de Cloudinary pasa por `/_next/image`; el alt, las clases, `sizes` y el estilo no cambian. {@test: frontend/tests/perf/imagenes-cloudinary.test.ts}
- Pausar, poner en borrador o borrar un artículo del código desde la API guarda su estado en la BD (fila de `BlogPost` con el mismo slug y `source: "static"`) y el panel lo ve; lo público no cambia (sale del código). Crear un artículo solo en la BD tampoco lo publica. {@test: frontend/tests/blog/static-override.test.ts}
- Editar un artículo del código varias veces por la API (`PATCH /api/admin/blog/articles/static-N`, N = su id o por el id numérico de su fila) suma los cambios: cada PATCH parte de la fila de la BD si ya existe (no del código), `DELETE` por `static-N` lo pausa sin devolver el contenido al del código, `GET` por `static-N` devuelve su fila, el tiempo de lectura se recalcula cuando cambia el contenido, y la página pública sigue con el título y el texto del código. {@test: frontend/tests/blog/static-override.test.ts}
- Un artículo retirado (`ARTICLE_REDIRECTS` en `frontend/src/lib/blog/retired.ts`) redirige con 308 directo a su destino (sin cadena ni barra final) y no aparece en listados, sitemap ni `llms*.txt`. {@test: frontend/tests/blog/static-override.test.ts}
- Uniones del 22-dic-2026: los 6 orígenes (fuerza 40 guía, rutina de mañana en 5 pasos, rutina matutina hombres productivos, procrastinar en trabajo remoto, sistema Spartan, proyectar seguridad al hablar) redirigen con 308 a su destino en un solo salto, igual que las redirecciones antiguas que apuntaban a ellos; ninguna redirección del sitio lleva a otra; los orígenes no salen en listados, categoría, página, sitemap ni `llms*.txt`; y al pintar un artículo (página pública y `llms-full.txt`) los enlaces internos a una URL retirada o movida se reescriben a su destino final, sin cambiar la BD ni lo que devuelve la API del agente. {@test: frontend/tests/blog/uniones.test.ts}
- Un artículo creado sin portada usa `/og/triarvon-default.jpg` (existe en `public/`) y las filas con la portada vieja inexistente (`/images/blog/blog_default_cover.png`) se pintan con esa. El `lastmod` del sitemap es real: un artículo, la fecha más reciente entre su publicación y su `updated_at` (del código); una página fija, su fecha fija (último cambio de su código); la portada, `/blog`, cada categoría y el autor, la más reciente entre su fecha fija y la de sus artículos; una fila que solo está en la BD no cuenta; generar el sitemap otra vez sin cambios da el mismo XML. Con la BD caída en producción lo público sale igual (no la consulta) y la lista del panel da error (5xx), no datos a medias, sin guardarse en caché. {@test: frontend/tests/blog/portada-lastmod-5xx.test.ts}
- Las listas de URL retiradas (`lib/blog/retired.ts`: redirecciones, traslados y herramientas) no repiten ningún `from`, comparado sin barra final y decodificado. {@test: frontend/tests/blog/retired-unicos.test.ts}
- La marca es solo «Triarvon» (decisión del dueño, 22-dic-2026): ningún «Triarvon Club» (ni triarvon-club / triarvon_club / triarvonclub) en `frontend/src/` en metadatos, datos estructurados, textos visibles, correos ni prompts. Las únicas excepciones son identificadores o nombres fuera del código (nombres de archivo de `public/`, el id del servicio de /api/health, el nombre del paquete de caché, el dominio de Vercel y los nombres de plantillas de Brevo), listadas una a una en el test, y cada una tiene que seguir existiendo. {@test: frontend/tests/seo/marca-triarvon.test.ts}
- Modo degradado sin BD (Supabase corta el tráfico hasta el 18-ene-2027): las consultas tienen 5 s para conectar y, tras un fallo de conexión, fallan al instante durante 30 s (circuito); solo «la BD no responde» abre el circuito, no un error de la consulta (P2xxx salvo P2024). El blog sale del código, así que con la BD caída (en el build o en ejecución) la lista, las categorías, los artículos, el sitemap y llms salen iguales, sin 5xx ni modo degradado. Las API (coach, asesores, créditos, perfil, comentarios, newsletter) responden 503 con Retry-After y el mensaje «no disponible temporalmente», los webhooks de pago 503 para que el proveedor reintente, y la compra de créditos (`POST /api/credits/buy`) responde 503 antes de crear la preferencia de MercadoPago (ninguna llamada a MercadoPago); `/credits` muestra «compras pausadas temporalmente» y desactiva el botón de pago. {@test: frontend/tests/blog/modo-degradado.test.ts}
- Publicar (`POST /api/admin/blog/articles`) o cambiar el contenido (`PATCH /api/admin/blog/articles/[id]`) devuelve `internal_link_issues`: cada enlace interno del contenido que no lleva a una página existente (`not_found`) o que solo existe como redirección (`redirected`, con `redirectsTo`). Es un aviso: el artículo se guarda igual. Si la comprobación falla, `internal_link_check_failed: true`. {@test: frontend/tests/security/f1b-backend.test.ts}
- Lecturas de la BD del blog (egress): lo público (listados, artículo, `GET /api/blog`, sitemap y `llms*.txt`) no hace ninguna consulta, con o sin caché de Next; el panel y la API del agente (`GET /api/admin/blog/articles`, `GET /api/admin/blog`, `GET /api/admin/blog/articles/[id]`) devuelven la lista completa con contenido desde la misma caché con la etiqueta `blog` (N llamadas = 1 consulta hasta la siguiente escritura; las métricas salen de esa misma lista; sin autenticación, 401 antes de leer la caché), y el email del autor no sale en ninguna respuesta pública. {@test: frontend/tests/blog/egress.test.ts}
- Los textos fuente de los artículos están en `docs/content-sources/blog/`, no en `frontend/public` (no se sirven). En `public` solo quedan `robots.txt` y la clave de IndexNow. {@test: frontend/tests/security/f1b-backend.test.ts}

## Frontmatter Required Fields

```markdown
---
title: string (required)
slug: string (required, unique, kebab-case)
date: YYYY-MM-DD (required)
category: string (required, must match a category slug in DB)
cover_image: URL (required, must be accessible)
excerpt: string (optional but recommended for SEO)
author: string (optional, defaults to "Spartan Club")
---
```

## Publish Workflow

```
1. Author creates/edits .md file in blog-posts/
2. git commit + push → CI runs qa:content:validate + qa:images:validate
3. If validation passes → merge to main
4. Build regenerates static-data.ts from blog-posts/
5. Admin panel: set is_published = true for the post
6. Post appears in GET /api/blog and sitemap on next build/ISR cycle
```

## API Contracts

- `GET  /api/blog` — listar posts publicados — ver `docs/specs/api-contracts/blog.md`
- `GET  /api/blog/validate-slug` — verificar unicidad de slug — ver `docs/specs/api-contracts/blog.md`
- `POST /api/admin/blog` — crear post — ver `docs/specs/api-contracts/blog.md`
- `PUT  /api/admin/blog/[id]` — actualizar/publicar post — ver `docs/specs/api-contracts/blog.md`
- `POST /api/admin/blog/media` — subir imagen de portada — ver `docs/specs/api-contracts/blog-media.md`

## Implementation

| Spec requirement | Code location |
|-----------------|---------------|
| Validación de frontmatter | `scripts/validate-blog-content.js` |
| Validación de imágenes | `scripts/validate-image-urls.js` |
| Datos estáticos del blog | `frontend/src/lib/blog/static-data.ts` |
| Parser de Markdown | `frontend/src/lib/blog/utils.ts` |
| Sitemap dinámico | `frontend/src/app/seo/sitemap/route.ts` (servido en `/sitemap.xml` por rewrite; contenido en `frontend/src/lib/seo/sitemap.ts`) |
| Schema Markdown a JSON | `frontend/src/lib/blog/utils.ts` |
| Schema de blog (Prisma) | `frontend/prisma/schema.prisma` |
| Estado de los artículos estáticos en la BD | `frontend/src/lib/blog/service.ts` (`persistStaticOverride`) |
| Artículos retirados y redirecciones 308 | `frontend/src/lib/blog/retired.ts`, `frontend/next.config.ts` |
| Plantilla de artículo (sin bloque de fuentes genéricas) | `frontend/src/app/blog/[category]/[slug]/page.tsx` |
| Panel admin blog | `frontend/src/app/api/admin/blog/route.ts` |
| Edición de post | `frontend/src/app/api/admin/blog/[id]/route.ts` |

## Constraints
- La validación de URLs de imágenes corre en CI pero NO bloquea el dev server local.
- Los datos estáticos se generan en build — el sitio no necesita DB para servir el blog al público.
- El parser de Markdown usa `gray-matter` para extraer frontmatter.
- El sitemap referencia solo posts con `is_published: true`.

## Non-Functional Requirements
- SEO: sitemap actualizado y metadata válida en cada build.

## Test Scenarios

### Scenario 1 — Frontmatter incompleto falla CI
- Post sin campo `slug` → `scripts/validate-blog-content.js` devuelve exit 1.
- CI falla con mensaje indicando el campo faltante.

### Scenario 2 — Imagen rota falla CI
- Post con `cover_image: https://ejemplo.com/imagen-404.jpg` → `scripts/validate-image-urls.js` devuelve exit 1.

### Scenario 3 — Post válido pasa validación
- Post con todos los campos requeridos e imagen accesible → ambos scripts devuelven exit 0.

### Scenario 4 — Post publicado aparece en API
- `PUT /api/admin/blog/7` con `{ is_published: true }` → `GET /api/blog` incluye el post.

### Scenario 5 — Slug duplicado rechazado
- `GET /api/blog/validate-slug?slug=post-existente` → `{ available: false }`.
- El editor no puede guardar el post.

## Definition of Done

- [x] `qa:content:validate` pasa en CI — `scripts/validate-blog-content.js`
- [x] `qa:images:validate` pasa en CI — `scripts/validate-image-urls.js`
- [x] Datos estáticos generados en build — `frontend/src/lib/blog/static-data.ts`
- [x] Sitemap dinámico funcional — `frontend/src/app/seo/sitemap/route.ts`
- [x] ADR de migración estática — `docs/adr/003-blog-static-migration.md`
- [x] Contratos de API documentados — `docs/specs/api-contracts/blog.md`
- [ ] Scheduling de publicación (backlog)
- [ ] Preview antes de publicar (backlog)
