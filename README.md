# FlowPilot AI

**Production-grade multi-tenant B2B AI workspace** built with NestJS, Next.js, TypeScript, PostgreSQL (`pgvector`), AWS S3/SQS (with zero-cost local adapters), Gemini API (`@google/genai`), immutable human-approval workflows, OpenTelemetry, and Terraform IaC.

> **Core Demo Workflow:**
> Upload a synthetic contract → Asynchronous outbox/queue ingestion → Page-aware chunking & `pgvector` embeddings → Grounded AI answer with page citations → Bounded agent proposes follow-up tasks → Human approves → Idempotent single execution → Immutable audit event recorded.

---

## Architecture Overview

```mermaid
flowchart LR
    User["Browser / Next.js (apps/web)"] --> API["NestJS Modular Monolith (apps/api)"]
    API --> DB[("PostgreSQL 16 + pgvector")]
    API --> Storage["StorageProvider (AWS S3 / Local HMAC Disk)"]
    API --> Outbox[("Transactional OutboxEvent")]
    Outbox --> Queue["QueueAdapter (AWS SQS + DLQ / Local Outbox)"]
    Queue --> Worker["Background Worker (apps/worker)"]
    Worker --> Storage
    Worker --> DB
    Worker --> AI["@flowpilot/ai (Gemini API / MockAiProvider)"]
    API --> Agent["Bounded Agent + Immutable Approvals"]
    Agent --> AI
    Agent --> Audit[("AuditEvent Trail")]
```

---

## Key Capabilities & Engineering Advantages

### 1. Strict Multi-Tenant Isolation & RBAC (M1)
- **OIDC Authentication:** Standards-based JWKS JWT verification (`jose`) with a non-production `POST /auth/dev-login` endpoint strictly disabled when `NODE_ENV=production`.
- **Server-Side Tenancy:** `WorkspaceContextGuard` resolves `TenantContext` (`workspaceId`, `userId`, `role`) directly from verified auth + PostgreSQL `WorkspaceMember` records—never trusting client-supplied tenant IDs.
- **Role-Based Access Control:** Four roles (`OWNER`, `ADMIN`, `MEMBER`, `VIEWER`) enforced at controller guards and independently inside service/tool executors (e.g., `VIEWER` is read-only; `DELETE` tasks and `GET /audit-events` require `OWNER`/`ADMIN`).

### 2. Asynchronous Document Ingestion, Retries & DLQ (M2)
- **Scoped Presigned Uploads:** `StorageProvider` isolates every object under `workspaces/{workspaceId}/documents/{documentId}/versions/{versionId}/{filename}` with expiring presigned URLs (`S3StorageProvider` for AWS S3, `LocalDiskStorageProvider` with HMAC-SHA256 signatures for zero-cost local dev).
- **Transactional Outbox:** Completing an upload atomically transitions `DocumentVersion` (`PENDING_UPLOAD → QUEUED`) and writes an `OutboxEvent` inside one PostgreSQL `$transaction`.
- **Idempotent Worker:** `apps/worker` parses `application/pdf` (`pdfjs-dist`) and `text/plain` page-by-page, deduplicates chunks via `@@unique([documentVersionId, pageNumber, chunkIndex])`, retries transient failures with exponential backoff, and routes permanent/exhausted errors (`PERMANENT_INVALID_FORMAT`, `RETRY_EXHAUSTED`, `TENANT_MISMATCH`) to the DLQ.

### 3. Grounded `pgvector` RAG & Budget Guardrails (M3)
- **Provider-Neutral AI (`@flowpilot/ai`):** Domain logic depends only on `EmbeddingProvider` and `TextGenerationProvider` interfaces—backed by `@google/genai` (`GeminiAiProvider`) in production and a deterministic offline `MockAiProvider` (`$0` cost) in CI/tests.
- **Workspace-Scoped Vector Search:** Parameterized `pgvector` HNSW cosine similarity queries strictly filter by `workspace_id` and `DocumentVersion.status = 'READY'`, stripping any fabricated or cross-tenant citations.
- **Per-Workspace AI Budgets:** `AiBudgetGuard` enforces daily token and monthly USD limits (`429 AI_BUDGET_EXCEEDED`) and logs every call to `AiUsageLog`.

