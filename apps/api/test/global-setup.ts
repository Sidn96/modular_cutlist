import { execSync } from 'node:child_process';

const MIGRATE_URL = process.env.TEST_DATABASE_URL_MIGRATE ?? 'postgresql://cutlist:cutlist@localhost:5433/cutlist_test';
const APP_URL = process.env.TEST_DATABASE_URL ?? 'postgresql://cutlist_app:cutlist_app@localhost:5433/cutlist_test';

/** Fresh schema for every run: drop everything, apply all migrations as the owner role. */
export default function setup() {
  execSync('pnpm prisma migrate reset --force --skip-seed --skip-generate', {
    stdio: 'pipe',
    env: { ...process.env, DATABASE_URL: MIGRATE_URL, DATABASE_URL_MIGRATE: MIGRATE_URL },
  });
  process.env.TEST_APP_DB_URL = APP_URL;
  process.env.TEST_OWNER_DB_URL = MIGRATE_URL;
}
