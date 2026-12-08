# FlowPilot AI — Portfolio & CV Write-Up

## Project Summary
**FlowPilot AI** is a multi-tenant B2B AI workspace built as a TypeScript monorepo (`pnpm` + Turborepo) with a NestJS modular monolith API, Next.js frontend, standalone Node/TypeScript background worker, and PostgreSQL (`pgvector`).

The core workflow:
**Upload contract → Asynchronous outbox/queue ingestion → `pgvector` RAG with page citations → Bounded agent proposes follow-up tasks → Human approves → Idempotent execution + audit trail.**

## Key Engineering & Security Highlights
- **Strict Multi-Tenant Isolation:** Every database query, storage key (`workspaces/{workspaceId}/documents/...`), `pgvector` cosine search, and agent tool call is scoped by server-verified `TenantContext` (`AuthGuard` + `WorkspaceContextGuard` + `WorkspaceMember` RBAC).
- **At-Least-Once Async Ingestion:** Transactional `OutboxEvent` + `QueueAdapter` (`SQS` + `LocalOutboxQueueAdapter`) with page-aware PDF/text parsing (`pdfjs-dist`), SHA-256 chunk deduplication (`upsert`), exponential backoff retries, and dead-lettering (`PERMANENT_INVALID_FORMAT` / `RETRY_EXHAUSTED` / `TENANT_MISMATCH`).
- **Provider-Neutral AI & Cost Guardrails:** `@flowpilot/ai` decouples `@google/genai` (`GeminiAiProvider`) from domain logic behind `EmbeddingProvider` and `TextGenerationProvider`, with `MockAiProvider` for zero-cost CI and `AiBudgetGuard` enforcing per-workspace daily token and monthly USD ceilings.
- **Human-in-the-Loop & Race-Safe Approvals:** `ActionProposal` records bind canonical `argumentsHash` (SHA-256), `expiresAt`, and `idempotencyKey`. Concurrent approvals use an atomic compare-and-swap claim (`PENDING_APPROVAL → APPROVED → EXECUTED`) plus immediate `WorkspaceMember` re-authorization, ensuring at-most-once execution.
- **Cloud-Ready IaC & CI/CD:** Multi-stage Dockerfiles, Terraform (`VPC`, `RDS PostgreSQL 16`, private `S3`, `SQS + DLQ`, `ECR`, `ECS Fargate` with least-privilege IAM), OpenTelemetry + `x-trace-id` structured logging, and manual-gated GitHub Actions deployment.

## Sample CV Bullet Points (Grounded in Implemented & Tested Behavior)
- *Architected a multi-tenant B2B AI workspace (NestJS, Next.js, TypeScript, PostgreSQL/pgvector) enforcing server-side RBAC, workspace-scoped `pgvector` HNSW retrieval, and cross-tenant IDOR prevention across 6 test suites.*
- *Built an at-least-once document ingestion worker using the transactional outbox pattern, SQS/DLQ adapters, page-aware PDF chunking, and idempotent `vector(768)` upserts.*
- *Designed an immutable human-approval state machine for AI write tools (`argumentsHash` integrity check, expiry, re-authorization, atomic compare-and-swap) verified under concurrent approval race tests and prompt-injection fixtures.*
- *Implemented provider-neutral Gemini SDK integration (`@google/genai`) with per-workspace token/USD budget guardrails, OpenTelemetry tracing, Terraform IaC (ECS/RDS/S3/SQS), and manual-gated GitHub Actions CI/CD.*
