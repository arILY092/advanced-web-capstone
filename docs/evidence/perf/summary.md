| Сценарий | Конфигурация | Запросов | RPS | p50, мс | p95, мс | p99, мс | non-2xx |
|---|---|---|---|---|---|---|---|
| specialty-day | 1-baseline-no-index | 10103 | 674 | 28.99 | 39.54 | 48.44 | 0 |
| specialty-day | 2-indexed | 8537 | 569 | 34.43 | 47.21 | 53.97 | 0 |
| specialty-day | 3-indexed-cache | 60213 | 4015 | 4.51 | 8.75 | 13.81 | 0 |
| date-only | 1-baseline-no-index | 731 | 49 | 402.87 | 521.68 | 586.96 | 0 |
| date-only | 2-indexed | 11206 | 747 | 26.4 | 34.73 | 39.38 | 0 |
| date-only | 3-indexed-cache | 59425 | 3962 | 4.81 | 8.12 | 10.96 | 0 |
| default-list | 1-baseline-no-index | 228 | 15 | 1259.35 | 1646.63 | 1816.14 | 0 |
| default-list | 2-indexed | 1770 | 118 | 167.8 | 221.78 | 246.12 | 0 |
| default-list | 3-indexed-cache | 59186 | 3946 | 4.71 | 7.67 | 10.01 | 0 |
