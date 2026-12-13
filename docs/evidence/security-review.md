# Краткий отчёт по безопасности (OWASP Top 10:2021)

Проверено на коммите, где лежит этот файл. Ссылки на тесты — `apps/api/test/*`, `apps/web/e2e/*`.

| Риск OWASP | Меры в проекте | Доказательство |
|---|---|---|
| A01 Broken Access Control | RBAC в `preHandler` (`requireRole`), выборки ограничены владельцем (`scopeFor`), чужая запись → 404 (против IDOR), врач управляет только своим расписанием, роль при регистрации принудительно PATIENT | тесты «пациент и врач не имеют доступа к /admin», «чужая запись → 404 (IDOR)», «врач не может блокировать слот другого врача», «попытка повысить роль игнорируется»; E2E «RBAC в интерфейсе» |
| A02 Cryptographic Failures | пароли — argon2id; JWT HS256 с секретом ≥ 32 символов (проверка при старте); cookie HttpOnly, SameSite=Strict, Secure в проде; HSTS | `src/config.ts`, тест «регистрация … ставит httpOnly SameSite=Strict cookie», заголовки ниже |
| A03 Injection / XSS | все входы валидируются Zod (body, query, params); Prisma — параметризованные запросы, единственный raw-запрос без пользовательских параметров; React экранирует вывод, `dangerouslySetInnerHTML` не используется; CSP | тесты «невалидный ввод → 400 VALIDATION_ERROR» |
| A04 Insecure Design | бронирование атомарно (условный UPDATE + частичный уникальный индекс), бизнес-правила (окно отмены 2 ч, нельзя в прошлое, пересечения) | тест «гонка: 10 одновременных запросов → ровно один 201», «уникальный частичный индекс БД…» |
| A05 Security Misconfiguration | helmet (CSP, X-Frame-Options, nosniff, COOP/CORP, Referrer-Policy), CORS allowlist, детали 5xx не раскрываются, `.env` вне Git, контейнер API запускается не от root | заголовки ниже, `apps/api/Dockerfile` (`USER node`) |
| A06 Vulnerable Components | `npm audit` в CI (падение на critical), полный отчёт — артефакт | `npm-audit.log`, разбор ниже |
| A07 Identification & Auth Failures | одинаковый ответ для «нет пользователя» и «неверный пароль», rate limit на вход/регистрацию (10/мин на IP), блокировка пользователя аннулирует сессию сразу (проверка `isActive` на каждом запросе), неудачные входы пишутся в аудит | тесты «неверный пароль → 401 и запись в аудит», «подделанный JWT → 401», «блокировка … сразу аннулирует сессию»; проверка лимита ниже |
| A08 Software & Data Integrity | lock-файл, `npm ci` в CI и Docker; миграции версионируются в Git | `.github/workflows/ci.yml` |
| A09 Logging & Monitoring | `AuditLog` (вход, неудачный вход, регистрация, записи, слоты, действия админа), структурированные логи pino с `requestId`, cookie и пароль редактируются | E2E «админ видит журнал аудита», `src/app.ts` (`redact`) |
| A10 SSRF | сервер не выполняет запросов по URL от пользователя | — |

**CSRF.** Cookie `SameSite=Strict` не отправляется с межсайтовых запросов; API принимает тела только как JSON-объекты
(запрос `text/plain` от HTML-формы не проходит валидацию); состояние меняется только методами POST/PATCH/DELETE.
В Docker-развёртывании SPA и API на одном origin (nginx-прокси), CORS нужен только для отдельного dev-origin.

## Аудит зависимостей

`npm audit` сообщает 4 уязвимости уровня high, все — в транзитивных зависимостях CLI Prisma 6.19
(`@prisma/config` → `deepmerge-ts <8` GHSA-ggr8-5vv4-36mx, `effect <=3.22` GHSA-7589-6fvf-x4pw). Этот код загружает только
доверенный конфиг Prisma при миграциях и генерации клиента и не обрабатывает пользовательский ввод во время работы API.
`npm audit fix --force` предлагает откат на prisma 6.12 (breaking), а принудительный override версий не принимается
текущим lock-файлом npm, поэтому риск принят и задокументирован; план — обновление на Prisma 7 после стабилизации.
Уязвимостей critical нет (CI-порог).

## Фактические проверки (вывод команд)

```text
$ curl -sI http://localhost:3000/health   # заголовки безопасности
Content-Security-Policy: default-src 'self';base-uri 'self';font-src 'self' https: data:;form-action 'self';frame-ancestors 'self';img-src 'self' data:;object-src 'none';script-src 'self' 'unsafe-inline';script-src-attr 'none';style-src 'self' 'unsafe-inline';upgrade-insecure-requests
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Resource-Policy: same-origin
Referrer-Policy: no-referrer
Strict-Transport-Security: max-age=31536000; includeSubDomains
X-Content-Type-Options: nosniff
X-Frame-Options: SAMEORIGIN

$ POST /api/auth/login с Content-Type: text/plain (как у межсайтовой HTML-формы)
{"error":{"code":"VALIDATION_ERROR","message":"Некорректные входные данные","details":[{"path":"/","message":"Invalid input: expected object, received string"}],"requestId":"3efab3a9-9f70-43f7-9dab-5f8639663870"}}

$ 11 неудачных попыток входа подряд с одного IP (коды ответов)
401 401 401 401 401 401 401 401 401 429 429 
```
