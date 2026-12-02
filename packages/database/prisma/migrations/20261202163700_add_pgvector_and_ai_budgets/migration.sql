-- Ensure pgvector extension is enabled
CREATE EXTENSION IF NOT EXISTS vector;

-- Add embedding column to document_chunks
ALTER TABLE "document_chunks" ADD COLUMN "embedding" vector(768);

-- Create HNSW index for cosine similarity search
CREATE INDEX "document_chunks_embedding_hnsw_idx"
  ON "document_chunks"
  USING hnsw ("embedding" vector_cosine_ops);

-- CreateTable workspace_ai_budgets
CREATE TABLE "workspace_ai_budgets" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "daily_token_limit" INTEGER NOT NULL DEFAULT 100000,
    "monthly_budget_usd" DOUBLE PRECISION NOT NULL DEFAULT 5.0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "workspace_ai_budgets_pkey" PRIMARY KEY ("id")
);

-- CreateTable ai_usage_logs
CREATE TABLE "ai_usage_logs" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "user_id" TEXT,
    "model" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "input_tokens" INTEGER NOT NULL,
    "output_tokens" INTEGER NOT NULL,
    "estimated_cost_usd" DOUBLE PRECISION NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_usage_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "workspace_ai_budgets_workspace_id_key" ON "workspace_ai_budgets"("workspace_id");

-- CreateIndex
CREATE INDEX "ai_usage_logs_workspace_id_created_at_idx" ON "ai_usage_logs"("workspace_id", "created_at");

-- AddForeignKey
ALTER TABLE "workspace_ai_budgets" ADD CONSTRAINT "workspace_ai_budgets_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_usage_logs" ADD CONSTRAINT "ai_usage_logs_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
