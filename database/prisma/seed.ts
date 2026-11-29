/**
 * Prisma seed — bootstrap LOGIN accounts only.
 *
 * Ensures the @spairotech.com role accounts exist so a fresh database can be
 * signed into. It creates no business data (requirements, candidates, accounts,
 * interviews, invoices, tickets, ...) — the platform starts empty and only holds
 * what recruiters create and what sourcing actually finds.
 *
 * Never deletes anything. Idempotent: each account is upserted by email, and an
 * account that already exists is left exactly as it is (password, roles and
 * status changes made since are kept). Every other row is untouched.
 *
 * Run: npm run db:seed   (or automatically after `prisma migrate reset`)
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

/** bcrypt hash of the bootstrap password `Passw0rd!23` — change it on any shared database. */
const BOOTSTRAP_HASH = '$2a$12$v1P6t4SNlrtkAj5fTTtW1OWUnoYlYnH4U3.GQOQ5MIl4EvukG74Uy';

interface BootstrapAccount {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  roles: string[];
  jobTitle: string;
}

/** One sign-in account per internal role. Ids match the backend's in-memory mode. */
const BOOTSTRAP_ACCOUNTS: BootstrapAccount[] = [
  { id: 'usr-super', email: 'super.admin@spairotech.com', firstName: 'Sana', lastName: 'Super', roles: ['SUPER_ADMIN'], jobTitle: 'Platform Owner' },
  { id: 'usr-admin', email: 'admin@spairotech.com', firstName: 'Aria', lastName: 'Admin', roles: ['ADMIN'], jobTitle: 'Administrator' },
  { id: 'usr-recruiter', email: 'recruiter@spairotech.com', firstName: 'Riya', lastName: 'Recruiter', roles: ['RECRUITER'], jobTitle: 'Senior Recruiter' },
  { id: 'usr-rm', email: 'rm@spairotech.com', firstName: 'Ravi', lastName: 'Manager', roles: ['RESOURCE_MANAGER'], jobTitle: 'Resource Manager' },
  { id: 'usr-am', email: 'am@spairotech.com', firstName: 'Alex', lastName: 'Account', roles: ['ACCOUNT_MANAGER'], jobTitle: 'Account Manager' },
  { id: 'usr-support', email: 'support@spairotech.com', firstName: 'Sam', lastName: 'Support', roles: ['SUPPORT'], jobTitle: 'Support Specialist' },
  { id: 'usr-auditor', email: 'auditor@spairotech.com', firstName: 'Ada', lastName: 'Auditor', roles: ['AUDITOR'], jobTitle: 'Compliance Auditor' },
];

async function main(): Promise<void> {
  let created = 0;
  for (const account of BOOTSTRAP_ACCOUNTS) {
    const existing = await prisma.user.findUnique({ where: { email: account.email }, select: { id: true } });
    await prisma.user.upsert({
      where: { email: account.email },
      // Existing accounts are not touched — the seed only fills in missing ones.
      update: {},
      create: { ...account, passwordHash: BOOTSTRAP_HASH, organizationId: null, status: 'ACTIVE' },
    });
    if (!existing) created += 1;
  }

  // eslint-disable-next-line no-console
  console.log('Seed complete:', {
    bootstrapAccounts: BOOTSTRAP_ACCOUNTS.length,
    created,
    alreadyPresent: BOOTSTRAP_ACCOUNTS.length - created,
  });
}

main()
  .catch((e) => {
    // eslint-disable-next-line no-console
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
