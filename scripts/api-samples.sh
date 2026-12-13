#!/usr/bin/env bash
# Примеры запросов/ответов к работающему API (после seed). Использование: BASE=http://localhost:3000 scripts/api-samples.sh
set -u
BASE=${BASE:-http://localhost:3000}
P=$(mktemp); D=$(mktemp); A=$(mktemp)
show() { echo; echo "### $1"; shift; echo "\$ curl $*" | sed "s#$BASE##"; curl -s -w '\n← HTTP %{http_code}\n' "$@" | head -c 1500; echo; }

show "Health check" "$BASE/health"
show "Вход пациента (cookie HttpOnly)" -i -c "$P" -H 'content-type: application/json' -d '{"email":"patient@clinic.local","password":"Patient123!"}' "$BASE/api/auth/login"
show "Без cookie — 401" "$BASE/api/appointments"
show "Невалидный ввод — 400" -b "$P" -H 'content-type: application/json' -d '{"slotId":"not-uuid","reason":""}' "$BASE/api/appointments"
show "Поиск слотов: кардиолог, страница 1 по 2" -b "$P" "$BASE/api/slots?specialty=%D0%9A%D0%B0%D1%80%D0%B4%D0%B8%D0%BE%D0%BB%D0%BE%D0%B3&pageSize=2"
SLOT=$(curl -s -b "$P" "$BASE/api/slots?pageSize=1&page=40" | python3 -c 'import sys,json;print(json.load(sys.stdin)["items"][0]["id"])')
show "Запись на слот — 201" -b "$P" -H 'content-type: application/json' -d "{\"slotId\":\"$SLOT\",\"reason\":\"Плановый осмотр\"}" "$BASE/api/appointments"
curl -s -c "$A" -H 'content-type: application/json' -d '{"email":"patient2@clinic.local","password":"Patient123!"}' "$BASE/api/auth/login" >/dev/null
show "Повторная запись другого пациента на тот же слот — 409" -b "$A" -H 'content-type: application/json' -d "{\"slotId\":\"$SLOT\",\"reason\":\"Тоже хочу\"}" "$BASE/api/appointments"
show "Пациент → админ-API — 403" -b "$P" "$BASE/api/admin/users"
curl -s -c "$D" -H 'content-type: application/json' -d '{"email":"admin@clinic.local","password":"Admin123!"}' "$BASE/api/auth/login" >/dev/null
show "Админ: агрегированная статистика" -b "$D" "$BASE/api/admin/stats"
show "Админ: журнал аудита (2 записи)" -b "$D" "$BASE/api/admin/audit-logs?pageSize=2"
rm -f "$P" "$D" "$A"
