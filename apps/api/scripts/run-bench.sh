#!/usr/bin/env bash
# Повторяемый эксперимент: p95 поиска слотов (1) без индексов, (2) с индексами, (3) с индексами + TTL-кэш.
# Требует локальный PostgreSQL (PGHOST/PGUSER) и собранный API (npm run build).
set -euo pipefail
cd "$(dirname "$0")/.."
OUT=../../docs/evidence/perf
mkdir -p "$OUT"
export PGHOST=${PGHOST:-localhost} PGUSER=${PGUSER:-postgres} PGPASSWORD=${PGPASSWORD:-postgres}
DB=clinic_bench
export DATABASE_URL="postgresql://$PGUSER:$PGPASSWORD@$PGHOST:5432/$DB?schema=public"
export JWT_SECRET=bench-secret-bench-secret-bench-secret-1 NODE_ENV=production LOG_LEVEL=warn RATE_LIMIT_MAX=100000000 PORT=3200

# отдельная одноразовая БД только для замеров
psql -d postgres -qc "DROP DATABASE IF EXISTS $DB" && psql -d postgres -qc "CREATE DATABASE $DB"
npx prisma migrate deploy >/dev/null
SEED_SCALE=bench npx tsx prisma/seed.ts | tee "$OUT/seed.txt"
psql -d $DB -Atc 'SELECT count(*) AS slots FROM "Slot"' | sed 's/^/slots=/' | tee -a "$OUT/seed.txt"

FROM=$(date -u -d "+10 days" +%Y-%m-%dT00:00:00.000Z); TO=$(date -u -d "+11 days" +%Y-%m-%dT00:00:00.000Z)
EXPLAIN_SQL="EXPLAIN (ANALYZE, BUFFERS) SELECT s.* FROM \"Slot\" s WHERE s.status='OPEN' AND s.\"startsAt\" >= '$FROM' AND s.\"startsAt\" <= '$TO' AND s.\"doctorId\" IN (SELECT d.id FROM \"DoctorProfile\" d WHERE d.specialty='Кардиолог') ORDER BY s.\"startsAt\", s.id LIMIT 20"

NOW=$(date -u +%Y-%m-%dT%H:%M:%S.000Z)
EXPLAIN_DEFAULT="EXPLAIN (ANALYZE, BUFFERS) SELECT count(*) FROM \"Slot\" s WHERE s.status='OPEN' AND s.\"startsAt\" >= '$NOW'; EXPLAIN (ANALYZE, BUFFERS) SELECT s.* FROM \"Slot\" s WHERE s.status='OPEN' AND s.\"startsAt\" >= '$NOW' ORDER BY s.\"startsAt\", s.id LIMIT 20"

run() {
  local label=$1 ttl=$2
  SLOT_CACHE_TTL_MS=$ttl node dist/server.js & local pid=$!
  for i in $(seq 1 30); do curl -fsS localhost:3200/health >/dev/null 2>&1 && break; sleep 0.5; done
  for sc in specialty-day date-only default-list; do
    SCENARIO=$sc LABEL=$label--$sc BASE_URL=http://localhost:3200 npx tsx scripts/bench.ts > /dev/null
  done
  kill $pid; wait $pid 2>/dev/null || true
}

# (1) baseline: удаляем индексы, добавленные миграцией add_slot_search_indexes
psql -d $DB -qc 'DROP INDEX "Slot_status_startsAt_idx"; DROP INDEX "DoctorProfile_specialty_idx"; ANALYZE;'
psql -d $DB -c "$EXPLAIN_SQL" > "$OUT/explain-1-baseline.txt"
psql -d $DB -c "$EXPLAIN_DEFAULT" > "$OUT/explain-1-baseline-default-list.txt"
run 1-baseline-no-index 0

# (2) индексы из миграции
psql -d $DB -qc 'CREATE INDEX "DoctorProfile_specialty_idx" ON "DoctorProfile"("specialty"); CREATE INDEX "Slot_status_startsAt_idx" ON "Slot"("status","startsAt"); ANALYZE;'
psql -d $DB -c "$EXPLAIN_SQL" > "$OUT/explain-2-indexed.txt"
psql -d $DB -c "$EXPLAIN_DEFAULT" > "$OUT/explain-2-indexed-default-list.txt"
run 2-indexed 0

# (3) индексы + TTL-кэш в памяти (5 c)
run 3-indexed-cache 5000

node -e '
const fs=require("fs");const d=process.argv[1];
const rows=[];for(const sc of ["specialty-day","date-only","default-list"])for(const l of ["1-baseline-no-index","2-indexed","3-indexed-cache"])rows.push(JSON.parse(fs.readFileSync(d+"/"+l+"--"+sc+".json")));
let md="| Сценарий | Конфигурация | Запросов | RPS | p50, мс | p95, мс | p99, мс | non-2xx |\n|---|---|---|---|---|---|---|---|\n";
for(const r of rows) md+=`| ${r.scenarioName} | ${r.label.split("--")[0]} | ${r.requests} | ${r.rps.toFixed(0)} | ${r.latencyMs.p50} | ${r.latencyMs.p95} | ${r.latencyMs.p99} | ${r.non2xx} |\n`;
fs.writeFileSync(d+"/summary.md",md);console.log(md);' "$OUT"
