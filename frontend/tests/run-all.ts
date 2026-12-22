
import path from 'path';
import { spawnSync } from 'child_process';
import { prepareTestEnv } from './test-env';

// Antes que nada: las pruebas no leen .env.local (puede apuntar a la BD real). Solo TEST_DATABASE_URL (F1/1c).
const { hasTestDatabase } = prepareTestEnv();

async function runAllTests() {
  console.log('==================================================');
  console.log('🏃 RUNNING ALL TESTS');
  console.log('==================================================');

  const hasDatabase = hasTestDatabase;
  let passedTests = 0;
  let skippedTests = 0;
  let failedTests = 0;

  try {
    // Seguridad de la autenticación de administración (no usa BD real: la simula caída). Proceso aparte.
    console.log('\n--- Admin Auth Test ---');
    const authRun = spawnSync(process.execPath, ['--import', 'tsx', path.join('tests', 'auth', 'agent-key.test.ts')], { stdio: 'inherit', env: process.env });
    if (authRun.status !== 0) throw new Error('Admin auth test failed');

    // Firma de los webhooks de MercadoPago (sin BD)
    await import('./payments/signature.test.js');
    // Pagos solo con MercadoPago: buy-stripe 404, checkout en COP, preferencia en COP (sin BD ni red)
    const mpOnlyRun = spawnSync(process.execPath, ['--import', 'tsx', path.join('tests', 'payments', 'mercadopago-only.test.ts')], { stdio: 'inherit', env: process.env });
    if (mpOnlyRun.status !== 0) throw new Error('MercadoPago-only test failed');
    // Plantilla de artículo sin bloque de fuentes genéricas (sin BD)
    await import('./blog/no-generic-sources.test.js');
    // Estado de los artículos estáticos y retirados (BD en memoria; proceso aparte porque fija global.__prisma)
    const staticRun = spawnSync(process.execPath, ['--import', 'tsx', path.join('tests', 'blog', 'static-override.test.ts')], { stdio: 'inherit', env: process.env });
    if (staticRun.status !== 0) throw new Error('Static blog override test failed');
    // F1: alcance de la clave del agente y seguridad del backend (BD en memoria; procesos aparte porque fijan global.__prisma)
    const scopeRun = spawnSync(process.execPath, ['--import', 'tsx', path.join('tests', 'auth', 'admin-scope.test.ts')], { stdio: 'inherit', env: process.env });
    if (scopeRun.status !== 0) throw new Error('Admin scope test failed');
    const f1Run = spawnSync(process.execPath, ['--import', 'tsx', path.join('tests', 'security', 'f1-backend.test.ts')], { stdio: 'inherit', env: process.env });
    if (f1Run.status !== 0) throw new Error('F1 backend security test failed');
    const f1bRun = spawnSync(process.execPath, ['--import', 'tsx', path.join('tests', 'security', 'f1b-backend.test.ts')], { stdio: 'inherit', env: process.env });
    if (f1bRun.status !== 0) throw new Error('F1 part B security test failed');
    // F3/A1: Google Analytics solo con consentimiento y CSP de GA4
    const consentRun = spawnSync(process.execPath, ['--import', 'tsx', path.join('tests', 'privacy', 'consent.test.ts')], { stdio: 'inherit', env: process.env });
    if (consentRun.status !== 0) throw new Error('Consent (A1) test failed');
    // F3/P11: al rechazar se borran las cookies de GA
    const gaCookiesRun = spawnSync(process.execPath, ['--import', 'tsx', path.join('tests', 'privacy', 'ga-cookies.test.ts')], { stdio: 'inherit', env: process.env });
    if (gaCookiesRun.status !== 0) throw new Error('GA cookies (P11) test failed');
    // F3/A2 y A4: informe del coach sin mensajes y registros sin datos personales
    const privacyRun = spawnSync(process.execPath, ['--import', 'tsx', path.join('tests', 'privacy', 'a2-a4.test.ts')], { stdio: 'inherit', env: process.env });
    if (privacyRun.status !== 0) throw new Error('Privacy A2/A4 test failed');
    // F6/R0-a: el pre-commit no reformatea los archivos modificados
    const hookRun = spawnSync(process.execPath, ['--import', 'tsx', path.join('tests', 'hooks', 'r0a-format.test.ts')], { stdio: 'inherit', env: process.env });
    if (hookRun.status !== 0) throw new Error('R0-a hook test failed');
    // F5/U12: ?coach= abre la especialidad pedida solo si está habilitada
    const coachRun = spawnSync(process.execPath, ['--import', 'tsx', path.join('tests', 'coach', 'initial-coach.test.ts')], { stdio: 'inherit', env: process.env });
    if (coachRun.status !== 0) throw new Error('Initial coach (U12) test failed');
    // CSP: iframe del authDomain de Firebase (inicio de sesión con Google)
    const cspAuthRun = spawnSync(process.execPath, ['--import', 'tsx', path.join('tests', 'security', 'csp-firebase-auth.test.ts')], { stdio: 'inherit', env: process.env });
    if (cspAuthRun.status !== 0) throw new Error('CSP Firebase auth test failed');
    // auth-admin: redirección sin sesión y borrado de la cookie al salir (antes citaban users/signup-bonus, que no lo probaba)
    const sessionCookieRun = spawnSync(process.execPath, ['--import', 'tsx', path.join('tests', 'auth', 'session-cookie.test.ts')], { stdio: 'inherit', env: process.env });
    if (sessionCookieRun.status !== 0) throw new Error('Session cookie test failed');
    // F2/P4: como mucho 2 llamadas de generación de imagen por petición
    const imageRetriesRun = spawnSync(process.execPath, ['--import', 'tsx', path.join('tests', 'asesor-estilo', 'image-retries.test.ts')], { stdio: 'inherit', env: process.env });
    if (imageRetriesRun.status !== 0) throw new Error('Image retries (P4) test failed');
    // Test 1: Asesor Estilo Config (no DB required)
    console.log('\n--- [1/2] Asesor Estilo Config Test ---');
    const { runAsesorEstiloConfigTest } = await import('./asesor-estilo/config.test.js');
    await runAsesorEstiloConfigTest();
    passedTests++;

    // Test 2: Payment Flow (requires DB)
    console.log('\n--- [2/2] Payment Flow Test ---');
    if (hasDatabase) {
      const { runPaymentFlowTest } = await import('./payments/flow.test.js');
      await runPaymentFlowTest();
      passedTests++;
    } else {
      console.log('⏭️  SKIPPED: TEST_DATABASE_URL not configured');
      skippedTests++;
    }

    // F2: el antiguo test de signup-bonus (upsert propio con credits: 2, sin llamar al handler) se sustituye por
    // tests/payments/welcome.test.ts, que corre en el job de certificación contra las rutas reales.

    console.log('\n==================================================');
    console.log(`✅ TESTS COMPLETE: ${passedTests} passed, ${skippedTests} skipped, ${failedTests} failed`);
    console.log('==================================================');
    process.exit(0);
  } catch (error) {
    failedTests++;
    console.error('\n==================================================');
    console.error(`❌ TESTS FAILED: ${passedTests} passed, ${skippedTests} skipped, ${failedTests} failed`);
    console.error('==================================================');
    console.error(error);
    process.exit(1);
  }
}

runAllTests();
