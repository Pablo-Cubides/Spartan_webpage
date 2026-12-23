/**
 * `npm run blog:validate`: comprueba los artículos de src/content/blog/ con las mismas reglas que la CI
 * (lib/blog/validar-articulos.ts). Sale con código 1 si hay algún error, y dice cuál y en qué archivo.
 */
import { readArticleFiles } from '../src/lib/blog/static-data'
import { validateArticles } from '../src/lib/blog/validar-articulos'

process.env.DATABASE_URL ??= 'postgresql://nadie:nada@127.0.0.1:1/sin_bd'
const files = readArticleFiles()
const errors = validateArticles(files)
if (errors.length === 0) {
  console.log(`OK: ${files.length} artículos sin errores.`)
} else {
  for (const error of errors) console.error(`✗ ${error.file}: ${error.message}`)
  console.error(`\n${errors.length} error(es). El artículo no puede entrar hasta corregirlos.`)
  process.exit(1)
}
