import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

/**
 * La página de artículo no inyecta un bloque de «Fuentes y Referencias» genérico por categoría
 * (docs/specs/blog-publish/spec.md). Las fuentes reales van dentro del contenido de cada artículo.
 *
 * Es una comprobación sobre el código de la plantilla: la página es un Server Component asíncrono
 * que solo se renderiza dentro de Next. El HTML real se comprobó con un build local (ver la PR).
 */
export function runNoGenericSourcesTest() {
  const pagePath = path.join('src', 'app', 'blog', '[category]', '[slug]', 'page.tsx')
  const page = fs.readFileSync(pagePath, 'utf8')

  assert.doesNotMatch(page, /Fuentes y Referencias/i, 'La plantilla no contiene el bloque «Fuentes y Referencias»')
  assert.doesNotMatch(page, /Referencias\s+Académicas/i, 'Ni su título partido en dos líneas')
  for (const genericSource of [
    'pubmed.ncbi.nlm.nih.gov/"',
    'mitsloan.mit.edu/"',
    'PMC6751071',
    'es.wikipedia.org/wiki/',
  ]) {
    assert.ok(!page.includes(genericSource), `La plantilla no enlaza la fuente genérica ${genericSource}`)
  }
  console.log('Blog article template has no generic sources block')
}

runNoGenericSourcesTest()
