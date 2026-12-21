/**
 * Entorno de las pruebas (F1/1c). Las pruebas NUNCA leen .env.local: ahí puede estar la BD real.
 * - Con TEST_DATABASE_URL (una BD de pruebas, puesta a propósito), DATABASE_URL pasa a ser esa.
 * - Sin ella, DATABASE_URL y DIRECT_URL apuntan a un puerto cerrado: nada puede escribir en una BD de verdad, y
 *   como ya tienen valor, src/lib/server/prisma.ts (que carga .env.local sin override) no los sustituye.
 */
export const NO_DATABASE_URL = 'postgresql://no-test-database:none@127.0.0.1:1/no_test_database'

export function prepareTestEnv(env: Record<string, string | undefined> = process.env): { hasTestDatabase: boolean } {
  const testDatabaseUrl = env.TEST_DATABASE_URL?.trim()
  if (testDatabaseUrl) {
    env.DATABASE_URL = testDatabaseUrl
    env.DIRECT_URL = testDatabaseUrl
    return { hasTestDatabase: true }
  }
  env.DATABASE_URL = NO_DATABASE_URL
  env.DIRECT_URL = NO_DATABASE_URL
  return { hasTestDatabase: false }
}

/** Para las pruebas que escriben en una BD: exigen TEST_DATABASE_URL explícita. */
export function requireTestDatabase(env: Record<string, string | undefined> = process.env): string {
  if (!prepareTestEnv(env).hasTestDatabase) {
    throw new Error('Esta prueba escribe en una BD: define TEST_DATABASE_URL con una BD de pruebas (nunca la de producción).')
  }
  return env.DATABASE_URL as string
}