### 4. Bounded Agentic Actions & Immutable Human Approvals (M4)
- **Untrusted Data Framing:** Retrieved document text is wrapped in `<UNTRUSTED_DOCUMENT_EXCERPTS>` with explicit anti-injection instructions; agents can only invoke allowlisted read tools and propose typed `create_task` actions—never arbitrary SQL or direct mutations.
- **Immutable Approval State Machine:**
  `PROPOSED → PENDING_APPROVAL → APPROVED / DENIED / EXPIRED → EXECUTED / FAILED`
  Each `ActionProposal` binds canonical SHA-256 `argumentsHash`, `expiresAt`, and `idempotencyKey`.
- **Race-Safe Single Execution:** Concurrent `/approve` requests use an atomic compare-and-swap claim plus immediate `WorkspaceMember` re-authorization before executing `create_task`, guaranteeing at-most-once execution and an `AuditEvent` record.

### 5. Cloud-Ready IaC, Observability & CI/CD (M5)
- **Observability:** `x-trace-id` propagation, structured JSON request logging (redacting bodies/tokens), and OpenTelemetry OTLP trace export (`OTEL_EXPORTER_OTLP_ENDPOINT`) in both `apps/api` and `apps/worker`.
- **Docker & Terraform:** Multi-stage `node:20-alpine` Dockerfiles (`apps/api`, `apps/worker`, `apps/web`) and modular Terraform IaC (`infrastructure/terraform/`) for VPC, RDS PostgreSQL 16, private S3, SQS + DLQ, ECR, and ECS Fargate with least-privilege IAM.
- **CI & Manual-Gated CD:** `.github/workflows/ci.yml` (`format:check`, `lint`, `typecheck`, `test`, `build`) and `.github/workflows/deploy.yml` (`workflow_dispatch` + GitHub `environment: production` manual approval).

---

## Recorded Benchmark Results

Measured on `2026-12-08` against live local `flowpilot-postgres` (`pgvector/pgvector:pg16`, Node `v20.9.0`, `MockAiProvider`) via [`apps/api/test/benchmark.e2e.spec.ts`](apps/api/test/benchmark.e2e.spec.ts) and [`apps/api/test/rag-eval.spec.ts`](apps/api/test/rag-eval.spec.ts):

| Benchmark / Metric | Recorded Value |
| --- | --- |
| Document upload + worker `pgvector` ingestion (`p50` / `p95`) | `82.11 ms` / `137.46 ms` |
| `pgvector` HNSW RAG query (`p50` / `p95`) | `68.89 ms` / `90.32 ms` |
| RAG grounded citation hit rate (`benchmark.e2e.spec.ts`) | `1.00` (10/10 queries) |
| Synthetic retrieval eval `hit@1` (`rag-eval.spec.ts`) | `1.00` (3/3 fixtures, `0` cross-tenant leaks) |
| 10x concurrent `/approve` race safety | `1` `200 OK` / `9` `409 Conflict` (`70.6 ms` total) |
| Full E2E flow (`e2e-postgres.e2e.spec.ts`) | **Passed** (`495 ms` test execution) |

Full methodology and commands are documented in [`docs/benchmarks.md`](docs/benchmarks.md).

---

## Security Verification Matrix

| Security Invariant | Verification Suite |
| --- | --- |
| Unauthenticated `401`, cross-tenant `403`, prod `dev-login` block | [`apps/api/test/auth-rbac.spec.ts`](apps/api/test/auth-rbac.spec.ts) |
| Task CRUD IDOR (`403`/`404`), `VIEWER` read-only, `OWNER`/`ADMIN` delete | [`apps/api/test/tasks.spec.ts`](apps/api/test/tasks.spec.ts) |
| Signed upload tampering (`403`), MIME/size validation (`400`), atomic outbox | [`apps/api/test/documents.spec.ts`](apps/api/test/documents.spec.ts) |
| Duplicate-delivery chunk dedup, `TENANT_MISMATCH`, retries & DLQ | [`apps/worker/test/ingestion.spec.ts`](apps/worker/test/ingestion.spec.ts) |
| Cross-tenant RAG isolation, fabricated citation stripping, `429` budgets | [`apps/api/test/rag.spec.ts`](apps/api/test/rag.spec.ts) |
| Concurrent approval race, denied/expired/tampered block, prompt injection | [`apps/api/test/agent-approvals.spec.ts`](apps/api/test/agent-approvals.spec.ts) |
| Full upload → worker → `pgvector` → RAG → approval → audit on live Postgres | [`apps/api/test/e2e-postgres.e2e.spec.ts`](apps/api/test/e2e-postgres.e2e.spec.ts) |

