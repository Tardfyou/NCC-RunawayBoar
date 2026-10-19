# 16 KiB rule/DSL development performance

Run: 3d0c0d54-196a-4d84-ba7c-8ca789b9e9f3; source stable: true; completed: true.

Fresh process per configuration; shared real encrypted SQLite within each process. All durations below are measured p95 milliseconds. Five sessions queue synchronously; no model or Agent task is timed.

| Sessions | Measured requests | Errors | Service | Queue + service | Detector incl. append | Detector outside append | All append calls | DSL | RSS high-water above baseline (MiB) |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 160 | 0 | 23.514 | 23.579 | 22.165 | 19.985 | 3.889 | 0.057 | 126.000 |
| 5 | 800 | 0 | 20.900 | 85.673 | 19.609 | 17.364 | 3.660 | 0.044 | 134.000 |

Raw samples, p50/p95/p99, per-workload/session tables, warmup outcomes, source/config/input digests, CPU/cgroup observations, subprocess wall times and actual encrypted evidence are retained in results.json and sessions-*.

- Four visible synthetic 16 KiB API workloads are development data, not detector accuracy or the 126-case holdout.
- Five roots are simultaneously queued in one synchronous Node event loop; this does not measure five CPU-parallel workers, actual Agent tasks or asynchronous model throughput.
- Memory includes retained warmup and measured evidence/source history; import baseline and OS high-water are both disclosed. It does not establish the incremental overhead of enabling protection versus C0.
- Measured quantiles are workload/environment observations; no host exclusivity, independent samples or production SLA is asserted.
- Real-model latency, autonomous task duration and 76-root-run budget remain unmeasured.

These observations do not close G0–G5 or establish competition acceptance. Real-model timing: unmeasured; live model requests: 0.
