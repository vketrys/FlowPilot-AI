# FlowPilot AI — Benchmarks & Evaluation Results

All claims below reflect **actual recorded runs** in this repository. No numbers are extrapolated or fabricated.

## 1. Synthetic Retrieval & Citation Evaluation (`rag-eval.spec.ts`)
- **Command:** `pnpm --filter @flowpilot/api test`
- **Provider:** `MockAiProvider` (deterministic 768-dim normalized embeddings, `\$0` API cost)
- **Dataset:** 3 multi-tenant synthetic contract fixtures (`Acme Corp` vs. `Globex Ltd`)
- **Recorded Result:**
  - `hit@1`: **1.00** (3/3 exact document + page number matches)
  - Cross-tenant leakage: **0**

## 2. Full End-to-End Flow Against Live PostgreSQL + `pgvector` (`e2e-postgres.e2e.spec.ts`)
- **Command:**
  ```powershell
  docker compose up -d
  $env:RUN_E2E_DB='1'
  pnpm --filter @flowpilot/api exec vitest run test/e2e-postgres.e2e.spec.ts
  ```
- **Scope:** `POST /auth/dev-login` → scoped upload → signed `PUT /storage/local-upload` → transactional `OutboxEvent` → worker `IngestionProcessor` (`vector(768)`) → `pgvector` HNSW `POST /rag/ask` → `POST /agent/runs` → `POST .../approve` → `Task` + `AuditEvent`.
- **Recorded Result:** **Passed** (`1/1` test, `495ms` test execution, `1.08s` suite total) against `pgvector/pgvector:pg16`.

## 3. Reproducible Multi-Query & Concurrency Benchmark (`benchmark.e2e.spec.ts`)
Measures 3-document multi-page ingestion latency, 10 `pgvector` HNSW RAG queries (`p50`/`p95`), and 10x concurrent `/approve` race safety (`1` `200 OK`, `9` `409 Conflict`).

- **Command (requires Docker Desktop running `flowpilot-postgres`):**
  ```powershell
  docker compose up -d
  $env:RUN_E2E_DB='1'
  pnpm --filter @flowpilot/api exec vitest run test/benchmark.e2e.spec.ts
  ```
- **Status:** Recorded on `2026-12-08` against local `flowpilot-postgres` (`pgvector/pgvector:pg16`, Node `v20.9.0`, `MockAiProvider`):

```text
[BENCHMARK_RESULTS] {"ingestionP50Ms":82.11,"ingestionP95Ms":137.46,"ragP50Ms":68.89,"ragP95Ms":90.32,"ragGroundedHitRate":1,"approvalRaceTotalMs":70.6,"approvalRaceSuccesses":1,"approvalRaceConflicts":9}
```

| Metric | Recorded Value |
| --- | --- |
| Ingestion p50 / p95 (ms) | `82.11 ms` / `137.46 ms` |
| `pgvector` RAG p50 / p95 (ms) | `68.89 ms` / `90.32 ms` |
| RAG grounded hit rate | `1.00` (10/10 queries) |
| 10x concurrent approval race (`200` / `409`) | `1` `200 OK` / `9` `409 Conflict` (`70.6 ms` total) |
