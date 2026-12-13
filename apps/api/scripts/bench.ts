/* Нагрузочный сценарий поиска слотов (повторяемый).
 * Использование: BASE_URL=http://localhost:3200 LABEL=baseline npx tsx scripts/bench.ts
 * Сценарий: пациент выполняет поиск GET /api/slots по специальности и дню (10 разных дней по кругу),
 * 20 соединений, 20 секунд. Результаты пишутся в docs/evidence/perf/<LABEL>.json */
import autocannon from 'autocannon';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const BASE = process.env.BASE_URL ?? 'http://localhost:3200';
const LABEL = process.env.LABEL ?? 'run';
const DURATION = Number(process.env.DURATION ?? 15);
const CONNECTIONS = Number(process.env.CONNECTIONS ?? 20);

async function main() {
  const login = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'patient@clinic.local', password: 'Patient123!' }),
  });
  if (!login.ok) throw new Error(`login ${login.status}`);
  const cookie = login.headers.get('set-cookie')!.split(';')[0]!;

  const day0 = new Date();
  day0.setUTCHours(0, 0, 0, 0);
  const specialties = ['Кардиолог', 'Терапевт', 'Невролог', 'Педиатр', 'Хирург'];
  // Три типовых запроса экрана «Запись на приём»:
  //  specialty-day — выбран врач-специалист и день; date-only — выбран только день;
  //  default-list — страница открыта без фильтров (все будущие свободные слоты, сортировка по времени).
  const SCENARIO = process.env.SCENARIO ?? 'specialty-day';
  const paths = Array.from({ length: 10 }, (_, i) => {
    const from = new Date(day0.getTime() + (10 + i * 7) * 86_400_000);
    const to = new Date(from.getTime() + 86_400_000);
    const params: Record<string, string> = { page: String((i % 3) + 1), pageSize: '20' };
    if (SCENARIO !== 'default-list') Object.assign(params, { from: from.toISOString(), to: to.toISOString() });
    if (SCENARIO === 'specialty-day') params.specialty = specialties[i % specialties.length]!;
    return `/api/slots?${new URLSearchParams(params)}`;
  });

  // прогрев
  for (const p of paths) await fetch(BASE + p, { headers: { cookie } });

  // Время каждого ответа собираем сами, чтобы посчитать точный p95 (autocannon отдаёт p90/p97.5/p99).
  const samples: number[] = [];
  const result = await new Promise<autocannon.Result>((res, rej) => {
    const inst = autocannon(
      {
        url: BASE,
        connections: CONNECTIONS,
        duration: DURATION,
        headers: { cookie },
        requests: paths.map((p) => ({ method: 'GET' as const, path: p })),
      },
      (err, r) => (err ? rej(err) : res(r)),
    );
    inst.on('response', (_c: unknown, _status: number, _bytes: number, ms: number) => samples.push(ms));
  });
  samples.sort((a, b) => a - b);
  const pct = (q: number) =>
    Number(samples[Math.min(samples.length - 1, Math.ceil(q * samples.length) - 1)]!.toFixed(2));
  const summary = {
    label: LABEL,
    scenarioName: SCENARIO,
    date: new Date().toISOString(),
    scenario: { connections: CONNECTIONS, durationSec: DURATION, distinctQueries: paths.length, samplePath: paths[0] },
    requests: result.requests.total,
    non2xx: result.non2xx,
    errors: result.errors,
    rps: result.requests.average,
    latencyMs: {
      p50: pct(0.5),
      p95: pct(0.95),
      p99: pct(0.99),
      autocannonP50: result.latency.p50,
      autocannonP99: result.latency.p99,
      avg: result.latency.average,
      max: result.latency.max,
    },
  };
  const dir = resolve(import.meta.dirname, '../../../docs/evidence/perf');
  mkdirSync(dir, { recursive: true });
  writeFileSync(resolve(dir, `${LABEL}.json`), JSON.stringify(summary, null, 2));
  // eslint-disable-next-line no-console
  console.log(JSON.stringify(summary, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
