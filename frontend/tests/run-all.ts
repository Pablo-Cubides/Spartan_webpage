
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
    const purchaseEmailRun = spawnSync(process.execPath, ['--import', 'tsx', path.join('tests', 'payments', 'correo-compra.test.ts')], { stdio: 'inherit', env: process.env });
    if (purchaseEmailRun.status !== 0) throw new Error('Contact/purchase email test failed');
    // Plantilla de artículo sin bloque de fuentes genéricas (sin BD)
    await import('./blog/no-generic-sources.test.js');
    // Estado de los artículos estáticos y retirados (BD en memoria; proceso aparte porque fija global.__prisma)
    const staticRun = spawnSync(process.execPath, ['--import', 'tsx', path.join('tests', 'blog', 'static-override.test.ts')], { stdio: 'inherit', env: process.env });
    if (staticRun.status !== 0) throw new Error('Static blog override test failed');
    const unionesRun = spawnSync(process.execPath, ['--import', 'tsx', path.join('tests', 'blog', 'uniones.test.ts')], { stdio: 'inherit', env: process.env });
    if (unionesRun.status !== 0) throw new Error('Blog merges (22-dic) test failed');
    const retiredUniqueRun = spawnSync(process.execPath, ['--import', 'tsx', path.join('tests', 'blog', 'retired-unicos.test.ts')], { stdio: 'inherit', env: process.env });
    if (retiredUniqueRun.status !== 0) throw new Error('Retired URLs uniqueness test failed');
    const degradedRun = spawnSync(process.execPath, ['--import', 'tsx', path.join('tests', 'blog', 'modo-degradado.test.ts')], { stdio: 'inherit', env: process.env });
    if (degradedRun.status !== 0) throw new Error('Degraded mode (no DB) test failed');
    const codeArticlesRun = spawnSync(process.execPath, ['--import', 'tsx', path.join('tests', 'blog', 'articulos-en-codigo.test.ts')], { stdio: 'inherit', env: process.env });
    if (codeArticlesRun.status !== 0) throw new Error('Code articles test failed');
    const byDateRun = spawnSync(process.execPath, ['--import', 'tsx', path.join('tests', 'blog', 'publicacion-por-fecha.test.ts')], { stdio: 'inherit', env: process.env });
    if (byDateRun.status !== 0) throw new Error('Publish by date (Bogotá time) test failed');
    const matcherRun = spawnSync(process.execPath, ['--import', 'tsx', path.join('tests', 'perf', 'middleware-matcher.test.ts')], { stdio: 'inherit', env: process.env });
    if (matcherRun.status !== 0) throw new Error('Middleware matcher test failed');
    const imagesRun = spawnSync(process.execPath, ['--import', 'tsx', path.join('tests', 'perf', 'imagenes-cloudinary.test.ts')], { stdio: 'inherit', env: process.env });
    if (imagesRun.status !== 0) throw new Error('Cloudinary images test failed');
    const headerProfileRun = spawnSync(process.execPath, ['--import', 'tsx', path.join('tests', 'perf', 'perfil-cabecera.test.ts')], { stdio: 'inherit', env: process.env });
    if (headerProfileRun.status !== 0) throw new Error('Header profile cache test failed');
    const articleValidatorRun = spawnSync(process.execPath, ['--import', 'tsx', path.join('tests', 'blog', 'validar-articulos.test.ts')], { stdio: 'inherit', env: process.env });
    if (articleValidatorRun.status !== 0) throw new Error('Article validator test failed');
    const scheduledArticleRun = spawnSync(process.execPath, ['--import', 'tsx', path.join('tests', 'blog', 'articulo-programado.test.ts')], { stdio: 'inherit', env: process.env });
    if (scheduledArticleRun.status !== 0) throw new Error('Scheduled article test failed');
    const publishCronRun = spawnSync(process.execPath, ['--import', 'tsx', path.join('tests', 'blog', 'cron-publicacion.test.ts')], { stdio: 'inherit', env: process.env });
    if (publishCronRun.status !== 0) throw new Error('Publish cron test failed');
    const coverRun = spawnSync(process.execPath, ['--import', 'tsx', path.join('tests', 'blog', 'portada-lastmod-5xx.test.ts')], { stdio: 'inherit', env: process.env });
    if (coverRun.status !== 0) throw new Error('Blog cover/lastmod/5xx test failed');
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
    const egressRun = spawnSync(process.execPath, ['--import', 'tsx', path.join('tests', 'blog', 'egress.test.ts')], { stdio: 'inherit', env: process.env });
    if (egressRun.status !== 0) throw new Error('Blog egress test failed');
    const photosRun = spawnSync(process.execPath, ['--import', 'tsx', path.join('tests', 'privacy', 'a3-photos.test.ts')], { stdio: 'inherit', env: process.env });
    if (photosRun.status !== 0) throw new Error('Privacy A3 photo retention test failed');
    // F6/R0-a: el pre-commit no reformatea los archivos modificados
    const hookRun = spawnSync(process.execPath, ['--import', 'tsx', path.join('tests', 'hooks', 'r0a-format.test.ts')], { stdio: 'inherit', env: process.env });
    if (hookRun.status !== 0) throw new Error('R0-a hook test failed');
    // F5/U12: ?coach= abre la especialidad pedida solo si está habilitada
    const coachRun = spawnSync(process.execPath, ['--import', 'tsx', path.join('tests', 'coach', 'initial-coach.test.ts')], { stdio: 'inherit', env: process.env });
    if (coachRun.status !== 0) throw new Error('Initial coach (U12) test failed');
    // CSP: iframe del authDomain de Firebase (inicio de sesión con Google)
    const cspAuthRun = spawnSync(process.execPath, ['--import', 'tsx', path.join('tests', 'security', 'csp-firebase-auth.test.ts')], { stdio: 'inherit', env: process.env });
    if (cspAuthRun.status !== 0) throw new Error('CSP Firebase auth test failed');
    // T8: perfiles oficiales de redes en una sola fuente; ningún triarvon_club en src/
    const socialRun = spawnSync(process.execPath, ['--import', 'tsx', path.join('tests', 'seo', 'social-handles.test.ts')], { stdio: 'inherit', env: process.env });
    if (socialRun.status !== 0) throw new Error('Social handles (T8) test failed');
    const brandRun = spawnSync(process.execPath, ['--import', 'tsx', path.join('tests', 'seo', 'marca-triarvon.test.ts')], { stdio: 'inherit', env: process.env });
    if (brandRun.status !== 0) throw new Error('Brand name test failed');
    const guidesRun = spawnSync(process.execPath, ['--import', 'tsx', path.join('tests', 'seo', 'related-guides.test.ts')], { stdio: 'inherit', env: process.env });
    if (guidesRun.status !== 0) throw new Error('Related guides test failed');
    // Test 1: Asesor Estilo Config (no DB required)
    console.log('\n--- [1/3] Asesor Estilo Config Test ---');
    const { runAsesorEstiloConfigTest } = await import('./asesor-estilo/config.test.js');
    await runAsesorEstiloConfigTest();
    passedTests++;

    // Test 2: Payment Flow (requires DB)
    console.log('\n--- [2/3] Payment Flow Test ---');
    if (hasDatabase) {
      const { runPaymentFlowTest } = await import('./payments/flow.test.js');
      await runPaymentFlowTest();
      passedTests++;
    } else {
      console.log('⏭️  SKIPPED: TEST_DATABASE_URL not configured');
      skippedTests++;
    }

    // Test 3: Signup Bonus (requires DB)
    console.log('\n--- [3/3] Signup Bonus Test ---');
    if (hasDatabase) {
      const { runSignupBonusTest } = await import('./users/signup-bonus.test.js');
      await runSignupBonusTest();
      passedTests++;
    } else {
      console.log('⏭️  SKIPPED: TEST_DATABASE_URL not configured');
      skippedTests++;
    }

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
