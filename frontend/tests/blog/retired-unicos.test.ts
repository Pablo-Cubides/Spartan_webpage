import assert from 'node:assert/strict'

/**
 * Las listas de URL retiradas (lib/blog/retired.ts) no repiten ningún `from`: con dos entradas, next.config publica
 * dos redirecciones para la misma URL y solo cuenta la primera (docs/specs/blog-publish/spec.md).
 * Se compara normalizado (sin barra final y decodificado), que es como lo compara rewriteLinks.ts.
 */
async function run() {
  const { ARTICLE_REDIRECTS, ARTICLE_MOVES, TOOL_REDIRECTS } = await import('../../src/lib/blog/retired')
  const normalize = (url: string) => {
    let out = url.replace(/\/+$/, '')
    try {
      out = decodeURI(out)
    } catch {
      // se deja tal cual
    }
    return out
  }
  const seen = new Map<string, string>()
  const duplicates: string[] = []
  for (const [list, entries] of Object.entries({ ARTICLE_REDIRECTS, ARTICLE_MOVES, TOOL_REDIRECTS })) {
    entries.forEach((entry, index) => {
      const key = normalize(entry.from)
      const where = `${list}[${index}]`
      if (seen.has(key)) duplicates.push(`${entry.from} (${seen.get(key)} y ${where})`)
      else seen.set(key, where)
    })
  }
  assert.deepEqual(duplicates, [], 'Ningún from repetido en las listas de URL retiradas')
  assert.ok(seen.size >= 40, 'Se leyeron las listas reales')
  console.log(`Retired URLs: ${seen.size} unique "from" entries, no duplicates`)
}

run().then(
  () => process.exit(0),
  (error) => {
    console.error(error)
    process.exit(1)
  },
)
