import { z } from 'zod';

// Конфигурация читается из окружения и валидируется при старте: приложение не запустится с небезопасными настройками.
const EnvSchema = z.object({
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET должен быть не короче 32 символов'),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  PORT: z.coerce.number().int().default(3000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  SLOT_CACHE_TTL_MS: z.coerce.number().int().min(0).default(5000),
  COOKIE_SECURE: z
    .string()
    .default('false')
    .transform((v) => v === 'true'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug']).default('info'),
  RATE_LIMIT_MAX: z.coerce.number().int().default(300),
  LOGIN_RATE_LIMIT_MAX: z.coerce.number().int().default(10),
});

export type AppConfig = z.infer<typeof EnvSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return EnvSchema.parse(env);
}
