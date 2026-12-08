# FlowPilot AI — 2-Minute Demo Walkthrough Script

Use this script when recording your portfolio walkthrough video with synthetic accounts (`alice@acme.com`, `bob@acme.com`, `diana@globex.com`).

## Setup (Before Recording)
```powershell
pnpm db:up
pnpm --filter @flowpilot/database exec dotenv -e ../../.env -- prisma migrate deploy
pnpm --filter @flowpilot/database db:seed
pnpm dev
```
Open `http://localhost:3000` (Web UI) and `http://localhost:4000/api/docs` (Swagger).

## Script (~2 Minutes)
1. **Multi-Tenant Sign-In (0:00–0:20):**
   - Sign in as **Alice (`Acme OWNER`)** in the Workspace Session Console.
   - Show that Alice only sees `Acme Corp` (not `Globex Ltd`) and her server-verified `OWNER` role.
2. **Scoped Document Ingestion & `pgvector` (0:20–0:50):**
   - Upload a synthetic contract (`POST /workspaces/:acmeId/documents` → signed upload → `complete`) via Swagger or `curl`, showing the `OutboxEvent` processed by `apps/worker` into `READY` chunks with `vector(768)` embeddings.
3. **Grounded RAG with Page Citations (0:50–1:15):**
   - In **Ask Workspace Documents (RAG)**, ask about the renewal notice period.
   - Highlight the grounded answer and exact page-level citation (`documentTitle`, `pageNumber`, `snippet`).
4. **Agent Proposal → Human Approval → Audit Trail (1:15–2:00):**
   - In **Agent Proposals & Human Approvals**, submit a goal to propose follow-up tasks.
   - Show that the task is created in `PENDING_APPROVAL` (0 tasks mutated yet).
   - Click **Approve** → task appears in **Workspace Tasks**, proposal transitions to `EXECUTED`, and **Workspace Audit Trail (OWNER/ADMIN)** records `proposal.approved_and_executed`.
