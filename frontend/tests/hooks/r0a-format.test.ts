import assert from 'node:assert/strict'
import { spawnSync, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

/**
 * F6/R0-a: el pre-commit no reformatea los archivos modificados (p. ej. los congelados) y solo comprueba los nuevos.
 * 1) Siempre: la configuración real (lint-staged.config.mjs) genera `prettier --check` solo para los archivos añadidos
 *    en un repositorio git temporal, y nunca `--write`.
 * 2) Si están instaladas las dependencias de la raíz (lint-staged y prettier, como en un clon con `npm install`): se
 *    ejecuta lint-staged de verdad en ese repositorio y se comprueba que un archivo modificado sin formato queda
 *    byte a byte igual y que un archivo nuevo sin formato hace fallar el commit.
 */
const ROOT = path.resolve(process.cwd(), '..')
const CONFIG = path.join(ROOT, 'lint-staged.config.mjs')
const LINT_STAGED = path.join(ROOT, 'node_modules', 'lint-staged', 'bin', 'lint-staged.js')
const BIN = path.join(ROOT, 'node_modules', '.bin')

// Dentro de un hook de git (pre-push) llegan GIT_DIR, GIT_INDEX_FILE, etc. Si se heredan, los comandos de este test
// actúan sobre el repositorio real y no sobre el temporal. Se quitan del proceso y de todo lo que se lanza.
for (const key of Object.keys(process.env)) if (key.startsWith('GIT_')) delete process.env[key]
const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', env: process.env })
const UNFORMATTED = "const a = {b:1,c:'x'}\nexport default a\n"

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'r0a-hook-'))
  try {
    assert.ok(!Object.keys(process.env).some((k) => k.startsWith('GIT_')), 'sin variables GIT_* antes de git init')
    git(tmp, 'init', '-q')
    // Salvaguarda: no se escribe nada si git no apunta al repositorio temporal
    const top = fs.realpathSync(git(tmp, 'rev-parse', '--show-toplevel').trim())
    assert.equal(top.toLowerCase(), fs.realpathSync(tmp).toLowerCase(), 'git debe apuntar al repositorio temporal')
    git(tmp, 'config', 'user.email', 'test@example.invalid')
    git(tmp, 'config', 'user.name', 'test')
    git(tmp, 'config', 'core.autocrlf', 'false')
    fs.copyFileSync(CONFIG, path.join(tmp, 'lint-staged.config.mjs'))
    const src = path.join(tmp, 'frontend', 'src')
    fs.mkdirSync(src, { recursive: true })
    const frozen = path.join(src, 'congelado.ts')
    fs.writeFileSync(frozen, UNFORMATTED)
    git(tmp, 'add', '-A')
    git(tmp, 'commit', '-q', '-m', 'base')

    // Cambio de una línea en un archivo sin formato (como un congelado) + un archivo nuevo sin formato
    const edited = UNFORMATTED.replace("c:'x'", "c:'y'")
    fs.writeFileSync(frozen, edited)
    const fresh = path.join(src, 'nuevo.ts')
    fs.writeFileSync(fresh, UNFORMATTED)
    git(tmp, 'add', '-A')

    // 1) Comandos que genera la configuración real
    const mod = await import(pathToFileURL(path.join(tmp, 'lint-staged.config.mjs')).href)
    const added: string[] = mod.stagedAddedFiles(tmp)
    assert.deepEqual(added.map((f) => path.basename(f)), ['nuevo.ts'], 'solo el archivo nuevo cuenta como añadido')
    const cmds: string[] = mod.commandsFor([frozen, fresh], added)
    assert.equal(cmds.length, 1)
    assert.match(cmds[0], /^prettier --check /, 'solo comprueba')
    assert.ok(!cmds.some((c) => c.includes('--write')), 'nunca reescribe')
    assert.ok(cmds[0].includes('nuevo.ts') && !cmds[0].includes('congelado.ts'), 'el modificado no se toca')
    assert.deepEqual(mod.commandsFor([frozen], added), [], 'solo modificados: ningún comando')

    // 2) Efecto real con lint-staged, si está instalado
    if (!fs.existsSync(LINT_STAGED) || !fs.existsSync(path.join(BIN, process.platform === 'win32' ? 'prettier.cmd' : 'prettier'))) {
      console.log('R0-a: lint-staged/prettier de la raíz no instalados; se omite la ejecución real (paso 2)')
    } else {
      const env = { ...process.env, PATH: `${BIN}${path.delimiter}${process.env.PATH}` }
      const run = () => spawnSync(process.execPath, [LINT_STAGED, '--config', 'lint-staged.config.mjs'], { cwd: tmp, env, encoding: 'utf8' })

      const withNew = run()
      assert.notEqual(withNew.status, 0, 'un archivo nuevo sin formato hace fallar el commit')
      assert.match(withNew.stdout + withNew.stderr, /nuevo\.ts/)
      assert.equal(fs.readFileSync(frozen, 'utf8'), edited, 'el modificado sigue igual en disco')
      assert.equal(git(tmp, 'show', ':frontend/src/congelado.ts'), edited, 'el modificado sigue igual en el índice')

      git(tmp, 'rm', '-q', '--cached', 'frontend/src/nuevo.ts')
      fs.rmSync(fresh)
      const onlyModified = run()
      assert.equal(onlyModified.status, 0, `solo modificados: pasa (${onlyModified.stdout}${onlyModified.stderr})`)
      assert.equal(git(tmp, 'show', ':frontend/src/congelado.ts'), edited, 'sin reformateo')
      const diff = git(tmp, 'diff', '--cached', '--numstat')
      assert.equal(diff.trim(), '1\t1\tfrontend/src/congelado.ts', 'el diff es de una sola línea')
      console.log('R0-a: ejecución real con lint-staged correcta')
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
  console.log('R0-a hook tests passed (pre-commit only checks new files; modified files are never reformatted)')
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1) })
