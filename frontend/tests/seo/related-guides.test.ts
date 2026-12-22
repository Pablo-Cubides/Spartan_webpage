import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

/**
 * «Guías relacionadas» de las 3 herramientas (docs/specs/ia-tools/spec.md). Se ejecuta el componente real con la lista
 * pública real del servicio; solo la BD es un almacén en memoria con la interfaz de prisma.blogPost.
 * Proceso aparte (run-all) porque fija global.__prisma.
 */

type Row = Record<string, unknown> & { id: number; slug: string }

function project(row: Row, select?: Record<string, unknown>) {
  if (!select) return { ...row }
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(select)) if (key in row) out[key] = row[key]
  return out
}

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
  const rows: Row[] = []
  let failing = false
  ;(globalThis as { __prisma?: unknown }).__prisma = {
    blogPost: {
      async findMany(args: { select?: Record<string, unknown>; where?: { id?: { in?: number[] } } } = {}) {
        if (failing) throw new Error('BD caída (simulada)')
        const ids = args.where?.id?.in
        return rows.filter((row) => !ids || ids.includes(row.id)).map((row) => project(row, args.select))
      },
      async findUnique() {
        return null
      },
    },
  }
  let id = 3000
  for (const [category, slug, title] of [
    ['estilo-y-presencia', 'barba-segun-forma-de-rostro', 'Barba según tu forma de rostro'],
    ['estilo-y-presencia', 'color-cabello-hombre-segun-tono-piel', 'Color de cabello según tu tono de piel'],
    ['estilo-y-presencia', 'guia-moda-masculina-colombia-estilo-elegancia-clima', 'Guía de moda masculina en Colombia'],
    ['mentalidad-y-disciplina', 'como-mejorar-la-postura-hombre', 'Cómo mejorar la postura'],
  ]) {
    rows.push({
      id: id++, slug, title, content: 'Contenido.', excerpt: 'Extracto', category_slug: category, keywords: [],
      author_name: 'Andrés Guerrero', source: 'agent', status: 'published', reading_time: '5 min', is_published: true,
      published_at: new Date('2026-01-10T00:00:00Z'), created_at: new Date('2026-01-10T00:00:00Z'),
    })
  }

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
  assert.ok((await render('asesor-forma-cara')).includes('>Barba según tu forma de rostro<'), 'El texto del enlace es el título del artículo')

  // 2. Un artículo pausado no se enlaza (sin enlaces rotos); si no queda ninguno, no hay bloque
  rows.find((r) => r.slug === 'color-cabello-hombre-segun-tono-piel')!.status = 'paused'
  assert.deepEqual(hrefs(await render('asesor-forma-cara')), ['/blog/estilo-y-presencia/barba-segun-forma-de-rostro'], 'El pausado desaparece')
  rows.find((r) => r.slug === 'barba-segun-forma-de-rostro')!.status = 'paused'
  assert.equal(await render('asesor-forma-cara'), '', 'Sin guías publicadas no se pinta el bloque')
  for (const r of rows) r.status = 'published'

  // 2b. Con la BD caída la herramienta sigue funcionando: solo quedan las guías que están en el código
  failing = true
  assert.deepEqual(hrefs(await render('asesor-estilo')), ['/blog/estilo-y-presencia/ropa-oficina-hombre-casual-elegante'], 'BD caída: solo la guía estática')
  failing = false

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
