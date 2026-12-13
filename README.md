# Clinic Booking — ролевая система записи в клинику

[![CI](https://github.com/arILY092/advanced-web-capstone/actions/workflows/ci.yml/badge.svg)](https://github.com/arILY092/advanced-web-capstone/actions/workflows/ci.yml)

Итоговый проект курса «Advanced Web-Technologies», тема 4 «Role-Based Clinic Appointment Booking System».
Full-stack приложение: расписание врачей, запись пациентов с защитой от двойного бронирования, симуляция уведомлений
в реальном времени (SSE), защищённые административные сценарии и журнал аудита. Все данные синтетические.

## Возможности по ролям

| Роль                  | Что может                                                                                                                                                                                            |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Пациент (PATIENT)     | регистрация и вход; поиск свободных слотов по специальности и дате с пагинацией; запись с указанием причины; просмотр и отмена своих записей (не позднее чем за 2 ч); уведомления в реальном времени |
| Врач (DOCTOR)         | создание серии слотов своего расписания, блокировка свободных слотов; просмотр записей к себе, отмена и завершение приёма; уведомления о новых записях                                               |
| Администратор (ADMIN) | управление расписанием любого врача; создание учётных записей врачей; блокировка пользователей (сессия аннулируется сразу); все записи; статистика; журнал аудита                                    |

## Стек

- **Frontend:** React 19, TypeScript, Vite, React Router, TanStack Query; ленивые маршруты для страниц врача и админа.
- **Backend:** Node.js 22, Fastify 5, Zod 4 (валидация и генерация OpenAPI через `fastify-type-provider-zod`), Swagger UI.
- **БД:** PostgreSQL 16, Prisma 6 (миграции, seed).
- **Безопасность:** JWT в cookie `HttpOnly; SameSite=Strict` (+`Secure` в проде), argon2id, RBAC на уровне маршрутов и выборок, `@fastify/helmet` (CSP), `@fastify/rate-limit` (отдельный лимит на вход/регистрацию), CORS allowlist, аудит.
- **Тесты:** Vitest + Supertest (интеграционные и unit), Playwright (E2E).
- **Качество и доставка:** ESLint (typescript-eslint, react-hooks), Prettier, GitHub Actions, Docker Compose (Postgres + API + nginx).

## Структура

```
apps/api            Fastify API
  prisma/           schema.prisma, миграции, seed.ts
  src/routes/       auth, slots, appointments, notifications, admin
  src/plugins/      аутентификация и RBAC
  src/lib/          ошибки, аудит, уведомления (outbox → SSE), TTL-кэш
  test/             Vitest + Supertest
  scripts/          bench.ts, run-bench.sh — замер p95
apps/web            React SPA
  src/pages/        Login/Register, Slots, Appointments, Schedule, Notifications, Admin
  src/components/   Layout, NotificationBell (SSE), UI-состояния (загрузка/ошибка/пусто), пагинация
  e2e/              Playwright
docs/openapi.json   OpenAPI 3 (экспорт из работающего API)
docs/evidence/      реальные логи тестов, линтера, аудита зависимостей, замеры производительности
.github/workflows/  CI
```

## Быстрый старт (локально)

Требования: Node.js 22+, PostgreSQL 16 (или Docker).

```bash
npm ci
cp .env.example apps/api/.env          # при необходимости поправьте DATABASE_URL и JWT_SECRET
createdb clinic                        # или: docker compose up -d db
npm -w apps/api run db:migrate         # prisma migrate deploy
npm -w apps/api run db:seed            # синтетические данные
npm run dev:api                        # API: http://localhost:3000, Swagger UI: http://localhost:3000/docs
npm run dev:web                        # UI:  http://localhost:5173 (проксирует /api на :3000)
```

### Запуск всего стека в Docker

```bash
echo "JWT_SECRET=$(openssl rand -hex 32)" > .env
docker compose up --build
docker compose exec api npx tsx prisma/seed.ts   # демо-данные (по желанию)
# UI: http://localhost:8080, API: http://localhost:3000/health
```

> Сборка образов и запуск стека проверяются в CI (job `docker`): `docker compose up --build`, health через nginx,
> затем smoke-тест внутри контейнеров (seed, вход, поиск слота, запись, SPA и Swagger UI отвечают 200).
> Лог прогона — [`docs/evidence/ci/docker.log`](docs/evidence/ci/docker.log). В локальной среде разработки Docker Hub
> отвечал `429 Too Many Requests`, поэтому образы собирались на раннере GitHub Actions.

### Демо-учётные записи (создаются seed)

| Роль          | Email                                      | Пароль      |
| ------------- | ------------------------------------------ | ----------- |
| Пациент       | patient@clinic.local (а также patient2..5) | Patient123! |
| Врач          | doctor@clinic.local (а также doctor2..8)   | Doctor123!  |
| Администратор | admin@clinic.local                         | Admin123!   |

## Команды

| Команда                                                       | Что делает                                                                                                           |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `npm run lint` / `npm run format:check` / `npm run typecheck` | ESLint, Prettier, tsc для обоих приложений                                                                           |
| `npm test`                                                    | тесты API (нужна БД `clinic_test`, URL можно задать `TEST_DATABASE_URL`)                                             |
| `npm run test:e2e`                                            | Playwright: поднимает API на БД `clinic_e2e` (миграции + seed) и Vite; `CHROME_PATH` — использовать системный Chrome |
| `npm run build`                                               | сборка API (`dist/`) и SPA (`apps/web/dist`)                                                                         |
| `apps/api/scripts/run-bench.sh`                               | повторяемый замер p95 поиска слотов (создаёт отдельную БД `clinic_bench`)                                            |
| `scripts/api-samples.sh`                                      | примеры запросов/ответов к запущенному API                                                                           |

## Переменные окружения

См. [`.env.example`](.env.example). Конфигурация валидируется Zod при старте: без `DATABASE_URL` или с `JWT_SECRET` короче
32 символов API не запустится. Секреты не хранятся в репозитории (`.env` в `.gitignore`), в CI передаются через env.

## API

24 операции, полная спецификация — [`docs/openapi.json`](docs/openapi.json) и Swagger UI на `/docs`.
Единый формат ошибок: `{"error":{"code","message","details?","requestId"}}`; коды `VALIDATION_ERROR` (400),
`UNAUTHORIZED` (401), `FORBIDDEN` (403), `NOT_FOUND` (404), `CONFLICT` (409), `RATE_LIMITED` (429), `INTERNAL` (500).
Примеры реальных запросов и ответов — [`docs/evidence/api-samples.md`](docs/evidence/api-samples.md).

| Метод и путь                                                                                                                         | Доступ               | Назначение                       |
| ------------------------------------------------------------------------------------------------------------------------------------ | -------------------- | -------------------------------- |
| `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`                                       | все / аутентиф.      | аутентификация                   |
| `GET /api/doctors`                                                                                                                   | аутентиф.            | врачи и специальности            |
| `GET /api/slots?specialty&doctorId&from&to&status&page&pageSize`                                                                     | аутентиф.            | поиск слотов, фильтры, пагинация |
| `POST /api/slots`, `DELETE /api/slots/:id`                                                                                           | DOCTOR (своё), ADMIN | серия слотов, блокировка         |
| `POST /api/appointments`                                                                                                             | PATIENT              | запись (атомарно)                |
| `GET /api/appointments`, `GET /api/appointments/:id`                                                                                 | по роли              | список/карточка (чужое → 404)    |
| `PATCH /api/appointments/:id/cancel`, `.../complete`                                                                                 | по роли              | отмена, завершение               |
| `GET /api/notifications`, `PATCH /api/notifications/:id/read`, `GET /api/notifications/stream`                                       | аутентиф.            | уведомления, SSE                 |
| `GET /api/admin/users`, `POST /api/admin/doctors`, `PATCH /api/admin/users/:id`, `GET /api/admin/audit-logs`, `GET /api/admin/stats` | ADMIN                | администрирование                |
| `GET /health`, `/health/live`, `/health/ready`                                                                                       | публично             | проверки работоспособности       |

## Модель данных и целостность

Сущности: `User`, `DoctorProfile`, `Slot`, `Appointment`, `Notification`, `AuditLog`
(см. [`apps/api/prisma/schema.prisma`](apps/api/prisma/schema.prisma) и миграции).

Защита от двойного бронирования — в три слоя:

1. в транзакции выполняется условное обновление `UPDATE "Slot" SET status='BOOKED' WHERE id=$1 AND status='OPEN'`;
   если обновлено 0 строк — `409 CONFLICT`;
2. частичный уникальный индекс `Appointment(slotId) WHERE status IN ('BOOKED','COMPLETED')` — даже при ошибке в коде
   БД не примет вторую активную запись (Prisma `P2002` → 409);
3. проверка, что у пациента нет другой активной записи на пересекающееся время.

Расписание врача: `UNIQUE(doctorId, startsAt)`, `CHECK (endsAt > startsAt)` и проверка пересечения интервалов в транзакции.
Тест «10 одновременных запросов на один слот» подтверждает, что успешен ровно один.

## Уведомления в реальном времени

Изменения записей создают строки `Notification` в той же транзакции (паттерн outbox в памяти); после commit событие
публикуется во внутреннюю шину и отправляется по SSE (`GET /api/notifications/stream`) только адресату.
Email симулируется записью в лог (`[email-simulation]`). Клиент (`EventSource`) переподключается автоматически
(`retry: 3000`), heartbeat каждые 25 с; после (пере)подключения список уведомлений перечитывается, поэтому события,
пришедшие во время разрыва, не теряются.

## Тесты и качество (реальные результаты в `docs/evidence`)

- API: **30 тестов** (Vitest + Supertest) — аутентификация, подделанный JWT, невалидный ввод, RBAC (403), IDOR (404),
  конфликты и гонка бронирования, ограничения БД, окно отмены, блокировка пользователя, health, OpenAPI, unit-тесты кэша.
  Лог: [`api-tests.log`](docs/evidence/api-tests.log).
- E2E: **5 сценариев** Playwright — редирект неаутентифицированного, ошибка входа, полный путь записи пациента,
  SSE-уведомление врачу в реальном времени, RBAC в интерфейсе. Лог: [`e2e-tests.log`](docs/evidence/e2e-tests.log).
- ESLint/Prettier/tsc: [`lint-typecheck.log`](docs/evidence/lint-typecheck.log); аудит зависимостей: [`npm-audit.log`](docs/evidence/npm-audit.log),
  разбор: [`security-review.md`](docs/evidence/security-review.md).

## CI

GitHub Actions ([`ci.yml`](.github/workflows/ci.yml)): ESLint, Prettier, tsc, `npm audit` (порог critical), 30 тестов API
на PostgreSQL 16, сборка, размер бандла, 5 E2E-сценариев Playwright, затем сборка Docker-образов и smoke-тест стека.
Логи успешного прогона [#49151952494](https://github.com/arILY092/advanced-web-capstone/actions/runs/49151952494):
[`quality-and-tests.log`](docs/evidence/ci/quality-and-tests.log), [`docker.log`](docs/evidence/ci/docker.log).

## Производительность

Повторяемый замер p95 поиска слотов на 384 000 слотах: без индекса → с индексом `Slot(status, startsAt)` → с индексом и
TTL-кэшем. Например, поиск по дате: p95 ≈ 522 → 35 → 8 мс. Индекс ухудшил сценарий «специальность + день»
(≈ 40 → 47 мс) — разбор с планами `EXPLAIN ANALYZE` в [`docs/evidence/perf/README.md`](docs/evidence/perf/README.md).
Бандл: основной чанк 113.7 kB gzip, страницы врача и админа вынесены в отдельные чанки ([`bundle-size.txt`](docs/evidence/bundle-size.txt)).

## Известные ограничения

- Шина SSE и TTL-кэш живут в памяти одного процесса: при нескольких инстансах нужен Redis Pub/Sub или
  PostgreSQL `LISTEN/NOTIFY`, а кэш — общий или с коротким TTL.
- Нет refresh-токенов: сессия 8 ч, затем повторный вход; отзыв доступа реализован через `isActive`.
- Время хранится и показывается в UTC/локали браузера, часовой пояс клиники не настраивается.
- Email/SMS только симулируются.
- Образ API занимает ~930 MB: в runtime копируются и dev-зависимости (нужны `prisma` CLI и `tsx` для миграций и seed);
  улучшение — отдельный prod-install и сборка seed в JS.
- `COUNT(*)` для пагинации дорог на широких выборках (см. замеры), keyset-пагинация — будущее улучшение.

## Лицензия и атрибуции

Код — MIT (см. [`LICENSE`](LICENSE)). Используемые библиотеки (Fastify, Prisma, Zod, React, TanStack Query, Vite,
Playwright, Vitest, autocannon и др.) распространяются под своими лицензиями (MIT/Apache-2.0), список — в `package.json`.
Данные полностью синтетические, реальные персональные или медицинские данные не используются.
При разработке использовался ИИ-ассистент (Claude); код проверен, протестирован и может быть объяснён автором.
