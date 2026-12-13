import { defineConfig, devices } from '@playwright/test';

// E2E поднимает API на отдельной БД (clinic_e2e) с seed-данными и Vite dev-сервер с прокси /api.
const E2E_DB = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5432/clinic_e2e?schema=public';
const apiEnv = {
  DATABASE_URL: E2E_DB,
  JWT_SECRET: 'e2e-secret-e2e-secret-e2e-secret-12345',
  NODE_ENV: 'test',
  PORT: '3100',
  SLOT_CACHE_TTL_MS: '0',
  LOGIN_RATE_LIMIT_MAX: '1000',
};

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://localhost:5174',
    trace: 'retain-on-failure',
    ...devices['Desktop Chrome'],
    // Локально можно использовать системный Chrome: CHROME_PATH=/usr/bin/google-chrome
    launchOptions: process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {},
  },
  webServer: [
    {
      command: 'npx prisma migrate deploy && npx tsx prisma/seed.ts && npx tsx src/server.ts',
      cwd: '../api',
      url: 'http://localhost:3100/health',
      env: apiEnv,
      timeout: 120_000,
      reuseExistingServer: false,
    },
    {
      command: 'npx vite --port 5174 --strictPort',
      url: 'http://localhost:5174',
      env: { API_URL: 'http://localhost:3100' },
      timeout: 60_000,
      reuseExistingServer: false,
    },
  ],
});
