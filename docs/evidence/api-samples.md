# Примеры запросов и ответов API (реальный вывод scripts/api-samples.sh)
```text

### Health check
$ curl /health
{"status":"ok","db":"up","uptimeSec":21}
← HTTP 200


### Вход пациента (cookie HttpOnly)
$ curl -i -c /tmp/tmp.Vqx1juCtRe -H content-type: application/json -d {"email":"patient@clinic.local","password":"Patient123!"} /api/auth/login
HTTP/1.1 200 OK
Content-Security-Policy: default-src 'self';base-uri 'self';font-src 'self' https: data:;form-action 'self';frame-ancestors 'self';img-src 'self' data:;object-src 'none';script-src 'self' 'unsafe-inline';script-src-attr 'none';style-src 'self' 'unsafe-inline';upgrade-insecure-requests
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Resource-Policy: same-origin
Origin-Agent-Cluster: ?1
Referrer-Policy: no-referrer
Strict-Transport-Security: max-age=31536000; includeSubDomains
X-Content-Type-Options: nosniff
X-DNS-Prefetch-Control: off
X-Download-Options: noopen
X-Frame-Options: SAMEORIGIN
X-Permitted-Cross-Domain-Policies: none
X-XSS-Protection: 0
vary: Origin
access-control-allow-credentials: true
x-ratelimit-limit: 10
x-ratelimit-remaining: 6
x-ratelimit-reset: 53
content-type: application/json; charset=utf-8
set-cookie: access_token=<JWT скрыт>; Max-Age=28800; Path=/; HttpOnly; SameSite=Strict
content-length: 146
Date: Sun, 13 Dec 2026 18:34:09 GMT
Connection: keep-alive
Keep-Alive: timeout=72

{"id":"283ac5bb-6601-48de-8d80-ec9b2d2379a0","email":"patient@clinic.local","fullName":"Пациент Демо","role":"PATIENT","isActive":true}
← HTTP 200


### Без cookie — 401
$ curl /api/appointments
{"error":{"code":"UNAUTHORIZED","message":"Требуется аутентификация","requestId":"33893e2c-ad32-4e48-9778-41e9ae575435"}}
← HTTP 401


### Невалидный ввод — 400
$ curl -b /tmp/tmp.Vqx1juCtRe -H content-type: application/json -d {"slotId":"not-uuid","reason":""} /api/appointments
{"error":{"code":"VALIDATION_ERROR","message":"Некорректные входные данные","details":[{"path":"/slotId","message":"Invalid UUID"},{"path":"/reason","message":"Too small: expected string to have >=3 characters"}],"requestId":"416591bb-32f8-4d71-9323-54644617eb47"}}
← HTTP 400


### Поиск слотов: кардиолог, страница 1 по 2
$ curl -b /tmp/tmp.Vqx1juCtRe /api/slots?specialty=%D0%9A%D0%B0%D1%80%D0%B4%D0%B8%D0%BE%D0%BB%D0%BE%D0%B3&pageSize=2
{"items":[{"id":"5a69ac2c-2599-4d0a-9cc2-66d28ddfd6ec","startsAt":"2026-12-14T09:00:00.000Z","endsAt":"2026-12-14T09:30:00.000Z","status":"OPEN","doctor":{"id":"f383225e-a5d6-4de6-bbe0-919fbe04e20c","fullName":"Врач 2 (Кардиолог)","specialty":"Кардиолог","room":"101"}},{"id":"b3949a4b-2d86-48b0-af11-a4f6cca05e5d","startsAt":"2026-12-14T09:30:00.000Z","endsAt":"2026-12-14T10:00:00.000Z","status":"OPEN","doctor":{"id":"f383225e-a5d6-4de6-bbe0-919fbe04e20c","fullName":"Врач 2 (Кардиолог)","specialty":"Кардиолог","room":"101"}}],"meta":{"page":1,"pageSize":2,"total":112,"totalPages":56}}
← HTTP 200


### Запись на слот — 201
$ curl -b /tmp/tmp.Vqx1juCtRe -H content-type: application/json -d {"slotId":"0c337f16-156a-43a2-89ee-40eda1628497","reason":"Плановый осмотр"} /api/appointments
{"id":"376aa1b7-227e-4ff5-9e6f-921d3b9ec4f9","status":"BOOKED","reason":"Плановый осмотр","createdAt":"2026-12-13T18:34:10.046Z","cancelledAt":null,"patient":{"id":"283ac5bb-6601-48de-8d80-ec9b2d2379a0","fullName":"Пациент Демо"},"slot":{"id":"0c337f16-156a-43a2-89ee-40eda1628497","startsAt":"2026-12-14T11:30:00.000Z","endsAt":"2026-12-14T12:00:00.000Z","status":"BOOKED","doctor":{"id":"f383225e-a5d6-4de6-bbe0-919fbe04e20c","fullName":"Врач 2 (Кардиолог)","specialty":"Кардиолог","room":"101"}}}
← HTTP 201


### Повторная запись другого пациента на тот же слот — 409
$ curl -b /tmp/tmp.NzbhJIJWky -H content-type: application/json -d {"slotId":"0c337f16-156a-43a2-89ee-40eda1628497","reason":"Тоже хочу"} /api/appointments
{"error":{"code":"CONFLICT","message":"Слот уже занят или недоступен","requestId":"b8f143aa-b5e8-4a70-9f45-e761682739e8"}}
← HTTP 409


### Пациент → админ-API — 403
$ curl -b /tmp/tmp.Vqx1juCtRe /api/admin/users
{"error":{"code":"FORBIDDEN","message":"Недостаточно прав","requestId":"abc8792b-091d-4893-8372-13c16988679a"}}
← HTTP 403


### Админ: агрегированная статистика
$ curl -b /tmp/tmp.wPMCWsrzMA /api/admin/stats
{"appointmentsByStatus":{"BOOKED":2},"bySpecialty":[{"specialty":"Дерматолог","booked":0,"open":112},{"specialty":"Кардиолог","booked":1,"open":111},{"specialty":"ЛОР","booked":0,"open":112},{"specialty":"Невролог","booked":0,"open":112},{"specialty":"Офтальмолог","booked":0,"open":112},{"specialty":"Педиатр","booked":0,"open":112},{"specialty":"Терапевт","booked":1,"open":111},{"specialty":"Хирург","booked":0,"open":112}],"users":{"DOCTOR":8,"PATIENT":5,"ADMIN":1}}
← HTTP 200


### Админ: журнал аудита (2 записи)
$ curl -b /tmp/tmp.wPMCWsrzMA /api/admin/audit-logs?pageSize=2
{"items":[{"id":"65b8d592-49b7-4c13-aae6-79d12c671dfb","action":"auth.login","entity":"User","entityId":"9afb48e8-7676-4fdc-a473-795ffafc2339","actorEmail":"admin@clinic.local","createdAt":"2026-12-13T18:34:10.248Z"},{"id":"50acf401-1440-4471-b0a7-e5d094544ea6","action":"auth.login","entity":"User","entityId":"b37d2cff-6f49-4c0b-a4e8-72a2cf1021f9","actorEmail":"patient2@clinic.local","createdAt":"2026-12-13T18:34:10.137Z"}],"meta":{"page":1,"pageSize":2,"total":4,"totalPages":2}}
← HTTP 200

```