---

## Quick Start (Local Development)

### Prerequisites
- Node.js `>= 20`, `pnpm@10.32.1`, Docker Desktop.

### 1. Install & Start PostgreSQL (`pgvector`)
```powershell
cp .env.example .env
pnpm install
pnpm db:up
pnpm --filter @flowpilot/database exec dotenv -e ../../.env -- prisma migrate deploy
pnpm --filter @flowpilot/database db:seed
```

### 2. Run Locally
```powershell
# Start API (http://localhost:4000, Swagger at /api/docs), Web (http://localhost:3000), and Worker
pnpm dev
```

Seeded synthetic accounts for local dev (`POST /auth/dev-login` or UI console):
- **Acme Corp:** `alice@acme.com` (`OWNER`), `bob@acme.com` (`MEMBER`)
- **Globex Ltd:** `charlie@globex.com` (`OWNER`), `diana@globex.com` (`VIEWER`)

### 3. Run Verification Suites
```powershell
pnpm format:check   # Prettier formatting check
pnpm lint           # ESLint across all 6 packages
pnpm typecheck      # TypeScript strict typecheck
pnpm test           # Unit, HTTP, RBAC, RAG, Agent, and Worker tests
pnpm build          # Production builds for all 6 packages

# Live PostgreSQL + pgvector E2E & Benchmarks (requires Docker Postgres running)
$env:RUN_E2E_DB='1'
pnpm --filter @flowpilot/api exec vitest run test/e2e-postgres.e2e.spec.ts
pnpm --filter @flowpilot/api exec vitest run test/benchmark.e2e.spec.ts
```

---

## Screenshots & Demo Walkthrough

Follow [`docs/demo-walkthrough.md`](docs/demo-walkthrough.md) for a 2-minute interactive walkthrough covering multi-tenant sign-in, contract ingestion, grounded RAG citations, and human-approved task execution.

### Landing & Multi-Tenant Sign-In Console
![FlowPilot AI Landing Page](docs/assets/landing.png)

### Authenticated Workspace Console (Tasks, RAG Q&A, Agent Approvals & Audit Trail)
![FlowPilot AI Workspace Console](docs/assets/workspace-console.png)

### NestJS OpenAPI / Swagger Contract (`/api/docs`)
![FlowPilot AI Swagger API](docs/assets/swagger-api.png)

---

## Repository Structure & Documentation

| Path | Description |
| --- | --- |
| `apps/api` | NestJS modular monolith (Auth, Tenancy, Workspaces, Tasks, Documents, RAG, Agent, Audit, OTel) |
| `apps/worker` | Standalone ingestion worker (Outbox/SQS, S3/Local storage, PDF/text parser, `pgvector` embeddings) |
| `apps/web` | Next.js 15 + React 19 + TanStack Query workspace console |
| `packages/ai` | Provider-neutral AI boundary (`GeminiAiProvider`, `MockAiProvider`, `AiBudgetGuard`, prompt safety) |
| `packages/contracts` | Shared Zod schemas, RBAC helpers, and TypeScript DTOs |
| `packages/database` | Prisma schema, PostgreSQL + `pgvector` migrations, and synthetic seed |
| `infrastructure/terraform` | AWS Terraform IaC (VPC, RDS, S3, SQS/DLQ, ECR, ECS Fargate, least-privilege IAM) |
| [`docs/architecture.md`](docs/architecture.md) | System architecture, boundaries, and state machines |
| [`docs/security.md`](docs/security.md) | Threat model and security proof checklist |
| [`docs/benchmarks.md`](docs/benchmarks.md) | Recorded latency, retrieval, and concurrency benchmark results |
| [`docs/portfolio-cv-writeup.md`](docs/portfolio-cv-writeup.md) | Portfolio summary and CV bullet points |
| [`docs/demo-walkthrough.md`](docs/demo-walkthrough.md) | 2-minute synthetic demo script |
| [`docs/roadmap.md`](docs/roadmap.md) | Milestone M0–M5 progress tracker |
| [`AGENTS.md`](AGENTS.md) | Engineering policy, security invariants, and AI workflow contract |
