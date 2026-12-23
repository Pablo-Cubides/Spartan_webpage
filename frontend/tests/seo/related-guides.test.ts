import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

/**
 * «Guías relacionadas» de las 3 herramientas (docs/specs/ia-tools/spec.md). Se ejecuta el componente real con la lista
 * pública real del servicio, que sale del código (src/content/blog/articulos.json); la BD es un objeto que falla si
 * alguien la consulta. Proceso aparte (run-all) porque fija global.__prisma.
 */

const EXPECTED = {
  'asesor-forma-cara': [
    '/blog/estilo-y-presencia/barba-segun-forma-de-rostro',
    '/blog/estilo-y-presencia/color-cabello-hombre-segun-tono-piel',
  ],
  'asesor-estilo': [
    '/blog/estilo-y-presencia/ropa-oficina-hombre-casual-elegante',
    '/blog/estilo-y-presencia/guia-moda-masculina-colombia-estilo-elegancia-clima',
    '/blog/estilo-y-presencia/color-cabello-hombre-segun-tono-piel',
  ],
  'coach-triarvon': [
    '/blog/entrenamiento-y-energia-fisica/rutina-corta-ejercicios-hombres-sin-tiempo',
    '/blog/mentalidad-y-disciplina/como-mejorar-la-postura-hombre',
  ],
} as const

const LAYOUTS = {
  'asesor-forma-cara': 'src/app/herramientas/asesor-forma-cara/layout.tsx',
  'asesor-estilo': 'src/app/herramientas/asesor-estilo/layout.tsx',
  'coach-triarvon': 'src/app/herramientas/couch_triarvono/layout.tsx',
} as const

async function run() {
  process.env.DATABASE_URL = 'postgresql://memory:memory@127.0.0.1:1/related_guides_test'
  delete process.env.VERCEL
  let dbCalls = 0
  ;(globalThis as { __prisma?: unknown }).__prisma = {
    blogPost: {
      async findMany() {
        dbCalls++
        throw new Error('BD caída (simulada)')
      },
      async findUnique() {
        dbCalls++
        throw new Error('BD caída (simulada)')
      },
    },
  }
  const { posts } = await import('../../src/lib/blog/static-data')
  const codePost = (slug: string) => posts.find((p) => p.slug === slug)!

  // tsx compila el JSX en modo clásico (React.createElement): React tiene que existir como global
  ;(globalThis as { React?: unknown }).React = (await import('react')).default
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { default: RelatedGuides } = await import('../../src/components/seo/RelatedGuides')
  const { TOOL_GUIDES } = await import('../../src/lib/blog/related-guides')
  const render = async (tool: keyof typeof EXPECTED) => {
    const element = await RelatedGuides({ tool })
    return element ? renderToStaticMarkup(element) : ''
  }
  const hrefs = (html: string) => [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1])

  // 1. Cada herramienta enlaza a sus 2-3 artículos, en el orden pedido, con su título
  for (const tool of Object.keys(EXPECTED) as Array<keyof typeof EXPECTED>) {
    assert.ok(TOOL_GUIDES[tool].length >= 2 && TOOL_GUIDES[tool].length <= 3, `${tool}: 2 o 3 guías`)
    const html = await render(tool)
    assert.ok(html.includes('Guías relacionadas'), `${tool}: título del bloque`)
    assert.deepEqual(hrefs(html), [...EXPECTED[tool]], `${tool}: enlaces en el orden pedido`)
    assert.ok(hrefs(html).every((h) => h.startsWith('/blog/')), `${tool}: todos van a /blog/`)
  }
  const barbaTitle = codePost('barba-segun-forma-de-rostro').title.replace(/&/g, '&amp;')
  assert.ok((await render('asesor-forma-cara')).includes(`>${barbaTitle}<`), 'El texto del enlace es el título del artículo')

  // 2. Un artículo pausado (en el código) no se enlaza (sin enlaces rotos); si no queda ninguno, no hay bloque
  codePost('color-cabello-hombre-segun-tono-piel').status = 'paused'
  assert.deepEqual(hrefs(await render('asesor-forma-cara')), ['/blog/estilo-y-presencia/barba-segun-forma-de-rostro'], 'El pausado desaparece')
  codePost('barba-segun-forma-de-rostro').status = 'paused'
  assert.equal(await render('asesor-forma-cara'), '', 'Sin guías publicadas no se pinta el bloque')
  codePost('color-cabello-hombre-segun-tono-piel').status = 'published'
  codePost('barba-segun-forma-de-rostro').status = 'published'

  // 2b. La BD (caída en todo el test) no se consulta: las guías salen completas del código
  assert.deepEqual(hrefs(await render('asesor-estilo')), [...EXPECTED['asesor-estilo']], 'BD caída: todas las guías')
  assert.equal(dbCalls, 0, 'Ninguna consulta a la BD')

  // 3. Las 3 páginas de herramienta (sus layouts) pintan el bloque con su clave
  for (const [tool, file] of Object.entries(LAYOUTS)) {
    const source = fs.readFileSync(path.join(process.cwd(), file), 'utf8')
    assert.ok(source.includes(`<RelatedGuides tool="${tool}" />`), `${file} pinta <RelatedGuides tool="${tool}" />`)
  }

  console.log('Related guides: the 3 tools link to their blog articles in order; paused ones are hidden')
}

run().then(
  () => process.exit(0),
  (error) => {
    console.error(error)
    process.exit(1)
  },
)
