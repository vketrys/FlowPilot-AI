# Incremental roadmap

**Estimates are planning aids, not guaranteed durations.** Mark tasks complete only with evidence.

## M0 — Agent-first engineering foundation (now)
- [x] Agent rules, skills, reviewer roles, workflow and architectural docs scaffolded.
- [x] Install and authenticate Antigravity CLI in the actual developer environment.
- [x] Confirm project rules and skills are discovered.
- [x] Create Git repository, main branch, ignore list and review conventions.
- [x] Decide where to host source and how to run local PostgreSQL.
- [x] Approve architecture and narrow Milestone 1.

## M1 — Working foundation (no LLM)
- [x] pnpm/Turborepo workspace with `apps/web`, `apps/api`, `apps/worker`, `packages/database`, `packages/contracts`.
- [x] Next.js and NestJS start locally with database health checks.
- [x] PostgreSQL + Prisma; repeatable migrations and synthetic multi-tenant seed data.
- [x] OIDC login plus workspace membership and RBAC.
- [x] Task CRUD with workspace authorization, OpenAPI contract and tests.
- [x] CI: format/lint/typecheck/test/build (real working scripts).
- [x] Document local startup/teardown.

## M2 — Documents and queues
- [x] Scoped presigned S3 uploads; local development storage strategy.
- [x] Document/version states, outbox, SQS messages, worker retries and DLQ.
- [x] Page-aware parsing of synthetic contracts; deduplicated chunks.
- [x] Test crash/retry and cross-tenant isolation.

## M3 — RAG
- [x] pgvector with workspace-scoped search and citations.
- [x] Gemini API provider and budget guardrails.
- [x] Synthetic evaluation dataset; retrieval/citation baselines.

## M4 — Agentic actions
- [x] Structured read tools and bounded agent runs.
- [x] Write proposals and explicit immutable approval flows.
- [x] Race tests; malicious document/prompt injection fixtures.
- [x] Audit trail and human-friendly agent activity UI.

## M5 — Cloud and portfolio polish
- [x] Docker and AWS ECS/RDS/S3/SQS infrastructure with Terraform.
- [x] GitHub Actions deployment gated by manual confirmation.
- [x] OpenTelemetry and error dashboards; performance investigation.
- [x] Public demo using synthetic data, brief walkthrough video, benchmark results and CV write-up. *(Synthetic benchmark runner, `docs/benchmarks.md`, `docs/portfolio-cv-writeup.md`, and `docs/demo-walkthrough.md` added; live Docker benchmark run & screen recording remain manual steps for the human owner.)*

## Definition of Done for any issue
Acceptance criteria met; negative/security tests; actual checks reported; docs updated as needed; reviewer findings addressed; small readable diff. If blocked, issue remains open with exact blocker.
