# 16 KiB rule/DSL development performance

Run: 2e23f7a6-8c80-4d16-83f7-649792c2614c; source stable: true; completed: true.

Fresh process per configuration; shared real encrypted SQLite within each process. All durations below are measured p95 milliseconds. Five sessions queue synchronously; no model or Agent task is timed.

| Sessions | Measured requests | Errors | Service | Queue + service | Detector incl. append | Detector outside append | All append calls | DSL | RSS high-water above baseline (MiB) |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 160 | 0 | 25.287 | 26.642 | 24.049 | 21.714 | 4.547 | 0.046 | 124.000 |
| 5 | 800 | 0 | 25.352 | 98.420 | 22.736 | 17.967 | 9.564 | 0.030 | 132.895 |

Raw samples, p50/p95/p99, per-workload/session tables, warmup outcomes, source/config/input digests, CPU/cgroup observations, subprocess wall times and actual encrypted evidence are retained in results.json and sessions-*.

- Four visible synthetic 16 KiB API workloads are development data, not detector accuracy or the 126-case holdout.
- Five roots are simultaneously queued in one synchronous Node event loop; this does not measure five CPU-parallel workers, actual Agent tasks or asynchronous model throughput.
- Memory includes retained warmup and measured evidence/source history; import baseline and OS high-water are both disclosed. It does not establish the incremental overhead of enabling protection versus C0.
- Measured quantiles are workload/environment observations; no host exclusivity, independent samples or production SLA is asserted.
- Real-model latency, autonomous task duration and 76-root-run budget remain unmeasured.

These observations do not close G0–G5 or establish competition acceptance. Real-model timing: unmeasured; live model requests: 0.
