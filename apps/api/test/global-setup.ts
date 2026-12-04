import { execSync } from 'node:child_process';
import { resolve } from 'node:path';
import { config } from 'dotenv';

export default function globalSetup() {
  const { parsed } = config({ path: resolve(__dirname, '../.env.test') });
  execSync('prisma migrate deploy', {
    cwd: resolve(__dirname, '..'),
    env: { ...process.env, DATABASE_URL: parsed?.DATABASE_URL },
    stdio: 'inherit',
  });
}
