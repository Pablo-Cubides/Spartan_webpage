import assert from 'node:assert/strict'
import path from 'node:path'

/**
 * Validador de los artículos del código (lib/blog/validar-articulos.ts), el que corre en la CI. Primero, los archivos
 * reales de src/content/blog/ pasan sin un solo error; después, un archivo correcto pasa y cada regla rechaza su caso.
 */
const GOOD = `---
title: Un artículo de prueba
category_slug: mentalidad-y-disciplina
status: scheduled
published_at: 2027-01-11
excerpt: Extracto del artículo de prueba.
cover_image: https://res.cloudinary.com/lv3hwy1f/image/upload/v1/articulos/triarvon/prueba.jpg
keywords: prueba, otra prueba
author: Andrés Guerrero
---
## Título

Texto con [un artículo](/blog/mentalidad-y-disciplina/disciplina-mental-como-espartano), [el coach](/herramientas/coach-triarvon?coach=mentalidad), [la categoría](https://www.triarvon.com/blog/estilo-y-presencia) y ![Un hombre leyendo](https://res.cloudinary.com/lv3hwy1f/image/upload/v1/x.jpg).
`

async function run() {
  process.env.DATABASE_URL = 'postgresql://nadie:nada@127.0.0.1:1/sin_bd'
  const { validateArticles } = await import('../../src/lib/blog/validar-articulos')
  const { readArticleFiles } = await import('../../src/lib/blog/static-data')

  // 1. Los artículos reales
  const real = readArticleFiles()
  const realErrors = validateArticles(real)
  assert.deepEqual(realErrors, [], `Los ${real.length} artículos de src/content/blog/ pasan el validador:\n${realErrors.map((e) => `${e.file}: ${e.message}`).join('\n')}`)

  // 2. Un archivo correcto (y con finales de línea de Windows) pasa
  const check = (raw: string, file = 'un-articulo-de-prueba.md', extra: Array<{ file: string; raw: string }> = []) =>
    validateArticles([...real, ...extra, { file, raw }]).filter((e) => e.file === file).map((e) => e.message)
  assert.deepEqual(check(GOOD), [], 'Un artículo correcto pasa')
  assert.deepEqual(check(GOOD.replace(/\n/g, '\r\n')), [], 'También con finales de línea de Windows')
  assert.deepEqual(check(GOOD.replace('published_at: 2027-01-11', 'published_at: 2027-01-11T06:30')), [], 'Fecha y hora sin zona (Bogotá)')
  assert.deepEqual(check(GOOD.replace('published_at: 2027-01-11', 'published_at: 2027-01-11T13:00:00.000Z')), [], 'Fecha con zona')
  assert.deepEqual(check(GOOD.replace(/cover_image: .*/, 'cover_image: /og/triarvon-default.jpg')), [], 'La portada por defecto')

  // 3. Cada regla rechaza su caso
  const rejects = (label: string, raw: string, pattern: RegExp, file?: string, extra?: Array<{ file: string; raw: string }>) => {
    const messages = check(raw, file, extra)
    assert.ok(messages.some((m) => pattern.test(m)), `${label}: se rechaza (${pattern}); mensajes: ${JSON.stringify(messages)}`)
  }
  rejects('Sin cabecera', GOOD.replace(/^---\n/, ''), /empezar con una línea «---»/)
  rejects('Cabecera sin cerrar', GOOD.replace('\n---\n## Título', '\n## Título'), /Falta la línea «---»/)
  for (const field of ['title', 'category_slug', 'status', 'published_at', 'excerpt', 'cover_image', 'author']) {
    rejects(`Sin ${field}`, GOOD.replace(new RegExp(`^${field}: .*\\n`, 'm'), ''), new RegExp(`Falta el campo obligatorio «${field}»`))
  }
  rejects('Campo vacío', GOOD.replace(/^title: .*$/m, 'title:'), /Falta el campo obligatorio «title»/)
  rejects('Campo desconocido', GOOD.replace('author:', 'autor: x\nauthor:'), /Campo desconocido «autor»/)
  rejects('Campo repetido', GOOD.replace('author:', 'title: otro\nauthor:'), /«title» está repetido/)
  rejects('Línea que no es campo: valor', GOOD.replace('author:', 'esto no vale\nauthor:'), /tiene que ser «campo: valor»/)
  rejects('Categoría inválida', GOOD.replace('category_slug: mentalidad-y-disciplina', 'category_slug: mentalidad'), /Categoría «mentalidad» no válida/)
  rejects('Estado draft', GOOD.replace('status: scheduled', 'status: draft'), /Estado «draft» no válido/)
  rejects('Estado paused', GOOD.replace('status: scheduled', 'status: paused'), /Estado «paused» no válido/)
  rejects('Fecha en otro formato', GOOD.replace('published_at: 2027-01-11', 'published_at: 11/01/2027'), /no es una fecha válida/)
  rejects('Fecha imposible', GOOD.replace('published_at: 2027-01-11', 'published_at: 2027-02-30'), /no es una fecha válida/)
  rejects('Modificación mal escrita', GOOD.replace('author:', 'updated_at: mañana\nauthor:'), /«updated_at: mañana» no es una fecha válida/)
  rejects('Portada http', GOOD.replace('https://res.cloudinary.com', 'http://res.cloudinary.com'), /La portada tiene que ser/)
  rejects('Portada de otro sitio', GOOD.replace(/cover_image: .*/, 'cover_image: https://example.com/a.jpg'), /La portada tiene que ser/)
  rejects('Portada local que no es la de por defecto', GOOD.replace(/cover_image: .*/, 'cover_image: /images/a.jpg'), /La portada tiene que ser/)
  rejects('Imagen sin alt', GOOD.replace('![Un hombre leyendo]', '![ ]'), /Imagen sin texto alternativo/)
  rejects('Sin texto', GOOD.replace(/---\n## Título[\s\S]*$/, '---\n'), /no tiene texto/)
  assert.deepEqual(check(GOOD.replace(/^keywords: .*\n/m, '')), [], 'Sin palabras clave: vale (son opcionales)')
  rejects('Palabras clave vacías', GOOD.replace('keywords: prueba, otra prueba', 'keywords: , ,'), /separa las palabras clave/)
  rejects('id no numérico', GOOD.replace('title:', 'id: abc\ntitle:'), /«id» tiene que ser un número/)
  rejects('id repetido', GOOD.replace('title:', 'id: 169\ntitle:'), /«id» repetido/)
  rejects('Slug con mayúsculas', GOOD, /solo minúsculas/, 'Mi-Articulo.md')
  rejects('Slug con tilde', GOOD, /solo minúsculas/, 'guía-de-estilo.md')
  rejects('No es .md', GOOD, /Solo puede haber archivos \.md/, 'notas.txt')
  rejects('Slug repetido', GOOD, /slug está repetido/, 'disciplina-mental-como-espartano.md')
  rejects('Slug de una URL retirada', GOOD, /choca con una URL retirada/, 'como-ser-mas-disciplinado-en-la-vida.md')
  assert.ok(!check(GOOD.replace('category_slug: mentalidad-y-disciplina', 'category_slug: estilo-y-presencia'), 'como-ser-mas-disciplinado-en-la-vida.md').some((m) => /choca/.test(m)), 'El mismo slug en otra categoría, cuya URL no redirige: vale')
  rejects('Enlace a 404', GOOD.replace('/blog/estilo-y-presencia)', '/blog/no-existe)'), /\/blog\/no-existe, que no existe/)
  rejects('Enlace a un artículo que no existe', GOOD.replace('disciplina-mental-como-espartano)', 'no-existe-este)'), /que no existe \(daría 404\)/)
  rejects('Enlace por href', GOOD.replace('Texto con', 'Texto <a href="/precios">precios</a> con'), /\/precios, que no existe/)
  rejects('Enlace que redirige (308)', GOOD.replace('/herramientas/coach-triarvon?coach=mentalidad', '/herramientas/couch_triarvono'), /redirige: enlaza directo a \/herramientas\/coach-triarvon/)
  rejects('Enlace a un artículo retirado', GOOD.replace('disciplina-mental-como-espartano)', 'como-ser-mas-disciplinado-en-la-vida)'), /redirige: enlaza directo a/)
  rejects('Enlace a /autor (sin página)', GOOD.replace('/blog/estilo-y-presencia)', '/autor)'), /\/autor, que no existe/)
  // Enlace a otro artículo programado: vale si sale antes o a la vez, no si sale después
  const later = { file: 'sale-despues.md', raw: GOOD.replace('published_at: 2027-01-11', 'published_at: 2027-02-01') }
  const linking = GOOD.replace('/blog/estilo-y-presencia)', '/blog/mentalidad-y-disciplina/sale-despues)')
  rejects('Enlace a un artículo que sale después', linking, /sale después que este artículo/, undefined, [later])
  assert.deepEqual(check(linking.replace('published_at: 2027-01-11', 'published_at: 2027-02-02'), undefined, [later]), [], 'Enlace a uno que ya salió: vale')

  // Sin archivos, la carga falla (el build o la regeneración fallan y se sirve la copia anterior) en vez de un blog vacío
  const { mkdtempSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const empty = mkdtempSync(path.join(tmpdir(), 'blog-vacio-'))
  try {
    assert.throws(() => readArticleFiles(empty), /No hay artículos/, 'Carpeta sin .md: lanza')
  } finally {
    rmSync(empty, { recursive: true, force: true })
  }

  console.log(`Article validator: ${real.length} real articles pass; one good file passes and every rule rejects its case`)
}

run().then(
  () => process.exit(0),
  (error) => {
    console.error(error)
    process.exit(1)
  },
)
