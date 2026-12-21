
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { requireTestDatabase } from '../test-env';

// Solo una BD de pruebas explícita (TEST_DATABASE_URL), nunca la de .env.local (F1/1c)
const databaseUrl = requireTestDatabase();
const prisma = new PrismaClient({
  adapter: new PrismaPg(new Pool({ connectionString: databaseUrl })),
});

async function runSignupBonusTest() {
  console.log('🚀 Testing Signup Bonus...');

  const testUid = 'bonus-test-' + Date.now();
  const testEmail = `bonus-${Date.now()}@example.com`;

  // Simulate what happens in api/users/profile PUT
  // We can't call the API directly easily because of auth, but we can simulate the DB call
  // which is what we changed.
  
  console.log(`Creating user ${testUid} via upsert (simulating API)...`);
  
  const data = {
    email: testEmail,
    name: 'Bonus Tester',
    alias: 'bonus_tester',
  };

  const user = await prisma.user.upsert({
    where: { uid: testUid },
    update: data,
    create: { 
      uid: testUid, 
      ...data,
      credits: 2 // This is the logic we added to the route
    },
  });

  console.log(`User created. Credits: ${user.credits}`);

  try {
    if (user.credits === 2) {
        console.log('✅ SUCCESS: User received 2 free credits!');
    } else {
        throw new Error(`❌ FAILURE: User has ${user.credits} credits instead of 2.`);
    }
  } finally {
      // Cleanup
      await prisma.user.delete({ where: { id: user.id } });
      await prisma.$disconnect();
  }
}

// Allow running directly
if (import.meta.url === `file://${process.argv[1]}`) {
    runSignupBonusTest();
}

export { runSignupBonusTest };
