import { execSync } from 'node:child_process';

// Применяет миграции к тестовой БД; данные очищаются TRUNCATE перед каждым тестом.
export default function setup() {
  const url =
    process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5432/clinic_test?schema=public';
  execSync('npx prisma migrate deploy', {
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'inherit',
  });
}
