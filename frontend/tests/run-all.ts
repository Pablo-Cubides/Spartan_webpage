
import dotenv from 'dotenv';
import path from 'path';
import { spawnSync } from 'child_process';

// Load environment FIRST, before anything else
const envPath = path.resolve(process.cwd(), '.env.local');
dotenv.config({ path: envPath, override: true });

async function runAllTests() {
  console.log('==================================================');
  console.log('🏃 RUNNING ALL TESTS');
  console.log('==================================================');

  const dbUrl = process.env.DATABASE_URL || '';
  const hasDatabase = !!dbUrl && !dbUrl.includes('tu-connection-string') && !dbUrl.includes('placeholder') && !dbUrl.includes('example');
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
      console.log('⏭️  SKIPPED: DATABASE_URL not configured');
      skippedTests++;
    }

    // Test 3: Signup Bonus (requires DB)
    console.log('\n--- [3/3] Signup Bonus Test ---');
    if (hasDatabase) {
      const { runSignupBonusTest } = await import('./users/signup-bonus.test.js');
      await runSignupBonusTest();
      passedTests++;
    } else {
      console.log('⏭️  SKIPPED: DATABASE_URL not configured');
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
